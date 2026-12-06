import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import * as R from '../../src/core/record.js';
import { profileFootingLine, profileRefFor } from '../../src/core/profile.js';
import * as S from '../../src/core/single-slice.js';
import { buildPrompt } from '../../src/server/prompt.js';
import {
  singleDecisionsPromptHook, singlePlanPromptHook, smallChangesHttpPackage,
} from '../../src/server/gaps.js';
import { profilePromptBlock, resolveProfileForPrompt } from '../../src/server/profile-http.js';
import * as E from '../../src/core/engineering-refs.js';
import { buildEngineeringPromptHook, researchEngineeringPromptHook } from '../../src/server/engineering-refs.js';
import { commitProfileRevision } from '../../src/server/profile-store.js';
import { registerPromptHook, unregisterPromptHook } from '../../src/server/prompt.js';
import { runPipeline, stagesBetween } from '../../src/server/pipeline.js';
import { openContext } from '../../src/server/stage.js';
import { readProject, readRecord, saveRecord } from '../../src/server/store.js';
import { VISITOR_ADDRESS, call, fakeAgent, fakeSheets, join, layout as layoutOut, outputs, world } from './helpers.test.js';

const remote = VISITOR_ADDRESS;
const post = (server, url, body, opts = {}) => call(server, 'POST', url, { body, ...opts });

const over = undefined;

/** One decision (a rule, no screen) and one scenario order: what a one-scenario fix writes. */
const singleScript = {
  decisions: { decisions: [outputs.decisions.decisions.find((d) => d.id === 'missed')], settled: [], notes: [] },
  layout: { ...layoutOut, parts: layoutOut.parts.filter((x) => x.id.startsWith('history')), screens: layoutOut.screens.filter((x) => x.id === 'history').map((x) => ({ ...x, scenarios: ['missed'] })) },
  plan: { orders: [{ ...outputs.plan.orders.find((o) => o.scenario === 'missed'), waits: [], screens: ['history'], parts: ['history-list', 'history-row'] }], notes: [] },
};

async function runSingle(dir, id, script = singleScript) {
  const agent = fakeAgent(script);
  const result = await runPipeline(openContext(dir, id, { deps: { runAgent: agent.runAgent, sheets: fakeSheets() } }), { auto: true });
  assert.ok(result.ok, result.stopped?.why);
  return readRecord(dir, id);
}

/** Marks the parent as released without going through its own (unrelated) ready check. */
function release(dir, id) {
  const record = readRecord(dir, id);
  record.handoff = { by: 'Lane', at: '2026-12-03T12:00:00Z', version: R.specVersion(record), accepted: null, released: true };
  saveRecord(dir, record);
  return record;
}

const featureCount = (dir) => fs.readdirSync(path.join(dir, '.playout', 'features')).length;

test('a fix and a one-scenario improvement bypass Scope by URL steps and CLI, keep every other gate, and hand off one order', async (t) => {
  S.registerSingleSliceCore();
  t.after(() => S.unregisterSingleSliceCore());
  const { server, p, dir } = await world(t, { over, deps: { packages: [smallChangesHttpPackage] } });

  for (const [size, mode] of [['fix', undefined], ['improvement', 'single']]) {
    const created = await post(server, `/api/projects/${p}/features`, { brief: `A ${size}: a missed day resets the streak.`, size, mode: S.modeFor(size, mode) });
    assert.equal(created.status, 200, created.text);
    const id = created.json.record.id;
    assert.equal(R.briefMode(created.json.record), 'single');
    const settingsNow = JSON.parse(fs.readFileSync(path.join(dir, '.playout', 'playout.json'), 'utf8'));
    // The frame, deep links and the CLI all read effectiveSteps / stagesBetween: no Scope step anywhere.
    assert.ok(!R.effectiveSteps(created.json.record, settingsNow).includes('scope'));
    assert.ok(!stagesBetween(settingsNow, undefined, undefined, created.json.record).includes('scope'));

    const record = await runSingle(dir, id);
    assert.equal(S.singleShape(record).ok, true, S.singleShape(record).problems.join('; '));
    const fUrl = `/api/projects/${p}/features/${id}`;
    const detail = await call(server, 'GET', fUrl);
    assert.equal(detail.status, 200);

    // Over the allowance the ready check still fails: the one-scenario route skips Scope, not the allowance.
    const tight = { ...settingsNow, allowance: { ...settingsNow.allowance, n: 0.5 } };
    const allowance = R.readyCheck(record, tight).find((l) => l.id === 'allowance');
    assert.equal(allowance.pass, false);
    assert.ok(R.readyCheck(record, settingsNow).some((l) => l.id === 'single-slice' && l.pass));

    // Hand-off gives one work order, and a second hand-off does not make another.
    const handed = await post(server, `${fUrl}/op`, { op: 'handOff', args: [] });
    assert.equal(handed.status, 200, handed.text);
    assert.equal(handed.json.record.stage.plan.orders.length, 1);
    const again = await post(server, `${fUrl}/op`, { op: 'handOff', args: [] });
    assert.equal(again.status, 409);
  }
});

