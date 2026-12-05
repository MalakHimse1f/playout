// PL-085: taken updates and settled reports leave the waiting folders, so a busy project keeps accepting
// submissions, and they stay shown from the record.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { moveAside, reportsDir, reportsHttpPackage } from '../../src/server/reports.js';
import { featureDir, readRecord, recordRevision, saveRecord } from '../../src/server/store.js';
import { submissionsHttpPackage } from '../../src/server/submissions.js';
import { updatesDir } from '../../src/server/updates.js';
import { VISITOR_ADDRESS, call, keyOf, world } from './helpers.test.js';

const files = (dir) => { try { return fs.readdirSync(dir).filter((n) => n.endsWith('.md')); } catch { return []; } };
const MANY = 520; // past the 500 files Playout reads and accepts in one folder

async function setUp(t) {
  const w = await world(t, { ready: true, share: true, deps: { packages: [reportsHttpPackage, submissionsHttpPackage] } });
  const key = keyOf(w.server);
  const agent = (url, body) => call(w.server, 'POST', url, { remote: VISITOR_ADDRESS, body, headers: { 'x-playout-key': key } });
  return { ...w, agent };
}

/** Hundreds of reports people answered and updates the feature took in, their files still in the waiting folders. */
function busy(dir, f) {
  const record = readRecord(dir, f);
  const base = recordRevision(record);
  record.reports ??= {};
  record.updates ??= {};
  fs.mkdirSync(reportsDir(dir), { recursive: true });
  fs.mkdirSync(updatesDir(dir), { recursive: true });
  for (let i = 0; i < MANY; i++) {
    const at = new Date(Date.UTC(2026, 10, 1, 0, i)).toISOString();
    fs.writeFileSync(path.join(reportsDir(dir), `old-${i}.md`), `order: history\nline: Old line ${i}\nhappened: Old ${i}\n`);
    record.reports[`old-${i}`] = { state: 'rejected', by: 'Lane', at, why: `Settled ${i}`, unmatched: true, kept: true, report: { id: `old-${i}`, order: 'history', line: `Old line ${i}`, happened: `Old ${i}` } };
    fs.writeFileSync(path.join(updatesDir(dir), `took-${i}.md`), `order: history\nstatus: blocked\nwhy: Old ${i}\n`);
    record.updates[`took-${i}`] = { order: 'history', status: 'blocked', why: `Old ${i}`, by: 'Codex', written: at, taken: at, applied: false, reason: 'The same update arrived before.' };
  }
  saveRecord(dir, record, [], { base });
}

test('a busy project keeps accepting: settled reports and taken updates move to history and stay shown', async (t) => {
  const { server, base, dir, f, agent } = await setUp(t);
  busy(dir, f);

  const sent = await agent(`${base}/reports`, { order: 'history', line: 'Shows the month', happened: 'No month view exists' });
  assert.equal(sent.status, 200, sent.text);
  const update = await agent(`${base}/updates`, { order: 'history', status: 'blocked', why: 'The calendar package is missing.' });
  assert.equal(update.status, 200, update.text);
  assert.equal(update.json.update.applied, true, update.text);

  // Only the new files wait; the settled and taken ones are kept beside them.
  assert.deepEqual(files(reportsDir(dir)), [`${sent.json.report.id}.md`]);
  assert.equal(files(path.join(reportsDir(dir), 'settled')).length, MANY);
  assert.deepEqual(files(updatesDir(dir)), [], 'the new update was taken too');
  assert.equal(files(path.join(updatesDir(dir), 'taken')).length, MANY + 1);

  const listed = await call(server, 'GET', `${base}/reports`);
  assert.equal(listed.status, 200, listed.text);
  const open = listed.json.reports.filter((r) => !r.outcome);
  assert.deepEqual(open.map((r) => r.id), [sent.json.report.id]);
  const settled = listed.json.reports.filter((r) => r.outcome);
  assert.equal(settled.length, MANY, 'every settled report is still shown');
  const one = settled.find((r) => r.id === 'old-7');
  assert.deepEqual([one.line, one.happened, one.outcome.why, one.outcome.kept], ['Old line 7', 'Old 7', 'Settled 7', true]);
  assert.equal(Object.keys(readRecord(dir, f).updates).length, MANY + 1, 'every taken update is still in the record');
  assert.deepEqual(listed.json.unread, { reports: 0, updates: 0 });
});

test('a waiting folder past 500 says how many files were not read', async (t) => {
  const { server, base, dir } = await setUp(t);
  fs.mkdirSync(reportsDir(dir), { recursive: true });
  fs.mkdirSync(updatesDir(dir), { recursive: true });
  for (let i = 0; i < 510; i++) fs.writeFileSync(path.join(reportsDir(dir), `wait-${i}.md`), `order: history\nline: Line ${i}\nhappened: Wrong ${i}\n`);
  for (let i = 0; i < 503; i++) fs.writeFileSync(path.join(updatesDir(dir), `wait-${i}.md`), 'order: elsewhere\nstatus: done\n');
  const listed = await call(server, 'GET', `${base}/reports`);
  assert.equal(listed.status, 200, listed.text);
  assert.deepEqual(listed.json.unread, { reports: 10, updates: 3 });
});

