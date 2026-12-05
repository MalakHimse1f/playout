// PL-081: after "Start next round", an allowance exception granted for slice 1 no longer covers slice 2, and the
// labels the core gives name the current slice.
import assert from 'node:assert/strict';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import * as H from '../../src/core/history.js';
import { signedOff } from './next-round-fixture.js';

const eve = { by: 'Eve', seat: 'engineering', at: '2026-12-04T08:20:00Z' };
const lane = { by: 'Lane', seat: 'product', at: '2026-12-04T12:00:00Z' };

/** Slice 1 with an open-ended exception, signed off, and the next round started. */
function secondRound({ legacy = false } = {}) {
  const record = signedOff();
  record.exceptions.push({ by: eve.by, at: eve.at, why: 'Launch week.', over: null, ...(legacy ? {} : { slice: 1 }) });
  assert.ok(R.exceptionFor(record, 999), 'the exception covers slice 1');
  return R.startNextRound(record, lane).record;
}

test('slice 2 starts with no allowance exception; the one for slice 1 stays on the record', () => {
  for (const legacy of [false, true]) {
    const next = secondRound({ legacy });
    assert.equal(R.exceptionFor(next, 1), undefined, `no exception carries over (legacy: ${legacy})`);
    assert.deepEqual(R.sliceExceptions(next), []);
    assert.equal(next.exceptions.length, 1, 'slice 1\'s exception is kept as history');
  }
});

test('an exception granted in slice 2 is for slice 2 and covers it', () => {
  const next = secondRound();
  const granted = R.grantException(next, 'Needed for the demo.', { ...eve, at: '2026-12-04T13:00:00Z' }).record;
  assert.equal(granted.exceptions.at(-1).slice, 2);
  assert.equal(R.exceptionFor(granted, 5).why, 'Needed for the demo.');
  assert.deepEqual(R.sliceExceptions(granted).map((x) => x.why), ['Needed for the demo.']);
});

test('the core names the current slice: slice 2 after the next round', () => {
  const next = secondRound();
  assert.equal(R.sliceNumber(next), 2);
  const comments = R.readyCheck(next, {}).find((l) => l.id === 'comments');
  assert.equal(comments.label, 'No open comment on slice 2');
  assert.throws(() => R.judgeScenario(next, 'nope', 'met', '', lane), /no scenario "nope" in slice 2/);
  assert.throws(() => R.startNextRound(next, lane), /Sign off the built slice/);
  assert.throws(() => H.requestException(next, lane, {}), /Slice 2 is within the limit/);
});
