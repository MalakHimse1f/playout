import assert from 'node:assert/strict';
import test from 'node:test';

import { EXAMPLES, GALLERY } from '../../kits/components/examples.js';
import { DEFS } from '../../src/core/shapes.js';
import { NODE_TYPES, composeOver, frameSize, renderFrame, renderScreen, resolveWire } from '../../src/core/wire.js';

// The least each node needs, with something to look for in the output.
const SAMPLES = {
  section: { title: 'Seen', footer: 'Under it', c: [{ t: 'row', title: 'Inside' }] },
  list: { c: [{ t: 'row', title: 'Seen' }] },
  card: { c: [{ t: 'text', v: 'Seen' }] },
  h: { c: [{ t: 'text', v: 'Seen' }, { t: 'text', v: 'Two' }] },
  v: { c: [{ t: 'text', v: 'Seen' }] },
  grid: { cols: 3, c: [{ t: 'stat', label: 'Seen', value: '1' }] },
  text: { v: 'Seen' },
  row: { title: 'Seen', sub: 'Under', value: '4', lead: 'check', trail: 'chevron' },
  button: { label: 'Seen', kind: 'primary' },
  seg: { items: ['Seen', 'Other'], active: 1 },
  field: { label: 'Seen', hint: 'A hint' },
  toggle: { label: 'Seen', on: true },
  stepper: { label: 'Seen', value: '3' },
  picker: { label: 'Seen', value: 'Daily' },
  chips: { items: ['Seen', 'Other'], on: [0] },
  week: { days: ['M', 'T', 'W', 'T', 'F', 'S', 'S'], marks: ['done', 'missed', 'skipped', 'today', 'none', 'off', 'done'] },
  month: { title: 'December 2026', marks: ['1', '!2'] },
  progress: { v: 0.5, label: 'Seen' },
  ring: { v: 0.25, label: 'Seen' },
  chart: { kind: 'bar', label: 'Seen' },
  stat: { label: 'Seen', value: '6', sub: 'days' },
  banner: { text: 'Seen', action: 'Retry' },
  empty: { title: 'Seen', text: 'Nothing yet', action: 'Add' },
  image: { label: 'Seen', ratio: '4:3' },
  divider: {},
  spacer: {},
  custom: { name: 'Seen', label: 'A dial', lines: 2 },
};

const body = (...nodes) => renderScreen({ body: nodes });
const parts = html => [...html.matchAll(/data-part="([^"]*)"/g)].map(m => m[1]);

test('draws every node type of the format', () => {
  const format = Object.keys(DEFS.Node[2]);
  assert.deepEqual(format.filter(t => !NODE_TYPES.includes(t)), [], 'types in shapes.js the renderer does not know');
  assert.deepEqual(format.filter(t => !SAMPLES[t]), [], 'types in shapes.js this test has no sample for');
});

for (const [t, fields] of Object.entries(SAMPLES)) {
  test(`${t}: renders, and carries its part id`, () => {
    const html = body({ t, id: `my-${t}`, ...fields });
    assert.doesNotMatch(html, /wf-unknown/);
    assert.ok(parts(html).includes(`my-${t}`), 'data-part');
    assert.equal(parts(html).filter(p => p === `my-${t}`).length, 1);
    if (!['divider', 'spacer', 'week', 'month'].includes(t)) assert.match(html, /Seen/);
    assert.doesNotMatch(html, /undefined|NaN|\[object Object\]/);
  });
}

