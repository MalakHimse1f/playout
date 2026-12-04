import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { addProject, defaultSettings, readProject, readRecord, saveRecord } from '../../src/server/store.js';
import { projectId } from '../../src/server/http.js';
import { commitSettings, prepareSettingsWrite, readSettingsHistory } from '../../src/server/settings-log.js';
import { returnForRevision, totals } from '../../src/core/record.js';
import { settings, tempDir, write } from '../server/helpers.js';
import { call, finished, join, serve, VISITOR_ADDRESS, world } from './helpers.test.js';

const file = (dir, name) => path.join(dir, '.playout', name);
const get = (server, url) => call(server, 'GET', url);
const post = (server, url, body, options = {}) => call(server, 'POST', url, { ...options, body });
const put = (server, url, value, options = {}) => call(server, 'PUT', url, { ...options, body: { ...options.body, text: JSON.stringify(value) } });
const ledger = (dir) => fs.readFileSync(file(dir, 'settings-log.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
const at = (days) => new Date(Date.now() + days * 86_400_000).toISOString();
const engineer = { by: 'Lane', seat: 'engineering' };
const withBasis = (value, basis, n = value.allowance.n, unit = value.unit) => ({ ...value, unit, allowance: { ...value.allowance, n, basis } });

test('an old project is first observed without a fictional save, then two fields share a stable receipt', async (t) => {
  const server = await serve(t, { share: true });
  const dir = tempDir(t);
  write(dir, { '.playout/playout.json': { ...settings(), allowance: { n: 6 } } });
  addProject(dir);
  const url = `/api/projects/${projectId(dir)}`;
  const observed = (await get(server, `${url}/history`)).json;
  assert.deepEqual(observed.events, []);
  assert.equal(observed.periods.length, 1);
  assert.equal(observed.periods[0].via, 'observed');
  assert.deepEqual(observed.periods[0].value, { n: 6, unit: 'days' });
  const owner = await post(server, '/api/me', { name: engineer.by, seat: engineer.seat });
  const before = (await get(server, url)).json;
  const next = { ...before.settings, name: 'New name', research: 'web' };
  const saved = await put(server, `${url}/files/playout.json`, next, { cookie: owner.cookie, body: { base: before.revision, note: 'Use research with this name.' } });
  assert.equal(saved.status, 200, saved.text);
  const history = (await get(server, `${url}/history`)).json;
  assert.deepEqual(history.events, [saved.json.receipt]);
  assert.equal(history.events[0].by, 'Lane');
  assert.equal(history.events[0].seat, 'engineering');
  assert.deepEqual(history.events[0].changes.map((change) => [change.path, change.before, change.after]), [
    ['/name', 'Habits', 'New name'], ['/research', 'recall', 'web'],
  ]);
  assert.equal(history.events[0].changes[0].why, 'Use research with this name.');
  const visitor = await join(server);
  assert.equal((await call(server, 'GET', `${url}/history`, { remote: VISITOR_ADDRESS, cookie: visitor })).status, 200);
});

test('agent apply groups Markdown edits, cancel records nothing, and inverse verifies disk and request IDs', async (t) => {
  const proposal = {
    reply: 'Record the new product and team rules.',
    changes: [{ file: 'PROJECT.md', replace: 'New product sentence.', why: 'Product facts.' },
      { file: 'AGENTS.md', replace: 'New team rule.', why: 'Team rules.' }],
    refused: [], notes: [],
  };
  const { server, p, dir } = await world(t, { script: { setup: proposal } });
  const url = `/api/projects/${p}`;
  const ask = async () => finished(server, (await post(server, `${url}/setup`, { said: 'Add these two rules.' })).json.job.id);
  const job = await ask();
  assert.equal(job.state, 'done', job.error);
  assert.equal((await get(server, `${url}/history`)).json.events.length, 0);
  const body = { changes: job.result.changes, base: job.result.base, proposalJob: job.id, requestId: 'agent-apply' };
  const saved = await post(server, `${url}/setup/apply`, body);
  assert.equal(saved.status, 200, saved.text);
  const event = saved.json.receipt;
  assert.equal(event.proposedBy, 'claude');
  assert.deepEqual(event.changes.map((change) => change.file), ['PROJECT.md', 'AGENTS.md']);
  assert.match(event.changes[0].after, /New product sentence/);
  assert.match(event.changes[1].after, /New team rule/);
  const duplicate = await post(server, `${url}/setup/apply`, body);
  assert.equal(duplicate.json.receipt.id, event.id);
  await ask();
  assert.equal((await get(server, `${url}/history`)).json.events.length, 1);
  const preview = await post(server, `${url}/setup/apply`, { restore: event.id, preview: true });
  assert.equal(preview.json.changes.length, 2);
  const undo = await post(server, `${url}/setup/apply`, { restore: event.id, base: preview.json.revision });
  assert.equal(undo.status, 200, undo.text);
  assert.equal(undo.json.receipt.via, 'restore');
  assert.doesNotMatch(undo.json.projectMd, /New product sentence/);
  assert.doesNotMatch(undo.json.teamMd, /New team rule/);
  fs.writeFileSync(file(dir, 'AGENTS.md'), 'Changed externally during review.\n');
  const conflict = await post(server, `${url}/setup/apply`, { restore: undo.json.receipt.id, preview: true });
  assert.equal(conflict.status, 409);
  const history = (await get(server, `${url}/history`)).json;
  assert.equal(history.events[0].via, 'external');
  assert.deepEqual(history.events[0].changes, [{ file: 'AGENTS.md', path: '', unavailable: true }]);
  assert.equal(history.events.length, 3);
});

test('a restart after file renames finishes exactly one receipt and rejects stale revisions', async (t) => {
  const server = await serve(t);
  const dir = tempDir(t);
  addProject(dir, { name: 'Recovery' });
  const url = `/api/projects/${projectId(dir)}`;
  const original = (await get(server, url)).json;
  const pending = prepareSettingsWrite(dir, { base: original.revision, requestId: 'interrupted-save' });
  assert.throws(() => commitSettings(dir, pending, new Map([
    ['PROJECT.md', 'Recovered product\n'], ['AGENTS.md', 'Recovered rules\n'],
  ]), { who: { ...engineer, at: at(0) }, via: 'setup', afterFiles() { throw new Error('Simulated interruption'); } }), /Simulated interruption/);
  assert.equal(ledger(dir).length, 1);
  await server.close();
  const restarted = await serve(t);
  const latest = (await get(restarted, url)).json;
  assert.equal(latest.projectMd, 'Recovered product\n');
  assert.equal(latest.teamMd, 'Recovered rules\n');
  assert.equal(ledger(dir).length, 2);
  const duplicate = await post(restarted, `${url}/setup/apply`, { requestId: 'interrupted-save', base: original.revision });
  assert.equal(duplicate.json.receipt.id, latest.revision);
  const stale = await put(restarted, `${url}/files/playout.json`, { ...original.settings, name: 'Stale name' }, { body: { base: original.revision } });
  assert.equal(stale.status, 409);
  assert.equal(ledger(dir).length, 2);
});

test('allowance routes preserve answer evidence, stamp identity, keep same-limit marks, and enforce ownership and basis', async (t) => {
  const { server, p, dir } = await world(t, { over: { allowance: { n: 6, basis: 'Initial estimate.' } }, share: true });
  const url = `/api/projects/${p}`;
  const path = `${url}/files/playout.json`;
  const owner = await post(server, '/api/me', { name: 'Lane', seat: 'engineering' });
  const product = await post(server, '/api/me', { name: 'Mira', seat: 'product' });
  const start = (await get(server, url)).json;
  const evidence = { answers: ['days', '8 days', '1 piece'] };
  const draft = withBasis(start.settings, 'Room for review.', 8);
  draft.allowance.by = 'In the browser';
  draft.allowance.on = '2000-01-01';
  assert.equal((await put(server, path, withBasis(start.settings, '', 8), { cookie: owner.cookie })).status, 400);
  assert.equal((await put(server, path, draft, { cookie: product.cookie })).status, 403);
  assert.equal((await post(server, `${url}/setup/apply`, { changes: [{ file: 'playout.json', find: '"n": 6', replace: '"n": 8' }] }, { cookie: owner.cookie })).status, 400);
  const changes = [{ file: 'playout.json', find: '"n": 6', replace: '"n": 8' },
    { file: 'playout.json', find: '"basis": "Initial estimate."', replace: '"basis": "Room for review."' }];
  assert.equal((await post(server, `${url}/setup/apply`, { changes }, { cookie: product.cookie })).status, 403);
  const visitor = await join(server);
  assert.equal((await put(server, path, draft, { cookie: visitor, remote: VISITOR_ADDRESS })).status, 403);
  const raised = await put(server, path, draft, { cookie: owner.cookie, body: { base: start.revision, evidence } });
  assert.equal(raised.status, 200, raised.text);
  assert.equal(raised.json.settings.allowance.by, 'Lane');
  assert.equal(raised.json.settings.allowance.on, raised.json.receipt.at.slice(0, 10));
  const reaffirmed = await put(server, path, withBasis(raised.json.settings, 'The team confirmed after release.'), { cookie: owner.cookie });
  assert.equal(reaffirmed.status, 200, reaffirmed.text);
  assert.equal((await put(server, path, { ...reaffirmed.json.settings, unit: 'points' }, { cookie: owner.cookie })).status, 400);
  const changed = await put(server, path, withBasis(reaffirmed.json.settings, 'We now estimate relative effort.', 8, 'points'), { cookie: owner.cookie });
  assert.equal(changed.status, 200, changed.text);
  const history = (await get(server, `${url}/history?filter=allowance`)).json;
  assert.deepEqual(history.periods.map((period) => [period.value.n, period.value.unit]), [[6, 'days'], [8, 'days'], [8, 'days'], [8, 'points']]);
  assert.deepEqual(history.periods[1].changes[0].evidence, evidence);
  assert.equal(ledger(dir).length, 5, 'four saves and the move to version 2 files when the project was first opened');
});

test('first decisions use the first handoff period, missing logs are flagged, and agent review needs a separate acceptance', async (t) => {
  const review = { reply: 'Keep the limit for now.', changes: [], refused: [], notes: [] };
  const { server, p, dir, f } = await world(t, { script: { setup: review }, ready: true });
  const url = `/api/projects/${p}`;
  await get(server, url);
  const [baseline, moved] = ledger(dir);
  baseline.at = at(-105);
  assert.equal(moved.via, 'migrate', 'the project was moved to version 2 files when it was first opened');
  fs.writeFileSync(file(dir, 'settings-log.jsonl'), JSON.stringify(baseline) + '\n' + JSON.stringify(moved) + '\n');
  const writeFeature = (id, logs) => {
    write(dir, {
      [`.playout/features/${id}/record.json`]: { id, title: id, stage: {}, created: at(-100), updated: at(-5), brief: { size: 'feature' } },
      [`.playout/features/${id}/log.jsonl`]: logs.map((entry) => JSON.stringify(entry)).join('\n') + '\n',
    });
  };
  const handoff = (released) => ({ at: at(-30), op: 'hand-off', by: 'Mira', seat: 'product', args: { version: 'abc', size: 8, unit: 'days', spill: 0, released } });
  const accepted = { ...engineer, at: at(-20), op: 'accept', args: { version: 'abc' } };
  const grant = { ...engineer, at: at(-15), op: 'exception', args: { why: 'Review scheduled.' } };
  writeFeature('first', [handoff(false), accepted, grant]);
  writeFeature('second', [handoff(false), accepted]);
  writeFeature('third', [handoff(false), accepted, grant]);
  writeFeature('returned', [handoff(false), { ...accepted, op: 'return-for-revision', args: { version: 'abc', why: 'Needs revision.' } }, { ...handoff(false), at: at(-10) }, { ...accepted, at: at(-9) }]);
  writeFeature('pending', [handoff(false)]);
  writeFeature('automatic', [handoff(true), accepted]);
  const history = (await get(server, `${url}/history`)).json;
  const period = history.periods[0];
  assert.equal(period.reviews.filter((entry) => entry.accepted).length, 3);
  assert.equal(period.reviews.length, 4);
  assert.equal(period.grants.length, 2);
  assert.ok(period.reviews.some((entry) => entry.id === 'returned' && entry.why === 'Needs revision.'));
  assert.equal(history.review.evidence.groups[0].reviewed, 4);
  const original = (await get(server, url)).json;
  const first = await post(server, `${url}/setup`, { review: true });
  assert.equal(first.status, 200, first.text);
  const job = await finished(server, first.json.job.id);
  assert.equal(job.state, 'done', job.error);
  assert.equal((await post(server, `${url}/setup`, { review: true })).json.job.id, job.id);
  assert.equal((await get(server, url)).json.settings.allowance.n, original.settings.allowance.n);
  assert.equal(ledger(dir).length, 2);
  const kept = await put(server, `${url}/files/playout.json`, withBasis(original.settings, 'Reviewed the sample and kept the current limit.'), { body: { reviewJob: job.id, base: job.result.base } });
  assert.equal(kept.status, 200, kept.text);
  assert.equal(kept.json.receipt.via, 'review');
  assert.equal(kept.json.receipt.changes[0].evidence.groups[0].reviewed, 4);
  assert.equal((await get(server, `${url}/history`)).json.review, undefined);
  fs.renameSync(file(dir, 'features/first/log.jsonl'), file(dir, 'features/first/log.archive.jsonl'));
  assert.equal((await get(server, `${url}/history`)).json.periods[0].reviews.length, 4);
  for (const id of ['first', 'second', 'third', 'returned']) fs.unlinkSync(file(dir, `features/${id}/${id === 'first' ? 'log.archive.jsonl' : 'log.jsonl'}`));
  const missing = (await get(server, `${url}/history`)).json;
  assert.equal(missing.incomplete, true);
  assert.equal(missing.periods[0].reviews.length, 0);
  const record = readRecord(dir, f);
  record.handoff = { version: 'abc', at: at(-2), limit: { n: 10, unit: 'days' } };
  saveRecord(dir, record);
  assert.equal(totals(readRecord(dir, f), { allowance: { n: 22 }, unit: 'points' }).unit, 'days');
  const result = returnForRevision(record, 'abc', 'Make an error state.', { ...engineer, at: at(0) });
  assert.equal(result.record.handoff, null);
  assert.equal(result.log.op, 'return-for-revision');
});

test('history masks paths for visitors and redacts private changes before they reach disk', async (t) => {
  const { server, p, dir } = await world(t, { share: true });
  const url = `/api/projects/${p}`;
  const visitor = await join(server);
  const start = (await get(server, url)).json;
  const placeholder = 'synthetic-private-value';
  // A credential never goes into playout.json through Playout: the save is refused and nothing is written.
  const before = fs.readFileSync(file(dir, 'playout.json'), 'utf8');
  const refused = await put(server, `${url}/files/playout.json`, { ...start.settings, custom: { api_key: placeholder }, repo: dir });
  assert.equal(refused.status, 400, refused.text);
  assert.equal(refused.json.error, 'Nothing was saved: "custom.api_key" looks like a credential, and playout.json is shared through the repository.');
  assert.equal(fs.readFileSync(file(dir, 'playout.json'), 'utf8'), before);
  // Put there by hand, it is seen as an outside change, and its value never reaches the history.
  fs.writeFileSync(file(dir, 'playout.json'), JSON.stringify({ ...JSON.parse(before), custom: { api_key: placeholder } }, null, 2));
  const added = await get(server, `${url}/history`);
  assert.equal(added.status, 200, added.text);
  const text = fs.readFileSync(file(dir, 'settings-log.jsonl'), 'utf8');
  assert.equal(text.includes(placeholder), false);
  assert.ok(added.json.events.some((event) => event.changes.some((change) => change.private)));
  const guest = await call(server, 'GET', `${url}/history`, { cookie: visitor, remote: VISITOR_ADDRESS });
  assert.equal(guest.status, 200, guest.text);
  assert.equal(guest.text.includes(JSON.stringify(dir).slice(1, -1)), false);
  assert.equal(guest.text.includes(placeholder), false);
  assert.equal(readProject(dir).settings.custom.api_key, placeholder);
});

test('history pages stay anchored when a newer save arrives and allowance periods stay complete', async (t) => {
  const server = await serve(t);
  const dir = tempDir(t);
  addProject(dir, { name: 'Many saves' });
  const url = `/api/projects/${projectId(dir)}`;
  const ending = (await get(server, `${url}/history`)).json.events[0];
  for (let i = 0; i < 32; i++) {
    const state = prepareSettingsWrite(dir);
    commitSettings(dir, state, new Map([['PROJECT.md', `Product notes ${i}\n`]]), { who: { ...engineer, at: at(0) }, via: 'file' });
  }
  const first = (await get(server, `${url}/history`)).json;
  assert.equal(first.events.length, 30);
  assert.equal(first.periods.length, 1);
  fs.writeFileSync(file(dir, 'PROJECT.md'), 'Another external edit.\n');
  const next = (await get(server, `${url}/history?before=${first.next}&entry=${ending.id}`)).json;
  assert.equal(next.events.length, 3);
  assert.equal(next.next, null);
  assert.equal(next.events.at(-1).id, ending.id);
  assert.equal(next.receipt.id, ending.id);
  assert.ok(!next.events.some((event) => first.events.some((old) => old.id === event.id)));
  assert.deepEqual(next.periods, first.periods);
});

test('twenty completions can bring forward the next review without supplying a first-review denominator', async (t) => {
  const server = await serve(t);
  const dir = tempDir(t);
  addProject(dir, { name: 'Busy team' });
  const url = `/api/projects/${projectId(dir)}`;
  const [baseline] = ledger(dir);
  baseline.at = at(-10);
  fs.writeFileSync(file(dir, 'settings-log.jsonl'), JSON.stringify(baseline) + '\n');
  for (let i = 0; i < 20; i++) {
    const id = `feature-${i}`;
    write(dir, {
      [`.playout/features/${id}/log.jsonl`]: JSON.stringify({ at: at(-2), op: 'hand-off', args: { version: 'abc', released: true } }) + '\n',
    });
  }
  const result = (await get(server, `${url}/history`)).json;
  assert.equal(result.review.window, baseline.id);
  assert.equal(result.review.evidence.proposed, defaultSettings().allowance.n);
  assert.equal(result.periods[0].reviews.length, 0);
});

test('mock clock advances cleanly across the 90-day review window, explains sparse data, and opening review leaves allowance unchanged', async (t) => {
  const review = { reply: 'Not enough slices yet. Keep current allowance.', changes: [], refused: [], notes: [] };
  const { server, p, dir } = await world(t, { script: { setup: review } });
  const url = `/api/projects/${p}`;
  const start = (await get(server, url)).json;
  const [baseline] = ledger(dir);
  const t0 = Date.parse(baseline.at);

  // At +45 days with 1 completion: review is not due yet.
  const oneDone = new Date(t0 + 10 * 86_400_000).toISOString();
  write(dir, {
    '.playout/features/solo/record.json': { id: 'solo', title: 'Solo slice', stage: {}, created: oneDone, updated: oneDone, brief: { size: 'feature' } },
    '.playout/features/solo/log.jsonl': [
      { at: oneDone, op: 'hand-off', by: 'Mira', seat: 'product', args: { version: 'v1', size: 4, unit: 'days', spill: 0, released: false } },
      { at: new Date(t0 + 12 * 86_400_000).toISOString(), op: 'accept', by: 'Lane', seat: 'engineering', args: { version: 'v1' } },
    ].map((e) => JSON.stringify(e)).join('\n') + '\n',
  });
  const mid = readSettingsHistory(dir, { now: t0 + 45 * 86_400_000 });
  assert.equal(mid.review, undefined);
  assert.equal(mid.reviewStatus.due, false);
  assert.equal(mid.reviewStatus.completionsSince, 1);
  assert.match(mid.evidence.why, /too few comparable slices/i);

  // At +91 days: review becomes due with one review window and sparse-data explanation.
  const due = readSettingsHistory(dir, { now: t0 + 91 * 86_400_000 });
  assert.equal(due.review.window, baseline.id);
  assert.equal(due.reviewStatus.due, true);
  assert.equal(due.review.evidence.proposed, start.settings.allowance.n);
  assert.match(due.review.evidence.why, /too few comparable slices/i);

  // Backdate baseline on disk so HTTP /setup { review: true } opens the review without changing the saved allowance.
  baseline.at = at(-95);
  fs.writeFileSync(file(dir, 'settings-log.jsonl'), JSON.stringify(baseline) + '\n');
  const opened = await post(server, `${url}/setup`, { review: true });
  assert.equal(opened.status, 200, opened.text);
  const job = await finished(server, opened.json.job.id);
  assert.equal(job.state, 'done', job.error);
  assert.equal((await get(server, url)).json.settings.allowance.n, start.settings.allowance.n);
});
