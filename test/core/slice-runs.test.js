// PL-134: the current slice's runs are one list (core/sizing.js, sliceRuns) that every "this slice" total reads.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import { featureComparison, inSlice, roundStart, sliceRuns } from '../../src/core/sizing.js';
import { signedOff } from './next-round-fixture.js';

const lane = { by: 'Lane', seat: 'product', at: '2026-12-04T12:00:00Z' };

test('slice 1 counts every run; after the next round starts, slice 2 has none until it runs one', () => {
  const before = signedOff();
  assert.equal(roundStart(before), 0);
  assert.equal(sliceRuns(before).length, 2);

  const next = R.startNextRound(before, lane).record;
  assert.equal(next.runs.length, 2, 'earlier slices keep their runs on the record');
  assert.equal(roundStart(next), Date.parse(lane.at));
  assert.deepEqual(sliceRuns(next), []);

  const plan = { stage: 'plan', at: '2026-12-04T12:30:00Z', ms: 3 * 60_000, ok: true, usage: { input: 40_000, output: 10_000 } };
  next.runs.push(plan);
  assert.deepEqual(sliceRuns(next), [plan]);
});

test('a run stamped as the round starts is the new slice’s, as sliceAt tells; one with no time is not', () => {
  const next = R.startNextRound(signedOff(), lane).record;
  assert.equal(inSlice(next, lane.at), true);
  assert.equal(R.sliceAt(next, lane.at), 2);
  assert.equal(inSlice(next, '2026-12-04T11:59:59Z'), false);
  assert.equal(inSlice(next, undefined), false);
});

test('slice 2’s estimate against actual counts only its own runs', () => {
  const next = R.startNextRound(signedOff(), lane).record;
  next.handoff = { by: 'Lane', at: '2026-12-04T12:10:00Z', snapshot: { sizing: { minutes: { n: 20, lo: 10, hi: 30 }, tokens: { n: 100_000, lo: 50_000, hi: 200_000 } } } };
  assert.equal(featureComparison(next).actualTokens, null, 'nothing measured in slice 2 yet');
  next.runs.push({ stage: 'build', at: '2026-12-04T12:40:00Z', ms: 6 * 60_000, ok: true, usage: { input: 30_000, output: 5_000 } });
  assert.equal(featureComparison(next).actualTokens, 35_000);
});

test('every total for this slice reads the shared slice runs', () => {
  const src = (file) => readFileSync(new URL(`../../src/${file}`, import.meta.url), 'utf8');
  // The Backlog's Measured so far, in the summary and before the slice is planned.
  assert.match(src('web/js/backlog/pane.js'), /sliceMeasured\(s\.view\.record/);
  assert.match(src('web/js/steps/backlog.js'), /sliceMeasured\(s\.view\.record/);
  assert.match(src('web/js/backlog/runs.js'), /runTotals\(sliceRuns\(record\)\)/);
  // A work order's builds, the fix rounds' allowance, and Outcomes' spend for the round.
  assert.match(src('web/js/backlog/pane.js'), /sliceRuns\(ctx\.s\.view\.record\)\.filter/);
  assert.match(src('server/review.js'), /sliceRuns\(ctx\.record\)/);
  assert.match(src('core/outcomes.js'), /runs: sliceRuns\(record\)/);
  // Nothing else totals the record's runs as if they were the slice's.
  assert.doesNotMatch(src('web/js/backlog/pane.js'), /record\.runs/);
  assert.doesNotMatch(src('server/review.js'), /record\.runs/);
});
