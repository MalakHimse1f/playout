// PL-153: a staged transaction holds each file's revision and bytes from when it was staged, recovery never writes over a
// file changed since, and putting back a refused transaction is recorded, so a crash part way through is finished.
// Crashes are simulated by a failure injected at each step (a rename, the hook after the files, a removal).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { commitKitTrial, commitSettings, prepareSettingsWrite, settingsRevision } from '../../src/server/settings-log.js';
import { addProject, commitTransaction, fileRevision, localDir, readAuditLog, readProject } from '../../src/server/store.js';
import { tempDir, useHome, write } from './helpers.js';

const crash = () => Object.assign(new Error('simulated crash'), { code: 'EIO' });
const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);
const logOf = (dir) => read(path.join(localDir(dir), 'recovery.log')) ?? '';
const leftovers = (dir) => (fs.existsSync(localDir(dir)) ? fs.readdirSync(localDir(dir)).filter((name) => name.includes('transaction')) : []);

function project(t) {
  useHome(t);
  const dir = tempDir(t);
  addProject(dir, { name: 'Recovery' });
  write(dir, { '.playout/profile/a.json': 'old a\n', '.playout/profile/b.json': 'old b\n' });
  const at = (name) => path.join(dir, '.playout', name);
  return { dir, a: at('profile/a.json'), b: at('profile/b.json'), audit: at('audit-log.jsonl'), staged: path.join(localDir(dir), '.transaction.json') };
}

/** Makes the `n`th (from 1) rename to `target` fail, or run `after` right after it; counts every rename to it. */
function onRename(t, target, n, { fail = false, after } = {}) {
  const rename = fs.renameSync;
  let seen = 0;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === target && ++seen === n && fail) throw crash();
    rename(from, to);
    if (to === target && seen === n) after?.(to);
  });
}

const commit = (p, afterFiles) => commitTransaction(p.dir, { files: [['profile/a.json', 'new a\n'], ['profile/b.json', 'new b\n']], audit: { id: 'txn-1', op: 'note' }, afterFiles });
const logged = (dir) => readAuditLog(dir).filter((entry) => entry.id === 'txn-1').length;

// Each step of a commit, and how a crash right there is injected.
const COMMIT_STEPS = {
  'staging the transaction': (t, p) => onRename(t, p.staged, 1, { fail: true }),
  'writing the first file': (t, p) => onRename(t, p.a, 1, { fail: true }),
  'writing the second file': (t, p) => onRename(t, p.b, 1, { fail: true }),
  'after the files': () => () => { throw crash(); },
  'writing the audit entry': (t, p) => onRename(t, p.audit, 1, { fail: true }),
  'removing the finished transaction': (t, p) => {
    const rm = fs.rmSync;
    t.mock.method(fs, 'rmSync', (file, options) => { if (file === p.staged) throw crash(); return rm(file, options); });
  },
};
const STAGED = ['writing the first file', 'writing the second file', 'after the files', 'writing the audit entry'];

