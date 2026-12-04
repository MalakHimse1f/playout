// The repository format on the server (docs/REPOSITORY-FORMAT.md sections 6, 7 and 10), on throwaway folders only.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { parseDecision } from '../../src/core/backlog.js';
import { isTrackedProjectFile } from '../../src/core/project-files.js';
import { runPipeline } from '../../src/server/pipeline.js';
import { update } from '../../src/server/stage.js';
import { migrateProject } from '../../src/server/migrate.js';
import { answerItemDecision, linkFeature, readBacklog, readItem, revisionOf, setStatus, writeRevised } from '../../src/server/repository.js';
import { readSettingsHistory, recoverSettings, settingsRevision } from '../../src/server/settings-log.js';
import { addMetric, addProject, commitTransaction, localDir, playoutHome, readProject, readRecord, saveRecord, withProjectLock } from '../../src/server/store.js';
import { makeFeature, projectFiles, settings, tempDir, useHome, write } from './helpers.js';

const OPEN = (n, title) => `# D-${n}: ${title}\n\nStatus: Open\n\n## Question\n${title}?\n\n## Options\n- A: Yes. Do it.\n- B: No\n\nRecommendation: A. Simpler.\n\n## Answer\n`;
const BACKLOG = (custom = true) => [
  '# Backlog', '', '## How this works', '',
  '- Status is one of Queued, In progress, Needs decision, Done, Installed, Deployed.',
  '- Done, Installed and Deployed are finished.',
  ...(custom ? ['- Custom answers: Choice Other with Own answer.'] : []),
  '', '| ID | Title | Type | Area | Status |', '| --- | --- | --- | --- | --- |',
  '| [SS-040](work/SS-040/) | Coach charts | Enhancement | Coach | Needs decision |',
  '| [SS-042](work/SS-042/) | Streak badge | Bug | | Queued |', '',
].join('\n');

function repo(t, { custom = true } = {}) {
  useHome(t);
  const dir = tempDir(t);
  write(dir, {
    ...projectFiles(),
    'BACKLOG.md': BACKLOG(custom),
    'work/SS-040/item.md': '# SS-040: Coach charts\n\nEnhancement\n',
    'work/SS-040/decisions/D-01.md': OPEN('01', 'Weekly first'),
    'work/SS-040/decisions/D-02.md': OPEN('02', 'Show totals'),
    'work/SS-042/item.md': '# SS-042: Streak badge\n\nBug\n',
  });
  addProject(dir);
  return dir;
}

const file = (dir, rel) => path.join(dir, ...rel.split('/'));
const readRevised = (dir, rel) => revisionOf(fs.readFileSync(file(dir, rel)));
const read = (dir, rel) => fs.readFileSync(file(dir, rel), 'utf8');

test('a backlog and its decisions are read with revisions, and the status follows the last answer', (t) => {
  const dir = repo(t);
  const backlog = readBacklog(dir);
  assert.equal(backlog.revision, revisionOf(fs.readFileSync(file(dir, 'BACKLOG.md'))));
  assert.deepEqual(backlog.rows.map((r) => [r.id, r.status, r.area, r.decisions.map((d) => d.outcome)]), [
    ['SS-040', 'Needs decision', 'Coach', ['open', 'open']], ['SS-042', 'Queued', '', []]]);
  const item = readItem(dir, undefined, 'SS-040');
  const [d1, d2] = item.decisions;
  const first = answerItemDecision(dir, undefined, 'SS-040', 'D-01', { base: d1.revision, choice: 'A', date: '2026-12-04' });
  assert.equal(first.decision.outcome, 'option');
  assert.equal(first.status.changed, false, 'D-02 is still open');
  const own = 'B\n\nDecided: later, says the coach';
  const second = answerItemDecision(dir, undefined, 'SS-040', 'D-02', { base: d2.revision, choice: 'Other', own, date: '2026-12-04' });
  assert.deepEqual(second.status, { changed: true, from: 'Needs decision', to: 'Queued' });
  assert.equal(parseDecision(read(dir, 'work/SS-040/decisions/D-02.md')).answer.own, own);
  assert.equal(read(dir, 'BACKLOG.md'), BACKLOG().replace('| Coach | Needs decision |', '| Coach | Queued |'), 'only that cell changed');
});

