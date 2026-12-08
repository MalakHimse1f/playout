// Builds of backlog items from the phone (PL-054), on throwaway repositories with a stand-in agent that runs through
// the real runner. No real project, paid agent or the demo on port 4747 is used.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { createBacklogBuildsPackage, refusalsFile, runsFile } from '../../src/server/backlog-builds.js';
import { claudeAdapter } from '../../src/server/runner/adapters/claude.js';
import { execute } from '../../src/server/runner/lib/execute.js';
import { addProject, projectId } from '../../src/server/store.js';
import { NO_SETUP, instructionsFor, treesHome } from '../../src/server/work-trees.js';
import { projectFiles, tempDir, trustProject, useHome, write } from '../server/helpers.js';
import { call, keyOf, listen, serve, VISITOR_ADDRESS } from './helpers.test.js';

const STAND_IN = fileURLToPath(new URL('./fakes/stand-in-builder.js', import.meta.url));
const standIn = (opts) => execute(claudeAdapter, opts, { command: { file: process.execPath, prefixArgs: [STAND_IN] } });
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const isAlive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const BUG = (id, title, done = true) => `# ${id}: ${title}\n\nBug\n\n## Current behavior\n\nIt is wrong.\n\n## Desired behavior\n\nIt is right.\n${done ? '\n## Definition of done\n\nA file names the item.\n' : ''}`;
const OPEN = '# D-01: Which way\n\nStatus: Open\n\n## Question\nWhich way?\n\n## Options\n- A: Left\n- B: Right\n\nRecommendation: A. Shorter.\n\n## Answer\n';
const row = (id, title, status) => `| [${id}](work/${id}/) | ${title} | Bug | ${status} |`;
const BACKLOG = [
  '# Backlog', '', '## How this works', '',
  '- Status is one of Queued, In progress, Needs decision, Done, Installed, Deployed.',
  '- Done, Installed and Deployed are finished.',
  '', '| ID | Title | Type | Status |', '| --- | --- | --- | --- |',
  row('SS-001', 'Tiny change', 'Queued'),
  row('SS-002', 'Open question', 'Needs decision'),
  row('SS-003', 'No definition of done', 'Queued'),
  row('SS-004', 'Slow change hang', 'Queued'),
  row('SS-005', 'Another change', 'Queued'),
  '',
].join('\n');

/** A throwaway repository registered as a project, with the server sharing so the phone has a key. */
async function setUp(t, { limit = 2, checks = {}, backlog = BACKLOG, files = {} } = {}) {
  useHome(t);
  const dir = tempDir(t);
  write(dir, {
    ...projectFiles({ checks: { test: 'node --test', allow: ['node work/check.mjs'], ...checks } }),
    'CLAUDE.md': 'Stand-in rule: name the item in a file.\n',
    'BACKLOG.md': backlog,
    ...files,
    'work/SS-001/item.md': BUG('SS-001', 'Tiny change'),
    'work/SS-002/item.md': BUG('SS-002', 'Open question'),
    'work/SS-002/decisions/D-01.md': OPEN,
    'work/SS-003/item.md': BUG('SS-003', 'No definition of done', false),
    'work/SS-004/item.md': BUG('SS-004', 'Slow change hang'),
    'work/SS-005/item.md': BUG('SS-005', 'Another change'),
  });
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'start');
  addProject(dir);
  trustProject(dir); // the owner trusted these commands on the Mac (PL-148)
  const { server, phone, builds, key } = await start(t, { limit });
  return { dir, server, p: projectId(dir), key, phone, builds };
}

/** A Playout server on the current home, as after a start or a restart, and the phone that talks to it. */
async function start(t, { limit = 2 } = {}) {
  const builds = createBacklogBuildsPackage({ limit });
  const server = await serve(t, { share: true, deps: { packages: [builds], runAgent: standIn } });
  t.after(() => builds.settled());
  const key = keyOf(server);
  const phone = (method, url, body, { withKey = key, device = 'Lane phone' } = {}) =>
    call(server, method, url, { remote: VISITOR_ADDRESS, body, headers: { 'x-playout-device': device, ...(withKey ? { 'x-playout-key': withKey } : {}) } });
  return { server, phone, builds, key };
}

const statusIn = (dir, id) => new RegExp(`\\| \\[${id}\\]\\(work/${id}/\\) \\| [^|]+ \\| Bug \\| ([^|]+) \\|`).exec(fs.readFileSync(path.join(dir, 'BACKLOG.md'), 'utf8'))[1].trim();

/**
 * Waits for `check` to hold, however long this machine takes to get there. The limit only stops a test that hangs:
 * no step here should come near it, even on a Mac running many other things.
 */
async function waitFor(check, what) {
  for (const end = Date.now() + HANG_MS; Date.now() < end; await wait(25)) {
    const found = await check();
    if (found) return found;
  }
  throw new Error(`never got there: ${typeof what === 'function' ? what() : what}`);
}
const HANG_MS = 120000;

const until = async (phone, id, check) => {
  let last;
  return waitFor(async () => check((last = (await phone('GET', `/api/builds/${id}`)).json)) && last, () => `build ${id}: ${JSON.stringify(last)}`);
};

/** The stand-in's pid and its child's, once it has written them. */
const pidsIn = async (file) => (await waitFor(() => fs.existsSync(file), `the stand-in to write ${file}`), fs.readFileSync(file, 'utf8').split(' ').map(Number));

/** Waits until both processes are gone: the stand-in, which the runner reaps, and its child, which the system reaps. */
const gone = (...pids) => waitFor(() => pids.every((pid) => !isAlive(pid)), `processes ${pids.join(' ')} to end`);

