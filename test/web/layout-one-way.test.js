// Layout is one way through: one canvas of pages, first to last, on the devices a person picks, each in the pose
// they pick, each page in the state picked in its heading, or in every state. No second board, no 3D poses tab, no
// close-up to page through, no scenario filter beside it. Every drawing on the canvas takes a comment, in any pose and
// any state, and a comment on a pose or a state that is not on show is counted where that pose or state is picked.
// Devices have poses; pages have states. A page's states sit on their own line under its name, so picking one never
// moves the name. The spec's scenarios are named in words in the right pane, never as numbers, a filter or a fade.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { markedPage, pageOf, pagesOf, scenarioPlaces, stateLabel } from '../../src/web/js/layout/pages.js';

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
  assert.match(canvas, /'Every pose it ships in'/);
  assert.match(canvas, /t\.shipped\.includes\(p\.id\) \? 'Ships in this feature' : null/, 'the picker says which poses the feature ships in');
  assert.match(canvas, /\.\.\.t\.poses\.map\(\(p\) =>/, 'every pose of the device stays in the picker');
  assert.doesNotMatch(canvas, /'Target pose'|'Every target pose'/);
  for (const f of ['layout/canvas.js', 'layout/inspect.js', 'steps/layout.js']) {
    const shown = read(f).split('\n').filter((l) => !/^\s*(\/\/|\/?\*)/.test(l)).map((l) => l.replace(/\/\/.*$/, '')).join('\n');
    assert.doesNotMatch(shown, /target pose/i, `${f} shows "target pose"`);
  }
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

test('a page heading keeps its name on one line and its states on the next, so a state never moves the name', () => {
  const canvas = read('layout/canvas.js');
  assert.match(canvas, /h\('div\.ly-rh',\s*h\('div\.ly-rt',[\s\S]*?\),\s*stateSeg\(page, screens\)\);/, 'the states follow the name line, never inside it');
  const css = fs.readFileSync(new URL('../../src/web/css/layout.css', import.meta.url), 'utf8');
  assert.match(css, /\.ly-rh \{[^}]*flex-direction: column/);
});

test('a device column wider than the view keeps its name, pose and Play in the view', () => {
  const css = fs.readFileSync(new URL('../../src/web/css/layout.css', import.meta.url), 'utf8');
  assert.match(css, /\.ly-col > \* \{[^}]*position: sticky;[^}]*left: [^;]+;[^}]*right: [^;]+;/);
  assert.match(read('layout/canvas.js'), /h\('div\.ly-col',[\s\S]*?h\('div\.ly-colc',\s*picker\(`pose:/, 'the pose and Play sit in a child of the column');
});

test('a page heading sticks under the device heads, so a state picker in view always shows its page name', () => {
  const css = fs.readFileSync(new URL('../../src/web/css/layout.css', import.meta.url), 'utf8');
  assert.match(css, /\.ly-rh \{[^}]*position: sticky;[^}]*top: var\(--ly-heads/);
  const canvas = read('layout/canvas.js');
  assert.match(canvas, /scroll\.style\.setProperty\('--ly-heads', `\$\{heads\.offsetHeight\}px`\)/, 'the heading sticks just under the device heads');
  // focus scrolls a frame clear of the device heads and the stuck heading, and comment pins stay under both
  assert.match(css, /\.ly-scroll \{[^}]*scroll-padding: calc\(var\(--ly-heads, 0px\) \+ \d+px\)/);
  assert.match(css, /\.ly-cells \{[^}]*isolation: isolate/);
  assert.match(canvas, /getComputedStyle\(head\)\.marginTop/, 'the unstuck heading includes its own top margin');
  // bringing a frame into view keeps it clear of a stuck heading
  assert.match(canvas, /const below = top \+ \(head\?\.offsetHeight \?\? 0\)/);
});

test('no scenario numbers, filter, chip or fade on the canvas or the page list', () => {
  const canvas = read('layout/canvas.js'), step = read('steps/layout.js');
  for (const gone of [/ly-covers/, /faint/, /ly-chip/, /data\.scenario/, /covers\(/]) assert.doesNotMatch(canvas, gone, `canvas still has ${gone}`);
  for (const gone of [/pickScenario/, /prefs\.scenario/, /Numbers are scenarios/, /\.dimmed/, /Scenario \$\{/]) assert.doesNotMatch(step, gone, `step still has ${gone}`);
  const css = fs.readFileSync(new URL('../../src/web/css/layout.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /blur\(1px\)|\.faint|\.ly-chip|\.dimmed/);
  // the scenarios a frame shows are still there, in words, and a scenario still leads to the frame that shows it
  assert.match(read('layout/inspect.js'), /'Scenarios drawn here'/);
  assert.doesNotMatch(read('layout/inspect.js'), /h\('i\.num'/);
  assert.match(step, /'Where each scenario is drawn'/);
  assert.match(step, /scenarioPlaces\(data\.pages, data\.all, id, view\.decisions\.find\(\(d\) => d\.id === id\)\?\.drawn_in\)/);
  assert.match(step, /onclick: \(\) => selectAsked\(\{ screen: p\.screen, state: p\.col \? `\$\{p\.col\.target\}\/\$\{p\.col\.state\}` : null \}\)/);
});

test('guides show on the canvas only when Guides is on, and app routes stay out of the canvas', () => {
  const canvas = read('layout/canvas.js');
  assert.equal((canvas.match(/poseGuides: false/g) ?? []).length, 3, 'every frame on the canvas asks the kit not to add guides of its own');
  assert.match(canvas, /web \? h\('code', all \? page\.path : screens\[0\]\.route\) : null/);
  assert.match(read('steps/layout.js'), /addresses\(\) \? p\.path : null/);
});

test('picking a page in the list moves the focus to that page, so the list keeps no ring', () => {
  assert.match(read('steps/layout.js'), /canvas\.reveal\(p\.id, \{ focus: true \}\)/);
  assert.match(read('layout/canvas.js'), /r\.querySelector\('\.ly-rn'\)\?\.focus\(\{ preventScroll: true \}\)/);
});

// PL-012: a scenario's places open on the device and pose it is drawn for, and each state it is drawn in is its own place.
const cols = [{ key: 'iphone/portrait', target: 'iphone', state: 'portrait' }, { key: 'ipad/landscape', target: 'ipad', state: 'landscape' }, { key: 'ipad/portrait', target: 'ipad', state: 'portrait' }];
const drawn = (id, name, route, scenarios, keys) => ({ ...screen(id, name, route, scenarios), states: keys.map((k) => ({ target: k.split('/')[0], state: k.split('/')[1], screen: { body: [] } })) });

test('a scenario drawn only for a later device opens on that device and pose', () => {
  const pages = pagesOf({ screens: [
    drawn('today', 'Today', '/today', ['log'], ['iphone/portrait', 'ipad/landscape', 'ipad/portrait']),
    drawn('split', 'Split view', '/split', ['split'], ['ipad/portrait']),
  ] });
  assert.deepEqual(scenarioPlaces(pages, cols, 'split').map((p) => [p.screen, p.col.key]), [['split', 'ipad/portrait']]);
  // drawn everywhere, it opens on the first column, as before
  assert.deepEqual(scenarioPlaces(pages, cols, 'log').map((p) => [p.screen, p.col.key]), [['today', 'iphone/portrait']]);
  // a decision drawn in a pose opens there when the screen is drawn there
  assert.deepEqual(scenarioPlaces(pages, cols, 'log', 'ipad/landscape').map((p) => p.col.key), ['ipad/landscape']);
  assert.deepEqual(scenarioPlaces(pages, cols, 'split', 'iphone/portrait').map((p) => p.col.key), ['ipad/portrait'], 'not where the screen is not drawn');
  // a pose that borrows another's drawing counts only when nothing has its own
  const borrowed = pagesOf({ screens: [{ ...screen('s', 'Sheet', '/s', ['x']), states: [{ target: 'iphone', state: 'portrait', same_as: 'ipad/landscape' }, { target: 'ipad', state: 'landscape', screen: {} }] }] });
  assert.equal(scenarioPlaces(borrowed, cols, 'x')[0].col.key, 'ipad/landscape');
  assert.deepEqual(scenarioPlaces(pages, cols, 'nowhere'), []);
});

test('a scenario drawn in several states lists each state as its own place', () => {
  const keys = ['iphone/portrait', 'ipad/landscape'];
  const pages = pagesOf({ screens: [
    drawn('today', 'Today', '/today', [], keys),
    drawn('settings', 'Settings', '/settings', ['undo'], keys),
    drawn('today-empty', 'Today with no habits', '/today?state=empty', ['undo'], keys),
    drawn('today-done', 'Today all done', '/today?state=done', ['undo'], keys),
  ] });
  assert.deepEqual(scenarioPlaces(pages, cols, 'undo').map((p) => [p.page.name, p.label, p.screen]), [
    ['Today', 'With no habits', 'today-empty'],
    ['Today', 'All done', 'today-done'],
    ['Settings', null, 'settings'],
  ]);
});

// PL-013: a frame jump marks its page in the page list.
test('a jump to a frame on a lower page marks that page, even when the view cannot scroll it to the top', () => {
  const rows = [{ id: 'today', top: 0 }, { id: 'habits', top: 900 }];
  const view = { top: 60, bottom: 860 };
  assert.equal(markedPage(rows, 120), 'today', 'the first page is current before the jump');
  assert.equal(markedPage(rows, 120, { id: 'habits', top: 300, bottom: 800 }, view), 'habits', 'the jumped-to frame is whole in view, so its page is marked');
  assert.equal(markedPage(rows, 120, { id: 'habits', top: 200, bottom: 1400 }, view), 'habits', 'a frame taller than the view marks its page while it fills most of the view');
  assert.equal(markedPage(rows, 120, { id: 'gone', top: 300, bottom: 800 }, view), 'today', 'a page not on the canvas is never marked');
});

test('a sliver of the selected frame does not keep its page marked', () => {
  const rows = [{ id: 'today', top: 0 }, { id: 'habits', top: 900 }, { id: 'history', top: 1800 }];
  const view = { top: 60, bottom: 860 };
  // reading page 2 while page 3's selected frame peeks in at the bottom
  assert.equal(markedPage(rows, 1000, { id: 'history', top: 780, bottom: 1300 }, view), 'habits');
  // page 1's selected frame peeks out under the device heads
  assert.equal(markedPage(rows, 1000, { id: 'today', top: -400, bottom: 100 }, view), 'habits');
  // a tall frame showing in less than half the view
  assert.equal(markedPage(rows, 1000, { id: 'history', top: 600, bottom: 2000 }, view), 'habits');
});

test('the page in view is the lowest page above the line, whatever order the rows were made in', () => {
  // a page put back on the canvas is made last, though it is drawn first
  const rows = [{ id: 'habits', top: 900 }, { id: 'today', top: 0 }];
  assert.equal(markedPage(rows, 1000), 'habits');
  assert.equal(markedPage(rows, 120), 'today');
  assert.equal(markedPage([{ id: 'habits', top: 900 }, { id: 'today', top: 300 }], 100), 'today', 'above every page, the first is marked');
});

test('a selection or a refit marks the page in the list even when the canvas does not scroll', () => {
  const step = read('steps/layout.js');
  assert.match(step, /function selected\(sel\) \{\n\s+requestAnimationFrame\(markInView\)/);
  assert.match(step, /onUpdate: \(\) => \{ if \(canvas\) \{ paintLeft\(\); markInView\(\); \} \}/);
  assert.match(step, /canvas\.scroll\.addEventListener\('scroll', markInView/);
  assert.match(read('layout/canvas.js'), /markedPage\(tops, scroll\.scrollTop \+ heads\.offsetHeight \+ 40, picked, view\)/);
  assert.match(read('layout/canvas.js'), /new ResizeObserver\(\(\) => \{ refit\(\); onUpdate\?\.\(\); \}\)/);
});
