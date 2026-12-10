// Engineering decisions (DESIGN.md section C, SPEC.md 8.3):
// Engineering owns architecture records in engineering's own place. Playout tracks only the link,
// owner, status, product question, and typed product consequences (never the design-document body).
// Pure ESM: no Node APIs, runs identically in server and browser.

import { holds } from './seats.js';
import {
  Refused, allDecisions, allFacts, effectivePlaybook, engineeringRefs, engineeringRefsForSlice,
  given as givenOf, handoffSnapshot, openEngineeringHolds, optionView, planOrders,
  registerReadyCheck, scenarios, sliceOf, unregisterReadyCheck,
} from './record.js';
import { fill, registerRenderExtension, unregisterRenderExtension } from './render.js';

export const ENGINEERING_REF_STATUSES = ['open', 'decided', 'superseded'];
export const ENGINEERING_EFFECT_KINDS = ['none', 'price', 'exclude', 'allow', 'fact', 'risk'];

const FORBIDDEN_BODY_KEYS = new Set(['body', 'document', 'content', 'markdown', 'raw', 'designDoc', 'design_doc', 'adrBody']);
const RELATIVE_LINK = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*(?:#[A-Za-z0-9._-]+)?$/;
const FLAG_ID = /^[a-z0-9][a-z0-9-]{0,40}$/;

const refuse = (message) => {
  throw new Refused(message);
};

const requireSeat = (who, seats, message) => {
  if (!holds(who?.seat, seats)) refuse(message);
};

const cleanLine = (value, max = 500) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function rejectBodyFields(input) {
  if (!input || typeof input !== 'object') return;
  for (const key of Object.keys(input)) {
    if (FORBIDDEN_BODY_KEYS.has(key)) {
      refuse('Do not store a design-document body in the feature record. Link the engineering record instead.');
    }
  }
}

/**
 * Validates a durable HTTPS URL or a safe project-relative path (e.g. docs/adr/0012-background-refresh.md).
 * Rejects http:, javascript:, file:, data:, traversal (..), backslashes, and absolute filesystem paths.
 */
export function isValidEngineeringLink(link) {
  if (typeof link !== 'string') return false;
  const trimmed = link.trim();
  if (!trimmed || trimmed.length > 500 || /\p{Cc}/u.test(trimmed) || /\s/.test(trimmed)) return false;
  if (/^https:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password;
    } catch {
      return false;
    }
  }
  if (trimmed.includes('://') || trimmed.includes(':') || trimmed.includes('\\') || trimmed.startsWith('/')) return false;
  if (trimmed.split('/').some((seg) => seg === '' || seg === '.' || seg === '..' || seg.startsWith('..#'))) return false;
  return RELATIVE_LINK.test(trimmed);
}

/** Normalizes and validates an optional range `{ lo, hi }`. */
export function normalizePriceRange(range) {
  if (range == null) return null;
  if (typeof range !== 'object' || Array.isArray(range)) refuse('A price range needs low and high numbers.');
  const lo = Number(range.lo);
  const hi = Number(range.hi);
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo < 0 || hi < 0 || lo > hi) {
    refuse('A price range must be two numbers of zero or more, with low less than or equal to high.');
  }
  return { lo: Math.round(lo * 100) / 100, hi: Math.round(hi * 100) / 100 };
}

function findDecisionOrRefuse(record, decisionId) {
  const found = allDecisions(record).find((d) => d.id === decisionId);
  if (!found) refuse(`There is no decision "${decisionId}".`);
  return found;
}

function findOptionOrRefuse(record, decisionId, optionId) {
  const decision = findDecisionOrRefuse(record, decisionId);
  const option = decision.options.find((o) => o.id === optionId);
  if (!option) refuse(`Decision "${decisionId}" has no option "${optionId}".`);
  return { decision, option };
}

