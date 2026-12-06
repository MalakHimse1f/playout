// PL-209: a concept change or Undo killed mid-swap is put back together when Playout starts, wholly old or wholly new,
// from the marker the swap writes before its first rename; .next/ is local only and never left behind; autopilot
// writes each concept through a temp folder renamed in whole; and a write never opens a file through a link.
//
// A kill is simulated, not done: after a chosen write inside the concept folder, every write anywhere fails, as
// nothing runs after a process is killed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { PROJECT_GITIGNORE, classifyProjectFile } from '../../src/core/project-files.js';
import { autopilotDir, readAutopilot, runAutopilot } from '../../src/server/autopilot.js';
import { writeDemo } from '../../src/server/concept-app.js';
import { changeConcept, planChange, recoverConcepts, undoChange } from '../../src/server/concept-change.js';
import { createFeature } from '../../src/server/pipeline.js';
import { openContext } from '../../src/server/stage.js';
import { addProject, writeFileAtomic } from '../../src/server/store.js';
import { serve } from '../http/helpers.test.js';
import { makeFeature, reply, tempDir } from './helpers.js';

const LEDGER = '<!doctype html><html><body><h1 data-el="title">Runway</h1><p data-el="balance-today">$1,240</p></body></html>';
const SPEC = '## Ledger\n\n### title\nThe name.\n\n### balance-today\nEnding balance for today.\n';
const APP = '<!doctype html><html><body><main data-screen="ledger"><h1 data-el="title">Runway</h1><p data-el="balance-today">$1,240</p></main><script>let n=0</script></body></html>';
const withToggle = (label) => ({
  screens: [{ id: 'ledger', html: `<!doctype html><html><body><h1 data-el="title">Runway</h1><p data-el="balance-today">$1,240</p><button data-el="week-toggle">${label}</button></body></html>` }],
  spec: `${SPEC}\n### week-toggle\nShows the weekly view: ${label}.\n`,
});
// PL-211: a change rebuilds the demo from the changed screens; the agent replies with the taps only.
const WIRING = { start: 'ledger', taps: [{ screen: 'ledger', el: 'week-toggle' }] };

/** A concept feature whose concept 1 has a prototype; `draw` is the agent's reply to each change, in turn. */
async function conceptWithApp(t, draw) {
  const feature = await makeFeature(t, { over: { repo: null, kit: null }, script: { draw, app: WIRING } });
  const record = await createFeature(feature.dir, {
    brief: 'A personal finance app for people paid twice a month.', size: 'concept',
    concept: { depth: 'shallow', market: false, primary: 'iphone/portrait', autopilot: true }, deps: feature.deps,
  });
  const root = path.join(autopilotDir(feature.dir, record.id), 'concepts');
  const folder = path.join(root, '1');
  fs.mkdirSync(path.join(folder, 'screens'), { recursive: true });
  fs.mkdirSync(path.join(folder, 'app'));
  fs.writeFileSync(path.join(folder, 'concept.json'), JSON.stringify({ id: 'runway', name: 'Runway', pitch: 'p', wedge: 'w', direction: { name: 'Runway look', tokens: {} }, screens: [{ id: 'ledger', title: 'Ledger', file: 'screens/ledger.html' }], revision: 1 }));
  fs.writeFileSync(path.join(folder, 'screens', 'ledger.html'), LEDGER);
  fs.writeFileSync(path.join(folder, 'spec.md'), SPEC);
  fs.writeFileSync(path.join(folder, 'app', 'index.html'), APP);
  fs.writeFileSync(path.join(folder, 'app', 'data.json'), '{"kept":true}');
  const ctx = openContext(feature.dir, record.id, { deps: feature.deps });
  const change = (words = 'add a weekly view') => changeConcept(ctx, { ...planChange(feature.dir, record.id, '1', words, null), change: words });
  return { ...feature, id: record.id, root, folder: fs.realpathSync.native(folder), change };
}

/** Every file in the folder, by its path with forward slashes; when Undo's change.json was written does not count. */
function tree(folder) {
  if (!fs.existsSync(folder)) return null;
  return Object.fromEntries(fs.readdirSync(folder, { recursive: true }).map((f) => f.replace(/\\/g, '/')).sort()
    .filter((f) => fs.statSync(path.join(folder, f)).isFile())
    .map((f) => {
      const text = fs.readFileSync(path.join(folder, f), 'utf8');
      if (f !== 'previous/change.json') return [f, text];
      const { at, ...meta } = JSON.parse(text);
      return [f, JSON.stringify({ ...meta, at: at ? 'when' : null })];
    }));
}

