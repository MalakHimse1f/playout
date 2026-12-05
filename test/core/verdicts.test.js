import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import { itemState } from '../../src/core/handoff.js';
import { parseUpdate, takeUpdate, undoUpdate } from '../../src/core/updates.js';
import { builtSince, reviewSettings, verdictState } from '../../src/core/verdicts.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));
const playout = { by: 'playout', seat: 'agent', at: '2026-12-06T10:00:00Z' };
const lane = { by: 'Lane', seat: 'product', at: '2026-12-06T11:00:00Z' };
const codex = { by: 'Codex', seat: 'agent', at: '2026-12-06T12:00:00Z' };

/** The fixture with every work order built. */
function built() {
  const record = load('habit-record');
  for (const order of record.stage.plan.orders) record.orders[order.id] = { state: 'done' };
  return record;
}

/** The review's verdicts: every scenario met unless named. */
function judged(record, named = {}, more = {}) {
  const list = R.scenarios(record, 1).map((s) => ({
    id: s.id, v: named[s.id] ?? 'met', why: named[s.id] === 'missed' ? 'The week starts on Sunday.' : 'It does what the scenario says.',
    evidence: [{ kind: 'test', where: 'test/week.test.js' }, { kind: 'code', where: 'App/Model/Week.swift:12' }],
  }));
  return R.setVerdicts(record, { at: playout.at, trigger: 'build', list, ...more }, playout).record;
}

test('the defaults for after a build: on, with the agent, two fix rounds at most', () => {
  assert.deepEqual(reviewSettings({}), { afterBuild: true, agent: true, rounds: 2 });
  assert.deepEqual(reviewSettings({ review: { after_build: false, agent: false, rounds: 9 } }), { afterBuild: false, agent: false, rounds: 3 });
});

test('built is not finished until every scenario is met or a person accepts it', () => {
  const record = built();
  const before = verdictState(record);
  assert.deepEqual([before.id, before.finished, before.counts.none > 0], ['unchecked', false, true]);

  const met = verdictState(judged(record));
  assert.deepEqual([met.id, met.finished, met.label], ['finished', true, 'Built and checked against the spec']);

  const missed = judged(record, { 'week-boundary': 'missed' });
  const vs = verdictState(missed);
  assert.deepEqual([vs.id, vs.finished, vs.needs.map((x) => x.id)], ['needs', false, ['week-boundary']]);
  assert.equal(vs.items.find((x) => x.id === 'week-boundary').orders[0], 'week-boundary');

  assert.throws(() => R.judgeScenario(missed, 'week-boundary', 'accept', '', lane), /reason/);
  const accepted = R.judgeScenario(missed, 'week-boundary', 'accept', 'Sunday is fine for the first release.', lane).record;
  assert.equal(verdictState(accepted).finished, true);
  assert.equal(verdictState(accepted).counts.accepted, 1);
});

test('an agent cannot accept a miss or give a verdict in a person\'s place', () => {
  const missed = judged(built(), { 'week-boundary': 'missed' });
  for (const call of ['accept', 'met', 'missed', 'undo']) {
    assert.throws(() => R.judgeScenario(missed, 'week-boundary', call, 'Looks fine to me.', codex), /Only a person/);
    assert.throws(() => R.judgeScenario(missed, 'week-boundary', call, 'Looks fine to me.', playout), /Only a person/);
  }
});