/** Validates and normalizes typed product effects for resolving an engineering decision. */
export function validateEngineeringEffects(record, effects) {
  if (!Array.isArray(effects) || !effects.length) {
    refuse('Record explicit product consequences, or select "No product change".');
  }
  const normalized = [];
  for (const raw of effects) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) refuse('Each engineering consequence must be an object.');
    rejectBodyFields(raw);
    const kind = String(raw.kind ?? '');
    if (!ENGINEERING_EFFECT_KINDS.includes(kind)) {
      refuse(`Each consequence kind must be one of: ${ENGINEERING_EFFECT_KINDS.join(', ')}.`);
    }
    if (kind === 'none') {
      const note = cleanLine(raw.note, 240);
      normalized.push({ kind: 'none', ...(note ? { note } : {}) });
      continue;
    }
    if (kind === 'price') {
      findOptionOrRefuse(record, raw.decision, raw.option);
      const n = Number(raw.n);
      if (!Number.isFinite(n) || n < 0) refuse('A price consequence needs a number of zero or more.');
      const entry = { kind: 'price', decision: raw.decision, option: raw.option, n: Math.round(n * 100) / 100 };
      if (raw.lo !== undefined || raw.hi !== undefined) {
        const range = normalizePriceRange({ lo: raw.lo ?? n, hi: raw.hi ?? n });
        entry.lo = range.lo;
        entry.hi = range.hi;
      }
      const why = cleanLine(raw.why, 240);
      if (why) entry.why = why;
      normalized.push(entry);
      continue;
    }
    if (kind === 'exclude') {
      findOptionOrRefuse(record, raw.decision, raw.option);
      const why = cleanLine(raw.why, 240);
      if (!why) refuse('Say why engineering excludes this option.');
      normalized.push({ kind: 'exclude', decision: raw.decision, option: raw.option, why });
      continue;
    }
    if (kind === 'allow') {
      findOptionOrRefuse(record, raw.decision, raw.option);
      const note = cleanLine(raw.note, 240);
      normalized.push({ kind: 'allow', decision: raw.decision, option: raw.option, ...(note ? { note } : {}) });
      continue;
    }
    if (kind === 'fact') {
      const factId = typeof raw.factId === 'string' && raw.factId.trim() ? raw.factId.trim() : undefined;
      if (factId && !allFacts(record).some((f) => f.id === factId)) refuse(`There is no fact "${factId}".`);
      const question = cleanLine(raw.question ?? raw.q, 240);
      const answer = cleanLine(raw.answer, 240);
      const note = cleanLine(raw.note, 240);
      if (!factId && !question) refuse('A fact proposal needs an existing fact ID or a short question.');
      normalized.push({
        kind: 'fact',
        ...(factId ? { factId } : {}),
        ...(question ? { question } : {}),
        ...(answer ? { answer } : {}),
        ...(note ? { note } : {}),
      });
      continue;
    }
    if (kind === 'risk') {
      findOptionOrRefuse(record, raw.decision, raw.option);
      const flag = String(raw.flag ?? '').trim();
      if (!FLAG_ID.test(flag)) refuse('A risk flag must be a short lowercase id such as "new-infrastructure".');
      const note = cleanLine(raw.note, 240);
      normalized.push({ kind: 'risk', decision: raw.decision, option: raw.option, flag, ...(note ? { note } : {}) });
    }
  }
  return normalized;
}

// ---------- pure selectors ----------

/** Active (non-superseded) engineering refs, respecting the frozen hand-off snapshot when handed off. */
export function activeEngineeringRefs(record, opts = {}) {
  if (!opts.ignoreFrozenPolicy && record?.handoff) {
    const snap = handoffSnapshot(record);
    return (snap?.engineeringRefs ?? []).filter((r) => r && r.status !== 'superseded');
  }
  return engineeringRefs(record).filter((r) => r && r.status !== 'superseded');
}

/** Engineering refs touching a given decision (including superseded when `includeSuperseded` is true). */
export function engineeringRefsForDecision(record, decisionId, { includeSuperseded = false } = {}) {
  const list = includeSuperseded ? engineeringRefs(record) : activeEngineeringRefs(record);
  return list.filter((r) =>
    (Array.isArray(r.decisions) && r.decisions.includes(decisionId))
    || (Array.isArray(r.scenarios) && r.scenarios.includes(decisionId))
    || (Array.isArray(r.options) && r.options.some((k) => k.startsWith(`${decisionId}/`))),
  );
}

/** Engineering refs touching a specific option (or its parent decision when no option list is scoped). */
export function engineeringRefsForOption(record, decisionId, optionId, { includeSuperseded = false } = {}) {
  const key = `${decisionId}/${optionId}`;
  const list = includeSuperseded ? engineeringRefs(record) : activeEngineeringRefs(record);
  return list.filter((r) => {
    if (Array.isArray(r.options) && r.options.length) return r.options.includes(key);
    return (Array.isArray(r.decisions) && r.decisions.includes(decisionId))
      || (Array.isArray(r.scenarios) && r.scenarios.includes(decisionId));
  });
}

/**
 * Applicable engineering refs for a work order (matched by order.scenario or explicit refId on an order stop), then a
 * gap child's pinned parent refs (PL-076), which every one of its orders works under. Every place that lists an
 * order's refs reads them here, so the pane, the export and the backlog show the parent ref a stop cites (PL-177).
 */
export function engineeringRefsForOrder(record, order, opts = {}) {
  if (!order) return [];
  const refs = activeEngineeringRefs(record, opts);
  const stopRefId = record?.orders?.[order.id]?.refId ?? null;
  const own = refs.filter((r) =>
    (stopRefId && r.id === stopRefId)
    || (order.scenario && (
      (Array.isArray(r.scenarios) && r.scenarios.includes(order.scenario))
      || (Array.isArray(r.decisions) && r.decisions.includes(order.scenario))
    )),
  );
  return [...own, ...pinnedParentRefs(record)];
}

/** A gap opened before PL-076 pinned no engineering context, so it reads today's engineering settings (PL-123). */
export function openedBeforePinning(record) {
  return Boolean(record?.brief?.origin && !record.engineeringContext);
}

/** All active option exclusions declared by decided engineering refs. */
export function engineeringExclusions(record, opts = {}) {
  const found = [];
  for (const ref of activeEngineeringRefs(record, opts)) {
    if (ref.status !== 'decided') continue;
    for (const effect of ref.effects ?? []) {
      if (effect.kind === 'exclude') {
        found.push({ decision: effect.decision, option: effect.option, why: effect.why, ref });
      }
    }
  }
  return found;
}

/** Why a specific option is excluded by a decided engineering ref, or null. */
export function optionExcludedByEngineering(record, decisionId, optionId, opts = {}) {
  return engineeringExclusions(record, opts).find((x) => x.decision === decisionId && x.option === optionId) ?? null;
}

