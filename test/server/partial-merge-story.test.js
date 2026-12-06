// PL-152: after a merge across two repositories merged the first and not the second, Discard, the copied instructions
// and the merge's own refusals say which part is merged; a retry skips a merged part whose work tree was removed by
// hand; and git failing where Playout expects nothing to fail is said plainly, without git's text or a local path.
// Throwaway repositories only.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { localFeatureDir, projectId, readJson, treesHome, writeJson } from '../../src/server/store.js';
import { discardView, mergeSpace, readSpace, removedSpace, spaceView } from '../../src/server/work-trees.js';
import { discardMergedWords, discardSub } from '../../src/web/js/backlog/merge-words.js';
import { tempDir, useHome } from './helpers.js';

const BRANCH = 'playout/f-001-20261205000000';
const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=Sam', '-c', 'user.email=sam@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** A repository with a build on BRANCH in a work tree where Playout keeps its own, reviewed as it is. */
function repo(t, projectDir, name, n) {
  const top = path.join(tempDir(t), name);
  fs.mkdirSync(top);
  git(top, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(top, 'shared.txt'), 'start\n');
  git(top, 'add', '-A');
  git(top, 'commit', '-q', '-m', 'start');
  const base = git(top, 'rev-parse', 'HEAD');
  const tree = path.join(treesHome(), projectId(projectDir), `f-001-20261205000000${n > 1 ? `-${n}` : ''}`);
  fs.mkdirSync(path.dirname(tree), { recursive: true });
  git(top, 'worktree', 'add', '-q', '-b', BRANCH, tree, base);
  fs.writeFileSync(path.join(tree, 'shared.txt'), `built in ${name}\n`);
  git(tree, 'commit', '-q', '-am', 'build');
  const reviewed = git(tree, 'rev-parse', 'HEAD^{tree}');
  t.after(() => { try { git(top, 'worktree', 'remove', '--force', tree); } catch { /* gone */ } });
  return { labels: [name], top, tree, base, from: 'main', reviewed, left: reviewed, leftHead: git(tree, 'rev-parse', 'HEAD') };
}

