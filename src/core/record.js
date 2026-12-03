// The feature record and every operation on it (docs/ARCHITECTURE.md, sections 2 and 3).
// Operations return { record, log }: a new record and the line to append to log.jsonl.
// Nothing here mutates its input or reads a clock: dates arrive as `who.at`.

import { DV } from '../../kits/devices/devices.js';
import { PLATFORMS, TEXT_FIXES, WIDTHS, componentChoicesFor, platformOf, siblingLists } from './layout-studio.js';
import { featureTargetStates, requestTargetOp, setTargetsOp } from './targets.js';

/** @typedef {{ by: string, seat: 'product'|'engineering'|'lead'|'agent', at: string }} Who */

/** An operation the rules do not allow. The message says why and what to do instead. */
export class Refused extends Error {}

const refuse = (message) => {
  throw new Refused(message);
};

const COMMENT_KINDS = ['question', 'scope', 'style', 'requirement'];
const COMMENT_TARGETS = ['part', 'decision', 'option', 'fact', 'scope', 'order', 'screen'];
const VERSION_KINDS = ['new-option', 'other-option', 'cut'];
const ORDER_STATES = ['draft', 'waiting', 'ready', 'held', 'question', 'done'];
const STORED_STAGES = ['ground', 'research', 'facts', 'decisions', 'layout', 'plan'];
const NO_REPOSITORY = 'No repository was read. Nothing is known yet about how this will be built.';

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
export const planOrders = (record) => record.stage.plan?.orders ?? [];

