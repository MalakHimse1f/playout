// Adopting existing folders with consent first (PL-056), through the web server on throwaway Git repositories:
// reading changes nothing, structure and import are asked apart, only clearly unstarted items are offered, the Mac
// makes every change, Undo puts every folder back, and a recovery commit is made only on its own consent.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { isLightItem, parseBacklog } from '../../src/core/backlog.js';
import { itemKey, recoveryCommitNote } from '../../src/core/adopt.js';
import { adoptHttpPackage } from '../../src/server/adopt.js';
import { tempDir, write } from '../server/helpers.js';
import { call, listen, serve } from './helpers.test.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

function repo(parent, name, files) {
  const dir = path.join(parent, name);
  fs.mkdirSync(dir);
  write(dir, files);
  git(dir, 'init', '-q');
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'user.email', 'test@example.invalid');
  git(dir, 'config', 'commit.gpgsign', 'false');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'start');
  return dir;
}

/** Every file in a folder, .git included, with the SHA-256 of its bytes: a change to any byte shows. */
function snapshot(dir) {
  const out = {};
  const walk = (at) => {
    for (const e of fs.readdirSync(at, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(at, e.name);
      if (e.isDirectory()) { out[`${path.relative(dir, full)}/`] = 'dir'; walk(full); } else out[path.relative(dir, full)] = createHash('sha256').update(fs.readFileSync(full)).digest('hex');
    }
  };
  walk(dir);
  return out;
}
const status = (dir) => git(dir, 'status', '--porcelain', '--untracked-files=all');

const APP = {
  'ROADMAP.md': '# Roadmap\n\n## Next\n\n- [ ] Add reminders\n  at a time the person picks\n- [ ] Export data\n- [~] Streak view\n- [x] Login\n\n## Sync v2\n\nWe may redo sync.\n',
  'README.md': '# Habits\n\nA habit tracker.\n\n## Open work\n\n- Dark mode\n- Widgets\n',
  'CHANGELOG.md': '# Changelog\n\n## Done\n\n- Login\n',
  'docs/vision.md': '# Vision\n\nWe help people keep habits.\n',
  'src/app.js': 'export const app = 1;\n',
};
const API = {
  'src/sync.ts': 'export function sync() {\n  // TODO: export data\n  return 1;\n}\n',
  'notes/todo.txt': '- Rate limits\n',
};

async function start(t, files = { app: APP, API }, body = {}) {
  const server = await serve(t, { deps: { packages: [adoptHttpPackage] } });
  const parent = tempDir(t);
  const dirs = Object.fromEntries(Object.entries(files).map(([label, content]) => [label, repo(parent, label.toLowerCase(), content)]));
  const before = Object.fromEntries(Object.entries(dirs).map(([label, dir]) => [label, snapshot(dir)]));
  const started = await call(server, 'POST', '/api/adoptions', { body: { name: 'Habits', folders: Object.entries(dirs).map(([label, dir]) => ({ label, path: dir })), ...body } });
  assert.equal(started.status, 200, started.text);
  return { server, dirs, before, view: started.json, id: started.json.id };
}

const post = async (server, id, what, body, options = {}) => {
  const response = await call(server, 'POST', `/api/adoptions/${id}/${what}`, { body, ...options });
  assert.equal(response.status, 200, `${what}: ${response.text}`);
  return response.json;
};
const acceptAll = (server, view) => post(server, view.id, 'decide', { base: view.rev, choices: Object.fromEntries(view.changes.filter((c) => !c.import).map((c) => [c.id, 'accept'])) });

test('Propose settings and structure; reading changes nothing, and moves are never the default', async (t) => {
  const { dirs, before, view } = await start(t);
  assert.equal(view.name, 'Habits');
  assert.equal(view.primary, 'app');
  assert.equal(view.placement, 'primary');
  assert.deepEqual(view.changes.map((c) => [c.id, c.kind, c.label, c.rel]), [
    ['project', 'create', 'app', '.playout/'], ['tracking', 'create', 'app', '.playout/.gitignore'], ['backlog:app', 'create', 'app', 'BACKLOG.md'],
  ]);
  assert.match(view.changes[0].text, /"label": "API",\n\s+"path": "\.\.\/api"/, 'the settings preview names each folder by label, beside the primary as a relative path');
  assert.ok(view.changes.every((c) => c.kind === 'create' && c.decision === null), 'no move or rewrite, nothing accepted yet');
  const files = Object.fromEntries(view.files.map((f) => [`${f.label}:${f.rel}`, f.why]));
  assert.deepEqual(Object.keys(files).sort(), ['API:notes/todo.txt', 'API:src/sync.ts', 'app:CHANGELOG.md', 'app:README.md', 'app:ROADMAP.md', 'app:docs/vision.md']);
  assert.match(files['app:docs/vision.md'], /^No open work found/);
  assert.match(files['app:ROADMAP.md'], /^Read only: 5 items found\. Your file stays as it is\./);
  for (const [label, dir] of Object.entries(dirs)) {
    assert.deepEqual(snapshot(dir), before[label], `${label}: no byte changed, .git included`);
    assert.equal(status(dir), '');
  }
});

test('Structure and import are asked separately; only clearly unstarted items are offered, each exclusion with a reason', async (t) => {
  const { server, dirs, before, view } = await start(t);
  const accepted = await acceptAll(server, view);
  assert.equal(accepted.structureAnswered, true);
  assert.equal(accepted.import.answer, null, 'accepting the structure is not a yes to importing');
  assert.ok(accepted.changes.every((c) => !c.import));
  const yes = await post(server, view.id, 'import', { base: accepted.rev, answer: 'yes' });
  assert.deepEqual(yes.offered.map((o) => [o.title, o.sources.map((s) => `${s.label}:${s.rel}`)]), [
    ['Dark mode', ['app:README.md']], ['Widgets', ['app:README.md']], ['Add reminders', ['app:ROADMAP.md']], ['Export data', ['app:ROADMAP.md', 'API:src/sync.ts']], ['Rate limits', ['API:notes/todo.txt']],
  ]);
  assert.deepEqual(yes.excluded.map((e) => [e.title, e.reason, e.why]), [
    ['Login', 'finished', 'Finished in CHANGELOG.md, ROADMAP.md. Stays where it is.'],
    ['Streak view', 'in-progress', 'In progress in ROADMAP.md. Stays there.'],
    ['Sync v2', 'unclear', 'No state found in its section.'],
  ]);
  for (const [label, dir] of Object.entries(dirs)) assert.deepEqual(snapshot(dir), before[label], 'answering writes nothing to the folders');
});

test('Preview, select, deduplicate; imported items start fresh; everything else stays put; accept some; recovery commit; undo', async (t) => {
  const { server, dirs, before, view } = await start(t);
  // Accept some: the project and its backlog; decline the tracking files.
  let v = await post(server, view.id, 'decide', { base: view.rev, choices: { project: 'accept', tracking: 'decline', 'backlog:app': 'accept' } });
  v = await post(server, view.id, 'import', { base: v.rev, answer: 'yes' });
  v = await post(server, view.id, 'import', { base: v.rev, selected: [itemKey('Add reminders'), itemKey('Export data'), itemKey('Rate limits')] });
  const items = v.changes.filter((c) => c.import);
  assert.deepEqual(items.map((c) => [c.label, c.rel]), [['app', 'work/HA-001/item.md'], ['app', 'work/HA-002/item.md'], ['app', 'work/HA-003/item.md']]);
  assert.match(items[1].text, /Copied from ROADMAP\.md, line 7 in the folder "app"\. The source stays as it is\.\nAlso in src\/sync\.ts, line 2 in the folder "API"\./, 'the duplicate is one item with both sources');
  const heads = Object.fromEntries(Object.entries(dirs).map(([label, dir]) => [label, git(dir, 'rev-parse', 'HEAD').trim()]));

  const done = await post(server, view.id, 'apply', { base: v.rev });
  const app = dirs.app;
  const backlog = parseBacklog(fs.readFileSync(path.join(app, 'BACKLOG.md'), 'utf8'));
  assert.deepEqual(backlog.problems, []);
  assert.deepEqual(backlog.rows.map((r) => [r.id, r.title, r.status, r.role]), [['HA-001', 'Add reminders', 'Queued', 'waiting'], ['HA-002', 'Export data', 'Queued', 'waiting'], ['HA-003', 'Rate limits', 'Queued', 'waiting']]);
  for (const id of ['HA-001', 'HA-002', 'HA-003']) {
    assert.deepEqual(fs.readdirSync(path.join(app, 'work', id)), ['item.md'], 'no decisions, no layouts: it starts fresh');
    assert.ok(isLightItem(fs.readFileSync(path.join(app, 'work', id, 'item.md'), 'utf8')));
  }
  assert.ok(fs.existsSync(path.join(app, '.playout', 'playout.json')));
  assert.equal(fs.existsSync(path.join(app, '.playout', '.gitignore')), false, 'the declined change was not made');
  // Every source file, and the API folder, as it was: nothing moved, rewritten, deleted or marked.
  for (const [rel, hash] of Object.entries(before.app)) if (!rel.startsWith('.git')) assert.equal(snapshot(app)[rel], hash, rel);
  assert.deepEqual(snapshot(dirs.API), before.API);
  assert.deepEqual(heads, Object.fromEntries(Object.entries(dirs).map(([label, dir]) => [label, git(dir, 'rev-parse', 'HEAD').trim()])), 'no commit without its own consent');
  // The exclusions stay visible, with the declined items now among them.
  assert.deepEqual(done.excluded.map((e) => [e.title, e.reason]).sort(), [['Add reminders', 'already'], ['Dark mode', 'declined'], ['Export data', 'already'], ['Login', 'finished'], ['Rate limits', 'already'], ['Streak view', 'in-progress'], ['Sync v2', 'unclear'], ['Widgets', 'declined']]);
  assert.equal(done.rounds.length, 1);
  assert.equal(done.project.dir, app);

  // The recovery commit: refused without consent, then one commit of only what Playout made.
  const refused = await call(server, 'POST', `/api/adoptions/${view.id}/commit`, { body: { base: done.rev } });
  assert.equal(refused.status, 400);
  assert.equal(git(app, 'rev-parse', 'HEAD').trim(), heads.app);
  fs.writeFileSync(path.join(app, 'scratch.txt'), 'the owner\'s own work\n');
  const committed = await post(server, view.id, 'commit', { base: done.rev, consent: true });
  assert.equal(committed.commits.length, 1);
  const shown = git(app, 'show', '--name-only', '--format=%s', 'HEAD').trim().split('\n');
  assert.equal(shown[0], 'Adopt Habits into Playout');
  assert.deepEqual(shown.slice(2).sort(), ['.playout/AGENTS.md', '.playout/PROJECT.md', '.playout/playout.json', '.playout/settings-log.jsonl', 'BACKLOG.md', 'work/HA-001/item.md', 'work/HA-002/item.md', 'work/HA-003/item.md']);
  assert.match(status(app), /^\?\? scratch\.txt$/m, 'the owner\'s other work is left out of the commit');
  fs.rmSync(path.join(app, 'scratch.txt'));

  // Undo puts every folder back as it was.
  const undone = await post(server, view.id, 'undo', { base: committed.rev });
  assert.deepEqual(undone.kept, []);
  for (const [rel, hash] of Object.entries(before.app)) if (!rel.startsWith('.git')) assert.equal(snapshot(app)[rel], hash, rel);
  assert.deepEqual(Object.keys(snapshot(app)).filter((r) => !r.startsWith('.git')).sort(), Object.keys(before.app).filter((r) => !r.startsWith('.git')).sort());
  assert.equal(undone.project, null);
  assert.equal((await call(server, 'GET', '/api/projects')).json.length, 0, 'the project is no longer registered');

  // The recovery commit stays in Git after Undo, and the result says so with the commands that drop it. Playout runs
  // none of them; here each is run on a copy to show it leaves Git clean.
  assert.equal(git(app, 'rev-parse', 'HEAD').trim(), committed.commits[0].sha, 'Undo makes and removes no commit');
  const [note] = recoveryCommitNote(undone.rounds.at(-1).commits);
  assert.equal(note.sha, committed.commits[0].sha);
  assert.ok(status(app).trim(), 'Git shows the adopted files as deleted compared with the commit');
  for (const [which, extra] of [['latest', []], ['later', [['commit', '-q', '--allow-empty', '-m', 'after']]]]) {
    const copy = `${app}-${which}`;
    fs.cpSync(app, copy, { recursive: true });
    for (const args of extra) git(copy, ...args);
    const args = note[which].replace(/^git /, '').match(/"[^"]*"|'[^']*'|\S+/g).map((a) => a.replace(/^["']|["']$/g, ''));
    git(copy, ...args);
    assert.equal(status(copy), '', `${note[which]} leaves Git clean`);
    for (const [rel, hash] of Object.entries(before.app)) if (!rel.startsWith('.git')) assert.equal(snapshot(copy)[rel], hash, rel);
  }
});

