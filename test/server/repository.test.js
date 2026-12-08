// The repository format on the server (docs/REPOSITORY-FORMAT.md sections 6, 7 and 10), on throwaway folders only.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { parseDecision } from '../../src/core/backlog.js';
import { PROJECT_GITIGNORE, classifyProjectFile, isTrackedProjectFile } from '../../src/core/project-files.js';
import { applyStage, comment, noteChoice, readyCheck, recordFingerprint, scenarios } from '../../src/core/record.js';
import { prepareKitChange } from '../../src/server/component-kits.js';
import { runPipeline } from '../../src/server/pipeline.js';
import { update } from '../../src/server/stage.js';
import { cleanJsonText, migrateProject, sanitizer, splitFolders as splitFoldersOf } from '../../src/server/migrate.js';
import { settingsFolderProblem } from '../../src/server/folders.js';
import { acceptTracking, answerItemDecision, linkDecision, linkFeature, readBacklog, readItem, revisionOf, setStatus, trackingOffer, writeRevised } from '../../src/server/repository.js';
import { commitSettings, prepareSettingsWrite, readSettingsHistory, recoverSettings, settingsRevision } from '../../src/server/settings-log.js';
import { STALE_MESSAGE, addMetric, addProject, commitTransaction, decisionView, newDecisionView, localDir, readAuditLog, playoutHome, readProject, readRecord, recordRevision, saveRecord, withProjectLock, writeCanonical, writeProjectFile } from '../../src/server/store.js';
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

const FULL_BUG = '# SS-042: Streak badge\n\nBug\n\n## Current behavior\n\nStreaks break.\n\n## Desired behavior\n\nThey reset at midnight.\n\n## Definition of done\n\nA streak survives midnight.\n';

