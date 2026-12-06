// PL-258: slice 1's review.json stays on disk when the next round starts, but it is not slice 2's review. One rule
// (core/verdicts.js, sliceReview) decides whether a stored review is the current slice's; the Backlog and the hand-off read it.
import assert from 'node:assert/strict';
import test from 'node:test';

import { itemState } from '../../src/core/handoff.js';
import { sliceReview } from '../../src/core/verdicts.js';
import { freshSlice2, signedOff } from './next-round-fixture.js';

// Slice 1 was reviewed at 10:00; the next round started at 12:00 (next-round-fixture.js).
const earlier = { at: '2026-12-04T10:00:00Z', trigger: 'build', checks: [{ name: 'test', ok: true, ms: 900 }] };
const current = { at: '2026-12-04T12:50:00Z', trigger: 'person', checks: [{ name: 'test', ok: false, ms: 800 }] };

test('slice 1’s review is not slice 2’s: slice 2 has none until it is reviewed', () => {
  const next = freshSlice2();
  assert.equal(sliceReview(next, earlier), null);
  assert.equal(sliceReview(next, current), current);
  // A review that says nothing of when it was made cannot be told to be this slice's.
  assert.equal(sliceReview(next, { checks: [] }), null);
  assert.equal(sliceReview(next, null), null);
});

test('in slice 1 its own review is the current review', () => {
  assert.equal(sliceReview(signedOff(), earlier), earlier);
  assert.equal(sliceReview(signedOff(), { checks: [] }).checks.length, 0);
});

test('a work order’s hand-off in slice 2 does not pass on slice 1’s review as the last review', () => {
  const next = freshSlice2();
  const said = (review) => itemState(next, 'history', { review }).lines.filter((l) => l.startsWith('Last review of the feature'));
  assert.deepEqual(said(earlier), []);
  assert.equal(said(current).length, 1);
  assert.match(said(current)[0], /checks test failed/);
});
