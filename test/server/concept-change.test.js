// PL-184: Ask changes one concept. One agent run reworks its screens and spec with the drawing workers' prompt and
// checks, bumps its revision and keeps the revision before for Undo; other concepts and failed changes stay as they were.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { affectedElements, changeConcept, planChange, undoChange } from '../../src/server/concept-change.js';
import { autopilotDir } from '../../src/server/autopilot.js';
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

// PL-186: a concept with a working prototype changes as a whole, in the same one run.
const APP = '<!doctype html><html><body><h1 data-el="title">Runway</h1><p data-el="balance-today">$1,240</p><script>let n=0</script></body></html>';
const WEEKLY = '<!doctype html><html><body><h1 data-el="title">Runway</h1><p data-el="balance-today">$1,240</p><button data-el="week-toggle">Week</button></body></html>';
const weekly = {
  screens: [{ id: 'ledger', html: WEEKLY }],
  spec: '## Ledger\n\n### title\nThe name.\n\n### balance-today\nEnding balance for today.\n\n### week-toggle\nShows the weekly view: seven days of balances.\n',
  app: APP.replace('<script>', '<button data-el="week-toggle">Week</button><section data-el="weekly-view" hidden></section><script>'),
};

test('a change to a concept with a prototype updates the screens, spec and app together, and Undo puts all three back', async (t) => {
  const { ctx, dir, id, root, files, agent, events } = await threeConcepts(t, { draw: weekly });
  fs.mkdirSync(path.join(root, '1', 'app'));
  fs.writeFileSync(path.join(root, '1', 'app', 'index.html'), APP);
  const before = files(1);
  const plan = planChange(dir, id, '1', 'add a weekly view', null);
  const result = await changeConcept(ctx, { ...plan, change: 'add a weekly view' });
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(result.result, { n: 1, revision: 2, els: [], app: true });
  assert.equal(agent.calls.length, 1, 'one agent run');
  assert.match(agent.calls[0].system, /# Stage: app/, 'with the prototype guidance as well as the drawing one');
  assert.match(agent.calls[0].prompt, /## current app\n<!doctype html>.*<script>let n=0/);

  const app = () => fs.readFileSync(path.join(root, '1', 'app', 'index.html'), 'utf8');
  assert.equal(app(), weekly.app);
  assert.match(files(1)['spec.md'], /### week-toggle\nShows the weekly view/, 'the spec describes the weekly view');
  assert.match(files(1)['screens/ledger.html'], /data-el="week-toggle"/);
  assert.equal(JSON.parse(files(1)['concept.json']).revision, 2);
  assert.equal(fs.readFileSync(path.join(root, '1', 'previous', 'app', 'index.html'), 'utf8'), APP);
  assert.ok(events.some((e) => e.text === 'Reworking Runway and its prototype'));

  assert.deepEqual(undoChange(dir, id, '1'), { n: 1, revision: 1 });
  assert.deepEqual(files(1), before);
  assert.equal(app(), APP, 'Undo puts the prototype back exactly');
});

test('a prototype that misses an element of the new screens is sent back, and a failed change leaves all three as they were', async (t) => {
  const stale = { ...weekly, app: APP }; // the screens gained week-toggle, the app did not
  const { ctx, dir, id, root, files, agent } = await threeConcepts(t, { draw: stale });
  fs.mkdirSync(path.join(root, '1', 'app'));
  fs.writeFileSync(path.join(root, '1', 'app', 'index.html'), APP);
  const before = files(1);
  const result = await changeConcept(ctx, { ...planChange(dir, id, '1', 'add a weekly view', null), change: 'add a weekly view' });
  assert.equal(result.ok, false);
  assert.match(result.error, /missing: week-toggle.*Runway is as it was\./);
  assert.ok(agent.calls.length > 1, 'the check went back to the agent');
  assert.deepEqual(files(1), before);
  assert.equal(fs.readFileSync(path.join(root, '1', 'app', 'index.html'), 'utf8'), APP);
  assert.equal(fs.existsSync(path.join(root, '1', 'previous')), false);
});

test('a change never writes the prototype through a link out of the concept folder', async (t) => {
  const { ctx, dir, id, root, files, agent } = await threeConcepts(t, { draw: weekly });
  const outside = fs.mkdtempSync(path.join(path.dirname(root), 'outside-'));
  fs.writeFileSync(path.join(outside, 'index.html'), APP);
  fs.symlinkSync(outside, path.join(root, '1', 'app'));
  const before = files(1);
  const result = await changeConcept(ctx, { ...planChange(dir, id, '1', 'add a weekly view', null), change: 'add a weekly view' });
  assert.equal(result.ok, false);
  assert.match(result.error, /app\/ in the concept's folder is a link/);
  assert.equal(agent.calls.length, 0, 'refused before any agent runs');
  assert.equal(fs.readFileSync(path.join(outside, 'index.html'), 'utf8'), APP, 'the file outside is untouched');
  assert.deepEqual(files(1), before);
});