/** Decisions from the decisions stage, plus what settled versions added later. */
export function allDecisions(record) {
  const base = record.stage.decisions?.decisions ?? [];
  return [...base, ...record.extra.decisions].map((d) => {
    const added = record.extra.options[d.id];
    return added?.length ? { ...d, options: [...d.options, ...added] } : d;
  });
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

// A fact counts once a person confirmed it, or an agent assumed it. One waiting on engineering does not.
const isAnswered = (entry) => Boolean(entry) && entry.state !== 'asked';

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

const chosenPicks = (record) => Object.fromEntries(Object.entries(record.choices).map(([id, c]) => [id, c.option]));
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

/** The size of each slice. `slice1` includes `settled`, the cost of the scenarios by convention. */
export function totals(record, project) {
  const size = (list) => sum(list.map((s) => s.cost.n));
  const now = scenarios(record, 1);
  const slice1 = size(now);
  const limit = record.handoff?.limit;
  const allowance = limit ? limit.n : project.allowance?.n ?? null;
  return {
    slice1,
    slice2: size(scenarios(record, 2)),
    allowance,
    unit: limit?.unit ?? project.unit ?? 'days',
    over: allowance === null ? 0 : Math.max(0, round(slice1 - allowance)),
    settled: size(now.filter((s) => s.kind === 'settled')),
  };
}

/** The policy a handed-off slice was checked and written with. */
export function settingsForSlice(record, settings) {
  const { limit, policy } = record.handoff ?? {};
  if (!limit && !policy) return settings;
  return {
    ...settings,
    ...(policy ? { ...policy, templateText: policy.templateText ?? undefined } : {}),
    ...(limit ? { unit: limit.unit, allowance: { ...(policy ? policy.allowance : settings.allowance), n: limit.n } } : {}),
  };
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
export const targetStates = (record, project) => featureTargetStates(record, project, effects);

function usedNodes(record) {
  if (record.stage.layout) return new Set(record.stage.layout.parts.map((p) => p.node));
  const wires = scenarios(record, 1).filter((s) => s.option)
    .map((s) => findOption(findDecision(record, s.id), s.option).wire).filter(Boolean);
  return new Set(wires.flatMap((wire) => [...wireNodes(wire), ...wireParts(wire).map((p) => ({ t: p.node }))]).map((n) => n.t));
}

const ASSUMED_NOTE = /^(assumed|open question)\b/i;

/** The notes in which a stage says what it assumed where the brief was silent, or asks: a person should see them. */
export const assumedNotes = (record, stages = ['decisions', 'layout', 'plan']) =>
  stages.flatMap((stage) => (record.stage[stage]?.notes ?? []).filter((note) => ASSUMED_NOTE.test(note)));

/** Every `assumed` footing slice 1 relies on: [{ kind, id, text }]. */
export function assumptions(record) {
  const { ground, research, decisions, layout } = record.stage;
  const found = [];
  const add = (kind, id, text) => found.push({ kind, id, text });
  const assumed = (list) => (list ?? []).filter((x) => x.footing === 'assumed');

  assumedNotes(record).forEach((text, i) => add('note', `note-${i + 1}`, text));

  for (const fact of allFacts(record)) {
    const entry = record.facts[fact.id];
    if (entry?.state !== 'assumed') continue;
    add('fact', fact.id, `${fact.q} ${fact.answers.find((a) => a.id === entry.answer).label}`);
  }
  for (const line of assumed(ground?.stack)) add('stack', line.k, `${line.k}: ${line.v}`);
  if (ground?.navigation.footing === 'assumed') add('navigation', 'navigation', `Navigation: ${ground.navigation.pattern}`);

  const components = new Map();
  for (const part of assumed(layout?.parts)) components.set(part.built_with, [...(components.get(part.built_with) ?? []), part.name]);
  // Before the screens are drawn the kit's own entries stand in. Afterwards each part names its component.
  const nodes = layout ? new Set() : usedNodes(record);
  for (const entry of assumed(ground?.catalog)) {
    if (nodes.has(entry.node) && !components.has(entry.built_with)) components.set(entry.built_with, [entry.name]);
  }
  for (const [builtWith, names] of components) add('component', builtWith, `${builtWith} for: ${names.join(', ')}`);

  for (const line of assumed(ground?.conventions)) add('convention', line.id, line.text);
  for (const screen of assumed(ground?.existing_screens)) add('screen', screen.name, `${screen.name}: ${screen.layout}`);
  for (const [k, line] of Object.entries(ground?.supports ?? {})) if (line?.footing === 'assumed') add('support', k, `${k.replaceAll('_', ' ')}: ${line.v}`);
  for (const [k, line] of Object.entries(ground?.fixed ?? {})) if (line?.footing === 'assumed') add('fixed', k, `${k.replaceAll('_', ' ')}: ${line.v}`);
  for (const line of assumed([...(research?.settled ?? []), ...(decisions?.settled ?? [])])) add('settled', line.id, line.text);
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

/** Why a decision can only change through a version both seats back, or null. */
export function locked(record, decisionId) {
  if (record.handoff) return 'the slice is handed off';
  const about = record.comments.filter((c) => commentDecisions(record, c).includes(decisionId));
  if (about.some((c) => c.state === 'open')) return 'it has an open comment';
  if (about.some((c) => c.state === 'settled')) return 'product and engineering settled it';
  return null;
}

// ---------- ready check ----------

const quoted = (titles) => titles.map((t) => `"${t}"`).join(', ');

/** The exception that lets slice 1 be this far over the allowance, if there is one. */
export const exceptionFor = (record, over) => record.exceptions.find((x) => x.over === null || x.over >= over);

/** The ready check for slice 1, line by line: [{ id, label, pass, detail }]. */
export function readyCheck(record, project) {
  project = settingsForSlice(record, project);
  const line = (id, label, problems, fine) => ({ id, label, pass: problems.length === 0, detail: problems.join('; ') || fine });
  const decided = scenarios(record, 1);
  const size = totals(record, project);
  const playbook = project.playbook ?? {};

  const facts = allFacts(record);
  const unconfirmed = facts.filter((f) => record.facts[f.id]?.state !== 'confirmed')
    .map((f) => `${f.q} (${record.facts[f.id]?.state ?? 'not answered'})`);
  if (!record.stage.facts && playbook.facts?.length) unconfirmed.push('The facts have not been researched yet');

  const byConvention = decided.filter((s) => s.kind === 'settled').length;
  const open = slicePath(record, 1).filter((d) => !record.choices[d.id]).map((d) => `"${d.title}" is not decided`);
  if (!record.stage.decisions) open.push('There are no decisions yet');
  for (const o of planOrders(record)) {
    if (record.orders[o.id]?.state === 'question') open.push(`A question is open on "${o.title}"`);
  }

  const excepted = exceptionFor(record, size.over);
  const amount = size.allowance === null ? `${size.slice1} ${size.unit}. No allowance is set` : `${size.slice1} of ${size.allowance} ${size.unit}`;
  const tooBig = size.over && !excepted ? [`${amount}: ${size.over} over`] : [];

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

  const footing = record.stage.ground ? [] : ['Nothing says how the project is known: run the ground stage'];
  const toConfirm = assumptions(record).length;

  const comments = record.comments.filter((c) => c.state === 'open'
    && (c.on.kind === 'fact' || commentSubjects(record, c).some((id) => decided.some((s) => s.id === id))))
    .map((c) => `${c.author} on ${aboutWords(record, c)}: ${c.text}`);

  return [
    line('facts', 'Facts confirmed', unconfirmed, `${facts.length} of ${facts.length} confirmed`),
    line('open', 'Nothing left open', open, `${decided.length - byConvention} decided${byConvention ? `, ${byConvention} by convention` : ''}`),
    line('allowance', 'Fits the allowance', tooBig, size.over && excepted ? `${amount}. Exception by ${excepted.by}: ${excepted.why}` : amount),
    line('signoff', 'Sign-offs given', unsigned, flagged.length ? `${flagged.length} given` : 'Nothing in this slice needs one'),
    line('states', 'Required states filled', blank, required.length ? `${required.join(', ')} covered` : 'No states are required'),
    line('then', 'Every Then present', silent, `${decided.length} of ${decided.length}`),
    layoutLine(record, project, decided, line),
    line('footing', 'Footing stated', footing, footingLine(record)),
    line('assumptions', 'Assumptions listed', [], toConfirm ? `${toConfirm} for engineering to confirm` : 'Nothing is assumed'),
    line('comments', 'No open comment on slice 1', comments, 'None'),
  ];
}

function layoutLine(record, project, decided, line) {
  const label = 'Layouts cover every scenario and every state';
  const skipped = project.playbook?.steps && !project.playbook.steps.includes('layout');
  if (skipped || !decided.some((s) => s.kind !== 'system')) return line('layout', label, [], skipped ? 'This team skips layout' : 'No screen in this slice');
  const layout = record.stage.layout;
  if (!layout) return line('layout', label, ['There is no layout yet'], '');
  // A layout stored before this was recorded counts as current.
  const stale = record.layoutFor && record.layoutFor !== layoutVersion(record)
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
  const measured = issues ? [`${issues} open layout ${issues === 1 ? 'issue' : 'issues'}`] : [];
  if (report?.configuration && report.configuration !== layoutConfiguration(record, project)) measured.push('Measure the layout with the current project settings');
  if (report?.error) measured.push('The browser layout check did not finish');
  return line('layout', label, [...stale, ...gaps, ...measured], `${layout.screens.length} screens in ${states.length} states`);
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

// djb2: short, stable, and the same in the server and the browser.
function hash(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = (Math.imul(h, 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(16).padStart(8, '0');
}

/** A short fingerprint of what a layout is drawn for: the scenarios of slice 1 and the option chosen in each. */
const layoutVersion = (record) =>
  hash(JSON.stringify(scenarios(record, 1).map((s) => `${s.id}/${s.option ?? ''}`).sort()));

/** A short fingerprint of what slice 1 decided. */
export const specVersion = (record) => {
  const studio = record.stage.layout?.studio;
  const values = scenarios(record, 1).map((s) => [s.id, s.option ?? null, s.given, s.when, s.then, s.states]);
  if (record.targets?.length) values.push(['targets', record.targets]);
  if (studio?.edits?.length || Object.keys(studio?.components ?? {}).length) values.push([studio.edits ?? [], studio.components ?? {}]);
  return hash(JSON.stringify(values));
};

// ---------- operations ----------

const entry = (who, op, args, before) => ({ at: who.at, by: who.by, seat: who.seat, op, args, ...(before === undefined ? {} : { before }) });

// A comment that ends without being settled: withdrawn by its author, or its step left the path.
function close(record, comment, state, who) {
  comment.state = state;
  comment.closed = { by: who.by, at: who.at };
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
  const closed = retire(record, next, who);
  if (closed.length) args.closed = closed;
  next.updated = who.at;
  return { record: next, log: entry(who, op, args, before) };
}

const requireSeat = (who, seats, message) => {
  if (!seats.includes(who.seat)) refuse(message);
};
const requireText = (text, what) => {
  if (!text?.trim()) refuse(`${what} cannot be empty.`);
};

/** `at` is optional here only because there is no `who` yet. */
export function newRecord({ id, title, brief, size = 'feature', at = '', by = '', seat = 'product' }) {
  const record = {
    v: 1, id, title, created: at, updated: at,
    brief: { text: brief, size },
    stage: {}, facts: {}, choices: {}, slice: {}, thin: {}, prices: {},
    signoffs: [], exceptions: [], extra: { decisions: [], options: {} },
    comments: [], handoff: null, orders: {}, runs: [],
  };
  return { record, log: entry({ at, by, seat }, 'new', { id, title, size }) };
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
function pruneUnlocked(next, previous) {
  const undone = prune(next);
  for (const id of undone) {
    const why = locked(previous, id);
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
    sweep(next);
    if (stageName === 'layout') next.layoutFor = layoutVersion(from);
    if (stageName === 'plan') next.orders = {}; // other work orders, even under the same ids
    // A new plan for the same spec leaves the hand-off and the acceptance as they are.
    if (next.handoff && specVersion(next) !== specVersion(record)) takeBack(next, args);
    else if (stageName === 'plan') startOrders(next);
  });
}

function setFact(record, who, op, factId, answerId, state) {
  if (record.handoff) refuse('Facts are locked once the slice is handed off.');
  const answer = findFact(record, factId).answers.find((a) => a.id === answerId) ?? refuse(`Fact "${factId}" has no answer "${answerId}".`);
  const args = { fact: factId, answer: answerId, undone: [] };
  return operate(record, who, op, args, (next) => {
    const before = next.facts[factId];
    next.facts[factId] = { answer: answer.id, by: who.by, at: who.at, state };
    args.undone = pruneUnlocked(next, record);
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

export const setTargets = (record, targetIds, who, project) => setTargetsOp(record, targetIds, who, project, { effectsFn: effects, refuse });
export const requestTarget = (record, targetId, who, project) => requestTargetOp(record, targetId, who, project, { refuse });

const DIRECT = ['product', 'agent'];
const PROPOSE = 'Only product changes a decision directly. Propose it as a version.';

function requireUnlocked(record, decisionId) {
  const why = locked(record, decisionId);
  if (why) refuse(`"${findDecision(record, decisionId).title}" cannot change directly: ${why}. Propose it as a version.`);
}

export function choose(record, decisionId, optionId, who) {
  requireSeat(who, DIRECT, PROPOSE);
  const waiting = allFacts(record).filter((f) => !isAnswered(record.facts[f.id]));
  if (waiting.length) refuse(`Confirm the facts before choosing. Waiting: ${quoted(waiting.map((f) => f.q))}.`);
  const decision = findDecision(record, decisionId);
  const option = findOption(decision, optionId);
  if (![...path(record), ...slicePath(record, 1)].some((d) => d.id === decisionId)) refuse(`"${decision.title}" is not on the path of these choices.`);
  requireUnlocked(record, decisionId);
  const why = optionView(record, decision, option).ruledOut;
  if (why) refuse(`"${option.name}" is ruled out: ${why}`);
  const args = { decision: decisionId, option: optionId, undone: [] };
  return operate(record, who, 'choose', args, (next) => {
    const before = next.choices[decisionId];
    if (before?.option !== optionId) delete next.thin[decisionId];
    next.choices[decisionId] = { option: optionId, by: who.by, at: who.at };
    args.undone = pruneUnlocked(next, record);
    return before;
  });
}

/** Why this decision cannot move to slice 2, or null: it, or one that would follow it, is marked `must`. */
export function mustStay(record, decisionId) {
  const must = [decisionId, ...dependentsOf(record, decisionId)].map((id) => findDecision(record, id)).find((d) => d.must);
  return must ? `“${must.title}” must be decided in slice 1. It cannot leave it.` : null;
}

const requireCanWait = (record, decisionId) => {
  const why = mustStay(record, decisionId);
  if (why) refuse(why);
};

/** Moves a decision between slices. Decisions that depend on it follow (see sliceOf). */
export function setSlice(record, decisionId, slice, who) {
  requireSeat(who, DIRECT, PROPOSE);
  if (slice !== 1 && slice !== 2) refuse('A decision ships in slice 1 or slice 2.');
  findDecision(record, decisionId);
  if (slice === 2) requireCanWait(record, decisionId);
  const dependents = dependentsOf(record, decisionId);
  [decisionId, ...dependents].forEach((id) => requireUnlocked(record, id));
  if (slice === 1) {
    const held = parentsOf(record, decisionId).find((p) => sliceOf(record, p) === 2);
    if (held) refuse(`It depends on "${findDecision(record, held).title}", which is in slice 2. Move that one first.`);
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
  requireUnlocked(record, decisionId);
  if (thin) {
    if (sliceOf(record, decisionId) === 2) refuse(`"${decision.title}" is already in slice 2.`);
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
  const args = line ? { scenario: id, n, why } : { decision: id, option: optionId, n, why };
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

/** Pass `project` so the exception records how far over it allows. */
export function grantException(record, why, who, project) {
  requireSeat(who, ['engineering'], 'Only engineering grants an exception.');
  requireText(why, 'The reason for an exception');
  const over = project ? totals(record, project).over : null;
  return operate(record, who, 'exception', { why, over }, (next) => {
    next.exceptions.push({ by: who.by, at: who.at, why, over });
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

export const canWithdraw = (comment, by) => comment.state === 'open' && comment.author === by && comment.versions.length === 0;

/** The author takes back a comment nobody has answered with a version. */
export function withdraw(record, commentId, who) {
  requireOpen(record, commentId);
  const { author, versions } = findComment(record, commentId);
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

/** One seat says which outcome it wants: 'keep' or a version id. Agents cannot back. */
export function back(record, commentId, outcome, who) {
  requireSeat(who, ['product', 'engineering'], 'Backing is an act of a person in product or engineering.');
  requireOpen(record, commentId);
  const target = findComment(record, commentId);
  if (outcome !== 'keep' && !target.versions.some((v) => v.id === outcome)) refuse(`There is no version "${outcome}" to back.`);
  return operate(record, who, 'back', { comment: commentId, outcome }, (next) => {
    const c = findComment(next, commentId);
    const before = c.backing[who.seat];
    c.backing[who.seat] = outcome;
    c.backedBy[who.seat] = who.by;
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
export function settle(record, commentId, who) {
  requireSeat(who, ['product', 'engineering'], 'Settling is an act of product or engineering.');
  requireOpen(record, commentId);
  const { backing, backedBy } = findComment(record, commentId);
  if (!backing.product || backing.product !== backing.engineering) refuse('Product and engineering have not backed the same outcome.');
  const outcome = backing.product;
  const args = { comment: commentId, outcome, by: backedBy };
  return operate(record, who, 'settle', args, (next) => {
    const c = findComment(next, commentId);
    const before = { choices: record.choices, slice: record.slice, thin: record.thin };
    if (outcome !== 'keep') {
      applyVersion(next, c.versions.find((v) => v.id === outcome), `${backedBy.product} and ${backedBy.engineering}`, who.at);
      prune(next);
    }
    c.state = 'settled';
    c.outcome = outcome;
    if (c.on.kind === 'order' && next.orders[c.on.ref]?.state === 'question') next.orders[c.on.ref] = { state: 'waiting' };
    if (next.handoff && specVersion(next) !== specVersion(record)) takeBack(next, args);
    else requeue(next);
    return before;
  });
}

// ---------- hand-off and work orders ----------

const isReleased = (record) => Boolean(record.handoff && (record.handoff.accepted || record.handoff.released));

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
  for (const order of orders) {
    const state = stateOf(order.id) ?? 'draft';
    if (order.id === except || state === 'done' || state === 'question' || setHold(record.orders[order.id])) continue;
    if (questioned(order)) record.orders[order.id] = { state: 'held' };
    else if (isReleased(record)) record.orders[order.id] = { state: order.waits.every((id) => stateOf(id) === 'done') ? 'ready' : 'waiting' };
    else if (state === 'held') record.orders[order.id] = { state: record.handoff ? 'waiting' : 'draft' };
  }
}

/** Pass `project`: the whole ready check, allowance and required states included, must pass. */
export function handOff(record, who, project) {
  requireSeat(who, ['product'], 'Product hands off.');
  if (record.handoff) refuse('This slice is already handed off.');
  const unwritable = templateMissing(project ?? {}); // a slice is handed off as a spec
  if (unwritable) refuse(unwritable);
  const failing = readyCheck(record, project ?? {}).filter((l) => !l.pass);
  if (failing.length) refuse(`The ready check has not passed: ${failing.map((l) => `${l.label} (${l.detail})`).join('. ')}`);
  const version = specVersion(record);
  const { slice1, allowance, unit } = totals(record, project ?? {});
  const released = project?.playbook?.acceptance === false;
  return operate(record, who, 'hand-off', { version, released, size: slice1, spill: scenarios(record, 2).length, unit }, (next) => {
    next.handoff = { by: who.by, at: who.at, version, accepted: null };
    next.handoff.limit = { n: allowance, unit };
    next.handoff.policy = structuredClone({
      allowance: project?.allowance,
      playbook: project?.playbook ?? {},
      templateText: project?.templateText ?? null,
    });
    if (released) next.handoff.released = true;
    startOrders(next);
  });
}

export function accept(record, who) {
  requireSeat(who, ['engineering'], 'A named engineer accepts a slice.');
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

/** A `question` is also a comment on the order's decision, and holds the orders that wait for it. */
export function setOrderState(record, orderId, state, who, question) {
  if (!planOrders(record).some((o) => o.id === orderId)) refuse(`There is no work order "${orderId}".`);
  if (!ORDER_STATES.includes(state)) refuse(`A work order is one of: ${ORDER_STATES.join(', ')}.`);
  if (record.orders[orderId]?.state === 'question') refuse('This order has an open question. Settle its comment to release it.');
  if (state === 'question') requireText(question, 'A question');
  const args = { order: orderId, state, ...(state === 'question' ? { question } : {}) };
  return operate(record, who, 'order-state', args, (next) => {
    const before = next.orders[orderId]?.state ?? 'draft';
    next.orders[orderId] = { state, ...(state === 'question' ? { question } : {}), ...(state === 'held' ? { by: who.by } : {}) };
    if (state === 'question') addComment(next, { on: { kind: 'order', ref: orderId }, kind: 'question', text: question }, who);
    requeue(next, orderId);
    return before;
  });
}
