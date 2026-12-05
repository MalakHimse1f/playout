import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import * as R from '../../src/core/record.js';
import { renderOrder } from '../../src/core/render.js';
import { main } from '../../src/server/cli.js';
import { readReports, registerReportsServer, reportsDir, reportsHttpPackage, unregisterReportsServer, writeReport } from '../../src/server/reports.js';
import { readRecord } from '../../src/server/store.js';
import { call, world } from './helpers.test.js';

const post = (server, url, body) => call(server, 'POST', url, { body });

test('an agent in the repository reports a line while Playout is not running; a person corrects it in Playout', async (t) => {
  const { server, base, dir, f } = await world(t, { ready: true, deps: { packages: [reportsHttpPackage] } });
  let record = readRecord(dir, f);
  const order = R.planOrders(record).find((o) => o.id === 'history');
  const line = order.done[0];

  // Written by hand, the way an exported order says, with nothing of Playout running.
  const text = renderOrder(record, {}, 'history').split('```')[1].replace('line: the line, copied as written', `line: ${line}`)
    .replace('happened: what you found', 'happened: No screen shows this.').replace('fix: what it should say, if you know', 'fix: Drop it.');
  fs.mkdirSync(reportsDir(dir), { recursive: true });
  fs.writeFileSync(path.join(reportsDir(dir), 'from-codex.md'), text);
  fs.writeFileSync(path.join(reportsDir(dir), 'README.md'), 'not a report');

  const listed = await call(server, 'GET', `${base}/reports`);
  assert.equal(listed.status, 200, listed.text);
  assert.equal(listed.json.reports.length, 1);
  const [found] = listed.json.reports;
  assert.deepEqual([found.id, found.at.field, found.at.how, found.stale, found.outcome], ['from-codex', 'done', 'correct', false, null]);

  const before = R.specVersion(record);
  const blind = await call(server, 'POST', `${base}/reports/from-codex`, { body: { action: 'reject', why: 'x' }, noBase: true });
  assert.equal(blind.status, 400, 'a report action names the record it was based on');
  assert.equal(blind.json.reason, 'no-base');
  const fixed = await post(server, `${base}/reports/from-codex`, { action: 'correct', field: 'done', before: line, after: 'The month shows each day it was done.', why: 'No screen showed the old line.', remember: true });
  assert.equal(fixed.status, 200, fixed.text);
  assert.equal(fixed.json.remembered, true);
  record = readRecord(dir, f);
  assert.notEqual(R.specVersion(record), before);
  assert.equal(R.planOrders(record).find((o) => o.id === 'history').done[0], 'The month shows each day it was done.');
  assert.match(fs.readFileSync(path.join(dir, '.playout', 'AGENTS.md'), 'utf8'), /## Learned from builds\n\nCorrections people made after a build, true of the whole project\.\n\n- The month shows each day it was done\. \(not: "/);
  const log = fs.readFileSync(path.join(dir, '.playout', 'features', f, 'log.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).at(-1);
  assert.deepEqual([log.op, log.args.report, log.args.from, log.args.to], ['correct', 'from-codex', before, R.specVersion(record)]);

  const again = await call(server, 'GET', `${base}/reports`);
  assert.equal(again.json.reports[0].outcome.state, 'corrected');
  assert.equal(again.json.versions.length, 1);
  assert.equal((await post(server, `${base}/reports/from-codex`, { action: 'reject', why: 'x' })).status, 409, 'answered once');
  assert.equal((await post(server, `${base}/reports/nothing`, { action: 'reject', why: 'x' })).status, 404);
});

test('playout report writes the file, and a malformed one is shown as unreadable, not lost', async (t) => {
  const { server, base, dir } = await world(t, { ready: true, deps: { packages: [reportsHttpPackage] } });
  registerReportsServer();
  t.after(() => unregisterReportsServer());
  const out = [];
  const write = process.stdout.write;
  process.stdout.write = (chunk) => { out.push(String(chunk)); return true; };
  let code;
  try {
    code = await main(['report', dir, '--order', 'history', '--line', 'Shows the month', '--happened', 'No month view exists', '--by', 'Codex']);
  } finally {
    process.stdout.write = write;
  }
  assert.equal(code, 0, out.join(''));
  const [written] = readReports(dir);
  assert.deepEqual([written.order, written.line, written.happened, written.by], ['history', 'Shows the month', 'No month view exists', 'Codex']);
  assert.throws(() => writeReport(dir, { order: 'history', line: 'x' }), /what happened/);

  fs.writeFileSync(path.join(reportsDir(dir), 'broken.md'), 'order: history\nhappened: something');
  const listed = await call(server, 'GET', `${base}/reports`);
  const broken = listed.json.reports.find((r) => r.id === 'broken');
  assert.equal(broken.error, 'It does not say which line.');
  assert.equal((await post(server, `${base}/reports/broken`, { action: 'open' })).status, 400, 'it names no line to take anywhere');
  const kept = await post(server, `${base}/reports/broken`, { action: 'reject', why: 'Kept to ask Codex what it meant.', keep: true });
  assert.equal(kept.status, 200, kept.text);
  const outcome = (await call(server, 'GET', `${base}/reports`)).json.reports.find((r) => r.id === 'broken').outcome;
  assert.deepEqual([outcome.state, outcome.unmatched, outcome.kept, outcome.why], ['rejected', true, true, 'Kept to ask Codex what it meant.']);
});

test('a report whose line moved is dismissed with a reason, and the listing keeps it with its outcome', async (t) => {
  const { server, base, dir } = await world(t, { ready: true, deps: { packages: [reportsHttpPackage] } });
  const { id } = writeReport(dir, { order: 'history', line: 'The streak resets at midnight on a weekend.', happened: 'No line says this now.', by: 'Codex' });
  const [listed] = (await call(server, 'GET', `${base}/reports`)).json.reports;
  assert.deepEqual([listed.id, listed.at, listed.outcome], [id, null, null]);
  assert.equal((await post(server, `${base}/reports/${id}`, { action: 'open' })).status, 409, 'it cannot be taken to another line');
  const dismissed = await post(server, `${base}/reports/${id}`, { action: 'reject', why: 'The order was rewritten.' });
  assert.equal(dismissed.status, 200, dismissed.text);
  const [after] = (await call(server, 'GET', `${base}/reports`)).json.reports;
  assert.equal(after.line, 'The streak resets at midnight on a weekend.');
  assert.deepEqual([after.outcome.state, after.outcome.why, after.outcome.unmatched], ['rejected', 'The order was rewritten.', true]);
});
