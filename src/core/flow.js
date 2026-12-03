// The flow map: every decision a feature can take, as steps with their branches, worked out from the record.
// Nothing here is stored, and nothing is decided here: paths, effects and costs all come from record.js.

import { allDecisions, allFacts, effects, given, optionView, path, sliceOf } from './record.js';

export const FLOW_WAITS = 'The flow map opens with the first screen decision';

/** Why there is no map yet, or null. It starts with the first decision, which opens once the facts are confirmed. */
export function flowWhyNot(record) {
  if (!record?.stage.decisions || !record.stage.facts) return FLOW_WAITS;
  if (!allFacts(record).every((f) => record.facts[f.id]?.state === 'confirmed') || !path(record).length) return FLOW_WAITS;
  return null;
}

const effectsOf = (x) => x.effects ?? [];

// What can add a decision: [{ ref, is }], the same shape as a need.
function addersOf(record, decisionId) {
  const adds = (x) => effectsOf(x).some((e) => e.t === 'adds' && e.d === decisionId);
  return [
    ...allFacts(record).flatMap((f) => f.answers.filter(adds).map((a) => ({ ref: f.id, is: a.id }))),
    ...allDecisions(record).flatMap((d) => d.options.filter(adds).map((o) => ({ ref: d.id, is: o.id }))),
  ];
}

// The picks that bring a decision onto the path, where picks can: the facts stay as they were answered.
function picksFor(record, decisionId, seen = new Set()) {
  if (seen.has(decisionId)) return {};
  seen.add(decisionId);
  const decisions = allDecisions(record);
  const d = decisions.find((x) => x.id === decisionId);
  const from = [...(d?.needs ?? []), ...addersOf(record, decisionId).slice(0, 1)].filter((n) => decisions.some((x) => x.id === n.ref));
  return Object.assign({}, ...from.map((n) => ({ ...picksFor(record, n.ref, seen), [n.ref]: n.is })));
}

/** Why a step that is not on the path is not, or when it would be: one sentence. */
export function stepCondition(record, decisionId) {
  const decisions = allDecisions(record);
  const facts = allFacts(record);
  const said = ({ ref, is }) => {
    const fact = facts.find((f) => f.id === ref);
    if (fact) return `the answer to “${fact.q}” is “${fact.answers.find((a) => a.id === is)?.label ?? is}”`;
    const d = decisions.find((x) => x.id === ref);
    return `“${d?.options.find((o) => o.id === is)?.name ?? is}” is chosen in “${d?.title ?? ref}”`;
  };
  const drop = effects(record).find((e) => e.t === 'drops' && e.d === decisionId);
  if (drop) return `Left out because ${said({ ref: drop.source.id, is: drop.source.kind === 'fact' ? drop.source.answer : drop.source.option })}`;
  const adders = addersOf(record, decisionId);
  if (adders.length) return `Only when ${adders.map(said).join(', or ')}`;
  const needs = decisions.find((d) => d.id === decisionId)?.needs ?? [];
  if (needs.length) return `Only when ${needs.map(said).join(' and ')}`;
  return 'An earlier answer took this step off the path';
}

/** Whether a step on the path can be opened: it is decided, or every step before it is. */
export function canVisit(record, decisionId) {
  const list = path(record);
  const i = list.findIndex((d) => d.id === decisionId);
  if (i < 0) return false;
  return Boolean(record.choices[decisionId]) || list.slice(0, i).every((d) => record.choices[d.id]);
}

// Columns left to right in the order of the decisions. Steps that are alternatives of one another share a column.
function columnsOf(record, decisions) {
  const columns = [];
  for (const d of decisions) {
    const refs = new Set([...(d.needs ?? []), ...addersOf(record, d.id)].map((n) => n.ref));
    const last = columns.at(-1);
    const alternative = refs.size && last && [...refs].some((r) => last.refs.has(r)) && !last.ids.some((id) => refs.has(id));
    if (alternative) {
      last.ids.push(d.id);
      refs.forEach((r) => last.refs.add(r));
    } else columns.push({ ids: [d.id], refs });
  }
  return columns.map((c) => c.ids);
}

