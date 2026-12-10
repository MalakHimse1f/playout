// Ask → slice → Layout (DESIGN.md section A). A capability or surface proposal from Ask, compared with
// every effective target, added to slice 1 as one ordinary product decision, with the permission outcomes,
// absent targets and surface frames it makes required. Pure ESM: runs in the server and in the browser.

import { holds } from './seats.js';
import { surfaceBounds, surfaceFact } from '../../kits/surfaces/render.js';
import {
  Refused, allDecisions, askProposals, effects, readyCheck, registerReadyCheck, slicePath, sliceOf,
  surfaceInstances, totals, unregisterReadyCheck,
} from './record.js';
import { registerRenderExtension, unregisterRenderExtension } from './render.js';
import { formatMinutes, isAgentTime, normalizeOptionSize } from './sizing.js';
import { deviceName, featureTargets, platformGroupOf } from './targets.js';

export const CAPABILITY_EXT_VERSION = 1;
export const SUPPORT = ['available', 'conditional', 'none', 'unknown'];
export const KEEP_OPTION = 'keep';
export const ADD_OPTION = 'add';
export const FIRST_USE_FLAG = 'new-infrastructure';
export const SURFACE_STATES = ['default', 'empty', 'stale', 'redacted', 'error'];

/** Permission outcomes, in the order the sheet shows them. `ask` is what the control that fills one says. */
export const OUTCOMES = [
  { id: 'granted', label: 'Granted', ask: 'Describe granted access', when: 'When they allow access' },
  { id: 'denied', label: 'Denied', ask: 'Describe denied access', when: 'When they decline access' },
  { id: 'partial', label: 'Partial', ask: 'Describe partial access', when: 'When they allow only part of the access' },
  { id: 'revoked', label: 'Revoked', ask: 'Describe revoked access', when: 'When they turn access off later in Settings' },
  { id: 'no-data', label: 'No data', ask: 'Describe no data', when: 'When there is nothing to read yet' },
  { id: 'unavailable', label: 'Unavailable', ask: 'Describe unavailable', when: 'When the device cannot offer it' },
];
const OUTCOME_IDS = OUTCOMES.map((o) => o.id);
const LIMIT_KEYS = ['versionFloor', 'size', 'units', 'refresh', 'cadence', 'actions', 'permission', 'partial', 'outcomes', 'shows', 'nearest'];
const KEY = /^[a-z0-9][a-z0-9-]{0,79}$/;
const SECRET = /\b(api[_-]?key|secret|password|passwd|token|bearer|authorization)\b\s*[:=]/i;
const MAX_TEXT = 400;
const MAX_ANSWER = 1200;

const refuse = (message) => { throw new Refused(message); };
const clean = (value, max = MAX_TEXT) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const round = (n) => Math.round(n * 100) / 100;

function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h.toString(16).padStart(8, '0');
}

const requireSeat = (who, seats, message) => { if (!holds(who?.seat, seats)) refuse(message); };
const noSecrets = (text, where) => { if (SECRET.test(text)) refuse(`${where} looks like it holds a credential. Nothing was saved.`); return text; };

/** Human words for a capability key: "workout-read" → "Workout read". */
export const keyWords = (key) => { const t = String(key ?? '').replace(/-/g, ' ').trim(); return t.charAt(0).toUpperCase() + t.slice(1); };

/** The decision a capability lives in, by its capability key. One key, one decision. */
export const decisionIdFor = (key) => `cap-${key}`;

// ---------- versions ----------

/** The first number in an OS label: "iOS 17.2" → 17.2. Null when there is none. */
export function versionNumber(label) {
  const m = String(label ?? '').match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : null;
}

// ---------- the proposal ----------

function cleanLimits(limits) {
  if (!limits || typeof limits !== 'object' || Array.isArray(limits)) return {};
  const out = {};
  for (const key of LIMIT_KEYS) {
    const v = limits[key];
    if (v == null) continue;
    if (key === 'outcomes') {
      if (typeof v !== 'object' || Array.isArray(v)) continue;
      const o = {};
      for (const id of OUTCOME_IDS) if (typeof v[id] === 'string' && v[id].trim()) o[id] = noSecrets(clean(v[id]), 'A suggested outcome');
      if (Object.keys(o).length) out.outcomes = o;
    } else if (key === 'actions') {
      if (Array.isArray(v)) out.actions = v.filter((a) => typeof a === 'string').map((a) => clean(a, 40)).filter(Boolean).slice(0, 12);
    } else if (key === 'partial') out.partial = typeof v === 'boolean' ? v : clean(v);
    else if (typeof v === 'string' || typeof v === 'number') out[key] = typeof v === 'number' ? v : noSecrets(clean(v), 'A limit');
  }
  return out;
}

function cleanSource(s) {
  if (!s || typeof s !== 'object') return null;
  const title = clean(s.title ?? s.name, 160);
  const ref = clean(s.ref ?? s.url, 300);
  if (!title && !ref) return null;
  // A source is a name and a place, never the text of a page or a file.
  return { title: title || ref, ...(ref ? { ref: noSecrets(ref, 'A source') } : {}) };
}