test('Accept some: postponed changes are offered again later; declined ones are not made', async (t) => {
  const { server, dirs, view } = await start(t);
  let v = await post(server, view.id, 'decide', { base: view.rev, choices: { project: 'accept', tracking: 'postpone', 'backlog:app': 'decline' } });
  v = await post(server, view.id, 'import', { base: v.rev, answer: 'no' });
  v = await post(server, view.id, 'apply', { base: v.rev });
  assert.ok(fs.existsSync(path.join(dirs.app, '.playout', 'playout.json')));
  assert.equal(fs.existsSync(path.join(dirs.app, 'BACKLOG.md')), false);
  assert.equal(fs.existsSync(path.join(dirs.app, '.playout', '.gitignore')), false);
  assert.deepEqual(v.changes.map((c) => [c.id, c.decision]), [['tracking', 'postpone'], ['backlog:app', 'decline']], 'the made change is gone from the plan; the others keep their answer');
  v = await post(server, view.id, 'again', { base: v.rev, what: 'postponed' });
  assert.deepEqual(v.changes.map((c) => [c.id, c.decision]), [['tracking', null], ['backlog:app', 'decline']]);
  v = await post(server, view.id, 'decide', { base: v.rev, choices: { tracking: 'accept' } });
  v = await post(server, view.id, 'apply', { base: v.rev });
  assert.ok(fs.existsSync(path.join(dirs.app, '.playout', '.gitignore')));
  assert.equal(v.rounds.length, 2);
  // Undo all goes back over both rounds.
  await post(server, view.id, 'undo', { base: v.rev });
  assert.equal(fs.existsSync(path.join(dirs.app, '.playout')), false);
  assert.equal(status(dirs.app), '');
});

