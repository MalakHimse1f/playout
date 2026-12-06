// The backlog as data: every work order with what the plan works out about it, its state right now,
// the views and groups of the list, and the state of the slice. Nothing here touches the page.

import * as R from '/core/record.js';
import { blockers, schedule } from '/core/plan.js';
import { buildSteps, sharesCalls } from '/core/build-steps.js';
import { formatMinutes, isAgentTime } from '/core/sizing.js';
import { verdictState } from '/core/verdicts.js';
import { featureKey } from '/core/handoff.js';

export const DEFAULT_INFLIGHT = 2;

const round = (n) => Math.round(n * 100) / 100;

/** "1.25", "10", "8.75". */
export const num = (n) => String(round(Number(n) || 0));

/** The unit as written after a number: "d" for days, "min" for agent time, else the unit's own word. */
export const unitShort = (settings) => (isAgentTime(settings) ? 'min' : (settings?.unit ?? 'days') === 'days' ? 'd' : settings.unit);
export const unitWord = (settings, n) => {
  const unit = settings?.unit ?? 'days';
  if (isAgentTime(unit)) return 'min';
  return Number(n) === 1 ? unit.replace(/s$/, '') : unit;
};
export const amount = (settings, n) => (isAgentTime(settings) ? formatMinutes(Number(n)) : `${num(n)} ${unitWord(settings, n)}`);

export { featureKey };

export const inflightOf = (settings) => Math.max(1, settings?.playbook?.inflight ?? DEFAULT_INFLIGHT);

/**
 * Which of these orders an agent leaves alone: a person's, one with a question, with `held` a held one,
 * and all that wait on them (as build.js does).
 */
export function leftForPeople(orders, record, held) {
  const stored = (o) => record.orders[o.id]?.state;
  const stops = (o) => stored(o) === 'question' || (held && stored(o) === 'held') || o.owner === 'person';
  const left = new Set(orders.filter(stops).map((o) => o.id));
  for (let grew = true; grew;) {
    grew = false;
    for (const order of orders) {
      if (!left.has(order.id) && order.waits.some((id) => left.has(id))) { left.add(order.id); grew = true; }
    }
  }
  return left;
}

/**
 * The calls a build of `wanted` (null: every open order) will make, as build.js plans them:
 * a list of batches run one after the other, each a list of order ids run side by side.
 */
export function buildBatches(record, settings, wanted = null) {
  const orders = R.planOrders(record);
  if (!orders.length) return { batches: [], left: [] };
  const seen = wanted
    ? { ...record, orders: { ...record.orders, ...Object.fromEntries(orders.filter((o) => !wanted.includes(o.id)).map((o) => [o.id, { state: 'done' }])) } }
    : record;
  const done = new Set(orders.filter((o) => seen.orders[o.id]?.state === 'done').map((o) => o.id));
  const left = leftForPeople(orders.filter((o) => !done.has(o.id)), seen, !wanted);
  const inflight = inflightOf(settings);
  const waves = schedule(orders, { inflight }).waves.map((w) => w.filter((id) => !done.has(id) && !left.has(id))).filter((w) => w.length);
  const route = { ...settings?.routing?.default, ...settings?.routing?.build };
  const mode = route.mode ?? 'per-order';
  const group = Math.max(1, Math.floor(Number(route.group) || 1));
  // the calls the server makes (core/build-steps.js), before the lead has said who builds what
  const steps = buildSteps({ orders, waves, mode, group, atOnce: inflight });
  return { batches: steps.map((step) => step.flat()), steps, left: [...left], mode, group, oneCall: sharesCalls(mode, group) };
}

/** The plan's open questions: notes it left for a person to answer, which no work order carries. */
export const planQuestions = (record) => R.assumedNotes(record, ['plan'])
  .filter((note) => /^open question\b/i.test(note))
  .map((note) => note.replace(/^open question\b[\s:.,-]*/i, '').replace(/^\p{Ll}/u, (c) => c.toUpperCase()));

