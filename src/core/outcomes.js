// Outcomes for a project (SPEC.md 7.7, 7.9, 12.1; prototype lines 2593-2613).
// Pure: computes everything Playout knows by itself from feature records, logs and runs,
// and keeps what needs a tracker or source control clearly separate.

import * as R from './record.js';
import { inSlice, roundStart, sliceRuns } from './sizing.js';

const round = (n) => Math.round(n * 100) / 100;

/** Closed bug causes traced back to the spec (SPEC.md 7.9, 12.1; prototype line 2595). */
export const BUG_CAUSES = [
  { id: 'build-missed', short: 'Build missed', cause: 'The build missed a written scenario', before: null, after: null, next: 'Fixed in the tracker. The spec was right' },
  { id: 'spec-gap', short: 'Spec gap', cause: 'Spec gap: a state nobody decided', before: null, after: null, next: 'Comes back to Playout as one decision' },
  { id: 'wrong-decision', short: 'Wrong decision', cause: 'The decision was wrong', before: null, after: null, next: 'The decision reopens, with its record' },
];

const NOT_READ = { state: 'not-read', note: 'Source control was not read' };

/** Whether any of the texts names the feature id as a whole word (a branch, title, body or commit message). */
function namer(id) {
  const safe = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(^|[^a-z0-9-])${safe}($|[^a-z0-9-])`, 'i');
  return (...texts) => texts.some((t) => typeof t === 'string' && re.test(t));
}

/** Hours under a day, days above ("5 h", "1.5 d"). */
export function formatWait(ms) {
  if (!Number.isFinite(ms) || ms < 0) return null;
  const hours = ms / 3_600_000;
  return hours < 24 ? `${Math.round(hours * 10) / 10} h` : `${Math.round((hours / 24) * 10) / 10} d`;
}

const labelNames = (issue) => (issue.labels ?? []).map((l) => String(l?.name ?? l).toLowerCase());
const causeOf = (issue) => BUG_CAUSES.find((c) => labelNames(issue).some((name) => name.includes(c.id)))?.id ?? null;
const isBug = (issue) => labelNames(issue).includes('bug') || causeOf(issue) !== null;

const after = (iso, since) => !since || Date.parse(iso ?? '') > since;

/**
 * Review wait, merged spend and bug causes for the current slice, each from its source or null with the reason.
 * Only records dated after the current round started count (record.pastSlices). A pull request belongs to the
 * slice when it holds a commit Playout's build made this round, else when it names the feature id; a merge commit
 * or closed bug issue when it names the feature id.
 */
function deliveryFor(row, { github = NOT_READ, merges = null } = {}) {
  const names = namer(row.id);
  const ok = github.state === 'ok';
  const since = row.roundSince;
  const built = (pull) => (pull.commits ?? []).some((c) => row.buildCommits.some((sha) => String(c?.oid ?? '').startsWith(sha)));
  const latest = (list) => list.sort((a, b) => String(a.mergedAt).localeCompare(String(b.mergedAt))).at(-1) ?? null;
  const merged = ok ? (github.pulls ?? []).filter((p) => p.mergedAt && after(p.mergedAt, since)) : [];
  const pull = latest(merged.filter(built)) ?? latest(merged.filter((p) => names(p.headRefName, p.title, p.body)));
  const merge = pull ? null : (merges ?? []).find((m) => after(m.at, since) && names(m.message)) ?? null;
  const round = since ? ' this round' : '';
  const capped = (what) => (github.capped?.includes(what) ? ` (only the latest ${github.limit} ${what} were read)` : '');
  const noPull = `No pull request merged${round} names ${row.id}${capped('pull requests')}`;
  const nothing = ok ? `${noPull}${merges ? ', nor does a merge commit' : ''}`
    : merges ? `${github.note}, and no merge commit${round} names ${row.id}` : github.note;

  const reviewWait = pull
    ? { value: formatWait(Date.parse(pull.mergedAt) - Date.parse(pull.createdAt)), note: `PR #${pull.number} opened ${String(pull.createdAt).slice(0, 10)}, merged ${String(pull.mergedAt).slice(0, 10)}`, url: /^https:\/\//.test(pull.url ?? '') ? pull.url : null }
    : { value: null, note: ok ? noPull : github.note };

  const mergedBy = pull ? `merged in PR #${pull.number}` : merge ? `merged in commit ${merge.sha.slice(0, 7)}` : null;
  const spend = formatSpend(row.roundSpendUsd);
  const mergedSpend = !mergedBy
    ? { value: null, note: nothing }
    : spend
      ? { value: spend, note: `Playout run records${round}, ${mergedBy}` }
      : { value: null, note: `No run costs recorded${round}, ${mergedBy}` };

  const bugs = ok ? (github.issues ?? []).filter((i) => isBug(i) && after(i.createdAt ?? i.closedAt, since) && names(i.title, i.body)) : [];
  const counts = [...BUG_CAUSES.map((c) => ({ id: c.id, short: c.short })), { id: null, short: 'Cause not set' }]
    .map((c) => ({ ...c, count: bugs.filter((i) => causeOf(i) === c.id).length }))
    .filter((c) => c.count);
  const bugCauses = bugs.length
    ? { value: `${bugs.length} ${bugs.length === 1 ? 'bug' : 'bugs'}`, note: counts.map((c) => `${c.short} ${c.count}`).join(' · '), causes: counts, issues: bugs.map((i) => ({ number: i.number, cause: causeOf(i) })) }
    : { value: null, note: ok ? `No closed bug issue${round ? ' opened this round' : ''} names ${row.id}${capped('issues')}` : github.note };

  return { merged: Boolean(mergedBy), reviewWait, mergedSpend, bugCauses };
}

