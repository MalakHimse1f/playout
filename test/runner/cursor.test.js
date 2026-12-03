import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { cursorAdapter, cursorInstall, cursorModelSelection } from '../../src/server/runner/adapters/cursor.js';
import { execute } from '../../src/server/runner/lib/execute.js';
import { fakeInstall, fakePath, tempDir } from './helpers.js';

const workerScript = fileURLToPath(new URL('../../src/server/runner/adapters/cursor-worker.js', import.meta.url));

function runWorker(t, mode, options = {}, env = { CURSOR_API_KEY: 'fake-cursor-key' }) {
  const install = fakeInstall('fake-cursor-worker.js', { env });
  install.command.prefixArgs.push(mode);
  return execute(cursorAdapter, {
    provider: 'cursor', cwd: tempDir(t), tools: 'none', model: 'composer-2',
    effort: 'medium', system: 'system', prompt: 'prompt', timeoutMs: 5000, ...options,
  }, install);
}

function runRealWorkerWithStubSdk(t, sdkMode, options = {}) {
  const install = {
    command: { file: process.execPath, prefixArgs: [workerScript] },
    env: {
      CURSOR_API_KEY: 'stub-key',
      PLAYOUT_CURSOR_SDK_MODULE: fakePath('fake-cursor-sdk.cjs'),
      PLAYOUT_CURSOR_SQLITE_MODULE: '__missing_sqlite_module__',
      FAKE_SDK_MODE: sdkMode,
    },
  };
  return execute(cursorAdapter, {
    provider: 'cursor', cwd: tempDir(t), tools: 'none', model: 'auto',
    effort: 'low', system: 'system', prompt: 'prompt', timeoutMs: 5000, ...options,
  }, install);
}

test('Grok Build speaks the SDK worker protocol and returns text, model and usage', async (t) => {
  const result = await runWorker(t, 'ok');
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(JSON.parse(result.text), {
    model: { id: 'composer-2', params: [{ id: 'effort', value: 'medium' }] },
  });
  assert.equal(result.model, 'composer-2');
  assert.deepEqual(result.usage, { input: 40, output: 12, reasoning: 4, cache_read: 20, cache_write: 10, total: 82 });
  assert.equal(result.turns, 1);
  assert.equal(result.stop, 'completed');
});

test('Grok Build maps auto/default model to SDK default and classifies worker errors', async (t) => {
  const auto = await runWorker(t, 'ok', { model: 'auto', effort: undefined });
  assert.equal(auto.ok, true, auto.error);
  assert.deepEqual(JSON.parse(auto.text), { model: { id: 'default' } });
  assert.equal(auto.model, 'composer-2');

  const auth = await runWorker(t, 'auth-error');
  assert.equal(auth.ok, false);
  assert.match(auth.error, /authentication failed/i);

  const limited = await runWorker(t, 'rate-limit');
  assert.equal(limited.ok, false);
  assert.match(limited.error, /usage limit/i);

  const empty = await runWorker(t, 'empty');
  assert.equal(empty.ok, false);
  assert.match(empty.error, /no text/i);
});

test('Grok Build real worker enforces tools:[], settingSources:[] and the sandbox', async (t) => {
  const ok = await runRealWorkerWithStubSdk(t, 'ok');
  assert.equal(ok.ok, true, ok.error);
  assert.deepEqual(JSON.parse(ok.text), {
    prompt: ['system', 'prompt'].join('\n\n'),
    model: { id: 'default', params: [{ id: 'effort', value: 'low' }] },
    sandboxEnabled: true,
    createCalls: 1,
  });
  assert.equal(ok.model, 'composer-2');
  assert.deepEqual(ok.usage, { input: 15, output: 5, reasoning: 1, cache_read: 3, cache_write: 2, total: 25 });

  const unsupported = await runRealWorkerWithStubSdk(t, 'sandbox-unsupported');
  assert.equal(unsupported.ok, false);
  assert.match(unsupported.error, /cannot sandbox on this computer/);

  const auth = await runRealWorkerWithStubSdk(t, 'auth-fail');
  assert.equal(auth.ok, false);
  assert.match(auth.error, /authentication failed/i);
});

test('Grok Build refuses permission levels it cannot scope and requires CURSOR_API_KEY', async (t) => {
  for (const tools of ['read', 'write', 'web']) {
    const result = await runWorker(t, 'will-not-launch', { tools });
    assert.equal(result.ok, false);
    assert.match(result.error, /only the none tool level/);
  }
  const missingKey = await runWorker(t, 'will-not-launch', {}, { CURSOR_API_KEY: '' });
  assert.equal(missingKey.ok, false);
  assert.match(missingKey.error, /not signed in/i);
});

test('Grok Build handles worker timeouts and crashes cleanly', async (t) => {
  const timedOut = await runWorker(t, 'hang', { timeoutMs: 700 });
  assert.equal(timedOut.ok, false);
  assert.equal(timedOut.stop, 'timeout');

  const crashed = await runWorker(t, 'crash');
  assert.equal(crashed.ok, false);
  assert.match(crashed.error, /exited with code 3/);
});

test('cursorInstall degrades cleanly when @cursor/sdk is not installed', () => {
  const missing = cursorInstall(() => { throw new Error('MODULE_NOT_FOUND'); });
  assert.equal(missing.command, null);
  assert.equal(missing.path, null);
  assert.match(missing.note, /npm install/);

  assert.deepEqual(cursorModelSelection('auto', 'high'), { id: 'default', params: [{ id: 'effort', value: 'high' }] });
  assert.deepEqual(cursorModelSelection('composer-2'), { id: 'composer-2' });
});