test('a second convention scenario, an extra branch or an enabling order cannot be written or handed off', async (t) => {
  S.registerSingleSliceCore();
  t.after(() => S.unregisterSingleSliceCore());
  const { server, p, dir } = await world(t, { over, deps: { packages: [smallChangesHttpPackage] } });
  const created = await post(server, `/api/projects/${p}/features`, { brief: 'A fix.', size: 'fix', mode: 'single' });
  const id = created.json.record.id;
  // An agent that writes an enabling order is refused by the plan check, so the run stops before a plan exists.
  const enablingPlan = { orders: [{ ...singleScript.plan.orders[0], id: 'shell', kind: 'enabling', scenario: undefined }, singleScript.plan.orders[0]], notes: [] };
  const bad = fakeAgent({ ...singleScript, plan: enablingPlan, });
  const ctx = openContext(dir, id, { deps: { runAgent: bad.runAgent, sheets: fakeSheets() } });
  const result = await runPipeline(ctx, { auto: true });
  assert.equal(result.ok, false);
  assert.equal(result.stopped.stage, 'plan');
  assert.equal(readRecord(dir, id).stage.plan, undefined);

  // A second decision is refused at the decisions stage.
  const created2 = await post(server, `/api/projects/${p}/features`, { brief: 'Another fix.', size: 'fix', mode: 'single' });
  const two = fakeAgent({ ...singleScript, decisions: { decisions: outputs.decisions.decisions.slice(0, 2), settled: [], notes: [] } });
  const r2 = await runPipeline(openContext(dir, created2.json.record.id, { deps: { runAgent: two.runAgent, sheets: fakeSheets() } }), { auto: true });
  assert.equal(r2.ok, false);
  assert.equal(r2.stopped.stage, 'decisions');

  // A convention scenario added by hand after the fact fails the ready check, so hand-off is refused.
  const record = await runSingle(dir, (await post(server, `/api/projects/${p}/features`, { brief: 'Third fix.', size: 'fix', mode: 'single' })).json.record.id);
  record.stage.decisions.settled.push({ id: 'undo', text: 'A check-in can be undone.', source: 'convention', footing: 'assumed', given: 'a habit is checked in', when: 'the user taps it again', then: 'it is not checked in', cost: { n: 1, lo: 1, hi: 1, basis: 'one tap' }, screen: 'today' });
  saveRecord(dir, record);
  const refused = await post(server, `/api/projects/${p}/features/${record.id}/op`, { op: 'handOff', args: [] });
  assert.equal(refused.status, 409);
  assert.match(refused.json.error, /Exactly one scenario/);

  // Use full feature path is explicit and keeps the choices.
  const converted = await post(server, `/api/projects/${p}/features/${record.id}/op`, { op: 'useFullPath', args: ['A second scenario turned up'] });
  assert.equal(converted.status, 200, converted.text);
  assert.equal(converted.json.record.brief.mode, 'standard');
  assert.equal(converted.json.record.brief.converted.from, 'single');
  assert.deepEqual(converted.json.record.choices, record.choices);
  const log = fs.readFileSync(path.join(dir, '.playout', 'features', record.id, 'log.jsonl'), 'utf8');
  assert.match(log, /"op":"full-path"/);
});