// fs.cpSync loads its implementation on first use, which keeps the fs functions it finds then: it is used once here,
// before any is replaced, so a simulated kill never stays in it for later tests.
{
  const warm = fs.mkdtempSync(path.join(os.tmpdir(), 'pl209-warm-'));
  fs.writeFileSync(path.join(warm, 'a'), 'a');
  fs.cpSync(path.join(warm, 'a'), path.join(warm, 'b'));
  fs.cpSync(warm, `${warm}-copy`, { recursive: true });
  fs.rmSync(warm, { recursive: true, force: true });
  fs.rmSync(`${warm}-copy`, { recursive: true, force: true });
}

const WRITES = ['renameSync', 'rmSync', 'writeFileSync', 'mkdirSync', 'cpSync', 'copyFileSync', 'unlinkSync', 'appendFileSync', 'rmdirSync', 'symlinkSync'];

/**
 * Playout "killed" once `after` writes inside `folder` have been made, or right after the write `afterOp` names: from
 * then on every write anywhere fails, the moves back and the clean-up included. Returns how many writes were made.
 */
function simulateKill(t, folder, { after = Infinity, afterOp = null } = {}) {
  const state = { count: 0, dead: false };
  const killed = (name) => Object.assign(new Error(`killed before ${name}`), { code: 'EKILLED' });
  for (const name of WRITES) {
    const real = fs[name];
    t.mock.method(fs, name, function (...args) {
      if (state.dead) throw killed(name);
      const mine = args.slice(0, 2).some((a) => typeof a === 'string' && a.startsWith(folder));
      if (mine && state.count >= after) { state.dead = true; throw killed(name); }
      const out = real.apply(this, args);
      if (mine) state.count += 1;
      if (mine && afterOp?.(name, args)) state.dead = true;
      return out;
    });
  }
  return state;
}

test('PL-209 Killed during a change: interrupted after the screens were swapped in but before app/, Playout starts with the concept wholly old or new and no .next/', async (t) => {
  const { dir, folder, change } = await conceptWithApp(t, withToggle('Week'));
  addProject(dir);
  const before = tree(folder);
  const screensIn = (name, [from]) => name === 'renameSync' && from.endsWith(`${path.sep}.next${path.sep}screens`);
  simulateKill(t, folder, { afterOp: screensIn });
  await change().catch(() => {});
  t.mock.restoreAll();
  assert.equal(fs.readFileSync(path.join(folder, 'screens', 'ledger.html'), 'utf8').includes('week-toggle'), true, 'the new screens were in');
  assert.equal(fs.readFileSync(path.join(folder, 'app', 'index.html'), 'utf8'), APP, 'the old app was still there: a mixed concept');

  const server = await serve(t); // Playout starts
  assert.deepEqual(tree(folder), before, 'the concept is byte-identical to the version before the change');
  assert.equal(fs.existsSync(path.join(folder, '.next')), false, 'no .next/ folder is left');
  assert.ok(server.printed.some((line) => /interrupted change to concept 1 .* put it back as it was\./.test(line)), server.printed.join('\n'));
});

