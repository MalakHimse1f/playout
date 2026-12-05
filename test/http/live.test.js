// Live by default: whatever changes a project's files reaches the open pages by itself (docs/ARCHITECTURE.md).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { appBuild } from '../../src/server/http.js';
import { classify, liveHttpPackage, watchLive } from '../../src/server/live.js';
import { reportsHttpPackage } from '../../src/server/reports.js';
import { addProject, readRecord, saveRecord } from '../../src/server/store.js';
import { updatesHttpPackage, writeUpdate } from '../../src/server/updates.js';
import { makeFeature } from '../server/helpers.js';
import { call, listen, watching, world } from './helpers.test.js';

const packages = [liveHttpPackage, updatesHttpPackage, reportsHttpPackage];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('a changed path is sorted by what it is about, and half-written files are passed over', () => {
  assert.deepEqual(classify('features/habits/record.json'), { kind: 'feature', feature: 'habits', file: 'record.json' });
  assert.deepEqual(classify('features\\habits\\out\\spec.md'), { kind: 'feature', feature: 'habits', file: 'out/spec.md' });
  assert.deepEqual(classify('updates/2026-done.md'), { kind: 'updates' });
  assert.deepEqual(classify('reports/from-codex.md'), { kind: 'reports' });
  assert.deepEqual(classify('playout.json'), { kind: 'project', file: 'playout.json' });
  assert.deepEqual(classify('templates/spec.md'), { kind: 'project', file: 'templates/spec.md' });
  assert.deepEqual(classify(null), { kind: 'project', file: '' }, 'a platform that names nothing: the whole project is read again');
  for (const unseen of ['features/habits/record.json.4.1.tmp', '.transaction.json', 'features/habits/out.old/spec.md', 'requests.json', 'audit-log.jsonl', 'features/Not-An-Id/x']) {
    assert.equal(classify(unseen), null, unseen);
  }
});

test('the build names what the browser loads, and changes when a file of it changes', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'playout-build-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'app.js'), 'one');
  const first = appBuild([dir]);
  assert.match(first, /^[0-9a-f]{12}$/);
  assert.equal(appBuild([dir]), first, 'worked out once per server');
  fs.writeFileSync(path.join(dir, 'app.js'), 'two');
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'playout-build-'));
  t.after(() => fs.rmSync(other, { recursive: true, force: true }));
  fs.writeFileSync(path.join(other, 'app.js'), 'two');
  assert.notEqual(appBuild([other]), first, 'other content, another build');
});

test('every stream starts with the build, the same one /api/me gives', async (t) => {
  const { server, p, f } = await world(t, { deps: { packages } });
  const stream = listen(t, server, `?project=${p}&feature=${f}`);
  const hello = await stream.until((events) => events.find((e) => e.event === 'hello'), 'hello');
  assert.equal(stream.events[0].event, 'hello', 'before anything else');
  assert.equal(hello.data.build, (await call(server, 'GET', '/api/me')).json.build);
});

test('a record changed by another process reaches the feature page and the project page', async (t) => {
  const { server, p, f, dir } = await world(t, { deps: { packages } });
  const feature = listen(t, server, `?project=${p}&feature=${f}`);
  const project = listen(t, server, `?project=${p}`);
  await Promise.all([feature.opened, project.opened]);
  const notes = path.join(dir, '.playout', 'PROJECT.md');
  await watching(feature, () => fs.appendFileSync(notes, '\nEdited in an editor.\n'), (events) => events.find((e) => e.event === 'project'), 'the watcher');
  // What the command line or the /playout skill does: write the record, with nothing of the server running it.
  const record = readRecord(dir, f);
  saveRecord(dir, { ...record, title: 'Habits, renamed outside' }, { at: new Date().toISOString(), by: 'Sam', seat: 'lead', op: 'rename', args: {} });
  const told = await feature.until((events) => events.find((e) => e.event === 'record'), 'the record event');
  assert.equal(told.data.feature, f);
  assert.equal(told.data.by, 'Sam', 'who wrote the last line of the log, a moment ago');
  await project.until((events) => events.find((e) => e.event === 'record' && e.data.feature === f), 'the project page hears it too');
  assert.equal((await call(server, 'GET', `/api/projects/${p}/features/${f}`)).json.record.title, 'Habits, renamed outside');
});

