import assert from 'node:assert/strict';
import { test } from 'node:test';

import { layoutRequestsPackage } from '../../src/server/layout-requests.js';
import { readRecord } from '../../src/server/store.js';
import { call, finished, world } from './helpers.test.js';

const post = (server, url, body) => call(server, 'POST', url, { body });
const section = (prompt, title) => JSON.parse(new RegExp(`^## ${title}\\n(.*)$`, 'm').exec(prompt)[1]);
const measured = async () => [{ states: 2, issues: [], notes: [] }];

/** A fake agent for the arrange stage: two versions of the screen it is given, each titled apart. */
function arrange(opts) {
  const screen = section(opts.prompt, 'screen');
  const version = (title) => {
    const next = structuredClone(screen);
    next.states[0].screen.nav.title = title;
    return { name: title, why: `${title} reads first.`, screen: next };
  };
  return { versions: [version('Name first'), version('Days first')] };
}

test('asking for arrangements keeps the drawing and adds versions of the same screen to compare', async (t) => {
  let seen = null;
  const agent = (opts) => { seen = opts.prompt; return arrange(opts); };
  const { server, base, dir, f } = await world(t, { ready: true, script: { arrange: agent }, deps: { packages: [layoutRequestsPackage], layoutMeasure: measured } });
  const before = readRecord(dir, f).stage.layout;

  const asked = await post(server, `${base}/arrange`, { screen: 'habit-form', target: 'iphone', state: 'portrait' });
  assert.equal(asked.status, 200, asked.text);
  assert.equal(asked.json.record.arrangements[0].state, 'working');
  const job = await finished(server, asked.json.job.id);
  assert.equal(job.state, 'done', JSON.stringify(job.error ?? job));

  assert.equal(section(seen, 'screen').id, 'habit-form', 'the agent is given the one screen');
  assert.match(seen, /^## seen on\n/m);
  const record = readRecord(dir, f);
  assert.deepEqual(record.stage.layout, before, 'the current drawing does not change');
  const [found] = record.arrangements;
  assert.equal(found.state, 'ready');
  assert.deepEqual(found.versions.map((v) => v.name), ['Name first', 'Days first']);
  assert.ok(found.versions.every((v) => v.screen.id === 'habit-form'));

  const dropped = await post(server, `${base}/op`, { op: 'dropArrangements', args: ['habit-form'] });
  assert.equal(dropped.status, 200, dropped.text);
  assert.deepEqual(dropped.json.record.arrangements, []);
});

test('versions that repeat the drawing or another screen are sent back; a failed run says so', async (t) => {
  const same = (opts) => {
    const screen = section(opts.prompt, 'screen');
    return { versions: [{ name: 'Same', why: 'x', screen }, { name: 'Other', why: 'x', screen: { ...screen, id: 'history' } }] };
  };
  const { server, base, dir, f } = await world(t, { ready: true, script: { arrange: same }, deps: { packages: [layoutRequestsPackage], layoutMeasure: measured } });
  const unknown = await post(server, `${base}/arrange`, { screen: 'nope' });
  assert.equal(unknown.status, 409);
  const asked = await post(server, `${base}/arrange`, { screen: 'habit-form' });
  assert.equal(asked.status, 200, asked.text);
  assert.equal((await finished(server, asked.json.job.id)).state, 'failed');
  const [found] = readRecord(dir, f).arrangements;
  assert.equal(found.state, 'failed');
  assert.match(found.reply, /could not draw alternatives/);
});

test('arrangement checks name each problem', async () => {
  const { arrangeProblems } = await import('../../src/server/layout-requests.js');
  const screen = { id: 's', name: 'S', route: '/', scenarios: [], states: [{ target: 'iphone', state: 'portrait', screen: { nav: { title: 'A' } } }] };
  const record = { stage: { layout: { screens: [screen], parts: [] } } };
  const other = { ...screen, states: [{ ...screen.states[0], screen: { nav: { title: 'B' } } }] };
  const msgs = (versions) => arrangeProblems(() => [], record, 's', { versions }).map((p) => p.msg);
  assert.deepEqual(msgs([{ name: 'B', why: '', screen: other }, { name: 'B2', why: '', screen: other }]), ['This version is the same as another. Arrange it another way.']);
  assert.deepEqual(msgs([{ name: 'A', why: '', screen }, { name: 'B', why: '', screen: other }]), ['This version is the current drawing. Arrange it another way.']);
  assert.deepEqual(msgs([{ name: 'B', why: '', screen: other }]), ['Draw 2 or 3 versions.']);
});

test('each version keeps the screen\'s states and scenarios', async () => {
  const { arrangeProblems } = await import('../../src/server/layout-requests.js');
  const screen = { id: 's', name: 'S', route: '/', scenarios: ['a', 'b'], states: [{ target: 'iphone', state: 'portrait', screen: { nav: { title: 'A' } } }, { target: 'web', state: 'laptop', screen: { nav: { title: 'A' } } }] };
  const record = { stage: { layout: { screens: [screen], parts: [] } } };
  const titled = (title, over = {}) => ({ name: title, why: '', screen: { ...screen, states: screen.states.map((x) => ({ ...x, screen: { nav: { title } } })), ...over } });
  const msgs = (versions) => arrangeProblems(() => [], record, 's', { versions }).map((p) => p.msg);
  assert.deepEqual(msgs([titled('B', { scenarios: ['b', 'a'] }), titled('C')]), [], 'order does not matter');
  assert.deepEqual(msgs([titled('B', { states: [{ target: 'iphone', state: 'portrait', screen: { nav: { title: 'B' } } }] }), titled('C')]),
    ['Draw the same states as the screen: iphone/portrait, web/laptop.']);
  assert.deepEqual(msgs([titled('B', { scenarios: ['a'] }), titled('C')]), ["Keep the screen's scenarios: a, b."]);
});

test('alternatives know when the screen changed, leave with screens that are gone, and stay once handed off', async () => {
  const N = await import('../../src/core/layout-notes.js');
  const who = { by: 'Lane', seat: 'product', at: '2026-12-05T00:00:00Z' };
  const screen = (id, title) => ({ id, name: id, route: '/', scenarios: [], states: [{ target: 'iphone', state: 'portrait', screen: { nav: { title } } }] });
  let record = { stage: { layout: { screens: [screen('s', 'A'), screen('t', 'A')], parts: [] } } };
  record = N.askArrangements(record, { screen: 's' }, who).record;
  record = N.askArrangements(record, { screen: 't' }, who).record;
  record = N.answerArrangements(record, 's', [], who).record;
  assert.equal(N.arrangementStale(record, N.arrangementFor(record, 's')), false);

  const redrawn = structuredClone(record);
  redrawn.stage.layout.screens[0].states[0].screen.nav.title = 'B';
  assert.equal(N.arrangementStale(redrawn, N.arrangementFor(redrawn, 's')), true, 'drawn for an earlier drawing');

  const gone = structuredClone(record);
  gone.stage.layout.screens = gone.stage.layout.screens.filter((x) => x.id !== 't');
  assert.deepEqual(N.dropArrangements(gone, 's', who).record.arrangements, [], 'the gone screen\'s entry leaves too');

  assert.throws(() => N.dropArrangements({ ...record, handoff: { at: who.at } }, 's', who), /handed off/);
});

test('a layout check problem is new unless the same one was on the same screen, device and pose before', async () => {
  const { arrangeProblems, redrawProblems } = await import('../../src/server/layout-requests.js');
  // Stands in for the layout checks: more than three notes on a drawn state.
  const check = (layout) => layout.screens.flatMap((s, i) => s.states.flatMap((x, j) =>
    x.screen.notes?.length > 3 ? [{ path: `screens[${i}].states[${j}].screen.notes`, msg: 'at most three notes' }] : []));
  const notes = (n) => Array.from({ length: n }, (_, i) => ({ text: `n${i}` }));
  const state = (target, pose, n, title = 'A') => ({ target, state: pose, screen: { nav: { title }, notes: notes(n) } });
  const s = { id: 's', name: 'S', route: '/', scenarios: [], states: [state('iphone', 'portrait', 0), state('web', 'laptop', 4)] };
  const busy = { id: 'busy', name: 'Busy', route: '/b', scenarios: [], states: [state('iphone', 'portrait', 4)] };
  const record = { stage: { layout: { screens: [busy, s], parts: [] } } };
  const version = (title, states) => ({ name: title, why: '', screen: { ...s, states } });

  // Arrangements: the same words on another screen, or on another pose of this screen, do not hide it.
  const arranged = arrangeProblems(check, record, 's', { versions: [
    version('B', [state('iphone', 'portrait', 4, 'B'), state('web', 'laptop', 4, 'B')]),
    version('C', [state('web', 'laptop', 4, 'C'), state('iphone', 'portrait', 0, 'C')]),
  ] });
  assert.deepEqual(arranged, [{ path: 'versions[0].screen.states[0].screen.notes', msg: 'at most three notes' }],
    'the new one on iphone/portrait is sent back; web/laptop had it already, even listed first');

  // Redraws, the same way.
  const request = { id: 'r1', text: 'Add notes.' };
  const answers = [{ request: 'r1', outcome: 'drawn', reply: 'Added.' }];
  const redrawn = (states) => redrawProblems(null, check, record, [request], { screens: [{ ...s, states }], answers });
  assert.deepEqual(redrawn([state('iphone', 'portrait', 4), state('web', 'laptop', 4)]), [{ path: 'screens[1].states[0].screen.notes', msg: 'at most three notes' }]);
  assert.deepEqual(redrawn([state('web', 'laptop', 4), state('iphone', 'portrait', 0)]), []);
});
