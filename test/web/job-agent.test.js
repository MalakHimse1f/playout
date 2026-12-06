// PL-239: Agent activity names the agent a job actually started with, as the job itself keeps it, both in the server's
// list and in the open feature's job; before the job has started one it names none, never one guessed from routing.
import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

import { activityRow } from '../../src/server/activity.js';
import { createJobs } from '../../src/server/jobs.js';
import { rowWords } from '../../src/web/js/activity-model.js';
import { reply } from '../server/helpers.js';
import { call, finished, listen, outputs, world } from '../http/helpers.test.js';

const core = new URL('../../src/core/', import.meta.url).href;
const kits = new URL('../../kits/', import.meta.url).href;
const hook = `export const resolve = (spec, context, next) => next(
  spec.startsWith('/core/') ? ${JSON.stringify(core)} + spec.slice(6)
    : spec.startsWith('/kits/') ? ${JSON.stringify(kits)} + spec.slice(6)
    : spec,
  context,
);`;
register(`data:text/javascript,${encodeURIComponent(hook)}`);

if (!globalThis.document) globalThis.document = { addEventListener() {}, removeEventListener() {}, querySelector: () => null };
if (!globalThis.location) globalThis.location = { search: '', pathname: '/' };
if (!globalThis.HTMLElement) globalThis.HTMLElement = class {};
if (!globalThis.customElements) globalThis.customElements = { define() {} };
if (!globalThis.addEventListener) globalThis.addEventListener = () => {};
if (!globalThis.removeEventListener) globalThis.removeEventListener = () => {};

const { trackJob } = await import('../../src/web/js/state.js');

/** The project's routing: every stage on Claude Sonnet, medium. */
const ROUTING = { routing: { default: { provider: 'claude', model: 'sonnet', effort: 'medium' } } };

test('The row names the agent that runs', async (t) => {
  // Given a build started with an agent different from the routing default (Claude Opus, high, against Sonnet medium)
  let release;
  let started;
  const running = new Promise((resolve) => (started = resolve));
  const gate = new Promise((resolve) => (release = resolve));
  const build = async (opts) => {
    started();
    await Promise.race([gate, new Promise((resolve) => opts.signal.addEventListener('abort', resolve, { once: true }))]);
    return opts.signal.aborted ? reply('', { ok: false, error: 'aborted by the caller' }) : reply(outputs.build);
  };
  const { server, base, p, f } = await world(t, { ready: true, script: { build }, over: { review: { after_build: false } } });
  const stream = listen(t, server, `?project=${p}&feature=${f}`);
  await stream.opened;
  const crew = { lead: { provider: 'claude', model: 'opus', effort: 'high' } };
  const asked = await call(server, 'POST', `${base}/build`, { body: { orders: ['history'], crew } });
  assert.equal(asked.status, 200, asked.text);
  const { id } = asked.json.job;
  await running;

  // When I open Agent activity before its first stage line
  const row = (await call(server, 'GET', '/api/activity')).json.jobs.find((r) => r.id === id);
  const [job] = (await call(server, 'GET', base)).json.jobs;

  // Then its row names the agent the build started with: in the server's list,
  assert.equal(row.agent, 'claude opus high');
  assert.equal(row.step, 'Working with claude opus high');
  assert.equal(rowWords(row).doing, 'Working with claude opus high');
  // in the job a page that arrives now reads,
  assert.deepEqual(job.runsOn, crew.lead);
  const arrived = trackJob(null, job, ROUTING);
  assert.deepEqual([arrived.provider, arrived.model, arrived.effort], ['claude', 'opus', 'high']);
  // and in the job a page that followed it live has folded, event by event
  const told = await stream.until((events) => events.find((e) => e.event === 'job' && e.data.id === id && e.data.type === 'agent-start'), 'the agent it started');
  assert.deepEqual(told.data.runsOn, crew.lead);
  const live = stream.events.filter((e) => e.event === 'job' && e.data.id === id).reduce((held, e) => trackJob(held, e.data, ROUTING), null);
  assert.deepEqual([live.provider, live.model], ['claude', 'opus'], 'never the routing default, Claude Sonnet');

  release();
  assert.equal((await finished(server, id)).state, 'done');
});

