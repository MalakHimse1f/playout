// The public interface, end to end, against a fake ACP agent configured through PLAYOUT_PROVIDERS.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import { detectProviders, runAgent } from '../../src/server/runner/index.js';
import { fakePath, tempDir } from './helpers.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'playout-test-providers-'));
const file = path.join(dir, 'providers.json');
fs.writeFileSync(file, JSON.stringify({
  providers: [
    { id: 'fake', kind: 'acp', command: process.execPath, args: [fakePath('fake-acp.js'), 'acp'], env: { FAKE_ACP_MODE: 'ok' }, models: ['small'], modelOption: 'model', effortOption: 'thought_level' },
    { id: 'gone', kind: 'acp', command: 'no-such-agent-binary', args: [] },
  ],
}));
process.env.PLAYOUT_PROVIDERS = file;
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

const keys = ['id', 'kind', 'available', 'version', 'path', 'models', 'efforts', 'note'];

test('detectProviders lists built-ins and configured agents in one shape, and caches', async () => {
  const providers = await detectProviders();
  for (const provider of providers) {
    assert.deepEqual(Object.keys(provider).sort(), [...keys].sort(), provider.id);
    assert.ok(['claude', 'codex', 'acp'].includes(provider.kind));
    assert.equal(typeof provider.available, 'boolean');
    assert.equal(typeof provider.note, 'string');
  }
  const ids = providers.map((p) => p.id);
  for (const id of ['claude', 'codex', 'antigravity', 'fake', 'gone']) assert.ok(ids.includes(id), id);
  assert.equal(providers.find((p) => p.id === 'fake').available, true);
  assert.equal(providers.find((p) => p.id === 'gone').available, false);
  const started = Date.now();
  assert.deepEqual(await detectProviders(), providers);
  assert.ok(Date.now() - started < 100);
});

test('detectProviders results cannot be changed by a caller', async () => {
  const first = await detectProviders();
  first[0].models.push('junk');
  first.length = 0;
  const second = await detectProviders();
  assert.ok(second.length >= 5);
  assert.ok(!second[0].models.includes('junk'));
});

test('runAgent drives a configured agent', async (t) => {
  const result = await runAgent({ provider: 'fake', model: 'small', system: 's', prompt: 'p', cwd: tempDir(t), tools: 'none' });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.provider, 'fake');
  assert.equal(result.usage.total, 165);
});

test('runAgent never throws: unknown provider, missing binary, no options', async (t) => {
  const unknown = await runAgent({ provider: 'nope', system: '', prompt: 'p', cwd: tempDir(t), tools: 'none' });
  assert.equal(unknown.ok, false);
  assert.match(unknown.error, /unknown provider/);
  const gone = await runAgent({ provider: 'gone', system: '', prompt: 'p', cwd: tempDir(t), tools: 'none' });
  assert.equal(gone.ok, false);
  assert.match(gone.error, /not available/);
  const empty = await runAgent();
  assert.equal(empty.ok, false);
});

test('cli prints the result object as JSON and sets the exit code', async (t) => {
  const cli = fileURLToPath(new URL('../../src/server/runner/cli.js', import.meta.url));
  const { stdout } = await promisify(execFile)(process.execPath, [cli, '--provider', 'fake', '--tools', 'none', '--cwd', tempDir(t), 'Say OK'], { env: process.env });
  const result = JSON.parse(stdout);
  assert.equal(result.ok, true, result.error);
  assert.match(JSON.parse(result.text).prompt, /Say OK/);
  await assert.rejects(
    promisify(execFile)(process.execPath, [cli, '--provider', 'nope', 'x'], { env: process.env }),
    (error) => error.code === 1 && JSON.parse(error.stdout).ok === false,
  );
  await assert.rejects(promisify(execFile)(process.execPath, [cli, '--bogus'], { env: process.env }), (error) => error.code === 2);
});
