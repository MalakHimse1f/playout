// Layout is one way through: one canvas of pages, first to last, on the devices a person picks, each in the pose
// they pick, each page in the state picked in its heading, or in every state. No second board, no 3D poses tab, no
// close-up to page through, no scenario filter beside it. Every drawing on the canvas takes a comment, in any pose and
// any state, and a comment on a pose or a state that is not on show is counted where that pose or state is picked.
// Devices have poses; pages have states.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { pageOf, pagesOf, stateLabel } from '../../src/web/js/layout/pages.js';

const read = (rel) => fs.readFileSync(new URL(`../../src/web/js/${rel}`, import.meta.url), 'utf8');
const layoutSources = () => fs.readdirSync(new URL('../../src/web/js/layout/', import.meta.url)).filter((f) => f.endsWith('.js'))
  .map((f) => ({ f: `layout/${f}`, text: read(`layout/${f}`) })).concat([{ f: 'steps/layout.js', text: read('steps/layout.js') }]);

const screen = (id, name, route, scenarios = []) => ({ id, name, route, scenarios, states: [] });

test('screens that share a path are one page, and each is a state of it', () => {
  const layout = { screens: [
    screen('today', 'Today', '/today'),
    screen('new', 'New habit', '/habits/new'),
    screen('today-empty', 'Today with no habits', '/today?state=empty'),
    screen('new-weekly', 'New weekly habit', '/habits/new?case=weekly'),
    screen('edit', 'Edit a habit', '/habits/run'),
    screen('delete', 'Confirm deleting a habit', '/habits/run?confirm=delete'),
    screen('settings', 'Settings', '/settings'),
  ] };
  const pages = pagesOf(layout);
  assert.deepEqual(pages.map((p) => [p.id, p.name, p.path]), [
    ['today', 'Today', '/today'], ['new', 'New habit', '/habits/new'], ['edit', 'Edit a habit', '/habits/run'], ['settings', 'Settings', '/settings']]);
  assert.deepEqual(pages.map((p) => p.states.map((s) => s.label)), [
    ['Default', 'With no habits'], ['Default', 'Weekly'], ['Default', 'Confirm deleting'], ['Default']]);
  assert.equal(pageOf(pages, 'delete').id, 'edit');
});

test('a page whose every screen has a query keeps the first as its own state', () => {
  const pages = pagesOf({ screens: [screen('a', 'List, empty', '/list?state=empty'), screen('b', 'List, full', '/list?state=full')] });
  assert.equal(pages.length, 1);
  assert.equal(pages[0].id, 'a');
  assert.deepEqual(pages[0].states.map((s) => s.label), ['Default', 'Full']);
});

test('screens that draw the same sheet are one page, named by what they share', () => {
  const sheet = (id) => [{ target: 'iphone', state: 'portrait', screen: { over: 'today', sheet: { id } } }];
  const pages = pagesOf({ screens: [
    { ...screen('today', 'Today', '/today'), states: [{ target: 'iphone', state: 'portrait', screen: { nav: { title: 'Today' } } }] },
    { ...screen('new', 'New habit', '/habits/new'), states: sheet('new-sheet') },
    { ...screen('edit', 'Edit a habit to do', '/habits/run'), states: sheet('edit-sheet') },
    { ...screen('edit-avoid', 'Edit a habit to avoid', '/habits/smoking'), states: sheet('edit-sheet') },
    { ...screen('delete', 'Confirm deleting a habit', '/habits/run?confirm=delete'), states: [{ target: 'iphone', state: 'portrait', screen: { over: 'edit', alert: { id: 'd' } } }] },
  ] });
  assert.deepEqual(pages.map((p) => [p.id, p.name]), [['today', 'Today'], ['new', 'New habit'], ['edit', 'Edit a habit']]);
  assert.deepEqual(pages[2].states.map((s) => s.label), ['To do', 'To avoid', 'Confirm deleting']);
});