test('No import: the project is set up with no items, and importing can be offered again later', async (t) => {
  const { server, dirs, view } = await start(t);
  let v = await acceptAll(server, view);
  v = await post(server, view.id, 'import', { base: v.rev, answer: 'no' });
  assert.ok(v.changes.every((c) => !c.import));
  v = await post(server, view.id, 'apply', { base: v.rev });
  assert.deepEqual(parseBacklog(fs.readFileSync(path.join(dirs.app, 'BACKLOG.md'), 'utf8')).rows, []);
  assert.equal(fs.existsSync(path.join(dirs.app, 'work')), false);
  assert.equal(v.import.answer, 'no');
  v = await post(server, view.id, 'again', { base: v.rev, what: 'import' });
  assert.equal(v.import.answer, null);
  v = await post(server, view.id, 'import', { base: v.rev, answer: 'yes' });
  assert.equal(v.offered.length, 5, 'every unstarted item is offered again');
  v = await post(server, view.id, 'import', { base: v.rev, selected: [itemKey('Widgets')] });
  assert.deepEqual(v.changes.map((c) => [c.id, c.kind, c.rel, c.decision]), [['rows:app', 'rewrite', 'BACKLOG.md', null], [`item:${itemKey('Widgets')}`, 'create', 'work/HA-001/item.md', 'accept']], 'adding rows to the backlog that exists now is a rewrite, shown and asked for');
  const rows = v.changes[0];
  assert.deepEqual(rows.diff.filter((l) => l.op !== ' '), [{ op: '+', text: '| [HA-001](work/HA-001/) | Widgets | Enhancement | Queued |' }]);
  // Not accepted: the item needs its row, so nothing is made.
  let skipped = await post(server, view.id, 'apply', { base: v.rev });
  assert.equal(fs.existsSync(path.join(dirs.app, 'work')), false);
  assert.match(skipped.rounds.at(-1).skipped[0].why, /needs BACKLOG\.md, which you did not accept/);
  skipped = await post(server, view.id, 'again', { base: skipped.rev, what: 'import' });
  v = await post(server, view.id, 'import', { base: skipped.rev, answer: 'yes' });
  v = await post(server, view.id, 'import', { base: v.rev, selected: [itemKey('Widgets')] });
  const original = fs.readFileSync(path.join(dirs.app, 'BACKLOG.md'));
  v = await post(server, view.id, 'decide', { base: v.rev, choices: { 'rows:app': 'accept' } });
  v = await post(server, view.id, 'apply', { base: v.rev });
  assert.deepEqual(parseBacklog(fs.readFileSync(path.join(dirs.app, 'BACKLOG.md'), 'utf8')).rows.map((r) => r.id), ['HA-001']);
  await post(server, view.id, 'undo', { base: v.rev });
  assert.equal(fs.existsSync(path.join(dirs.app, 'BACKLOG.md')), false, 'Undo all goes back over every round');
  void original;
});

