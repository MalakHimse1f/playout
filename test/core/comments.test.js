// Comment pins, withdrawing a comment, and "no longer applies".

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import { renderFeature, renderOrder, renderSpec } from '../../src/core/render.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));
const fixture = (change) => {
  const record = load('habit-record');
  change?.(record);
  return record;
};
const project = () => load('habit-project');

const at = '2026-12-04T08:00:00Z';
const product = { by: 'Lane', seat: 'product', at };
const eng = { by: 'Dev', seat: 'engineering', at };
const agent = { by: 'playout', seat: 'agent', at };
const run = (record, ...steps) => steps.reduce((r, step) => step(r).record, record);
const states = (record) => record.comments.map((c) => c.state);
const open = (record) => R.readyCheck(record, project()).find((l) => l.id === 'comments');
const say = (on, text = 'Too small to hit.', who = eng, more = {}) => (r) => R.comment(r, { on, kind: 'style', text, ...more }, who);
const on = (kind, ref) => ({ kind, ref });

// A decision that only exists for the month grid.
const addExport = (r) => {
  r.stage.decisions.decisions.push({
    ...structuredClone(r.stage.decisions.decisions[4]), id: 'month-notes', title: 'Notes on a day', needs: [{ ref: 'history', is: 'month' }], must: false,
  });
  r.choices['month-notes'] = { option: 'week', by: 'Lane', at };
};

const pin = { part: 'add-habit', n: 0, x: 0.5, y: 0.25, label: 'Add habit', target: 'iphone', state: 'portrait' };

test('a pin is kept with its comment, and only what a pin has', () => {
  const { record, log } = say(on('screen', 'today'), 'Move it.', eng, { pin: { ...pin, extra: 'no' } })(fixture());
  assert.deepEqual(record.comments[0].pin, pin);
  assert.deepEqual(log.args.pin, pin);
  const whole = say(on('option', 'frequency/weekdays'), 'All of it.', eng, { pin: { x: 0, y: 1, label: 'Whole screen', target: 'iphone', state: 'portrait' } })(fixture()).record;
  assert.deepEqual(Object.keys(whole.comments[0].pin).sort(), ['label', 'state', 'target', 'x', 'y']);
  assert.equal('pin' in say(on('decision', 'history'))(fixture()).record.comments[0], false);
});

test('a pin without a spot on a drawing is refused', () => {
  for (const bad of [5, null, { ...pin, x: 1.2 }, { ...pin, y: '0.5' }, { ...pin, label: ' ' }, { ...pin, state: undefined }]) {
    assert.throws(() => say(on('screen', 'today'), 'x', eng, { pin: bad })(fixture()), /A pin has a spot/, JSON.stringify(bad));
  }
  assert.throws(() => say(on('decision', 'history'), 'x', eng, { pin })(fixture()), /A pin sits on a wireframe/);
});

test('a pinned comment is named with its spot, and holds the scenarios of its screen', () => {
  const record = say(on('screen', 'habit-form'), 'Move it.', eng, { pin })(fixture()).record;
  assert.equal(R.aboutWords(record, record.comments[0]), 'the screen “New habit”, at “Add habit”');
  assert.deepEqual(R.commentSubjects(record, record.comments[0]), ['frequency']);
  assert.match(open(record).detail, /Dev on the screen “New habit”, at “Add habit”: Move it\./);
  assert.throws(() => R.choose(record, 'frequency', 'count', product), /open comment/);
});

test('the author withdraws a comment that has no version', () => {
  const asked = say(on('decision', 'history'))(fixture()).record;
  assert.equal(R.canWithdraw(asked.comments[0], 'Dev'), true);
  assert.equal(R.canWithdraw(asked.comments[0], 'Lane'), false);
  assert.throws(() => R.withdraw(asked, 'c1', product), /Only Dev can withdraw/);
  const { record, log } = R.withdraw(asked, 'c1', eng);
  assert.deepEqual(states(record), ['withdrawn']);
  assert.deepEqual(record.comments[0].closed, { by: 'Dev', at });
  assert.deepEqual([log.op, log.args], ['withdraw', { comment: 'c1' }]);
  assert.equal(open(record).pass, true);
  assert.equal(R.locked(record, 'history'), null);
  assert.equal(R.choose(record, 'history', 'week', product).record.choices.history.option, 'week');
  assert.doesNotMatch(renderSpec(record, project()), /Too small to hit/);
  for (const again of [(r) => R.withdraw(r, 'c1', eng), (r) => R.reply(r, 'c1', 'x', eng), (r) => R.back(r, 'c1', 'keep', eng)]) {
    assert.throws(() => again(record), /This comment was withdrawn/);
  }
});

test('a comment with a version is settled, not withdrawn', () => {
  const record = run(fixture(), say(on('decision', 'history')),
    (r) => R.addVersion(r, 'c1', { name: 'Week', kind: 'other-option', decision: 'history', pick: 'week', why: 'x' }, agent));
  assert.equal(R.canWithdraw(record.comments[0], 'Dev'), false);
  assert.throws(() => R.withdraw(record, 'c1', eng), /has a version/);
});

