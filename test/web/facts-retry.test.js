import assert from 'node:assert/strict';
import test from 'node:test';

import { factsRetry, runAgainRequest } from '../../src/web/js/backlog/progress.js';

// PL-001: a Facts retry stays on Facts, from the job itself, so a record on screen that has not caught up cannot
// send the run back to discovery.
const job = (state, stage, request = { from: 'ground', to: 'facts' }) => ({ kind: 'run', state, stage, plan: ['ground', 'research', 'facts'], request });

test('running again after Facts stopped starts at Facts', () => {
  assert.deepEqual(runAgainRequest(job('stopped', 'facts')), { from: 'facts', to: 'facts' });
  assert.deepEqual(runAgainRequest(job('failed', 'facts')), { from: 'facts', to: 'facts' });
  assert.deepEqual(runAgainRequest(job('failed', 'facts', { auto: true, from: 'ground', to: 'plan' })), { auto: true, from: 'facts', to: 'plan' });
  assert.deepEqual(runAgainRequest(job('failed', 'facts', { stage: 'facts' })), { stage: 'facts' });
  // A run that stopped before Facts saved nothing past it, so it runs as asked.
  assert.deepEqual(runAgainRequest(job('failed', 'research')), { from: 'ground', to: 'facts' });
});

test('the latest Facts failure is retried, also after the job is gone', () => {
  const failed = { runs: [{ stage: 'facts', ok: true }, { stage: 'facts', ok: false, errors: ['timed out'] }], stage: { facts: {} } };
  const fine = { runs: [{ stage: 'facts', ok: false }, { stage: 'facts', ok: true }] };
  assert.equal(factsRetry(job('stopped', 'facts'), null), true);
  assert.equal(factsRetry(job('failed', 'research'), failed), false);
  assert.equal(factsRetry(job('running', 'facts'), failed), false);
  assert.equal(factsRetry({ ...job('done', 'facts') }, failed), false);
  assert.equal(factsRetry(null, failed), true);
  assert.equal(factsRetry({ kind: 'review', state: 'failed', stage: 'review', plan: ['review'] }, failed), true);
  assert.equal(factsRetry(null, fine), false);
  assert.equal(factsRetry(null, { runs: [] }), false);
});
