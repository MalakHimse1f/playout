// PL-151: a feature's work tree is dropped only when the feature is gone everywhere Playout can see (a remote branch,
// a stash, a detached commit and a renamed folder all keep it), a build from the command line blocks a discard, a
// work tree with a part removed by hand is shown on Review and can be discarded there, and the discard counts the
// commits it deletes. Throwaway repositories, a fake agent and a setup command that waits; no real agent runs.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { outputs, reply, tempDir, trustProject, useHome } from '../server/helpers.js';
import { featureGone, holdSpace } from '../../src/server/work-trees.js';
import { call, finished, world } from './helpers.test.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=Sam', '-c', 'user.email=sam@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const writer = async (opts) => {
  for (const order of opts.about.orders) {
    fs.mkdirSync(path.join(opts.cwd, 'app'), { recursive: true });
    fs.writeFileSync(path.join(opts.cwd, 'app', `${order}.swift`), `// ${order}\n`);
  }
  return reply(outputs.build);
};

const built = (t, files) => world(t, { ready: true, script: { build: writer }, over: { review: { after_build: false } }, files });
const commitAll = (dir) => {
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'add', '--all');
  git(dir, 'commit', '-q', '-m', 'start');
};
const build = async (w, orders = ['form'], f = w.f) => {
  const base = `/api/projects/${w.p}/features/${f}`;
  const job = await finished(w.server, (await call(w.server, 'POST', `${base}/build`, { body: { orders } })).json.job.id);
  assert.equal(job.state, 'done', job.error);
  return job;
};
const shown = async (w) => (await call(w.server, 'GET', `${w.base}/build/work-tree`)).json.workTree;
const info = async (w) => (await call(w.server, 'GET', `${w.base}/build/discard`)).json.discard;
const discard = (w) => call(w.server, 'POST', `${w.base}/build/discard`, { body: { confirm: true } });
const featureFolder = (w, id = w.f) => path.join(w.dir, '.playout', 'features', id);

/** A copy of the feature's folder, outside the project, to bring back as another feature once it is deleted. */
function keep(t, w) {
  const kept = tempDir(t, 'playout-kept-');
  fs.cpSync(featureFolder(w), kept, { recursive: true });
  return kept;
}

/** Another feature, "other", from the kept copy under its own id; its build runs the cleanup of deleted features. */
async function buildOther(w, kept) {
  const to = featureFolder(w, 'other');
  fs.cpSync(kept, to, { recursive: true });
  const file = path.join(to, 'record.json');
  fs.writeFileSync(file, `${JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), id: 'other' }, null, 2)}\n`);
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), new RegExp(`"id": "${w.f}"`), 'only the kept feature names itself');
  await build(w, ['form'], 'other');
}

/** Deletes the feature on main and commits that, so main's tip has no record of it. */
function deleteOnMain(w) {
  git(w.dir, 'rm', '-r', '-q', '-f', `.playout/features/${w.f}`);
  git(w.dir, 'commit', '-q', '-m', 'Delete the feature');
  assert.equal(fs.existsSync(featureFolder(w)), false);
}

test('Feature only on a remote branch: its work tree is kept at the next build in the project', async (t) => {
  const w = await built(t);
  commitAll(w.dir);
  await build(w);
  const { parts: [{ tree }] } = await shown(w);
  const kept = keep(t, w);
  const remote = tempDir(t, 'playout-remote-');
  git(remote, 'init', '-q', '--bare');
  git(w.dir, 'remote', 'add', 'origin', remote);
  git(w.dir, 'push', '-q', 'origin', 'main:side'); // pushed with the feature on it
  deleteOnMain(w);
  assert.equal(git(w.dir, 'branch', '--list', '--format=%(refname:short)').split('\n').filter((b) => !b.startsWith('playout/')).join(), 'main', 'no local branch has it');
  assert.equal(featureGone(w.dir, w.f), false);
  await buildOther(w, kept);
  assert.ok(fs.existsSync(tree), 'the remote branch still has the feature, so its work tree stays');
});

test('a feature only in a stash keeps its work tree', async (t) => {
  const w = await built(t);
  commitAll(w.dir);
  await build(w);
  const { parts: [{ tree }] } = await shown(w);
  const kept = keep(t, w);
  deleteOnMain(w);
  fs.cpSync(kept, featureFolder(w), { recursive: true }); // back as untracked files, then set aside
  git(w.dir, '-C', w.dir, 'stash', 'push', '-q', '-u', '-m', 'pl151 fixture'); // in the throwaway repository only
  assert.equal(fs.existsSync(featureFolder(w)), false);
  await buildOther(w, kept);
  assert.ok(fs.existsSync(tree), 'the stash has the feature');
});

