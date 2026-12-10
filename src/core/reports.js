// Reports from the repository: an agent or a person working outside Playout says a line of a work order is wrong or
// cannot work. A report is a small text file in `.playout/reports/`, so it can be written while Playout is not
// running. People decide what happens to it: engineering corrects a technical line itself, a line about what the
// product does goes to its decision as a comment, and anyone may reject it with a reason. The agent never edits the
// spec. Pure functions: they run in the server and in the browser.

import { holds } from './seats.js';
import { ORDER_FIELDS, Refused, allDecisions, comment, planOrders, sameLine, scenarios, specVersion } from './record.js';
import { projectRules, renderOrder } from './render.js';

const refuse = (message) => { throw new Refused(message); };

export const REPORT_FIELDS = ['feature', 'order', 'spec', 'line', 'happened', 'fix', 'by'];
const KEY = new RegExp(`^\\s*(?:[-*]\\s*)?(${REPORT_FIELDS.join('|')})\\s*:\\s?(.*)$`, 'i');
const MAX = 4000;

/**
 * A report file's text → { id, feature, order, spec, line, happened, fix, by } or { id, error }.
 * One "key: value" per line; a line without a key continues the one before it. Fences, headings and front matter
 * dashes are ignored, so a report copied from the order's own example reads the same.
 */
