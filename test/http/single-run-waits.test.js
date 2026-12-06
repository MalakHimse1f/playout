// PL-170: a single run waits for people the way a range does, before anything is paid for: no ground run again,
// no pricing, no stage. Every run goes through the same check (pipeline.js groundThenPrice).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { priceOwnFirst, runPipeline } from '../../src/server/pipeline.js';
import { eligibleFactAnswer, groundCurrent, setSlice } from '../../src/core/record.js';
import { update } from '../../src/server/stage.js';
import { outputs } from '../server/helpers.js';
import { call, finished, world } from './helpers.test.js';

const targets = [
  { id: 'iphone', states: ['portrait'], min_os: 'iOS 27' },
  { id: 'web', states: ['laptop'] },
];
// A platforms answer that keeps only the web takes the feature off the project's SwiftUI kit: ground goes out of date.
const script = {
  facts: { ...outputs.facts, facts: outputs.facts.facts.map((f) => (f.kind !== 'platforms' ? f : { ...f, found: 'The web.', answers: [
    { id: 'web', label: 'The web only', detail: 'Browsers.', needs_eng: false, effects: [{ t: 'targets', keep: ['web'] }] },
    { id: 'both', label: 'iPhone and the web', detail: 'All.', needs_eng: false, effects: [] },
  ], proposed: 'web' })) },
};

const post = (server, url, body = {}) => call(server, 'POST', url, { body });
const op = (server, base, name, ...args) => post(server, `${base}/op`, { op: name, args });

/** A feature with facts found, its platforms fact answered off the kit and every other fact still open. */
async function staleWithOpenFacts(t) {
  const feature = await world(t, { over: { targets, kit: 'swiftui' }, script });
  assert.equal((await runPipeline(feature.open(), { to: 'facts' })).stopped, null);
  const { facts } = feature.open().record.stage.facts;
  const platforms = facts.find((f) => f.kind === 'platforms');
  assert.equal((await op(feature.server, feature.base, 'confirmFact', platforms.id, 'web')).status, 200);
  const ctx = feature.open();
  assert.equal(groundCurrent(ctx.record, ctx.project.settings), false, 'ground is out of date');
  const open = facts.filter((f) => f.id !== platforms.id);
  assert.ok(open.length, 'a fact is still open');
  return { ...feature, open, openCtx: feature.open };
}

test('Single decisions run waits for facts', async (t) => {
  // Given a feature with unconfirmed facts and an out-of-date Ground
  const { server, base, agent, open, openCtx } = await staleWithOpenFacts(t);
  const before = agent.calls.length;
  // When a single decisions run starts
  const job = await finished(server, (await post(server, `${base}/run`, { stage: 'decisions' })).json.job.id);
  // Then no agent call is made
  assert.deepEqual(agent.calls.slice(before).map((c) => c.stage), [], 'no ground, no estimate, no decisions');
  const ctx = openCtx();
  assert.equal(groundCurrent(ctx.record, ctx.project.settings), false, 'ground was not run again');
  assert.equal(ctx.record.stage.decisions, undefined);
  // And the run says it is waiting for people
  assert.equal(job.state, 'done', job.error);
  const waiting = { stage: 'decisions', reason: 'facts', why: 'the facts need a confirmed answer' };
  assert.deepEqual(job.result.waiting, waiting);
  // PL-370: its note carries the reason itself, and says nothing of --auto, which the app does not have.
  const note = job.events.find((e) => e.waiting);
  assert.deepEqual(note?.waiting, waiting, JSON.stringify(job.events));
  assert.equal(note.text, 'stopping before decisions: the facts need a confirmed answer');
  assert.ok(!job.events.some((e) => /--auto/.test(e.text ?? '')), JSON.stringify(job.events));

  // Once people confirm the facts, the same run redoes ground and then runs.
  for (const fact of open) assert.equal((await op(server, base, 'confirmFact', fact.id, eligibleFactAnswer(fact).id)).status, 200);
  const ran = await finished(server, (await post(server, `${base}/run`, { stage: 'decisions' })).json.job.id);
  assert.equal(ran.state, 'done', ran.error);
  assert.deepEqual(agent.calls.slice(before).map((c) => c.stage), ['ground', 'decisions']);
});

// The app lets Layout run once slice 1 is decided (requireChoices): a decision moved to the next slice, still open,
// does not keep it waiting, on its own or in a range.
test('a Layout run does not wait for an open decision moved to the next slice', async (t) => {
  const { server, base, agent, open: openCtx } = await world(t);
  const ctx = openCtx();
  assert.equal((await runPipeline(ctx, { to: 'decisions', auto: true })).ok, true);
  update(ctx, (record) => { const { history, ...choices } = record.choices; return { ...record, choices }; });
  update(ctx, (record) => setSlice(record, 'history', 2, { by: 'Lane', seat: 'product', at: '2026-12-06T00:00:00Z' }));
  assert.equal(openCtx().record.choices.history, undefined, 'the decision in the next slice is open');
  const before = agent.calls.length;
  const job = await finished(server, (await post(server, `${base}/run`, { stage: 'layout' })).json.job.id);
  assert.equal(job.state, 'done', job.error);
  assert.equal(job.result.waiting ?? null, null);
  assert.deepEqual(agent.calls.slice(before).map((c) => c.stage), ['layout']);
  const range = await runPipeline(openCtx(), { from: 'layout', to: 'layout' });
  assert.equal(range.waiting, null);
});

test('a stage on its own and a range of it wait for the same people, and neither pays for anything', async (t) => {
  const { agent, openCtx } = await staleWithOpenFacts(t);
  const before = agent.calls.length;
  const single = await priceOwnFirst(openCtx(), 'decisions');
  const range = await runPipeline(openCtx(), { from: 'decisions', to: 'decisions' });
  assert.deepEqual(single.waiting, range.waiting);
  assert.deepEqual([single.ok, single.ran], [true, []]);
  assert.equal(agent.calls.length, before);
});
