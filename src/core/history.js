// Two things product does beside deciding: go back to how the choices and cuts stood at a point of the log, and
// ask engineering for what only engineering gives (a sign-off, an exception to the slice limit). Each returns
// { record, log } like the operations of record.js, and refuses with the same Refused.

import { holds } from './seats.js';
import {
  OWN, Refused, allDecisions, ownId, exceptionFor, locked, sliceExceptions, sliceNumber, optionView, path, settingsForSlice, sliceOf, specVersion,
  standsOn, thinOption, totals,
} from './record.js';

const refuse = (message) => { throw new Refused(message); };
const entry = (who, op, args, before) => ({ at: who.at, by: who.by, seat: who.seat, op, args, ...(before === undefined ? {} : { before }) });
const requireProduct = (who, message) => { if (!holds(who.seat, ['product'])) refuse(message); };

// ---------- the log ----------

// What one line of the log did to the choices and cuts, done to `at`.
function step(record, at, line) {
  const { op, args = {} } = line;
  const drop = (id) => { delete at.choices[id]; delete at.thin[id]; };
  if (op === 'choose') {
    const before = at.choices[args.decision];
    const option = ownId(record, args.decision, args.option);
    if (before?.option !== option) delete at.thin[args.decision];
    const note = args.note ?? (before?.option === option ? before.note : undefined);
    at.choices[args.decision] = { option, by: line.by, at: line.at, ...(note ? { note } : {}) };
    (args.undone ?? []).forEach(drop);
  } else if (op === 'write-own') {
    const choice = at.choices[args.decision];
    if (choice?.option !== OWN) delete at.thin[args.decision];
    const kept = at.own[args.decision]?.estimate;
    at.own[args.decision] = { text: args.text, by: line.by, seat: line.seat, at: line.at, ...(kept?.for === args.text ? { estimate: kept } : {}) };
    at.choices[args.decision] = { option: OWN, by: line.by, at: line.at };
    (args.undone ?? []).forEach(drop);
  } else if (op === 'clear-own') {
    delete at.own[args.decision];
    if (at.choices[args.decision]?.option === OWN) drop(args.decision);
  } else if (op === 'estimate-own') {
    const entry = at.own[args.decision];
    if (entry && args.estimate?.for === entry.text) at.own[args.decision] = { ...entry, estimate: args.estimate };
  } else if (op === 'note-choice') {
    const choice = at.choices[args.decision];
    if (choice?.option === ownId(record, args.decision, args.option)) {
      at.choices[args.decision] = { ...choice };
      if (args.note) at.choices[args.decision].note = args.note;
      else delete at.choices[args.decision].note;
    }
  } else if (op === 'confirm-fact' || op === 'ask-fact') {
    (args.undone ?? []).forEach(drop);
  } else if (op === 'set-slice') {
    if (args.slice === 2) { at.slice[args.decision] = 2; delete at.thin[args.decision]; }
    else delete at.slice[args.decision];
  } else if (op === 'set-thin') {
    if (args.thin) at.thin[args.decision] = true;
    else delete at.thin[args.decision];
  } else if (op === 'settle') {
    const version = record.comments.find((c) => c.id === args.comment)?.versions.find((v) => v.id === args.outcome);
    if (!version) return;
    const id = version.decision;
    if (version.kind === 'cut' && version.pick) { delete at.slice[id]; at.thin[id] = true; return; }
    delete at.thin[id];
    if (version.kind !== 'cut') at.choices[id] = { option: version.kind === 'new-option' ? version.option.id : version.pick, by: line.by, at: line.at };
    else if (version.slice === 2) at.slice[id] = 2;
    else delete at.slice[id];
  } else if (op === 'next-round') {
    // What waited in slice 2 became the slice, thinned options in full (record.js, startNextRound).
    at.slice = {};
    at.thin = {};
  } else if (op === 'restore' && args.to) {
    Object.assign(at, structuredClone(args.to));
  }
}

// The answers in own words as they stood: each as written then, with the latest estimate made for those words, from
// the record now or anywhere in the log, so going back never pays an agent for words already estimated.
function ownAt(record, own, estimates = []) {
  return Object.fromEntries(Object.entries(own).map(([id, then]) => {
    const now = record.own?.[id];
    if (now?.text === then.text) return [id, now];
    const estimate = [then.estimate, ...estimates.filter((e) => e.decision === id).map((e) => e.estimate).reverse()].find((e) => e?.for === then.text);
    const { estimate: _, ...words } = then;
    return [id, { ...words, ...(estimate ? { estimate } : {}) }];
  }));
}