test('a state that shares no word with its page keeps its whole name', () => {
  assert.equal(stateLabel('Today', 'Something went wrong'), 'Something went wrong');
  assert.equal(stateLabel('New habit', 'New habit to avoid'), 'To avoid');
  assert.equal(stateLabel('Today', 'Today'), 'Today');
});

test('the step mounts one canvas: no board, no 3D poses tab, no close-up, no scenario filter beside it', () => {
  const step = read('steps/layout.js');
  assert.match(step, /createCanvas/);
  assert.doesNotMatch(step, /createBoard|createCloseUp|closeup\.js|board\.js/);
  for (const { f, text } of layoutSources()) {
    for (const gone of [/'All states'/, /'3D poses'/, /'Every scenario'/, /Back to the board/, /'Flat \+ 3D'/]) assert.doesNotMatch(text, gone, `${f} still offers ${gone}`);
  }
  assert.ok(!fs.existsSync(new URL('../../src/web/js/layout/board.js', import.meta.url)));
  assert.ok(!fs.existsSync(new URL('../../src/web/js/layout/closeup.js', import.meta.url)));
});

test('devices are picked for the canvas, poses with a picker, and a page state in its heading; no native select', () => {
  const canvas = read('layout/canvas.js');
  assert.match(canvas, /'On the canvas'/);
  assert.match(canvas, /menuitemcheckbox/);
  assert.match(canvas, /picker\(`pose:\$\{t\.id\}`/);
  assert.match(canvas, /'Every target pose'/);
  assert.match(canvas, /div\.seg\.ly-pstates/);
  assert.match(canvas, /if \(page\.states\.length < 2\) return null;/);
  assert.match(canvas, /'Every state'/, 'a page shows every state at once');
  for (const { f, text } of layoutSources()) assert.doesNotMatch(text, /h\('select|createElement\('select'\)|<select|<details|<summary/, `${f} draws a native control`);
});

test('nothing on main is lost: flat beside 3D, the built app alone, only chosen pages, one device control', () => {
  const canvas = read('layout/canvas.js');
  for (const name of ['Device', 'Flat screen', 'Device and flat screen', 'Device and built app', 'Built app only']) assert.ok(canvas.includes(`name: '${name}'`), name);
  assert.match(canvas, /function pagesMenu/);
  assert.match(canvas, /'Every page'/);
  assert.match(canvas, /toggleFeatureTarget/, 'devices leave the feature from the same menu that shows them');
  assert.doesNotMatch(read('steps/layout.js'), /Devices in this feature/);
  assert.doesNotMatch(canvas, /ly-builtmark/, 'no Built chip under every frame');
});

test('a comment on a pose or a state not on show is counted where it is picked', () => {
  const canvas = read('layout/canvas.js');
  assert.match(canvas, /function elsewhere\(t\)/);
  assert.match(canvas, /const n = showing\.has\(s\.id\) \? 0 : pinned/);
  assert.match(canvas, /hereCount\(p\.id\)/);
  assert.match(read('steps/layout.js'), /c\.state === 'open' \|\| c\.kind === 'note' \|\| \(c\.kind === 'request' && c\.state !== 'drawn'\)/);
});

test('devices have poses, and each pose has one name', () => {
  for (const { f, text } of layoutSources()) assert.doesNotMatch(text, /'target state'|Every target state|'Target state'/, `${f} calls a pose a state`);
  assert.match(read('layout/poses.js'), /'open-landscape': 'Open, landscape'/);
  assert.match(read('layout/model.js'), /const label = d \? shortLabel\(target, state\) : state;/);
});

test('every frame on the canvas takes a comment, in any pose and any state', () => {
  const comments = read('comments/steps.js');
  assert.match(comments, /\.ly-cell\[data-screen\]\[data-target\]\[data-state\] \.ly-fw/);
  assert.match(comments, /wireForPose\(data\.layout, entry, target, state\)/);
  assert.doesNotMatch(comments, /countOnly: true/, 'no frame of Layout is too small to pin');
  assert.doesNotMatch(comments, /data\.all\.find/, 'a pose need not be a target state to take a comment');
});