test('a gap opens one child, twice reported; the parent release is untouched and unrelated orders carry on', async (t) => {
  S.registerSingleSliceCore();
  t.after(() => S.unregisterSingleSliceCore());
  const { server, p, dir, f, base: parentUrl } = await world(t, { ready: true, share: true, over, deps: { packages: [smallChangesHttpPackage] } });
  release(dir, f);
  const parentFile = path.join(dir, '.playout', 'features', f, 'record.json');
  const parentBefore = fs.readFileSync(parentFile, 'utf8');
  const fingerprintBefore = (await call(server, 'GET', parentUrl)).json.fingerprint;
  const before = featureCount(dir);

  // A visitor may comment on the order (a bounded proposal) but cannot open a decision, and starts no run.
  const visitor = await join(server, { name: 'Pat', seat: 'product' });
  const denied = await post(server, `${parentUrl}/gaps`, { cause: 'uncovered', order: 'history', state: 'Access revoked' }, { remote, cookie: visitor });
  assert.equal(denied.status, 403);
  const proposal = await post(server, `${parentUrl}/op`, { op: 'comment', args: [{ on: { kind: 'order', ref: 'history' }, kind: 'requirement', text: 'No scenario covers revoked access.' }] }, { remote, cookie: visitor });
  assert.equal(proposal.status, 200, proposal.text);
  assert.equal(featureCount(dir), before);
  const jobs = await call(server, 'GET', '/api/jobs');
  assert.ok(jobs.status !== 200 || !(jobs.json?.jobs ?? []).some((j) => j.state === 'running'));
  const afterComment = fs.readFileSync(parentFile, 'utf8');

  // Bug and wrong-choice routes open nothing.
  for (const cause of ['differs', 'choice']) {
    const no = await post(server, `${parentUrl}/gaps`, { cause, order: 'history', state: 'Access revoked' });
    assert.equal(no.status, 400);
  }
  assert.equal(featureCount(dir), before);

  // Two submissions of the same gap (spacing and case differ) give one child.
  const first = await post(server, `${parentUrl}/gaps`, { cause: 'uncovered', order: 'history', state: 'Access revoked while the summary is open' });
  assert.equal(first.status, 200, first.text);
  const second = await post(server, `${parentUrl}/gaps`, { cause: 'uncovered', order: 'history', state: '  access revoked while the summary is OPEN' });
  assert.equal(second.status, 200, second.text);
  assert.equal(second.json.replayed, true);
  assert.equal(second.json.record.id, first.json.record.id);
  assert.equal(featureCount(dir), before + 1);
  const child = first.json.record;
  assert.equal(R.briefMode(child), 'single');
  assert.equal(child.brief.size, 'fix');
  assert.deepEqual(R.briefOrigin(child), { feature: f, version: JSON.parse(parentBefore).handoff.version, order: 'history' });
  // The gap ships where its parent ships: the fixture's platforms fact keeps the iPhone only.
  assert.deepEqual(child.targets, ['iphone']);

  // The parent release is unchanged: same record bytes (beyond the visitor's comment), same spec version.
  assert.equal(fs.readFileSync(parentFile, 'utf8'), afterComment);
  const parentNow = readRecord(dir, f);
  assert.equal(R.specVersion(parentNow), JSON.parse(parentBefore).handoff.version);
  assert.notEqual(fingerprintBefore, undefined);

  // Linked both ways: the parent lists the child, the child names the parent.
  const listed = await call(server, 'GET', `${parentUrl}/gaps`);
  assert.equal(listed.status, 200);
  assert.deepEqual(listed.json.children.map((c) => [c.id, c.order]), [[child.id, 'history']]);
  const childGaps = await call(server, 'GET', `/api/projects/${p}/features/${child.id}/gaps`);
  assert.equal(childGaps.json.origin.feature, f);
  // A visitor can read the links.
  assert.equal((await call(server, 'GET', `${parentUrl}/gaps`, { remote, cookie: visitor })).status, 200);

  // The child is priced with alternatives, chosen, planned as one order and handed off once.
  const done = await runSingle(dir, child.id);
  const summary = S.singleSummary(done, JSON.parse(fs.readFileSync(path.join(dir, '.playout', 'playout.json'), 'utf8')));
  assert.equal(summary.options.length, 2);
  assert.ok(summary.options.every((o) => o.price.n > 0 && /days?/.test(o.price.label)));
  const handed = await post(server, `/api/projects/${p}/features/${child.id}/op`, { op: 'handOff', args: [] });
  assert.equal(handed.status, 200, handed.text);
  const accepted = await post(server, `/api/projects/${p}/features/${child.id}/op`, { op: 'accept', args: [] });
  assert.equal(accepted.status, 200, accepted.text);
  assert.equal(accepted.json.record.stage.plan.orders.length, 1);
  const relisted = await call(server, 'GET', `${parentUrl}/gaps`);
  assert.equal(relisted.json.children[0].released, true);
  assert.equal(relisted.json.children[0].workOrders, 1);

  // A gap that blocks holds only its own order; an unrelated order can still be finished.
  const blindHold = await post(server, `${parentUrl}/gaps`, { cause: 'uncovered', order: 'streak', state: 'Streak shown while offline', blocks: true }, { noBase: true });
  assert.equal(blindHold.status, 400, 'holding an order names the parent record it was based on');
  assert.equal(blindHold.json.reason, 'no-base');
  const blocking = await post(server, `${parentUrl}/gaps`, { cause: 'uncovered', order: 'streak', state: 'Streak shown while offline', blocks: true });
  assert.equal(blocking.status, 200, blocking.text);
  assert.equal(blocking.json.parent.held, true);
  const parentHeld = readRecord(dir, f);
  assert.equal(parentHeld.orders.streak.state, 'held');
  assert.notEqual(parentHeld.orders.form?.state, 'held');
  assert.equal(R.specVersion(parentHeld), JSON.parse(parentBefore).handoff.version);
  const formDone = await post(server, `${parentUrl}/op`, { op: 'setOrderState', args: ['form', 'done'] });
  assert.equal(formDone.status, 200, formDone.text);

  // An ordinary stop-and-ask still holds through the order's own thread and opens no feature.
  const count = featureCount(dir);
  const asked = await post(server, `${parentUrl}/op`, { op: 'setOrderState', args: ['history', 'question', 'Should revoked access hide the list?'] });
  assert.equal(asked.status, 200, asked.text);
  assert.equal(asked.json.record.orders.history.state, 'question');
  assert.equal(featureCount(dir), count);
});