// Keeps only what still exists in the decisions as they are now, and what the choices before it allow.
function holding(record, at, estimates) {
  const own = ownAt(record, at.own, estimates);
  const decisions = allDecisions({ ...record, own });
  const find = (id) => decisions.find((d) => d.id === id);
  const keep = (object, test) => Object.fromEntries(Object.entries(object).filter(([id, value]) => test(id, value)));
  const next = {
    ...record,
    own: keep(own, (id) => find(id)),
    choices: keep(at.choices, (id, c) => find(id)?.options.some((o) => o.id === c.option)),
    slice: keep(at.slice, (id) => find(id)),
    thin: keep(at.thin, (id) => find(id)),
  };
  for (;;) {
    const bad = path(next).find((d) => {
      const option = d.options.find((o) => o.id === next.choices[d.id]?.option);
      return option && optionView(next, d, option).ruledOut;
    });
    if (!bad) break;
    delete next.choices[bad.id];
  }
  next.thin = keep(next.thin, (id) => {
    const d = find(id);
    const thin = thinOption(d);
    const chosen = d.options.find((o) => o.id === next.choices[id]?.option);
    return Boolean(thin && chosen && thin.id !== chosen.id && standsOn(d, chosen, thin));
  });
  return next;
}

/** The record with its choices and cuts as they stood after line `index` of its log. `log` is every line of it. */
export function standingAt(record, log, index) {
  const at = { choices: {}, slice: {}, thin: {}, own: {} };
  const estimates = log.filter((l) => l.op === 'estimate-own' && l.args?.estimate).map((l) => ({ decision: l.args.decision, estimate: l.args.estimate }));
  for (const line of log.slice(0, index + 1)) {
    step(record, at, line);
    // a version can rule out what an earlier line chose, and the log does not name what that undid
    if (line.op === 'settle') {
      const kept = holding(record, at, estimates);
      Object.assign(at, { choices: { ...kept.choices }, thin: { ...kept.thin }, own: { ...kept.own } });
    }
  }
  return holding(record, at, estimates);
}

// A choice a linked backlog file answers (`from`) is not in the log: it stands at every point the log restores.
function standingWith(record, log, index) {
  const to = standingAt(record, log, index);
  const derived = Object.entries(record.choices).filter(([id, c]) => c?.from && !to.choices[id]);
  return derived.length ? { ...to, choices: { ...to.choices, ...Object.fromEntries(derived) } } : to;
}

// The decisions that would not stand as they do now: another option, slice or cut, or no longer on the path.
function changedBy(record, next) {
  const stays = new Set(path(next).map((d) => d.id));
  const leaves = new Set(path(record).filter((d) => record.choices[d.id] && !stays.has(d.id)).map((d) => d.id));
  return allDecisions(record).filter(({ id }) => leaves.has(id)
    || (record.choices[id]?.option ?? null) !== (next.choices[id]?.option ?? null)
    || (record.choices[id]?.note ?? '') !== (next.choices[id]?.note ?? '')
    || (record.choices[id]?.option === OWN && record.own?.[id]?.text !== next.own?.[id]?.text)
    || Boolean(record.thin[id]) !== Boolean(next.thin[id])
    || sliceOf(record, id) !== sliceOf(next, id));
}

const LOCKED = {
  'it has an open comment': (title) => `“${title}” has an open comment. Settle it first`,
  'product and engineering settled it': (title) => `“${title}” was settled with engineering. Restore would undo it`,
};

/** Why the choices and cuts cannot go back to how they stood after line `index`, or null. Given `seat`, for that seat. */
export function restoreWhy(record, log, index, seat) {
  if (record.handoff) return 'Handed off already. Propose a change on the step instead';
  if (!Number.isInteger(index) || index < 0 || index >= log.length) return 'There is no such point in the log.';
  // A slice before the last round was built and signed off: its cuts no longer stand for anything.
  const round = log.findLastIndex((l) => l.op === 'next-round');
  if (index < round) return `Slice ${log[round].args?.slice - 1} was built and signed off after that point. Restore a point after the next round started`;
  const changed = changedBy(record, standingWith(record, log, index));
  if (!changed.length) return 'The choices and cuts already stand as they did then';
  for (const d of changed) {
    const why = locked(record, d.id, seat);
    if (why) return LOCKED[why]?.(d.title) ?? `“${d.title}” cannot change: ${why}`;
  }
  return null;
}

/**
 * Brings back the choices and cuts from after line `index` of the log. Prices, sign-offs, comments and facts
 * stay as they are, except on an answer in own words whose words change: as when the words are edited, a price or
 * sign-off given for the other words goes. An exception was granted for the cuts of its time, so it goes. Nothing
 * leaves the log.
 */