function cleanCost(cost) {
  const n = Number(cost?.n), lo = Number(cost?.lo ?? cost?.n), hi = Number(cost?.hi ?? cost?.n);
  if (![n, lo, hi].every(Number.isFinite) || n < 0 || lo < 0 || hi < lo) refuse('An addition needs a cost of zero or more, with its low and high.');
  return {
    n, lo, hi, basis: clean(cost.basis, 200) || 'First estimate from Ask',
    ...(cost.size ? { size: normalizeOptionSize(cost.size) } : {}),
    ...(cost.confidence ? { confidence: ['high', 'medium', 'low'].includes(cost.confidence) ? cost.confidence : 'low' } : {}),
  };
}

/**
 * Validates and trims a proposal from an Ask reply. Keeps names, limits and sources, never page text,
 * file contents or anything that looks like a credential. Throws Refused with a plain reason.
 */
export function cleanProposal(raw) {
  if (!raw || typeof raw !== 'object') refuse('That answer has no addition to review.');
  const subject = raw.subject === 'surface' ? 'surface' : raw.subject === 'capability' ? 'capability' : refuse('An addition is a capability or a surface.');
  const key = String(raw.key ?? '');
  if (!KEY.test(key)) refuse('An addition needs a short key of lowercase letters, digits and dashes.');
  if (!Array.isArray(raw.targets) || !raw.targets.length) refuse('An addition names what each target supports.');
  const targets = raw.targets.slice(0, 16).map((t) => {
    const target = clean(t?.target, 60);
    if (!target) refuse('Each target in an addition has an id.');
    const support = SUPPORT.includes(t.support) ? t.support : 'unknown';
    return {
      target,
      ...(t.minOS ? { minOS: clean(t.minOS, 40) } : {}),
      support,
      name: noSecrets(clean(t.name, 120), 'A target name') || keyWords(key),
      forms: Array.isArray(t.forms) ? t.forms.filter((f) => typeof f === 'string' && KEY.test(f)).slice(0, 12) : [],
      limits: cleanLimits(t.limits),
      needs: Array.isArray(t.needs) ? t.needs.map((n) => noSecrets(clean(n, 160), 'A need')).filter(Boolean).slice(0, 12) : [],
      sources: (Array.isArray(t.sources) ? t.sources : []).map(cleanSource).filter(Boolean).slice(0, 8),
      footing: ['read', 'stated', 'assumed'].includes(t.footing) ? t.footing : 'assumed',
    };
  });
  const additions = (Array.isArray(raw.additions) ? raw.additions : []).slice(0, 8).map((a) => ({
    key: KEY.test(String(a?.key ?? '')) ? a.key : refuse('Each addition has a short key.'),
    title: noSecrets(clean(a.title, 160), 'An addition title') || refuse('Each addition has a title.'),
    cost: cleanCost(a.cost),
  }));
  const kitRefs = (Array.isArray(raw.kitRefs) ? raw.kitRefs : [])
    .filter((k) => k && ['components', 'devices', 'surfaces', 'presets'].includes(k.kind) && KEY.test(String(k.id ?? '')))
    .map((k) => ({ kind: k.kind, id: k.id, ...(typeof k.digest === 'string' && /^[\w-]{4,80}$/.test(k.digest) ? { digest: k.digest } : {}) }))
    .slice(0, 8);
  return { subject, key, targets, additions, ...(kitRefs.length ? { kitRefs } : {}) };
}

/** What the effective targets look like now: changes when a target or its oldest OS changes. */
export function targetsBase(record, project) {
  const list = featureTargets(record, project ?? {}, effects).map((t) => `${t.id}@${t.min_os ?? ''}`);
  return hash(list.join('|'));
}

/** A server ID scoped to the feature, stable for one Ask run and capability key. */
export const proposalId = (featureId, key, job) => `ap-${hash(`${featureId}/${key}/${job ?? ''}`)}`;

/**
 * Puts a validated proposal from one successful Ask run on the record (no decision changes). Asking again
 * with the same run returns the same proposal. Returns { record, proposal, created, log }.
 */
export function keepAskProposal(record, raw, { job, question, answer, footing, sources, featureId }, who, project) {
  const clean1 = cleanProposal(raw);
  const id = proposalId(featureId ?? record.id, clean1.key, job);
  const existing = askProposals(record).find((p) => p.id === id);
  if (existing) return { record, proposal: existing, created: false, log: null };
  const proposal = {
    id,
    base: targetsBase(record, project),
    ...clean1,
    question: noSecrets(clean(question, 600), 'The question'),
    answer: noSecrets(clean(answer, MAX_ANSWER), 'The answer'),
    footing: ['read', 'stated', 'assumed'].includes(footing) ? footing : 'assumed',
    sources: (Array.isArray(sources) ? sources : []).map(cleanSource).filter(Boolean).slice(0, 8),
    ...(job ? { job: clean(job, 40) } : {}),
    createdAt: who.at,
    by: who.by,
  };
  const next = structuredClone(record);
  next.askProposals = [...askProposals(record), proposal];
  next.updated = who.at;
  return {
    record: next, proposal, created: true,
    log: { at: who.at, by: who.by, seat: who.seat, op: 'keep-ask-proposal', args: { proposal: id, key: proposal.key, job: proposal.job ?? null } },
  };
}

export const findProposal = (record, id) => askProposals(record).find((p) => p.id === id) ?? refuse('That addition is no longer on this feature. Ask again.');

// ---------- comparing with every effective target ----------