test('two answers to one decision: the first wins, the second is refused with the first shown and the draft kept', (t) => {
  const dir = repo(t);
  const [d1] = readItem(dir, undefined, 'SS-040').decisions;
  answerItemDecision(dir, undefined, 'SS-040', 'D-01', { base: d1.revision, choice: 'A', date: '2026-12-04' });
  const kept = read(dir, 'work/SS-040/decisions/D-01.md');
  assert.throws(() => answerItemDecision(dir, undefined, 'SS-040', 'D-01', { base: d1.revision, choice: 'Other', own: 'Mine', date: '2026-12-04' }), (error) => {
    assert.equal(error.status, 409);
    assert.match(error.message, /This changed\. Review the latest version\./);
    assert.equal(error.fields.current.answer.choice, 'A', 'the first answer is shown');
    assert.deepEqual(error.fields.draft, { choice: 'Other', own: 'Mine', note: undefined }, 'the unsaved answer comes back');
    return true;
  });
  assert.equal(read(dir, 'work/SS-040/decisions/D-01.md'), kept, 'the newer file is kept');
});

test('a write based on an older revision is refused and the newer file kept; identical bytes write nothing', (t) => {
  const dir = repo(t);
  const target = file(dir, 'work/SS-042/item.md');
  const base = revisionOf(fs.readFileSync(target));
  fs.writeFileSync(target, '# SS-042: Streak badge\n\nBug\n\nAn editor added this.\n');
  assert.throws(() => writeRevised(dir, target, base, 'mine'), (error) => error.status === 409 && error.fields.current.text.includes('An editor added this.'));
  assert.match(fs.readFileSync(target, 'utf8'), /An editor added this/);
  const now = revisionOf(fs.readFileSync(target));
  const old = new Date(Date.now() - 60_000);
  fs.utimesSync(target, old, old);
  assert.deepEqual(writeRevised(dir, target, now, fs.readFileSync(target, 'utf8')), { revision: now, written: false });
  assert.equal(fs.statSync(target).mtimeMs, old.getTime(), 'a no-op write leaves the time as it was');
});

test('a status cell write checks the old value only, so a row added meanwhile is kept', (t) => {
  const dir = repo(t);
  fs.appendFileSync(file(dir, 'BACKLOG.md'), '');
  const text = read(dir, 'BACKLOG.md').replace('| [SS-042](work/SS-042/) | Streak badge | Bug | | Queued |', '| [SS-042](work/SS-042/) | Streak badge | Bug | | Queued |\n| [SS-043](work/SS-043/) | Added by an agent | Bug | | Queued |');
  fs.writeFileSync(file(dir, 'BACKLOG.md'), text);
  setStatus(dir, undefined, 'SS-042', 'Queued', 'In progress');
  assert.equal(read(dir, 'BACKLOG.md'), text.replace('| Streak badge | Bug | | Queued |', '| Streak badge | Bug | | In progress |'));
  assert.throws(() => setStatus(dir, undefined, 'SS-042', 'Queued', 'Done'), (error) => error.status === 409 && error.fields.current === 'In progress');
  assert.throws(() => setStatus(dir, undefined, 'SS-042', 'In progress', 'Shipped'), (error) => error.status === 400);
});

