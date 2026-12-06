// PL-093: a feature's work tree can be discarded without merging, a work tree with a part removed by hand is replaced
// whole, and a deleted feature drops its work tree. Only the paths and branch Playout recorded are removed; the
// owner's folder is never touched. Throwaway repositories and a fake agent only.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { outputs, reply } from '../server/helpers.js';
import { markSpace } from '../../src/server/work-trees.js';
import { call, finished, world } from './helpers.test.js';

const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=Sam', '-c', 'user.email=sam@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const writer = async (opts) => {
  for (const order of opts.about.orders) {
    fs.mkdirSync(path.join(opts.cwd, 'app'), { recursive: true });
    fs.writeFileSync(path.join(opts.cwd, 'app', `${order}.swift`), `// ${order}\n`);
  }
  return reply(outputs.build);
};

/** A copy of a feature's folder as the feature "other": the copy's record names itself. */
function asOther(from, to) {
  fs.cpSync(from, to, { recursive: true });
  const file = path.join(to, 'record.json');
  fs.writeFileSync(file, `${JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), id: 'other' }, null, 2)}
`);
}

const commitAll = (dir) => {
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'add', '--all');
  git(dir, 'commit', '-q', '-m', 'start');
};

async function built(t, over = {}, files) {
  const w = await world(t, { ready: true, script: { build: writer }, over: { review: { after_build: false }, ...over }, files });
  return w;
}