/** Risk flags added by decided engineering refs on chosen slice-1 options that still lack engineering sign-off. */
export function engineeringRiskHolds(record, project = {}, opts = {}) {
  const chosen = scenarios(record, 1).filter((s) => s.option);
  const playbook = effectivePlaybook(record, project, opts);
  const signed = (decision, option, flag) => (record.signoffs ?? []).some((s) => s.decision === decision && s.option === option && s.flag === flag);
  const holds = [];
  for (const ref of activeEngineeringRefs(record, opts)) {
    if (ref.status !== 'decided') continue;
    for (const effect of ref.effects ?? []) {
      if (effect.kind !== 'risk') continue;
      const hit = chosen.find((s) => s.id === effect.decision && s.option === effect.option);
      if (!hit) continue;
      if (playbook.signoff && !playbook.signoff.includes(effect.flag)) continue;
      if (!signed(effect.decision, effect.option, effect.flag)) {
        holds.push({ decision: effect.decision, option: effect.option, title: hit.title, flag: effect.flag, ref });
      }
    }
  }
  return holds;
}

/** Fact proposals raised by decided engineering refs for product to review. */
export function engineeringFactProposals(record, opts = {}) {
  const found = [];
  for (const ref of activeEngineeringRefs(record, opts)) {
    if (ref.status !== 'decided') continue;
    for (const effect of ref.effects ?? []) {
      if (effect.kind === 'fact') found.push({ ...effect, ref });
    }
  }
  return found;
}

/** Pending range for an option when an open engineering ref supplies a wider/explicit range. */
export function pendingEngineeringRange(record, decisionId, optionId) {
  const open = engineeringRefsForOption(record, decisionId, optionId).find((r) => r.status === 'open' && r.priceRange);
  return open?.priceRange ?? null;
}

/** Short label for an open engineering hold, e.g. "Waiting for Morgan · Background refresh". */
export function formatEngineeringHoldLabel(ref) {
  const who = ref?.owner ? `Waiting for ${ref.owner}` : 'Waiting for engineering';
  const topic = cleanLine(ref?.title || ref?.question || ref?.id || 'Engineering decision', 72).replace(/[?.\s]+$/, '');
  return `${who} · ${topic}`;
}

/** Plain-English summary of one typed engineering effect (no em dashes). */
export function formatEngineeringEffect(effect, record, unit = 'days') {
  if (!effect) return '';
  const decisions = allDecisions(record);
  const optName = (did, oid) => decisions.find((d) => d.id === did)?.options.find((o) => o.id === oid)?.name ?? oid;
  const decTitle = (did) => decisions.find((d) => d.id === did)?.title ?? did;
  const amount = (n) => `${n} ${Number(n) === 1 ? unit.replace(/s$/, '') : unit}`;
  switch (effect.kind) {
    case 'none':
      return effect.note ? `No product change. ${effect.note}` : 'No product change.';
    case 'price': {
      const range = effect.lo != null && effect.hi != null && effect.lo !== effect.hi ? ` (${effect.lo} to ${effect.hi})` : '';
      return `Price for "${optName(effect.decision, effect.option)}" set to ${amount(effect.n)}${range}.${effect.why ? ` ${effect.why}` : ''}`;
    }
    case 'exclude':
      return `Excludes "${optName(effect.decision, effect.option)}" in "${decTitle(effect.decision)}": ${effect.why}`;
    case 'allow':
      return `Allows "${optName(effect.decision, effect.option)}" in "${decTitle(effect.decision)}".${effect.note ? ` ${effect.note}` : ''}`;
    case 'fact': {
      const label = effect.question || allFacts(record).find((f) => f.id === effect.factId)?.q || effect.factId;
      return `Proposes fact: ${label}${effect.answer ? ` (${effect.answer})` : ''}.${effect.note ? ` ${effect.note}` : ''}`;
    }
    case 'risk':
      return `Adds ${effect.flag} sign-off requirement on "${optName(effect.decision, effect.option)}".${effect.note ? ` ${effect.note}` : ''}`;
    default:
      return '';
  }
}

/**
 * Filters accepted engineering/architecture record references from a project profile (B) for Research.
 * Excludes proposed, draft, rejected, or superseded records while preserving source citations.
 */
export function filterAcceptedProfileRecords(records) {
  if (!Array.isArray(records)) return [];
  const supersededIds = new Set(records.map((r) => r?.supersedes).filter(Boolean));
  return records
    .filter((r) => r && typeof r === 'object')
    .filter((r) => String(r.status ?? '').toLowerCase() === 'accepted')
    .filter((r) => !r.supersededBy && !supersededIds.has(r.id))
    .map((r) => ({
      id: String(r.id ?? ''),
      title: cleanLine(r.title, 160),
      link: cleanLine(r.link ?? r.file ?? r.ref, 300),
      constraint: cleanLine(r.constraint ?? r.summary ?? r.decision, 300),
      ...(r.owner ? { owner: cleanLine(r.owner, 80) } : {}),
      ...(r.commit ? { commit: cleanLine(r.commit, 40) } : {}),
      ...(r.date ? { date: cleanLine(r.date, 40) } : {}),
      ...(r.source ? { source: r.source } : {}),
    }))
    .filter((r) => r.title && r.link);
}

// ---------- record operations ----------

function nextRefId(record) {
  const existing = new Set(engineeringRefs(record).map((r) => r.id));
  for (let n = existing.size + 1; ; n++) {
    const id = `eng-${n}`;
    if (!existing.has(id)) return id;
  }
}

function findRefOrRefuse(list, refId) {
  const ref = list.find((r) => r.id === refId);
  if (!ref) refuse(`There is no engineering decision "${refId}".`);
  if (ref.status === 'superseded') refuse(`Engineering decision "${refId}" was superseded by "${ref.supersededBy}".`);
  return ref;
}

