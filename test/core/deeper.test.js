// A deeper estimate: checked as an agent's reply, kept by the record with its slice, and paired with that slice's actuals.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import { checkStage } from '../../src/core/validate.js';
import { deeperRows } from '../../src/server/sizing.js';

const record = () => JSON.parse(readFileSync(new URL('./fixtures/habit-record.json', import.meta.url)));
const agent = { by: 'agent', seat: 'agent', at: '2026-12-05T10:00:00Z' };
const reply = (over = {}) => ({
  minutes: { n: 40, lo: 30, hi: 55 },
  tokens: { n: 2_000_000, lo: 1_500_000, hi: 3_000_000 },
  basis: 'Two new views; the store already keeps habits.',
  evidence: [{ file: 'Sources/HabitStore.swift', why: 'Habits already persist.' }],
  notes: [],
  ...over,
});

test('a deeper estimate needs ranges in order and the files it rests on', () => {
  assert.deepEqual(checkStage('deeper', reply()), []);
  const paths = (value) => checkStage('deeper', value).map((p) => p.path);
  assert.deepEqual(paths(reply({ minutes: { n: 20, lo: 30, hi: 55 } })), ['minutes']);
  assert.deepEqual(paths(reply({ tokens: { n: 0, lo: 0, hi: 0 } })), ['tokens']);
  assert.deepEqual(paths(reply({ evidence: [] })), ['evidence']);
});

test('the record keeps each deeper estimate with its agent count and slice; only an agent makes one', () => {
  const { record: next, log } = R.addDeeperEstimate(record(), { agents: 3, ...reply() }, agent);
  assert.deepEqual(next.deeperEstimates.map((e) => [e.agents, e.slice, e.minutes.n]), [[3, 1, 40]]);
  assert.deepEqual([log.op, log.args.agents, log.args.minutes], ['deeper-estimate', 3, 40]);
  assert.throws(() => R.addDeeperEstimate(record(), { agents: 3, ...reply() }, { ...agent, seat: 'product' }), R.Refused);
  for (const agents of [0, 9, 1.5, 'two']) assert.throws(() => R.addDeeperEstimate(record(), { agents, ...reply() }, agent), /1 to 8 agents/);
  assert.equal(R.recordShapeProblem({ ...next, deeperEstimates: {} }), '"deeperEstimates" is not a list');
});

test('a deeper estimate is paired with the actuals of its own slice only', () => {
  const { record: next } = R.addDeeperEstimate(record(), { agents: 2, ...reply() }, agent);
  const took = { actualMinutes: 35, actualTokens: 1_800_000, costUsd: 4.2, tokensUnknown: false, complete: true };
  const [row] = deeperRows(next, took);
  assert.deepEqual([row.agents, row.minutes.n, row.actualMinutes, row.actualTokens, row.costUsd, row.complete], [2, 40, 35, 1_800_000, 4.2, true]);
  assert.equal(deeperRows(next, null)[0].actualMinutes, null, 'nothing built yet');
  // After the next round the current actuals are another slice's: the estimate keeps what its own slice took.
  const [kept] = deeperRows({ ...next, pastSlices: [{ actual: { minutes: 33, tokens: 1_700_000 } }] }, took);
  assert.deepEqual([kept.actualMinutes, kept.actualTokens, kept.complete], [33, 1_700_000, true]);
  assert.equal(deeperRows({ ...next, pastSlices: [{ actual: null }] }, took)[0].actualMinutes, null);
});
