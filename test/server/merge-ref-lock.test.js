// PL-343: merging back into a branch checked out in the owner's folder moves the branch and the files together, or
// leaves both as they were. Git's own fast-forward writes the files before it moves the branch, so a branch another
// git process holds used to leave the owner's files changed while it stayed put. Throwaway repositories only.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { localFeatureDir, writeJson } from '../../src/server/store.js';
import { mergeSpace } from '../../src/server/work-trees.js';
import { tempDir, useHome } from './helpers.js';

const BRANCH = 'playout/f-001-20261205000000';
const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=Sam', '-c', 'user.email=sam@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** One repository with main checked out in the owner's folder, the owner's own uncommitted work there, and a build. */
function world(t, { start = () => {}, build = () => {} } = {}) {
  useHome(t);
  const projectDir = tempDir(t);
  const top = path.join(tempDir(t), 'app');
  fs.mkdirSync(top);
  git(top, 'init', '-q', '-b', 'main');
  git(top, 'config', 'core.autocrlf', 'false'); // Playout's own git calls read the repository's config, not the test's
  fs.writeFileSync(path.join(top, 'shared.txt'), 'start\n');
  fs.writeFileSync(path.join(top, 'notes.txt'), 'notes\n');
  start(top);
  git(top, 'add', '-A');
  git(top, 'commit', '-q', '-m', 'start');
  const base = git(top, 'rev-parse', 'HEAD');
  const tree = path.join(tempDir(t), 'tree');
  git(top, 'worktree', 'add', '-q', '-b', BRANCH, tree, base);
  fs.writeFileSync(path.join(tree, 'shared.txt'), 'built\n');
  fs.writeFileSync(path.join(tree, 'added.txt'), 'added by the build\n');
  build(tree);
  git(tree, 'add', '-A');
  git(tree, 'commit', '-q', '-m', 'build');
  t.after(() => { try { git(top, 'worktree', 'remove', '--force', tree); } catch { /* gone */ } });
  // The owner's own work: a changed file and a new one, neither touched by the build.
  fs.writeFileSync(path.join(top, 'notes.txt'), 'the owner\'s notes\n');
  fs.writeFileSync(path.join(top, 'draft.txt'), 'draft\n');
  const file = path.join(localFeatureDir(projectDir, 'f-001'), 'work-tree.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeJson(file, { branch: BRANCH, at: '2026-12-05', parts: [{ labels: ['app'], top, tree, base, from: 'main', reviewed: git(tree, 'rev-parse', 'HEAD^{tree}') }] });
  return { projectDir, top, base, project: { dir: projectDir, settings: {} } };
}

const owner = (top, more = []) => ({
  files: Object.fromEntries(['shared.txt', 'notes.txt', 'draft.txt', 'added.txt', ...more].map((f) => [f, fs.existsSync(path.join(top, f)) ? fs.readFileSync(path.join(top, f), 'utf8') : null])),
  status: git(top, 'status', '--porcelain'),
});

test('a ref lock during the merge leaves the owner\'s files and main unchanged, and says main is busy', async (t) => {
  const w = world(t);
  const before = owner(w.top);
  const lock = path.join(w.top, '.git', 'refs', 'heads', 'main.lock'); // another git process holds main
  fs.writeFileSync(lock, '');
  t.after(() => fs.rmSync(lock, { force: true }));

  const error = await mergeSpace(w.project, w.projectDir, 'f-001').then(() => assert.fail('merged'), (e) => e);
  assert.equal(git(w.top, 'rev-parse', 'main'), w.base, 'main did not move');
  assert.deepEqual(owner(w.top), before, 'the owner\'s files are as they were');
  assert.equal(error.status, 409, error.message);
  assert.match(error.message, /^main could not be moved in app: main is busy/);
  assert.match(error.message, /Nothing of yours was changed\./);

  // Once the other process is done, the merge moves main and the files together, the owner's work kept.
  fs.rmSync(lock);
  const done = await mergeSpace(w.project, w.projectDir, 'f-001');
  assert.deepEqual(done.merged.map((m) => `${m.label} into ${m.target}`), ['app into main']);
  assert.equal(git(w.top, 'show', 'main:shared.txt'), 'built');
  const after = owner(w.top);
  assert.deepEqual(after.files, { ...before.files, 'shared.txt': 'built\n', 'added.txt': 'added by the build\n' });
  assert.equal(after.status, before.status, 'only the owner\'s own changes show');
});

test('when the owner\'s files cannot follow, main goes back and nothing of theirs changes', async (t) => {
  const w = world(t);
  fs.writeFileSync(path.join(w.top, 'shared.txt'), 'the owner\'s edit\n'); // in the build's way
  const before = owner(w.top);

  const error = await mergeSpace(w.project, w.projectDir, 'f-001').then(() => assert.fail('merged'), (e) => e);
  assert.equal(git(w.top, 'rev-parse', 'main'), w.base, 'main was moved back');
  assert.deepEqual(owner(w.top), before, 'the owner\'s files are as they were');
  assert.equal(error.status, 409, error.message);
  assert.match(error.message, /^main could not be moved in app: .*Nothing of yours was changed\. Commit or set aside your changes there/);
});

test('when git stops partway through writing the owner\'s files, the ones it wrote are put back and main stays', async (t) => {
  // A required filter that fails (as Git LFS does when it cannot fetch a file) stops git after it removed and wrote
  // the files before it; a file another program holds open on Windows stops it the same way.
  const w = world(t, {
    start: (top) => {
      fs.writeFileSync(path.join(top, '.gitattributes'), 'zz.txt filter=broken\n');
      fs.writeFileSync(path.join(top, 'gone.txt'), 'removed by the build\n');
      fs.writeFileSync(path.join(top, 'zz.txt'), 'start\n');
    },
    build: (tree) => {
      fs.rmSync(path.join(tree, 'gone.txt'));
      fs.mkdirSync(path.join(tree, 'dir'));
      fs.writeFileSync(path.join(tree, 'dir', 'new.txt'), 'new\n');
      fs.writeFileSync(path.join(tree, 'zz.txt'), 'built\n');
    },
  });
  git(w.top, 'config', 'filter.broken.clean', 'cat');
  git(w.top, 'config', 'filter.broken.smudge', 'false');
  git(w.top, 'config', 'filter.broken.required', 'true');
  const more = ['gone.txt', 'zz.txt', 'dir/new.txt'];
  const before = owner(w.top, more);

  const error = await mergeSpace(w.project, w.projectDir, 'f-001').then(() => assert.fail('merged'), (e) => e);
  assert.equal(git(w.top, 'rev-parse', 'main'), w.base, 'main was moved back');
  assert.deepEqual(owner(w.top, more), before, 'the files git wrote are as they were');
  assert.equal(fs.existsSync(path.join(w.top, 'dir')), false, 'the folder git made for the build is gone');
  assert.equal(error.status, 409, error.message);
  assert.match(error.message, /^main could not be moved in app: .*Nothing of yours was changed\./);
});
