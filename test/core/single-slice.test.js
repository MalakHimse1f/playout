import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import * as R from '../../src/core/record.js';
import * as S from '../../src/core/single-slice.js';
import { checkStage } from '../../src/core/validate.js';

const read = (name) => JSON.parse(fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const project = read('habit-project.json');
const who = { by: 'Lane', seat: 'product', at: '2026-12-03T12:00:00Z' };

/** The habit fixture cut down to one decision, one rule without a then, and one scenario order. */
function singleRecord(over = {}) {
  const r = read('habit-record.json');
  r.brief = { ...r.brief, size: 'fix', mode: 'single' };
  const keep = 'missed-day';
  r.stage.decisions.decisions = r.stage.decisions.decisions.filter((d) => d.id === keep)
    .map((d) => ({ ...d, needs: [], options: d.options.map((o) => ({ ...o, effects: [] })) }));
  r.stage.decisions.settled = r.stage.decisions.settled.filter((s) => !s.then);
  r.choices = { [keep]: r.choices[keep] };
  r.stage.plan.orders = r.stage.plan.orders.filter((o) => o.scenario === keep).map((o) => ({ ...o, waits: [] }));
  delete r.stage.layout;
  return Object.assign(r, over);
}

test('modes: a fix defaults to one scenario, an improvement offers it, a feature never takes it', () => {
  assert.equal(S.modeFor('fix'), 'single');
  assert.equal(S.modeFor('fix', 'standard'), 'standard');
  assert.equal(S.modeFor('improvement'), 'standard');
  assert.equal(S.modeFor('improvement', 'single'), 'single');
  assert.equal(S.modeFor('feature', 'single'), 'standard');
  assert.equal(S.offersSingle('feature'), false);
});

test('a one-scenario record skips Scope and keeps Research and Decide', () => {
  const r = singleRecord();
  const steps = R.effectiveSteps(r, project);
  assert.ok(!steps.includes('scope'));
  for (const s of ['research', 'decide', 'spec', 'backlog']) assert.ok(steps.includes(s), s);
  const old = read('habit-record.json'); // a historical record without a mode keeps its path
  assert.ok(R.effectiveSteps(old, project).includes('scope'));
  assert.deepEqual(S.singleReadyLines(old), []);
});

test('exactly one scenario passes the single line; it counts scenario rows, not decisions', () => {
  const r = singleRecord();
  const shape = S.singleShape(r);
  assert.equal(shape.rows, 1);
  assert.equal(shape.ok, true, shape.problems.join('; '));
  const [line] = S.singleReadyLines(r);
  assert.equal(line.id, 'single-slice');
  assert.equal(line.pass, true);
});

test('a second convention scenario fails the ready check', () => {
  const r = singleRecord();
  r.stage.decisions.settled.push({ id: 'undo', text: 'A check-in can be undone.', source: 'convention', footing: 'assumed', given: 'a habit is checked in', when: 'the user taps it again', then: 'it is not checked in', cost: { n: 1, lo: 1, hi: 1, basis: 'one tap' }, screen: 'today' });
  const shape = S.singleShape(r);
  assert.equal(shape.rows, 2);
  assert.equal(shape.ok, false);
  assert.equal(shape.outgrown, true);
  const [line] = S.singleReadyLines(r);
  assert.equal(line.pass, false);
  assert.match(line.detail, /by convention/);
  assert.match(line.detail, /full feature path/);
});

test('an extra branch, a later slice and an enabling order each fail', () => {
  const two = singleRecord();
  const full = read('habit-record.json');
  two.stage.decisions.decisions.push(full.stage.decisions.decisions.find((d) => d.id === 'history'));
  two.choices.history = full.choices.history;
  assert.match(S.singleReadyLines(two)[0].detail, /2 decisions/);

  const later = singleRecord();
  later.slice = { 'missed-day': 2 };
  assert.match(S.singleReadyLines(later)[0].detail, /later slice/);

  const enabling = singleRecord();
  enabling.stage.plan.orders.unshift(full.stage.plan.orders.find((o) => o.kind === 'enabling'));
  const line = S.singleReadyLines(enabling)[0];
  assert.equal(line.pass, false);
  assert.match(line.detail, /enabling order/);
});

test('registered, the single line joins the ready check and an over-limit slice still fails allowance', (t) => {
  S.registerSingleSliceCore();
  t.after(() => S.unregisterSingleSliceCore());
  const r = singleRecord();
  const ready = R.readyCheck(r, project);
  assert.ok(ready.some((l) => l.id === 'single-slice' && l.pass));
  const tight = { ...project, allowance: { ...project.allowance, n: 0.5 } };
  const allowance = R.readyCheck(r, tight).find((l) => l.id === 'allowance');
  assert.equal(allowance.pass, false);
  assert.match(S.singleAutoStop(r, tight), /never cut/);
  assert.equal(S.singleAutoStop(r, project), null);
});

test('prices read in the project unit and in one agent\'s time, never assumed days', () => {
  const r = singleRecord();
  const days = S.singleSummary(r, project);
  assert.equal(days.unit, 'days');
  assert.match(days.size.label, /day/);
  assert.equal(days.options.length, 2);
  for (const o of days.options) assert.match(o.price.label, /days?$/);

  const agent = { ...project, unit: 'agent-time', allowance: { ...project.allowance, n: 60 } };
  const a = S.singleSummary(r, agent);
  assert.equal(a.unit, 'agent-time');
  assert.match(a.size.label, /min|h/);
  assert.doesNotMatch(a.size.label, /day/);
  for (const o of a.options) assert.match(o.price.label, /min|h/);
  assert.equal(a.allowance.label, '1h');
  assert.equal(a.fits, true);
  const tight = S.singleSummary(r, { ...agent, allowance: { ...agent.allowance, n: 1 } });
  assert.equal(tight.fits, false);
  assert.match(tight.over.label, /min/);
  assert.equal(S.formatAmount(2, 'points'), '2 points');
  assert.equal(S.formatAmount(1, 'points'), '1 point');
});

test('the full feature path is explicit, logged and keeps history', () => {
  const r = singleRecord();
  const { record, log } = S.useFullPath(r, who, 'More work turned up');
  assert.equal(R.briefMode(record), 'standard');
  assert.deepEqual(record.brief.converted, { from: 'single', by: 'Lane', at: who.at, why: 'More work turned up' });
  assert.equal(log.op, 'full-path');
  assert.deepEqual(record.choices, r.choices);
  assert.ok(R.effectiveSteps(record, project).includes('scope'));
  assert.throws(() => S.useFullPath(record, who), R.Refused);
  assert.throws(() => S.useFullPath(r, { ...who, seat: 'engineering' }), R.Refused);
  assert.throws(() => S.useFullPath({ ...r, handoff: { version: 'x' } }, who), R.Refused);
});

test('stage checks reject a second decision, a second convention scenario, a branch and an enabling order', (t) => {
  S.registerSingleSliceCore();
  t.after(() => S.unregisterSingleSliceCore());
  const r = singleRecord();
  const problems = [];
  const report = (p, msg) => problems.push({ p, msg });
  const d = r.stage.decisions.decisions[0];
  S.checkSingleDecisions(report, { decisions: [d, { ...d, id: 'two' }], settled: [] }, { record: r });
  assert.ok(problems.some((x) => x.p === 'decisions' && /exactly one decision/.test(x.msg)));
  problems.length = 0;
  S.checkSingleDecisions(report, { decisions: [d], settled: [{ id: 'undo', text: 'x', then: 'y' }] }, { record: r });
  assert.ok(problems.some((x) => x.p === 'settled[0].then'));
  problems.length = 0;
  const branching = { ...d, options: d.options.map((o, i) => (i ? o : { ...o, effects: [{ t: 'adds', d: 'later' }] })) };
  S.checkSingleDecisions(report, { decisions: [branching], settled: [] }, { record: r });
  assert.ok(problems.some((x) => /second branch/.test(x.msg)));
  problems.length = 0;
  S.checkSingleDecisions(report, { decisions: [d], settled: [] }, { record: r });
  assert.deepEqual(problems, []);

  const enabling = { ...r.stage.plan.orders[0], id: 'shell', kind: 'enabling', scenario: undefined };
  S.checkSinglePlan(report, { orders: [enabling, r.stage.plan.orders[0]] }, { record: r });
  assert.ok(problems.some((x) => x.p === 'orders[0].kind'));
  problems.length = 0;
  S.checkSinglePlan(report, { orders: [r.stage.plan.orders[0]] }, { record: r });
  assert.deepEqual(problems, []);

  // A standard record is untouched by these checks.
  const standard = read('habit-record.json');
  S.checkSinglePlan(report, { orders: standard.stage.plan.orders }, { record: standard });
  assert.deepEqual(problems, []);
  // Through checkStage, the registered plan check runs.
  const viaStage = checkStage('plan', { ...r.stage.plan, orders: [enabling, ...r.stage.plan.orders] }, { record: r, project });
  assert.ok(viaStage.some((x) => x.path === 'orders[0].kind' && /enabling/.test(x.msg)));
});

test('gaps: one key per gap, a bug report creates nothing, and the child body is single and linked', () => {
  const parent = read('habit-record.json');
  const a = S.gapRequest(parent, 'history', { state: 'Access revoked while the summary is open' });
  const b = S.gapRequest(parent, 'history', { state: '  access revoked   while the summary is OPEN ' });
  assert.equal(a.requestId, b.requestId);
  assert.equal(S.gapChildId(parent.id, 'history', a.state), S.gapChildId(parent.id, 'history', b.state));
  assert.notEqual(a.requestId, S.gapRequest(parent, 'frequency', { state: a.state }).requestId);
  assert.throws(() => S.gapRequest(parent, 'history', { state: ' ' }), R.Refused);
  assert.throws(() => S.gapRequest(parent, 'nope', { state: 'x' }), R.Refused);

  const body = S.gapChildBody(parent, 'history', a.state);
  assert.equal(body.mode, 'single');
  assert.equal(body.size, 'fix');
  assert.deepEqual(body.origin, { feature: parent.id, version: S.releasedVersion(parent), order: 'history' });
  assert.equal(body.brief, S.gapChildBody(parent, 'history', b.state).brief.replace(b.state.trim(), a.state));

  const report = S.gapBugReport(parent, 'history', { key: 'WO-7' });
  assert.match(report, /^Bug: /);
  assert.match(report, /Given .+\nWhen .+\nThen .+/);
  assert.match(report, /work order WO-7 · spec version /);
  assert.equal(S.gapCause('differs').creates, false);
  assert.equal(S.gapCause('choice').creates, false);
  assert.equal(S.gapCause('uncovered').creates, true);
});