/**
 * One row per effective target, in the project's order:
 * { target, name, device, minOS (the app's), floor (the capability's), support, gated, reason, forms, needs, limits, sources, footing }.
 * `gated` means the app supports older OS versions than the capability: those users get the unavailable outcome.
 * A target the proposal does not mention is "unknown": it needs evidence and is never read as an absence.
 */
export function compareTargets(proposal, record, project) {
  const active = featureTargets(record, project ?? {}, effects);
  return active.map((t) => {
    const p = proposal.targets.find((x) => x.target === t.id);
    const device = deviceName(t.id);
    if (!p) {
      return { target: t.id, name: keyWords(proposal.key), device, minOS: t.min_os ?? '', floor: '', support: 'unknown', gated: false,
        reason: `Nothing says whether ${device} supports this. Find out before hand-off.`, forms: [], needs: [], limits: {}, sources: [], footing: 'assumed' };
    }
    const floor = p.minOS ?? p.limits?.versionFloor ?? '';
    const appMin = versionNumber(t.min_os), capMin = versionNumber(floor);
    const gated = p.support !== 'none' && p.support !== 'unknown' && capMin !== null && (appMin === null || appMin < capMin);
    let support = p.support;
    if (gated && support === 'available') support = 'conditional';
    const reason = support === 'none'
      ? `${device} has no ${p.name}.${p.limits?.nearest ? ` ${p.limits.nearest}` : ''}`
      : support === 'unknown'
        ? `Not known whether ${device} supports ${p.name}. Find out before hand-off.`
        : gated
          ? `Only from ${floor}. The app supports ${t.min_os || 'older versions'}, so older devices get the unavailable outcome.`
          : support === 'conditional'
            ? `${p.name}, with conditions: ${p.needs.join(', ') || 'see the sources'}.`
            : `${p.name}.`;
    return { target: t.id, name: p.name, device, minOS: t.min_os ?? '', floor, support, gated, reason,
      forms: p.forms, needs: p.needs, limits: p.limits, sources: p.sources, footing: p.footing };
  });
}

export const supported = (row) => row.support === 'available' || row.support === 'conditional';

/** Whether saying yes asks the person for access: then the six permission outcomes are required. */
export const needsPermission = (rows) => rows.some((r) => supported(r)
  && (Boolean(r.limits?.permission) || r.needs.some((n) => /permission|access|authori[sz]/i.test(n))));

/** The outcomes an addition must cover: all six when it asks for access, otherwise no data and (when gated) unavailable. */
export function requiredOutcomes(rows) {
  if (needsPermission(rows)) return [...OUTCOME_IDS];
  const out = ['no-data'];
  if (rows.some((r) => r.gated || (supported(r) && r.support === 'conditional'))) out.push('unavailable');
  return out;
}

/** The incremental cost of saying yes: the additions once, when any target can use it. Unsupported targets cost zero. */
export function additionCost(proposal, rows) {
  if (!rows.some(supported) || !proposal.additions.length) return { n: 0, lo: 0, hi: 0, basis: 'No target can use it, so nothing is built', size: 'small' };
  const sizes = ['small', 'normal', 'large'];
  const size = proposal.additions.map((a) => a.cost.size ?? 'normal').reduce((a, b) => (sizes.indexOf(b) > sizes.indexOf(a) ? b : a), 'small');
  return {
    n: round(proposal.additions.reduce((s, a) => s + a.cost.n, 0)),
    lo: round(proposal.additions.reduce((s, a) => s + a.cost.lo, 0)),
    hi: round(proposal.additions.reduce((s, a) => s + a.cost.hi, 0)),
    basis: proposal.additions.map((a) => a.title).join('; '),
    size,
  };
}

/** Whether accepted project evidence already shows this capability in the app. */
export function firstUseEstablished(proposal, project, extraEvidence = []) {
  const listed = project?.capabilities ?? project?.settings?.capabilities;
  const keys = new Set([...(Array.isArray(listed) ? listed : []).map((c) => (typeof c === 'string' ? c : c?.accepted !== false && c?.evidence ? c.key : null)), ...extraEvidence]);
  return keys.has(proposal.key);
}

// ---------- the decision ----------

const titleOf = (proposal) => proposal.additions[0]?.title ?? keyWords(proposal.key);

function addThen(proposal, rows) {
  const on = rows.filter(supported).map((r) => `${r.device}: ${r.name}`);
  const off = rows.filter((r) => r.support === 'none').map((r) => r.device);
  return `${titleOf(proposal)} on ${on.join('; ')}.${off.length ? ` Not offered on ${off.join(', ')}.` : ''}`;
}