/**
 * Everything the step shows about the plan. `live` is the running build (live.js) or null.
 * Returns null when there is no plan.
 */
export function backlogModel(view, settings = {}, live = null) {
  const record = view?.record;
  const orders = record?.stage?.plan?.orders;
  if (!orders?.length) return null;
  const inflight = inflightOf(settings);
  let plan, after;
  try {
    plan = schedule(orders, { inflight });
    after = blockers(orders);
  } catch (error) {
    return { broken: error.message };
  }
  const key = featureKey(record.title);
  const slice1 = view.scenarios[1] ?? [];
  const byScenario = new Map(slice1.map((s) => [s.id, s]));
  const decisions = new Map(view.decisions.map((d) => [d.id, d]));
  const optionName = (decisionId, optionId) => decisions.get(decisionId)?.options.find((o) => o.id === optionId)?.name ?? null;
  const signoff = settings.playbook?.signoff;

  // everything an order stands on, directly or not
  const closure = new Map();
  const standsOn = (id) => {
    if (closure.has(id)) return closure.get(id);
    const seen = new Set();
    closure.set(id, seen);
    for (const b of after.get(id)) { seen.add(b.id); for (const x of standsOn(b.id)) seen.add(x); }
    return seen;
  };
  orders.forEach((o) => standsOn(o.id));

  const items = orders.map((order, i) => {
    const scenario = byScenario.get(order.scenario) ?? null;
    const row = plan.rows.find((r) => r.id === order.id);
    const stored = record.orders[order.id] ?? { state: 'draft' };
    const flags = (scenario?.flags ?? []).filter((f) => f === 'release' || !signoff || signoff.includes(f));
    return {
      id: order.id,
      order,
      n: i + 1,
      key: `${key}-${i + 1}`,
      scenario,
      decision: scenario && scenario.kind !== 'settled' ? scenario.id : null,
      choice: scenario?.option ? optionName(scenario.id, scenario.option) : null,
      gone: Boolean(order.scenario && !scenario),
      start: row.start,
      end: row.end,
      lane: row.lane,
      wave: plan.waves.findIndex((w) => w.includes(order.id)) + 1,
      blockedBy: after.get(order.id),
      stored: stored.state ?? 'draft',
      question: stored.state === 'question' ? stored.question : null,
      engineer: stored.state === 'question' && stored.kind === 'engineering' ? stored.owner : null,
      // the question is a comment too, and is shown as the question
      comments: R.orderComments(record, order).filter((c) => !(c.on.kind === 'order' && c.text === stored.question)),
      person: order.owner === 'person',
      personBecause: order.owner !== 'person' ? null : flags.length ? `it touches ${flags.join(', ')}` : 'the plan gives it to a person',
      parallel: orders.filter((o) => o.id !== order.id && !closure.get(order.id).has(o.id) && !closure.get(o.id).has(order.id)).map((o) => o.id),
    };
  });
  const byId = new Map(items.map((x) => [x.id, x]));
  // After a build each scenario gets a verdict; a built order is done only when its scenario is met or accepted.
  const vs = verdictState(record);
  const shownOf = new Map(vs.items.map((x) => [x.id, x.shown]));
  const AFTER = { missed: 'missed', unknown: 'unknown', none: 'checking' };

  for (const item of items) {
    item.openBlockers = item.blockedBy.filter((b) => byId.get(b.id).stored !== 'done');
    item.askedUpstream = [...closure.get(item.id)].filter((id) => byId.get(id).stored === 'question');
    item.unbuiltBefore = items.filter((x) => closure.get(item.id).has(x.id) && x.stored !== 'done').map((x) => x.id);
    const during = live?.orders?.get(item.id) ?? null;
    let state;
    if (item.stored === 'done') state = AFTER[shownOf.get(item.order.scenario)] ?? 'done';
    else if (item.stored === 'question') state = 'question';
    else if (during) state = during;
    else if (item.stored === 'held') state = 'held';
    else state = item.openBlockers.length ? 'waiting' : 'ready';
    item.state = state;
    item.verdict = item.order.scenario ? shownOf.get(item.order.scenario) ?? null : null;
    item.live = Boolean(during);
  }

  const sum = round(orders.reduce((n, o) => n + o.est, 0));
  const daysAt = (n) => schedule(orders, { inflight: n }).days;
  const shortest = daysAt(orders.length);
  const more = daysAt(inflight + 1);

  // the longest chain: what no amount of parallel work can shorten
  const longest = new Map();
  const chainTo = (id) => {
    if (longest.has(id)) return longest.get(id);
    let best = { days: 0, ids: [] };
    for (const b of after.get(id)) { const c = chainTo(b.id); if (c.days > best.days) best = c; }
    const mine = { days: round(best.days + byId.get(id).order.est), ids: [...best.ids, id] };
    longest.set(id, mine);
    return mine;
  };
  const chain = orders.map((o) => chainTo(o.id)).reduce((a, b) => (b.days > a.days ? b : a), { days: 0, ids: [] });

  const without = slice1.filter((s) => !orders.some((o) => o.scenario === s.id));
  const slice2 = (view.scenarios[2] ?? []).map((s) => ({ ...s, choice: optionName(s.id, s.option) }));
  const counts = {};
  for (const item of items) counts[item.state] = (counts[item.state] ?? 0) + 1;

  return {
    key, items, byId, plan, inflight, sum,
    days: plan.days,
    saved: round(sum - plan.days),
    moreSaves: round(plan.days - more),
    shortest, chain,
    without, slice2, counts,
    n: R.sliceNumber(record),
    // built, whatever the verdict says; `verdicts` says whether built is finished
    done: items.filter((x) => x.stored === 'done').length,
    verdicts: vs,
    questions: items.filter((x) => x.state === 'question'),
    planQuestions: planQuestions(record),
    slice: sliceState(record, view, items),
    specVersion: view.specVersion,
  };
}

