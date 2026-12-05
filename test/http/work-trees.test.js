// PL-047: a build works in its own work tree and branch, the owner's folder is left exactly as it was, and once the
// review finds the slice matches the spec it can be handed to another harness or merged back after a warning.
// Throwaway repositories only.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { outputs, reply } from '../server/helpers.js';
import { call, finished, world } from './helpers.test.js';

const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=Sam', '-c', 'user.email=sam@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** A build agent that writes one file per order where it is told to work; with `notes` it also edits notes.txt. */
const writerOf = ({ notes = false } = {}) => async (opts) => {
  for (const order of opts.about.orders) {
    fs.mkdirSync(path.join(opts.cwd, 'app'), { recursive: true });
    fs.writeFileSync(path.join(opts.cwd, 'app', `${order}.swift`), `// ${order}\n`);
  }
  if (notes) fs.appendFileSync(path.join(opts.cwd, 'notes.txt'), 'agent line\n');
  return reply(outputs.build);
};
const writer = writerOf();

/** The owner's own files and changes, Playout's own folder left out: what must not move. */
function ownerState(dir) {
  const files = {};
  for (const name of ['notes.txt', 'staged.txt', 'mine.txt', 'README.md']) files[name] = fs.existsSync(path.join(dir, name)) ? fs.readFileSync(path.join(dir, name), 'utf8') : null;
  return {
    head: git(dir, 'rev-parse', 'HEAD'),
    branch: git(dir, 'symbolic-ref', '--short', 'HEAD'),
    status: git(dir, 'status', '--porcelain', '--', '.', ':(exclude).playout'),
    app: fs.existsSync(path.join(dir, 'app')),
    files,
  };
}

async function reviewed(t, { notes = false } = {}) {
  const w = await world(t, { ready: true, script: { build: writerOf({ notes }) }, over: { checks: { test: 'node tools/test.mjs' }, review: { after_build: false, rounds: 0 } }, files: { 'tools/test.mjs': '' } });
  const { dir } = w;
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'notes\n');
  fs.writeFileSync(path.join(dir, 'README.md'), 'readme\n');
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'add', '--all');
  git(dir, 'commit', '-q', '-m', 'The owner\'s first commit');
  // Other work in progress in the project folder: a changed file, a staged new file and one git does not know.
  fs.appendFileSync(path.join(dir, 'notes.txt'), 'my line\n');
  fs.writeFileSync(path.join(dir, 'staged.txt'), 'staged by me\n');
  git(dir, 'add', 'staged.txt');
  fs.writeFileSync(path.join(dir, 'mine.txt'), 'only mine\n');
  const before = ownerState(dir);

  const orders = (await call(w.server, 'GET', w.base)).json.record.stage.plan.orders.map((o) => o.id);
  const build = await finished(w.server, (await call(w.server, 'POST', `${w.base}/build`, { body: { orders } })).json.job.id);
  assert.equal(build.state, 'done', build.error);
  // The canned build leaves an order it did not reach: a person marks it done, as after building it outside.
  const after = (await call(w.server, 'GET', w.base)).json.record;
  for (const o of after.stage.plan.orders.filter((x) => after.orders[x.id]?.state !== 'done')) {
    assert.equal((await call(w.server, 'POST', `${w.base}/op`, { body: { op: 'setOrderState', args: [o.id, 'done'] } })).status, 200);
  }
  const review = await finished(w.server, (await call(w.server, 'POST', `${w.base}/review`, {})).json.job.id);
  assert.equal(review.state, 'done', review.error);
  return { ...w, before, build };
}

