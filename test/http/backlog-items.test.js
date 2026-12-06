// PL-528: every route ends in scoped backlog items on the feature's Backlog step. A feature with its spec and
// wireframes has its slice split into items by the agent run a concept's uses (one item per slice when no agent can),
// each with its scope; the person edits, drops and confirms; only then are rows and
// folders written, once, at their category's place in a categorized backlog, in a form the project's own check
// accepts (run here by the test, never by Playout). A concept and an accepted refactor use the same step.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { specScenarios } from '../../src/core/backlog-items.js';
import * as R from '../../src/core/record.js';
import { conceptsHttpPackage } from '../../src/server/concepts.js';
import { readProject, readRecord, saveRecord } from '../../src/server/store.js';
import { runFile } from '../../src/server/refactor-run.js';
import { call, finished, serve, world } from './helpers.test.js';

const post = (server, url, body = {}) => call(server, 'POST', url, { body });
const get = (server, url) => call(server, 'GET', url);
const fixture = () => JSON.parse(fs.readFileSync(new URL('../core/fixtures/habit-record.json', import.meta.url)));
const lane = { by: 'Lane', seat: 'product', at: '2026-12-04T08:00:00Z' };

// A categorized backlog with a finished row, as Playout's own BACKLOG.md is shaped.
const BACKLOG = [
  '# Habits backlog', '', '## How this works', '',
  '- Status is one of Queued, In progress, Needs decision, Done, Installed, Deployed.',
  '- Done, Installed and Deployed are finished.',
  '- No heading uses the words Plan or Steps.', '',
  '## Items', '',
  '| ID | Title | Category | Type | Status |', '| --- | --- | --- | --- | --- |',
  '| [PL-001](work/PL-001/) | Crash on open | Serious bugs | Bug | Queued |',
  '| [PL-002](work/PL-002/) | Typo on Today | Minor bugs | Bug | Queued |',
  '| [PL-003](work/PL-003/) | First release | New features | Bug | Done |', '',
].join('\n');
const bug = (id, title, category) => `# ${id}: ${title}\n\nBug\nCategory: ${category}\nServes: Habits\nChanges: Today/list\n\n## Current behavior\n\nIt breaks.\n\n## Desired behavior\n\nIt works.\n\n## Definition of done\n\n\`\`\`gherkin\nScenario: Works\n  Given the app\n  When I open it\n  Then it works\n\`\`\`\n`;

function seedBacklog(dir) {
  fs.writeFileSync(path.join(dir, 'BACKLOG.md'), BACKLOG);
  for (const [id, title, category] of [['PL-001', 'Crash on open', 'Serious bugs'], ['PL-002', 'Typo on Today', 'Minor bugs'], ['PL-003', 'First release', 'New features']]) {
    fs.mkdirSync(path.join(dir, 'work', id), { recursive: true });
    fs.writeFileSync(path.join(dir, 'work', id, 'item.md'), bug(id, title, category));
  }
  fs.copyFileSync(new URL('../../work/check.mjs', import.meta.url), path.join(dir, 'work', 'check.mjs'));
  fs.symlinkSync(path.resolve('src'), path.join(dir, 'src'), process.platform === 'win32' ? 'junction' : 'dir');
}
const check = (dir) => execFileSync(process.execPath, ['work/check.mjs'], { cwd: dir, encoding: 'utf8' });
const workFolders = (dir) => fs.readdirSync(path.join(dir, 'work')).sort();