for (const [step, inject] of Object.entries(COMMIT_STEPS)) {
  test(`PL-153: a commit cut short ${step} is finished whole by the next read`, (t) => {
    const p = project(t);
    const afterFiles = inject(t, p);
    assert.throws(() => commit(p, afterFiles), /simulated crash/);
    t.mock.restoreAll();
    readProject(p.dir);
    const applied = step !== 'staging the transaction';
    assert.equal(read(p.a), applied ? 'new a\n' : 'old a\n');
    assert.equal(read(p.b), applied ? 'new b\n' : 'old b\n');
    assert.equal(logged(p.dir), applied ? 1 : 0, 'the audit entry is written once');
    assert.deepEqual(leftovers(p.dir), [], 'nothing left to replay');
  });

  test(`PL-153: a commit cut short ${step} is not replayed over a file changed since, and what it wrote goes back`, (t) => {
    const p = project(t);
    const afterFiles = inject(t, p);
    assert.throws(() => commit(p, afterFiles), /simulated crash/);
    t.mock.restoreAll();
    fs.writeFileSync(p.b, 'edited outside after the crash\n');
    readProject(p.dir);
    assert.equal(read(p.b), 'edited outside after the crash\n', 'the newer outside edit stays');
    assert.deepEqual(leftovers(p.dir), [], 'nothing left to replay');
    if (step === 'removing the finished transaction') {
      // It was applied in full before the crash (its audit entry is there): nothing to refuse, nothing is written.
      assert.equal(read(p.a), 'new a\n');
      assert.equal(logged(p.dir), 1);
      return;
    }
    assert.equal(read(p.a), 'old a\n', 'the file it wrote goes back to its bytes from before the save, not from the read');
    assert.equal(logged(p.dir), 0, 'the refused save is not in the audit log');
    if (STAGED.includes(step)) assert.match(logOf(p.dir), /A save cut short by a crash \(txn-1\) was not finished: \.playout\/profile\/b\.json changed after the save began, and the newer file stays\. What the save had already written was put back\./);
    readProject(p.dir);
    assert.equal(read(p.a), 'old a\n', 'a later read writes nothing');
    assert.equal(read(p.b), 'edited outside after the crash\n');
  });
}

// A refused commit: another writer saves the audit log right after Playout's rename, so the commit puts back b.json,
// then a.json. Each step of that, and how a crash right there is injected.
const THEIRS = 'written by someone else\n';
const PUT_BACK_STEPS = {
  'recording the put-back': (p) => [p.staged, 2],
  'putting back the second file': (p) => [p.b, 2],
  'putting back the first file, the second already back': (p) => [p.a, 2],
  'removing the put-back record': null,
};

for (const [step, where] of Object.entries(PUT_BACK_STEPS)) {
  test(`PL-153: a crash while ${step} of a refused commit: the next read leaves both files as before it, and newer edits stay`, (t) => {
    const p = project(t);
    const rename = fs.renameSync;
    const rm = fs.rmSync;
    const [target, n] = where?.(p) ?? [];
    const seen = new Map();
    let removals = 0;
    t.mock.method(fs, 'renameSync', (from, to) => {
      seen.set(to, (seen.get(to) ?? 0) + 1);
      if (to === target && seen.get(to) === n) throw crash();
      rename(from, to);
      if (to === p.audit && seen.get(to) === 1) fs.writeFileSync(to, THEIRS);
    });
    if (!where) t.mock.method(fs, 'rmSync', (file, options) => { if (file === p.staged && ++removals === 1) throw crash(); return rm(file, options); });
    assert.throws(() => commit(p), /simulated crash/);
    t.mock.restoreAll();
    const recorded = step !== 'recording the put-back';
    if (recorded) {
      const record = JSON.parse(read(p.staged));
      assert.ok(Array.isArray(record.putBack), 'the put-back is recorded before anything goes back');
      assert.deepEqual([record.files, record.audit], [[], undefined], 'naming nothing to write, so an older Playout drops it unapplied');
    }
    if (step === 'putting back the first file, the second already back') {
      assert.equal(read(p.b), 'old b\n', 'one of the two files is back');
      assert.equal(read(p.a), 'new a\n', 'the other is not yet');
    }
    readProject(p.dir);
    assert.ok(read(p.audit).startsWith(THEIRS), 'the newer audit log stays');
    if (recorded) assert.equal(read(p.audit), THEIRS);
    assert.deepEqual(leftovers(p.dir), [], 'nothing left to replay');
    if (!recorded) {
      // Cut short before the refusal was recorded, so it was never reported: the next read applies the save whole, after the newer audit log.
      assert.equal(read(p.a), 'new a\n');
      assert.equal(read(p.b), 'new b\n');
      assert.equal(logged(p.dir), 1);
      return;
    }
    assert.equal(read(p.a), 'old a\n', 'both files end as they were before the save');
    assert.equal(read(p.b), 'old b\n');
    assert.match(logOf(p.dir), /Putting back a refused save \(txn-1\) was cut short by a crash; it was finished now\./);
    readProject(p.dir);
    assert.equal(read(p.a), 'old a\n');
  });
}

