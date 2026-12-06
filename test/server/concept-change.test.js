// PL-184: Ask changes one concept. One agent run reworks its screens and spec with the drawing workers' prompt and
// checks, bumps its revision and keeps the revision before for Undo; other concepts and failed changes stay as they were.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { demoHtml } from '../../src/core/autopilot.js';
import { affectedElements, changeConcept, planChange, undoChange } from '../../src/server/concept-change.js';
import { autopilotDir } from '../../src/server/autopilot.js';
import { runConceptApp } from '../../src/server/concept-app.js';
import { createFeature } from '../../src/server/pipeline.js';
import { openContext } from '../../src/server/stage.js';
import { makeFeature } from './helpers.js';

const LEDGER = '<!doctype html><html><body><h1 data-el="title">Runway</h1><p data-el="balance-today" style="font-size:16px">$1,240</p></body></html>';
const SPEC = '## Ledger\n\n### title\nThe name.\n\n### balance-today\nEnding balance for today.\n';
const bigger = {
  screens: [{ id: 'ledger', html: LEDGER.replace('font-size:16px', 'font-size:40px') }],
  spec: '## Ledger\n\n### title\nThe name.\n\n### balance-today\nEnding balance for today, at 40px: the biggest thing on the screen.\n',
};

async function threeConcepts(t, script) {
  const feature = await makeFeature(t, { over: { repo: null, kit: null }, script });
  const record = await createFeature(feature.dir, {
    brief: 'A personal finance app for people paid twice a month.', size: 'concept',
    concept: { depth: 'shallow', market: false, primary: 'iphone/portrait', autopilot: true }, deps: feature.deps,
  });
  const root = path.join(autopilotDir(feature.dir, record.id), 'concepts');
  for (const [n, name] of [[1, 'Runway'], [2, 'Daybook'], [3, 'What-if']]) {
    const c = path.join(root, String(n));
    fs.mkdirSync(path.join(c, 'screens'), { recursive: true });
    fs.writeFileSync(path.join(c, 'concept.json'), JSON.stringify({ id: name.toLowerCase(), name, pitch: 'p', wedge: 'w', direction: { name: `${name} look`, tokens: {} }, screens: [{ id: 'ledger', title: 'Ledger', file: 'screens/ledger.html' }], revision: 1 }));
    fs.writeFileSync(path.join(c, 'screens', 'ledger.html'), LEDGER);
    fs.writeFileSync(path.join(c, 'spec.md'), SPEC);
  }
  const events = [];
  const ctx = openContext(feature.dir, record.id, { deps: feature.deps, onEvent: (e) => events.push(e) });
  const files = (n) => Object.fromEntries(['concept.json', 'spec.md', 'screens/ledger.html'].map((f) => [f, fs.readFileSync(path.join(root, String(n), f), 'utf8')]));
  return { ...feature, id: record.id, ctx, events, root, files };
}

test('the elements a change touches are the picked one and those the request names', () => {
  const ids = ['title', 'balance-today', 'balance-week', 'add-expense'];
  assert.deepEqual(affectedElements('make today\'s balance bigger', ids, null), ['balance-today']);
  assert.deepEqual(affectedElements('make it red', ids, 'title'), ['title']);
  assert.deepEqual(affectedElements('show expenses as a list', ids, 'nope'), [], 'one word of two is not enough, and an unknown pick is dropped');
  assert.deepEqual(affectedElements('move the add expense button up', ids, 'title'), ['title', 'add-expense']);
});

