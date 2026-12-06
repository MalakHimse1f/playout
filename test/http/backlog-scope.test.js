// PL-222: the scope lines of proposed backlog items are faithful for every route. An autopilot or spec assumption
// reaches the items it affects with its owner and disposition; what the whole spec leaves out is on every item; the
// size is in the team's unit; an item waits only on what it builds on; the spec link opens the spec as it was at the
// item's revision; and an assumption that needs a decision holds its item as Needs decision with a D-01 question.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import * as R from '../../src/core/record.js';
import { conceptsHttpPackage } from '../../src/server/concepts.js';
import { readProject, readRecord, saveRecord } from '../../src/server/store.js';
import { call, finished, world } from './helpers.test.js';

const post = (server, url, body = {}) => call(server, 'POST', url, { body });
const get = (server, url) => call(server, 'GET', url);
const fixture = () => JSON.parse(fs.readFileSync(new URL('../core/fixtures/habit-record.json', import.meta.url)));
const lane = { by: 'Lane', seat: 'product', at: '2026-12-04T08:00:00Z' };

const BACKLOG = [
  '# Streaks backlog', '', '## How this works', '',
  '- Status is one of Queued, In progress, Needs decision, Done, Installed, Deployed.',
  '- Done, Installed and Deployed are finished.',
  '- No heading uses the words Plan or Steps.', '',
  '## Items', '',
  '| ID | Title | Category | Type | Status |', '| --- | --- | --- | --- | --- |', '',
].join('\n');

function seedBacklog(dir) {
  fs.writeFileSync(path.join(dir, 'BACKLOG.md'), BACKLOG);
  fs.mkdirSync(path.join(dir, 'work'), { recursive: true });
  fs.copyFileSync(new URL('../../work/check.mjs', import.meta.url), path.join(dir, 'work', 'check.mjs'));
  fs.symlinkSync(path.resolve('src'), path.join(dir, 'src'), process.platform === 'win32' ? 'junction' : 'dir');
}
const check = (dir) => execFileSync(process.execPath, ['work/check.mjs'], { cwd: dir, encoding: 'utf8' });
const read = (dir, ...parts) => fs.readFileSync(path.join(dir, ...parts), 'utf8');

// ---------- a concept: Daily streak, with what autopilot assumed ----------

const tokens = JSON.parse(fs.readFileSync(new URL('../core/fixtures/visual-directions.json', import.meta.url))).options[0].tokens;
const screens = [{ id: 'streak', title: 'Streak' }, { id: 'today', title: 'Today' }];
const concept = { name: 'Daily streak', pitch: 'Keep a streak.', wedge: 'One tap a day', direction: { name: 'Calm', tokens }, screens };
const drawn = {
  screens: [
    { id: 'streak', html: '<html><head></head><body><h1 data-el="week">This week</h1></body></html>' },
    { id: 'today', html: '<html><head></head><body><button data-el="check-in">Check in</button><button data-el="undo">Undo</button></body></html>' },
  ],
  spec: '## Streak\n\n### week\nToday and the six days before it.\n\n## Today\n\n### check-in\nMarks today done.\n\n### undo\nTakes back today.',
};
const WEEK = { question: 'How many days does Streak show?', answer: 'Show today and six prior local calendar days.', why: 'The brief says "this week".' };
const UNDO = { question: 'Until when can a check-in be undone?', answer: 'Only on the same day.', why: 'Inferred from the brief.' };
const sc = (name) => ({ name, given: ['three check-ins this week'], when: ['I open Streak'], then: ['three days are marked'] });
const streakItems = (more = {}) => ({
  items: [
    { title: 'Open Streak and see this week', screens: ['streak'], elements: ['week'], behavior: 'Shows the week.', ui: 'Streak.', scenarios: [sc('See the week')], size: '2 points', waits_on: [], assumptions: ['A1'], not_in: ['Editing past days'] },
    { title: 'Check in for today', screens: ['today'], elements: ['check-in'], behavior: 'Checks in.', ui: 'Today.', scenarios: [sc('Check in')], size: '1 point', waits_on: [], assumptions: [], not_in: [] },
    { title: 'Undo a check-in', screens: ['today'], elements: ['undo'], behavior: 'Undoes it.', ui: 'Today.', scenarios: [sc('Undo')], size: '1 point', waits_on: ['Check in for today'], assumptions: ['A2'], not_in: [] },
  ],
  out_of_scope: ['Accounts', 'Sync', 'Notifications'],
  ...more,
});

