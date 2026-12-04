// What the web app says, worked out from a record. The app imports core as '/core/…', as the server
// serves it; the hook below points those at src/core.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import test from 'node:test';

const core = new URL('../../src/core/', import.meta.url).href;
const hook = `export const resolve = (spec, context, next) => next(spec.startsWith('/core/') ? ${JSON.stringify(core)} + spec.slice(6) : spec, context);`;
register(`data:text/javascript,${encodeURIComponent(hook)}`);

const { planQuestions, viewCount } = await import('../../src/web/js/backlog/model.js');

test('the plan’s open questions are listed without their label, and nothing else from its notes', () => {
  const record = { stage: {
    decisions: { notes: ['Open question: asked while deciding'] },
    plan: { notes: ['The orders add up to 17 days.', 'Assumed one list.', 'Open question: Who can remove members?', 'open question - what if the name is taken?'] },
  } };
  assert.deepEqual(planQuestions(record), ['Who can remove members?', 'What if the name is taken?']);
  assert.deepEqual(planQuestions({ stage: {} }), []);
});

test('the Questions view counts the plan’s questions beside the orders that asked one', () => {
  const model = { items: [{ state: 'question' }, { state: 'ready' }], planQuestions: ['a', 'b'], slice2: [] };
  assert.equal(viewCount(model, 'questions'), 3);
  assert.equal(viewCount(model, 'all'), 2);
});

const R = await import('../../src/core/record.js');
const { stillCuttable, stuckWords } = await import('../../src/web/js/scope/words.js');
const load = (name) => JSON.parse(readFileSync(new URL(`../core/fixtures/${name}.json`, import.meta.url)));

const viewOf = (record, settings) => ({ record, totals: R.totals(record, settings), decisions: R.allDecisions(record), scenarios: { 1: R.scenarios(record, 1) } });

test('“Nothing more can be cut” is said only when no card can go later or ship thin', () => {
  const settings = { ...load('habit-project'), allowance: { n: 0.5 } };
  const record = load('habit-record');
  const view = viewOf(record, settings);
  assert.ok(stillCuttable(view, settings).length > 0);
  assert.equal(stuckWords(view, settings, 'product').title, 'No cut is enough');

  const held = viewOf({ ...record, handoff: { by: 'Lane', at: '2026-12-04T08:00:00Z' } }, settings);
  assert.deepEqual(stillCuttable(held, settings), []);
  assert.equal(stuckWords(held, settings, 'product').title, 'Nothing more can be cut');
});

test('over the allowance, a person in the product seat is told whose an exception is', () => {
  const settings = { ...load('habit-project'), allowance: { n: 0.5 } };
  const view = viewOf(load('habit-record'), settings);
  assert.match(stuckWords(view, settings, 'product').way, /Switch your seat to engineering to grant one, if that is you\./);
  assert.doesNotMatch(stuckWords(view, settings, 'engineering').way, /Switch your seat/);
});

const { wireNote } = await import('../../src/web/js/layout/words.js');

test('a borrowed sheet, alert or dialog over another screen says only that much is the same', () => {
  const sameAs = { device: 'iPhone 17', label: 'Portrait', name: 'iPhone 17 (Portrait)' };
  const col = { device: 'iPhone Duo' };
  const under = { name: 'Groceries' };
  const note = (raw, from = sameAs) => wireNote({ raw, sameAs: from, under: raw.over ? under : null }, col);
  assert.equal(note({ over: 'list', sheet: {} }), "Sheet copied from iPhone 17 (Portrait), over this device's Groceries");
  assert.equal(note({ over: 'list', alert: {} }), "Alert copied from iPhone 17 (Portrait), over this device's Groceries");
  assert.equal(note({ over: 'list', alert: { style: 'dialog' } }), "Dialog copied from iPhone 17 (Portrait), over this device's Groceries");
  assert.equal(note({ over: 'list', alert: { style: 'dialog' } }, null), 'Dialog over Groceries');
  assert.equal(note({ body: [] }), 'Same as iPhone 17');
  assert.equal(wireNote({ raw: { body: [] }, sameAs, under: null }, col, { long: true }), 'Same as iPhone 17 (Portrait)');
  assert.equal(wireNote({ raw: { body: [] }, sameAs: null, under: null }, col), '');
});

const { allowanceFrom, basisProblem, stampOf } = await import('../../src/web/js/settings/rules.js');

test('the default allowance is called the default, a set one carries its name', () => {
  assert.equal(allowanceFrom({ n: 10, by: 'product', default: true }), 'the default');
  assert.equal(allowanceFrom({ n: 11, by: 'Lane' }), 'set by Lane');
  assert.equal(allowanceFrom(undefined), '');
});

test('a changed allowance number needs a basis of its own', () => {
  const base = { allowance: { n: 10, basis: 'The default. Change it.', default: true } };
  const draft = (allowance) => ({ allowance: { ...base.allowance, ...allowance } });
  assert.equal(basisProblem(base, draft({})), null);
  assert.match(basisProblem(base, draft({ n: 11 })), /Change the basis/);
  assert.match(basisProblem(base, draft({ n: 11, basis: 'The default. Reworded.' })), /Change the basis/);
  assert.match(basisProblem(base, draft({ n: 11, basis: '  ' })), /Say what/);
  assert.equal(basisProblem(base, draft({ n: 11, basis: 'Two weeks for one person.' })), null);
});

