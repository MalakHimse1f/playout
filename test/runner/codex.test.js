import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { execute } from '../../src/server/runner/lib/execute.js';
import { codexAdapter } from '../../src/server/runner/adapters/codex.js';
import { fakeInstall, tempDir } from './helpers.js';

const install = fakeInstall('fake-codex.js');
const run = (t, mode, extra = {}) =>
  execute(codexAdapter, { provider: 'codex', system: 'SYSTEM TEXT', prompt: `mode:${mode}`, cwd: tempDir(t), tools: 'none', ...extra }, install);
const after = (argv, flag) => argv[argv.indexOf(flag) + 1];
const disabled = (argv) => argv.flatMap((a, i) => (a === '--disable' ? [argv[i + 1]] : []));

test('codex success: usage summed over turns without counting cached tokens twice', async (t) => {
  const events = [];
  process.env.OPENAI_API_KEY = 'SECRET123';
  t.after(() => delete process.env.OPENAI_API_KEY);
  const result = await run(t, 'ok', { model: 'gpt-6.2-sol', effort: 'low', onEvent: (e) => events.push(e) });

  assert.equal(result.ok, true, result.error);
  // input_tokens includes cached and cache-write tokens: 1000 - 600 - 100 + 200.
  assert.deepEqual(result.usage, { input: 500, output: 57, cache_read: 600, cache_write: 100, reasoning: 23, total: 1257 });
  assert.equal(result.turns, 2);
  assert.equal(result.cost_usd, null);
  assert.equal(result.stop, 'completed');
  assert.equal(result.model, 'gpt-6.2-sol');

  const seen = JSON.parse(result.text);
  assert.equal(seen.apiKey, null);
  for (const flag of ['--json', '--skip-git-repo-check', '--ephemeral', '--ignore-user-config', '--ignore-rules']) {
    assert.ok(seen.argv.includes(flag), flag);
  }
  assert.equal(seen.argv.at(-1), '-', 'prompt comes from stdin');
  assert.equal(after(seen.argv, '-s'), 'read-only');
  assert.equal(after(seen.argv, '-m'), 'gpt-6.2-sol');
  assert.ok(seen.argv.includes('model_reasoning_effort="low"'));
  for (const feature of ['apps', 'plugins', 'hooks', 'shell_tool', 'unified_exec']) {
    assert.ok(disabled(seen.argv).includes(feature), feature);
  }
  if (process.platform === 'win32') assert.ok(seen.argv.includes('windows.sandbox="unelevated"'));
  // Text-only runs replace the base instructions with the caller's system prompt.
  assert.equal(seen.instructions, 'SYSTEM TEXT');
  assert.ok(!fs.existsSync(seen.instructionsFile));
  assert.ok(!seen.prompt.includes('SYSTEM TEXT'));
  assert.ok(events.some((e) => e.type === 'tool' && e.text.includes('npm --version')));
  assert.ok(events.some((e) => e.type === 'text' && e.text === 'first message'));
});

test('codex read and write keep the base instructions and put the system text above the task', async (t) => {
  const extra = tempDir(t, 'extra');
  for (const [tools, sandbox] of [['read', 'read-only'], ['write', 'workspace-write']]) {
    const cwd = tempDir(t, 'cwd');
    const result = await run(t, 'ok', { cwd, tools, addDirs: [extra] });
    const seen = JSON.parse(result.text);
    assert.equal(after(seen.argv, '-s'), sandbox);
    assert.equal(seen.instructions, null);
    assert.match(seen.prompt, /^# System instructions\n\nSYSTEM TEXT\n\n# Task\n\nmode:ok/);
    assert.ok(!disabled(seen.argv).includes('shell_tool'));
    assert.ok(!seen.argv.includes('--add-dir'), '--add-dir would make the directory writable');
    assert.equal(after(seen.argv, '-C'), cwd);
  }
});

test('codex a 100 KB prompt goes through stdin', async (t) => {
  const result = await run(t, `ok\n${'y'.repeat(100_000)}`);
  assert.ok(JSON.parse(result.text).promptLength >= 100_000);
});

test('codex failed turn reports sign-in required', async (t) => {
  const result = await run(t, 'failed');
  assert.equal(result.ok, false);
  assert.match(result.error, /sign-in required/);
});

test('codex malformed output fails', async (t) => {
  const result = await run(t, 'malformed');
  assert.equal(result.ok, false);
  assert.match(result.error, /malformed output/);
});

test('codex crash does not leak the token in stderr', async (t) => {
  const result = await run(t, 'crash');
  assert.equal(result.ok, false);
  assert.match(result.error, /code 2/);
  assert.match(result.error, /bad config/);
  assert.ok(!result.error.includes('SECRET123'));
});

test('codex timeout', async (t) => {
  const result = await run(t, 'hang', { timeoutMs: 800 });
  assert.equal(result.ok, false);
  assert.equal(result.stop, 'timeout');
});