/** A concept project in points with its autopilot run done and its backlog seeded: { server, base, dir, f, agent }. */
async function streakConcept(t, { backlog = streakItems() } = {}) {
  const script = {
    scout: { markdown: '## Competitors\n\nStreaks.', sources: [], questions: ['How many days?', 'Undo?'] },
    concepts: { assumptions: [WEEK, UNDO], concepts: [concept] },
    draw: drawn,
    backlog,
  };
  const w = await world(t, { over: { repo: '.', kit: null, unit: 'points' }, script, deps: { packages: [conceptsHttpPackage] } });
  seedBacklog(w.dir);
  const made = await post(w.server, `/api/projects/${w.p}/features`, { brief: 'A daily streak app. No accounts.', size: 'concept', concept: { depth: 'shallow', market: false, primary: 'iphone/portrait' } });
  const base = `/api/projects/${w.p}/features/${made.json.record.id}`;
  assert.equal((await finished(w.server, (await post(w.server, `${base}/autopilot`)).json.job.id)).state, 'done');
  const started = await post(w.server, `${base}/backlog-items`, { n: 1 });
  assert.equal(started.status, 200, started.text);
  const job = await finished(w.server, started.json.job.id);
  assert.equal(job.state, 'done', job.error);
  return { ...w, base, f: made.json.record.id };
}