test('a build works in its own work tree and leaves the owner\'s branch, files and uncommitted changes as they were', async (t) => {
  const { dir, server, base, before, build, agent } = await reviewed(t);
  assert.deepEqual(ownerState(dir), before);
  assert.equal(git(dir, 'log', '--format=%s', 'main'), 'The owner\'s first commit');

  const builds = agent.calls.filter((c) => c.stage === 'build');
  assert.ok(builds.length > 0);
  const trees = new Set(builds.map((c) => c.cwd));
  assert.equal(trees.size, 1, 'every build call works in the same work tree');
  const [tree] = trees;
  assert.ok(path.relative(dir, tree).startsWith('..'), 'the work tree is not in the owner\'s folder');
  assert.ok(agent.calls.filter((c) => c.stage === 'review').every((c) => c.cwd === tree), 'the review looks at the work tree');

  const branch = git(tree, 'symbolic-ref', '--short', 'HEAD');
  assert.match(branch, /^playout\/.+-\d{14}$/);
  assert.ok(git(dir, 'diff', '--name-only', 'main', branch).split('\n').includes('app/history.swift'), 'the work is committed on the build branch');
  assert.ok(build.result.git.commits.length > 0);
  assert.equal(build.result.git.branch, branch);

  const shown = await call(server, 'GET', `${base}/build/work-tree`);
  assert.equal(shown.json.ready, true, shown.json.why);
  assert.equal(shown.json.workTree.branch, branch);
  assert.equal(shown.json.workTree.parts[0].target, 'main', 'it merges into the branch the folder was on');
});

test('the instructions for another harness name the work tree, the branch and what to check before merging', async (t) => {
  const { server, base } = await reviewed(t);
  const { workTree } = (await call(server, 'GET', `${base}/build/work-tree`)).json;
  const text = workTree.instructions;
  assert.ok(text.includes(`Work tree: ${workTree.parts[0].tree}`));
  assert.ok(text.includes(`Branch: ${workTree.branch}`));
  assert.ok(text.includes('Merge into: main'));
  assert.match(text, /Look for other work first\. Playout cannot see all of it/);
  assert.match(text, /If anything else is happening on that branch, wait\./);
  assert.match(text, /run the checks: node tools\/test\.mjs/);
});

test('a merge needs a confirmation, brings in other work on main, and leaves the owner\'s uncommitted changes as they were', async (t) => {
  const { dir, server, base, before } = await reviewed(t);
  const { workTree } = (await call(server, 'GET', `${base}/build/work-tree`)).json;
  // Meanwhile another harness committed on main.
  fs.writeFileSync(path.join(dir, 'other.txt'), 'other work\n');
  git(dir, 'add', 'other.txt');
  git(dir, 'commit', '-q', '-m', 'Other work on main', '--', 'other.txt'); // the owner's staged file stays staged
  const other = git(dir, 'rev-parse', 'HEAD');

  const unconfirmed = await call(server, 'POST', `${base}/build/merge`, { body: {} });
  assert.equal(unconfirmed.status, 400);
  assert.equal(git(dir, 'rev-parse', 'main'), other, 'nothing merged without a confirmation');

  const merged = await call(server, 'POST', `${base}/build/merge`, { body: { confirm: true } });
  assert.equal(merged.status, 200, merged.text);
  assert.equal(merged.json.merged[0].target, 'main');
  assert.equal(git(dir, 'merge-base', '--is-ancestor', other, 'main'), '');
  assert.equal(fs.readFileSync(path.join(dir, 'app', 'history.swift'), 'utf8'), '// history\n');
  assert.equal(fs.readFileSync(path.join(dir, 'other.txt'), 'utf8'), 'other work\n');
  // The owner's uncommitted changes are still theirs, byte for byte.
  const after = ownerState(dir);
  assert.deepEqual(after.files, before.files);
  assert.equal(after.branch, 'main');
  assert.equal(after.status, before.status);
  // The work tree and its branch are gone; the next build starts a new one.
  assert.equal(fs.existsSync(workTree.parts[0].tree), false);
  assert.equal(git(dir, 'branch', '--list', workTree.branch), '');
  assert.equal((await call(server, 'GET', `${base}/build/work-tree`)).json.workTree, null);
});

test('a merge waits for the review: an unreviewed build is not offered', async (t) => {
  const w = await world(t, { ready: true, script: { build: writer }, over: { checks: { test: 'node tools/test.mjs' }, review: { after_build: false } }, files: { 'tools/test.mjs': '' } });
  git(w.dir, 'init', '-q', '-b', 'main');
  git(w.dir, 'add', '--all');
  git(w.dir, 'commit', '-q', '-m', 'start');
  const build = await finished(w.server, (await call(w.server, 'POST', `${w.base}/build`, {})).json.job.id);
  assert.equal(build.state, 'done', build.error);
  const shown = (await call(w.server, 'GET', `${w.base}/build/work-tree`)).json;
  assert.equal(shown.ready, false);
  assert.ok(shown.workTree);
  const merge = await call(w.server, 'POST', `${w.base}/build/merge`, { body: { confirm: true } });
  assert.equal(merge.status, 409);
  assert.match(merge.json.error, /not ready to merge/);
  assert.equal(git(w.dir, 'log', '--format=%s', 'main'), 'start');
});

