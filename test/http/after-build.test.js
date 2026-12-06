import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import * as R from '../../src/core/record.js';
import { handoffHttpPackage } from '../../src/server/handoff.js';
import { readRecord, saveRecord } from '../../src/server/store.js';
import { takeUpdates, updatesDir, updatesHttpPackage } from '../../src/server/updates.js';
import { builtOutside, call, finished, world } from './helpers.test.js';

const packages = [handoffHttpPackage, updatesHttpPackage];

const post = (server, url, body = {}) => call(server, 'POST', url, { body });
// The command the canned build reply says it ran.
const checks = { test: 'node tools/test.mjs' };
const files = { 'tools/test.mjs': '' };

/** The job that runs or ran after `id`: the review a build starts on its own. */
async function next(server, base, before) {
  for (let i = 0; i < 300; i++) {
    const { json } = await call(server, 'GET', base);
    const job = json.jobs?.[0];
    if (job && job.id !== before) return job;
    const record = json.record;
    if (record.verdicts) return { id: 'ended', record };
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return null;
}

test('after a build the checks and the review start on their own, and the verdicts reach the record', async (t) => {
  const { server, base, agent } = await world(t, { ready: true, over: { checks }, files });
  const build = await finished(server, (await post(server, `${base}/build`, { orders: ['history'] })).json.job.id);
  assert.equal(build.state, 'done', build.error);
  const review = await next(server, base, build.id);
  assert.ok(review, 'a review followed the build');
  if (review.id !== 'ended') {
    assert.equal(review.kind, 'review');
    assert.deepEqual(review.request, { stage: 'review', trigger: 'build' });
    await finished(server, review.id);
  }
  const { record } = (await call(server, 'GET', base)).json;
  assert.equal(record.verdicts.trigger, 'build');
  assert.ok(record.verdicts.list.length > 0);
  assert.ok(agent.calls.some((c) => c.stage === 'review'));
});

test('a project can turn the automatic review off: a build then starts nothing after it', async (t) => {
  const { server, base, agent } = await world(t, { ready: true, over: { checks, review: { after_build: false } }, files });
  const build = await finished(server, (await post(server, `${base}/build`, { orders: ['history'] })).json.job.id);
  assert.equal(build.state, 'done', build.error);
  await new Promise((resolve) => setTimeout(resolve, 200));
  const { json } = await call(server, 'GET', base);
  assert.deepEqual(json.jobs, []);
  assert.equal(json.record.verdicts, undefined);
  assert.ok(!agent.calls.some((c) => c.stage === 'review'));
});

// PL-135: the server refuses a review before the current slice has a build, whatever the page offered.
test('a review of a slice with nothing built is refused and runs nothing; slice 1’s build does not count for slice 2', async (t) => {
  const { server, base, agent, dir, f } = await world(t, { ready: true, over: { checks, review: { after_build: false } }, files });
  const refused = await post(server, `${base}/review`);
  assert.equal(refused.status, 409, refused.text);
  assert.equal(refused.json.error, 'Nothing is built in slice 1 yet. Build first, then review.');

  // Slice 1 was built; then the next round started, and slice 2 is planned with nothing built in it.
  const at = (min) => new Date(Date.now() - (60 - min) * 60_000).toISOString();
  const record = readRecord(dir, f);
  saveRecord(dir, {
    ...record, orders: {},
    runs: [...record.runs, { stage: 'build', at: at(10), ms: 60_000, ok: true }],
    pastSlices: [{ n: 1, version: null, signoff: null, built: [], started: { by: 'Lane', seat: 'product', at: at(20) }, archived: null }],
  });
  const again = await post(server, `${base}/review`);
  assert.equal(again.status, 409, again.text);
  assert.equal(again.json.error, 'Nothing is built in slice 2 yet. Build first, then review.');
  assert.deepEqual((await call(server, 'GET', base)).json.jobs, []);
  assert.ok(!agent.calls.some((c) => c.stage === 'review'));

  // Once slice 2 has a build of its own, the review runs.
  const built = readRecord(dir, f);
  saveRecord(dir, { ...built, runs: [...built.runs, { stage: 'build', at: at(30), ms: 60_000, ok: true }] });
  const started = await post(server, `${base}/review`);
  assert.equal(started.status, 200, started.text);
  assert.equal((await finished(server, started.json.job.id)).state, 'done');
});

test('a person can send a missed scenario back to a builder, and judge a verdict', async (t) => {
  const { server, base } = await world(t, { ready: true, over: { checks, review: { after_build: false, rounds: 0 } }, files });
  await builtOutside(server, base);
  assert.equal((await post(server, `${base}/review`, { send: 'history' })).status, 400);
  const first = await finished(server, (await post(server, `${base}/review`)).json.job.id);
  assert.equal(first.state, 'done', first.error);
  const sent = await finished(server, (await post(server, `${base}/review`, { send: ['history'] })).json.job.id);
  assert.equal(sent.state, 'done', sent.error);
  assert.deepEqual(sent.request, { stage: 'review', send: ['history'] });
  assert.deepEqual(sent.result.rounds.map((r) => r.scenarios), [['history']]);

  const op = (args) => post(server, `${base}/op`, { op: 'judgeScenario', args });
  assert.equal((await op(['history', 'accept'])).status, 409, 'accepting needs a reason');
  const judged = await op(['history', 'accept', 'Good enough for the first slice.']);
  assert.equal(judged.status, 200, judged.text);
  assert.equal(judged.json.record.verdictCalls.history.why, 'Good enough for the first slice.');

  // The slice is signed off only once it is finished: here an order is still not built.
  const signed = await post(server, `${base}/op`, { op: 'signOffSlice', args: [] });
  assert.equal(signed.status, 409, signed.text);
  assert.match(signed.json.error, /cannot be signed off yet: not every work order is built/);
});

test('a person signs off a finished slice once; an agent seat never reaches the operation', async (t) => {
  const { server, base } = await world(t, { ready: true, over: { checks, review: { after_build: false, rounds: 0 } }, files });
  const { record } = (await call(server, 'GET', base)).json;
  const built = await finished(server, (await post(server, `${base}/build`, { orders: record.stage.plan.orders.map((o) => o.id) })).json.job.id);
  assert.equal(built.state, 'done', built.error);
  const reviewed = await finished(server, (await post(server, `${base}/review`)).json.job.id);
  assert.equal(reviewed.state, 'done', reviewed.error);
  const op = (name, args) => post(server, `${base}/op`, { op: name, args });
  // The canned build leaves an order it did not reach: a person marks it done, as after building it outside.
  const after = (await call(server, 'GET', base)).json.record;
  for (const o of after.stage.plan.orders.filter((x) => after.orders[x.id]?.state !== 'done')) {
    assert.equal((await op('setOrderState', [o.id, 'done'])).status, 200);
  }
  for (const v of (await call(server, 'GET', base)).json.record.verdicts.list.filter((x) => x.v !== 'met')) {
    assert.equal((await op('judgeScenario', [v.id, 'accept', 'Fine for the first slice.'])).status, 200);
  }
  const signed = await op('signOffSlice', []);
  assert.equal(signed.status, 200, signed.text);
  assert.equal(signed.json.record.sliceSignoff.review, signed.json.record.verdicts.at);
  assert.ok(signed.json.record.sliceSignoff.by);
  const again = await op('signOffSlice', []);
  assert.equal(again.status, 409);
  assert.match(again.json.error, /already signed off/);
  // PL-024: the signed-off slice keeps a follow-up date, and the next round opens what waited in slice 2.
  const dated = await op('setFollowUp', ['2027-01-15']);
  assert.equal(dated.status, 200, dated.text);
  assert.equal(dated.json.record.sliceSignoff.followUp.date, '2027-01-15');
  const next = await op('startNextRound', []);
  assert.equal(next.status, 200, next.text);
  assert.equal(next.json.record.pastSlices[0].signoff.followUp.date, '2027-01-15');
  assert.equal(next.json.record.stage.plan, undefined);
  assert.equal((await op('startNextRound', [])).status, 409);
  // A browser session cannot take the agent seat, so an agent never signs off through /op (core/verdicts.test.js
  // covers the refusal in the record itself).
  assert.equal((await call(server, 'POST', '/api/me', { body: { name: 'Codex', seat: 'agent' } })).status, 400);
});

/** Two outside agents report their orders done, close together, as the copied text tells them to. */
function reportDone(dir, f, orders) {
  const record = readRecord(dir, f);
  fs.mkdirSync(updatesDir(dir), { recursive: true });
  orders.forEach((id, i) => fs.writeFileSync(path.join(updatesDir(dir), `2026120${i}-${id}.md`), `order: ${id}\nspec: ${R.specVersion(record)}\nstatus: done\ndid: Built it.\nby: Codex\n`));
  return takeUpdates(dir, f);
}

test('an outside agent\'s "done" starts the same checks and review, once for several close together, and no fix round', async (t) => {
  const { server, base, dir, f, agent } = await world(t, { ready: true, over: { checks }, files, deps: { packages, outsideQuietMs: 60 } });
  const orders = R.planOrders(readRecord(dir, f)).map((o) => o.id);
  const taken = reportDone(dir, f, orders.slice(0, 2));
  assert.equal(taken.taken.filter((u) => u.applied).length, 2);
  const review = await next(server, base, null);
  assert.ok(review, 'a review followed the outside "done"');
  if (review.id !== 'ended') {
    assert.deepEqual(review.request, { stage: 'review', trigger: 'outside' });
    await finished(server, review.id);
  }
  await new Promise((resolve) => setTimeout(resolve, 150));
  const { json } = await call(server, 'GET', base);
  assert.equal(json.record.verdicts.trigger, 'outside');
  assert.deepEqual(json.record.verdicts.rounds, [], 'no fix round runs on Playout\'s builder for outside work');
  assert.equal(agent.calls.filter((c) => c.stage === 'review').length, 1, 'one review for both');
  assert.ok(!agent.calls.some((c) => c.stage === 'fix'));
});

test('an outside "done" starts nothing when the project turned the automatic review off, or when it was undone', async (t) => {
  const { server, base, dir, f, agent } = await world(t, { ready: true, over: { checks, review: { after_build: false } }, files, deps: { packages, outsideQuietMs: 30 } });
  reportDone(dir, f, [R.planOrders(readRecord(dir, f))[0].id]);
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.deepEqual((await call(server, 'GET', base)).json.jobs, []);
  assert.ok(!agent.calls.some((c) => c.stage === 'review'));

  const two = await world(t, { ready: true, over: { checks }, files, deps: { packages, outsideQuietMs: 80 } });
  const id = R.planOrders(readRecord(two.dir, two.f))[0].id;
  const { taken } = reportDone(two.dir, two.f, [id]);
  const undo = await post(two.server, `${two.base}/op`, { op: 'undoUpdate', args: [Object.keys(readRecord(two.dir, two.f).updates)[0]] });
  assert.equal(undo.status, 200, undo.text);
  assert.equal(taken.length, 1);
  await new Promise((resolve) => setTimeout(resolve, 250));
  assert.deepEqual((await call(two.server, 'GET', two.base)).json.jobs, []);
  assert.ok(!two.agent.calls.some((c) => c.stage === 'review'), 'undone before the quiet spell ended: nothing to check');
});