test('a real change of the allowance drops the default; undoing it brings the saved marks back', () => {
  const base = { allowance: { n: 10, basis: 'The default.', by: 'product', on: '2026-12-01', default: true } };
  assert.deepEqual(stampOf(base, { allowance: { ...base.allowance, n: 11 } }, 'Lane', '2026-12-03'), { by: 'Lane', on: '2026-12-03', default: undefined });
  assert.deepEqual(stampOf(base, base, 'Lane', '2026-12-03'), { by: 'product', on: '2026-12-01', default: true });
});

const { byException, readyWords } = await import('../../src/web/js/layout/words.js');

test('Layout says a slice over the allowance is over, by whose exception, and never that it fits', () => {
  const settings = { ...load('habit-project'), allowance: { n: 0.5 } };
  const record = load('habit-record');
  assert.equal(byException(viewOf(record, settings)), null);

  const granted = R.grantException(record, 'The date holds.', { by: 'Ana', seat: 'engineering', at: '2026-12-03T00:00:00.000Z' }, settings).record;
  const view = viewOf(granted, settings);
  assert.deepEqual(byException(view), { by: 'Ana', over: `${view.totals.over} ${view.totals.over === 1 ? 'day' : 'days'}` });
  assert.match(readyWords(view), /over the allowance, by an exception from Ana\./);
  assert.doesNotMatch(readyWords(view), /they fit/);
  assert.match(readyWords(viewOf(record, { ...settings, allowance: { n: 99 } })), /made and they fit/);
});

const { sourceWords, subjectWords, specShown } = await import('../../src/web/js/layout/names.js');
const { openDetail, ruleDetailItems, sliceOneOpenComments } = await import('../../src/web/js/scope/words.js');

const named = {
  stage: {
    ground: { conventions: [{ id: 'empty-list', text: 'An empty list shows an empty state.' }], catalog: [] },
    research: { settled: [{ id: 'quick-entry', text: 'Return adds the item.' }], findings: [] },
    decisions: { decisions: [{ id: 'joining', title: 'How a second person joins', options: [{ id: 'link', name: 'Invite link' }] }], settled: [{ id: 'first-list', text: 'A new list is empty.', source: 'ground: empty-list' }] },
  },
  extra: { decisions: [], options: {} },
  comments: [{ author: 'Ana', on: { kind: 'decision', ref: 'joining' } }],
};

test('a source that points at ids reads as the words behind them', () => {
  assert.equal(sourceWords(named, 'ground: empty-list'), 'Project convention: An empty list shows an empty state.');
  assert.equal(sourceWords(named, 'research: quick-entry; iOS undo convention'), 'Research: Return adds the item. iOS undo convention.');
  assert.equal(sourceWords(named, 'ground: no-such-thing'), 'Project convention: no such thing.');
  assert.equal(sourceWords(named, 'iOS form switch convention'), 'iOS form switch convention');
  assert.equal(sourceWords(named, 'research: the review of 2025'), 'research: the review of 2025');
});

test('the spec as the page shows it names the source and what a comment is on', () => {
  const shown = specShown(named, '- By convention: ground: empty-list, 0.25 days\n- Ana on decision joining: "why?"');
  assert.equal(shown, '- By convention: Project convention: An empty list shows an empty state, 0.25 days\n- Ana on “How a second person joins”: "why?"');
  assert.equal(subjectWords(named, 'option', 'joining/link'), '“Invite link” in “How a second person joins”');
  assert.equal(subjectWords(named, 'part', 'gone'), 'a part');
});

test('Decide counts every decision made, and says how many wait in slice 2', () => {
  const settings = load('habit-project');
  const record = load('habit-record');
  const chosen = R.path(record).filter((d) => record.choices[d.id]);
  const look = (r) => ({ record: r, path: R.path(r) });
  const line = (r) => R.readyCheck(r, settings).find((l) => l.id === 'open');
  const later = chosen.map((d) => { try { return R.setSlice(record, d.id, 2, { by: 'a', seat: 'product', at: '2026-12-03T00:00:00.000Z' }).record; } catch { return null; } }).find(Boolean);
  assert.ok(later);
  const said = openDetail(look(later), { ...line(later), pass: true, detail: '1 decided, 2 by convention' });
  assert.match(said, /^\d+ decided \(\d+ in slice 2\), 2 by convention$/);
  assert.equal(Number.parseInt(said, 10), chosen.length);
});

test('Scope lists only open comments on slice 1 and splits semicolon-joined failure lines', () => {
  const record = {
    ...load('habit-record'),
    slice: { history: 2 },
    comments: [
      { id: 'c1', on: { kind: 'decision', ref: 'frequency' }, state: 'open', author: 'Maya', text: 'First open comment.', versions: [] },
      { id: 'c2', on: { kind: 'decision', ref: 'missed-day' }, state: 'settled', author: 'Dev', text: 'Already settled.', versions: [] },
      { id: 'c3', on: { kind: 'decision', ref: 'history' }, state: 'open', author: 'Sam', text: 'Only in slice 2.', versions: [] },
      { id: 'c4', on: { kind: 'fact', ref: 'audience' }, state: 'open', author: 'Ana', text: 'Fact comment.', versions: [] },
    ],
  };
  const open = sliceOneOpenComments(record, R.scenarios(record, 1));
  assert.deepEqual(open.map((c) => c.id), ['c1', 'c4']);
  assert.deepEqual(ruleDetailItems('First issue; Second issue'), ['First issue', 'Second issue']);
});