const build = async (w, orders = ['form']) => {
  const job = await finished(w.server, (await call(w.server, 'POST', `${w.base}/build`, { body: { orders } })).json.job.id);
  assert.equal(job.state, 'done', job.error);
  return job;
};
const shown = async (w) => (await call(w.server, 'GET', `${w.base}/build/work-tree`)).json.workTree;
const info = async (w) => (await call(w.server, 'GET', `${w.base}/build/discard`)).json.discard;
const discard = (w) => call(w.server, 'POST', `${w.base}/build/discard`, { body: { confirm: true } });
const spaceFile = (w) => path.join(process.env.PLAYOUT_HOME, 'state', w.p, 'features', w.f, 'work-tree.json');
const branches = (dir) => git(dir, 'branch', '--list', 'playout/*', '--format=%(refname:short)');
const trees = (dir) => git(dir, 'worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).length;

test('Discard a feature\'s work tree: its work tree and branch are removed and the owner\'s folder is unchanged', async (t) => {
  const w = await built(t);
  commitAll(w.dir);
  fs.writeFileSync(path.join(w.dir, 'mine.txt'), 'only mine\n'); // the owner's own work in progress
  await build(w);
  const before = { head: git(w.dir, 'rev-parse', 'HEAD'), status: git(w.dir, 'status', '--porcelain', '--', '.', ':(exclude).playout') };
  const tree = await shown(w);
  assert.equal(tree.discard, undefined, 'the page does not look through the work tree; the dialog does');
  const what = await info(w);
  assert.ok(what && !what.why, what?.why);

  const unconfirmed = await call(w.server, 'POST', `${w.base}/build/discard`, { body: {} });
  assert.equal(unconfirmed.status, 400);
  assert.ok(fs.existsSync(tree.parts[0].tree), 'nothing goes without a confirmation');

  const done = await call(w.server, 'POST', `${w.base}/build/discard`, { body: { confirm: true } });
  assert.equal(done.status, 200, done.text);
  assert.equal(done.json.branch, tree.branch);
  assert.equal(fs.existsSync(tree.parts[0].tree), false);
  assert.equal(branches(w.dir), '');
  assert.equal(trees(w.dir), 1, 'only the owner\'s checkout is left');
  assert.equal(git(w.dir, 'rev-parse', 'HEAD'), before.head);
  assert.equal(git(w.dir, 'status', '--porcelain', '--', '.', ':(exclude).playout'), before.status);
  assert.equal(fs.readFileSync(path.join(w.dir, 'mine.txt'), 'utf8'), 'only mine\n');
  assert.equal(await shown(w), null);
});

test('a discard names the build\'s uncommitted changes and refuses ones made outside Playout since', async (t) => {
  const w = await built(t);
  commitAll(w.dir);
  await build(w);
  const tree = (await shown(w)).parts[0].tree;
  // Another harness edits the work tree after the build.
  fs.writeFileSync(path.join(tree, 'outside.txt'), 'someone else\n');
  assert.match((await info(w)).why, /changed outside Playout since its last build or review: outside\.txt/);
  const refused = await call(w.server, 'POST', `${w.base}/build/discard`, { body: { confirm: true } });
  assert.equal(refused.status, 409);
  assert.match(refused.json.error, /Nothing was discarded/);
  assert.equal(fs.readFileSync(path.join(tree, 'outside.txt'), 'utf8'), 'someone else\n');

  // Once Playout's own run ends with that file there (a review's fix round, say), it is the build's: named, then lost.
  markSpace(w.dir, w.f);
  assert.deepEqual((await info(w)).parts[0].changes, ['outside.txt']);
  const done = await call(w.server, 'POST', `${w.base}/build/discard`, { body: { confirm: true } });
  assert.equal(done.status, 200, done.text);
  assert.deepEqual(done.json.parts[0].changes, ['outside.txt']);
  assert.equal(fs.existsSync(tree), false);
});

test('a work tree removed by hand is replaced whole: the next build removes its branch', async (t) => {
  const w = await built(t);
  commitAll(w.dir);
  await build(w, ['form']);
  const old = await shown(w);
  const tip = git(w.dir, 'rev-parse', old.branch);
  fs.rmSync(old.parts[0].tree, { recursive: true, force: true });
  await build(w, ['history']);
  const now = await shown(w);
  assert.equal(branches(w.dir), now.branch, 'one playout branch');
  assert.equal(git(w.dir, 'branch', '--all', '--contains', tip), '', 'the old branch is gone');
  assert.equal(trees(w.dir), 2);
});

test('a multi-repository work tree with one part removed by hand removes its other parts and branch before a new one', async (t) => {
  const w = await built(t, { repo: undefined, folders: [{ label: 'web', path: 'web' }, { label: 'api', path: 'api' }] }, { 'web/index.html': '<p>hi</p>\n', 'api/main.js': '// api\n' });
  for (const dir of ['web', 'api']) commitAll(path.join(w.dir, dir));
  await build(w, ['form']);
  const old = await shown(w);
  assert.equal(old.parts.length, 2);
  const [web, api] = ['web', 'api'].map((label) => old.parts.find((p) => p.label === label));
  const marker = path.join(api.tree, 'old-part.txt');
  fs.writeFileSync(marker, 'left by the old build\n');
  markSpace(w.dir, w.f);
  fs.rmSync(web.tree, { recursive: true, force: true });
  await build(w, ['history']);
  const now = await shown(w);
  assert.equal(fs.existsSync(marker), false, 'the part that stayed was removed');
  for (const dir of ['web', 'api']) {
    assert.equal(branches(path.join(w.dir, dir)), now.branch);
    assert.equal(trees(path.join(w.dir, dir)), 2);
  }
});

test('a deleted feature drops its work tree at the next build in the project', async (t) => {
  const w = await built(t);
  fs.writeFileSync(path.join(w.dir, '.gitignore'), '.playout/\n'); // the feature lives only in the folder
  commitAll(w.dir);
  await build(w);
  const tree = (await shown(w)).parts[0].tree;
  const record = path.join(w.dir, '.playout', 'features', w.f);
  const kept = path.join(path.dirname(w.dir), `${path.basename(w.dir)}-kept`);
  fs.cpSync(record, kept, { recursive: true });
  t.after(() => fs.rmSync(kept, { recursive: true, force: true }));
  fs.rmSync(record, { recursive: true }); // the feature is deleted
  // Another feature builds: here a copy of the same one, under its own id, stands in for it. A copy that still names
  // the deleted feature would be that feature in a renamed folder, which keeps its work tree (PL-151).
  asOther(kept, path.join(w.dir, '.playout', 'features', 'other'));
  const other = `/api/projects/${w.p}/features/other`;
  const job = await finished(w.server, (await call(w.server, 'POST', `${other}/build`, { body: { orders: ['form'] } })).json.job.id);
  assert.equal(job.state, 'done', job.error);
  assert.equal(fs.existsSync(tree), false, 'the deleted feature\'s work tree is gone');
  assert.equal(trees(w.dir), 2, 'only the owner\'s checkout and the other feature\'s work tree');
});

test('the Discard button and its dialog are on the Ready to merge area', () => {
  const source = fs.readFileSync(new URL('../../src/web/js/backlog/merge.js', import.meta.url), 'utf8');
  assert.match(source, /'Discard'\);/);
  assert.match(source, /Your folder, branch and files are not touched\./);
});