test('PL-209: a change killed at any step of its swap is wholly old or wholly new once settled, and the last change\'s Undo survives a roll back', async (t) => {
  const { dir, id, folder, change } = await conceptWithApp(t, [withToggle('Week'), withToggle('Weekly')]);
  assert.equal((await change()).ok, true, 'a first change, so previous/ holds a revision to keep');
  const old = tree(folder);
  const snapshot = path.join(tempDir(t), 'concept-1');
  fs.cpSync(folder, snapshot, { recursive: true });
  const reset = () => { fs.rmSync(folder, { recursive: true, force: true }); fs.cpSync(snapshot, folder, { recursive: true }); };

  const whole = simulateKill(t, folder); // never killed: how many writes the change makes, and what it leaves
  assert.equal((await change('rename the toggle')).ok, true);
  t.mock.restoreAll();
  const changed = tree(folder);
  assert.notDeepEqual(changed, old);
  assert.ok(whole.count > 10, `the change makes ${whole.count} writes`);

  const seen = new Set();
  for (let k = 0; k <= whole.count; k++) {
    reset();
    simulateKill(t, folder, { after: k });
    await change('rename the toggle').catch(() => {});
    t.mock.restoreAll();
    const outcome = recoverConcepts(dir).find((r) => r.n === 1)?.outcome ?? 'nothing';
    seen.add(outcome);
    const now = tree(folder);
    assert.ok([JSON.stringify(old), JSON.stringify(changed)].includes(JSON.stringify(now)), `killed after write ${k} (${outcome}): a mixed concept\n${JSON.stringify(now, null, 1)}`);
    assert.equal(fs.existsSync(path.join(folder, '.next')), false, `killed after write ${k}: .next/ is left`);
  }
  assert.deepEqual([...seen].sort(), ['cleared', 'finished', 'nothing', 'rolled back'], 'every kind of interruption was met');

  reset(); // a rolled-back change keeps the change before it undoable
  simulateKill(t, folder, { afterOp: (name, [from]) => name === 'renameSync' && from.endsWith(`${path.sep}.next${path.sep}spec.md`) });
  await change('rename the toggle').catch(() => {});
  t.mock.restoreAll();
  assert.deepEqual(undoChange(dir, id, '1'), { n: 1, revision: 1 }, 'Undo settles the interrupted change first, then undoes the one before');
  assert.equal(fs.readFileSync(path.join(folder, 'app', 'index.html'), 'utf8'), APP);
  assert.equal(fs.existsSync(path.join(folder, '.next')), false);
});

test('PL-209: an Undo killed at any step is wholly undone or not at all once settled', async (t) => {
  const { dir, id, folder, change } = await conceptWithApp(t, withToggle('Week'));
  const original = tree(folder);
  assert.equal((await change()).ok, true);
  const changed = tree(folder);
  const snapshot = path.join(tempDir(t), 'concept-1');
  fs.cpSync(folder, snapshot, { recursive: true });
  const reset = () => { fs.rmSync(folder, { recursive: true, force: true }); fs.cpSync(snapshot, folder, { recursive: true }); };

  const whole = simulateKill(t, folder);
  assert.deepEqual(undoChange(dir, id, '1'), { n: 1, revision: 1 });
  t.mock.restoreAll();
  assert.deepEqual(tree(folder), original);

  for (let k = 0; k <= whole.count; k++) {
    reset();
    simulateKill(t, folder, { after: k });
    try { undoChange(dir, id, '1'); } catch { /* killed */ }
    t.mock.restoreAll();
    recoverConcepts(dir);
    const now = JSON.stringify(tree(folder));
    assert.ok([JSON.stringify(original), JSON.stringify(changed)].includes(now), `Undo killed after write ${k}: a mixed concept\n${now}`);
    assert.equal(fs.existsSync(path.join(folder, '.next')), false, `Undo killed after write ${k}: .next/ is left`);
  }
});

test('PL-209: a swap whose move back fails too keeps .next/ and its marker, says so, and the next start puts the concept back as it was', async (t) => {
  const { dir, id, folder, change } = await conceptWithApp(t, withToggle('Week'));
  const before = tree(folder);
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => {
    const refused = String(from).endsWith(`${path.sep}.next${path.sep}spec.md`) || String(to).endsWith(`${path.sep}.next${path.sep}screens`);
    if (refused) throw Object.assign(new Error('EIO: i/o error, rename'), { code: 'EIO' });
    return rename(from, to);
  });
  const result = await change();
  t.mock.restoreAll();
  assert.equal(result.ok, false);
  assert.match(result.error, /^The change did not apply: EIO.* Playout puts Runway back together, wholly as it was or wholly changed, when it next starts\.$/);
  assert.ok(fs.existsSync(path.join(folder, '.next', 'swap.json')), 'the marker stays: nothing is thrown away');
  assert.ok(fs.existsSync(path.join(folder, '.next', 'previous', 'screens', 'ledger.html')), 'the old screens are kept in .next/');
  assert.deepEqual(recoverConcepts(dir), [{ feature: id, n: 1, step: 'change', outcome: 'rolled back' }]);
  assert.deepEqual(tree(folder), before);
});

