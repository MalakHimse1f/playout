import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { execute } from '../../src/server/runner/lib/execute.js';
import { claudeAdapter } from '../../src/server/runner/adapters/claude.js';
import { fakeInstall, tempDir, isAlive, waitUntil } from './helpers.js';

const install = fakeInstall('fake-claude.js');
const run = (t, mode, extra = {}) =>
  execute(claudeAdapter, { provider: 'claude', system: 'SYS "quoted" %PATH%', prompt: mode, cwd: tempDir(t), tools: 'none', ...extra }, install);

test('claude success: lean flags, system file, stdin prompt, usage, cost and turns', async (t) => {
  const events = [];
  process.env.ANTHROPIC_API_KEY = 'SECRET123';
  process.env.CLAUDECODE = '1';
  t.after(() => {
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.CLAUDECODE;
  });
  const prompt = `ok\n${'p'.repeat(100_000)}`;
  const result = await run(t, prompt, { model: 'haiku', effort: 'low', onEvent: (e) => events.push(e) });

  assert.equal(result.ok, true, result.error);
  assert.equal(result.error, null);
  // modelUsage covers side calls, so it wins over `usage`.
  assert.deepEqual(result.usage, { input: 12, output: 43, cache_read: 30, cache_write: 20, reasoning: 5, total: 105 });
  assert.equal(result.cost_usd, 0.0125);
  assert.equal(result.turns, 2);
  assert.equal(result.stop, 'end_turn');
  assert.equal(result.provider, 'claude');
  assert.equal(result.model, 'claude-haiku-5-5');
  assert.equal(result.effort, 'low');
  assert.ok(result.ms >= 0);

  const seen = JSON.parse(result.text);
  assert.equal(seen.promptLength, prompt.length);
  assert.equal(seen.system, 'SYS "quoted" %PATH%');
  assert.ok(!fs.existsSync(seen.sysFile), 'system prompt file is removed');
  assert.equal(seen.apiKey, null, 'API key is not passed on: the run uses the subscription login');
  assert.equal(seen.nested, null);
  for (const flag of ['--no-session-persistence', '--strict-mcp-config', '--disable-slash-commands', '--restricted']) {
    assert.ok(seen.argv.includes(flag), flag);
  }
  assert.ok(!seen.argv.includes('--bare'));
  assert.equal(seen.argv[seen.argv.indexOf('--setting-sources') + 1], 'project');
  assert.equal(seen.argv[seen.argv.indexOf('--tools') + 1], '');
  assert.equal(seen.argv[seen.argv.indexOf('--model') + 1], 'haiku');
  assert.equal(seen.argv[seen.argv.indexOf('--effort') + 1], 'low');
  assert.ok(!seen.argv.some((a) => a.includes('SYS') || a.includes('pppp')), 'no prompt text in arguments');

  assert.ok(events.some((e) => e.type === 'text' && e.text === 'working'));
  assert.ok(events.some((e) => e.type === 'tool'));
  assert.ok(!JSON.stringify(events.filter((e) => e.type !== 'text')).includes('SECRET123'));
});

test('claude read mode offers only read tools and passes extra directories', async (t) => {
  const extra = tempDir(t, 'extra');
  const result = await run(t, 'ok', { tools: 'read', addDirs: [extra] });
  const { argv } = JSON.parse(result.text);
  assert.equal(argv[argv.indexOf('--tools') + 1], 'Read,Glob,Grep');
  assert.equal(argv[argv.indexOf('--permission-mode') + 1], 'dontAsk');
  assert.equal(argv[argv.indexOf('--add-dir') + 1], extra);
  assert.ok(!argv.includes('--allowedTools'));
});