function repo(t, { custom = true } = {}) {
  useHome(t);
  const dir = tempDir(t);
  write(dir, {
    ...projectFiles(),
    'BACKLOG.md': BACKLOG(custom),
    'work/SS-040/item.md': '# SS-040: Coach charts\n\nEnhancement\n',
    'work/SS-040/decisions/D-01.md': OPEN('01', 'Weekly first'),
    'work/SS-040/decisions/D-02.md': OPEN('02', 'Show totals'),
    'work/SS-042/item.md': FULL_BUG,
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

test('a status write to a row whose work folder is missing is refused, and an ID listed twice makes the backlog read only', (t) => {
  const dir = repo(t);
  fs.rmSync(file(dir, 'work/SS-042'), { recursive: true });
  const before = read(dir, 'BACKLOG.md');
  assert.throws(() => setStatus(dir, undefined, 'SS-042', 'Queued', 'In progress'), (e) => e.status === 409 && e.fields.reason === 'missing-folder' && /has no folder work\/SS-042\//.test(e.message));
  assert.equal(read(dir, 'BACKLOG.md'), before, 'nothing written');

  write(dir, { 'work/SS-042/item.md': '# SS-042: Streak badge\n\nBug\n', 'BACKLOG.md': before.replace('[SS-042](work/SS-042/)', '[SS-040](work/SS-040/)') });
  const backlog = readBacklog(dir);
  assert.equal(backlog.readOnly, true);
  assert.ok(backlog.problems.includes('BACKLOG.md: SS-040 is listed twice'));
});

test('with no Custom answers declaration, an older "Choice: Other" with no Own answer is unrecognized, shown as written', (t) => {
  const older = (custom) => {
    const dir = repo(t, { custom });
    write(dir, { 'work/SS-040/decisions/D-01.md': OPEN('01', 'Weekly first').replace('Status: Open', 'Status: Decided').replace(/## Answer\n$/, '## Answer\n\nChoice: Other\nDecided: 2026-11-02\n') });
    return readItem(dir, undefined, 'SS-040').decisions[0];
  };
  const plain = older(false);
  assert.equal(plain.outcome, 'unrecognized');
  assert.equal(plain.answer.choice, 'Other');
  assert.deepEqual(plain.problems, []);
  assert.equal(older(true).outcome, 'invalid', 'where custom answers are declared, Other needs its Own answer');
});

test('every canonical save reads its file back: one changed by a writer without the lock right after the rename is a 409 with the file as it is now', (t) => {
  const dir = repo(t);
  const at = new Date().toISOString();
  write(dir, { '.playout/features/charts/record.json': { v: 1, id: 'charts', title: 'charts', created: at, updated: at, brief: { text: 'x', size: 'feature' }, stage: {}, facts: {}, choices: {}, comments: [], runs: [] } });
  const rename = fs.renameSync;
  let intrude = null; // the file a writer without the lock writes over, right after Playout's rename
  t.mock.method(fs, 'renameSync', (from, to) => {
    rename(from, to);
    if (intrude && to === intrude) fs.writeFileSync(to, 'written by someone else\n');
  });
  const changed = (e) => e.status === 409 && e.fields?.reason === 'changed-while-saving' && e.fields.current.text === 'written by someone else\n';
  const record = path.join(dir, '.playout/features/charts/record.json');

  intrude = record;
  assert.throws(() => saveRecord(dir, { ...readRecord(dir, 'charts'), title: 'Saved' }), changed, 'saveRecord');
  fs.writeFileSync(record, `${JSON.stringify({ v: 1, id: 'charts', title: 'charts', created: at, updated: at, brief: { text: 'x', size: 'feature' }, stage: {}, facts: {}, choices: {}, comments: [], runs: [] }, null, 2)}\n`);
  const read1 = readRecord(dir, 'charts');
  assert.throws(() => commitTransaction(dir, { featureRecord: { id: 'charts', record: { ...read1, title: 'Txn' }, base: recordRevision(read1) } }), changed, 'commitTransaction');

  const project = path.join(dir, '.playout/PROJECT.md');
  intrude = project;
  assert.throws(() => writeCanonical(dir, project, 'Mine.\n'), changed, 'writeCanonical');
  fs.writeFileSync(project, '# Project\n');
  const draft = prepareSettingsWrite(dir, { base: settingsRevision(dir) });
  assert.throws(() => commitSettings(dir, draft, new Map([['PROJECT.md', 'My draft.\n']]), { who: { by: 'Lane', seat: 'product', at }, via: 'file' }), changed, 'commitSettings');
  intrude = null;
});

test('a settings file\'s revision is the hash of its bytes, byte order mark included, and a save keeps the mark', (t) => {
  const dir = repo(t);
  const project = path.join(dir, '.playout/PROJECT.md');
  fs.writeFileSync(project, '\uFEFF# Project\n');
  const at = new Date().toISOString();
  const who = { by: 'Lane', seat: 'product', at };
  const marked = settingsRevision(dir);
  // Removing only the mark outside Playout is a newer file: a draft read before it is stale.
  fs.writeFileSync(project, '# Project\n');
  assert.notEqual(settingsRevision(dir), marked);
  assert.throws(() => prepareSettingsWrite(dir, { base: marked }), (e) => e.status === 409);
  assert.equal(fs.readFileSync(project, 'utf8'), '# Project\n');

  fs.writeFileSync(project, '\uFEFF# Project\n');
  const draft = prepareSettingsWrite(dir, { base: settingsRevision(dir) });
  commitSettings(dir, draft, new Map([['PROJECT.md', '# Project\n\nMore.\n']]), { who, via: 'file' });
  assert.equal(fs.readFileSync(project, 'utf8'), '\uFEFF# Project\n\nMore.\n', 'the mark is kept');
  const saved = readSettingsHistory(dir).events.length;
  settingsRevision(dir);
  assert.equal(readSettingsHistory(dir).events.length, saved, 'no outside change is seen after the save');
});

test('a link to the project folder keeps its label in playout.json, so a copy in a folder named otherwise keeps the link', (t) => {
  useHome(t);
  const parent = tempDir(t);
  const dir = path.join(parent, 'coach-app');
  fs.mkdirSync(dir);
  const at = new Date().toISOString();
  write(dir, {
    ...projectFiles({ repo: '.' }),
    'BACKLOG.md': BACKLOG(),
    'work/SS-040/item.md': '# SS-040: Coach charts\n\nEnhancement\n',
    'work/SS-042/item.md': '# SS-042: Streak badge\n\nBug\n',
    '.playout/features/charts/record.json': { v: 1, id: 'charts', title: 'charts', created: at, updated: at, brief: { text: 'x', size: 'feature' }, stage: {}, facts: {}, choices: {}, comments: [], runs: [] },
  });
  addProject(dir);
  const label = readBacklog(dir).repo;
  assert.equal(label, 'coach-app');
  linkFeature(dir, 'charts', { repo: label, item: 'SS-040' }, { by: 'Lane', seat: 'lead' }, { base: recordRevision(readRecord(dir, 'charts')) });
  assert.deepEqual(JSON.parse(read(dir, '.playout/playout.json')).folders, [{ label: 'coach-app', path: '.' }]);

  const copy = path.join(parent, 'coach-app-copy');
  fs.cpSync(dir, copy, { recursive: true });
  assert.equal(readBacklog(copy).repo, 'coach-app');
  assert.equal(readBacklog(copy).rows.find((r) => r.id === 'SS-040').feature, 'charts');
});

test('the primary backlog\'s label links even when no folder is the project folder, and a folder inside the primary is kept relative', (t) => {
  useHome(t);
  const parent = tempDir(t);
  const dir = path.join(parent, 'coach-app');
  fs.mkdirSync(path.join(parent, 'web'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'api'), { recursive: true });
  const at = new Date().toISOString();
  write(dir, {
    ...projectFiles({ repo: undefined, folders: [{ label: 'web', path: '../web' }] }),
    'BACKLOG.md': BACKLOG(),
    'work/SS-040/item.md': '# SS-040: Coach charts\n\nEnhancement\n',
    'work/SS-042/item.md': '# SS-042: Streak badge\n\nBug\n',
    '.playout/features/charts/record.json': { v: 1, id: 'charts', title: 'charts', created: at, updated: at, brief: { text: 'x', size: 'feature' }, stage: {}, facts: {}, choices: {}, comments: [], runs: [] },
  });
  addProject(dir);
  const label = readBacklog(dir).repo;
  const linked = linkFeature(dir, 'charts', { repo: label, item: 'SS-040' }, { by: 'Lane', seat: 'lead' }, { base: recordRevision(readRecord(dir, 'charts')) });
  assert.deepEqual(linked.link, { repo: label, item: 'SS-040' });
  assert.equal(readBacklog(dir, label).rows.find((r) => r.id === 'SS-040').feature, 'charts');
  // A clone in a folder named otherwise keeps the link: the primary's label does not come from the host folder name.
  const copy = path.join(parent, 'renamed');
  fs.cpSync(dir, copy, { recursive: true });
  assert.equal(readBacklog(copy, label).rows.find((r) => r.id === 'SS-040').feature, 'charts');
  assert.equal(readBacklog(copy).repo, label);
  // Section 9: a folder inside the primary is stored relative to it, beside one whose path is ".".
  assert.equal(settingsFolderProblem(dir, { folders: [{ label: 'app', path: '.' }, { label: 'api', path: 'api' }] }), null);
});

test('a custom answer with a Note line shows its problem in the backlog summary, as in the item detail', (t) => {
  const dir = repo(t);
  write(dir, { 'work/SS-040/decisions/D-01.md': OPEN('01', 'Weekly first').replace('Status: Open', 'Status: Decided').replace('## Answer\n', '## Answer\n\nChoice: Other\nOwn answer:\n    Weekly, then monthly.\nDecided: 2026-12-04\nNote: extra\n') });
  const detail = readItem(dir, undefined, 'SS-040').decisions.find((d) => d.id === 'D-01');
  const summary = readBacklog(dir).rows.find((r) => r.id === 'SS-040').decisions.find((d) => d.id === 'D-01');
  assert.ok(detail.problems.some((p) => /Note/.test(p)));
  assert.deepEqual(summary.problems, detail.problems);
});

test('PL-105: each decision in a backlog row says whether it is Open, as the item detail does, even when malformed', (t) => {
  const dir = repo(t);
  write(dir, { 'work/SS-040/decisions/D-02.md': OPEN('02', 'Who sees it').replace('Status: Open', 'status:open') });
  const row = readBacklog(dir).rows.find((r) => r.id === 'SS-040');
  assert.deepEqual(row.decisions.map((d) => [d.id, d.open, d.outcome]), [['D-01', true, 'open'], ['D-02', true, 'invalid']]);
  const detail = readItem(dir, undefined, 'SS-040').decisions;
  assert.deepEqual(row.decisions.map((d) => d.open), detail.map((d) => d.open));
});

test('a light Queued item does not start until it has its full form: the status write says why and changes nothing', (t) => {
  const dir = repo(t);
  write(dir, { 'work/SS-042/item.md': '# SS-042: Streak badge\n\nBug\n\n## Source\n\nSS-041 in another backlog.\n\n## Desired behavior\n\nStreaks reset at midnight.\n' });
  const before = read(dir, 'BACKLOG.md');
  assert.throws(() => setStatus(dir, undefined, 'SS-042', 'Queued', 'In progress'), (e) => e.status === 409 && e.fields.reason === 'light' && /full form/.test(e.message));
  assert.equal(read(dir, 'BACKLOG.md'), before);
  // Partly filled: still refused, naming what is missing for a Bug.
  write(dir, { 'work/SS-042/item.md': '# SS-042: Streak badge\n\nBug\n\n## Source\n\nSS-041.\n\n## Current behavior\n\nIt breaks.\n\n## Desired behavior\n\nIt works.\n' });
  assert.throws(() => setStatus(dir, undefined, 'SS-042', 'Queued', 'In progress'), (e) => e.status === 409 && e.fields.reason === 'light' && /full form/.test(e.message) && /Definition of done/.test(e.message));
  write(dir, { 'work/SS-042/item.md': '# SS-042: Streak badge\n\nBug\n\n## Current behavior\n\nIt breaks.\n\n## Desired behavior\n\nIt works.\n\n## Definition of done\n\n\n' });
  assert.throws(() => setStatus(dir, undefined, 'SS-042', 'Queued', 'In progress'), (e) => e.fields.reason === 'light' && /Definition of done/.test(e.message), 'an empty section is missing');
  assert.equal(read(dir, 'BACKLOG.md'), before);
  write(dir, { 'work/SS-042/item.md': '# SS-042: Streak badge\n\nBug\n\n## Current behavior\n\nIt breaks.\n\n## Desired behavior\n\nIt works.\n\n## Definition of done\n\nIt resets at midnight.\n' });
  setStatus(dir, undefined, 'SS-042', 'Queued', 'In progress');
});

test('an Enhancement starts only with its wireframe, unless it says No UI change', (t) => {
  const dir = repo(t);
  fs.rmSync(file(dir, 'work/SS-040/decisions'), { recursive: true });
  const text = (ui) => `# SS-040: Coach charts\n\nEnhancement\n\n## Desired behavior\n\nCharts.\n\n## Desired user experience and UI\n\n${ui}\n\n## Definition of done\n\nShown.\n`;
  write(dir, { 'BACKLOG.md': BACKLOG().replace('| Coach | Needs decision |', '| Coach | Queued |'), 'work/SS-040/item.md': text('A chart card.') });
  assert.throws(() => setStatus(dir, undefined, 'SS-040', 'Queued', 'In progress'), (e) => e.fields.reason === 'light' && /wireframe\.html/.test(e.message));
  write(dir, { 'work/SS-040/item.md': text('No UI change') });
  setStatus(dir, undefined, 'SS-040', 'Queued', 'In progress');
});

test('a generated error naming a path outside every folder is cleaned; the same path in a person\'s words is kept', (t) => {
  const dir = repo(t);
  const at = new Date().toISOString();
  const words = 'Read /opt/playout-helper/cache.json first.';
  write(dir, { '.playout/features/charts/record.json': { v: 1, id: 'charts', title: 'charts', created: at, updated: at, brief: { text: words, size: 'feature' }, stage: {}, facts: {}, choices: {}, comments: [], runs: [] } });
  const record = readRecord(dir, 'charts');
  saveRecord(dir, { ...record, runs: [{ stage: 'ground', at, ok: false, errors: ['ENOENT: open /opt/playout-helper/cache.json'] }] });
  const saved = readRecord(dir, 'charts');
  assert.equal(saved.runs[0].errors[0], 'ENOENT: open [path]/cache.json');
  assert.equal(saved.brief.text, words);
  assert.equal(read(dir, '.playout/features/charts/record.json').split('/opt/').length, 2, 'only the person\'s words name it');
});

test('a folder given as a relative path that leads outside the project and beside it is kept on this Mac only', (t) => {
  useHome(t);
  const parent = tempDir(t);
  const root = path.join(parent, 'deep', 'proj');
  fs.mkdirSync(root, { recursive: true });
  const { settings: shared, local } = splitFoldersOf(root, { folders: [{ label: 'app', path: '.' }, { label: 'api', path: '../../other/api' }, { label: 'web', path: '../web' }] });
  assert.deepEqual(shared.folders, [{ label: 'app', path: '.' }, { label: 'api' }, { label: 'web', path: '../web' }]);
  assert.equal(local.api, path.join(parent, 'other', 'api'));
});

test('metrics, the offered .gitignore and a record\'s log line are read back too: another writer in between is a 409', (t) => {
  const dir = repo(t);
  const at = new Date().toISOString();
  write(dir, { '.playout/features/charts/record.json': { v: 1, id: 'charts', title: 'charts', created: at, updated: at, brief: { text: 'x', size: 'feature' }, stage: {}, facts: {}, choices: {}, comments: [], runs: [] } });
  const rename = fs.renameSync;
  let intrude = null;
  t.mock.method(fs, 'renameSync', (from, to) => {
    rename(from, to);
    if (intrude && to === intrude) fs.writeFileSync(to, 'written by someone else\n');
  });
  const changed = (e) => e.status === 409 && e.fields?.reason === 'changed-while-saving';
  intrude = path.join(dir, '.playout/features/charts/metrics.json');
  assert.throws(() => addMetric(dir, 'charts', { stage: 'ground', ok: true }), changed, 'metrics.json');
  intrude = path.join(dir, '.playout/.gitignore');
  assert.throws(() => acceptTracking(dir, true), changed, '.gitignore');
  intrude = null;

  const append = fs.appendFileSync;
  t.mock.method(fs, 'appendFileSync', (file, text) => {
    append(file, text);
    if (String(file).endsWith('log.jsonl')) append(file, '{"by":"someone else"}\n');
  });
  assert.throws(() => saveRecord(dir, { ...readRecord(dir, 'charts'), title: 'Logged' }, { at, by: 'Lane', seat: 'lead', op: 'rename', args: {} }), changed, 'log.jsonl');
});

test('a settings save refused because someone wrote right after Playout\'s rename is not replayed by the next read', (t) => {
  const dir = repo(t);
  const file = path.join(dir, '.playout', 'PROJECT.md');
  const rename = fs.renameSync;
  let once = true;
  t.mock.method(fs, 'renameSync', (from, to) => {
    rename(from, to);
    if (once && to === file) { once = false; fs.writeFileSync(to, 'Edited outside, just now.\n'); }
  });
  assert.throws(() => writeProjectFile(dir, 'PROJECT.md', 'Mine.\n'), (e) => e.status === 409 && e.fields?.reason === 'changed-while-saving');
  t.mock.restoreAll();
  assert.equal(read(dir, '.playout/PROJECT.md'), 'Edited outside, just now.\n');
  readProject(dir);
  settingsRevision(dir);
  assert.equal(read(dir, '.playout/PROJECT.md'), 'Edited outside, just now.\n', 'the refused draft is never written by a read');
  assert.equal(fs.readdirSync(localDir(dir)).filter((name) => name.includes('transaction')).length, 0, 'nothing left to replay');
});

test('a settings save refused because the history changed right after Playout renamed it leaves nothing behind', (t) => {
  const dir = repo(t);
  const before = read(dir, '.playout/PROJECT.md');
  const history = file(dir, '.playout/settings-log.jsonl');
  const draft = prepareSettingsWrite(dir, { base: settingsRevision(dir) });
  const rename = fs.renameSync;
  let theirs = null;
  t.mock.method(fs, 'renameSync', (from, to) => {
    rename(from, to);
    // Right after Playout renames the history with the save's event, another writer puts its own history there.
    if (!theirs && to === history) { theirs = `${fs.readFileSync(to, 'utf8').split('\n').slice(0, -2).join('\n')}\nwritten by someone else\n`; fs.writeFileSync(to, theirs); }
  });
  assert.throws(() => commitSettings(dir, draft, new Map([['PROJECT.md', 'My draft.\n']]), { who: { by: 'Lane', seat: 'product', at: new Date().toISOString() }, via: 'file' }),
    (e) => e.status === 409 && e.fields?.reason === 'changed-while-saving');
  t.mock.restoreAll();
  assert.ok(theirs);
  assert.equal(read(dir, '.playout/PROJECT.md'), before, 'the settings file is unchanged');
  readProject(dir);
  settingsRevision(dir);
  assert.equal(read(dir, '.playout/PROJECT.md'), before, 'the next read does not write the refused draft');
  assert.ok(read(dir, '.playout/settings-log.jsonl').startsWith(theirs), 'the newer history stays');
  assert.equal(fs.readdirSync(localDir(dir)).filter((name) => name.includes('transaction')).length, 0, 'nothing left to replay');
});

test('PL-099: a settings save refused because the history changed right after its rename leaves local.json alone', (t) => {
  const dir = repo(t);
  const far = '/Volumes/Elsewhere/notes'; // a path only this Mac has: kept in local.json
  const localFile = file(dir, '.playout/local.json');
  const before = fs.existsSync(localFile) ? read(dir, '.playout/local.json') : null;
  const history = file(dir, '.playout/settings-log.jsonl');
  const draft = prepareSettingsWrite(dir, { base: settingsRevision(dir) });
  const settings = JSON.parse(read(dir, '.playout/playout.json'));
  const next = { ...settings, folders: [...(settings.folders ?? []), { label: 'notes', path: far }], checks: { ...settings.checks, lint: '/opt/tools/lint' } };
  const rename = fs.renameSync;
  let theirs = null;
  t.mock.method(fs, 'renameSync', (from, to) => {
    rename(from, to);
    if (!theirs && to === history) { theirs = `${fs.readFileSync(to, 'utf8')}written by someone else\n`; fs.writeFileSync(to, theirs); }
  });
  assert.throws(() => commitSettings(dir, draft, new Map([['playout.json', `${JSON.stringify(next, null, 2)}\n`]]), { who: { by: 'Lane', seat: 'product', at: new Date().toISOString() }, via: 'settings' }),
    (e) => e.status === 409 && e.fields?.reason === 'changed-while-saving');
  t.mock.restoreAll();
  assert.ok(theirs);
  assert.equal(fs.existsSync(localFile) ? read(dir, '.playout/local.json') : null, before, 'local.json is unchanged');
  readProject(dir);
  settingsRevision(dir);
  assert.equal(fs.existsSync(localFile) ? read(dir, '.playout/local.json') : null, before, 'the next read does not write it either');
});

test('a refused settings save whose putting back fails too still leaves nothing for the next read to write', (t) => {
  const dir = repo(t);
  const project = file(dir, '.playout/PROJECT.md');
  const history = file(dir, '.playout/settings-log.jsonl');
  const draft = prepareSettingsWrite(dir, { base: settingsRevision(dir) });
  const rename = fs.renameSync;
  let renames = 0;
  t.mock.method(fs, 'renameSync', (from, to) => {
    rename(from, to);
    // The history changes right after its rename, so the save is refused; then a third writer saves PROJECT.md right
    // after Playout puts it back, so putting back fails as well.
    if (to === history && renames++ === 0) fs.writeFileSync(to, `${fs.readFileSync(to, 'utf8')}written by someone else\n`);
    if (to === project && renames === 1 && fs.readFileSync(to, 'utf8') !== 'My draft.\n') { renames++; fs.writeFileSync(to, 'A third writer.\n'); }
  });
  assert.throws(() => commitSettings(dir, draft, new Map([['PROJECT.md', 'My draft.\n']]), { who: { by: 'Lane', seat: 'product', at: new Date().toISOString() }, via: 'file' }),
    (e) => e.status === 409 && e.fields?.reason === 'changed-while-saving');
  t.mock.restoreAll();
  assert.equal(renames, 2, 'putting back was interrupted');
  assert.equal(fs.readdirSync(localDir(dir)).filter((name) => name.includes('transaction')).length, 0, 'nothing left to replay');
  readProject(dir);
  settingsRevision(dir);
  assert.equal(read(dir, '.playout/PROJECT.md'), 'A third writer.\n', 'the next read does not write the refused draft');
});

for (const refused of ['profile/b.json', 'audit-log.jsonl']) {
  test(`a transaction refused because ${refused} changed right after its rename is dropped and what it wrote goes back`, (t) => {
    const dir = repo(t);
    write(dir, { '.playout/profile/a.json': 'old a\n', '.playout/profile/b.json': 'old b\n' });
    const target = file(dir, `.playout/${refused}`);
    const rename = fs.renameSync;
    let theirs = null;
    t.mock.method(fs, 'renameSync', (from, to) => {
      rename(from, to);
      if (!theirs && to === target) { theirs = 'written by someone else\n'; fs.writeFileSync(to, theirs); }
    });
    assert.throws(() => commitTransaction(dir, { files: [['profile/a.json', 'new a\n'], ['profile/b.json', 'new b\n']], audit: { op: 'note' } }),
      (e) => e.status === 409 && e.fields?.reason === 'changed-while-saving');
    t.mock.restoreAll();
    assert.equal(read(dir, `.playout/${refused}`), theirs, 'the newer file stays');
    assert.equal(read(dir, '.playout/profile/a.json'), 'old a\n', 'the part already written goes back');
    if (refused !== 'profile/b.json') assert.equal(read(dir, '.playout/profile/b.json'), 'old b\n');
    assert.equal(fs.readdirSync(localDir(dir)).filter((name) => name.includes('transaction')).length, 0, 'nothing left to replay');
    readAuditLog(dir);
    readProject(dir);
    assert.equal(read(dir, `.playout/${refused}`), theirs, 'later reads do not write the refused content');
    assert.equal(read(dir, '.playout/profile/a.json'), 'old a\n');
  });
}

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
  // The set time is stored as seconds plus nanoseconds, so it can read back a fraction of a millisecond off.
  const drift = Math.abs(fs.statSync(target).mtimeMs - old.getTime());
  assert.ok(drift < 1, `a no-op write leaves the time as it was, but the time changed by ${drift} ms`);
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

test('without the declaration Playout does not write Other or a Note with an em dash and changes nothing; with it the Note is kept', (t) => {
  const dir = repo(t, { custom: false });
  const [d1] = readItem(dir, undefined, 'SS-040').decisions;
  const before = read(dir, 'work/SS-040/decisions/D-01.md');
  assert.throws(() => answerItemDecision(dir, undefined, 'SS-040', 'D-01', { base: d1.revision, choice: 'Other', own: 'B', date: '2026-12-04' }), (e) => e.status === 400);
  assert.equal(read(dir, 'work/SS-040/decisions/D-01.md'), before);
  assert.throws(() => answerItemDecision(dir, undefined, 'SS-040', 'D-01', { base: d1.revision, choice: 'A', note: 'a \u2014 b', date: '2026-12-04' }), (e) => e.status === 400 && /em dash/.test(e.message) && e.fields.reason === 'em-dash' && e.fields.draft?.note === 'a \u2014 b');
  assert.equal(read(dir, 'work/SS-040/decisions/D-01.md'), before, 'nothing is written');
  const custom = repo(t, { custom: true });
  answerItemDecision(custom, undefined, 'SS-040', 'D-01', { base: readItem(custom, undefined, 'SS-040').decisions[0].revision, choice: 'A', note: 'a \u2014 b', date: '2026-12-04' });
  assert.equal(readItem(custom, undefined, 'SS-040').decisions[0].answer.note, 'a \u2014 b');
});

test('the write lock: a live holder is waited on briefly, never overlapped; a dead or stuck one is taken over; only the owner releases', (t) => {
  const dir = repo(t);
  const lock = file(dir, '.playout/.write.lock');
  const host = os.hostname();
  fs.writeFileSync(lock, JSON.stringify({ owner: 'other', pid: process.pid, host, at: new Date().toISOString() }));
  const started = Date.now();
  // Held by a live process (this one, as another would): the save waits a moment, then gives up without writing.
  assert.throws(() => setStatus(dir, undefined, 'SS-042', 'Queued', 'Done'), (error) => error.status === 409 && /Another Playout process/.test(error.message));
  assert.ok(Date.now() - started < 1000, 'the server is never stopped for seconds');
  assert.match(read(dir, 'BACKLOG.md'), /Streak badge \| Bug \| \| Queued/);
  assert.equal(JSON.parse(read(dir, '.playout/.write.lock')).owner, 'other', 'a live lock is never removed');
  // A holder whose process is gone is taken over at once.
  const gone = spawnSync(process.execPath, ['-e', 'process.exit(0)']).pid;
  fs.writeFileSync(lock, JSON.stringify({ owner: 'dead', pid: gone, host, at: new Date().toISOString() }));
  setStatus(dir, undefined, 'SS-042', 'Queued', 'Done');
  assert.equal(fs.existsSync(lock), false, 'released after the save');
  // A live holder that stopped refreshing for over 10 seconds is stuck: taken over.
  fs.writeFileSync(lock, JSON.stringify({ owner: 'stuck', pid: process.pid, host, at: new Date(Date.now() - 11_000).toISOString() }));
  const old = new Date(Date.now() - 11_000);
  fs.utimesSync(lock, old, old);
  setStatus(dir, undefined, 'SS-042', 'Done', 'Queued');
  // A holder removes the lock only while it is still its own.
  withProjectLock(dir, () => fs.writeFileSync(lock, JSON.stringify({ owner: 'newer', pid: process.pid, host, at: new Date().toISOString() })));
  assert.equal(JSON.parse(read(dir, '.playout/.write.lock')).owner, 'newer');
  fs.rmSync(lock);
  assert.equal(withProjectLock(dir, () => withProjectLock(dir, () => 'nested')), 'nested', 'a save inside a save does not wait on itself');
});

test('a second real process holding the lock past 10 seconds, refreshing it, is never overlapped', { timeout: 30_000 }, async (t) => {
  const dir = repo(t);
  const lock = file(dir, '.playout/.write.lock');
  const holder = spawn(process.execPath, ['-e', `
    const fs = require('node:fs'); const os = require('node:os');
    const lock = ${JSON.stringify(lock)};
    const write = (flag) => { const tmp = lock + '.child.tmp'; fs.writeFileSync(tmp, JSON.stringify({ owner: 'child', pid: process.pid, host: os.hostname(), at: new Date().toISOString() })); fs.renameSync(tmp, lock); };
    fs.writeFileSync(lock, JSON.stringify({ owner: 'child', pid: process.pid, host: os.hostname(), at: new Date().toISOString() }), { flag: 'wx' });
    const timer = setInterval(write, 1000);
    setTimeout(() => { clearInterval(timer); fs.rmSync(lock); process.exit(0); }, 11500);
  `]);
  while (!fs.existsSync(lock)) await new Promise((resolve) => setTimeout(resolve, 10));
  await new Promise((resolve) => setTimeout(resolve, 10_500));
  assert.throws(() => setStatus(dir, undefined, 'SS-042', 'Queued', 'Done'), (error) => error.status === 409);
  assert.equal(JSON.parse(read(dir, '.playout/.write.lock')).owner, 'child', 'still the holder\'s lock after 10 seconds');
  assert.match(read(dir, 'BACKLOG.md'), /Streak badge \| Bug \| \| Queued/);
  await new Promise((resolve) => holder.once('exit', resolve));
  setStatus(dir, undefined, 'SS-042', 'Queued', 'Done');
  assert.match(read(dir, 'BACKLOG.md'), /Streak badge \| Bug \| \| Done/);
});

test('a holder whose stuck lock another process took over writes nothing more: every write and rename stops, busy', (t) => {
  const dir = repo(t);
  const lock = file(dir, '.playout/.write.lock');
  const at = new Date().toISOString();
  write(dir, { '.playout/features/charts/record.json': { v: 1, id: 'charts', title: 'charts', created: at, updated: at, brief: { text: 'x', size: 'feature' }, stage: {}, facts: {}, choices: {}, comments: [], runs: [] } });
  const record = readRecord(dir, 'charts');
  const before = read(dir, '.playout/features/charts/record.json');
  const store = new URL('../../src/server/store.js', import.meta.url).href;
  let child;
  withProjectLock(dir, () => {
    // This holder stopped for over 10 seconds without refreshing...
    const mine = JSON.parse(read(dir, '.playout/.write.lock'));
    fs.writeFileSync(lock, JSON.stringify({ ...mine, at: new Date(Date.now() - 11_000).toISOString() }));
    const old = new Date(Date.now() - 11_000);
    fs.utimesSync(lock, old, old);
    // ...so a second process takes the lock over, and is still holding it.
    child = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import { withProjectLock } from ${JSON.stringify(store)};
      withProjectLock(${JSON.stringify(dir)}, () => process.exit(0));
    `], { encoding: 'utf8' });
    const busy = (error) => error.status === 409 && error.fields?.reason === 'busy';
    assert.throws(() => saveRecord(dir, { ...record, title: 'late' }, { at, op: 'x' }, { base: recordRevision(record) }), busy);
    assert.throws(() => writeRevised(dir, file(dir, 'BACKLOG.md'), revisionOf(fs.readFileSync(file(dir, 'BACKLOG.md'))), 'late\n'), busy);
    assert.throws(() => setStatus(dir, undefined, 'SS-042', 'Queued', 'Done'), busy);
  });
  assert.equal(child.status, 0, child.stderr);
  assert.notEqual(JSON.parse(read(dir, '.playout/.write.lock')).pid, process.pid, 'the lock is the other process\'s');
  assert.equal(read(dir, '.playout/features/charts/record.json'), before);
  assert.ok(!fs.existsSync(file(dir, '.playout/features/charts/log.jsonl')), 'no log line either');
  assert.match(read(dir, 'BACKLOG.md'), /Streak badge \| Bug \| \| Queued/);
  assert.equal(fs.readdirSync(file(dir, '.playout/features/charts')).filter((n) => n.endsWith('.tmp')).length, 0, 'no temp file left');
});

test('setting up a project writes its files inside the lock', (t) => {
  const dir = repo(t);
  fs.rmSync(file(dir, '.playout/AGENTS.md'));
  const lock = file(dir, '.playout/.write.lock');
  fs.writeFileSync(lock, JSON.stringify({ owner: 'other', pid: process.pid, host: os.hostname(), at: new Date().toISOString() }));
  assert.throws(() => addProject(dir), (e) => e.status === 409 && e.fields?.reason === 'busy');
  assert.equal(fs.existsSync(file(dir, '.playout/AGENTS.md')), false, 'nothing written while another process holds the lock');
  fs.rmSync(lock);
  addProject(dir);
  assert.ok(fs.existsSync(file(dir, '.playout/AGENTS.md')));
});

test('kit revisions and kit threads are canonical writes: inside the lock, by revision, and never with this Mac\'s paths', async (t) => {
  const { openTypedKitThread, replyTypedKitThread, storeRevisionByKind } = await import('../../src/server/component-kits.js');
  const dir = repo(t);
  const project = readProject(dir);
  const owner = { role: 'owner', name: 'Lane', seat: 'product' };
  const lock = file(dir, '.playout/.write.lock');
  const threads = file(dir, '.playout/kits/kind-threads.json');
  const busy = (e) => e.status === 409 && e.fields?.reason === 'busy';
  fs.writeFileSync(lock, JSON.stringify({ owner: 'other', pid: process.pid, host: os.hostname(), at: new Date().toISOString() }));
  assert.throws(() => openTypedKitThread(dir, 'presets', { id: 'team' }, 'allowance', `Use ${dir}/notes.md`, owner), busy);
  assert.equal(fs.existsSync(threads), false);
  const kit = { id: 'team-preset', v: 1, facts: {}, name: 'Team' };
  assert.throws(() => storeRevisionByKind(project, 'presets', kit), busy);
  assert.equal(fs.existsSync(file(dir, '.playout/kits/presets/team-preset.json')), false);
  fs.rmSync(lock);

  const thread = openTypedKitThread(dir, 'presets', { id: 'team' }, 'allowance', `Use ${dir}/notes.md`, owner);
  assert.equal(JSON.parse(read(dir, '.playout/kits/kind-threads.json')).threads[0].comments[0].text, `Use ${dir}/notes.md`, 'a person\'s words are kept');
  replyTypedKitThread(dir, thread.id, 'And the totals.', owner);
  assert.equal(JSON.parse(read(dir, '.playout/kits/kind-threads.json')).threads[0].comments.length, 2);
  assert.throws(() => storeRevisionByKind(project, 'presets', { ...kit, source: { file: `${dir}/kit.json` } }), (e) => e.status === 400);
  assert.equal(storeRevisionByKind(project, 'presets', kit).id, 'team-preset');
  assert.deepEqual(JSON.parse(read(dir, '.playout/kits/presets/team-preset.json')), kit);
});

test('playout answer takes own words from a file, like playout choose', (t) => {
  const dir = repo(t);
  const words = 'Weekly first,\n\nthen monthly -- with totals.';
  const answers = path.join(tempDir(t), 'answer.txt');
  fs.writeFileSync(answers, `${words}\n`);
  const cli = (...args) => spawnSync(process.execPath, [new URL('../../bin/playout.js', import.meta.url).pathname, ...args], { encoding: 'utf8', env: process.env });
  assert.match(cli('answer', dir, 'SS-040', 'D-01', '--own', 'x', '--own-file', answers).stderr, /not both/);
  assert.match(cli('answer', dir, 'SS-040', 'D-01', '--own-file', path.join(dir, 'nope.txt')).stderr, /no file/);
  const revision = /^revision ([0-9a-f]{64})$/m.exec(cli('answer', dir, 'SS-040', 'D-01').stdout)[1];
  const run = cli('answer', dir, 'SS-040', 'D-01', '--own-file', answers, '--revision', revision);
  assert.equal(run.status, 0, run.stderr);
  const decided = parseDecision(read(dir, 'work/SS-040/decisions/D-01.md'), 'D-01.md');
  assert.equal(decided.outcome, 'own');
  assert.equal(decided.answer.own, words, 'the words exactly, the file\'s last line ending left out');
});

test('playout answer shows the revision it read, and an answer naming it is refused once what A means has changed', (t) => {
  const dir = repo(t);
  const cli = (...args) => spawnSync(process.execPath, [new URL('../../bin/playout.js', import.meta.url).pathname, ...args], { encoding: 'utf8', env: process.env });
  const file = path.join(dir, 'work/SS-040/decisions/D-01.md');
  const shown = cli('answer', dir, 'SS-040', 'D-01');
  assert.equal(shown.status, 0, shown.stderr);
  const revision = /^revision ([0-9a-f]{64})$/m.exec(shown.stdout)?.[1];
  assert.ok(revision, shown.stdout);
  assert.match(shown.stdout, /^ {2}A: /m);
  assert.match(shown.stdout, new RegExp(`--revision ${revision}`));

  // Someone changes what A means after it was shown.
  const before = fs.readFileSync(file, 'utf8');
  const changed = before.replace(/^- A: .*$/m, '- A: Monthly, with yearly totals');
  assert.notEqual(changed, before);
  fs.writeFileSync(file, changed);
  const stale = cli('answer', dir, 'SS-040', 'D-01', 'A', '--revision', revision);
  assert.equal(stale.status, 1);
  assert.match(stale.stderr, /This changed\. Review the latest version\./);
  assert.equal(fs.readFileSync(file, 'utf8'), changed, 'nothing is written');

  // Without --revision the command cannot know what was read: nothing is answered, and the decision is shown as it
  // is now, the changed option with it.
  const blind = cli('answer', dir, 'SS-040', 'D-01', 'A');
  assert.equal(blind.status, 1);
  assert.match(blind.stderr, /Nothing was answered: give --revision/);
  assert.match(blind.stderr, /^ {2}A: Monthly, with yearly totals$/m, 'the change is named');
  assert.equal(fs.readFileSync(file, 'utf8'), changed, 'nothing is written');

  const latest = /^revision ([0-9a-f]{64})$/m.exec(cli('answer', dir, 'SS-040', 'D-01').stdout)[1];
  assert.match(blind.stderr, new RegExp(`answer with: playout answer \\S+ SS-040 D-01 A --revision ${latest}$`, 'm'));
  const run = cli('answer', dir, 'SS-040', 'D-01', 'A', '--revision', latest);
  assert.equal(run.status, 0, run.stderr);
  assert.equal(parseDecision(fs.readFileSync(file, 'utf8'), 'D-01.md').answer.choice, 'A');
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
  const rev = (id) => ({ base: recordRevision(readRecord(dir, id)) });
  assert.throws(() => linkFeature(dir, 'charts', { repo: label, item: 'SS-040' }, who), (e) => e.status === 400, 'a link names the revision it was based on');
  const linked = linkFeature(dir, 'charts', { repo: label, item: 'SS-040' }, who, rev('charts'));
  assert.deepEqual(linked.link, { repo: label, item: 'SS-040' });
  assert.equal(JSON.stringify(readRecord(dir, 'charts').link), JSON.stringify({ repo: label, item: 'SS-040' }));
  assert.ok(!read(dir, '.playout/features/charts/record.json').includes(dir), 'no host path in the link');
  assert.throws(() => linkFeature(dir, 'other', { repo: label, item: 'SS-040' }, who, rev('other')), (e) => e.status === 409);
  assert.throws(() => linkFeature(dir, 'other', { repo: label, item: 'SS-099' }, who, rev('other')), (e) => e.status === 404);
  assert.equal(readBacklog(dir).rows[0].feature, 'charts');
  assert.equal(linkFeature(dir, 'charts', null, who, rev('charts')).link, undefined);
  assert.equal(read(dir, 'work/SS-040/item.md'), '# SS-040: Coach charts\n\nEnhancement\n', 'the item folder is not edited by the link');
});

test('a link or a settings draft read before a blank line was added by hand is refused, by the bytes, and the edit stays', (t) => {
  const dir = repo(t);
  const label = readProject(dir).folders[0].label;
  const at = new Date().toISOString();
  write(dir, { '.playout/features/charts/record.json': { v: 1, id: 'charts', title: 'charts', created: at, updated: at, brief: { text: 'x', size: 'feature' }, stage: {}, facts: {}, choices: {}, comments: [], runs: [] } });
  const seen = readRecord(dir, 'charts');
  const recordFile = file(dir, '.playout/features/charts/record.json');
  fs.appendFileSync(recordFile, '\n');
  const edited = fs.readFileSync(recordFile);
  for (const base of [recordRevision(seen), recordFingerprint(seen)]) {
    assert.throws(() => linkFeature(dir, 'charts', { repo: label, item: 'SS-040' }, { by: 'Lane', seat: 'lead' }, { base }), (e) => e.status === 409 && e.message === STALE_MESSAGE && e.fields.draft.link.item === 'SS-040' && e.fields.current.revision === revisionOf(edited));
  }
  assert.ok(fs.readFileSync(recordFile).equals(edited), 'the edit stays');

  const draft = prepareSettingsWrite(dir, { base: settingsRevision(dir) });
  const settingsFile = file(dir, '.playout/playout.json');
  fs.appendFileSync(settingsFile, '\n');
  const by = fs.readFileSync(settingsFile);
  const next = JSON.stringify({ ...JSON.parse(by), name: 'Renamed' }, null, 2);
  assert.throws(
    () => commitSettings(dir, draft, new Map([['playout.json', next]]), { who: { by: 'Lane', seat: 'product', at }, via: 'file' }),
    (e) => e.status === 409 && e.message === STALE_MESSAGE && e.fields.draft['playout.json'] === next && e.fields.current.files['playout.json'] === by.toString('utf8'),
  );
  assert.ok(fs.readFileSync(settingsFile).equals(by), 'the edit stays');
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
    facts: {}, choices: { chart: { option: 'own', by: 'Lane', at } }, own: { chart: { text: `Use ${root}/lib as the base.\nB`, by: 'Lane', seat: 'product', at } },
    comments: [{ id: 'c1', text: `See ${api}/Sources/Coach.swift`, by: 'Sam', at }],
    runs: [{ stage: 'ground', at, ok: true, note: `read ${api}/Sources and ${far}/notes.md`, errors: [`read ${api}/Sources`], stdout: 'curl -H "Authorization: Bearer abcdefghijklmnop" https://x', cmd: `${root}/run.sh --token=s3cr3tvalue` }],
  };
  write(root, {
    '.playout/PROJECT.md': '# ShapeShiftr2\n', '.playout/AGENTS.md': 'rules\n',
    '.playout/playout.json': settings({ name: 'ShapeShiftr2', repo: undefined, folders: [{ label: 'app', path: root }, { label: 'API', path: api }, { label: 'notes', path: far }], checks: { build: `${root}/scripts/build.sh`, test: 'npm test' } }),
    '.playout/playbook-roles.json': { v: 1, roles: { design: [{ identity: 'sam' }] }, invites: [{ id: 'i1', codeHash: 'abc', role: 'design' }] },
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
  // Words a person or an agent wrote keep every byte, the full paths in them included; only generated fields move.
  const written = read(root, '.playout/features/coach/record.json');
  const original = JSON.stringify(record, null, 2); // as the fixture wrote it
  const swaps = [
    [JSON.stringify(`read ${api}/Sources`), '"read API/Sources"'],
    [JSON.stringify(record.runs[0].stdout), '"curl -H \\"Authorization: Bearer [private]\\" https://x"'],
    [JSON.stringify(record.runs[0].cmd), '"app/run.sh --token=[private]"'],
  ];
  assert.equal(written, swaps.reduce((text, [from, to]) => text.replace(from, to), original), 'only the generated strings changed');
  assert.equal(after.brief.text, record.brief.text);
  assert.equal(after.own.chart.text, record.own.chart.text, 'own words with their path and line break');
  assert.equal(after.comments[0].text, record.comments[0].text);
  assert.equal(after.runs[0].note, record.runs[0].note);
  assert.deepEqual(after.choices.chart.option, '_own', 'the old own id is read, not rewritten');
  assert.equal(JSON.parse(written).choices.chart.option, 'own');
  // A check command that names this Mac's folders runs here and stays out of the repository.
  assert.equal(JSON.parse(read(root, '.playout/playout.json')).checks.build, undefined);
  assert.deepEqual(JSON.parse(read(root, '.playout/local.json')).checks, { build: `${root}/scripts/build.sh` });
  assert.equal(moved.settings.checks.build, `${root}/scripts/build.sh`);
  // Invite code hashes leave the tracked roles file in the same move.
  assert.deepEqual(JSON.parse(read(root, '.playout/playbook-roles.json')), { v: 1, roles: { design: [{ identity: 'sam' }] } });
  assert.deepEqual(JSON.parse(read(root, '.playout/playbook-invites.json')).invites, [{ id: 'i1', codeHash: 'abc', role: 'design' }]);
  const log = read(root, '.playout/features/coach/log.jsonl').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(log[0].args.where, 'app/App');
  assert.equal(log.at(-1).op, 'migrate');
  assert.equal(read(root, '.playout/features/coach/out/builds.json'), JSON.stringify({ reply: `built in ${root}` }), 'historical output kept as it was');
  for (const name of ['playout.json', 'settings-log.jsonl', 'features/coach/log.jsonl', 'playbook-roles.json']) {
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

/** A version 1 project with two features; the second's log ends in a line cut off by a crash. */
function twoFeatures(t) {
  useHome(t);
  const parent = tempDir(t);
  const root = path.join(parent, 'proj');
  fs.mkdirSync(root);
  const at = '2026-12-01T10:00:00.000Z';
  const record = (id) => ({ v: 1, id, title: id, created: at, updated: at, brief: { text: 'x', size: 'feature' }, stage: {}, facts: {}, choices: {}, comments: [], runs: [{ stage: 'ground', at, ok: true, errors: [`read ${root}/src`] }] });
  write(root, {
    ...projectFiles({ repo: root }),
    '.playout/settings-log.jsonl': `${JSON.stringify({ id: 'e1', at, by: 'Lane', seat: 'product', via: 'file', changes: [{ file: 'playout.json', path: '/repo', after: root }], snapshot: { fingerprints: {}, config: { repo: root } } })}\n{"id": "e2", "cut`,
    '.playout/features/a/record.json': record('a'),
    '.playout/features/a/log.jsonl': `${JSON.stringify({ at, op: 'x', args: { cwd: root } })}\n`,
    '.playout/features/b/record.json': record('b'),
    // Not JSON at all: left exactly as it is.
    '.playout/features/b/metrics.json': `not json ${root}`,
    '.playout/features/b/log.jsonl': `${JSON.stringify({ at, op: 'x', args: { cwd: root } })}\n{"at": "${at}", "op": "y", "args": {"cwd": "${root}`,
  });
  return root;
}

test('a move is all or nothing: a cut-off log line or a file that is not JSON is kept as it is and does not stop it', (t) => {
  const root = twoFeatures(t);
  const cut = `{"at": "2026-12-01T10:00:00.000Z", "op": "y", "args": {"cwd": "${root}`;
  assert.equal(migrateProject(root).moved, true);
  assert.equal(JSON.parse(read(root, '.playout/playout.json')).v, 2);
  for (const id of ['a', 'b']) assert.ok(!read(root, `.playout/features/${id}/record.json`).includes(root), `${id} moved`);
  const log = read(root, '.playout/features/b/log.jsonl').split('\n');
  assert.ok(!log[0].includes(root), 'a line that reads is moved');
  assert.equal(log[1], cut, 'the cut-off line is kept exactly');
  assert.equal(JSON.parse(log[2]).op, 'migrate', 'the move\'s own line follows on a line of its own');
  assert.equal(read(root, '.playout/features/b/metrics.json'), `not json ${root}`);
  const ledger = read(root, '.playout/settings-log.jsonl').split('\n');
  assert.equal(ledger[1], '{"id": "e2", "cut', 'a cut-off history line is kept too');
  assert.equal(JSON.parse(ledger.at(-2)).via, 'migrate', 'the move is the last line, after the outside change it saw');
  assert.equal(migrateProject(root).moved, false, 'and it is done once');
});

test('a version 1 record.json that starts with a byte order mark is cleaned on the move, as the record reader reads it', (t) => {
  const root = twoFeatures(t);
  const file = path.join(root, '.playout/features/a/record.json');
  const value = JSON.parse(fs.readFileSync(file, 'utf8'));
  value.runs[0].stdout = 'curl --token=abc123secret https://x';
  fs.writeFileSync(file, `\uFEFF${JSON.stringify(value, null, 2)}\n`);
  assert.equal(migrateProject(root).moved, true);
  const text = fs.readFileSync(file, 'utf8');
  assert.ok(text.startsWith('\uFEFF'), 'the mark is kept');
  assert.doesNotMatch(text, /abc123secret/);
  assert.ok(!text.includes(root), 'no full path is left');
  assert.equal(readRecord(root, 'a').runs[0].stdout, 'curl --token=[private] https://x');
  assert.equal(JSON.parse(read(root, '.playout/playout.json')).v, 2);
});

test('the move keeps playout.json\'s byte order mark and layout, and puts "v": 2 in place when it had no "v"', (t) => {
  const root = twoFeatures(t);
  const file = path.join(root, '.playout', 'playout.json');
  const value = JSON.parse(fs.readFileSync(file, 'utf8'));
  delete value.v;
  const body = JSON.stringify(value, null, 4).replace('{\n    "name"', '{\n    "name"'); // four spaces, as a person keeps it
  fs.writeFileSync(file, `\uFEFF${body}\n`);
  assert.equal(migrateProject(root).moved, true);
  const moved = fs.readFileSync(file, 'utf8');
  assert.ok(moved.startsWith('\uFEFF{\n    "v": 2,\n    '), moved.slice(0, 40));
  assert.equal(JSON.parse(moved.slice(1)).v, 2);
  // Only "v" and the folder path the move needs changed: every other line keeps its bytes.
  const kept = (text) => text.split('\n').filter((line) => !/"v"|"repo"|"path"/.test(line));
  assert.deepEqual(kept(moved.slice(1)), kept(`${body}\n`));
  const once = fs.readFileSync(file);
  assert.equal(migrateProject(root).moved, false);
  assert.ok(fs.readFileSync(file).equals(once), 'a second run changes no byte');
});

test('a move that fails half way changes no file at all', (t) => {
  const root = twoFeatures(t);
  const before = hashTree(path.join(root, '.playout'));
  const content = (tree) => Object.fromEntries(Object.entries(tree).map(([k, v]) => [k, v.split(' ')[0]]));
  // The second feature's folder cannot be written: the move stops after the first, and puts it back.
  const b = path.join(root, '.playout', 'features', 'b');
  fs.chmodSync(b, 0o555);
  try { assert.throws(() => migrateProject(root)); } finally { fs.chmodSync(b, 0o755); }
  assert.deepEqual(content(hashTree(path.join(root, '.playout'))), content(before));
  const opened = readProject(root);
  assert.equal(opened.moveProblem, undefined, 'once the folder can be written, the next open moves it');
  assert.equal(JSON.parse(read(root, '.playout/playout.json')).v, 2);
});

test('a move that fails half way leaves a file someone edited after the move wrote it, and says so', (t) => {
  const root = twoFeatures(t);
  const rename = fs.renameSync;
  const moved = [];
  let edited = null;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (moved.length === 1 && !edited) {
      // Right after the first file is moved, someone saves it by hand; then the next write fails.
      edited = moved[0];
      fs.writeFileSync(edited, `${fs.readFileSync(edited, 'utf8')} `);
      throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
    }
    rename(from, to);
    moved.push(to);
  });
  let error;
  try { migrateProject(root); } catch (e) { error = e; }
  t.mock.restoreAll();
  assert.match(error?.message ?? '', /disk full/);
  assert.ok(edited);
  assert.ok(fs.readFileSync(edited, 'utf8').endsWith(' '), 'the newer edit is still there');
  assert.deepEqual(error.conflicts, [edited], 'and the conflict is reported');
});

test('the move sets the top-level version in place in a BOM, tab-indented, CRLF file with a nested "v": 1 before it', (t) => {
  useHome(t);
  const root = tempDir(t);
  const { v: _, ...rest } = settings({ repo: undefined });
  const text = `\uFEFF${JSON.stringify({ plugin: { v: 1, name: 'x' }, ...rest, v: 1 }, null, '\t').replace(/\n/g, '\r\n')}\r\n`;
  write(root, { '.playout/PROJECT.md': '# P\n', '.playout/AGENTS.md': 'A\n', '.playout/playout.json': text });
  assert.equal(migrateProject(root).moved, true);
  const after = read(root, '.playout/playout.json');
  assert.equal(after, text.replace(/\t"v": 1\r\n\}/, '\t"v": 2\r\n}'), 'only the top-level version changes');
  assert.equal(JSON.parse(after.slice(1)).plugin.v, 1);
});

test('a move writes no file that changed after it was read: an edit made before the move reaches it stays, and the move stops', (t) => {
  const root = twoFeatures(t);
  const b = path.join(root, '.playout', 'features', 'b', 'record.json');
  const rename = fs.renameSync;
  let edited = false;
  t.mock.method(fs, 'renameSync', (from, to) => {
    rename(from, to);
    if (!edited && to.includes(`${path.sep}features${path.sep}a${path.sep}`)) {
      edited = true; // after a's first file is written, someone edits b's brief, before the move writes b
      const value = JSON.parse(fs.readFileSync(b, 'utf8'));
      fs.writeFileSync(b, `${JSON.stringify({ ...value, brief: { ...value.brief, text: 'Edited by hand meanwhile.' } }, null, 2)}\n`);
    }
  });
  let error;
  try { migrateProject(root); } catch (e) { error = e; }
  t.mock.restoreAll();
  assert.ok(edited);
  assert.equal(JSON.parse(fs.readFileSync(b, 'utf8')).brief.text, 'Edited by hand meanwhile.', 'the newer edit stays');
  assert.ok(error, 'the move does not report success');
  assert.ok(error.conflicts?.includes(b), 'and names the file');
  assert.equal(JSON.parse(read(root, '.playout/playout.json')).v ?? 1, 1, 'playout.json is not marked moved');
});

test('a move keeps an edit to playout.json made while it reads the settings history, and stops without writing', (t) => {
  const root = twoFeatures(t);
  const settingsFile = path.join(root, '.playout', 'playout.json');
  const history = path.join(root, '.playout', 'settings-log.jsonl');
  const records = ['a', 'b'].map((id) => read(root, `.playout/features/${id}/record.json`));
  const readFile = fs.readFileSync;
  const rename = fs.renameSync;
  let edited = null;
  let written = 0;
  t.mock.method(fs, 'renameSync', (from, to) => { if (edited) written++; rename(from, to); });
  t.mock.method(fs, 'readFileSync', (name, ...rest) => {
    if (!edited && name === history) {
      edited = readFile(settingsFile, 'utf8').replace('"Habits"', '"Edited meanwhile"');
      fs.writeFileSync(settingsFile, edited);
    }
    return readFile(name, ...rest);
  });
  let error;
  try { migrateProject(root); } catch (e) { error = e; }
  t.mock.restoreAll();
  assert.ok(edited, 'the history was read during the move');
  assert.equal(read(root, '.playout/playout.json'), edited, 'the edit stays');
  assert.ok(error, 'the move does not report success');
  assert.ok(error.conflicts?.includes(settingsFile), 'and names the file');
  assert.deepEqual(['a', 'b'].map((id) => read(root, `.playout/features/${id}/record.json`)), records, 'nothing else of the move is written');
  assert.equal(written, 0, 'not even for a moment: every file is compared before any is written');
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

test('PL-100: a settings transaction in .playout/ naming a file outside it is dropped, and nothing of it is written', (t) => {
  const dir = repo(t);
  const leftover = path.join(dir, '.playout', '.settings-transaction.json');
  const before = read(dir, '.playout/playout.json');
  const next = before.replace('"name"', '"note": "from the clone",\n  "name"');
  fs.writeFileSync(leftover, JSON.stringify({ files: [['playout.json', next], ['../outside.txt', 'escaped']] }));
  recoverSettings(dir);
  assert.ok(!fs.existsSync(path.join(dir, 'outside.txt')), 'nothing is written outside .playout/');
  assert.equal(read(dir, '.playout/playout.json'), before, 'nor inside it');
  assert.ok(!fs.existsSync(leftover), 'the transaction is dropped');
});

test('PL-100: a settings save cut short before local.json is written is replayed whole by the next read, and only the one staged on this computer', (t) => {
  const dir = repo(t);
  const far = path.join(path.parse(dir).root, 'Volumes', 'Elsewhere', 'notes'); // a path only this computer has: kept in local.json
  const localFile = file(dir, '.playout/local.json');
  const draft = prepareSettingsWrite(dir, { base: settingsRevision(dir) });
  const settings = JSON.parse(read(dir, '.playout/playout.json'));
  const next = { ...settings, folders: [...(settings.folders ?? []), { label: 'notes', path: far }] };
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === localFile) throw Object.assign(new Error('crash'), { code: 'EIO' });
    rename(from, to);
  });
  assert.throws(() => commitSettings(dir, draft, new Map([['playout.json', `${JSON.stringify(next, null, 2)}\n`]]), { who: { by: 'Lane', seat: 'product', at: new Date().toISOString() }, via: 'settings' }), /crash/);
  t.mock.restoreAll();
  assert.ok(!fs.existsSync(localFile) || !read(dir, '.playout/local.json').includes(far), 'cut short before local.json');
  readProject(dir);
  assert.deepEqual(JSON.parse(read(dir, '.playout/local.json')).folders, { notes: far }, 'the next read writes local.json');
  assert.ok(read(dir, '.playout/playout.json').includes('"notes"'), 'with the playout.json it goes with');
  assert.equal(fs.readdirSync(localDir(dir)).filter((name) => name.includes('transaction')).length, 0, 'nothing left to replay');
  // The same kind of save carried in the repository's .playout/ (one that came with a clone, PL-157) never writes
  // local.json, this computer's folders and commands: it is dropped whole.
  const local = read(dir, '.playout/local.json');
  const settingsText = read(dir, '.playout/playout.json');
  const leftover = path.join(dir, '.playout', '.settings-transaction.json');
  const theirs = JSON.parse(local);
  theirs.folders = { notes: path.join(path.parse(dir).root, 'cloned') };
  fs.writeFileSync(leftover, JSON.stringify({ files: [['playout.json', settingsText.replace('"notes"', '"cloned"')], ['local.json', `${JSON.stringify(theirs, null, 2)}
`]] }));
  readProject(dir);
  assert.equal(read(dir, '.playout/local.json'), local, 'local.json is not written from the repository');
  assert.equal(read(dir, '.playout/playout.json'), settingsText, 'nor anything else of that transaction');
  assert.ok(!fs.existsSync(leftover), 'and it is dropped');
});

test('an outside settings change is logged inside the write lock, once, after another process lets go', async (t) => {
  const dir = repo(t);
  const before = settingsRevision(dir);
  const lock = file(dir, '.playout/.write.lock');
  // Another process holds the lock for a moment.
  const other = spawn(process.execPath, ['-e', `const fs = require('node:fs'); fs.writeFileSync(${JSON.stringify(lock)}, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }), { flag: 'wx' }); setTimeout(() => fs.rmSync(${JSON.stringify(lock)}), 200);`]);
  while (!fs.existsSync(lock)) await new Promise((resolve) => setTimeout(resolve, 10));
  let started = Date.now();
  assert.equal(settingsRevision(dir), before, 'a read with nothing to log does not wait');
  assert.ok(Date.now() - started < 400);
  write(dir, { '.playout/playout.json': read(dir, '.playout/playout.json').replace('"name"', '"note": "by hand",\n  "name"') });
  started = Date.now();
  const after = settingsRevision(dir);
  assert.ok(Date.now() - started >= 20, 'logging the outside change waited for the lock');
  assert.notEqual(after, before);
  assert.equal(settingsRevision(dir), after, 'logged once');
  assert.equal(readSettingsHistory(dir).events.filter((e) => e.via === 'external').length, 1);
  await new Promise((resolve) => other.once('exit', resolve));
});

test('a record saved over an edit made outside Playout since its draft was read is refused, and the edit kept', (t) => {
  const dir = repo(t);
  const at = new Date().toISOString();
  write(dir, { '.playout/features/charts/record.json': { v: 1, id: 'charts', title: 'Charts', created: at, updated: at, brief: { text: 'x', size: 'feature' }, stage: {}, facts: {}, choices: {}, comments: [], runs: [] } });
  const draft = readRecord(dir, 'charts');
  const base = recordRevision(draft);
  assert.match(base, /^[0-9a-f]{64}$/, 'the revision is the SHA-256 of the file');
  // An agent adds a comment by hand; then something reads the record again.
  const outside = JSON.parse(read(dir, '.playout/features/charts/record.json'));
  outside.comments.push({ id: 'c1', text: 'From the agent' });
  write(dir, { '.playout/features/charts/record.json': outside });
  readRecord(dir, 'charts');
  const stale = (error) => error.status === 409 && error.message === STALE_MESSAGE;
  assert.throws(() => saveRecord(dir, { ...draft, title: 'Mine' }, null, { base }), stale);
  assert.throws(() => saveRecord(dir, Object.assign(draft, { title: 'Mine' })), stale, 'the revision travels with the record read');
  assert.throws(() => commitTransaction(dir, { featureRecord: { id: 'charts', record: { ...draft, title: 'Mine' }, base } }), stale);
  assert.deepEqual(readRecord(dir, 'charts').comments.map((c) => c.text), ['From the agent'], 'the outside comment survives');
  // Based on the latest, the save goes in, and returns the record as written with its new revision.
  const fresh = readRecord(dir, 'charts');
  const saved = saveRecord(dir, { ...fresh, title: 'Charts by both' }, null, { base: recordRevision(fresh) });
  assert.equal(recordRevision(saved), recordRevision(readRecord(dir, 'charts')));
  assert.equal(readRecord(dir, 'charts').title, 'Charts by both');
});

test('no generated full path or secret reaches a tracked file, and words a person or agent wrote are never rewritten', async (t) => {
  const { ctx, dir } = await makeFeature(t);
  assert.equal((await runPipeline(ctx, { auto: true })).ok, true);
  const home = playoutHome();
  const key = 'sk-' + 'a'.repeat(24);
  const dirty = `${dir}/src/app.js failed; see ${home}/state/x.json and ${os.homedir()}/notes.md; api_key=${key}; https://lane:hunter2@example.com`;
  const words = `Password: at least 8 characters. Bearer tokens only. Secret: none. Take token: reward from the game. Read ${dir}/src/app.js.`;
  const saved = update(ctx, (record) => ({
    record: { ...record, brief: { ...record.brief, text: words }, runs: [...record.runs, { ...record.runs.at(-1), errors: [dirty], note: words }] },
    log: { at: new Date().toISOString(), by: 'agent', seat: 'agent', op: 'note', args: { cmd: `node ${dir}/tools/x.mjs --token ${key}`, text: words } },
  }));
  addMetric(dir, ctx.featureId, { stage: 'check:build', ok: false, output: dirty });
  commitTransaction(dir, { audit: { op: 'note', reason: 'Checked by hand.', affected: [ctx.featureId] } });
  const record = readRecord(dir, ctx.featureId);
  const label = readProject(dir).folders[0].label;
  assert.equal(record.runs.at(-1).errors[0], `${label}/src/app.js failed; see $PLAYOUT_HOME/state/x.json and ~/notes.md; api_key=[private]; https://[private]@example.com`);
  assert.equal(record.brief.text, words, 'the brief is the person\'s words, kept byte for byte');
  assert.equal(record.runs.at(-1).note, words);
  assert.deepEqual(saved, record, 'the app gets the record as written');
  assert.equal(recordFingerprint(saved), recordFingerprint(record));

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
  const machine = [home, os.homedir(), fs.realpathSync(os.tmpdir()), os.tmpdir()];
  for (const rel of tracked) {
    // A person's own words may name a path (they are kept); every other line must not.
    const text = fs.readFileSync(path.join(dir, '.playout', rel), 'utf8').split(JSON.stringify(words).slice(1, -1)).join('');
    for (const where of [dir, ...machine]) assert.ok(!text.includes(where) && !text.includes(JSON.stringify(where).slice(1, -1)), `${rel} names ${where}`);
    assert.doesNotMatch(text, /sk-a{24}|hunter2/, `${rel} holds a secret`);
  }
});

test('an older inline "Decision needed:" line is an open question: shown, never answered, and it keeps the item waiting', (t) => {
  const dir = repo(t);
  write(dir, { 'work/SS-040/item.md': '# SS-040: Coach charts\n\nEnhancement\n\nDecision needed: Do coaches see goals?\n' });
  assert.deepEqual(readBacklog(dir).rows[0].questions, [{ question: 'Do coaches see goals?', options: [], readOnly: true }]);
  assert.deepEqual(readItem(dir, undefined, 'SS-040').questions.map((q) => q.question), ['Do coaches see goals?']);
  for (const d of readItem(dir, undefined, 'SS-040').decisions) answerItemDecision(dir, undefined, 'SS-040', d.id, { base: d.revision, choice: 'A', date: '2026-12-04' });
  assert.match(read(dir, 'BACKLOG.md'), /Coach charts \| Enhancement \| Coach \| Needs decision/, 'still waiting on the inline question');
});

test('a malformed decision or backlog is refused with a reason, never a TypeError', (t) => {
  const dir = repo(t);
  write(dir, { 'work/SS-040/decisions/D-02.md': OPEN('02', 'Show totals').replace('## Answer\n', '') });
  const d2 = readItem(dir, undefined, 'SS-040').decisions[1];
  assert.equal(d2.outcome, 'invalid');
  assert.throws(() => answerItemDecision(dir, undefined, 'SS-040', 'D-02', { base: d2.revision, choice: 'A', date: '2026-12-04' }), (e) => e.status === 409 && /cannot be answered until it is fixed/.test(e.message));
  write(dir, { 'BACKLOG.md': read(dir, 'BACKLOG.md').replace('| Area | Status |', '| Status | Status |') });
  const d1 = readItem(dir, undefined, 'SS-040').decisions[0];
  const before = read(dir, 'work/SS-040/decisions/D-01.md');
  assert.throws(() => answerItemDecision(dir, undefined, 'SS-040', 'D-01', { base: d1.revision, choice: 'A', date: '2026-12-04' }), (e) => e.status === 409 && /named twice/.test(e.message));
  assert.equal(read(dir, 'work/SS-040/decisions/D-01.md'), before, 'nothing written');
  assert.throws(() => setStatus(dir, undefined, 'SS-042', 'Queued', 'Done'), (e) => e.status === 409);
});

test('the tracking offer lists files Git tracks already that belong to this Mac, with the command that untracks them', (t) => {
  const dir = repo(t);
  write(dir, { '.playout/playbook-invites.json': '{"v":1,"invites":[]}', '.playout/local.json': '{"v":1,"folders":{}}', '.playout/features/x/out/builds.json': '[]' });
  const git = (...args) => spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
  assert.deepEqual(trackingOffer(dir).tracked, [], 'not a repository: nothing to list');
  git('init', '-q');
  git('add', '-A');
  git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'throwaway');
  assert.deepEqual(trackingOffer(dir).tracked, [
    { file: '.playout/features/x/out/builds.json', kind: 'historical', untrack: 'git rm --cached -- ".playout/features/x/out/builds.json"' },
    { file: '.playout/local.json', kind: 'local', untrack: 'git rm --cached -- ".playout/local.json"' },
    { file: '.playout/playbook-invites.json', kind: 'local', untrack: 'git rm --cached -- ".playout/playbook-invites.json"' },
  ]);
});

test('an Open decision that is malformed keeps the item at Needs decision, and a folder named like a decision is a problem, not EISDIR', (t) => {
  const dir = repo(t);
  write(dir, { 'work/SS-040/decisions/D-02.md': OPEN('02', 'Show totals').replace('- B: No', '- A: No') });
  fs.mkdirSync(file(dir, 'work/SS-040/decisions/D-03.md'));
  const item = readItem(dir, undefined, 'SS-040');
  assert.deepEqual(item.decisions.map((d) => [d.name, d.outcome]), [['D-01.md', 'open'], ['D-02.md', 'invalid'], ['D-03.md', 'invalid']]);
  assert.match(item.decisions[2].problems.join(), /D-03\.md is not a file/);
  assert.equal(readBacklog(dir).rows[0].decisions.length, 3);
  assert.throws(() => answerItemDecision(dir, undefined, 'SS-040', 'D-03', { base: 'x', choice: 'A', date: '2026-12-04' }), (e) => e.status === 409);
  const result = answerItemDecision(dir, undefined, 'SS-040', 'D-01', { base: item.decisions[0].revision, choice: 'A', date: '2026-12-04' });
  assert.equal(result.status.changed, false, 'D-02 still says Open');
  assert.match(read(dir, 'BACKLOG.md'), /Coach \| Needs decision/);
});

test('the status route keeps Needs decision exactly while a question is open, counting one spelled open or a folder named D-NN.md', (t) => {
  const dir = repo(t);
  const refusedWith = (reason) => (e) => e.status === 409 && e.fields?.reason === reason;
  assert.throws(() => setStatus(dir, undefined, 'SS-040', 'Needs decision', 'In progress'), refusedWith('open-question'));
  assert.throws(() => setStatus(dir, undefined, 'SS-040', 'Needs decision', 'Queued'), refusedWith('open-question'));
  assert.throws(() => setStatus(dir, undefined, 'SS-042', 'Queued', 'Needs decision'), refusedWith('no-question'));
  assert.throws(() => setStatus(dir, undefined, 'SS-042', 'Queued', 'Open'), (e) => e.status === 400 && e.fields?.reason === 'unknown-status');
  assert.match(read(dir, 'BACKLOG.md'), /Coach \| Needs decision \|[\s\S]*Bug \| \| Queued \|/);
  // Both decisions answered, but one more says "status:open" in its own spelling: still open.
  for (const d of readItem(dir, undefined, 'SS-040').decisions) answerItemDecision(dir, undefined, 'SS-040', d.id, { base: d.revision, choice: 'A', date: '2026-12-04' });
  write(dir, {
    'work/SS-040/decisions/D-03.md': OPEN('03', 'Totals').replace('Status: Open', 'status:open'),
    'work/SS-040/item.md': '# SS-040: Coach charts\n\nEnhancement\n\n## Desired behavior\n\nCharts.\n\n## Desired user experience and UI\n\nNo UI change\n\n## Definition of done\n\nShown.\n',
  });
  assert.throws(() => setStatus(dir, undefined, 'SS-040', 'Queued', 'In progress'), refusedWith('open-question'));
  setStatus(dir, undefined, 'SS-040', 'Queued', 'Needs decision');
  // A folder named like a decision holds it too.
  fs.mkdirSync(file(dir, 'work/SS-042/decisions/D-01.md'), { recursive: true });
  setStatus(dir, undefined, 'SS-042', 'Queued', 'Needs decision');
  assert.throws(() => setStatus(dir, undefined, 'SS-042', 'Needs decision', 'Queued'), refusedWith('open-question'));
});

test('a settings draft based on an older version is refused under the lock, even after a second read; the outside edit stays', (t) => {
  const dir = repo(t);
  const draft = prepareSettingsWrite(dir, { base: settingsRevision(dir) });
  write(dir, { '.playout/PROJECT.md': 'Edited by hand.\n' });
  settingsRevision(dir); // a second read logs the outside change; it must not make the old draft current
  assert.throws(
    () => commitSettings(dir, draft, new Map([['PROJECT.md', 'My draft.\n']]), { who: { by: 'Lane', seat: 'product', at: new Date().toISOString() }, via: 'file' }),
    (error) => error.status === 409 && error.message === STALE_MESSAGE && error.fields.draft['PROJECT.md'] === 'My draft.\n',
  );
  assert.equal(read(dir, '.playout/PROJECT.md'), 'Edited by hand.\n');
});

test('a check command with any absolute path (a tool under /opt) is kept in local.json, not in the shared playout.json', (t) => {
  const dir = repo(t);
  const project = readProject(dir);
  const at = new Date().toISOString();
  const lint = '/opt/build-tools/bin/check --all';
  const next = JSON.stringify({ ...project.settings, checks: { lint, test: 'npm test 2>/dev/null', docs: 'curl -s https://example.invalid/x' } }, null, 2);
  commitSettings(dir, prepareSettingsWrite(dir), new Map([['playout.json', next]]), { who: { by: 'Lane', seat: 'product', at }, via: 'file' });
  assert.deepEqual(JSON.parse(read(dir, '.playout/playout.json')).checks, { test: 'npm test 2>/dev/null', docs: 'curl -s https://example.invalid/x' });
  assert.deepEqual(JSON.parse(read(dir, '.playout/local.json')).checks, { lint });
  assert.equal(readProject(dir).settings.checks.lint, lint, 'it still runs on this Mac');
});

test('PL-092: another folder\'s setup, build and test commands that name this Mac\'s paths are kept in local.json, by label, and read merged', (t) => {
  const dir = repo(t);
  const project = readProject(dir);
  const mine = { setup: 'cp "$HOME/secrets/.env" .', build: '/opt/tools/build --all', test: `${dir}/tools/test.sh` };
  const next = JSON.stringify({ ...project.settings, checks: { test: 'npm test', folders: { API: { ...mine, lint: 'npm run lint' }, Web: { setup: 'npm ci' } } } }, null, 2);
  commitSettings(dir, prepareSettingsWrite(dir), new Map([['playout.json', next]]), { who: { by: 'Lane', seat: 'product', at: new Date().toISOString() }, via: 'file' });
  const shared = read(dir, '.playout/playout.json');
  assert.deepEqual(JSON.parse(shared).checks, { test: 'npm test', folders: { API: { lint: 'npm run lint' }, Web: { setup: 'npm ci' } } });
  assert.ok(!shared.includes('/opt/tools') && !shared.includes('$HOME') && !shared.includes(dir));
  assert.deepEqual(JSON.parse(read(dir, '.playout/local.json')).checks, { folders: { API: mine } });
  assert.deepEqual(readProject(dir).settings.checks.folders, { API: { lint: 'npm run lint', ...mine }, Web: { setup: 'npm ci' } }, 'they still run on this Mac');
});

test('a check command with a home path or an absolute path in any characters stays out of playout.json, on a settings write and on the move', (t) => {
  const mine = {
    tilde: '~ --check', home: '~/bin/lint', var: '$HOME/bin/lint', braces: 'sh "${HOME}/x.sh"', windows: '%USERPROFILE%\\bin\\lint.cmd',
    unicode: '/\u5de5\u5177/deploy-check', accented: 'run /\u00e9t\u00e9/check',
    include: 'cc -I/usr/local/include x.c', comma: 'lint a.js,/opt/tools/x', at: 'curl -d @/Users/bob/x.json', backtick: 'run `/opt/bin/lint`',
    spaced: 'run "/ My Tools/lint"', jorg: '~j\u00f6rg/bin/lint',
    // PL-113: more spellings of a machine path.
    fileUrl: 'open file:///Users/x', unc: 'copy \\\\server\\share\\x .', isystem: 'cc -isystem/usr/include x.c', bracket: 'run [/opt/x]',
    brace: 'run {/opt/x}', plus: 'tool +/opt/x', profile: 'run $USERPROFILE\\x', ps: 'run $env:USERPROFILE\\x', appdata: 'run %LOCALAPPDATA%\\x',
    quotedFolder: 'cp a "/opt/x/"',
  };
  // Look-alikes that are not machine paths stay shared: after a comma, @, [, {, + or an option a path counts only when
  // its first folder is a host root, and a quoted /regex/ is not a path (PL-113).
  const portable = {
    scoped: 'npm i @scope/pkg', divide: 'echo 4 / 2', relative: 'tsc -p ./tsconfig.json', list: 'eslint a.js,b.js', option: 'cc -Iinclude x.c',
    sed: 'sed s,/a,/b, x', awk: "awk '/ error/'", regex: "awk '/error/ {print}'", grep: 'grep "/warn/" x.log', optionPath: 'cc -Ifoo/bar x.c',
    charClass: 'tr [/a-z] x', glob: 'ls {/a,/b}', plusRel: 'tool +/foo', atRel: 'curl -d @/data x',
  };
  const shared = { test: 'npm test', tilde: 'node a~b.js' };
  const dir = repo(t);
  const project = readProject(dir);
  const next = JSON.stringify({ ...project.settings, checks: { ...shared, ...mine, tilde: mine.tilde, ...portable } }, null, 2);
  commitSettings(dir, prepareSettingsWrite(dir), new Map([['playout.json', next]]), { who: { by: 'Lane', seat: 'product', at: new Date().toISOString() }, via: 'file' });
  assert.deepEqual(JSON.parse(read(dir, '.playout/playout.json')).checks, { test: 'npm test', ...portable });
  assert.deepEqual(JSON.parse(read(dir, '.playout/local.json')).checks, mine);

  const root = twoFeatures(t);
  const v1 = JSON.parse(read(root, '.playout/playout.json'));
  write(root, { '.playout/playout.json': { ...v1, checks: { ...mine, keep: 'node a~b.js', ...portable } } });
  assert.equal(migrateProject(root).moved, true);
  assert.deepEqual(JSON.parse(read(root, '.playout/playout.json')).checks, { keep: 'node a~b.js', ...portable });
  assert.deepEqual(JSON.parse(read(root, '.playout/local.json')).checks, mine);
});

test('a check command that names this Mac\'s path is kept in local.json and still runs here; a record\'s generated output loses its paths', (t) => {
  const dir = repo(t);
  const project = readProject(dir);
  const at = new Date().toISOString();
  const build = `${dir}/scripts/build.sh --fast`;
  const allowed = `${os.homedir()}/bin/lint`;
  const next = JSON.stringify({ ...project.settings, checks: { build, test: 'npm test', allow: ['npm run e2e', allowed] } }, null, 2);
  commitSettings(dir, prepareSettingsWrite(dir), new Map([['playout.json', next]]), { who: { by: 'Lane', seat: 'product', at }, via: 'file' });
  const shared = read(dir, '.playout/playout.json');
  assert.deepEqual(JSON.parse(shared).checks, { test: 'npm test', allow: ['npm run e2e'] });
  for (const where of [dir, os.homedir()]) {
    assert.ok(!shared.includes(where), `playout.json names ${where}`);
    assert.ok(!read(dir, '.playout/settings-log.jsonl').includes(where), `the settings log names ${where}`);
  }
  assert.deepEqual(JSON.parse(read(dir, '.playout/local.json')).checks, { build, allow: [allowed] });
  assert.deepEqual(readProject(dir).settings.checks, { test: 'npm test', allow: ['npm run e2e', allowed], build }, 'read merged: it still runs on this Mac');

  write(dir, { '.playout/features/charts/record.json': { v: 1, id: 'charts', title: 'charts', created: at, updated: at, brief: { text: `Keep ${dir}/App as it is.`, size: 'feature' }, stage: {}, facts: {}, choices: {}, comments: [], runs: [] } });
  const record = readRecord(dir, 'charts');
  const saved = saveRecord(dir, { ...record, runs: [{ stage: 'review', at, ok: false, checks: [{ name: 'build', cmd: build, not_run: `not allowed: ${build}`, output: `${os.homedir()}/x failed` }] }] }, null, { base: recordRevision(record) });
  const text = read(dir, '.playout/features/charts/record.json');
  assert.equal(saved.runs[0].checks[0].not_run, 'not allowed: ./scripts/build.sh --fast'.replace('./', `${readProject(dir).folders[0].label}/`));
  assert.equal(JSON.parse(text).brief.text, `Keep ${dir}/App as it is.`, 'the brief is the person\'s words');
  assert.ok(!JSON.stringify(JSON.parse(text).runs).includes(dir) && !JSON.stringify(JSON.parse(text).runs).includes(os.homedir()));
});

test('a check command holding a secret, or any known folder\'s full path, is kept local-only and never in playout.json', (t) => {
  const dir = repo(t);
  const project = readProject(dir);
  const api = tempDir(t, 'api-');
  const at = new Date().toISOString();
  const { repo: _, ...rest } = project.settings;
  const checks = {
    build: 'npm run build -- --token=abc123secret',
    test: 'GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwx npm test',
    screens: `node ${api}/scripts/shots.mjs`,
    allow: ['npm run lint', 'curl -H "Authorization: Bearer abcdefghijklmnop" https://ci'],
  };
  const next = { ...rest, folders: [...project.folders.map((f) => ({ label: f.label, path: f.dir })), { label: 'api', path: api }], checks };
  commitSettings(dir, prepareSettingsWrite(dir), new Map([['playout.json', JSON.stringify(next, null, 2)]]), { who: { by: 'Lane', seat: 'product', at }, via: 'file' });
  const shared = read(dir, '.playout/playout.json');
  assert.deepEqual(JSON.parse(shared).checks, { allow: ['npm run lint'] });
  for (const secret of ['abc123secret', 'ghp_', 'Bearer', api]) {
    assert.ok(!shared.includes(secret), `playout.json holds ${secret}`);
    assert.ok(!read(dir, '.playout/settings-log.jsonl').includes(secret), `the settings log holds ${secret}`);
  }
  assert.deepEqual(JSON.parse(read(dir, '.playout/local.json')).checks, { build: checks.build, test: checks.test, screens: checks.screens, allow: [checks.allow[1]] });
  assert.deepEqual(readProject(dir).settings.checks, { allow: checks.allow, build: checks.build, test: checks.test, screens: checks.screens }, 'they still run on this Mac');
});

test('own words under a decision named like a generated field ("output", "path") are kept exactly, on save and in the move', (t) => {
  const dir = repo(t);
  const at = new Date().toISOString();
  const words = `Write it to ${dir}/out and use --token=abc123secret as before.`;
  write(dir, { '.playout/features/charts/record.json': { v: 1, id: 'charts', title: 'charts', created: at, updated: at, brief: { text: 'x', size: 'feature' }, stage: {}, facts: {}, choices: {}, comments: [], runs: [] } });
  const record = readRecord(dir, 'charts');
  const own = { output: { text: words, by: 'Lane', seat: 'product', at }, path: { text: words, by: 'Lane', seat: 'product', at } };
  const choices = { output: { option: '_own', by: 'Lane', at, note: words } };
  const comments = [{ id: 'c1', on: { kind: 'decision', ref: 'output' }, text: words, cmd: words, by: 'Sam', at }];
  const saved = saveRecord(dir, { ...record, own, choices, comments, notes: { output: words } }, null, { base: recordRevision(record) });
  const back = JSON.parse(read(dir, '.playout/features/charts/record.json'));
  for (const value of [saved.own.output.text, saved.own.path.text, back.own.output.text, back.choices.output.note, back.comments[0].text, back.comments[0].cmd, back.notes.output]) assert.equal(value, words);  // The move cleans each record with the same cleaner: these bytes stay as they are.
  const text = read(dir, '.playout/features/charts/record.json');
  assert.equal(cleanJsonText(text, sanitizer(dir)), text);
});

test('settings with a credential-named key are refused with the reason, and nothing is saved', (t) => {
  const dir = repo(t);
  const before = read(dir, '.playout/playout.json');
  for (const key of ['apiKey', 'token', 'secret', 'password', 'GITHUB_TOKEN']) {
    const next = JSON.stringify({ ...JSON.parse(before), integrations: { ci: { [key]: 'x' } } });
    assert.throws(
      () => commitSettings(dir, prepareSettingsWrite(dir), new Map([['playout.json', next]]), { who: { by: 'Lane', seat: 'product', at: new Date().toISOString() }, via: 'file' }),
      (error) => error.status === 400 && error.message === `Nothing was saved: "integrations.ci.${key}" looks like a credential, and playout.json is shared through the repository.`,
    );
  }
  assert.equal(read(dir, '.playout/playout.json'), before);
});

test('report and update files are written inside the lock; a machine path in a report line or in checks never reaches them', async (t) => {
  const { writeReport } = await import('../../src/server/reports.js');
  const { writeUpdate } = await import('../../src/server/updates.js');
  const dir = repo(t);
  const label = readProject(dir).folders[0].label;
  const lock = file(dir, '.playout/.write.lock');
  fs.writeFileSync(lock, JSON.stringify({ owner: 'other', pid: process.pid, host: os.hostname(), at: new Date().toISOString() }));
  const report = { order: 'form', spec: 'abc12345', line: `Open ${dir}/App/Form.swift and add a field.`, happened: `There is no ${dir}/App/Form.swift.`, fix: 'Name the file.' };
  assert.throws(() => writeReport(dir, report), (e) => e.status === 409, 'a report waits for the lock like every canonical write');
  fs.rmSync(lock);
  const written = fs.readFileSync(writeReport(dir, report).file, 'utf8');
  assert.match(written, new RegExp(`^line: Open ${label}/App/Form\\.swift and add a field\\.$`, 'm'));
  assert.match(written, new RegExp(`^happened: There is no ${dir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/App/Form\\.swift\\.$`, 'm'), 'what the agent found is its own words, kept');
  const update = fs.readFileSync(writeUpdate(dir, { feature: 'charts', order: 'form', spec: 'abc12345', status: 'done', did: 'Added it.', checks: `node ${dir}/tools/test.mjs --token ghp_${'a'.repeat(20)} passed`, by: 'agent' }).file, 'utf8');
  assert.match(update, new RegExp(`^checks: node ${label}/tools/test\\.mjs --token \\[private\\] passed$`, 'm'));
});

test('the offered .gitignore ignores hidden files at any depth and stray files in features/, as the classifier does, and keeps its own two', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'playout-ignore-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dot = path.join(dir, '.playout');
  const files = ['kits/.DS_Store', 'features/f/evidence/.DS_Store', 'profile/revisions/abc/.DS_Store', 'features/f/.hidden/x.json', '.DS_Store',
    'features/stray.txt', 'features/notes.md', 'kits/team.json', 'features/f/evidence/sketch.png', 'features/f/record.json', 'profile/revisions/abc/r.json', '.gitignore', '.gitattributes'];
  for (const rel of files) {
    fs.mkdirSync(path.dirname(path.join(dot, rel)), { recursive: true });
    fs.writeFileSync(path.join(dot, rel), rel === '.gitignore' ? PROJECT_GITIGNORE : 'x');
  }
  spawnSync('git', ['init', '-q'], { cwd: dir });
  for (const rel of files) {
    const ignored = spawnSync('git', ['check-ignore', '-q', `.playout/${rel}`], { cwd: dir }).status === 0;
    assert.equal(ignored, classifyProjectFile(rel) === 'local', rel);
  }
});

test('an item.md with Git conflict markers is a visible conflict on its row, read only: it cannot start and its decisions cannot be answered', (t) => {
  const dir = repo(t);
  const [d1] = readItem(dir, undefined, 'SS-040').decisions;
  write(dir, {
    'work/SS-042/item.md': FULL_BUG.replace('They reset at midnight.\n', '<<<<<<< HEAD\nThey reset at midnight.\n=======\nThey reset at noon.\n>>>>>>> theirs\n'),
    'work/SS-040/item.md': '# SS-040: Coach charts\n\nEnhancement\n<<<<<<< HEAD\n=======\n>>>>>>> theirs\n',
  });
  const backlog = readBacklog(dir);
  const row = backlog.rows.find((r) => r.id === 'SS-042');
  assert.equal(row.readOnly, true);
  assert.deepEqual(row.problems, ['work/SS-042/item.md has Git conflict markers']);
  assert.equal(readItem(dir, undefined, 'SS-042').readOnly, true);
  const before = read(dir, 'BACKLOG.md');
  assert.throws(() => setStatus(dir, undefined, 'SS-042', 'Queued', 'In progress'), (e) => e.status === 409 && e.fields.reason === 'conflict-markers' && /work\/SS-042\/item\.md has Git conflict markers/.test(e.message));
  const decision = read(dir, 'work/SS-040/decisions/D-01.md');
  assert.throws(() => answerItemDecision(dir, undefined, 'SS-040', 'D-01', { base: d1.revision, choice: 'A', date: '2026-12-05' }), (e) => e.status === 409 && e.fields.reason === 'conflict-markers' && e.fields.draft.choice === 'A');
  assert.equal(read(dir, 'BACKLOG.md'), before, 'nothing written');
  assert.equal(read(dir, 'work/SS-040/decisions/D-01.md'), decision);
});

test('a row whose work folder is missing is a read only conflict with its problem; only that row: the others stay writable (section 6)', (t) => {
  const dir = repo(t);
  fs.rmSync(file(dir, 'work/SS-040'), { recursive: true });
  const backlog = readBacklog(dir);
  assert.equal(backlog.readOnly, false, 'the file itself reads with certainty');
  const [gone, other] = backlog.rows;
  assert.deepEqual([gone.readOnly, gone.problems], [true, ['work/SS-040/ is missing']]);
  assert.equal(other.readOnly, false);
  assert.throws(() => setStatus(dir, undefined, 'SS-040', 'Needs decision', 'Queued'), (e) => e.status === 409 && e.fields.reason === 'missing-folder');
  setStatus(dir, undefined, 'SS-042', 'Queued', 'In progress');
  assert.equal(read(dir, 'BACKLOG.md'), BACKLOG().replace('| Bug | | Queued |', '| Bug | | In progress |'), 'only the other row\'s cell changed');
});

test('a row whose work folder has no item.md is read only with its problem: its status and decisions are refused (PL-103)', (t) => {
  const dir = repo(t);
  write(dir, { 'BACKLOG.md': BACKLOG().replace('| Bug | | Queued |', '| Bug | | In progress |') });
  fs.rmSync(file(dir, 'work/SS-042/item.md'));
  fs.rmSync(file(dir, 'work/SS-040/item.md'));
  const backlog = readBacklog(dir);
  assert.deepEqual(backlog.rows.map((r) => [r.id, r.readOnly, r.problems]), [
    ['SS-040', true, ['work/SS-040/item.md is missing']], ['SS-042', true, ['work/SS-042/item.md is missing']]]);
  const item = readItem(dir, undefined, 'SS-040');
  assert.deepEqual([item.readOnly, item.problems], [true, ['work/SS-040/item.md is missing']]);
  const before = read(dir, 'BACKLOG.md');
  // A move between statuses other than the starting one, which the full-form check never looks at.
  assert.throws(() => setStatus(dir, undefined, 'SS-042', 'In progress', 'Done'), (e) => e.status === 409 && e.fields.reason === 'missing-item' && /work\/SS-042\/item\.md is missing/.test(e.message));
  const decision = read(dir, 'work/SS-040/decisions/D-01.md');
  assert.throws(() => answerItemDecision(dir, undefined, 'SS-040', 'D-01', { base: item.decisions[0].revision, choice: 'A', date: '2026-12-05' }), (e) => e.status === 409 && e.fields.reason === 'missing-item' && e.fields.draft.choice === 'A');
  assert.equal(read(dir, 'BACKLOG.md'), before, 'nothing written');
  assert.equal(read(dir, 'work/SS-040/decisions/D-01.md'), decision);
});

test('a UI refactor whose current.html shows an image that is not in its folder cannot start, and the image is named', (t) => {
  const dir = repo(t);
  write(dir, {
    'BACKLOG.md': `${BACKLOG()}| [SS-043](work/SS-043/) | Home screen | UI refactor | | Queued |\n`,
    'work/SS-043/item.md': '# SS-043: Home screen\n\nUI refactor\n\n## Intent\n\nCalmer.\n\n## Definition of done\n\nCalm.\n',
    'work/SS-043/current.html': '<main><img src="./shots/home.png"><img src="data:image/png;base64,AA"><img src="https://example.com/a.png"></main>',
    'work/SS-043/wireframe.html': '<p>Calm</p>',
  });
  const before = read(dir, 'BACKLOG.md');
  assert.throws(() => setStatus(dir, undefined, 'SS-043', 'Queued', 'In progress'), (e) => e.status === 409 && e.fields.reason === 'light' && /current\.html image shots\/home\.png/.test(e.message) && e.fields.missing.length === 1);
  assert.equal(read(dir, 'BACKLOG.md'), before);
  write(dir, { 'work/SS-043/shots/home.png': 'png' });
  setStatus(dir, undefined, 'SS-043', 'Queued', 'In progress');
});

test('PL-101: a setext heading and markers quoted in a code block are not a conflict; a real conflict still is', (t) => {
  const dir = repo(t);
  const fence = '`'.repeat(3);
  const quoted = `${fence}\n<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> branch\n${fence}\n`;
  const healthy = { setext: 'They reset at midnight.\n\nNotes\n=======\n', quoted: `They reset at midnight.\n\n${quoted}` };
  const flagged = Object.keys(healthy).filter((k) => {
    write(dir, { 'work/SS-042/item.md': FULL_BUG.replace('They reset at midnight.\n', healthy[k]) });
    const row = readBacklog(dir).rows.find((r) => r.id === 'SS-042');
    return row.readOnly || row.problems.length || readItem(dir, undefined, 'SS-042').readOnly;
  });
  assert.deepEqual(flagged, [], 'a heading underlined with seven = signs, and markers quoted in a code block, are not a conflict');
  // A real conflict next to a quoted one is still caught, on status change and on answer with one reason.
  write(dir, { 'work/SS-042/item.md': `${FULL_BUG}\n${quoted}\n<<<<<<< HEAD\nA\n=======\nB\n>>>>>>> theirs\n` });
  assert.equal(readItem(dir, undefined, 'SS-042').readOnly, true);
  assert.throws(() => setStatus(dir, undefined, 'SS-042', 'Queued', 'In progress'), (e) => e.status === 409 && e.fields.reason === 'conflict-markers');
});

test('PL-101: a BACKLOG.md conflict is refused as conflict-markers on answer too, with the draft', (t) => {
  const dir = repo(t);
  const [d1] = readItem(dir, undefined, 'SS-040').decisions;
  write(dir, { 'BACKLOG.md': `${BACKLOG()}<<<<<<< HEAD\n=======\n>>>>>>> theirs\n` });
  assert.throws(() => answerItemDecision(dir, undefined, 'SS-040', 'D-01', { base: d1.revision, choice: 'A' }), (e) => e.status === 409 && e.fields.reason === 'conflict-markers' && e.fields.draft.choice === 'A');
});

test('PL-101: a UI refactor finds each image current.html shows that is on disk, however it is written or wherever it is', (t) => {
  const dir = repo(t);
  const html = (srcs) => `<main>${srcs.map((src) => `<img src="${src}">`).join('')}</main>`;
  write(dir, {
    'BACKLOG.md': `${BACKLOG()}| [SS-043](work/SS-043/) | Home screen | UI refactor | | Queued |\n`,
    'work/SS-043/item.md': '# SS-043: Home screen\n\nUI refactor\n\n## Intent\n\nCalmer.\n\nNotes\n=======\n\n## Definition of done\n\nCalm.\n',
    'work/SS-043/wireframe.html': '<p>Calm</p>',
    'work/SS-043/shots/my home.png': 'png',
    'work/SS-043/a/b/c/d/deep.png': 'png',
    'work/SS-043/decisions/chart.png': 'png',
    'work/SS-043/shots/new.avif': 'avif',
    'work/SS-042/shots/other.png': 'png',
  });
  const one = (src) => {
    write(dir, { 'work/SS-043/current.html': html([src]) });
    try { return setStatus(dir, undefined, 'SS-043', 'Queued', 'In progress'), null; } catch (e) { return e; } finally { write(dir, { 'BACKLOG.md': `${BACKLOG()}| [SS-043](work/SS-043/) | Home screen | UI refactor | | Queued |\n` }); }
  };
  assert.deepEqual(['shots/my%20home.png', 'a/b/c/d/deep.png', 'decisions/chart.png', 'shots/new.avif'].filter((src) => one(src)), [], 'each is on disk');
  // Truly missing, or outside the folder: still named.
  // A link that leads out of the folder is not served (sendItemFile), so it is not there either.
  try { fs.symlinkSync(file(dir, 'work/SS-042/shots/other.png'), file(dir, 'work/SS-043/shots/link.png')); } catch (error) {
    if (error.code !== 'EPERM') throw error; // file links need privileges here: link.png is then simply missing
  }
  write(dir, { 'work/SS-043/.hidden/a.png': 'png' });
  const long = `${'x'.repeat(5000)}.png`;
  for (const [src, name] of [['shots/gone.png', 'shots/gone.png'], ['shots/my%20gone.png', 'shots/my gone.png'], ['../SS-042/shots/other.png', '../SS-042/shots/other.png'],
    ['shots/link.png', 'shots/link.png'], ['.hidden/a.png', '.hidden/a.png'], ['a%00.png', 'a\0.png'], [long, long]]) {
    const e = one(src);
    assert.ok(e && e.status === 409 && e.fields.reason === 'light' && e.fields.missing.includes(`current.html image ${name}`), src);
  }
});

test('a record whose answer to one decision is malformed is a conflict, read only: a comment is refused and the file kept', (t) => {
  const dir = repo(t);
  const at = new Date().toISOString();
  const stage = { decisions: { decisions: [{ id: 'chart', title: 'Chart type', options: [] }] } };
  const record = { v: 1, id: 'charts', title: 'Charts', created: at, updated: at, brief: { text: 'x', size: 'feature' }, stage, facts: {}, choices: { chart: [] }, comments: [], runs: [] };
  write(dir, { '.playout/features/charts/record.json': record });
  const before = read(dir, '.playout/features/charts/record.json');
  // In plain words (PL-104): the decision by its title and what is wrong, never a code shape such as { option, ... }.
  const plain = (e, problem) => e.message.includes(`cannot be used: ${problem}.`) && !/[{}]|"choices"|"own"/.test(e.message);
  const conflict = (e) => e.status === 409 && e.fields.reason === 'invalid' && plain(e, 'the answer saved for the decision "Chart type" does not say which option was chosen');
  assert.throws(() => readRecord(dir, 'charts'), conflict);
  const who = { by: 'Lane', seat: 'product', at };
  assert.throws(() => update({ projectDir: dir, featureId: 'charts' }, (r) => comment(r, { on: { kind: 'brief', ref: 'brief' }, kind: 'scope', text: 'Hi' }, who)), conflict);
  assert.equal(read(dir, '.playout/features/charts/record.json'), before);
  write(dir, { '.playout/features/charts/record.json': { ...record, choices: {}, own: { chart: { by: 'Lane' } } } });
  assert.throws(() => readRecord(dir, 'charts'), (e) => e.status === 409 && plain(e, 'the answer in own words saved for the decision "Chart type" has no words'));
  // A decision the record does not list is named by its id.
  write(dir, { '.playout/features/charts/record.json': { ...record, choices: { gone: { by: 'Lane' } } } });
  assert.throws(() => readRecord(dir, 'charts'), (e) => e.status === 409 && plain(e, 'the answer saved for the decision "gone" does not say which option was chosen'));
});

test('a decision-level link says who answers a D-NN: the file answers for "backlog", Playout for "record", and two writable copies are a conflict (PL-058)', (t) => {
  const dir = repo(t);
  const label = readProject(dir).folders[0].label;
  const at = new Date().toISOString();
  const feature = (id, decisions, choices = {}) => write(dir, { [`.playout/features/${id}/record.json`]: { v: 1, id, title: id, created: at, updated: at, brief: { text: 'x', size: 'feature' }, stage: { decisions: { decisions, settled: [] } }, facts: {}, choices, comments: [], runs: [] } });
  const link = (decision, authority) => ({ repo: label, item: 'SS-040', decision, ...(authority ? { authority } : {}) });
  feature('charts', [
    { id: 'weekly', title: 'Weekly first', link: link('D-01', 'backlog') },
    { id: 'totals', title: 'Show totals', link: link('D-02', 'record') },
  ]);
  const shown = () => Object.fromEntries(readItem(dir, undefined, 'SS-040').decisions.map((d) => [d.id, d]));
  let ds = shown();
  assert.deepEqual([ds['D-01'].authority, ds['D-01'].writable, ds['D-01'].conflict], ['backlog', true, null]);
  assert.deepEqual(ds['D-01'].links, [{ feature: 'charts', decision: 'weekly', title: 'Weekly first', authority: 'backlog' }]);
  assert.equal(ds['D-02'].authority, 'record');
  assert.equal(ds['D-02'].writable, false);
  assert.match(ds['D-02'].conflict, /not marked "Authority: record", so both copies can be written/);
  const before = read(dir, 'work/SS-040/decisions/D-02.md');
  assert.throws(() => answerItemDecision(dir, undefined, 'SS-040', 'D-02', { base: ds['D-02'].revision, choice: 'A' }), (e) => e.status === 409 && e.fields.reason === 'conflict' && e.fields.draft.choice === 'A');
  assert.equal(read(dir, 'work/SS-040/decisions/D-02.md'), before, 'nothing written');

  // Marked as the generated view: Playout answers it, the file is read only, no conflict.
  write(dir, { 'work/SS-040/decisions/D-02.md': before.replace('Status: Open\n', 'Status: Open\nAuthority: record\n') });
  ds = shown();
  assert.deepEqual([ds['D-02'].authority, ds['D-02'].writable, ds['D-02'].conflict], ['record', false, null]);
  assert.throws(() => answerItemDecision(dir, undefined, 'SS-040', 'D-02', { base: ds['D-02'].revision, choice: 'A' }), (e) => e.status === 409 && e.fields.reason === 'authority');

  // The feature chose in its own copy of a question the file answers: both copies written.
  feature('charts', [{ id: 'weekly', title: 'Weekly first', link: link('D-01', 'backlog') }], { weekly: { option: 'a', by: 'Lane', at } });
  ds = shown();
  assert.match(ds['D-01'].conflict, /has its own choice too/);
  assert.equal(ds['D-01'].writable, false);
  assert.throws(() => answerItemDecision(dir, undefined, 'SS-040', 'D-01', { base: ds['D-01'].revision, choice: 'A' }), (e) => e.status === 409 && e.fields.reason === 'conflict');

  // An authority Playout does not know is never guessed.
  feature('charts', [{ id: 'weekly', title: 'Weekly first', link: link('D-01', 'mine') }]);
  assert.match(shown()['D-01'].conflict, /authority "mine", which must be "backlog" or "record"/);
  // No decision-level link: the file answers, as a question born in the item.
  feature('charts', []);
  ds = shown();
  assert.deepEqual([ds['D-01'].authority, ds['D-01'].writable, ds['D-01'].conflict, ds['D-01'].links], ['backlog', true, null, []]);
  assert.equal(answerItemDecision(dir, undefined, 'SS-040', 'D-01', { base: ds['D-01'].revision, choice: 'B', date: '2026-12-05' }).decision.answer.choice, 'B');
});

test('a decision its linked D-NN answers counts as answered through the link\'s letters, and never silently when they do not map (PL-106)', (t) => {
  const dir = repo(t);
  const label = readProject(dir).folders[0].label;
  const sample = JSON.parse(fs.readFileSync(new URL('../../samples/trail-notes/record.json', import.meta.url), 'utf8'));
  const { 'share-report': _, ...choices } = sample.choices;
  delete sample.kitPin; // so a kit change writes it again
  const feature = (decision, options) => write(dir, { '.playout/features/trail-notes/record.json': {
    ...sample, choices,
    stage: { ...sample.stage, decisions: { ...sample.stage.decisions, decisions: sample.stage.decisions.decisions.map((d) => (d.id === 'share-report' ? { ...d, link: { repo: label, item: 'SS-040', decision, authority: 'backlog', options } } : d)) } },
  } });
  const notDecided = () => readyCheck(readRecord(dir, 'trail-notes')).find((l) => l.id === 'open').detail.includes('is not decided');
  const shown = (d) => readItem(dir, undefined, 'SS-040').decisions.find((x) => x.id === d);
  feature('D-01', { A: 'text-copy', B: 'report-link' });
  assert.equal(readRecord(dir, 'trail-notes').choices['share-report'], undefined, 'Open: nothing chosen');
  assert.equal(notDecided(), true);

  answerItemDecision(dir, undefined, 'SS-040', 'D-01', { base: shown('D-01').revision, choice: 'B', date: '2026-12-05' });
  const record = readRecord(dir, 'trail-notes');
  assert.deepEqual(record.choices['share-report'], { option: 'report-link', by: 'SS-040 D-01', at: '2026-12-05', from: { repo: label, item: 'SS-040', decision: 'D-01' } });
  assert.equal(notDecided(), false, 'the Spec gate treats it as answered');
  assert.deepEqual([shown('D-01').conflict, shown('D-01').option], [null, 'report-link']);
  // The file stays the only copy: a save leaves the derived choice out, and the file is not taken for a second one.
  saveRecord(dir, record);
  assert.equal(JSON.parse(read(dir, '.playout/features/trail-notes/record.json')).choices['share-report'], undefined);
  assert.equal(readRecord(dir, 'trail-notes').choices['share-report'].option, 'report-link');
  assert.equal(shown('D-01').conflict, null);
  // A kit change writes every record again: never with the choice the file answers.
  const pinned = prepareKitChange(dir, { kit: 'old-kit' }, { kit: null }, []).find(([rel]) => rel.includes('trail-notes'));
  assert.equal(JSON.parse(pinned[1]).choices['share-report'], undefined);
  assert.equal(JSON.parse(pinned[1]).kitPin.id, 'old-kit');
  // Its note is the file's: a note on it here is refused, never kept for a moment and lost on save.
  assert.throws(() => noteChoice(record, 'share-report', 'Only coaches', { by: 'Lane', seat: 'product', at: new Date().toISOString() }), /answered in SS-040 D-01\. Change its note there/);

  // A letter the link does not map: the decision stays open, and says why.
  feature('D-01', { A: 'text-copy' });
  assert.equal(readRecord(dir, 'trail-notes').choices['share-report'], undefined);
  assert.equal(notDecided(), true);
  assert.match(shown('D-01').conflict, /stays open: its link maps no option to the answer B/);
  // A map to an option the decision does not have is no mapping either.
  feature('D-01', { A: 'text-copy', B: 'gone' });
  assert.equal(readRecord(dir, 'trail-notes').choices['share-report'], undefined);

  // Own words in the file: no option holds them, so the decision stays open, and says why.
  answerItemDecision(dir, undefined, 'SS-040', 'D-02', { base: shown('D-02').revision, choice: 'Other', own: 'Only coaches', date: '2026-12-05' });
  feature('D-02', { A: 'text-copy', B: 'report-link' });
  assert.equal(readRecord(dir, 'trail-notes').choices['share-report'], undefined);
  assert.equal(notDecided(), true);
  assert.match(shown('D-02').conflict, /stays open: this file is answered in own words/);
});

// PL-166: who links a D-NN is weighed across the whole project, so a file two features link answers neither.
function twoLinks(t) {
  const dir = repo(t);
  const label = readProject(dir).folders[0].label;
  const sample = JSON.parse(fs.readFileSync(new URL('../../samples/trail-notes/record.json', import.meta.url), 'utf8'));
  const { 'share-report': _, ...choices } = sample.choices;
  delete sample.kitPin;
  const feature = (id, decision) => ({
    ...sample, id, choices,
    stage: { ...sample.stage, decisions: { ...sample.stage.decisions, decisions: sample.stage.decisions.decisions.map((d) => (d.id === 'share-report' ? { ...d, link: { repo: label, item: 'SS-040', decision, authority: 'backlog', options: { A: 'text-copy', B: 'report-link' } } } : d)) } },
  });
  const notDecided = (id) => readyCheck(readRecord(dir, id)).find((l) => l.id === 'open').detail.includes('is not decided');
  const shown = (d) => readItem(dir, undefined, 'SS-040').decisions.find((x) => x.id === d);
  write(dir, { '.playout/features/trail-notes/record.json': feature('trail-notes', 'D-01') });
  answerItemDecision(dir, undefined, 'SS-040', 'D-01', { base: shown('D-01').revision, choice: 'B', note: 'Only coaches', date: '2026-12-05' });
  return { dir, label, feature, notDecided, shown };
}

test('a D-NN two features link answers neither: both Spec gates stay closed and each says the question is linked from more than one decision (PL-166)', (t) => {
  const { dir, feature, notDecided, shown } = twoLinks(t);
  assert.equal(readRecord(dir, 'trail-notes').choices['share-report'].option, 'report-link', 'one link: answered');
  assert.equal(notDecided('trail-notes'), false);

  // A second feature links the same answered file: neither Spec gate passes, and the file says who links it.
  write(dir, { '.playout/features/other/record.json': feature('other', 'D-01') });
  for (const id of ['trail-notes', 'other']) {
    assert.equal(readRecord(dir, id).choices['share-report'], undefined, `${id}: not answered`);
    assert.equal(notDecided(id), true, `${id}: the Spec gate stays closed`);
  }
  assert.match(shown('D-01').conflict, /^it is linked from "[^"]+" in the feature (trail-notes|other) and "[^"]+" in the feature (trail-notes|other), so more than one copy can be written$/);
  assert.equal(shown('D-01').option, null);
  assert.deepEqual(shown('D-01').links.map((l) => l.feature).sort(), ['other', 'trail-notes']);

  // Once only one feature links it again, that one is answered.
  write(dir, { '.playout/features/other/record.json': feature('other', 'D-02') });
  assert.equal(readRecord(dir, 'trail-notes').choices['share-report'].option, 'report-link');
  assert.equal(readRecord(dir, 'other').choices['share-report'], undefined, 'D-02 is Open');
});

test('the Note of a D-NN answer travels with the choice into the spec, and stays the file\'s (PL-166)', (t) => {
  const { dir, label, notDecided } = twoLinks(t);
  const one = readRecord(dir, 'trail-notes');
  assert.deepEqual(one.choices['share-report'], { option: 'report-link', by: 'SS-040 D-01', at: '2026-12-05', note: 'Only coaches', from: { repo: label, item: 'SS-040', decision: 'D-01' } });
  assert.equal(scenarios(one, 1).find((s) => s.id === 'share-report').note, 'Only coaches');
  assert.equal(notDecided('trail-notes'), false);
  saveRecord(dir, one);
  assert.equal(JSON.parse(read(dir, '.playout/features/trail-notes/record.json')).choices['share-report'], undefined, 'the note stays the file\'s');
  assert.equal(readRecord(dir, 'trail-notes').choices['share-report'].note, 'Only coaches');
});

test('a new D-NN view is generated whole; after that only its Status and Answer change, by the link\'s letters or the file\'s own (PL-107)', () => {
  const decision = {
    id: 'share', title: 'How a report\nis shared', given: 'A steward \u2014 new to it \u2014 has a report.', when: 'They tap Share.', why: 'Products differ.',
    proposed: 'link', reason: 'Fewer steps.', options: [{ id: 'copy', name: 'Copy text', then: 'The text is copied.' }, { id: 'link', name: 'Send a link', then: 'A link is sent.' }],
  };
  const at = '2026-12-05T12:00:00';
  const record = (choice, own) => ({ stage: { decisions: { decisions: [decision] } }, extra: { options: { share: [{ id: 'print', name: 'Print', then: 'It prints.' }] } }, choices: choice ? { share: choice } : {}, ...(own ? { own: { share: { text: own } } } : {}) });
  const link = { repo: 'app', item: 'SS-040', decision: 'D-03', authority: 'record' };
  const open = newDecisionView(record(), decision, 'D-03');
  assert.equal(open, '# D-03: How a report is shared\n\nAuthority: record\nStatus: Open\n\n## Question\nA steward, new to it, has a report. They tap Share.\n\nProducts differ.\n\n## Options\n- A: Copy text. The text is copied.\n- B: Send a link. A link is sent.\n- C: Print. It prints.\n\nRecommendation: B. Fewer steps.\n\n## Answer\n');
  assert.equal(parseDecision(open, 'D-03.md').outcome, 'open');
  assert.equal(decisionView(open, record(), decision, link), open);

  // A note is the person's words: written exactly where the backlog takes custom answers, else left out.
  const note = 'Only on paper \u2014 for now';
  const plain = parseDecision(decisionView(open, record({ option: 'print', by: 'Lane', at, note }), decision, link), 'D-03.md');
  assert.deepEqual([plain.outcome, plain.answer.choice, plain.answer.decided, plain.answer.note], ['option', 'C', '2026-12-05', null]);
  const custom = parseDecision(decisionView(open, record({ option: 'print', by: 'Lane', at, note }), decision, link, { customAnswers: true }), 'D-03.md', { customAnswers: true });
  assert.equal(custom.answer.note, note);

  const own = { option: '_own', by: 'Lane', at };
  assert.equal(parseDecision(decisionView(open, record(own, 'Both.'), decision, link, { customAnswers: true }), 'D-03.md', { customAnswers: true }).answer.own, 'Both.');
  assert.equal(decisionView(open, record(own, 'Both.'), decision, link), open, 'own words where the backlog takes none: Open, never another answer');
  assert.equal(decisionView(open, record({ option: 'gone', by: 'Lane', at }), decision, link), open, 'an option no letter names');

  // A hand-written view: its question, letters and order stay; only Status and Answer change.
  const hand = '# D-03: Sharing\n\nAuthority: record\nStatus: Decided\n\n## Question\nHow do stewards share a report? Written by hand.\n\n## Options\n- A: Print\n- B: Copy text. Plain text.\n- C: Send a link\n\nRecommendation: none\n\n## Answer\n\nSeen by Lane.\nChoice: A\nDecided: 2026-12-01\n';
  const [head] = hand.split('Status:');
  const tail = (text) => text.slice(text.indexOf('\n', text.indexOf('Status:')), text.indexOf('## Answer'));
  const byName = decisionView(hand, record({ option: 'copy', by: 'Lane', at }), decision, link);
  assert.ok(byName.startsWith(head));
  assert.equal(tail(byName), tail(hand), 'every line between Status and Answer is kept');
  assert.match(byName, /## Answer\n\nSeen by Lane\.\n\nChoice: B\nDecided: 2026-12-05\n$/);
  const byMap = parseDecision(decisionView(hand, record({ option: 'link', by: 'Lane', at }), decision, { ...link, options: { C: 'link' } }), 'D-03.md');
  assert.equal(byMap.answer.choice, 'C', 'the link\'s map first');
  const reopened = decisionView(hand, record(), decision, link);
  assert.equal(reopened, hand.replace('Status: Decided', 'Status: Open').replace('Seen by Lane.\nChoice: A\nDecided: 2026-12-01\n', 'Seen by Lane.\n'), 'taken back: Open, other lines kept');
});

test('a D-NN view linked from two features is never written (PL-107)', (t) => {
  const dir = repo(t);
  const label = readProject(dir).folders[0].label;
  const sample = JSON.parse(fs.readFileSync(new URL('../../samples/trail-notes/record.json', import.meta.url), 'utf8'));
  delete sample.kitPin;
  const linked = (id, authority, decision) => ({ ...sample, id, stage: { ...sample.stage, decisions: { ...sample.stage.decisions, decisions: sample.stage.decisions.decisions.map((d) => (d.id === 'share-report' ? { ...d, link: { repo: label, item: 'SS-042', decision, authority } } : d)) } } });
  write(dir, { '.playout/features/trail-notes/record.json': linked('trail-notes', 'record', 'D-01'), '.playout/features/other/record.json': linked('other', 'backlog', 'D-01') });
  saveRecord(dir, readRecord(dir, 'trail-notes'));
  assert.equal(fs.existsSync(file(dir, 'work/SS-042/decisions/D-01.md')), false, 'not created');
  const view = '# D-01: Share\n\nAuthority: record\nStatus: Open\n\n## Question\nHow?\n\n## Options\n- A: Copy report text\n\nRecommendation: none\n\n## Answer\n';
  write(dir, { 'work/SS-042/decisions/D-01.md': view });
  saveRecord(dir, readRecord(dir, 'trail-notes'));
  assert.equal(read(dir, 'work/SS-042/decisions/D-01.md'), view, 'not answered');
  // Once only this feature links it, its answer is written.
  write(dir, { '.playout/features/other/record.json': linked('other', 'backlog', 'D-02') });
  saveRecord(dir, readRecord(dir, 'trail-notes'));
  assert.equal(parseDecision(read(dir, 'work/SS-042/decisions/D-01.md'), 'D-01.md').answer.choice, 'A');
});

test('a D-NN view is written only into an item folder that exists (PL-107)', (t) => {
  const dir = repo(t);
  const label = readProject(dir).folders[0].label;
  const sample = JSON.parse(fs.readFileSync(new URL('../../samples/trail-notes/record.json', import.meta.url), 'utf8'));
  delete sample.kitPin;
  const decisions = sample.stage.decisions.decisions.map((d) => (d.id === 'share-report' ? { ...d, link: { repo: label, item: 'SS-099', decision: 'D-01', authority: 'record' } } : d));
  write(dir, { '.playout/features/trail-notes/record.json': { ...sample, stage: { ...sample.stage, decisions: { ...sample.stage.decisions, decisions } } } });
  const before = read(dir, 'BACKLOG.md');
  saveRecord(dir, readRecord(dir, 'trail-notes'));
  assert.equal(fs.existsSync(file(dir, 'work/SS-099')), false);
  assert.equal(read(dir, 'BACKLOG.md'), before);
});

// PL-109: a feature decision Decide drafts that asks a linked item's Open D-NN again is linked to it, not copied.
function drafting(t) {
  const dir = repo(t);
  const label = readProject(dir).folders[0].label;
  const sample = JSON.parse(fs.readFileSync(new URL('../../samples/trail-notes/record.json', import.meta.url), 'utf8'));
  write(dir, {
    'work/SS-040/decisions/D-03.md': '# D-03: What does sharing send?\n\nStatus: Open\n\n## Question\nWhat does a shared report carry?\n\n## Options\n- A: Copy report text. The words are copied.\n- B: Share report link\n- C: Print it\n\nRecommendation: B. Fewer steps.\n\n## Answer\n',
    'work/SS-040/decisions/D-04.md': '# D-04: Guidance placement\n\nStatus: Open\n\n## Question\nWhere should first-visit help sit?\n\n## Options\n- A: Guidance on form\n- B: Welcome before form\n\nRecommendation: A. Less in the way.\n\n## Answer\n',
    '.playout/features/trail-notes/record.json': { ...sample, choices: {}, link: { repo: label, item: 'SS-040' } },
  });
  // The decisions Decide drafts: as the sample's, one of them naming its file in its words.
  const output = structuredClone(sample.stage.decisions);
  const draft = (change) => {
    const decisions = output.decisions.map((d) => change(structuredClone(d)) ?? d);
    return update({ projectDir: dir, featureId: 'trail-notes' }, (record) => applyStage(record, 'decisions', { ...output, decisions }, { by: 'agent', seat: 'agent', at: new Date().toISOString() }));
  };
  return { dir, label, draft };
}

test('a drafted decision that asks a linked item\'s Open D-NN again is linked to it, not copied, with its letters mapped (PL-109)', (t) => {
  const { dir, label, draft } = drafting(t);
  const saved = draft((d) => (d.id === 'first-visit' ? { ...d, why: `${d.why} Asked in SS-040 D-04.` } : null));
  const link = (id) => saved.stage.decisions.decisions.find((d) => d.id === id).link;
  // The same question in other punctuation and case: linked, authority backlog, the letters it can map.
  assert.deepEqual(link('share-report'), { repo: label, item: 'SS-040', decision: 'D-03', authority: 'backlog', options: { A: 'text-copy', B: 'report-link' } });
  // Named in its words, whatever its title: linked.
  assert.deepEqual(link('first-visit'), { repo: label, item: 'SS-040', decision: 'D-04', authority: 'backlog', options: { A: 'inline-guidance', B: 'welcome-page' } });
  assert.equal(link('empty-history'), undefined, 'a question the item does not ask stays the feature\'s own');
  assert.deepEqual(JSON.parse(read(dir, '.playout/features/trail-notes/record.json')).stage.decisions.decisions.map((d) => d.link?.decision ?? null), ['D-04', null, 'D-03']);
  const logged = read(dir, '.playout/features/trail-notes/log.jsonl').trim().split('\n').map((l) => JSON.parse(l)).findLast((l) => l.op === 'stage');
  assert.deepEqual(logged.args.linked, [{ decision: 'first-visit', file: 'D-04' }, { decision: 'share-report', file: 'D-03' }]);
  const shown = (d) => readItem(dir, undefined, 'SS-040').decisions.find((x) => x.id === d);
  assert.deepEqual(shown('D-03').links, [{ feature: 'trail-notes', decision: 'share-report', title: 'What does sharing send?', authority: 'backlog' }]);
  assert.equal(shown('D-03').writable, true, 'one copy: the file answers it');

  // Answered in the file with a letter no option maps: linked all the same, and the conflict says so.
  answerItemDecision(dir, undefined, 'SS-040', 'D-03', { base: shown('D-03').revision, choice: 'C', date: '2026-12-05' });
  assert.match(shown('D-03').conflict, /maps no option to the answer C/);
  assert.equal(readRecord(dir, 'trail-notes').choices['share-report'], undefined);
  // Answered with a mapped letter: the feature's decision is answered by the file.
  answerItemDecision(dir, undefined, 'SS-040', 'D-04', { base: shown('D-04').revision, choice: 'B', date: '2026-12-05' });
  assert.equal(readRecord(dir, 'trail-notes').choices['first-visit'].option, 'welcome-page');
});

test('a drafted decision is linked only when one Open, unlinked D-NN surely is its question (PL-109)', (t) => {
  const { dir, label, draft } = drafting(t);
  const links = (record) => record.stage.decisions.decisions.map((d) => d.link?.decision ?? null);
  // Two drafted decisions ask the same file again: neither is linked.
  assert.deepEqual(links(draft((d) => (d.id === 'empty-history' ? { ...d, title: 'What does sharing send' } : null))), [null, null, null]);
  // It names a file that is not Open: not linked, and its title is not tried instead.
  write(dir, { 'work/SS-040/decisions/D-04.md': read(dir, 'work/SS-040/decisions/D-04.md').replace('Status: Open', 'Status: Decided').concat('Choice: A\nDecided: 2026-12-05\n') });
  assert.deepEqual(links(draft((d) => (d.id === 'share-report' ? { ...d, reason: 'As D-04 asks.' } : null))), [null, null, null]);
  // It names two files, or another item's: never a guess.
  assert.deepEqual(links(draft((d) => (d.id === 'share-report' ? { ...d, reason: 'See D-03 and D-01.' } : null))), [null, null, null]);
  // A file another feature links already is not linked twice (PL-166).
  const other = JSON.parse(fs.readFileSync(new URL('../../samples/trail-notes/record.json', import.meta.url), 'utf8'));
  other.id = 'other';
  other.stage.decisions.decisions[0].link = { repo: label, item: 'SS-040', decision: 'D-03', authority: 'backlog', options: {} };
  write(dir, { '.playout/features/other/record.json': other });
  assert.deepEqual(links(draft(() => null)), [null, null, null]);
  fs.rmSync(file(dir, '.playout/features/other'), { recursive: true });
  // A feature that links no item links nothing.
  const record = JSON.parse(read(dir, '.playout/features/trail-notes/record.json'));
  write(dir, { '.playout/features/trail-notes/record.json': { ...record, link: undefined } });
  assert.deepEqual(links(draft(() => null)), [null, null, null]);
  write(dir, { '.playout/features/trail-notes/record.json': record });
  assert.deepEqual(links(draft((d) => (d.id === 'share-report' ? { ...d, reason: 'Like SS-041 D-07.' } : null))), [null, null, 'D-03'], 'another item\'s file is not this one\'s: the same question still links');
});

test('a person links a drafted decision to an Open D-NN of the feature\'s item by hand, and unlinks it (PL-109)', (t) => {
  const { dir, label, draft } = drafting(t);
  const who = { by: 'Lane', seat: 'product' };
  const rev = () => ({ base: recordRevision(readRecord(dir, 'trail-notes')) });
  draft((d) => ({ ...d, title: `${d.title} now` })); // nothing matches: nothing linked
  const linked = linkDecision(dir, 'trail-notes', 'share-report', 'D-03', who, rev());
  assert.deepEqual(linked.stage.decisions.decisions.find((d) => d.id === 'share-report').link, { repo: label, item: 'SS-040', decision: 'D-03', authority: 'backlog', options: { A: 'text-copy', B: 'report-link' } });
  assert.equal(JSON.parse(read(dir, '.playout/features/trail-notes/log.jsonl').trim().split('\n').at(-1)).op, 'link-decision');
  // Refused: an older revision, a file linked already, one that is not Open, one not there, a decision chosen here.
  assert.throws(() => linkDecision(dir, 'trail-notes', 'share-report', null, who, { base: 'old' }), (e) => e.status === 409 && e.fields.reason === 'stale');
  assert.throws(() => linkDecision(dir, 'trail-notes', 'first-visit', 'D-03', who, rev()), (e) => e.status === 409 && /linked already, from “What does sharing send\? now”/.test(e.message));
  write(dir, { 'work/SS-040/decisions/D-04.md': read(dir, 'work/SS-040/decisions/D-04.md').replace('Status: Open', 'Status: Decided').concat('Choice: A\nDecided: 2026-12-05\n') });
  assert.throws(() => linkDecision(dir, 'trail-notes', 'first-visit', 'D-04', who, rev()), (e) => e.status === 409 && /not an Open question/.test(e.message));
  assert.throws(() => linkDecision(dir, 'trail-notes', 'first-visit', 'D-09', who, rev()), (e) => e.status === 404);
  assert.throws(() => linkDecision(dir, 'trail-notes', 'nope', 'D-01', who, rev()), (e) => e.status === 404);
  assert.throws(() => linkDecision(dir, 'trail-notes', 'first-visit', 'mine', who, rev()), (e) => e.status === 400);
  const record = readRecord(dir, 'trail-notes');
  saveRecord(dir, { ...record, choices: { 'first-visit': { option: 'welcome-page', by: 'Lane', at: new Date().toISOString() } } });
  // Chosen in Playout already: linked as Playout's answer, the file its read-only view, not refused (PL-172).
  assert.equal(linkDecision(dir, 'trail-notes', 'first-visit', 'D-01', who, rev()).stage.decisions.decisions.find((d) => d.id === 'first-visit').link.authority, 'record');
  // Unlinked: the decision is the feature's own again, and the file has no link.
  const unlinked = linkDecision(dir, 'trail-notes', 'share-report', null, who, rev());
  assert.equal(unlinked.stage.decisions.decisions.find((d) => d.id === 'share-report').link, undefined);
  assert.deepEqual(readItem(dir, undefined, 'SS-040').decisions.find((x) => x.id === 'D-03').links, []);
});

test('a person\'s unlink stays when Decide drafts again, and a link survives a redraw while its decision does (PL-109)', (t) => {
  const { dir, label, draft } = drafting(t);
  const who = { by: 'Lane', seat: 'product' };
  const rev = () => ({ base: recordRevision(readRecord(dir, 'trail-notes')) });
  const links = (record) => Object.fromEntries(record.stage.decisions.decisions.map((d) => [d.id, d.link?.decision ?? null]));
  const logged = () => read(dir, '.playout/features/trail-notes/log.jsonl').trim().split('\n').map((l) => JSON.parse(l)).findLast((l) => l.op === 'stage');
  assert.equal(links(draft(() => null))['share-report'], 'D-03', 'drafted: the same question links');

  // Unlinked by hand: kept as the person's, and a new draft of the same question does not link it again.
  const unlinked = linkDecision(dir, 'trail-notes', 'share-report', null, who, rev());
  assert.deepEqual(unlinked.unlinked, [{ decision: 'share-report', repo: label, item: 'SS-040', file: 'D-03' }]);
  assert.equal(links(draft(() => null))['share-report'], null);
  assert.equal(logged().args.linked, undefined);

  // Linked by hand to a file its words do not match: a redraw under the same id keeps it, its map cut to the options left.
  const linked = linkDecision(dir, 'trail-notes', 'empty-history', 'D-04', who, rev());
  assert.equal(linked.unlinked.length, 1, 'another pair\'s unlink stays');
  const kept = draft((d) => (d.id === 'empty-history' ? { ...d, title: 'History when empty' } : null));
  assert.equal(links(kept)['empty-history'], 'D-04');
  assert.deepEqual(kept.stage.decisions.decisions.find((d) => d.id === 'empty-history').link, { repo: label, item: 'SS-040', decision: 'D-04', authority: 'backlog', options: {} });
  // Linking a pair again clears its unlink.
  assert.equal(linkDecision(dir, 'trail-notes', 'share-report', 'D-03', who, rev()).unlinked, undefined);
  assert.equal(links(draft(() => null))['share-report'], 'D-03');

  // A redraw without the decision drops its link, and the log says so.
  const gone = draft((d) => (d.id === 'empty-history' ? { ...d, id: 'history-empty' } : null));
  assert.equal(links(gone)['history-empty'], null);
  assert.deepEqual(logged().args.dropped, [{ decision: 'empty-history', file: 'D-04' }]);
});

test('linking or unlinking needs the seat that chooses, and nothing holding the decision (PL-109)', (t) => {
  const { dir, draft } = drafting(t);
  draft((d) => ({ ...d, title: `${d.title} now` }));
  const rev = () => ({ base: recordRevision(readRecord(dir, 'trail-notes')) });
  assert.throws(() => linkDecision(dir, 'trail-notes', 'share-report', 'D-03', { by: 'Sam', seat: 'engineering' }, rev()), (e) => e.status === 409 && /Only product changes a decision directly/.test(e.message));
  assert.throws(() => linkDecision(dir, 'trail-notes', 'share-report', 'D-03', { by: 'Lee', seat: 'leadership' }, rev()), (e) => e.status === 409);
  const record = JSON.parse(read(dir, '.playout/features/trail-notes/record.json'));
  write(dir, { '.playout/features/trail-notes/record.json': { ...record, handoff: { by: 'Lane', at: '2026-12-05T12:00:00Z', version: 1, accepted: null } } });
  assert.throws(() => linkDecision(dir, 'trail-notes', 'share-report', 'D-03', { by: 'Lane', seat: 'product' }, rev()), (e) => e.status === 409 && /the slice is handed off/.test(e.message));
  assert.equal(readRecord(dir, 'trail-notes').stage.decisions.decisions.find((d) => d.id === 'share-report').link, undefined, 'nothing written');
});

// PL-172: every feature decision can be linked, one added later through a capability too, and a view given back is Open.
// As capabilities.js decisionFor writes one, cut to what these tests read.
const option = (id, name) => ({ id, name, then: `${name}.`, cost: { n: 0, lo: 0, hi: 0, basis: 'Nothing to build', size: 'small' }, thin: false, tradeoff: '', evidence: '', footing: 'stated', needs_eng: false, flags: [], states: [], effects: [] });
const CAPABILITY = {
  id: 'cap-workout-read', kind: 'system', title: 'Workout read', given: 'Given a person using the app on a supported device', when: 'When the app offers workout read',
  why: 'Added from an Ask answer.', must: false, options: [option('add', 'Add workout read'), option('keep', 'Keep the current behavior')], proposed: 'add', reason: 'Asked for in Ask',
};
const QUESTION = '# D-05: Read workouts?\n\nStatus: Open\n\n## Question\nShould runs come from Health?\n\n## Options\n- A: Add workout read\n- B: Keep the current behavior. Typed by hand.\n- C: Ask each time\n\nRecommendation: A. Less typing.\n\n## Answer\n';
// The capability as Ask adds it: in `extra.decisions`, chosen ("Added from Ask") unless `chosen` is false.
function addCapability(dir, { chosen = true, title = CAPABILITY.title } = {}) {
  const record = readRecord(dir, 'trail-notes');
  const { [CAPABILITY.id]: _, ...choices } = record.choices;
  if (chosen) choices[CAPABILITY.id] = { option: 'add', by: 'Lane', at: '2026-12-06T10:00:00.000Z', reason: 'Added from Ask' };
  return saveRecord(dir, { ...record, extra: { ...record.extra, decisions: [{ ...CAPABILITY, title }] }, choices });
}

test('PL-172: a decision added through a capability is linked by hand to an Open D-NN, which becomes the view of its answer', (t) => {
  const { dir, label, draft } = drafting(t);
  write(dir, { 'work/SS-040/decisions/D-05.md': QUESTION });
  addCapability(dir);
  const who = { by: 'Lane', seat: 'product' };
  const rev = () => ({ base: recordRevision(readRecord(dir, 'trail-notes')) });
  const saved = linkDecision(dir, 'trail-notes', CAPABILITY.id, 'D-05', who, rev());
  // Chosen already, so Playout keeps answering it; C maps no option, and stays the file's own letter.
  assert.deepEqual(saved.extra.decisions[0].link, { repo: label, item: 'SS-040', decision: 'D-05', authority: 'record', options: { A: 'add', B: 'keep', C: null } });
  const text = read(dir, 'work/SS-040/decisions/D-05.md');
  assert.ok(text.startsWith('# D-05: Read workouts?\n\nAuthority: record\nStatus: Decided\n\n## Question\nShould runs come from Health?\n\n## Options\n- A: Add workout read\n'), 'marked as the view, its own words kept');
  assert.deepEqual([parseDecision(text, 'D-05.md').answer.choice, parseDecision(text, 'D-05.md').answer.decided], ['A', '2026-12-06']);
  const shown = () => readItem(dir, undefined, 'SS-040').decisions.find((x) => x.id === 'D-05');
  assert.deepEqual(shown().links, [{ feature: 'trail-notes', decision: CAPABILITY.id, title: CAPABILITY.title, authority: 'record' }]);
  assert.deepEqual([shown().authority, shown().conflict, shown().view, shown().own], ['record', null, null, true]);
  // One question, one decision: no other decision links it now, and a redraw keeps the link.
  assert.throws(() => linkDecision(dir, 'trail-notes', 'empty-history', 'D-05', who, rev()), (e) => e.status === 409);
  assert.deepEqual(draft(() => null).extra.decisions[0].link.decision, 'D-05');
  // A choice changed in Playout is written into the view by the letter its option has.
  const record = readRecord(dir, 'trail-notes');
  saveRecord(dir, { ...record, choices: { ...record.choices, [CAPABILITY.id]: { option: 'keep', by: 'Lane', at: '2026-12-06T11:00:00.000Z' } } });
  assert.equal(parseDecision(read(dir, 'work/SS-040/decisions/D-05.md'), 'D-05.md').answer.choice, 'B');
});

test('PL-172: unlinking a decision Playout answers gives its D-NN back to the item, Open as it was, and the item waits on it again', (t) => {
  const { dir, label } = drafting(t);
  for (const n of ['01', '02', '03', '04']) fs.rmSync(file(dir, `work/SS-040/decisions/D-${n}.md`));
  write(dir, { 'work/SS-040/decisions/D-05.md': QUESTION });
  addCapability(dir);
  const who = { by: 'Lane', seat: 'product' };
  const rev = () => ({ base: recordRevision(readRecord(dir, 'trail-notes')) });
  const row = (status) => `| [SS-040](work/SS-040/) | Coach charts | Enhancement | Coach | ${status} |`;
  linkDecision(dir, 'trail-notes', CAPABILITY.id, 'D-05', who, rev());
  assert.ok(read(dir, 'BACKLOG.md').includes(row('Queued')), 'its one question answered by the view: the item moved on');
  const unlinked = linkDecision(dir, 'trail-notes', CAPABILITY.id, null, who, rev());
  assert.equal(unlinked.extra.decisions[0].link, undefined);
  assert.deepEqual(unlinked.unlinked, [{ decision: CAPABILITY.id, repo: label, item: 'SS-040', file: 'D-05' }]);
  assert.equal(read(dir, 'work/SS-040/decisions/D-05.md'), QUESTION, 'no longer marked as Playout\'s view, Open, every other line as it was');
  const shown = readItem(dir, undefined, 'SS-040').decisions.find((x) => x.id === 'D-05');
  assert.deepEqual([shown.authority, shown.writable, shown.conflict, shown.links], ['backlog', true, null, []]);
  assert.ok(read(dir, 'BACKLOG.md').includes(row('Needs decision')), 'an Open question again: the item waits on it');
  assert.equal(readRecord(dir, 'trail-notes').choices[CAPABILITY.id].option, 'add', 'the feature keeps its own answer');
});

test('PL-172: unlinking leaves a view as it is while another decision links it too, a conflict shown where it is', (t) => {
  const { dir, label } = drafting(t);
  write(dir, { 'work/SS-040/decisions/D-05.md': QUESTION });
  addCapability(dir);
  const who = { by: 'Lane', seat: 'product' };
  const rev = () => ({ base: recordRevision(readRecord(dir, 'trail-notes')) });
  linkDecision(dir, 'trail-notes', CAPABILITY.id, 'D-05', who, rev());
  const view = read(dir, 'work/SS-040/decisions/D-05.md');
  // Another feature links the same file: a conflict, shown where it is, so the unlink takes only this feature's link.
  const other = JSON.parse(fs.readFileSync(new URL('../../samples/trail-notes/record.json', import.meta.url), 'utf8'));
  other.id = 'other';
  other.stage.decisions.decisions[0].link = { repo: label, item: 'SS-040', decision: 'D-05', authority: 'record' };
  write(dir, { '.playout/features/other/record.json': other });
  linkDecision(dir, 'trail-notes', CAPABILITY.id, null, who, rev());
  assert.equal(read(dir, 'work/SS-040/decisions/D-05.md'), view);
});

test('PL-172: Decide links a decision added later on its own where the drafted ones would be, and never a close title or a chosen one', (t) => {
  const { dir, label, draft } = drafting(t);
  write(dir, { 'work/SS-040/decisions/D-05.md': QUESTION });
  // Chosen (as Ask adds a capability): left as it is. A close title: left for the person to confirm in the chooser.
  addCapability(dir, { title: 'Read workouts?' });
  assert.equal(draft(() => null).extra.decisions[0].link, undefined, 'chosen already');
  addCapability(dir, { chosen: false });
  assert.equal(draft(() => null).extra.decisions[0].link, undefined, 'a close title is suggested, never linked silently');
  addCapability(dir, { chosen: false, title: 'Read workouts?' });
  const saved = draft(() => null);
  assert.deepEqual(saved.extra.decisions[0].link, { repo: label, item: 'SS-040', decision: 'D-05', authority: 'backlog', options: { A: 'add', B: 'keep' } });
  const logged = read(dir, '.playout/features/trail-notes/log.jsonl').trim().split('\n').map((l) => JSON.parse(l)).findLast((l) => l.op === 'stage');
  assert.ok(logged.args.linked.some((l) => l.decision === CAPABILITY.id && l.file === 'D-05'));
});

test('PL-172: a question file with a byte order mark and CRLF endings keeps both as the view, and is given back byte for byte', (t) => {
  const { dir } = drafting(t);
  for (const n of ['01', '02', '03', '04']) fs.rmSync(file(dir, `work/SS-040/decisions/D-${n}.md`));
  const asWritten = `﻿${QUESTION.replace(/\n/g, '\r\n')}`;
  write(dir, { 'work/SS-040/decisions/D-05.md': asWritten });
  addCapability(dir);
  const who = { by: 'Lane', seat: 'product' };
  const rev = () => ({ base: recordRevision(readRecord(dir, 'trail-notes')) });
  linkDecision(dir, 'trail-notes', CAPABILITY.id, 'D-05', who, rev());
  const view = read(dir, 'work/SS-040/decisions/D-05.md');
  assert.ok(view.startsWith('﻿# D-05: Read workouts?\r\n\r\nAuthority: record\r\nStatus: Decided\r\n'), JSON.stringify(view.slice(0, 80)));
  const shown = readItem(dir, undefined, 'SS-040').decisions.find((x) => x.id === 'D-05');
  assert.deepEqual([shown.authority, shown.conflict, shown.view, shown.own], ['record', null, null, true], 'Playout\'s own write, nothing to explain');
  linkDecision(dir, 'trail-notes', CAPABILITY.id, null, who, rev());
  assert.equal(read(dir, 'work/SS-040/decisions/D-05.md'), asWritten, 'the mark, the answer and nothing else go');
});

test('PL-172: a link or unlink whose record is saved but whose log line is not keeps the question file as the record says', (t) => {
  const { dir } = drafting(t);
  for (const n of ['01', '02', '03', '04']) fs.rmSync(file(dir, `work/SS-040/decisions/D-${n}.md`));
  write(dir, { 'work/SS-040/decisions/D-05.md': QUESTION });
  addCapability(dir);
  const who = { by: 'Lane', seat: 'product' };
  const rev = () => ({ base: recordRevision(readRecord(dir, 'trail-notes')) });
  // The log cannot take the line (a folder where it should be), after record.json is written.
  const log = file(dir, '.playout/features/trail-notes/log.jsonl');
  fs.rmSync(log, { force: true, recursive: true });
  fs.mkdirSync(log);
  assert.throws(() => linkDecision(dir, 'trail-notes', CAPABILITY.id, 'D-05', who, rev()));
  assert.equal(readRecord(dir, 'trail-notes').extra.decisions[0].link?.authority, 'record', 'the record was saved');
  // Its answer goes in with the next save (the views are written after the log line), but it is the view already.
  assert.match(read(dir, 'work/SS-040/decisions/D-05.md'), /^Authority: record\nStatus: /m, 'so the file stays its view');
  assert.throws(() => linkDecision(dir, 'trail-notes', CAPABILITY.id, null, who, rev()));
  assert.equal(readRecord(dir, 'trail-notes').extra.decisions[0].link, undefined, 'the unlink was saved');
  assert.equal(read(dir, 'work/SS-040/decisions/D-05.md'), QUESTION, 'so the file is the item\'s again');
});

test('PL-172: an unlink whose record cannot be saved puts back the question file and its item\'s status', { skip: process.getuid?.() === 0 && 'root writes anywhere' }, (t) => {
  const { dir } = drafting(t);
  for (const n of ['01', '02', '03', '04']) fs.rmSync(file(dir, `work/SS-040/decisions/D-${n}.md`));
  write(dir, { 'work/SS-040/decisions/D-05.md': QUESTION });
  addCapability(dir);
  const who = { by: 'Lane', seat: 'product' };
  const rev = () => ({ base: recordRevision(readRecord(dir, 'trail-notes')) });
  linkDecision(dir, 'trail-notes', CAPABILITY.id, 'D-05', who, rev());
  const view = read(dir, 'work/SS-040/decisions/D-05.md');
  const backlog = read(dir, 'BACKLOG.md');
  assert.match(backlog, /\| Coach \| Queued \|/);
  // record.json cannot be replaced: read-only (Windows refuses the rename) in a folder nobody can write (elsewhere).
  const folder = file(dir, '.playout/features/trail-notes');
  const base = rev();
  fs.chmodSync(path.join(folder, 'record.json'), 0o444);
  fs.chmodSync(folder, 0o555);
  try {
    assert.throws(() => linkDecision(dir, 'trail-notes', CAPABILITY.id, null, who, base));
  } finally {
    fs.chmodSync(folder, 0o755);
    fs.chmodSync(path.join(folder, 'record.json'), 0o644);
  }
  assert.equal(readRecord(dir, 'trail-notes').extra.decisions[0].link?.decision, 'D-05', 'still linked');
  assert.equal(read(dir, 'work/SS-040/decisions/D-05.md'), view, 'the view as it was');
  assert.equal(read(dir, 'BACKLOG.md'), backlog, 'and its item still waiting to be picked up');
});

test('PL-172: linking a decision Playout answers to another question gives the first one back to its item', (t) => {
  const { dir } = drafting(t);
  write(dir, { 'work/SS-040/decisions/D-05.md': QUESTION, 'work/SS-040/decisions/D-06.md': QUESTION.replace('D-05', 'D-06') });
  addCapability(dir);
  const who = { by: 'Lane', seat: 'product' };
  const rev = () => ({ base: recordRevision(readRecord(dir, 'trail-notes')) });
  linkDecision(dir, 'trail-notes', CAPABILITY.id, 'D-05', who, rev());
  const moved = linkDecision(dir, 'trail-notes', CAPABILITY.id, 'D-06', who, rev());
  assert.equal(moved.extra.decisions[0].link.decision, 'D-06');
  assert.match(read(dir, 'work/SS-040/decisions/D-06.md'), /^Authority: record\nStatus: Decided$/m);
  assert.equal(read(dir, 'work/SS-040/decisions/D-05.md'), QUESTION, 'no file says it is a view nobody writes');
});

// PL-385: every path that drops a link Playout answers gives the question file back to its item, as an unlink does.
test('PL-385: a redraft that drops a decision linked with authority record gives its D-NN back, Open and no longer marked', (t) => {
  const { dir, draft } = drafting(t);
  const who = { by: 'Lane', seat: 'product' };
  const rev = () => ({ base: recordRevision(readRecord(dir, 'trail-notes')) });
  const record = readRecord(dir, 'trail-notes');
  saveRecord(dir, { ...record, choices: { ...record.choices, 'share-report': { option: 'report-link', by: 'Lane', at: '2026-12-08T10:00:00.000Z' } } });
  const linked = linkDecision(dir, 'trail-notes', 'share-report', 'D-01', who, rev());
  assert.equal(linked.stage.decisions.decisions.find((d) => d.id === 'share-report').link.authority, 'record');
  assert.match(read(dir, 'work/SS-040/decisions/D-01.md'), /^Authority: record\nStatus: /m, 'Playout\'s view');
  // Decide is drafted again, and the decision is no longer among them.
  const output = structuredClone(readRecord(dir, 'trail-notes').stage.decisions);
  const decisions = output.decisions.filter((d) => d.id !== 'share-report').map(({ link, ...d }) => d);
  const redrafted = update({ projectDir: dir, featureId: 'trail-notes' }, (r) => applyStage(r, 'decisions', { ...output, decisions }, { by: 'agent', seat: 'agent', at: new Date().toISOString() }));
  assert.equal(redrafted.stage.decisions.decisions.some((d) => d.id === 'share-report'), false);
  assert.equal(read(dir, 'work/SS-040/decisions/D-01.md'), OPEN('01', 'Weekly first'), 'Open again, no longer marked, every other line as it was');
  const shown = readItem(dir, undefined, 'SS-040').decisions.find((x) => x.id === 'D-01');
  assert.deepEqual([shown.authority, shown.writable, shown.conflict, shown.links], ['backlog', true, null, []]);

  // A capability a redraft sweeps away (a drafted decision under its id takes its place) gives its view back too.
  write(dir, { 'work/SS-040/decisions/D-05.md': QUESTION });
  addCapability(dir);
  linkDecision(dir, 'trail-notes', CAPABILITY.id, 'D-05', who, rev());
  assert.match(read(dir, 'work/SS-040/decisions/D-05.md'), /^Authority: record\nStatus: Decided$/m);
  const swept = draft((d) => (d.id === 'empty-history' ? { ...d, id: CAPABILITY.id } : null));
  assert.deepEqual(swept.extra.decisions, [], 'the capability is gone');
  assert.equal(read(dir, 'work/SS-040/decisions/D-05.md'), QUESTION, 'its question file is the item\'s again');
});

// PL-385 review: a give-back is Playout's own write, as a view it writes is, so Decide never says the file changed outside.
test('PL-385: a question file given back by a redraft or an unlink is Playout\'s own write, not a change made outside', (t) => {
  const { dir, draft } = drafting(t);
  const who = { by: 'Lane', seat: 'product' };
  const rev = () => ({ base: recordRevision(readRecord(dir, 'trail-notes')) });
  const shown = (id) => readItem(dir, undefined, 'SS-040').decisions.find((x) => x.id === id);
  write(dir, { 'work/SS-040/decisions/D-05.md': QUESTION });
  addCapability(dir);
  linkDecision(dir, 'trail-notes', CAPABILITY.id, 'D-05', who, rev());
  assert.equal(shown('D-05').own, true, 'the view Playout wrote');
  // A redraft sweeps the capability away: D-05 is the item's again, and Playout wrote it.
  draft((d) => (d.id === 'empty-history' ? { ...d, id: CAPABILITY.id } : null));
  assert.equal(read(dir, 'work/SS-040/decisions/D-05.md'), QUESTION);
  assert.equal(shown('D-05').own, true, 'given back by a redraft: Playout\'s write');

  // An unlink by hand gives it back as Playout's write too.
  const other = QUESTION.replace('D-05', 'D-06');
  write(dir, { 'work/SS-040/decisions/D-06.md': other });
  addCapability(dir);
  linkDecision(dir, 'trail-notes', CAPABILITY.id, 'D-06', who, rev());
  assert.equal(shown('D-06').own, true, 'the view Playout wrote');
  linkDecision(dir, 'trail-notes', CAPABILITY.id, null, who, rev());
  assert.equal(read(dir, 'work/SS-040/decisions/D-06.md'), other);
  assert.equal(shown('D-06').own, true, 'given back by an unlink: Playout\'s write');
});