/** Flags a new engineering question on one or more decisions/options. Allowed for product and engineering. */
export function flagEngineeringQuestion(record, input, who) {
  requireSeat(who, ['product', 'engineering'], 'Only product or engineering can flag an engineering question.');
  if (!input || typeof input !== 'object' || Array.isArray(input)) refuse('Provide the engineering question details.');
  rejectBodyFields(input);

  const question = cleanLine(input.question, 500);
  if (!question) refuse('Write the product question engineering needs to answer.');

  const rawOptions = Array.isArray(input.options) ? input.options : [];
  const rawDecisions = Array.isArray(input.decisions) ? input.decisions : [];
  const rawScenarios = Array.isArray(input.scenarios) ? input.scenarios : [];

  const decisions = new Set();
  const options = new Set();
  const scenIds = new Set();

  for (const key of rawOptions) {
    if (typeof key !== 'string' || !key.includes('/')) refuse(`Option reference "${key}" must be "<decision>/<option>".`);
    const [did, oid] = key.split('/');
    findOptionOrRefuse(record, did, oid);
    options.add(`${did}/${oid}`);
    decisions.add(did);
    scenIds.add(did);
  }
  for (const did of rawDecisions) {
    findDecisionOrRefuse(record, did);
    decisions.add(did);
    scenIds.add(did);
  }
  for (const sid of rawScenarios) {
    if (typeof sid === 'string' && sid.trim()) scenIds.add(sid.trim());
  }
  if (!decisions.size && !scenIds.size) {
    refuse('Link the engineering question to at least one decision or option.');
  }

  const owner = input.owner ? cleanLine(input.owner, 80) : null;
  const link = input.link ? input.link.trim() : null;
  if (link !== null && !isValidEngineeringLink(link)) {
    refuse('Use a durable HTTPS URL or a project-relative record path such as docs/adr/0012.md.');
  }
  const priceRange = normalizePriceRange(input.priceRange);
  const title = input.title ? cleanLine(input.title, 100) : null;
  const note = input.note ? cleanLine(input.note, 240) : null;

  const next = structuredClone(record);
  next.engineeringRefs = Array.isArray(next.engineeringRefs) ? next.engineeringRefs : [];
  const id = nextRefId(next);

  if (input.supersedes) {
    const prior = findRefOrRefuse(next.engineeringRefs, input.supersedes);
    prior.status = 'superseded';
    prior.supersededBy = id;
    prior.history = [...(prior.history ?? []), { at: who.at, by: who.by, seat: who.seat, action: 'superseded', supersededBy: id }];
  }

  const ref = {
    id,
    ...(title ? { title } : {}),
    question,
    decisions: [...decisions],
    options: [...options],
    scenarios: [...scenIds],
    owner,
    link,
    status: 'open',
    ...(priceRange ? { priceRange } : {}),
    effects: [],
    history: [{
      at: who.at, by: who.by, seat: who.seat, action: 'flagged', question,
      ...(owner ? { owner } : {}),
      ...(link ? { link } : {}),
      ...(priceRange ? { priceRange } : {}),
      ...(note ? { note } : {}),
    }],
    created: { by: who.by, seat: who.seat, at: who.at },
  };
  next.engineeringRefs.push(ref);
  next.updated = who.at;

  return {
    record: next,
    log: {
      at: who.at, by: who.by, seat: who.seat, op: 'flag-engineering-question',
      args: { id, question, decisions: ref.decisions, options: ref.options, owner, link, ...(input.supersedes ? { supersedes: input.supersedes } : {}) },
    },
  };
}

/** Assigns an owner, link, or pending range to an engineering ref. Engineering seat only. */
export function assignEngineeringRef(record, refId, input, who) {
  requireSeat(who, ['engineering'], 'Only engineering can assign an engineering decision.');
  if (!input || typeof input !== 'object' || Array.isArray(input)) refuse('Provide owner, link, or price range to assign.');
  rejectBodyFields(input);

  const next = structuredClone(record);
  next.engineeringRefs = Array.isArray(next.engineeringRefs) ? next.engineeringRefs : [];
  const ref = findRefOrRefuse(next.engineeringRefs, refId);

  const hasOwner = Object.hasOwn(input, 'owner');
  const hasLink = Object.hasOwn(input, 'link');
  const hasRange = Object.hasOwn(input, 'priceRange');
  if (!hasOwner && !hasLink && !hasRange) refuse('Provide an owner, record link, or price range.');

  const before = { owner: ref.owner, link: ref.link, priceRange: ref.priceRange ?? null };
  if (hasOwner) {
    const owner = cleanLine(input.owner, 80);
    if (!owner) refuse('Owner cannot be empty.');
    ref.owner = owner;
  }
  if (hasLink) {
    const link = String(input.link ?? '').trim();
    if (!isValidEngineeringLink(link)) refuse('Use a durable HTTPS URL or a project-relative record path such as docs/adr/0012.md.');
    ref.link = link;
  }
  if (hasRange) {
    if (input.priceRange === null) delete ref.priceRange;
    else ref.priceRange = normalizePriceRange(input.priceRange);
  }
  const note = input.note ? cleanLine(input.note, 240) : null;
  ref.history = [...(ref.history ?? []), {
    at: who.at, by: who.by, seat: who.seat, action: 'assigned',
    owner: ref.owner, link: ref.link, ...(ref.priceRange ? { priceRange: ref.priceRange } : {}), ...(note ? { note } : {}),
  }];
  next.updated = who.at;

  return {
    record: next,
    log: { at: who.at, by: who.by, seat: who.seat, op: 'assign-engineering-ref', args: { id: refId, owner: ref.owner, link: ref.link }, before },
  };
}

