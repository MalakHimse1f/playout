// Compare each open version to main using the same record operation that would settle it.
import { allDecisions, given, path, planOrders, Refused, scenarios, settle, slicePath, totals } from './record.js';
import { schedule } from './plan.js';

function replay(record, comment, version) {
  const seat = { by: version.author ?? 'Branch preview', seat: 'product', at: record.updated };
  const backed = {
    ...comment,
    backing: { product: version.id, engineering: version.id },
    backedBy: { product: seat.by, engineering: seat.by },
  };
  return settle({ ...record, comments: record.comments.map((c) => c.id === comment.id ? backed : c) }, comment.id, seat).record;
}

// Forecast slice 1 from its current scenario costs. Keep the plan's known work, dependencies and touch areas.
function forecast(record, settings, now, decisions) {
  const scenarioIds = new Set(now.map((s) => s.id));
  const existing = planOrders(record).filter((order) => !order.scenario || scenarioIds.has(order.scenario));
  const orders = new Map(existing.filter((o) => o.scenario).map((o) => [o.scenario, o]));
  const estimates = existing.filter((o) => !o.scenario);
  const notes = (record.stage.plan?.notes ?? []).join('\n').toLowerCase();
  const named = new Set(notes.split(/[^a-z0-9-]+/));
  const addedBy = new Map();
  for (const scenario of now) {
    const option = decisions.get(scenario.id)?.options.find((o) => o.id === scenario.option);
    for (const effect of option?.effects ?? []) {
      if (effect.t !== 'adds') continue;
      if (!addedBy.has(effect.d)) addedBy.set(effect.d, []);
      addedBy.get(effect.d).push(scenario.id);
    }
  }
  const orderIds = new Map();

  for (const scenario of now) {
    const order = orders.get(scenario.id);
    const { id, title, cost } = scenario;
    if (!order && (!cost.n || notes.includes(title.toLowerCase()) || named.has(id.toLowerCase()))) continue;
    const refs = (decisions.get(id)?.needs ?? []).map((need) => need.ref);
    const waits = [...new Set([...refs, ...(addedBy.get(id) ?? [])])].map((ref) => orderIds.get(ref)).filter(Boolean);
    const estimate = order ? { ...order, est: cost.n }
      : { id: `branch:${id}`, est: cost.n, owner: 'agent', touches: [], waits };
    estimates.push(estimate);
    orderIds.set(id, estimate.id);
  }

  const ids = new Set(estimates.map((o) => o.id));
  // Preserve the plan's order as the tie-break for shared-file dependencies.
  const rank = new Map(existing.map((order, i) => [order.id, i]));
  const active = estimates.sort((a, b) => (rank.get(a.id) ?? rank.size) - (rank.get(b.id) ?? rank.size))
    .map((o) => ({ ...o, waits: o.waits.filter((id) => ids.has(id)) }));
  return { orders: active.length, duration: schedule(active, { inflight: settings.playbook?.inflight }).days };
}

function snapshot(record, settings) {
  const decisions = new Map(allDecisions(record).map((d) => [d.id, d]));
  const now = scenarios(record, 1);
  const inSlice = (items) => new Map(items.map((s) => [s.id, s]));
  const first = inSlice(now);
  const later = inSlice(scenarios(record, 2));
  const active = new Set([...path(record), ...slicePath(record, 1)].map((d) => d.id));
  const steps = new Map();
  for (const [id, decision] of decisions) {
    if (!active.has(id)) continue;
    const slice1 = first.get(id) ?? null;
    const slice2 = later.get(id) ?? null;
    const option = (slice1 ?? slice2)?.option;
    steps.set(id, {
      decision,
      slice1,
      slice2,
      option: decision.options.find((o) => o.id === option) ?? null,
      given: (slice1 ?? slice2)?.given ?? given(record, decision),
    });
  }
  return { record, steps, stats: { ...totals(record, settings), ...forecast(record, settings, now, decisions) } };
}

function changed(before, after) {
  if (!before) return 'added';
  if (!after) return 'dropped';
  if (before.option && !after.option) return 'reopened';
  if ((before.slice2 ?? before.slice1)?.option !== (after.slice2 ?? after.slice1)?.option) return 'choice';
  if (before.slice1?.option !== after.slice1?.option || before.slice2?.option !== after.slice2?.option) return 'slice';
  if (before.given !== after.given || before.slice2?.given !== after.slice2?.given) return 'given';
  if (before.slice1?.cost.n !== after.slice1?.cost.n || before.slice2?.cost.n !== after.slice2?.cost.n) return 'cost';
  return null;
}

/** One column per open version. Version IDs are local to a comment. */
export function branchBoard(record, settings = {}) {
  const open = record.comments.filter((comment) => comment.state === 'open');
  const main = snapshot(record, settings);
  const ordered = allDecisions(record);
  const order = new Map(ordered.map((d, i) => [d.id, i]));
  const versions = open.flatMap((comment) => comment.versions.map((version) => {
    const key = JSON.stringify([comment.id, version.id]);
    try {
      const column = snapshot(replay(record, comment, version), settings);
      const changes = new Map();
      for (const { id } of ordered) {
        const before = main.steps.get(id);
        const after = column.steps.get(id);
        if (before || after) changes.set(id, changed(before, after));
      }
      return { key, comment, version, ...column, changes };
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      return { key, comment, version, error: error.message };
    }
  })).sort((a, b) => (order.get(b.version.decision) ?? -1) - (order.get(a.version.decision) ?? -1));
  const forks = new Set(versions.map((column) => column.version.decision));
  const rows = ordered.filter(({ id }) => forks.has(id) || main.steps.has(id) || versions.some((column) => column.steps?.has(id)));
  return { main, versions, rows, open };
}