/** The slice as a parent item: its state in a few words, one sentence, and what the ready check still wants. */
export function sliceState(record, view, items = []) {
  const questions = items.filter((x) => x.stored === 'question');
  const failing = (view.ready ?? []).filter((l) => !l.pass);
  const built = items.length > 0 && items.every((x) => x.stored === 'done');
  const h = record.handoff;
  const released = Boolean(h && (h.accepted || h.released));
  let id, label;
  if (questions.length) [id, label] = ['question', 'Question open'];
  else if (built) {
    const vs = verdictState(record);
    [id, label] = ['built', vs.signoff ? 'Signed off' : vs.finished ? 'Built and checked' : 'Built, not finished'];
  }
  else if (!h) [id, label] = failing.length ? ['drafted', 'Drafted'] : ['ready', 'Ready to hand off'];
  else if (released) [id, label] = ['released', 'Released'];
  else [id, label] = ['waiting', 'Waiting for engineering'];
  return { id, label, failing, handoff: h, released, built };
}

// ---------- views ----------

export const VIEWS = [
  { id: 'all', label: 'All work', group: 'Work', test: () => true },
  { id: 'ready', label: 'Ready now', group: 'Work', test: (x) => x.state === 'ready' },
  { id: 'waiting', label: 'Waiting', group: 'Work', test: (x) => ['waiting', 'queued', 'held'].includes(x.state) },
  { id: 'person', label: 'A person first', group: 'Work', test: (x) => x.person },
  { id: 'agent', label: 'Agent-ready', group: 'Work', test: (x) => !x.person },
  { id: 'questions', label: 'Questions', group: 'Work', test: (x) => x.state === 'question' },
  { id: 'slice2', label: 'Next slice', group: 'Later', test: () => false },
  { id: 'review', label: 'Review', group: 'Build', page: true },
  { id: 'runs', label: 'Runs and cost', group: 'Build', page: true },
];
/** A view's name: the later slice is named by its number, the one after the current slice `n`; with no record, by no number. */
export const viewLabel = (v, n) => (v.id === 'slice2' && n ? `Slice ${n + 1}` : v.label);

