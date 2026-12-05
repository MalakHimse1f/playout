// PL-029: each check belongs to a code folder. The first folder has the checks of "checks", as a project with one
// folder always had; another folder has its own under "checks.folders". A build runs the checks of every folder it
// changed, and a changed folder with no check reads as not covered.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { runBuild } from '../../src/server/build.js';
import { runPipeline } from '../../src/server/pipeline.js';
import { changedLabels, folderPrints } from '../../src/server/checks.js';
import { runChecks } from '../../src/server/review.js';
import { localFeatureDir } from '../../src/server/store.js';
import { makeFeature, outputs, readOut, reply, tempDir, write } from './helpers.js';

// Says where it ran, so each result shows its own folder.
const WHERE = 'console.log(process.cwd())';

async function threeFolders(t) {
  const api = tempDir(t, 'playout-api-');
  const docs = tempDir(t, 'playout-docs-');
  const web = tempDir(t, 'playout-web-');
  write(api, { 'where.mjs': WHERE, 'server/index.js': 'export {};\n' });
  write(web, { 'where.mjs': WHERE, 'src/index.js': 'export {};\n' });
  write(docs, { 'index.md': '# Docs\n' });
  // The agent changes the first folder, the API and the docs, and leaves the web app alone.
  const build = async (opts) => {
    fs.mkdirSync(path.join(opts.cwd, 'app'), { recursive: true });
    fs.writeFileSync(path.join(opts.cwd, 'app', 'form.swift'), '// form\n');
    fs.writeFileSync(path.join(api, 'server', 'form.js'), '// form\n');
    fs.writeFileSync(path.join(docs, 'form.md'), '# Form\n');
    return reply(outputs.build);
  };
  const over = {
    folders: [{ label: 'iOS app', path: '.' }, { label: 'API', path: api }, { label: 'Docs', path: docs }, { label: 'Web', path: web }],
    checks: { test: 'node tools/test.mjs', folders: { API: { test: 'node where.mjs' }, Web: { test: 'node where.mjs' } } },
    review: { agent: false, rounds: 0 },
  };
  const feature = await makeFeature(t, { over, files: { 'tools/test.mjs': WHERE }, script: { build } });
  assert.equal((await runPipeline(feature.ctx, { auto: true })).ok, true);
  return { ...feature, api, docs, web };
}

const where = (checks) => checks.map((c) => [c.folder, c.name, c.ok]);
const ranIn = (check) => fs.realpathSync(check.output.trim());

test('before any build, a review runs the checks of every folder that has them, each in its folder', async (t) => {
  const { open, api, web } = await threeFolders(t);
  const result = await runChecks(open());
  assert.deepEqual(where(result.checks), [['iOS app', 'test', true], ['API', 'test', true], ['Web', 'test', true]]);
  assert.equal(ranIn(result.checks[1]), fs.realpathSync(api));
  assert.equal(ranIn(result.checks[2]), fs.realpathSync(web));
  assert.equal(result.uncovered, undefined, 'nothing is known to have changed, so nothing reads as not covered');
});

test('a build runs the checks of the folders it changed, and names a changed folder with no check as not covered', async (t) => {
  const { open, api, events, agent } = await threeFolders(t);
  const result = await runBuild(open(), { orders: ['form'] });
  assert.equal(result.ok, true);
  assert.match(agent.calls.find((c) => c.stage === 'build').prompt, /"API": node where\.mjs\n"Web": node where\.mjs/, 'the builder is told the other folders\' checks');
  assert.deepEqual(result.uncovered, ['Docs']);

  // Playout ran the API's check in the API folder; the agent's own first-folder checks passed, so those did not
  // run again, and the web app was not changed, so its check did not run.
  const [last] = JSON.parse(readOut(open(), 'out/builds.json')).slice(-1);
  assert.equal(last.checks_run_by, 'Playout');
  assert.deepEqual(where(last.checks[0]), [['API', 'test', true]]);
  assert.equal(ranIn(last.checks[0][0]), fs.realpathSync(api));
  assert.deepEqual(last.uncovered, ['Docs']);
  assert.ok(events.some((e) => e.check?.folder === 'API' && e.check.state === 'passed' && /Tests in API passed/.test(e.text)));
  assert.ok(events.some((e) => /Docs changed, and no check covers it/.test(e.text ?? '')));
  assert.deepEqual(JSON.parse(readOut(open(), 'out/changed-folders.json')), ['iOS app', 'API', 'Docs']);

  // The review after it: the same folders' checks, each named by its folder, and the docs not covered.
  const review = await runChecks(open());
  assert.deepEqual(where(review.checks), [['iOS app', 'test', true], ['API', 'test', true]]);
  assert.deepEqual(review.uncovered, ['Docs']);
  assert.deepEqual(JSON.parse(readOut(open(), 'review.json')).uncovered, ['Docs']);
});

test('a project with one folder runs its checks as before: no folder named, nothing noted', async (t) => {
  const feature = await makeFeature(t, { over: { checks: { test: 'node tools/test.mjs' }, review: { agent: false, rounds: 0 } }, files: { 'tools/test.mjs': WHERE } });
  assert.equal((await runPipeline(feature.ctx, { auto: true })).ok, true);
  const result = await runBuild(feature.open(), { orders: ['form'] });
  assert.equal(result.ok, true);
  assert.equal(result.uncovered, undefined);
  const ctx = feature.open();
  assert.equal(fs.existsSync(path.join(localFeatureDir(ctx.projectDir, ctx.featureId), 'out', 'changed-folders.json')), false);
  const review = await runChecks(feature.open());
  assert.deepEqual(review.checks.map((c) => [c.name, c.ok, 'folder' in c]), [['test', true, false]]);
});