test('a gap needs a released parent and a real order', async (t) => {
  const { server, base: parentUrl } = await world(t, { ready: true, deps: { packages: [smallChangesHttpPackage] } });
  const early = await post(server, `${parentUrl}/gaps`, { cause: 'uncovered', order: 'history', state: 'x' });
  assert.equal(early.status, 409);
  const handOff = await post(server, `${parentUrl}/op`, { op: 'handOff', args: [] });
  assert.equal(handOff.status, 200, handOff.text);
  assert.equal(handOff.json.record.handoff.accepted, null);
  assert.equal((await post(server, `${parentUrl}/gaps`, { cause: 'uncovered', order: 'history', state: 'x' })).status, 409);
  assert.equal((await post(server, `${parentUrl}/gaps`, { cause: 'nope' })).status, 400);
});

test('prompt hooks tell the decisions and plan stages a record is one scenario', async (t) => {
  registerPromptHook('decisions', 'single-slice', singleDecisionsPromptHook);
  registerPromptHook('plan', 'single-slice', singlePlanPromptHook);
  t.after(() => { unregisterPromptHook('decisions', 'single-slice'); unregisterPromptHook('plan', 'single-slice'); });
  const { dir, f } = await world(t, { ready: true, over });
  const standard = openContext(dir, f);
  const single = { ...standard.record, brief: { ...standard.record.brief, size: 'fix', mode: 'single', origin: { feature: 'parent', version: 'abc', order: 'history' } } };
  const decisions = await buildPrompt('decisions', { project: standard.project, record: single });
  assert.match(decisions.prompt, /## One scenario\nThis record is one scenario/);
  assert.match(decisions.prompt, /work order "history" of feature "parent"/);
  const plan = await buildPrompt('plan', { project: standard.project, record: single });
  assert.match(plan.prompt, /exactly one work order/);
  const plain = await buildPrompt('decisions', { project: standard.project, record: standard.record });
  assert.doesNotMatch(plain.prompt, /## One scenario/);
});

// PL-018: only the gap that held an order can offer to release it.
test('another gap on a held order leaves the hold alone; the blocking gap offers the release', async (t) => {
  S.registerSingleSliceCore();
  t.after(() => S.unregisterSingleSliceCore());
  const { server, dir, f, base: parentUrl } = await world(t, { ready: true, over, deps: { packages: [smallChangesHttpPackage] } });
  release(dir, f);
  const gaps = async () => (await call(server, 'GET', `${parentUrl}/gaps`)).json.children;

  const blocking = await post(server, `${parentUrl}/gaps`, { cause: 'uncovered', order: 'form', state: 'Name taken by another habit', blocks: true });
  assert.equal(blocking.status, 200, blocking.text);
  assert.equal(blocking.json.parent.held, true);
  const other = await post(server, `${parentUrl}/gaps`, { cause: 'uncovered', order: 'form', state: 'Name pasted with emoji' });
  assert.equal(other.status, 200, other.text);
  const held = readRecord(dir, f);
  assert.equal(held.orders.form.state, 'held');
  assert.deepEqual(held.orders.form.heldByGaps, [blocking.json.child.id]);

  // The unrelated gap is released first: the order stays held and its dependent still waits.
  release(dir, other.json.child.id);
  const afterOther = readRecord(dir, f);
  assert.equal(afterOther.orders.form.state, 'held');
  assert.notEqual(afterOther.orders.streak?.state, 'ready');
  const hold = S.gapRelease(afterOther, 'form', await gaps());
  assert.deepEqual(hold.holders.map((c) => c.id), [blocking.json.child.id]);
  assert.equal(hold.offered, false, 'no release is offered while the blocking gap is open');

  // The blocking gap is released: the owner can release the order, and the other orders keep their state.
  release(dir, blocking.json.child.id);
  const settled = readRecord(dir, f);
  assert.equal(S.gapRelease(settled, 'form', await gaps()).offered, true);
  const historyBefore = settled.orders.history?.state;
  const freed = await post(server, `${parentUrl}/op`, { op: 'setOrderState', args: ['form', 'ready'] });
  assert.equal(freed.status, 200, freed.text);
  assert.equal(freed.json.record.orders.form.state, 'ready');
  assert.equal(freed.json.record.orders.form.heldByGaps, undefined);
  assert.equal(freed.json.record.orders.history?.state, historyBefore);
  assert.equal(freed.json.record.orders.streak?.state, 'waiting');
});

// PL-019: the gap child works from the parent release's pinned profile, not the project's live one.
test('a gap child keeps the parent release pinned profile evidence after the project profile changes', async (t) => {
  S.registerSingleSliceCore();
  registerPromptHook('decisions', 'profile', profilePromptBlock);
  t.after(() => { S.unregisterSingleSliceCore(); unregisterPromptHook('decisions', 'profile'); });
  const { server, p, dir, f, base: parentUrl } = await world(t, { ready: true, over, deps: { packages: [smallChangesHttpPackage] } });
  const who = { by: 'Morgan', seat: 'engineering' };
  const profile = (value, evidence) => ({
    route: 'manual', author: 'Morgan', reason: 'Stated', parentDigest: null,
    stack: [{ id: 'charts', key: 'Charts', value, category: 'other', evidence }],
  });
  const pinned = commitProfileRevision(dir, profile('Swift Charts', { kind: 'read', file: 'Sources/Charts.swift', commit: 'abc1234def', date: '2026-12-01' }), { baseDigest: null, who, reason: 'First scan' }).profile;
  const parent = readRecord(dir, f);
  parent.profileRef = profileRefFor(pinned);
  saveRecord(dir, parent);
  release(dir, f);

  const opened = await post(server, `${parentUrl}/gaps`, { cause: 'uncovered', order: 'history', state: 'Chart shown with no history' });
  assert.equal(opened.status, 200, opened.text);
  const childId = opened.json.record.id;
  // Project context changes after the gap is opened.
  const later = commitProfileRevision(dir, profile('DGCharts', { kind: 'stated', by: 'Morgan', date: '2026-12-04' }), { baseDigest: pinned.digest, who, reason: 'Switched library' }).profile;
  assert.notEqual(later.digest, pinned.digest);

  assert.equal(R.profileReference(readRecord(dir, childId), readProject(dir).settings)?.digest, pinned.digest);
  const child = await runSingle(dir, childId, { ...singleScript, layout: { ...singleScript.layout, footing_line: profileFootingLine(pinned) } });
  assert.equal(child.profileRef?.digest, pinned.digest, 'running the stages keeps the pinned revision');
  // Decisions read the pinned evidence with its source.
  const decisions = await buildPrompt('decisions', { project: openContext(dir, childId).project, record: child });
  assert.match(decisions.prompt, /Swift Charts/);
  assert.match(decisions.prompt, /Read · Sources\/Charts\.swift · abc1234/);
  assert.doesNotMatch(decisions.prompt, /DGCharts/);

  // The work order is released against the same pinned revision.
  const handed = await post(server, `/api/projects/${p}/features/${childId}/op`, { op: 'handOff', args: [] });
  assert.equal(handed.status, 200, handed.text);
  assert.equal(R.handoffSnapshot(handed.json.record).profile?.digest, pinned.digest);
});

// PL-073: an order keeps every gap that holds it, and a hand hold takes in a gap opened with Hold.
test('an order held by two gaps offers its release only once both are released', async (t) => {
  S.registerSingleSliceCore();
  t.after(() => S.unregisterSingleSliceCore());
  const { server, dir, f, base: parentUrl } = await world(t, { ready: true, over, deps: { packages: [smallChangesHttpPackage] } });
  release(dir, f);
  const gaps = async () => (await call(server, 'GET', `${parentUrl}/gaps`)).json.children;

  const first = await post(server, `${parentUrl}/gaps`, { cause: 'uncovered', order: 'form', state: 'Name taken by another habit', blocks: true });
  assert.equal(first.status, 200, first.text);
  const second = await post(server, `${parentUrl}/gaps`, { cause: 'uncovered', order: 'form', state: 'Name pasted with emoji', blocks: true });
  assert.equal(second.status, 200, second.text);
  assert.equal(second.json.parent.held, true);
  const held = readRecord(dir, f);
  assert.equal(held.orders.form.state, 'held');
  assert.deepEqual(held.orders.form.heldByGaps, [first.json.child.id, second.json.child.id]);

  release(dir, first.json.child.id);
  const afterFirst = S.gapRelease(readRecord(dir, f), 'form', await gaps());
  assert.deepEqual(afterFirst.holders.map((c) => c.id), [first.json.child.id, second.json.child.id]);
  assert.equal(afterFirst.offered, false, 'no release while the second gap is open');
  assert.equal(readRecord(dir, f).orders.form.state, 'held');

  release(dir, second.json.child.id);
  assert.equal(S.gapRelease(readRecord(dir, f), 'form', await gaps()).offered, true);
});

test('a gap opened with Hold on an order held by hand is tied to the hold', async (t) => {
  S.registerSingleSliceCore();
  t.after(() => S.unregisterSingleSliceCore());
  const { server, dir, f, base: parentUrl } = await world(t, { ready: true, over, deps: { packages: [smallChangesHttpPackage] } });
  release(dir, f);
  const gaps = async () => (await call(server, 'GET', `${parentUrl}/gaps`)).json.children;

  const byHand = await post(server, `${parentUrl}/op`, { op: 'setOrderState', args: ['form', 'held'] });
  assert.equal(byHand.status, 200, byHand.text);
  const holder = byHand.json.record.orders.form.by;
  assert.ok(holder);
  assert.equal(S.gapRelease(byHand.json.record, 'form', []).offered, false, 'a hand hold alone offers no gap release');

  const gap = await post(server, `${parentUrl}/gaps`, { cause: 'uncovered', order: 'form', state: 'Name taken by another habit', blocks: true });
  assert.equal(gap.status, 200, gap.text);
  const held = readRecord(dir, f);
  assert.equal(held.orders.form.state, 'held');
  assert.equal(held.orders.form.by, holder, 'the hand hold keeps who held it');
  assert.deepEqual(held.orders.form.heldByGaps, [gap.json.child.id]);
  assert.equal(S.gapRelease(held, 'form', await gaps()).offered, false);

  release(dir, gap.json.child.id);
  assert.equal(S.gapRelease(readRecord(dir, f), 'form', await gaps()).offered, true);
});

test('a record from before PL-073 keeps its single holding gap', async (t) => {
  S.registerSingleSliceCore();
  t.after(() => S.unregisterSingleSliceCore());
  const { server, dir, f, base: parentUrl } = await world(t, { ready: true, over, deps: { packages: [smallChangesHttpPackage] } });
  release(dir, f);
  const gaps = async () => (await call(server, 'GET', `${parentUrl}/gaps`)).json.children;

  // Write the hold the way PL-018 stored it: one gap id in `heldByGap`.
  const old = await post(server, `${parentUrl}/gaps`, { cause: 'uncovered', order: 'form', state: 'Name taken by another habit', blocks: true });
  assert.equal(old.status, 200, old.text);
  const record = readRecord(dir, f);
  record.orders.form = { state: 'held', by: record.orders.form.by, heldByGap: old.json.child.id };
  saveRecord(dir, record);
  const legacy = S.gapRelease(readRecord(dir, f), 'form', await gaps());
  assert.deepEqual(legacy.holders.map((c) => c.id), [old.json.child.id]);
  assert.equal(legacy.offered, false);

  // A second holding gap joins the old one; both must be released.
  const next = await post(server, `${parentUrl}/gaps`, { cause: 'uncovered', order: 'form', state: 'Name pasted with emoji', blocks: true });
  assert.equal(next.status, 200, next.text);
  const joined = readRecord(dir, f).orders.form;
  assert.deepEqual(joined.heldByGaps, [old.json.child.id, next.json.child.id]);
  assert.equal(joined.heldByGap, undefined);

  release(dir, old.json.child.id);
  assert.equal(S.gapRelease(readRecord(dir, f), 'form', await gaps()).offered, false);
  release(dir, next.json.child.id);
  assert.equal(S.gapRelease(readRecord(dir, f), 'form', await gaps()).offered, true);
});

// PL-076: the gap child works from the parent's engineering context, and a lost pinned revision stops it.
test('a gap child keeps the parent engineering references and records, and stops when its pinned revision is gone', async (t) => {
  S.registerSingleSliceCore();
  registerPromptHook('research', 'engineering-refs', researchEngineeringPromptHook);
  registerPromptHook('build', 'engineering-refs', buildEngineeringPromptHook);
  t.after(() => {
    S.unregisterSingleSliceCore();
    unregisterPromptHook('research', 'engineering-refs');
    unregisterPromptHook('build', 'engineering-refs');
  });
  const { server, dir, f, base: parentUrl } = await world(t, { ready: true, over, deps: { packages: [smallChangesHttpPackage] } });
  const settingsFile = path.join(dir, '.playout', 'playout.json');
  const setRecords = (records) => {
    const settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
    settings.engineeringRecords = records;
    fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2));
  };
  setRecords([{ id: 'adr-1', title: 'Local storage', status: 'accepted', link: 'docs/adr/0001-local.md', constraint: 'Store locally.' }]);
  const pinned = commitProfileRevision(dir, {
    route: 'manual', author: 'Morgan', reason: 'Stated', parentDigest: null,
    stack: [{ id: 'charts', key: 'Charts', value: 'Swift Charts', category: 'other', evidence: { kind: 'stated', by: 'Morgan', date: '2026-12-01' } }],
  }, { baseDigest: null, who: { by: 'Morgan', seat: 'engineering' }, reason: 'First scan' }).profile;
  // The parent release has an engineering reference on the history order's scenario.
  let parent = readRecord(dir, f);
  const order = R.planOrders(parent).find((o) => o.id === 'history');
  parent = E.flagEngineeringQuestion(parent, {
    title: 'History paging', question: 'Page the history list?', decisions: [order.scenario], owner: 'Morgan', link: 'docs/adr/0007-history-paging.md',
  }, { by: 'Lane', seat: 'product', at: '2026-12-02T10:00:00Z' }).record;
  parent.profileRef = profileRefFor(pinned);
  saveRecord(dir, parent);
  release(dir, f);

  const opened = await post(server, `${parentUrl}/gaps`, { cause: 'uncovered', order: 'history', state: 'Chart shown with no history' });
  assert.equal(opened.status, 200, opened.text);
  const childId = opened.json.record.id;
  // The project's engineering settings change after the gap is opened.
  setRecords([{ id: 'adr-2', title: 'Cloud sync', status: 'accepted', link: 'docs/adr/0002-cloud.md', constraint: 'Sync to the cloud.' }]);

  const script = { ...singleScript, layout: { ...singleScript.layout, footing_line: profileFootingLine(pinned) } };
  const child = await runSingle(dir, childId, script);
  const { project } = openContext(dir, childId);
  const research = await buildPrompt('research', { project, record: child });
  assert.match(research.prompt, /0001-local\.md/);
  assert.doesNotMatch(research.prompt, /0002-cloud\.md/);
  const build = await buildPrompt('build', { project, record: child, extra: { orders: R.planOrders(child).map((o) => o.id) } });
  assert.match(build.prompt, /0007-history-paging\.md/, 'the parent reference for the order is carried over');
  assert.match(build.prompt, new RegExp(`${f}:eng-1`), 'the parent reference is cited by its parent-prefixed id');
  assert.match(build.prompt, /0001-local\.md|Page the history list/);
  assert.doesNotMatch(build.prompt, /0002-cloud\.md/);
  // A feature that is not a gap still reads the live settings, as before.
  const live = await buildPrompt('research', { project, record: readRecord(dir, f) });
  assert.match(live.prompt, /0002-cloud\.md/);

  // The pinned revision can no longer be read: the stage stops and names it, and nothing re-pins.
  commitProfileRevision(dir, {
    route: 'manual', author: 'Morgan', reason: 'Stated', parentDigest: null,
    stack: [{ id: 'charts', key: 'Charts', value: 'DGCharts', category: 'other', evidence: { kind: 'stated', by: 'Morgan', date: '2026-12-04' } }],
  }, { baseDigest: pinned.digest, who: { by: 'Morgan', seat: 'engineering' }, reason: 'Switched library' });
  fs.rmSync(path.join(dir, '.playout', 'profile', 'revisions', pinned.digest), { recursive: true, force: true });
  const agent = fakeAgent(script);
  const stopped = await runPipeline(openContext(dir, childId, { deps: { runAgent: agent.runAgent, sheets: fakeSheets() } }), { from: 'decisions', to: 'decisions' });
  assert.equal(stopped.ok, false);
  assert.ok(stopped.stopped.why.includes(pinned.digest), stopped.stopped.why);
  assert.equal(readRecord(dir, childId).profileRef?.digest, pinned.digest);
  // A feature that is not a gap still falls back to the current profile, as before.
  const plain = { ...readRecord(dir, f), handoff: null, profileRef: { digest: pinned.digest } };
  assert.match(JSON.stringify(resolveProfileForPrompt(readProject(dir), plain)), /DGCharts/);
});