export const viewById = (id) => VIEWS.find((v) => v.id === id) ?? VIEWS[0];

export function viewCount(model, id) {
  if (!model) return null;
  if (id === 'slice2') return model.slice2.length;
  const v = viewById(id);
  if (v.page) return null;
  return model.items.filter(v.test).length + (id === 'questions' ? model.planQuestions.length : 0);
}

// ---------- states and groups ----------

export const STATES = {
  question: { name: 'Question', group: 'Question open', note: 'an agent asked; product answers' },
  inflight: { name: 'In flight', group: 'In flight', note: 'an agent is building it' },
  failed: { name: 'Stopped', group: 'Stopped', note: 'the last build did not finish it' },
  ready: { name: 'Ready', group: 'Ready now', note: 'nothing it waits for is open' },
  queued: { name: 'Queued', group: 'In this build', note: 'waits for its turn' },
  waiting: { name: 'Waiting', group: 'Waiting', note: 'on another work order' },
  held: { name: 'Held', group: 'Held', note: 'not to be started yet' },
  missed: { name: 'Missed', group: 'Missed the spec', note: 'built, but the scenario is not met' },
  unknown: { name: 'Look at it', group: 'Could not be checked', note: 'a person looks at the evidence' },
  checking: { name: 'Built', group: 'Built, not checked', note: 'waits for the review' },
  done: { name: 'Done', group: 'Done', note: 'built and meets the spec' },
};
const STATE_ORDER = ['question', 'missed', 'unknown', 'inflight', 'failed', 'ready', 'queued', 'waiting', 'held', 'checking', 'done'];

/** Built, whatever the review said of it. */
export const isBuilt = (item) => item.stored === 'done';

export const GROUPINGS = [{ id: 'state', label: 'State' }, { id: 'wave', label: 'Order' }, { id: 'who', label: 'Who' }];

/** Who answers the open questions: product, or the engineer an engineering stop waits on. */
function questionNote(items) {
  const engineers = [...new Set(items.map((x) => x.engineer).filter(Boolean))].join(', ');
  if (!engineers) return STATES.question.note;
  return items.every((x) => x.engineer) ? `waits on ${engineers}` : `${STATES.question.note}; engineering stops wait on ${engineers}`;
}

/** The rows of a view, in groups: [{ id, title, note, state?, items }]. */
export function groupsOf(model, viewId, by) {
  const shown = model.items.filter(viewById(viewId).test);
  if (by === 'wave') {
    return model.plan.waves.map((ids, i) => ({
      id: `wave-${i + 1}`,
      title: `Wave ${i + 1}`,
      note: i === 0 ? 'can start first' : `after wave ${i}`,
      items: shown.filter((x) => ids.includes(x.id)),
    })).filter((g) => g.items.length);
  }
  if (by === 'who') {
    return [
      { id: 'who-agent', title: 'A coding agent', note: 'agent-ready', items: shown.filter((x) => !x.person) },
      { id: 'who-person', title: 'A person first', note: 'a build leaves these to a person', items: shown.filter((x) => x.person) },
    ].filter((g) => g.items.length);
  }
  return STATE_ORDER.map((s) => {
    const items = shown.filter((x) => x.state === s).sort((a, b) => a.start - b.start || a.n - b.n);
    return { id: `state-${s}`, title: STATES[s].group, note: s === 'question' ? questionNote(items) : STATES[s].note, state: s, items };
  }).filter((g) => g.items.length);
}

/**
 * PL-528: the rows of a view grouped by the backlog item they come from, in the order the items were written. An
 * order builds a scenario of one item; an order that lays a foundation goes with the first item whose orders wait on
 * it. Orders no item claims are listed last, so none is hidden. An item with no order yet keeps its group, with why.
 */
