// PL-305: a code folder inside a larger repository (packages/app of a monorepo) is under git like any other. Its build
// runs in a work tree of the whole monorepo, in the package's folder there; Stop saves what the builder changed on a
// playout/stopped-... branch and leaves the owner's folder, its branch and its uncommitted edits byte for byte.
// Throwaway repositories and a fake agent only.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { call, finished, world } from './helpers.test.js';

const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=Sam', '-c', 'user.email=sam@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const bytes = (file) => fs.readFileSync(file).toString('hex');

test('Build a monorepo package: built in a work tree of the monorepo, Stop saves the builder\'s changes on a branch, the owner\'s folder unchanged', async (t) => {
  const cwds = new Set();
  let started;
  const going = new Promise((resolve) => (started = resolve));
  // The builder changes the package's tracked code and adds a file, then keeps working until it is stopped.
  const build = async (opts) => {
    const [order] = opts.about.orders;
    cwds.add(path.resolve(opts.cwd));
    fs.appendFileSync(path.join(opts.cwd, 'src', 'code.js'), `// ${order} half done\n`);
    fs.writeFileSync(path.join(opts.cwd, 'src', `${order}.js`), `// ${order}\n`);
    started();
    await new Promise((resolve) => opts.signal.addEventListener('abort', resolve, { once: true }));
    return { ok: false, text: '', error: 'aborted by the caller', usage: { input: 0, output: 0, cache_read: 0, cache_write: 0, reasoning: 0, total: 0 }, cost_usd: null, ms: 1, turns: null, provider: opts.provider, model: null, effort: null, stop: 'aborted' };
  };
  const w = await world(t, { ready: true, sub: path.join('mono', 'packages', 'app'), script: { build }, over: { review: { after_build: false } }, files: { 'src/code.js': 'export const a = 1;\n', 'README.md': 'readme\n' } });
  // The repository's top is two folders above the project folder, with another package beside it.
  const mono = path.resolve(w.dir, '..', '..');
  fs.writeFileSync(path.join(mono, 'package.json'), '{ "private": true, "workspaces": ["packages/*"] }\n');
  fs.mkdirSync(path.join(mono, 'packages', 'other'));
  fs.writeFileSync(path.join(mono, 'packages', 'other', 'index.js'), 'export const other = 1;\n');
  git(mono, 'init', '-q', '-b', 'main');
  git(mono, 'add', '--all');
  git(mono, 'commit', '-q', '-m', 'start');
  const first = git(mono, 'rev-parse', 'HEAD');

  // Before a build, the package reads as under git: the build panel names the monorepo's branch.
  const repo = (await call(w.server, 'GET', `${w.base}/build/repo`)).json;
  assert.equal(repo.git, true, JSON.stringify(repo));
  assert.equal(repo.branch, 'main');

  // The owner's uncommitted edits, in the package and beside it, and a new untracked file.
  fs.writeFileSync(path.join(w.dir, 'README.md'), 'readme\nmy edit\n');
  fs.writeFileSync(path.join(w.dir, 'owner-notes.txt'), 'only mine\n');
  fs.writeFileSync(path.join(mono, 'packages', 'other', 'index.js'), 'export const other = 2;\n');
  const files = [path.join(w.dir, 'README.md'), path.join(w.dir, 'owner-notes.txt'), path.join(w.dir, 'src', 'code.js'), path.join(mono, 'packages', 'other', 'index.js')];
  const theirs = files.map(bytes);
  const status = () => git(mono, 'status', '--porcelain', '--', '.', ':(exclude)packages/app/.playout');
  const before = status();

  const begun = await call(w.server, 'POST', `${w.base}/build`, { body: { orders: ['form'] } });
  assert.equal(begun.status, 200, begun.text);
  await going;
  assert.equal((await call(w.server, 'POST', `/api/jobs/${begun.json.job.id}/stop`, { body: {} })).status, 200);
  const job = await finished(w.server, begun.json.job.id);
  assert.equal(job.state, 'stopped', job.error);

  // The work tree is of the whole monorepo; the builder worked in the package's folder inside it.
  const { workTree } = (await call(w.server, 'GET', `${w.base}/build/work-tree`)).json;
  assert.ok(workTree, 'the build has a work tree');
  const [part] = workTree.parts;
  assert.equal(path.resolve(part.repo), path.resolve(mono));
  const tree = path.resolve(part.tree);
  assert.notEqual(tree, path.resolve(mono));
  assert.deepEqual([...cwds], [path.join(tree, 'packages', 'app')], 'the builder worked in the package, in the work tree');

  // The unfinished work is on the saved branch, which the owner's repository sees.
  const { cleanup } = job.result;
  assert.equal(cleanup.git, true, JSON.stringify(cleanup));
  assert.match(cleanup.branch, /^playout\/stopped-/);
  assert.deepEqual(cleanup.left, []);
  assert.deepEqual(cleanup.removed, ['packages/app/src/form.js']);
  assert.deepEqual(cleanup.restored, ['packages/app/src/code.js']);
  assert.match(git(mono, 'show', `${cleanup.branch}:packages/app/src/code.js`), /form half done/);
  assert.equal(git(mono, 'show', `${cleanup.branch}:packages/app/src/form.js`), '// form');
  assert.equal(git(mono, 'rev-parse', `${cleanup.branch}~1`), first, 'one commit on top of the last commit');
  assert.equal(git(mono, 'show', `${cleanup.branch}:packages/app/README.md`), 'readme', 'the owner\'s edit never reached the build');
  assert.equal(git(tree, 'status', '--porcelain'), '', 'the work tree is back at its last commit');

  // The owner's folder: same commit and branch, the same edits byte for byte, and no file of the builder.
  assert.equal(git(mono, 'rev-parse', 'HEAD'), first);
  assert.equal(git(mono, 'symbolic-ref', '--short', 'HEAD'), 'main');
  assert.equal(status(), before);
  assert.deepEqual(files.map(bytes), theirs);
  assert.equal(fs.existsSync(path.join(w.dir, 'src', 'form.js')), false);
});
