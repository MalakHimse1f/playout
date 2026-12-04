// A Given in Decide is selectable like a When: what it holds, what wrote its words, and what put it on the path.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import { givenOf, givenRuns, wordsOf } from '../../src/web/js/decide/given-model.js';
import { specTree } from '../../src/web/js/decide/spectree-model.js';

const load = () => JSON.parse(readFileSync(new URL('../core/fixtures/habit-record.json', import.meta.url)));
const viewOf = (record) => ({
  record,
  has: { facts: Boolean(record.stage.facts), decisions: Boolean(record.stage.decisions) },
  facts: R.allFacts(record),
  decisions: R.allDecisions(record),
  path: R.path(record),
});
const decisionsOf = (record) => record.stage.decisions.decisions;

test('a Given holds its words as rewritten, the words a fact wrote, and the scenario that starts from it', () => {
  const record = load();
  const g = givenOf(viewOf(record), 'frequency');
  const d = R.path(record)[0];
  assert.equal(g.id, 'frequency');
  assert.deepEqual(g.ids, ['frequency']);
  assert.equal(g.text, R.given(record, d));
  assert.equal(g.original, d.given);
  assert.notEqual(g.text, g.original);
  const span = g.words.find((w) => w.source);
  assert.equal(span.text, 'A person building habits');
  assert.deepEqual([span.source.kind, span.source.id, span.source.label, span.source.state], ['fact', 'audience', 'Audience', 'confirmed']);
  assert.equal(g.words.map((w) => w.text).join(''), g.text, 'the words still read as the Given');
  assert.deepEqual(g.sources.map((s) => s.id), ['audience']);
  assert.equal(g.scenarios[0].when, d.when);
  assert.equal(g.scenarios[0].then, d.options.find((o) => o.id === record.choices.frequency.option).then);
  assert.deepEqual([g.n, g.of], [1, R.path(record).length]);
});

test('scenarios that share a Given are one run, opened by the first and by any of them', () => {
  const record = load();
  const [first, second] = decisionsOf(record);
  second.given = first.given;
  const view = viewOf(record);
  const runs = givenRuns(view);
  assert.deepEqual(runs[0].ids, [first.id, second.id]);
  assert.equal(givenOf(view, second.id).id, first.id, 'any scenario under it finds its Given');
  assert.equal(givenOf(view, first.id).scenarios.length, 2);
  assert.equal(givenOf(view, 'nope'), null);
  const tree = specTree({ view, mode: 'given', givenId: first.id });
  const line = tree.items.find((x) => x.type === 'given');
  assert.deepEqual([line.id, line.ids, line.cur], [first.id, [first.id, second.id], true]);
  assert.equal(specTree({ view, mode: 'decision', decisionId: first.id }).items[0].cur, false, 'only open in the Given view');
});

test('a scenario on the path because of an earlier choice names that choice', () => {
  const record = load();
  const [frequency, , week] = decisionsOf(record);
  const picked = record.choices.frequency.option;
  week.needs = [{ ref: frequency.id, is: picked }];
  const g = givenOf(viewOf(record), week.id);
  assert.deepEqual(g.because, [{ id: frequency.id, title: frequency.title, option: frequency.options.find((o) => o.id === picked).name }]);
  assert.deepEqual(givenOf(viewOf(record), 'frequency').because, []);
});

test('the words an effect wrote are found once, ignoring case, and never overlap', () => {
  const fact = { kind: 'fact', id: 'a' };
  const words = wordsOf('A person building habits opens a person building habits view.', [{ to: 'a person building habits', source: fact }, { to: 'building', source: fact }]);
  assert.deepEqual(words.map((w) => [w.text, Boolean(w.source)]), [['A person building habits', true], [' opens a person building habits view.', false]]);
  assert.deepEqual(wordsOf('Plain words.', []), [{ text: 'Plain words.' }]);
});
