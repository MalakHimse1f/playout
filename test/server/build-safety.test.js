// The commit and clean-up rules of docs/BUILD-RULES.md, proved on real temporary git repositories.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { crewProblem, runBuild } from '../../src/server/build.js';
import { guardRepo, refusedRepo, repoStatus, repoTop } from '../../src/server/repo-guard.js';
import { runPipeline } from '../../src/server/pipeline.js';
import { makeFeature, outputs, reply, tempDir } from './helpers.js';

const git = (dir, ...args) => execFileSync('git', ['-c', 'core.quotepath=false', ...args], { cwd: dir, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const read = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8').replace(/\r\n/g, '\n');
const exists = (dir, name) => fs.existsSync(path.join(dir, name));

/** Makes the folder a repository with one commit by a person, and a bare remote that must never hear of a build. */
function repoize(dir, t) {
  const remote = tempDir(t, 'playout-remote-');
  git(remote, 'init', '-q', '--bare');
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.name', 'Sam');
  git(dir, 'config', 'user.email', 'sam@example.com');
  git(dir, 'config', 'core.autocrlf', 'false');
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'notes\n');
  fs.writeFileSync(path.join(dir, 'README.md'), 'readme\n');
  git(dir, 'add', '--all');
  git(dir, 'commit', '-q', '-m', 'A person\'s first commit');
  git(dir, 'remote', 'add', 'origin', remote);
  git(dir, 'push', '-q', 'origin', 'main');
  return { remote, first: git(dir, 'rev-parse', 'HEAD') };
}

/** A build agent that writes one file named after its order, and does more when `extra` says so. */
const writer = (extra = {}) => async (opts) => {
  const order = opts.about.orders[0];
  fs.mkdirSync(path.join(opts.cwd, 'app'), { recursive: true });
  fs.writeFileSync(path.join(opts.cwd, 'app', `${order}.swift`), `// ${order}\n`);
  if (extra[order]) await extra[order](opts);
  return reply(outputs.build);
};

async function planned(t, { build, over, repo = true } = {}) {
  const feature = await makeFeature(t, { over: { playbook: { inflight: 1 }, ...over }, script: { build } });
  assert.equal((await runPipeline(feature.ctx, { auto: true })).ok, true);
  const repoInfo = repo ? repoize(feature.dir, t) : null;
  return { ...feature, ...repoInfo, calls: () => feature.agent.calls.filter((c) => c.stage === 'build') };
}

test('a build commits each finished step on the branch, leaves Playout\'s own folder out, and never pushes', async (t) => {
  const { dir, open, remote, first } = await planned(t, { build: writer() });
  const ctx = open();
  const result = await runBuild(ctx, { orders: ['form', 'history'] });

  assert.equal(result.ok, true);
  assert.deepEqual(result.built, ['form', 'history']);
  assert.equal(result.git.branch, 'main');
  assert.equal(result.git.commits.length, 2, 'one commit per step: in flight 1 makes two steps');
  // The record keeps each commit so Outcomes can find the pull request that merged the slice (PL-028).
  assert.deepEqual(ctx.record.buildCommits.map(({ sha, branch }) => ({ sha, branch })), result.git.commits.map(({ sha }) => ({ sha, branch: 'main' })));
  const log = git(dir, 'log', '--format=%an|%s', 'main').split('\n');
  assert.equal(log.length, 3);
  assert.match(log[0], /^Playout\|Playout: /);
  assert.equal(log.at(-1), "Sam|A person's first commit");
  assert.equal(git(dir, 'merge-base', '--is-ancestor', first, 'HEAD') === '', true);
  // Each commit holds only what the agents wrote; Playout's folder is never in one.
  const files = git(dir, 'diff', '--name-only', first, 'HEAD').split('\n');
  assert.deepEqual(files.sort(), ['app/form.swift', 'app/history.swift']);
  // The index follows the commits: nothing the agents wrote reads as changed.
  assert.equal(git(dir, 'status', '--porcelain', '--', 'app'), '');
  // Nothing was pushed: the remote still has only the person's commit.
  assert.equal(git(remote, 'rev-parse', 'main'), first);
});

test('a repository that ignores the Playout folder builds and commits the same way', async (t) => {
  const { dir, open } = await planned(t, { build: writer() });
  fs.writeFileSync(path.join(dir, '.gitignore'), '.playout/\n');
  git(dir, 'rm', '-r', '-q', '--cached', '.playout');
  git(dir, 'add', '.gitignore');
  git(dir, 'commit', '-q', '-m', 'Ignore Playout');
  assert.equal((await repoStatus(dir, dir)).dirty, 0);
  const result = await runBuild(open(), { orders: ['form'] });
  assert.equal(result.ok, true);
  assert.deepEqual(git(dir, 'show', '--name-only', '--format=', 'HEAD').split('\n'), ['app/form.swift']);
});

test('a stop on a dirty repository saves the unfinished work on a branch, puts back only the agents\' files, and keeps every change of the person', async (t) => {
  const stop = new AbortController();
  let started;
  const gate = new Promise((resolve) => (started = resolve));
  const build = writer({
    // The first order also touches a file the person had changed: that edit is never committed.
    form: (opts) => fs.appendFileSync(path.join(opts.cwd, 'notes.txt'), 'agent edit\n'),
    // The second keeps working (changing, adding and deleting files) until it is stopped.
    history: async (opts) => {
      fs.appendFileSync(path.join(opts.cwd, 'README.md'), 'half done\n');
      fs.writeFileSync(path.join(opts.cwd, 'app', 'helper.swift'), '// new\n');
      fs.rmSync(path.join(opts.cwd, 'app', 'form.swift'));
      started();
      await new Promise((resolve) => opts.signal.addEventListener('abort', resolve, { once: true }));
      return { ok: false, text: '', error: 'aborted by the caller', usage: { input: 0, output: 0, cache_read: 0, cache_write: 0, reasoning: 0, total: 0 }, cost_usd: null, ms: 1, turns: null, provider: 'claude', model: null, effort: null, stop: 'aborted' };
    },
  });
  const { dir, open, remote, first } = await planned(t, { build });
  // The person's own work, none of it committed: a changed file, a staged new file, and a file git does not know.
  fs.appendFileSync(path.join(dir, 'notes.txt'), 'my line\n');
  fs.writeFileSync(path.join(dir, 'staged.txt'), 'staged by me\n');
  git(dir, 'add', 'staged.txt');
  fs.writeFileSync(path.join(dir, 'mine.txt'), 'only mine\n');
  const status = await repoStatus(dir, dir);
  assert.deepEqual([status.git, status.branch, status.dirty, status.problem], [true, 'main', 3, null]);

  const events = [];
  const ctx = open({ signal: stop.signal, onEvent: (e) => events.push(e) });
  const running = runBuild(ctx, { orders: ['form', 'history'] });
  await gate;
  stop.abort();
  const result = await running;

  assert.equal(result.ok, false);
  assert.deepEqual(result.built, ['form']);
  assert.deepEqual(result.stopped, { orders: ['history'], why: 'stopped' });
  assert.equal(result.git.commits.length, 1);
  assert.ok(result.git.before, 'the person\'s uncommitted changes were saved before the build');
  const { cleanup } = result;
  assert.match(cleanup.branch, /^playout\/stopped-habit-tracker-/);
  assert.deepEqual(cleanup.left, [], 'the working tree reads as the last commit plus the person\'s changes again');
  assert.deepEqual(cleanup.removed.sort(), ['app/helper.swift', 'app/history.swift']);
  assert.deepEqual(cleanup.restored.sort(), ['README.md', 'app/form.swift']);

  // The person's work is all there, as it was: changed, staged and untracked.
  assert.equal(read(dir, 'notes.txt'), 'notes\nmy line\nagent edit\n', 'their line stays; the agent\'s edit to their file stays uncommitted beside it');
  assert.equal(read(dir, 'staged.txt'), 'staged by me\n');
  assert.equal(git(dir, 'diff', '--cached', '--name-only'), 'staged.txt', 'still staged, and nothing else is');
  assert.equal(read(dir, 'mine.txt'), 'only mine\n');
  // The agents' unfinished files are back as they were at the last commit.
  assert.equal(read(dir, 'README.md'), 'readme\n');
  assert.equal(read(dir, 'app/form.swift'), '// form\n');
  assert.equal(exists(dir, 'app/helper.swift'), false);
  assert.equal(exists(dir, 'app/history.swift'), false);
  // The finished step stays committed on top of the person's commit; their commit is untouched.
  assert.equal(git(dir, 'rev-parse', 'HEAD~1'), first);
  assert.deepEqual(git(dir, 'show', '--name-only', '--format=', 'HEAD').split('\n'), ['app/form.swift']);
  // The unfinished work is recoverable from the branch, the person's earlier state from the saved ref.
  assert.equal(git(dir, 'show', `${cleanup.branch}:app/helper.swift`).replace(/\r/g, ''), '// new');
  assert.match(git(dir, 'show', `${cleanup.branch}:README.md`), /half done/);
  assert.match(git(dir, 'show', `${result.git.before.ref}:notes.txt`), /my line/);
  assert.equal(git(dir, 'show', `${result.git.before.ref}:mine.txt`), 'only mine');
  // Still on the person's branch, and the remote heard nothing.
  assert.equal(git(dir, 'symbolic-ref', '--short', 'HEAD'), 'main');
  assert.equal(git(remote, 'rev-parse', 'main'), first);
  assert.equal(git(remote, 'for-each-ref', '--format=%(refname)'), 'refs/heads/main');
  // The job heard every phase of the clean-up, in order.
  const phases = events.filter((e) => e.save).map((e) => e.save.phase);
  assert.deepEqual(phases, ['start', 'commit', 'cleaning', 'saving', 'saved', 'reverting', 'clean']);
});

test('a stop before anything changed leaves a clean repository and makes no branch', async (t) => {
  const stop = new AbortController();
  const build = async (opts) => {
    stop.abort();
    await new Promise((resolve) => setImmediate(resolve));
    return { ok: false, text: '', error: 'aborted by the caller', usage: { input: 0, output: 0, cache_read: 0, cache_write: 0, reasoning: 0, total: 0 }, cost_usd: null, ms: 1, turns: null, provider: opts.provider, model: null, effort: null, stop: 'aborted' };
  };
  const { dir, open, first } = await planned(t, { build });
  const result = await runBuild(open({ signal: stop.signal }), { orders: ['form'] });
  assert.equal(result.cleanup.branch, null);
  assert.equal(git(dir, 'rev-parse', 'HEAD'), first);
  assert.equal(git(dir, 'branch', '--list', 'playout/*'), '');
});

test('a step that stops on its own leaves its work uncommitted in the working tree', async (t) => {
  const build = async (opts) => {
    fs.mkdirSync(path.join(opts.cwd, 'app'), { recursive: true });
    fs.writeFileSync(path.join(opts.cwd, 'app', 'asked.swift'), '// half\n');
    return reply({ ...outputs.build, done: false, questions: ['Which week does a streak start on?'] });
  };
  const { dir, open, first } = await planned(t, { build });
  const result = await runBuild(open(), { orders: ['form'] });
  assert.equal(result.ok, false);
  assert.equal(git(dir, 'rev-parse', 'HEAD'), first, 'nothing committed');
  assert.equal(read(dir, 'app/asked.swift'), '// half\n', 'nothing put back');
});

test('one build per repository, and none while git is half way through a merge', async (t) => {
  const { dir, open } = await planned(t, { build: writer() });
  const held = await guardRepo({ repoDir: dir, projectDir: dir });
  await assert.rejects(runBuild(open(), { orders: ['form'] }), /already running in this repository/);
  held.release();
  fs.writeFileSync(path.join(git(dir, 'rev-parse', '--absolute-git-dir'), 'MERGE_HEAD'), `${git(dir, 'rev-parse', 'HEAD')}\n`);
  await assert.rejects(runBuild(open(), { orders: ['form'] }), /middle of a merge/);
});

test('a folder that only sits inside some other repository is not the project\'s: nothing is committed there', async (t) => {
  const outer = tempDir(t, 'playout-outer-');
  git(outer, 'init', '-q');
  const inner = path.join(outer, 'project');
  fs.mkdirSync(inner);
  assert.deepEqual(await repoStatus(inner, inner), { git: false });
  assert.equal(await guardRepo({ repoDir: inner, projectDir: inner }), null);
  // A repository further up with commits, but none of the folder's files, is not the project's either (PL-305).
  fs.writeFileSync(path.join(outer, 'dotfile'), 'mine\n');
  git(outer, 'add', 'dotfile');
  git(outer, '-c', 'user.name=Sam', '-c', 'user.email=sam@example.com', 'commit', '-q', '-m', 'dotfiles');
  fs.writeFileSync(path.join(inner, 'app.js'), 'untracked\n');
  assert.deepEqual(await repoStatus(inner, inner), { git: false });
  assert.equal(repoTop(inner, inner), null);
});

test('a home folder kept in git is never the project\'s, even when it once committed the project\'s files (PL-305)', async (t) => {
  // A home folder that was once committed whole (`git add .` in the wrong folder) must not become a build's work tree,
  // nor have every file in it read for the build panel.
  const home = tempDir(t, 'playout-home-');
  const app = path.join(home, 'code', 'app');
  fs.mkdirSync(app, { recursive: true });
  fs.writeFileSync(path.join(app, 'index.js'), 'export {};\n');
  fs.writeFileSync(path.join(home, 'dotfile'), 'mine\n');
  git(home, 'init', '-q', '-b', 'main');
  git(home, 'add', '--all');
  git(home, '-c', 'user.name=Sam', '-c', 'user.email=sam@example.com', 'commit', '-q', '-m', 'everything');
  const before = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  t.after(() => { for (const [k, v] of Object.entries(before)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  assert.equal(repoTop(app, app), null);
  assert.deepEqual(await repoStatus(app, app), { git: false });
  assert.equal(await guardRepo({ repoDir: app, projectDir: app }), null);
  // A folder that holds the home folder (a whole drive kept in git, say) is not the project's either.
  process.env.HOME = path.join(home, 'code');
  process.env.USERPROFILE = path.join(home, 'code');
  assert.equal(repoTop(app, app), null);
});

test('a package of a monorepo is under git: its repository is the monorepo, whose top lies outside the project folder (PL-305)', async (t) => {
  const mono = tempDir(t, 'playout-mono-');
  const app = path.join(mono, 'packages', 'app');
  fs.mkdirSync(app, { recursive: true });
  fs.writeFileSync(path.join(app, 'index.js'), 'export {};\n');
  fs.writeFileSync(path.join(mono, 'package.json'), '{}\n');
  git(mono, 'init', '-q', '-b', 'main');
  git(mono, 'add', '--all');
  git(mono, '-c', 'user.name=Sam', '-c', 'user.email=sam@example.com', 'commit', '-q', '-m', 'start');
  assert.equal(repoTop(app, app), mono);
  const status = await repoStatus(app, app);
  assert.equal(status.git, true);
  assert.equal(status.branch, 'main');
  const held = await guardRepo({ repoDir: app, projectDir: app });
  assert.equal(held.top, mono);
  held.release();
});

test('a repository git refuses as another user\'s is named from git\'s own message', () => {
  const said = "fatal: detected dubious ownership in repository at 'C:/Users/Sam/app'\n'C:/Users/Sam/app/.git' is owned by:";
  assert.equal(refusedRepo(said), 'C:/Users/Sam/app');
  assert.equal(refusedRepo('fatal: not a git repository (or any of the parent directories): .git'), null);
  assert.equal(refusedRepo(undefined), null);
});

test('the lead says who builds each order, builders run with their own agent, and the cap holds', async (t) => {
  let running = 0;
  let most = 0;
  const build = async (opts) => {
    most = Math.max(most, ++running);
    await new Promise((resolve) => setTimeout(resolve, 20));
    running -= 1;
    return reply(outputs.build);
  };
  const lead = (opts) => {
    assert.match(opts.prompt, /1: UI and animation work/);
    return { assign: [{ order: 'form', builder: 1 }, { order: 'history', builder: 0 }] };
  };
  const feature = await makeFeature(t, { over: { playbook: { inflight: 1 } }, script: { build, lead } });
  assert.equal((await runPipeline(feature.ctx, { auto: true })).ok, true);
  const events = [];
  const crew = {
    lead: { provider: 'claude', model: 'opus', effort: 'high' },
    at_once: 2,
    builders: [{ provider: 'codex', model: 'gpt-6.2-sol', effort: 'medium', use: 'UI and animation work' }],
  };
  assert.equal(crewProblem(crew), null);
  const result = await runBuild(feature.open({ onEvent: (e) => events.push(e) }), { orders: ['form', 'history'], crew });
  assert.equal(result.ok, true);
  const calls = feature.agent.calls;
  const byOrder = (id) => calls.find((c) => c.stage === 'build' && c.about?.orders?.includes(id));
  assert.deepEqual([byOrder('form').provider, byOrder('form').model, byOrder('form').effort], ['codex', 'gpt-6.2-sol', 'medium']);
  assert.deepEqual([byOrder('history').provider, byOrder('history').model, byOrder('history').effort], ['claude', 'opus', 'high']);
  assert.equal(calls.find((c) => c.stage === 'lead').model, 'opus');
  assert.equal(most, 2, 'two at once, though the team rule says one');
  const plan = events.find((e) => e.build).build;
  assert.deepEqual(plan.steps, [['form', 'history']]);
  assert.equal(plan.agents.form.use, 'UI and animation work');
  assert.equal(plan.at_once, 2);
  assert.ok(feature.open().record.runs.some((r) => r.stage === 'lead' && r.ok), 'the lead call is measured like any other');
});

test('builders govern a project that builds several work orders in one call, and the cap still holds', async (t) => {
  for (const atOnce of [1, 2]) {
    let running = 0;
    let most = 0;
    const build = async () => {
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 20));
      running -= 1;
      return reply(outputs.build);
    };
    const lead = () => ({ assign: [{ order: 'form', builder: 1 }, { order: 'history', builder: 0 }] });
    const feature = await makeFeature(t, { routing: { build: { group: 3 } }, script: { build, lead } });
    assert.equal((await runPipeline(feature.ctx, { auto: true })).ok, true);
    const events = [];
    const crew = { lead: { provider: 'claude', model: 'opus' }, at_once: atOnce, builders: [{ provider: 'codex', model: 'gpt-6.2-sol', use: 'Forms and input' }] };
    const result = await runBuild(feature.open({ onEvent: (e) => events.push(e) }), { orders: ['form', 'history'], crew });
    assert.equal(result.ok, true);
    const builds = feature.agent.calls.filter((c) => c.stage === 'build');
    assert.equal(feature.agent.calls.filter((c) => c.stage === 'lead').length, 1, 'the lead says who builds what');
    assert.deepEqual(builds.map((c) => [c.about.orders.join(), c.provider]).sort(), [['form', 'codex'], ['history', 'claude']], 'one call per agent');
    assert.equal(most, atOnce, `${atOnce} at once`);
    const plan = events.find((e) => e.build).build;
    assert.deepEqual(plan.calls, atOnce === 2 ? [2] : [1, 1]);
    assert.equal(plan.agents.form.use, 'Forms and input');
    assert.equal(plan.at_once, atOnce);
  }
  const alone = await makeFeature(t, { routing: { build: { group: 3 } }, script: { build: reply(outputs.build) } });
  assert.equal((await runPipeline(alone.ctx, { auto: true })).ok, true);
  await runBuild(alone.open(), { orders: ['form', 'history'], crew: { lead: { provider: 'claude' }, at_once: 2 } });
  assert.deepEqual(alone.agent.calls.filter((c) => c.stage === 'build').map((c) => c.about.orders.join()), ['form,history'], 'without builders the lead takes three in a call');
});

test('when the lead cannot say who builds what, the lead builds every order', async (t) => {
  const feature = await makeFeature(t, { script: { build: reply(outputs.build), lead: { nope: true } } });
  assert.equal((await runPipeline(feature.ctx, { auto: true })).ok, true);
  const events = [];
  const result = await runBuild(feature.open({ onEvent: (e) => events.push(e) }), {
    orders: ['form'], crew: { lead: { provider: 'claude', model: 'sonnet' }, builders: [{ provider: 'codex', use: 'tests' }] },
  });
  assert.equal(result.ok, true);
  assert.equal(feature.agent.calls.find((c) => c.stage === 'build').provider, 'claude');
  assert.ok(events.some((e) => e.type === 'note' && /the lead builds every work order/.test(e.text)));
});

test('a crew that cannot be used is named', () => {
  assert.match(crewProblem([]), /is an object/);
  assert.match(crewProblem({ at_once: 0 }), /from 1 to 8/);
  assert.match(crewProblem({ builders: [{ provider: 'claude', use: ' ' }] }), /entry 1 needs an agent and a "use" line/);
  assert.match(crewProblem({ lead: { model: 'opus' } }), /"crew.lead" is an agent/);
  assert.equal(crewProblem(undefined), null);
});

test('a stop puts a person\'s own files back byte for byte, whatever git\'s line-ending rules say', async (t) => {
  const dir = tempDir(t, 'playout-eol-');
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.name', 'Sam');
  git(dir, 'config', 'user.email', 'sam@example.com');
  git(dir, 'config', 'core.autocrlf', 'true'); // what Git for Windows sets for everyone
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'notes\n');
  fs.writeFileSync(path.join(dir, 'crlf.txt'), 'one\r\ntwo\r\n');
  git(dir, 'add', '--all');
  git(dir, 'commit', '-q', '-m', 'A person\'s first commit');
  // The person's own uncommitted work: an LF edit to a tracked file, and a new file with mixed endings.
  fs.appendFileSync(path.join(dir, 'notes.txt'), 'my edit\n');
  fs.writeFileSync(path.join(dir, 'mine.txt'), 'lf line\ncrlf line\r\n');
  const bytes = (name) => fs.readFileSync(path.join(dir, name)).toString('hex');
  const before = { notes: bytes('notes.txt'), mine: bytes('mine.txt'), crlf: bytes('crlf.txt') };

  const guard = await guardRepo({ repoDir: dir, projectDir: dir, name: 'eol' });
  t.after(() => guard.release());
  // An agent changes both of the person's files and adds one of its own.
  fs.appendFileSync(path.join(dir, 'notes.txt'), 'agent line\n');
  fs.appendFileSync(path.join(dir, 'mine.txt'), 'agent line\n');
  fs.writeFileSync(path.join(dir, 'agent.txt'), 'agent\n');
  const stopped = await guard.stop();

  assert.deepEqual(stopped.left, []);
  assert.deepEqual(stopped.removed, ['agent.txt']);
  assert.equal(bytes('notes.txt'), before.notes, 'the tracked file the person changed is exactly as they left it');
  assert.equal(bytes('mine.txt'), before.mine, 'the new file of the person is exactly as they left it');
  assert.equal(bytes('crlf.txt'), before.crlf, 'a file nobody touched is not rewritten');
  assert.deepEqual(git(dir, 'status', '--porcelain').split('\n').map((line) => line.trim()), ['M notes.txt', '?? mine.txt']);
});