// PL-123: every missing or unreadable pinned revision stops the stage and names it, handed off or not.
test('a gap child whose handed-off revision is missing or corrupted stops naming that revision', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'playout-pl123-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const pinned = commitProfileRevision(dir, {
    route: 'manual', author: 'Morgan', reason: 'Stated', parentDigest: null,
    stack: [{ id: 'charts', key: 'Charts', value: 'Swift Charts', category: 'other', evidence: { kind: 'stated', by: 'Morgan', date: '2026-12-01' } }],
  }, { baseDigest: null, who: { by: 'Morgan', seat: 'engineering' }, reason: 'First scan' }).profile;
  const project = { dir };
  const handoff = { by: 'Lane', at: '2026-12-03T12:00:00Z', snapshot: { profile: { digest: pinned.digest } } };
  const gapChild = { brief: { origin: { feature: 'parent' } }, profileRef: { digest: pinned.digest }, handoff };
  assert.match(JSON.stringify(resolveProfileForPrompt(project, gapChild)), /Swift Charts/);

  const folder = path.join(dir, '.playout', 'profile', 'revisions', pinned.digest);
  fs.writeFileSync(path.join(folder, 'catalog.json'), '{ not json');
  for (const record of [gapChild, { ...gapChild, handoff: null }, { profileRef: { digest: pinned.digest } }]) {
    assert.throws(() => resolveProfileForPrompt(project, record), (err) => err.message.includes(pinned.digest));
  }

  fs.rmSync(folder, { recursive: true, force: true });
  assert.throws(() => resolveProfileForPrompt(project, gapChild), (err) => err.message.includes(pinned.digest));
  // A handed-off feature that is not a gap stops too, naming the revision (PL-177).
  assert.throws(() => resolveProfileForPrompt(project, { profileRef: { digest: pinned.digest }, handoff }), (err) => err.message.includes(pinned.digest) && /handed off with/.test(err.message));
});