test('a feature only on another branch keeps its work tree', async (t) => {
  const w = await built(t);
  commitAll(w.dir); // the feature's record is committed on main
  await build(w);
  const tree = (await shown(w)).parts[0].tree;
  // The owner switches to a branch without the feature.
  git(w.dir, 'checkout', '-q', '-b', 'side');
  git(w.dir, 'rm', '-r', '-q', '--cached', `.playout/features/${w.f}`);
  git(w.dir, 'commit', '-q', '-m', 'no feature here');
  const kept = path.join(path.dirname(w.dir), `${path.basename(w.dir)}-kept`);
  fs.renameSync(path.join(w.dir, '.playout', 'features', w.f), kept);
  asOther(kept, path.join(w.dir, '.playout', 'features', 'other'));
  t.after(() => fs.rmSync(kept, { recursive: true, force: true }));
  const other = `/api/projects/${w.p}/features/other`;
  const job = await finished(w.server, (await call(w.server, 'POST', `${other}/build`, { body: { orders: ['form'] } })).json.job.id);
  assert.equal(job.state, 'done', job.error);
  assert.ok(fs.existsSync(tree), 'main still has the feature, so its work tree stays');
});

test('a commit made in the work tree outside Playout refuses the discard and names its files', async (t) => {
  const w = await built(t);
  commitAll(w.dir);
  await build(w);
  const { branch, parts: [{ tree }] } = await shown(w);
  fs.writeFileSync(path.join(tree, 'theirs.txt'), 'committed by another harness\n');
  git(tree, 'add', 'theirs.txt');
  git(tree, 'commit', '-q', '-m', 'Another harness');
  assert.match((await info(w)).why, /changed outside Playout.*theirs\.txt/);
  const refused = await discard(w);
  assert.equal(refused.status, 409);
  assert.match(refused.json.error, /theirs\.txt\. Nothing was discarded/);
  assert.ok(fs.existsSync(tree));
  assert.equal(branches(w.dir), branch);
});

test('a work tree removed by hand after a commit outside Playout stops the next build and keeps its branch', async (t) => {
  const w = await built(t);
  commitAll(w.dir);
  await build(w, ['form']);
  const old = await shown(w);
  const tree = old.parts[0].tree;
  fs.writeFileSync(path.join(tree, 'theirs.txt'), 'committed by another harness\n');
  git(tree, 'add', 'theirs.txt');
  git(tree, 'commit', '-q', '-m', 'Another harness');
  const tip = git(tree, 'rev-parse', 'HEAD');
  fs.rmSync(tree, { recursive: true, force: true });
  const job = await finished(w.server, (await call(w.server, 'POST', `${w.base}/build`, { body: { orders: ['history'] } })).json.job.id);
  assert.notEqual(job.state, 'done');
  assert.match(JSON.stringify(job), /could not be cleared.*theirs\.txt/);
  assert.equal(git(w.dir, 'rev-parse', old.branch), tip, 'the branch and its commit are kept');
});

test('a discard reaches only this feature\'s own work tree and playout branch', async (t) => {
  const w = await built(t);
  commitAll(w.dir);
  await build(w);
  const saved = fs.readFileSync(spaceFile(w), 'utf8');
  const edit = (change) => fs.writeFileSync(spaceFile(w), JSON.stringify(change(JSON.parse(saved))));
  const elsewhere = path.join(path.dirname(w.dir), `${path.basename(w.dir)}-elsewhere`);
  fs.mkdirSync(elsewhere);
  t.after(() => fs.rmSync(elsewhere, { recursive: true, force: true }));
  for (const change of [
    (s) => ({ ...s, parts: s.parts.map((p) => ({ ...p, tree: elsewhere })) }), // outside the work trees home
    (s) => ({ ...s, parts: s.parts.map((p) => ({ ...p, tree: w.dir })) }), // the owner's own folder
    (s) => ({ ...s, parts: s.parts.map((p) => ({ ...p, tree: p.tree.replace(`${w.f}-`, 'other-feature-') })) }), // another feature's
    (s) => ({ ...s, branch: 'main' }), // not a playout branch
  ]) {
    edit(change);
    const refused = await discard(w);
    assert.equal(refused.status, 409, refused.text);
    assert.match(refused.json.error, /not one Playout made for this feature/);
  }
  assert.ok(fs.existsSync(elsewhere));
  assert.ok(git(w.dir, 'rev-parse', '--verify', '-q', 'main'), 'main is still there');
  assert.equal(trees(w.dir), 2);
});

test('a work tree Playout cannot reach (its drive gone) is not let go: no prune, no branch deleted', async (t) => {
  const w = await built(t);
  commitAll(w.dir);
  await build(w);
  const { branch, parts: [{ tree }] } = await shown(w);
  const away = `${path.dirname(tree)}-away`;
  fs.renameSync(path.dirname(tree), away); // as if the drive were unmounted
  const refused = await discard(w);
  fs.renameSync(away, path.dirname(tree));
  assert.equal(refused.status, 409);
  assert.match(refused.json.error, /cannot reach.*drive connected\? Nothing was discarded/);
  assert.equal(branches(w.dir), branch);
  assert.equal(trees(w.dir), 2);
});