test('a git folder reads as changed after an edit, a second edit of a changed file, and a commit; a folder outside git past the cap always does', async (t) => {
  const app = tempDir(t, 'playout-app-');
  const api = tempDir(t, 'playout-api-');
  const git = (...args) => execFileSync('git', args, { cwd: app, stdio: 'ignore' });
  write(app, { 'notes.txt': 'notes\n' });
  git('init', '-q', '-b', 'main');
  git('-c', 'user.name=Sam', '-c', 'user.email=sam@example.com', 'add', '--all');
  git('-c', 'user.name=Sam', '-c', 'user.email=sam@example.com', 'commit', '-q', '-m', 'first');
  write(api, { 'a.js': '1', 'b.js': '2' });
  const project = { settings: {}, folders: [{ label: 'App', dir: app }, { label: 'API', dir: api }] };
  const notes = path.join(app, 'notes.txt');
  const changes = async (step, options) => {
    const before = await folderPrints(project, options);
    step();
    return changedLabels(before, await folderPrints(project, options));
  };

  const now = await folderPrints(project);
  assert.match(now.App, /^git /, 'a git folder is read from git');
  assert.match(now.API, /^files\n/, 'a folder outside git is walked');
  assert.deepEqual(await changes(() => {}), [], 'nothing changed');
  assert.deepEqual(await changes(() => fs.writeFileSync(notes, 'notes, edited\n')), ['App'], 'an edit');
  assert.deepEqual(await changes(() => {
    fs.writeFileSync(notes, 'notes, EDITED\n');
    fs.utimesSync(notes, new Date(), new Date(Date.now() + 5000));
  }), ['App'], 'the same size again, of a file already changed');
  assert.deepEqual(await changes(() => git('-c', 'user.name=Sam', '-c', 'user.email=sam@example.com', 'commit', '-q', '-am', 'second')), ['App'], 'a commit');
  assert.deepEqual(await changes(() => fs.writeFileSync(path.join(api, 'c.js'), '3')), ['API'], 'a new file outside git');
  const capped = await folderPrints(project, { cap: 2 });
  assert.equal(capped.API, null, 'past the cap the folder is not walked to the end');
  assert.deepEqual(await changes(() => {}, { cap: 2 }), ['API'], 'and it counts as changed');
});

// PL-083: the build agent may run every folder's checks, not only the first folder's.
test('a build agent may run the checks of every folder, and is told to run them in the folders it changes', async (t) => {
  const { open, agent } = await threeFolders(t);
  await runBuild(open(), { orders: ['form'] });
  const call = agent.calls.find((c) => c.stage === 'build');
  assert.deepEqual(call.commands, ['node tools/test.mjs', 'node where.mjs'], 'each folder\'s command is allowed, once');
  assert.match(call.prompt, /run them in that folder/);
});

// PL-083: an outside build names the folders it changed in its update, and Review shows them as covered or not.
test('an update from outside Playout names the folders it changed, and Review shows a changed folder with no check as not covered', async (t) => {
  const { open } = await threeFolders(t);
  const { writeUpdate, takeUpdates } = await import('../../src/server/updates.js');
  const ctx = open();
  writeUpdate(ctx.projectDir, { feature: ctx.featureId, order: 'form', status: 'done', did: 'Built it.', folders: 'API, Docs', by: 'Codex' });
  assert.ok(takeUpdates(ctx.projectDir, ctx.featureId));
  const review = await runChecks(open(), { trigger: 'outside' });
  assert.deepEqual(where(review.checks), [['iOS app', 'test', true], ['API', 'test', true]], 'the web app was not named, so its check does not run');
  assert.deepEqual(review.uncovered, ['Docs']);
});

// PL-083 review: a folder named in another case is that folder; a name no folder has runs every folder's checks.
test('an update naming a folder in another case counts as that folder', async (t) => {
  const { open } = await threeFolders(t);
  const { writeUpdate, takeUpdates } = await import('../../src/server/updates.js');
  const ctx = open();
  writeUpdate(ctx.projectDir, { feature: ctx.featureId, order: 'form', status: 'done', folders: 'api, docs', by: 'Codex' });
  takeUpdates(ctx.projectDir, ctx.featureId);
  const review = await runChecks(open(), { trigger: 'outside' });
  assert.deepEqual(where(review.checks), [['iOS app', 'test', true], ['API', 'test', true]]);
  assert.deepEqual(review.uncovered, ['Docs']);
  assert.equal(review.unknown_folders, undefined);
});

test('an update naming a folder the project lacks runs every folder\'s checks and says so in Review', async (t) => {
  const { open } = await threeFolders(t);
  const { writeUpdate, takeUpdates } = await import('../../src/server/updates.js');
  const ctx = open();
  writeUpdate(ctx.projectDir, { feature: ctx.featureId, order: 'form', status: 'done', folders: 'Docs, Backend', by: 'Codex' });
  takeUpdates(ctx.projectDir, ctx.featureId);
  const review = await runChecks(open(), { trigger: 'outside' });
  assert.deepEqual(where(review.checks), [['iOS app', 'test', true], ['API', 'test', true], ['Web', 'test', true]]);
  assert.deepEqual(review.unknown_folders, ['Backend']);
  assert.deepEqual(review.uncovered, ['Docs'], 'a known name still counts');
  assert.deepEqual(JSON.parse(readOut(open(), 'review.json')).unknown_folders, ['Backend']);
});
