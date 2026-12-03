// Live smoke tests against the real CLIs. They spend subscription quota: run only with PLAYOUT_LIVE=1.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { detectProviders, runAgent } from '../../src/server/runner/index.js';
import { tempDir } from './helpers.js';

const live = process.env.PLAYOUT_LIVE === '1';
const only = process.env.PLAYOUT_LIVE_ONLY?.split(',');

/** Cheapest model per provider. */
const cheap = {
  claude: { model: 'haiku' },
  codex: { model: 'gpt-6.2-sol', effort: 'low' },
  antigravity: { model: 'gemini-4-hydrogen', effort: 'low' },
};

const providers = live ? (await detectProviders()).filter((p) => p.available && (!only || only.includes(p.id))) : [];

function report(t, label, result) {
  t.diagnostic(`${label} ${JSON.stringify({ ok: result.ok, ms: result.ms, usage: result.usage, cost_usd: result.cost_usd, turns: result.turns, model: result.model, stop: result.stop, note: result.note, error: result.error })}`);
}

test('live smoke tests are skipped without PLAYOUT_LIVE=1', { skip: live }, () => {});

for (const provider of providers) {
  const choice = cheap[provider.id] ?? {};

  test(`live ${provider.id}: text only`, { timeout: 200_000 }, async (t) => {
    const result = await runAgent({ provider: provider.id, ...choice, system: 'You are a terse test agent.', prompt: 'Reply with the single word OK', cwd: tempDir(t), tools: 'none', timeoutMs: 180_000 });
    report(t, `${provider.id}/none`, result);
    assert.equal(result.ok, true, result.error);
    assert.match(result.text.trim(), /^OK\.?$/);
  });

  test(`live ${provider.id}: write creates hello.txt`, { timeout: 320_000 }, async (t) => {
    const cwd = tempDir(t);
    const result = await runAgent({ provider: provider.id, ...choice, system: 'You are a terse test agent.', prompt: 'Create a file named hello.txt in the current directory containing exactly: hi\nThen reply OK.', cwd, tools: 'write', timeoutMs: 300_000 });
    report(t, `${provider.id}/write`, result);
    assert.equal(result.ok, true, result.error);
    assert.equal(fs.readFileSync(path.join(cwd, 'hello.txt'), 'utf8').trim(), 'hi');
  });
}
