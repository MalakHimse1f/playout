// The feature record and every operation on it (docs/ARCHITECTURE.md, sections 2 and 3).
// Operations return { record, log }: a new record and the line to append to log.jsonl.
// Nothing here mutates its input or reads a clock: dates arrive as `who.at`.

import { Refused } from './refused.js';
import { OWNER, holds } from './seats.js';
import { libraryComponent, screenComponents } from './library.js';
import { optionExcludedByEngineering } from './engineering-refs.js';
import { DV } from '../../kits/devices/devices.js';
import { PLATFORMS, TEXT_FIXES, WIDTHS, componentChoicesFor, platformOf, servesTargets, siblingLists } from './layout-studio.js';
import {
  SIZING_METHOD,
  classifyOrderKind,
  estimateOption,
  estimateSlice,
  formatMinutes,
  formatTokenRange,
  isAgentTime,
  measuredTokens,
  optionSizeLabel,
  optionWeight,
  sliceOutcome,
} from './sizing.js';
import { discoveryChoices, discoveryProblem } from './discovery.js';
import { signoffOf, verdictState } from './verdicts.js';
import { conceptOf, conceptStates, CONCEPT_DEPTHS } from './concept.js';
import { featureBuildSummary, featureTargets, featureTargetStates, projectTargets, requestTargetOp, setTargetsOp } from './targets.js';

/** @typedef {{ by: string, seat: 'product'|'engineering'|'lead'|'owner'|'agent', at: string }} Who */

/** An operation the rules do not allow. The message says why and what to do instead. */
export { Refused };

const refuse = (message) => {
  throw new Refused(message);
};

const COMMENT_KINDS = ['question', 'scope', 'style', 'requirement'];
const COMMENT_TARGETS = ['part', 'decision', 'option', 'fact', 'scope', 'order', 'screen'];
const VERSION_KINDS = ['new-option', 'other-option', 'cut'];
const ORDER_STATES = ['draft', 'waiting', 'ready', 'held', 'question', 'done'];
const STORED_STAGES = ['ground', 'research', 'facts', 'decisions', 'layout', 'plan'];
const NO_REPOSITORY = 'No repository was read. Nothing is known yet about how this will be built.';

export const RECORD_EXT_VERSION = 1;
export const HANDOFF_SNAPSHOT_VERSION = 1;
export const KIT_CATEGORIES = ['components', 'devices', 'surfaces', 'presets'];
export const DEFAULT_STEPS = ['brief', 'research', 'decide', 'scope', 'layout', 'spec', 'backlog'];
export const PROTECTED_STEPS = ['research', 'decide'];

// Registration seams so Wave 2/3 packages extend ready checks and policy rules without editing record.js.
const READY_CHECK_EXTENSIONS = new Map(); // id -> (record, project, opts) => ReadyLine[]
const POLICY_ADAPTERS = new Map();        // id -> { effectiveSteps?, checkBacking?, checkSettle? }

export function registerReadyCheck(id, fn) {
  if (typeof id !== 'string' || !id.trim()) throw new Error('Ready check id must be a nonempty string.');
  if (typeof fn !== 'function') throw new Error('Ready check must be a function.');
  READY_CHECK_EXTENSIONS.set(id, fn);
}

export function unregisterReadyCheck(id) {
  READY_CHECK_EXTENSIONS.delete(id);
}

export function registerPolicyAdapter(id, adapter) {
  if (typeof id !== 'string' || !id.trim()) throw new Error('Policy adapter id must be a nonempty string.');
  if (!adapter || typeof adapter !== 'object') throw new Error('Policy adapter must be an object.');
  POLICY_ADAPTERS.set(id, adapter);
}

export function unregisterPolicyAdapter(id) {
  POLICY_ADAPTERS.delete(id);
}

const round = (n) => Math.round(n * 100) / 100;
const sum = (numbers) => round(numbers.reduce((a, b) => a + b, 0));
const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const priceKey = (decisionId, optionId) => `${decisionId}/${optionId}`;

// ---------- the spec template ----------

/** The spec templates every project has. Any other name is a file of the project's own. */
export const BUILT_IN_TEMPLATES = ['gwt', 'ears', 'story', 'checklist'];

/**
 * Why there is no template to write the spec with, or null. The server puts the text of a team's own file in
 * `project.templateText`, and leaves it out when there is no such file.
 */
export function templateMissing(project) {
  const name = project.playbook?.template ?? 'gwt';
  if (BUILT_IN_TEMPLATES.includes(name) || typeof project.templateText === 'string') return null;
  return `The spec template "${name}" is missing: there is no file .playout/${name} in the project. Add it, or set "playbook.template" to ${BUILT_IN_TEMPLATES.join(', ')}.`;
}

// ---------- reading the record ----------

export const allFacts = (record) => record.stage.facts?.facts ?? [];

/** Who the stand-in product manager of an unattended run signs as (server/pipeline.js). It is not a person. */
export const STAND_IN = 'auto';
export const planOrders = (record) => correctedOrders(record.stage.plan?.orders ?? [], record.corrections);

// A person's correction to a line of a work order. The plan as the agent wrote it stays as it was; a correction is a
// layer over it, matched by the line it replaces, so a line that is no longer there is simply not changed.
export const ORDER_FIELDS = ['title', 'goal', 'done', 'dont', 'stop'];
export const sameLine = (a, b) => String(a ?? '').replace(/\s+/g, ' ').trim() === String(b ?? '').replace(/\s+/g, ' ').trim();
const correctedCache = new WeakMap();
function correctedOrders(orders, corrections) {
  const own = (corrections ?? []).filter((c) => c.order && ORDER_FIELDS.includes(c.field));
  if (!own.length) return orders;
  const cached = correctedCache.get(corrections);
  if (cached?.orders === orders) return cached.result;
  const result = orders.map((order) => {
    const mine = own.filter((c) => c.order === order.id);
    if (!mine.length) return order;
    const next = { ...order, done: [...order.done], dont: [...order.dont], stop: [...order.stop] };
    for (const c of mine) {
      if (c.field === 'title' || c.field === 'goal') {
        if (c.after) next[c.field] = c.after;
        continue;
      }
      const list = next[c.field];
      const at = c.before ? list.findIndex((line) => sameLine(line, c.before)) : -1;
      if (at >= 0 && c.after) list[at] = c.after;
      else if (at >= 0) list.splice(at, 1);
      else if (!c.before && c.after) list.push(c.after);
    }
    return next;
  });
  correctedCache.set(corrections, { orders, result });
  return result;
}

/**
 * The feature's decisions as the record keeps them: the drafted ones (`stage.decisions.decisions`), then those added
 * later (`extra.decisions`, such as a capability added from Ask). The one list every reader of a decision's own
 * fields goes through, its `link` above all (PL-172), so no decision is left out for where it was added.
 */
export function featureDecisions(record) {
  // A record may leave out `extra` (recordShapeProblem allows it): a minimal one, `stage: {}`, has no decisions (PL-162).
  return [record?.stage?.decisions?.decisions, record?.extra?.decisions].flatMap((list) => (Array.isArray(list) ? list : [])).filter((d) => d && typeof d === 'object');
}

/** Decisions from the decisions stage, plus what settled versions added later and answers in a person's own words. */
export function allDecisions(record) {
  return featureDecisions(record).map((d) => {
    const own = ownEntry(record, d.id);
    const added = [...(record.extra?.options?.[d.id] ?? []), ...(own ? [ownOption(own)] : [])];
    return added.length ? { ...d, options: [...d.options, ...added] } : d;
  });
}

// ---------- an answer in a person's own words ----------
// Any decision can be answered in words nobody proposed. The words are kept beside the choices, in `record.own`, and
// show as one more option of the decision, `own`, so every later step reads them as it reads a proposed option. An
// agent estimates its cost (`estimateOwn`); until then it costs nothing, says so, and holds the ready check.
//
// What the feature record stores, and the one place its shape is written down (older records have neither field):
//
//   record.own[decisionId] = {
//     text,             // the answer as written, tidied (tidyWords), 1 to OWN_MAX characters
//     by, seat, at,     // who wrote it last, and when
//     estimate?: {      // an agent's estimate; it counts only while `for` equals `text`
//       for, cost: { n, lo, hi, basis }, tradeoff, states, states_change, flags, needs_eng, by, at,
//     },
//   }
//   record.choices[decisionId] = { option, by, at, note? }   // option OWN ('_own') chooses the answer above;
//                                                            // note: up to NOTE_MAX characters, on a proposed
//                                                            // option only (own words say it all themselves)
//
// A price an engineer corrected (record.prices[`${decisionId}/_own`]), sign-offs on the answer and the estimate hold
// for its words as they were: new words drop them, and an agent estimates the new words; so does a restore that
// brings back other words. Records saved before Dec 4 2026 used the id 'own'; upgradeOwn reads them.
// Line breaks are kept in the record and in backlog.json. A Gherkin step is one line, so spec.md, slice.feature and
// brief.md print a multi-line answer on one line.

/** The option id of an answer in own words. It cannot match a proposed option's id (/^[a-z0-9][a-z0-9-]*$/). */
export const OWN = '_own';
const LEGACY_OWN = 'own';
export const OWN_MAX = 2000;
export const NOTE_MAX = 500;
/** The fields of an agent's estimate the record keeps, besides `for`, `by` and `at`. */
const ESTIMATE_KEYS = ['cost', 'tradeoff', 'states', 'states_change', 'flags', 'needs_eng'];

/** `optionId` as it is read now: the old id of an answer in own words, where no proposed option has it, is OWN. */
export function ownId(record, decisionId, optionId) {
  if (optionId !== LEGACY_OWN || !record?.own?.[decisionId]) return optionId;
  const proposed = featureDecisions(record).find((d) => d.id === decisionId);
  const taken = [...(proposed?.options ?? []), ...(record.extra?.options?.[decisionId] ?? [])].some((o) => o.id === LEGACY_OWN);
  return taken ? optionId : OWN;
}

/** A record saved with the old id of answers in own words, read with OWN. Others are returned as they are. */
export function upgradeOwn(record) {
  if (!record?.own) return record;
  const ids = Object.keys(record.own).filter((id) => ownId(record, id, LEGACY_OWN) === OWN);
  if (!ids.length) return record;
  const next = { ...record, choices: { ...record.choices }, prices: { ...record.prices } };
  for (const id of ids) {
    if (next.choices[id]?.option === LEGACY_OWN) next.choices[id] = { ...next.choices[id], option: OWN };
    const old = priceKey(id, LEGACY_OWN);
    if (next.prices[old]) { next.prices[priceKey(id, OWN)] = next.prices[old]; delete next.prices[old]; }
  }
  next.signoffs = (record.signoffs ?? []).map((x) => (ids.includes(x.decision) && x.option === LEGACY_OWN ? { ...x, option: OWN } : x));
  return next;
}

/** The answer in own words to a decision: { text, by, seat, at, estimate? }, or null. Older records have none. */
export const ownEntry = (record, decisionId) => record?.own?.[decisionId] ?? null;

/** The agent's estimate of an answer in own words, while it is for the words as they stand. */
export const ownEstimate = (entry) => (entry?.estimate && entry.estimate.for === entry.text ? entry.estimate : null);

