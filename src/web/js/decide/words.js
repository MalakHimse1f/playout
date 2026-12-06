// Words for Decide and Scope: costs in the project's unit, what an effect does, what a version would do.
// Everything here only formats what the record and /core/record.js already say. Nothing is computed here.

import { sliceWords } from '/core/record.js';
import {
  formatMinutes,
  formatMinutesRange,
  formatOptionSize,
  formatTokenRange,
  isAgentTime,
} from '/core/sizing.js';
import { targetName } from '../steps/common.js';
import { h } from '../ui.js';

const UNIT_SHORT = { days: 'd', day: 'd', points: 'pt', point: 'pt', hours: 'h', hour: 'h', weeks: 'w', week: 'w' };

/** 0.75 → "0.75", 1 → "1", 1.5 → "1.5". */
export const num = (n) => (n == null || Number.isNaN(Number(n)) ? '?' : String(Math.round(Number(n) * 100) / 100));

/** "1 d" or "about 56 min", from a number and the project's unit. */
export function short(n, unit = 'days', { about = false } = {}) {
  if (isAgentTime(unit)) return formatMinutes(Number(n), { about });
  return `${num(n)} ${UNIT_SHORT[unit] ?? unit}`;
}

/** "1.5 days", "1 day", or "about 56 min". */
export function long(n, unit = 'days', { about = true } = {}) {
  if (isAgentTime(unit)) return formatMinutes(Number(n), { about });
  const one = Number(n) === 1;
  const u = String(unit ?? 'days');
  return `${num(n)} ${one ? u.replace(/s$/, '') : u}`;
}

/** "0.75 to 1.5 days", "45 min to 1h 8m", or "" when the range is the number itself. */
export function range(cost, unit) {
  if (!cost || cost.lo == null || cost.hi == null || (cost.lo === cost.n && cost.hi === cost.n)) return '';
  if (isAgentTime(unit)) return formatMinutesRange(cost);
  return `${num(cost.lo)} to ${long(cost.hi, unit)}`;
}

/** Token range text beside an agent-time figure, e.g. "6.8M to 11.2M tokens". */
export const tokenRangeText = (tokens) => (tokens ? formatTokenRange(tokens) : '');

/** Option size label ('Small', 'Normal', 'Large'). */
export const sizeLabel = (size) => formatOptionSize(size);

export const FACT_KIND = { audience: 'Audience', outcome: 'Outcome', data: 'Data', platforms: 'Platforms', constraint: 'Constraint', dependency: 'Dependency' };
export const COMMENT_KIND = { question: 'Question', scope: 'Scope', style: 'Style', requirement: 'Requirement' };
export const COMMENT_KIND_TEXT = {
  question: 'Something is unclear',
  scope: 'Too big, or should ship later',
  style: 'How it looks or reads',
  requirement: 'What it must do',
};
export const STATE_NAME = { empty: 'Empty', loading: 'Loading', error: 'Error', offline: 'Offline' };
export const HOW_NAME = { then: 'in the Then', convention: 'by convention', na: 'does not apply' };

/**
 * One effect as a plain sentence. `look` finds names: { decision(id) → decision, option(dId, oId) → option, unit, kits }.
 */
export function effectLine(e, look) {
  const d = (id) => look.decision(id);
  const title = (id) => d(id)?.title ?? id;
  const opt = (dId, oId) => d(dId)?.options.find((o) => o.id === oId)?.name ?? oId;
  const why = e.why ? ` ${e.why}` : '';
  switch (e.t) {
    case 'given': return `Every Given says “${e.to}” instead of “${e.from}”.`;
    case 'adds': return `Adds the decision “${title(e.d)}”.${why}`;
    case 'drops': return `Drops the decision “${title(e.d)}”.${why}`;
    case 'rules_out': return `Rules out “${opt(e.d, e.o)}” in “${title(e.d)}”.${why}`;
    case 'cost': return `“${opt(e.d, e.o)}” in “${title(e.d)}” costs ${long(Math.abs(e.add), look.unit)} ${e.add >= 0 ? 'more' : 'less'}.${why}`;
    case 'measure': return `The feature is judged by: ${e.text}`;
    case 'targets': return `It ships to ${e.keep.map((id) => targetName(id, look.kits)).join(' and ') || 'no device'}.`;
    default: return '';
  }
}

/** A short label for an effect, for a chip. */
export function effectChip(e, look) {
  const title = (id) => look.decision(id)?.title ?? id;
  switch (e.t) {
    case 'given': return 'Rewrites every Given';
    case 'adds': return `Adds “${title(e.d)}”`;
    case 'drops': return `Drops “${title(e.d)}”`;
    case 'rules_out': return `Rules out an option in “${title(e.d)}”`;
    case 'cost': return `${e.add >= 0 ? '+' : '−'}${short(Math.abs(e.add), look.unit)} on “${title(e.d)}”`;
    case 'measure': return 'Sets the measure';
    case 'targets': return 'Sets the devices';
    default: return e.t;
  }
}

/** What a version does, as one sentence. `n` is the current slice: a version's slice 1 is it, its slice 2 the next. */
export function versionLine(v, look, n) {
  const d = look.decision(v.decision);
  const name = (id) => d?.options.find((o) => o.id === id)?.name ?? id;
  if (v.kind === 'other-option') return `Choose “${name(v.pick)}” for “${d?.title ?? v.decision}”.`;
  if (v.kind === 'new-option') return `A new option for “${d?.title ?? v.decision}”: “${v.option?.name ?? v.name}”. ${v.option?.then ?? ''}`.trim();
  if (v.kind === 'cut') {
    if (v.pick) return `Ship “${name(v.pick)}” first in ${sliceWords(n)}. The chosen option waits in ${sliceWords(n, 1)}.`;
    return `Move “${d?.title ?? v.decision}” to ${sliceWords(n, v.slice - 1)}.`;
  }
  return v.name;
}

export const VERSION_KIND = { 'new-option': 'New option', 'other-option': 'Other option', cut: 'Different cut' };

/** "Lane, product, 4 minutes ago" from a person and a time. */
export function byLine(by, seat, at, relTime, seatName) {
  return [by, seat ? seatName(seat).toLowerCase() : null, at ? relTime(at) : null].filter(Boolean).join(', ');
}

export const NO_CODE_SOURCE = 'No source in the code. Engineering confirms what exists today.';

/**
 * What exists today where an option lands, and what choosing it changes, as the decisions stage wrote them.
 * `source` is the file it was read from; without one, `gap` says so. Null for own words and older options.
 */
export function todayAndChange(o) {
  if (!o || o.own || !(o.today || o.change)) return null;
  return { today: o.today ?? '', source: o.today_ref || null, gap: o.today_ref ? null : NO_CODE_SOURCE, change: o.change ?? '' };
}

/** In an option's details: what exists today, with its file or the gap, beside what choosing it would change. */
export function todaySection(o) {
  const now = todayAndChange(o);
  return now ? h('div.sec.dc-now', { style: { '--d': 1 } },
    h('div', h('h4', 'Exists today'), now.today ? h('p', now.today) : null,
      now.source ? h('ul.src', h('li', h('code', now.source))) : h('p.dc-by', now.gap)),
    now.change ? h('div', h('h4', 'Would change'), h('p', now.change)) : null) : null;
}