// The effects one option has on another step, as labeled arrows: one per pair of steps.
function linksOf(record, decisions, wires, on) {
  const byId = new Map(decisions.map((d) => [d.id, d]));
  const found = new Map();
  const add = (from, to, text, live) => {
    const key = `${from}>${to}`;
    const link = found.get(key) ?? { from, to, list: [] };
    if (!link.list.some((x) => x.text === text)) link.list.push({ text, live });
    found.set(key, link);
  };
  for (const d of decisions) {
    for (const o of d.options) {
      const live = on.has(d.id) && record.choices[d.id]?.option === o.id;
      for (const e of effectsOf(o)) {
        const target = e.d !== d.id && byId.get(e.d);
        if (!target) continue;
        if (e.t === 'rules_out') add(d.id, e.d, `${o.name} rules out ${target.options.find((x) => x.id === e.o)?.name ?? e.o}`, live);
        else if (e.t === 'cost') add(d.id, e.d, `${o.name} ${e.add < 0 ? 'trims' : 'adds to'} “${target.title}”`, live);
        else if (e.t === 'drops') add(d.id, e.d, `${o.name} drops “${target.title}”`, live);
        // a step the option's own wire already leads to needs no second arrow
        else if (e.t === 'adds' && !wires.some((w) => w.from === d.id && w.option === o.id && w.to === e.d)) add(d.id, e.d, `${o.name} adds “${target.title}”`, live);
      }
    }
  }
  // a step no wire reaches, because other steps sit between it and what opens it
  for (const d of decisions) {
    if (wires.some((w) => w.to === d.id)) continue;
    for (const n of d.needs ?? []) {
      const source = byId.get(n.ref);
      const o = source?.options.find((x) => x.id === n.is);
      if (o) add(n.ref, d.id, `${o.name} opens “${d.title}”`, on.has(n.ref) && record.choices[n.ref]?.option === o.id);
    }
  }
  return [...found.values()].map(({ from, to, list }) => {
    const first = list.find((x) => x.live) ?? list[0];
    return { from, to, live: list.some((x) => x.live), text: first.text, more: list.length - 1, all: list.map((x) => x.text) };
  });
}

/**
 * The map: { steps, wires, links, columns, done, decided, onPath }.
 * A wire leaves an option for the step that would come next if it were picked ('end' for none): 'taken' for the
 * path so far, 'possible' for a branch that could still be taken, 'off' for one that cannot.
 */
export function flowMap(record) {
  const decisions = allDecisions(record);
  const list = path(record);
  const on = new Set(list.map((d) => d.id));
  const index = new Map(decisions.map((d, i) => [d.id, i]));
  const chosen = (id) => (on.has(id) ? record.choices[id]?.option ?? null : null);

  const steps = decisions.map((d) => ({
    id: d.id, kind: d.kind, title: d.title, when: d.when, given: given(record, d),
    on: on.has(d.id),
    chosen: chosen(d.id),
    later: Boolean(chosen(d.id)) && sliceOf(record, d.id) === 2,
    condition: on.has(d.id) ? null : stepCondition(record, d.id),
    options: d.options.map((o) => ({ id: o.id, name: o.name, ruledOut: optionView(record, d, o).ruledOut })),
  }));

  const wires = steps.flatMap((step) => {
    const bring = step.on ? {} : Object.fromEntries(Object.entries(picksFor(record, step.id)).map(([id, option]) => [id, { option }]));
    return step.options.map((o) => {
      const world = { ...record, choices: { ...record.choices, ...bring, [step.id]: { option: o.id } } };
      const next = path(world).find((x) => index.get(x.id) > index.get(step.id));
      const kind = !step.on || o.ruledOut ? 'off' : step.chosen === o.id ? 'taken' : 'possible';
      return { from: step.id, option: o.id, to: next?.id ?? 'end', kind };
    });
  });

  const decided = list.filter((d) => record.choices[d.id]).length;
  return { steps, wires, links: linksOf(record, decisions, wires, on), columns: columnsOf(record, decisions), done: list.length > 0 && decided === list.length, decided, onPath: list.length };
}
