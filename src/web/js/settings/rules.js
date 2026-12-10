// What holds for the allowance wherever it is read or changed. Nothing here touches the page.

import { holds } from '../../../core/seats.js';
import { formatMinutes, isAgentTime } from '/core/sizing.js';

/** Whose the allowance is, as it reads in "allowance 10 days, …": 'the default', 'set by Lane', or ''. */
export const allowanceFrom = (allowance) => (allowance?.default ? 'the default' : allowance?.by ? `set by ${allowance.by}` : '');

export const canChangeAllowance = (me) => Boolean(me?.owner && holds(me.seat, ['engineering', 'lead']));

/** Why the draft needs a new basis. The server refuses the same. */
export function basisProblem(base, draft) {
  const was = base.allowance ?? {}, now = draft.allowance ?? {};
  if (['n', 'basis', 'route', 'default'].every((k) => now[k] === was[k]) && (base.unit ?? 'days') === (draft.unit ?? 'days')) return null;
  const said = String(now.basis ?? '').trim();
  if (!said) return 'Say what the new allowance is based on.';
  if (said === String(was.basis ?? '').trim() || said.startsWith('The default.')) return 'Change the basis too: say what the new limit rests on.';
  return null;
}

/**
 * Who, when and whether it is still the default, as a draft's allowance should hold them: a real change
 * carries `who` and `today` and is no longer the default; without one, what is saved stands.
 */
export function stampOf(base, draft, who, today) {
  const was = base.allowance ?? {}, now = draft.allowance ?? {};
  const moved = ['n', 'basis', 'route'].some((k) => (now[k] ?? null) !== (was[k] ?? null)) || (draft.unit ?? 'days') !== (base.unit ?? 'days');
  return moved ? { by: who ?? was.by, on: today ?? was.on, default: undefined } : { by: was.by, on: was.on, default: was.default };
}

/** The allowance as a person says it: "1 hr of one agent’s time" or "10 days". */
export function sizeWords(settings) {
  const n = settings.allowance?.n;
  const unit = settings.unit ?? 'days';
  if (n === undefined || n === null) return 'no limit';
  return isAgentTime(unit) ? `${formatMinutes(n)} of one agent’s time` : `${n} ${unit}`;
}

/** The basis Playout writes when a person picks the sizing mode or the number by hand. */
export const handBasis = (settings) => `Set by hand to ${sizeWords(settings)} per hand-off.`;

/**
 * After a change by hand: back to what is saved when the number and mode are the saved ones again,
 * otherwise recorded as set by hand, with the basis Playout writes unless `keepBasis`.
 */
export function settleHand(base, draft, { keepBasis = false } = {}) {
  const was = base.allowance ?? {};
  draft.allowance ??= {};
  if (draft.allowance.n === was.n && (draft.unit ?? 'days') === (base.unit ?? 'days')) {
    if (!keepBasis) draft.allowance.basis = was.basis;
    draft.allowance.route = was.route;
  } else {
    if (!keepBasis) draft.allowance.basis = handBasis(draft);
    draft.allowance.route = 'hand';
  }
  for (const key of ['basis', 'route']) if (draft.allowance[key] === undefined) delete draft.allowance[key];
}

/** How the number was arrived at, by its route. */
export const routeName = (route) => ({ words: 'The team’s own words', preset: 'A preset', history: 'The team’s history', hand: 'Set by hand' })[route] ?? null;