test('conflict markers, a colliding D-NN and an ID listed twice are shown read only, never written', (t) => {
  const dir = repo(t);
  const [d1, d2] = readItem(dir, undefined, 'SS-040').decisions;
  fs.writeFileSync(file(dir, 'work/SS-040/decisions/D-02.md'), OPEN('01', 'Weekly first'));
  const colliding = readItem(dir, undefined, 'SS-040').decisions;
  assert.deepEqual(colliding.map((d) => d.outcome), ['invalid', 'invalid'], 'two files that say D-01 are a visible conflict');
  assert.throws(() => answerItemDecision(dir, undefined, 'SS-040', 'D-01', { base: d1.revision, choice: 'A', date: '2026-12-04' }), (e) => e.status === 409);
  fs.writeFileSync(file(dir, 'work/SS-040/decisions/D-02.md'), `${OPEN('02', 'Show totals')}<<<<<<< HEAD\nChoice: A\n=======\nChoice: B\n>>>>>>> theirs\n`);
  const marked = readRevised(dir, 'work/SS-040/decisions/D-02.md');
  assert.throws(() => answerItemDecision(dir, undefined, 'SS-040', 'D-02', { base: marked, choice: 'A', date: '2026-12-04' }), (e) => e.status === 409);
  fs.writeFileSync(file(dir, 'work/SS-040/decisions/D-02.md'), OPEN('02', 'Show totals'));
  const twice = `${read(dir, 'BACKLOG.md')}| [SS-040](work/SS-040/) | Coach charts again | Bug | | Queued |\n`;
  fs.writeFileSync(file(dir, 'BACKLOG.md'), twice);
  assert.throws(() => answerItemDecision(dir, undefined, 'SS-040', 'D-02', { base: d2.revision, choice: 'A', date: '2026-12-04' }), (e) => e.status === 409);
  assert.throws(() => setStatus(dir, undefined, 'SS-040', 'Needs decision', 'Queued'), (e) => e.status === 409);
  assert.equal(read(dir, 'BACKLOG.md'), twice);
  assert.equal(read(dir, 'work/SS-040/decisions/D-02.md'), OPEN('02', 'Show totals'));
});

test('without the declaration Playout neither writes Other nor an em dash, and changes nothing', (t) => {
  const dir = repo(t, { custom: false });
  const [d1] = readItem(dir, undefined, 'SS-040').decisions;
  const before = read(dir, 'work/SS-040/decisions/D-01.md');
  assert.throws(() => answerItemDecision(dir, undefined, 'SS-040', 'D-01', { base: d1.revision, choice: 'Other', own: 'B', date: '2026-12-04' }), (e) => e.status === 400);
  assert.throws(() => answerItemDecision(dir, undefined, 'SS-040', 'D-01', { base: d1.revision, choice: 'A', note: 'a \u2014 b', date: '2026-12-04' }), (e) => e.status === 400);
  assert.equal(read(dir, 'work/SS-040/decisions/D-01.md'), before);
});

test('the write lock is exclusive across processes, waits, and clears when stale', (t) => {
  const dir = repo(t);
  const lock = file(dir, '.playout/.write.lock');
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
  const started = Date.now();
  // Held by a live process (this one, as another would): the save waits, then gives up without writing.
  assert.throws(() => setStatus(dir, undefined, 'SS-042', 'Queued', 'Done'), (error) => error.status === 409 && /Another Playout process/.test(error.message));
  assert.ok(Date.now() - started >= 4000);
  assert.match(read(dir, 'BACKLOG.md'), /Streak badge \| Bug \| \| Queued/);
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, at: new Date(Date.now() - 11_000).toISOString() }));
  setStatus(dir, undefined, 'SS-042', 'Queued', 'Done');
  assert.equal(fs.existsSync(lock), false, 'released after the save');
  assert.equal(withProjectLock(dir, () => withProjectLock(dir, () => 'nested')), 'nested', 'a save inside a save does not wait on itself');
});

test('a feature links to one item by label and ID, and an item to one feature', (t) => {
  const dir = repo(t);
  const project = readProject(dir);
  const label = project.folders[0].label;
  const at = new Date().toISOString();
  for (const id of ['charts', 'other']) {
    write(dir, { [`.playout/features/${id}/record.json`]: { v: 1, id, title: id, created: at, updated: at, brief: { text: 'x', size: 'feature' }, stage: {}, facts: {}, choices: {}, comments: [], runs: [] } });
  }
  const who = { by: 'Lane', seat: 'lead' };
  const linked = linkFeature(dir, 'charts', { repo: label, item: 'SS-040' }, who);
  assert.deepEqual(linked.link, { repo: label, item: 'SS-040' });
  assert.equal(JSON.stringify(readRecord(dir, 'charts').link), JSON.stringify({ repo: label, item: 'SS-040' }));
  assert.ok(!read(dir, '.playout/features/charts/record.json').includes(dir), 'no host path in the link');
  assert.throws(() => linkFeature(dir, 'other', { repo: label, item: 'SS-040' }, who), (e) => e.status === 409);
  assert.throws(() => linkFeature(dir, 'other', { repo: label, item: 'SS-099' }, who), (e) => e.status === 404);
  assert.equal(readBacklog(dir).rows[0].feature, 'charts');
  assert.equal(linkFeature(dir, 'charts', null, who).link, undefined);
  assert.equal(read(dir, 'work/SS-040/item.md'), '# SS-040: Coach charts\n\nEnhancement\n', 'the item folder is not edited by the link');
});

