// PL-133: Outcomes counts only the allowance exceptions granted for the slice each bar belongs to.
import assert from 'node:assert/strict';
import test from 'node:test';

import { computeOutcomes } from '../../src/core/outcomes.js';
import * as R from '../../src/core/record.js';
import { signedOff } from './next-round-fixture.js';

const eve = { by: 'Eve', seat: 'engineering', at: '2026-12-04T08:20:00Z' };
const lane = { by: 'Lane', seat: 'product', at: '2026-12-04T12:00:00Z' };
const settings = { unit: 'days', allowance: { n: 1 } };

/** Slice 1 with an exception granted (record and log), signed off, and slice 2 started. */
function secondRound() {
  const granted = R.grantException(signedOff(), 'Launch week.', eve, settings);
  const next = R.startNextRound(granted.record, lane);
  return { record: next.record, log: [granted.log, next.log] };
}

const outcomesOf = (record, log) => computeOutcomes({ projectId: 'p', projectName: 'P', settings, features: [{ id: 'f', record, log }] });

test('Exception only in slice 1: slice 2 over its allowance shows as over without an exception', () => {
  const { record, log } = secondRound();
  assert.equal(R.sliceNumber(record), 2);
  const out = outcomesOf(record, log);
  const [bar] = out.chart.bars;
  assert.equal(bar.over, true, 'slice 2 runs over its allowance');
  assert.equal(bar.hasException, false, 'the bar does not borrow slice 1\'s exception');
  const [row] = out.slices;
  assert.equal(row.sliceLabel, '2 of 2');
  assert.equal(row.hasException, false);
  assert.deepEqual(row.sliceExceptions, [], 'the size cell lists no exception for slice 2');
  // Slice 1's exception stays in the project's history of exceptions.
  assert.deepEqual(out.exceptions.map((x) => [x.why, x.slice]), [['Launch week.', 1]]);
});

test('an exception granted in slice 2 shows on slice 2', () => {
  const { record, log } = secondRound();
  const again = R.grantException(record, 'Needed for the demo.', { ...eve, at: '2026-12-04T13:00:00Z' }, settings);
  const out = outcomesOf(again.record, [...log, again.log]);
  assert.equal(out.chart.bars[0].hasException, true);
  assert.deepEqual(out.slices[0].sliceExceptions.map((x) => x.why), ['Needed for the demo.']);
  assert.equal(out.exceptions.length, 2);
});

test('an exception the record no longer holds is not counted from the log', () => {
  // Reopening a slice clears its exceptions (history.js); a log line alone does not make the bar "with an exception".
  const { record, log } = secondRound();
  const out = outcomesOf(record, [...log, { op: 'exception', by: 'Eve', at: '2026-12-04T13:00:00Z', args: { why: 'Gone.' } }]);
  assert.equal(out.chart.bars[0].hasException, false);
});

test('an exception for less than the slice is now over does not make the bar "over with an exception"', () => {
  // The ready check and the allowance line count an exception only when it covers how far over the slice is
  // (R.exceptionFor); Outcomes says the same.
  const { record, log } = secondRound();
  const small = R.grantException(record, 'Half a day.', { ...eve, at: '2026-12-04T13:00:00Z' }, { ...settings, allowance: { n: 2 } });
  assert.equal(small.record.exceptions.at(-1).over, 0.5);
  const out = outcomesOf(small.record, [...log, small.log]);
  assert.equal(out.chart.bars[0].over, true);
  assert.equal(R.exceptionFor(small.record, 1.5), undefined, 'the ready check sees no exception for 1.5 over');
  assert.equal(out.chart.bars[0].hasException, false);
  assert.equal(out.slices[0].hasException, false);
  assert.deepEqual(out.slices[0].sliceExceptions.map((x) => x.why), ['Half a day.'], 'it is still listed for slice 2');
});
