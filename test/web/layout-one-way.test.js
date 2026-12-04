// Layout is one way through: one canvas of pages, first to last, on the devices a person picks, each in the pose
// they pick, each page in the state picked in its heading. No second board, no 3D poses tab, no close-up to page
// through, no scenario filter beside it. Every frame on the canvas takes a comment, in any pose and any state.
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
  assert.match(canvas, /'Devices on the canvas'/);
  assert.match(canvas, /menuitemcheckbox/);
  assert.match(canvas, /picker\(`pose:\$\{t\.id\}`/);
  assert.match(canvas, /'Every target state'/);
  assert.match(canvas, /div\.seg\.ly-pstates/);
  assert.match(canvas, /if \(page\.states\.length < 2\) return null;/);
  for (const { f, text } of layoutSources()) assert.doesNotMatch(text, /h\('select|createElement\('select'\)|<select|<details|<summary/, `${f} draws a native control`);
});

test('every frame on the canvas takes a comment, in any pose and any state', () => {
  const comments = read('comments/steps.js');
  assert.match(comments, /\.ly-cell\[data-screen\]\[data-target\]\[data-state\] \.ly-fw/);
  assert.match(comments, /wireForPose\(data\.layout, entry, target, state\)/);
  assert.doesNotMatch(comments, /countOnly: true/, 'no frame of Layout is too small to pin');
  assert.doesNotMatch(comments, /data\.all\.find/, 'a pose need not be a target state to take a comment');
});