/**
 * Resolves an engineering ref with owner, durable record link, and typed product consequences.
 * Engineering seat only. Applies price corrections and explicitly reopens incompatible choices
 * without silently deciding for product.
 */
export function resolveEngineeringRef(record, refId, input, who) {
  requireSeat(who, ['engineering'], 'Only engineering can mark an engineering decision as decided.');
  if (!input || typeof input !== 'object' || Array.isArray(input)) refuse('Provide owner, link, and product consequences.');
  rejectBodyFields(input);

  const next = structuredClone(record);
  next.engineeringRefs = Array.isArray(next.engineeringRefs) ? next.engineeringRefs : [];
  const ref = findRefOrRefuse(next.engineeringRefs, refId);

  const owner = cleanLine(input.owner ?? ref.owner, 80);
  if (!owner) refuse('Name the engineering owner before marking this decided.');

  const link = String(input.link ?? ref.link ?? '').trim();
  if (!isValidEngineeringLink(link)) {
    refuse('Attach a durable HTTPS URL or a project-relative record path such as docs/adr/0012.md.');
  }

  const effects = validateEngineeringEffects(next, input.effects);
  const note = input.note ? cleanLine(input.note, 240) : null;
  const before = { status: ref.status, owner: ref.owner, link: ref.link, effects: ref.effects ?? [] };

  const reopened = [];
  for (const effect of effects) {
    if (effect.kind === 'price') {
      const key = `${effect.decision}/${effect.option}`;
      next.prices = next.prices ?? {};
      next.prices[key] = {
        n: effect.n,
        ...(effect.lo !== undefined ? { lo: effect.lo } : {}),
        ...(effect.hi !== undefined ? { hi: effect.hi } : {}),
        by: who.by,
        at: who.at,
        why: effect.why || `Engineering decision (${link})`,
        refId,
      };
    } else if (effect.kind === 'exclude') {
      // Explicitly reopen an incompatible product choice; never silently pick another option for product.
      if (next.choices?.[effect.decision]?.option === effect.option) {
        delete next.choices[effect.decision];
        delete next.thin?.[effect.decision];
        if (!reopened.includes(effect.decision)) reopened.push(effect.decision);
      }
    }
  }

  if (input.supersedes && input.supersedes !== refId) {
    const prior = findRefOrRefuse(next.engineeringRefs, input.supersedes);
    prior.status = 'superseded';
    prior.supersededBy = refId;
    prior.history = [...(prior.history ?? []), { at: who.at, by: who.by, seat: who.seat, action: 'superseded', supersededBy: refId }];
  }

  ref.owner = owner;
  ref.link = link;
  ref.status = 'decided';
  ref.effects = effects;
  ref.decided = { by: who.by, seat: who.seat, at: who.at };
  ref.history = [...(ref.history ?? []), {
    at: who.at, by: who.by, seat: who.seat, action: 'decided', owner, link, effects,
    ...(reopened.length ? { reopened } : {}),
    ...(note ? { note } : {}),
  }];
  next.updated = who.at;

  return {
    record: next,
    log: {
      at: who.at, by: who.by, seat: who.seat, op: 'resolve-engineering-ref',
      args: { id: refId, owner, link, effects, reopened },
      before,
    },
  };
}

// ---------- engineering build stops ----------

// What changed in an order since it was last built stays with it until it is built again (record.js requeue).
const keepChanges = (prev, entry) => (prev?.changes?.length ? { ...entry, changes: prev.changes } : entry);

function descendantOrders(orders, rootId) {
  const held = new Set([rootId]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const order of orders) {
      if (!held.has(order.id) && (order.waits ?? []).some((w) => held.has(w))) {
        held.add(order.id);
        grew = true;
      }
    }
  }
  held.delete(rootId);
  return [...held];
}

/**
 * A gap child's pinned parent references (PL-076), each cited as `<parent feature id>:<ref id>` so it never collides
 * with the child's own `eng-N` ids (PL-123). Stored ids stay as pinned; `pinnedId` keeps the bare one.
 */
export function pinnedParentRefs(record) {
  const parent = record?.brief?.origin?.feature;
  // A gap of a gap pins its parent's pinned refs, already cited as `<grandparent>:<id>`: they keep that id (PL-177).
  return (record?.engineeringContext?.refs ?? []).map((r) => ({
    ...r, id: parent && !String(r.id).includes(':') ? `${parent}:${r.id}` : r.id, pinnedId: r.id,
  }));
}

/**
 * Raises a build stop of kind `engineering` targeting the engineering record owner.
 * Holds the stopped order and its transitive descendants while keeping unrelated orders moving.
 */
