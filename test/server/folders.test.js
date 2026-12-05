// A project's code folders: each with a label, all of them read and changed by agents, and docs/BUILD-RULES.md in each.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { folderProblems, labelOf, storedFolders, withFolders } from '../../src/core/folders.js';
import { runBuild } from '../../src/server/build.js';
import { folderTree, settingsFolderProblem, workspace } from '../../src/server/folders.js';
import { visitorJson } from '../../src/server/mask.js';
import { collectRepositoryProfile, computeRepoFingerprint } from '../../src/server/profile-scan.js';
import { runPipeline } from '../../src/server/pipeline.js';
import { foldersStatus } from '../../src/server/repo-guard.js';
import { addProject, readProject } from '../../src/server/store.js';
import { makeFeature, outputs, reply, tempDir, useHome, write } from './helpers.js';

const git = (dir, ...args) => execFileSync('git', ['-c', 'core.quotepath=false', ...args], { cwd: dir, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const read = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8').replace(/\r\n/g, '\n');

function repoize(dir) {
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.name', 'Sam');
  git(dir, 'config', 'user.email', 'sam@example.com');
  git(dir, 'config', 'core.autocrlf', 'false');
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'notes\n');
  git(dir, 'add', '--all');
  git(dir, 'commit', '-q', '-m', 'A person\'s first commit');
  return git(dir, 'rev-parse', 'HEAD');
}

test('folders need a label each, told apart, and a place; an older project reads its "repo" as one folder', () => {
  assert.deepEqual(folderProblems([{ label: 'web app', path: 'C:\\code\\web' }, { label: 'API', path: 'C:\\code\\api' }]), []);
  const found = folderProblems([
    { label: '', path: 'C:\\code\\web' },
    { label: 'api', path: 'C:\\code\\api' },
    { label: 'API', path: 'c:\\code\\api\\' },
    { label: 'a/b', path: '' },
  ]);
  assert.deepEqual(found.map((p) => [p.index, p.field]), [[0, 'label'], [2, 'label'], [2, 'path'], [3, 'label'], [3, 'path']]);
  assert.match(found[1].text, /Two folders are labeled “API”/);
  assert.match(found[2].text, /same folder as api/);
  assert.match(folderProblems([{ label: 'web', path: 'code\\web' }], { full: true })[0].text, /not a full path/);
  assert.equal(folderProblems(Array.from({ length: 13 }, (_, i) => ({ label: `f${i}`, path: `C:\\f${i}` })))[0].index, null);

  assert.deepEqual(storedFolders({ repo: '.' }), [{ label: '', path: '.' }]);
  assert.deepEqual(storedFolders({ repo: null }), []);
  assert.deepEqual(storedFolders({ repo: '.', folders: [] }), [], '"folders" wins over "repo"');
  assert.equal(labelOf({ label: '', path: '.' }, 'C:\\code\\habits'), 'habits');
  assert.deepEqual(withFolders({ name: 'x', repo: '.' }, [{ label: 'app', path: '.', extra: 1 }]), { name: 'x', folders: [{ label: 'app', path: '.' }] });
});

test('a new project keeps its files in the first folder and remembers every folder with its label', (t) => {
  useHome(t);
  const web = tempDir(t);
  const api = tempDir(t);
  const project = addProject(web, { name: 'Habits', folders: [{ label: 'web app', path: web }, { label: 'API', path: api }] });
  assert.equal(project.dir, web);
  assert.ok(fs.existsSync(path.join(web, '.playout', 'playout.json')));
  assert.equal(fs.existsSync(path.join(api, '.playout')), false, 'Playout writes nothing in the other folders');
  // A folder beside the project is kept by a path from it, so a clone elsewhere finds it (docs/REPOSITORY-FORMAT.md section 9).
  assert.deepEqual(project.settings.folders, [{ label: 'web app', path: '.' }, { label: 'API', path: `../${path.basename(api)}` }]);
  assert.equal(project.settings.repo, undefined);
  assert.deepEqual(project.folders.map((f) => [f.label, f.dir]), [['web app', web], ['API', api]]);

  // A project made the older way, with one folder and no label, goes by the folder's name.
  const old = tempDir(t);
  write(old, { '.playout/playout.json': { v: 1, name: 'Old', repo: '.', targets: [{ id: 'iphone', states: ['portrait'] }] }, 'AGENTS.md': 'rules' });
  const read = readProject(old);
  assert.deepEqual(read.folders.map((f) => [f.label, f.path, f.dir, f.agentsMd]), [[path.basename(old), '.', old, 'rules']]);
  assert.equal(read.repoDir, old);

  const none = addProject(null, { name: 'Loose' });
  assert.deepEqual([none.settings.folders, none.folders, none.repoDir], [[], [], null]);
});

test('a saved list of folders may not hold the same folder twice, one inside another but the primary, or a new folder that is not there', (t) => {
  const root = tempDir(t);
  const api = tempDir(t);
  fs.mkdirSync(path.join(root, 'inner'));
  const check = (folders, known = []) => settingsFolderProblem(root, { folders }, { known });
  assert.equal(check([{ label: 'app', path: '.' }, { label: 'API', path: api }]), null);
  assert.equal(check([{ label: 'app', path: '.' }, { label: 'inner', path: path.join(root, 'inner') }]), null, 'inside the primary: stored relative (section 9)');
  fs.mkdirSync(path.join(api, 'sub'));
  assert.match(check([{ label: 'app', path: '.' }, { label: 'API', path: api }, { label: 'sub', path: path.join(api, 'sub') }]), /sub is inside API/);
  assert.match(check([{ label: 'app', path: '.' }, { label: 'again', path: root }]), /app and again are the same folder/);
  assert.match(check([{ label: 'gone', path: path.join(api, 'nope') }]), /There is no folder .*nope \(gone\)/);
  assert.equal(check([{ label: 'gone', path: path.join(api, 'nope') }], [{ path: path.join(api, 'nope') }]), null, 'one already saved may stay while it is missing');
  assert.match(settingsFolderProblem(root, { folders: 'x' }), /list of/);
  assert.match(check([{ label: '', path: '.' }]), /Give folder 1 a label/);
});

test('a visitor reads each folder by name, never where it is', (t) => {
  useHome(t);
  const web = tempDir(t);
  const api = tempDir(t);
  const project = addProject(web, { name: 'Habits', folders: [{ label: 'web app', path: web }, { label: 'API', path: api }] });
  const seen = JSON.parse(visitorJson({ settings: project.settings, note: `built in ${path.join(api, 'src')}` }));
  assert.deepEqual(seen.settings.folders, [{ label: 'web app', path: '.' }, { label: 'API', path: path.basename(api) }]);
  assert.equal(seen.note, `built in ${path.join(path.basename(api), 'src')}`);
});

test('research reads every folder with code by its label, and the plan sees each folder\'s files under its label', async (t) => {
  const api = tempDir(t, 'playout-api-');
  write(api, { 'server/index.js': 'export {};\n', 'AGENTS.md': 'API rules: no new packages.' });
  const empty = tempDir(t, 'playout-empty-');
  const { open, agent, dir } = await makeFeature(t, {
    over: { folders: [{ label: 'iOS app', path: '.' }, { label: 'docs', path: empty }, { label: 'API', path: api }] },
    files: { 'App/Main.swift': 'import SwiftUI\n', 'AGENTS.md': 'App rules: SwiftUI only.' },
  });
  assert.equal((await runPipeline(open(), { auto: true })).ok, true);
  const ground = agent.calls.find((c) => c.stage === 'ground');
  assert.equal(ground.tools, 'read');
  assert.equal(ground.cwd, dir);
  assert.deepEqual(ground.addDirs, [api], 'the folder without code is left out');
  assert.match(ground.prompt, /"iOS app": .* \(your working directory\)/);
  assert.match(ground.prompt, /"API": /);
  assert.doesNotMatch(ground.prompt.split('## repo')[1].split('## today')[0], /docs/);

  const plan = agent.calls.find((c) => c.stage === 'plan');
  assert.match(plan.prompt, /iOS app\/App\/Main\.swift/);
  assert.match(plan.prompt, /API\/server\/index\.js/);
  assert.match(plan.prompt, /"iOS app" folder's AGENTS\.md[\s\S]*SwiftUI only/);
  assert.match(plan.prompt, /"API" folder's AGENTS\.md[\s\S]*no new packages/);
  assert.match(folderTree(readProject(dir)), /^Each path starts with the label of its folder\./);
});

test('a build changes every folder, commits in each repository, and a stop puts back each one and keeps the person\'s changes', async (t) => {
  const api = tempDir(t, 'playout-api-');
  write(api, { 'server/index.js': 'export {};\n' });
  let started;
  const gate = new Promise((resolve) => (started = resolve));
  const build = async (opts) => {
    const order = opts.about.orders[0];
    const [other] = opts.writeDirs;
    fs.mkdirSync(path.join(opts.cwd, 'app'), { recursive: true });
    fs.writeFileSync(path.join(opts.cwd, 'app', `${order}.swift`), `// ${order}\n`);
    fs.writeFileSync(path.join(other, 'server', `${order}.js`), `// ${order}\n`);
    if (order === 'history') {
      fs.appendFileSync(path.join(other, 'notes.txt'), 'half done\n');
      started();
      await new Promise((resolve) => opts.signal.addEventListener('abort', resolve, { once: true }));
      return { ok: false, text: '', error: 'aborted by the caller', usage: { input: 0, output: 0, cache_read: 0, cache_write: 0, reasoning: 0, total: 0 }, cost_usd: null, ms: 1, turns: null, provider: 'claude', model: null, effort: null, stop: 'aborted' };
    }
    return reply(outputs.build);
  };
  const feature = await makeFeature(t, { over: { playbook: { inflight: 1 }, folders: [{ label: 'iOS app', path: '.' }, { label: 'API', path: api }] }, script: { build } });
  assert.equal((await runPipeline(feature.ctx, { auto: true })).ok, true);
  const { dir } = feature;
  const appFirst = repoize(dir);
  const apiFirst = repoize(api);
  // The person's own change in the API folder, not committed.
  fs.appendFileSync(path.join(api, 'notes.txt'), 'my line\n');

  const status = await foldersStatus(readProject(dir).folders, dir);
  assert.deepEqual(status.map((s) => [s.label, s.git, s.branch, s.dirty]), [['iOS app', true, 'main', 0], ['API', true, 'main', 1]]);

  const stop = new AbortController();
  const events = [];
  const running = runBuild(feature.open({ signal: stop.signal, onEvent: (e) => events.push(e) }), { orders: ['form', 'history'] });
  await gate;
  const call = feature.agent.calls.filter((c) => c.stage === 'build')[0];
  assert.deepEqual([call.tools, call.cwd, call.writeDirs], ['write', dir, [api]], 'the agent may change both folders and nothing else');
  assert.match(call.prompt, /"iOS app": .*\(your working directory\)/);
  assert.match(call.prompt, /"API": /);
  stop.abort();
  const result = await running;

  // The finished step is one commit in each repository, with only what the agents wrote there.
  assert.deepEqual(result.built, ['form']);
  assert.deepEqual(result.git.commits.map((c) => c.label), ['iOS app', 'API']);
  assert.deepEqual(git(dir, 'diff', '--name-only', appFirst, 'HEAD').split('\n'), ['app/form.swift']);
  assert.deepEqual(git(api, 'diff', '--name-only', apiFirst, 'HEAD').split('\n'), ['server/form.js']);
  assert.ok(events.some((e) => /Playout committed 1 file\(s\) in API for form/.test(e.text ?? '')));

  // The stop saved the unfinished work in each repository and put back the agents' files; the person's line stays.
  assert.equal(result.cleanup.git, true);
  assert.deepEqual(result.cleanup.folders.map((c) => c.label), ['iOS app', 'API']);
  assert.ok(result.cleanup.folders.every((c) => c.branch?.startsWith('playout/stopped-')));
  assert.equal(fs.existsSync(path.join(dir, 'app', 'history.swift')), false);
  assert.equal(fs.existsSync(path.join(api, 'server', 'history.js')), false);
  assert.equal(read(api, 'notes.txt'), 'notes\nmy line\n');
  assert.deepEqual(result.cleanup.left, []);
});

test('a folder that is not under git is still built in, and the build says so for that folder alone', async (t) => {
  const plain = tempDir(t, 'playout-plain-');
  write(plain, { 'server/index.js': 'export {};\n' });
  const build = async (opts) => {
    fs.mkdirSync(path.join(opts.cwd, 'app'), { recursive: true });
    fs.writeFileSync(path.join(opts.cwd, 'app', 'form.swift'), '// form\n');
    fs.writeFileSync(path.join(opts.writeDirs[0], 'server', 'form.js'), '// form\n');
    return reply(outputs.build);
  };
  const feature = await makeFeature(t, { over: { folders: [{ label: 'iOS app', path: '.' }, { label: 'API', path: plain }] }, script: { build } });
  assert.equal((await runPipeline(feature.ctx, { auto: true })).ok, true);
  const first = repoize(feature.dir);
  const events = [];
  const result = await runBuild(feature.open({ onEvent: (e) => events.push(e) }), { orders: ['form'] });
  assert.equal(result.ok, true);
  assert.deepEqual(result.git.plain, ['API']);
  assert.deepEqual(git(feature.dir, 'diff', '--name-only', first, 'HEAD').split('\n'), ['app/form.swift']);
  assert.ok(fs.existsSync(path.join(plain, 'server', 'form.js')));
  const start = events.find((e) => e.save?.phase === 'start');
  assert.match(start.text, /In iOS app: Playout builds on main/);
  assert.match(start.text, /API is not under git/);
});

test('agents work in the folders that are there; with none there, a build does not start', async (t) => {
  const gone = path.join(tempDir(t), 'gone');
  const feature = await makeFeature(t, { over: { folders: [{ label: 'gone', path: gone }] } });
  const project = readProject(feature.dir);
  assert.equal(workspace(project), null);
  assert.equal((await runPipeline(feature.ctx, { auto: true })).ok, true);
  await assert.rejects(runBuild(feature.open(), { orders: ['form'] }), /None of the project's folders is there/);
  const loose = await makeFeature(t, { over: { folders: [] } });
  assert.equal((await runPipeline(loose.ctx, { auto: true })).ok, true);
  await assert.rejects(runBuild(loose.open(), { orders: ['form'] }), /no folder to build in/);
});

test('the interface profile reads every folder and cites each file under the label of its folder', (t) => {
  useHome(t);
  const web = tempDir(t);
  const api = tempDir(t);
  write(web, { 'package.json': { name: 'web', dependencies: { react: '18.0.0' } }, 'src/Badge.jsx': 'export function Badge() { return null; }' });
  write(api, { 'package.json': { name: 'api', dependencies: { express: '4.0.0' } }, 'AGENTS.md': '- Never log a token.' });
  const project = addProject(web, { name: 'Habits', folders: [{ label: 'web app', path: web }, { label: 'API', path: api }] });
  const profile = collectRepositoryProfile(project, { now: new Date('2026-12-01T00:00:00Z') });
  const cited = JSON.stringify(profile);
  assert.match(cited, /"repo":"API"/, 'evidence from the API folder names it by its label');
  assert.match(cited, /"repo":"web app"/);
  assert.equal(profile.sourceMeta.repoName, 'web app, API');
  const alone = (dir) => collectRepositoryProfile({ ...project, folders: project.folders.filter((f) => f.dir === dir) }).sourceMeta.filesScanned;
  assert.equal(profile.sourceMeta.filesScanned, alone(web) + alone(api), 'every file in both folders is read');

  // A change in any folder makes the profile due for a fresh read; one folder prints as it always did.
  const both = computeRepoFingerprint([web, api]);
  assert.equal(computeRepoFingerprint([web]), computeRepoFingerprint(web));
  fs.writeFileSync(path.join(api, 'package.json'), JSON.stringify({ name: 'api', dependencies: { express: '5.0.0', zod: '3.0.0' } }));
  assert.notEqual(computeRepoFingerprint([web, api]), both);
});