test('Decline everything: no file changes and Git shows no difference', async (t) => {
  const { server, dirs, before, view } = await start(t);
  let v = await post(server, view.id, 'decide', { base: view.rev, choices: Object.fromEntries(view.changes.map((c) => [c.id, 'decline'])) });
  v = await post(server, view.id, 'import', { base: v.rev, answer: 'no' });
  v = await post(server, view.id, 'apply', { base: v.rev });
  assert.equal(v.project, null);
  for (const [label, dir] of Object.entries(dirs)) {
    assert.deepEqual(snapshot(dir), before[label]);
    assert.equal(status(dir), '');
  }
  assert.equal((await call(server, 'GET', '/api/projects')).json.length, 0);
});

test('Keep originals and undo: a BACKLOG.md of another shape is moved aside byte for byte and moved back', async (t) => {
  const odd = '# Backlog\r\n\r\n- [ ] Dark mode\r\n- [x] Login\r\n';
  const { server, dirs, before, view } = await start(t, { app: { 'BACKLOG.md': odd } });
  assert.deepEqual(view.changes.map((c) => [c.id, c.kind, c.rel, c.to ?? null]), [['project', 'create', '.playout/', null], ['tracking', 'create', '.playout/.gitignore', null], ['move:app', 'move', 'BACKLOG.md', 'BACKLOG.before-playout.md'], ['backlog:app', 'create', 'BACKLOG.md', null]]);
  let v = await acceptAll(server, view);
  v = await post(server, view.id, 'import', { base: v.rev, answer: 'yes' });
  v = await post(server, view.id, 'import', { base: v.rev, selected: [itemKey('Dark mode')] });
  v = await post(server, view.id, 'apply', { base: v.rev });
  assert.equal(fs.readFileSync(path.join(dirs.app, 'BACKLOG.before-playout.md'), 'utf8'), odd, 'the original is kept, unchanged');
  assert.deepEqual(parseBacklog(fs.readFileSync(path.join(dirs.app, 'BACKLOG.md'), 'utf8')).rows.map((r) => r.title), ['Dark mode']);
  await post(server, view.id, 'undo', { base: v.rev });
  assert.deepEqual(snapshot(dirs.app), before.app);
});

