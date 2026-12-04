// An answer in a person's own words: written, kept, changed, backed out, estimated, and read by every later step.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as H from '../../src/core/history.js';
import * as R from '../../src/core/record.js';
import { renderSpec } from '../../src/core/render.js';
import { checkStage } from '../../src/core/validate.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));
const project = () => load('habit-project');
const at = (minute = 0) => `2026-12-04T10:${String(minute).padStart(2, '0')}:00Z`;
const product = { by: 'Lane', seat: 'product', at: at() };
const mia = { by: 'Mia', seat: 'product', at: at(1) };
const eng = { by: 'Dev', seat: 'engineering', at: at(2) };
const agent = { by: 'agent', seat: 'agent', at: at(3) };
const WORDS = 'A ring fills toward the weekly goal.\nTapping it shows the days done.';
const estimate = (text, over = {}) => ({
  for: text, cost: { n: 2, lo: 1.5, hi: 3, basis: 'one ring and one rule' }, tradeoff: 'Gives up the plain counter.',
  states: [], states_change: 'Adds a sheet with the days done.', flags: [], needs_eng: false, ...over,
});
const own = (record, text = WORDS, who = product, was) => R.writeOwn(record, 'frequency', text, was, who);
const optionOf = (record, id = 'frequency') => R.allDecisions(record).find((d) => d.id === id).options.find((o) => o.own);

test('an answer in own words is chosen like an option, and an old record without one is unchanged', () => {
  const before = load('habit-record');
  assert.equal(before.own, undefined);
  assert.equal(R.ownEntry(before, 'frequency'), null);
  assert.ok(R.allDecisions(before).every((d) => d.options.every((o) => !o.own)), 'an old record has no own option');
  assert.deepEqual(R.unestimated(before), []);

  const { record, log } = own(before);
  assert.deepEqual(record.own.frequency, { text: WORDS, by: 'Lane', seat: 'product', at: at() });
  assert.equal(record.choices.frequency.option, R.OWN);
  assert.deepEqual([log.op, log.args.decision, log.args.text], ['write-own', 'frequency', WORDS]);
  const option = optionOf(record);
  assert.equal(option.then, WORDS);
  assert.equal(option.name, 'A ring fills toward the weekly goal.');
  assert.equal(option.estimated, false);
  const scenario = R.scenarios(record, 1).find((s) => s.id === 'frequency');
  assert.deepEqual([scenario.option, scenario.then, scenario.own], [R.OWN, WORDS, true]);
  assert.deepEqual(R.unestimated(record), ['frequency']);
  assert.match(R.readyCheck(record, project()).find((l) => l.id === 'open').detail, /is not estimated yet/);
});

test('the words are checked and tidied, never rewritten', () => {
  const record = load('habit-record');
  for (const [text, why] of [['', /cannot be empty/], ['   \n\t ', /cannot be empty/], ['<> ** ## --', /needs words, not only symbols/], ['x'.repeat(R.OWN_MAX + 1), /2001 characters long/], [42, /is text/]]) {
    assert.throws(() => own(record, text), why);
  }
  const html = '<img src=x onerror=alert(1)> **bold** & "quotes"';
  assert.equal(own(record, html).record.own.frequency.text, html, 'HTML and Markdown are kept as typed: the app shows them as text');
  const messy = '  First line\r\n\r\n\r\n\r\nSecond​ line\u0007   \t\nthird  ';
  assert.equal(own(record, messy).record.own.frequency.text, 'First line\n\nSecond line\nthird');
  assert.equal(own(record, 'x'.repeat(R.OWN_MAX)).record.own.frequency.text.length, R.OWN_MAX);
});

test('only product answers directly; engineering proposes, and a locked decision refuses', () => {
  const record = load('habit-record');
  assert.throws(() => own(record, WORDS, eng), /Only product answers a decision directly/);
  const handedOff = { ...record, handoff: { by: 'Lane', at: at() } };
  assert.throws(() => own(handedOff), R.Refused);
});

test('two people: words saved meanwhile by someone else are never overwritten', () => {
  const first = own(load('habit-record'), 'Mine.', product, '').record;
  // Mia started from Lane's words: hers replace them.
  const second = own(first, 'Hers, after reading mine.', mia, 'Mine.').record;
  assert.equal(second.own.frequency.text, 'Hers, after reading mine.');
  // Lane still has the old words in an open field: refused, and nothing changes.
  assert.throws(() => own(second, 'Mine again.', product, 'Mine.'), /Mia changed this answer while you were writing\. Your words are kept/);
  // Someone else wrote one while this person started from nothing.
  assert.throws(() => own(first, 'Also mine.', mia, ''), /Lane wrote this answer while you were writing/);
  // The same person in another window.
  assert.throws(() => own(second, 'Other window.', mia, 'Mine.'), /changed in another window/);
  // A caller that does not say where it started (the command line) just writes.
  assert.equal(own(second, 'Plain.', product).record.own.frequency.text, 'Plain.');
});