test('states of controls reach the drawing', () => {
  assert.match(body({ t: 'toggle', label: 'A', on: true }), /wf-switch wf-on/);
  assert.doesNotMatch(body({ t: 'toggle', label: 'A', on: false }), /wf-switch wf-on/);
  assert.match(body({ t: 'seg', items: ['A', 'B'], active: 1 }), /wf-segi wf-on">B</);
  assert.match(body({ t: 'chips', items: ['A', 'B'], on: [1] }), /wf-chip wf-on"><span>B</);
  assert.match(body({ t: 'field', label: 'Name', error: 'Required' }), /wf-invalid[\s\S]*Required/);
  assert.match(body({ t: 'row', title: 'A', selected: true }), /wf-selected/);
  for (const kind of ['primary', 'secondary', 'plain', 'destructive']) assert.match(body({ t: 'button', label: 'Go', kind }), new RegExp(`wf-btn-${kind}`));
  for (const kind of ['bar', 'line', 'heat']) assert.match(body({ t: 'chart', kind }), new RegExp(`wf-chart-${kind}`));
});

test('swipe actions are listed in a caption under the row', () => {
  const html = body({ t: 'row', title: 'A', sub: 'B', swipe: ['Archive', 'Delete'] });
  assert.match(html, /wf-s">B<\/span><span class="wf-swipe">[\s\S]*?Swipe: Archive, Delete/);
});

test('every part that is not a node carries data-part too', () => {
  const tabs = { items: [{ label: 'One', icon: 'list', id: 'tab-one' }, { label: 'Two', icon: 'gear', id: 'tab-two' }], active: 0 };
  const column = renderScreen({
    nav: { title: 'T', lead: [{ label: 'Edit', id: 'nav-edit' }], trail: [{ icon: 'plus', id: 'nav-add' }] },
    tabs,
    body: [{ t: 'row', title: 'A', lead: 'check', act: 'row-check', id: 'a-row' }, { t: 'row', title: 'B', trail: 'button:Skip', act: 'row-skip' }],
  });
  const sheet = renderScreen({ body: [], sheet: { id: 'a-sheet', title: 'S', lead: [{ label: 'Cancel', id: 'sheet-cancel' }], body: [{ t: 'button', label: 'Go', id: 'sheet-go' }] } });
  const alert = renderScreen({ body: [], alert: { id: 'an-alert', title: 'Sure?', actions: [{ label: 'Keep', role: 'cancel', id: 'keep' }, { label: 'Delete', role: 'destructive', id: 'drop' }] } });
  const panes = renderScreen({ tabs, panes: [{ id: 'left-pane', role: 'sidebar', w: '1/3', body: [] }, { id: 'right-pane', role: 'detail', w: '2/3', body: [] }] }, { width: 900 });
  for (const id of ['nav-edit', 'nav-add', 'tab-one', 'tab-two', 'a-row', 'row-check', 'row-skip']) assert.ok(parts(column).includes(id), id);
  for (const id of ['a-sheet', 'sheet-cancel', 'sheet-go']) assert.ok(parts(sheet).includes(id), id);
  for (const id of ['an-alert', 'keep', 'drop']) assert.ok(parts(alert).includes(id), id);
  for (const id of ['left-pane', 'right-pane', 'tab-one']) assert.ok(parts(panes).includes(id), id);
});

test('parts keep their ids where a device moves them: the vertical bar of iPhone Duo', () => {
  const screen = { nav: { title: 'T', trail: [{ icon: 'plus', id: 'nav-add' }] }, tabs: { items: [{ label: 'One', icon: 'list', id: 'tab-one' }, { label: 'Two', icon: 'gear' }], active: 0 }, body: [] };
  const html = renderFrame('duo', 'closed', screen);
  assert.deepEqual(parts(html).filter(p => p === 'nav-add'), ['nav-add']);
  assert.deepEqual(parts(html).filter(p => p === 'tab-one'), ['tab-one']);
  assert.match(html, /wf-vtabs/);
});

const shares = html => [...html.matchAll(/class="wf-pane [^"]*"[^>]*style="flex:0 0 ([\d.]+)%/g)].map(m => Number(m[1]));

test('panes honor their widths', () => {
  const panes = (...w) => renderScreen({ panes: w.map(x => ({ role: 'content', ...(x ? { w: x } : {}), body: [] })) }, { width: 1000 });
  assert.deepEqual(shares(panes('1/3', '2/3')), [33.3333, 66.6667]);
  assert.deepEqual(shares(panes('2/5', '3/5')), [40, 60]);
  assert.deepEqual(shares(panes('1/2', '1/2')), [50, 50]);
  assert.deepEqual(shares(panes('1/3', '1/3', '1/3')), [33.3333, 33.3333, 33.3333]);
  assert.deepEqual(shares(panes('1/3', null)), [33.3333, 66.6667]);
  assert.deepEqual(shares(panes(null, null)), [50, 50]);
});

test('a share inside a row of views is applied', () => {
  assert.match(body({ t: 'h', c: [{ t: 'text', v: 'A', w: '1/4' }, { t: 'text', v: 'B', w: '3/4' }] }), /\*0\.25\)[\s\S]*\*0\.75\)/);
});

test('unknown node types and icons draw as a labeled box', () => {
  const html = body({ t: 'hologram', id: 'odd' });
  assert.match(html, /wf-unknown[^>]*data-part="odd"[^>]*><span>hologram</);
  assert.match(body({ t: 'button', label: 'Go', icon: 'rocket' }), /wf-ic-unknown[^>]*data-icon="rocket"/);
});

