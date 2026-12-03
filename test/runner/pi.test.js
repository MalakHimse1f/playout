import assert from 'node:assert/strict';
import test from 'node:test';

import { piAdapter, resolvePiModelSlug } from '../../src/server/runner/adapters/pi.js';
import { execute } from '../../src/server/runner/lib/execute.js';
import { fakeInstall, tempDir } from './helpers.js';

function run(t, mode, options = {}) {
  const install = fakeInstall('fake-pi.js');
  install.command.prefixArgs.push(mode);
  return execute(piAdapter, {
    provider: 'pi', cwd: tempDir(t), tools: 'none', model: 'openrouter/openai/gpt-5',
    effort: 'low', system: 'system', prompt: 'prompt', timeoutMs: 5000, ...options,
  }, install);
}

test('Pi RPC resolves nested provider/model slugs, sets thinking level, and returns text, usage and cost', async (t) => {
  const result = await run(t, 'ok');
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(JSON.parse(result.text), { model: 'openrouter/openai/gpt-5', thinking: 'low' });
  assert.equal(result.model, 'openrouter/openai/gpt-5');
  assert.deepEqual(result.usage, { input: 40, output: 8, reasoning: 3, cache_read: 20, cache_write: 10, total: 78 });
  assert.equal(result.cost_usd, 0.0125);
  assert.equal(result.turns, 1);
  assert.equal(result.stop, 'completed');
});

test('Pi RPC falls back cleanly when set_thinking_level is rejected and clears retried errors', async (t) => {
  const rejected = await run(t, 'reject-thinking', { effort: 'xhigh' });
  assert.equal(rejected.ok, true, rejected.error);
  assert.deepEqual(JSON.parse(rejected.text), { model: 'openrouter/openai/gpt-5', thinking: null });

  const retried = await run(t, 'retry-ok', { model: 'default', effort: undefined });
  assert.equal(retried.ok, true, retried.error);
  assert.equal(retried.model, 'anthropic/claude-sonnet-5-5');
});

test('Pi RPC cancels interactive extension UI requests during headless runs', async (t) => {
  const result = await run(t, 'ui-confirm', { model: 'default', effort: undefined });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.text, 'cancelled=true');
});

test('Pi RPC redacts raw provider error messages and surfaces only HTTP status', async (t) => {
  const result = await run(t, 'provider-error');
  assert.equal(result.ok, false);
  assert.match(result.error, /HTTP 429/);
  assert.doesNotMatch(result.error, /sk-secret-token/);
});

test('Pi RPC reports model rejection and invalid slugs cleanly', async (t) => {
  const badSlug = await run(t, 'will-not-launch', { model: 'no-slash' });
  assert.equal(badSlug.ok, false);
  assert.match(badSlug.error, /provider\/model/);

  const rejected = await run(t, 'bad-model');
  assert.equal(rejected.ok, false);
  assert.match(rejected.error, /--no-extensions/);
});

test('Pi RPC refuses permission levels it cannot scope', async (t) => {
  for (const tools of ['read', 'write', 'web']) {
    const result = await run(t, 'will-not-launch', { tools });
    assert.equal(result.ok, false);
    assert.match(result.error, /only the none tool level/);
  }
});

test('Pi RPC handles timeouts and unexpected process exits', async (t) => {
  const timedOut = await run(t, 'hang', { timeoutMs: 700 });
  assert.equal(timedOut.ok, false);
  assert.equal(timedOut.stop, 'timeout');

  const crashed = await run(t, 'crash');
  assert.equal(crashed.ok, false);
  assert.match(crashed.error, /exited with code 2/);
});

test('resolvePiModelSlug prefers reported models for slugs containing multiple slashes', () => {
  assert.deepEqual(
    resolvePiModelSlug('openrouter/openai/gpt-5', [{ provider: 'openrouter', id: 'openai/gpt-5' }]),
    { provider: 'openrouter', modelId: 'openai/gpt-5' },
  );
  assert.deepEqual(resolvePiModelSlug('a/b/c', []), { provider: 'a', modelId: 'b/c' });
  assert.equal(resolvePiModelSlug('plain', []), null);
});
