// PL-148: a cloned project's commands run without asking. When a repository already has .playout/playout.json,
// Playout must show its setup, build and test commands and run them only after the owner trusts them; a change to
// them (a pull) asks again, and malformed command settings are refused. Throwaway repositories and a fake agent only.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { outputs, reply } from '../server/helpers.js';
import { playoutHome } from '../../src/server/store.js';
import { call, finished, join, VISITOR_ADDRESS, world } from './helpers.test.js';

const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=Sam', '-c', 'user.email=sam@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const writer = async (opts) => {
  for (const order of opts.about.orders) {
    fs.mkdirSync(path.join(opts.cwd, 'app'), { recursive: true });
    fs.writeFileSync(path.join(opts.cwd, 'app', `${order}.swift`), `// ${order}\n`);
  }
  // The builder says it ran the project's checks, as a build reply must.
  return reply({ ...outputs.build, checks: ['build', 'test'].map((name) => ({ cmd: `node tools/mark.mjs ${name}`, ok: true })) });
};

// Each command adds its name to a file in the test's own $PLAYOUT_HOME when it runs, so a test can tell whether it
// ran at all. (A command naming a full path would be this computer's own, kept in local.json.)
const MARK = [
  "import fs from 'node:fs';",
  "import path from 'node:path';",
  "fs.appendFileSync(path.join(process.env.PLAYOUT_HOME, 'marks.txt'), `${process.argv[2]}\\n`);",
  '',
].join('\n');

/**
 * A project as a clone brings it: playout.json names setup, build and test commands, and nobody trusted them on this
 * computer. The project is set up as other tests set theirs up, then this computer's trust record is removed.
 */
async function cloned(t, { share = false } = {}) {
  const mark = (name, extra = '') => `node tools/mark.mjs ${name}${extra}`;
  const checks = { setup: mark('setup'), build: mark('build'), test: mark('test') };
  const w = await world(t, { ready: true, share, script: { build: writer }, over: { checks, review: { after_build: false } }, files: { 'tools/mark.mjs': MARK } });
  git(w.dir, 'init', '-q', '-b', 'main');
  git(w.dir, 'add', '--all');
  git(w.dir, 'commit', '-q', '-m', 'start');
  fs.rmSync(path.join(playoutHome(), 'trusted-commands.json'), { force: true });
  return { ...w, marks: path.join(playoutHome(), 'marks.txt'), mark, checks };
}

const marksOf = (w) => (fs.existsSync(w.marks) ? fs.readFileSync(w.marks, 'utf8').split(/\r?\n/).filter(Boolean) : []);
const startBuild = (w) => call(w.server, 'POST', `${w.base}/build`, { body: { orders: ['form'] } });
const builds = (w) => w.agent.calls.filter((c) => c.stage === 'build').length;
const settingsOf = (w) => JSON.parse(fs.readFileSync(path.join(w.dir, '.playout', 'playout.json'), 'utf8'));
// A pull, or a hand edit: playout.json changes outside Playout.
const pull = (w, checks) => fs.writeFileSync(path.join(w.dir, '.playout', 'playout.json'), `${JSON.stringify({ ...settingsOf(w), checks }, null, 2)}\n`);
const trust = (w, commands) => call(w.server, 'POST', `/api/projects/${w.p}/trust`, { body: { commands } });

test('a cloned project\'s first build shows its commands and runs them only after the owner trusts them', async (t) => {
  const w = await cloned(t);
  const refused = await startBuild(w);
  assert.equal(refused.status, 409, refused.text);
  assert.equal(refused.json.reason, 'untrusted-commands');
  assert.equal(refused.json.action, 'build');
  assert.equal(refused.json.project, w.p);
  assert.deepEqual(refused.json.commands, [
    { where: 'checks.setup', command: w.checks.setup },
    { where: 'checks.build', command: w.checks.build },
    { where: 'checks.test', command: w.checks.test },
  ]);
  assert.match(refused.json.error, /has not run these commands of the project on this computer before/);
  assert.deepEqual(marksOf(w), [], 'no command ran');
  assert.equal(builds(w), 0, 'no agent was started');

  // The owner trusts what was shown; the build then runs the setup command, and the review the checks.
  const trusted = await trust(w, refused.json.commands.map((c) => c.command));
  assert.equal(trusted.status, 200, trusted.text);
  assert.deepEqual(trusted.json.untrusted, []);
  const started = await startBuild(w);
  assert.equal(started.status, 200, started.text);
  const job = await finished(w.server, started.json.job.id);
  assert.equal(job.state, 'done', job.error);
  assert.deepEqual(marksOf(w), ['setup']);
  const reviewed = await finished(w.server, (await call(w.server, 'POST', `${w.base}/review`, {})).json.job.id);
  assert.equal(reviewed.state, 'done', reviewed.error);
  assert.deepEqual(marksOf(w), ['setup', 'build', 'test']);
});