test('bad input does not throw', () => {
  const loop = { t: 'v', c: [] };
  loop.c.push(loop);
  const bad = [
    undefined, null, 0, 'text', [], {}, { body: 'x' }, { body: [null, 3, 'x', {}, { t: 7 }, { t: 'constructor' }] },
    { body: Object.keys(SAMPLES).map(t => ({ t })) },
    { body: Object.keys(SAMPLES).map(t => ({ t, c: 'x', items: 'x', days: 3, marks: {}, v: 'x', cols: -4, active: 'x', on: 'x', swipe: 'x', ratio: '0:0', lines: 1e9 })) },
    { nav: 'x', tabs: { items: 'x' }, panes: 'x', sheet: 'x', alert: 'x', notes: 'x' },
    { panes: [null, {}, { w: '9/1', body: 4 }] },
    { sheet: {}, alert: { actions: [null, {}, 'Cancel', 'Delete'] } },
    { over: 'nowhere' },
    { body: [loop] },
  ];
  for (const screen of bad) {
    assert.doesNotThrow(() => renderScreen(screen, { notes: true }));
    assert.doesNotThrow(() => renderScreen(screen, 'x'));
    for (const [t, s] of [['iphone', 'portrait'], ['duo', 'book'], ['duo', 'open-landscape'], ['mac', 'default']]) {
      assert.doesNotThrow(() => renderFrame(t, s, screen, { notes: true }));
    }
  }
});

test('text is escaped', () => {
  const html = renderFrame('iphone', 'portrait', { nav: { title: '<img src=x onerror=1>' }, body: [{ t: 'row', id: '"><script>', title: '<script>', lead: 'icon:"><b>', swipe: ['<i>'] }], notes: [{ text: '<script>' }] }, { notes: true });
  assert.doesNotMatch(html, /<script|<img|<b>"|"><b>/);
});

test('notes are numbered callouts beside the frame, pinned to their part', () => {
  const screen = { body: [{ t: 'button', label: 'Go', id: 'go' }], notes: [{ part: 'go', text: 'First note' }, { text: 'Second note' }] };
  const on = renderFrame('iphone', 'portrait', screen, { notes: true });
  assert.match(on, /wf-pin">1</);
  assert.match(on, /<ol class="wf-notes">[\s\S]*First note[\s\S]*Second note/);
  assert.doesNotMatch(renderFrame('iphone', 'portrait', screen), /First note|wf-pin/);
  assert.ok(frameSize('iphone', 'portrait', screen, { notes: true }).w > frameSize('iphone', 'portrait', screen).w);
});

test('a moment with `over` draws on the screen beneath, or on a named blank', () => {
  const under = { nav: { title: 'Beneath' }, body: [{ t: 'text', v: 'List' }] };
  const moment = { over: 'home', alert: { title: 'Sure?', actions: [{ label: 'OK' }] } };
  assert.match(renderScreen(moment, { under }), /Beneath[\s\S]*wf-alertlayer[\s\S]*Sure\?/);
  assert.match(renderScreen({ over: 'home', sheet: { title: 'New', body: [] } }, { under }), /Beneath[\s\S]*wf-dim[\s\S]*wf-sheet/);
  assert.match(renderScreen(moment), /Presented over &quot;home&quot;/);
  assert.equal(composeOver(under, null), under);
});

test('resolveWire follows same_as and lays `over` on its screen', () => {
  const sheet = EXAMPLES.screens.find(s => s.id === 'new-habit');
  const closed = resolveWire(sheet, 'duo', 'closed', EXAMPLES);
  assert.equal(closed.nav.title, 'Today');
  assert.equal(closed.sheet.title, 'New habit');
  assert.ok(resolveWire(sheet, 'duo', 'open-landscape', EXAMPLES).panes, 'laid on the wide screen beneath');
  assert.equal(resolveWire(sheet, 'duo', 'closed').over, 'today', 'without the layout the moment comes back as written');
  assert.equal(resolveWire(sheet, 'ipad', 'portrait'), null);
  const circle = { states: [{ target: 'a', state: 'b', same_as: 'a/c' }, { target: 'a', state: 'c', same_as: 'a/b' }] };
  assert.equal(resolveWire(circle, 'a', 'b'), null);
});

test('the example screens draw in the three demo states', () => {
  for (const entry of EXAMPLES.screens) {
    for (const [target, state] of [['iphone', 'portrait'], ['duo', 'closed'], ['duo', 'open-landscape']]) {
      const screen = resolveWire(entry, target, state, EXAMPLES);
      const html = renderFrame(target, state, screen);
      assert.doesNotMatch(html, /wf-unknown|undefined|NaN/, `${entry.id} ${target}/${state}`);
    }
  }
});

test('unknown targets and states are refused', () => {
  assert.throws(() => renderFrame('toaster', 'portrait', {}));
  assert.throws(() => renderFrame('iphone', 'sideways', {}));
});

test('the gallery shows every node type', () => {
  const seen = new Set();
  const walk = nodes => (nodes ?? []).forEach(n => { seen.add(n.t); walk(n.c); });
  for (const { screen } of GALLERY) [screen.body, screen.sheet?.body, ...(screen.panes ?? []).map(p => p.body)].forEach(walk);
  assert.deepEqual(NODE_TYPES.filter(t => !seen.has(t)), []);
});
