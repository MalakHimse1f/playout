// What Scope says when slice 1 is over the allowance and no cut is proposed. Nothing here touches the page.

import { holds } from '../../../core/seats.js';
import * as R from '/core/record.js';

// only to ask core what a move would do: nothing made with it is kept
const PROBE = { by: 'probe', seat: 'product', at: '1970-01-01T00:00:00.000Z' };

/** The decisions of slice 1 that can still be moved later, or shipped thin, directly and with a saving. */
export function stillCuttable(view, settings) {
  const { record, totals } = view;
  const saves = (op) => {
    try { return R.totals(op().record, settings).slice1 < totals.slice1; } catch { return false; }
  };
  return view.scenarios[1]
    .filter((s) => s.kind !== 'settled')
    .map((s) => s.id)
    .filter((id) => saves(() => R.setSlice(record, id, 2, PROBE)) || saves(() => R.setThin(record, id, true, PROBE)));
}

/** The panel for a slice that no proposed cut brings inside the allowance: { title, why, way }. */
export function stuckWords(view, settings, seat) {
  const left = stillCuttable(view, settings).length;
  const n = R.sliceNumber(view.record);
  const exception = seat === 'engineering' ? 'propose another choice in Decide, or grant an exception below.'
    : seat === 'lead' || seat === 'owner' ? 'change a choice in Decide, or grant an exception below.'
      : 'change a choice in Decide, or get an exception. An exception is engineering’s to grant. Switch your seat to engineering to grant one, if that is you.';
  return {
    title: left ? 'No cut is enough' : 'Nothing more can be cut',
    why: left ? `Slice ${n} stays over the allowance even with every card that can still go later or ship thin.`
      : `Every card left in slice ${n} is required, locked or already at its thinnest.`,
    way: `Two ways out: ${exception}`,
  };
}

/**
 * The "Nothing left open" line as Decide says it. The check counts slice 1; Decide is about every decision,
 * so once some wait in slice 2 it counts them all from the record and says how many wait.
 */
export function openDetail(view, line) {
  if (line.id !== 'open' || !line.pass) return line.detail;
  const chosen = view.path.filter((d) => view.record.choices[d.id]);
  const later = chosen.filter((d) => R.sliceOf(view.record, d.id) === 2).length;
  return later ? line.detail.replace(/^\d+ decided/, `${chosen.length} decided (${later} in slice ${R.sliceNumber(view.record) + 1})`) : line.detail;
}

/** Open comments on slice 1, matching readyCheck's rule. */
export function sliceOneOpenComments(record, slice1) {
  const ids = new Set((slice1 ?? []).map((s) => s.id));
  return (record?.comments ?? []).filter((c) => c.state === 'open'
    && (c.on.kind === 'fact' || R.commentSubjects(record, c).some((id) => ids.has(id))));
}

/** Splits a semicolon-joined ready-check detail into clean lines when more than one problem exists. */
export function ruleDetailItems(detail) {
  return String(detail ?? '').split('; ').map((s) => s.trim()).filter(Boolean);
}

/** Why a slice over its allowance cannot be laid out yet, said beside the button. */
export function overWhy(canCut, seat, n) {
  const exception = holds(seat, ['engineering', 'lead']) ? 'grant an exception' : 'get an exception from engineering';
  const slice = R.sliceWords(n).replace(/^./, (c) => c.toUpperCase());
  return canCut ? `${slice} is over the allowance. Apply the cut, move a card, change a choice, or ${exception}.`
    : `${slice} is over the allowance. Change a choice, or ${exception}.`;
}