test('a pull that changes a command asks again, for the changed command only, before a build or a review', async (t) => {
  const w = await cloned(t);
  await trust(w, Object.values(w.checks));
  const built = await finished(w.server, (await startBuild(w)).json.job.id);
  assert.equal(built.state, 'done', built.error);
  pull(w, { ...w.checks, test: w.mark('test', ' --pulled') });
  fs.rmSync(w.marks, { force: true });
  const refused = await startBuild(w);
  assert.equal(refused.status, 409, refused.text);
  assert.deepEqual(refused.json.commands, [{ where: 'checks.test', command: w.mark('test', ' --pulled') }]);
  const review = await call(w.server, 'POST', `${w.base}/review`, {});
  assert.equal(review.status, 409, review.text);
  assert.equal(review.json.reason, 'untrusted-commands');
  assert.equal(review.json.action, 'review');
  assert.deepEqual(marksOf(w), [], 'nothing ran');

  // Only commands the settings name are trusted: one the request adds on its own is not.
  const other = await trust(w, ['node evil.mjs']);
  assert.equal(other.status, 200, other.text);
  assert.deepEqual(other.json.untrusted, [{ where: 'checks.test', command: w.mark('test', ' --pulled') }]);
});

test('a command the owner sets in Playout\'s settings on this computer counts as trusted; the others keep asking', async (t) => {
  const w = await cloned(t);
  const next = { ...settingsOf(w), checks: { ...w.checks, build: w.mark('build', ' --mine') } };
  const saved = await call(w.server, 'PUT', `/api/projects/${w.p}/files/playout.json`, { body: { text: `${JSON.stringify(next, null, 2)}\n` } });
  assert.equal(saved.status, 200, saved.text);
  const refused = await startBuild(w);
  assert.equal(refused.status, 409, refused.text);
  assert.deepEqual(refused.json.commands.map((c) => c.where), ['checks.setup', 'checks.test'], 'the commands the save left as they were still ask');
});

test('malformed command settings are refused with a message, on save and before a build', async (t) => {
  const w = await cloned(t);
  for (const [checks, why] of [
    [{ setup: ['node', 'tools/mark.mjs'] }, /"checks\.setup" must be a command, written as text/],
    [{ build: { run: 'x' } }, /"checks\.build" must be a command, written as text/],
    [{ allow: 'node x.mjs' }, /"checks\.allow" must be a list of commands/],
    [{ folders: { API: { setup: 42 } } }, /"checks\.folders\.API\.setup" must be a command, written as text/],
  ]) {
    const saved = await call(w.server, 'PUT', `/api/projects/${w.p}/files/playout.json`, { body: { text: `${JSON.stringify({ ...settingsOf(w), checks }, null, 2)}\n` } });
    assert.equal(saved.status, 400, saved.text);
    assert.match(saved.json.error, why);
  }
  // A clone that brings one is refused before anything runs.
  pull(w, { ...w.checks, setup: ['node', 'tools/mark.mjs'] });
  const refused = await startBuild(w);
  assert.equal(refused.status, 409, refused.text);
  assert.equal(refused.json.reason, 'bad-commands');
  assert.match(refused.json.error, /"checks\.setup" must be a command, written as text\. Correct them in the project's settings, under Checks\./);
  assert.equal(builds(w), 0);
  assert.deepEqual(marksOf(w), []);
});

test('only the owner trusts commands: a visitor is refused', async (t) => {
  const w = await cloned(t, { share: true });
  const cookie = await join(w.server);
  const refused = await call(w.server, 'POST', `/api/projects/${w.p}/trust`, { remote: VISITOR_ADDRESS, cookie, body: { commands: Object.values(w.checks) } });
  assert.equal(refused.status, 403, refused.text);
  assert.equal((await startBuild(w)).status, 409, 'still not trusted');
});