/** The decision a proposal becomes: an ordinary choice between adding it and keeping the current behavior. */
export function decisionFor(proposal, rows, { firstUse = true } = {}) {
  const cost = additionCost(proposal, rows);
  const sources = rows.flatMap((r) => r.sources).map((s) => s.title);
  const footing = rows.some((r) => supported(r) && r.footing === 'assumed') ? 'assumed' : rows.some((r) => r.footing === 'stated') ? 'stated' : 'read';
  const name = titleOf(proposal);
  return {
    id: decisionIdFor(proposal.key),
    kind: 'system',
    title: name,
    given: 'Given a person using the app on a supported device',
    when: `When the app offers ${name.charAt(0).toLowerCase()}${name.slice(1)}`,
    why: 'Added from an Ask answer. Whether the feature should have it is product’s call.',
    must: false,
    askProposal: proposal.id,
    options: [
      {
        id: ADD_OPTION, name: `Add ${name.charAt(0).toLowerCase()}${name.slice(1)}`, then: addThen(proposal, rows), cost,
        thin: false, tradeoff: firstUse ? 'First use in this app: new infrastructure for engineering to sign off.' : 'Builds on what the app already has.',
        evidence: sources.length ? sources.join('; ') : 'Ask answer without a named source', footing,
        needs_eng: firstUse, flags: firstUse ? [FIRST_USE_FLAG] : [], states: [], effects: [],
      },
      {
        id: KEEP_OPTION, name: 'Keep the current behavior', then: `Nothing changes. ${name} is not offered.`,
        cost: { n: 0, lo: 0, hi: 0, basis: 'Nothing to build', size: 'small' },
        thin: true, tradeoff: 'Nothing new to build or support.', evidence: 'The feature as it is', footing: 'stated',
        needs_eng: false, flags: [], states: [], effects: [],
      },
    ],
    proposed: ADD_OPTION,
    reason: 'Asked for in Ask',
  };
}

const findDecision = (record, id) => allDecisions(record).find((d) => d.id === id) ?? null;

/** Whether the decision of a proposal is in slice 1 with the addition chosen. */
export function additionActive(record, proposal) {
  const id = decisionIdFor(proposal.key);
  return Boolean(findDecision(record, id)) && record.choices?.[id]?.option === ADD_OPTION && sliceOf(record, id) === 1
    && slicePath(record, 1).some((d) => d.id === id);
}

/** The proposal applied for a capability key, if any. */
export const appliedFor = (record, key) => askProposals(record).find((p) => p.key === key && p.applied) ?? null;

function surfaceKitFor(proposal, target) {
  const refs = (proposal.kitRefs ?? []).filter((k) => k.kind === 'surfaces');
  const group = platformGroupOf(target).id;
  const prefixes = group === 'ipados' ? ['ipados-', 'ios-'] : [`${group}-`];
  return refs.find((k) => prefixes.some((p) => k.id.startsWith(p))) ?? null;
}

/** Surface instances for every enabled form on a supported target: { id, subjectId, target, kitId, digest, form, state }. */
export function surfacesFor(proposal, rows) {
  const subjectId = decisionIdFor(proposal.key);
  return rows.filter(supported).flatMap((r) => r.forms.map((form) => {
    const kit = surfaceKitFor(proposal, r.target);
    return { id: `${subjectId}-${r.target}-${form}`, subjectId, target: r.target, kitId: kit?.id ?? null, digest: kit?.digest ?? null, form, state: 'default' };
  }));
}

function outcomeGiven(outcome, proposal, rows) {
  const name = titleOf(proposal).toLowerCase();
  if (outcome === 'revoked') return 'Given the person allowed access before';
  if (outcome === 'no-data') return 'Given access is allowed';
  if (outcome === 'unavailable') {
    const gated = rows.filter((r) => r.gated).map((r) => `${r.device} before ${r.floor}`);
    return gated.length ? `Given ${gated.join(' or ')}` : `Given a device that cannot offer ${name}`;
  }
  return `Given the app asks to use ${name}`;
}

function outcomeTargets(outcome, rows) {
  if (outcome === 'unavailable') {
    const gated = rows.filter((r) => r.gated || r.support === 'conditional').map((r) => r.target);
    return gated.length ? gated : rows.filter(supported).map((r) => r.target);
  }
  return rows.filter(supported).map((r) => r.target);
}

/** The coverage rows an addition needs: one per required outcome, with G/W/T, scenario id, target scope and source option. */
export function coverageFor(proposal, rows, who) {
  const decision = decisionIdFor(proposal.key);
  const suggested = Object.assign({}, ...rows.filter(supported).map((r) => r.limits?.outcomes ?? {}));
  return Object.fromEntries(requiredOutcomes(rows).map((outcome) => {
    const meta = OUTCOMES.find((o) => o.id === outcome);
    const then = suggested[outcome] ?? '';
    return [outcome, {
      id: `${decision}-${outcome}`, outcome, option: ADD_OPTION, targets: outcomeTargets(outcome, rows),
      given: outcomeGiven(outcome, proposal, rows), when: meta.when, then,
      ...(then ? { suggested: true, footing: 'assumed' } : {}), by: who.by, at: who.at,
    }];
  }));
}

/** The incremental cost slice 1 takes on when this addition is added, in the project's unit. */
export function quoteFor(record, proposal, project = {}, opts = {}) {
  const rows = compareTargets(proposal, record, project);
  const before = totals(record, project, opts);
  let after;
  try {
    after = totals(withAddition(record, proposal, rows, { by: 'quote', seat: 'product', at: record.updated }, { firstUse: false }).record, project, opts);
  } catch (error) {
    if (error instanceof Refused) return { n: 0, lo: 0, hi: 0, unit: before.unit, label: 'Nothing to add', none: true };
    throw error;
  }
  const n = round(after.slice1 - before.slice1);
  const cost = additionCost(proposal, rows);
  const agent = isAgentTime(before.unit);
  const label = agent ? formatMinutes(n, { about: true }) : `${n} ${n === 1 ? String(before.unit).replace(/s$/, '') : before.unit}`;
  const range = agent ? null : (cost.lo !== cost.hi ? `${cost.lo} to ${cost.hi} ${before.unit}` : null);
  return { n, lo: agent ? n : cost.lo, hi: agent ? n : cost.hi, unit: before.unit, label, range };
}