test('end to end: a ready item is built on its own branch by a stand-in that follows the rules, and reaches Done', async (t) => {
  const { dir, server, p, phone } = await setUp(t);
  const stream = listen(t, server, `?project=${p}`);
  await stream.opened;

  const started = await phone('POST', `/api/projects/${p}/backlog/SS-001/build`, { confirm: true });
  assert.equal(started.status, 200, started.text);
  assert.equal(started.json.state, 'running');
  assert.equal(started.json.status, 'In progress');
  assert.match(started.json.branch, /^playout\/ss-001-\d{14}$/);
  assert.deepEqual(started.json.requestedBy, { address: VISITOR_ADDRESS, name: 'Lane phone' });
  assert.ok(!JSON.stringify(started.json).includes(dir), 'no machine path goes to the phone');

  const done = await until(phone, started.json.id, (b) => b.state !== 'running');
  assert.equal(done.state, 'done', done.note);
  assert.equal(done.status, 'Done');
  assert.equal(statusIn(dir, 'SS-001'), 'Done');
  assert.match(done.note, /1 commit on playout\/ss-001-\d+ is kept\. Its checks passed: node --test\. It is ready to merge\./);
  assert.equal(done.ready, true);
  const [agent] = done.agents;
  assert.equal(agent.name, 'builder');
  assert.equal(agent.state, 'done');
  assert.equal(agent.lastActivity, 'Committed SS-001.txt');
  assert.ok(Date.parse(agent.at) >= Date.parse(done.started));

  // The change is on the branch only; the person's checkout stays on main with nothing merged.
  assert.equal(git(dir, 'show', `${done.branch}:SS-001.txt`), 'SS-001 built by the stand-in');
  assert.equal(git(dir, 'rev-parse', '--abbrev-ref', 'HEAD'), 'main');
  assert.equal(fs.existsSync(path.join(dir, 'SS-001.txt')), false);
  assert.equal(git(dir, 'log', '--format=%s', 'main'), 'start');

  // Followed live: In progress, the agent reading the repository's CLAUDE.md, then Done.
  const seen = await stream.until((events) => events.some((e) => e.event === 'backlog-build' && e.data.state === 'done') && events.filter((e) => e.event === 'backlog-build'));
  assert.ok(seen.some((e) => e.data.agents[0].lastActivity === 'Read the rules: Stand-in rule: name the item in a file.'), 'the agent ran with the repository\'s rules');
  assert.ok(seen.some((e) => e.data.state === 'running' && e.data.status === 'In progress'));
  // The project's own checks may be run, as in a feature build: its "checks" commands and checks.allow, and git.
  const allowed = seen.map((e) => e.data.agents[0].lastActivity).find((a) => a.startsWith('Allowed: '));
  for (const rule of ['Bash(git)', 'Bash(git *)', 'Bash(node --test)', 'Bash(node --test *)', 'Bash(node work/check.mjs)', 'Bash(node work/check.mjs *)']) assert.ok(allowed.includes(` ${rule}`), rule);

  const listed = await phone('GET', '/api/builds');
  assert.deepEqual(listed.json.builds.map((b) => [b.item, b.state]), [['SS-001', 'done']]);
});