// The slice's scenarios as the items prompt lists them: [{ id, name, given, when, then }].
const promptScenarios = (opts) => JSON.parse(/^## scenarios\n(.*)$/m.exec(opts.prompt)[1]);
const agentItem = (title, scenarios, more = {}) => ({ title, scenarios, screens: ['today'], behavior: `${title}.`, ui: 'Today.', size: '1 day', waits_on: [], assumptions: [], not_in: [], ...more });
// The stand-in agent keeps the whole slice as one item unless a test splits it.
const wholeSlice = (opts) => ({ items: [agentItem('Habit tracker', promptScenarios(opts).map((s) => s.id))] });

/** A feature with its spec and wireframes in two slices: the habit tracker with History moved to slice 2. */
async function feature(t, { record = (r) => r, over = { repo: '.' }, script = {} } = {}) {
  const w = await world(t, { over, script: { items: wholeSlice, ...script } });
  seedBacklog(w.dir);
  const habit = R.setSlice({ ...fixture(), id: w.f }, 'history', 2, lane).record;
  saveRecord(w.dir, record(habit));
  return w;
}

/** Proposes a feature's items, as its Backlog step does, and waits for the run to end: the job as it ended. */
async function propose(server, base) {
  const started = await post(server, `${base}/backlog-items`);
  assert.equal(started.status, 200, started.text);
  return finished(server, started.json.job.id);
}

test('a feature with its spec and wireframes proposes its items, each with its scope, and writes nothing', async (t) => {
  const { server, base, dir } = await feature(t);
  const before = await get(server, `${base}/backlog-items`);
  assert.equal(before.status, 200, before.text);
  assert.equal(before.json.route, 'feature');
  assert.equal(before.json.ready, true, before.json.why);
  assert.equal(before.json.proposal, null);
  const made = await propose(server, base);
  assert.equal(made.state, 'done', made.error);
  const view = (await get(server, `${base}/backlog-items`)).json;
  const { items } = view.proposal.result;
  assert.deepEqual(items.map((i) => i.title), ['Habit tracker', 'Habit tracker, slice 2']);
  assert.match(view.proposal.revision, /^[0-9a-f]{7}$/, 'the spec revision it was proposed from');
  assert.equal(view.proposal.revision, view.revision);
  for (const item of items) {
    assert.ok(item.size, 'a size');
    assert.ok(Array.isArray(item.waits) && Array.isArray(item.assumptions) && Array.isArray(item.notIn));
  }
  assert.deepEqual(items[1].waits, [0], 'the next slice waits on this one');
  // Nothing is written while the proposal is shown, nor when the person leaves without confirming.
  assert.equal(fs.readFileSync(path.join(dir, 'BACKLOG.md'), 'utf8'), BACKLOG);
  assert.deepEqual(workFolders(dir), ['PL-001', 'PL-002', 'PL-003', 'check.mjs']);
});

test('edit, drop and write: the kept items become rows at their category\'s place, the check passes, and they are written once', async (t) => {
  const { server, base, dir, deps } = await feature(t);
  await propose(server, base);
  const { job } = (await get(server, `${base}/backlog-items`)).json.proposal;
  const edited = await post(server, `${base}/backlog-items/edit`, { job, i: 0, item: { title: 'Check in on Today', notIn: 'Accounts\nSync' } });
  assert.equal(edited.status, 200, edited.text);
  assert.equal(edited.json.proposal.result.items[0].title, 'Check in on Today');
  assert.equal(edited.json.proposal.result.items[0].edited, true);
  // A title the backlog's own rule forbids is shown as a problem and refused at write.
  await post(server, `${base}/backlog-items/edit`, { job, i: 1, item: { title: 'Plan the history' } });
  const ruled = (await get(server, `${base}/backlog-items`)).json;
  assert.match(ruled.problems[1][0], /no heading with Plan/);
  assert.equal((await post(server, `${base}/backlog-items/write`, { job })).status, 409);
  assert.equal(fs.readFileSync(path.join(dir, 'BACKLOG.md'), 'utf8'), BACKLOG, 'nothing written');
  await post(server, `${base}/backlog-items/edit`, { job, i: 1, item: { title: 'Look back at a habit' } });

  const wrote = await post(server, `${base}/backlog-items/write`, { job });
  assert.equal(wrote.status, 200, wrote.text);
  assert.deepEqual(wrote.json.items.map((x) => [x.id, x.title]), [['PL-004', 'Check in on Today'], ['PL-005', 'Look back at a habit']]);
  const backlog = fs.readFileSync(path.join(dir, 'BACKLOG.md'), 'utf8');
  const order = [...backlog.matchAll(/^\| \[(PL-\d+)\]/gm)].map((m) => m[1]);
  assert.deepEqual(order, ['PL-001', 'PL-004', 'PL-005', 'PL-002', 'PL-003'], 'New features, after Serious bugs and before Minor bugs, above the finished row');
  assert.match(backlog, /\| \[PL-004\]\(work\/PL-004\/\) \| Check in on Today \| New features \| Enhancement \| Queued \|/);
  const first = fs.readFileSync(path.join(dir, 'work', 'PL-004', 'item.md'), 'utf8');
  assert.match(first, /^# PL-004: Check in on Today\n\nEnhancement\nCategory: New features\nBlocks: PL-005\nServes: Habit tracker\nChanges: Today\/screen\n\n## Desired behavior\n/);
  // The spec it names is in the folder, never an empty copy.
  const specFile = /spec `([^`]+)`/.exec(first)[1];
  assert.match(fs.readFileSync(path.join(dir, specFile), 'utf8'), /Check off a habit for today/);
  assert.match(first, /- Size: \d/);
  assert.match(first, /- Waits on: nothing, it works on its own/);
  assert.match(first, /- Not in this item: Accounts, Sync/);
  assert.match(first, new RegExp(`- Spec revision: ${ruled.revision}`));
  assert.match(first, /Scenario: Check off a habit for today\n {2}Given a person building habits has a habit due today/);
  const second = fs.readFileSync(path.join(dir, 'work', 'PL-005', 'item.md'), 'utf8');
  assert.match(second, /- Waits on: PL-004 Check in on Today/);
  assert.match(second, /Scenario: Looking back at a habit/);
  const wire = fs.readFileSync(path.join(dir, 'work', 'PL-004', 'wireframe.html'), 'utf8');
  assert.match(wire, /class="shot"/, 'the screens as Layout drew them');
  assert.doesNotMatch(wire, /<script|<img/i);
  assert.match(check(dir), /OK: 5 items/);
  // The record keeps what it wrote, with the spec revision.
  const record = readRecord(dir, (await get(server, base)).json.record.id);
  assert.deepEqual(record.backlogItems.map((x) => [x.item, x.revision]), [['PL-004', ruled.revision], ['PL-005', ruled.revision]]);
  assert.deepEqual(record.backlogItems[1].waits, ['PL-004']);
  assert.ok(record.backlogItems[0].scenarios.includes('check-in'));

  // Written once: after a restart, Write again adds nothing, and the step lists the two written items.
  await server.close();
  const again = await serve(t, { deps });
  const twice = await post(again, `${base}/backlog-items/write`, { job });
  assert.equal(twice.status, 409);
  assert.match(twice.json.error, /in the backlog already as PL-004, PL-005/);
  assert.deepEqual(workFolders(dir), ['PL-001', 'PL-002', 'PL-003', 'PL-004', 'PL-005', 'check.mjs']);
  const view = (await get(again, `${base}/backlog-items`)).json;
  assert.deepEqual(view.written.map((x) => [x.item, x.title, x.status]), [['PL-004', 'Check in on Today', 'Queued'], ['PL-005', 'Look back at a habit', 'Queued']]);
});

test('a dropped item is written nowhere, Cancel discards the proposal, and a stale proposal is refused', async (t) => {
  const { server, base, dir } = await feature(t);
  await propose(server, base);
  let { job } = (await get(server, `${base}/backlog-items`)).json.proposal;
  const discarded = await post(server, `${base}/backlog-items/discard`, { job });
  assert.equal(discarded.json.proposal, null, 'Cancel leaves no proposal');
  assert.equal(discarded.json.cancelled, true, 'and the step does not propose again on its own');
  await propose(server, base);
  ({ job } = (await get(server, `${base}/backlog-items`)).json.proposal);
  // The spec changes after the proposal: it is shown as out of date and not written.
  const f = (await get(server, base)).json.record.id;
  const changed = readRecord(dir, f);
  const [picked] = Object.keys(changed.choices);
  changed.choices[picked] = { ...changed.choices[picked], note: 'Only on the days it is due.' };
  saveRecord(dir, changed);
  const staleView = await get(server, `${base}/backlog-items`);
  assert.equal(staleView.json.proposal?.stale, true, staleView.text);
  const old = await post(server, `${base}/backlog-items/write`, { job });
  assert.equal(old.status, 409);
  assert.match(old.json.error, /The spec changed since these items were proposed/);
  await propose(server, base);
  ({ job } = (await get(server, `${base}/backlog-items`)).json.proposal);
  await post(server, `${base}/backlog-items/edit`, { job, i: 1, drop: true });
  const wrote = await post(server, `${base}/backlog-items/write`, { job });
  assert.equal(wrote.status, 200, wrote.text);
  assert.deepEqual(wrote.json.items.map((x) => x.title), ['Habit tracker']);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'BACKLOG.md'), 'utf8'), /slice 2/);
  assert.deepEqual(workFolders(dir), ['PL-001', 'PL-002', 'PL-003', 'PL-004', 'check.mjs']);
  const item = fs.readFileSync(path.join(dir, 'work', 'PL-004', 'item.md'), 'utf8');
  assert.doesNotMatch(item, /^Blocks:/m, 'it blocks nothing written');
  assert.match(check(dir), /OK: 4 items/);
});

test('a feature without its wireframes proposes nothing yet', async (t) => {
  const { server, base, dir } = await feature(t, { record: (r) => { const next = structuredClone(r); delete next.stage.layout; return next; } });
  const view = (await get(server, `${base}/backlog-items`)).json;
  assert.equal(view.ready, false);
  assert.match(view.why, /Layout/);
  assert.equal((await post(server, `${base}/backlog-items`)).status, 409);
  assert.equal(fs.readFileSync(path.join(dir, 'BACKLOG.md'), 'utf8'), BACKLOG);
});

test('a refactor reaches the same step only once it is accepted', async (t) => {
  const { server, base, dir, f } = await feature(t);
  fs.mkdirSync(path.dirname(runFile(dir, f)), { recursive: true });
  fs.writeFileSync(runFile(dir, f), JSON.stringify({ state: 'done', library: 'web' }));
  let view = (await get(server, `${base}/backlog-items`)).json;
  assert.equal(view.route, 'refactor');
  assert.equal(view.ready, false);
  assert.match(view.why, /Accept the refactor/);
  assert.equal((await post(server, `${base}/backlog-items`)).status, 409);
  fs.writeFileSync(runFile(dir, f), JSON.stringify({ state: 'done', library: 'web', accepted: { by: 'Lane', at: '2026-12-06T10:00:00Z' } }));
  view = (await get(server, `${base}/backlog-items`)).json;
  assert.equal(view.ready, true, view.why);
  assert.equal(view.category, 'UI/UX');
  assert.equal((await propose(server, base)).state, 'done');
  assert.equal((await get(server, `${base}/backlog-items`)).json.proposal.result.items.length, 2, 'proposed on the same item list');
});

test('a feature\'s slice is split by the agent run a concept uses: each item builds some of its scenarios and holds their work orders', async (t) => {
  const split = (opts) => {
    const ids = promptScenarios(opts).map((s) => s.id);
    const half = Math.ceil(ids.length / 2);
    return { items: [
      agentItem('Check in on Today', ids.slice(0, half), { not_in: ['Handle a missed day'] }),
      agentItem('Handle a missed day', ids.slice(half), { size: '2 days', waits_on: ['Check in on Today'] }),
    ] };
  };
  const { server, base, dir, f, agent } = await feature(t, { script: { items: split } });
  assert.equal((await propose(server, base)).state, 'done');
  const call = agent.calls.find((c) => c.stage === 'items');
  assert.ok(call, 'one agent run slices the feature');
  for (const block of ['scenarios', 'spec', 'screen today']) assert.match(call.prompt, new RegExp(`^## ${block}\\n`, 'm'), `given its ${block}`);
  const slice = specScenarios(readRecord(dir, f), readProject(dir).settings).now.map((s) => s.id);
  assert.ok(slice.length > 2 && !slice.includes('history'), 'the slice being built, without what waits for the next');
  assert.deepEqual(promptScenarios(call).map((s) => s.id), slice, 'the slice being built, scenario for scenario');

  const view = (await get(server, `${base}/backlog-items`)).json;
  assert.equal(view.proposal.result.note ?? null, null, 'no fallback note');
  const { items } = view.proposal.result;
  assert.deepEqual(items.map((i) => i.title), ['Check in on Today', 'Handle a missed day', 'Habit tracker, slice 2']);
  assert.deepEqual([...items[0].scenarios, ...items[1].scenarios].map((s) => s.id), slice, 'the spec\'s own scenarios, each in one item');
  assert.deepEqual(items.map((i) => i.waits), [[], [0], [0, 1]], 'the next slice waits on the whole slice');
  assert.equal(items[1].size, '2 days');

  const wrote = await post(server, `${base}/backlog-items/write`, { job: view.proposal.job });
  assert.equal(wrote.status, 200, wrote.text);
  assert.deepEqual(wrote.json.items.map((x) => x.id), ['PL-004', 'PL-005', 'PL-006']);
  assert.match(check(dir), /OK: 6 items/);
  assert.match(fs.readFileSync(path.join(dir, 'work', 'PL-005', 'item.md'), 'utf8'), /- Waits on: PL-004 Check in on Today/);
  // Work orders come from the items: each order of the slice belongs to the one item that builds its scenario.
  const { renderBacklog } = await import('../../src/core/render.js');
  const record = readRecord(dir, f);
  const out = renderBacklog(record, readProject(dir).settings);
  const claimed = out.items.flatMap((x) => x.work_orders);
  assert.equal(new Set(claimed).size, claimed.length, 'no order in two items');
  assert.deepEqual(out.work_orders.filter((o) => o.scenario && !claimed.includes(o.id)), [], 'every scenario\'s order is in an item');
  assert.deepEqual(out.items[2].work_orders, record.stage.plan.orders.filter((o) => o.scenario === 'history').map((o) => o.id), 'the next slice\'s item holds its order');
  assert.ok(out.items[0].work_orders.length && out.items[1].work_orders.length, 'both items hold orders');
});