export function parseReport(text, name) {
  const id = String(name ?? '').replace(/\.(md|txt)$/i, '');
  const out = { id };
  let key = null;
  for (const raw of String(text ?? '').slice(0, MAX * 4).split(/\r?\n/)) {
    if (/^\s*(```|---\s*$|#)/.test(raw)) continue;
    const m = KEY.exec(raw);
    if (m) {
      key = m[1].toLowerCase();
      out[key] = m[2].trim();
    } else if (key && raw.trim()) {
      out[key] = `${out[key]} ${raw.trim()}`.trim();
    }
  }
  for (const k of REPORT_FIELDS) if (out[k]) out[k] = out[k].slice(0, MAX);
  if (!out.line) return { ...out, error: 'It does not say which line.' };
  if (!out.happened) return { ...out, error: 'It does not say what happened.' };
  if (!out.order && !out.feature) return { ...out, error: 'It does not name a work order.' };
  return out;
}

/** Whether a report is about this feature: it names the feature, or names one of its work orders. */
export function reportIsFor(record, report) {
  if (report.feature) return report.feature === record.id || report.feature === record.title;
  return Boolean(report.order) && (record.stage.plan?.orders ?? []).some((o) => o.id === report.order);
}

// ---------- finding the line ----------

const PROOF = /^(?:an?|the)\s+(?:unit\s+|ui\s+)?tests?\s+(?:proves?|shows?|checks?|confirms?)(?:\s+that)?\s+/i;
const norm = (text) => String(text ?? '').toLowerCase().replace(/[`"'“”‘’*_]/g, '').replace(/^\s*[-•]\s*/, '')
  .replace(PROOF, '').replace(/^(given|when|then)\s+/, '').replace(/[.,;:!?()]/g, ' ').replace(/\s+/g, ' ').trim();
const words = (text) => new Set(norm(text).split(' ').filter((w) => w.length > 2));

// whole: a line that quotes other lines (Changed since, Still open, Answered) is like a report only as a whole, never
// because it holds the report's words: a report on a line corrected since must not match the line quoting its old words.
function likeness(a, b, { whole = false } = {}) {
  const x = norm(a), y = norm(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if ((!whole && x.length >= 12 && y.includes(x)) || (y.length >= 12 && x.includes(y))) return 0.9;
  const wa = words(a), wb = words(b);
  if (!wa.size || !wb.size) return 0;
  const shared = [...wa].filter((w) => wb.has(w)).length;
  return shared / Math.max(wa.size, wb.size);
}

const FIELD_NAMES = { title: 'Title', goal: 'Goal', done: 'Done when', dont: 'Do not build', stop: 'Stop and ask', rule: 'Project rule', visual: 'Visual direction' };
// Where a person takes a line, by what it is. 'none': Playout writes the line from the rest of the spec, so it is
// changed where it comes from.
const HOW = { order: 'correct', rule: 'correct', scenario: 'decision', screen: 'drawing', part: 'drawing', visual: 'visual', text: 'none' };
// The report section only tells the agent how to report: it is not a line of the order.
const REPORT_HEADING = 'If a line here is wrong or cannot work';
// Sections whose lines quote other lines, old words included.
const QUOTING = ['Changed since you last saw it', 'Still open', 'Answered'];

/** The lines of an order file as the agent reads them: { section, text }, without front matter, fences, headings or the report section. */
function printedLines(markdown) {
  const out = [];
  let section = null, front = false, fence = false;
  for (const [i, raw] of markdown.split('\n').entries()) {
    if (raw === '---' && (i === 0 || front)) { front = i === 0; continue; }
    if (front) continue;
    if (/^\s*```/.test(raw)) { fence = !fence; continue; }
    if (fence || !raw.trim() || /^# /.test(raw)) continue;
    if (/^## /.test(raw)) { section = raw.slice(3).trim(); continue; }
    if (section === REPORT_HEADING) continue;
    out.push({ section, text: raw.replace(/^\s*-\s+/, '').replace(/\\([\\`*_{}[\]()#+\-.!|<>~])/g, '$1').trim() });
  }
  return out;
}

/**
 * Every line of an order a report can name, with what it is: what a person can correct, and how. The lines Playout
 * keeps for the order come first, then every other line its order file prints (PL-138), read from renderOrder itself
 * so a section the file gains can be named the day it is added. The order is rendered without the project's own
 * settings: the frozen hand-off policy still applies, and a line those settings change matches by its likeness.
 */
export function orderLines(record, orderId) {
  // A list of reports renders each order once. A change to a record makes a new record, so the lines of one stay true.
  const known = linesOf.get(record) ?? new Map();
  linesOf.set(record, known);
  if (!known.has(orderId)) known.set(orderId, readLines(record, orderId));
  return known.get(orderId);
}

const linesOf = new WeakMap(); // record -> Map(orderId -> lines)

function readLines(record, orderId) {
  const kept = keptLines(record, orderId);
  if (!kept.length) return kept;
  const order = planOrders(record).find((o) => o.id === orderId);
  const layout = record.stage.layout;
  const screens = order.screens.map((id) => layout?.screens.find((s) => s.id === id)).filter(Boolean);
  const scenarioLine = kept.find((l) => l.kind === 'scenario');
  const screenIn = (text) => screens.find((s) => text.startsWith(`${s.name}:`) || text.includes(`${s.name} ·`) || text.includes(` ${s.name} (`));
  const extra = [];
  for (const { section, text } of printedLines(renderOrder(record, {}, orderId))) {
    if (kept.some((l) => likeness(text, l.text) === 1)) continue;
    const screen = screenIn(text);
    if (section === 'Visual direction') extra.push({ kind: 'visual', field: 'visual', text, section });
    else if (screen && ['Screens', 'Scenario drawings', 'Existing screen evidence'].includes(section)) extra.push({ kind: 'screen', field: 'screen', text, section, screen: screen.id });
    else if (scenarioLine && ['States', 'Note with the choice', 'Do not build'].includes(section) && text !== 'This list wins over the lines above.') {
      // A state as printed, the note with the choice, or an option the decision set aside: the decision's lines.
      extra.push({ kind: 'scenario', field: section === 'Do not build' ? 'option' : section === 'States' ? 'state' : 'note', text, section, decision: scenarioLine.decision, convention: scenarioLine.convention });
    } else extra.push({ kind: 'text', field: 'text', text, section: section ?? 'Work order', ...(QUOTING.includes(section) ? { whole: true } : {}) });
  }
  return [...kept, ...extra];
}

function keptLines(record, orderId) {
  const order = planOrders(record).find((o) => o.id === orderId);
  if (!order) return [];
  const layout = record.stage.layout;
  const scenario = scenarios(record, 1).find((s) => s.id === order.scenario);
  const decision = scenario && scenario.kind !== 'settled' ? allDecisions(record).find((d) => d.id === scenario.id) : null;
  const lines = [
    { kind: 'order', field: 'title', text: order.title },
    { kind: 'order', field: 'goal', text: order.goal },
    ...['done', 'dont', 'stop'].flatMap((field) => order[field].map((text) => ({ kind: 'order', field, text }))),
  ];
  if (scenario) {
    for (const k of ['given', 'when', 'then']) lines.push({ kind: 'scenario', field: k, text: scenario[k], decision: decision?.id ?? scenario.id, convention: !decision });
    for (const s of scenario.states ?? []) lines.push({ kind: 'scenario', field: 'state', text: s.text, decision: decision?.id ?? scenario.id, convention: !decision });
  }
  for (const id of order.screens) {
    const screen = layout?.screens.find((s) => s.id === id);
    if (screen) lines.push({ kind: 'screen', field: 'screen', text: `${screen.name} ${screen.route}`, screen: id });
  }
  for (const id of order.parts) {
    const part = layout?.parts.find((p) => p.id === id);
    if (part) lines.push({ kind: 'part', field: 'part', text: `${part.id} ${part.name}`, part: id, screen: order.screens.find((s) => layout.screens.find((x) => x.id === s)?.states.some((st) => JSON.stringify(st.screen ?? '').includes(`"${id}"`))) ?? order.screens[0] ?? null });
  }
  for (const text of projectRules(record)) lines.push({ kind: 'rule', field: 'rule', text });
  return lines;
}

/**
 * Where a report's line is: { kind, field, text, ... , how } or null when no line of the order is like it.
 * how: 'correct' (engineering changes the words), 'decision' (a comment on the product decision), 'drawing'
 * (a comment on the screen or part).
 */
export function locate(record, report) {
  const lines = orderLines(record, report.order);
  let best = null;
  for (const line of lines) {
    const score = likeness(report.line, line.text, { whole: line.whole });
    if (score > (best?.score ?? 0)) best = { ...line, score };
  }
  if (!best || best.score < 0.6) return null;
  return { ...best, how: HOW[best.kind], label: FIELD_NAMES[best.field] ?? best.section ?? null };
}

/** A report as Playout shows it: what it is about, where its line is, and what people did with it. */
export function reportView(record, report) {
  const done = record.reports?.[report.id] ?? null;
  const at = report.error ? null : locate(record, report);
  return {
    ...report,
    stale: Boolean(report.spec) && report.spec !== specVersion(record),
    at,
    outcome: done,
  };
}

// ---------- what people do with a report ----------

const entry = (who, op, args) => ({ at: who.at, by: who.by, seat: who.seat, op, args });
// What an answer keeps of its report: the file moves out of the waiting folder, and is shown from this (PL-085).
const kept = (report) => report && Object.fromEntries(['id', 'order', 'spec', 'line', 'happened', 'fix', 'by', 'error', 'written'].filter((k) => report[k]).map((k) => [k, report[k]]));
const requirePerson = (who) => { if (!who?.seat || who.seat === 'agent') refuse('A person decides what happens to a report. The agent never edits the spec.'); };
const requireOpenReport = (record, report) => {
  if (report && record.reports?.[report.id]) refuse('This report has already been answered.');
};

/**
 * Engineering changes the words of a line: a line of a work order (title, goal, done, do not build, stop) or a
 * project rule. A new spec version; the hand-off stays with it, since engineering made the change. Only the order
 * the line is in reopens, and its next agent is told what changed. A rule reopens no order, and every order not
 * yet built is told.
 * input: { order?, field, before, after, why, report?, remember? }  after '' removes the line.
 */
export function correctLine(record, input, who) {
  if (!holds(who?.seat, ['engineering', 'lead'])) refuse('Engineering corrects a technical line. Product changes go through their decision.');
  const { order: orderId = null, field, why, report = null, remember = false } = input ?? {};
  const after = String(input?.after ?? '').replace(/\s+/g, ' ').trim();
  requireOpenReport(record, report);
  if (!why?.trim()) refuse('Say why the line changes. The next agent reads it.');
  if (field !== 'rule' && !ORDER_FIELDS.includes(field)) refuse(`A correction is to one of: ${[...ORDER_FIELDS, 'rule'].join(', ')}.`);
  let before = '';
  if (field === 'rule') {
    before = projectRules(record).find((text) => sameLine(text, input.before)) ?? '';
    if (!before) refuse('That rule is not in this spec any more.');
  } else {
    const order = planOrders(record).find((o) => o.id === orderId);
    if (!order) refuse(`There is no work order "${orderId}".`);
    if (field === 'title' || field === 'goal') {
      before = order[field];
      if (!after) refuse(`A work order keeps its ${field}. Write what it should say.`);
    } else if (input.before) {
      before = order[field].find((line) => sameLine(line, input.before)) ?? '';
      if (!before) refuse('That line is not in this work order any more.');
    }
    if (!before && !after) refuse('Write the line to add.');
  }
  if (before && sameLine(before, after)) refuse('The line already says that.');

  const next = structuredClone(record);
  next.corrections ??= [];
  next.reports ??= {};
  const from = specVersion(record);
  const correction = {
    id: `x${next.corrections.length + 1}`, field, order: field === 'rule' ? null : orderId, before, after,
    why: why.trim(), by: who.by, seat: who.seat, at: who.at, from,
    ...(report ? { report: report.id } : {}), ...(remember ? { remember: true } : {}),
  };
  next.corrections.push(correction);
  correction.to = specVersion(next);
  const reopened = [];
  const told = field === 'rule'
    ? planOrders(next).filter((o) => next.orders[o.id]?.state !== 'done').map((o) => o.id)
    : [orderId];
  for (const id of told) {
    const stored = next.orders[id] ?? { state: next.handoff ? 'waiting' : 'draft' };
    let state = stored.state;
    if (field !== 'rule' && state === 'done') {
      state = next.handoff ? 'waiting' : 'draft';
      reopened.push(id);
    }
    next.orders[id] = { ...stored, state, changes: [...(stored.changes ?? []), correction.id] };
  }
  // The order that reopened waits its turn again: ready once what it waits for is done.
  for (const id of reopened) {
    const order = planOrders(next).find((o) => o.id === id);
    const released = next.handoff && (next.handoff.accepted || next.handoff.released);
    if (released && order.waits.every((w) => next.orders[w]?.state === 'done')) next.orders[id].state = 'ready';
  }
  if (next.handoff) next.handoff.version = correction.to;
  if (report) next.reports[report.id] = { state: 'corrected', by: who.by, at: who.at, correction: correction.id, report: kept(report) };
  next.updated = who.at;
  return { record: next, log: entry(who, 'correct', { correction: correction.id, field, order: correction.order, before, after, why: correction.why, from, to: correction.to, reopened, ...(report ? { report: report.id } : {}) }) };
}

/** A line about what the product does goes to its decision, as a comment carrying the report. A drawing's line goes to the screen or the part. */
export function openReport(record, report, who) {
  requirePerson(who);
  requireOpenReport(record, report);
  const at = locate(record, report);
  if (!at) refuse('This report names no line of its work order. Correct the line yourself, or reject the report.');
  const on = at.how === 'decision' ? { kind: 'decision', ref: at.decision }
    : at.kind === 'part' ? { kind: 'part', ref: at.part }
      : at.kind === 'screen' ? { kind: 'screen', ref: at.screen }
        : null;
  if (at.how === 'visual') refuse('Product changes the visual direction in the Visual step.');
  if (at.how === 'none') refuse('Playout writes this line from the rest of the spec. Change it where it comes from.');
  if (!on) refuse('Engineering corrects this line directly.');
  const text = [`From a build of ${report.order}: "${at.text}" ${report.happened}`, report.fix ? `Suggested: ${report.fix}` : null].filter(Boolean).join(' ');
  const made = comment(record, { on, kind: at.how === 'decision' ? 'requirement' : 'style', text }, who);
  const next = made.record;
  next.reports ??= {};
  next.reports[report.id] = { state: 'opened', by: who.by, at: who.at, comment: made.log.args.id, report: kept(report) };
  return { record: next, log: { ...made.log, args: { ...made.log.args, report: report.id } } };
}

/**
 * Nothing changes: the line stays as it is, and the reason is kept. A report whose line is in no line of its order
 * (or that cannot be read) is answered the same way, marked `unmatched`: kept as a record (`keep`, marked `kept`) or
 * dismissed, and either way it stays shown with its reason at the top of the order. It cannot be pointed at another
 * line (PL-031); that could be added later as another answer, leaving stored reports as they are.
 */
export function rejectReport(record, report, why, who, { keep = false } = {}) {
  requirePerson(who);
  requireOpenReport(record, report);
  const unmatched = Boolean(report.error) || !locate(record, report);
  if (!why?.trim()) refuse(!unmatched ? 'Say why the line stays. The reason is kept with the report.' : keep ? 'Say why the report is kept. The reason is kept with it.' : 'Say why the report is dismissed. The reason is kept with it.');
  const marks = unmatched ? { unmatched: true, ...(keep ? { kept: true } : {}) } : {};
  const next = structuredClone(record);
  next.reports ??= {};
  next.reports[report.id] = { state: 'rejected', by: who.by, at: who.at, why: why.trim(), ...marks, report: kept(report) };
  next.updated = who.at;
  return { record: next, log: entry(who, 'reject-report', { report: report.id, why: why.trim(), ...marks }) };
}

// ---------- the version history ----------

/**
 * Every correction, oldest first, as a version: { from, to, at, by, what, why, report? }. Read together with the
 * hand-off, this is how the spec got from the version that was handed off to the one in force.
 */
export function versions(record) {
  return (record.corrections ?? []).map((c) => ({
    id: c.id, from: c.from, to: c.to, at: c.at, by: c.by, field: c.field, order: c.order,
    before: c.before, after: c.after, why: c.why,
    report: c.report ? record.reports?.[c.report]?.report ?? { id: c.report } : null,
  }));
}

/** The record as it stood before correction `id` (and every later one): an older version, still readable. */
export function asOf(record, id) {
  const at = (record.corrections ?? []).findIndex((c) => c.id === id);
  if (at < 0) return record;
  return { ...record, corrections: record.corrections.slice(0, at) };
}