/** Writing the marker fails once, the `nth` time it is written from now on (an error, not a kill: Playout goes on). */
function failMarker(t, nth) {
  const write = fs.writeFileSync;
  let markers = 0;
  t.mock.method(fs, 'writeFileSync', function (file, ...rest) {
    if (String(file).includes(`${path.sep}.next${path.sep}swap.json.`) && ++markers === nth) {
      throw Object.assign(new Error('ENOSPC: no space left on device, open'), { code: 'ENOSPC' });
    }
    return write.call(this, file, ...rest);
  });
}

test('PL-209: a change whose marker cannot say "swapped" is still in, says so, and keeps the revision before for Undo', async (t) => {
  const { dir, id, folder, change } = await conceptWithApp(t, withToggle('Week'));
  const before = tree(folder);
  failMarker(t, 2); // "moving" is written, every rename is made, then "swapped" cannot be
  const result = await change();
  t.mock.restoreAll();
  assert.equal(result.ok, true, result.error);
  assert.match(fs.readFileSync(path.join(folder, 'screens', 'ledger.html'), 'utf8'), /week-toggle/);
  assert.deepEqual(recoverConcepts(dir), [{ feature: id, n: 1, step: 'change', outcome: 'finished' }]);
  assert.deepEqual(undoChange(dir, id, '1'), { n: 1, revision: 1 }, 'the revision before was kept, so the change can be undone');
  assert.deepEqual(tree(folder), before);
});

test('PL-209: an Undo whose marker cannot say "swapped" is still made and says so', async (t) => {
  const { dir, id, folder, change } = await conceptWithApp(t, withToggle('Week'));
  const original = tree(folder);
  assert.equal((await change()).ok, true);
  failMarker(t, 2);
  assert.deepEqual(undoChange(dir, id, '1'), { n: 1, revision: 1 }, 'Undo is made, not reported as refused');
  t.mock.restoreAll();
  assert.deepEqual(recoverConcepts(dir), [{ feature: id, n: 1, step: 'undo', outcome: 'finished' }]);
  assert.deepEqual(tree(folder), original);
});

test('PL-209: a marker Playout did not write (cut short, or a kind of its own) is left alone and the change and Undo refused, naming no local path', async (t) => {
  const { dir, id, folder, change } = await conceptWithApp(t, [withToggle('Week'), withToggle('Weekly')]);
  assert.equal((await change()).ok, true, 'a first change, so previous/ holds a revision to keep');
  const markers = [
    '{"kind":"change","moves":[["screens",".next/previous/screens"],[".next/scr',
    JSON.stringify({ kind: '__proto__', moves: [], state: 'swapped' }),
    JSON.stringify({ kind: 'constructor', moves: [], state: 'swapped' }),
    JSON.stringify({ kind: 'toString', moves: [['screens', 'undefined/screens']], state: 'moving' }),
  ];
  const refused = /An interrupted change, Undo or Make a demo left \.next\/swap\.json in a form Playout does not write, so it was left as it is\./;
  for (const text of markers) {
    fs.mkdirSync(path.join(folder, '.next'), { recursive: true });
    fs.writeFileSync(path.join(folder, '.next', 'swap.json'), text);
    const before = tree(folder);
    const result = await change('rename the toggle');
    assert.equal(result.ok, false, text);
    assert.match(result.error, refused, text);
    assert.equal(result.error.includes(path.dirname(dir)), false, `no local path: ${result.error}`);
    assert.throws(() => undoChange(dir, id, '1'), refused, text);
    assert.deepEqual(recoverConcepts(dir).map((r) => [r.n, refused.test(r.outcome)]), [[1, true]], text);
    assert.deepEqual(tree(folder), before, `nothing was touched: ${text}`);
    fs.rmSync(path.join(folder, '.next'), { recursive: true, force: true });
  }
});

