import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { describe, describeStage } from '../../src/core/describe.js';
import { STAGES } from '../../src/core/shapes.js';
import { checkStage, validate } from '../../src/core/validate.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));
const errorsFor = (shape, value) => validate(shape, value).errors;

test('primitives and any', () => {
  assert.ok(validate('string', 'a').ok);
  assert.ok(validate('number', 0).ok);
  assert.ok(validate('boolean', false).ok);
  assert.ok(validate('any', null).ok);
  assert.deepEqual(errorsFor('number', '3'), [{ path: '', msg: 'expected a number, got a string' }]);
  assert.equal(validate('number', Number.NaN).ok, false);
  assert.equal(validate('string', null).ok, false);
});

test('ids', () => {
  assert.ok(validate('id', 'habit-row-2').ok);
  for (const bad of ['Habit', '-a', 'a b', '', 3]) assert.equal(validate('id', bad).ok, false, String(bad));
});

test('enums list what is allowed', () => {
  const [error] = errorsFor(['enum', 'read', 'stated'], 'guessed');
  assert.match(error.msg, /one of: read, stated/);
});

test('arrays report the index', () => {
  assert.deepEqual(errorsFor(['number'], [1, 'x']).map((e) => e.path), ['[1]']);
  assert.equal(validate(['number'], {}).ok, false);
});

test('objects: required, optional and unknown keys', () => {
  const shape = { a: 'string', 'b?': 'number' };
  assert.ok(validate(shape, { a: 'x' }).ok);
  assert.deepEqual(errorsFor(shape, { b: 2 }), [{ path: 'a', msg: 'missing required key' }]);
  const [unknown] = errorsFor(shape, { a: 'x', c: 1 });
  assert.equal(unknown.path, 'c');
  assert.match(unknown.msg, /unknown key; allowed here: a, b/);
  assert.equal(validate(shape, []).ok, false);
});

test('tagged unions', () => {
  const shape = ['union', 't', { a: { n: 'number' }, b: {} }];
  assert.ok(validate(shape, { t: 'a', n: 1 }).ok);
  assert.ok(validate(shape, { t: 'b' }).ok);
  assert.equal(errorsFor(shape, { t: 'c' })[0].path, 't');
  assert.equal(errorsFor(shape, { t: 'b', n: 1 })[0].path, 'n');
  assert.equal(validate(shape, { t: 'toString' }).ok, false);
});

test('refs recurse, and the path leads to the problem', () => {
  const tree = { t: 'section', c: [{ t: 'h', c: [{ t: 'text', v: 'a' }, { t: 'text' }] }] };
  assert.deepEqual(errorsFor(['ref', 'Node'], tree), [{ path: 'c[0].c[1].v', msg: 'missing required key' }]);
  const record = load('habit-record');
  record.stage.decisions.decisions[2].options[0].cost.n = 'two';
  assert.deepEqual(errorsFor(STAGES.decisions, record.stage.decisions).map((e) => e.path), ['decisions[2].options[0].cost.n']);
});

test('the fixture is valid against every stage shape', () => {
  const { stage } = load('habit-record');
  for (const [name, output] of Object.entries(stage)) assert.deepEqual(errorsFor(STAGES[name], output), [], name);
  assert.equal(stage.facts.facts.length, 4);
  assert.equal(stage.decisions.decisions.length, 5);
  assert.equal(stage.layout.screens.length, 3);
  assert.equal(stage.plan.orders.length, 7);
});

test('describe prints a shape and each name it refers to once', () => {
  const text = describeStage('decisions');
  assert.match(text, /decisions: /);
  assert.match(text, /"read" \| "stated" \| "assumed"/);
  assert.match(text, /wire\?: Screen/);
  for (const name of ['Cost', 'StateFill', 'Effect', 'Screen', 'Node']) {
    assert.equal(text.split(`type ${name} = `).length, 2, name);
  }
  assert.match(text, /\| \{ t: "drops", d: id, why: string \}/);
});