test('withdrawing the question on a work order releases it, and withdrawing another comment there does not', () => {
  const asked = run(fixture(),
    (r) => R.setOrderState(r, 'history', 'question', agent, 'Which month first?'),
    say(on('order', 'history'), 'And a note.'));
  const other = R.withdraw(asked, 'c2', eng).record;
  assert.equal(other.orders.history.state, 'question');
  const record = R.withdraw(other, 'c1', agent).record;
  assert.equal(record.orders.history.state, 'draft');
});

test('a comment whose step leaves the path is closed as no longer applying', () => {
  const asked = run(fixture(addExport), say(on('decision', 'month-notes')), say(on('decision', 'frequency'), 'Big.'));
  const { record, log } = R.choose(asked, 'history', 'week', product, project());
  assert.equal(record.choices.history.option, 'week');
  assert.deepEqual(states(record), ['moot', 'open']);
  assert.deepEqual(log.args.closed, ['c1']);
  assert.deepEqual(record.comments[0].closed, { by: 'Lane', at });
  assert.throws(() => R.reply(record, 'c1', 'x', eng), /no longer applies/);
  // The step coming back does not bring the comment back.
  const back = R.withdraw(record, 'c2', eng).record;
  assert.deepEqual(states(R.choose(back, 'history', 'month', product).record), ['moot', 'withdrawn']);
  // Nothing is logged about comments when none closes.
  assert.equal('closed' in R.choose(fixture(), 'history', 'week', product).log.args, false);
});

test('a comment on a step that was never on the path stays open', () => {
  const asked = run(fixture((r) => { addExport(r); r.choices.history.option = 'week'; }), say(on('decision', 'month-notes')));
  assert.deepEqual(states(R.choose(asked, 'frequency', 'count', product).record), ['open']);
});

test('a screen comment closes only when no scenario of its screen is left', () => {
  const screens = (r) => {
    addExport(r);
    const [first] = r.stage.layout.screens;
    r.stage.layout.screens.push({ ...structuredClone(first), id: 'notes', name: 'Notes', scenarios: ['month-notes'] }, { ...structuredClone(first), id: 'both', name: 'Both', scenarios: ['month-notes', 'frequency'] });
  };
  const asked = run(fixture(screens), say(on('screen', 'notes'), 'a', eng, { pin }), say(on('screen', 'both'), 'b', eng, { pin }));
  assert.deepEqual(states(R.choose(asked, 'history', 'week', product).record), ['moot', 'open']);
});

test('settling one comment closes the others its version takes off the path', () => {
  const both = run(fixture(addExport), say(on('decision', 'month-notes')), say(on('decision', 'history'), 'Big.'),
    (r) => R.addVersion(r, 'c2', { id: 'small', name: 'Week', kind: 'other-option', decision: 'history', pick: 'week', why: 'x' }, agent),
    (r) => R.back(r, 'c2', 'small', product), (r) => R.back(r, 'c2', 'small', eng));
  const { record, log } = R.settle(both, 'c2', eng);
  assert.deepEqual(states(record), ['moot', 'settled']);
  assert.deepEqual(log.args.closed, ['c1']);
});

test('a stage read again closes the comments on the steps it no longer has', () => {
  const asked = run(fixture(), say(on('decision', 'check-in'), 'Why?'), say(on('decision', 'history'), 'Big.'));
  const decisions = structuredClone(asked.stage.decisions);
  decisions.settled = decisions.settled.filter((l) => l.id !== 'check-in');
  assert.deepEqual(states(R.applyStage(asked, 'decisions', decisions).record), ['moot', 'open']);
});

test('a question on a work order whose step leaves the path stops holding it', () => {
  const planned = fixture((r) => {
    addExport(r);
    r.stage.plan.orders.push({ ...structuredClone(r.stage.plan.orders.at(-1)), id: 'month-notes', scenario: 'month-notes', waits: [] });
  });
  const asked = R.setOrderState(planned, 'month-notes', 'question', agent, 'Where?').record;
  const record = R.choose(asked, 'history', 'week', product).record;
  assert.deepEqual(states(record), ['moot']);
  assert.equal(record.orders['month-notes'].state, 'draft');
});

