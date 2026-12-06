// PL-370: a run that waits for people says in Agent activity what it waits for and what to do about it in the app,
// from the reason the run carries (pipeline.js WAITING), never the command line's --auto.
import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

import { runPipeline, WAITING } from '../../src/server/pipeline.js';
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

const { trackJob } = await import('../../src/web/js/state.js');
const { stripWords, waitingLine } = await import('../../src/web/js/backlog/progress.js');
const { rowWords } = await import('../../src/web/js/activity-model.js');

test('Waiting in the app', async (t) => {
  // Given a single decisions run waits because facts need a confirmed answer
  const { server, base, open } = await world(t);
  assert.equal((await runPipeline(open(), { to: 'facts' })).stopped, null);
  const reply = await call(server, 'POST', `${base}/run`, { body: { stage: 'decisions' } });
  const done = await finished(server, reply.json.job.id);
  assert.equal(done.state, 'done', done.error);

  // When I read Agent activity: the open feature's job, as the page folds its events, and its row in the list
  // as the event stream tells it live, each event with what was asked
  const job = done.events.reduce((told, event) => trackJob(told, { ...event, request: done.request }, {}), null);
  const said = stripWords(job);
  // and as a page that arrives later reads the whole job
  assert.deepEqual(stripWords(trackJob(null, done, {})), said);
  const row = (await call(server, 'GET', '/api/activity')).json.jobs.find((r) => r.id === done.id);

  // Then it says the facts need a confirmed answer and does not mention --auto
  assert.equal(said.title, 'Waiting for people');
  assert.equal(said.line, 'Waiting before Decisions: the facts need a confirmed answer. Confirm them in Decide, then draw the decisions.');
  assert.equal(rowWords(row).doing, said.line);
  for (const words of [said.title, said.line, rowWords(row).doing]) assert.doesNotMatch(words, /--auto/);
});

test('every reason a run waits for says what to do in the app, and none mentions --auto', () => {
  const line = (stage, reason) => waitingLine({ stage, reason, why: WAITING[reason] });
  assert.deepEqual(Object.keys(WAITING).sort(), ['concept', 'decisions', 'facts'], 'every reason has its words here');
  assert.equal(line('decisions', 'facts'), 'Waiting before Decisions: the facts need a confirmed answer. Confirm them in Decide, then draw the decisions.');
  assert.equal(line('layout', 'concept'), 'Waiting before Layout: the decisions are from earlier concept settings. Redraw them from Brief, then lay it out again.');
  assert.equal(line('layout', 'decisions'), 'Waiting before Layout: decisions are still open. Choose them in Decide, then lay it out again.');
  assert.equal(line('plan', 'decisions'), 'Waiting before Plan: decisions are still open. Choose them in Decide, then run the plan again.');
  // A reason this page does not know yet still says what the run waits for.
  assert.equal(waitingLine({ stage: 'layout', reason: 'other', why: 'something else' }), 'Waiting before Layout: something else.');
  // A row that ended without waiting says how it ended, as before.
  assert.equal(rowWords({ state: 'done', started: '2026-12-06T00:00:00Z', ended: '2026-12-06T00:01:00Z' }).doing, 'Done');
});