test('Undo never overwrites a newer file, and a file changed after reading stops every write', async (t) => {
  const { server, dirs, view } = await start(t);
  let v = await acceptAll(server, view);
  v = await post(server, view.id, 'import', { base: v.rev, answer: 'yes' });
  v = await post(server, view.id, 'import', { base: v.rev, selected: [itemKey('Dark mode')] });
  // Someone writes BACKLOG.md after Playout read the folder: nothing is written.
  fs.writeFileSync(path.join(dirs.app, 'BACKLOG.md'), 'mine\n');
  const stale = await call(server, 'POST', `/api/adoptions/${view.id}/apply`, { body: { base: v.rev } });
  assert.equal(stale.status, 409);
  assert.match(stale.json.error, /BACKLOG\.md is there now/);
  assert.equal(fs.existsSync(path.join(dirs.app, '.playout')), false);
  assert.equal(fs.readFileSync(path.join(dirs.app, 'BACKLOG.md'), 'utf8'), 'mine\n');
  fs.rmSync(path.join(dirs.app, 'BACKLOG.md'));
  v = await post(server, view.id, 'apply', { base: v.rev });
  const item = path.join(dirs.app, 'work', 'HA-001', 'item.md');
  fs.appendFileSync(item, 'More, by an agent.\n');
  const undone = await post(server, view.id, 'undo', { base: v.rev });
  assert.deepEqual(undone.kept.map((k) => k.rel), ['work/HA-001/item.md']);
  assert.match(fs.readFileSync(item, 'utf8'), /More, by an agent\./);
  assert.equal(fs.existsSync(path.join(dirs.app, 'BACKLOG.md')), false);
});