/** Words as they are kept: line breaks as \n, no control characters, no trailing spaces, at most one blank line. */
export function tidyWords(text) {
  return String(text ?? '').replace(/\r\n?/g, '\n').replace(/\t/g, ' ')
    // control characters, and the bidirectional overrides that would show the words, or a refusal quoting them, reversed
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b\u202a-\u202e\u2028\u2029\u2066-\u2069\ufeff]/g, '')
    .split('\n').map((line) => line.trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Why these words cannot be kept, or null. `what` starts the sentence. An empty note is allowed: it removes the note. */
export function wordsProblem(text, max, what, { empty = false } = {}) {
  if (typeof text !== 'string') return `${what} is text.`;
  const clean = tidyWords(text);
  if (!clean) return empty ? null : `${what} cannot be empty.`;
  if (!/[\p{L}\p{N}]/u.test(clean)) return `${what} needs words, not only symbols.`;
  // Counted as the field's counter counts them: "2,199 / 2,000".
  if (clean.length > max) return `${what} is ${clean.length.toLocaleString('en-US')} characters long. Keep it to ${max.toLocaleString('en-US')}.`;
  return null;
}

function keptWords(text, max, what, options) {
  const why = wordsProblem(text, max, what, options);
  if (why) refuse(why);
  return tidyWords(text);
}

/** A short name for an answer: its first line, cut at a word near 60 characters. */
export function ownName(text) {
  const first = tidyWords(text).split('\n')[0];
  if (first.length <= 60) return first;
  const cut = first.slice(0, 60);
  const space = cut.lastIndexOf(' ');
  return `${(space > 30 ? cut.slice(0, space) : cut).replace(/[\s,.;:]+$/, '')}…`;
}

function ownOption(entry) {
  const estimate = ownEstimate(entry);
  return {
    id: OWN, own: true, name: ownName(entry.text), then: entry.text,
    cost: estimate ? structuredClone(estimate.cost) : { n: 0, lo: 0, hi: 0, basis: 'Not estimated yet' },
    estimated: Boolean(estimate),
    thin: false, tradeoff: estimate?.tradeoff ?? '', evidence: `Written by ${entry.by}`, footing: 'stated',
    needs_eng: estimate?.needs_eng ?? false, flags: [...(estimate?.flags ?? [])], states: structuredClone(estimate?.states ?? []), effects: [],
    statesChange: estimate?.states_change ?? '',
    by: entry.by, at: entry.at,
  };
}

/** The decisions on the path whose chosen answer is in own words with neither an estimate for those words nor an engineer's price. */
export function unestimated(record) {
  const own = Object.keys(record?.own ?? {});
  if (!own.length) return [];
  return path(record).map((d) => d.id).filter((id) => own.includes(id) && record.choices[id]?.option === OWN
    && !ownEstimate(record.own[id]) && !record.prices[priceKey(id, OWN)]);
}

const findDecision = (record, id) => allDecisions(record).find((d) => d.id === id) ?? refuse(`There is no decision "${id}".`);
const findOption = (decision, id) => decision.options.find((o) => o.id === id) ?? refuse(`Decision "${decision.id}" has no option "${id}".`);
const findFact = (record, id) => allFacts(record).find((f) => f.id === id) ?? refuse(`There is no fact "${id}".`);
const findComment = (record, id) => record.comments.find((c) => c.id === id) ?? refuse(`There is no comment "${id}".`);

export const thinOption = (decision) => decision.options.find((o) => o.thin);

/** Every node of one wireframe screen, in drawing order. */
export function wireNodes(screen) {
  const bodies = [screen.body, ...(screen.panes ?? []).map((p) => p.body), screen.sheet?.body];
  const walk = (nodes) => (nodes ?? []).flatMap((node) => [node, ...walk(node.c)]);
  return bodies.flatMap(walk);
}

/** The navigation items of a screen, its sheet and its panes. */
export const wireNavItems = (screen) => [screen.nav, screen.sheet, ...(screen.panes ?? []).map((p) => p.nav)]
  .flatMap((bar) => [...(bar?.lead ?? []), ...(bar?.trail ?? [])]);

/**
 * Every part on one wireframe screen: [{ id, node }]. A node's kind is its type. The parts that are
 * not nodes are 'nav-item', 'tab', 'sheet', 'alert', 'panes' and 'action' (an alert action, or the
 * control of a row).
 */
export function wireParts(screen) {
  const as = (node) => (part) => ({ id: part?.id, node, label: part?.label ?? part?.icon ?? '' });
  const nodes = wireNodes(screen);
  return [
    ...wireNavItems(screen).map(as('nav-item')),
    ...(screen.tabs?.items ?? []).map(as('tab')),
    // Rows of one view differ in what they show, so a row's text is not part of what it is.
    ...nodes.map((n) => ({ id: n.id, node: n.t, label: n.t === 'row' ? '' : n.label ?? '' })),
    ...nodes.map((n) => ({ id: n.act, node: 'action', label: '' })),
    ...(screen.panes ?? []).map(as('panes')),
    as('sheet')(screen.sheet),
    as('alert')(screen.alert),
    ...(screen.alert?.actions ?? []).map(as('action')),
  ].filter((part) => part.id);
}

export const wirePartIds = (screen) => wireParts(screen).map((part) => part.id);

// ---------- which decisions apply ----------

// A fact counts once a person confirmed it, or it is assumed. One waiting on engineering does not.
export const isFactReadyToContinue = (entry) => Boolean(entry) && (entry.state === 'confirmed' || entry.state === 'assumed');
const isAnswered = isFactReadyToContinue;

/** Selects the research-proposed answer when eligible, else the first answer not requiring unpriced engineering work. */
export function eligibleFactAnswer(fact) {
  const answers = fact?.answers ?? [];
  return [answers.find((a) => a.id === fact.proposed), ...answers].find((a) => a && !a.needs_eng) ?? null;
}

export const factState = (record, factId) => record?.facts?.[factId]?.state ?? 'open';

/** Whether every fact has enough of an answer (confirmed or assumed) to continue into decisions, layout, and plan. */
export function factsReadyToContinue(record) {
  const pending = allFacts(record).filter((f) => !isFactReadyToContinue(record?.facts?.[f.id]));
  return { ok: pending.length === 0, pending };
}

/** Whether every fact is explicitly confirmed for release / hand-off. */
export function factsConfirmedForRelease(record) {
  const unconfirmed = allFacts(record)
    .filter((f) => record?.facts?.[f.id]?.state !== 'confirmed')
    .map((fact) => ({ fact, state: factState(record, fact.id) }));
  return { ok: unconfirmed.length === 0, unconfirmed };
}

// ---------- optional versioned record extensions (pure selectors) ----------

export const briefMode = (record) => (record?.brief?.mode === 'single' ? 'single' : 'standard');
export const briefOrigin = (record) => record?.brief?.origin ?? null;
/**
 * The slice a request to skip a step is for: the one it was asked in (`slice`). One kept before PL-131 has none, so it
 * is for the slice that was open when it was asked; when that cannot be told, for none (null), as sliceExceptions does.
 */
export const departureSlice = (record, d) => d?.slice ?? sliceAt(record, d?.requested?.at);
const allDepartures = (record) => (Array.isArray(record?.departures) ? record.departures.filter(Boolean) : []);
/**
 * The current slice's requests to skip a step. Each holds only for its own slice: earlier slices' stay on the record
 * as history. Everything that skips a step, lists requests or approves one reads these.
 */
export const sliceDepartures = (record) => allDepartures(record).filter((d) => departureSlice(record, d) === sliceNumber(record));
/** The current slice's granted requests: the steps this slice skips. */
export const approvedDepartures = (record) => sliceDepartures(record).filter((d) => d.status === 'approved');
/** Requests granted for earlier slices, kept as history. They skip nothing now. */
export const pastDepartures = (record) => allDepartures(record).filter((d) => d.status === 'approved' && departureSlice(record, d) !== sliceNumber(record));
/** How a playbook slot answer is looked up: its slot and scope ("slice-1" for the slice being built, or a scenario id). */
export const slotAnswerKey = (slotId, scopeId) => `${slotId}::${scopeId}`;
/**
 * The slice a playbook slot answer was given for: the one it was given in (`slice`). One kept before PL-132 has none,
 * so it is for the slice that was open when it was given; when that cannot be told, for none, as departureSlice does.
 */
export const slotAnswerSlice = (record, a) => a?.slice ?? sliceAt(record, a?.at);
const storedSlotAnswers = (record) => (record?.slotAnswers && typeof record.slotAnswers === 'object'
  ? Object.entries(record.slotAnswers).filter(([, a]) => a && typeof a === 'object')
  : []);
const answerKeyOf = (key, a) => (a.slot && a.scopeId ? slotAnswerKey(a.slot, a.scopeId) : key);
/**
 * The current slice's playbook slot answers, by slotAnswerKey. Each slice answers its own slots: earlier slices'
 * answers stay on the record as history. Everything that shows, checks, renders or exports slot answers reads these.
 */
export function slotAnswers(record) {
  if (!record) return {};
  const n = sliceNumber(record);
  const out = {};
  for (const [key, a] of storedSlotAnswers(record)) {
    if (slotAnswerSlice(record, a) !== n) continue;
    const k = answerKeyOf(key, a);
    if (!out[k] || String(out[k].at ?? '') <= String(a.at ?? '')) out[k] = a;
  }
  return out;
}
/** Slot answers given for earlier slices, kept as history. They answer nothing now. */
export const pastSlotAnswers = (record) => (record
  ? storedSlotAnswers(record).map(([, a]) => a).filter((a) => slotAnswerSlice(record, a) !== sliceNumber(record))
  : []);
/**
 * The record's stored slot answers with `entry` set for the current slice, which it is stamped with. It replaces only
 * the current slice's answer to the same slot and scope; earlier slices' answers are kept. Slice 1 stores an answer
 * under its slotAnswerKey, as before PL-132; a later slice adds its number ("event::slice-1::2").
 */
export function withSlotAnswer(record, entry) {
  const n = sliceNumber(record);
  const k = slotAnswerKey(entry.slot, entry.scopeId);
  const store = n === 1 ? k : `${k}::${n}`;
  const stamped = { ...entry, slice: n };
  const out = {};
  const kept = record.slotAnswers && typeof record.slotAnswers === 'object' ? record.slotAnswers : {};
  for (const [key, a] of Object.entries(kept)) {
    if (key !== store && a && typeof a === 'object' && slotAnswerSlice(record, a) === n && answerKeyOf(key, a) === k) continue;
    out[key] = key === store ? stamped : a;
  }
  out[store] = stamped;
  return out;
}
export const askProposals = (record) => (Array.isArray(record?.askProposals) ? record.askProposals : []);
export const surfaceInstances = (record) => (Array.isArray(record?.surfaces) ? record.surfaces : []);
export const engineeringRefs = (record) => (Array.isArray(record?.engineeringRefs) ? record.engineeringRefs : []);

export function actualsFor(record, releaseId = null) {
  const all = Array.isArray(record?.actuals) ? record.actuals : [];
  const superseded = new Set(all.map((a) => a.supersedes).filter(Boolean));
  return all.filter((a) => !superseded.has(a.id) && (releaseId === null || a.releaseId === releaseId));
}

export function activeKitTrials(record) {
  const found = [];
  if (record?.kitTrial) found.push({ kind: 'components', ...record.kitTrial });
  for (const [kind, trial] of Object.entries(record?.kitTrials ?? {})) {
    if (!trial || (kind === 'components' && record?.kitTrial)) continue;
    found.push({ kind, ...trial });
  }
  return found;
}

export function profileReference(record, project = null, opts = {}) {
  if (!opts.ignoreFrozenPolicy && record?.handoff) {
    if (record.handoff.snapshot) return record.handoff.snapshot.profile ?? null;
    // An old hand-off without a snapshot keeps only what it stored, never today's live project profile.
    return record.profileRef ?? null;
  }
  return record?.profileRef ?? project?.profileRef ?? null;
}

export function kitDigests(record, project = null, opts = {}) {
  if (!opts.ignoreFrozenPolicy && record?.handoff?.snapshot?.kits) return record.handoff.snapshot.kits;
  const digests = {};
  const comp = record?.kitPin ?? (record?.kitWork ? { id: record.kitWork.id, digest: record.kitWork.digest } : null);
  if (comp && comp.id !== null) digests.components = { id: comp.id, ...(comp.digest ? { digest: comp.digest } : {}) };
  for (const [kind, pin] of Object.entries(record?.kitPins ?? {})) {
    if (KIT_CATEGORIES.includes(kind) && pin && pin.id !== null) digests[kind] = { id: pin.id, ...(pin.digest ? { digest: pin.digest } : {}), ...(pin.target ? { target: pin.target } : {}), ...(pin.byTarget ? { byTarget: pin.byTarget } : {}) };
  }
  if (!opts.ignoreFrozenPolicy && record?.handoff) return digests;
  for (const [kind, pin] of Object.entries(project?.kitPins ?? {})) {
    if (!KIT_CATEGORIES.includes(kind) || !pin || pin.id === null) continue;
    const saved = digests[kind];
    if (!saved) digests[kind] = { ...pin };
    else if (pin.byTarget) {
      const byTarget = saved.byTarget ?? { [saved.target ?? saved.id]: saved };
      digests[kind] = { ...saved, byTarget: { ...pin.byTarget, ...byTarget } };
    }
  }
  return digests;
}

export function priceScaleFor(record, project = null, opts = {}) {
  if (!opts.ignoreFrozenPolicy && record?.handoff) {
    if (record.handoff.snapshot?.pricing) return record.handoff.snapshot.pricing.scale ?? null;
    // Never silently attach today's price scale to an old hand-off.
    return null;
  }
  if (!opts.ignoreFrozenPolicy && record?.playbookPin && Object.hasOwn(record.playbookPin, 'scale')) {
    return record.playbookPin.scale ?? null;
  }
  return project?.playbook?.scale ?? project?.scale ?? null;
}

export function formatSize(n, { unit = 'days', scale = null } = {}) {
  const plain = `${n} ${n === 1 ? unit.replace(/s$/, '') : unit}`;
  if (!scale || !Array.isArray(scale.bands) || !scale.bands.length) return plain;
  const bands = [...scale.bands].sort((a, b) => a.max - b.max);
  const fit = bands.find((band) => n <= band.max);
  if (fit) return fit.label;
  return `Over ${bands.at(-1).label} (${n} ${scale.baseUnit ?? unit})`;
}

export function effectivePlaybook(record, project = {}, opts = {}) {
  if (!opts.ignoreFrozenPolicy) {
    if (record?.handoff?.snapshot?.playbook) return record.handoff.snapshot.playbook;
    if (record?.handoff?.policy?.playbook) return record.handoff.policy.playbook;
    if (record?.playbookPin?.playbook) return record.playbookPin.playbook;
  }
  return project?.playbook ?? {};
}

export function effectiveSteps(record, project = {}, opts = {}) {
  return withVisualStep(record, playbookSteps(record, project, opts));
}

/**
 * Where a feature is, in the playbook's words: "handed-off" or "accepted" once handed off, else the furthest of its own
 * steps (effectiveSteps) its record has reached. A step it skips is never named; the nearest earlier step it reached is.
 * The one place that says it: the project page's dots and label read it (PL-145).
 */
export function currentStep(record, project = {}, opts = {}) {
  if (record.handoff) return record.handoff.accepted ? 'accepted' : 'handed-off';
  const { stage } = record;
  const reached = {
    brief: true,
    research: Boolean(stage.ground || stage.research),
    decide: Boolean(stage.decisions || stage.facts),
    // Every decision on the slice's path is chosen: Decide is behind it, the slice is being scoped.
    scope: Boolean(stage.decisions) && slicePath(record, 1).every((d) => record.choices[d.id]),
    visual: Boolean(record.visual),
    layout: laidOutThisSlice(record),
    spec: laidOutThisSlice(record) && Boolean(conceptOf(record)),
    backlog: Boolean(stage.plan) || Boolean(record.backlogItems?.length),
  };
  const steps = effectiveSteps(record, project, opts);
  return steps.findLast((id) => reached[id]) ?? steps[0] ?? 'brief';
}

/** The backlog items a record links: its own link, then each decision-level link's item, once each. */
export function linkedItems(record) {
  const all = [record?.link, ...featureDecisions(record).map((d) => d.link)]
    .filter((l) => l && typeof l.repo === 'string' && typeof l.item === 'string');
  return [...new Map(all.map((l) => [`${l.repo}|${l.item}`, { repo: l.repo, item: l.item }])).values()];
}

/**
 * Why a decision's link to a D-NN file (section 7) cannot be followed, as a sentence, or null. `item`: that item as
 * Decide loaded it ({ id, decisions, error }), or undefined while it loads. A link naming no item ID or no D-NN is
 * never read (PL-166), so the decision stays open; this says why, where it would otherwise stay open unexplained.
 */
export function backlogLinkProblem(link, item) {
  const id = link?.item;
  const file = link?.decision;
  if (typeof id !== 'string' || !/^[A-Z][A-Z0-9]*-\d+$/.test(id)) return `the link names ${typeof id === 'string' && id ? `"${id}"` : 'no item'}, which is not an item ID like SS-040`;
  if (typeof file !== 'string' || !/^D-\d{2,}$/.test(file)) return `the link names ${typeof file === 'string' && file ? `"${file}"` : 'no decision file'}, which is not a decision file like D-01`;
  if (item?.error) return `${id} cannot be read: ${String(item.error).replace(/\.$/, '')}`;
  if (item && !(item.decisions ?? []).some((d) => d.id === file)) return `${id} has no decision file ${file}`;
  return null;
}

/**
 * Whether the feature waits on the person whatever step it reached: a linked item has an Open D-NN file, read from
 * `backlogs` (by folder label, each { rows: [{ id, decisions: [{ id, open }] }] }, as GET /backlog gives them). A file
 * this record answers (authority "record") is left out: Decide's own decision says whether it waits. The one rule:
 * Decide's step mark says "needs you" by it (PL-105) and the project page marks the feature by it, next to
 * currentStep (PL-162).
 */
export function waitsOnPerson(record, backlogs) {
  const ours = new Set(featureDecisions(record).map((d) => d.link)
    .filter((l) => l?.authority === 'record').map((l) => `${l.repo}|${l.item}|${l.decision}`));
  return linkedItems(record).some((t) => backlogs?.[t.repo]?.rows?.find((r) => r.id === t.item)?.decisions
    ?.some((d) => d.open && !ours.has(`${t.repo}|${t.item}|${d.id}`)));
}

/**
 * A new or early app gets the visual direction step: before Layout, else before Spec, else last. It stays while the
 * record holds directions, also once a later ground run calls the app established, so an accepted one stays in sight.
 */
function withVisualStep(record, steps) {
  if (!(visualEligible(record) || record?.visual) || steps.includes('visual')) return steps;
  const at = ['layout', 'spec'].map((id) => steps.indexOf(id)).find((i) => i >= 0) ?? steps.length;
  return [...steps.slice(0, at), 'visual', ...steps.slice(at)];
}

function playbookSteps(record, project = {}, opts = {}) {
  // PL-528: a concept ends on the Backlog step too, where its spec becomes backlog items.
  if (conceptOf(record)) return ['brief', 'research', 'decide', 'layout', 'spec', 'backlog'];
  const playbook = effectivePlaybook(record, project, opts);
  let steps = Array.isArray(playbook.steps) && playbook.steps.length ? [...playbook.steps] : [...DEFAULT_STEPS];
  if (briefMode(record) === 'single') steps = steps.filter((s) => s !== 'scope');
  if (Array.isArray(playbook.skipWhen) && playbook.skipWhen.length) {
    const hasDecisions = Boolean(record?.stage?.decisions) && allDecisions(record).length > 0;
    for (const rule of playbook.skipWhen) {
      if (!rule?.step || PROTECTED_STEPS.includes(rule.step)) continue;
      if (rule.when === 'screenless' && rule.step === 'layout' && hasDecisions) {
        const now = scenarios(record, 1);
        const hasScreen = now.some((s) => s.kind === 'screen' || (s.kind === 'settled' && Boolean(s.screen)))
          || surfaceInstances(record).length > 0
          || askProposals(record).some((p) => p.applied);
        const openScreen = slicePath(record, 1).some((d) => !record.choices[d.id] && d.kind === 'screen');
        if (!hasScreen && !openScreen) steps = steps.filter((s) => s !== 'layout');
      }
    }
  }
  for (const dep of approvedDepartures(record)) {
    if (dep.step && !PROTECTED_STEPS.includes(dep.step)) steps = steps.filter((s) => s !== dep.step);
  }
  for (const adapter of POLICY_ADAPTERS.values()) {
    if (typeof adapter.effectiveSteps === 'function') {
      const next = adapter.effectiveSteps(record, project, steps, opts);
      if (Array.isArray(next)) steps = next;
    }
  }
  // Fixed guarantee: Research and Decide cannot be removed by departures or skip rules when originally present.
  const baseSteps = Array.isArray(playbook.steps) && playbook.steps.length ? playbook.steps : DEFAULT_STEPS;
  for (const keep of PROTECTED_STEPS) {
    if (baseSteps.includes(keep) && !steps.includes(keep)) steps.push(keep);
  }
  return steps;
}

export function effectivePolicy(record, project = {}, opts = {}) {
  const playbook = effectivePlaybook(record, project, opts);
  const frozen = Boolean(record?.handoff && !opts.ignoreFrozenPolicy);
  let source = 'project';
  if (opts.ignoreFrozenPolicy) source = 'override';
  else if (record?.handoff?.snapshot?.playbook) source = 'handoff-snapshot';
  else if (record?.handoff?.policy?.playbook) source = 'handoff-policy';
  else if (record?.playbookPin?.playbook) source = 'pin';
  const templateText = source === 'handoff-snapshot' ? (record.handoff.snapshot.templateText ?? null)
    : source === 'handoff-policy' ? (record.handoff.policy.templateText ?? null)
    : source === 'pin' ? (record.playbookPin.templateText ?? null)
    : (project?.templateText ?? null);
  return {
    playbook,
    steps: effectiveSteps(record, project, opts),
    departures: approvedDepartures(record),
    scale: priceScaleFor(record, project, opts),
    templateText,
    frozen,
    source,
  };
}

export function engineeringRefsForSlice(record, slice = 1) {
  const refs = engineeringRefs(record).filter((r) => r && r.status !== 'superseded');
  if (!refs.length) return [];
  const scenIds = new Set(scenarios(record, slice).map((s) => s.id));
  const decIds = new Set(slicePath(record, slice).map((d) => d.id));
  return refs.filter((r) =>
    (Array.isArray(r.decisions) && r.decisions.some((id) => decIds.has(id) || scenIds.has(id)))
    || (Array.isArray(r.scenarios) && r.scenarios.some((id) => scenIds.has(id))),
  );
}

export function openEngineeringHolds(record, project = {}, opts = {}) {
  if (effectivePlaybook(record, project, opts).holdOpenEngineering === false) return [];
  const openRefs = engineeringRefs(record).filter((r) => r && r.status === 'open');
  if (!openRefs.length) return [];
  const chosen = scenarios(record, 1).filter((s) => s.option);
  const optionKeys = new Set(chosen.map((s) => `${s.id}/${s.option}`));
  const decisionIds = new Set(chosen.map((s) => s.id));
  return openRefs.filter((r) =>
    (Array.isArray(r.options) && r.options.length ? r.options.some((key) => optionKeys.has(key))
      : Array.isArray(r.decisions) && r.decisions.some((id) => decisionIds.has(id))),
  );
}

/** Read-only hand-off snapshot for a handed-off record (or a legacy compatibility view for old hand-offs). */
export function handoffSnapshot(record) {
  if (!record?.handoff) return null;
  if (record.handoff.snapshot) return record.handoff.snapshot;
  const limit = record.handoff.limit ?? null;
  const policy = record.handoff.policy ?? null;
  const now = scenarios(record, 1);
  return {
    v: HANDOFF_SNAPSHOT_VERSION,
    legacy: true,
    capturedAt: record.handoff.at ?? null,
    specVersion: record.handoff.version ?? null,
    playbook: policy?.playbook ?? {},
    templateText: policy?.templateText ?? null,
    departures: approvedDepartures(record),
    pricing: {
      unit: limit?.unit ?? 'days',
      allowance: limit?.n ?? null,
      slice1: sum(now.map((s) => s.cost.n)),
      slice2: sum(scenarios(record, 2).map((s) => s.cost.n)),
      scale: null,
      optionCosts: Object.fromEntries(now.map((s) => [s.id, { option: s.option ?? null, kind: s.kind, cost: s.cost }])),
    },
    profile: record.profileRef ?? null,
    kits: kitDigests(record, null),
    engineeringRefs: engineeringRefsForSlice(record, 1),
    groundFooting: record.stage?.ground?.footing_line ?? null,
  };
}

function factEffects(record) {
  return allFacts(record).flatMap((fact) => {
    const entry = record.facts[fact.id];
    if (!isAnswered(entry)) return [];
    const answer = fact.answers.find((a) => a.id === entry.answer);
    return (answer?.effects ?? []).map((e) => ({ ...e, source: { kind: 'fact', id: fact.id, answer: answer.id } }));
  });
}

function optionEffects(decision, optionId) {
  const option = decision.options.find((o) => o.id === optionId);
  return (option?.effects ?? []).map((e) => ({ ...e, source: { kind: 'option', id: decision.id, option: optionId } }));
}

// A decision that some answer can add is off the path until one does.
function addable(record) {
  const answers = allFacts(record).flatMap((f) => f.answers);
  const options = allDecisions(record).flatMap((d) => d.options);
  return new Set([...answers, ...options].flatMap((x) => x.effects).filter((e) => e.t === 'adds').map((e) => e.d));
}

function needMet(record, need, path, picks) {
  if (allFacts(record).some((f) => f.id === need.ref)) {
    const entry = record.facts[need.ref];
    return isAnswered(entry) && entry.answer === need.is;
  }
  return path.some((d) => d.id === need.ref) && picks[need.ref] === need.is;
}

/** The decisions that apply, and every effect in force, if these options were the picks. */
function resolve(record, picks) {
  const decisions = allDecisions(record);
  const gated = addable(record);
  const fromFacts = factEffects(record);
  const inForce = (path) => [...fromFacts, ...path.flatMap((d) => optionEffects(d, picks[d.id]))];
  let path = decisions.filter((d) => !gated.has(d.id) && !d.needs?.length);
  // One decision can add or drop another, so repeat until the path stops moving.
  for (let round = 0; round <= decisions.length; round++) {
    const effects = inForce(path);
    const targets = (t) => new Set(effects.filter((e) => e.t === t).map((e) => e.d));
    const added = targets('adds');
    const dropped = targets('drops');
    const next = decisions.filter((d) => {
      if (dropped.has(d.id)) return false;
      if (added.has(d.id)) return true;
      return !gated.has(d.id) && (d.needs ?? []).every((need) => needMet(record, need, path, picks));
    });
    const settled = next.length === path.length && next.every((d, i) => d.id === path[i].id);
    path = next;
    if (settled) break;
  }
  return { path, effects: inForce(path), picks };
}

const chosenPicks = (record) => Object.fromEntries(Object.entries(record.choices ?? {}).map(([id, c]) => [id, c.option]));
const fullView = (record) => resolve(record, chosenPicks(record));

// The decisions this one cannot do without: those it needs, and those whose choice added it.
function parentsOf(record, decisionId) {
  const decisions = allDecisions(record);
  const needs = decisions.find((d) => d.id === decisionId)?.needs ?? [];
  const adders = decisions.filter((d) => optionEffects(d, record.choices[d.id]?.option).some((e) => e.t === 'adds' && e.d === decisionId));
  return [...needs.map((n) => n.ref).filter((ref) => decisions.some((d) => d.id === ref)), ...adders.map((d) => d.id)];
}

/** The slice a decision ships in. A decision follows its parent to slice 2. */
export function sliceOf(record, decisionId, seen = new Set()) {
  if (record.slice[decisionId] === 2) return 2;
  seen.add(decisionId);
  return parentsOf(record, decisionId).some((p) => !seen.has(p) && sliceOf(record, p, seen) === 2) ? 2 : 1;
}

function dependentsOf(record, decisionId) {
  const found = new Set([decisionId]);
  for (const id of found) {
    for (const d of allDecisions(record)) if (parentsOf(record, d.id).includes(id)) found.add(d.id);
  }
  found.delete(decisionId);
  return [...found];
}

// Slice 1 as it would be built: deferred decisions are gone, thinned ones fall back to the thin option.
function sliceOneView(record) {
  const picks = {};
  for (const d of allDecisions(record)) {
    const choice = record.choices[d.id];
    if (choice && sliceOf(record, d.id) === 1) picks[d.id] = record.thin[d.id] ? thinOption(d).id : choice.option;
  }
  const view = resolve(record, picks);
  return { ...view, path: view.path.filter((d) => sliceOf(record, d.id) === 1) };
}

/** Every decision on the path of a slice, decided or not. */
export function slicePath(record, slice) {
  const one = sliceOneView(record);
  if (slice === 1) return one.path;
  return fullView(record).path.filter((d) => {
    const inOne = one.path.some((x) => x.id === d.id);
    return !inOne || Boolean(record.thin[d.id]);
  });
}

// ---------- what a choice does ----------

/** Every effect of confirmed answers and chosen options, each with its `source`. */
export const effects = (record) => fullView(record).effects;

/** The decisions that apply, in order, after needs, adds and drops. */
export const path = (record) => fullView(record).path;

function rewrite(text, inForce) {
  return inForce
    .filter((e) => e.t === 'given' && e.from)
    .reduce((out, e) => out.replaceAll(e.from, e.to).replaceAll(capitalize(e.from), capitalize(e.to)), text);
}

/** The decision's Given after `given` effects. */
export const given = (record, decision) => rewrite(decision.given, effects(record));

// An engineer's correction replaces the estimate.
function corrected(record, key, estimate) {
  const price = record.prices[key];
  return price ? { n: price.n, lo: price.n, hi: price.n, basis: price.why, by: price.by } : estimate;
}

// Cost effects apply on top of an option's estimate or its correction.
function costOf(record, decision, option, inForce) {
  const base = corrected(record, priceKey(decision.id, option.id), option.cost);
  const add = sum(inForce
    .filter((e) => e.t === 'cost' && e.d === decision.id && e.o === option.id && e.source.id !== decision.id)
    .map((e) => e.add));
  const shift = (n) => Math.max(0, round(n + add));
  return { ...base, n: shift(base.n), lo: shift(base.lo), hi: shift(base.hi) };
}

// Earlier decisions win. An option that rules out an earlier choice is itself unavailable.
function whyRuledOut(record, decision, option, view) {
  const excluded = optionExcludedByEngineering(record, decision.id, option.id);
  if (excluded) return excluded.why || 'Engineering ruled out this option.';
  const order = allDecisions(record).map((d) => d.id);
  const isEarlier = (id) => order.indexOf(id) < order.indexOf(decision.id);
  const hit = view.effects.find((e) => e.t === 'rules_out' && e.d === decision.id && e.o === option.id
    && (e.source.kind === 'fact' || isEarlier(e.source.id)));
  if (hit) return hit.why;
  const clash = option.effects.find((e) => e.t === 'rules_out' && isEarlier(e.d) && view.picks[e.d] === e.o
    && view.path.some((d) => d.id === e.d));
  return clash ? clash.why : null;
}

const isSigned = (record, decisionId, optionId, flag) =>
  record.signoffs.some((s) => s.decision === decisionId && s.option === optionId && s.flag === flag);

/** What one option looks like right now. */
export function optionView(record, decision, option) {
  const view = fullView(record);
  return {
    cost: costOf(record, decision, option, view.effects),
    ruledOut: whyRuledOut(record, decision, option, view),
    needsSignoff: option.flags.filter((flag) => !isSigned(record, decision.id, option.id, flag)),
    chosen: record.choices[decision.id]?.option === option.id,
    proposed: decision.proposed === option.id,
  };
}

// ---------- scenarios, size, cuts ----------

function toScenario(record, decision, optionId, inForce, standIn) {
  const option = findOption(decision, optionId);
  const choice = record.choices[decision.id];
  const note = choice?.option === optionId ? choice.note : undefined;
  return {
    id: decision.id,
    kind: decision.kind,
    title: decision.title,
    given: rewrite(decision.given, inForce),
    when: decision.when,
    then: option.then,
    option: option.id,
    cost: costOf(record, decision, option, inForce),
    states: option.states,
    screen: decision.screen ?? null,
    flags: option.flags,
    standIn,
    ...(option.own ? { own: true } : {}),
    ...(note ? { note } : {}),
  };
}

/** Settled lines that describe behavior to build: nobody decides them, somebody builds them. */
export const conventionLines = (record) => (record.stage.decisions?.settled ?? []).filter((line) => line.then);

const toConventionScenario = (record, line, inForce) => ({
  id: line.id,
  kind: 'settled',
  title: line.text,
  given: rewrite(line.given, inForce),
  when: line.when,
  then: line.then,
  source: sourceWords(record, line.source),
  cost: corrected(record, line.id, line.cost),
  screen: line.screen,
  states: [],
  flags: [],
  standIn: null,
});

/**
 * The scenarios of a slice: the decided ones, then, in slice 1, the scenarios by convention.
 * `standIn` names the fuller option waiting in slice 2 when this is the thin one shipped for now.
 */
export function scenarios(record, slice = 1) {
  const one = sliceOneView(record);
  if (slice === 1) {
    const decided = one.path.filter((d) => one.picks[d.id]).map((d) =>
      toScenario(record, d, one.picks[d.id], one.effects, record.thin[d.id] ? record.choices[d.id].option : null));
    return [...decided, ...conventionLines(record).map((line) => toConventionScenario(record, line, one.effects))];
  }
  const full = fullView(record);
  return full.path
    .filter((d) => full.picks[d.id] && !(one.path.some((x) => x.id === d.id) && one.picks[d.id] === full.picks[d.id]))
    .map((d) => toScenario(record, d, full.picks[d.id], full.effects, null));
}

export const scenarioCount = (record, slice = 1) => scenarios(record, slice).length;

function screensForSlice(record, list) {
  if (record?.stage?.layout?.screens?.length) return record.stage.layout.screens.length;
  const named = new Set((list ?? []).map((s) => s.screen).filter(Boolean));
  if (named.size) return named.size;
  return (list ?? []).filter((s) => s.kind === 'screen').length;
}

const buildModelOf = (project) => project?.routing?.build?.model ?? project?.routing?.default?.model ?? 'default';

/** Agent-time estimate for one option (or settled line when `option` is null) on this project. */
export function optionSizing(record, decision, option, project = {}, opts = {}) {
  const key = option ? priceKey(decision.id, option.id) : decision.id;
  const override = record?.prices?.[key];
  const active = featureTargets(record, project, effects);
  const { builds, byBuild } = featureBuildSummary(record, project, effects);
  const size = option ? optionSizeLabel(option) : optionSizeLabel(decision);
  return estimateOption({
    size,
    builds: Math.max(1, builds || (active.length ? 1 : 1)),
    buildId: byBuild[0]?.id ?? null,
    model: buildModelOf(project),
    calibrationSamples: opts.calibrationSamples ?? project?.calibrationSamples ?? [],
    overrideMinutes: override ? override.n : null,
  });
}

/** The size of each slice. `slice1` includes `settled`, the cost of the scenarios by convention. */
/** Whether an earlier slice built this scenario with the same option (record.pastSlices): it is in the code already. */
export const builtEarlier = (record, s) => (record.pastSlices ?? []).some((p) => p.built.some((b) => b.id === s.id && b.option === (s.option ?? null)));

export function totals(record, project = {}, opts = {}) {
  const size = (list) => sum(list.map((s) => s.cost.n));
  // A scenario an earlier slice built is in the code already: it costs nothing.
  const now = scenarios(record, 1).filter((s) => !builtEarlier(record, s));
  const later = scenarios(record, 2);
  const frozenPricing = !opts.ignoreFrozenPolicy ? record.handoff?.snapshot?.pricing : null;
  const frozenSizing = !opts.ignoreFrozenPolicy ? record.handoff?.snapshot?.sizing : null;
  const limit = !opts.ignoreFrozenPolicy ? record.handoff?.limit : null;
  const allowance = frozenPricing ? frozenPricing.allowance : limit ? limit.n : project.allowance?.n ?? null;
  const unit = frozenPricing?.unit ?? limit?.unit ?? project.unit ?? 'days';
  if (!isAgentTime(unit)) {
    const slice1 = size(now);
    return {
      slice1,
      slice2: size(later),
      allowance,
      unit,
      over: allowance === null ? 0 : Math.max(0, round(slice1 - allowance)),
      settled: size(now.filter((s) => s.kind === 'settled')),
    };
  }
  const activeTargets = featureTargets(record, project, effects);
  const targets = activeTargets.length ? activeTargets : projectTargets(project);
  const model = buildModelOf(project);
  const calibrationSamples = opts.calibrationSamples ?? project?.calibrationSamples ?? [];
  const { builds, byBuild } = featureBuildSummary(record, project, effects);
  const buildCount = Math.max(1, builds);
  const primaryBuild = byBuild[0]?.id ?? null;

  let sizing;
  if (frozenSizing && Number.isFinite(frozenSizing.minutes?.n)) {
    sizing = frozenSizing;
  } else {
    const scenarioWeights = [];
    let extraOrderMinutes = 0;
    for (const s of now) {
      const key = s.kind === 'settled' ? s.id : priceKey(s.id, s.option);
      const override = record.prices?.[key];
      if (override) {
        scenarioWeights.push(0);
        extraOrderMinutes += override.n;
      } else {
        scenarioWeights.push(optionWeight(s.cost));
      }
    }
    sizing = estimateSlice({
      scenarios: now.length,
      scenarioWeights,
      screens: screensForSlice(record, now),
      targets: targets.length ? targets : null,
      model,
      calibrationSamples,
      extraOrderMinutes,
    });
  }

  const slice1 = sizing.minutes.n;
  const sumOptionMinutes = (list) => sum(list.map((s) => {
    const key = s.kind === 'settled' ? s.id : priceKey(s.id, s.option);
    const override = record.prices?.[key];
    return estimateOption({
      size: optionSizeLabel(s.cost),
      builds: buildCount,
      buildId: primaryBuild,
      model,
      calibrationSamples,
      overrideMinutes: override ? override.n : null,
    }).minutes.n;
  }));

  return {
    slice1,
    slice2: sumOptionMinutes(later),
    allowance,
    unit,
    over: allowance === null ? 0 : Math.max(0, round(slice1 - allowance)),
    settled: sumOptionMinutes(now.filter((s) => s.kind === 'settled')),
    sizing,
  };
}

/** `totals` enriched with declared price-scale bands (when configured on the effective playbook). */
export function totalsWithScale(record, project = {}, opts = {}) {
  const base = totals(record, project, opts);
  const scale = priceScaleFor(record, project, opts);
  const slice1Label = formatSize(base.slice1, { unit: base.unit, scale });
  const allowanceLabel = base.allowance === null ? null : formatSize(base.allowance, { unit: base.unit, scale });
  return {
    ...base,
    scale,
    slice1Label,
    allowanceLabel,
    summaryLabel: allowanceLabel ? (scale ? `${slice1Label} of ${allowanceLabel}` : `${base.slice1} of ${allowanceLabel}`) : slice1Label,
  };
}

/**
 * The policy a handed-off or pinned slice was checked and written with. The project's commands (`checks`) always come
 * from its own settings, never from a record: a cloned record.json must not name what Playout runs (PL-148).
 */
export function settingsForSlice(record, settings = {}, opts = {}) {
  if (opts.ignoreFrozenPolicy) return settings;
  const { limit, policy: frozen, snapshot } = record?.handoff ?? {};
  const policy = frozen && Object.hasOwn(frozen, 'checks') ? withoutChecks(frozen, settings) : frozen;
  if (snapshot) {
    const allowance = snapshot.pricing?.allowance ?? limit?.n ?? policy?.allowance?.n ?? settings.allowance?.n;
    const unit = snapshot.pricing?.unit ?? limit?.unit ?? settings.unit ?? 'days';
    return {
      ...settings,
      ...(policy ? { ...policy } : {}),
      playbook: snapshot.playbook ?? policy?.playbook ?? settings.playbook ?? {},
      templateText: snapshot.templateText ?? policy?.templateText ?? undefined,
      unit,
      allowance: { ...(policy?.allowance ?? settings.allowance), ...(allowance !== undefined ? { n: allowance } : {}) },
    };
  }
  if (limit || policy) {
    return {
      ...settings,
      ...(policy ? { ...policy, templateText: policy.templateText ?? undefined } : {}),
      ...(limit ? { unit: limit.unit, allowance: { ...(policy ? policy.allowance : settings.allowance), n: limit.n } } : {}),
    };
  }
  if (record?.playbookPin) {
    return {
      ...settings,
      playbook: record.playbookPin.playbook ?? settings.playbook ?? {},
      ...(Object.hasOwn(record.playbookPin, 'templateText') ? { templateText: record.playbookPin.templateText ?? undefined } : {}),
    };
  }
  return settings;
}

/** A frozen policy with the project's own `checks` in place of any it carries (none when the project has none). */
function withoutChecks(policy, settings) {
  const { checks: _ignored, ...rest } = policy;
  return Object.hasOwn(settings, 'checks') ? { ...rest, checks: settings.checks } : rest;
}

// Does `chosen` stand on `thin`, directly or through the options between them?
export function standsOn(decision, chosen, thin) {
  const seen = new Set();
  for (let o = chosen; o?.builds_on && !seen.has(o.id); o = decision.options.find((x) => x.id === o.builds_on)) {
    if (o.builds_on === thin.id) return true;
    seen.add(o.id);
  }
  return false;
}

function ruledOutInSliceOne(record) {
  const one = sliceOneView(record);
  for (const d of one.path) {
    if (!one.picks[d.id]) continue;
    const why = whyRuledOut(record, d, findOption(d, one.picks[d.id]), one);
    if (why) return why;
  }
  return null;
}

const withThin = (record, id) => ({ ...record, thin: { ...record.thin, [id]: true } });
const withLater = (record, id) => ({ ...record, slice: { ...record.slice, [id]: 2 } });

function whyNotThin(record, decision) {
  const choice = record.choices[decision.id];
  if (!choice) return `"${decision.title}" has no choice to cut.`;
  const thin = thinOption(decision);
  if (!thin || thin.id === choice.option) return `"${decision.title}" is already at its thinnest option.`;
  if (!standsOn(decision, findOption(decision, choice.option), thin)) {
    return `"${findOption(decision, choice.option).name}" cannot be built on "${thin.name}" later.`;
  }
  return ruledOutInSliceOne(withThin(record, decision.id));
}

/**
 * The smallest set of cuts that brings slice 1 inside the allowance:
 * [{ decision, action: 'thin' | 'later', saves }], an empty list when it fits, or { stuck: true }.
 */
export function fitCut(record, project) {
  const size = (r) => totals(r, project).slice1;
  const over = (r) => totals(r, project).over;
  const apply = (r, cut) => (cut.action === 'thin' ? withThin : withLater)(r, cut.decision);
  const applyAll = (cuts) => cuts.reduce(apply, record);
  const candidate = (r, decision, action) => ({ decision, action, saves: round(size(r) - size(apply(r, { decision, action }))) });

  let cuts = [];
  while (over(applyAll(cuts)) > 0) {
    const now = applyAll(cuts);
    const open = scenarios(now, 1).filter((s) => s.kind !== 'settled')
      .map((s) => findDecision(now, s.id)).filter((d) => !locked(now, d.id));
    const thins = open
      .filter((d) => !now.thin[d.id] && !whyNotThin(now, d))
      .map((d) => candidate(now, d.id, 'thin'))
      .filter((c) => c.saves > 0)
      .sort((a, b) => b.saves - a.saves);
    // Moving a decision takes its dependents along, so none of them may be required or locked.
    const movable = (id) => !findDecision(now, id).must && !locked(now, id);
    const later = () => open
      .filter((d) => [d.id, ...dependentsOf(now, d.id)].every(movable))
      .map((d) => candidate(now, d.id, 'later'))
      .filter((c) => c.saves > 0)
      .at(-1);
    const next = thins[0] ?? later();
    if (!next) return { stuck: true };
    cuts = [...cuts.filter((c) => c.decision !== next.decision), next];
  }
  // A big late cut can make an earlier small one unnecessary.
  for (const cut of [...cuts].sort((a, b) => a.saves - b.saves)) {
    const without = cuts.filter((c) => c !== cut);
    if (cuts.includes(cut) && over(applyAll(without)) === 0 && !ruledOutInSliceOne(applyAll(without))) cuts = without;
  }
  return cuts.map((cut, i) => candidate(applyAll(cuts.slice(0, i)), cut.decision, cut.action));
}

// ---------- what is known, what is assumed ----------

export function footingLine(record) {
  const line = record.stage.ground?.footing_line ?? record.stage.layout?.footing_line ?? NO_REPOSITORY;
  const assumed = allFacts(record).filter((f) => record.facts[f.id]?.state === 'assumed').length;
  if (!assumed) return line;
  return `${line} ${assumed} ${assumed === 1 ? 'fact is' : 'facts are'} assumed and not yet confirmed.`;
}

/** The actor the audience fact put into every Given. */
export const actor = (record) => effects(record).find((e) => e.t === 'given' && e.source.kind === 'fact')?.to ?? 'a user';

/** The measure the feature is judged by, or ''. */
export const measure = (record) => effects(record).find((e) => e.t === 'measure')?.text ?? '';

/** The target states this feature ships to, after per-feature target picks or `targets` effects. */
export const targetStates = (record, project) => conceptStates(conceptOf(record), featureTargetStates(record, project, effects));

/**
 * Ground is current while the project's kit builds, or does not build, for the feature's targets as it did when
 * ground ran: a target change that does not change that leaves it current. Ground stored before the kit's platform
 * was recorded counts as current.
 */
export function groundCurrent(record, project) {
  const kit = record.kitGround;
  if (!record.stage.ground || !kit?.platform) return true;
  const targets = [...new Set(targetStates(record, project).map(({ target }) => target))];
  return (kit.fits !== false) === servesTargets(kit.platform, targets);
}

/**
 * The layout as this feature ships it: only the poses of its own devices. Leaving a device out keeps its drawings
 * in the record, so switching it back brings them back, but nothing a person or an agent reads from the layout
 * names it meanwhile. A kept pose drawn `same_as` a pose that is left out takes that drawing as its own.
 * The layout itself when the project names no targets, or when nothing is left out.
 */
export function shippedLayout(record, project) {
  const layout = record?.stage?.layout;
  if (!layout || !project?.targets?.length) return layout;
  const keep = new Set(targetStates(record, project).map(({ target, state }) => `${target}/${state}`));
  const key = (pose) => `${pose.target}/${pose.state}`;
  if (layout.screens.every((screen) => screen.states.every((pose) => keep.has(key(pose))))) return layout;
  return {
    ...layout,
    screens: layout.screens.map((screen) => ({
      ...screen,
      states: screen.states.filter((pose) => keep.has(key(pose))).map((pose) => {
        if (!pose.same_as || keep.has(pose.same_as)) return pose;
        const drawn = screen.states.find((other) => other.screen && key(other) === pose.same_as)?.screen;
        const { same_as: _, ...rest } = pose;
        return drawn ? { ...rest, screen: drawn } : rest;
      }),
    })),
  };
}

function usedNodes(record) {
  if (record.stage.layout) return new Set(record.stage.layout.parts.map((p) => p.node));
  const wires = scenarios(record, 1).filter((s) => s.option)
    .map((s) => findOption(findDecision(record, s.id), s.option).wire).filter(Boolean);
  return new Set(wires.flatMap((wire) => [...wireNodes(wire), ...wireParts(wire).map((p) => ({ t: p.node }))]).map((n) => n.t));
}

const ASSUMED_NOTE = /^(assumed|open question)\b/i;
// A stage marks an assumption that changes what gets built (PL-219): a note that begins "Assumed (changes the build)",
// or `changes_build: true` on an assumed line. Lines written before the flag existed do not change the build.
const BUILD_NOTE = /^assumed \(changes the build\)/i;

/** Stable key of one assumption: its kind and words. New words are a new assumption and need a new decision. */
export const assumptionKey = (kind, text) => `${kind}-${hash(`${kind}\n${text}`)}${hash2(text)}`;

/** One assumption in the words every output uses: with the owner's decision when there is one (PL-219). */
export function assumptionWords(a) {
  const text = String(a.text).replace(/\s+/g, ' ').trim();
  if (!a.call) return text;
  const end = /[.!?]$/.test(text) ? '' : '.';
  return a.call.action === 'answer'
    ? `${text}${end} Answered by ${a.call.by} (${a.call.seat}): ${a.call.answer.replace(/\s+/g, ' ').trim()}`
    : `${text}${end} Accepted as the default by ${a.call.by} (${a.call.seat}).`;
}

/** The assumptions that change the build and that no owner has accepted or answered yet. */
export const heldAssumptions = (record) => assumptions(record).filter((a) => a.changesBuild && !a.call);

/** The notes in which a stage says what it assumed where the brief was silent, or asks: a person should see them. */
export const assumedNotes = (record, stages = ['decisions', 'layout', 'plan']) =>
  stages.flatMap((stage) => (record.stage[stage]?.notes ?? []).filter((note) => ASSUMED_NOTE.test(note)));

/** Every `assumed` footing slice 1 relies on: [{ kind, id, text }]. */
export function assumptions(record) {
  const { ground, research, decisions, layout } = record.stage;
  const found = [];
  const calls = record.assumptionCalls ?? {};
  const add = (kind, id, text, changesBuild = false) => {
    const key = assumptionKey(kind, text);
    found.push({ kind, id, text, key, changesBuild: Boolean(changesBuild), ...(calls[key] ? { call: calls[key] } : {}) });
  };
  const assumed = (list) => (list ?? []).filter((x) => x.footing === 'assumed');
  // Why a claim whose cited file does not say it was made an assumption (PL-219, PL-439).
  const why = (line) => (line?.unsupported ? ` (${line.unsupported})` : '');

  assumedNotes(record).forEach((text, i) => add('note', `note-${i + 1}`, text, BUILD_NOTE.test(text)));

  for (const fact of allFacts(record)) {
    const entry = record.facts[fact.id];
    // What the facts stage found that its cited file does not say (PL-601), until a person confirms an answer: the
    // stand-in of an unattended run is not one, so the answer it took keeps the reason, as an agent's does.
    const byPerson = entry?.state === 'confirmed' && entry.by !== STAND_IN;
    const unsupported = fact.footing === 'assumed' && fact.unsupported && !byPerson;
    if (entry?.state === 'assumed' || (unsupported && entry?.state === 'confirmed')) add('fact', fact.id, `${fact.q} ${fact.answers.find((a) => a.id === entry.answer).label}${why(unsupported && fact)}`);
    else if (unsupported) add('fact', fact.id, `${fact.q} ${fact.found}${why(fact)}`);
  }
  for (const line of assumed(ground?.stack)) add('stack', line.k, `${line.k}: ${line.v}${why(line)}`);
  if (ground?.navigation.footing === 'assumed') add('navigation', 'navigation', `Navigation: ${ground.navigation.pattern}${why(ground.navigation)}`);

  const components = new Map();
  for (const part of assumed(layout?.parts)) {
    if (ground?.catalog?.some((entry) => entry.node === part.node && entry.built_with === part.built_with && entry.footing !== 'assumed')) continue;
    components.set(part.built_with, [...(components.get(part.built_with) ?? []), part.name]);
  }
  // Before the screens are drawn the kit's own entries stand in. Afterwards each part names its component.
  const nodes = layout ? new Set() : usedNodes(record);
  for (const entry of assumed(ground?.catalog)) {
    if (nodes.has(entry.node) && !components.has(entry.built_with)) components.set(entry.built_with, [entry.name]);
  }
  for (const [builtWith, names] of components) {
    add('component', builtWith, `Components for: ${names.join(', ')}${why(assumed(ground?.catalog).find((entry) => entry.built_with === builtWith))}`);
  }

  for (const line of assumed(ground?.conventions)) add('convention', line.id, `${line.text}${why(line)}`);
  for (const screen of assumed(ground?.existing_screens)) {
    add('screen', screen.name, `${screen.name}: ${screen.layout}${why(screen)}`, screen.changes_build);
  }
  for (const [k, line] of Object.entries(ground?.supports ?? {})) if (line?.footing === 'assumed') add('support', k, `${k.replaceAll('_', ' ')}: ${line.v}${why(line)}`);
  for (const [k, line] of Object.entries(ground?.fixed ?? {})) if (line?.footing === 'assumed') add('fixed', k, `${k.replaceAll('_', ' ')}: ${line.v}${why(line)}`);
  for (const line of assumed([...(research?.settled ?? []), ...(decisions?.settled ?? [])])) add('settled', line.id, `${line.text}${why(line)}`, line.changes_build);
  return found.filter((a, i) => found.findIndex((b) => b.text === a.text) === i);
}

// ---------- the words behind ids ----------

const WORD_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const named = (text) => `“${String(text).replace(/[.:]+$/, '')}”`;
const ended = (text) => (/[.!?]$/.test(text) ? text : `${text}.`);
const spaced = (id) => id.replaceAll('-', ' ');

const POINTS_AT = {
  ground: {
    label: 'Project convention',
    find: (stage, id) => stage.ground?.conventions?.find((c) => c.id === id)?.text ?? stage.ground?.catalog?.find((c) => c.node === id)?.name,
  },
  research: {
    label: 'Research',
    find: (stage, id) => stage.research?.settled?.find((l) => l.id === id)?.text ?? stage.research?.findings?.find((f) => f.id === id)?.claim,
  },
};

/**
 * The source of a line settled by convention, with what it points at written out: "ground: empty-list" reads
 * as the project's own sentence about empty lists. A source already written in words comes back as it is.
 */
export function sourceWords(record, source) {
  const parts = String(source ?? '').split(';').map((p) => p.trim()).filter(Boolean);
  let pointed = false;
  const said = parts.map((part) => {
    const m = /^(ground|research):\s*(.+)$/.exec(part);
    const ids = m?.[2].split(/\s*,\s*|\s+and\s+/);
    if (!ids?.every((id) => WORD_ID.test(id))) return part;
    pointed = true;
    const { label, find } = POINTS_AT[m[1]];
    return `${label}: ${ids.map((id) => ended(find(record.stage, id) ?? spaced(id))).join(' ')}`;
  });
  return pointed ? said.map(ended).join(' ') : String(source ?? '');
}

const A_KIND = { decision: 'a decision', option: 'an option', scope: 'the scope', fact: 'a fact', part: 'a part', screen: 'a screen', order: 'a work order' };

/** What a comment is on, by name: a decision's title, a line's sentence, a fact's question. */
export function subjectWords(record, kind, ref) {
  const [id, option] = String(ref).split('/');
  if (kind === 'slice') return 'the slice';
  if (kind === 'fact') {
    const fact = allFacts(record).find((f) => f.id === id);
    return fact ? named(fact.q) : A_KIND.fact;
  }
  if (kind === 'part' || kind === 'screen') {
    const list = kind === 'part' ? record.stage.layout?.parts : record.stage.layout?.screens;
    const found = list?.find((x) => x.id === ref);
    return found ? `the ${kind} ${named(found.name)}` : A_KIND[kind];
  }
  if (kind === 'order') {
    const order = planOrders(record).find((o) => o.id === id);
    return order ? `the work order ${named(order.title)}` : A_KIND.order;
  }
  const decision = allDecisions(record).find((d) => d.id === id);
  if (decision) {
    const chosen = option && decision.options.find((o) => o.id === option);
    return chosen ? `${named(chosen.name)} in ${named(decision.title)}` : named(decision.title);
  }
  const line = [...(record.stage.decisions?.settled ?? []), ...(record.stage.research?.settled ?? [])].find((l) => l.id === id);
  return line ? named(line.text) : A_KIND[kind] ?? 'something no longer here';
}

// ---------- comments and what they hold ----------

/** What a comment is on, with the spot its pin is on. */
export const aboutWords = (record, comment) =>
  subjectWords(record, comment.on.kind, comment.on.ref) + (comment.pin ? `, at ${named(comment.pin.label)}` : '');

/** What a comment is about, as scenario ids: decisions, and scenarios by convention. */
export function commentSubjects(record, comment) {
  const ids = [...allDecisions(record), ...conventionLines(record)].map((x) => x.id);
  const { kind, ref } = comment.on;
  if (kind === 'slice') return [];
  const head = ref.split('/')[0];
  const found = new Set(comment.versions.map((v) => v.decision));
  if (kind === 'order') found.add(planOrders(record).find((o) => o.id === ref)?.scenario);
  else if (kind !== 'fact' && kind !== 'screen' && ids.includes(head)) found.add(head);
  else if (kind === 'screen' || kind === 'part') {
    for (const screen of record.stage.layout?.screens ?? []) {
      const holds = screen.id === head || screen.states.some((s) => s.screen && wirePartIds(s.screen).includes(head));
      if (holds) screen.scenarios.forEach((id) => found.add(id));
    }
  }
  return ids.filter((id) => found.has(id));
}

/** The decisions a comment is about. */
export const commentDecisions = (record, comment) =>
  commentSubjects(record, comment).filter((id) => allDecisions(record).some((d) => d.id === id));

/** The open comments a work order is built under: on the order, or on its scenario. */
export const orderComments = (record, order) => record.comments.filter((c) => c.state === 'open'
  && (c.on.kind === 'order' ? c.on.ref === order.id : commentSubjects(record, c).includes(order.scenario)));

/**
 * The decision a version on this comment would change: { decision }, or { why } there can be none. A version is a
 * different way to do a decision, so a comment about a line settled by convention can be answered and kept, no more.
 */
export function versionTarget(record, comment, named) {
  const stated = ['decision', 'option', 'scope'].includes(comment.on.kind) ? comment.on.ref.split('/')[0] : undefined;
  const id = named ?? stated ?? commentDecisions(record, comment)[0] ?? commentSubjects(record, comment)[0];
  if (allDecisions(record).some((d) => d.id === id)) return { decision: id };
  const line = [...(record.stage.decisions?.settled ?? []), ...(record.stage.research?.settled ?? [])].find((l) => l.id === id);
  if (line) return { why: `"${line.text}" is settled by convention, so there is no version to draft for it. Reply to the comment, or settle it by keeping it.` };
  return { why: id ? `There is no decision "${id}".` : 'This comment is not about a decision, so no version can be put on it.' };
}

/**
 * Why a decision can only change through a version both seats back, or null. Given `seat`, for that seat: comments
 * hold nothing for the Owner, who settles them by choosing (PL-612); a hand-off still holds.
 */
export function locked(record, decisionId, seat) {
  if (record.handoff) return 'the slice is handed off';
  if (seat === OWNER) return null;
  const about = record.comments.filter((c) => commentDecisions(record, c).includes(decisionId));
  if (about.some((c) => c.state === 'open')) return 'it has an open comment';
  if (about.some((c) => c.state === 'settled')) return about.some((c) => c.state === 'settled' && c.closed?.seat === OWNER) ? 'the owner settled it' : 'product and engineering settled it';
  return null;
}

// ---------- ready check ----------

const quoted = (titles) => titles.map((t) => `"${t}"`).join(', ');

/**
 * Which slice was open at `at`: 1, plus each later round started by then (record.pastSlices). Null when that cannot
 * be told: `at` is missing, or a round has no start time.
 */
export function sliceAt(record, at) {
  let n = 1;
  for (const p of record.pastSlices ?? []) {
    if (!at || !p.started?.at) return null;
    if (String(p.started.at) <= String(at)) n += 1;
  }
  return n;
}

/**
 * The exceptions granted for the current slice. Each holds for the slice it was granted in (`slice`); one kept before
 * PL-081 has none, so it holds for the slice that was open when it was granted; when that cannot be told, for none.
 */
export const sliceExceptions = (record) => record.exceptions.filter((x) => (x.slice ?? sliceAt(record, x.at)) === sliceNumber(record));

/** The exception that lets the current slice be this far over the allowance, if there is one. */
export const exceptionFor = (record, over) => sliceExceptions(record).find((x) => x.over === null || x.over >= over);

/** The ready check for slice 1, line by line: [{ id, label, pass, detail }]. */
export function readyCheck(record, project = {}, opts = {}) {
  project = settingsForSlice(record, project, opts);
  const line = (id, label, problems, fine) => ({ id, label, pass: problems.length === 0, detail: problems.join('; ') || fine });
  const decided = scenarios(record, 1);
  const size = totals(record, project, opts);
  const playbook = effectivePlaybook(record, project, opts);

  const facts = allFacts(record);
  const unconfirmed = facts.filter((f) => record.facts[f.id]?.state !== 'confirmed')
    .map((f) => `${f.q} (${record.facts[f.id]?.state ?? 'not answered'})`);
  if (!record.stage.facts && playbook.facts?.length) unconfirmed.push('The facts have not been researched yet');

  const byConvention = decided.filter((s) => s.kind === 'settled').length;
  const open = slicePath(record, 1).filter((d) => !record.choices[d.id]).map((d) => `"${d.title}" is not decided`);
  const sliceOne = new Set(slicePath(record, 1).map((d) => d.id));
  for (const id of unestimated(record).filter((x) => sliceOne.has(x))) open.push(`The answer to "${findDecision(record, id).title}" is not estimated yet`);
  if (!record.stage.decisions) open.push('There are no decisions yet');
  for (const o of planOrders(record)) {
    if (record.orders[o.id]?.state === 'question') open.push(`A question is open on "${o.title}"`);
  }

  const excepted = exceptionFor(record, size.over);
  const agentSized = isAgentTime(size.unit);
  const tokNote = agentSized && size.sizing?.tokens ? ` (${formatTokenRange(size.sizing.tokens)})` : '';
  const amount = agentSized
    ? (size.allowance === null
      ? `${formatMinutes(size.slice1, { about: true })}${tokNote}. No allowance is set`
      : `${formatMinutes(size.slice1, { about: true })}${tokNote} of ${formatMinutes(size.allowance)}`)
    : (size.allowance === null ? `${size.slice1} ${size.unit}. No allowance is set` : `${size.slice1} of ${size.allowance} ${size.unit}`);
  const tooBig = size.over && !excepted ? [`${amount}: ${agentSized ? formatMinutes(size.over) : size.over} over`] : [];

  const flagged = decided.flatMap((s) => s.flags
    .filter((flag) => !playbook.signoff || playbook.signoff.includes(flag))
    .map((flag) => ({ s, flag })));
  const unsigned = flagged.filter(({ s, flag }) => !isSigned(record, s.id, s.option, flag))
    .map(({ s, flag }) => `"${s.title}" needs a ${flag} sign-off`);

  const required = playbook.required_states ?? [];
  const blank = decided.filter((s) => s.kind === 'screen').flatMap((s) => required
    .filter((state) => !s.states.some((fill) => fill.s === state && fill.text.trim()))
    .map((state) => `"${s.title}" says nothing about the ${state} state`));

  const silent = decided.filter((s) => ![s.given, s.when, s.then].every((t) => t.trim())).map((s) => `"${s.title}" is missing its Given, When or Then`);

  const footing = !record.stage.ground ? ['Nothing says how the project is known: run the ground stage']
    : groundCurrent(record, project) ? [] : ['The targets changed which kit builds this feature: run ground again'];
  const assumed = assumptions(record);
  const toConfirm = assumed.length;
  const accepted = assumed.filter((a) => a.call).length;
  const held = assumed.filter((a) => a.changesBuild && !a.call)
    .map((a) => `"${a.text.replace(/\s+/g, ' ').trim()}" changes the build: accept it as the default or answer it`);

  const comments = record.comments.filter((c) => c.state === 'open'
    && (['fact', 'slice'].includes(c.on.kind) || commentSubjects(record, c).some((id) => decided.some((s) => s.id === id))))
    .map((c) => `${c.author} on ${aboutWords(record, c)}: ${c.text}`);

  const coreLines = [
    line('facts', 'Facts confirmed', unconfirmed, `${facts.length} of ${facts.length} confirmed`),
    line('open', 'Nothing left open', open, `${decided.length - byConvention} decided${byConvention ? `, ${byConvention} by convention` : ''}`),
    ...(conceptOf(record) ? [] : [
      line('allowance', 'Fits the allowance', tooBig, size.over && excepted ? `${amount}. Exception by ${excepted.by}: ${excepted.why}` : amount),
      line('signoff', 'Sign-offs given', unsigned, flagged.length ? `${flagged.length} given` : 'Nothing in this slice needs one'),
    ]),
    line('states', 'Required states filled', blank, required.length ? `${required.join(', ')} covered` : 'No states are required'),
    line('then', 'Every Then present', silent, `${decided.length} of ${decided.length}`),
    layoutLine(record, project, decided, line, opts),
    line('footing', 'Footing stated', footing, footingLine(record)),
    line('assumptions', 'Assumptions listed', held, toConfirm
      ? `${toConfirm} for engineering to confirm${accepted ? `, ${accepted} decided by an owner` : ''}` : 'Nothing is assumed'),
    line('comments', `No open comment on slice ${sliceNumber(record)}`, comments, 'None'),
  ];
  for (const extraCheck of READY_CHECK_EXTENSIONS.values()) {
    const added = extraCheck(record, project, opts);
    if (Array.isArray(added) && added.length) coreLines.push(...added);
  }
  return coreLines;
}

// A screen reader is not a screen. The negation reaches over a few qualifiers and a list of screen words: "without a
// new page", "no screens or pages".
const SCREEN_WORD = /\b(screens?|pages?|views?|tabs?|dialogs?|forms?|ui)\b(?!\s+readers?\b)/gi;
const NEGATED = /\b(no|not|without|never|zero)\b(\s+(a|an|any|new|extra|visible|single|separate|additional|other|more|or|and|nor|screens?|pages?|views?|tabs?|dialogs?|forms?|ui),?)*\s*$/i;

/**
 * Whether a brief asks for a screen (PL-219): it names a screen word (screen, page, view, tab, dialog, form, UI) that
 * is not negated by the words just before it ("no screen", "without a new page"). Deterministic: no agent reads it.
 */
export function briefAsksForScreen(text) {
  const words = String(text ?? '');
  for (const match of words.matchAll(SCREEN_WORD)) {
    if (!NEGATED.test(words.slice(Math.max(0, match.index - 24), match.index))) return true;
  }
  return false;
}

/**
 * Whether the slice is screen work (PL-219): a concept, any scenario that is not system work, a brief that asks for a
 * screen, or a layout with drawings. Only when none of those holds does the layout line say "No screen in this slice".
 */
export function screenWork(record, decided = scenarios(record, 1)) {
  if (conceptOf(record) || decided.some((s) => s.kind !== 'system')) return true;
  // A slice already handed off keeps the rule it was handed off under: this change never pulls one back.
  if (record.handoff) return false;
  if (briefAsksForScreen(record.brief?.text)) return true;
  return (record.stage.layout?.screens ?? []).some((screen) => (screen.states ?? []).some((pose) => pose.screen || pose.same_as));
}

function layoutLine(record, project, decided, line, opts = {}) {
  const label = 'Layouts cover every scenario and every state';
  const skipped = !effectiveSteps(record, project, opts).includes('layout');
  if (skipped || !screenWork(record, decided)) return line('layout', label, [], skipped ? 'This team skips layout' : 'No screen in this slice');
  const layout = record.stage.layout;
  if (!layout) return line('layout', label, ['There is no layout yet'], '');
  // A layout stored before this was recorded counts as current.
  const stale = record.layoutFor && (!matchesLayout(record) || !conceptDecisionsCurrent(record))
    ? ['The layout was drawn for earlier choices and has to be laid out again'] : [];
  const gaps = decided.filter((s) => !layout.screens.some((screen) => screen.scenarios.includes(s.id)))
    .map((s) => `"${s.title}" is on no screen`);
  const states = targetStates(record, project);
  for (const screen of layout.screens) {
    for (const { target, state } of states) {
      const drawn = screen.states.some((s) => s.target === target && s.state === state && (s.screen || s.same_as));
      if (!drawn) gaps.push(`${screen.name} is not drawn for ${stateName(target, state)}`);
    }
  }
  const report = layout.studio?.check;
  const issues = report?.issues?.length ?? 0;
  const measured = issues ? [`${issues} layout ${issues === 1 ? 'issue' : 'issues'} found by measuring the drawings. Each is listed in Layout`] : [];
  if (report?.configuration && report.configuration !== layoutConfiguration(record, project)) measured.push('Measure the layout with the current project settings');
  if (report?.error) measured.push('The browser layout check did not finish');
  return line('layout', label, [...stale, ...gaps, ...measured], `${layout.screens.length} ${layout.screens.length === 1 ? 'screen' : 'screens'} on ${states.length} ${states.length === 1 ? 'device size' : 'device sizes'}`);
}

export function layoutConfiguration(record, project) {
  const states = targetStates(record, project);
  const platforms = states.map(({ target }) => platformOf(target));
  return JSON.stringify([states, componentChoicesFor(record.stage.layout, project.layoutComponents, platforms)]);
}

/** A target state by its names in the device kit, or by its ids when the kit does not know it. */
function stateName(target, state) {
  const device = DV.targets.find((t) => t.id === target);
  const known = device?.states.find((s) => s.id === state);
  return known ? `${device.name} (${known.label})` : `${target}/${state}`;
}

// djb2 + FNV-1a: short, stable, pure ESM, and identical in the server and the browser.
function hash(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = (Math.imul(h, 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(16).padStart(8, '0');
}

function hash2(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h.toString(16).padStart(8, '0');
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((k) => [k, canonical(value[k])]));
  }
  return value;
}

/** Stable 16-hex fingerprint of a feature record, identical in server and browser. */
export function recordFingerprint(record) {
  const text = JSON.stringify(canonical(record ?? null));
  return `${hash(text)}${hash2(text)}`;
}

/** A short fingerprint of what the layout was drawn to show. */
const layoutVersion = (record, { legacy = false } = {}) => {
  const selected = scenarios(record, 1);
  // An answer in own words is drawn from its words, so new words are a new layout.
  const picks = selected.map((s) => `${s.id}/${s.option ?? ''}${s.own ? `:${hash(s.then)}` : ''}`).sort();
  const concept = conceptOf(record);
  if (!concept) return hash(JSON.stringify(picks));
  const shown = legacy ? picks : selected.map(({ id, option, given, when, then, states }) => [id, option, given, when, then, states]);
  return hash(JSON.stringify([shown, concept, record.targets]));
};

const matchesLayout = (record) => record.layoutFor === layoutVersion(record)
  || (conceptOf(record) && record.layoutFor === layoutVersion(record, { legacy: true }));

export const layoutMatchesChoices = (record) => Boolean(record.stage.layout && (!record.layoutFor || matchesLayout(record)));

/** What layoutFor holds once the next round starts: the stored screens were drawn for an earlier slice (startNextRound). */
const EARLIER_SLICE = 'next-round';

/**
 * Whether the current slice has been laid out: the next round keeps the old slice's screens for the new layout to
 * start from, and they are not the new slice's until it is laid out again (PL-265). A same-slice layout drawn for
 * earlier choices still counts; it waits to be laid out again.
 */
export const laidOutThisSlice = (record) => Boolean(record.stage?.layout) && record.layoutFor !== EARLIER_SLICE;

/** Marks the layout out of date, unless it is already marked as an earlier slice's, which says more. */
function staleLayout(next, why) {
  if (next.layoutFor !== EARLIER_SLICE) next.layoutFor = why;
}

const conceptInputs = (record) => [conceptOf(record)?.depth, conceptOf(record)?.market];

export function conceptDecisionsCurrent(record) {
  if (!conceptOf(record) || !record.conceptDecisionsFor) return true;
  return JSON.stringify(record.conceptDecisionsFor) === JSON.stringify(conceptInputs(record));
}

/** An interactive concept needs to match the accepted choices and the poses it was drawn for. */
export function conceptLayoutCurrent(record, project) {
  if (!conceptOf(record) || !record.stage.layout || !conceptDecisionsCurrent(record) || !matchesLayout(record)) return false;
  if (!project?.targets) return true;
  const poses = targetStates(record, project);
  return poses.length > 0 && record.stage.layout.screens.every((screen) => poses.every(({ target, state }) =>
    screen.states.some((pose) => pose.target === target && pose.state === state && (pose.screen || pose.same_as))));
}

/** A short fingerprint of what slice 1 decided. */
export const specVersion = (record, project) => {
  const studio = record.stage.layout?.studio;
  const values = scenarios(record, 1).map((s) => [s.id, s.option ?? null, s.given, s.when, s.then, s.states, ...(s.note ? [s.note] : [])]);
  if (record.targets?.length) values.push(['targets', record.targets]);
  // The accepted visual direction's tokens are in the spec and the build input.
  const visual = approvedVisual(record);
  if (visual) values.push(['visual', visual.id, visual.tokens]);
  if (conceptOf(record)) {
    const layout = conceptLayoutCurrent(record, project) ? shippedLayout(record, project) : null;
    values.push(['concept', conceptOf(record), layout && hash(JSON.stringify([layout.screens, layout.flows, layout.appearance]))]);
    values.push(['headings', record.title, scenarios(record, 1).map(({ title }) => title)]);
    if (project?.targets && !layout) values.push(['poses', targetStates(record, project)]);
  }
  if (record.notes?.length) values.push(['notes', record.notes.map((n) => [n.on.ref, n.pin?.part ?? null, n.text])]);
  const calls = Object.entries(record.assumptionCalls ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  if (calls.length) values.push(['assumptions', calls.map(([key, c]) => [key, c.action, c.answer ?? null])]);
  if (record.corrections?.length) values.push(['corrections', record.corrections.map((c) => [c.order ?? null, c.field, c.before, c.after])]);
  if (studio?.edits?.length || Object.keys(studio?.components ?? {}).length) values.push([studio.edits ?? [], studio.components ?? {}]);
  const library = record.stage.layout?.screens.flatMap((screen) => {
    const ids = screenComponents(record.stage.layout, screen);
    return ids.length ? [[screen.id, ids]] : [];
  });
  const bindings = record.stage.layout?.parts.flatMap((part) => part.library ? [[part.id, part.library]] : []);
  if (library?.length || bindings?.length) values.push(['library', library, bindings]);
  return hash(JSON.stringify(values));
};

// ---------- operations ----------

const entry = (who, op, args, before) => ({ at: who.at, by: who.by, seat: who.seat, op, args, ...(before === undefined ? {} : { before }) });

// A comment that ends without being settled: withdrawn by its author, or its step left the path.
function close(record, comment, state, who) {
  comment.state = state;
  comment.closed = { by: who.by, at: who.at, ...(who.seat === OWNER ? { seat: OWNER } : {}) };
  const { kind, ref } = comment.on;
  // The comment that holds a work order's question takes the question with it.
  if (kind === 'order' && record.orders[ref]?.state === 'question' && record.orders[ref].question === comment.text) {
    record.orders[ref] = { state: record.handoff ? 'waiting' : 'draft' };
  }
}

// Closes the open comments whose every step was on the path before this change and is not now.
function retire(previous, next, who) {
  const open = next.comments.filter((c) => c.state === 'open');
  if (!open.length) return [];
  const steps = (record) => new Set([...path(record), ...conventionLines(record)].map((x) => x.id));
  const had = steps(previous);
  const has = steps(next);
  const gone = open.filter((c) => {
    const before = previous.comments.find((x) => x.id === c.id);
    const on = before ? commentSubjects(previous, before).filter((id) => had.has(id)) : [];
    return on.length > 0 && !on.some((id) => has.has(id));
  });
  gone.forEach((c) => close(next, c, 'moot', who));
  if (gone.length) requeue(next);
  return gone.map((c) => c.id);
}

// Runs `change` on a copy. What it returns is kept in the log as the state before.
function operate(record, who, op, args, change) {
  const next = structuredClone(record);
  const before = change(next);
  // Older concepts saved the choice IDs. Anchor them to the prior behavior before changing it.
  if (conceptOf(record) && next.layoutFor === record.layoutFor && record.layoutFor === layoutVersion(record, { legacy: true })) {
    next.layoutFor = layoutVersion(record);
  }
  const closed = retire(record, next, who);
  if (closed.length) args.closed = closed;
  next.updated = who.at;
  return { record: next, log: entry(who, op, args, before) };
}

const requireSeat = (who, seats, message) => {
  if (!holds(who.seat, seats)) refuse(message);
};
const requireText = (text, what) => {
  if (!text?.trim()) refuse(`${what} cannot be empty.`);
};

/** `at` is optional here only because there is no `who` yet. */
/**
 * Why a record read from its file does not have the record's shape, or null (docs/REPOSITORY-FORMAT.md section 6:
 * a file of invalid shape is a visible conflict, read only, with its problem). Older records may leave out the
 * optional fields; a field that is there has its type.
 */
export function recordShapeProblem(record) {
  const isMap = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  if (!isMap(record)) return 'it is not an object';
  if (typeof record.id !== 'string' || !record.id) return '"id" is not text';
  for (const key of ['brief', 'stage', 'facts', 'choices', 'slice', 'thin', 'prices', 'orders', 'own', 'extra']) if (key in record && !isMap(record[key])) return key === 'brief' ? '"brief" is not an object' : `"${key}" is not a map by id`;
  for (const key of ['signoffs', 'exceptions', 'comments', 'runs', 'pastSlices', 'deeperEstimates', 'buildCommits']) if (key in record && !Array.isArray(record[key])) return `"${key}" is not a list`;
  // One decision's answer of the wrong shape is as unreadable as the whole map (`choices[id]` and `own[id]` above).
  // Said in plain words: the decision by its title (its id when the record does not list it) and what is wrong.
  const listed = featureDecisions(record);
  const named = (id) => {
    const title = listed.find((d) => d?.id === id)?.title;
    return `"${typeof title === 'string' && title ? title : id}"`;
  };
  for (const [key, field, problem] of [
    ['choices', 'option', (d) => `the answer saved for the decision ${d} does not say which option was chosen`],
    ['own', 'text', (d) => `the answer in own words saved for the decision ${d} has no words`],
  ]) {
    const bad = Object.keys(record[key] ?? {}).find((id) => !isMap(record[key][id]) || typeof record[key][id][field] !== 'string');
    if (bad !== undefined) return problem(named(bad));
  }
  return null;
}

export function newRecord({ id, title, brief, size = 'feature', mode, origin, concept, discovery, at = '', by = '', seat = 'product' }) {
  const briefObj = { text: brief, size };
  if (concept) briefObj.concept = concept;
  if (discovery && Object.keys(discovery).length) briefObj.discovery = discovery;
  if (mode === 'single') briefObj.mode = 'single';
  if (origin && typeof origin === 'object' && origin.feature && origin.version && origin.order) {
    briefObj.origin = { feature: String(origin.feature), version: String(origin.version), order: String(origin.order) };
  }
  const record = {
    v: 1, id, title, created: at, updated: at,
    brief: briefObj,
    stage: {}, facts: {}, choices: {}, slice: {}, thin: {}, prices: {},
    signoffs: [], exceptions: [], extra: { decisions: [], options: {} },
    comments: [], handoff: null, orders: {}, runs: [],
  };
  const logArgs = { id, title, size, ...(concept ? { concept } : {}), ...(briefObj.discovery ? { discovery: briefObj.discovery } : {}), ...(briefObj.mode ? { mode: briefObj.mode } : {}), ...(briefObj.origin ? { origin: briefObj.origin } : {}) };
  return { record, log: entry({ at, by, seat }, 'new', logArgs) };
}

export function changeDiscovery(record, value, who, canExplore) {
  requireSeat(who, ['product', 'engineering'], 'Product and engineering choose how to explore this brief.');
  const problem = discoveryProblem(value, canExplore && !conceptOf(record));
  if (problem) refuse(problem);
  const discovery = discoveryChoices(value);
  if (!canExplore && record.brief.discovery?.ground) discovery.ground = record.brief.discovery.ground;
  return operate(record, who, 'change-discovery', { discovery }, (next) => {
    const before = next.brief.discovery ?? null;
    if (Object.keys(discovery).length) next.brief.discovery = discovery;
    else delete next.brief.discovery;
    return before;
  });
}

export function changeConcept(record, [depth, market, primary, expanded, autopilot = conceptOf(record)?.autopilot ?? false], who, project) {
  requireSeat(who, ['product'], 'Product sets how to explore a concept.');
  if (!conceptOf(record) || record.handoff) refuse('This brief cannot change its concept settings.');
  return operate(record, who, 'change-concept', { depth, market, primary, expanded, autopilot }, (next) => {
    const before = next.brief.concept;
    if (next.stage.decisions && !next.conceptDecisionsFor) next.conceptDecisionsFor = conceptInputs(next);
    next.brief.concept = checkConcept({ depth, market, primary, expanded, autopilot }, featureTargetStates(record, project, effects));
    if (next.stage.layout && (before.primary !== primary || before.expanded !== expanded || before.depth !== depth || before.market !== market)) {
      staleLayout(next, 'concept-settings-changed');
    }
    return before;
  });
}

export function checkConcept(concept, states) {
  const { depth, market, primary, expanded = false, autopilot = false } = concept ?? {};
  if (!CONCEPT_DEPTHS.some(({ id }) => id === depth) || typeof market !== 'boolean' || typeof expanded !== 'boolean' || typeof autopilot !== 'boolean') {
    refuse('Choose a concept depth, whether to research the market, and the first device state.');
  }
  if (!states.some(({ target, state }) => `${target}/${state}` === primary)) refuse('The first device state must be one of the project targets.');
  // `autopilot`: the person chose "Let the agent run it" (PL-181). Left out when off, so older records read the same.
  return { depth, market, primary, expanded, ...(autopilot ? { autopilot } : {}) };
}

// Drops choices that the choices before them rule out, and cuts that no longer hold. Returns the undone decisions.
function prune(record) {
  const undone = [];
  for (;;) {
    const view = fullView(record);
    const bad = view.path.find((d) => view.picks[d.id] && whyRuledOut(record, d, findOption(d, view.picks[d.id]), view));
    if (!bad) break;
    delete record.choices[bad.id];
    delete record.thin[bad.id];
    undone.push(bad.id);
  }
  for (const id of Object.keys(record.thin)) {
    const rest = { ...record, thin: { ...record.thin } };
    delete rest.thin[id];
    if (whyNotThin(rest, findDecision(record, id))) delete record.thin[id];
  }
  return undone;
}

// Nobody undoes an agreed decision as a side effect of changing something else.
function pruneUnlocked(next, previous, seat) {
  const undone = prune(next);
  for (const id of undone) {
    const why = locked(previous, id, seat);
    if (why) refuse(`This would undo "${findDecision(previous, id).title}", and ${why}. Propose it as a version.`);
  }
  return undone;
}

// Removes whatever people decided about things a re-read stage no longer contains.
function sweep(record) {
  const keep = (object, test) => Object.fromEntries(Object.entries(object).filter(([key, value]) => test(key, value)));
  const base = record.stage.decisions?.decisions ?? [];
  record.extra.decisions = record.extra.decisions.filter((d) => !base.some((b) => b.id === d.id));
  record.extra.options = keep(record.extra.options, (id) => [...base, ...record.extra.decisions].some((d) => d.id === id));
  for (const d of base) {
    if (record.extra.options[d.id]) record.extra.options[d.id] = record.extra.options[d.id].filter((o) => !d.options.some((x) => x.id === o.id));
  }
  if (record.own) record.own = keep(record.own, (id) => [...base, ...record.extra.decisions].some((d) => d.id === id));
  const decisions = allDecisions(record);
  const exists = (id, option) => decisions.some((d) => d.id === id && (option === undefined || d.options.some((o) => o.id === option)));
  record.facts = keep(record.facts, (id, e) => allFacts(record).some((f) => f.id === id && f.answers.some((a) => a.id === e.answer)));
  record.choices = keep(record.choices, (id, c) => exists(id, c.option));
  record.slice = keep(record.slice, (id) => exists(id));
  record.thin = keep(record.thin, (id) => id in record.choices);
  // A price with a slash in its key is an option's; without one it is a scenario by convention's.
  record.prices = keep(record.prices, (key) => (key.includes('/') ? exists(...key.split('/')) : conventionLines(record).some((l) => l.id === key)));
  record.signoffs = record.signoffs.filter((s) => exists(s.decision, s.option));
  record.orders = keep(record.orders, (id) => planOrders(record).some((o) => o.id === id));
  prune(record);
}

// A hold someone set names who set it. One that only follows from a question does not, and goes with the question.
const setHold = (entry) => (entry?.state === 'held' && entry.by ? entry : null);

// Every order of the plan as it starts out: waiting its turn once the slice is handed off, else a draft.
function startOrders(record) {
  const state = record.handoff ? 'waiting' : 'draft';
  record.orders = Object.fromEntries(planOrders(record).map((o) => [o.id, setHold(record.orders[o.id]) ?? { state }]));
  requeue(record);
}

// A changed spec is not what was handed off. The log line of the operation says which version it took back.
function takeBack(record, args) {
  args.took_back = { version: record.handoff.version };
  record.handoff = null;
  startOrders(record);
}

export function editLayout(record, request, who, project) {
  const layout = record.stage.layout;
  if (!layout) refuse('Lay out the slice before adjusting it.');
  const previous = layout.studio ?? {};
  const edits = previous.edits ?? [];
  const undo = previous.undo ?? [];
  const { kind, screen, part, value, side, scope, target, state, platform } = request;
  const entry = layout.screens.find((item) => item.id === screen);
  const available = targetStates(record, project).some((item) => item.target === target);
  const device = DV.targets.find((item) => item.id === target);
  const author = { by: who.by, at: who.at, seat: who.seat };
  const clean = { kind };
  let next = { ...previous };
  if (kind === 'undo') {
    if (!undo.length) refuse('There is no layout change to undo.');
    next = { ...next, edits: undo.at(-1), undo: undo.slice(0, -1) };
  } else if (kind === 'library') {
    const item = libraryComponent(request.component);
    if (!entry || !item || typeof value !== 'boolean') refuse('Choose a screen and a library component.');
    if (screenComponents(layout, entry).includes(item.id) === value) refuse('The screen already has that component choice.');
    const choices = { ...previous.library?.[screen] };
    if (Boolean(entry.library?.includes(item.id)) === value) delete choices[item.id];
    else choices[item.id] = value;
    next.library = { ...previous.library, [screen]: choices };
    Object.assign(clean, { screen, component: item.title, value });
  } else if (kind === 'component') {
    if (!Object.hasOwn(PLATFORMS, platform) || !layout.parts.some((item) => item.id === part)) refuse('Choose a component and platform from this layout.');
    const key = `${platform}/${part}`;
    const components = { ...previous.components };
    if (value == null) delete components[key];
    else components[key] = { ...value, ...author };
    Object.assign(clean, { platform, part, value: value?.name ?? null });
    next.components = components;
  } else {
    if (kind !== 'reset') {
      if (!entry || !['all', 'device', 'pose'].includes(scope)) refuse('Choose a screen and where to apply the change.');
      if (scope !== 'all' && (!available || !device?.states.some((item) => item.id === state))) refuse('Choose a pose from this project.');
      const lists = entry.states.flatMap((pose) => siblingLists(pose.screen));
      const present = kind === 'tap' ? entry.states.some((pose) => pose.screen && wirePartIds(pose.screen).includes(part))
        : lists.some((list) => list.some((node) => node.id === part));
      if (kind !== 'pin' && !present) refuse('Choose a part of this screen.');
      if (kind === 'width' && !WIDTHS.includes(value)) refuse('Choose a supported width.');
      if (kind === 'text' && !Object.hasOwn(TEXT_FIXES, value)) refuse('Choose a supported text fix.');
      if (kind === 'move' && (part === value || !['before', 'after'].includes(side) || !lists.some((list) => list.some((node) => node.id === part) && list.some((node) => node.id === value)))) {
        refuse('Move the part beside another part in the same group.');
      }
      if (!['width', 'text', 'move', 'tap', 'scroll', 'pin'].includes(kind) || (kind === 'pin' && scope !== 'device')) refuse('Choose a layout change.');
      Object.assign(clean, { screen, scope, ...(scope !== 'all' ? { target } : {}), ...(scope === 'pose' ? { state } : {}),
        ...(kind === 'pin' ? {} : { part }), ...(['width', 'text', 'move'].includes(kind) ? { value } : {}), ...(kind === 'move' ? { side } : {}) });
      if (kind === 'pin') clean.sharedCount = edits.findLast((edit) => edit.kind === 'pin' && edit.screen === screen && edit.target === target)?.sharedCount
        ?? Math.max(0, edits.filter((edit) => edit.screen === screen && edit.scope === 'all').length - 1);
    }
    next.edits = kind === 'reset' ? [] : [...edits, { ...clean, ...author }];
    next.undo = [...undo.slice(-29), edits];
    if (kind !== 'pin') next.sharedReview = scope === 'all' ? { screen, part, target } : null;
  }
  if (kind === 'undo') next.sharedReview = null;
  delete next.check;
  return operate(record, who, 'editLayout', clean, (draft) => {
    draft.stage.layout.studio = next;
    if (draft.handoff && specVersion(draft) !== specVersion(record)) takeBack(draft, clean);
  });
}

/**
 * Stores a validated stage output. `who` is optional: a stage is the agent's work. `from` is the record the agent was
 * given, when the stored one may have changed while it worked: a layout is current only for the choices it was drawn for.
 */
export function applyStage(record, stageName, output, who = { by: 'agent', seat: 'agent', at: record.updated }, from = record) {
  if (!STORED_STAGES.includes(stageName)) refuse(`The record stores no "${stageName}" stage.`);
  const args = { stage: stageName };
  return operate(record, who, 'stage', args, (next) => {
    next.stage[stageName] = structuredClone(output);
    if (stageName === 'layout' && record.stage.layout?.studio?.library) {
      const previous = record.stage.layout.studio.library;
      const library = Object.fromEntries(output.screens
        .filter((screen) => Object.hasOwn(previous, screen.id)).map(({ id }) => [id, previous[id]]));
      next.stage.layout.studio = { library };
    }
    sweep(next);
    if (stageName === 'layout') next.layoutFor = layoutVersion(from);
    if (stageName === 'decisions' && conceptOf(from)) next.conceptDecisionsFor = conceptInputs(from);
    if (stageName === 'plan') next.orders = {}; // other work orders, even under the same ids
    // A new plan for the same spec leaves the hand-off and the acceptance as they are.
    if (next.handoff && specVersion(next) !== specVersion(record)) takeBack(next, args);
    else if (stageName === 'plan') startOrders(next);
  });
}

// Existing layout fingerprints keep their meaning. An edited Given invalidates the drawing
// that was made from the old wording even when the same options stay on the path.
function invalidateLayoutForFactChange(next, before) {
  if (!next.stage.layout) return;
  const givens = (record) => scenarios(record, 1).map((s) => [s.id, s.given]);
  if (JSON.stringify(givens(next)) !== JSON.stringify(givens(before))) staleLayout(next, 'fact-changed');
}

function setFact(record, who, op, factId, answerId, state) {
  if (record.handoff) refuse('Facts are locked once the slice is handed off.');
  const answer = findFact(record, factId).answers.find((a) => a.id === answerId) ?? refuse(`Fact "${factId}" has no answer "${answerId}".`);
  const args = { fact: factId, answer: answerId, undone: [] };
  return operate(record, who, op, args, (next) => {
    const before = next.facts[factId];
    next.facts[factId] = { answer: answer.id, by: who.by, at: who.at, state };
    args.undone = pruneUnlocked(next, record, who.seat);
    invalidateLayoutForFactChange(next, record);
    return before;
  });
}

/** A person confirms a fact. An agent can only assume it, and it stays listed as assumed. */
export function confirmFact(record, factId, answerId, who) {
  requireSeat(who, ['product', 'engineering', 'agent'], 'Leadership reads along and does not confirm facts.');
  const answer = findFact(record, factId).answers.find((a) => a.id === answerId);
  if (answer?.needs_eng && who.seat === 'product') refuse('This answer needs engineering work nobody has priced. Ask engineering to price it.');
  if (who.seat === 'agent' && record.facts[factId]?.state === 'confirmed') refuse('A person confirmed this fact. An agent cannot replace it.');
  return setFact(record, who, 'confirm-fact', factId, answerId, who.seat === 'agent' ? 'assumed' : 'confirmed');
}

export function askFact(record, factId, answerId, who) {
  requireSeat(who, ['product', 'agent'], 'Engineering answers this one by confirming it.');
  const answer = findFact(record, factId).answers.find((a) => a.id === answerId);
  if (answer && !answer.needs_eng) refuse('This answer needs nothing from engineering. Confirm it instead.');
  return setFact(record, who, 'ask-fact', factId, answerId, 'asked');
}

/** A person defers a fact ("I don't know yet") using the eligible proposed/fallback answer as an assumption. */
export function deferFact(record, factId, who) {
  requireSeat(who, ['product', 'engineering'], 'Only product or engineering can defer a fact.');
  if (record.handoff) refuse('Facts are locked once the slice is handed off.');
  const fact = findFact(record, factId);
  const fallback = eligibleFactAnswer(fact);
  if (!fallback) refuse('Every answer needs engineering work nobody has priced. Ask engineering to price it.');
  const args = { fact: factId, answer: fallback.id, proposed: fallback.id === fact.proposed, undone: [] };
  return operate(record, who, 'defer-fact', args, (next) => {
    const before = next.facts[factId];
    next.facts[factId] = { answer: fallback.id, by: who.by, at: who.at, state: 'assumed', origin: 'deferred', proposed: fallback.id === fact.proposed };
    args.undone = pruneUnlocked(next, record, who.seat);
    invalidateLayoutForFactChange(next, record);
    return before;
  });
}

export const setTargets = (record, targetIds, who, project) => setTargetsOp(record, targetIds, who, project, { effectsFn: effects, refuse });
/** The targets a new feature starts with, chosen with its brief before any agent works on it. */
export const startTargets = (record, targetIds, who, project) => setTargetsOp(record, targetIds, who, project, { effectsFn: effects, refuse, starting: true });
export const requestTarget = (record, targetId, who, project) => requestTargetOp(record, targetId, who, project, { refuse });

const DIRECT = ['product', 'agent'];
const PROPOSE = 'Only product changes a decision directly. Propose it as a version.';

function requireUnlocked(record, decisionId, seat) {
  const why = locked(record, decisionId, seat);
  if (why) refuse(`"${findDecision(record, decisionId).title}" cannot change directly: ${why}. Propose it as a version.`);
}

/**
 * What linking a feature decision to a backlog question, or unlinking it, needs (PL-109): the seat that chooses a
 * decision directly, and nothing holding the decision (a hand-off, an open or settled comment), as for a choice.
 */
export function requireLinkable(record, decisionId, who) {
  requireSeat(who, DIRECT, PROPOSE);
  requireUnlocked(record, decisionId, who.seat);
}

// What choosing anything on a decision needs: the facts answered, the decision on the path, and nothing holding it.
function requireChoosable(record, decisionId, seat) {
  const waiting = allFacts(record).filter((f) => !isAnswered(record.facts[f.id]));
  if (waiting.length) refuse(`Confirm the facts before choosing. Waiting: ${quoted(waiting.map((f) => f.q))}.`);
  const decision = findDecision(record, decisionId);
  if (![...path(record), ...slicePath(record, 1)].some((d) => d.id === decisionId)) refuse(`"${decision.title}" is not on the path of these choices.`);
  requireUnlocked(record, decisionId, seat);
  return decision;
}

/**
 * The Owner chose `optionId` for a decision that open comments held (PL-612): each is settled in the Owner's name,
 * at the version that picks that option when it has one, and stays readable. Returns the ids it settled.
 */
function ownerSettles(next, decisionId, optionId, who) {
  if (who.seat !== OWNER) return [];
  const held = next.comments.filter((c) => c.state === 'open' && commentDecisions(next, c).includes(decisionId));
  for (const c of held) {
    close(next, c, 'settled', who);
    const won = c.versions.find((v) => v.decision === decisionId && v.kind === 'other-option' && v.pick === optionId);
    if (won) c.outcome = won.id;
  }
  return held.map((c) => c.id);
}

/**
 * `note`, when given, is a few words that travel with the choice ('' removes it). Choosing another option leaves
 * the old note behind: it was about that option. `seen` is the option chosen when the person began the note ('' for
 * none) and `noteWas` the note on this option then: either changed since, nothing is written.
 */
export function choose(record, decisionId, optionId, who, note, seen, noteWas) {
  requireSeat(who, DIRECT, PROPOSE);
  const decision = requireChoosable(record, decisionId, who.seat);
  const option = findOption(decision, optionId);
  const why = optionView(record, decision, option).ruledOut;
  if (why) refuse(`"${option.name}" is ruled out: ${why}`);
  if (optionId === OWN && typeof note === 'string' && tidyWords(note)) refuse(OWN_NOTE);
  const now = record.choices[decisionId];
  if (typeof seen === 'string' && now && now.option !== seen && now.option !== optionId) {
    refuse(`${choiceChanged(decision, now, who)} while you were writing your note. Your note is kept: read the new choice, then choose again.`);
  }
  if (typeof noteWas === 'string' && now?.option === optionId && (now.note ?? '') !== tidyWords(noteWas)) refuse(noteChanged(now, noteWas));
  // Only text is a note: the HTTP API and the command line check that before they get here.
  const said = typeof note === 'string' ? keptWords(note, NOTE_MAX, 'A note', { empty: true }) : undefined;
  // The same choice with the same note again would only repeat a line of the log.
  if (said && now?.option === optionId && now.note === said) refuse(`“${option.name}” is already chosen with that note.`);
  const words = optionId === OWN ? ownEntry(record, decisionId)?.text : undefined;
  const args = { decision: decisionId, option: optionId, undone: [], ...(said ? { note: said } : {}), ...(words ? { words } : {}) };
  return operate(record, who, 'choose', args, (next) => {
    const before = next.choices[decisionId];
    if (before?.option !== optionId) delete next.thin[decisionId];
    const kept = said !== undefined ? said : before?.option === optionId ? before.note : undefined;
    next.choices[decisionId] = { option: optionId, by: who.by, at: who.at, ...(kept ? { note: kept } : {}) };
    const settled = ownerSettles(next, decisionId, optionId, who);
    if (settled.length) args.settled = settled;
    args.undone = pruneUnlocked(next, record, who.seat);
    return before;
  });
}

/** Who chose what, for a refusal: someone chose another option while the person was writing. */
function choiceChanged(decision, choice, who) {
  const name = decision.options.find((o) => o.id === choice.option)?.name ?? choice.option;
  return choice.by === who.by ? `“${name}” was chosen in another window` : `${choice.by} chose “${name}”`;
}

const OWN_NOTE = 'An answer in own words takes no note: put what matters into the answer itself.';
// A note changed since the person began theirs. The record does not keep who wrote a note, so it says what changed.
const noteChanged = (choice, was) => `${tidyWords(was) ? `The note on this choice was ${choice.note ? 'changed' : 'removed'}` : 'A note was added to this choice'} while you were writing yours. Your note is kept: read the new one, then save yours again.`;

/**
 * Answers a decision in the person's own words, and chooses that answer. `was` is the answer in own words the person
 * started from ('' for none) and `seen` the option chosen then ('' for none). When someone else has changed either
 * since, nothing is written, so no one's words and no newer choice are lost.
 */
export function writeOwn(record, decisionId, text, was, who, seen) {
  requireSeat(who, DIRECT, 'Only product answers a decision directly. Propose your answer in a comment.');
  const decision = requireChoosable(record, decisionId, who.seat);
  const words = keptWords(text, OWN_MAX, 'An answer');
  const before = ownEntry(record, decisionId);
  if (typeof was === 'string' && before && tidyWords(was) !== before.text) {
    const happened = before.by === who.by ? `This answer was ${tidyWords(was) ? 'changed' : 'written'} in another window` : `${before.by} ${tidyWords(was) ? 'changed' : 'wrote'} this answer`;
    refuse(`${happened} while you were writing. Your words are kept: read the new answer, then save yours again.`);
  }
  // Begun from words that someone has removed since: saving them again is a choice to make knowingly.
  if (typeof was === 'string' && !before && tidyWords(was)) refuse('This answer was removed while you were writing. Your words are kept: save them again to answer with them.');
  const choice = record.choices[decisionId];
  // A choice taken back since is no conflict; other words written meanwhile are caught by `was` above.
  if (typeof seen === 'string' && choice && choice.option !== seen && choice.option !== OWN) {
    refuse(`${choiceChanged(decision, choice, who)} while you were writing. Your words are kept: read the new choice, then save yours again.`);
  }
  const args = { decision: decisionId, text: words, undone: [] };
  return operate(record, who, 'write-own', args, (next) => {
    const choice = next.choices[decisionId] ?? null;
    // An estimate is for the words it was made for: new words go without one until an agent has priced them.
    const estimate = before?.estimate?.for === words ? before.estimate : null;
    next.own = { ...next.own, [decisionId]: { text: words, by: who.by, seat: who.seat, at: who.at, ...(estimate ? { estimate } : {}) } };
    const forOld = (x) => x.decision === decisionId && x.option === OWN;
    if (before && before.text !== words && (next.prices[priceKey(decisionId, OWN)] || (next.signoffs ?? []).some(forOld))) {
      // A correction or a sign-off was for the old words: new words are estimated afresh.
      args.dropped = { price: Boolean(next.prices[priceKey(decisionId, OWN)]), signoffs: next.signoffs.filter(forOld).length };
      next.prices = { ...next.prices };
      delete next.prices[priceKey(decisionId, OWN)];
      next.signoffs = next.signoffs.filter((x) => !forOld(x));
    }
    if (choice?.option !== OWN) delete next.thin[decisionId];
    next.choices[decisionId] = { option: OWN, by: who.by, at: who.at };
    const settled = ownerSettles(next, decisionId, OWN, who);
    if (settled.length) args.settled = settled;
    args.undone = pruneUnlocked(next, record, who.seat);
    return { own: before, choice };
  });
}

/**
 * Removes the answer in own words. When it was the choice, the decision is open again. `was` is the answer the person
 * saw when they asked to remove it: other words saved since are not removed unseen.
 */
export function clearOwn(record, decisionId, who, was) {
  requireSeat(who, DIRECT, PROPOSE);
  const decision = findDecision(record, decisionId);
  const entry = ownEntry(record, decisionId) ?? refuse(`"${decision.title}" has no answer in own words.`);
  if (typeof was === 'string' && tidyWords(was) !== entry.text) {
    refuse(`${entry.by === who.by ? 'This answer was changed in another window' : `${entry.by} changed this answer`} since you looked. Nothing was removed: read the new answer first.`);
  }
  const chosen = record.choices[decisionId]?.option === OWN;
  if (chosen) requireUnlocked(record, decisionId, who.seat);
  const args = { decision: decisionId, text: entry.text, chosen };
  return operate(record, who, 'clear-own', args, (next) => {
    const before = { own: entry, choice: next.choices[decisionId] ?? null };
    next.own = { ...next.own };
    delete next.own[decisionId];
    if (chosen) {
      delete next.choices[decisionId];
      delete next.thin[decisionId];
    }
    delete next.prices[priceKey(decisionId, OWN)];
    next.signoffs = next.signoffs.filter((s) => !(s.decision === decisionId && s.option === OWN));
    return before;
  });
}

/**
 * Sets or removes ('') the note that travels with a decision's choice. `option` is the option the note was written
 * for and `was` the note it started from: when someone has chosen another option or changed the note since, nothing
 * is written.
 */
export function noteChoice(record, decisionId, note, who, option, was) {
  requireSeat(who, DIRECT, PROPOSE);
  const decision = findDecision(record, decisionId);
  const choice = record.choices[decisionId] ?? refuse(typeof option === 'string'
    ? 'The choice was taken back while you were writing your note. Your note is kept: choose again to add it.'
    : `Choose an answer to "${decision.title}" before adding a note to it.`);
  // A choice a linked backlog file answers is that file's (docs/REPOSITORY-FORMAT.md section 8): its note is written there.
  if (choice.from) refuse(`"${decision.title}" is answered in ${choice.from.item} ${choice.from.decision}. Change its note there.`);
  requireUnlocked(record, decisionId, who.seat);
  if (typeof option === 'string' && option !== choice.option) {
    refuse(`${choiceChanged(decision, choice, who)} while you were writing your note. Your note is kept: read the new choice, then add it again.`);
  }
  if (typeof was === 'string' && (choice.note ?? '') !== tidyWords(was)) refuse(noteChanged(choice, was));
  if (choice.option === OWN && typeof note === 'string' && tidyWords(note)) refuse(OWN_NOTE);
  const said = keptWords(note, NOTE_MAX, 'A note', { empty: true });
  if ((choice.note ?? '') === said) refuse(said ? 'The note already says that.' : 'There is no note to remove.');
  return operate(record, who, 'note-choice', { decision: decisionId, option: choice.option, note: said }, (next) => {
    const kept = { ...next.choices[decisionId] };
    const before = kept.note ?? '';
    if (said) kept.note = said;
    else delete kept.note;
    next.choices[decisionId] = kept;
    return before;
  });
}

/** An agent's estimate of an answer in own words, for the words in `estimate.for`. Words changed since: refused. */
export function estimateOwn(record, decisionId, estimate, who) {
  requireSeat(who, ['agent'], 'An agent estimates an answer in own words. Engineering corrects the price.');
  const decision = findDecision(record, decisionId);
  const entry = ownEntry(record, decisionId) ?? refuse(`"${decision.title}" has no answer in own words to estimate.`);
  if (estimate?.for !== entry.text) refuse('The answer changed while it was being estimated.');
  const kept = { for: entry.text, ...structuredClone(Object.fromEntries(ESTIMATE_KEYS.map((k) => [k, estimate[k]]))), by: who.by, at: who.at };
  return operate(record, who, 'estimate-own', { decision: decisionId, n: kept.cost.n, lo: kept.cost.lo, hi: kept.cost.hi, basis: kept.cost.basis, estimate: kept }, (next) => {
    next.own = { ...next.own, [decisionId]: { ...entry, estimate: kept } };
    return entry.estimate ?? null;
  });
}

/** The most agents a deeper estimate is made for. */
export const DEEPER_MAX_AGENTS = 8;

/** A chosen agent count as a whole number from 1 to DEEPER_MAX_AGENTS, or a refusal. */
export function agentCount(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > DEEPER_MAX_AGENTS) refuse(`Choose from 1 to ${DEEPER_MAX_AGENTS} agents.`);
  return n;
}

/** The slice being estimated: earlier rounds are kept in `pastSlices` once they are built and signed off. */
export const sliceNumber = (record) => (record.pastSlices?.length ?? 0) + 1;

/**
 * The slice in words: "slice 2" for the current slice `n` (from sliceNumber), "slice 3" with `later` 1. Before a record says
 * which slice it is, "the slice" or "the next slice": a placeholder names no number rather than guess slice 1.
 */
export const sliceWords = (n, later = 0) => (Number.isInteger(n) && n > 0 ? `slice ${n + later}` : later ? 'the next slice' : 'the slice');

/**
 * Keeps a deeper estimate of the slice for `agents` agents (before its hand-off), made by an agent that read the code. Every estimate is kept,
 * with the slice it was for, so the project can hold each one against what that slice took (server/sizing.js).
 */
export function addDeeperEstimate(record, estimate, who) {
  requireSeat(who, ['agent'], 'An agent makes a deeper estimate from the code.');
  if (record.handoff) refuse('This slice is handed off, so its estimate is frozen. A deeper estimate is for a slice before hand-off.');
  if (!scenarios(record, 1).length) refuse('This slice has nothing to estimate yet.');
  const kept = {
    agents: agentCount(estimate?.agents),
    slice: sliceNumber(record),
    ...structuredClone(Object.fromEntries(['minutes', 'wall', 'tokens', 'basis', 'evidence'].map((k) => [k, estimate[k]]))),
    by: who.by,
    at: who.at,
  };
  return operate(record, who, 'deeper-estimate', { agents: kept.agents, slice: kept.slice, minutes: kept.minutes.n, wall: kept.wall.n, tokens: kept.tokens.n }, (next) => {
    next.deeperEstimates = [...(next.deeperEstimates ?? []), kept];
  });
}

// ---------- visual direction ----------

/**
 * Whether the feature gets the visual direction step: a concept is a new app with no repository, and for any other
 * feature the ground agent judged whether the app has a visual language a spec can follow (`stage.ground.visual`).
 */
export const visualEligible = (record) => Boolean(conceptOf(record)) || record?.stage?.ground?.visual === 'early';

/** The direction a person accepted, or null. */
export function approvedVisual(record) {
  const id = Object.entries(record?.visual?.verdicts ?? {}).find(([, v]) => v.verdict === 'accepted')?.[0];
  return record?.visual?.options.find((o) => o.id === id) ?? null;
}

/** Keeps the directions an agent proposed. New directions start unreviewed. */
export function setVisual(record, output, who) {
  requireSeat(who, ['agent'], 'An agent proposes visual directions.');
  if (!visualEligible(record)) refuse('This app already has a visual direction to follow.');
  const kept = { ...structuredClone({ skills: output.skills, options: output.options }), by: who.by, at: who.at, verdicts: {} };
  return operate(record, who, 'visual', { skills: kept.skills.map((x) => x.name), options: kept.options.map((o) => o.id) }, (next) => {
    next.visual = kept;
  });
}

/**
 * A person accepts or rejects a direction, or takes the verdict back ('clear'). One direction is accepted at a time:
 * accepting another one leaves the first unreviewed.
 */
export function reviewVisual(record, optionId, verdict, who) {
  requireSeat(who, DIRECT, 'Only product accepts or rejects a visual direction.');
  if (!['accepted', 'rejected', 'clear'].includes(verdict)) refuse('A direction is accepted, rejected or cleared.');
  if (record.handoff) refuse('This slice is handed off, so its visual direction is frozen.');
  const option = record.visual?.options.find((o) => o.id === optionId) ?? refuse(`There is no visual direction "${optionId}".`);
  return operate(record, who, 'review-visual', { option: optionId, verdict }, (next) => {
    const before = next.visual.verdicts[optionId]?.verdict ?? null;
    const verdicts = Object.fromEntries(Object.entries(next.visual.verdicts)
      .filter(([id, v]) => id !== optionId && !(verdict === 'accepted' && v.verdict === 'accepted')));
    if (verdict !== 'clear') verdicts[option.id] = { verdict, by: who.by, at: who.at };
    next.visual.verdicts = verdicts;
    return before;
  });
}

/** Why this decision cannot move to slice 2, or null: it, or one that would follow it, is marked `must`. */
export function mustStay(record, decisionId) {
  const must = [decisionId, ...dependentsOf(record, decisionId)].map((id) => findDecision(record, id)).find((d) => d.must);
  return must ? `“${must.title}” must be decided in slice ${sliceNumber(record)}. It cannot leave it.` : null;
}

const requireCanWait = (record, decisionId) => {
  const why = mustStay(record, decisionId);
  if (why) refuse(why);
};

/** Moves a decision between slices. Decisions that depend on it follow (see sliceOf). */
export function setSlice(record, decisionId, slice, who) {
  requireSeat(who, DIRECT, PROPOSE);
  if (slice !== 1 && slice !== 2) refuse(`A decision ships in slice ${sliceNumber(record)} or slice ${sliceNumber(record) + 1}.`);
  findDecision(record, decisionId);
  if (slice === 2) requireCanWait(record, decisionId);
  const dependents = dependentsOf(record, decisionId);
  [decisionId, ...dependents].forEach((id) => requireUnlocked(record, id, who.seat));
  if (slice === 1) {
    const held = parentsOf(record, decisionId).find((p) => sliceOf(record, p) === 2);
    if (held) refuse(`It depends on "${findDecision(record, held).title}", which is in slice ${sliceNumber(record) + 1}. Move that one first.`);
  }
  return operate(record, who, 'set-slice', { decision: decisionId, slice, with: dependents }, (next) => {
    const before = sliceOf(next, decisionId);
    if (slice === 2) {
      next.slice[decisionId] = 2;
      delete next.thin[decisionId];
    } else delete next.slice[decisionId];
    return before;
  });
}

/** Ships the thin option in slice 1 for now; the chosen option waits in slice 2. */
export function setThin(record, decisionId, thin, who) {
  requireSeat(who, DIRECT, PROPOSE);
  const decision = findDecision(record, decisionId);
  requireUnlocked(record, decisionId, who.seat);
  if (thin) {
    if (sliceOf(record, decisionId) === 2) refuse(`"${decision.title}" is already in slice ${sliceNumber(record) + 1}.`);
    const why = whyNotThin(record, decision);
    if (why) refuse(why);
  }
  return operate(record, who, 'set-thin', { decision: decisionId, thin }, (next) => {
    const before = Boolean(next.thin[decisionId]);
    if (thin) next.thin[decisionId] = true;
    else delete next.thin[decisionId];
    return before;
  });
}

/**
 * Engineering corrects the price of an option, or, with `optionId` null, of a scenario by convention
 * (`id` is then its settled line). A line's price is kept under its id alone, which no option's key can be.
 */
export function reprice(record, id, optionId, n, why, who) {
  requireSeat(who, ['engineering'], 'Only engineering corrects a price.');
  const line = optionId === null;
  if (!line) findOption(findDecision(record, id), optionId);
  else if (!conventionLines(record).some((l) => l.id === id)) refuse(`There is no scenario by convention "${id}".`);
  if (!Number.isFinite(n) || n < 0) refuse('A price is a number of zero or more.');
  requireText(why, 'The reason for a new price');
  // A price on an answer in own words is for those words: the log keeps them, as they may change later.
  const words = !line && optionId === OWN ? ownEntry(record, id)?.text : undefined;
  const args = line ? { scenario: id, n, why } : { decision: id, option: optionId, n, why, ...(words ? { words } : {}) };
  return operate(record, who, 'reprice', args, (next) => {
    const key = line ? id : priceKey(id, optionId);
    const before = next.prices[key];
    next.prices[key] = { n, by: who.by, at: who.at, why };
    return before;
  });
}

export function signOff(record, decisionId, optionId, flag, who) {
  requireSeat(who, ['engineering'], 'Only engineering signs off.');
  const option = findOption(findDecision(record, decisionId), optionId);
  if (!option.flags.includes(flag)) refuse(`"${option.name}" does not touch ${flag}.`);
  return operate(record, who, 'sign-off', { decision: decisionId, option: optionId, flag }, (next) => {
    if (!isSigned(next, decisionId, optionId, flag)) next.signoffs.push({ decision: decisionId, option: optionId, flag, by: who.by, at: who.at });
  });
}

/**
 * An owner decides an assumption that changes the build (PL-219): `accept` keeps it as the default, `answer` replaces
 * it with the owner's words. Both stay listed in every output with the owner's name. `reopen` takes the decision back.
 */
export function decideAssumption(record, key, action, answer, who) {
  requireSeat(who, ['product', 'engineering'], 'Product or engineering decides an assumption.');
  if (record.handoff) refuse('This slice is already handed off.');
  if (!['accept', 'answer', 'reopen'].includes(action)) refuse(`"${action}" is not a decision: accept, answer or reopen.`);
  const found = assumptions(record).find((a) => a.key === key);
  if (!found) refuse('That assumption is no longer listed. Look at the ready check again.');
  if (action === 'answer') requireText(answer, 'The answer');
  return operate(record, who, 'decide-assumption', { key, action, ...(action === 'answer' ? { answer: answer.trim() } : {}) }, (next) => {
    next.assumptionCalls = { ...(next.assumptionCalls ?? {}) };
    if (action === 'reopen') delete next.assumptionCalls[key];
    else next.assumptionCalls[key] = { action, text: found.text, ...(action === 'answer' ? { answer: answer.trim() } : {}), by: who.by, seat: who.seat, at: who.at };
    if (!Object.keys(next.assumptionCalls).length) delete next.assumptionCalls;
  });
}

/** Pass `project` so the exception records how far over it allows. */
export function grantException(record, why, who, project) {
  requireSeat(who, ['engineering'], 'Only engineering grants an exception.');
  requireText(why, 'The reason for an exception');
  const over = project ? totals(record, project).over : null;
  return operate(record, who, 'exception', { why, over }, (next) => {
    next.exceptions.push({ by: who.by, at: who.at, why, over, slice: sliceNumber(record) });
  });
}

function addComment(record, { on, kind, text, pin }, who) {
  const id = `c${record.comments.length + 1}`;
  record.comments.push({
    id, on, kind, author: who.by, seat: who.seat, text, at: who.at,
    replies: [], versions: [], backing: { product: null, engineering: null }, backedBy: {}, state: 'open',
    ...(pin ? { pin: { ...pin } } : {}),
  });
  return id;
}

// The pins that are not on a wireframe (`pin.at` names which), and what a comment under each is on: the words of a
// Given, a When or a Then, a card on the scope board, a step of the flow.
const PIN_AT = { given: ['decision'], when: ['decision'], then: ['option'], card: ['scope', 'decision'], step: ['decision', 'option'] };

// The spot a comment points at: how far across and down it landed and what the spot is called. On a drawing, also
// the part (without one, the whole drawing) and the device and state that were drawn. `n` tells apart parts that
// share an id, and the two places a Then is written when no screen draws it.
function keptPin(on, pin) {
  const fraction = (n) => Number.isFinite(n) && n >= 0 && n <= 1;
  const word = (t) => typeof t === 'string' && t.trim() !== '';
  if (pin?.at !== undefined) {
    if (!Object.hasOwn(PIN_AT, pin.at) || !PIN_AT[pin.at].includes(on.kind)) {
      refuse('A pin on words or a card sits on the Given or When of a decision, the Then of an option, a scope card or a step.');
    }
    if (!(fraction(pin.x) && fraction(pin.y) && word(pin.label))) refuse('A pin has a spot: x and y from 0 to 1, and a label.');
    const { x, y, label, at, n } = pin;
    return { x, y, label, at, ...(n === 1 ? { n } : {}) };
  }
  if (!['screen', 'part', 'option'].includes(on.kind)) refuse('A pin sits on a wireframe: of a screen, a part or an option.');
  if (!(fraction(pin?.x) && fraction(pin?.y) && word(pin.label) && word(pin.target) && word(pin.state))) {
    refuse('A pin has a spot on a drawing: x and y from 0 to 1, a label, a target and a state.');
  }
  const { x, y, label, target, state, part, n } = pin;
  return { x, y, label, target, state, ...(word(part) ? { part, n: Number.isInteger(n) && n > 0 ? n : 0 } : {}) };
}

export function comment(record, { on, kind, text, pin }, who) {
  if (!COMMENT_TARGETS.includes(on?.kind) || !on.ref) refuse(`A comment is on one of: ${COMMENT_TARGETS.join(', ')}, with a ref.`);
  if (!COMMENT_KINDS.includes(kind)) refuse(`A comment is one of: ${COMMENT_KINDS.join(', ')}.`);
  requireText(text, 'A comment');
  const args = { on, kind, text, ...(pin === undefined ? {} : { pin: keptPin(on, pin) }) };
  return operate(record, who, 'comment', args, (next) => {
    args.id = addComment(next, { on: { ...on }, kind, text, pin: args.pin }, who);
  });
}

const CLOSED = {
  settled: 'This comment is already settled.',
  withdrawn: 'This comment was withdrawn.',
  moot: 'This comment no longer applies: its step left the path.',
};

/** Why nothing more can happen on a comment, or null while it is open. */
export const closedWhy = (comment) => CLOSED[comment.state] ?? null;

function requireOpen(record, commentId) {
  const why = closedWhy(findComment(record, commentId));
  if (why) refuse(why);
}

export const canWithdraw = (comment, by) => comment.state === 'open' && comment.on.kind !== 'slice'
  && comment.author === by && comment.versions.length === 0;

/** The author takes back a comment nobody has answered with a version. */
export function withdraw(record, commentId, who) {
  requireOpen(record, commentId);
  const { on, author, versions } = findComment(record, commentId);
  if (on.kind === 'slice') refuse('Product and engineering must settle this correction.');
  if (author !== who.by) refuse(`Only ${author} can withdraw this comment.`);
  if (versions.length) refuse('This comment has a version, so it cannot be withdrawn. Settle it.');
  return operate(record, who, 'withdraw', { comment: commentId }, (next) => {
    close(next, findComment(next, commentId), 'withdrawn', who);
    requeue(next);
  });
}

export function reply(record, commentId, text, who) {
  requireOpen(record, commentId);
  requireText(text, 'A reply');
  return operate(record, who, 'reply', { comment: commentId, text }, (next) => {
    findComment(next, commentId).replies.push({ author: who.by, seat: who.seat, text, at: who.at });
  });
}

/** Adds a different way to do one decision. Anyone may propose one, agents included. */
export function addVersion(record, commentId, version, who) {
  requireOpen(record, commentId);
  const target = findComment(record, commentId);
  if (!VERSION_KINDS.includes(version.kind)) refuse(`A version is one of: ${VERSION_KINDS.join(', ')}.`);
  const about = versionTarget(record, target, version.decision);
  if (about.why) refuse(about.why);
  const decision = findDecision(record, about.decision);
  const id = version.id ?? `v${target.versions.length + 1}`;
  if (id === 'keep' || target.versions.some((v) => v.id === id)) refuse(`The version id "${id}" is taken.`);
  if (version.kind === 'new-option') {
    if (!version.option?.id) refuse('A new-option version carries the whole new option.');
    if (decision.options.some((o) => o.id === version.option.id)) refuse(`"${decision.title}" already has an option "${version.option.id}".`);
  }
  if (version.kind === 'other-option') findOption(decision, version.pick);
  if (version.kind === 'cut') {
    if (version.pick) findOption(decision, version.pick);
    else if (version.slice !== 1 && version.slice !== 2) refuse('A cut names the thin option to ship first, or the slice to move to.');
    else if (version.slice === 2) requireCanWait(record, decision.id);
  }
  const stored = { id, name: version.name, kind: version.kind, decision: decision.id, why: version.why, author: who.by };
  for (const key of ['option', 'pick', 'slice']) if (version[key] !== undefined) stored[key] = structuredClone(version[key]);
  return operate(record, who, 'add-version', { comment: commentId, version: stored }, (next) => {
    findComment(next, commentId).versions.push(stored);
  });
}

/**
 * One seat says which outcome it wants: 'keep' or a version id. Agents cannot back. The Owner backs for both product
 * and engineering at once (PL-612): the two-person rule is between two seats, and the Owner holds both.
 */
export function back(record, commentId, outcome, who, project) {
  requireSeat(who, ['product', 'engineering'], 'Backing is an act of a person in product or engineering.');
  requireOpen(record, commentId);
  const target = findComment(record, commentId);
  if (outcome !== 'keep' && !target.versions.some((v) => v.id === outcome)) refuse(`There is no version "${outcome}" to back.`);
  if (who.seat === OWNER) {
    return operate(record, who, 'back', { comment: commentId, outcome }, (next) => {
      const c = findComment(next, commentId);
      const before = { ...c.backing };
      for (const seat of ['product', 'engineering']) {
        c.backing[seat] = outcome;
        c.backedBy[seat] = who.by;
        if (who.identity) (c.backedIdentity ??= {})[seat] = who.identity;
      }
      return before;
    });
  }
  for (const adapter of POLICY_ADAPTERS.values()) {
    if (typeof adapter.checkBacking === 'function') {
      const why = adapter.checkBacking(record, target, outcome, who, project);
      if (why) refuse(why);
    }
  }
  return operate(record, who, 'back', { comment: commentId, outcome }, (next) => {
    const c = findComment(next, commentId);
    const before = c.backing[who.seat];
    c.backing[who.seat] = outcome;
    c.backedBy[who.seat] = who.by;
    if (who.identity) (c.backedIdentity ??= {})[who.seat] = who.identity;
    return before;
  });
}

function applyVersion(record, version, by, at) {
  const id = version.decision;
  if (version.kind === 'new-option') (record.extra.options[id] ??= []).push(structuredClone(version.option));
  if (version.kind === 'cut') {
    if (version.pick) {
      delete record.slice[id];
      const decision = findDecision(record, id);
      const why = thinOption(decision)?.id === version.pick ? whyNotThin(record, decision) : 'Only the thin option can ship first.';
      if (why) refuse(why);
      record.thin[id] = true;
    } else {
      if (version.slice === 2) requireCanWait(record, id);
      delete record.thin[id];
      if (version.slice === 2) record.slice[id] = 2;
      else delete record.slice[id];
    }
    return;
  }
  const decision = findDecision(record, id);
  const option = findOption(decision, version.kind === 'new-option' ? version.option.id : version.pick);
  const why = optionView(record, decision, option).ruledOut;
  if (why) refuse(`"${option.name}" is ruled out: ${why}`);
  delete record.thin[id];
  record.choices[id] = { option: option.id, by, at };
}

/** Closes a comment once both seats back the same outcome, and applies the version if there is one. */
export function settle(record, commentId, who, project) {
  requireSeat(who, ['product', 'engineering'], 'Settling is an act of product or engineering.');
  requireOpen(record, commentId);
  const target = findComment(record, commentId);
  const { backing, backedBy } = target;
  if (!backing.product || backing.product !== backing.engineering) refuse('Product and engineering have not backed the same outcome.');
  // The Owner decides alone: no rule waits for a second person or another role (PL-612).
  for (const adapter of who.seat === OWNER ? [] : POLICY_ADAPTERS.values()) {
    if (typeof adapter.checkSettle === 'function') {
      const why = adapter.checkSettle(record, target, who, project);
      if (why) refuse(why);
    }
  }
  const outcome = backing.product;
  const args = { comment: commentId, outcome, by: backedBy };
  return operate(record, who, 'settle', args, (next) => {
    const c = findComment(next, commentId);
    const before = { choices: record.choices, slice: record.slice, thin: record.thin };
    if (outcome !== 'keep') {
      applyVersion(next, c.versions.find((v) => v.id === outcome), backedBy.product === backedBy.engineering ? backedBy.product : `${backedBy.product} and ${backedBy.engineering}`, who.at);
      prune(next);
    }
    c.state = 'settled';
    c.outcome = outcome;
    if (who.seat === OWNER) c.closed = { by: who.by, at: who.at, seat: OWNER };
    if (c.on.kind === 'order' && next.orders[c.on.ref]?.state === 'question') next.orders[c.on.ref] = { state: 'waiting' };
    if (next.handoff && specVersion(next) !== specVersion(record)) takeBack(next, args);
    else requeue(next);
    return before;
  });
}

// ---------- hand-off and work orders ----------

const isReleased = (record) => Boolean(record.handoff && (record.handoff.accepted || record.handoff.released));

export function pendingBehaviorCorrections(record) {
  if (record.profilePendingCorrection?.status !== 'pending') return [];
  return (record.assumptionResolutions?.items ?? []).filter((item) => item.action === 'correct' && item.changesProductBehavior);
}

export function behaviorCorrectionHold(record) {
  if (pendingBehaviorCorrections(record).length) return 'Waiting for profile correction.';
  if (record.comments.some((c) => c.on.kind === 'slice' && c.state === 'open')) {
    return 'Product must review the correction before work can start.';
  }
  return null;
}

// Works out which orders are held by a question, queued behind another, or ready to start.
// An order someone put on hold stays as it is.
function requeue(record, except) {
  const orders = planOrders(record);
  const stateOf = (id) => record.orders[id]?.state;
  const questioned = (order, seen = new Set()) => order.waits.some((id) => {
    if (seen.has(id)) return false;
    seen.add(id);
    const parent = orders.find((o) => o.id === id);
    return stateOf(id) === 'question' || (parent && questioned(parent, seen));
  });
  // What changed in an order since it was last built stays with it until it is built again.
  const set = (id, entry) => { record.orders[id] = record.orders[id]?.changes ? { ...entry, changes: record.orders[id].changes } : entry; };
  for (const order of orders) {
    const state = stateOf(order.id) ?? 'draft';
    if (order.id === except || state === 'done' || state === 'question' || setHold(record.orders[order.id])) continue;
    if (questioned(order)) set(order.id, { state: 'held' });
    else if (isReleased(record)) set(order.id, { state: order.waits.every((id) => stateOf(id) === 'done') ? 'ready' : 'waiting' });
    else if (state === 'held') set(order.id, { state: record.handoff ? 'waiting' : 'draft' });
  }
}

/**
 * Puts one order back to a state it had before (`entry`, as kept in record.orders), and withdraws the question
 * comment `commentId` if it is still open. For undoing what an outside agent reported (core/updates.js).
 */
export function restoreOrder(record, orderId, entry, who, op, args, commentId = null) {
  if (!planOrders(record).some((o) => o.id === orderId)) refuse(`There is no work order "${orderId}".`);
  return operate(record, who, op, args, (next) => {
    const before = next.orders[orderId]?.state ?? 'draft';
    const open = commentId ? next.comments.find((c) => c.id === commentId && c.state === 'open') : null;
    if (open) close(next, open, 'withdrawn', who);
    next.orders[orderId] = structuredClone(entry);
    requeue(next, orderId);
    return before;
  });
}

/** Pass `project`: the whole ready check, allowance and required states included, must pass. */
export function handOff(record, who, project) {
  requireSeat(who, ['product'], 'Product hands off.');
  if (record.handoff) refuse('This slice is already handed off.');
  const correctionHold = behaviorCorrectionHold(record);
  if (correctionHold) refuse(correctionHold);
  const sliceSettings = settingsForSlice(record, project ?? {});
  const unwritable = templateMissing(sliceSettings); // a slice is handed off as a spec
  if (unwritable) refuse(unwritable);
  const failing = readyCheck(record, project ?? {}).filter((l) => !l.pass);
  if (failing.length) refuse(`The ready check has not passed: ${failing.map((l) => `${l.label} (${l.detail})`).join('. ')}`);
  const version = specVersion(record);
  const nowScenarios = scenarios(record, 1);
  const totalsNow = totals(record, project ?? {});
  const { slice1, slice2, allowance, unit } = totalsNow;
  const effPlaybook = effectivePlaybook(record, project ?? {});
  const released = effPlaybook.acceptance === false;
  const activeTargets = featureTargets(record, project ?? {}, effects);
  const sizingTargets = activeTargets.length ? activeTargets : projectTargets(project ?? {});
  const frozenSizing = totalsNow.sizing ?? estimateSlice({
    scenarios: nowScenarios.length,
    scenarioWeights: nowScenarios.map((s) => optionWeight(s.cost)),
    screens: screensForSlice(record, nowScenarios),
    targets: sizingTargets.length ? sizingTargets : null,
    model: buildModelOf(project ?? {}),
    calibrationSamples: project?.calibrationSamples ?? [],
  });
  const frozenEstimate = {
    method: frozenSizing.method ?? SIZING_METHOD,
    model: frozenSizing.model,
    source: frozenSizing.source,
    tokensSource: frozenSizing.tokensSource,
    layoutSource: frozenSizing.layoutSource,
    sampleCount: frozenSizing.sampleCount,
    counts: { ...frozenSizing.counts },
    minutes: { ...frozenSizing.minutes },
    tokens: { ...frozenSizing.tokens },
    assumptions: [...(frozenSizing.assumptions ?? [])],
    capturedAt: who.at,
  };
  const snapshot = structuredClone({
    v: HANDOFF_SNAPSHOT_VERSION,
    capturedAt: who.at,
    specVersion: version,
    playbook: effPlaybook,
    templateText: sliceSettings.templateText ?? null,
    departures: approvedDepartures(record),
    pricing: {
      unit,
      allowance,
      slice1,
      slice2,
      scale: priceScaleFor(record, project ?? {}),
      optionCosts: Object.fromEntries(nowScenarios.map((s) => [s.id, { option: s.option ?? null, kind: s.kind, cost: s.cost }])),
    },
    sizing: frozenEstimate,
    profile: profileReference(record, project ?? {}),
    kits: kitDigests(record, project ?? {}),
    engineeringRefs: engineeringRefsForSlice(record, 1),
    groundFooting: record.stage.ground?.footing_line ?? null,
  });
  return operate(record, who, 'hand-off', { version, released, size: slice1, spill: scenarios(record, 2).length, unit }, (next) => {
    next.handoff = { by: who.by, at: who.at, version, accepted: null };
    next.handoff.limit = { n: allowance, unit };
    next.handoff.policy = structuredClone({
      allowance: project?.allowance,
      playbook: effPlaybook,
      templateText: sliceSettings.templateText ?? null,
    });
    next.handoff.snapshot = snapshot;
    if (released) next.handoff.released = true;
    startOrders(next);
  });
}

export function accept(record, who) {
  requireSeat(who, ['engineering'], 'A named engineer accepts a slice.');
  const correctionHold = behaviorCorrectionHold(record);
  if (correctionHold) refuse(correctionHold);
  if (!record.handoff) refuse('Nothing is handed off yet.');
  if (record.handoff.accepted) refuse('This slice is already accepted.');
  return operate(record, who, 'accept', { version: record.handoff.version }, (next) => {
    next.handoff.accepted = { by: who.by, at: who.at };
    requeue(next);
  });
}

export function returnForRevision(record, version, why, who) {
  requireSeat(who, ['engineering'], 'A named engineer returns a slice for revision.');
  requireText(why, 'The reason for returning the slice');
  if (!record.handoff || isReleased(record) || record.handoff.version !== version) refuse('The slice is no longer awaiting review at that version.');
  return operate(record, who, 'return-for-revision', { version, why }, (next) => takeBack(next, {}));
}

/** A published correction needs a product decision, even when the slice was already returned. */
export function reviewApprovedCorrection(record, { version, proposalId, text, author }, who) {
  const result = record.handoff
    ? returnForRevision(record, version, 'An approved correction changes product behavior.', who)
    : operate(record, who, 'profile-correction-applied', {}, () => {});
  const comment = addComment(result.record, { on: { kind: 'slice', ref: version ?? '1' }, kind: 'requirement', text }, author);
  Object.assign(result.log.args, { proposalId, comment });
  return result;
}

/** Normalizes a finished work order's recorded measurement: unknown tokens are 'unknown', never 0. */
function normalizeOrderActual(order, measurement, who) {
  if (!measurement || typeof measurement !== 'object') return null;
  const ms = Number.isFinite(measurement.ms) && measurement.ms >= 0 ? Math.round(measurement.ms) : null;
  const minutes = Number.isFinite(measurement.minutes) && measurement.minutes >= 0
    ? Math.round(measurement.minutes * 1000) / 1000
    : ms !== null ? Math.round((ms / 60_000) * 1000) / 1000 : null;
  const rawTokens = typeof measurement.tokens === 'number'
    ? (Number.isFinite(measurement.tokens) && measurement.tokens > 0 ? Math.round(measurement.tokens) : null)
    : measurement.usage ? measuredTokens(measurement.usage) : null;
  const tokens = rawTokens !== null ? rawTokens : 'unknown';
  const kind = measurement.kind === 'layout' || measurement.kind === 'behavior'
    ? measurement.kind
    : classifyOrderKind(order);
  return {
    orderId: order.id,
    at: measurement.at ?? who.at,
    method: measurement.method ?? SIZING_METHOD,
    kind,
    build: measurement.build ?? null,
    model: measurement.model ?? null,
    provider: measurement.provider ?? null,
    ms,
    minutes,
    tokens,
    ...(typeof measurement.cost_usd === 'number' ? { cost_usd: measurement.cost_usd } : {}),
    ...(Number.isInteger(measurement.grouped) && measurement.grouped > 1 ? { grouped: measurement.grouped } : {}),
  };
}

/** A `question` is also a comment on the order's decision, and holds the orders that wait for it. */
export function setOrderState(record, orderId, state, who, question, measurement = null) {
  const order = planOrders(record).find((o) => o.id === orderId);
  if (!order) refuse(`There is no work order "${orderId}".`);
  if (!ORDER_STATES.includes(state)) refuse(`A work order is one of: ${ORDER_STATES.join(', ')}.`);
  if (state === 'ready' || state === 'done') {
    const correctionHold = behaviorCorrectionHold(record);
    if (correctionHold) refuse(correctionHold);
  }
  if (record.orders[orderId]?.state === 'question') refuse('This order has an open question. Settle its comment to release it.');
  if (state === 'question') requireText(question, 'A question');
  const actual = state === 'done' ? normalizeOrderActual(order, measurement, who) : null;
  const args = {
    order: orderId,
    state,
    ...(state === 'question' ? { question } : {}),
    ...(actual ? { actual } : {}),
  };
  return operate(record, who, 'order-state', args, (next) => {
    const before = next.orders[orderId]?.state ?? 'draft';
    const changes = state === 'done' ? null : next.orders[orderId]?.changes;
    next.orders[orderId] = {
      state,
      ...(state === 'question' ? { question } : {}),
      ...(state === 'held' ? { by: who.by } : {}),
      ...(actual ? { actual } : {}),
      ...(changes?.length ? { changes } : {}),
    };
    if (actual) {
      next.sizingRuns ??= [];
      const idx = next.sizingRuns.findIndex((r) => r.orderId === actual.orderId && r.at === actual.at);
      if (idx >= 0) next.sizingRuns[idx] = actual;
      else next.sizingRuns.push(actual);
    }
    if (state === 'question') addComment(next, { on: { kind: 'order', ref: orderId }, kind: 'question', text: question }, who);
    requeue(next, orderId);
    return before;
  });
}

// ---------- verdicts after a build (core/verdicts.js reads them) ----------

const VERDICT_WORDS = ['met', 'missed', 'unknown'];
const EVIDENCE_KINDS = ['test', 'code', 'screen'];
const clip = (text, n) => String(text ?? '').trim().slice(0, n);

/**
 * The verdicts of a review: one per scenario of slice 1, each with the evidence a person can look at.
 * Replaces the verdicts that were there; a person's calls stay beside them (record.verdictCalls).
 */
export function setVerdicts(record, verdicts, who) {
  const known = new Map(scenarios(record, 1).map((s) => [s.id, s]));
  const list = (verdicts.list ?? []).filter((v) => known.has(v.id) && VERDICT_WORDS.includes(v.v)).map((v) => ({
    id: v.id,
    v: v.v,
    why: clip(v.why, 600),
    then: known.get(v.id).then,
    evidence: (v.evidence ?? []).filter((e) => EVIDENCE_KINDS.includes(e?.kind)).slice(0, 8).map((e) => ({
      kind: e.kind,
      where: clip(e.where, 300),
      ...(e.note ? { note: clip(e.note, 300) } : {}),
      ...(e.kind === 'screen' && e.screen ? { screen: e.screen, target: e.target, state: e.state, shot: Boolean(e.shot), ...(e.shot && e.file ? { file: clip(e.file, 200) } : {}) } : {}),
    })),
  }));
  const count = (v) => list.filter((x) => x.v === v).length;
  const args = { at: verdicts.at, met: count('met'), missed: count('missed'), unknown: count('unknown') };
  return operate(record, who, 'verdicts', args, (next) => {
    next.verdicts = {
      at: verdicts.at,
      trigger: verdicts.trigger ?? 'person',
      agent: verdicts.agent ?? 'ran',
      checks: verdicts.checks ?? null,
      list,
      rounds: verdicts.rounds ?? [],
      ...(verdicts.stopped ? { stopped: verdicts.stopped } : {}),
    };
  });
}

/**
 * A person's call on one scenario's verdict: `accept` a miss as it is (with a reason), say it is `met` or
 * `missed` after looking, or `undo` the call.
 */
export function judgeScenario(record, scenarioId, call, why, who) {
  // An agent, Playout's or one outside it, never accepts a miss or gives a verdict in a person's place.
  if (!who?.seat || who.seat === 'agent') refuse('Only a person can accept a miss or say whether a scenario is met.');
  const scenario = scenarios(record, 1).find((s) => s.id === scenarioId);
  if (!scenario) refuse(`There is no scenario "${scenarioId}" in slice ${sliceNumber(record)}.`);
  if (!['accept', 'met', 'missed', 'undo'].includes(call)) refuse('A call is one of: accept, met, missed, undo.');
  if (call === 'accept') requireText(why, 'The reason to accept it');
  if (call !== 'accept' && call !== 'undo' && !record.verdicts) refuse('There is no review to answer yet.');
  const args = { scenario: scenarioId, call, ...(why?.trim() ? { why: clip(why, 600) } : {}) };
  return operate(record, who, 'verdict-call', args, (next) => {
    next.verdictCalls ??= {};
    const before = next.verdictCalls[scenarioId]?.call ?? null;
    if (call === 'undo') delete next.verdictCalls[scenarioId];
    else {
      next.verdictCalls[scenarioId] = {
        call, by: who.by, seat: who.seat, at: who.at,
        ...(why?.trim() ? { why: clip(why, 600) } : {}),
        ...(call === 'accept' ? { then: scenario.then } : { review: next.verdicts.at }),
      };
    }
    return before;
  });
}

/**
 * A person's sign-off on the built slice after walking through its scenarios beside their wireframes. Only when
 * the slice is finished (every scenario met or accepted, the checks pass). It holds for the review it answered
 * (core/verdicts.js, signoffOf).
 */
export function signOffSlice(record, who) {
  if (!who?.seat || who.seat === 'agent') refuse('Only a person can sign off the built slice.');
  const vs = verdictState(record);
  if (!vs.finished) refuse(`The slice cannot be signed off yet: ${vs.label.toLowerCase()}.`);
  if (vs.signoff) refuse('The slice is already signed off.');
  return operate(record, who, 'slice-signoff', { review: record.verdicts.at }, (next) => {
    next.sliceSignoff = { by: who.by, seat: who.seat, at: who.at, review: next.verdicts.at };
  });
}

/**
 * The next round, after a person signed off the built slice: the slice is kept in `pastSlices` with what it built
 * and its estimate against what it took, and what waited in slice 2 becomes the slice (thinned options ship in full).
 * Its hand-off, plan, work orders and verdicts were for the old slice: they move to its entry (`archived`), and the new
 * slice is laid out, planned and handed off again. Agents read what was built before (server/prompt.js, groundFacts).
 */
export function startNextRound(record, who) {
  if (!who?.seat || who.seat === 'agent') refuse('Only a person can start the next round.');
  const signoff = signoffOf(record);
  if (!signoff) refuse('Sign off the built slice before starting the next round.');
  if (!scenarios(record, 2).length) refuse(`Nothing waits in slice ${sliceNumber(record) + 1}.`);
  const n = sliceNumber(record);
  const outcome = sliceOutcome(record);
  const built = scenarios(record, 1).map((s) => ({ id: s.id, title: s.title, option: s.option ?? null }));
  return operate(record, who, 'next-round', { slice: n + 1 }, (next) => {
    next.pastSlices = [...(next.pastSlices ?? []), {
      n, version: record.handoff?.version ?? null, signoff: structuredClone(signoff), built,
      estimate: outcome?.estimate ?? null, actual: outcome?.actual ?? null,
      started: { by: who.by, seat: who.seat, at: who.at },
      // What belonged to that slice, kept as it was: the new slice starts without it.
      archived: structuredClone({
        handoff: record.handoff, plan: record.stage.plan ?? null, orders: record.orders,
        verdicts: record.verdicts ?? null, verdictCalls: record.verdictCalls ?? {},
      }),
    }];
    next.slice = {};
    next.thin = {};
    next.handoff = null;
    next.orders = {};
    delete next.stage.plan;
    delete next.verdicts;
    delete next.verdictCalls;
    delete next.sliceSignoff;
    // Drawn for the old slice: the screens are laid out again for what it adds.
    if (next.stage.layout) next.layoutFor = EARLIER_SLICE;
  });
}

/** What the earlier slices built, one line a scenario: "Slice 1: <title>" (the code summary agents read). */
export const builtBefore = (record) => (record.pastSlices ?? []).flatMap((p) => p.built.map((b) => `Slice ${p.n}: ${b.title}`));

/**
 * The date to ask whether the completed slice worked: the signed-off slice, else the last one before this round.
 * `date` is YYYY-MM-DD, or empty to clear it.
 */
export function setFollowUp(record, date, who) {
  if (!who?.seat || who.seat === 'agent') refuse('Only a person sets the follow-up date.');
  const value = String(date ?? '').trim();
  if (value && !(/^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(Date.parse(`${value}T00:00:00Z`) || 0).toISOString().startsWith(value))) refuse('Choose a follow-up date.');
  const current = Boolean(signoffOf(record));
  if (!current && !record.pastSlices?.length) refuse('Only a signed-off slice has a follow-up date.');
  return operate(record, who, 'follow-up', { date: value }, (next) => {
    const sign = current ? next.sliceSignoff : next.pastSlices.at(-1).signoff;
    const before = sign.followUp ?? null;
    if (value) sign.followUp = { date: value, by: who.by, at: who.at };
    else delete sign.followUp;
    return before;
  });
}
