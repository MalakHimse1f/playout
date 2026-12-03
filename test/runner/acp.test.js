import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { execute } from '../../src/server/runner/lib/execute.js';
import { acpAdapter, usageFromPrompt } from '../../src/server/runner/adapters/acp.js';
import { fakeInstall, tempDir, isAlive, waitUntil } from './helpers.js';

const install = (mode, env = {}, extra = {}) =>
  fakeInstall('fake-acp.js', { args: ['acp'], env: { FAKE_ACP_MODE: mode, ...env }, modelOption: 'model', effortOption: 'thought_level', ...extra });

const run = (t, mode, opts = {}, env = {}, extra = {}) =>
  execute(
    acpAdapter,
    { provider: 'x', system: 'SYSTEM TEXT', prompt: 'do the task', cwd: opts.cwd ?? tempDir(t), tools: 'read', ...opts },
    install(mode, env, extra),
  );

test('acp success: model and effort set, text collected, usage and cost read', async (t) => {
  const events = [];
  const cwd = tempDir(t);
  const result = await run(t, 'ok', { cwd, model: 'small', effort: 'low', onEvent: (e) => events.push(e) });
  assert.equal(result.ok, true, result.error);
  const seen = JSON.parse(result.text);
  assert.deepEqual(seen.config, { model: 'small', thought_level: 'low' });
  assert.equal(seen.mode, 'default', 'a permissive saved mode is reset so permissions are asked');
  assert.equal(seen.sessionCwd, cwd);
  assert.deepEqual(seen.clientCapabilities, { fs: { readTextFile: true, writeTextFile: false }, terminal: false });
  // The agent is told the limits, because a refused request can end its turn.
  assert.match(seen.prompt, /^# System instructions\n\nSYSTEM TEXT\n\nOnly read files\. [^\n]*\n\n# Task\n\ndo the task$/);
  assert.deepEqual(result.usage, { input: 100, output: 25, cache_read: 40, cache_write: 0, reasoning: 5, total: 165 });
  assert.equal(result.cost_usd, 0.25);
  assert.equal(result.stop, 'end_turn');
  assert.equal(result.model, 'small');
  assert.equal(result.effort, 'low');
  assert.equal(result.turns, null);
  assert.ok(events.some((e) => e.type === 'tool' && e.text.includes('Read file')));
  assert.ok(events.some((e) => e.type === 'text'));
  assert.ok(!result.text.includes('NOT MINE'));
});

test('acp text-only runs get an empty directory, no file access and an instruction not to use tools', async (t) => {
  const cwd = tempDir(t);
  const result = await run(t, 'ok', { cwd, tools: 'none' });
  const seen = JSON.parse(result.text);
  assert.notEqual(seen.sessionCwd, cwd);
  assert.ok(!fs.existsSync(seen.sessionCwd), 'temporary directory is removed');
  assert.deepEqual(seen.clientCapabilities.fs, { readTextFile: false, writeTextFile: false });
  assert.match(seen.prompt, /Do not use tools/);
});

test('acp uses the agent system prompt extension when it is advertised', async (t) => {
  const result = await run(t, 'append');
  const seen = JSON.parse(result.text);
  assert.match(seen.meta.antigravity.systemPrompt.append, /^SYSTEM TEXT\n\nOnly read files\./);
  assert.equal(seen.prompt, 'do the task');
});

test('acp authenticates eagerly when asked, and on demand otherwise', async (t) => {
  const eager = await run(t, 'ok', {}, {}, { authMethod: 'oauth-personal', authEagerly: true });
  assert.equal(JSON.parse(eager.text).authMethod, 'oauth-personal');
  const lazy = await run(t, 'auth-then-ok', {}, {}, { authMethod: 'oauth-personal' });
  assert.equal(lazy.ok, true, lazy.error);
});

test('acp passes configured environment variables', async (t) => {
  const result = await run(t, 'ok', {}, { FAKE_ACP_ENV: 'from-config' });
  assert.equal(JSON.parse(result.text).env, 'from-config');
});

test('acp missing token counts become zeros with a note', async (t) => {
  const result = await run(t, 'nousage');
  assert.equal(result.ok, true, result.error);
  assert.equal(result.usage.total, 0);
  assert.match(result.note, /no token usage/);
});

test('acp reads the _meta quota form of usage', async (t) => {
  const result = await run(t, 'quota');
  assert.deepEqual(result.usage, { input: 7, output: 3, cache_read: 0, cache_write: 0, reasoning: 0, total: 10 });
});

test('usage keeps the total honest whichever way an agent counts cached and thought tokens', () => {
  const want = { input: 60, output: 25, cache_read: 40, cache_write: 0, reasoning: 5, total: 125 };
  // cache inside inputTokens, thoughts inside outputTokens
  assert.deepEqual(usageFromPrompt({ usage: { inputTokens: 100, outputTokens: 25, cachedReadTokens: 40, thoughtTokens: 5, totalTokens: 125 } }), want);
  // everything counted apart
  assert.deepEqual(usageFromPrompt({ usage: { inputTokens: 60, outputTokens: 20, cachedReadTokens: 40, thoughtTokens: 5, totalTokens: 125 } }), want);
  assert.equal(usageFromPrompt({}), null);
});

test('acp unknown model or effort is an error that lists what is offered', async (t) => {
  const model = await run(t, 'ok', { model: 'huge' });
  assert.equal(model.ok, false);
  assert.match(model.error, /huge.*big.*small/s);
  const effort = await run(t, 'ok', { effort: 'max' });
  assert.equal(effort.ok, false);
  assert.match(effort.error, /max.*low.*high/s);
});

const answers = async (t, tools) => {
  const base = tempDir(t);
  const cwd = path.join(base, 'work');
  const extra = path.join(base, 'extra');
  fs.mkdirSync(cwd);
  fs.mkdirSync(extra);
  const result = await run(t, 'permissions', { cwd, tools, addDirs: [extra] }, { FAKE_ACP_EXTRA: extra });
  assert.equal(result.ok, true, result.error);
  return JSON.parse(result.text);
};

test('acp write mode allows once, and only inside cwd', async (t) => {
  assert.deepEqual(await answers(t, 'write'), {
    editInside: 'yes', editRelative: 'yes', editOutside: 'no', editTraversal: 'no', editExtra: 'no', editUnknown: 'no',
    diffOutside: 'no', argOutside: 'no', readInside: 'yes', readExtra: 'yes', readOutside: 'no', runInside: 'yes', runOutside: 'no',
    fetch: 'no', other: 'no', late: 'yes',
  });
});

test('acp read mode rejects writes and commands', async (t) => {
  const got = await answers(t, 'read');
  const allowed = Object.keys(got).filter((name) => got[name] === 'yes');
  assert.deepEqual(allowed, ['readInside', 'readExtra']);
});

test('acp a run that ends right after a rejected request is not a success', async (t) => {
  // Antigravity ends its turn on a rejection, leaving the rest of the task undone.
  const result = await run(t, 'stops-on-reject', { tools: 'write' });
  assert.equal(result.ok, false);
  assert.match(result.error, /stopped after a rejected request: edit File elsewhere/);
  assert.equal(result.text, 'Let me write that.');
});

test('acp a command that cannot be started fails instead of hanging', async (t) => {
  const result = await execute(
    acpAdapter,
    { provider: 'x', system: '', prompt: 'p', cwd: tempDir(t), tools: 'none', timeoutMs: 20000 },
    { command: { file: path.resolve('no-such-agent'), prefixArgs: [] }, args: [] },
  );
  assert.equal(result.ok, false);
  assert.match(result.error, /could not start/);
  assert.ok(result.ms < 10000);
});

test('acp serves file reads inside cwd and extra directories only', async (t) => {
  const base = tempDir(t);
  const cwd = path.join(base, 'work');
  const extra = path.join(base, 'extra');
  fs.mkdirSync(cwd);
  fs.mkdirSync(extra);
  fs.writeFileSync(path.join(cwd, 'in.txt'), 'one\ntwo\nthree\n');
  fs.writeFileSync(path.join(extra, 'ex.txt'), 'extra');
  fs.writeFileSync(path.join(base, 'out.txt'), 'outside');
  const result = await run(t, 'fsread', { cwd, addDirs: [extra] }, { FAKE_ACP_EXTRA: extra });
  assert.deepEqual(JSON.parse(result.text), { inside: 'one\ntwo\nthree\n', extra: 'extra', outside: 'error', slice: 'two', write: 'error' });
  assert.equal(fs.readFileSync(path.join(base, 'out.txt'), 'utf8'), 'outside');
});

test('acp can give the agent a temporary directory of its own, removed afterwards', async (t) => {
  // Antigravity writes anywhere under the temp directory without asking.
  const result = await run(t, 'ok', {}, {}, { privateTemp: true });
  const { temp } = JSON.parse(result.text);
  assert.equal(new Set(Object.values(temp.vars)).size, 1);
  assert.notEqual(path.resolve(temp.vars.TEMP), path.resolve(os.tmpdir()));
  assert.equal(temp.existed, true);
  assert.ok(!fs.existsSync(temp.vars.TEMP));
});

test('acp timeout kills the process tree', async (t) => {
  const dir = tempDir(t);
  const result = await run(t, 'hang', { timeoutMs: 1500 }, { FAKE_ACP_PIDDIR: dir });
  assert.equal(result.ok, false);
  assert.equal(result.stop, 'timeout');
  const pid = Number(fs.readFileSync(path.join(dir, 'grandchild.pid'), 'utf8'));
  assert.ok(await waitUntil(() => !isAlive(pid)), 'grandchild is gone');
});

test('acp malformed protocol line fails at once', async (t) => {
  const result = await run(t, 'junk', { timeoutMs: 20000 });
  assert.equal(result.ok, false);
  assert.match(result.error, /malformed/);
  assert.ok(result.ms < 15000);
});

test('acp early exit reports the code without secrets', async (t) => {
  const result = await run(t, 'exit');
  assert.equal(result.ok, false);
  assert.match(result.error, /code 4/);
  assert.match(result.error, /failed to start/);
  assert.ok(!result.error.includes('SECRET123'));
});

test('acp exit in the middle of a prompt is a failure', async (t) => {
  const result = await run(t, 'crash-midway');
  assert.equal(result.ok, false);
  assert.match(result.error, /code 5/);
});

test('acp truncated answers are not reported as success', async (t) => {
  const result = await run(t, 'max-tokens');
  assert.equal(result.ok, false);
  assert.equal(result.stop, 'max_tokens');
  assert.equal(result.text, 'partial');
});

test('acp sign-in required: from an error code and from a printed link', async (t) => {
  for (const mode of ['signin-error', 'signin-link']) {
    const result = await run(t, mode, { timeoutMs: 20000 });
    assert.equal(result.ok, false, mode);
    assert.match(result.error, /sign-in required/, mode);
    assert.ok(!JSON.stringify(result).includes('SECRET123'));
  }
});