/** Two repositories, app and server, with work on server's main that conflicts with the build. */
function twoParts(t, { conflict = true } = {}) {
  useHome(t);
  const projectDir = tempDir(t);
  const parts = [repo(t, projectDir, 'app', 1), repo(t, projectDir, 'server', 2)];
  if (conflict) {
    fs.writeFileSync(path.join(parts[1].top, 'shared.txt'), 'other work\n');
    git(parts[1].top, 'commit', '-q', '-am', 'other work');
  }
  const file = path.join(localFeatureDir(projectDir, 'f-001'), 'work-tree.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeJson(file, { branch: BRANCH, at: '2026-12-05', parts });
  return { projectDir, parts, file, project: { dir: projectDir, settings: {} } };
}

const partly = async (w) => {
  await assert.rejects(mergeSpace(w.project, w.projectDir, 'f-001'), /app was merged into main\. server was not merged\.$/);
  return git(w.parts[0].top, 'rev-parse', '--short=7', 'main');
};

test('Discard after a partial merge: Discard and Copy instructions say the first part is merged and stays merged', async (t) => {
  const w = twoParts(t);
  const sha = await partly(w);

  const { instructions } = spaceView(w.project, readSpace(w.projectDir, 'f-001'), 'Sign in', { ready: true });
  assert.doesNotMatch(instructions, /Nothing is merged yet/);
  assert.match(instructions, new RegExp(`The review found it matches the spec\\. app is merged into main at ${sha} and stays merged\\. server is not merged yet\\.`));
  assert.match(instructions, new RegExp(`## app\\nMerged into main at ${sha}\\. It stays merged: do not merge it again\\.`));
  assert.match(instructions, /4\. Merge the branch into the target branch of each repository not merged yet\./);

  const discard = discardView(w.projectDir, 'f-001');
  assert.equal(discard.why, null, discard.why);
  assert.deepEqual(discard.merged, [{ label: 'app', target: 'main', sha }]);
  assert.deepEqual(discard.rest, ['server']);
  assert.deepEqual(discard.parts.map((p) => p.commits), [0, 1], 'app\'s commit is on main: deleting the branch loses only server\'s');
  // What the dialog says, from the same reply.
  assert.equal(discardSub(BRANCH, discard), `${BRANCH}, partly merged`);
  assert.equal(discardMergedWords(discard), `app is merged into main (${sha}) and stays merged. server is not merged yet. Discarding removes the work tree and the branch, not the commits it brought to main.`);
});

test('a merged part whose work tree was removed by hand is skipped when the merge is tried again', async (t) => {
  const w = twoParts(t);
  await partly(w);
  const appTip = git(w.parts[0].top, 'rev-parse', 'main');
  fs.rmSync(w.parts[0].tree, { recursive: true, force: true }); // removed by hand, not with git

  // Still a work tree to merge: the removed part is merged, so nothing of it is lost.
  assert.ok(readSpace(w.projectDir, 'f-001'), 'the work tree is still there to merge');
  assert.equal(removedSpace(w.projectDir, 'f-001'), null);
  const view = spaceView(w.project, readSpace(w.projectDir, 'f-001'), 'Sign in', { ready: true });
  assert.equal(view.removed, false, 'Review offers the merge, not only the discard');
  assert.deepEqual(view.unreviewed, [], 'the removed part is not taken for an edit since the review');
  assert.match(view.instructions, /Work tree: .*f-001-20261205000000 \(removed\)/);

  // The owner settles the conflict in server's work tree, a new review sees it, and the merge is tried again.
  git(w.parts[1].tree, 'merge', '-q', '-X', 'ours', 'main');
  const kept = readJson(w.file);
  kept.parts[1].reviewed = git(w.parts[1].tree, 'rev-parse', 'HEAD^{tree}');
  writeJson(w.file, kept);
  const done = await mergeSpace(w.project, w.projectDir, 'f-001');
  assert.deepEqual(done.merged.map((m) => `${m.label} into ${m.target}`), ['app into main', 'server into main']);
  assert.equal(git(w.parts[0].top, 'rev-parse', 'main'), appTip, 'app is not merged twice');
  assert.equal(git(w.parts[1].top, 'show', 'main:shared.txt'), 'built in server');
  for (const p of w.parts) {
    assert.equal(git(p.top, 'branch', '--list', 'playout/*'), '', `${p.labels[0]}: the branch is deleted`);
    assert.equal(git(p.top, 'worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).length, 1, `${p.labels[0]}: only the owner's checkout is left`);
  }
  assert.equal(fs.existsSync(w.file), false);
});

test('a retry refused before anything merges still names the part an earlier try merged', async (t) => {
  const w = twoParts(t);
  await partly(w);
  fs.writeFileSync(path.join(w.parts[1].tree, 'late.txt'), 'late\n'); // an edit since the review, not confirmed
  await assert.rejects(mergeSpace(w.project, w.projectDir, 'f-001'), (error) => {
    assert.equal(error.status, 409, error.message);
    assert.match(error.message, /^Changed since the review: late\.txt\. Nothing was merged\./);
    assert.match(error.message, /app was merged into main\. server was not merged\.$/);
    return true;
  });
});

test('a commit made on a merged part\'s branch before its work tree was removed by hand is kept when the merge finishes', async (t) => {
  const w = twoParts(t);
  await partly(w);
  const appMain = git(w.parts[0].top, 'rev-parse', 'main');
  // Someone commits in app's work tree after app merged, then removes the work tree by hand.
  fs.writeFileSync(path.join(w.parts[0].tree, 'after.txt'), 'after the merge\n');
  git(w.parts[0].tree, 'add', 'after.txt');
  git(w.parts[0].tree, 'commit', '-q', '-m', 'after the merge');
  const after = git(w.parts[0].tree, 'rev-parse', 'HEAD');
  fs.rmSync(w.parts[0].tree, { recursive: true, force: true });

  git(w.parts[1].tree, 'merge', '-q', '-X', 'ours', 'main');
  const kept = readJson(w.file);
  kept.parts[1].reviewed = git(w.parts[1].tree, 'rev-parse', 'HEAD^{tree}');
  writeJson(w.file, kept);
  await mergeSpace(w.project, w.projectDir, 'f-001');
  assert.equal(git(w.parts[0].top, 'rev-parse', 'main'), appMain, 'app is not merged again');
  assert.equal(git(w.parts[0].top, 'rev-parse', BRANCH), after, 'the commit made after the merge stays on its branch');
  assert.equal(git(w.parts[1].top, 'branch', '--list', 'playout/*'), '', 'server\'s branch, all merged, is deleted');
});

const leaks = (message, dirs) => dirs.flatMap((d) => [d, d.replace(/\\/g, '/'), os.tmpdir(), os.tmpdir().replace(/\\/g, '/')]).filter((d) => message.includes(d));

test('git failing before anything merges is a refusal in plain words, without git\'s text or a path', async (t) => {
  const w = twoParts(t, { conflict: false });
  // Uncommitted work in server's work tree, confirmed as shown; and another git process holds that work tree's index.
  fs.writeFileSync(path.join(w.parts[1].tree, 'late.txt'), 'late\n');
  const { seen } = spaceView(w.project, readSpace(w.projectDir, 'f-001'), 'Sign in', { ready: true });
  const lock = `${path.resolve(w.parts[1].tree, git(w.parts[1].tree, 'rev-parse', '--git-path', 'index'))}.lock`;
  fs.writeFileSync(lock, '');
  t.after(() => fs.rmSync(lock, { force: true }));

  await assert.rejects(mergeSpace(w.project, w.projectDir, 'f-001', { seen }), (error) => {
    assert.equal(error.status, 409, error.message);
    // It names the repository it stopped in, as every unexpected failure does.
    assert.equal(error.message, 'Git stopped unexpectedly in server before the merge started, so nothing was merged this time. Try again, or copy the instructions and merge with another harness.');
    return true;
  });
  assert.equal(git(w.parts[0].top, 'show', 'main:shared.txt'), 'start', 'nothing merged');
});

test('git failing unexpectedly in the merge loop after the first part merged is said plainly and names the merged part', async (t) => {
  const w = twoParts(t, { conflict: false });
  // Moving app's main (checked out in its folder) runs app's post-merge hook, which breaks server's work tree.
  const gitFile = path.join(w.parts[1].tree, '.git');
  const hook = path.join(w.parts[0].top, '.git', 'hooks', 'post-merge');
  fs.writeFileSync(hook, `#!/bin/sh\necho broken > '${gitFile.replace(/\\/g, '/')}'\n`, { mode: 0o755 });
  const pointer = fs.readFileSync(gitFile, 'utf8');
  try {
    await assert.rejects(mergeSpace(w.project, w.projectDir, 'f-001'), (error) => {
      assert.equal(error.status, 409, error.message);
      assert.equal(error.message, 'Git stopped unexpectedly while merging server. Nothing was merged there. Try again, or copy the instructions and merge with another harness. app was merged into main. server was not merged.');
      return true;
    });
    assert.equal(fs.readFileSync(gitFile, 'utf8').trim(), 'broken', 'the hook ran');
  } finally {
    fs.rmSync(gitFile, { force: true }); // git may have hidden it, and Windows refuses to overwrite a hidden file
    fs.writeFileSync(gitFile, pointer);
  }
  assert.equal(git(w.parts[0].top, 'show', 'main:shared.txt'), 'built in app');
});

test('git failing in the merge loop after the first part merged names the merged part and no local path', async (t) => {
  const w = twoParts(t, { conflict: false });
  // server's main is not checked out, so the merge moves it itself; another git process holds it.
  git(w.parts[1].top, 'checkout', '-q', '-b', 'side');
  const lock = path.join(w.parts[1].top, '.git', 'refs', 'heads', 'main.lock');
  fs.writeFileSync(lock, '');
  t.after(() => fs.rmSync(lock, { force: true }));

  await assert.rejects(mergeSpace(w.project, w.projectDir, 'f-001'), (error) => {
    assert.equal(error.status, 409, error.message);
    assert.match(error.message, /^main could not be moved in server: /);
    assert.doesNotMatch(error.message, /fatal:/);
    assert.deepEqual(leaks(error.message, [w.parts[1].top, w.projectDir, treesHome()]), [], error.message);
    assert.match(error.message, /app was merged into main\. server was not merged\.$/);
    return true;
  });
});
