// Builds of backlog items from the phone (PL-054), on throwaway repositories with a stand-in agent that runs through
// the real runner. No real project, paid agent or the demo on port 4747 is used.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { createBacklogBuildsPackage, refusalsFile } from '../../src/server/backlog-builds.js';
import { claudeAdapter } from '../../src/server/runner/adapters/claude.js';
import { execute } from '../../src/server/runner/lib/execute.js';
import { addProject, projectId } from '../../src/server/store.js';
import { projectFiles, tempDir, useHome, write } from '../server/helpers.js';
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
async function setUp(t, { limit = 2 } = {}) {
  useHome(t);
  const dir = tempDir(t);
  write(dir, {
    ...projectFiles(),
    'CLAUDE.md': 'Stand-in rule: name the item in a file.\n',
    'BACKLOG.md': BACKLOG,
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
  const builds = createBacklogBuildsPackage({ limit });
  const server = await serve(t, { share: true, deps: { packages: [builds], runAgent: standIn } });
  t.after(() => builds.settled());
  const key = keyOf(server);
  const p = projectId(dir);
  const phone = (method, url, body, { withKey = key, device = 'Lane phone' } = {}) =>
    call(server, method, url, { remote: VISITOR_ADDRESS, body, headers: { 'x-playout-device': device, ...(withKey ? { 'x-playout-key': withKey } : {}) } });
  return { dir, server, p, key, phone, builds };
}

const statusIn = (dir, id) => new RegExp(`\\| \\[${id}\\]\\(work/${id}/\\) \\| [^|]+ \\| Bug \\| ([^|]+) \\|`).exec(fs.readFileSync(path.join(dir, 'BACKLOG.md'), 'utf8'))[1].trim();

async function until(phone, id, check) {
  for (let i = 0; i < 400; i++) {
    const { json } = await phone('GET', `/api/builds/${id}`);
    if (check(json)) return json;
    await wait(25);
  }
  throw new Error(`build ${id} never got there: ${JSON.stringify((await phone('GET', `/api/builds/${id}`)).json)}`);
}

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
  assert.match(done.note, /1 commit on playout\/ss-001-\d+ is kept\. Nothing was merged\./);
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
    ['path outside', () => phone('POST', `/api/projects/${p}/backlog/SS-001/build`, { confirm: true, path: path.dirname(dir) }), 403, 'outside'],
    ['relative path', () => phone('POST', `/api/projects/${p}/backlog/SS-001/build`, { confirm: true, cwd: '../x' }), 403, 'outside'],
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
  for (let i = 0; i < 400 && !fs.existsSync(pids); i++) await wait(25);
  const [agentPid, childPid] = fs.readFileSync(pids, 'utf8').split(' ').map(Number);
  assert.ok(isAlive(agentPid) && isAlive(childPid));
  assert.equal(statusIn(dir, 'SS-004'), 'In progress');

  const again = await phone('POST', `/api/projects/${p}/backlog/SS-004/build`, { confirm: true });
  assert.equal(again.status, 409);
  assert.equal(again.json.reason, 'busy');
  const other = await phone('POST', `/api/projects/${p}/backlog/SS-005/build`, { confirm: true });
  assert.equal(other.status, 429);
  assert.equal(other.json.reason, 'limit');
  assert.equal(statusIn(dir, 'SS-005'), 'Queued');
  const still = await phone('GET', `/api/builds/${started.json.id}`);
  assert.equal(still.json.state, 'running', 'the running build continues');
  assert.equal(still.json.agents[0].lastActivity, 'Waiting');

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
  assert.ok(await waitFor(() => !isAlive(agentPid) && !isAlive(childPid)), 'no agent process is left running');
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
  for (let i = 0; i < 400 && !fs.existsSync(pids); i++) await wait(25);
  const [agentPid, childPid] = fs.readFileSync(pids, 'utf8').split(' ').map(Number);
  await server.close();
  assert.ok(await waitFor(() => !isAlive(agentPid) && !isAlive(childPid)));
  assert.equal(statusIn(dir, 'SS-004'), 'Queued', 'the item is back to waiting before the server is gone');
});

async function waitFor(check, ms = 3000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(25)) if (check()) return true;
  return check();
}