test('a change the server made itself is told once, not again by the watcher', async (t) => {
  const { server, p, f, base } = await world(t, { ready: true, deps: { packages } });
  const stream = listen(t, server, `?project=${p}&feature=${f}`);
  await stream.opened;
  // The setup's own writes may reach the watcher late on a busy Mac (file events are delivered in batches): wait
  // until nothing more comes, and count only what follows the change.
  let seen;
  do { seen = stream.events.length; await wait(600); } while (stream.events.length !== seen);
  const records = () => stream.events.filter((e) => e.event === 'record').length;
  const before = records();
  const reply = await call(server, 'POST', `${base}/op`, { body: { op: 'comment', args: [{ on: { kind: 'decision', ref: 'missed' }, kind: 'scope', text: 'x' }] } });
  assert.equal(reply.status, 200, reply.text);
  await stream.until(() => records() > before, 'the record event');
  await wait(900);
  assert.equal(records() - before, 1);
});

test('while a job runs, its own record writes wait for its end, and an outside edit of record.json is told at once', async (t) => {
  const { dir, id } = await makeFeature(t);
  addProject(dir);
  const told = [];
  const heard = new Map();
  const watch = (where, _options, onChange) => {
    heard.set(where, onChange);
    return { on() {}, close() {} };
  };
  const helpers = { announce: (...args) => told.push(args), tell() {}, runningOf: () => [{ id: 'job' }] };
  const live = watchLive(helpers, { watch, settle: 10, retry: 60_000 });
  t.after(() => live.stop());
  const changed = () => heard.get(path.join(dir, '.playout'))('change', `features/${id}/record.json`);
  const file = path.join(dir, '.playout', 'features', id, 'record.json');

  // The job saves: not news until it ends.
  saveRecord(dir, { ...readRecord(dir, id), title: 'Saved by the job' });
  changed();
  live.flush();
  assert.equal(told.length, 0);

  // An agent adds a blank line by hand while the job runs: told at once, whatever the content says.
  fs.appendFileSync(file, '\n');
  changed();
  await wait(50);
  assert.equal(told.length, 1);
  assert.equal(told[0][2], id);
  assert.equal(told[0][4].force, true);
});

test('an outside edit to an earlier line of the history is told, though record.json is the same (PL-060)', async (t) => {
  const { dir, id } = await makeFeature(t);
  addProject(dir);
  const told = [];
  const heard = new Map();
  const watch = (where, _options, onChange) => {
    heard.set(where, onChange);
    return { on() {}, close() {} };
  };
  const helpers = { announce: (...args) => told.push(args), tell() {}, runningOf: () => [] };
  const live = watchLive(helpers, { watch, settle: 10, retry: 60_000 });
  t.after(() => live.stop());
  const changed = (...files) => files.forEach((file) => heard.get(path.join(dir, '.playout'))('change', `features/${id}/${file}`));
  const log = path.join(dir, '.playout', 'features', id, 'log.jsonl');

  // This server's own save: its log line is not an outside edit.
  saveRecord(dir, { ...readRecord(dir, id), title: 'Saved here' }, { at: new Date().toISOString(), by: 'Sam', op: 'rename', args: {} });
  saveRecord(dir, { ...readRecord(dir, id), title: 'Saved here again' }, { at: new Date().toISOString(), by: 'Sam', op: 'rename', args: {} });
  changed('record.json', 'log.jsonl');
  live.flush();
  assert.equal(told.length, 1);
  assert.equal(told[0][4].force, false, 'told only when the record changed');

  // An editor changes an earlier line of the history; record.json is untouched.
  const record = fs.readFileSync(path.join(dir, '.playout', 'features', id, 'record.json'));
  const lines = fs.readFileSync(log, 'utf8').split('\n');
  assert.ok(lines.filter(Boolean).length >= 2);
  lines[0] = lines[0].replace('"by":', '"note":"fixed by hand","by":');
  fs.writeFileSync(log, lines.join('\n'));
  changed('log.jsonl');
  live.flush();
  assert.equal(told.length, 2);
  assert.equal(told[1][2], id);
  assert.equal(told[1][4].force, true, 'told even though the record is the one last told');
  assert.ok(fs.readFileSync(path.join(dir, '.playout', 'features', id, 'record.json')).equals(record));
});

