import assert from 'node:assert/strict';
import test from 'node:test';

import { museAdapter } from '../../src/server/runner/adapters/muse.js';
import { execute } from '../../src/server/runner/lib/execute.js';
import { fakeInstall, tempDir } from './helpers.js';

function run(t, mode, options = {}) {
  const install = fakeInstall('fake-muse.js');
  install.command.prefixArgs.push(mode);
  return execute(museAdapter, {
    provider: 'muse', cwd: tempDir(t), tools: 'none', model: 'muse-1',
    effort: 'high', system: 'system', prompt: 'prompt', timeoutMs: 5000, ...options,
  }, install);
}

test('Muse Code speaks MSP over stdio and returns text, model and disjoint usage', async (t) => {
  const result = await run(t, 'ok');
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(JSON.parse(result.text), { effort: 'high' });
  assert.equal(result.model, 'muse-1');
  // 70 total input - 20 cache_read - 10 cache_write = 40 uncached input; total = 40 + 12 + 20 + 10 = 82.
  assert.deepEqual(result.usage, { input: 40, output: 12, reasoning: 4, cache_read: 20, cache_write: 10, total: 82 });
  assert.equal(result.turns, 1);
  assert.equal(result.stop, 'completed');
});

test('Muse Code retries overloaded MSP commands and respects default model', async (t) => {
  const result = await run(t, 'overload-once', { model: 'default', effort: undefined });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.model, 'muse-default');
  assert.deepEqual(JSON.parse(result.text), { effort: null });
});

test('Muse Code rejects interactive approvals, user input requests, and truncated replies', async (t) => {
  const approval = await run(t, 'approval');
  assert.equal(approval.ok, false);
  assert.match(approval.error, /interactive approval/);

  const userInput = await run(t, 'user-input');
  assert.equal(userInput.ok, false);
  assert.match(userInput.error, /user input/);

  const truncated = await run(t, 'truncated');
  assert.equal(truncated.ok, false);
  assert.match(truncated.error, /truncated/);
});

test('Muse Code classifies auth, quota, and unsupported protocol envelopes', async (t) => {
  const auth = await run(t, 'auth-required');
  assert.equal(auth.ok, false);
  assert.match(auth.error, /muse login/);

  const quota = await run(t, 'quota');
  assert.equal(quota.ok, false);
  assert.match(quota.error, /usage limit/);

  const badSchema = await run(t, 'bad-schema');
  assert.equal(badSchema.ok, false);
  assert.match(badSchema.error, /unsupported MSP protocol/);
});

test('Muse Code refuses permission levels it cannot scope', async (t) => {
  for (const tools of ['read', 'write', 'web']) {
    const result = await run(t, 'will-not-launch', { tools });
    assert.equal(result.ok, false);
    assert.match(result.error, /only the none tool level/);
  }
});

test('Muse Code handles timeouts and unexpected exits', async (t) => {
  const timedOut = await run(t, 'hang', { timeoutMs: 700 });
  assert.equal(timedOut.ok, false);
  assert.equal(timedOut.stop, 'timeout');

  const crashed = await run(t, 'crash');
  assert.equal(crashed.ok, false);
  assert.match(crashed.error, /exited with code 1/);
});
