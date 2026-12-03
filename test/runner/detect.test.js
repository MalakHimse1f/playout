import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { antigravityInstall } from '../../src/server/runner/presets.js';
import { loadConfiguredProviders } from '../../src/server/runner/config.js';
import { tempDir } from './helpers.js';

const platform = `${process.platform}-${process.arch}`;
const exeName = process.platform === 'win32' ? 'agy.exe' : 'antigravity';

function release(home, id, version) {
  const dir = path.join(home, '.t3', 'tools', 'antigravity-acp', platform, 'versions', id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, exeName), 'bin', { mode: 0o755 });
  fs.writeFileSync(path.join(dir, '.install-complete.json'), JSON.stringify({ releaseId: id, version, executable: { name: exeName, bytes: 3 } }));
  return path.join(dir, exeName);
}

function profile(home, name) {
  const dir = path.join(home, '.t3', 'userdata', 'providers', 'antigravity', name);
  fs.mkdirSync(path.join(dir, 'antigravity-acp'), { recursive: true });
  return dir;
}

const defaultKey = crypto.createHash('sha256').update('antigravity').digest('hex');

test('antigravity: the active T3 runtime and the default T3 profile', (t) => {
  const home = tempDir(t);
  const older = release(home, 'a'.repeat(64), '1.5.1');
  release(home, 'b'.repeat(64), '1.5.9');
  fs.writeFileSync(path.join(home, '.t3', 'tools', 'antigravity-acp', platform, 'active.json'), JSON.stringify({ releaseId: 'a'.repeat(64) }));
  profile(home, 'f'.repeat(64));
  const dir = profile(home, defaultKey);
  const found = antigravityInstall({ PATH: '', GEMINI_API_KEY: 'SECRET123', google_api_key: 'SECRET123' }, home);
  assert.equal(found.path, older);
  assert.equal(found.version, '1.5.1');
  assert.deepEqual(found.args, ['acp', '--gemini-dir', dir, '--app-data-dir', 'antigravity-acp']);
  assert.equal(found.baseEnv.GEMINI_HOME, dir);
  assert.equal(found.baseEnv.AGY_ACP_FORCE_FILE_STORAGE, '1');
  assert.equal(found.baseEnv.AGY_CLI_DISABLE_AUTO_UPDATE, 'true');
  assert.ok(found.baseEnv.SSH_CONNECTION);
  assert.ok(found.baseEnv.BROWSER.includes('%s'));
  if (process.platform === 'win32') assert.ok(!found.baseEnv.BROWSER.includes(';'));
  assert.ok(!Object.values(found.baseEnv).includes('SECRET123'));
  assert.equal(found.authMethod, 'oauth-personal');
  assert.equal(found.authEagerly, true);
  assert.equal(found.privateTemp, true);
});

test('antigravity: without active.json the newest complete runtime wins', (t) => {
  const home = tempDir(t);
  release(home, 'a'.repeat(64), '1.5.9');
  const newest = release(home, 'b'.repeat(64), '1.5.22');
  profile(home, defaultKey);
  assert.equal(antigravityInstall({ PATH: '' }, home).path, newest);
});

test('antigravity: agy on PATH comes first', (t) => {
  const home = tempDir(t);
  const bin = tempDir(t, 'bin');
  const onPath = path.join(bin, process.platform === 'win32' ? 'agy.exe' : 'agy');
  fs.writeFileSync(onPath, 'bin', { mode: 0o755 });
  release(home, 'a'.repeat(64), '1.5.9');
  const found = antigravityInstall({ PATH: bin }, home);
  assert.equal(found.path.toLowerCase(), onPath.toLowerCase());
  // No T3 profile: the CLI keeps its own sign-in.
  assert.deepEqual(found.args, ['acp']);
  assert.equal(found.baseEnv.GEMINI_HOME, undefined);
});

