// PL-162: whether a feature waits on the person whatever step it reached, the one rule Decide's step mark and the
// project page read, and a minimal record with an empty stage that every reader of the decisions takes without
// throwing.
import assert from 'node:assert/strict';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import { featureTargetIds } from '../../src/core/targets.js';

test('a record with an empty stage and no extra or choices has no decisions, effects or path, and ships to every target', () => {
  for (const record of [{ stage: {} }, { stage: {}, choices: {} }, { id: 'charts', stage: {}, facts: {}, choices: {}, comments: [], runs: [] }]) {
    assert.deepEqual(R.allDecisions(record), []);
    assert.deepEqual(R.effects(record), []);
    assert.deepEqual(R.path(record), []);
    assert.deepEqual(featureTargetIds(record, { targets: ['iphone', 'web'] }, R.effects), ['iphone', 'web']);
    assert.equal(R.currentStep(record, {}), 'brief');
    assert.equal(R.waitsOnPerson(record, {}), false);
  }
});

test('a feature waits on the person while an item it links has an Open D-NN that the record does not answer itself', () => {
  const backlogs = (...decisions) => ({ app: { rows: [{ id: 'SS-040', decisions }, { id: 'SS-042', decisions: [] }] } });
  const open = backlogs({ id: 'D-01', open: true });
  const byItem = { link: { repo: 'app', item: 'SS-040' }, stage: {} };
  const byDecision = { stage: { decisions: { decisions: [{ id: 'totals', options: [], link: { repo: 'app', item: 'SS-040', decision: 'D-01', authority: 'backlog' } }] } } };
  const ours = { stage: { decisions: { decisions: [{ id: 'totals', options: [], link: { repo: 'app', item: 'SS-040', decision: 'D-01', authority: 'record' } }] } } };
  assert.equal(R.waitsOnPerson(byItem, open), true);
  assert.equal(R.waitsOnPerson(byDecision, open), true);
  assert.equal(R.waitsOnPerson(byItem, backlogs({ id: 'D-01', open: false })), false, 'answered');
  assert.equal(R.waitsOnPerson(byItem, {}), false, 'not read');
  assert.equal(R.waitsOnPerson({ link: { repo: 'app', item: 'SS-042' }, stage: {} }, open), false, 'an item with no questions');
  assert.equal(R.waitsOnPerson(ours, open), false, 'a file this record answers: Decide\'s own decision says whether it waits');
  assert.equal(R.waitsOnPerson({ ...ours, link: { repo: 'app', item: 'SS-040' } }, backlogs({ id: 'D-01', open: true }, { id: 'D-02', open: true })), true, 'another Open file of the item');
  assert.deepEqual(R.linkedItems({ ...byDecision, link: { repo: 'app', item: 'SS-040' } }), [{ repo: 'app', item: 'SS-040' }], 'each item once');
});