test('an autopilot assumption reaches the item it affects with its owner and disposition, and exclusions are on every item', async (t) => {
  const { server, base, agent } = await streakConcept(t);
  const call1 = agent.calls.find((c) => c.stage === 'backlog');
  assert.match(call1.prompt, /^## assumed\n.*"id":"A1".*How many days does Streak show/m, 'the agent names them by id');
  assert.match(call1.prompt, /^## size unit\nThe team sizes in points/m);
  const view = (await get(server, `${base}/backlog-items`)).json;
  const [open, checkIn, undo] = view.proposal.result.items;
  assert.equal(open.assumptions.length, 1);
  assert.equal(open.assumptions[0].text, 'How many days does Streak show? Show today and six prior local calendar days.');
  assert.equal(open.assumptions[0].disposition, 'default');
  assert.ok(open.assumptions[0].owner, 'it has an owner');
  assert.deepEqual(checkIn.assumptions, [], 'not on an item it does not affect');
  for (const item of [open, checkIn, undo]) {
    for (const left of ['Accounts', 'Sync', 'Notifications']) assert.ok(item.notIn.includes(left), `${item.title} lists ${left} under Not in this item`);
  }
  assert.ok(open.notIn.includes('Editing past days'), 'and keeps its own');
  assert.deepEqual([open.size, checkIn.size, undo.size], ['2 points', '1 point', '1 point'], 'in the team\'s unit');
});

test('a size not in the team\'s unit is sent back to the agent', async (t) => {
  let calls = 0;
  const backlog = () => (++calls === 1 ? streakItems({ items: streakItems().items.map((x) => ({ ...x, size: '1 day' })) }) : streakItems());
  const { server, base, agent } = await streakConcept(t, { backlog });
  const asks = agent.calls.filter((c) => c.stage === 'backlog');
  assert.ok(asks.length >= 2);
  assert.match(asks.at(-1).prompt, /size it in points/);
  assert.equal((await get(server, `${base}/backlog-items`)).json.proposal.result.items[0].size, '2 points');
});

test('a blocker holds its item: Needs decision, a D-01 question, the folder\'s check passes', async (t) => {
  const { server, base, dir } = await streakConcept(t);
  let view = (await get(server, `${base}/backlog-items`)).json;
  const { job } = view.proposal;
  assert.equal(view.proposal.held, 0);
  const held = await post(server, `${base}/backlog-items/edit`, { job, i: 2, item: { disposition: { at: 0, to: 'decision' } } });
  assert.equal(held.status, 200, held.text);
  view = held.json;
  assert.equal(view.proposal.result.items[2].assumptions[0].disposition, 'decision');
  assert.equal(view.proposal.result.items[2].edited, undefined, 'a disposition is a decision, not an edit');
  assert.equal(view.proposal.held, 1, 'the footer says one item will be held');

  const wrote = await post(server, `${base}/backlog-items/write`, { job });
  assert.equal(wrote.status, 200, wrote.text);
  assert.deepEqual(wrote.json.items.map((x) => [x.title, x.status]), [['Open Streak and see this week', 'Queued'], ['Check in for today', 'Queued'], ['Undo a check-in', 'Needs decision']]);
  const undoId = wrote.json.items[2].id;
  assert.match(read(dir, 'BACKLOG.md'), new RegExp(`\\| Undo a check-in \\| New features \\| Enhancement \\| Needs decision \\|`));
  const item = read(dir, 'work', undoId, 'item.md');
  assert.match(item, /## Desired behavior\n\nNeeds decision: Until when can a check-in be undone\? Owner: [^.]+\. Answer it in decisions\/D-01\.md before this item is built\./);
  assert.match(item, /- Until when can a check-in be undone\? Only on the same day\. Owner: [^.]+\. Needs a decision/);
  const d01 = read(dir, 'work', undoId, 'decisions', 'D-01.md');
  assert.match(d01, /^# D-01: Until when can a check-in be undone\?\n\nStatus: Open\n\n## Question\n/);
  assert.match(d01, /- A: Keep the assumption\. Only on the same day\./);
  assert.match(d01, /- B: Another answer\./);
  assert.match(d01, /Recommendation: A\./);
  assert.ok(!fs.existsSync(path.join(dir, 'work', wrote.json.items[0].id, 'decisions')), 'an item with no blocker has no question');
  // The dependency is named by ID.
  assert.match(item, new RegExp(`- Waits on: ${wrote.json.items[1].id} Check in for today`));
  assert.match(check(dir), /OK: 3 items/);
});

test('the spec link opens the spec as it was at the item\'s revision after a later spec edit', async (t) => {
  const { server, base, dir, f } = await streakConcept(t);
  const view = (await get(server, `${base}/backlog-items`)).json;
  const { job, revision } = view.proposal;
  const before = await get(server, `${base}/backlog-items/spec?job=${job}`);
  assert.equal(before.status, 200, before.text);
  assert.match(before.text, /Today and the six days before it/);
  const wrote = await post(server, `${base}/backlog-items/write`, { job });
  assert.equal(wrote.status, 200, wrote.text);
  const id = wrote.json.items[0].id;
  const item = read(dir, 'work', id, 'item.md');
  const link = new RegExp(`- Spec revision: ${revision} \\(\\[(docs/[^\\]]+/spec\\.md)\\]\\(\\.\\./\\.\\./(docs/[^)]+/spec\\.md)\\), the spec as it was at this revision\\)`).exec(item);
  assert.ok(link, item);
  assert.equal(link[1], link[2]);
  // The concept's spec is revised afterward (as Ask's change does).
  const specFile = path.join(dir, '.playout', 'features', f, 'autopilot', 'concepts', '1', 'spec.md');
  fs.writeFileSync(specFile, `${read(specFile)}\n\n### streak-count\nA new count.`);
  assert.doesNotMatch(read(dir, ...link[1].split('/')), /streak-count/, 'the linked copy is the spec at its revision');
  const opened = await get(server, `${base}/backlog-items/spec?item=${id}`);
  assert.equal(opened.status, 200, opened.text);
  assert.match(opened.text, new RegExp(`at spec revision ${revision}`));
  assert.match(opened.text, /Today and the six days before it/);
  assert.doesNotMatch(opened.text, /streak-count/);
  // The record keeps where the copy is.
  assert.equal(readRecord(dir, f).backlogItems[0].spec, link[1]);
  // A proposal made before the edit is now out of date, and is not written.
  const again = await post(server, `${base}/backlog-items`, { n: 1 });
  await finished(server, again.json.job.id);
  const fresh = (await get(server, `${base}/backlog-items`)).json.proposal;
  assert.notEqual(fresh.revision, revision);
  fs.writeFileSync(specFile, `${read(specFile)}\n\nOne more line.`);
  assert.equal((await get(server, `${base}/backlog-items`)).json.proposal.stale, true);
  assert.equal((await post(server, `${base}/backlog-items/write`, { job: fresh.job })).status, 409);
});

// ---------- a feature: the habit tracker ----------

const promptScenarios = (opts) => JSON.parse(/^## scenarios\n(.*)$/m.exec(opts.prompt)[1]);
const assumedOf = (opts) => JSON.parse(/^## assumed\n(.*)$/m.exec(opts.prompt)?.[1] ?? '[]');
const agentItem = (title, scenarios, more = {}) => ({ title, scenarios, screens: ['today'], behavior: `${title}.`, ui: 'Today.', waits_on: [], assumptions: [], not_in: [], ...more });

async function habit(t, { record = (r) => r, script, over = { repo: '.' } } = {}) {
  const w = await world(t, { over, script: { items: script } });
  seedBacklog(w.dir);
  const habitRecord = R.setSlice({ ...fixture(), id: w.f }, 'history', 2, lane).record;
  saveRecord(w.dir, record(habitRecord));
  return w;
}
async function propose(server, base) {
  const started = await post(server, `${base}/backlog-items`);
  assert.equal(started.status, 200, started.text);
  const job = await finished(server, started.json.job.id);
  assert.equal(job.state, 'done', job.error);
  return (await get(server, `${base}/backlog-items`)).json;
}

/** The habit record with one assumption that changes the build: accepted by Lane as the default (or left open). */
function withAssumption(accept) {
  return (record) => {
    const next = structuredClone(record);
    next.stage.decisions.settled = [...(next.stage.decisions.settled ?? []), { id: 'grace', text: 'A missed day keeps the streak once a week.', footing: 'assumed', changes_build: true }];
    if (!accept) return next;
    const key = R.assumptions(next).find((a) => a.text.startsWith('A missed day')).key;
    return R.decideAssumption(next, key, 'accept', null, lane).record;
  };
}

test('a feature\'s accepted assumption reaches the item it affects; footing lines do not run to a score of lines', async (t) => {
  const split = (opts) => {
    const ids = promptScenarios(opts).map((s) => s.id);
    const grace = assumedOf(opts).find((a) => a.text.startsWith('A missed day')).id;
    return { items: [
      agentItem('Check in on Today', ids.filter((id) => id !== 'missed-day')),
      agentItem('Handle a missed day', ['missed-day'], { assumptions: [grace] }),
    ] };
  };
  const { server, base } = await habit(t, { record: withAssumption(true), script: split });
  const view = await propose(server, base);
  const [first, missed] = view.proposal.result.items;
  assert.equal(missed.assumptions.length, 1);
  assert.deepEqual(
    { text: missed.assumptions[0].text, owner: missed.assumptions[0].owner, disposition: missed.assumptions[0].disposition, by: missed.assumptions[0].by },
    { text: 'A missed day keeps the streak once a week.', owner: 'Lane', disposition: 'default', by: 'Lane (product)' },
  );
  assert.ok(first.assumptions.every((a) => !a.text.startsWith('A missed day')));
  // The habit record holds a score of footing lines (drawn components, conventions, settled lines); they are the
  // project's footing, which the spec counts, not an item's: the agent is offered only the rest.
  assert.ok(first.assumptions.length <= 3, `${first.assumptions.length} assumptions on one item`);
});

test('a feature\'s assumption that changes the build and has no owner\'s decision holds the items it is placed on', async (t) => {
  let asked = null;
  const split = (opts) => {
    asked = assumedOf(opts);
    const ids = promptScenarios(opts).map((s) => s.id);
    const grace = asked.find((a) => a.needs_decision)?.id;
    return { items: [agentItem('Check in on Today', ids.filter((id) => id !== 'missed-day')), agentItem('Handle a missed day', ['missed-day'], { assumptions: grace ? [grace] : [] })] };
  };
  const { server, base, dir } = await habit(t, { record: withAssumption(false), script: split });
  const view = await propose(server, base);
  assert.ok(asked.some((a) => a.needs_decision), 'the agent is told which one needs a decision');
  assert.equal(view.proposal.result.items[1].assumptions[0].disposition, 'decision');
  assert.equal(view.proposal.held, 1);
  const wrote = await post(server, `${base}/backlog-items/write`, { job: view.proposal.job });
  assert.equal(wrote.status, 200, wrote.text);
  assert.equal(wrote.json.items[1].status, 'Needs decision');
  assert.ok(fs.existsSync(path.join(dir, 'work', wrote.json.items[1].id, 'decisions', 'D-01.md')));
  assert.match(check(dir), /OK: 3 items/);
});

test('accepting an assumption on one card accepts it on every card that carries it', async (t) => {
  const split = (opts) => {
    const ids = promptScenarios(opts).map((s) => s.id);
    const grace = assumedOf(opts).find((a) => a.needs_decision).id;
    return { items: [agentItem('Check in on Today', ids.filter((id) => id !== 'missed-day'), { assumptions: [grace] }), agentItem('Handle a missed day', ['missed-day'], { assumptions: [grace] })] };
  };
  const { server, base } = await habit(t, { record: withAssumption(false), script: split });
  const view = await propose(server, base);
  assert.equal(view.proposal.held, 2);
  const accepted = await post(server, `${base}/backlog-items/edit`, { job: view.proposal.job, i: 1, item: { disposition: { at: 0, to: 'default' } } });
  assert.equal(accepted.status, 200, accepted.text);
  const after = (await get(server, `${base}/backlog-items`)).json;
  assert.deepEqual(after.proposal.result.items.map((item) => item.assumptions.map((a) => a.disposition)), [['default'], ['default'], []], JSON.stringify(after.proposal.result.items.map((item) => item.assumptions)));
  assert.equal(after.proposal.held, 0);
});

test('a feature\'s sizes are in the team\'s unit from the work orders each item holds, and it waits only where its orders do', async (t) => {
  // Three items; the agent says the last waits on the second only for build order.
  const split = (opts) => {
    const ids = promptScenarios(opts).map((s) => s.id);
    assert.deepEqual([...ids].sort(), ['avoid-logging', 'check-in', 'frequency', 'missed-day', 'week-boundary']);
    return { items: [
      agentItem('Check in on Today', ['check-in']),
      agentItem('Log a habit to avoid', ['avoid-logging'], { waits_on: ['Check in on Today'] }),
      agentItem('Repeat a habit on some days', ['frequency', 'week-boundary', 'missed-day'], { waits_on: ['Log a habit to avoid'] }),
    ] };
  };
  const { server, base, dir } = await habit(t, { over: { repo: '.', unit: 'points' }, script: split });
  const view = await propose(server, base);
  const items = view.proposal.result.items;
  // The plan: app-shell (1) is the foundation every order waits on; check-in 0.5; avoid-logging 1; frequency 2,
  // week-boundary 0.5 and missed-day 1.5 wait in a chain; history 2.5 is the next slice.
  assert.deepEqual(items.map((x) => x.size), ['1.5 points', '1 point', '4 points', '2.5 points']);
  assert.deepEqual(items.map((x) => x.waits), [[], [0], [0], [0, 1, 2]], 'the app shell is built by the first item; build order alone is no wait');
  assert.match(view.proposal.result.sizeNote, /work orders each item holds/);
  assert.equal(readProject(dir).settings.unit, 'points');
});

test('a split whose work orders would make two items wait on each other is sent back to the agent', async (t) => {
  // missed-day's order waits on week-boundary's, in the second item, whose orders wait on the app shell the first
  // item builds: the two items would wait on each other, and nothing could be written until someone untangled it.
  let calls = 0;
  const split = (opts) => {
    calls++;
    const ids = promptScenarios(opts).map((s) => s.id);
    assert.ok(ids.includes('missed-day'));
    return calls === 1
      ? { items: [agentItem('Check in on Today', ['check-in', 'missed-day']), agentItem('Repeat a habit on some days', ['frequency', 'week-boundary']), agentItem('Log a habit to avoid', ['avoid-logging'])] }
      : { items: [agentItem('Check in on Today', ['check-in']), agentItem('Repeat a habit on some days', ['frequency', 'week-boundary', 'missed-day']), agentItem('Log a habit to avoid', ['avoid-logging'])] };
  };
  const { server, base, agent } = await habit(t, { over: { repo: '.', unit: 'points' }, script: split });
  const view = await propose(server, base);
  assert.equal(calls, 2, 'the crossing split was sent back');
  assert.match(agent.calls.at(-1).prompt, /waits on a later item/);
  assert.equal(view.proposal.result.note, undefined, 'the agent\'s second split is kept, not the fallback');
  assert.ok(view.problems.every((list) => !list.length), JSON.stringify(view.problems));
});

test('a written item\'s spec link reads only inside its backlog folder, not through a link that leads out of it', async (t) => {
  const { server, base, dir, f } = await streakConcept(t);
  const { job } = (await get(server, `${base}/backlog-items`)).json.proposal;
  const wrote = await post(server, `${base}/backlog-items/write`, { job });
  assert.equal(wrote.status, 200, wrote.text);
  const copy = readRecord(dir, f).backlogItems[0].spec;
  // The copy's folder is swapped for a link to a folder outside the backlog (as a cloned repository could ship it).
  const outside = fs.mkdtempSync(path.join(path.dirname(dir), 'outside-'));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  fs.writeFileSync(path.join(outside, 'spec.md'), 'A file of this machine outside the backlog folder.');
  const folder = path.join(dir, ...path.dirname(copy).split('/'));
  fs.rmSync(folder, { recursive: true, force: true });
  fs.symlinkSync(outside, folder, process.platform === 'win32' ? 'junction' : 'dir');
  const opened = await get(server, `${base}/backlog-items/spec?item=${wrote.json.items[0].id}`);
  assert.notEqual(opened.status, 200);
  assert.doesNotMatch(opened.text, /outside the backlog folder/);
});

test('a feature\'s spec copy is the spec at the proposal\'s revision, not an export left from before', async (t) => {
  const { server, base, dir, f } = await habit(t, { script: () => ({ items: [] }) });
  // out/spec.md is exported when a stage runs, not on every edit of the record, so it can lag behind the spec.
  const out = path.join(dir, '.playout', 'features', f, 'out');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'spec.md'), '# An export from an earlier revision\n\nNothing here is current.\n');
  const view = await propose(server, base);
  const shown = await get(server, `${base}/backlog-items/spec?job=${view.proposal.job}`);
  assert.equal(shown.status, 200, shown.text);
  assert.doesNotMatch(shown.text, /earlier revision/, 'a proposed card opens the spec as it is at its revision');
  const wrote = await post(server, `${base}/backlog-items/write`, { job: view.proposal.job });
  assert.equal(wrote.status, 200, wrote.text);
  const copy = readRecord(dir, f).backlogItems[0].spec;
  assert.doesNotMatch(read(dir, ...copy.split('/')), /earlier revision/);
  assert.match(read(dir, ...copy.split('/')), new RegExp(fixture().title));
});

test('an open question\'s decision file asks it once and offers what the spec does now as the default', async () => {
  const { assumptionDecision } = await import('../../src/server/concept-backlog.js');
  const text = assumptionDecision('D-01', { text: 'After westward travel, a check-in can be dated tomorrow. Should Today count it before that date arrives? The plan waits until then.', owner: 'Lane', disposition: 'decision', note: 'an open question' }, 'Handle new days');
  assert.match(text, /^# D-01: After westward travel, a check-in can be dated tomorrow\. Should Today count it before…\n/);
  assert.match(text, /## Question\n\nAfter westward travel, a check-in can be dated tomorrow\. Should Today count it before that date arrives\? The spec now: The plan waits until then\. Owner: Lane\./);
  assert.doesNotMatch(text, /Is this right/);
  assert.match(text, /- A: Keep what the spec does now\. The plan waits until then\. The item is built as written\./);
  const long = assumptionDecision('D-02', { text: 'When the person travels across several time zones in one day and checks in twice, which of the two calendar dates should the streak count?', owner: 'Lane', disposition: 'decision' }, 'X');
  assert.match(long.split('\n')[0], /^# D-02: .{20,90}…$/, 'a long question is cut at a word with an ellipsis, not a fresh question mark');
});