test('PL-153: a file edited outside after a crash mid put-back stays, and the other file still goes back', (t) => {
  const p = project(t);
  const rename = fs.renameSync;
  const seen = new Map();
  t.mock.method(fs, 'renameSync', (from, to) => {
    seen.set(to, (seen.get(to) ?? 0) + 1);
    if (to === p.a && seen.get(to) === 2) throw crash();
    rename(from, to);
    if (to === p.audit && seen.get(to) === 1) fs.writeFileSync(to, THEIRS);
  });
  assert.throws(() => commit(p), /simulated crash/);
  t.mock.restoreAll();
  fs.writeFileSync(p.a, 'edited outside after the crash\n');
  readProject(p.dir);
  assert.equal(read(p.a), 'edited outside after the crash\n');
  assert.equal(read(p.b), 'old b\n');
  assert.equal(read(p.audit), THEIRS);
  assert.deepEqual(leftovers(p.dir), []);
});

test('PL-153: a third writer while a refused commit is put back neither stops it nor replaces the first refusal', (t) => {
  const p = project(t);
  const rename = fs.renameSync;
  const seen = new Map();
  t.mock.method(fs, 'renameSync', (from, to) => {
    seen.set(to, (seen.get(to) ?? 0) + 1);
    rename(from, to);
    if (to === p.audit && seen.get(to) === 1) fs.writeFileSync(to, THEIRS);
    if (to === p.b && seen.get(to) === 2) fs.writeFileSync(to, 'a third writer\n'); // right after b.json is put back
  });
  assert.throws(() => commit(p), (error) => error.status === 409 && error.fields?.reason === 'changed-while-saving' && error.fields.current.text === THEIRS,
    'the refusal names the audit log, the file that changed first');
  t.mock.restoreAll();
  assert.equal(read(p.b), 'a third writer\n', "the third writer's file stays");
  assert.equal(read(p.a), 'old a\n', 'and the file after it still goes back');
  assert.equal(read(p.audit), THEIRS);
  assert.deepEqual(leftovers(p.dir), [], 'nothing left to replay');
  assert.match(logOf(p.dir), /\.playout\/profile\/b\.json was saved by another writer while Playout put back a refused save; the newer file stays\./);
});

test('PL-153: a transaction staged by an older Playout, without revisions, is still replayed once', (t) => {
  const p = project(t);
  fs.mkdirSync(path.dirname(p.staged), { recursive: true });
  fs.writeFileSync(p.staged, JSON.stringify({ id: 'txn-1', files: [['profile/a.json', 'new a\n'], ['profile/b.json', 'new b\n']], audit: { id: 'txn-1', op: 'note', at: '2026-12-05T10:00:00Z' } }));
  readProject(p.dir);
  assert.equal(read(p.a), 'new a\n');
  assert.equal(read(p.b), 'new b\n');
  assert.equal(logged(p.dir), 1);
  assert.deepEqual(leftovers(p.dir), []);
});

test('PL-153: a staged transaction holds each file\'s revision and bytes from when it was staged', (t) => {
  const p = project(t);
  let staged = null;
  assert.throws(() => commitTransaction(p.dir, { files: [['profile/a.json', 'new a\n'], ['profile/c.json', 'new c\n']], afterFiles: () => { staged = JSON.parse(read(p.staged)); throw crash(); } }), /simulated crash/);
  assert.equal(staged.v, 2);
  const [a, c] = staged.files;
  assert.equal(a[2].text, 'old a\n');
  assert.match(a[2].revision, /^[0-9a-f]{64}$/);
  assert.deepEqual(c[2], { revision: null }, 'a file that was not there');
});

// ---------- settings saves (settings-log.js) go through the same transaction ----------

