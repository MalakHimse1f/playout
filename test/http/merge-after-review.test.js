// PL-094: merge back merges only what the review saw. Edits made in the work tree after the review passed (another
// harness, an agent, a person) are named before anything merges, and need a new review or the owner's confirmation.
// Throwaway repositories and fake agents only.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { localFeatureDir } from '../../src/server/store.js';
import { outputs, reply } from '../server/helpers.js';
import { call, finished, world } from './helpers.test.js';

const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=Sam', '-c', 'user.email=sam@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const writer = async (opts) => {
  for (const order of opts.about.orders) {
    fs.mkdirSync(path.join(opts.cwd, 'app'), { recursive: true });
    fs.writeFileSync(path.join(opts.cwd, 'app', `${order}.swift`), `// ${order}\n`);
  }
  return reply(outputs.build);
};

/** A feature built in its own work tree and reviewed: ready to merge. */
async function ready(t) {
  const w = await world(t, { ready: true, script: { build: writer }, over: { checks: { test: 'node tools/test.mjs' }, review: { after_build: false, rounds: 0 } }, files: { 'tools/test.mjs': '' } });
  git(w.dir, 'init', '-q', '-b', 'main');
  git(w.dir, 'add', '--all');
  git(w.dir, 'commit', '-q', '-m', 'start');
  const orders = (await call(w.server, 'GET', w.base)).json.record.stage.plan.orders.map((o) => o.id);
  const build = await finished(w.server, (await call(w.server, 'POST', `${w.base}/build`, { body: { orders } })).json.job.id);
  assert.equal(build.state, 'done', build.error);
  const after = (await call(w.server, 'GET', w.base)).json.record;
  for (const o of after.stage.plan.orders.filter((x) => after.orders[x.id]?.state !== 'done')) {
    assert.equal((await call(w.server, 'POST', `${w.base}/op`, { body: { op: 'setOrderState', args: [o.id, 'done'] } })).status, 200);
  }
  await review(w);
  const shown = (await call(w.server, 'GET', `${w.base}/build/work-tree`)).json;
  assert.equal(shown.ready, true, shown.why);
  assert.deepEqual(shown.workTree.unreviewed, [], 'nothing changed since the review');
  return { ...w, tree: shown.workTree.parts[0].tree };
}

async function review(w) {
  const job = await finished(w.server, (await call(w.server, 'POST', `${w.base}/review`, {})).json.job.id);
  assert.equal(job.state, 'done', job.error);
}

/** Another harness at work in the work tree after the review: a changed file, a new one, and a commit of its own. */
function editLater(tree) {
  fs.appendFileSync(path.join(tree, 'app', 'history.swift'), '// later\n');
  fs.writeFileSync(path.join(tree, 'extra.txt'), 'not reviewed\n');
  fs.writeFileSync(path.join(tree, 'committed.txt'), 'committed later\n');
  git(tree, 'add', 'committed.txt');
  git(tree, 'commit', '-q', '-m', 'Another harness', '--', 'committed.txt');
}

test('edits made after the review are named before anything merges, and merge only once the owner confirms them', async (t) => {
  const { dir, server, base, tree } = await ready(t);
  editLater(tree);
  const main = git(dir, 'rev-parse', 'main');

  const { workTree } = (await call(server, 'GET', `${base}/build/work-tree`)).json;
  assert.deepEqual(workTree.unreviewed, [{ label: workTree.parts[0].label, files: ['app/history.swift', 'committed.txt', 'extra.txt'] }]);
  assert.ok(workTree.seen);

  const refused = await call(server, 'POST', `${base}/build/merge`, { body: { confirm: true } });
  assert.equal(refused.status, 409, refused.text);
  assert.match(refused.json.error, /^Changed since the review: app\/history\.swift, committed\.txt, extra\.txt\. Nothing was merged\./);
  assert.equal(git(dir, 'rev-parse', 'main'), main, 'nothing merged');
  assert.ok(fs.existsSync(tree));
  assert.equal(fs.readFileSync(path.join(tree, 'extra.txt'), 'utf8'), 'not reviewed\n', 'the later edits are left where they are');

  const merged = await call(server, 'POST', `${base}/build/merge`, { body: { confirm: true, seen: workTree.seen } });
  assert.equal(merged.status, 200, merged.text);
  assert.equal(git(dir, 'show', 'main:extra.txt'), 'not reviewed');
  assert.ok(git(dir, 'log', '--format=%s', 'main').includes('Playout: changes from the review, and changes after it the owner confirmed'));
});