function withAddition(record, proposal, rows, who, { firstUse = true, quote = null, established = false } = {}) {
  if (!rows.some(supported)) refuse(`No target in this feature can use ${titleOf(proposal).toLowerCase()}. There is nothing to add.`);
  const id = decisionIdFor(proposal.key);
  const next = structuredClone(record);
  next.extra = next.extra ?? { decisions: [], options: {} };
  next.extra.decisions = next.extra.decisions ?? [];
  const decision = decisionFor(proposal, rows, { firstUse: firstUse && !established });
  const at = next.extra.decisions.findIndex((d) => d.id === id);
  // Added again, it keeps its link to a backlog question (PL-172), so a D-NN it answers is never left with no link.
  const link = at >= 0 ? next.extra.decisions[at].link : undefined;
  if (at >= 0) next.extra.decisions[at] = link ? { ...decision, link } : decision;
  else next.extra.decisions.push(decision);
  next.choices[id] = { option: ADD_OPTION, by: who.by, at: who.at, reason: 'Added from Ask', footing: decision.options[0].footing };
  delete next.slice[id];
  delete next.thin[id];
  // Keeping the current behavior builds nothing, in any unit.
  next.prices[`${id}/${KEEP_OPTION}`] = { n: 0, by: 'Playout', at: who.at, why: 'Keeping the current behavior adds no work.' };
  const others = askProposals(next).filter((p) => p.key === proposal.key && p.id !== proposal.id && p.applied);
  for (const p of others) p.applied = { ...p.applied, replacedBy: proposal.id };
  const mine = next.askProposals.find((p) => p.id === proposal.id);
  const old = mine.coverage ?? {};
  const coverage = coverageFor(proposal, rows, who);
  for (const [k, row] of Object.entries(coverage)) if (old[k]?.then || old[k]?.na) coverage[k] = { ...row, ...old[k], id: row.id, targets: row.targets };
  mine.coverage = coverage;
  mine.absent = rows.filter((r) => r.support === 'none').map((r) => ({ target: r.target, device: r.device, sentence: absentSentence(proposal, r) }));
  mine.applied = { decision: id, option: ADD_OPTION, by: who.by, at: who.at, ...(quote ? { quote } : {}), firstUse: firstUse && !established };
  next.surfaces = [...surfaceInstances(next).filter((s) => s.subjectId !== id), ...surfacesFor(proposal, rows)];
  next.updated = who.at;
  return { record: next, decision };
}

/** The spec sentence for a target with a documented absence. */
export function absentSentence(proposal, row) {
  return `${row.device} has no ${row.name || titleOf(proposal).toLowerCase()}, so this feature offers none there.${row.limits?.nearest ? ` ${row.limits.nearest}` : ''}`;
}

/**
 * Product adds a proposal to slice 1 as one decision, chosen, with its alternative. Adding again, or adding
 * another answer about the same capability, keeps one addition. A cut or deselected addition is restored.
 * `established` is accepted project evidence that the capability is already in the app.
 */
export function addAskProposal(record, proposalIdArg, who, project = {}, { established = false, base } = {}) {
  requireSeat(who, ['product', 'agent'], 'Only product adds to the slice. Switch your seat to product.');
  if (record.handoff) refuse('This slice is handed off. Start a new feature for this addition.');
  const proposal = findProposal(record, proposalIdArg);
  if (base !== undefined && base !== null && base !== proposal.base) refuse('This changed. Review the latest version.');
  if (proposal.base && proposal.base !== targetsBase(record, project)) refuse('The targets changed since this answer. Ask again for an answer that covers them.');
  const id = decisionIdFor(proposal.key);
  if (record.comments?.some((c) => c.state === 'open' && c.on?.ref === id)) refuse(`"${titleOf(proposal)}" has an open comment. Settle it in Decide first.`);
  const rows = compareTargets(proposal, record, project);
  const already = appliedFor(record, proposal.key);
  if (already && additionActive(record, already)) {
    return { record, log: { at: who.at, by: who.by, seat: who.seat, op: 'add-ask-proposal', args: { proposal: proposal.id, decision: id, already: true } } };
  }
  const quote = quoteFor(record, proposal, project);
  const { record: next } = withAddition(record, proposal, rows, who, { quote, established });
  return { record: next, log: { at: who.at, by: who.by, seat: who.seat, op: 'add-ask-proposal', args: { proposal: proposal.id, decision: id, option: ADD_OPTION, quote: quote.n, unit: quote.unit } } };
}