test('antigravity: a managed runtime that changed on disk is not run, and the note says to reinstall it', (t) => {
  const home = tempDir(t);
  const file = release(home, 'a'.repeat(64), '1.5.9');
  fs.writeFileSync(path.join(home, '.t3', 'tools', 'antigravity-acp', platform, 'active.json'), JSON.stringify({ releaseId: 'a'.repeat(64) }));
  fs.writeFileSync(file, 'a newer build');
  const found = antigravityInstall({ PATH: '' }, home);
  assert.equal(found.path, null);
  assert.equal(found.command, null);
  assert.match(found.note, /changed on disk/);
  assert.match(found.note, /reinstall/i);
  assert.doesNotMatch(found.note, /not found/);
  // A complete release beside it is still used.
  const good = release(home, 'b'.repeat(64), '1.5.8');
  assert.equal(antigravityInstall({ PATH: '' }, home).path, good);
});

test('antigravity: nothing installed', (t) => {
  const found = antigravityInstall({ PATH: '' }, tempDir(t));
  assert.equal(found.path, null);
  assert.match(found.note, /not found/);
});

test('configured ACP providers are read from the JSON file and bad entries are skipped', (t) => {
  const file = path.join(tempDir(t), 'providers.json');
  fs.writeFileSync(file, JSON.stringify({
    providers: [
      { id: 'x', kind: 'acp', command: 'node', args: ['acp'], env: { A: '1' }, models: ['m'], modelOption: 'model', effortOption: 'thought_level' },
      { id: 'claude', kind: 'acp', command: 'node' },
      { id: 'no-command', kind: 'acp' },
      { id: 'y', kind: 'other', command: 'node' },
    ],
  }));
  const loaded = loadConfiguredProviders({ PLAYOUT_PROVIDERS: file }, '/nowhere');
  assert.deepEqual(loaded.providers.map((p) => p.id), ['x']);
  assert.equal(loaded.warnings.length, 3);
  assert.equal(loaded.providers[0].env.AGY_CLI_DISABLE_AUTO_UPDATE, undefined);
});

test('a configured agent that is agy never updates itself', (t) => {
  const file = path.join(tempDir(t), 'providers.json');
  fs.writeFileSync(file, JSON.stringify({ providers: [
    { id: 'agy-own', command: 'C:\\tools\\agy.exe', env: { AGY_CLI_DISABLE_AUTO_UPDATE: 'false' } },
    { id: 'agy-path', command: 'agy' },
  ] }));
  const loaded = loadConfiguredProviders({ PLAYOUT_PROVIDERS: file }, '/nowhere');
  assert.deepEqual(loaded.providers.map((p) => p.env.AGY_CLI_DISABLE_AUTO_UPDATE), ['true', 'true']);
});

test('the providers file is read from PLAYOUT_HOME, like everything else, and PLAYOUT_PROVIDERS still wins', (t) => {
  const home = tempDir(t);
  const user = tempDir(t);
  const providers = (file, id) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ providers: [{ id, kind: 'acp', command: 'node' }] }));
  };
  providers(path.join(home, 'providers.json'), 'mine');
  providers(path.join(user, '.playout', 'providers.json'), 'theirs');
  providers(path.join(home, 'named.json'), 'named');
  const ids = (env) => loadConfiguredProviders(env, user).providers.map((p) => p.id);
  assert.deepEqual(ids({ PLAYOUT_HOME: home }), ['mine']);
  assert.deepEqual(ids({ PLAYOUT_HOME: home, PLAYOUT_PROVIDERS: path.join(home, 'named.json') }), ['named']);
  assert.deepEqual(ids({}), ['theirs']);
});

test('a missing providers file is fine; a broken one warns without echoing its content', (t) => {
  const dir = tempDir(t);
  assert.deepEqual(loadConfiguredProviders({}, dir), { providers: [], warnings: [] });
  fs.mkdirSync(path.join(dir, '.playout'));
  fs.writeFileSync(path.join(dir, '.playout', 'providers.json'), '{ "token": "SECRET123", ');
  const broken = loadConfiguredProviders({}, dir);
  assert.equal(broken.providers.length, 0);
  assert.equal(broken.warnings.length, 1);
  assert.ok(!broken.warnings[0].includes('SECRET123'));
});
