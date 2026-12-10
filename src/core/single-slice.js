// One scenario: the short route for a fix or a small improvement, and the build gap that opens one.
// Pure ESM, no Node APIs: the server, the CLI, the stage checks and the browser all read the same rules.
//
// A one-scenario record is `brief.mode: "single"` (record.js `briefMode`). It skips Scope (record.js
// `effectiveSteps`), keeps every other gate, and must come to exactly one observable Given/When/Then:
// one decision or one scenario by convention, no second branch, no later slice, one scenario work order and
// no enabling order. Anything bigger is offered the full feature path, never cut or converted silently.

import { holds } from './seats.js';
import {
  Refused, allDecisions, briefMode, briefOrigin, conventionLines, optionSizing, optionView, path, planOrders,
  registerReadyCheck, scenarios, specVersion, totals, unregisterReadyCheck,
} from './record.js';
import { registerStageCheck, unregisterStageCheck } from './validate.js';
import { formatMinutes, isAgentTime } from './sizing.js';

export const SINGLE_CHECK_ID = 'single-slice';
export const SINGLE_LABEL = 'One scenario';

/** Sizes that may take the one-scenario route. A fix takes it by default; an improvement when asked. */
export const SINGLE_SIZES = Object.freeze(['fix', 'improvement']);

/** The route a new record of this size starts on when the person picks nothing. */
export const defaultMode = (size) => (size === 'fix' ? 'single' : 'standard');

/** True when the person can choose between the one-scenario route and the full path for this size. */
export const offersSingle = (size) => SINGLE_SIZES.includes(size);

/** The mode to store for a new record: never single for a feature, single by default for a fix. */
export function modeFor(size, chosen) {
  if (!offersSingle(size)) return 'standard';
  if (chosen === 'single' || chosen === 'standard') return chosen;
  return defaultMode(size);
}

export const isSingle = (record) => briefMode(record) === 'single';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const round = (n) => Math.round(n * 100) / 100;

/** Decisions a choice on the path brought in: a second branch in a one-scenario record. */
function addedOnPath(record, onPath) {
  const ids = new Set(onPath.map((d) => d.id));
  const added = new Set();
  for (const d of allDecisions(record)) {
    const picked = record.choices?.[d.id]?.option;
    for (const option of d.options ?? []) {
      if (option.id !== picked) continue;
      for (const effect of option.effects ?? []) if (effect?.t === 'adds' && ids.has(effect.d)) added.add(effect.d);
    }
  }
  return onPath.filter((d) => added.has(d.id));
}

/**
 * What a one-scenario record holds, counted as scenario rows, not decisions: every decision on the path
 * (decided or not), every scenario by convention, anything moved to a later slice, and the plan's orders.
 */
export function singleShape(record) {
  const decided = Boolean(record?.stage?.decisions);
  const onPath = decided ? path(record) : [];
  const later = onPath.filter((d) => record.slice?.[d.id] === 2);
  const now = onPath.filter((d) => record.slice?.[d.id] !== 2);
  const conventions = decided ? conventionLines(record) : [];
  const added = decided ? addedOnPath(record, onPath) : [];
  const orders = planOrders(record);
  const enabling = orders.filter((o) => o.kind === 'enabling');
  const scenarioOrders = orders.filter((o) => o.kind !== 'enabling');
  const rows = now.length + conventions.length;
  const problems = [];
  if (!decided) problems.push('There is no scenario yet');
  else if (rows === 0 && !later.length) problems.push('There is no scenario yet');
  if (now.length > 1) problems.push(`${plural(now.length, 'decision')} in this slice. One scenario allows one`);
  if (conventions.length && rows > 1) {
    problems.push(`${plural(conventions.length, 'scenario')} by convention ${conventions.length === 1 ? 'adds' : 'add'} a second scenario. Put conventions in the supporting notes`);
  }
  for (const d of added) problems.push(`"${d.title}" opens a second branch`);
  if (later.length) problems.push(`${plural(later.length, 'decision')} in a later slice. A one-scenario change ships whole`);
  if (enabling.length) problems.push(`${plural(enabling.length, 'enabling order')}. Fold that work into the scenario order and its price`);
  if (scenarioOrders.length > 1) problems.push(`${plural(scenarioOrders.length, 'scenario order')}. One scenario has one`);
  return {
    rows,
    decisions: now.length,
    conventions: conventions.length,
    added: added.map((d) => d.id),
    later: later.length,
    enabling: enabling.length,
    scenarioOrders: scenarioOrders.length,
    planned: orders.length > 0,
    ok: problems.length === 0,
    problems,
    /** More work turned up than one scenario holds: the time to offer the full feature path. */
    outgrown: now.length > 1 || (conventions.length > 0 && rows > 1) || added.length > 0 || later.length > 0,
  };
}