test('a feature only on a detached commit keeps its work tree', async (t) => {
  const w = await built(t);
  commitAll(w.dir);
  await build(w);
  const { parts: [{ tree }] } = await shown(w);
  git(w.dir, 'checkout', '-q', '--detach');
  fs.writeFileSync(path.join(w.dir, 'trying.txt'), 'on a detached HEAD\n');
  git(w.dir, 'add', 'trying.txt');
  git(w.dir, 'commit', '-q', '-m', 'Trying something');
  git(w.dir, 'checkout', '-q', 'main');
  const kept = keep(t, w);
  deleteOnMain(w);
  await buildOther(w, kept);
  assert.ok(fs.existsSync(tree), 'the detached commit has the feature');
});

test('a feature in a renamed folder keeps its work tree', async (t) => {
  const w = await built(t);
  fs.writeFileSync(path.join(w.dir, '.gitignore'), '.playout/\n'); // the feature lives only in the folder
  commitAll(w.dir);
  await build(w);
  const { parts: [{ tree }] } = await shown(w);
  const kept = keep(t, w);
  fs.renameSync(featureFolder(w), featureFolder(w, `${w.f}-renamed`));
  await buildOther(w, kept);
  assert.ok(fs.existsSync(tree), 'the renamed folder has the feature\'s record');
});

test('a feature deleted with the deletion committed still drops its work tree', async (t) => {
  const w = await built(t);
  commitAll(w.dir);
  await build(w);
  const { branch, parts: [{ tree }] } = await shown(w);
  const kept = keep(t, w);
  deleteOnMain(w);
  assert.equal(featureGone(w.dir, w.f), true);
  await buildOther(w, kept);
  assert.equal(fs.existsSync(tree), false, 'gone everywhere: the work tree goes');
  assert.equal(git(w.dir, 'branch', '--list', branch), '');
});

test('when git cannot tell, the feature is not taken as gone', async (t) => {
  const w = await built(t);
  commitAll(w.dir);
  await build(w);
  const kept = keep(t, w);
  deleteOnMain(w);
  // A branch whose commit is missing (a damaged repository): git cannot look through it.
  const broken = path.join(w.dir, '.git', 'refs', 'heads', 'broken');
  fs.writeFileSync(broken, `${'1'.repeat(40)}\n`);
  assert.equal(featureGone(w.dir, w.f), false);
  fs.rmSync(broken);
  assert.equal(featureGone(w.dir, w.f), true);
  await buildOther(w, kept);
});