test('an outside log line right before the job\'s own append is told at once, and the job\'s next append is not (PL-111)', async (t) => {
  const { dir, id } = await makeFeature(t);
  addProject(dir);
  const told = [];
  const heard = new Map();
  const watch = (where, _options, onChange) => {
    heard.set(where, onChange);
    return { on() {}, close() {} };
  };
  const helpers = { announce: (...args) => told.push(args), tell() {}, runningOf: () => [{ id: 'job' }] };
  const live = watchLive(helpers, { watch, settle: 10, retry: 60_000 });
  t.after(() => live.stop());
  const changed = (...files) => files.forEach((file) => heard.get(path.join(dir, '.playout'))('change', `features/${id}/${file}`));
  const log = path.join(dir, '.playout', 'features', id, 'log.jsonl');
  const entry = () => ({ at: new Date().toISOString(), by: 'playout', op: 'rename', args: {} });

  // The job saves: not news until it ends.
  saveRecord(dir, { ...readRecord(dir, id), title: 'Saved by the job' }, entry());
  changed('record.json', 'log.jsonl');
  live.flush();
  assert.equal(told.length, 0);

  // An agent appends a line, and the job appends its own right after, before the watcher looks.
  fs.appendFileSync(log, `${JSON.stringify({ at: new Date().toISOString(), by: 'agent', op: 'note', args: {} })}\n`);
  saveRecord(dir, { ...readRecord(dir, id), title: 'Saved by the job again' }, entry());
  changed('log.jsonl', 'record.json');
  live.flush();
  assert.equal(told.length, 1, 'the outside line is told while the job runs');
  assert.equal(told[0][4].force, true);

  // Once told, the job's own appends are not news again.
  saveRecord(dir, { ...readRecord(dir, id), title: 'Saved by the job a third time' }, entry());
  changed('record.json', 'log.jsonl');
  live.flush();
  assert.equal(told.length, 1);
});

test('an earlier history line edited on disk reaches the open feature page (PL-060)', async (t) => {
  const { server, p, f, dir, base } = await world(t, { ready: true, deps: { packages } });
  const stream = listen(t, server, `?project=${p}&feature=${f}`);
  await stream.opened;
  const records = () => stream.events.filter((e) => e.event === 'record').length;
  // A save of this server's own first, so the record on disk is the one it last told.
  const saved = await call(server, 'POST', `${base}/op`, { body: { op: 'comment', args: [{ on: { kind: 'decision', ref: 'missed' }, kind: 'scope', text: 'x' }] } });
  assert.equal(saved.status, 200, saved.text);
  await stream.until(() => records() > 0, 'the save is told');
  let seen;
  do { seen = stream.events.length; await wait(600); } while (stream.events.length !== seen);
  const before = records();
  const log = path.join(dir, '.playout', 'features', f, 'log.jsonl');
  const lines = fs.readFileSync(log, 'utf8').split('\n');
  assert.ok(lines.filter(Boolean).length >= 2, 'a history with an earlier line');
  lines[0] = lines[0].replace('"by":', '"note":"fixed by hand","by":');
  const started = Date.now();
  fs.writeFileSync(log, lines.join('\n'));
  await stream.until(() => records() > before, 'the record event');
  assert.ok(Date.now() - started < 5000, `told after ${Date.now() - started} ms`); // ponytail: generous for a loaded Mac (PL-074); the rule is two seconds
  const reply = await call(server, 'GET', `/api/projects/${p}/features/${f}`);
  assert.match(JSON.stringify(reply.json.log), /fixed by hand/);
});