test('a job names the agent it last started, and none before it started one', async () => {
  const jobs = createJobs({ publish: () => {} });
  let handle;
  let finish;
  const job = jobs.start({ scope: 'a/b', kind: 'build', stage: 'build', run: (h) => { handle = h; return new Promise((resolve) => (finish = resolve)); } });
  await new Promise((resolve) => setImmediate(resolve));

  // Nothing has started: the job names no agent, in the server's row and in the open feature's job.
  assert.equal(activityRow(job, true).agent, undefined);
  assert.equal(activityRow(job, true).step, null);
  assert.equal(jobs.view(job).runsOn, undefined);
  const before = trackJob(null, { ...jobs.view(job), kind: 'build' }, ROUTING);
  assert.deepEqual([before.provider, before.model], [null, null], 'no guess from the routing');

  // The lead starts, says a line, then a builder starts on another agent: the newest agent is the one named.
  handle.startsAgent({ provider: 'claude', model: 'opus', effort: 'high', prompt: 'never kept' });
  assert.deepEqual(job.runsOn, { provider: 'claude', model: 'opus', effort: 'high' });
  handle.event('status', { text: 'Choosing who builds what' });
  assert.equal(activityRow(job, true).step, 'Choosing who builds what');
  handle.startsAgent({ provider: 'codex', model: 'gpt-5' });
  assert.equal(activityRow(job, true).step, 'Working with codex gpt-5', 'the lines before it were the lead\'s');
  assert.equal(activityRow(job, true).agent, 'codex gpt-5');
  const folded = job.events.reduce((held, e) => trackJob(held, e, ROUTING), null);
  assert.deepEqual([folded.provider, folded.model, folded.effort], ['codex', 'gpt-5', null]);
  handle.startsAgent({}); // no provider: nothing is known of it, so nothing changes
  assert.equal(activityRow(job, true).agent, 'codex gpt-5');

  finish({ ok: true });
  await job.settled;
  handle.startsAgent({ provider: 'claude' });
  assert.deepEqual(jobs.view(job).runsOn, { provider: 'codex', model: 'gpt-5' }, 'an ended job keeps the agent it ran on');
});

test('a run moving to its next stage keeps no agent guessed from that stage\'s routing', () => {
  const settings = { routing: { default: { provider: 'claude', model: 'sonnet' }, facts: { provider: 'codex', model: 'gpt-5' } } };
  let job = trackJob(null, { id: 'r1', kind: 'run', state: 'running', request: { from: 'ground', to: 'facts' }, events: [] }, settings);
  assert.deepEqual([job.provider, job.model], [null, null]);
  job = trackJob(job, { id: 'r1', type: 'agent-start', stage: 'research', runsOn: { provider: 'claude', model: 'opus' } }, settings);
  job = trackJob(job, { id: 'r1', type: 'status', stage: 'facts', text: 'Reading the research' }, settings);
  assert.deepEqual([job.provider, job.model], ['claude', 'opus'], 'still the agent that last started, not the facts routing');
  job = trackJob(job, { id: 'r1', type: 'agent-start', stage: 'facts', runsOn: { provider: 'claude', model: 'haiku' } }, settings);
  assert.deepEqual([job.provider, job.model], ['claude', 'haiku']);
});

test('the open feature\'s job names the same agent as the server\'s list while several agents work at once', async () => {
  const jobs = createJobs({ publish: () => {} });
  let handle;
  let finish;
  const job = jobs.start({ scope: 'a/b', kind: 'build', stage: 'build', run: (h) => { handle = h; return new Promise((resolve) => (finish = resolve)); } });
  await new Promise((resolve) => setImmediate(resolve));
  const lead = { provider: 'claude', model: 'opus', effort: 'high' };
  const first = { provider: 'claude', model: 'sonnet', effort: 'medium' };
  const second = { provider: 'codex', model: 'gpt-5' };
  handle.startsAgent(lead);
  handle.event('usage', { stage: 'build', text: 'lead done', entry: { stage: 'lead', ok: true, ...lead } });
  // two builders start at once, and the first to start ends while the second still works
  handle.startsAgent(first);
  handle.startsAgent(second);
  handle.event('usage', { stage: 'build', text: 'first builder done', entry: { stage: 'build', ok: true, ...first } });
  assert.equal(activityRow(job, true).agent, 'codex gpt-5');
  const folded = job.events.reduce((held, e) => trackJob(held, e, ROUTING), null);
  assert.deepEqual([folded.provider, folded.model], ['codex', 'gpt-5'], 'the agent the job started last, as the server names it');
  const arrived = trackJob(null, jobs.running()[0], ROUTING);
  assert.deepEqual([arrived.provider, arrived.model], ['codex', 'gpt-5']);
  finish({ ok: true });
  await job.settled;
});
