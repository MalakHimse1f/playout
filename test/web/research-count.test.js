import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import { researchCount } from '../../src/web/js/research/count-model.js';

const load = () => JSON.parse(readFileSync(new URL('../core/fixtures/habit-record.json', import.meta.url)));
const viewOf = (record) => ({
  record,
  has: { research: Boolean(record.stage.research), facts: Boolean(record.stage.facts), decisions: Boolean(record.stage.decisions) },
  facts: R.allFacts(record),
  path: R.path(record),
});
const researched = () => {
  const record = load();
  record.stage.facts = null;
  record.stage.decisions = null;
  record.facts = {};
  record.choices = {};
  return record;
};

test('nothing is counted before research has run', () => {
  const record = researched();
  record.stage.research = null;
  assert.equal(researchCount(viewOf(record)), null);
});

test('at the end of research: what it found, and what convention already answers', () => {
  const record = researched();
  const c = researchCount(viewOf(record));
  assert.deepEqual(c.found, { findings: 4, components: record.stage.ground.catalog.length, conventions: record.stage.ground.conventions.length });
  assert.equal(c.settled, 3);
  assert.deepEqual([c.yours, c.total], [null, null], 'the team decisions are not drawn yet, so no number is made up');
  assert.equal(c.headline, 'Research found 4 findings. Convention already answers 3 questions.');
  assert.equal(c.left, 'Left to decide: the facts come next, then the decisions only your team can make.');
});

test('with the facts found, what is left starts with confirming them', () => {
  const record = researched();
  record.stage.facts = load().stage.facts;
  const c = researchCount(viewOf(record));
  assert.equal(c.left, 'Left to decide: 4 facts to confirm, then the decisions only your team can make.');
  record.facts = load().facts;
  assert.equal(researchCount(viewOf(record)).left, 'Left to decide: the decisions only your team can make. They are drawn next.');
});

test('the facts still to confirm are named by what they are about', () => {
  const record = load();
  assert.equal(researchCount(viewOf(record)).facts.line, null);
  record.facts = {};
  assert.equal(researchCount(viewOf(record)).facts.line, 'First, 4 facts to confirm: audience, outcome, data and platforms.');
  record.facts = { audience: load().facts.audience, outcome: load().facts.outcome, data: load().facts.data };
  assert.equal(researchCount(viewOf(record)).facts.line, 'First, 1 fact to confirm: platforms.');
});

test('once the decisions are drawn: how many the feature holds, how many are yours and how many are open', () => {
  const record = load();
  record.choices = { frequency: record.choices.frequency };
  const view = viewOf(record);
  const c = researchCount(view);
  assert.equal(c.settled, 5, 'what research settled and what the decisions stage settled');
  assert.equal(c.yours, view.path.length);
  assert.equal(c.total, view.path.length + 5);
  assert.equal(c.headline, `${view.path.length + 5} decisions in this feature. ${view.path.length} are yours.`);
  assert.equal(c.left, `Left to decide: ${view.path.length - 1} of your ${view.path.length}.`);
  assert.deepEqual(c.decisions.map((d) => [d.id, d.chosen]).slice(0, 2), [['frequency', true], ['avoid-logging', false]]);
});

test('a line settled twice in the same words is counted once, and a finished feature has nothing left', () => {
  const record = load();
  record.stage.decisions.settled.push({ id: 'again', text: record.stage.research.settled[0].text, source: 'x', footing: 'assumed' });
  const c = researchCount(viewOf(record));
  assert.equal(c.settled, 5);
  assert.equal(c.left, 'Nothing is left to decide. Every one of yours has an answer.');
});