test('a build after the verdicts, by Playout or by an agent outside it, makes them out of date', () => {
  const record = judged(built());
  assert.equal(builtSince(record, record.verdicts.at), false);

  const rebuilt = structuredClone(record);
  rebuilt.runs = [...(rebuilt.runs ?? []), { stage: 'build', at: '2026-12-06T13:00:00Z', ms: 1000 }];
  assert.equal(verdictState(rebuilt).stale, true);
  assert.equal(verdictState(rebuilt).finished, false);

  // An outside agent reports one order done again after the review: it reads as not checked until a review runs.
  const open = structuredClone(record);
  open.orders['history'] = { state: 'ready' };
  const update = parseUpdate(`order: history\nspec: ${R.specVersion(open)}\nstatus: done\nby: Codex`, 'u1.md');
  const reported = takeUpdate(open, update, { who: codex }).record;
  const vs = verdictState(reported);
  assert.deepEqual([vs.built, vs.stale, vs.finished, vs.counts.none], [true, true, false, vs.items.length]);
  const copied = itemState(reported, 'history');
  assert.equal(copied.state, 'unchecked');
  assert.match(copied.lines[0], /^Built \(Codex reported it done/);

  // Undone: the order is open again, and the older verdicts speak for the rest.
  const undone = undoUpdate(reported, 'u1', lane).record;
  assert.equal(verdictState(undone).stale, false);
  assert.equal(verdictState(undone).built, false);
});

test('the copied text says how its scenario came out, with the evidence and what a person did', () => {
  const missed = judged(built(), { 'week-boundary': 'missed' }, {
    rounds: [{ n: 1, at: '2026-12-06T09:30:00Z', by: 'Lane', scenarios: ['week-boundary'], orders: ['week-boundary'], ok: true }],
  });
  const state = itemState(missed, 'week-boundary');
  assert.equal(state.state, 'missed');
  assert.match(state.lines[0], /^Built, but it does not meet its scenario yet\./);
  const scenario = R.scenarios(missed, 1).find((s) => s.id === 'week-boundary');
  assert.ok(state.lines.includes(`Playout checked it against the spec on 2026-12-06: its scenario "${scenario.title}" is missed. "The week starts on Sunday."`));
  assert.ok(state.lines.includes('Evidence: test test/week.test.js, code App/Model/Week.swift:12.'));
  assert.ok(state.lines.includes('It went back to a builder in Playout on 2026-12-06, sent by Lane. That round finished.'));
  assert.ok(state.lines.some((l) => /^A person decides what happens next/.test(l)));

  const accepted = R.judgeScenario(missed, 'week-boundary', 'accept', 'Sunday is fine for now.', lane).record;
  const after = itemState(accepted, 'week-boundary');
  assert.equal(after.state, 'done');
  assert.ok(after.lines.some((l) => l.includes('Lane accepted it as it is on 2026-12-06: "Sunday is fine for now." Leave it as it is.')));

  const met = itemState(judged(built()), 'history');
  assert.equal(met.state, 'done');
  assert.ok(met.lines.some((l) => /its scenario ".+" is met\.$/.test(l)));
  for (const line of [...state.lines, ...after.lines]) assert.doesNotMatch(line, /—/);
});

test('a person signs off the finished slice after the walk-through; the sign-off shows until it is built again', () => {
  const missed = judged(built(), { 'week-boundary': 'missed' });
  assert.throws(() => R.signOffSlice(missed, lane), /cannot be signed off yet: 1 scenario needs you/);
  const done = R.judgeScenario(missed, 'week-boundary', 'accept', 'Sunday is fine for now.', lane).record;
  assert.throws(() => R.signOffSlice(done, codex), /Only a person/);
  assert.equal(verdictState(done).signoff, null);

  const { record, log } = R.signOffSlice(done, lane);
  assert.equal(log.op, 'slice-signoff');
  assert.deepEqual(record.sliceSignoff, { by: 'Lane', seat: 'product', at: lane.at, review: done.verdicts.at });
  assert.deepEqual(verdictState(record).signoff, record.sliceSignoff);
  assert.throws(() => R.signOffSlice(record, lane), /already signed off/);

  // A build after the review: the sign-off speaks of an older app.
  const rebuilt = structuredClone(record);
  rebuilt.runs = [...(rebuilt.runs ?? []), { stage: 'build', at: '2026-12-06T13:00:00Z', ms: 1000 }];
  assert.equal(verdictState(rebuilt).signoff, null);
  // A person's call after the sign-off changes what was signed: it no longer holds, and can be given again.
  const later = { ...lane, at: '2026-12-06T12:30:00Z' };
  const recalled = R.judgeScenario(record, 'week-boundary', 'undo', '', later).record;
  const reaccepted = R.judgeScenario(recalled, 'week-boundary', 'accept', 'Sunday is still fine.', later).record;
  assert.equal(verdictState(reaccepted).finished, true);
  assert.equal(verdictState(reaccepted).signoff, null);
  assert.equal(verdictState(R.signOffSlice(reaccepted, { ...lane, at: '2026-12-06T12:45:00Z' }).record).signoff.at, '2026-12-06T12:45:00Z');
  // A new review: the sign-off answered the old one.
  assert.equal(verdictState(judged(record, {}, { at: '2026-12-06T14:00:00Z' })).signoff, null);
});
