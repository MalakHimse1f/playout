// The calls a build makes: builders split calls by agent in every mode, and "at once" caps what runs side by side.
import assert from 'node:assert/strict';
import test from 'node:test';

import { buildSteps } from '../../src/core/build-steps.js';
import { schedule } from '../../src/core/plan.js';

const order = (id, waits = [], touches = [`Sources/${id}.swift`]) => ({ id, title: id, waits, touches, est: 1, owner: 'agent' });
const stepsOf = (orders, options) => buildSteps({ orders, waves: schedule(orders, { inflight: options.atOnce ?? 1 }).waves, ...options });

// two chains: a then b then c, and x then y; z on its own
const orders = [order('a'), order('b', ['a']), order('c', ['b']), order('x'), order('y', ['x']), order('z')];

test('one call per order: each wave split by the number at once, as before', () => {
  assert.deepEqual(stepsOf(orders, { atOnce: 2 }), [[['a'], ['x']], [['z']], [['b'], ['y']], [['c']]]);
});

test('grouped calls run side by side up to the number at once, only when they do not wait on each other', () => {
  const chain = [order('a'), order('b', ['a']), order('c', ['b']), order('d', ['c'])];
  assert.deepEqual(stepsOf(chain, { group: 3, atOnce: 1 }), [[['a', 'b', 'c']], [['d']]], 'one at once: groups in a row');
  assert.deepEqual(stepsOf(chain, { group: 3, atOnce: 4 }), [[['a', 'b', 'c']], [['d']]], 'a chain stays one after the other');
  const free = [order('a'), order('b'), order('c'), order('d'), order('e')];
  assert.deepEqual(stepsOf(free, { group: 2, atOnce: 1 }), [[['a', 'b']], [['c', 'd']], [['e']]]);
  assert.deepEqual(stepsOf(free, { group: 2, atOnce: 2 }), [[['a', 'b'], ['c', 'd']], [['e']]]);
  assert.deepEqual(stepsOf(free, { group: 2, atOnce: 3 }), [[['a', 'b'], ['c', 'd'], ['e']]]);
});

test('grouped with builders: each call is one agent, and one agent\'s orders stay together where they can', () => {
  const agent = { a: 0, b: 0, c: 0, x: 1, y: 1, z: 0 };
  const steps = stepsOf(orders, { group: 3, atOnce: 2, agentOf: (id) => agent[id] });
  for (const call of steps.flat()) assert.equal(new Set(call.map((id) => agent[id])).size, 1, `${call} is one agent`);
  assert.deepEqual(steps.flat().flat().sort(), ['a', 'b', 'c', 'x', 'y', 'z']);
  assert.ok(steps.some((step) => step.length === 2), 'the builder works beside the lead');
  assert.ok(steps.every((step) => step.length <= 2), 'never more than two at once');
  // nothing runs before what it waits on
  const at = new Map(steps.flatMap((step, i) => step.flat().map((id) => [id, i])));
  for (const o of orders) for (const w of o.waits) assert.ok(at.get(w) < at.get(o.id) || steps[at.get(o.id)].some((c) => c.includes(w) && c.includes(o.id)), `${o.id} after ${w}`);
});

test('waves and one call for everything: builders get calls of their own', () => {
  const agent = { a: 1, b: 0, c: 0, x: 0, y: 1, z: 1 };
  const agentOf = (id) => agent[id];
  assert.deepEqual(stepsOf(orders, { mode: 'waves', atOnce: 3 }), [[['a', 'x', 'z']], [['b', 'y']], [['c']]], 'without builders one call a wave');
  const waves = stepsOf(orders, { mode: 'waves', atOnce: 3, agentOf });
  assert.deepEqual(waves, [[['a', 'z'], ['x']], [['b'], ['y']], [['c']]]);
  assert.deepEqual(stepsOf(orders, { mode: 'single', atOnce: 3 }), [[['a', 'x', 'z', 'b', 'y', 'c']]]);
  const single = stepsOf(orders, { mode: 'single', atOnce: 3, agentOf });
  for (const call of single.flat()) assert.equal(new Set(call.map(agentOf)).size, 1);
});