export function itemGroups(model, viewId, written) {
  const shown = model.items.filter(viewById(viewId).test);
  const owner = new Map();
  for (const w of written) for (const x of model.items) if (!owner.has(x.id) && x.order.scenario && (w.scenarios ?? []).includes(x.order.scenario)) owner.set(x.id, w.item);
  for (const x of model.items) {
    if (owner.has(x.id)) continue;
    const first = model.items.find((y) => owner.has(y.id) && (y.order.waits ?? []).includes(x.id));
    if (first) owner.set(x.id, owner.get(first.id));
  }
  const groups = written.map((w) => ({
    id: `item-${w.item}`,
    title: `${w.item} ${w.title}`,
    note: [w.status ?? 'not in the backlog', w.waits?.length ? `waits on ${w.waits.join(', ')}` : null].filter(Boolean).join(' · '),
    items: shown.filter((x) => owner.get(x.id) === w.item),
    empty: model.items.some((x) => owner.get(x.id) === w.item) ? 'None in this view.' : 'No work orders yet. Its scenarios are planned when it is the slice being built.',
  }));
  const rest = shown.filter((x) => !owner.has(x.id));
  if (rest.length) groups.push({ id: 'item-none', title: 'In no backlog item', note: 'a scenario no written item builds', items: rest });
  return groups;
}

/**
 * Why an order waits for one of its blockers, in words. `file` null means the plan names it:
 * the order's Given is what that order leaves behind.
 */
export function waitReason(model, item, blocker) {
  const other = model.byId.get(blocker.id);
  if (blocker.file) return { kind: 'file', text: 'Both change the same file, so they run one after the other.', file: blocker.file };
  if (other.order.kind === 'enabling') return { kind: 'enabling', text: 'It builds on the foundation this order lays.' };
  return {
    kind: 'then',
    text: 'Its Given is what that order leaves behind.',
    then: other.scenario?.then ?? null,
  };
}

/** What an order needs before an agent can build it now: unfinished prerequisites in order, or why it cannot. */
export function buildSet(model, ids) {
  const wanted = new Set();
  for (const id of ids) {
    const item = model.byId.get(id);
    if (!item || item.stored === 'done') continue;
    wanted.add(id);
    for (const before of item.unbuiltBefore) wanted.add(before);
  }
  const all = model.items.filter((x) => wanted.has(x.id));
  const stop = all.filter((x) => x.person || x.stored === 'question' || x.stored === 'held');
  const blocked = new Set(stop.map((x) => x.id));
  const orders = all.filter((x) => !blocked.has(x.id) && !x.unbuiltBefore.some((id) => blocked.has(id)));
  return {
    orders,
    added: orders.filter((x) => !ids.includes(x.id)),
    stop,
    left: all.filter((x) => !orders.includes(x)),
  };
}

/** Why one order cannot be built by an agent, or null. */
export function whyNotBuild(model, item) {
  if (item.stored === 'done') return 'It is done.';
  if (item.person) return 'A person starts this one. A build leaves it and what waits for it.';
  if (item.stored === 'question') return 'It has an open question. Settle it first.';
  if (item.stored === 'held') return item.askedUpstream.length ? `It waits on a question on ${item.askedUpstream.map((id) => model.byId.get(id).key).join(', ')}.` : 'It is held. Release it first.';
  const set = buildSet(model, [item.id]);
  if (!set.orders.some((x) => x.id === item.id)) {
    const first = set.stop[0];
    return `It waits for ${first.key}, which ${first.person ? 'a person starts' : first.stored === 'question' ? 'has an open question' : 'is held'}.`;
  }
  return null;
}

/** What "Build all" will build. It names no order, so the server leaves the held ones and what waits on them. */
export const openOrders = (model) => buildSet(model, model.items.filter((x) => x.stored !== 'done').map((x) => x.id));
