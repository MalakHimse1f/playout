// The runner's web-only tool level.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { claudeArgs } from '../../src/server/runner/adapters/claude.js';
import { runAgent } from '../../src/server/runner/index.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'playout-test-web-'));
const providers = path.join(dir, 'providers.json');
fs.writeFileSync(providers, JSON.stringify({ providers: [{ id: 'other', kind: 'acp', command: process.execPath, args: [] }] }));
process.env.PLAYOUT_PROVIDERS = providers;
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('claude web mode offers web search and web fetch and nothing that reads or writes files', () => {
  const args = claudeArgs({ tools: 'web', addDirs: [dir], commands: ['npm test'] }, 'system.txt');
  assert.equal(args[args.indexOf('--tools') + 1], 'WebSearch,WebFetch');
  assert.equal(args[args.indexOf('--permission-mode') + 1], 'dontAsk');
  assert.deepEqual(args.slice(args.indexOf('--allowedTools') + 1), ['WebSearch', 'WebFetch']);
  assert.ok(args.includes('--restricted'));
  assert.ok(!args.includes('--add-dir'));
});

test('no other kind of provider takes the web tool level', async () => {
  const result = await runAgent({ provider: 'other', prompt: 'p', cwd: dir, tools: 'web' });
  assert.equal(result.ok, false);
  assert.match(result.error, /provider "other" has no web tool level/);
});