/** Fills or corrects one required outcome: its Then, or a named platform reason it does not apply, with evidence. */
export function describeOutcome(record, proposalIdArg, outcome, input, who) {
  requireSeat(who, ['product', 'engineering', 'agent'], 'Product or engineering describes an outcome.');
  if (record.handoff) refuse('This slice is handed off.');
  const proposal = findProposal(record, proposalIdArg);
  if (!proposal.coverage?.[outcome]) refuse('That outcome is not required for this addition.');
  if (!input || typeof input !== 'object') refuse('Describe the outcome.');
  const then = noSecrets(clean(input.then), 'The outcome');
  const na = input.na && typeof input.na === 'object' ? { reason: noSecrets(clean(input.na.reason, 300), 'The reason'), source: noSecrets(clean(input.na.source, 300), 'The evidence') } : null;
  if (na && (!na.reason || !na.source)) refuse('Name the platform reason it does not apply, and the evidence for it.');
  if (!na && !then) refuse('Say what happens, or why it does not apply.');
  const next = structuredClone(record);
  const row = next.askProposals.find((p) => p.id === proposal.id).coverage[outcome];
  if (input.given) row.given = clean(input.given);
  if (input.when) row.when = clean(input.when);
  row.then = na ? '' : then;
  if (na) row.na = { ...na, by: who.by, seat: who.seat, at: who.at };
  else delete row.na;
  delete row.suggested;
  row.footing = 'stated';
  Object.assign(row, { by: who.by, at: who.at });
  if (input.screen && /^[a-z0-9][a-z0-9-]*$/.test(input.screen)) row.screen = input.screen;
  next.updated = who.at;
  return { record: next, log: { at: who.at, by: who.by, seat: who.seat, op: 'describe-outcome', args: { proposal: proposal.id, outcome, na: Boolean(na) } } };
}

/** Engineering settles a target nothing said anything about: supported, conditional or absent, with evidence. */
export function answerTargetSupport(record, proposalIdArg, target, input, who, project = {}) {
  requireSeat(who, ['engineering'], 'Only engineering settles what a target supports.');
  if (record.handoff) refuse('This slice is handed off.');
  const proposal = findProposal(record, proposalIdArg);
  const support = input?.support;
  if (!['available', 'conditional', 'none'].includes(support)) refuse('A target supports it, supports it with conditions, or has no equivalent.');
  const source = cleanSource({ title: input.source, ref: input.ref });
  if (!source) refuse('Name the evidence.');
  if (!featureTargets(record, project, effects).some((t) => t.id === target)) refuse('That target is not in this feature.');
  const next = structuredClone(record);
  const p = next.askProposals.find((x) => x.id === proposal.id);
  const at = p.targets.findIndex((t) => t.target === target);
  const prior = at >= 0 ? p.targets[at] : { target, name: keyWords(p.key), forms: [], limits: {}, needs: [], sources: [] };
  const entry = { ...prior, support, sources: [...prior.sources, source], footing: 'read', ...(input.nearest ? { limits: { ...prior.limits, nearest: clean(input.nearest) } } : {}) };
  if (at >= 0) p.targets[at] = entry; else p.targets.push(entry);
  if (p.applied) {
    const rows = compareTargets(p, next, project);
    p.absent = rows.filter((r) => r.support === 'none').map((r) => ({ target: r.target, device: r.device, sentence: absentSentence(p, r) }));
  }
  next.updated = who.at;
  return { record: next, log: { at: who.at, by: who.by, seat: who.seat, op: 'answer-target-support', args: { proposal: proposal.id, target, support } } };
}

/** Sample text for one surface frame, to measure what fits. */
export function setSurfaceContent(record, surfaceId, content, who) {
  requireSeat(who, ['product', 'engineering', 'agent'], 'Product or engineering sets surface text.');
  if (record.handoff) refuse('This slice is handed off.');
  const at = surfaceInstances(record).findIndex((s) => s.id === surfaceId);
  if (at < 0) refuse('That surface is no longer on this feature.');
  const next = structuredClone(record);
  const c = content && typeof content === 'object' ? content : {};
  next.surfaces[at] = { ...next.surfaces[at], content: { title: clean(c.title, 120), value: clean(c.value, 60), caption: clean(c.caption, 160) } };
  if (typeof c.state === 'string' && SURFACE_STATES.includes(c.state)) next.surfaces[at].state = c.state;
  next.updated = who.at;
  return { record: next, log: { at: who.at, by: who.by, seat: who.seat, op: 'set-surface-content', args: { surface: surfaceId } } };
}

// ---------- what is active, what is missing ----------

/**
 * The additions in slice 1 now, each with its rows and gaps:
 * [{ proposal, decision, rows, coverage: [row], missing: [row], unknown: [row], absent: [row], signed, needsSignoff }].
 */
export function activeAdditions(record, project = {}) {
  return askProposals(record).filter((p) => p.applied && !p.applied.replacedBy && additionActive(record, p)).map((p) => {
    const decision = findDecision(record, decisionIdFor(p.key));
    const rows = compareTargets(p, record, project);
    const coverage = OUTCOMES.map((o) => p.coverage?.[o.id]).filter(Boolean);
    const missing = coverage.filter((c) => !c.then?.trim() && !(c.na?.reason && c.na?.source));
    const option = decision.options.find((o) => o.id === ADD_OPTION);
    const needsSignoff = option.flags.includes(FIRST_USE_FLAG);
    const signed = !needsSignoff || (record.signoffs ?? []).some((s) => s.decision === decision.id && s.option === ADD_OPTION && s.flag === FIRST_USE_FLAG);
    return { proposal: p, decision, rows, coverage, missing, unknown: rows.filter((r) => r.support === 'unknown'), absent: rows.filter((r) => r.support === 'none'), signed, needsSignoff };
  });
}

