// PL-245: the Limit exceptions tile says every slice is inside the limit only when no slice is over.
import assert from 'node:assert/strict';
import test from 'node:test';

import { computeOutcomes } from '../../src/core/outcomes.js';
import * as R from '../../src/core/record.js';
import { signedOff } from './next-round-fixture.js';

const eve = { by: 'Eve', seat: 'engineering', at: '2026-12-04T08:20:00Z' };
const lane = { by: 'Lane', seat: 'product', at: '2026-12-04T12:00:00Z' };
const tight = { unit: 'days', allowance: { n: 1 } };

const tileOf = (features, settings = tight) => computeOutcomes({ projectId: 'p', projectName: 'P', settings, features })
  .tiles.find((t) => t.id === 'spend');

/** Slice 2 started from the signed-off fixture, with no exception anywhere. */
const slice2 = () => R.startNextRound(signedOff(), lane).record;

test('An over slice without an exception: the tile says 1 slice went over without an exception', () => {
  const record = slice2();
  const tile = tileOf([{ id: 'f', record }]);
  assert.equal(tile.label, 'Limit exceptions');
  assert.equal(tile.sub, '1 slice went over without an exception');
  assert.doesNotMatch(tile.sub, /inside the limit/);
  assert.equal(tile.value, '0');
});

test('an exception granted for slice 1 does not hide slice 2 going over without one', () => {
  const granted = R.grantException(signedOff(), 'Launch week.', eve, tight);
  const record = R.startNextRound(granted.record, lane).record;
  const tile = tileOf([{ id: 'f', record }]);
  assert.equal(tile.sub, '1 slice went over without an exception');
  assert.equal(tile.value, '1', 'slice 1\'s exception still counts in the project history');
});

test('two slices over without an exception are counted together', () => {
  const tile = tileOf([{ id: 'a', record: slice2() }, { id: 'b', record: slice2() }]);
  assert.equal(tile.sub, '2 slices went over without an exception');
});

test('a slice over with an exception that covers it reads as granted', () => {
  const record = slice2();
  const again = R.grantException(record, 'Needed for the demo.', { ...eve, at: '2026-12-04T13:00:00Z' }, tight);
  const tile = tileOf([{ id: 'f', record: again.record }]);
  assert.equal(tile.sub, '1 granted by engineering');
});

test('no slice over and no exception: every slice inside the limit', () => {
  const tile = tileOf([{ id: 'f', record: slice2() }], { unit: 'days', allowance: { n: 1000 } });
  assert.equal(tile.sub, 'Every slice inside the limit');
});