/** The ready-check line for a one-scenario record. Nothing for any other record. */
export function singleReadyLines(record) {
  if (!isSingle(record)) return [];
  const shape = singleShape(record);
  return [{
    id: SINGLE_CHECK_ID,
    label: 'Exactly one scenario',
    pass: shape.ok,
    detail: shape.ok
      ? `One observable scenario${shape.planned ? ', one work order' : ''}`
      : `${shape.problems.join('; ')}${shape.outgrown ? '. Use the full feature path to keep the extra work' : ''}`,
  }];
}

// ---------- sizes: one agent's time or the project's unit, never assumed to be days ----------

/** An amount in its own unit: "about 12 min" for agent time, "2 points" or "3 days" otherwise. */
export function formatAmount(n, unit, { about = true } = {}) {
  if (n === null || n === undefined || !Number.isFinite(n)) return 'Not priced';
  if (isAgentTime(unit)) return formatMinutes(n, { about });
  const value = round(n);
  const name = unit || 'days';
  return `${value} ${value === 1 && name.endsWith('s') ? name.slice(0, -1) : name}`;
}

/** The price of one option of the single decision, in the unit totals() uses for this project. */
export function optionPrice(record, decision, option, project = {}) {
  const unit = project?.unit ?? 'days';
  if (isAgentTime(unit)) {
    const est = optionSizing(record, decision, option, project);
    return { n: est.minutes.n, unit, label: formatAmount(est.minutes.n, unit) };
  }
  const n = optionView(record, decision, option).cost.n;
  return { n, unit, label: formatAmount(n, unit) };
}

/**
 * The single decision with its options and prices, and the slice size against the allowance.
 * `decision` is null before there is one; a scenario by convention stands in when it is the only row.
 */
export function singleSummary(record, project = {}, opts = {}) {
  const t = totals(record, project, opts);
  const now = record?.stage?.decisions ? scenarios(record, 1) : [];
  const onPath = record?.stage?.decisions ? path(record).filter((d) => record.slice?.[d.id] !== 2) : [];
  const decision = onPath[0] ?? null;
  const options = decision ? decision.options.map((o) => ({
    id: o.id,
    name: o.name,
    then: o.then,
    chosen: record.choices?.[decision.id]?.option === o.id,
    proposed: decision.proposed === o.id,
    price: optionPrice(record, decision, o, project),
  })) : [];
  const fits = t.allowance === null || !t.over;
  return {
    decision: decision ? { id: decision.id, title: decision.title, given: decision.given, when: decision.when } : null,
    scenario: now[0] ?? null,
    options,
    unit: t.unit,
    size: { n: t.slice1, label: formatAmount(t.slice1, t.unit) },
    allowance: t.allowance === null ? null : { n: t.allowance, label: formatAmount(t.allowance, t.unit, { about: false }) },
    over: t.over ? { n: t.over, label: formatAmount(t.over, t.unit, { about: false }) } : null,
    fits,
    shape: singleShape(record),
  };
}

/**
 * Why an unattended (`--auto`) run must stop instead of cutting a one-scenario record: it has no later slice
 * to cut to. Returns a sentence, or null when the record is not single or fits the allowance.
 */
export function singleAutoStop(record, project = {}) {
  if (!isSingle(record) || !record?.stage?.decisions) return null;
  const t = totals(record, project);
  if (!t.over) return null;
  return `this one-scenario change is ${formatAmount(t.slice1, t.unit)} against an allowance of ${formatAmount(t.allowance, t.unit, { about: false })}, and a one-scenario change is never cut. Grant an exception, choose a smaller option, or use the full feature path.`;
}

// ---------- the full feature path: explicit, logged, history kept ----------

/** Moves a one-scenario record to the full feature path. Choices, prices and the log are kept. */
export function useFullPath(record, who, why = '') {
  if (!isSingle(record)) throw new Refused('This is already on the full feature path.');
  if (record.handoff) throw new Refused('This one-scenario change is already handed off. Open a new feature for the extra work.');
  if (!holds(who?.seat, ['product', 'lead'])) throw new Refused('Product moves a change to the full feature path.');
  const next = structuredClone(record);
  next.brief.mode = 'standard';
  next.brief.converted = { from: 'single', by: who.by, at: who.at, ...(why?.trim() ? { why: why.trim() } : {}) };
  next.updated = who.at;
  const args = { from: 'single', to: 'standard', ...(why?.trim() ? { why: why.trim() } : {}) };
  return { record: next, log: { at: who.at, by: who.by, seat: who.seat, op: 'full-path', args, before: 'single' } };
}