export function restore(record, log, index, who) {
  requireProduct(who, 'Only product restores an earlier point');
  const why = restoreWhy(record, log, index, who.seat);
  if (why) refuse(why);
  const to = standingWith(record, log, index);
  const changed = changedBy(record, to).map((d) => d.id);
  const next = structuredClone(record);
  const before = { choices: record.choices, slice: record.slice, thin: record.thin, ...(record.own ? { own: record.own } : {}) };
  const own = Object.keys(to.own).length || record.own ? { own: to.own } : {};
  Object.assign(next, structuredClone({ choices: to.choices, slice: to.slice, thin: to.thin, ...own }));
  const reworded = Object.keys(record.own ?? {}).filter((id) => record.own[id].text !== next.own?.[id]?.text);
  const dropped = reworded.filter((id) => next.prices[`${id}/${OWN}`] || next.signoffs.some((x) => x.decision === id && x.option === OWN));
  for (const id of reworded) delete next.prices[`${id}/${OWN}`];
  next.signoffs = next.signoffs.filter((x) => !(x.option === OWN && reworded.includes(x.decision)));
  // The exceptions for this slice go; an earlier slice's stay, as history.
  const cleared = sliceExceptions(next);
  next.exceptions = next.exceptions.filter((x) => !cleared.includes(x));
  next.updated = who.at;
  const point = log[index];
  return {
    record: next,
    log: entry(who, 'restore', {
      index, point: { at: point.at, by: point.by, op: point.op, args: point.args },
      to: { choices: next.choices, slice: next.slice, thin: next.thin, ...(next.own ? { own: next.own } : {}) },
      changed, ...(cleared.length ? { cleared } : {}), ...(dropped.length ? { dropped } : {}),
    }, before),
  };
}

// ---------- asking engineering ----------

const asks = (record) => record.asks ?? [];

/** The request for an exception still waiting for engineering, or null. Another spec is another question. */
export function pendingException(record) {
  const ask = asks(record).findLast((a) => a.kind === 'exception');
  if (!ask || ask.version !== specVersion(record)) return null;
  return record.exceptions.some((x) => x.at >= ask.at) ? null : ask;
}

const signed = (record, decision, option, flag) => record.signoffs.some((s) => s.decision === decision && s.option === option && s.flag === flag);

/** The request for this sign-off still waiting for engineering, or null. */
export function pendingSignoff(record, decision, option, flag) {
  if (signed(record, decision, option, flag)) return null;
  return asks(record).findLast((a) => a.kind === 'signoff' && a.decision === decision && a.option === option && a.flag === flag) ?? null;
}

function ask(record, who, op, args, line) {
  const next = structuredClone(record);
  (next.asks ??= []).push({ ...line, by: who.by, at: who.at });
  next.updated = who.at;
  return { record: next, log: entry(who, op, args) };
}

/** Product asks engineering to let slice 1 go over the limit. It changes nothing but that somebody asked. */
export function requestException(record, who, project) {
  requireProduct(who, 'Product asks for an exception. Engineering grants it.');
  if (record.handoff) refuse('This slice is already handed off.');
  const { over } = totals(record, project);
  if (!over) refuse(`Slice ${sliceNumber(record)} is within the limit. There is nothing to ask for.`);
  if (exceptionFor(record, over)) refuse('Engineering has already granted an exception that covers this.');
  if (pendingException(record)) refuse('Engineering has already been asked.');
  return ask(record, who, 'ask-exception', { over }, { kind: 'exception', over, version: specVersion(record) });
}

export function requestSignoff(record, decisionId, optionId, flag, who, project) {
  requireProduct(who, 'Product asks for a sign-off. Engineering gives it.');
  const option = allDecisions(record).find((d) => d.id === decisionId)?.options.find((o) => o.id === optionId)
    ?? refuse(`There is no option "${decisionId}/${optionId}".`);
  if (!option.flags.includes(flag)) refuse(`"${option.name}" does not touch ${flag}.`);
  const wanted = settingsForSlice(record, project)?.playbook?.signoff;
  if (wanted && !wanted.includes(flag)) refuse('The team rules ask for no sign-off on this.');
  if (signed(record, decisionId, optionId, flag)) refuse('Engineering has already signed this off.');
  if (pendingSignoff(record, decisionId, optionId, flag)) refuse('Engineering has already been asked.');
  const args = { decision: decisionId, option: optionId, flag };
  return ask(record, who, 'ask-signoff', args, { kind: 'signoff', ...args });
}