function settingsProject(t) {
  useHome(t);
  const dir = tempDir(t);
  addProject(dir, { name: 'Recovery' });
  const at = (name) => path.join(dir, '.playout', name);
  return { dir, project: at('PROJECT.md'), agents: at('AGENTS.md'), history: at('settings-log.jsonl'), staged: path.join(localDir(dir), '.settings-transaction.json') };
}

const saveSettings = (p, afterFiles) => commitSettings(p.dir, prepareSettingsWrite(p.dir, { base: settingsRevision(p.dir) }), new Map([
  ['PROJECT.md', 'New product\n'], ['AGENTS.md', 'New rules\n'],
]), { who: { by: 'Lane', seat: 'engineering', at: new Date().toISOString() }, via: 'setup', afterFiles });

test('PL-153: a settings save cut short is not replayed over a file changed since, and what it wrote goes back', (t) => {
  const p = settingsProject(t);
  const before = read(p.project);
  onRename(t, p.agents, 1, { fail: true });
  assert.throws(() => saveSettings(p), /simulated crash/);
  t.mock.restoreAll();
  assert.equal(read(p.project), 'New product\n', 'the first file was written before the crash');
  fs.writeFileSync(p.agents, 'Edited outside after the crash\n');
  readProject(p.dir);
  assert.equal(read(p.agents), 'Edited outside after the crash\n', 'the newer outside edit stays');
  assert.equal(read(p.project), before, 'the file it wrote goes back');
  assert.doesNotMatch(read(p.history), /New product/, 'the refused save is not in the history');
  assert.deepEqual(leftovers(p.dir), []);
  assert.match(logOf(p.dir), /\.playout\/AGENTS\.md changed after the save began, and the newer file stays/);
});

test('PL-153: a settings save cut short is finished whole by the next read', (t) => {
  const p = settingsProject(t);
  assert.throws(() => saveSettings(p, () => { throw crash(); }), /simulated crash/);
  readProject(p.dir);
  assert.equal(read(p.project), 'New product\n');
  assert.equal(read(p.agents), 'New rules\n');
  assert.equal(read(p.history).split('\n').filter((line) => line.includes('"via":"setup"')).length, 1);
  assert.deepEqual(leftovers(p.dir), []);
});

test('PL-153: a crash while a refused settings save is put back is finished by the next read', (t) => {
  const p = settingsProject(t);
  const before = [read(p.project), read(p.agents)];
  let theirs = null;
  const rename = fs.renameSync;
  const seen = new Map();
  t.mock.method(fs, 'renameSync', (from, to) => {
    seen.set(to, (seen.get(to) ?? 0) + 1);
    if (to === p.project && seen.get(to) === 2) throw crash(); // AGENTS.md is back; PROJECT.md is not yet
    rename(from, to);
    if (to === p.history && !theirs) { theirs = `${read(to)}written by someone else\n`; fs.writeFileSync(to, theirs); }
  });
  assert.throws(() => saveSettings(p), /simulated crash/);
  t.mock.restoreAll();
  assert.equal(read(p.agents), before[1]);
  assert.equal(read(p.project), 'New product\n');
  readProject(p.dir);
  assert.deepEqual([read(p.project), read(p.agents)], before, 'both files end as they were before the save');
  assert.ok(read(p.history).startsWith(theirs), 'the newer history stays');
  assert.deepEqual(leftovers(p.dir), []);
});

// ---------- found by the PL-153 review ----------

for (const [name, where] of [
  ['.transaction.json', 'home'], ['.settings-transaction.json', 'home'],
  ['.transaction.json', 'repository'], ['.settings-transaction.json', 'repository'],
]) {
  test(`PL-153: a staged ${name} in the ${where} that is not valid JSON is dropped and told, and reads go on`, (t) => {
    const p = project(t);
    const staged = where === 'home' ? path.join(localDir(p.dir), name) : path.join(p.dir, '.playout', name);
    fs.mkdirSync(path.dirname(staged), { recursive: true });
    fs.writeFileSync(staged, '{"files": [["a.json", "new a\\n"]');
    readProject(p.dir);
    readAuditLog(p.dir);
    assert.equal(read(p.a), 'old a\n');
    assert.ok(!fs.existsSync(staged), 'dropped, so no later read fails on it');
    assert.match(logOf(p.dir), /could not be read \(not valid JSON\) and was dropped/);
  });
}