/** Median of a list of finite numbers, or null when empty. */
export function median(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : round((sorted[mid - 1] + sorted[mid]) / 2);
}

/** Short unit formatting matching the prototype ("6.5 d", "4 pts"). */
export function shortAmount(n, unit = 'days') {
  if (!Number.isFinite(n)) return null;
  const value = round(n);
  if (unit === 'days') return `${value} d`;
  if (unit === 'points') return `${value} pts`;
  return `${value} ${value === 1 ? unit.replace(/s$/, '') : unit}`;
}

/** Dollars rounded to whole dollars above $10, or two decimals below. */
export function formatSpend(usd) {
  if (!Number.isFinite(usd) || usd <= 0) return null;
  return usd >= 10 ? `$${Math.round(usd)}` : `$${usd.toFixed(2)}`;
}

function sumSpend(record, metrics = []) {
  const fromRuns = (record.runs ?? []).reduce((sum, run) => sum + (Number.isFinite(run?.cost_usd) ? run.cost_usd : 0), 0);
  const fromMetrics = (metrics ?? []).reduce((sum, entry) => sum + (Number.isFinite(entry?.cost_usd) ? entry.cost_usd : 0), 0);
  return round(fromRuns || fromMetrics);
}

function summarizeFeature({ id, record, log = [], metrics = [] }, settings = {}) {
  const effective = R.settingsForSlice(record, settings);
  const decisions = R.allDecisions(record);
  const path = R.path(record);
  const hasDecisions = decisions.length > 0 && path.length > 0;
  const allDecided = hasDecisions && path.every((d) => Boolean(record.choices?.[d.id]));
  const totals = hasDecisions ? R.totals(record, effective) : null;
  const slice2Count = hasDecisions ? R.scenarios(record, 2).length : 0;
  const ready = hasDecisions ? R.readyCheck(record, effective).every((l) => l.pass) : false;

  const handoffLines = log.filter((line) => line.op === 'hand-off');
  const sendBackLines = log.filter((line) => line.op === 'return-for-revision');
  const questionLines = log.filter((line) => line.op === 'order-state' && line.args?.state === 'question');

  const handoff = record.handoff ?? null;
  const handedOffAt = handoff?.at ?? handoffLines.at(-1)?.at ?? null;
  const handedOff = Boolean(handoff);
  const accepted = Boolean(handoff?.accepted);
  const released = Boolean(handoff?.released);
  const everHandedOff = handedOff || handoffLines.length > 0;
  const sendBacks = sendBackLines.length;
  const reviewed = accepted || sendBacks > 0;
  const firstTime = accepted ? sendBacks === 0 : sendBacks > 0 ? false : null;

  const size = allDecided || everHandedOff ? (totals?.slice1 ?? handoffLines.at(-1)?.args?.size ?? null) : null;
  const limit = totals?.allowance ?? effective.allowance?.n ?? null;
  const unit = totals?.unit ?? effective.unit ?? 'days';
  const over = Number.isFinite(size) && Number.isFinite(limit) ? Math.max(0, round(size - limit)) : 0;

  // Every exception stays as history, each with the slice it was granted for. Only the current slice's own count for
  // its bar: the record holds them (a reopen clears them), and R.sliceExceptions tells which slice each one is for.
  const entry = (x) => ({
    featureId: id, featureTitle: record.title || id, by: x.by, at: x.at, why: x.why, over: x.over ?? null,
    slice: x.slice ?? R.sliceAt(record, x.at),
  });
  // Over the limit, an exception counts only when it covers how far over the slice is, as for the ready check.
  const withExceptions = { ...record, exceptions: record.exceptions ?? [] };
  const exceptions = withExceptions.exceptions.map(entry);
  const sliceExceptions = R.sliceExceptions(withExceptions).map(entry);
  const hasException = over > 0 ? Boolean(R.exceptionFor(withExceptions, over)) : sliceExceptions.length > 0;
  const spendUsd = sumSpend(record, metrics);
  // The current slice is round pastSlices + 1; its delivery counts only what came after that round started.
  const sliceN = (record.pastSlices?.length ?? 0) + 1;
  const roundSince = roundStart(record);
  const inRound = (list) => (Array.isArray(list) ? list : []).filter((x) => inSlice(record, x?.at));
  const roundSpendUsd = roundSince ? sumSpend({ runs: sliceRuns(record) }, inRound(metrics)) : spendUsd;
  const buildCommits = inRound(record.buildCommits).map((c) => c.sha).filter((sha) => typeof sha === 'string' && sha.length >= 7);

  let status = 'brief';
  if (accepted) status = 'accepted';
  else if (released) status = 'released';
  else if (handedOff) status = 'handed-off';
  else if (sendBacks > 0) status = 'sent-back';
  else if (allDecided && ready) status = 'ready';
  else if (allDecided) status = 'in-scope';
  else if (hasDecisions || record.stage?.facts) status = 'deciding';

  const ruleDate = settings.allowance?.default ? null : settings.allowance?.on ?? null;
  const sortAt = handedOffAt ?? record.updated ?? record.created ?? '';
  const beforeRules = Boolean(ruleDate && handedOffAt && handedOffAt.slice(0, 10) < ruleDate);

  return {
    id,
    title: record.title || id,
    sliceLabel: `${sliceN} of ${sliceN + (slice2Count ? 1 : 0)}`,
    size,
    limit,
    unit,
    over,
    hasException,
    exceptions,
    sliceExceptions,
    handedOff,
    handedOffAt,
    handedOffBy: handoff?.by ?? handoffLines.at(-1)?.by ?? null,
    everHandedOff,
    accepted,
    acceptedAt: handoff?.accepted?.at ?? null,
    acceptedBy: handoff?.accepted?.by ?? null,
    released,
    sendBacks,
    sendBackEntries: sendBackLines.map((line) => ({
      featureId: id, featureTitle: record.title || id, by: line.by, at: line.at, why: line.args?.why ?? '',
    })),
    reviewed,
    firstTime,
    questions: questionLines.length,
    spendUsd,
    roundSpendUsd,
    roundSince,
    buildCommits,
    measure: R.measure(record),
    status,
    beforeRules,
    sortAt,
    updated: record.updated ?? record.created ?? '',
  };
}