// ---------- the version 1 to version 2 move ----------

const hashTree = (root) => {
  const out = {};
  const walk = (rel) => {
    for (const entry of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const next = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(next);
      else {
        const full = path.join(root, next);
        out[next] = `${createHash('sha256').update(fs.readFileSync(full)).digest('hex')} ${fs.statSync(full).mtimeMs}`;
      }
    }
  };
  walk('');
  return out;
};

/** A copy shaped like ShapeShiftr2's .playout: full folder paths everywhere, an old own-answer id, a history that names them. */
function shapeShiftrLike(t) {
  useHome(t);
  const parent = tempDir(t);
  const root = path.join(parent, 'ShapeShiftr2');
  const api = path.join(parent, 'shapeshiftr-api');
  const far = tempDir(t, 'elsewhere-');
  for (const d of [root, api]) fs.mkdirSync(d, { recursive: true });
  const at = '2026-12-01T10:00:00.000Z';
  const record = {
    v: 1, id: 'coach', title: 'Coach', created: at, updated: at, brief: { text: `Read ${root}/App/Coach.swift first.`, size: 'feature' },
    stage: { decisions: { decisions: [{ id: 'chart', title: 'Chart', options: [{ id: 'weekly', title: 'Weekly' }] }] } },
    facts: {}, choices: { chart: { option: 'own', by: 'Lane', at } }, own: { chart: { text: 'B\nkeep both lines', by: 'Lane', seat: 'product', at } },
    comments: [], runs: [{ stage: 'ground', at, ok: true, note: `read ${api}/Sources and ${far}/notes.md` }],
  };
  write(root, {
    '.playout/PROJECT.md': '# ShapeShiftr2\n', '.playout/AGENTS.md': 'rules\n',
    '.playout/playout.json': settings({ name: 'ShapeShiftr2', repo: undefined, folders: [{ label: 'app', path: root }, { label: 'API', path: api }, { label: 'notes', path: far }], checks: {} }),
    '.playout/features/coach/record.json': record,
    '.playout/features/coach/log.jsonl': `${JSON.stringify({ at, by: 'Lane', seat: 'lead', op: 'choose', args: { where: `${root}/App` } })}\n`,
    '.playout/features/coach/out/builds.json': JSON.stringify({ reply: `built in ${root}` }),
  });
  settingsRevision(root); // as Playout before this change kept it: a history whose snapshot names every full path
  assert.ok(read(root, '.playout/settings-log.jsonl').includes(far));
  return { root, api, far, record };
}

test('a version 1 project moves to version 2 without loss, and a second run changes no byte', (t) => {
  const { root, api, far, record } = shapeShiftrLike(t);
  const settingsFile = file(root, '.playout/playout.json');
  assert.equal(JSON.parse(read(root, '.playout/playout.json')).v, 1);
  const moved = readProject(root);
  assert.equal(JSON.parse(read(root, '.playout/playout.json')).v, 2, 'opening moved it');
  assert.deepEqual(JSON.parse(fs.readFileSync(settingsFile, 'utf8')).folders, [{ label: 'app', path: '.' }, { label: 'API', path: '../shapeshiftr-api' }, { label: 'notes' }]);
  assert.deepEqual(JSON.parse(read(root, '.playout/local.json')).folders, { notes: far });
  assert.deepEqual(moved.folders.map((f) => [f.label, f.dir]), [['app', root], ['API', api], ['notes', far]], 'Playout still works with every folder');
  assert.deepEqual(moved.absent, []);

  const after = readRecord(root, 'coach');
  assert.equal(after.brief.text, 'Read app/App/Coach.swift first.');
  assert.equal(after.runs[0].note, 'read API/Sources and notes/notes.md');
  assert.deepEqual(after.choices.chart.option, '_own', 'the old own id is read, not rewritten');
  assert.equal(JSON.parse(read(root, '.playout/features/coach/record.json')).choices.chart.option, 'own');
  assert.equal(after.own.chart.text, record.own.chart.text, 'own words with their line break');
  const log = read(root, '.playout/features/coach/log.jsonl').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(log[0].args.where, 'app/App');
  assert.equal(log.at(-1).op, 'migrate');
  assert.equal(read(root, '.playout/features/coach/out/builds.json'), JSON.stringify({ reply: `built in ${root}` }), 'historical output kept as it was');
  for (const name of ['playout.json', 'settings-log.jsonl', 'features/coach/record.json', 'features/coach/log.jsonl']) {
    const text = read(root, `.playout/${name}`);
    for (const full of [root, api, far]) assert.ok(!text.includes(full), `${name} still names ${full}`);
  }
  const history = readSettingsHistory(root);
  assert.ok(!history.events.some((e) => e.via === 'migrate' || e.via === 'external'), 'the move is no save and no outside change');

  const before = hashTree(path.join(root, '.playout'));
  assert.deepEqual(migrateProject(root), { moved: false, local: [] });
  readProject(root);
  readRecord(root, 'coach');
  assert.deepEqual(hashTree(path.join(root, '.playout')), before, 'opening it again changes nothing');
});

