// PL-129: a redraw is sent back only for layout check problems it adds. A problem on a list item is the same one
// when the item moves, so inserting an item ahead of a bad one does not make the old problem look new.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { checkStage } from '../../src/core/validate.js';
import { problemKey, redrawProblems } from '../../src/server/layout-requests.js';

const record = JSON.parse(readFileSync(new URL('../core/fixtures/habit-record.json', import.meta.url)));
const check = (layout) => checkStage('layout', layout, { record });
const request = { id: 'r1', text: 'Change it.' };
const answers = [{ request: 'r1', outcome: 'drawn', reply: 'Changed.' }];

/** A record whose "today" screen, drawn on the phone, has `change` made to it. */
function withToday(change) {
  const next = structuredClone(record);
  const today = next.stage.layout.screens[0];
  change(today.states[0].screen, today);
  return next;
}
/** What a redraw of "today" with `change` made to it is sent back for, on the drawing `given`. */
function redrawToday(given, change, parts = []) {
  const screen = structuredClone(given.stage.layout.screens[0]);
  change(screen.states[0].screen, screen);
  return redrawProblems(null, check, given, [request], { screens: [screen], parts, answers });
}
const part = (id, node) => ({ id, name: id, node, built_with: node, footing: 'assumed' });

test('the habit drawing passes the layout checks, so each problem below is one the test puts there', () => {
  assert.deepEqual(check(record.stage.layout), []);
});

test('Insert ahead of a bad note: the redraw is not sent back', () => {
  // Given a screen already has a problem on its second note
  const given = withToday((s) => { s.notes = [{ text: 'Rows sort by time of day.' }, { part: 'no-such-part', text: 'Opens the habit.' }]; });
  assert.deepEqual(check(given.stage.layout).map((p) => p.path), ['screens[0].states[0].screen.notes[1].part']);
  // When a redraw inserts a new note first and adds no problem
  const problems = redrawToday(given, (s) => s.notes.unshift({ part: 'week-strip', text: 'The week starts on Monday.' }));
  // Then the redraw is not sent back
  assert.deepEqual(problems, []);
  // A note the redraw adds with its own problem is still sent back.
  assert.deepEqual(redrawToday(given, (s) => s.notes.unshift({ part: 'gone-too', text: 'Swipe to skip.' })),
    [{ path: 'screens[0].states[0].screen.notes[0].part', msg: 'there is no part "gone-too" on this screen' }]);
});

test('a tab, a library pattern or a node inserted ahead of a bad one does not make its problem new', () => {
  const tab = (id, label) => ({ id, label, icon: 'list' });
  const tabs = withToday((s) => { s.tabs.items[1].label = 'All habits'; });
  assert.deepEqual(redrawToday(tabs, (s) => s.tabs.items.unshift(tab('tab-week', 'Week')), [part('tab-week', 'tab')]), [], 'tabs.items, matched by id');
  assert.deepEqual(redrawToday(tabs, (s) => s.tabs.items.unshift(tab('tab-week', 'This week')), [part('tab-week', 'tab')]),
    [{ path: 'screens[0].states[0].screen.tabs.items[0].label', msg: 'a tab label is one word' }], 'a new tab with two words is sent back');

  const library = withToday((s, screen) => { screen.library = ['fab', 'no-such-pattern']; });
  assert.deepEqual(redrawToday(library, (s, screen) => screen.library.unshift('search')), [], 'library, matched by the pattern it names');

  const nodes = withToday((s) => { s.body[0].marks[6] = 'later'; });
  const hero = { t: 'image', id: 'week-hero', label: 'This week' };
  assert.deepEqual(redrawToday(nodes, (s) => s.body.unshift({ ...hero }), [part('week-hero', 'image')]), [], 'body nodes, matched by part id');
  const unnamed = withToday((s) => { s.body.push({ t: 'text', v: 'Item 3 of the list' }); });
  assert.deepEqual(redrawToday(unnamed, (s) => s.body.unshift({ t: 'text', v: 'Three habits left today' })), [], 'a node with no id, matched by what it says');
  // "To avoid" is a section with no id: the row added inside it leaves it the same section.
  const nested = withToday((s) => { s.body[2].c[0].c.push({ t: 'row', title: 'Item 2', sub: 'Every day' }); });
  assert.deepEqual(redrawToday(nested, (s) => s.body[2].c[0].c.unshift({ t: 'row', id: 'avoid-row', title: 'Snacks after dinner', sub: '3 days clean' })), [],
    'a row inserted ahead of a bad one inside a list inside a section');
});

test('a problem key names list items by id, by device and pose, or by what an item without an id says', () => {
  const layout = record.stage.layout;
  const unused = { ...layout, parts: [...layout.parts, part('stray', 'button')] };
  const inserted = { ...layout, parts: [part('first', 'button'), ...unused.parts] };
  const msg = 'part "stray" is on no screen; remove it or draw it';
  assert.equal(problemKey(inserted, { path: `parts[${inserted.parts.length - 1}]`, msg }), problemKey(unused, { path: `parts[${unused.parts.length - 1}]`, msg }), 'parts, by id');
  assert.notEqual(problemKey(unused, { path: 'parts[0]', msg }), problemKey(unused, { path: 'parts[1]', msg }), 'two parts are two places');

  const flows = (list) => ({ ...layout, flows: list });
  const flow = (to) => ({ from: 'today', action: 'Tap', to });
  assert.equal(problemKey(flows([flow('habit-form'), flow('nowhere')]), { path: 'flows[1].to', msg }), problemKey(flows([flow('nowhere')]), { path: 'flows[0].to', msg }), 'flows, by what they say');
  assert.equal(problemKey(flows([{ to: 'nowhere', action: 'Tap', from: 'today' }]), { path: 'flows[0].to', msg }), problemKey(flows([flow('nowhere')]), { path: 'flows[0].to', msg }), 'in any key order');
  const same = flows([flow('nowhere'), flow('nowhere')]);
  assert.notEqual(problemKey(same, { path: 'flows[0].to', msg }), problemKey(same, { path: 'flows[1].to', msg }), 'two items alike are told apart by their order');
  assert.equal(problemKey(layout, { path: 'fixture.today', msg }), problemKey(structuredClone(layout), { path: 'fixture.today', msg }), 'a path with no list in it');
  assert.equal(problemKey(layout, { path: 'parts[99].node', msg }), JSON.stringify([['parts', 99, 'node'], msg]), 'an item that is not there keeps its position');
});

test('a redraw with thousands of bad items is checked in moments, not minutes', () => {
  // An agent's answer has no size limit, so naming the items of a list once, not once per problem, keeps the check
  // from growing with the square of it and holding up the server.
  const notes = Array.from({ length: 12000 }, (_, i) => ({ part: 'no-such-part', text: `Note ${i % 2}` }));
  const started = Date.now();
  const problems = redrawToday(record, (s) => { s.notes = notes; });
  const took = Date.now() - started;
  assert.ok(took < 3000, `took ${took} ms`);
  assert.equal(problems.filter((p) => p.path.endsWith('.part')).length, 12000, 'each bad note is still sent back');
});
