// An answer in a person's own words: written, kept, changed, backed out, estimated, and read by every later step.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as H from '../../src/core/history.js';
import * as R from '../../src/core/record.js';
import { literal, renderBacklog, renderBrief, renderOrder, renderSpec } from '../../src/core/render.js';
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
  for (const [text, why] of [['', /cannot be empty/], ['   \n\t ', /cannot be empty/], ['<> ** ## --', /needs words, not only symbols/], ['x'.repeat(R.OWN_MAX + 1), /is 2,001 characters long\. Keep it to 2,000/], [42, /is text/]]) {
    assert.throws(() => own(record, text), why);
  }
  const html = '<img src=x onerror=alert(1)> **bold** & "quotes"';
  assert.equal(own(record, html).record.own.frequency.text, html, 'HTML and Markdown are kept as typed: the app shows them as text');
  const messy = '  First line\r\n\r\n\r\n\r\nSecond​ line\u0007   \t\nthird  ';
  assert.equal(own(record, messy).record.own.frequency.text, 'First line\n\nSecond line\nthird');
  assert.equal(own(record, 'x'.repeat(R.OWN_MAX)).record.own.frequency.text.length, R.OWN_MAX);
  // Bidirectional overrides would show the words, and a refusal quoting them, reversed.
  assert.equal(own(record, 'Ring\u202e gnol\u202c and \u2066days\u2069.').record.own.frequency.text, 'Ring gnol and days.');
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
  assert.match(spec, /^~~~gherkin\n.*\n.*\nThen A ring fills\. # Not a heading\n~~~$/m, 'one line, as written, inside the scenario’s code fence: it cannot start a heading of its own');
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

test('a note is not saved over a choice made meanwhile by choosing again', () => {
  const record = load('habit-record');
  // Lane drafts a note while "month" is chosen; Mia then chooses "week".
  const moved = R.choose(record, 'history', 'week', mia).record;
  assert.throws(() => R.choose(moved, 'history', 'month', product, 'Months are enough.', 'month'), /Mia chose “[^”]+” while you were writing your note\. Your note is kept/);
  assert.equal(R.choose(moved, 'history', 'month', product, 'Months are enough.', 'week').record.choices.history.note, 'Months are enough.', 'chosen knowingly, from the newer choice');
  assert.equal(R.choose(moved, 'history', 'week', product, 'Weeks.', 'month').record.choices.history.note, 'Weeks.', 'the same choice is no conflict');
  assert.equal(R.choose(moved, 'history', 'month', product, 'Plain.').record.choices.history.option, 'month', 'a caller that does not say (the command line) just chooses');
});

test('new words drop the price and sign-offs given for the old ones, so they are estimated afresh', () => {
  const written = own(load('habit-record'), 'A ring.').record;
  const priced = R.reprice(written, 'frequency', R.OWN, 7, 'The ring needs a custom shape.', eng).record;
  const signed = { ...priced, signoffs: [...priced.signoffs, { decision: 'frequency', option: R.OWN, flag: 'data-model', by: 'Dev', at: at(4) }] };
  assert.deepEqual(R.unestimated(signed), [], 'an engineer’s price stands in for an estimate');
  const same = own(signed, 'A ring.', product, 'A ring.').record;
  assert.equal(same.prices[`frequency/${R.OWN}`].n, 7, 'the same words keep it');
  const { record, log } = own(signed, 'A ring and a list of days.', product, 'A ring.');
  assert.equal(record.prices[`frequency/${R.OWN}`], undefined);
  assert.deepEqual(record.signoffs.filter((x) => x.option === R.OWN), []);
  assert.deepEqual(log.args.dropped, { price: true, signoffs: 1 });
  assert.deepEqual(R.unestimated(record), ['frequency'], 'the new words wait for an estimate');
});

test('the answer’s id cannot be a proposed option’s, and records saved with the old id are read', () => {
  assert.doesNotMatch(R.OWN, /^[a-z0-9][a-z0-9-]*$/, 'no proposed option can have it');
  const record = load('habit-record');
  const decisions = structuredClone(record.stage.decisions);
  const frequency = decisions.decisions.find((d) => d.id === 'frequency');
  frequency.options.push({ ...frequency.options[0], id: 'own', name: 'A proposal called own', thin: false });
  const both = own({ ...record, stage: { ...record.stage, decisions } }).record;
  const options = R.allDecisions(both).find((d) => d.id === 'frequency').options;
  assert.deepEqual(options.filter((o) => o.id === 'own' || o.own).map((o) => o.name), ['A proposal called own', WORDS.split('\n')[0]]);
  assert.ok(renderSpec(both, project()).includes(`Then ${literal(WORDS)}`), 'the spec reads the answer, not the proposal called own');

  // Saved with the old id: read as the answer, with its price and sign-offs.
  const old = { ...own(record).record };
  old.choices = { ...old.choices, frequency: { ...old.choices.frequency, option: 'own' } };
  old.prices = { 'frequency/own': { n: 3, by: 'Dev', at: at(), why: 'x' } };
  old.signoffs = [{ decision: 'frequency', option: 'own', flag: 'data-model', by: 'Dev', at: at() }];
  const read = R.upgradeOwn(old);
  assert.equal(read.choices.frequency.option, R.OWN);
  assert.equal(read.prices[`frequency/${R.OWN}`].n, 3);
  assert.equal(read.signoffs[0].option, R.OWN);
  assert.equal(R.upgradeOwn(record), record, 'a record without answers is returned as it is');
  // Where a proposed option really is called "own", the old id stays that option.
  const proposal = { ...both, choices: { ...both.choices, frequency: { option: 'own', by: 'Lane', at: at() } } };
  assert.equal(R.upgradeOwn(proposal).choices.frequency.option, 'own');
});

test('words people write print literally in the spec and the work orders, as written', () => {
  const words = 'A missed day keeps the ring grey. **bold** <b>b</b> <script>alert(1)</script> [x](javascript:alert(1)) a_b `c` | ~s~';
  const written = own(load('habit-record'), words).record;
  const noted = R.choose(written, 'history', 'month', product, '# Heads <img src=x onerror=alert(1)> **loud**').record;
  const escaped = literal(words);
  assert.equal(escaped, 'A missed day keeps the ring grey. \\*\\*bold\\*\\* \\<b\\>b\\</b\\> \\<script\\>alert(1)\\</script\\> \\[x\\](javascript:alert(1)) a\\_b \\`c\\` \\| \\~s\\~');
  assert.equal(literal('1. one'), '1\\. one');
  assert.equal(literal('- two'), '\\- two');
  assert.equal(literal('&amp; & more'), '\\&amp; & more');

  const spec = renderSpec(noted, project());
  // Inside the scenario's code fence Markdown is not read: the words stand as written, capital and full stop kept.
  assert.ok(spec.includes(`~~~gherkin\nGiven a person building habits is adding a habit to do\nWhen they choose how often it repeats\nThen ${words}\n~~~`));
  assert.ok(spec.includes('- Note: \\# Heads \\<img src=x onerror=alert(1)\\> \\*\\*loud\\*\\*'), 'outside it, escaped');
  const outside = spec.replace(/^~~~[^\n]*\n[\s\S]*?\n~~~$/gm, '');
  const unescaped = [/\*\*bold/, /(?<!\\)<b>/, /(?<!\\)<script/, /(?<!\\)\]\(javascript:/, /(?<!\\)<img/, /\*\*loud/];
  for (const raw of unescaped) assert.doesNotMatch(outside, raw);
  assert.ok(!/[\uE000\uE001]/.test(spec), 'no marks left behind');

  const order = renderOrder(noted, project(), 'frequency');
  assert.ok(order.includes(`Then ${escaped}`), 'the work order is plain Markdown: escaped, capital and full stop kept');
  assert.doesNotMatch(order, /(?<!\\)<script/);
  const history = renderOrder(noted, project(), 'history');
  assert.match(history, /## Note with the choice\n\n\\# Heads \\<img src=x onerror=alert\(1\)\\> \\\*\\\*loud\\\*\\\*\n/, 'the work order carries the note');
  assert.doesNotMatch(history, /(?<!\\)<img/);

  const set = R.choose(written, 'frequency', 'count', product).record;
  assert.ok(renderOrder(set, project(), 'frequency').includes('\\*\\*bold\\*\\*'), 'set aside, its name is escaped in Do not build');
  assert.ok(!renderOrder(set, project(), 'frequency').includes('**bold**'));
});

test('restore brings back the estimate made for the words, from anywhere in the log, without asking an agent again', () => {
  const first = own(load('habit-record'), 'Words A.');
  const priced = R.estimateOwn(first.record, 'frequency', estimate('Words A.'), agent);
  const second = own(priced.record, 'Words B.', product, 'Words A.');
  const log = [first.log, priced.log, second.log];
  assert.deepEqual(priced.log.args.estimate.cost, estimate('Words A.').cost, 'the log keeps the whole estimate');
  for (const index of [0, 1]) {
    const back = H.restore(second.record, log, index, { ...product, at: at(9) }).record;
    assert.equal(back.own.frequency.text, 'Words A.');
    assert.equal(R.ownEstimate(back.own.frequency)?.tradeoff, 'Gives up the plain counter.', `restored to line ${index}`);
    assert.deepEqual(R.unestimated(back), []);
  }
  assert.equal(H.standingAt(second.record, log, 1).own.frequency.estimate.for, 'Words A.');
});

test('the log keeps the words a price or a choice was for, and an answer in own words takes no note', () => {
  const first = own(load('habit-record'), 'Words A.');
  const priced = R.reprice(first.record, 'frequency', R.OWN, 9, 'A custom ring.', eng);
  assert.equal(priced.log.args.words, 'Words A.', 'a price names the words it was for');
  const other = R.choose(priced.record, 'frequency', 'count', product).record;
  assert.equal(R.choose(other, 'frequency', R.OWN, product).log.args.words, 'Words A.');
  assert.equal(R.choose(other, 'history', 'week', product).log.args.words, undefined, 'a proposed option needs none');

  // The words say it all: the app, the HTTP API and the command line all refuse a note on them.
  assert.throws(() => R.noteChoice(first.record, 'frequency', 'Keep it calm.', product), /takes no note/);
  assert.throws(() => R.choose(other, 'frequency', R.OWN, product, 'Keep it calm.'), /takes no note/);
  assert.equal(R.choose(other, 'frequency', R.OWN, product, '').record.choices.frequency.note, undefined, 'an empty one is no note');
});

test('a note never replaces a newer note unseen, a choice taken back refuses it, and the same note twice is refused', () => {
  const record = load('habit-record');
  const lanes = R.choose(record, 'history', 'week', product, 'Weeks.').record;
  const mias = R.noteChoice(lanes, 'history', 'Weeks start on Monday.', mia, 'week', 'Weeks.').record;
  // Lane's open field still started from "Weeks.": refused, Mia's note stands.
  assert.throws(() => R.noteChoice(mias, 'history', 'Weeks, Sunday first.', product, 'week', 'Weeks.'), /The note on this choice was changed while you were writing yours\. Your note is kept/);
  assert.equal(R.noteChoice(mias, 'history', 'Weeks, Sunday first.', product, 'week', 'Weeks start on Monday.').record.choices.history.note, 'Weeks, Sunday first.', 'knowingly, from hers');
  assert.throws(() => R.noteChoice(R.noteChoice(lanes, 'history', '', mia).record, 'history', 'More.', product, 'week', 'Weeks.'), /was removed while you were writing/);
  // Choosing with a note begun while "week" had none, after Mia chose it with one.
  const chosen = R.choose(record, 'history', 'week', mia, 'Mia’s reason.').record;
  assert.throws(() => R.choose(chosen, 'history', 'week', product, 'Lane’s reason.', '', ''), /A note was added to this choice while you were writing yours/);
  assert.equal(R.choose(chosen, 'history', 'week', product, 'Lane’s reason.', 'week', 'Mia’s reason.').record.choices.history.note, 'Lane’s reason.');
  // The choice was taken back meanwhile.
  const open = { ...lanes, choices: Object.fromEntries(Object.entries(lanes.choices).filter(([id]) => id !== 'history')) };
  assert.throws(() => R.noteChoice(open, 'history', 'Late.', product, 'week', 'Weeks.'), /taken back while you were writing your note\. Your note is kept/);
  // The same choice with the same note only repeats a line of the log.
  assert.throws(() => R.choose(lanes, 'history', 'week', product, 'Weeks.'), /already chosen with that note/);
});

// The log of a record that starts as the fixture stands.
const startLine = (record) => ({ at: at(), by: 'Lane', seat: 'product', op: 'restore', args: { to: { choices: record.choices, slice: record.slice, thin: record.thin } } });

test('a note is a point of the log to go back to', () => {
  const record = load('habit-record');
  const first = R.choose(record, 'history', 'week', product, 'Weeks.');
  const second = R.noteChoice(first.record, 'history', 'Weeks start on Monday.', product);
  const log = [startLine(record), first.log, second.log];
  assert.equal(H.restoreWhy(second.record, log, 2), 'The choices and cuts already stand as they did then');
  assert.equal(H.restoreWhy(second.record, log, 1), null, 'only the note differs, and that is a change');
  const back = H.restore(second.record, log, 1, { ...product, at: at(9) });
  assert.equal(back.record.choices.history.note, 'Weeks.');
  assert.deepEqual(back.log.args.changed, ['history']);
});

test('removing or rewriting words that changed, or went, meanwhile is refused', () => {
  const first = own(load('habit-record'), 'Mine.').record;
  const second = own(first, 'Hers.', mia, 'Mine.').record;
  assert.throws(() => R.clearOwn(second, 'frequency', product, 'Mine.'), /Mia changed this answer since you looked\. Nothing was removed/);
  assert.equal(R.clearOwn(second, 'frequency', product, 'Hers.').record.own.frequency, undefined);
  assert.equal(R.clearOwn(second, 'frequency', product).record.own.frequency, undefined, 'a caller that does not say just removes');
  const gone = R.clearOwn(second, 'frequency', mia).record;
  assert.throws(() => own(gone, 'Mine, edited.', product, 'Hers.'), /This answer was removed while you were writing\. Your words are kept/);
  assert.equal(own(gone, 'Mine, edited.', product, '').record.own.frequency.text, 'Mine, edited.', 'saved again knowingly');
});

test('new words leave the old estimate behind; a restore to other words drops a price and sign-offs given for the newer ones', () => {
  const record = load('habit-record');
  const a = own(record, 'Words A.');
  const estimated = R.estimateOwn(a.record, 'frequency', estimate('Words A.'), agent);
  assert.equal(own(estimated.record, 'Words A.', product, 'Words A.').record.own.frequency.estimate.for, 'Words A.', 'the same words keep it');
  const b = own(estimated.record, 'Words B.', product, 'Words A.');
  assert.equal(b.record.own.frequency.estimate, undefined, 'no estimate for other words is kept: --json shows none');
  const priced = R.reprice(b.record, 'frequency', R.OWN, 9, 'B needs a sheet.', eng);
  const signed = { ...priced.record, signoffs: [...priced.record.signoffs, { decision: 'frequency', option: R.OWN, flag: 'data-model', by: 'Dev', at: at(5) }] };
  const log = [startLine(record), a.log, estimated.log, b.log, priced.log];
  const back = H.restore(signed, log, 2, { ...product, at: at(9) });
  assert.equal(back.record.own.frequency.text, 'Words A.');
  assert.equal(back.record.prices[`frequency/${R.OWN}`], undefined, 'B’s 9-day correction is not A’s');
  assert.deepEqual(back.record.signoffs.filter((x) => x.option === R.OWN), []);
  assert.deepEqual(back.log.args.dropped, ['frequency']);
  assert.equal(R.optionView(back.record, R.allDecisions(back.record).find((d) => d.id === 'frequency'), optionOf(back.record)).cost.n, 2, 'A is priced by its own estimate');
  assert.match(String(H.restoreWhy(signed, log, 4)), /already stand/, 'B as it stands, with its price, is no point to go back to');
});

test('the note reaches backlog.json and the brief; the web Spec gets the words escaped inside its Gherkin too', () => {
  const words = 'Keep the ring **steady** & calm.';
  const written = own(load('habit-record'), words).record;
  const noted = R.choose(written, 'history', 'month', product, 'Months *only*, <b>please</b>.').record;
  const backlog = renderBacklog(noted, project());
  assert.equal(backlog.work_orders.find((o) => o.scenario === 'history').note, 'Months *only*, <b>please</b>.', 'JSON: as written');
  assert.equal(backlog.work_orders.find((o) => o.scenario === 'frequency').note, null);
  const brief = renderBrief(noted, project());
  assert.ok(brief.includes('   Note with the choice: Months \\*only\\*, \\<b\\>please\\</b\\>.'), 'the brief: escaped');
  // Exported, the Then stands as written inside the Gherkin fence; for the web Spec, which reads inline marks there, it is escaped.
  assert.ok(renderSpec(noted, project()).includes(`Then ${words}\n~~~`));
  const screen = renderSpec(noted, project(), { screen: true });
  assert.ok(screen.includes(`Then ${literal(words)}\n~~~`));
  assert.ok(screen.includes('Months \\*only\\*'));
});
