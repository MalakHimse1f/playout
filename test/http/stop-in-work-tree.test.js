// PL-034: a build with two builders working at once, started from the page, runs in its own work tree (PL-047). Stop
// saves what the builders changed on a playout/stopped-... branch, puts the work tree back at its last commit, and
// leaves the owner's folder, its branch and its uncommitted edits byte for byte. Throwaway repositories and a fake
// agent only: the same path a real run takes, without paying for one.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { call, finished, world } from './helpers.test.js';

const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=Sam', '-c', 'user.email=sam@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const bytes = (file) => fs.readFileSync(file).toString('hex');

test('Stop after edits: two builders at once in the work tree, saved on a branch, the work tree back at its last commit, the owner\'s edits untouched', async (t) => {
  let running = 0;
  let most = 0;
  const cwds = new Set();
  let bothStarted;
  const both = new Promise((resolve) => (bothStarted = resolve));
  // Each builder changes the tracked code and adds a file, then keeps working until it is stopped.
  const build = async (opts) => {
    const [order] = opts.about.orders;
    cwds.add(path.resolve(opts.cwd));
    most = Math.max(most, ++running);
    fs.appendFileSync(path.join(opts.cwd, 'src', 'code.js'), `// ${order} half done\n`);
    fs.writeFileSync(path.join(opts.cwd, 'src', `${order}.js`), `// ${order}\n`);
    if (running === 2) bothStarted();
    await new Promise((resolve) => opts.signal.addEventListener('abort', resolve, { once: true }));
    running -= 1;
    return { ok: false, text: '', error: 'aborted by the caller', usage: { input: 0, output: 0, cache_read: 0, cache_write: 0, reasoning: 0, total: 0 }, cost_usd: null, ms: 1, turns: null, provider: opts.provider, model: null, effort: null, stop: 'aborted' };
  };
  const lead = () => ({ assign: [{ order: 'form', builder: 1 }, { order: 'history', builder: 2 }] });
  const w = await world(t, { ready: true, script: { build, lead }, over: { review: { after_build: false } }, files: { 'src/code.js': 'export const a = 1;\n', 'README.md': 'readme\n' } });
  git(w.dir, 'init', '-q', '-b', 'main');
  git(w.dir, 'add', '--all');
  git(w.dir, 'commit', '-q', '-m', 'start');
  const first = git(w.dir, 'rev-parse', 'HEAD');

  // The owner's uncommitted edits: a tracked file changed (mixed line endings) and a new untracked file.
  fs.writeFileSync(path.join(w.dir, 'README.md'), 'readme\nmy edit\r\n');
  fs.writeFileSync(path.join(w.dir, 'owner-notes.txt'), 'only mine\r\n');
  const theirs = { readme: bytes(path.join(w.dir, 'README.md')), notes: bytes(path.join(w.dir, 'owner-notes.txt')), code: bytes(path.join(w.dir, 'src', 'code.js')) };
  const status = () => git(w.dir, 'status', '--porcelain', '--', '.', ':(exclude).playout');
  const before = status();

  const crew = {
    lead: { provider: 'claude', model: 'sonnet' },
    at_once: 2,
    builders: [{ provider: 'claude', model: 'haiku', use: 'Habit rules and input validation' }, { provider: 'claude', model: 'haiku', use: 'Dates, streaks and history' }],
  };
  const started = await call(w.server, 'POST', `${w.base}/build`, { body: { orders: ['form', 'history'], crew } });
  assert.equal(started.status, 200, started.text);
  await both;
  assert.equal((await call(w.server, 'POST', `/api/jobs/${started.json.job.id}/stop`, { body: {} })).status, 200);
  const job = await finished(w.server, started.json.job.id);
  assert.equal(job.state, 'stopped', job.error);

  // Both builders ran at once, in the build's own work tree, never in the owner's folder.
  assert.equal(most, 2, 'two builders at once');
  const { workTree } = (await call(w.server, 'GET', `${w.base}/build/work-tree`)).json;
  const tree = path.resolve(workTree.parts[0].tree);
  assert.deepEqual([...cwds], [tree], 'every builder worked in the work tree');
  assert.notEqual(tree, path.resolve(w.dir));
  const plan = job.events.find((e) => e.build)?.build;
  assert.deepEqual(plan.steps, [['form', 'history']]);
  assert.deepEqual([plan.agents.form.use, plan.agents.history.use], ['Habit rules and input validation', 'Dates, streaks and history'], 'each lane names its builder and its order');

  // The unfinished work is on the saved branch, which the owner's repository sees.
  const { cleanup } = job.result;
  assert.equal(cleanup.git, true);
  assert.match(cleanup.branch, /^playout\/stopped-/);
  assert.deepEqual(cleanup.left, []);
  assert.deepEqual(cleanup.removed.sort(), ['src/form.js', 'src/history.js']);
  assert.deepEqual(cleanup.restored, ['src/code.js']);
  const saved = git(w.dir, 'show', `${cleanup.branch}:src/code.js`);
  assert.match(saved, /form half done/);
  assert.match(saved, /history half done/);
  assert.equal(git(w.dir, 'show', `${cleanup.branch}:src/form.js`), '// form');
  assert.equal(git(w.dir, 'rev-parse', `${cleanup.branch}~1`), first, 'one commit on top of the last commit');
  assert.equal(git(w.dir, 'show', `${cleanup.branch}:README.md`), 'readme', 'the owner\'s edit never reached the build');

  // The work tree is back at the last commit, with nothing left over.
  assert.equal(git(tree, 'rev-parse', 'HEAD'), first);
  assert.equal(git(tree, 'status', '--porcelain'), '');

  // The owner's folder: same commit and branch, the same edits byte for byte, and no file of the builders.
  assert.equal(git(w.dir, 'rev-parse', 'HEAD'), first);
  assert.equal(git(w.dir, 'symbolic-ref', '--short', 'HEAD'), 'main');
  assert.equal(status(), before);
  assert.equal(bytes(path.join(w.dir, 'README.md')), theirs.readme);
  assert.equal(bytes(path.join(w.dir, 'owner-notes.txt')), theirs.notes);
  assert.equal(bytes(path.join(w.dir, 'src', 'code.js')), theirs.code);
  assert.equal(fs.existsSync(path.join(w.dir, 'src', 'form.js')), false);
});