test('No planning history: an empty backlog skeleton is offered and made only after approval', async (t) => {
  const { server, dirs, before, view } = await start(t, { app: { 'src/main.swift': 'print(1)\n' } });
  assert.deepEqual(view.files, []);
  assert.deepEqual(view.offered, []);
  const skeleton = view.changes.find((c) => c.id === 'backlog:app');
  assert.match(skeleton.text, /\| ID \| Title \| Type \| Status \|\n\| --- \| --- \| --- \| --- \|\n$/);
  assert.deepEqual(snapshot(dirs.app), before.app);
  let v = await post(server, view.id, 'decide', { base: view.rev, choices: { project: 'accept', tracking: 'accept', 'backlog:app': 'accept' } });
  v = await post(server, view.id, 'import', { base: v.rev, answer: 'no' });
  await post(server, view.id, 'apply', { base: v.rev });
  assert.equal(fs.readFileSync(path.join(dirs.app, 'BACKLOG.md'), 'utf8'), skeleton.text);
});

function checker(t, dir) {
  const copy = path.join(tempDir(t), 'check');
  fs.cpSync(dir, copy, { recursive: true, filter: (src) => !src.includes(`${path.sep}.git`) });
  fs.mkdirSync(path.join(copy, 'work'), { recursive: true });
  fs.mkdirSync(path.join(copy, 'src', 'core'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'work', 'check.mjs'), path.join(copy, 'work', 'check.mjs'));
  fs.copyFileSync(path.join(ROOT, 'src', 'core', 'backlog.js'), path.join(copy, 'src', 'core', 'backlog.js'));
  const run = spawnSync(process.execPath, [path.join(copy, 'work', 'check.mjs')], { encoding: 'utf8' });
  return { ok: run.status === 0, out: run.stdout + run.stderr };
}