test('a merge that would conflict or overwrite the owner\'s changes merges nothing and leaves the work tree', async (t) => {
  const { dir, server, base } = await reviewed(t);
  const { workTree } = (await call(server, 'GET', `${base}/build/work-tree`)).json;
  // An untracked file of the owner's where the build adds one: moving main would overwrite it.
  fs.mkdirSync(path.join(dir, 'app'));
  fs.writeFileSync(path.join(dir, 'app', 'history.swift'), 'the owner\'s own\n');
  const main = git(dir, 'rev-parse', 'main');
  const blocked = await call(server, 'POST', `${base}/build/merge`, { body: { confirm: true } });
  assert.equal(blocked.status, 409, blocked.text);
  assert.match(blocked.json.error, /Nothing of yours was changed/);
  assert.equal(git(dir, 'rev-parse', 'main'), main);
  assert.equal(fs.readFileSync(path.join(dir, 'app', 'history.swift'), 'utf8'), 'the owner\'s own\n');

  // Other work on main changed the same file: the conflict stays out of the owner's folder.
  fs.rmSync(path.join(dir, 'app'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'app'));
  fs.writeFileSync(path.join(dir, 'app', 'history.swift'), '// someone else\'s history\n');
  git(dir, 'add', 'app/history.swift');
  git(dir, 'commit', '-q', '-m', 'Other history', '--', 'app/history.swift');
  const other = git(dir, 'rev-parse', 'main');
  const conflicted = await call(server, 'POST', `${base}/build/merge`, { body: { confirm: true } });
  assert.equal(conflicted.status, 409, conflicted.text);
  assert.match(conflicted.json.error, /conflict with this build/);
  assert.equal(git(dir, 'rev-parse', 'main'), other);
  assert.equal(git(workTree.parts[0].tree, 'status', '--porcelain'), '', 'the work tree is not left mid-merge');
  assert.ok(fs.existsSync(workTree.parts[0].tree));
});

const settingsFile = (dir) => path.join(dir, '.playout', 'playout.json');
const editSettings = (dir, change) => fs.writeFileSync(settingsFile(dir), `${JSON.stringify(change(JSON.parse(fs.readFileSync(settingsFile(dir), 'utf8'))), null, 2)}\n`);

test('with merge.autoStash on, a merge that would touch the owner\'s changed file merges nothing and stashes nothing', async (t) => {
  const { dir, server, base, before } = await reviewed(t, { notes: true });
  git(dir, 'config', 'merge.autoStash', 'true');
  const main = git(dir, 'rev-parse', 'main');
  const merge = await call(server, 'POST', `${base}/build/merge`, { body: { confirm: true } });
  assert.equal(merge.status, 409, merge.text);
  assert.equal(git(dir, 'rev-parse', 'main'), main);
  assert.equal(fs.readFileSync(path.join(dir, 'notes.txt'), 'utf8'), before.files['notes.txt']);
  assert.equal(git(dir, 'stash', 'list'), '', 'nothing of the owner\'s was set aside');
  assert.equal(ownerState(dir).status, before.status);
});

test('a target that is not checked out moves only forward, and a tag of the same name does not stand in for it', async (t) => {
  const { dir, server, base } = await reviewed(t);
  const main = git(dir, 'rev-parse', 'main');
  // release: main plus a commit of its own, never checked out. A tag "release" names some other commit.
  const own = git(dir, 'commit-tree', `${main}^{tree}`, '-p', main, '-m', 'Release work');
  git(dir, 'update-ref', 'refs/heads/release', own);
  const other = git(dir, 'commit-tree', `${main}^{tree}`, '-p', main, '-m', 'Tagged elsewhere');
  git(dir, 'tag', 'release', other);
  editSettings(dir, (s) => ({ ...s, merge_target: 'release' }));
  assert.equal((await call(server, 'GET', `${base}/build/work-tree`)).json.workTree.parts[0].target, 'release');

  const merged = await call(server, 'POST', `${base}/build/merge`, { body: { confirm: true } });
  assert.equal(merged.status, 200, merged.text);
  assert.equal(merged.json.merged[0].target, 'release');
  assert.equal(git(dir, 'merge-base', '--is-ancestor', own, 'refs/heads/release'), '', 'release kept its own commit');
  assert.throws(() => git(dir, 'merge-base', '--is-ancestor', other, 'refs/heads/release'), 'the tag was not merged');
  assert.equal(git(dir, 'show', 'refs/heads/release:app/history.swift'), '// history');
  assert.equal(git(dir, 'rev-parse', 'main'), main, 'the branch the owner is on stays put');
});