export function raiseEngineeringStop(record, orderId, input, who) {
  requireSeat(who, ['product', 'engineering', 'agent'], 'Only product, engineering, or the builder can raise a build stop.');
  const orders = planOrders(record);
  const order = orders.find((o) => o.id === orderId);
  if (!order) refuse(`There is no work order "${orderId}".`);
  const question = cleanLine(input?.question, 500);
  if (!question) refuse('Describe the engineering question blocking this work order.');

  // A gap child also answers to the parent references pinned when it opened (PL-076), so a stop may cite one (PL-123).
  const pinned = pinnedParentRefs(record);
  const refs = engineeringRefsForOrder(record, order);
  // A ref the builder names that is not on record falls back to the order's own engineering record. A bare parent id
  // still finds its pinned ref when the child has no ref of that id.
  const cited = input?.refId
    && ([...engineeringRefs(record), ...pinned].find((r) => r.id === input.refId)
      || pinned.find((r) => r.pinnedId === input.refId));
  const linked = cited || refs[0] || null;
  const owner = cleanLine(input?.owner || linked?.owner || 'Engineering', 80);

  const next = structuredClone(record);
  next.orders = next.orders ?? {};
  const before = next.orders[orderId] ?? { state: 'draft' };
  next.orders[orderId] = keepChanges(before, {
    state: 'question',
    kind: 'engineering',
    owner,
    refId: linked?.id ?? null,
    question,
    by: who.by,
    at: who.at,
  });

  const descendants = descendantOrders(orders, orderId);
  for (const depId of descendants) {
    const cur = next.orders[depId];
    if (cur?.state === 'done' || cur?.state === 'question' || (cur?.state === 'held' && cur.by)) continue;
    next.orders[depId] = keepChanges(cur, { state: 'held', heldByStop: orderId });
  }
  next.updated = who.at;

  return {
    record: next,
    log: {
      at: who.at, by: who.by, seat: who.seat, op: 'engineering-build-stop',
      args: { order: orderId, kind: 'engineering', owner, refId: linked?.id ?? null, question, held: descendants },
      before,
    },
  };
}

/** Resolves an engineering build stop and releases held descendants. Engineering seat only. */
export function resolveEngineeringStop(record, orderId, input, who) {
  requireSeat(who, ['engineering'], 'Only engineering can resolve an engineering build stop.');
  const orders = planOrders(record);
  const order = orders.find((o) => o.id === orderId);
  if (!order) refuse(`There is no work order "${orderId}".`);
  const current = record.orders?.[orderId];
  if (current?.state !== 'question' || current?.kind !== 'engineering') {
    refuse(`Work order "${orderId}" does not have an open engineering stop.`);
  }
  const resolution = cleanLine(input?.resolution, 500);
  if (!resolution) refuse('Describe how engineering resolved the stop.');

  const next = structuredClone(record);
  const released = Boolean(next.handoff && (next.handoff.accepted || next.handoff.released));
  const stateOf = (id) => next.orders[id]?.state ?? 'draft';
  const nextStateFor = (o) => {
    if (released) return (o.waits ?? []).every((w) => stateOf(w) === 'done') ? 'ready' : 'waiting';
    return next.handoff ? 'waiting' : 'draft';
  };

  next.orders[orderId] = keepChanges(current, { state: nextStateFor(order), resolvedBy: who.by, resolvedAt: who.at, resolution });
  const releasedOrders = [];
  for (const depId of descendantOrders(orders, orderId)) {
    const dep = orders.find((o) => o.id === depId);
    const cur = next.orders[depId];
    if (cur?.state === 'held' && cur.heldByStop === orderId) {
      const stillBlocked = (dep?.waits ?? []).some((w) => next.orders[w]?.state === 'question' || next.orders[w]?.state === 'held');
      if (!stillBlocked) {
        next.orders[depId] = keepChanges(cur, { state: nextStateFor(dep) });
        releasedOrders.push(depId);
      }
    }
  }
  next.updated = who.at;

  return {
    record: next,
    log: {
      at: who.at, by: who.by, seat: who.seat, op: 'resolve-engineering-stop',
      args: { order: orderId, owner: current.owner, refId: current.refId, resolution, released: releasedOrders },
      before: current,
    },
  };
}

// ---------- local hand-over drafts (zero external traffic) ----------

export const DEFAULT_ADR_TEMPLATE = `# {{title}}

- Feature: {{feature}}
- Status: Proposed
- Owner: {{owner}}
- Date: {{date}}

## Context

{{question}}

### Product scenario

{{scenario}}

### Options already priced

{{options}}

### What product needs back

{{needBack}}

## Engineering decision

<!-- For engineering to complete -->

## Consequences for product

<!-- Link back to Playout with price, allowed or excluded options, facts, or risk flags -->
`;