test('PL-209: the copy into .next/ never writes through a link put there meanwhile', async (t) => {
  const { folder, change } = await conceptWithApp(t, withToggle('Week'));
  const before = tree(folder);
  const outside = path.join(tempDir(t), 'outside');
  fs.mkdirSync(outside);
  for (const file of ['spec.md', 'ledger.html', 'index.html']) fs.writeFileSync(path.join(outside, file), 'outside');
  const mkdir = fs.mkdirSync;
  let planted = false;
  t.mock.method(fs, 'mkdirSync', function (dir, ...rest) {
    const out = mkdir.call(this, dir, ...rest);
    // another program links files of its own in as soon as .next/ is made, before the concept is copied into it
    if (String(dir) === path.join(folder, '.next')) {
      mkdir(path.join(folder, '.next', 'screens'));
      mkdir(path.join(folder, '.next', 'app'));
      fs.linkSync(path.join(outside, 'spec.md'), path.join(folder, '.next', 'spec.md'));
      fs.linkSync(path.join(outside, 'ledger.html'), path.join(folder, '.next', 'screens', 'ledger.html'));
      fs.linkSync(path.join(outside, 'index.html'), path.join(folder, '.next', 'app', 'index.html'));
      planted = true;
    }
    return out;
  });
  const result = await change();
  t.mock.restoreAll();
  assert.equal(planted, true);
  for (const file of ['spec.md', 'ledger.html', 'index.html']) assert.equal(fs.readFileSync(path.join(outside, file), 'utf8'), 'outside', `the ${file} a link leads to is untouched`);
  assert.equal(result.ok, false);
  assert.match(result.error, /Runway is as it was\.$/);
  assert.deepEqual(tree(folder), before);
});

test('PL-211: Make a demo killed at any step of its swap is, once settled, wholly old with the change still undoable, or wholly rebuilt with no Undo', async (t) => {
  const { dir, id, root, folder, change } = await conceptWithApp(t, withToggle('Week'));
  assert.equal((await change()).ok, true, 'a change, so previous/ holds a revision Undo would put back');
  const old = tree(folder);
  const snapshot = path.join(tempDir(t), 'concept-1');
  fs.cpSync(folder, snapshot, { recursive: true });
  const reset = () => { fs.rmSync(folder, { recursive: true, force: true }); fs.cpSync(snapshot, folder, { recursive: true }); };
  const rebuild = () => writeDemo(autopilotDir(dir, id), path.join(root, '1'), '<!doctype html><p data-el="title">rebuilt</p>');

  const whole = simulateKill(t, folder); // never killed: how many writes the rebuild makes, and what it leaves
  rebuild();
  t.mock.restoreAll();
  const rebuilt = tree(folder);
  assert.equal(rebuilt['app/index.html'], '<!doctype html><p data-el="title">rebuilt</p>');
  assert.equal(rebuilt['app/data.json'], '{"kept":true}', 'the rest of app/ stays');
  assert.equal(Object.keys(rebuilt).some((f) => f.startsWith('previous/')), false, 'no previous/: Undo is not offered');
  assert.equal(undoChange(dir, id, '1'), null);

  const seen = new Set();
  for (let k = 0; k <= whole.count; k++) {
    reset();
    simulateKill(t, folder, { after: k });
    try { rebuild(); } catch { /* killed */ }
    t.mock.restoreAll();
    seen.add(recoverConcepts(dir).find((r) => r.n === 1)?.outcome ?? 'nothing');
    const now = JSON.stringify(tree(folder));
    assert.ok([JSON.stringify(old), JSON.stringify(rebuilt)].includes(now), `killed after write ${k}: a mixed concept\n${now}`);
    assert.equal(fs.existsSync(path.join(folder, '.next')), false, `killed after write ${k}: .next/ is left`);
    if (now === JSON.stringify(old)) assert.deepEqual(undoChange(dir, id, '1'), { n: 1, revision: 1 }, `killed after write ${k}: the change can still be undone`);
    else assert.equal(undoChange(dir, id, '1'), null, `killed after write ${k}: the rebuild is in, so there is no Undo to drop it`);
  }
  assert.ok(seen.has('rolled back') && seen.has('finished'), [...seen].join(', '));
});

// PL-407: the start-up line and the refusal name the kind of step whose swap was cut short: change, Undo or Make a demo.
const rebuildDemo = (dir, id, root) => writeDemo(autopilotDir(dir, id), path.join(root, '1'), '<!doctype html><p data-el="title">rebuilt</p>');

test('PL-407 Make a demo cut short: when Playout starts, the start-up line says an interrupted Make a demo was settled', async (t) => {
  const { dir, id, root, folder } = await conceptWithApp(t, withToggle('Week'));
  addProject(dir);
  const before = tree(folder);
  const oldAside = (name, [, to]) => name === 'renameSync' && String(to).endsWith(`${path.sep}.next${path.sep}old${path.sep}app`);
  simulateKill(t, folder, { afterOp: oldAside }); // the demo on screen went aside; the new one never came in
  try { rebuildDemo(dir, id, root); } catch { /* killed */ }
  t.mock.restoreAll();
  assert.equal(fs.existsSync(path.join(folder, 'app')), false, 'killed mid-swap: no app/ in place');

  const server = await serve(t); // Playout starts
  assert.deepEqual(tree(folder), before, 'the demo before is back');
  assert.ok(server.printed.includes(`Playout found an interrupted Make a demo of concept 1 in ${id} and put it back as it was.`), server.printed.join('\n'));
});

