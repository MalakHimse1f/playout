// PL-092: a build's new work tree has none of the files git ignores. The folder's setup command prepares it, so the
// project checks run there as they do in the owner's folder, and the build note says what was done. Throwaway
// repositories and a fake agent only.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { outputs, reply, trustProject } from '../server/helpers.js';
import { NO_SETUP } from '../../src/server/work-trees.js';
import { call, finished, world } from './helpers.test.js';

const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=Sam', '-c', 'user.email=sam@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const writer = async (opts) => {
  for (const order of opts.about.orders) {
    fs.mkdirSync(path.join(opts.cwd, 'app'), { recursive: true });
    fs.writeFileSync(path.join(opts.cwd, 'app', `${order}.swift`), `// ${order}\n`);
  }
  return reply(outputs.build);
};

// The tests need a package git ignores; the setup copies it from the owner's folder and counts its runs.
const FILES = {
  '.gitignore': 'node_modules/\n',
  'node_modules/dep/index.js': 'export default 1;\n',
  'tools/test.mjs': "import fs from 'node:fs';\nif (!fs.existsSync('node_modules/dep/index.js')) { console.error('Cannot find package dep'); process.exit(1); }\n",
  'tools/setup.mjs': "import fs from 'node:fs';\nimport path from 'node:path';\nfs.cpSync(path.join(process.env.PLAYOUT_OWNER_DIR, 'node_modules'), 'node_modules', { recursive: true });\nfs.appendFileSync('node_modules/.runs', 'x');\n",
};

async function project(t, checks) {
  const w = await world(t, { ready: true, script: { build: writer }, over: { checks: { test: 'node tools/test.mjs', ...checks }, review: { after_build: false } }, files: FILES });
  git(w.dir, 'init', '-q', '-b', 'main');
  git(w.dir, 'add', '--all');
  git(w.dir, 'commit', '-q', '-m', 'start');
  assert.equal(git(w.dir, 'ls-files', 'node_modules'), '', 'the package is ignored by git');
  return w;
}

const build = async (w, orders) => finished(w.server, (await call(w.server, 'POST', `${w.base}/build`, { body: { orders } })).json.job.id);
const notes = (job) => job.events.map((e) => e.text ?? '');
const review = async (w) => finished(w.server, (await call(w.server, 'POST', `${w.base}/review`, {})).json.job.id);
const testCheck = (job) => job.result.checks.find((c) => c.name === 'test');

test('checks pass in the work tree: the setup command prepares it, and the build note says so', async (t) => {
  const w = await project(t, { setup: 'node tools/setup.mjs' });
  const first = await build(w, ['form']);
  assert.equal(first.state, 'done', first.error);
  assert.ok(notes(first).some((n) => /^Playout set up the work tree for .+: ran node tools\/setup\.mjs in [\d.]+ s$/.test(n)), notes(first).join('\n'));
  const tree = w.agent.calls.find((c) => c.stage === 'build').cwd;
  assert.ok(path.relative(w.dir, tree).startsWith('..'), 'the build ran in its own work tree');

  const checked = await review(w);
  assert.equal(checked.state, 'done', checked.error);
  assert.equal(testCheck(checked).ok, true, testCheck(checked).output);

  // A later build of the same feature reuses the work tree, so the setup does not run again.
  const second = await build(w, ['history']);
  assert.equal(second.state, 'done', second.error);
  assert.ok(!notes(second).some((n) => n.startsWith('Playout set up')));
  assert.equal(fs.readFileSync(path.join(tree, 'node_modules', '.runs'), 'utf8'), 'x');
});

test('without a setup command the build note says ignored files are missing, and the checks fail in the work tree', async (t) => {
  const w = await project(t, {});
  const job = await build(w, ['form']);
  assert.equal(job.state, 'done', job.error);
  assert.ok(notes(job).some((n) => n.endsWith(`Your branch and files are not touched. ${NO_SETUP}`)), notes(job).join('\n'));
  const checked = await review(w);
  assert.equal(testCheck(checked).ok, false);
});

test('a failing setup stops the build before the agent starts, and runs again once fixed', async (t) => {
  const w = await project(t, { setup: 'node tools/missing.mjs' });
  const failed = await build(w, ['form']);
  assert.equal(failed.state, 'failed');
  assert.match(failed.error, /The work tree's setup for .+ failed \(exit 1\): node tools\/missing\.mjs/);
  assert.equal(w.agent.calls.filter((c) => c.stage === 'build').length, 0, 'no agent was paid for');

  const file = path.join(w.dir, '.playout', 'playout.json');
  const settings = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, `${JSON.stringify({ ...settings, checks: { ...settings.checks, setup: 'node tools/setup.mjs' } }, null, 2)}\n`);
  trustProject(w.dir); // a command changed outside Playout runs once the owner trusts it (PL-148)
  const fixed = await build(w, ['form']);
  assert.equal(fixed.state, 'done', fixed.error);
  assert.ok(notes(fixed).some((n) => n.startsWith('Playout set up the work tree for ')));
});