/**
 * Computes the project Outcomes summary from real feature records and logs.
 * Keeps Playout-known figures separate from fields that need a tracker or source control.
 */
export function computeOutcomes({ projectId, projectName, settings = {}, features = [], evidence = {} }) {
  const unit = settings.unit ?? 'days';
  const limit = settings.allowance?.n ?? null;
  const rows = features
    .map((item) => summarizeFeature(item, settings))
    .map((row) => {
      const delivery = deliveryFor(row, evidence);
      return { ...row, delivery, shipped: row.everHandedOff || delivery.merged };
    })
    .sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
  const github = evidence.github ?? NOT_READ;

  // Chart bars: oldest first, every slice that has a size (handed off or decided).
  const bars = [...rows]
    .filter((r) => Number.isFinite(r.size))
    .sort((a, b) => {
      if (a.handedOff !== b.handedOff) return a.handedOff ? -1 : 1;
      return String(a.sortAt).localeCompare(String(b.sortAt));
    })
    .map((r) => ({
      id: r.id,
      title: r.title,
      size: r.size,
      limit: r.limit ?? limit,
      handedOff: r.handedOff,
      over: r.over > 0,
      hasException: r.hasException,
      beforeRules: r.beforeRules,
    }));

  const handedOffRows = rows.filter((r) => r.everHandedOff);
  const sizedForMedian = handedOffRows.length ? handedOffRows : rows.filter((r) => Number.isFinite(r.size));
  const medianSize = median(sizedForMedian.map((r) => r.size));
  const reviewedRows = rows.filter((r) => r.reviewed);
  const firstTimeCount = reviewedRows.filter((r) => r.firstTime === true).length;
  const totalSendBacks = rows.reduce((sum, r) => sum + r.sendBacks, 0);
  const exceptions = rows.flatMap((r) => r.exceptions).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const sendBacks = rows.flatMap((r) => r.sendBackEntries).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const spendRows = rows.filter((r) => r.spendUsd > 0);
  const avgSpend = spendRows.length ? round(spendRows.reduce((sum, r) => sum + r.spendUsd, 0) / spendRows.length) : null;
  // Slices over the limit without an exception of their own that covers it, as the chart draws them (PL-245).
  const overWithout = rows.filter((r) => r.over > 0 && !r.hasException).length;
  const exceptionsSub = overWithout ? `${overWithout} ${overWithout === 1 ? 'slice' : 'slices'} went over without an exception`
    : exceptions.length ? `${exceptions.length} granted by engineering` : 'Every slice inside the limit';

  const tiles = [
    {
      id: 'handed-off',
      value: String(handedOffRows.length),
      label: 'Slices handed off',
      sub: rows.length ? `of ${rows.length} ${rows.length === 1 ? 'feature' : 'features'} in this project` : 'No features yet',
    },
    {
      id: 'median-size',
      value: shortAmount(medianSize, unit) ?? '–',
      label: 'Median slice size',
      sub: limit !== null ? `Limit: ${limit} ${unit}${handedOffRows.length ? '' : ' (not handed off yet)'}` : 'No slice limit set',
    },
    {
      id: 'first-time',
      value: reviewedRows.length ? `${firstTimeCount} of ${reviewedRows.length}` : '–',
      label: 'Accepted first time',
      sub: reviewedRows.length
        ? (totalSendBacks ? `${totalSendBacks} ${totalSendBacks === 1 ? 'send-back' : 'send-backs'} logged` : 'None sent back')
        : 'Waiting for first engineering review',
    },
    {
      id: 'spend',
      value: formatSpend(avgSpend) ?? String(exceptions.length),
      label: formatSpend(avgSpend) ? 'Agent spend per slice' : 'Limit exceptions',
      sub: formatSpend(avgSpend)
        ? `From ${spendRows.length} ${spendRows.length === 1 ? 'feature' : 'features'} with run costs`
        : exceptionsSub,
    },
  ];

  // Each bug issue counts once, on the first slice it names, even when it names several.
  const bugIssues = new Map();
  for (const r of rows) for (const i of r.delivery.bugCauses.issues ?? []) if (!bugIssues.has(i.number)) bugIssues.set(i.number, { ...i, before: r.beforeRules });

  const rulesOnIndex = bars.findIndex((b) => !b.beforeRules);
  const hasBeforeAndAfter = rulesOnIndex > 0 && rulesOnIndex < bars.length;

  return {
    projectId,
    projectName,
    unit,
    limit,
    allowanceOn: settings.allowance?.default ? null : settings.allowance?.on ?? null,
    tiles,
    chart: {
      bars,
      limit,
      unit,
      rulesOnIndex: hasBeforeAndAfter ? rulesOnIndex : null,
    },
    slices: rows,
    exceptions,
    sendBacks,
    bugs: github.state === 'ok'
      ? BUG_CAUSES.map((c) => {
        const count = (when) => [...bugIssues.values()].filter((i) => i.cause === c.id && i.before === when).length;
        return { ...c, before: count(true), after: count(false) };
      })
      : BUG_CAUSES,
    integrations: { tracker: github.state === 'ok', sourceControl: github.state === 'ok' || Boolean(evidence.merges), note: github.note, capped: github.capped ?? [], limit: github.limit ?? null },
  };
}