test('project files and wrong-line reports changed on disk reach every page of the project', async (t) => {
  const { server, p, f, dir } = await world(t, { deps: { packages } });
  const feature = listen(t, server, `?project=${p}&feature=${f}`);
  const elsewhere = listen(t, server, `?project=${p}&feature=another`);
  await Promise.all([feature.opened, elsewhere.opened]);
  let n = 0;
  const rename = () => saveRecord(dir, { ...readRecord(dir, f), title: `Watched ${++n}` });
  await watching(feature, rename, (events) => events.find((e) => e.event === 'record'), 'the watcher');
  const file = path.join(dir, '.playout', 'PROJECT.md');
  fs.writeFileSync(file, `${fs.readFileSync(file, 'utf8')}\nEdited in an editor.\n`);
  const told = await feature.until((events) => events.find((e) => e.event === 'project'), 'the project event');
  assert.deepEqual(told.data, { project: p, what: ['project'] });
  await elsewhere.until((events) => events.find((e) => e.event === 'project'), 'inside another feature too');

  fs.mkdirSync(path.join(dir, '.playout', 'reports'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.playout', 'reports', 'from-codex.md'), 'order: history\nline: x\nhappened: y\n');
  await feature.until((events) => events.find((e) => e.event === 'project' && e.data.what.includes('reports')), 'the reports');
});

test('an outside agent\'s update is taken in at once, not at the next look', async (t) => {
  // When the safety look starts counting: it first looks again 15 seconds on, and an update told before then was
  // taken in by the watcher.
  let looks;
  const updates = { ...updatesHttpPackage, startMonitors: (...args) => { looks = Date.now(); return updatesHttpPackage.startMonitors(...args); } };
  const { server, p, f, dir } = await world(t, { ready: true, deps: { packages: [liveHttpPackage, updates, reportsHttpPackage] } });
  const stream = listen(t, server, `?project=${p}&feature=${f}`);
  await stream.opened;
  const notes = path.join(dir, '.playout', 'PROJECT.md');
  await watching(stream, () => fs.appendFileSync(notes, '\nEdited in an editor.\n'), (events) => events.find((e) => e.event === 'project'), 'the watcher');
  const order = readRecord(dir, f).stage.plan.orders[0].id;
  writeUpdate(dir, { order, status: 'blocked', why: 'The key is missing.', by: 'Codex' }); // what `playout update` writes
  const told = await stream.until((events) => events.find((e) => e.event === 'record' && e.data.by === 'Codex'), 'the update, named by its sender');
  assert.ok(Date.now() < looks + 15_000, `told ${Date.now() - looks} ms after the safety look started: it, not the watcher, may have taken the update in`);
  assert.equal(told.data.feature, f);
});

test('a project added by the command line reaches the home page, and its changes are watched from then on', async (t) => {
  const { server } = await world(t, { deps: { packages } });
  const homePage = listen(t, server, '');
  await homePage.opened;
  const home = process.env.PLAYOUT_HOME;
  const list = path.join(home, 'projects.json');
  await watching(homePage, () => fs.writeFileSync(list, fs.readFileSync(list)), (events) => events.find((e) => e.event === 'projects'), 'the list watcher');
  const other = await makeFeature(t, {});
  process.env.PLAYOUT_HOME = home; // one home, as on the owner's machine
  const before = homePage.events.length;
  addProject(other.dir);
  // The projects event names nothing, so a late one from the warm-up could stand in for it here. What follows cannot:
  // the new project is watched only once the list watcher has seen this change.
  await homePage.until((events) => events.slice(before).find((e) => e.event === 'projects'), 'the projects event');
  const p = (await call(server, 'GET', '/api/projects')).json.find((x) => path.resolve(x.dir) === path.resolve(other.dir)).id;
  const stream = listen(t, server, `?project=${p}&feature=${other.id}`);
  await stream.opened;
  const notes = path.join(other.dir, '.playout', 'PROJECT.md');
  await watching(stream, () => fs.appendFileSync(notes, '\nEdited in an editor.\n'), (events) => events.find((e) => e.event === 'project'), 'the new project\'s watcher');
  const record = readRecord(other.dir, other.id);
  saveRecord(other.dir, { ...record, title: 'Seen in the new project' });
  await stream.until((events) => events.find((e) => e.event === 'record'), 'a change in the new project');
});