// PL-123: a gap opened before PL-076 has no pinned engineering context; its prompts flag the live settings.
test('a gap child opened before PL-076 flags that its engineering records are today\'s settings', () => {
  const block = (title, data) => ({ title, data });
  const project = { settings: { engineeringRecords: [{ id: 'adr-2', title: 'Cloud sync', status: 'accepted', link: 'docs/adr/0002-cloud.md' }] } };
  const refs = [{ id: 'eng-1', question: 'Page the list?', owner: 'Morgan', status: 'open', decisions: ['history'] }];
  const older = { brief: { origin: { feature: 'parent', order: 'history' } }, stage: {}, engineeringRefs: refs };
  const flagged = /opened before Playout pinned/;
  assert.match(researchEngineeringPromptHook({ project, record: older, block }).data.note, flagged);
  assert.match(buildEngineeringPromptHook({ project, record: older, block }).data.note, flagged);
  // A pinned gap child and a feature that is not a gap carry no flag.
  for (const record of [{ ...older, engineeringContext: { refs: [], records: project.settings.engineeringRecords } }, { stage: {}, engineeringRefs: refs }]) {
    assert.equal(researchEngineeringPromptHook({ project, record, block }).data.note, undefined);
    assert.equal(buildEngineeringPromptHook({ project, record, block }).data.note, undefined);
  }
});