test('a move that fails half way leaves every record as it was', (t) => {
  useHome(t);
  const parent = tempDir(t);
  const root = path.join(parent, 'proj');
  fs.mkdirSync(root);
  const at = '2026-12-01T10:00:00.000Z';
  const good = { v: 1, id: 'a', title: 'A', created: at, updated: at, brief: { text: `in ${root}/x`, size: 'feature' }, stage: {}, facts: {}, choices: {}, comments: [], runs: [] };
  write(root, {
    ...projectFiles({ repo: root }),
    '.playout/features/a/record.json': good,
    '.playout/features/a/log.jsonl': `${JSON.stringify({ at, op: 'x', args: { p: root } })}\n`,
    // A metrics file a move cannot read as JSON: the move stops, and what it wrote before is put back.
    '.playout/features/a/metrics.json': `not json ${root}`,
  });
  const files = ['record.json', 'log.jsonl', 'metrics.json'].map((n) => file(root, `.playout/features/a/${n}`));
  const was = files.map((f) => fs.readFileSync(f, 'utf8'));
  const settingsWas = read(root, '.playout/playout.json');
  assert.throws(() => migrateProject(root));
  assert.deepEqual(files.map((f) => fs.readFileSync(f, 'utf8')), was);
  assert.equal(read(root, '.playout/playout.json'), settingsWas);
  const opened = readProject(root);
  assert.match(opened.moveProblem, /could not be moved to version 2/, 'the project still opens, as it was, and says why');
  assert.deepEqual(files.map((f) => fs.readFileSync(f, 'utf8')), was);
});

test('a settings transaction an older Playout left in .playout/ is replayed once and removed; new ones stay out of the repository', (t) => {
  const dir = repo(t);
  const leftover = path.join(dir, '.playout', '.settings-transaction.json');
  const next = read(dir, '.playout/playout.json').replace('"name"', '"note": "from the leftover",\n  "name"');
  fs.writeFileSync(leftover, JSON.stringify({ files: [['playout.json', next]] }));
  recoverSettings(dir);
  assert.ok(!fs.existsSync(leftover));
  assert.equal(read(dir, '.playout/playout.json'), next);
  assert.ok(!fs.existsSync(path.join(localDir(dir), '.settings-transaction.json')));
  assert.equal(fs.readdirSync(path.join(dir, '.playout')).filter((f) => f.includes('transaction')).length, 0);
});

test('an outside settings change is logged inside the write lock, once, after another process lets go', async (t) => {
  const dir = repo(t);
  const before = settingsRevision(dir);
  const lock = file(dir, '.playout/.write.lock');
  // Another process holds the lock for a moment.
  const other = spawn(process.execPath, ['-e', `const fs = require('node:fs'); fs.writeFileSync(${JSON.stringify(lock)}, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }), { flag: 'wx' }); setTimeout(() => fs.rmSync(${JSON.stringify(lock)}), 600);`]);
  while (!fs.existsSync(lock)) await new Promise((resolve) => setTimeout(resolve, 10));
  let started = Date.now();
  assert.equal(settingsRevision(dir), before, 'a read with nothing to log does not wait');
  assert.ok(Date.now() - started < 400);
  write(dir, { '.playout/playout.json': read(dir, '.playout/playout.json').replace('"name"', '"note": "by hand",\n  "name"') });
  started = Date.now();
  const after = settingsRevision(dir);
  assert.ok(Date.now() - started >= 300, 'logging the outside change waited for the lock');
  assert.notEqual(after, before);
  assert.equal(settingsRevision(dir), after, 'logged once');
  assert.equal(readSettingsHistory(dir).events.filter((e) => e.via === 'external').length, 1);
  await new Promise((resolve) => other.once('exit', resolve));
});