test('a merge waits while the owner\'s folder is in the middle of a merge', async (t) => {
  const { dir, server, base } = await reviewed(t);
  const main = git(dir, 'rev-parse', 'main');
  fs.writeFileSync(path.join(dir, '.git', 'MERGE_HEAD'), `${main}\n`);
  const merge = await call(server, 'POST', `${base}/build/merge`, { body: { confirm: true } });
  assert.equal(merge.status, 409, merge.text);
  assert.match(merge.json.error, /in the middle of a merge\. Nothing was merged/);
  assert.equal(git(dir, 'rev-parse', 'main'), main);
});

test('a folder renamed between two builds still builds in the work tree, never in the owner\'s folder', async (t) => {
  const w = await world(t, { ready: true, script: { build: writer }, over: { review: { after_build: false } } });
  git(w.dir, 'init', '-q', '-b', 'main');
  git(w.dir, 'add', '--all');
  git(w.dir, 'commit', '-q', '-m', 'start');
  const first = await finished(w.server, (await call(w.server, 'POST', `${w.base}/build`, { body: { orders: ['form'] } })).json.job.id);
  assert.equal(first.state, 'done', first.error);
  const tree = w.agent.calls.find((c) => c.stage === 'build').cwd;
  editSettings(w.dir, ({ repo, ...s }) => ({ ...s, folders: [{ label: 'app', path: '.' }] }));
  const second = await finished(w.server, (await call(w.server, 'POST', `${w.base}/build`, { body: { orders: ['history'] } })).json.job.id);
  assert.equal(second.state, 'done', second.error);
  assert.equal(w.agent.calls.filter((c) => c.stage === 'build').at(-1).cwd, tree);
  assert.equal(git(w.dir, 'log', '--format=%s', 'main'), 'start', 'nothing was committed on the owner\'s branch');
  assert.equal(fs.existsSync(path.join(w.dir, 'app')), false);
  assert.equal(second.result.git.branch, git(tree, 'symbolic-ref', '--short', 'HEAD'));
  assert.ok(second.result.git.commits.length > 0);
});

test('a code folder inside the repository builds in the work tree with its git commits, and the dialog reads it as under git', async (t) => {
  const w = await world(t, { ready: true, script: { build: writer }, over: { repo: undefined, folders: [{ label: 'web', path: 'web' }], review: { after_build: false } }, files: { 'web/index.html': '<p>hi</p>\n' } });
  git(w.dir, 'init', '-q', '-b', 'main');
  git(w.dir, 'add', '--all');
  git(w.dir, 'commit', '-q', '-m', 'start');
  const build = await finished(w.server, (await call(w.server, 'POST', `${w.base}/build`, { body: { orders: ['form'] } })).json.job.id);
  assert.equal(build.state, 'done', build.error);
  const cwd = w.agent.calls.find((c) => c.stage === 'build').cwd;
  assert.equal(path.basename(cwd), 'web');
  assert.ok(build.result.git, 'the folder reads as under git inside the work tree');
  assert.ok(build.result.git.commits.length > 0);
  assert.equal(git(cwd, 'show', `${build.result.git.branch}:web/app/form.swift`), '// form');
  assert.equal(git(w.dir, 'log', '--format=%s', 'main'), 'start');
  const repo = (await call(w.server, 'GET', `${w.base}/build/repo`)).json;
  assert.equal(repo.git, true);
  assert.equal(repo.tree.branch, build.result.git.branch);
});

test('the merge button and its dialog say what the wireframe says', () => {
  const source = fs.readFileSync(new URL('../../src/web/js/backlog/merge.js', import.meta.url), 'utf8');
  assert.match(source, /'Merge back'\);/);
  assert.match(source, /Agents look for other work and threads before they merge\./);
});
