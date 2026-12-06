// PL-265: once the next round starts, the layout kept from the slice before is not the new slice's. The step the
// project page names (currentStep) is what the current slice has reached, not Layout or Spec for screens drawn earlier.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import * as R from '../../src/core/record.js';
import { settings } from '../server/helpers.js';
import { signedOff } from './next-round-fixture.js';

const project = settings();
const lane = { by: 'Lane', seat: 'product', at: '2026-12-04T12:00:00Z' };
const playout = { by: 'playout', seat: 'agent', at: '2026-12-04T12:30:00Z' };
const directions = JSON.parse(fs.readFileSync(new URL('./fixtures/visual-directions.json', import.meta.url)));

/** Slice 1 laid out, handed off, built and signed off; the next round has just started. */
const slice2 = () => R.startNextRound(signedOff(), lane).record;

test('slice 2 just started: the project page does not name Layout or Spec for screens drawn for slice 1', () => {
  const before = signedOff();
  assert.ok(before.stage.layout, 'slice 1 was laid out');
  const record = slice2();
  assert.ok(record.stage.layout, 'the old screens stay on the record for the new layout to start from');
  const step = R.currentStep(record, project);
  assert.ok(!['layout', 'spec'].includes(step), `slice 2 shows ${step}`);
  assert.equal(step, 'scope', 'what waited in slice 2 was decided and priced: the slice is being scoped');
  assert.ok(R.effectiveSteps(record, project).includes(step));
});

test('slice 2 with an accepted visual direction stops at Visual, the step before Layout', () => {
  const record = slice2();
  record.visual = { ...structuredClone(directions), by: 'agent', at: '2026-12-05T10:00:00Z', verdicts: {} };
  assert.equal(R.currentStep(record, project), 'visual');
});

test('a fact that rewrites a Given in slice 2 still leaves slice 1\'s screens out of the step', () => {
  const eve = { by: 'Eve', seat: 'engineering', at: '2026-12-04T12:10:00Z' };
  // The audience is each scenario's Given: a new answer would mark a same-slice layout as drawn before the fact changed.
  const changed = R.confirmFact(slice2(), 'audience', 'coach', eve).record;
  assert.ok(changed.stage.layout);
  assert.ok(!['layout', 'spec'].includes(R.currentStep(changed, project)));
  assert.equal(R.layoutMatchesChoices(changed), false, 'the old screens still read as drawn for other choices');
});

test('a concept setting changed in slice 2 still leaves slice 1\'s screens out of Layout and Spec', () => {
  const slice1 = signedOff();
  slice1.brief.concept = { depth: 'shallow', market: false, primary: 'iphone/portrait' };
  const record = R.startNextRound(slice1, lane).record;
  // A new first device state would mark a same-slice layout as drawn for other concept settings.
  const changed = R.changeConcept(record, ['shallow', false, 'duo/closed', false], lane, project).record;
  assert.ok(changed.stage.layout);
  assert.ok(!['layout', 'spec'].includes(R.currentStep(changed, project)), `slice 2 shows ${R.currentStep(changed, project)}`);
  assert.equal(R.layoutMatchesChoices(changed), false, 'the old screens still read as drawn for other choices');
});

test('once slice 2 is laid out again, the project page names Layout', () => {
  const record = slice2();
  const drawn = R.applyStage(record, 'layout', structuredClone(record.stage.layout), playout).record;
  assert.equal(R.currentStep(drawn, project), 'layout');
});

test('slice 1 keeps its Layout step while its layout waits for new choices', () => {
  const record = structuredClone(signedOff());
  record.handoff = null;
  delete record.stage.plan;
  record.layoutFor = 'fact-changed';
  assert.equal(R.currentStep(record, project), 'layout', 'a stale layout of the same slice is still the step it reached');
});
