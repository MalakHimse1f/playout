// PL-373: a finished job marks done only the stages it ran. A stage the run only waited before, or never reached,
// stays not done on the page, as the feature itself says once the page is opened again.
import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

import { call, finished, world } from '../http/helpers.test.js';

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

const { derive, trackJob } = await import('../../src/web/js/state.js');
const { stageState } = await import('../../src/web/js/steps/brief.js');

/** The job as a page folds it live (each event with what was asked), and as a page that arrives later reads it whole. */
const folded = (done) => ({
  live: done.events.reduce((told, event) => trackJob(told, { ...event, request: done.request }, {}, null), null),
  whole: trackJob(null, done, {}, null),
});

test('Range waits before decisions', async (t) => {
  // Given a range run of ground to decisions waits before decisions
  const { server, base } = await world(t);
  const reply = await call(server, 'POST', `${base}/run`, { body: { from: 'ground', to: 'decisions' } });
  assert.equal(reply.status, 200, reply.text);

  // When the job finishes
  const done = await finished(server, reply.json.job.id);
  assert.equal(done.state, 'done', done.error);
  assert.equal(done.result.waiting?.stage, 'decisions', 'the run waits before decisions');

  // Then the page does not mark decisions done
  const record = (await call(server, 'GET', base)).json.record;
  for (const [how, job] of Object.entries(folded(done))) {
    assert.deepEqual(job.plan.filter((s) => s !== 'export'), ['ground', 'research', 'facts', 'decisions'], how);
    assert.notEqual(job.stages.decisions, 'done', `${how}: decisions is not done`);
    for (const stage of ['ground', 'research', 'facts']) assert.equal(job.stages[stage], 'done', `${how}: ${stage} ran`);
    // and what the page says of each stage agrees with the feature opened again, from the server's record alone
    const view = derive(record, {});
    assert.equal(view.has.decisions, false);
    for (const stage of ['ground', 'research', 'facts', 'decisions']) {
      const now = stageState(stage, { job, view });
      const reloaded = stageState(stage, { job: null, view });
      assert.equal(now === 'done', reloaded === 'done', `${how}: ${stage} says ${now} now and ${reloaded} after a reload`);
    }
  }
});

test('a single stage run that waits before its stage leaves it not done', async (t) => {
  const { server, base, open } = await world(t);
  const { runPipeline } = await import('../../src/server/pipeline.js');
  assert.equal((await runPipeline(open(), { to: 'facts' })).stopped, null);
  const reply = await call(server, 'POST', `${base}/run`, { body: { stage: 'decisions' } });
  const done = await finished(server, reply.json.job.id);
  assert.equal(done.state, 'done', done.error);
  assert.equal(done.result.waiting?.stage, 'decisions');
  for (const [how, job] of Object.entries(folded(done))) {
    assert.notEqual(job.stages.decisions, 'done', how);
    assert.notEqual(stageState('decisions', { job, view: derive((await call(server, 'GET', base)).json.record, {}) }), 'done', how);
  }
});

test('a finished job marks done the stages it ran and leaves those it never reached', () => {
  // A range of research to layout whose stand-in skipped layout: it ran research, facts and decisions, then ended.
  const request = { from: 'research', to: 'layout' };
  let job = trackJob(null, { id: 'r', kind: 'run', state: 'running', request, events: [] }, {}, null);
  for (const stage of ['research', 'facts', 'decisions']) {
    job = trackJob(job, { id: 'r', type: 'status', stage, state: 'running' }, {}, null);
    job = trackJob(job, { id: 'r', type: 'usage', stage, state: 'running', entry: { stage, ok: true } }, {}, null);
  }
  job = trackJob(job, { id: 'r', type: 'status', stage: 'export', state: 'running' }, {}, null);
  job = trackJob(job, { id: 'r', type: 'done', stage: 'export', state: 'done' }, {}, null);
  assert.deepEqual(job.stages, { research: 'done', facts: 'done', decisions: 'done', layout: 'waiting', export: 'done' });

  // A job that moves on from the stage it was asked for before running it does not mark that stage done: a Facts run
  // whose Ground runs again first, and fails there, never ran Facts, live or after a reload.
  const facts = { stage: 'facts' };
  let again = trackJob(null, { id: 'f', kind: 'run', state: 'running', request: facts, events: [] }, {}, null);
  const events = [
    { type: 'status', stage: 'facts', state: 'running', text: 'the targets changed which kit builds this feature: reading the project again' },
    { type: 'stage-start', stage: 'ground', state: 'running' },
    { type: 'usage', stage: 'ground', state: 'running', entry: { stage: 'ground', ok: false, errors: ['no reply'] } },
    { type: 'done', stage: 'ground', state: 'failed', text: 'no reply' },
  ];
  for (const event of events) again = trackJob(again, { id: 'f', request: facts, ...event }, {}, null);
  const whole = trackJob(null, { id: 'f', kind: 'run', state: 'failed', request: facts, events, error: 'no reply' }, {}, null);
  for (const job of [again, whole]) {
    assert.deepEqual(job.stages, { facts: 'waiting', ground: 'failed' });
    assert.notEqual(stageState('facts', { job, view: { has: {} } }), 'done');
  }

  // A job of one step with no stage entry of its own, such as a question, is done when it ends.
  let ask = trackJob(null, { id: 'a', kind: 'ask', state: 'running', request: { stage: 'ask' }, events: [] }, {}, null);
  ask = trackJob(ask, { id: 'a', type: 'done', stage: 'ask', state: 'done' }, {}, null);
  assert.equal(ask.stages.ask, 'done');
});