test('a move never loses a file on a name clash', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'playout-aside-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const to = path.join(dir, 'settled');
  fs.mkdirSync(to);
  fs.writeFileSync(path.join(to, 'a.md'), 'first');
  fs.writeFileSync(path.join(to, 'b.md'), 'same');
  fs.writeFileSync(path.join(dir, 'a.md'), 'second');
  fs.writeFileSync(path.join(dir, 'b.md'), 'same');
  moveAside(path.join(dir, 'a.md'), to);
  moveAside(path.join(dir, 'b.md'), to);
  moveAside(path.join(dir, 'gone.md'), to);
  assert.deepEqual(files(dir), []);
  assert.deepEqual(files(to).sort(), ['a-1.md', 'a.md', 'b.md']);
  assert.equal(fs.readFileSync(path.join(to, 'a.md'), 'utf8'), 'first');
  assert.equal(fs.readFileSync(path.join(to, 'a-1.md'), 'utf8'), 'second');
});

/** A second feature with the same plan: what an agent's reused file name could be mistaken for. */
function twin(dir, f) {
  fs.cpSync(featureDir(dir, f), featureDir(dir, 'other'), { recursive: true });
  const file = path.join(featureDir(dir, 'other'), 'record.json');
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), id: 'other', title: 'Other' }, null, 2));
}

test('a reused file name moves only the file that was answered: another feature\'s new one stays open', async (t) => {
  const { server, base, dir, f, agent } = await setUp(t);
  twin(dir, f);
  const record = readRecord(dir, f);
  const at = '2026-11-01T00:00:00.000Z';
  record.reports = { report: { state: 'rejected', by: 'Lane', at, why: 'Old', unmatched: true, report: { id: 'report', order: 'history', line: 'Old line', happened: 'Old' } } };
  record.updates = { update: { order: 'history', status: 'blocked', why: 'Old', by: 'Codex', written: at, taken: at, applied: false, reason: 'x' } };
  saveRecord(dir, record, [], { base: recordRevision(readRecord(dir, f)) });
  fs.mkdirSync(reportsDir(dir), { recursive: true });
  fs.mkdirSync(updatesDir(dir), { recursive: true });
  // The same names, written again for the other feature, saying something new.
  fs.writeFileSync(path.join(reportsDir(dir), 'report.md'), 'feature: other\norder: history\nline: New line\nhappened: New\n');
  fs.writeFileSync(path.join(updatesDir(dir), 'update.md'), 'feature: other\norder: history\nstatus: blocked\nwhy: New\n');

  assert.equal((await call(server, 'GET', `${base}/reports`)).status, 200);
  assert.equal((await agent(`${base}/updates`, { order: 'history', status: 'done' })).status, 200, 'takes updates in and counts the folders');
  assert.ok(files(reportsDir(dir)).includes('report.md'), 'the new report still waits');
  assert.ok(files(updatesDir(dir)).includes('update.md'), 'the new update still waits');
  assert.deepEqual([files(path.join(reportsDir(dir), 'settled')), files(path.join(updatesDir(dir), 'taken')).filter((n) => n.startsWith('update'))], [[], []]);
  const other = await call(server, 'GET', base.replace(`/features/${f}`, '/features/other') + '/reports');
  assert.equal(other.status, 200, other.text);
  const open = other.json.reports.find((r) => r.id === 'report');
  assert.deepEqual([open.line, open.outcome], ['New line', null], 'shown open on the feature it names');

  // The answered words in the same name, for the feature that answered them, do move.
  fs.writeFileSync(path.join(reportsDir(dir), 'report.md'), 'order: history\nline: Old line\nhappened: Old\n');
  assert.equal((await call(server, 'GET', `${base}/reports`)).status, 200);
  assert.deepEqual(files(path.join(reportsDir(dir), 'settled')), ['report.md']);
});

test('listing the reports moves an answered file, with no submission', async (t) => {
  const { server, base, dir, f } = await setUp(t);
  busy(dir, f);
  const listed = await call(server, 'GET', `${base}/reports`);
  assert.equal(listed.status, 200, listed.text);
  assert.deepEqual(files(reportsDir(dir)), []);
  assert.equal(files(path.join(reportsDir(dir), 'settled')).length, MANY);
  assert.equal(listed.json.reports.filter((r) => r.outcome).length, MANY);
});

test('without hard links a move copies, flushes and then removes, still never replacing a file', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'playout-aside-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  t.mock.method(fs, 'linkSync', () => { throw Object.assign(new Error('no links here'), { code: 'EPERM' }); });
  const to = path.join(dir, 'settled');
  fs.mkdirSync(to);
  fs.writeFileSync(path.join(to, 'a.md'), 'first');
  fs.writeFileSync(path.join(dir, 'a.md'), 'second');
  moveAside(path.join(dir, 'a.md'), to);
  assert.deepEqual(files(dir), []);
  assert.deepEqual([fs.readFileSync(path.join(to, 'a.md'), 'utf8'), fs.readFileSync(path.join(to, 'a-1.md'), 'utf8')], ['first', 'second']);
});