test('claude write mode edits only under cwd and runs only the listed commands', async (t) => {
  const result = await run(t, 'ok', { tools: 'write' });
  const { argv } = JSON.parse(result.text);
  assert.equal(argv[argv.indexOf('--tools') + 1], 'Read,Glob,Grep,Edit,Write,Bash');
  assert.equal(argv[argv.indexOf('--permission-mode') + 1], 'dontAsk');
  const from = argv.indexOf('--allowedTools') + 1;
  let to = from;
  while (to < argv.length && !argv[to].startsWith('--')) to++;
  assert.deepEqual(argv.slice(from, to), [
    'Edit(./**)', 'Bash(npm *)', 'Bash(npx *)', 'Bash(node *)', 'Bash(git status *)', 'Bash(git diff *)', 'Bash(git log *)',
  ]);
});

test('claude timeout kills the whole process tree', async (t) => {
  const cwd = tempDir(t);
  // The timeout fires once the agent has started its own child, never before (PL-207). On a busy machine a real
  // 1.5 s clock could run out while the fake was still starting, before there was a tree to kill.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => t.mock.timers.reset());
  let treeUp;
  const started = new Promise((resolve) => { treeUp = resolve; });
  const onEvent = (event) => { if (event.type === 'text' && event.text === 'grandchild started') treeUp(); };
  const running = execute(claudeAdapter, { provider: 'claude', system: '', prompt: 'hang', cwd, tools: 'none', timeoutMs: 1500, onEvent }, install);
  await started;
  t.mock.timers.tick(1500);
  t.mock.timers.reset(); // real timers from here: the run drains its output and the test polls on a real clock
  const result = await running;
  assert.equal(result.ok, false);
  assert.match(result.error, /timed out/);
  assert.equal(result.stop, 'timeout');
  const pid = Number(fs.readFileSync(path.join(cwd, 'grandchild.pid'), 'utf8'));
  assert.ok(await waitUntil(() => !isAlive(pid)), 'grandchild is gone');
});

test('claude abort signal stops the run', async (t) => {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 700);
  const result = await run(t, 'hang', { signal: controller.signal });
  assert.equal(result.ok, false);
  assert.match(result.error, /aborted/);
  assert.equal(result.stop, 'aborted');
});

test('claude malformed output is a clear failure', async (t) => {
  const result = await run(t, 'malformed');
  assert.equal(result.ok, false);
  assert.match(result.error, /malformed output/);
  assert.equal(result.usage.total, 0);
});

test('claude non-zero exit reports the reason without secrets', async (t) => {
  const result = await run(t, 'crash');
  assert.equal(result.ok, false);
  assert.match(result.error, /code 3/);
  assert.match(result.error, /something broke/);
  assert.ok(!result.error.includes('SECRET123'));
});

test('claude sign-in required is named', async (t) => {
  const result = await run(t, 'signin');
  assert.equal(result.ok, false);
  assert.match(result.error, /sign-in required/);
});

test('claude output beyond the line limit fails instead of growing without bound', async (t) => {
  const result = await execute(
    claudeAdapter,
    { provider: 'claude', system: '', prompt: 'huge', cwd: tempDir(t), tools: 'none', timeoutMs: 20000 },
    { ...install, maxLineBytes: 100_000 },
  );
  assert.equal(result.ok, false);
  assert.match(result.error, /too large/);
});

test('several runs in parallel stay separate', async (t) => {
  const results = await Promise.all([1, 2, 3, 4].map((n) => run(t, `ok\n${'x'.repeat(n)}`)));
  assert.deepEqual(results.map((r) => JSON.parse(r.text).promptLength), [4, 5, 6, 7]);
});

test('bad options come back as a result, not a throw', async (t) => {
  for (const [extra, pattern] of [
    [{ tools: 'all' }, /tools/],
    [{ model: '--dangerously-skip-permissions' }, /model/],
    [{ effort: 'x y' }, /effort/],
    [{ cwd: path.join(tempDir(t), 'missing') }, /cwd/],
    [{ prompt: undefined }, /prompt/],
  ]) {
    const result = await run(t, 'ok', extra);
    assert.equal(result.ok, false);
    assert.match(result.error, pattern);
  }
});

test('a throwing onEvent does not break the run', async (t) => {
  const result = await run(t, 'ok', { onEvent: () => { throw new Error('listener'); } });
  assert.equal(result.ok, true, result.error);
});