test('two people: a newer choice made while someone writes is never replaced unseen', () => {
  const record = load('habit-record');
  const seen = record.choices.frequency?.option ?? '';
  const name = R.allDecisions(record).find((d) => d.id === 'frequency').options.find((o) => o.id === 'count').name;
  // Mia chose a proposed option while Lane was writing words, or a note for the option Lane saw chosen.
  const chose = R.choose(record, 'frequency', 'count', mia).record;
  const write = (who, from) => R.writeOwn(chose, 'frequency', 'Mine.', '', who, from);
  assert.throws(() => write(product, seen), new RegExp(`Mia chose “${name}” while you were writing\\. Your words are kept`));
  assert.throws(() => write(mia, seen), /was chosen in another window/);
  // Lane read it and saves knowingly, from the choice now made; or the caller says nothing (the command line).
  assert.equal(write(product, 'count').record.choices.frequency.option, R.OWN);
  assert.equal(write(product).record.choices.frequency.option, R.OWN);
  // A choice taken back since is no conflict.
  const open = { ...record, choices: Object.fromEntries(Object.entries(record.choices).filter(([id]) => id !== 'frequency')) };
  assert.equal(R.writeOwn(open, 'frequency', 'Mine.', '', product, 'count').record.choices.frequency.option, R.OWN);

  const noted = R.choose(record, 'history', 'week', product).record;
  const moved = R.choose(noted, 'history', 'month', mia).record;
  assert.throws(() => R.noteChoice(moved, 'history', 'Weeks start on Monday.', product, 'week'), /Mia chose “[^”]+” while you were writing your note\. Your note is kept/);
  assert.equal(R.noteChoice(moved, 'history', 'Months are enough.', product, 'month').record.choices.history.note, 'Months are enough.');
  // Words written meanwhile replace a choice too: a note for the proposed option is refused.
  const words = R.writeOwn(noted, 'history', 'A calendar strip.', '', mia).record;
  assert.throws(() => R.noteChoice(words, 'history', 'Weeks start on Monday.', product, 'week'), /Mia chose “A calendar strip\.” while you were writing your note/);
});

test('backing out: another option, or removing the answer, which opens the decision again', () => {
  const written = own(load('habit-record')).record;
  const other = R.choose(written, 'frequency', 'count', product).record;
  assert.equal(other.choices.frequency.option, 'count');
  assert.equal(other.own.frequency.text, WORDS, 'the words stay as a card to choose again');
  assert.deepEqual(R.unestimated(other), [], 'an answer not chosen needs no price');
  assert.equal(R.choose(other, 'frequency', R.OWN, product).record.choices.frequency.option, R.OWN);

  const priced = R.reprice(written, 'frequency', R.OWN, 3, 'The ring needs a custom shape.', eng).record;
  const { record, log } = R.clearOwn(priced, 'frequency', product);
  assert.equal(record.own.frequency, undefined);
  assert.equal(record.choices.frequency, undefined);
  assert.equal(record.prices[`frequency/${R.OWN}`], undefined);
  assert.deepEqual([log.op, log.args.chosen, log.args.text], ['clear-own', true, WORDS]);
  assert.throws(() => R.clearOwn(record, 'frequency', product), /has no answer in own words/);
  assert.throws(() => R.clearOwn(written, 'frequency', eng), R.Refused);
});

test('a note travels with a proposed option’s choice, and stays with that option only', () => {
  const record = load('habit-record');
  const noted = R.choose(record, 'history', 'week', product, 'Only the current week matters to them.');
  assert.equal(noted.record.choices.history.note, 'Only the current week matters to them.');
  assert.equal(noted.log.args.note, 'Only the current week matters to them.');
  assert.equal(R.choose(noted.record, 'history', 'week', product).record.choices.history.note, 'Only the current week matters to them.', 'choosing again keeps it');
  assert.equal(R.choose(noted.record, 'history', 'month', product).record.choices.history.note, undefined, 'another option leaves it behind');

  const changed = R.noteChoice(noted.record, 'history', 'Weeks start on Monday.', product);
  assert.equal(changed.record.choices.history.note, 'Weeks start on Monday.');
  assert.deepEqual([changed.log.op, changed.log.args.option], ['note-choice', 'week']);
  assert.equal(R.noteChoice(changed.record, 'history', '  ', product).record.choices.history.note, undefined, 'blank removes it');
  assert.throws(() => R.noteChoice(changed.record, 'history', 'Weeks start on Monday.', product), /already says that/);
  assert.throws(() => R.noteChoice(changed.record, 'history', 'x'.repeat(R.NOTE_MAX + 1), product), /Keep it to 500/);
  assert.throws(() => R.noteChoice({ ...record, choices: {} }, 'history', 'Hi.', product), /Choose an answer/);

  const spec = renderSpec(changed.record, project());
  assert.ok(spec.includes('Weeks start on Monday.'), 'the spec carries the note');
  assert.notEqual(R.specVersion(changed.record, project()), R.specVersion(record, project()), 'a note is a new spec');
});

