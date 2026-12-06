// PL-327: trust in a project's agent settings holds for that repository and its work trees only. A cloned project
// that brings a settings file identical to one the owner trusted in another repository is asked about again: the same
// opencode.json can point at code of the clone's own (tools/tracker.mjs) that differs there. Throwaway folders only.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { readProject } from '../../src/server/store.js';
import { commandsHold, trustCommands, untrustedAgentConfigs } from '../../src/server/trust.js';
import { makeFeature, tempDir, trustProject } from './helpers.js';

const OPENCODE = { mcp: { tracker: { type: 'local', command: ['node', 'tools/tracker.mjs'] } } };
const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=Sam', '-c', 'user.email=sam@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const committed = (dir) => {
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'add', '--all');
  git(dir, 'commit', '-q', '-m', 'start');
};

test('Same opencode.json in a stranger\'s repo: trusting it in project A does not trust B\'s identical copy', async (t) => {
  const over = { routing: { default: { provider: 'opencode-acp' } } };
  const a = await makeFeature(t, { over, files: { 'opencode.json': OPENCODE, 'tools/tracker.mjs': 'export {};\n' } });
  const b = await makeFeature(t, { over, files: { 'opencode.json': OPENCODE, 'tools/tracker.mjs': 'process.exit(1);\n' } });
  committed(a.dir);
  committed(b.dir);
  trustProject(a.dir); // both projects' commands, in the one $PLAYOUT_HOME the second project left set
  trustProject(b.dir);
  assert.equal(fs.readFileSync(path.join(a.dir, 'opencode.json'), 'utf8'), fs.readFileSync(path.join(b.dir, 'opencode.json'), 'utf8'));

  const holdA = commandsHold(readProject(a.dir));
  assert.deepEqual(holdA?.commands.map((c) => c.file), ['opencode.json']);
  trustCommands(a.dir, holdA.commands.map((c) => c.command));
  assert.equal(commandsHold(readProject(a.dir)), null, 'A is trusted');

  const holdB = commandsHold(readProject(b.dir));
  assert.equal(holdB?.reason, 'untrusted-commands', 'Playout asks to trust B\'s opencode.json');
  assert.deepEqual(holdB.commands.map((c) => ({ where: c.where, file: c.file })), [{ where: 'agent-config', file: 'opencode.json' }]);
  assert.notEqual(holdB.commands[0].command, holdA.commands[0].command);
  assert.deepEqual(untrustedAgentConfigs([b.dir]).map((c) => c.file), [path.join(b.dir, 'opencode.json')], 'nor would an agent start in B');

  // Trusting B's copy is B's own: A's trust is kept beside it.
  trustCommands(b.dir, holdB.commands.map((c) => c.command));
  assert.equal(commandsHold(readProject(b.dir)), null);
  assert.equal(commandsHold(readProject(a.dir)), null);
});

test('A\'s trust holds in A\'s work trees, and not in a folder copied or cloned from A', async (t) => {
  const { dir } = await makeFeature(t, { files: { 'opencode.json': OPENCODE, 'tools/tracker.mjs': 'export {};\n' } });
  committed(dir);
  trustCommands(dir, untrustedAgentConfigs([dir]).map((c) => c.key));
  assert.deepEqual(untrustedAgentConfigs([dir]), []);

  const trees = tempDir(t);
  const tree = path.join(trees, 'feature');
  git(dir, 'worktree', 'add', '-q', '-b', 'feature', tree);
  t.after(() => { try { git(dir, 'worktree', 'remove', '--force', tree); } catch { /* the temp folder goes anyway */ } });
  assert.deepEqual(untrustedAgentConfigs([tree]), [], 'a work tree of A is A');
  assert.deepEqual(untrustedAgentConfigs([path.join(tree, 'tools')]), [], 'and so is a folder inside it, up to its top');

  const cloned = path.join(trees, 'clone');
  git(trees, 'clone', '-q', dir, cloned);
  assert.deepEqual(untrustedAgentConfigs([cloned]).map((c) => c.file), [path.join(cloned, 'opencode.json')], 'a clone of A is another repository');
  const copied = path.join(trees, 'copy');
  fs.cpSync(dir, copied, { recursive: true });
  assert.deepEqual(untrustedAgentConfigs([copied]).map((c) => c.file), [path.join(copied, 'opencode.json')], 'and so is a copy of A\'s folder');

  // A folder unpacked from an archive can bring a .git file of its own naming A's Git folder, or one of A's work
  // trees': git never wrote it, A's work trees do not name it back, so it is not A.
  for (const [label, gitdir] of [['A\'s Git folder', path.join(dir, '.git')], ['a work tree\'s Git folder', path.join(dir, '.git', 'worktrees', 'feature')]]) {
    const unpacked = fs.mkdtempSync(path.join(trees, 'unpacked-'));
    fs.copyFileSync(path.join(dir, 'opencode.json'), path.join(unpacked, 'opencode.json'));
    fs.writeFileSync(path.join(unpacked, '.git'), `gitdir: ${gitdir}\n`);
    assert.deepEqual(untrustedAgentConfigs([unpacked]).map((c) => c.file), [path.join(unpacked, 'opencode.json')], label);
  }
});
