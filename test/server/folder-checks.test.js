// PL-029: each check belongs to a code folder. The first folder has the checks of "checks", as a project with one
// folder always had; another folder has its own under "checks.folders". A build runs the checks of every folder it
// changed, and a changed folder with no check reads as not covered.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { runBuild } from '../../src/server/build.js';
import { runPipeline } from '../../src/server/pipeline.js';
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

  // Playout ran the API's check in the API folder; the web app was not changed, so its check did not run.
  const [last] = JSON.parse(readOut(open(), 'out/builds.json')).slice(-1);
  assert.equal(last.checks_run_by, 'Playout');
  assert.deepEqual(where(last.checks[0]), [['iOS app', 'test', true], ['API', 'test', true]]);
  assert.equal(ranIn(last.checks[0][1]), fs.realpathSync(api));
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