function buildDraftContext(record, ref, project = {}) {
  const unit = project?.unit ?? 'days';
  const decisions = allDecisions(record).filter((d) => (ref.decisions ?? []).includes(d.id) || (ref.scenarios ?? []).includes(d.id));
  const scenarioBlocks = decisions.map((d) => {
    const g = givenOf(record, d);
    const chosenId = record.choices?.[d.id]?.option;
    const chosen = d.options.find((o) => o.id === chosenId);
    return `Decision: ${d.title}\nGiven ${g}\nWhen ${d.when}\n${chosen ? `Current choice: ${chosen.name} (${chosen.then})` : 'Current choice: open'}`;
  });
  const optionLines = decisions.flatMap((d) => d.options.map((o) => {
    const ov = optionView(record, d, o);
    const pending = pendingEngineeringRange(record, d.id, o.id);
    const lo = pending?.lo ?? ov.cost.lo;
    const hi = pending?.hi ?? ov.cost.hi;
    const price = lo !== hi ? `${lo} to ${hi} ${unit}` : `${ov.cost.n} ${unit}`;
    const targeted = (ref.options ?? []).includes(`${d.id}/${o.id}`) ? ' [needs engineering decision]' : '';
    const today = o.today ? ` Today: ${o.today.replace(/[.\s]+$/, '')} (${o.today_ref || 'unconfirmed'}).` : '';
    return `- ${d.title} / ${o.name}: ${price}${targeted}. ${o.tradeoff}${today}`;
  }));
  const rangeNote = ref.priceRange ? `${ref.priceRange.lo} to ${ref.priceRange.hi} ${unit}` : '';
  const needBack = [
    '- Accepted engineering record link (HTTPS URL or project-relative path)',
    '- Engineering owner',
    '- Product consequences: firm price or range, options allowed or ruled out, any new fact, or risk sign-off (or "No product change")',
  ].join('\n');
  const title = ref.title || cleanLine(ref.question, 72).replace(/[?.\s]+$/, '');
  const sliceNum = decisions.length && decisions.every((d) => sliceOf(record, d.id) === 2) ? 2 : 1;
  return {
    title,
    feature: record.title,
    slice: String(sliceNum),
    owner: ref.owner || 'Engineering',
    date: (ref.created?.at ?? record.updated ?? '').slice(0, 10) || 'TBD',
    question: ref.question,
    scenario: scenarioBlocks.join('\n\n') || 'See linked feature scenarios.',
    options: optionLines.join('\n') || 'No options priced yet.',
    estimate: rangeNote || (decisions[0]?.options[0]?.cost?.n != null ? String(decisions[0].options[0].cost.n) : ''),
    needBack,
  };
}