test('Several folders: one primary backlog, then a backlog per repository; each layout passes the checker', async (t) => {
  for (const placement of ['primary', 'each']) {
    const { server, dirs, view } = await start(t, { app: APP, API }, { placement });
    let v = await acceptAll(server, view);
    v = await post(server, view.id, 'import', { base: v.rev, answer: 'yes' });
    v = await post(server, view.id, 'import', { base: v.rev, selected: v.offered.map((o) => o.key) });
    v = await post(server, view.id, 'apply', { base: v.rev });
    const ids = (dir) => (fs.existsSync(path.join(dir, 'BACKLOG.md')) ? parseBacklog(fs.readFileSync(path.join(dir, 'BACKLOG.md'), 'utf8')).rows.map((r) => r.id) : null);
    if (placement === 'primary') {
      assert.deepEqual(ids(dirs.app), ['HA-001', 'HA-002', 'HA-003', 'HA-004', 'HA-005']);
      assert.equal(ids(dirs.API), null, 'one backlog for all folders');
    } else {
      assert.deepEqual([ids(dirs.app), ids(dirs.API)], [['AP-001', 'AP-002', 'AP-003', 'AP-004'], ['AP-001']], 'each folder holds its own items; labels tell the two AP-001 apart');
      assert.equal(fs.existsSync(path.join(dirs.API, '.playout')), false, 'one .playout/, in the primary folder');
    }
    for (const dir of Object.values(dirs)) {
      if (!fs.existsSync(path.join(dir, 'BACKLOG.md'))) continue;
      const result = checker(t, dir);
      assert.ok(result.ok, `${placement} ${dir}: ${result.out}`);
    }
  }
});

test('Same on desktop and phone: two clients, one proposal; the Mac makes the change and both see it', async (t) => {
  const { server, dirs, view } = await start(t);
  const desktop = (await call(server, 'GET', '/api/me')).cookie;
  const phone = (await call(server, 'GET', '/api/me')).cookie;
  assert.notEqual(desktop, phone);
  const onDesktop = listen(t, server, '', { cookie: desktop });
  const onPhone = listen(t, server, '', { cookie: phone });
  await Promise.all([onDesktop.opened, onPhone.opened]);
  // The phone accepts the structure; the desktop hears it and reads the same proposal.
  const fromPhone = await post(server, view.id, 'decide', { base: view.rev, choices: { project: 'accept', tracking: 'accept', 'backlog:app': 'accept' } }, { cookie: phone });
  await onDesktop.until((events) => events.find((e) => e.event === 'adoption' && e.data.rev === fromPhone.rev), 'the desktop hears the phone');
  const seen = (await call(server, 'GET', `/api/adoptions/${view.id}`, { cookie: desktop })).json;
  assert.deepEqual(seen, fromPhone);
  // The desktop, still on the older version, is refused; then answers from the latest.
  const late = await call(server, 'POST', `/api/adoptions/${view.id}/decide`, { cookie: desktop, body: { base: view.rev, choices: { project: 'decline' } } });
  assert.equal(late.status, 409);
  let v = await post(server, view.id, 'import', { base: seen.rev, answer: 'no' }, { cookie: desktop });
  v = await post(server, view.id, 'apply', { base: v.rev }, { cookie: desktop });
  await onPhone.until((events) => events.find((e) => e.event === 'adoption' && e.data.rev === v.rev), 'the phone hears the change made on the Mac');
  assert.deepEqual((await call(server, 'GET', `/api/adoptions/${view.id}`, { cookie: phone })).json, v);
  assert.ok(fs.existsSync(path.join(dirs.app, 'BACKLOG.md')));
});

test('a visitor cannot read or answer a proposal: folder paths and writes are the owner\'s', async (t) => {
  const { server, view } = await start(t);
  const read = await call(server, 'GET', `/api/adoptions/${view.id}`, { remote: '192.168.1.44' });
  assert.ok([401, 403].includes(read.status), read.text);
});