// ---------- build gaps: three routes, only one of which opens a new slice ----------

export const GAP_CAUSES = Object.freeze([
  Object.freeze({ id: 'uncovered', label: 'No scenario covers this state', act: 'Open one decision', creates: true }),
  Object.freeze({ id: 'differs', label: 'Build differs from the scenario', act: 'Copy a bug report', creates: false }),
  Object.freeze({ id: 'choice', label: 'The existing choice needs changing', act: 'Reopen the choice', creates: false }),
]);

export const gapCause = (id) => GAP_CAUSES.find((c) => c.id === id) ?? null;

/** The spec version an order was released from: the stored hand-off version, else the current one. */
export const releasedVersion = (record) => record?.handoff?.version ?? specVersion(record);

const normal = (text) => String(text ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

// FNV-1a, 32 bits: short, stable, and the same in the server and the browser.
function fnv(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** One key per gap: the same parent, order and state (ignoring case and spacing) always gives the same key. */
export const gapKey = (featureId, orderId, state) => fnv(JSON.stringify([featureId, orderId, normal(state)]));

/** The canonical child id for a gap: a second report of the same gap finds the same feature. */
export function gapChildId(featureId, orderId, state) {
  const base = String(featureId).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'feature';
  return `${base}-gap-${gapKey(featureId, orderId, state).slice(0, 6)}`;
}

const orderOf = (record, orderId) => planOrders(record).find((o) => o.id === orderId) ?? null;
const scenarioOf = (record, order) => (order?.scenario ? scenarios(record, 1).find((s) => s.id === order.scenario) ?? null : null);

/** Text for a tracker bug: the expected Given/When/Then and where it was released. Creates nothing. */
export function gapBugReport(record, orderId, { key, found = '' } = {}) {
  const order = orderOf(record, orderId);
  if (!order) throw new Refused(`There is no work order "${orderId}".`);
  const s = scenarioOf(record, order);
  const lines = [
    `Bug: ${order.title}`,
    '',
    s ? 'Expected (released scenario)' : 'Expected (done lines of the work order)',
    ...(s ? [`Given ${s.given}`, `When ${s.when}`, `Then ${s.then}`] : order.done.map((d) => `- ${d}`)),
    '',
    found.trim() ? `Found: ${found.trim()}` : null,
    `Reference: ${record.title} · work order ${key ?? order.id} · spec version ${releasedVersion(record)}`,
  ];
  return lines.filter((l) => l !== null).join('\n');
}

/** The brief of a new gap's child. Built only from the parent and the named state, so it is the same every time. */
export function gapBrief(record, orderId, state) {
  const order = orderOf(record, orderId);
  const s = scenarioOf(record, order);
  return [
    `# ${String(state).trim()}`,
    '',
    `No scenario covers this state. It was found while building "${order?.title ?? orderId}" for ${record.title} (spec version ${releasedVersion(record)}).`,
    '',
    s ? `The released scenario next to it: Given ${s.given}, when ${s.when}, then ${s.then}.` : null,
    '',
    'Expected behavior: one observable scenario for this state. Conventions and prerequisites go in the supporting notes.',
  ].filter((l) => l !== null).join('\n');
}

/**
 * The owner's request that opens a gap's one-scenario child: POST /api/projects/:p/features/:f/gaps.
 * The request id comes from the gap key, so a second submission replays the first.
 */
export function gapRequest(record, orderId, { state, blocks = false } = {}) {
  const name = String(state ?? '').trim();
  if (!name) throw new Refused('Name the state no scenario covers.');
  if (name.length > 120) throw new Refused('Keep the state to 120 characters.');
  if (!orderOf(record, orderId)) throw new Refused(`There is no work order "${orderId}".`);
  const key = gapKey(record.id, orderId, name);
  return {
    cause: 'uncovered',
    order: orderId,
    state: name,
    blocks: Boolean(blocks),
    requestId: `gap-${key}`,
  };
}

/** The create-feature body for a gap's child, as POST /api/projects/:p/features takes it. */
export function gapChildBody(record, orderId, state) {
  const name = String(state).trim();
  return {
    id: gapChildId(record.id, orderId, name),
    title: name.length > 80 ? `${name.slice(0, 77).trimEnd()}...` : name,
    brief: gapBrief(record, orderId, name),
    size: 'fix',
    mode: 'single',
    origin: { feature: record.id, version: releasedVersion(record), order: orderId },
  };
}

/** True when `child` is the one-scenario child of this parent order. */
export function isGapChildOf(child, featureId, orderId = null) {
  const origin = briefOrigin(child);
  return Boolean(origin && origin.feature === featureId && (orderId === null || origin.order === orderId));
}

/** A child as the parent's order inspector lists it. */
export function gapChildView(child) {
  const origin = briefOrigin(child) ?? {};
  const released = Boolean(child?.handoff && (child.handoff.released || child.handoff.accepted));
  return {
    id: child.id,
    title: child.title,
    order: origin.order ?? null,
    version: origin.version ?? null,
    mode: briefMode(child),
    state: released ? 'released' : child?.handoff ? 'handed off' : 'open',
    handedOff: Boolean(child?.handoff),
    released,
    workOrders: planOrders(child).length,
  };
}

/** The ids of the gaps that hold a work order entry. Records from before PL-073 name one, in `heldByGap`. */
export const holdingGapIds = (entry) => entry?.heldByGaps ?? (entry?.heldByGap ? [entry.heldByGap] : []);

/**
 * The gap children that hold a work order, from `children` (as gapChildView lists them), and whether the owner is
 * offered its release: only once every one of them is released (PL-018, PL-073).
 */
export function gapRelease(record, orderId, children) {
  const entry = record?.orders?.[orderId];
  const ids = entry?.state === 'held' ? holdingGapIds(entry) : [];
  const holders = children.filter((c) => ids.includes(c.id));
  return { holders, offered: holders.length > 0 && holders.every((c) => c.released) };
}

// ---------- stage checks: what an agent may write for a one-scenario record ----------

/** Extra checks on the decisions stage output when the record is single. */
export function checkSingleDecisions(report, out, ctx = {}) {
  if (!isSingle(ctx.record)) return;
  const decisions = out.decisions ?? [];
  const built = (out.settled ?? []).map((line, i) => ({ line, i })).filter(({ line }) => line.then);
  if (decisions.length > 1) report('decisions', `a one-scenario change has exactly one decision; there are ${decisions.length}. If the brief needs more, say so in notes so product can use the full feature path`);
  if (decisions.length + built.length === 0) report('decisions', 'a one-scenario change has one decision, or one settled scenario when nothing is left to decide');
  if (decisions.length + built.length > 1) {
    for (const { i } of built) report(`settled[${i}].then`, 'a one-scenario change has one scenario; keep this as a rule without a then, in the supporting notes');
  }
  decisions.forEach((d, i) => (d.options ?? []).forEach((o, j) => (o.effects ?? []).forEach((e, k) => {
    if (e?.t === 'adds') report(`decisions[${i}].options[${j}].effects[${k}]`, 'a one-scenario change has no second branch; remove the decision it adds');
  })));
}

/** Extra checks on the plan stage output when the record is single. */
export function checkSinglePlan(report, out, ctx = {}) {
  if (!isSingle(ctx.record)) return;
  const orders = out.orders ?? [];
  orders.forEach((o, i) => {
    if (o.kind === 'enabling') report(`orders[${i}].kind`, 'a one-scenario change has no enabling order; fold the work into the scenario order, its done lines and its estimate');
  });
  const scenarioOrders = orders.filter((o) => o.kind !== 'enabling');
  if (scenarioOrders.length !== 1) report('orders', `a one-scenario change has exactly one scenario order; there are ${scenarioOrders.length}`);
}

// ---------- registration ----------

let registered = false;

/** Registers the ready check and the stage checks. Safe to call more than once. */
export function registerSingleSliceCore() {
  registerReadyCheck(SINGLE_CHECK_ID, (record) => singleReadyLines(record));
  registerStageCheck('decisions', SINGLE_CHECK_ID, checkSingleDecisions);
  registerStageCheck('plan', SINGLE_CHECK_ID, checkSinglePlan);
  registered = true;
}

export function unregisterSingleSliceCore() {
  unregisterReadyCheck(SINGLE_CHECK_ID);
  unregisterStageCheck('decisions', SINGLE_CHECK_ID);
  unregisterStageCheck('plan', SINGLE_CHECK_ID);
  registered = false;
}

export const singleSliceRegistered = () => registered;