/** Ready-check lines this package adds. Resolved by stable id and coverage, never by title or by a picture. */
export function checkCapabilitiesReady(record, project = {}) {
  const active = activeAdditions(record, project);
  if (!active.length) return [];
  const line = (id, label, problems, fine) => ({ id, label, pass: problems.length === 0, detail: problems.join('; ') || fine });
  const missing = active.flatMap((a) => a.missing.map((m) => ({ a, m })));
  const outcomes = line('capability-outcomes', 'Permission outcomes covered',
    missing.length ? [`${missing.length} missing: ${missing.map(({ m }) => OUTCOMES.find((o) => o.id === m.outcome).ask).join(', ')}`] : [],
    `${active.reduce((n, a) => n + a.coverage.length, 0)} outcomes and ${active.reduce((n, a) => n + a.absent.length, 0)} absent ${active.reduce((n, a) => n + a.absent.length, 0) === 1 ? 'target' : 'targets'} recorded`);
  const unsigned = active.filter((a) => !a.signed).map((a) => `"${a.decision.title}" is the first use in this app and needs an engineering sign-off`);
  const signoff = line('capability-signoff', 'First use signed off', unsigned, active.some((a) => a.needsSignoff) ? 'Engineering signed off' : 'The app already has these');
  const unknown = active.flatMap((a) => a.unknown.map((r) => `Not known whether ${r.device} supports "${a.decision.title}"`));
  const targets = line('capability-targets', 'Every target answered', unknown, 'Each target is supported, conditional or absent');
  const issues = surfaceIssues(record, project);
  const surfaces = line('capability-surfaces', 'Surfaces fit their frames', issues.map((i) => i.text), `${surfaceInstances(record).filter((s) => active.some((a) => a.decision.id === s.subjectId)).length} frames measured`);
  return [outcomes, signoff, targets, ...(surfaceInstances(record).length ? [surfaces] : [])];
}

/** The first missing outcome for the ready-check jump: { proposal, outcome } or null. */
export function firstMissingOutcome(record, project = {}) {
  for (const a of activeAdditions(record, project)) if (a.missing.length) return { proposal: a.proposal.id, outcome: a.missing[0].outcome, decision: a.decision.id };
  return null;
}

// ---------- surfaces: measuring at native frame size ----------

const SURFACE_KITS = new Map(); // kit id → kit, registered by whoever loaded it (server or browser)

/** Registers a loaded surface kit so pure checks can measure against it. */
export function registerSurfaceKit(kit) { if (kit?.id) SURFACE_KITS.set(kit.id, kit); }
export const surfaceKit = (id) => SURFACE_KITS.get(id) ?? null;

const LINE = 1.25;
const CHAR = 0.56; // average glyph width in em, for a monochrome sans at small sizes

function textLines(text, size, width) {
  if (!text) return 0;
  const perLine = Math.max(1, Math.floor(width / (size * CHAR)));
  return String(text).split('\n').reduce((n, part) => n + Math.max(1, Math.ceil(part.length / perLine)), 0);
}

/**
 * Measures one surface form at its native frame size (or a bounded resize):
 * { ok, frame: { w, h, resizable }, safe, text: { need, have, minText }, taps: [{ id, w, h, ok }], issues: [{ kind, text }] }.
 * `content` is the sample text, `actions` the interactions the addition asks for.
 */
export function measureSurface(kit, formId, { content = {}, actions = [], width, height } = {}) {
  const form = kit?.forms?.find((f) => f.id === formId);
  if (!form) return { ok: false, missing: true, issues: [{ kind: 'frame', text: `No frame for "${formId}" in ${kit?.name ?? 'any surface kit'}` }] };
  const bounds = surfaceBounds(kit, form, { width, height });
  const issues = [];
  if (Number.isFinite(width) && (width < bounds.minW || width > bounds.maxW)) issues.push({ kind: 'bounds', text: `${form.name} cannot be ${width} pt wide: ${bounds.minW} to ${bounds.maxW} pt` });
  if (Number.isFinite(height) && (height < bounds.minH || height > bounds.maxH)) issues.push({ kind: 'bounds', text: `${form.name} cannot be ${height} pt tall: ${bounds.minH} to ${bounds.maxH} pt` });
  const safe = { t: 0, r: 0, b: 0, l: 0, ...(form.safe ?? {}) };
  const minText = Number(surfaceFact(kit, kit.minimum?.text)) || 11;
  const minTap = Number(surfaceFact(kit, kit.minimum?.tap)) || 44;
  const innerW = Math.max(0, bounds.w - safe.l - safe.r);
  const innerH = Math.max(0, bounds.h - safe.t - safe.b);
  const sizes = { title: minText, value: Math.max(minText, Math.round(minText * 1.6)), caption: minText };
  const need = round(['title', 'value', 'caption'].reduce((h, k) => h + textLines(content[k], sizes[k], innerW) * sizes[k] * LINE, 0));
  if (need > innerH) issues.push({ kind: 'overflow', text: `Text overflows ${form.name} at ${bounds.w} × ${bounds.h} pt: needs ${Math.ceil(need)} pt, has ${innerH} pt` });
  const taps = (form.interactiveZones ?? []).map((z) => {
    const inside = z.x >= 0 && z.y >= 0 && z.x + z.w <= bounds.w + 0.5 && z.y + z.h <= bounds.h + 0.5;
    const big = Math.min(z.w, z.h) >= Math.min(minTap, bounds.w, bounds.h);
    if (!inside) issues.push({ kind: 'tap', text: `The "${z.label}" tap area leaves ${form.name}` });
    else if (!big) issues.push({ kind: 'tap', text: `The "${z.label}" tap area in ${form.name} is under ${minTap} pt` });
    return { id: z.id, label: z.label, w: z.w, h: z.h, ok: inside && big };
  });
  const allowed = form.interaction?.allowed ?? [];
  const forbidden = form.interaction?.forbidden ?? [];
  for (const a of actions) {
    if (forbidden.includes(a) || (allowed.length && !allowed.includes(a))) issues.push({ kind: 'interaction', text: `${form.name} does not allow "${a}"` });
  }
  return { ok: issues.length === 0, frame: { w: bounds.w, h: bounds.h, resizable: bounds.resizable, minW: bounds.minW, maxW: bounds.maxW, minH: bounds.minH, maxH: bounds.maxH }, safe, text: { need, have: innerH, minText }, taps, allowed, forbidden, issues };
}

