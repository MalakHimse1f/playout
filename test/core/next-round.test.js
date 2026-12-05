// PL-024: after the sign-off, the slice keeps its estimate against what it took and a follow-up date, and the next
// round opens what waited in slice 2, with what slice 1 built in the code summary agents read.
import assert from 'node:assert/strict';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import { sliceOutcome } from '../../src/core/sizing.js';
import { verdictState } from '../../src/core/verdicts.js';
import { buildPrompt } from '../../src/server/prompt.js';
import { signedOff } from './next-round-fixture.js';

const lane = { by: 'Lane', seat: 'product', at: '2026-12-04T11:00:00Z' };
const codex = { by: 'Codex', seat: 'agent', at: '2026-12-04T11:30:00Z' };
const later = { ...lane, at: '2026-12-04T12:00:00Z' };

test('the signed-off slice holds its estimate against the time and tokens it took, and keeps a follow-up date', () => {
  const record = signedOff();
  assert.deepEqual(sliceOutcome(record), {
    estimate: { minutes: { n: 50, lo: 40, hi: 70 }, tokens: { n: 900_000, lo: 700_000, hi: 1_200_000 } },
    actual: { minutes: 54, tokens: 1_000_000 },
  });

  assert.throws(() => R.setFollowUp(record, '2027-01-15', codex), /Only a person/);
  assert.throws(() => R.setFollowUp(record, '2027-02-30', later), /Choose a follow-up date/);
  assert.throws(() => R.setFollowUp(record, 'next week', later), /Choose a follow-up date/);
  const dated = R.setFollowUp(record, '2027-01-15', later);
  assert.deepEqual(dated.record.sliceSignoff.followUp, { date: '2027-01-15', by: 'Lane', at: later.at });
  assert.equal(dated.log.op, 'follow-up');
  assert.ok(verdictState(dated.record).signoff, 'a follow-up date leaves the sign-off as it was');
  assert.equal(R.setFollowUp(dated.record, '', later).record.sliceSignoff.followUp, undefined);

  // Not signed off: there is no completed slice to date.
  const unsigned = structuredClone(record);
  delete unsigned.sliceSignoff;
  assert.throws(() => R.setFollowUp(unsigned, '2027-01-15', later), /signed-off slice/);
});

test('starting the next round opens slice 2 with what slice 1 built, and keeps slice 1 with its outcome', async () => {
  const record = R.setFollowUp(signedOff(), '2027-01-15', later).record;
  const built = R.scenarios(record, 1).map((s) => s.title);
  assert.deepEqual(R.scenarios(record, 2).map((s) => s.id), ['history']);

  assert.throws(() => R.startNextRound(record, codex), /Only a person/);
  const unsigned = structuredClone(record);
  delete unsigned.sliceSignoff;
  assert.throws(() => R.startNextRound(unsigned, later), /Sign off the built slice/);
  const nothingLater = structuredClone(record);
  nothingLater.slice = {};
  assert.throws(() => R.startNextRound(nothingLater, later), /Nothing waits in slice 2/);

  const { record: next, log } = R.startNextRound(record, later);
  assert.equal(log.op, 'next-round');
  assert.equal(log.args.slice, 2);
  // Slice 2 is the slice now: History is in it, nothing waits, and the old hand-off, plan and verdicts are gone.
  assert.ok(R.scenarios(next, 1).some((s) => s.id === 'history'));
  assert.deepEqual(R.scenarios(next, 2), []);
  assert.equal(next.handoff, null);
  assert.equal(next.stage.plan, undefined);
  assert.deepEqual(next.orders, {});
  assert.equal(next.verdicts, undefined);
  assert.equal(next.sliceSignoff, undefined);
  assert.equal(R.layoutMatchesChoices(next), false, 'the new slice is laid out again');

  // Slice 1 is kept with what it built, its outcome and its follow-up date.
  const [past] = next.pastSlices;
  assert.equal(past.n, 1);
  assert.deepEqual(past.built.map((b) => b.title), built);
  assert.equal(past.signoff.by, 'Lane');
  assert.equal(past.signoff.followUp.date, '2027-01-15');
  assert.deepEqual(past.estimate.minutes, { n: 50, lo: 40, hi: 70 });
  assert.deepEqual(past.actual, { minutes: 54, tokens: 1_000_000 });
  assert.equal(R.recordShapeProblem(next), null);
  // What slice 1 built counts no more against the allowance: only what the round adds.
  assert.equal(R.totals(next).slice1, R.scenarios(next, 1).find((s) => s.id === 'history').cost.n);

  // The follow-up date of the completed slice can still change once the round started.
  assert.equal(R.setFollowUp(next, '2027-02-01', later).record.pastSlices[0].signoff.followUp.date, '2027-02-01');
  // The runs of slice 1 are not slice 2's: it has measured nothing yet.
  next.handoff = { by: 'Lane', at: '2026-12-05T08:00:00Z', version: 'v2', snapshot: { sizing: { minutes: { n: 20, lo: 15, hi: 30 }, tokens: { n: 1, lo: 1, hi: 2 } } } };
  assert.equal(sliceOutcome(next).actual.minutes, null);

  // The code summary every later agent reads says what slice 1 built.
  assert.deepEqual(R.builtBefore(next), built.map((t) => `Slice 1: ${t}`));
  next.handoff = null;
  const { prompt } = await buildPrompt('plan', { project: { settings: {} }, record: { ...next, stage: { ...next.stage, plan: record.stage.plan } } });
  const ground = JSON.parse(prompt.match(/## ground\n(.*)/)[1]);
  assert.deepEqual(ground.built_in_earlier_slices, R.builtBefore(next));
});