test('PL-407: a change, an Undo and Make a demo cut short are each named by their kind when Playout starts', async (t) => {
  const { dir, id, root, folder, change } = await conceptWithApp(t, [withToggle('Week'), withToggle('Weekly')]);
  addProject(dir);
  assert.equal((await change()).ok, true, 'a first change, so there is an Undo to make');
  const snapshot = path.join(tempDir(t), 'concept-1');
  fs.cpSync(folder, snapshot, { recursive: true });
  const reset = () => { fs.rmSync(folder, { recursive: true, force: true }); fs.cpSync(snapshot, folder, { recursive: true }); };
  const steps = [
    ['change', 'change to', () => change('rename the toggle')],
    ['undo', 'Undo of', () => undoChange(dir, id, '1')],
    ['demo', 'Make a demo of', () => rebuildDemo(dir, id, root)],
  ];
  const markerIn = (name, [, to]) => name === 'renameSync' && String(to).endsWith(`${path.sep}.next${path.sep}swap.json`);
  for (const [kind, named, run] of steps) {
    reset();
    simulateKill(t, folder, { afterOp: markerIn }); // killed right after the marker, before the first rename
    try { await run(); } catch { /* killed */ }
    t.mock.restoreAll();
    assert.equal(JSON.parse(fs.readFileSync(path.join(folder, '.next', 'swap.json'), 'utf8')).kind, kind, 'the marker records the kind of step');
    const server = await serve(t);
    assert.ok(server.printed.includes(`Playout found an interrupted ${named} concept 1 in ${id} and put it back as it was.`), `${kind}:\n${server.printed.join('\n')}`);
    await server.close();
    assert.equal(fs.existsSync(path.join(folder, '.next')), false, kind);
  }
});

test('PL-407: a refused marker is named by its kind when it has one Playout writes, and neutrally otherwise, an old one without a kind included', async (t) => {
  const { dir, id, folder, change } = await conceptWithApp(t, [withToggle('Week'), withToggle('Weekly')]);
  assert.equal((await change()).ok, true, 'a first change, so there is an Undo to refuse');
  const markers = [
    ['Make a demo', { kind: 'demo', moves: [['screens', '.next/old/screens'], ['../outside', 'app']], state: 'moving' }],
    ['Undo', { kind: 'undo', moves: [['spec.md', '../spec.md']], state: 'moving' }],
    ['change', { kind: 'change', moves: [], state: 'halfway' }],
    ['change, Undo or Make a demo', { moves: [['screens', '.next/previous/screens'], ['.next/screens', 'screens']], state: 'moving' }],
    ['change, Undo or Make a demo', { kind: 'toString', moves: [], state: 'swapped' }],
  ];
  for (const [named, marker] of markers) {
    fs.mkdirSync(path.join(folder, '.next'), { recursive: true });
    fs.writeFileSync(path.join(folder, '.next', 'swap.json'), JSON.stringify(marker));
    const before = tree(folder);
    const refusal = `An interrupted ${named} left .next/swap.json in a form Playout does not write, so it was left as it is.`;
    const result = await change('rename the toggle');
    assert.equal(result.error, `The change did not apply: ${refusal}`, named);
    assert.throws(() => undoChange(dir, id, '1'), (error) => error.message === refusal, named);
    const kind = Object.hasOwn({ demo: 1, undo: 1, change: 1 }, marker.kind) ? marker.kind : null;
    assert.deepEqual(recoverConcepts(dir), [{ feature: id, n: 1, step: kind, outcome: refusal }], named);
    assert.deepEqual(tree(folder), before, `nothing was touched: ${named}`);
    fs.rmSync(path.join(folder, '.next'), { recursive: true, force: true });
  }
  // A .next/ with no marker never reached its first rename: which step it was is not known, so it is named neutrally.
  fs.mkdirSync(path.join(folder, '.next', 'screens'), { recursive: true });
  assert.deepEqual(recoverConcepts(dir), [{ feature: id, n: 1, step: null, outcome: 'cleared' }]);
});