test('a change reworks one concept with the drawing prompt and checks, bumps its revision and keeps the one before', async (t) => {
  const { ctx, dir, id, root, files, agent, events } = await threeConcepts(t, { draw: bigger });
  const untouched = [files(2), files(3)];
  const before = files(1);
  const plan = planChange(dir, id, '1', 'make today\'s balance bigger', null);
  assert.deepEqual(plan, { n: 1, name: 'Runway', els: ['balance-today'] });

  const result = await changeConcept(ctx, { ...plan, change: 'make today\'s balance bigger' });
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(result.result, { n: 1, revision: 2, els: ['balance-today'] });
  assert.equal(agent.calls.length, 1);
  assert.match(agent.calls[0].system, /### <data-el id>/, 'the drawing workers\' guidance');
  assert.match(agent.calls[0].system, /When you are given a `change`/);
  assert.match(agent.calls[0].prompt, /## change\nmake today's balance bigger/);
  assert.match(agent.calls[0].prompt, /## current screen ledger\n<!doctype html>/);
  assert.match(agent.calls[0].prompt, /## current spec\n## Ledger/);

  const now = files(1);
  assert.equal(JSON.parse(now['concept.json']).revision, 2);
  assert.match(now['screens/ledger.html'], /font-size:40px/);
  assert.match(now['spec.md'], /the biggest thing on the screen/);
  assert.deepEqual([files(2), files(3)], untouched, 'concepts 2 and 3 keep their files and revision');
  for (const [file, text] of Object.entries(before)) assert.equal(fs.readFileSync(path.join(root, '1', 'previous', file), 'utf8'), text);
  assert.ok(events.some((e) => e.text === 'Reworking Runway: balance-today'));

  assert.deepEqual(undoChange(dir, id, '1'), { n: 1, revision: 1 });
  assert.deepEqual(files(1), before, 'Undo restores the files of the revision before');
  assert.equal(fs.existsSync(path.join(root, '1', 'previous')), false);
  assert.equal(undoChange(dir, id, '1'), null, 'one Undo per change');
});

test('Undo after a change to a concept that had no spec.md removes the spec the change wrote', async (t) => {
  const { ctx, dir, id, root } = await threeConcepts(t, { draw: bigger });
  fs.rmSync(path.join(root, '1', 'spec.md'));
  const result = await changeConcept(ctx, { ...planChange(dir, id, '1', 'bigger balance today', null), change: 'x' });
  assert.equal(result.ok, true, result.error);
  assert.ok(fs.existsSync(path.join(root, '1', 'spec.md')));
  assert.deepEqual(undoChange(dir, id, '1'), { n: 1, revision: 1 });
  assert.equal(fs.existsSync(path.join(root, '1', 'spec.md')), false);
});

test('a change whose reply fails the drawing checks writes nothing and says it did not apply', async (t) => {
  const broken = { screens: [{ id: 'ledger', html: '<p data-el="balance-today">$1,240</p><b data-el="new-thing">x</b>' }], spec: '## Ledger\n\n### balance-today\nx' };
  const { ctx, dir, id, files } = await threeConcepts(t, { draw: broken });
  const before = [files(1), files(2), files(3)];
  const result = await changeConcept(ctx, { ...planChange(dir, id, '1', 'make it bigger', 'balance-today'), change: 'make it bigger' });
  assert.equal(result.ok, false);
  assert.match(result.error, /^The change did not apply: .*Runway is as it was\.$/);
  assert.deepEqual([files(1), files(2), files(3)], before);
});

test('a change only reaches concepts 1 to 3 inside the autopilot folder, and writes only the screens it lists', async (t) => {
  const sneaky = { ...bigger, screens: [...bigger.screens, { id: 'evil', html: '<p data-el="x">x</p>' }] };
  const { ctx, dir, id, root } = await threeConcepts(t, { draw: sneaky });
  for (const n of ['../1', '4', '0', '1/..']) assert.equal(planChange(dir, id, n, 'x', null), null, n);
  await changeConcept(ctx, { ...planChange(dir, id, '1', 'make the balance today bigger', null), change: 'x' });
  assert.deepEqual(fs.readdirSync(path.join(root, '1', 'screens')), ['ledger.html']);
  assert.deepEqual(fs.readdirSync(autopilotDir(dir, id)).sort(), ['concepts']);
});

// PL-186: a concept with a demo changes as a whole. PL-211: the screens and spec are changed first, then the demo is
// rebuilt from the changed screens as Make a demo builds it: the agent replies with the taps, never the whole page.
const APP = '<!doctype html><html><body><main data-screen="ledger"><h1 data-el="title">Runway</h1><p data-el="balance-today">$1,240</p></main><script>let n=0</script></body></html>';
const WEEKLY = '<!doctype html><html><body><h1 data-el="title">Runway</h1><p data-el="balance-today">$1,240</p><button data-el="week-toggle">Week</button></body></html>';
const weekly = {
  screens: [{ id: 'ledger', html: WEEKLY }],
  spec: '## Ledger\n\n### title\nThe name.\n\n### balance-today\nEnding balance for today.\n\n### week-toggle\nShows the weekly view: seven days of balances.\n',
};
const WIRING = { start: 'ledger', taps: [{ screen: 'ledger', el: 'week-toggle', set: [{ screen: 'ledger', el: 'balance-today', text: '$8,680 this week' }] }] };
const withDemo = { draw: weekly, app: WIRING };
const LEDGER_SCREEN = { id: 'ledger', title: 'Ledger' };

test('PL-211: a change to a concept with a demo changes the screens and spec, then rebuilds the demo from them with only the taps asked for; Undo puts all three back', async (t) => {
  const { ctx, dir, id, root, files, agent, events } = await threeConcepts(t, withDemo);
  fs.mkdirSync(path.join(root, '1', 'app'));
  fs.writeFileSync(path.join(root, '1', 'app', 'index.html'), APP);
  const before = files(1);
  const plan = planChange(dir, id, '1', 'add a weekly view', null);
  const result = await changeConcept(ctx, { ...plan, change: 'add a weekly view' });
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(result.result, { n: 1, revision: 2, els: [], app: true });
  assert.deepEqual(agent.calls.map((c) => c.stage), ['draw', 'app'], 'the screens are changed, then the demo is wired');
  assert.doesNotMatch(agent.calls[0].system, /# Stage: app/, 'the change itself is a drawing run');
  assert.doesNotMatch(agent.calls[0].prompt, /current app|let n=0/, 'the built page is never sent to the agent');
  assert.doesNotMatch(agent.calls[0].prompt.split('## output shape')[1], /\bapp\b/, 'nor asked back');
  assert.match(agent.calls[1].prompt, /## screen ledger: Ledger\n<!doctype html>.*data-el="week-toggle"/, 'the demo is wired from the changed screen');
  assert.match(agent.calls[1].prompt, /## spec\n[\s\S]*### week-toggle/, 'and the changed spec');
  assert.doesNotMatch(agent.calls[1].prompt, /let n=0/, 'not from the page on disk');

  const app = () => fs.readFileSync(path.join(root, '1', 'app', 'index.html'), 'utf8');
  assert.equal(app(), demoHtml([{ ...LEDGER_SCREEN, html: WEEKLY }], WIRING, 'Runway'), 'Playout built the demo from the changed screens and the taps');
  assert.match(files(1)['spec.md'], /### week-toggle\nShows the weekly view/, 'the spec describes the weekly view');
  assert.match(files(1)['screens/ledger.html'], /data-el="week-toggle"/);
  assert.equal(JSON.parse(files(1)['concept.json']).revision, 2);
  assert.equal(fs.readFileSync(path.join(root, '1', 'previous', 'app', 'index.html'), 'utf8'), APP);
  assert.ok(events.some((e) => e.text === 'Reworking Runway and its prototype'));
  assert.ok(events.some((e) => e.text === 'Rebuilding the demo of Runway from the changed screens'));

  assert.deepEqual(undoChange(dir, id, '1'), { n: 1, revision: 1 });
  assert.deepEqual(files(1), before);
  assert.equal(app(), APP, 'Undo puts the prototype back exactly');
});

test('PL-234: a concept whose prototype predates PL-208, with no data-screen, changes without being sent back for it', async (t) => {
  const { ctx, dir, id, root, agent } = await threeConcepts(t, withDemo);
  fs.mkdirSync(path.join(root, '1', 'app'));
  fs.writeFileSync(path.join(root, '1', 'app', 'index.html'), APP.replace(' data-screen="ledger"', ''));
  const result = await changeConcept(ctx, { ...planChange(dir, id, '1', 'add a weekly view', null), change: 'add a weekly view' });
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(agent.calls.map((c) => c.stage), ['draw', 'app'], 'one reply each, none sent back');
  assert.doesNotMatch(agent.calls.map((c) => c.prompt).join('\n'), /data-screen/, 'nothing asks for data-screen');
  assert.equal(fs.readFileSync(path.join(root, '1', 'app', 'index.html'), 'utf8'), demoHtml([{ ...LEDGER_SCREEN, html: WEEKLY }], WIRING, 'Runway'));
});

// Review of PL-211: a big concept is changed in parts. Drawing gives each worker a few screens (PL-208) because a
// whole concept may not fit one reply; a change is asked for only the screens it touches, and the rest stay as drawn.
const PLAN = '<!doctype html><html><body><h1 data-el="plan-title">Plan</h1><p data-el="plan-total">$90</p></body></html>';
const PLAN_SPEC = '\n## Plan\n\n### plan-title\nThe heading.\n\n### plan-total\nWhat is planned.\n';
function twoScreens(root) {
  const c = path.join(root, '1');
  const concept = JSON.parse(fs.readFileSync(path.join(c, 'concept.json'), 'utf8'));
  concept.screens.push({ id: 'plan', title: 'Plan', file: 'screens/plan.html' });
  fs.writeFileSync(path.join(c, 'concept.json'), JSON.stringify(concept));
  fs.writeFileSync(path.join(c, 'screens', 'plan.html'), PLAN);
  fs.appendFileSync(path.join(c, 'spec.md'), PLAN_SPEC);
}

test('review of PL-211: a change is asked for only the screens it touches; the others stay as drawn and the demo is rebuilt from all of them', async (t) => {
  const onlyLedger = { screens: weekly.screens, spec: `${weekly.spec}${PLAN_SPEC}` }; // the plan screen is not returned
  const { ctx, dir, id, root, agent } = await threeConcepts(t, { draw: onlyLedger, app: { ...WIRING, taps: [...WIRING.taps, { screen: 'ledger', el: 'title', go: 'plan' }] } });
  twoScreens(root);
  fs.mkdirSync(path.join(root, '1', 'app'));
  fs.writeFileSync(path.join(root, '1', 'app', 'index.html'), APP);
  const result = await changeConcept(ctx, { ...planChange(dir, id, '1', 'add a weekly view', null), change: 'add a weekly view' });
  assert.equal(result.ok, true, result.error);
  assert.equal(agent.calls.filter((c) => c.stage === 'draw').length, 1, 'one reply with the touched screen was enough');
  assert.match(agent.calls[0].system, /Return only the screens the change touches/);
  assert.equal(fs.readFileSync(path.join(root, '1', 'screens', 'plan.html'), 'utf8'), PLAN, 'the screen it did not touch stays as drawn');
  assert.match(fs.readFileSync(path.join(root, '1', 'screens', 'ledger.html'), 'utf8'), /week-toggle/);
  assert.match(agent.calls[1].prompt, /## screen plan: Plan\n<!doctype html>.*plan-total/, 'the demo is wired from every screen, changed or not');
});

test('review of PL-211: a change whose spec drops a screen it did not return is sent back', async (t) => {
  const dropped = { screens: weekly.screens, spec: weekly.spec }; // no "## Plan" any more
  const { ctx, dir, id, root, files, agent } = await threeConcepts(t, { draw: dropped });
  twoScreens(root);
  const before = files(1);
  const result = await changeConcept(ctx, { ...planChange(dir, id, '1', 'add a weekly view', null), change: 'add a weekly view' });
  assert.equal(result.ok, false);
  assert.match(result.error, /## Plan/);
  assert.ok(agent.calls.length > 1, 'the check went back to the agent');
  assert.deepEqual(files(1), before);
});

test('PL-211: taps that miss the changed screens are sent back, and a demo that cannot be rebuilt leaves the screens, spec and demo as they were', async (t) => {
  const stale = { start: 'ledger', taps: [{ screen: 'ledger', el: 'weekly-view' }] }; // no such element on the changed screen
  const { ctx, dir, id, root, files, agent } = await threeConcepts(t, { draw: weekly, app: stale });
  fs.mkdirSync(path.join(root, '1', 'app'));
  fs.writeFileSync(path.join(root, '1', 'app', 'index.html'), APP);
  const before = files(1);
  const result = await changeConcept(ctx, { ...planChange(dir, id, '1', 'add a weekly view', null), change: 'add a weekly view' });
  assert.equal(result.ok, false);
  assert.match(result.error, /^The change did not apply: the demo could not be rebuilt from the changed screens: .*weekly-view.*Runway is as it was\. Its changed screens are kept, so trying again rebuilds only the demo\.$/);
  assert.ok(agent.calls.filter((c) => c.stage === 'app').length > 1, 'the check went back to the agent');
  assert.deepEqual(files(1), before);
  assert.equal(fs.readFileSync(path.join(root, '1', 'app', 'index.html'), 'utf8'), APP);
  assert.equal(fs.existsSync(path.join(root, '1', 'previous')), false);
});

test('a change never writes the prototype through a link out of the concept folder', async (t) => {
  const { ctx, dir, id, root, files, agent } = await threeConcepts(t, withDemo);
  const outside = fs.mkdtempSync(path.join(path.dirname(root), 'outside-'));
  fs.writeFileSync(path.join(outside, 'index.html'), APP);
  fs.symlinkSync(outside, path.join(root, '1', 'app'), process.platform === 'win32' ? 'junction' : 'dir');
  const before = files(1);
  const result = await changeConcept(ctx, { ...planChange(dir, id, '1', 'add a weekly view', null), change: 'add a weekly view' });
  assert.equal(result.ok, false);
  assert.match(result.error, /^The change did not apply: Playout does not write in concepts\/1\/app: it is a link/);
  assert.equal(agent.calls.length, 0, 'refused before any agent runs');
  assert.equal(fs.readFileSync(path.join(outside, 'index.html'), 'utf8'), APP, 'the file outside is untouched');
  assert.deepEqual(files(1), before);
});

test('PL-205: a concept whose screens or previous folder is a link out is refused; the outside folder is unchanged', async (t) => {
  for (const part of ['screens', 'previous']) {
    const outside = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'pl205-outside-'));
    t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
    fs.writeFileSync(path.join(outside, 'ledger.html'), 'outside');
    const { ctx, dir, id, root, agent } = await threeConcepts(t, { draw: bigger });
    if (part === 'screens') fs.cpSync(path.join(root, '1', 'screens'), outside, { recursive: true });
    fs.rmSync(path.join(root, '1', part), { recursive: true, force: true });
    fs.symlinkSync(outside, path.join(root, '1', part), process.platform === 'win32' ? 'junction' : 'dir');
    const before = fs.readFileSync(path.join(outside, 'ledger.html'), 'utf8');
    const result = await changeConcept(ctx, { ...planChange(dir, id, '1', 'make the balance today bigger', null), change: 'x' });
    assert.equal(result.ok, false, part);
    assert.match(result.error, new RegExp(`^The change did not apply: Playout does not write in concepts/1/${part}: it is a link`));
    assert.equal(agent.calls.length, 0, 'refused before the agent runs');
    assert.deepEqual(fs.readdirSync(outside), ['ledger.html']);
    assert.equal(fs.readFileSync(path.join(outside, 'ledger.html'), 'utf8'), before);
    if (part === 'previous') assert.equal(undoChange(dir, id, '1'), null, 'Undo does not read or write through the link either');
  }
});

test('PL-203: a change is written all-or-nothing: a disk failure partway leaves the concept as it was', async (t) => {
  const { ctx, dir, id, root, files } = await threeConcepts(t, { draw: bigger });
  const before = files(1);
  const write = fs.writeFileSync;
  t.mock.method(fs, 'writeFileSync', (file, ...rest) => {
    if (String(file).includes(`${path.sep}spec.md.`)) throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    return write(file, ...rest);
  });
  const result = await changeConcept(ctx, { ...planChange(dir, id, '1', 'make the balance today bigger', null), change: 'x' });
  t.mock.restoreAll();
  assert.equal(result.ok, false);
  assert.match(result.error, /^The change did not apply: ENOSPC.* Runway is as it was\.$/);
  assert.deepEqual(files(1), before, 'the screen written before the failure did not reach the concept');
  assert.deepEqual(fs.readdirSync(path.join(root, '1')).sort(), ['concept.json', 'screens', 'spec.md'], 'no previous/, no temp folder left');
});

test('PL-203: a change whose first reply fixes the page size is sent back, and the fixed reply is written', async (t) => {
  const fixedSize = { ...bigger, screens: [{ id: 'ledger', html: bigger.screens[0].html.replace('<html>', '<html><style>html, body { width: 402px; height: 874px }</style>') }] };
  const { ctx, dir, id, agent, files } = await threeConcepts(t, { draw: [fixedSize, bigger] });
  const result = await changeConcept(ctx, { ...planChange(dir, id, '1', 'make the balance today bigger', null), change: 'x' });
  assert.equal(result.ok, true, result.error);
  assert.equal(agent.calls.length, 2);
  assert.match(agent.calls[1].prompt, /remove width, height from html and body/);
  assert.doesNotMatch(files(1)['screens/ledger.html'], /402px/);
});

// Review of PL-205/PL-203: the swap into place and Undo are all-or-nothing too, not only the write to .next/.
const bigger48 = { ...bigger, screens: [{ id: 'ledger', html: LEDGER.replace('font-size:16px', 'font-size:48px') }], spec: `${bigger.spec}\nNow 48px.\n` };
const failRename = (t, ending) => {
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (String(from).endsWith(ending)) throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
    return rename(from, to);
  });
  const cp = fs.cpSync;
  t.mock.method(fs, 'cpSync', (from, to, ...rest) => {
    if (String(from).endsWith(ending)) throw Object.assign(new Error('EPERM: operation not permitted, copyfile'), { code: 'EPERM' });
    return cp(from, to, ...rest);
  });
};

test('review: a swap that fails partway puts the concept back, keeps the last Undo, and leaves no .next/', async (t) => {
  const { ctx, dir, id, root, files } = await threeConcepts(t, { draw: [bigger, bigger48] });
  const original = files(1);
  assert.equal((await changeConcept(ctx, { ...planChange(dir, id, '1', 'make the balance today bigger', null), change: 'x' })).ok, true);
  const changed = files(1);
  failRename(t, `${path.sep}.next${path.sep}spec.md`); // the new spec cannot be moved in, after the new screens were
  const result = await changeConcept(ctx, { ...planChange(dir, id, '1', 'make the balance today bigger', null), change: 'y' });
  t.mock.restoreAll();
  assert.equal(result.ok, false);
  assert.match(result.error, /^The change did not apply: EPERM.* Runway is as it was\.$/);
  assert.deepEqual(files(1), changed, 'the concept is whole, as it was before this change');
  assert.deepEqual(fs.readdirSync(path.join(root, '1')).sort(), ['concept.json', 'previous', 'screens', 'spec.md'], 'no .next/ left');
  assert.deepEqual(undoChange(dir, id, '1'), { n: 1, revision: 1 }, 'the change before can still be undone');
  assert.deepEqual(files(1), original);
});

test('review: Undo that fails partway leaves the changed concept whole, and can run again', async (t) => {
  const { ctx, dir, id, root, files } = await threeConcepts(t, { draw: bigger });
  const original = files(1);
  assert.equal((await changeConcept(ctx, { ...planChange(dir, id, '1', 'make the balance today bigger', null), change: 'x' })).ok, true);
  const changed = files(1);
  failRename(t, `${path.sep}previous${path.sep}screens`);
  assert.throws(() => undoChange(dir, id, '1'), /EPERM/);
  t.mock.restoreAll();
  assert.deepEqual(files(1), changed);
  assert.deepEqual(fs.readdirSync(path.join(root, '1')).sort(), ['concept.json', 'previous', 'screens', 'spec.md'], 'no .next/ left');
  assert.deepEqual(undoChange(dir, id, '1'), { n: 1, revision: 1 });
  assert.deepEqual(files(1), original);
  assert.deepEqual(fs.readdirSync(path.join(root, '1')).sort(), ['concept.json', 'screens', 'spec.md']);
});

test('review: a concepts/ folder that is a link out is never changed or undone through', async (t) => {
  const outside = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'pl205-outside-'));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  const { ctx, dir, id, root, agent } = await threeConcepts(t, { draw: bigger });
  fs.cpSync(root, outside, { recursive: true });
  fs.mkdirSync(path.join(outside, '1', 'previous'));
  fs.cpSync(path.join(outside, '1', 'concept.json'), path.join(outside, '1', 'previous', 'concept.json'));
  fs.rmSync(root, { recursive: true, force: true });
  fs.symlinkSync(outside, root, process.platform === 'win32' ? 'junction' : 'dir');
  const before = fs.readdirSync(outside, { recursive: true }).sort();
  const result = await changeConcept(ctx, { ...planChange(dir, id, '1', 'make the balance today bigger', null), change: 'x' });
  assert.equal(result.ok, false);
  assert.match(result.error, /link/);
  assert.equal(agent.calls.length, 0);
  assert.equal(undoChange(dir, id, '1'), null);
  assert.deepEqual(fs.readdirSync(outside, { recursive: true }).sort(), before);
});

test('review of PL-186: a prototype change whose swap fails partway leaves the old prototype, screens and spec, and no .next/', async (t) => {
  const { ctx, dir, id, root, files } = await threeConcepts(t, withDemo);
  fs.mkdirSync(path.join(root, '1', 'app'));
  fs.writeFileSync(path.join(root, '1', 'app', 'index.html'), APP);
  fs.writeFileSync(path.join(root, '1', 'app', 'data.json'), '{"kept":true}');
  const before = files(1);
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (String(from).endsWith(`${path.sep}.next${path.sep}concept.json`)) throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
    return rename(from, to);
  });
  const result = await changeConcept(ctx, { ...planChange(dir, id, '1', 'add a weekly view', null), change: 'add a weekly view' });
  t.mock.restoreAll();
  assert.equal(result.ok, false);
  assert.match(result.error, /^The change did not apply: EPERM.* Runway is as it was\.$/);
  assert.deepEqual(files(1), before);
  assert.equal(fs.readFileSync(path.join(root, '1', 'app', 'index.html'), 'utf8'), APP, 'the old prototype is still there');
  assert.deepEqual(fs.readdirSync(path.join(root, '1')).sort(), ['app', 'concept.json', 'screens', 'spec.md'], 'no .next/ or previous/');
});

test('review of PL-186: Undo puts app/ back exactly, every file in it, and leaves no .next/ or previous/', async (t) => {
  const { ctx, dir, id, root } = await threeConcepts(t, withDemo);
  fs.mkdirSync(path.join(root, '1', 'app'));
  fs.writeFileSync(path.join(root, '1', 'app', 'index.html'), APP);
  fs.writeFileSync(path.join(root, '1', 'app', 'data.json'), '{"kept":true}');
  const tree = () => Object.fromEntries(fs.readdirSync(path.join(root, '1'), { recursive: true }).sort()
    .filter((f) => fs.statSync(path.join(root, '1', f)).isFile()).map((f) => [f, fs.readFileSync(path.join(root, '1', f), 'utf8')]));
  const before = tree();
  assert.equal((await changeConcept(ctx, { ...planChange(dir, id, '1', 'add a weekly view', null), change: 'add a weekly view' })).ok, true);
  assert.equal(fs.readFileSync(path.join(root, '1', 'app', 'data.json'), 'utf8'), '{"kept":true}', 'the change keeps what it does not rewrite');
  assert.deepEqual(undoChange(dir, id, '1'), { n: 1, revision: 1 });
  assert.deepEqual(tree(), before);
});

// PL-408: a change to a concept with a demo is two agent runs, the screens and then the demo's taps. When the rebuild
// fails, the screens reply that passed its checks is kept on this machine, so a retry repeats only the rebuild.
const STALE = { start: 'ledger', taps: [{ screen: 'ledger', el: 'weekly-view' }] }; // misses the changed screen
async function failedRebuild(t) {
  const rebuild = { works: false };
  const feature = await threeConcepts(t, { draw: weekly, app: () => (rebuild.works ? WIRING : STALE) });
  fs.mkdirSync(path.join(feature.root, '1', 'app'));
  fs.writeFileSync(path.join(feature.root, '1', 'app', 'index.html'), APP);
  const change = 'add a weekly view';
  const first = await changeConcept(feature.ctx, { ...planChange(feature.dir, feature.id, '1', change, null), change });
  assert.equal(first.ok, false);
  const draws = () => feature.agent.calls.filter((c) => c.stage === 'draw').length;
  assert.equal(draws(), 1);
  return { ...feature, rebuild, change, first, draws };
}

test('PL-408: a retry after the demo rebuild failed runs only the demo rebuild, from the screens already checked', async (t) => {
  const { ctx, dir, id, root, files, agent, events, rebuild, change, first, draws } = await failedRebuild(t);
  assert.match(first.error, /Runway is as it was\. Its changed screens are kept, so trying again rebuilds only the demo\.$/);
  assert.equal(JSON.parse(files(1)['concept.json']).revision, 1, 'nothing landed');
  assert.deepEqual(fs.readdirSync(autopilotDir(dir, id)).sort(), ['concepts'], 'nothing is kept in the repository');
  assert.equal(fs.existsSync(path.join(root, '1', '.next')), false);

  rebuild.works = true;
  const plan = planChange(dir, id, '1', change, null);
  assert.equal(plan.demoOnly, true, 'the job says only the demo is rebuilt');
  const apps = agent.calls.filter((c) => c.stage === 'app').length;
  const retry = await changeConcept(ctx, { ...plan, change });
  assert.equal(retry.ok, true, retry.error);
  assert.equal(draws(), 1, 'the screens were not asked for again');
  assert.equal(agent.calls.filter((c) => c.stage === 'app').length, apps + 1, 'only the demo was asked for');
  assert.match(agent.calls.at(-1).prompt, /## screen ledger: Ledger\n<!doctype html>.*data-el="week-toggle"/, 'from the kept changed screen');
  assert.ok(events.some((e) => e.text === 'Rebuilding only the demo of Runway: its changed screens were checked by the last try'));

  assert.equal(fs.readFileSync(path.join(root, '1', 'app', 'index.html'), 'utf8'), demoHtml([{ ...LEDGER_SCREEN, html: WEEKLY }], WIRING, 'Runway'));
  assert.match(files(1)['screens/ledger.html'], /data-el="week-toggle"/);
  assert.match(files(1)['spec.md'], /### week-toggle/);
  assert.equal(JSON.parse(files(1)['concept.json']).revision, 2);
  assert.equal(fs.readFileSync(path.join(root, '1', 'previous', 'app', 'index.html'), 'utf8'), APP, 'Undo still has the revision before');
  assert.equal(fs.existsSync(path.join(root, '1', '.next')), false, 'the swap finished whole');
  assert.equal(planChange(dir, id, '1', change, null).demoOnly, undefined, 'the kept reply went with the change that landed');
});

test('PL-408: the kept screens do not survive a different change, an Undo, Make a demo or an edit to the screens', async (t) => {
  const retried = async (feature) => {
    feature.rebuild.works = true;
    const plan = planChange(feature.dir, feature.id, '1', feature.change, null);
    assert.equal(plan.demoOnly, undefined);
    const result = await changeConcept(feature.ctx, { ...plan, change: feature.change });
    assert.equal(result.ok, true, result.error);
    assert.equal(feature.draws(), 2, 'the screens were asked for again');
  };

  await t.test('a different change', async (t) => {
    const feature = await failedRebuild(t);
    const other = 'add a weekly toggle';
    const plan = planChange(feature.dir, feature.id, '1', other, null);
    assert.equal(plan.demoOnly, undefined);
    await changeConcept(feature.ctx, { ...plan, change: other }); // fails at the rebuild again, with its own screens
    assert.equal(feature.draws(), 2);
    feature.rebuild.works = true;
    await retried({ ...feature, draws: () => feature.draws() - 1 });
  });

  await t.test('an edit to the screens since', async (t) => {
    const feature = await failedRebuild(t);
    fs.appendFileSync(path.join(feature.root, '1', 'screens', 'ledger.html'), '\n');
    await retried(feature);
  });

  await t.test('Make a demo', async (t) => {
    const feature = await failedRebuild(t);
    const folder = path.join(feature.root, '1');
    feature.rebuild.works = true;
    const concept = JSON.parse(fs.readFileSync(path.join(folder, 'concept.json'), 'utf8'));
    const made = await runConceptApp(feature.ctx, { n: 1, root: feature.root, folder, concept, screens: [{ ...LEDGER_SCREEN, html: LEDGER }], spec: SPEC });
    assert.equal(made.ok, false, 'the taps miss the drawn screen'); // whatever it built, it is the newer step
    await retried(feature);
  });

  await t.test('an Undo', async (t) => {
    const feature = await failedRebuild(t);
    feature.rebuild.works = true;
    const landed = await changeConcept(feature.ctx, { ...planChange(feature.dir, feature.id, '1', 'make it weekly', null), change: 'make it weekly' });
    assert.equal(landed.ok, true, landed.error);
    feature.rebuild.works = false;
    await changeConcept(feature.ctx, { ...planChange(feature.dir, feature.id, '1', feature.change, null), change: feature.change });
    assert.equal(planChange(feature.dir, feature.id, '1', feature.change, null).demoOnly, true);
    assert.ok(undoChange(feature.dir, feature.id, '1', feature.ctx.jobId ?? null));
    assert.equal(planChange(feature.dir, feature.id, '1', feature.change, null).demoOnly, undefined);
  });
});
