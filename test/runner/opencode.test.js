import assert from 'node:assert/strict';
import test from 'node:test';

import { openCodeAdapter } from '../../src/server/runner/adapters/opencode.js';
import { execute } from '../../src/server/runner/lib/execute.js';
import { fakeInstall, tempDir } from './helpers.js';

function run(t, mode, options = {}) {
  const install = fakeInstall('fake-opencode.js');
  install.command.prefixArgs.push(mode);
  return execute(openCodeAdapter, {
    provider: 'opencode', cwd: tempDir(t), tools: 'none', model: 'example/model',
    effort: 'low', system: 'system', prompt: 'prompt', timeoutMs: 5000, ...options,
  }, install);
}

for (const mode of ['v1', 'v2']) {
  test('OpenCode ' + mode + ' owns an isolated server and returns text and usage', async (t) => {
    const result = await run(t, mode);
    assert.equal(result.ok, true, result.error);
    assert.equal(result.text, 'ok');
    assert.deepEqual(result.usage, { input: 40, output: 8, reasoning: 3, cache_read: 20, cache_write: 10, total: 78 });
  });
}

test('OpenCode retries with a fresh port when its port was taken before it started', async (t) => {
  const result = await run(t, 'busy');
  assert.equal(result.ok, true, result.error);
  assert.equal(result.text, 'ok');
});

test('OpenCode refuses permission levels it cannot scope', async (t) => {
  for (const tools of ['read', 'write', 'web']) {
    const result = await run(t, 'will-not-launch', { tools });
    assert.equal(result.ok, false);
    assert.match(result.error, /only the none tool level/);
  }
});

test('OpenCode times out an active prompt and shuts down the server', async (t) => {
  const result = await run(t, 'hang', { timeoutMs: 700 });
  assert.equal(result.ok, false);
  assert.equal(result.stop, 'timeout');
});