test('the spec, the scenario and the work order show that a comment is open', () => {
  const record = run(fixture(), say(on('screen', 'habit-detail'), 'Move it.', eng, { pin }));
  assert.match(renderSpec(record, project()), /## Open comments\n\n- Dev on the screen “One habit”, at “Add habit”: "Move it\."/);
  assert.match(renderFeature(record, project()), /Scenario: Looking back at a habit\n    # Open comment from Dev, at “Add habit”: Move it\./);
  assert.match(renderOrder(record, project(), 'history'), /## Still open\n\n- Dev on the screen “One habit”, at “Add habit”: "Move it\."/);
  assert.doesNotMatch(renderOrder(record, project(), 'frequency'), /Still open/);
  assert.deepEqual(R.orderComments(record, record.stage.plan.orders.find((o) => o.id === 'missed-day')).map((c) => c.id), ['c1']);
  // A question is itself a comment on its order, and is listed once, as the question.
  const asked = R.setOrderState(fixture(), 'history', 'question', agent, 'Which month first?').record;
  assert.match(renderOrder(asked, project(), 'history'), /## Still open\n\n- Which month first\?\n\n## /);
});

const spot = (at, label, more = {}) => ({ x: 0.5, y: 0.25, label, at, ...more });
const wording = spot('given', 'The Given, as written');

test('a pin on words, a card or a step keeps which it is, and no device', () => {
  const kept = (target, p) => say(target, 'x', eng, { pin: p })(fixture()).record.comments[0].pin;
  assert.deepEqual(kept(on('decision', 'history'), { ...wording, target: 'iphone', part: 'no', n: 0 }), wording);
  assert.deepEqual(kept(on('decision', 'history'), spot('when', 'The When, as written')), spot('when', 'The When, as written'));
  assert.deepEqual(kept(on('option', 'frequency/weekdays'), spot('then', 'The Then, as written', { n: 1 })), spot('then', 'The Then, as written', { n: 1 }));
  assert.deepEqual(kept(on('scope', 'history'), spot('card', 'Scope card')), spot('card', 'Scope card'));
  assert.deepEqual(kept(on('decision', 'check-in'), spot('card', 'Scope card')), spot('card', 'Scope card'));
  assert.deepEqual(kept(on('decision', 'history'), spot('step', 'Step')), spot('step', 'Step'));
  assert.deepEqual(kept(on('option', 'frequency/weekdays'), spot('step', 'Chosen days')), spot('step', 'Chosen days'));
});

test('a pin on words or a card is refused where there is no such thing', () => {
  for (const [target, p] of [
    [on('option', 'frequency/weekdays'), wording], [on('decision', 'history'), spot('then', 'x')], [on('screen', 'today'), spot('card', 'x')],
    [on('scope', 'history'), spot('step', 'x')], [on('decision', 'history'), spot('elsewhere', 'x')], [on('decision', 'history'), spot('toString', 'x')],
  ]) {
    assert.throws(() => say(target, 'x', eng, { pin: p })(fixture()), /A pin on words or a card/, `${target.kind} ${p.at}`);
  }
  for (const bad of [{ ...wording, x: -0.1 }, { ...wording, y: undefined }, { ...wording, label: '' }]) {
    assert.throws(() => say(on('decision', 'history'), 'x', eng, { pin: bad })(fixture()), /A pin has a spot: x and y/, JSON.stringify(bad));
  }
});

test('a comment pinned on words or a card holds its decision, is withdrawn, and closes with its step', () => {
  const held = say(on('scope', 'history'), 'Too big.', eng, { pin: spot('card', 'Scope card') })(fixture()).record;
  assert.throws(() => R.choose(held, 'history', 'week', product), /open comment/);
  assert.equal(R.aboutWords(held, held.comments[0]).endsWith(', at “Scope card”'), true);
  assert.equal(R.locked(R.withdraw(held, 'c1', eng).record, 'history'), null);
  const asked = run(fixture(addExport), say(on('decision', 'month-notes'), 'Why?', eng, { pin: spot('step', 'Step') }),
    say(on('option', 'month-notes/week'), 'Said how?', eng, { pin: spot('then', 'The Then, as written') }));
  assert.deepEqual(states(R.choose(asked, 'history', 'week', product, project()).record), ['moot', 'moot']);
});

test('the exports name a pin on the words, under its scenario and on its work order', () => {
  const record = say(on('decision', 'history'), 'Say which month.', eng, { pin: wording })(fixture()).record;
  assert.match(renderSpec(record, project()), /## Open comments\n\n- Dev on “[^”]+”, at “The Given, as written”: "Say which month\."/);
  assert.match(renderFeature(record, project()), /Scenario: Looking back at a habit\n    # Open comment from Dev, at “The Given, as written”: Say which month\./);
  assert.match(renderOrder(record, project(), 'history'), /## Still open\n\n- Dev on “[^”]+”, at “The Given, as written”/);
});

test('a screen comment is in the exports wherever it holds something, though the page writes it out once', () => {
  const record = say(on('screen', 'habit-detail'), 'Move it.', eng, { pin })(fixture()).record;
  const subjects = R.commentSubjects(record, record.comments[0]);
  assert.ok(subjects.length > 1, 'the screen is used by more than one scenario');
  const spec = renderSpec(record, project());
  assert.equal(spec.match(/^- Dev on the screen “One habit”, at “Add habit”: "Move it\."/gm).length, 1, 'listed once among the open comments');
  assert.match(spec, /^- \[ \] .*Move it\./m, 'and the ready check says what it holds');
  assert.equal(renderFeature(record, project()).match(/# Open comment from Dev, at “Add habit”: Move it\./g).length, subjects.length);
  const held = record.stage.plan.orders.filter((o) => subjects.includes(o.scenario));
  assert.ok(held.length > 1);
  for (const order of held) assert.match(renderOrder(record, project(), order.id), /## Still open\n\n- Dev on the screen “One habit”/, order.id);
});