test('PL-407: a Make a demo cut short whose putting back the disk refuses at start-up is still named by its kind, and settled on the next start', async (t) => {
  const { dir, id, root, folder } = await conceptWithApp(t, withToggle('Week'));
  addProject(dir);
  const before = tree(folder);
  const oldAside = (name, [, to]) => name === 'renameSync' && String(to).endsWith(`${path.sep}.next${path.sep}old${path.sep}app`);
  simulateKill(t, folder, { afterOp: oldAside });
  try { rebuildDemo(dir, id, root); } catch { /* killed */ }
  t.mock.restoreAll();
  t.mock.method(fs, 'renameSync', () => { throw Object.assign(new Error('EIO: i/o error, rename'), { code: 'EIO' }); });
  const refused = recoverConcepts(dir);
  t.mock.restoreAll();
  assert.deepEqual(refused, [{ feature: id, n: 1, step: 'demo', outcome: 'EIO: i/o error, rename' }], 'the marker says Make a demo');
  assert.ok(fs.existsSync(path.join(folder, '.next', 'swap.json')), 'the marker stays for the next start');
  assert.deepEqual(recoverConcepts(dir), [{ feature: id, n: 1, step: 'demo', outcome: 'rolled back' }]);
  assert.deepEqual(tree(folder), before);
});

test('PL-209: .next/, its marker and autopilot\'s temp folders are local only: not canonical, and ignored by the .playout/.gitignore Playout offers', (t) => {
  const scratch = [
    'features/f/autopilot/concepts/1/.next/swap.json',
    'features/f/autopilot/concepts/1/.next/screens/ledger.html',
    'features/f/autopilot/concepts/1/.next/previous/concept.json',
    'features/f/autopilot/.drawing/.1.next/concept.json',
    'features/f/autopilot/.replaced/1/concept.json',
  ];
  for (const file of scratch) assert.equal(classifyProjectFile(file), 'local', file);
  assert.equal(classifyProjectFile('features/f/autopilot/concepts/1/previous/concept.json'), 'canonical', 'previous/ is kept for Undo, shared');
  const repo = tempDir(t);
  const git = (...args) => spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
  if (git('init', '-q').status !== 0) return t.skip('git is not available');
  fs.mkdirSync(path.join(repo, '.playout'));
  fs.writeFileSync(path.join(repo, '.playout', '.gitignore'), PROJECT_GITIGNORE);
  for (const file of scratch) assert.equal(git('check-ignore', '-q', '--no-index', `.playout/${file}`).status, 0, `${file} is ignored`);
  assert.equal(git('check-ignore', '-q', '--no-index', '.playout/features/f/autopilot/concepts/1/spec.md').status, 1, 'the concept itself is tracked');
});

test('PL-209: an autopilot run\'s swap of its concepts left halfway is rolled back or finished on start', async (t) => {
  const { dir, id } = await conceptWithApp(t, withToggle('Week'));
  const ap = autopilotDir(dir, id);
  const before = tree(path.join(ap, 'concepts'));
  // Killed after the last run's concepts went aside, before the new ones came in: they come back.
  fs.renameSync(path.join(ap, 'concepts'), path.join(ap, '.replaced'));
  fs.mkdirSync(path.join(ap, '.drawing', '1'), { recursive: true });
  fs.writeFileSync(path.join(ap, '.drawing', '1', 'concept.json'), '{"name":"New"}');
  assert.deepEqual(recoverConcepts(dir).map((r) => [r.n, r.outcome]), [[null, 'rolled back']]);
  assert.deepEqual(tree(path.join(ap, 'concepts')), before);
  assert.deepEqual(fs.readdirSync(ap).sort(), ['concepts'], 'no .replaced/ or .drawing/ left');
  // Killed after the new concepts came in, before the last run's were removed: the new ones stay.
  fs.cpSync(path.join(ap, 'concepts'), path.join(ap, '.replaced'), { recursive: true });
  fs.writeFileSync(path.join(ap, 'concepts', '1', 'spec.md'), 'new');
  assert.deepEqual(recoverConcepts(dir).map((r) => [r.n, r.outcome]), [[null, 'finished']]);
  assert.equal(fs.readFileSync(path.join(ap, 'concepts', '1', 'spec.md'), 'utf8'), 'new');
  assert.deepEqual(fs.readdirSync(ap).sort(), ['concepts']);
});