/** Populates the team's supplied ADR template (or default) locally, leaving engineering's conclusion blank. */
export function renderEngineeringAdrDraft(record, ref, { templateText, project } = {}) {
  const ctx = buildDraftContext(record, ref, project);
  const template = typeof templateText === 'string' && templateText.trim() ? templateText : DEFAULT_ADR_TEMPLATE;
  return fill(template, ctx).replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

const WHITELISTED_ISSUE_SOURCES = new Set([
  'title', 'body', 'scenarioMarkdown', 'estimate', 'size', 'owner', 'feature', 'question', 'options', 'needBack',
]);

/** Builds a copyable local issue draft using Playbook D's output field mapping (zero tracker traffic). */
export function renderEngineeringIssueDraft(record, ref, { project } = {}) {
  const ctx = buildDraftContext(record, ref, project);
  const body = [
    `## Question for engineering`,
    '',
    ctx.question,
    '',
    `## Product scenario`,
    '',
    ctx.scenario,
    '',
    `## Options already priced`,
    '',
    ctx.options,
    '',
    `## What product needs back`,
    '',
    ctx.needBack,
  ].join('\n');

  const sourceValues = {
    title: `${record.title}: ${ctx.title}`,
    body,
    scenarioMarkdown: body,
    estimate: ctx.estimate || 'TBD',
    size: ctx.estimate || 'TBD',
    owner: ctx.owner,
    feature: ctx.feature,
    question: ctx.question,
    options: ctx.options,
    needBack: ctx.needBack,
  };

  const outputs = effectivePlaybook(record, project).outputs ?? {};
  const mapping = outputs.fields && typeof outputs.fields === 'object' ? outputs.fields : { title: 'title', body: 'body', estimate: 'estimate' };
  const fields = {};
  for (const [targetField, sourceField] of Object.entries(mapping)) {
    if (typeof sourceField === 'string' && WHITELISTED_ISSUE_SOURCES.has(sourceField)) {
      fields[targetField] = sourceValues[sourceField];
    }
  }
  if (!Object.keys(fields).length) {
    fields.title = sourceValues.title;
    fields.body = sourceValues.body;
  }

  const lines = [
    `Title: ${fields.title ?? sourceValues.title}`,
    ...(fields.estimate !== undefined ? [`Estimate: ${fields.estimate}`] : []),
    `Owner: ${ctx.owner}`,
    '',
    fields.body ?? body,
  ];
  return {
    tracker: outputs.tracker ?? 'Local draft',
    fields,
    text: `${lines.join('\n').trim()}\n`,
  };
}

// ---------- ready check and render extension ----------

/** Ready-check extension registered under 'engineering-refs'. Returns [] on old records with no engineeringRefs. */
export function checkEngineeringReady(record, project = {}, opts = {}) {
  const all = engineeringRefs(record);
  if (!all.length) return [];

  const problems = [];
  for (const ref of openEngineeringHolds(record, project, opts)) {
    const linkPart = ref.link ? ` (${ref.link})` : '';
    problems.push(`${formatEngineeringHoldLabel(ref)}${linkPart}`);
  }

  const chosen = scenarios(record, 1).filter((s) => s.option);
  for (const ex of engineeringExclusions(record, opts)) {
    const hit = chosen.find((s) => s.id === ex.decision && s.option === ex.option);
    if (hit) {
      problems.push(`"${hit.title}" uses an option excluded by engineering decision (${ex.ref.link}): ${ex.why}`);
    }
  }

  for (const risk of engineeringRiskHolds(record, project, opts)) {
    problems.push(`"${risk.title}" needs a ${risk.flag} sign-off from engineering decision (${risk.ref.link})`);
  }

  const sliceRefs = engineeringRefsForSlice(record, 1);
  if (!problems.length && !sliceRefs.length) return [];
  return [{
    id: 'engineering-refs',
    label: 'Engineering decisions resolved',
    pass: problems.length === 0,
    detail: problems.join('; ') || `${sliceRefs.length} ${sliceRefs.length === 1 ? 'record' : 'records'} linked`,
  }];
}

/** A ref's consequences in words: from its effects, or as a pinned parent ref carries them, already worded (PL-076). */
function refConsequences(ref, record, unit) {
  if (Array.isArray(ref.effects)) return ref.effects.map((e) => formatEngineeringEffect(e, record, unit)).filter(Boolean);
  return Array.isArray(ref.consequences) ? ref.consequences.filter(Boolean) : [];
}

function formatRefBullet(ref, record, unit) {
  const status = ref.status === 'decided' ? 'Decided' : 'Open';
  const owner = ref.owner || 'Unassigned';
  const link = ref.link ? ` · ${ref.link}` : '';
  const consequences = refConsequences(ref, record, unit);
  const summary = ref.status === 'decided' && consequences.length
    ? ` Consequences: ${consequences.join(' ')}`
    : ref.priceRange
      ? ` Estimated range: ${ref.priceRange.lo} to ${ref.priceRange.hi} ${unit}.`
      : '';
  return `- ${ref.title || ref.question} (${status}, ${owner}${link}). ${ref.title ? `${ref.question} ` : ''}${summary.trim()}`.trim();
}

export const engineeringRenderExtension = {
  context(record, project, _base, opts) {
    const refs = activeEngineeringRefs(record, opts);
    if (!refs.length) return {};
    const unit = project?.unit ?? 'days';
    return {
      engineeringRefs: refs.map((r) => ({
        id: r.id,
        title: r.title || r.question,
        question: r.question,
        owner: r.owner || 'Unassigned',
        link: r.link || '',
        status: r.status,
        consequences: (r.effects ?? []).map((e) => formatEngineeringEffect(e, record, unit)).filter(Boolean).join(' '),
      })),
      hasEngineeringRefs: true,
    };
  },

  specBlocks(record, project, _context, opts) {
    const refs = activeEngineeringRefs(record, opts);
    if (!refs.length) return [];
    const unit = project?.unit ?? 'days';
    return [
      ['## Engineering decisions', '', ...refs.map((r) => formatRefBullet(r, record, unit))].join('\n'),
    ];
  },

  orderSections(record, project, item, _context, opts) {
    const refs = engineeringRefsForOrder(record, item.order, opts);
    const stop = record.orders?.[item.order.id];
    const unit = project?.unit ?? 'days';
    const lines = [];
    if (opts?.lean) {
      if (stop?.state === 'question' && stop.kind === 'engineering') lines.push('## Engineering question', '', `- ${stop.question}`, '');
      // Each names its owner, who answers a stop on it: a pinned parent ref's is not the child's (PL-177).
      const leanRefs = refs.map((r) => {
        const about = [r.owner, r.status === 'decided' ? null : 'still open'].filter(Boolean).join(', ');
        return `- ${r.title || r.question}${about ? ` (${about})` : ''}${r.link ? `: ${r.link}` : ''}`;
      });
      if (leanRefs.length) lines.push('## Engineering records', '', ...leanRefs, '');
      return lines;
    }
    if (stop?.state === 'question' && stop.kind === 'engineering') {
      lines.push('## Engineering stop', '', `- Owner: ${stop.owner}. Question: ${stop.question}`, '');
    }
    if (refs.length) {
      lines.push('## Engineering records', '', ...refs.map((r) => formatRefBullet(r, record, unit)), '');
    }
    return lines;
  },

  backlogFields(record, project, backlog, _context, opts) {
    const refs = activeEngineeringRefs(record, opts);
    const hasStops = Object.values(record.orders ?? {}).some((o) => o?.kind === 'engineering');
    if (!refs.length && !hasStops && !pinnedParentRefs(record).length) return {};
    const unit = project?.unit ?? 'days';
    const orders = (backlog.work_orders ?? []).map((wo) => {
      const matched = engineeringRefsForOrder(record, { id: wo.id, scenario: wo.scenario }, opts);
      const stop = record.orders?.[wo.id];
      const extra = {};
      if (matched.length) {
        extra.engineering_refs = matched.map((r) => ({
          id: r.id, question: r.question, owner: r.owner, link: r.link, status: r.status,
          consequences: refConsequences(r, record, unit),
        }));
      }
      if (stop?.state === 'question' && stop.kind === 'engineering') {
        extra.engineering_stop = { owner: stop.owner, refId: stop.refId ?? null, question: stop.question };
      }
      return Object.keys(extra).length ? { ...wo, ...extra } : wo;
    });
    return {
      engineering_refs: refs.map((r) => ({
        id: r.id, question: r.question, owner: r.owner, link: r.link, status: r.status,
        decisions: r.decisions ?? [], options: r.options ?? [], scenarios: r.scenarios ?? [],
        effects: r.effects ?? [],
      })),
      work_orders: orders,
    };
  },

  briefSections(record, project, _context, opts) {
    const refs = activeEngineeringRefs(record, opts);
    if (!refs.length) return [];
    const unit = project?.unit ?? 'days';
    return ['## Engineering records', '', ...refs.map((r) => formatRefBullet(r, record, unit)), ''];
  },
};

export function registerEngineeringRefsCore() {
  registerReadyCheck('engineering-refs', checkEngineeringReady);
  registerRenderExtension('engineering-refs', engineeringRenderExtension);
}

export function unregisterEngineeringRefsCore() {
  unregisterReadyCheck('engineering-refs');
  unregisterRenderExtension('engineering-refs');
}