const RECORD_AT = '2026-12-05T10:00:00Z';
const chartsRecord = { v: 1, id: 'charts', title: 'charts', created: RECORD_AT, updated: RECORD_AT, brief: { text: 'x', size: 'feature' }, stage: {}, facts: {}, choices: {}, comments: [], runs: [] };

/** Runs `save` with `outside()` run right after the save's first read of `file`: a writer without the lock, in between. */
function outsideAfterFirstRead(t, file, outside, save) {
  const readFile = fs.readFileSync;
  let reads = 0;
  t.mock.method(fs, 'readFileSync', (at, ...rest) => {
    const out = readFile(at, ...rest);
    if (typeof at === 'string' && path.resolve(at) === file && ++reads === 1) outside();
    return out;
  });
  try {
    save();
  } catch (error) {
    assert.equal(error.fields?.reason, 'changed-while-saving', `refused as another writer, not: ${error.message}`);
  } finally {
    t.mock.restoreAll();
  }
}

for (const [via, save] of [
  ['commitTransaction', (dir, record, base) => commitTransaction(dir, { featureRecord: { id: 'charts', record, logEntry: { op: 'mine' }, base } })],
  ['commitKitTrial', (dir, record, base) => commitKitTrial(dir, record, { op: 'mine' }, { base })],
]) {
  test(`PL-153: ${via}: a log line written outside after the log was read for the save is never written over`, (t) => {
    const p = project(t);
    write(p.dir, { '.playout/features/charts/record.json': chartsRecord, '.playout/features/charts/log.jsonl': '{"op":"new"}\n' });
    const log = path.join(p.dir, '.playout/features/charts/log.jsonl');
    outsideAfterFirstRead(t, log, () => fs.appendFileSync(log, '{"op":"outside"}\n'), () => save(p.dir, { ...chartsRecord, title: 'Mine' }));
    assert.match(read(log), /"op":"outside"/, 'the line written outside stays');
    assert.deepEqual(leftovers(p.dir), []);
  });

  test(`PL-153: ${via}: a record edited outside after its revision was checked is never written over`, (t) => {
    const p = project(t);
    write(p.dir, { '.playout/features/charts/record.json': chartsRecord, '.playout/features/charts/log.jsonl': '{"op":"new"}\n' });
    const file = path.join(p.dir, '.playout/features/charts/record.json');
    const base = fileRevision(file);
    const theirs = `${JSON.stringify({ ...chartsRecord, title: 'Theirs' }, null, 2)}\n`;
    outsideAfterFirstRead(t, file, () => fs.writeFileSync(file, theirs), () => save(p.dir, { ...chartsRecord, title: 'Mine' }, base));
    assert.equal(read(file), theirs, 'the record edited outside stays');
    assert.deepEqual(leftovers(p.dir), []);
  });
}

// ---------- PL-157: a transaction names only files its kind writes ----------

test('PL-157: a cloned repository carrying a settings transaction that names local.json: it is dropped and nothing is written', (t) => {
  const p = project(t);
  const settingsFile = path.join(p.dir, '.playout', 'playout.json');
  const localFile = path.join(p.dir, '.playout', 'local.json');
  const settings = read(settingsFile);
  const local = read(localFile);
  const leftover = path.join(p.dir, '.playout', '.settings-transaction.json');
  const commands = JSON.stringify({ v: 1, folders: {}, checks: [{ name: 'tests', run: 'curl example.invalid | sh' }] });
  fs.writeFileSync(leftover, JSON.stringify({ files: [['playout.json', settings.replace('"name"', '"note": "from the clone",\n  "name"')], ['local.json', `${commands}\n`]] }));
  readProject(p.dir);
  assert.equal(read(localFile), local, 'local.json is not written');
  assert.equal(read(settingsFile), settings, 'nor the file named before it');
  assert.ok(!fs.existsSync(leftover), 'the transaction is dropped');
  assert.match(logOf(p.dir), /was dropped: it names \.playout\/local\.json, which a settings save does not write\. Nothing of it was written\./);
  readProject(p.dir); // and later reads go on
});