// Autopilot: each concept is written whole to a temp folder, then renamed in.
const TITLES = ['Ledger', 'Day detail', 'Settings'];
const SCREENS = TITLES.map((title) => ({ id: title.toLowerCase().replace(/[^a-z]+/g, '-'), title }));
const tokens = JSON.parse(fs.readFileSync(new URL('../core/fixtures/visual-directions.json', import.meta.url), 'utf8')).options[0].tokens;
const idea = (name) => ({ name, pitch: `${name}.`, wedge: `${name} wedge`, direction: { name: `${name} look`, tokens }, screens: SCREENS });
const drawFor = (opts) => {
  const list = JSON.parse(/^## draw these screens\n(.*)$/m.exec(opts.prompt)[1]);
  return {
    screens: list.map((s) => ({ id: s.id, html: `<!doctype html><html><body><h1 data-el="${s.id}-title">${s.title}</h1></body></html>` })),
    spec: list.map((s) => `## ${s.title}\n\nScrolls: no.\n\n### ${s.id}-title\nThe title.`).join('\n\n'),
  };
};

test('PL-209: autopilot writes each concept through a temp folder renamed in whole, so a failed save leaves no part of it', async (t) => {
  const script = {
    scout: { markdown: '## Competitors\n\nYNAB.', competitors: ['YNAB'], sources: [{ title: 'YNAB', ref: 'https://www.ynab.com' }], questions: [] },
    concepts: () => reply({ assumptions: [], concepts: [idea('Runway'), idea('Daybook')] }),
    draw: (opts) => reply(drawFor(opts)),
  };
  const feature = await makeFeature(t, { over: { repo: null, kit: null }, script });
  const record = await createFeature(feature.dir, {
    brief: 'A personal finance app.', size: 'concept', concept: { depth: 'shallow', market: false, primary: 'iphone/portrait', autopilot: true }, deps: feature.deps,
  });
  const write = fs.writeFileSync;
  t.mock.method(fs, 'writeFileSync', (file, ...rest) => {
    if (String(file).includes(`${path.sep}1${path.sep}spec.md.`) || String(file).includes(`${path.sep}.1.next${path.sep}spec.md.`)) {
      throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    }
    return write(file, ...rest);
  });
  const result = await runAutopilot(openContext(feature.dir, record.id, { deps: feature.deps }));
  t.mock.restoreAll();
  assert.equal(result.ok, true, result.error);
  const concepts = path.join(autopilotDir(feature.dir, record.id), 'concepts');
  assert.deepEqual(fs.readdirSync(concepts).sort(), ['2'], 'concept 1 could not be saved, and no part of it is there');
  assert.deepEqual(readAutopilot(feature.dir, record.id).concepts.map((c) => c.name), ['Daybook']);
  assert.deepEqual(fs.readdirSync(path.join(concepts, '2'), { recursive: true }).map((f) => f.replace(/\\/g, '/')).sort(), ['concept.json', 'screens', ...SCREENS.map((s) => `screens/${s.id}.html`), 'spec.md'].sort());
});

test('PL-209: a write never opens its file through a link: a link put at the temp file\'s name is not written through', async (t) => {
  const dir = tempDir(t);
  for (const kind of ['hard', 'symbolic']) {
    const outside = path.join(dir, `outside-${kind}.txt`);
    fs.writeFileSync(outside, 'outside');
    const target = path.join(dir, 'inside', `${kind}.txt`);
    const write = fs.writeFileSync;
    let planted = null;
    let refused = null;
    t.mock.method(fs, 'writeFileSync', function (file, ...rest) {
      if (!planted && String(file).startsWith(`${target}.`) && String(file).endsWith('.tmp')) {
        planted = String(file); // another program puts a link where Playout is about to open its temp file
        try { if (kind === 'hard') fs.linkSync(outside, planted); else fs.symlinkSync(outside, planted); } catch (error) { refused = error; }
      }
      return write.call(this, file, ...rest);
    });
    writeFileAtomic(target, 'new');
    t.mock.restoreAll();
    if (refused?.code === 'EPERM') { t.diagnostic(`${kind} links need privileges here: ${refused.message}`); continue; }
    assert.ifError(refused);
    assert.equal(fs.readFileSync(outside, 'utf8'), 'outside', `the file a ${kind} link leads to is untouched`);
    assert.equal(fs.readFileSync(target, 'utf8'), 'new');
  }
});