test('when no agent can slice it, a feature proposes one item per slice and says so', async (t) => {
  const { server, base } = await feature(t, { script: { items: { ok: false, error: 'claude is not installed', usage: {} } } });
  assert.equal((await propose(server, base)).state, 'done');
  const { proposal } = (await get(server, `${base}/backlog-items`)).json;
  assert.deepEqual(proposal.result.items.map((i) => i.title), ['Habit tracker', 'Habit tracker, slice 2']);
  assert.match(proposal.result.note, /^The agent did not split the slice, so these are one item per slice from Scope/);
  assert.match(proposal.result.why, /claude is not installed/, 'the owner is told why');
});

test('an agent reply that leaves a scenario out, or puts one in two items, is not taken', async (t) => {
  const bad = (opts) => { const ids = promptScenarios(opts).map((s) => s.id); return { items: [agentItem('Most of it', ids.slice(1)), agentItem('Again', ids.slice(1, 2))] }; };
  const { server, base, agent } = await feature(t, { script: { items: bad } });
  assert.equal((await propose(server, base)).state, 'done');
  const repair = agent.calls.filter((c) => c.stage === 'items').at(-1).prompt;
  assert.match(repair, /is in no item/);
  assert.match(repair, /is in two items/);
  const { proposal } = (await get(server, `${base}/backlog-items`)).json;
  assert.match(proposal.result.note, /one item per slice/, 'it falls back, and says so');
});

