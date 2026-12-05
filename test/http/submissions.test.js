import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import * as R from '../../src/core/record.js';
import { reportsHttpPackage, reportsDir } from '../../src/server/reports.js';
import { readRecord } from '../../src/server/store.js';
import { submissionsHttpPackage } from '../../src/server/submissions.js';
import { updatesDir } from '../../src/server/updates.js';
import { VISITOR_ADDRESS, call, join, keyOf, world } from './helpers.test.js';

const files = (dir) => { try { return fs.readdirSync(dir); } catch { return []; } };

async function setUp(t) {
  const w = await world(t, { ready: true, share: true, deps: { packages: [reportsHttpPackage, submissionsHttpPackage] } });
  const key = keyOf(w.server);
  // An agent on another machine: no cookie, only the key from the share link.
  const agent = (url, body, withKey = key) => call(w.server, 'POST', url, { remote: VISITOR_ADDRESS, body, headers: withKey ? { 'x-playout-key': withKey } : {} });
  return { ...w, key, agent };
}

test('an agent on another machine sends a wrong-line report and an order update; both land on the order', async (t) => {
  const { server, base, dir, f, agent } = await setUp(t);
  let record = readRecord(dir, f);
  const line = R.planOrders(record).find((o) => o.id === 'history').done[0];

  const sent = await agent(`${base}/reports`, { order: 'history', line, happened: 'No screen shows this.', fix: 'Drop it.', spec: R.specVersion(record), by: 'Codex' });
  assert.equal(sent.status, 200, sent.text);
  assert.equal(sent.json.report.order, 'history');
  assert.equal(sent.json.report.at.field, 'done', 'the report is matched to its line');
  assert.doesNotMatch(sent.text, new RegExp(dir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 'no machine path goes back');

  const update = await agent(`${base}/updates`, { order: 'history', spec: R.specVersion(record), status: 'blocked', why: 'The calendar package is missing.', by: 'Codex' });
  assert.equal(update.status, 200, update.text);
  assert.equal(update.json.update.applied, true, update.text);

  // The owner opens the project: the report is on the order's line, and the order took the update.
  const listed = await call(server, 'GET', `${base}/reports`);
  const [report] = listed.json.reports;
  assert.deepEqual([report.id, report.feature, report.order, report.by, report.at.field], [sent.json.report.id, f, 'history', 'Codex', 'done']);
  const opened = await call(server, 'GET', base);
  assert.equal(opened.status, 200, opened.text);
  record = readRecord(dir, f);
  assert.equal(record.orders.history.state, 'held');
  const kept = record.updates[update.json.update.id];
  assert.deepEqual([kept.order, kept.status, kept.by, kept.applied], ['history', 'blocked', 'Codex', true]);
});

test('without the right key nothing is accepted, and a bad submission writes nothing', async (t) => {
  const { p, base, dir, agent, key } = await setUp(t);
  const report = { order: 'history', line: 'Shows the month', happened: 'No month view exists' };
  const update = { order: 'history', status: 'blocked', why: 'Missing package.' };
  for (const [url, body] of [[`${base}/reports`, report], [`${base}/updates`, update]]) {
    assert.equal((await agent(url, body, null)).status, 401, 'no key');
    assert.equal((await agent(url, body, `${key}x`)).status, 401, 'a wrong key');
    assert.equal((await agent(url, { ...body, order: 'nothing' })).status, 404, 'an unknown order');
    assert.equal((await agent(url.replace(base, `/api/projects/${p}/features/nothing`), body)).status, 404, 'an unknown feature');
    assert.equal((await agent(url.replace(`/api/projects/${p}/`, '/api/projects/nothing/'), body)).status, 404, 'an unknown project');
    assert.equal((await agent(url, { ...body, path: '/etc' })).status, 400, 'a field it does not take');
    assert.equal((await agent(url, { ...body, by: 'x'.repeat(4001) })).status, 400, 'an overlong field');
    assert.equal((await agent(url, { ...body, order: 7 })).status, 400, 'a field that is not text');
    assert.equal((await agent(url, { ...body, why: 'y'.repeat(70 * 1024) })).status, 413, 'a body over 64 KB');
  }
  assert.equal((await agent(`${base}/reports`, { order: 'history', line: 'x' })).status, 400, 'no "happened"');
  assert.equal((await agent(`${base}/updates`, { order: 'history', status: 'later' })).status, 400, 'not done, question or blocked');
  assert.equal((await agent(`${base}/updates`, { order: 'history', status: 'blocked' })).status, 400, 'blocked without why');
  assert.deepEqual([files(reportsDir(dir)), files(updatesDir(dir))], [[], []]);
});

test('a visitor who joined sends with their cookie; once sharing is off, the key is refused', async (t) => {
  const { server, base, dir, agent, key } = await setUp(t);
  const cookie = await join(server);
  const report = { order: 'history', line: 'Shows the month', happened: 'No month view exists' };
  const sent = await call(server, 'POST', `${base}/reports`, { remote: VISITOR_ADDRESS, cookie, body: report });
  assert.equal(sent.status, 200, sent.text);
  assert.equal(sent.json.report.by, 'Vera', 'the visitor\'s name when the body gives none');

  assert.equal((await call(server, 'POST', '/api/share', { body: { on: false } })).status, 200);
  assert.equal((await agent(`${base}/reports`, report, key)).status, 401, 'the old key opens nothing');
  assert.equal((await agent(`${base}/updates`, { order: 'history', status: 'blocked', why: 'x' }, key)).status, 401);
  assert.equal(files(reportsDir(dir)).length, 1);
});

test('the folder takes 500 report files, counting only the files Playout reads', async (t) => {
  const { base, dir, agent } = await setUp(t);
  fs.mkdirSync(reportsDir(dir), { recursive: true });
  for (let i = 0; i < 499; i++) fs.writeFileSync(path.join(reportsDir(dir), `old-${i}.md`), 'order: history\n');
  for (const name of ['README.md', 'notes.json', '.DS_Store']) fs.writeFileSync(path.join(reportsDir(dir), name), '');
  const report = { order: 'history', line: 'Shows the month', happened: 'No month view exists' };
  assert.equal((await agent(`${base}/reports`, report)).status, 200, 'the 500th');
  const full = await agent(`${base}/reports`, report);
  assert.equal(full.status, 429);
  assert.match(full.json.error, /full/);
});
