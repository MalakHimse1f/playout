// A verdict for every scenario of slice 1 after a build: met, missed, or could not be checked, with the evidence
// a person can look at. The review writes them into the record (record.verdicts); a person's call on one
// (record.verdictCalls) is kept beside them. Pure: the server, the web app and the exports read the same.

import { planOrders, scenarios, sliceNumber } from './record.js';
import { inSlice, sliceRuns } from './sizing.js';

export const VERDICTS = ['met', 'missed', 'unknown'];
export const CALLS = ['accept', 'met', 'missed'];
export const EVIDENCE = ['test', 'code', 'screen'];
export const MAX_ROUNDS = 3;
export const DEFAULT_ROUNDS = 2;

/** The project's choices for the time after a build, with their defaults. */
export function reviewSettings(settings = {}) {
  const r = settings.review && typeof settings.review === 'object' ? settings.review : {};
  const rounds = Number.isInteger(r.rounds) ? r.rounds : DEFAULT_ROUNDS;
  return {
    afterBuild: r.after_build !== false,
    agent: r.agent !== false,
    rounds: Math.max(0, Math.min(MAX_ROUNDS, rounds)),
  };
}

const at = (iso) => Date.parse(iso ?? '') || 0;

/** An outside agent's "done" that Playout took in after `when` and nobody undid (core/updates.js). */
export function outsideDoneSince(record, when) {
  return Object.values(record.updates ?? {}).some((u) => u.applied && !u.undone && u.status === 'done' && at(u.taken) > at(when));
}

/**
 * Whether the app was built again after the verdicts were given, by Playout or by an agent outside it:
 * then they speak of an older app.
 */
export function builtSince(record, when) {
  return (record.runs ?? []).some((r) => ['build', 'fix'].includes(r.stage) && at(r.at) > at(when)) || outsideDoneSince(record, when);
}

/**
 * Whether the current slice has a build to review (PL-135): one of its work orders is done, by Playout, a person or an
 * agent outside it, or a build ran since its round started (core/sizing.js, sliceRuns). A freshly planned slice 2 has
 * neither: earlier slices' builds stay on the record, but they are not this slice's.
 */
export function sliceHasBuild(record) {
  if (!record?.stage) return false;
  return planOrders(record).some((o) => record.orders?.[o.id]?.state === 'done')
    || sliceRuns(record).some((r) => ['build', 'fix'].includes(r.stage));
}

/**
 * The stored review (review.json) when it is the current slice's, else null (PL-258). An earlier slice's review stays
 * where it is, as history, when the next round starts; it was made before this round started (core/sizing.js, inSlice),
 * so it is not this slice's. Everything that shows or passes on "the review" reads it through here.
 */
export const sliceReview = (record, review) => (review && typeof review === 'object' && inSlice(record, review.at) ? review : null);

/** Why the current slice cannot be reviewed yet, in a sentence, or null (the server and the Backlog say the same). */
export const reviewWhy = (record) => (sliceHasBuild(record) ? null : `Nothing is built in slice ${sliceNumber(record ?? {})} yet. Build first, then review.`);

/**
 * A person's call holds while what it answered holds: an accepted miss while the scenario's Then is the same,
 * a judged one (met or missed) for the review it answered.
 */
function callHolds(call, scenario, verdicts) {
  if (!call) return false;
  if (call.call === 'accept') return call.then === scenario.then;
  return Boolean(verdicts) && call.review === verdicts.at;
}

/**
 * Every scenario of slice 1 with its verdict as it reads now.
 * `shown`: met, missed, unknown, accepted, or none (no verdict for the app as it is, or for this Then).
 * `needs`: a person has to act (a miss nobody accepted, or one nobody could check).
 */
export function verdictItems(record) {
  const verdicts = record.verdicts ?? null;
  const stale = verdicts ? builtSince(record, verdicts.at) : false;
  const calls = record.verdictCalls ?? {};
  const orders = planOrders(record);
  return scenarios(record, 1).map((s, i) => {
    const given = verdicts?.list?.find((v) => v.id === s.id) ?? null;
    const fresh = given && !stale && (given.then === undefined || given.then === s.then);
    const call = callHolds(calls[s.id], s, verdicts) ? calls[s.id] : null;
    let shown = fresh ? given.v : 'none';
    if (call?.call === 'accept' && shown !== 'met') shown = 'accepted';
    else if (call?.call === 'met' || call?.call === 'missed') shown = call.call;
    const why = !given ? null : !fresh ? (stale ? 'Built again since this verdict.' : 'The scenario changed since this verdict.') : given.why;
    return {
      id: s.id,
      n: i + 1,
      title: s.title,
      then: s.then,
      kind: s.kind,
      v: fresh ? given.v : null,
      shown,
      why,
      evidence: fresh ? given.evidence ?? [] : [],
      call,
      orders: orders.filter((o) => o.scenario === s.id).map((o) => o.id),
      needs: shown === 'missed' || shown === 'unknown',
    };
  });
}

/**
 * The slice after a build, in a few words. `finished` only when every order is built, the project's own checks
 * passed when Playout ran them, and every scenario is met or a person accepted it.
 */
export function verdictState(record) {
  const orders = planOrders(record);
  const built = orders.length > 0 && orders.every((o) => record.orders?.[o.id]?.state === 'done');
  const items = verdictItems(record);
  const verdicts = record.verdicts ?? null;
  const counts = { met: 0, missed: 0, unknown: 0, accepted: 0, none: 0 };
  for (const item of items) counts[item.shown] += 1;
  const checksFailed = Boolean(verdicts && !builtSince(record, verdicts.at) && verdicts.checks?.failed > 0);
  const needs = items.filter((x) => x.needs);
  const checked = Boolean(verdicts) && counts.none === 0;
  const finished = built && checked && !needs.length && !checksFailed;
  let id, label;
  if (!built) [id, label] = ['building', 'Not every work order is built'];
  else if (finished) [id, label] = ['finished', 'Built and checked against the spec'];
  else if (needs.length) [id, label] = ['needs', `${needs.length} ${needs.length === 1 ? 'scenario needs' : 'scenarios need'} you`];
  else if (checksFailed) [id, label] = ['checks', `${verdicts.checks.failed} ${verdicts.checks.failed === 1 ? 'check fails' : 'checks fail'}`];
  else [id, label] = ['unchecked', 'Built, not checked against the spec yet'];
  const signoff = finished ? signoffOf(record) : null;
  return { id, label, built, finished, checked, checksFailed, items, counts, needs, verdicts, signoff, stale: Boolean(verdicts) && builtSince(record, verdicts.at) };
}

/** A person's sign-off on the built slice (record.sliceSignoff) while it holds: for the review it answered, before any build or call since. */
export function signoffOf(record) {
  const sign = record.sliceSignoff ?? null;
  if (!sign || !record.verdicts || sign.review !== record.verdicts.at || builtSince(record, record.verdicts.at)) return null;
  // A person's call on a scenario after the sign-off changed what was signed: it no longer holds.
  if (Object.values(record.verdictCalls ?? {}).some((c) => at(c.at) > at(sign.at))) return null;
  return sign;
}

/** The verdict of one scenario as it reads now, or null. */
export const verdictOf = (record, scenarioId) => verdictItems(record).find((x) => x.id === scenarioId) ?? null;

/** What a person sees of a verdict, in a word or two. */
export const SHOWN_WORDS = {
  met: 'Met',
  missed: 'Missed',
  unknown: 'Could not be checked',
  accepted: 'Accepted as it is',
  none: 'Not checked yet',
};