test('a confirmation covers only the changes it was shown', async (t) => {
  const { dir, server, base, tree } = await ready(t);
  editLater(tree);
  const { seen } = (await call(server, 'GET', `${base}/build/work-tree`)).json.workTree;
  fs.writeFileSync(path.join(tree, 'after-the-dialog.txt'), 'later still\n');
  const main = git(dir, 'rev-parse', 'main');
  const refused = await call(server, 'POST', `${base}/build/merge`, { body: { confirm: true, seen } });
  assert.equal(refused.status, 409, refused.text);
  assert.match(refused.json.error, /after-the-dialog\.txt/);
  assert.equal(git(dir, 'rev-parse', 'main'), main);
});

test('a new review takes the later edits in, and the merge needs no further confirmation', async (t) => {
  const w = await ready(t);
  fs.writeFileSync(path.join(w.tree, 'extra.txt'), 'reviewed now\n');
  assert.equal((await call(w.server, 'GET', `${w.base}/build/work-tree`)).json.workTree.unreviewed.length, 1);
  await review(w);
  const { workTree, ready: ok } = (await call(w.server, 'GET', `${w.base}/build/work-tree`)).json;
  assert.equal(ok, true);
  assert.deepEqual(workTree.unreviewed, []);
  const merged = await call(w.server, 'POST', `${w.base}/build/merge`, { body: { confirm: true } });
  assert.equal(merged.status, 200, merged.text);
  assert.equal(git(w.dir, 'show', 'main:extra.txt'), 'reviewed now');
  assert.ok(git(w.dir, 'log', '--format=%s', 'main').includes('Playout: changes from the review'));
});

test('an edit made during the merge itself is not merged and not deleted', async (t) => {
  const { dir, server, base, tree } = await ready(t);
  editLater(tree);
  const { seen } = (await call(server, 'GET', `${base}/build/work-tree`)).json.workTree;
  // Another harness writes a file the moment Playout commits what the owner confirmed: after the look, before the merge.
  const hook = path.join(dir, '.git', 'hooks', 'reference-transaction');
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(hook, `#!/bin/sh\n[ "$1" = committed ] && [ ! -e "${tree}/during.txt" ] && echo during > "${tree}/during.txt"\nexit 0\n`, { mode: 0o755 });
  const main = git(dir, 'rev-parse', 'main');

  const refused = await call(server, 'POST', `${base}/build/merge`, { body: { confirm: true, seen } });
  assert.equal(refused.status, 409, refused.text);
  assert.match(refused.json.error, /^Changed during the merge: during\.txt\. Nothing was merged\./);
  assert.equal(git(dir, 'rev-parse', 'main'), main, 'nothing merged');
  assert.equal(fs.readFileSync(path.join(tree, 'during.txt'), 'utf8'), 'during\n', 'the late edit is kept');
  fs.rmSync(hook);

  // What the owner confirmed is committed as it was shown; only the late file is named now.
  const { workTree } = (await call(server, 'GET', `${base}/build/work-tree`)).json;
  assert.deepEqual(workTree.unreviewed.map((u) => u.files), [['during.txt']]);
  assert.equal(git(tree, 'show', 'HEAD:extra.txt'), 'not reviewed');
  assert.throws(() => git(tree, 'show', 'HEAD:during.txt'));
});

test('a work tree reviewed before Playout kept a record is not merged until the owner confirms', async (t) => {
  const { dir, server, base, f } = await ready(t);
  const record = path.join(localFeatureDir(dir, f), 'work-tree.json');
  const space = JSON.parse(fs.readFileSync(record, 'utf8'));
  assert.ok(space.parts.every((p) => p.reviewed));
  for (const p of space.parts) delete p.reviewed;
  fs.writeFileSync(record, JSON.stringify(space));

  const { workTree } = (await call(server, 'GET', `${base}/build/work-tree`)).json;
  assert.deepEqual(workTree.unreviewed.map((u) => u.files), [null]);
  const main = git(dir, 'rev-parse', 'main');
  const refused = await call(server, 'POST', `${base}/build/merge`, { body: { confirm: true } });
  assert.equal(refused.status, 409, refused.text);
  assert.match(refused.json.error, /Playout has no record of what the review saw/);
  assert.equal(git(dir, 'rev-parse', 'main'), main);
  const merged = await call(server, 'POST', `${base}/build/merge`, { body: { confirm: true, seen: workTree.seen } });
  assert.equal(merged.status, 200, merged.text);
});