test('a pose that cites repository layout evidence preserves its shell unless a change is named', () => {
  const record = {
    stage: { ground: { footing_line: 'Read the thread sidebar.', existing_screens: [{
      id: 'sidebar-wide', name: 'Wide thread list', layout: 'A fixed sidebar beside the chat.',
      poses: ['web/wide'], shell: 'docked-sidebar', footing: 'read', ref: 'apps/web/Sidebar.tsx',
    }] } },
  };
  const phone = { target: 'web', state: 'phone', screen: { body: [], sheet: { id: 'threads-drawer', edge: 'left', title: 'Threads', body: [] } } };
  const wide = { target: 'web', state: 'wide', same_as: 'web/phone', based_on: 'sidebar-wide' };
  const base = { id: 'thread', name: 'Thread', route: '/thread', scenarios: [], states: [phone, wide] };
  const layout = { footing_line: record.stage.ground.footing_line, fixture: { today: '2026-12-04', weekday: 'Friday' }, parts: [{ id: 'threads-drawer', name: 'Threads', node: 'sheet', built_with: 'Existing drawer', footing: 'read' }], screens: [base], flows: [], notes: [] };
  const problems = checkStage('layout', layout, { record });
  assert.ok(problems.some(({ msg }) => msg.includes('keep the existing sidebar beside the content')));
  wide.shell_change = 'When the main window is narrow, show the threads in a drawer.';
  assert.deepEqual(checkStage('layout', layout, { record }), []);
  delete wide.shell_change;
  delete wide.same_as;
  wide.screen = { panes: [{ role: 'sidebar', w: '1/3', body: [] }, { role: 'content', w: '2/3', body: [] }] };
  assert.deepEqual(checkStage('layout', layout, { record }), []);
  phone.based_on = 'sidebar-wide';
  assert.ok(checkStage('layout', layout, { record }).some(({ msg }) => msg.includes('was not observed in web/phone')));
});

test('catalog rules follow the feature kit after the project default changes', () => {
  const ground = { ...load('habit-record').stage.ground, catalog: [] };
  const catalog = [{ node: 'field' }];
  const pinned = { record: { kitPin: { id: 'swiftui' } }, project: { kit: null }, catalog };
  assert.ok(checkStage('ground', ground, pinned).some(({ msg }) => msg.includes('missing: field')));
  const noKit = { record: { kitPin: { id: null } }, project: { kit: 'swiftui' }, catalog };
  assert.deepEqual(checkStage('ground', ground, noKit), []);
});

test('every stage can be described, the same way each time', () => {
  for (const name of Object.keys(STAGES)) assert.equal(describeStage(name), describeStage(name));
  assert.match(describeStage('draft'), /option\?: \{/);
  assert.match(describe({ a: ['id'], 'b?': 'number' }), /\{ a: id\[\], b\?: number \}/);
  assert.match(describe([['enum', 'x', 'y']]), /\("x" \| "y"\)\[\]/);
  assert.throws(() => describeStage('nothing'), /no stage/);
});

test('a decisions option says what exists today, with its file or what is unknown, and what it would change', () => {
  const record = load('habit-record');
  const [read, unread] = record.stage.decisions.decisions[0].options;
  Object.assign(read, { today: 'Habits repeat every day.', today_ref: 'PROJECT.md', change: 'Adds a weekly count.' });
  Object.assign(unread, { today: 'Unknown whether habits can skip days.', change: 'Adds chosen weekdays.' });
  assert.deepEqual(checkStage('decisions', record.stage.decisions, { record }), []);
  assert.match(describeStage('decisions'), /today_ref\?: string/);
  delete read.today;
  unread.change = 'Adds a picker of weekdays, a rule for each chosen day, a streak that skips the other days, a reminder on each, and a summary at the end of every week.';
  assert.deepEqual(checkStage('decisions', record.stage.decisions, { record }).map((p) => p.path),
    ['decisions[0].options[0].today', 'decisions[0].options[1].change']);
});

test('a today_ref names a file ground read, never one the agent made up', () => {
  const record = load('habit-record');
  const option = record.stage.decisions.decisions[0].options[0];
  Object.assign(option, { today: 'Habits repeat every day.', today_ref: 'Sources/Invented.swift', change: 'Adds a weekly count.' });
  const problems = checkStage('decisions', record.stage.decisions, { record });
  assert.deepEqual(problems, [{ path: 'decisions[0].options[0].today_ref', msg: 'name a file ground read, or leave today_ref out' }]);
  option.today_ref = record.stage.ground.stack[0].ref;
  assert.deepEqual(checkStage('decisions', record.stage.decisions, { record }), []);
});