/** The default sample text for a surface: the addition's title. */
export function surfaceContent(record, instance) {
  if (instance.content) return instance.content;
  const p = askProposals(record).find((x) => decisionIdFor(x.key) === instance.subjectId);
  return { title: p ? titleOf(p) : instance.subjectId, value: '', caption: '' };
}

/** Measurement issues of every surface of an active addition whose kit is registered. Missing frames are issues too. */
export function surfaceIssues(record, project = {}) {
  const active = new Map(activeAdditions(record, project).map((a) => [a.decision.id, a]));
  const out = [];
  for (const s of surfaceInstances(record)) {
    const a = active.get(s.subjectId);
    if (!a) continue;
    if (!s.kitId) { out.push({ surface: s.id, kind: 'frame', text: `${deviceName(s.target)} has no surface kit for "${s.form}". Request a surface kit` }); continue; }
    const known = project.surfaceKits && Object.hasOwn(project.surfaceKits, s.kitId);
    const kit = known ? project.surfaceKits[s.kitId] : surfaceKit(s.kitId);
    if (!kit) {
      if (known) out.push({ surface: s.id, kind: 'frame', text: `${deviceName(s.target)} has no surface kit for "${s.form}". Request a surface kit` });
      continue;
    }
    const row = a.rows.find((r) => r.target === s.target);
    const m = measureSurface(kit, s.form, { content: surfaceContent(record, s), actions: row?.limits?.actions ?? [] });
    for (const issue of m.issues) out.push({ surface: s.id, ...issue });
  }
  return out;
}

// ---------- spec and work orders ----------

function coverageLines(a) {
  const lines = [];
  for (const c of a.coverage) {
    const meta = OUTCOMES.find((o) => o.id === c.outcome);
    const scope = c.targets.map(deviceName).join(', ');
    if (c.na) lines.push(`- **${meta.label}** (${scope}): does not apply. ${c.na.reason} Evidence: ${c.na.source}.`);
    else if (c.then) lines.push(`- **${meta.label}** (${scope}): ${c.given}. ${c.when}. Then ${c.then.replace(/^then\s+/i, '')}`);
    else lines.push(`- **${meta.label}** (${scope}): not described yet.`);
  }
  return lines;
}

/** Spec blocks: each addition's outcomes, and one explicit sentence per absent target. */
export function capabilitySpecBlocks(record, project = {}) {
  const active = activeAdditions(record, project);
  if (!active.length) return [];
  return active.map((a) => {
    const illustrative = a.rows.some((r) => supported(r) && (r.limits?.permission || needsPermission([r])));
    return [
      `## Outside the app · ${a.decision.title}`,
      '',
      ...a.rows.map((r) => `- ${r.device}: ${r.support === 'none' ? absentSentence(a.proposal, r) : r.reason}`),
      '',
      ...(a.coverage.length ? ['### Outcomes', '', ...coverageLines(a), ''] : []),
      ...(illustrative ? ['System permission wording is illustrative. The operating system controls that prompt.'] : []),
    ].join('\n').trim();
  });
}

/** Work-order section for the order that carries the addition's scenario. */
export function capabilityOrderSections(record, project, order) {
  const active = activeAdditions(record, project).filter((a) => order?.scenario === a.decision.id || order?.scenarios?.includes?.(a.decision.id));
  return active.flatMap((a) => [`## Outside the app · ${a.decision.title}`, ...coverageLines(a), ...a.absent.map((r) => `- ${absentSentence(a.proposal, r)}`), '']);
}

export const capabilityRenderExtension = {
  specBlocks: (record, project) => capabilitySpecBlocks(record, project),
  orderSections: (record, project, order) => capabilityOrderSections(record, project, order),
};

export function registerCapabilitiesCore() {
  registerReadyCheck('capabilities', checkCapabilitiesReady);
  registerRenderExtension('capabilities', capabilityRenderExtension);
}

export function unregisterCapabilitiesCore() {
  unregisterReadyCheck('capabilities');
  unregisterRenderExtension('capabilities');
}

/** Whether every ready line passes: a convenience for tests and the review dialog. */
export const readyPasses = (record, project, ids) => readyCheck(record, project).filter((l) => !ids || ids.includes(l.id)).every((l) => l.pass);