test('a proposal run is named for what it proposes from and opens the Backlog step, where its items are', async () => {
  const { describeJob } = await import('../../src/server/activity.js');
  const feature = describeJob({ kind: 'backlog', project: 'habits', feature: 'f1', stage: 'backlog', request: { stage: 'backlog' } });
  assert.equal(feature.label, 'Proposing backlog items from the spec');
  assert.equal(feature.open, '/p/habits/f/f1/backlog');
  const concept = describeJob({ kind: 'backlog', project: 'habits', feature: 'f1', stage: 'backlog', request: { stage: 'backlog', n: 2 } });
  assert.equal(concept.label, 'Making a backlog from concept 2');
  assert.equal(concept.open, '/p/habits/f/f1/backlog');
});

test('agent text cannot add a heading, a fence or a table cell to an item', async () => {
  const { itemText, formProblem } = await import('../../src/server/concept-backlog.js');
  const { itemProblems } = await import('../../src/core/backlog-items.js');
  const item = {
    title: 'Check in', screens: [], elements: [],
    behavior: 'Checks in.\n## Injected\nUnder it.\n===\nAnd this\n---\n```\nfenced', ui: 'Plain\n  ~~~\nLine\n-----',
    scenarios: [{ name: 'One ``` two', given: ['a\n## b'], when: ['c'], then: ['d'] }],
  };
  const text = itemText('PL-9', item, { screens: [], from: 'From the feature X.', scope: { size: '1 day\n## Size', waits: [], assumptions: ['x\n# y'], notIn: ['z'], revision: 'abc1234' } });
  assert.equal(formProblem(text, item), null, text);
  const lines = text.split('\n');
  assert.deepEqual(lines.filter((l) => /^ {0,3}#{1,6}\s/.test(l)), ['# PL-9: Check in', '## Desired behavior', '## Desired user experience and UI', '## Definition of done']);
  // A line of = or - under a line of text makes that line a heading in Markdown.
  assert.deepEqual(lines.filter((l, i) => /^ {0,3}(=+|-+)\s*$/.test(l) && lines[i - 1]?.trim()), [], 'no setext heading');
  assert.equal(lines.filter((l) => /^ {0,3}(`{3,}|~{3,})/.test(l)).length, 4, 'only the two gherkin fences');
  assert.match(itemProblems({ title: 'A | B', scenarios: [{}] }).join(' '), /cannot have "\|"/);
});

// ---------- a concept on the same step ----------

const tokens = JSON.parse(fs.readFileSync(new URL('../core/fixtures/visual-directions.json', import.meta.url))).options[0].tokens;
const screens = [{ id: 'ledger', title: 'Ledger' }, { id: 'plan', title: 'Plan a purchase' }];
const concept = (name, wedge) => ({ name, pitch: `${name}.`, wedge, direction: { name: `${name} look`, tokens }, screens });
const drawn = {
  screens: [
    { id: 'ledger', html: '<html><head></head><body><h1 data-el="balance-today">$1,240.00</h1><ul data-el="day-list"><li>Rent</li></ul></body></html>' },
    { id: 'plan', html: '<html><head></head><body><input data-el="amount-field"><button data-el="try-button">Try it</button></body></html>' },
  ],
  spec: '## Ledger\n\n### balance-today\nEnding balance today.\n\n### day-list\nOne row per day.\n\n## Plan a purchase\n\n### amount-field\nAmount.\n\n### try-button\nShows the ledger with it.',
};
const sc = (name) => ({ name, given: ['a ledger with rent of $1,000'], when: ['I open the ledger'], then: ['the balance reads $1,240.00'] });
const three = { items: [
  { title: 'See the balance today', screens: ['ledger'], elements: ['balance-today'], behavior: 'Shows the balance.', ui: 'Ledger.', scenarios: [sc('Balance today')], size: '1 day', waits_on: [], assumptions: ['A1'], not_in: ['Accounts'] },
  { title: 'See every day', screens: ['ledger'], elements: ['day-list'], behavior: 'Lists days.', ui: 'Ledger.', scenarios: [sc('Days')], size: '1 day', waits_on: ['See the balance today'], assumptions: [], not_in: [] },
  { title: 'Try a purchase', screens: ['plan'], elements: ['amount-field', 'try-button'], behavior: 'Tries one.', ui: 'Plan.', scenarios: [sc('Try')], size: '2 days', waits_on: ['See every day'], assumptions: [], not_in: [] },
] };

test('a concept proposes on the same step: retitle one, drop another, write two', async (t) => {
  const script = {
    scout: { markdown: '## Competitors\n\nYNAB.', sources: [], questions: [] },
    concepts: { assumptions: [{ question: 'When is rent due?', answer: 'On the 1st.', why: 'The brief says monthly rent.' }], concepts: [concept('Runway', 'Paycheck runway'), concept('Daybook', 'A daily money journal')] },
    draw: drawn,
    backlog: three,
  };
  const w = await world(t, { over: { repo: '.', kit: null }, script, deps: { packages: [conceptsHttpPackage] } });
  const { server, p, dir } = w;
  seedBacklog(dir);
  const made = await post(server, `/api/projects/${p}/features`, { brief: 'A personal finance app', size: 'concept', concept: { depth: 'shallow', market: false, primary: 'iphone/portrait' } });
  const base = `/api/projects/${p}/features/${made.json.record.id}`;
  assert.equal((await finished(server, (await post(server, `${base}/autopilot`)).json.job.id)).state, 'done');
  const route = (await get(server, `${base}/backlog-items`)).json;
  assert.equal(route.route, 'concept');
  assert.deepEqual(route.concepts.map((c) => [c.n, c.spec]), [[1, true], [2, true]]);
  const started = await post(server, `${base}/backlog-items`, { n: 1 });
  assert.equal(started.status, 200, started.text);
  assert.equal((await finished(server, started.json.job.id)).state, 'done');
  const view = (await get(server, `${base}/backlog-items`)).json;
  assert.equal(view.proposal.route, 'concept');
  assert.deepEqual(view.proposal.result.items.map((i) => i.waits), [[], [0], [1]], 'waits_on read as the items before');
  const { job } = view.proposal;
  await post(server, `${base}/backlog-items/edit`, { job, i: 0, item: { title: 'Show the balance today' } });
  await post(server, `${base}/backlog-items/edit`, { job, i: 1, drop: true });
  const wrote = await post(server, `${base}/backlog-items/write`, { job });
  assert.equal(wrote.status, 200, wrote.text);
  assert.deepEqual(wrote.json.items.map((x) => [x.id, x.title]), [['PL-004', 'Show the balance today'], ['PL-005', 'Try a purchase']]);
  const backlog = fs.readFileSync(path.join(dir, 'BACKLOG.md'), 'utf8');
  assert.doesNotMatch(backlog, /See every day/);
  assert.match(fs.readFileSync(path.join(dir, 'work', 'PL-005', 'item.md'), 'utf8'), /- Waits on: See every day \(not in this backlog\)/);
  assert.match(fs.readFileSync(path.join(dir, 'work', 'PL-004', 'item.md'), 'utf8'), /- Assumptions:\n {2}- When is rent due\? On the 1st\. Owner: [^.]+\. Accepted as the default \(autopilot's answer\)\./);
  assert.match(check(dir), /OK: 5 items/);
});
