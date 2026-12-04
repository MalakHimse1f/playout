// The calls a build makes, step by step. The server runs them (src/server/build.js) and the build dialog shows
// them (src/web/js/backlog/model.js), so both come from here.
//
// A step is a list of calls that run side by side; steps run one after the other. A call is a list of work order
// ids that one agent builds together. Who builds each order (the lead, or a builder the lead picked) splits calls:
// one call is always one agent.

import { blockers } from './plan.js';

export const BUILD_MODES = ['per-order', 'waves', 'single'];

const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/** Every order each order waits for, directly or through others: id → Set of ids. */
function ancestorsOf(orders) {
  const after = blockers(orders);
  const memo = new Map();
  const walk = (id, seen = new Set()) => {
    if (memo.has(id)) return memo.get(id);
    const all = new Set();
    for (const b of after.get(id) ?? []) {
      if (seen.has(b.id)) continue;
      all.add(b.id);
      for (const a of walk(b.id, new Set([...seen, id]))) all.add(a);
    }
    memo.set(id, all);
    return all;
  };
  for (const o of orders) walk(o.id);
  return memo;
}

/**
 * The orders in an order an agent can take them, with each agent's orders kept together where nothing they wait
 * for stands between. Without builders it is the schedule's own order.
 */
function byAgent(list, agentOf, ancestors) {
  const inBuild = new Set(list);
  const placed = new Set();
  const out = [];
  let last = null;
  while (out.length < list.length) {
    const ready = list.filter((id) => !placed.has(id) && [...(ancestors.get(id) ?? [])].every((a) => !inBuild.has(a) || placed.has(a)));
    const next = ready.find((id) => agentOf(id) === last) ?? ready[0];
    placed.add(next);
    out.push(next);
    last = agentOf(next);
  }
  return out;
}

/** Runs of orders in a row that one agent builds, each run cut at `cap` orders. */
function runs(list, agentOf, cap) {
  const calls = [];
  for (const id of list) {
    const call = calls.at(-1);
    if (call && agentOf(call[0]) === agentOf(id) && call.length < cap) call.push(id);
    else calls.push([id]);
  }
  return calls;
}

/** Calls in a row put side by side, up to `atOnce` a step, while none waits for another or shares a file with it. */
function pack(calls, atOnce, ancestors) {
  const steps = [];
  for (const call of calls) {
    const step = steps.at(-1);
    const inStep = new Set(step?.flat() ?? []);
    const free = step && step.length < atOnce && call.every((id) => ![...(ancestors.get(id) ?? [])].some((a) => inStep.has(a)));
    if (free) step.push(call);
    else steps.push([call]);
  }
  return steps;
}

/**
 * The steps of a build.
 * - per-order: each order is its own call; up to `atOnce` orders of a wave side by side.
 * - group above 1 (per-order mode): up to `group` orders in a row share a call; calls that do not wait on each
 *   other run side by side, up to `atOnce`.
 * - waves: each wave is one call per agent.
 * - single: one call per agent for everything; calls that do not wait on each other run side by side.
 * @param {{ orders: object[], waves: string[][], mode?: string, group?: number, atOnce?: number, agentOf?: (id: string) => number }} p
 *   `orders` is the whole plan, `waves` the schedule's waves holding only what this build makes, `agentOf` who
 *   builds each order (0 is the lead).
 * @returns {string[][][]} steps → calls → order ids
 */
export function buildSteps({ orders, waves, mode = 'per-order', group = 1, atOnce = 1, agentOf = () => 0 }) {
  const cap = Math.max(1, Math.floor(Number(atOnce) || 1));
  const size = Math.max(1, Math.floor(Number(group) || 1));
  const live = waves.filter((w) => w.length);
  if (!live.length) return [];
  const ancestors = ancestorsOf(orders);
  if (mode === 'waves') return live.flatMap((wave) => chunks(runs(byAgent(wave, agentOf, ancestors), agentOf, Infinity), cap));
  if (mode === 'single' || size > 1) {
    const list = byAgent(live.flat(), agentOf, ancestors);
    return pack(runs(list, agentOf, mode === 'single' ? Infinity : size), cap, ancestors);
  }
  return live.flatMap((wave) => chunks(wave, cap).map((step) => step.map((id) => [id])));
}

/** Whether a call can hold more than one order in this mode. */
export const sharesCalls = (mode = 'per-order', group = 1) => mode !== 'per-order' || Math.floor(Number(group) || 1) > 1;