test('an agent estimates the words as they stand, and a change of words needs a new estimate', () => {
  const written = own(load('habit-record')).record;
  assert.throws(() => R.estimateOwn(written, 'frequency', estimate(WORDS), product), /An agent estimates/);
  assert.throws(() => R.estimateOwn(written, 'frequency', estimate('Older words.'), agent), /changed while it was being estimated/);

  const { record, log } = R.estimateOwn(written, 'frequency', estimate(WORDS), agent);
  assert.deepEqual([log.op, log.args.n, log.args.lo, log.args.hi], ['estimate-own', 2, 1.5, 3]);
  const option = optionOf(record);
  assert.deepEqual([option.estimated, option.cost.n, option.tradeoff, option.statesChange], [true, 2, 'Gives up the plain counter.', 'Adds a sheet with the days done.']);
  assert.deepEqual(R.unestimated(record), []);
  assert.ok(R.readyCheck(record, project()).find((l) => l.id === 'open').pass);
  const before = R.totals(written, project()).slice1;
  assert.equal(R.totals(record, project()).slice1, before + 2, 'Scope counts the estimate');

  const edited = own(record, 'A ring, and a streak under it.', product, WORDS).record;
  assert.equal(optionOf(edited).estimated, false, 'an estimate is for the words it was made from');
  assert.deepEqual(R.unestimated(edited), ['frequency']);
  // An engineer's price stands in for an estimate.
  assert.deepEqual(R.unestimated(R.reprice(edited, 'frequency', R.OWN, 4, 'Two parts.', eng).record), []);
});

test('the estimate is checked like an option’s price', () => {
  const settings = project();
  const good = { cost: { n: 2, lo: 1, hi: 3, basis: 'one ring' }, tradeoff: 'Gives up the counter.', states: [], states_change: '', flags: [], needs_eng: false, notes: [] };
  const states = (settings.playbook.required_states ?? []).map((s) => ({ s, how: 'na', text: 'Does not apply.' }));
  assert.deepEqual(checkStage('estimate', { ...good, states }, { project: settings }), []);
  const signoff = { project: { ...settings, playbook: { ...settings.playbook, signoff: ['data-model'] } } };
  assert.ok(checkStage('estimate', { ...good, states, flags: ['privacy'] }, signoff).some((p) => p.path === 'flags[0]'), 'only a sign-off area of the project');
  assert.ok(checkStage('estimate', { ...good, states, needs_eng: true, cost: { n: 2, lo: 2, hi: 2, basis: 'x' } }, signoff).some((p) => p.path === 'cost.hi'), 'needs engineering: a range');
  if (settings.playbook.required_states?.length) assert.ok(checkStage('estimate', good, { project: settings }).some((p) => p.path === 'states'));
});

test('the words reach the spec on one line, the layout is drawn again when they change, and restore brings them back', () => {
  const record = load('habit-record');
  const written = own(record, 'A ring fills.\n# Not a heading', product);
  const spec = renderSpec(written.record, project());
  assert.match(spec, /^Then a ring fills\. # Not a heading$/m, 'one line: the words cannot start a heading of their own');
  assert.ok(!/^# Not a heading/m.test(spec));
  assert.match(spec, /- Chosen: an answer in their own words, .*\(not estimated yet\)/);
  assert.match(spec, /- Set aside: Daily or weekly count, Chosen weekdays, Every few days\n/, 'the chosen answer is not set aside');

  const drawn = { ...written.record, layoutFor: undefined };
  const matched = R.layoutMatchesChoices({ ...drawn, layoutFor: layoutFor(written.record) });
  assert.ok(matched);
  const edited = own(written.record, 'A ring fills slowly.', product).record;
  assert.equal(R.layoutMatchesChoices({ ...edited, layoutFor: layoutFor(written.record) }), false);

  // Restore: back to before the words, then forward to them again.
  let lines = [written.log];
  const removed = R.clearOwn(written.record, 'frequency', mia);
  lines = [...lines, removed.log];
  const back = H.restore(removed.record, lines, 0, { ...product, at: at(9) });
  assert.equal(back.record.own.frequency.text, 'A ring fills.\n# Not a heading');
  assert.equal(back.record.choices.frequency.option, R.OWN);
});

// The fingerprint the layout stage stores: taken from a record that was just "drawn".
function layoutFor(record) {
  const next = R.applyStage(record, 'layout', record.stage.layout, { by: 'agent', seat: 'agent', at: at(5) });
  return (next.record ?? next).layoutFor;
}
