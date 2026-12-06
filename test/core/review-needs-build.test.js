// PL-135: Review the build is offered only once the current slice has a build. One rule (core/verdicts.js,
// sliceHasBuild and reviewWhy) that the Backlog and the server both read.
import assert from 'node:assert/strict';
import test from 'node:test';

import { reviewWhy, sliceHasBuild } from '../../src/core/verdicts.js';
import { freshSlice2, signedOff } from './next-round-fixture.js';

test('a freshly planned slice 2 has no build, though slice 1’s build runs stay on the record', () => {
  const next = freshSlice2();
  assert.ok(next.runs.some((r) => r.stage === 'build'), 'slice 1 was built');
  assert.equal(sliceHasBuild(next), false);
  assert.equal(reviewWhy(next), 'Nothing is built in slice 2 yet. Build first, then review.');
});

test('slice 2 has a build once a build runs in it, or once one of its work orders is done', () => {
  const ran = freshSlice2();
  ran.runs.push({ stage: 'build', at: '2026-12-04T12:40:00Z', ms: 60_000, ok: true });
  assert.equal(sliceHasBuild(ran), true);
  assert.equal(reviewWhy(ran), null);

  const marked = freshSlice2();
  marked.orders.history = { state: 'done' };
  assert.equal(sliceHasBuild(marked), true);
});

test('slice 1 has a build once built, and none before', () => {
  assert.equal(sliceHasBuild(signedOff()), true);
  const planned = signedOff();
  planned.orders = {};
  planned.runs = planned.runs.filter((r) => r.stage !== 'build');
  assert.equal(sliceHasBuild(planned), false);
  assert.equal(reviewWhy(planned), 'Nothing is built in slice 1 yet. Build first, then review.');
});
