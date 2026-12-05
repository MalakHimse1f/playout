// PL-024: a signed-off slice with work waiting in slice 2 (test/core/next-round.test.js, test/web/next-round.test.js).
import { readFileSync } from 'node:fs';

import * as R from '../../src/core/record.js';

const playout = { by: 'playout', seat: 'agent', at: '2026-12-04T10:00:00Z' };
const lane = { by: 'Lane', seat: 'product', at: '2026-12-04T11:00:00Z' };

/**
 * The habit fixture with History waiting in slice 2, handed off with a frozen estimate, built with measured runs and work orders,
 * every scenario of slice 1 met, and signed off.
 */
export function signedOff() {
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/habit-record.json', import.meta.url)));
  const record = R.setSlice(fixture, 'history', 2, { ...lane, at: '2026-12-04T08:00:00Z' }).record;
  record.handoff = {
    by: 'Lane', at: '2026-12-04T08:30:00Z', version: 'v1', accepted: null,
    snapshot: { sizing: { minutes: { n: 50, lo: 40, hi: 70 }, tokens: { n: 900_000, lo: 700_000, hi: 1_200_000 } } },
  };
  for (const order of record.stage.plan.orders) record.orders[order.id] = { state: 'done' };
  record.runs = [
    { stage: 'plan', at: '2026-12-04T08:10:00Z', ms: 6 * 60_000, ok: true, usage: { input: 100_000, output: 20_000 } },
    { stage: 'build', at: '2026-12-04T09:00:00Z', ms: 48 * 60_000, ok: true, usage: { input: 800_000, output: 80_000 } },
  ];
  // The measured work orders of slice 1 (record.js, setOrderState keeps each one here).
  record.sizingRuns = [{ orderId: 'form', at: '2026-12-04T09:00:00Z', kind: 'behavior', minutes: 30, tokens: 400_000 }];
  const list = R.scenarios(record, 1).map((s) => ({ id: s.id, v: 'met', why: 'It does what the scenario says.', evidence: [{ kind: 'test', where: 'test/week.test.js' }] }));
  const reviewed = R.setVerdicts(record, { at: playout.at, trigger: 'build', list }, playout).record;
  return R.signOffSlice(reviewed, lane).record;
}
