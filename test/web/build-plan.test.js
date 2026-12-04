// The build dialog's steps match the calls the server makes, and the running build counts agent calls, not orders.
import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

import { outputs } from '../server/helpers.js';

const core = new URL('../../src/core/', import.meta.url).href;
const hook = `export const resolve = (spec, context, next) => next(spec.startsWith('/core/') ? ${JSON.stringify(core)} + spec.slice(6) : spec, context);`;
register(`data:text/javascript,${encodeURIComponent(hook)}`);

const { buildBatches } = await import('../../src/web/js/backlog/model.js');
const { progressOf } = await import('../../src/web/js/backlog/progress.js');

const order = (id, waits = []) => ({ ...outputs.plan.orders[0], id, waits, touches: [`Sources/${id}.swift`] });
// a chain: b waits on a, c on b, d on c
const record = { stage: { plan: { ...outputs.plan, orders: [order('a'), order('b', ['a']), order('c', ['b']), order('d', ['c'])] } }, orders: {} };
const settings = (build = {}) => ({ playbook: { inflight: 1 }, routing: { default: { provider: 'claude' }, build } });

test('orders grouped per call make one step per group, as the server builds them', () => {
  const one = buildBatches(record, settings());
  assert.deepEqual(one.batches, [['a'], ['b'], ['c'], ['d']]);
  assert.equal(one.oneCall, false);
  const grouped = buildBatches(record, settings({ group: 3 }));
  assert.deepEqual(grouped.batches, [['a', 'b', 'c'], ['d']], 'routing.build.group 3: three orders in a row per call');
  assert.equal(grouped.oneCall, true);
  assert.deepEqual(grouped.steps, [[['a', 'b', 'c']], [['d']]], 'each step lists its calls');
  assert.equal(buildBatches(record, settings({ mode: 'single' })).oneCall, true);
});

test('a running build counts the agent calls at work, not the work orders they hold', () => {
  const plan = (calls) => ({ type: 'status', stage: 'build', build: { steps: [['a', 'b', 'c'], ['d']], left: [], ...(calls ? { calls } : {}) } });
  const ended = (orders) => ({ type: 'usage', stage: 'build', orders, entry: { ok: true } });
  assert.equal(progressOf([plan([1, 1])]).calls, 1, 'three orders in one call: one agent');
  assert.equal(progressOf([plan([1, 1]), ended(['a', 'b', 'c'])]).calls, 1);
  assert.equal(progressOf([plan([3, 1])]).calls, 3, 'each order its own call: three agents');
  assert.equal(progressOf([plan([3, 1]), ended(['a'])]).calls, 2);
  assert.equal(progressOf([plan()]).calls, 3, 'a build that does not say its calls counts orders, as before');
});
