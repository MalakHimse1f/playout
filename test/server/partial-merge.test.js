// PL-095: a merge across two repositories that fails at the second names what merged and what did not, records the
// merged part, and a retry after the conflict is settled finishes the rest without redoing the first.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { localFeatureDir, writeJson, readJson } from '../../src/server/store.js';
import { mergeSpace } from '../../src/server/work-trees.js';
import { tempDir, useHome } from './helpers.js';

const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=Sam', '-c', 'user.email=sam@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function repo(t, name, trees) {
  const top = path.join(tempDir(t), name);
  fs.mkdirSync(top);
  git(top, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(top, 'shared.txt'), 'start\n');
  git(top, 'add', '-A');
  git(top, 'commit', '-q', '-m', 'start');
  const base = git(top, 'rev-parse', 'HEAD');
  const tree = path.join(trees, name);
  git(top, 'worktree', 'add', '-q', '-b', 'playout/f-001-20261205000000', tree, base);
  fs.writeFileSync(path.join(tree, 'shared.txt'), `built in ${name}\n`);
  git(tree, 'commit', '-q', '-am', 'build');
  return { labels: [name], top, tree, base, from: 'main', reviewed: git(tree, 'rev-parse', 'HEAD^{tree}') };
}

test('a merge that fails at the second repository says the first merged and the second did not', async (t) => {
  useHome(t);
  const projectDir = tempDir(t);
  const trees = tempDir(t);
  const parts = [repo(t, 'app', trees), repo(t, 'server', trees)];
  // Other work on server's main that conflicts with the build.
  fs.writeFileSync(path.join(parts[1].top, 'shared.txt'), 'other work\n');
  git(parts[1].top, 'commit', '-q', '-am', 'other work');
  const file = path.join(localFeatureDir(projectDir, 'f-001'), 'work-tree.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeJson(file, { branch: 'playout/f-001-20261205000000', at: '2026-12-05', parts });
  t.after(() => parts.forEach((p) => { try { git(p.top, 'worktree', 'remove', '--force', p.tree); } catch { /* gone */ } }));
  const project = { settings: {} };

  await assert.rejects(mergeSpace(project, projectDir, 'f-001'), (error) => {
    assert.equal(error.status, 409);
    assert.match(error.message, /conflict with this build in server\. Nothing was merged there\./);
    assert.match(error.message, /app was merged into main\. server was not merged\.$/);
    return true;
  });
  const appTip = git(parts[0].top, 'rev-parse', 'main');
  assert.equal(git(parts[0].top, 'show', 'main:shared.txt'), 'built in app', 'the first part merged');
  assert.equal(git(parts[1].top, 'show', 'main:shared.txt'), 'other work', 'the second did not');
  const kept = readJson(file);
  assert.deepEqual(kept.parts.map((p) => p.merged?.target ?? null), ['main', null], 'the record says which part merged');

  // The owner settles the conflict in the work tree, and merges again: the first part is left as it is.
  git(parts[1].tree, 'merge', '-q', '-X', 'ours', 'main');
  kept.parts[1].reviewed = git(parts[1].tree, 'rev-parse', 'HEAD^{tree}'); // a new review saw it
  writeJson(file, kept);
  const done = await mergeSpace(project, projectDir, 'f-001');
  assert.deepEqual(done.merged.map((m) => m.label), ['app', 'server']);
  assert.equal(git(parts[0].top, 'rev-parse', 'main'), appTip, 'the first part is not merged twice');
  assert.equal(git(parts[1].top, 'show', 'main:shared.txt'), 'built in server');
  assert.equal(fs.existsSync(file), false);
});