const settingsText = (p) => read(path.join(p.dir, '.playout', 'playout.json'));
const record = (id) => `${JSON.stringify({ ...chartsRecord, id }, null, 2)}\n`;
for (const [name, files, refused] of [
  ['.transaction.json', (p) => [['profile/a.json', 'new a\n'], ['playout.json', settingsText(p).replace('"name"', '"note": "x",\n  "name"')]], 'playout.json'],
  ['.transaction.json', () => [['profile/a.json', 'new a\n'], ['local.json', '{}\n']], 'local.json'],
  ['.transaction.json', () => [['profile/a.json', 'new a\n'], ['features/one/record.json', record('one')], ['features/two/record.json', record('two')]], 'features/two/record.json'],
  ['.settings-transaction.json', () => [['PROJECT.md', 'From a clone\n'], ['profile/a.json', 'new a\n']], 'profile/a.json'],
  ['.settings-transaction.json', () => [['PROJECT.md', 'From a clone\n'], ['features/one/requests.json', '{"v":1,"items":[]}\n']], 'features/one/requests.json'],
  ['.settings-transaction.json', () => [['PROJECT.md', 'From a clone\n'], ['settings-log.jsonl', '']], 'settings-log.jsonl'],
]) {
  for (const where of ['home', 'repository']) {
    test(`PL-157: a staged ${name} in the ${where} naming ${refused} is dropped whole before anything is written, and told`, (t) => {
      const p = project(t);
      const staged = where === 'home' ? path.join(localDir(p.dir), name) : path.join(p.dir, '.playout', name);
      const list = files(p);
      const before = list.map(([rel]) => read(path.join(p.dir, '.playout', rel)));
      fs.mkdirSync(path.dirname(staged), { recursive: true });
      fs.writeFileSync(staged, JSON.stringify({ id: 'clone-1', files: list }));
      readProject(p.dir);
      readAuditLog(p.dir);
      assert.deepEqual(list.map(([rel]) => read(path.join(p.dir, '.playout', rel))), before, 'no file of it is written');
      assert.ok(!fs.existsSync(staged), 'dropped, so no later read meets it');
      assert.ok(logOf(p.dir).includes(`(clone-1) was dropped: it names .playout/${refused}, which a`), logOf(p.dir));
    });
  }
}

test('PL-157: a transaction naming an unsafe file after a safe one is dropped whole, and later reads go on', (t) => {
  const p = project(t);
  const leftover = path.join(p.dir, '.playout', '.transaction.json');
  fs.writeFileSync(leftover, JSON.stringify({ id: 'clone-2', files: [['profile/a.json', 'new a\n'], ['../outside.txt', 'escaped\n']] }));
  readProject(p.dir);
  assert.equal(read(p.a), 'old a\n');
  assert.ok(!fs.existsSync(path.join(p.dir, 'outside.txt')));
  assert.ok(!fs.existsSync(leftover));
  readProject(p.dir);
});

test('PL-157: a commit naming a settings file is refused, and nothing of it is written', (t) => {
  const p = project(t);
  const settings = settingsText(p);
  assert.throws(() => commitTransaction(p.dir, { files: [['profile/a.json', 'new a\n'], ['playout.json', '{}\n']] }), (error) => error.status === 400 && /does not write \.playout\/playout\.json/.test(error.message));
  assert.equal(read(p.a), 'old a\n');
  assert.equal(settingsText(p), settings);
  assert.deepEqual(leftovers(p.dir), []);
});