test('a record saved over an edit made outside Playout since it was read is refused, and the edit kept', (t) => {
  const dir = repo(t);
  const at = new Date().toISOString();
  write(dir, { '.playout/features/charts/record.json': { v: 1, id: 'charts', title: 'Charts', created: at, updated: at, brief: { text: 'x', size: 'feature' }, stage: {}, facts: {}, choices: {}, comments: [], runs: [] } });
  const record = readRecord(dir, 'charts');
  // An agent edits the file by hand; the same JSON value, other bytes, is still an edit.
  const edited = read(dir, '.playout/features/charts/record.json').replace('"Charts"', '"Charts by the agent"');
  write(dir, { '.playout/features/charts/record.json': edited });
  const stale = (error) => error.status === 409 && error.message === 'This changed. Review the latest version.';
  assert.throws(() => saveRecord(dir, { ...record, title: 'Mine' }), stale);
  assert.throws(() => commitTransaction(dir, { featureRecord: { id: 'charts', record: { ...record, title: 'Mine' } } }), stale);
  assert.equal(read(dir, '.playout/features/charts/record.json'), edited);
  // Read again, the save goes in; and saving twice in a row needs no read in between.
  const fresh = readRecord(dir, 'charts');
  saveRecord(dir, { ...fresh, updated: new Date().toISOString() });
  saveRecord(dir, { ...fresh, title: 'Charts by both' });
  assert.equal(readRecord(dir, 'charts').title, 'Charts by both');
});

test('no full path and no secret reaches a tracked file: every canonical write goes through one cleaner', async (t) => {
  const { ctx, dir } = await makeFeature(t);
  assert.equal((await runPipeline(ctx, { auto: true })).ok, true);
  const home = playoutHome();
  const key = 'sk-' + 'a'.repeat(24);
  const dirty = `read ${dir}/src/app.js, ${home}/state/x.json and ${os.homedir()}/notes.md; api_key=${key}; Bearer abc.def`;
  update(ctx, (record) => ({ record: { ...record, runs: [...record.runs, { ...record.runs.at(-1), note: dirty }] }, log: { at: new Date().toISOString(), by: 'agent', seat: 'agent', op: 'note', args: { text: dirty } } }));
  addMetric(dir, ctx.featureId, { stage: 'check:build', ok: false, output: dirty });
  commitTransaction(dir, { audit: { op: 'note', reason: dirty, affected: [ctx.featureId] } });
  const record = readRecord(dir, ctx.featureId);
  assert.equal(record.runs.at(-1).note, `read ${readProject(dir).folders[0].label}/src/app.js, $PLAYOUT_HOME/state/x.json and ~/notes.md; api_key=[private]; Bearer [private]`);

  const tracked = [];
  const walk = (rel) => {
    for (const entry of fs.readdirSync(path.join(dir, '.playout', rel), { withFileTypes: true })) {
      const next = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(next);
      else if (isTrackedProjectFile(next)) tracked.push(next);
    }
  };
  walk('');
  assert.ok(tracked.includes(`features/${ctx.featureId}/record.json`) && tracked.includes('audit-log.jsonl') && tracked.includes(`features/${ctx.featureId}/metrics.json`));
  const machine = [dir, home, os.homedir(), fs.realpathSync(os.tmpdir()), os.tmpdir()];
  for (const rel of tracked) {
    const text = fs.readFileSync(path.join(dir, '.playout', rel), 'utf8');
    for (const where of machine) assert.ok(!text.includes(where) && !text.includes(JSON.stringify(where).slice(1, -1)), `${rel} names ${where}`);
    assert.doesNotMatch(text, /sk-a{24}|Bearer abc/, `${rel} holds a secret`);
  }
});