test('each refusal: nothing starts, and the record says when, why and which device asked', async (t) => {
  const { dir, p, phone, server } = await setUp(t);
  const before = fs.readFileSync(path.join(dir, 'BACKLOG.md'), 'utf8');
  const cases = [
    ['no key', () => phone('POST', `/api/projects/${p}/backlog/SS-001/build`, { confirm: true }, { withKey: null }), 401, 'no-key'],
    ['wrong key', () => phone('POST', `/api/projects/${p}/backlog/SS-001/build`, { confirm: true }, { withKey: 'not-the-key' }), 401, 'no-key'],
    ['no confirmation', () => phone('POST', `/api/projects/${p}/backlog/SS-001/build`, {}), 400, 'no-confirmation'],
    ['confirmation not explicit', () => phone('POST', `/api/projects/${p}/backlog/SS-001/build`, { confirm: 'yes' }), 400, 'no-confirmation'],
    ['unregistered project', () => phone('POST', '/api/projects/elsewhere-12345678/backlog/SS-001/build', { confirm: true }), 404, 'unregistered'],
    ['unregistered folder', () => phone('POST', `/api/projects/${p}/backlog/SS-001/build`, { confirm: true, repo: 'other' }), 404, 'unregistered'],
    ['path outside', () => phone('POST', `/api/projects/${p}/backlog/SS-001/build`, { confirm: true, path: path.dirname(dir) }), 400, 'unexpected-field'],
    ['relative path', () => phone('POST', `/api/projects/${p}/backlog/SS-001/build`, { confirm: true, cwd: '../x' }), 400, 'unexpected-field'],
    ['work tree named', () => phone('POST', `/api/projects/${p}/backlog/SS-001/build`, { confirm: true, worktree: '/tmp' }), 400, 'unexpected-field'],
    ['path inside options', () => phone('POST', `/api/projects/${p}/backlog/SS-001/build`, { confirm: true, options: { cwd: '/' } }), 400, 'unexpected-field'],
    ['repo not a label', () => phone('POST', `/api/projects/${p}/backlog/SS-001/build`, { confirm: true, repo: path.dirname(dir) }), 404, 'unregistered'],
    ['stop with an option', () => phone('POST', '/api/builds/x/stop', { confirm: true, force: true }), 400, 'unexpected-field'],
    ['open decision', () => phone('POST', `/api/projects/${p}/backlog/SS-002/build`, { confirm: true }), 409, 'not-ready'],
    ['no definition of done', () => phone('POST', `/api/projects/${p}/backlog/SS-003/build`, { confirm: true }), 409, 'not-ready'],
    ['not in the backlog', () => phone('POST', `/api/projects/${p}/backlog/SS-099/build`, { confirm: true }), 404, 'not-ready'],
    ['follow without key', () => phone('GET', '/api/builds', undefined, { withKey: null }), 401, 'no-key'],
    ['stop without key', () => phone('POST', '/api/builds/x/stop', { confirm: true }, { withKey: null }), 401, 'no-key'],
    ['owner at the Mac without key', () => call(server, 'POST', `/api/projects/${p}/backlog/SS-001/build`, { body: { confirm: true } }), 401, 'no-key'],
  ];
  for (const [name, send, status, reason] of cases) {
    const reply = await send();
    assert.equal(reply.status, status, `${name}: ${reply.text}`);
    assert.equal(reply.json.reason, reason, name);
    assert.ok(reply.json.error && !reply.json.error.includes('\u2014'), name);
  }
  assert.match((await phone('POST', `/api/projects/${p}/backlog/SS-003/build`, { confirm: true })).json.error, /Missing: ## Definition of done/);

  // Nothing started: no build, no branch, no status changed.
  assert.deepEqual((await phone('GET', '/api/builds')).json.builds, []);
  assert.equal(git(dir, 'branch', '--list', 'playout/*'), '');
  assert.equal(fs.readFileSync(path.join(dir, 'BACKLOG.md'), 'utf8'), before);

  const lines = fs.readFileSync(refusalsFile(), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(lines.map((l) => l.reason), [...cases.map((c) => c[3]), 'not-ready']);
  for (const line of lines) {
    assert.ok(Date.parse(line.at) > 0);
    assert.ok(line.message);
    assert.equal(typeof line.device.address, 'string');
  }
  assert.deepEqual(lines[0].device, { address: VISITOR_ADDRESS, name: 'Lane phone' });
  assert.equal(lines[0].item, 'SS-001');
  assert.match(lines.at(-2).device.address, /127\.0\.0\.1$/);
  assert.ok(!fs.readFileSync(refusalsFile(), 'utf8').includes(keyOf(server)), 'the key is never written');
  const shown = await phone('GET', '/api/builds/refused');
  assert.equal(shown.json.refused.length, lines.length);
});

test('one at a time, then a confirmed Stop leaves no agent process and puts the item back with a note', async (t) => {
  const { dir, p, phone } = await setUp(t, { limit: 1 });
  const pids = path.join(tempDir(t), 'pids.txt');
  process.env.STAND_IN_PIDS = pids;
  t.after(() => delete process.env.STAND_IN_PIDS);

  const started = await phone('POST', `/api/projects/${p}/backlog/SS-004/build`, { confirm: true });
  assert.equal(started.status, 200, started.text);
  const [agentPid, childPid] = await pidsIn(pids);
  assert.ok(isAlive(agentPid) && isAlive(childPid));
  assert.equal(statusIn(dir, 'SS-004'), 'In progress');

  const again = await phone('POST', `/api/projects/${p}/backlog/SS-004/build`, { confirm: true });
  assert.equal(again.status, 409);
  assert.equal(again.json.reason, 'busy');
  const other = await phone('POST', `/api/projects/${p}/backlog/SS-005/build`, { confirm: true });
  assert.equal(other.status, 429);
  assert.equal(other.json.reason, 'limit');
  assert.equal(statusIn(dir, 'SS-005'), 'Queued');
  // The stand-in says it is waiting just after it writes its pids: the build shows that once the line reaches it.
  const still = await until(phone, started.json.id, (b) => b.state !== 'running' || b.agents[0].lastActivity === 'Waiting');
  assert.equal(still.state, 'running', 'the running build continues');
  assert.equal(still.agents[0].lastActivity, 'Waiting');

  const unconfirmed = await phone('POST', `/api/builds/${started.json.id}/stop`, {});
  assert.equal(unconfirmed.status, 400);
  assert.equal(unconfirmed.json.reason, 'no-confirmation');
  assert.ok(isAlive(agentPid), 'an unconfirmed Stop stops nothing');

  const stopped = await phone('POST', `/api/builds/${started.json.id}/stop`, { confirm: true }, { device: 'Lane iPad' });
  assert.equal(stopped.status, 200, stopped.text);
  assert.equal(stopped.json.state, 'stopped');
  assert.equal(stopped.json.agents[0].state, 'stopped');
  assert.equal(stopped.json.status, 'Queued');
  assert.match(stopped.json.note, /^Stopped from Lane iPad at .+\. 1 commit on playout\/ss-004-\d+ is kept, and changes not committed stay in the work tree on the Mac\.$/);
  await gone(agentPid, childPid); // no agent process is left running
  assert.equal(statusIn(dir, 'SS-004'), 'Queued');
  assert.equal(git(dir, 'show', `${stopped.json.branch}:SS-004.txt`), 'SS-004 built by the stand-in', 'what was committed is kept');

  const late = await phone('POST', `/api/builds/${started.json.id}/stop`, { confirm: true });
  assert.equal(late.json.reason, 'not-running');
  // With the slot free, the other item may start.
  const next = await phone('POST', `/api/projects/${p}/backlog/SS-005/build`, { confirm: true });
  assert.equal(next.status, 200, next.text);
  assert.equal((await until(phone, next.json.id, (b) => b.state !== 'running')).state, 'done');
});

test('closing the server stops a running build and leaves no agent process', async (t) => {
  const { dir, p, phone, server } = await setUp(t);
  const pids = path.join(tempDir(t), 'pids.txt');
  process.env.STAND_IN_PIDS = pids;
  t.after(() => delete process.env.STAND_IN_PIDS);
  await phone('POST', `/api/projects/${p}/backlog/SS-004/build`, { confirm: true });
  const [agentPid, childPid] = await pidsIn(pids);
  await server.close();
  await gone(agentPid, childPid);
  assert.equal(statusIn(dir, 'SS-004'), 'Queued', 'the item is back to waiting before the server is gone');
});

test('after a restart the builds and their notes are still there, and one cut off by a crash is closed', async (t) => {
  const { dir, p, phone, server } = await setUp(t);
  const pids = path.join(tempDir(t), 'pids.txt');
  process.env.STAND_IN_PIDS = pids;
  t.after(() => delete process.env.STAND_IN_PIDS);

  const first = await phone('POST', `/api/projects/${p}/backlog/SS-001/build`, { confirm: true });
  const done = await until(phone, first.json.id, (b) => b.state !== 'running');
  assert.equal(done.state, 'done');
  const cut = await phone('POST', `/api/projects/${p}/backlog/SS-004/build`, { confirm: true });
  await pidsIn(pids);
  // What a crash leaves on disk: the build still marked running and its item In progress, with no one to close them.
  const crashed = fs.readFileSync(runsFile(), 'utf8');
  assert.equal(JSON.parse(crashed)[cut.json.id].state, 'running');
  await server.close();
  fs.writeFileSync(runsFile(), crashed);
  fs.writeFileSync(path.join(dir, 'BACKLOG.md'), fs.readFileSync(path.join(dir, 'BACKLOG.md'), 'utf8').replace(row('SS-004', 'Slow change hang', 'Queued'), row('SS-004', 'Slow change hang', 'In progress')));
  assert.equal(statusIn(dir, 'SS-004'), 'In progress');

  const again = await start(t);
  const { builds } = (await again.phone('GET', '/api/builds')).json;
  const kept = builds.find((b) => b.id === done.id);
  assert.deepEqual(kept, done, 'a finished build and its note are shown after the restart as they were');
  const closed = builds.find((b) => b.id === cut.json.id);
  assert.equal(closed.state, 'stopped');
  assert.equal(closed.status, 'Queued');
  assert.equal(closed.agents[0].state, 'stopped');
  assert.match(closed.note, /^Playout stopped while this build ran; it was found at .+\. 1 commit on playout\/ss-004-[\d-]+ is kept, and changes not committed stay in the work tree on the Mac\.$/);
  assert.equal(statusIn(dir, 'SS-004'), 'Queued', 'the item is back to waiting');
  assert.ok(!JSON.stringify(builds).includes(dir), 'no machine path goes to the phone');

  // A build stopped from the phone keeps its note across a restart too, and the item may be built again.
  fs.rmSync(pids);
  const next = await again.phone('POST', `/api/projects/${p}/backlog/SS-004/build`, { confirm: true });
  assert.equal(next.status, 200, next.text);
  assert.notEqual(next.json.id, cut.json.id);
  await pidsIn(pids);
  const stopped = await again.phone('POST', `/api/builds/${next.json.id}/stop`, { confirm: true });
  assert.equal(stopped.json.state, 'stopped');
  await again.server.close();
  const third = await start(t);
  const shown = await third.phone('GET', `/api/builds/${next.json.id}`);
  assert.equal(shown.json.state, 'stopped');
  assert.equal(shown.json.note, stopped.json.note);
  assert.match(shown.json.note, /^Stopped from Lane phone at /);
});

test('PL-092: the folder\'s setup command prepares the new work tree before the agent starts, and the note says so', async (t) => {
  const setup = "node -e \"require('fs').writeFileSync('.setup-ran', process.env.PLAYOUT_OWNER_DIR)\"";
  const { dir, p, phone } = await setUp(t, { checks: { setup } });
  const started = await phone('POST', `/api/projects/${p}/backlog/SS-001/build`, { confirm: true });
  assert.equal(started.status, 200, started.text);
  const done = await until(phone, started.json.id, (b) => b.state !== 'running');
  assert.equal(done.state, 'done', done.note);
  assert.match(done.note, /^Playout set up the work tree for .+: ran node -e .+ in [\d.]+ s\. The agent finished/);
  const tree = path.join(treesHome(), p, fs.readdirSync(path.join(treesHome(), p)).find((n) => n.startsWith('SS-001-')));
  assert.equal(fs.realpathSync(fs.readFileSync(path.join(tree, '.setup-ran'), 'utf8')), fs.realpathSync(dir), 'PLAYOUT_OWNER_DIR is the owner\'s folder');

  // A setup that fails ends the run before any agent starts, and says why.
  const file = path.join(dir, '.playout', 'playout.json');
  const settings = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, `${JSON.stringify({ ...settings, checks: { ...settings.checks, setup: 'node missing-setup.mjs' } }, null, 2)}\n`);
  trustProject(dir); // a command changed outside Playout runs once the owner trusts it (PL-148)
  const next = await phone('POST', `/api/projects/${p}/backlog/SS-005/build`, { confirm: true });
  assert.equal(next.status, 200, next.text);
  const failed = await until(phone, next.json.id, (b) => b.state !== 'running');
  assert.equal(failed.state, 'failed');
  assert.match(failed.note, /^The work tree's setup for .+ failed \(exit 1\): node missing-setup\.mjs.*\. No agent started\./);
  assert.doesNotMatch(failed.note, /The agent did not finish/);
  assert.equal(failed.agents[0].state, 'not started');
  assert.equal(statusIn(dir, 'SS-005'), 'Queued');
});

test('PL-092: a phone build with no setup command says ignored files are not in the work tree', async (t) => {
  const { p, phone } = await setUp(t);
  const started = await phone('POST', `/api/projects/${p}/backlog/SS-001/build`, { confirm: true });
  assert.equal(started.status, 200, started.text);
  const done = await until(phone, started.json.id, (b) => b.state !== 'running');
  assert.equal(done.state, 'done', done.note);
  assert.match(done.note, /^The agent finished/);
  assert.ok(done.note.endsWith(` ${NO_SETUP}.`), done.note);
});

test('PL-148: a phone build of a project whose commands are not trusted on the Mac starts nothing and says why', async (t) => {
  const setup = "node -e \"require('fs').writeFileSync('.setup-ran', '')\"";
  const { dir, p, phone } = await setUp(t, { checks: { setup } });
  fs.rmSync(path.join(process.env.PLAYOUT_HOME, 'trusted-commands.json'), { force: true }); // as a fresh clone has it
  const refused = await phone('POST', `/api/projects/${p}/backlog/SS-001/build`, { confirm: true });
  assert.equal(refused.status, 409, refused.text);
  assert.equal(refused.json.reason, 'untrusted-commands');
  assert.match(refused.json.error, /^SS-001 was not started: this project's commands are not trusted on the Mac yet\. Start a build in Playout on the Mac to see them and trust them\.$/);
  assert.equal(statusIn(dir, 'SS-001'), 'Queued');
  assert.equal(fs.existsSync(treesHome()) && fs.readdirSync(treesHome()).length > 0, false, 'no work tree was made');
});

test('PL-096: a phone build whose checks pass is ready to merge: instructions for the owner, then a confirmed merge of only what it built', async (t) => {
  const { dir, p, phone, server } = await setUp(t);
  const owner = (method, url, body) => call(server, method, url, { body }); // at the Mac, with no key
  const started = await phone('POST', `/api/projects/${p}/backlog/SS-001/build`, { confirm: true });
  const done = await until(phone, started.json.id, (b) => b.state !== 'running');
  assert.equal(done.ready, true, done.note);

  const info = (await owner('GET', `/api/builds/${done.id}/merge`)).json;
  assert.equal(info.ready, true, info.why);
  assert.equal(info.workTree.branch, done.branch);
  assert.equal(info.workTree.parts[0].target, 'main');
  assert.match(info.workTree.instructions, /built from the phone and has no review\. Its checks passed: node --test\. Nothing is merged yet\./);
  assert.match(info.workTree.instructions, /Merge into: main/);

  // Anyone with the share key sees that it is ready and where it goes, but no path and no instructions, and cannot merge.
  const seen = await phone('GET', `/api/builds/${done.id}/merge`);
  assert.equal(seen.json.ready, true);
  assert.deepEqual(seen.json.workTree, { branch: done.branch, parts: [{ label: path.basename(dir), target: 'main' }], unreviewed: [], merge: 'Merge it from Playout on the Mac.' });
  assert.ok(!seen.text.includes(path.basename(process.env.PLAYOUT_HOME)) && !seen.text.includes('builds/trees'), seen.text);
  const visitor = await phone('POST', `/api/builds/${done.id}/merge`, { confirm: true });
  assert.equal(visitor.status, 403, visitor.text);
  assert.equal(visitor.json.reason, 'not-owner');
  assert.equal(visitor.json.error, 'Only the person running Playout can merge.');
  assert.equal(git(dir, 'log', '--format=%s', 'main'), 'start');

  assert.equal((await owner('POST', `/api/builds/${done.id}/merge`, {})).json.reason, 'no-confirmation');
  // An edit after the build and its checks is named, and merges only once confirmed as shown (PL-094).
  const tree = path.join(treesHome(), p, fs.readdirSync(path.join(treesHome(), p))[0]);
  fs.writeFileSync(path.join(tree, 'later.txt'), 'edited after the build\n');
  const refused = await owner('POST', `/api/builds/${done.id}/merge`, { confirm: true });
  assert.equal(refused.status, 409, refused.text);
  assert.equal(refused.json.reason, 'not-merged');
  assert.match(refused.json.error, /Changed since the review: later\.txt\. Nothing was merged\./);
  assert.equal(git(dir, 'log', '--format=%s', 'main'), 'start');
  assert.deepEqual((await phone('GET', `/api/builds/${done.id}/merge`)).json.workTree.unreviewed, [{ label: path.basename(dir), files: ['later.txt'] }]);
  const shown = (await owner('GET', `/api/builds/${done.id}/merge`)).json.workTree;

  const merged = await owner('POST', `/api/builds/${done.id}/merge`, { confirm: true, seen: shown.seen });
  assert.equal(merged.status, 200, merged.text);
  assert.equal(merged.json.merged[0].target, 'main');
  assert.equal(git(dir, 'show', 'main:SS-001.txt'), 'SS-001 built by the stand-in');
  assert.equal(git(dir, 'show', 'main:later.txt'), 'edited after the build');
  assert.equal(fs.existsSync(tree), false, 'the work tree is removed');
  assert.equal(git(dir, 'branch', '--list', done.branch), '', 'and its branch');
  const after = (await phone('GET', `/api/builds/${done.id}`)).json;
  assert.equal(after.ready, false);
  assert.match(after.note, /Merged into main at [0-9a-f]{7} from 127\.0\.0\.1\.$/);
  assert.equal((await owner('POST', `/api/builds/${done.id}/merge`, { confirm: true })).json.reason, 'not-ready');
});

test('PL-096: the instructions name the checks of the build\'s own folder, not only the first folder\'s', async (t) => {
  const first = tempDir(t);
  const second = tempDir(t);
  const project = { dir: first, folders: [{ label: 'app', dir: first }, { label: 'api', dir: second }], settings: { checks: { build: 'make app', test: 'npm test', folders: { api: { build: 'go build ./...', test: 'go test ./...' } } } } };
  const space = { branch: 'playout/ss-001-20261205000000', parts: [{ labels: ['api'], top: second, tree: '/trees/x', base: 'abcdef0123', from: 'main' }] };
  const text = instructionsFor(project, space, 'SS-001: Tiny change');
  assert.match(text, /run the checks: go build \.\/\.\.\., go test \.\/\.\.\./);
  assert.ok(!text.includes('npm test') && !text.includes('make app'), text);
});

test('PL-096: a phone build whose checks fail is not offered for merge', async (t) => {
  const { dir, p, phone, server } = await setUp(t, { checks: { test: 'node -e "process.exit(3)"' } });
  const started = await phone('POST', `/api/projects/${p}/backlog/SS-001/build`, { confirm: true });
  const done = await until(phone, started.json.id, (b) => b.state !== 'running');
  assert.equal(done.state, 'done');
  assert.equal(done.ready, false);
  assert.match(done.note, /Its test check failed: node -e "process\.exit\(3\)"\. It is not offered for merge\./);
  const info = (await phone('GET', `/api/builds/${done.id}/merge`)).json;
  assert.equal(info.ready, false);
  const refused = await call(server, 'POST', `/api/builds/${done.id}/merge`, { body: { confirm: true } });
  assert.equal(refused.status, 409);
  assert.equal(refused.json.reason, 'not-ready');
  assert.equal(git(dir, 'log', '--format=%s', 'main'), 'start');
});

test('Agent activity lists a build from the phone, live, with its item and the project page (PL-216)', async (t) => {
  const { dir, server, p, phone } = await setUp(t);
  const home = listen(t, server);
  await home.opened;
  const started = await phone('POST', `/api/projects/${p}/backlog/SS-001/build`, { confirm: true });
  assert.equal(started.status, 200, started.text);
  const id = `backlog-build-${started.json.id}`;
  await until(phone, started.json.id, (b) => b.state !== 'running');
  const row = (await call(server, 'GET', '/api/activity')).json.jobs.find((j) => j.id === id);
  assert.ok(row, 'the build is in the list');
  assert.deepEqual({ label: row.label, kind: row.kind, state: row.state, project: row.project, open: row.open }, { label: 'Building SS-001: Tiny change', kind: 'backlog-build', state: 'done', project: p, open: `/p/${p}` });
  const told = (state) => home.until((events) => events.find((e) => e.event === 'activity' && e.data.job?.id === id && e.data.job.state === state), `the build ${state}`);
  assert.equal((await told('running')).data.job.label, 'Building SS-001: Tiny change', 'it was told while it ran');
  await told('done');
  const late = listen(t, server);
  const first = await late.until((events) => events.find((e) => e.event === 'activity'), 'the list');
  assert.ok(first.data.jobs.some((j) => j.id === id), 'a page that opens later is told of it');
  assert.ok(!JSON.stringify(first.data).includes(dir), 'no machine path');
});

test('PL-229: the owner stops a build from the phone in Agent activity, at the Mac, without the key', async (t) => {
  const { server, p, phone } = await setUp(t, { limit: 1 });
  const pids = path.join(tempDir(t), 'pids.txt');
  process.env.STAND_IN_PIDS = pids;
  t.after(() => delete process.env.STAND_IN_PIDS);
  const build = await phone('POST', `/api/projects/${p}/backlog/SS-004/build`, { confirm: true });
  assert.equal(build.status, 200, build.text);
  const [agentPid, childPid] = await pidsIn(pids);
  await until(phone, build.json.id, (b) => b.state !== 'running' || b.agents[0].lastActivity === 'Waiting');
  const id = `backlog-build-${build.json.id}`;
  const listed = (await call(server, 'GET', '/api/activity')).json.jobs.find((j) => j.id === id);
  assert.equal(listed.stoppable, true, 'the owner is offered Stop');
  const stopped = await call(server, 'POST', `/api/builds/${build.json.id}/stop`, { body: { confirm: true } });
  assert.equal(stopped.status, 200, stopped.text);
  assert.equal(stopped.json.state, 'stopped');
  await gone(agentPid, childPid);
  const row = (await call(server, 'GET', '/api/activity')).json.jobs.find((j) => j.id === id);
  assert.equal(row.state, 'stopped', 'the row shows it stopped');
  const unkeyed = await phone('POST', `/api/builds/${build.json.id}/stop`, { confirm: true }, { withKey: null });
  assert.equal(unkeyed.status, 401, 'anyone else still needs the key');
});

// ---------- PL-154: phone builds seen, merged and discarded from the desktop Backlog ----------

test('PL-154: a phone build whose checks fail goes back to waiting, not Done, and the owner discards it at the Mac', async (t) => {
  const { dir, p, phone, server } = await setUp(t, { checks: { test: 'node -e "process.exit(3)"' } });
  const owner = (method, url, body) => call(server, method, url, { body });
  const started = await phone('POST', `/api/projects/${p}/backlog/SS-001/build`, { confirm: true });
  const done = await until(phone, started.json.id, (b) => b.state !== 'running');
  assert.equal(done.ready, false);
  assert.equal(statusIn(dir, 'SS-001'), 'Queued', 'failing checks keep the item out of Done');
  assert.equal(done.status, 'Queued');
  assert.match(done.note, /It is not offered for merge\. It goes back to Queued\./);

  // The owner lists it at the Mac without the key, sees why it is not ready, and discards it.
  const listed = await owner('GET', '/api/builds');
  assert.equal(listed.status, 200, listed.text);
  assert.deepEqual(listed.json.builds.map((b) => [b.id, b.ready]), [[done.id, false]]);
  assert.equal((await phone('GET', '/api/builds', undefined, { withKey: null })).status, 401, 'anyone else still needs the key');
  const info = (await owner('GET', `/api/builds/${done.id}/merge`)).json;
  assert.equal(info.ready, false);
  assert.match(info.why, /Its test check failed/);
  assert.equal(info.needsPerson, null);
  const tree = path.join(treesHome(), p, fs.readdirSync(path.join(treesHome(), p))[0]);
  assert.equal((await phone('GET', `/api/builds/${done.id}/discard`)).json.reason, 'not-owner');
  const visitor = await phone('POST', `/api/builds/${done.id}/discard`, { confirm: true });
  assert.equal(visitor.status, 403, visitor.text);
  assert.ok(fs.existsSync(tree), 'a visitor discards nothing');
  const what = (await owner('GET', `/api/builds/${done.id}/discard`)).json.discard;
  assert.equal(what.why, null, JSON.stringify(what));
  assert.equal(what.parts[0].commits, 1);
  assert.equal((await owner('POST', `/api/builds/${done.id}/discard`, {})).json.reason, 'no-confirmation');
  const gone = await owner('POST', `/api/builds/${done.id}/discard`, { confirm: true });
  assert.equal(gone.status, 200, gone.text);
  assert.equal(fs.existsSync(tree), false, 'the work tree is removed');
  assert.equal(git(dir, 'branch', '--list', done.branch), '', 'and its branch');
  assert.ok(gone.json.build.discarded);
  assert.match(gone.json.build.note, /Discarded at the Mac/);
  assert.equal((await owner('GET', `/api/builds/${done.id}/merge`)).json.why, 'it was discarded');
  assert.equal(git(dir, 'log', '--format=%s', 'main'), 'start');
});

test('PL-154: a build with no build or test command says so before Merge, on the phone and at the Mac', async (t) => {
  const { p, phone, server } = await setUp(t, { checks: { test: '' } });
  const started = await phone('POST', `/api/projects/${p}/backlog/SS-001/build`, { confirm: true });
  const done = await until(phone, started.json.id, (b) => b.state !== 'running');
  assert.equal(done.ready, true, done.note);
  assert.equal(done.unchecked, true);
  assert.match(done.note, /No checks ran: .+ names no build or test command, so only the agent's commits were checked\./);
  const info = (await call(server, 'GET', `/api/builds/${done.id}/merge`)).json;
  assert.equal(info.ready, true);
  assert.equal(info.unchecked, true);
  assert.match(info.checked, /^No checks ran/);
  assert.match(info.workTree.instructions, /No checks ran/);
});

test('PL-154: a build from before PL-096, with no work tree record, is listed as needing a person', async (t) => {
  useHome(t);
  const dir = tempDir(t);
  write(dir, { ...projectFiles(), 'BACKLOG.md': BACKLOG, 'work/SS-001/item.md': BUG('SS-001', 'Tiny change') });
  addProject(dir);
  const p = projectId(dir);
  const old = {
    id: '20261201000000-1', scope: `${p}/x/SS-001`, project: p, projectDir: dir, repo: path.basename(dir), item: 'SS-001', title: 'Tiny change',
    state: 'done', branch: 'playout/ss-001-20261201000000', base: 'abc', tree: path.join(dir, 'gone'), started: '2026-12-01T00:00:00.000Z',
    ended: '2026-12-01T00:10:00.000Z', status: 'Done', note: 'The agent finished.', device: { address: null, name: 'Lane phone' }, agents: [],
  };
  write(path.dirname(runsFile()), { 'runs.json': JSON.stringify({ [old.id]: old }) });
  const { server } = await start(t);
  const listed = (await call(server, 'GET', '/api/builds')).json.builds;
  assert.deepEqual(listed.map((b) => b.id), [old.id], 'it is listed, not silently missing');
  const info = (await call(server, 'GET', `/api/builds/${old.id}/merge`)).json;
  assert.equal(info.ready, false);
  assert.equal(info.needsPerson, 'It has no work tree record, as it was built before Playout offered merge back, so Playout cannot merge or discard it. Its branch playout/ss-001-20261201000000 needs a person.');
});

// ---------- PL-418: Playout's own status edits in BACKLOG.md do not refuse a branch that edits it too ----------

test('PL-418: a branch that also edits BACKLOG.md merges back over the statuses the builds set, and they are kept', async (t) => {
  const backlog = BACKLOG.replace(`${row('SS-005', 'Another change', 'Queued')}\n`, `${row('SS-005', 'Another change', 'Queued')}\n${row('SS-006', 'It files an item', 'Queued')}\n`);
  const { dir, p, phone, server } = await setUp(t, { backlog, files: { 'work/SS-006/item.md': BUG('SS-006', 'It files an item') } });
  const owner = (method, url, body) => call(server, method, url, { body });
  // Two builds moved their items' statuses in the owner's BACKLOG.md; only the second one's branch edits it.
  const first = await until(phone, (await phone('POST', `/api/projects/${p}/backlog/SS-001/build`, { confirm: true })).json.id, (b) => b.state !== 'running');
  const done = await until(phone, (await phone('POST', `/api/projects/${p}/backlog/SS-006/build`, { confirm: true })).json.id, (b) => b.state !== 'running');
  assert.equal(first.status, 'Done', first.note);
  assert.equal(done.ready, true, done.note);
  assert.match(git(dir, 'show', `${done.branch}:BACKLOG.md`), /\| \[SS-009\]\(work\/SS-009\/\) \| Filed by the stand-in \|/);
  assert.equal(git(dir, 'status', '--porcelain', '--', 'BACKLOG.md'), 'M BACKLOG.md');
  const committed = git(dir, 'show', 'main:BACKLOG.md');

  // The owner's own uncommitted change to the file still refuses the merge, and leaves every byte as it was.
  const ownEdit = fs.readFileSync(path.join(dir, 'BACKLOG.md'), 'utf8');
  fs.writeFileSync(path.join(dir, 'BACKLOG.md'), ownEdit.replace('# Backlog', '# The owner\'s backlog'));
  const refused = await owner('POST', `/api/builds/${done.id}/merge`, { confirm: true });
  assert.equal(refused.status, 409, refused.text);
  assert.match(refused.json.error, /main could not be moved in .+: .*BACKLOG\.md.*Nothing of yours was changed\./);
  assert.equal(fs.readFileSync(path.join(dir, 'BACKLOG.md'), 'utf8'), ownEdit.replace('# Backlog', '# The owner\'s backlog'));
  assert.equal(git(dir, 'log', '--format=%s', 'main'), 'start');
  fs.writeFileSync(path.join(dir, 'BACKLOG.md'), ownEdit);

  // With only Playout's statuses there, the merge goes ahead and both statuses are kept on the merged file.
  const merged = await owner('POST', `/api/builds/${done.id}/merge`, { confirm: true });
  assert.equal(merged.status, 200, merged.text);
  assert.equal(git(dir, 'show', 'main:SS-006.txt'), 'SS-006 built by the stand-in');
  assert.match(git(dir, 'show', 'main:BACKLOG.md'), /\| \[SS-009\]\(work\/SS-009\/\) \| Filed by the stand-in \|/);
  assert.equal(statusIn(dir, 'SS-006'), 'Done');
  assert.equal(statusIn(dir, 'SS-001'), 'Done');
  assert.match(fs.readFileSync(path.join(dir, 'BACKLOG.md'), 'utf8'), /Filed by the stand-in/);
  // Nothing but the two status cells differs from what was merged: the statuses stay the owner's to commit.
  const lf = (text) => text.replace(/\r\n/g, '\n').trimEnd();
  const expected = git(dir, 'show', 'main:BACKLOG.md')
    .replace(row('SS-001', 'Tiny change', 'Queued'), row('SS-001', 'Tiny change', 'Done'))
    .replace(row('SS-006', 'It files an item', 'Queued'), row('SS-006', 'It files an item', 'Done'));
  assert.equal(lf(fs.readFileSync(path.join(dir, 'BACKLOG.md'), 'utf8')), lf(expected));
  assert.notEqual(git(dir, 'show', 'main:BACKLOG.md'), committed);
  assert.equal(git(dir, 'status', '--porcelain', '--', 'BACKLOG.md'), 'M BACKLOG.md');
  assert.match((await phone('GET', `/api/builds/${done.id}`)).json.note, /Merged into main at [0-9a-f]{7} from 127\.0\.0\.1\.$/);
});

/** Two phone builds, SS-001's and SS-006's, ended; only SS-006's branch edits BACKLOG.md (its title says how). */
async function twoBuilt(t, title, { backlog = (text) => text, files = {} } = {}) {
  const edited = backlog(BACKLOG.replace(`${row('SS-005', 'Another change', 'Queued')}\n`, `${row('SS-005', 'Another change', 'Queued')}\n${row('SS-006', title, 'Queued')}\n`));
  const set = await setUp(t, { backlog: edited, files: { 'work/SS-006/item.md': BUG('SS-006', title), ...files } });
  const { p, phone } = set;
  await until(phone, (await phone('POST', `/api/projects/${p}/backlog/SS-001/build`, { confirm: true })).json.id, (b) => b.state !== 'running');
  const done = await until(phone, (await phone('POST', `/api/projects/${p}/backlog/SS-006/build`, { confirm: true })).json.id, (b) => b.state !== 'running');
  assert.equal(done.ready, true, done.note);
  return { ...set, done, owner: (method, url, body) => call(set.server, method, url, { body }) };
}

test('PL-418: a merge that git refuses for another file of the owner\'s after the statuses were set aside puts them back', async (t) => {
  const { dir, done, owner } = await twoBuilt(t, 'It files an item');
  const before = fs.readFileSync(path.join(dir, 'BACKLOG.md'));
  fs.writeFileSync(path.join(dir, 'SS-006.txt'), 'the owner\'s own file\n'); // in the way of the file the branch adds
  const refused = await owner('POST', `/api/builds/${done.id}/merge`, { confirm: true });
  assert.equal(refused.status, 409, refused.text);
  assert.match(refused.json.error, /SS-006\.txt.*Nothing of yours was changed\./);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'BACKLOG.md')), before);
  assert.equal(fs.readFileSync(path.join(dir, 'SS-006.txt'), 'utf8'), 'the owner\'s own file\n');
  assert.equal(git(dir, 'log', '--format=%s', 'main'), 'start');
});

test('PL-418: the statuses put back keep the byte order mark and CRLF line endings of a BACKLOG.md git does not convert', async (t) => {
  const { dir, done, owner } = await twoBuilt(t, 'It files an item', { backlog: (text) => `﻿${text.replace(/\n/g, '\r\n')}`, files: { '.gitattributes': 'BACKLOG.md -text\n' } });
  const merged = await owner('POST', `/api/builds/${done.id}/merge`, { confirm: true });
  assert.equal(merged.status, 200, merged.text);
  const blob = execFileSync('git', ['cat-file', 'blob', 'main:BACKLOG.md'], { cwd: dir }).toString('utf8');
  assert.ok(blob.startsWith('﻿') && blob.includes(`${row('SS-006', 'It files an item', 'Queued')}\r\n`), blob);
  const expected = blob.replace(row('SS-001', 'Tiny change', 'Queued'), row('SS-001', 'Tiny change', 'Done')).replace(row('SS-006', 'It files an item', 'Queued'), row('SS-006', 'It files an item', 'Done'));
  assert.equal(fs.readFileSync(path.join(dir, 'BACKLOG.md'), 'utf8'), expected);
});

test('PL-418: when the merged branch sets the status of an item a build moved, the branch\'s status stands', async (t) => {
  const { dir, done, owner } = await twoBuilt(t, 'It files an item and sets a status');
  assert.match(git(dir, 'show', `${done.branch}:BACKLOG.md`), /\| \[SS-001\]\(work\/SS-001\/\) \| Tiny change \| Bug \| Installed \|/);
  const merged = await owner('POST', `/api/builds/${done.id}/merge`, { confirm: true });
  assert.equal(merged.status, 200, merged.text);
  assert.equal(statusIn(dir, 'SS-001'), 'Installed');
  assert.equal(statusIn(dir, 'SS-006'), 'Done');
});