/** Waits until `check()` is true, up to `ms`. */
async function until(check, ms = 30_000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

test('a build from the command line blocks the discard until it ends', async (t) => {
  const w = await built(t);
  commitAll(w.dir);
  await build(w);
  const { parts: [{ tree }] } = await shown(w);
  // The command-line build's setup command waits in the work tree until told to stop, then fails, so its build ends
  // before any agent runs.
  const signals = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'playout-signals-')));
  const [started, go] = ['started', 'go'].map((name) => path.join(signals, name));
  const script = path.join(signals, 'wait.js');
  // It also ends once its folder is gone (the test ended) or after a minute, so it never outlives the test for long.
  fs.writeFileSync(script, `const fs = require('fs');\nfs.writeFileSync(${JSON.stringify(started)}, '');\nconst end = Date.now() + 60000;\nconst tick = () => (fs.existsSync(${JSON.stringify(go)}) || !fs.existsSync(${JSON.stringify(started)}) || Date.now() > end ? process.exit(1) : setTimeout(tick, 50));\ntick();\n`);
  const settingsFile = path.join(w.dir, '.playout', 'playout.json');
  const settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
  fs.writeFileSync(settingsFile, JSON.stringify({ ...settings, checks: { ...settings.checks, setup: `node "${script}"` } }, null, 2));
  trustProject(w.dir);
  const routing = path.join(signals, 'routing.json');
  fs.writeFileSync(routing, JSON.stringify({ build: { provider: 'test-no-agent', mode: 'invalid-if-reached' } }));

  const cli = spawn(process.execPath, [path.join(root, 'bin', 'playout.js'), 'build', w.dir, w.f, '--order', 'history', '--config', routing], { env: process.env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let said = '';
  cli.stdout.resume();
  cli.stderr.on('data', (chunk) => { said += chunk; });
  const ended = new Promise((resolve) => cli.on('exit', resolve));
  // However the test ends: the setup is told to stop, the build ends (or is stopped), then the folder goes.
  t.after(async () => {
    fs.writeFileSync(go, '');
    if (cli.exitCode === null && !(await Promise.race([ended.then(() => true), new Promise((resolve) => setTimeout(resolve, 10_000, false))]))) cli.kill();
    fs.rmSync(signals, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  await until(() => fs.existsSync(started) || cli.exitCode !== null);
  assert.ok(fs.existsSync(started), said);

  assert.match((await info(w)).why, /A build from the command line is running in this feature's work tree\. Nothing was discarded\./);
  const refused = await discard(w);
  assert.equal(refused.status, 409);
  assert.match(refused.json.error, /A build from the command line is running/);
  assert.ok(fs.existsSync(tree), 'nothing was removed under the running build');

  fs.writeFileSync(go, '');
  assert.notEqual(await ended, 0, 'the setup failed on purpose');
  assert.match(said, /setup for .* failed/);
  assert.equal((await info(w)).why, null, 'once it ended, the discard is offered');
  const done = await discard(w);
  assert.equal(done.status, 200, done.text);
  assert.equal(fs.existsSync(tree), false);
});

test('a run whose process is gone does not block the discard', async (t) => {
  const w = await built(t);
  commitAll(w.dir);
  await build(w);
  const gone = spawn(process.execPath, ['-e', ''], { windowsHide: true });
  await new Promise((resolve) => gone.on('exit', resolve));
  const running = path.join(process.env.PLAYOUT_HOME, 'state', w.p, 'features', w.f, 'running');
  fs.mkdirSync(running, { recursive: true });
  const stale = path.join(running, `${gone.pid}-1-abc.json`);
  fs.writeFileSync(stale, JSON.stringify({ what: 'A build from the command line' }));
  assert.equal((await info(w)).why, null);
  assert.equal(fs.existsSync(stale), false, 'the stale mark is cleared');
  assert.equal((await discard(w)).status, 200);
});

test('a mark from a process id Windows has handed to another process blocks the discard only while it is fresh', async (t) => {
  const w = await built(t);
  commitAll(w.dir);
  await build(w);
  const running = path.join(process.env.PLAYOUT_HOME, 'state', w.p, 'features', w.f, 'running');
  fs.mkdirSync(running, { recursive: true });
  // A run killed an hour ago whose process id now belongs to a live process: here, this test's own.
  const reused = path.join(running, `${process.pid}-1-abc.json`);
  fs.writeFileSync(reused, JSON.stringify({ what: 'A build from the command line' }));
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
  fs.utimesSync(reused, hourAgo, hourAgo);
  assert.equal((await info(w)).why, null, 'not touched for an hour: no run is behind it');
  assert.equal(fs.existsSync(reused), false, 'the stale mark is cleared');
  assert.equal((await discard(w)).status, 200);
});

test('a run that is still going keeps its mark fresh, and it blocks the discard', async (t) => {
  const w = await built(t);
  commitAll(w.dir);
  await build(w);
  const hold = holdSpace(w.dir, w.f, 'A build from the command line', { beat: 20 });
  t.after(() => hold.release());
  const [name] = fs.readdirSync(path.join(process.env.PLAYOUT_HOME, 'state', w.p, 'features', w.f, 'running'));
  const file = path.join(process.env.PLAYOUT_HOME, 'state', w.p, 'features', w.f, 'running', name);
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
  fs.utimesSync(file, hourAgo, hourAgo); // as if it had waited an hour without a sign of life
  await until(() => Date.now() - fs.statSync(file).mtimeMs < 60_000, 5_000);
  assert.match((await info(w)).why, /A build from the command line is running/);
  assert.equal((await discard(w)).status, 409);
  hold.release();
  assert.equal(fs.existsSync(file), false);
  assert.equal((await info(w)).why, null);
});

/** Counts the `git grep` runs `act` makes, from git's own trace. */
function greps(t, act) {
  const trace = path.join(tempDir(t, 'playout-trace-'), 'trace.txt');
  const before = process.env.GIT_TRACE;
  process.env.GIT_TRACE = trace;
  try {
    const result = act();
    return { result, greps: fs.existsSync(trace) ? fs.readFileSync(trace, 'utf8').split('\n').filter((l) => /built-in: git grep /.test(l)).length : 0 };
  } finally {
    if (before === undefined) delete process.env.GIT_TRACE;
    else process.env.GIT_TRACE = before;
  }
}

test('looking again at a deleted feature does not search every commit again while the commits are the same', (t) => {
  useHome(t);
  const dir = tempDir(t, 'playout-many-');
  const record = path.join(dir, '.playout', 'features', 'gone', 'record.json');
  fs.mkdirSync(path.dirname(record), { recursive: true });
  fs.writeFileSync(record, '{\n  "id": "gone"\n}\n');
  fs.writeFileSync(path.join(dir, 'a.txt'), '0\n');
  commitAll(dir);
  const had = git(dir, 'rev-parse', 'HEAD'); // the last commit with the record
  git(dir, 'rm', '-r', '-q', '.playout');
  git(dir, 'commit', '-q', '-m', 'Delete the feature');
  // More tagged commits than one search takes, none with the record, made in one go.
  const tip = git(dir, 'rev-parse', 'HEAD');
  const stream = Array.from({ length: 250 }, (_, i) => `commit refs/tags/t${i}\ncommitter Sam <sam@example.invalid> 1700000000 +0000\ndata ${`c${i}`.length}\nc${i}\nfrom ${tip}\n\n`).join('');
  execFileSync('git', ['fast-import', '--quiet'], { cwd: dir, input: stream, stdio: ['pipe', 'ignore', 'pipe'] });
  const first = greps(t, () => featureGone(dir, 'gone'));
  assert.equal(first.result, true);
  assert.ok(first.greps > 1, `searched in parts: ${first.greps}`);
  const again = greps(t, () => featureGone(dir, 'gone'));
  assert.deepEqual(again, { result: true, greps: 0 }, 'the same commits: the same answer, without searching');
  // A commit that has the record comes into sight: searched again, and found.
  git(dir, 'tag', 'old', had);
  const found = greps(t, () => featureGone(dir, 'gone'));
  assert.equal(found.result, false);
  const kept = greps(t, () => featureGone(dir, 'gone'));
  assert.deepEqual(kept, { result: false, greps: 0 }, 'the commit that had it is still there: kept, without searching');
  git(dir, 'tag', '-d', 'old');
  assert.equal(featureGone(dir, 'gone'), true, 'once that commit is out of sight, it is gone again');
});

test('a work tree with a part removed by hand is shown on Review and can be discarded there', async (t) => {
  const w = await built(t);
  commitAll(w.dir);
  await build(w);
  const before = await shown(w);
  fs.rmSync(before.parts[0].tree, { recursive: true, force: true });
  const tree = await shown(w);
  assert.ok(tree, 'still shown');
  assert.equal(tree.removed, true);
  assert.equal(tree.parts[0].removed, true);
  assert.equal(tree.branch, before.branch);
  const what = await info(w);
  assert.equal(what.why, null);
  assert.equal(what.parts[0].removed, true);
  const done = await discard(w);
  assert.equal(done.status, 200, done.text);
  assert.equal(git(w.dir, 'branch', '--list', before.branch), '', 'its branch is gone');
  assert.equal(await shown(w), null);
  const source = fs.readFileSync(new URL('../../src/web/js/backlog/merge.js', import.meta.url), 'utf8');
  assert.match(source, /Work tree partly removed/);
});

test('the discard counts the commits it deletes', async (t) => {
  const w = await built(t);
  commitAll(w.dir);
  await build(w, ['form']);
  const { branch } = await shown(w);
  const own = Number(git(w.dir, 'rev-list', '--count', branch, '--not', 'main'));
  assert.ok(own > 0, 'the build committed');
  assert.equal((await info(w)).parts[0].commits, own);
  // A commit another branch has too is not lost with it.
  git(w.dir, 'branch', 'keeps-one', `${branch}~${own - 1}`);
  assert.equal((await info(w)).parts[0].commits, own - 1);
  assert.equal((await discard(w)).json.parts[0].commits, own - 1);
  const source = fs.readFileSync(new URL('../../src/web/js/backlog/merge.js', import.meta.url), 'utf8');
  assert.match(source, /no other branch has/);
});
