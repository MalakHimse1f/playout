// Outcomes for a project (SPEC.md 7.7, 7.9, 12.1; prototype lines 2593-2613).
// Pure: computes everything Playout knows by itself from feature records, logs and runs,
// and keeps what needs a tracker or source control clearly separate.

import * as R from './record.js';

const round = (n) => Math.round(n * 100) / 100;

/** Closed bug causes traced back to the spec (SPEC.md 7.9, 12.1; prototype line 2595). */
export const BUG_CAUSES = [
  { id: 'build-missed', cause: 'The build missed a written scenario', before: null, after: null, next: 'Fixed in the tracker. The spec was right' },
  { id: 'spec-gap', cause: 'Spec gap: a state nobody decided', before: null, after: null, next: 'Comes back to Playout as one decision' },
  { id: 'wrong-decision', cause: 'The decision was wrong', before: null, after: null, next: 'The decision reopens, with its record' },
];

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
  const exceptionLines = log.filter((line) => line.op === 'exception');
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

  const exceptions = (record.exceptions ?? []).map((x) => ({
    featureId: id, featureTitle: record.title || id, by: x.by, at: x.at, why: x.why, over: x.over ?? null,
  }));
  const hasException = exceptions.length > 0 || exceptionLines.length > 0;
  const spendUsd = sumSpend(record, metrics);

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
    sliceLabel: `1 of ${slice2Count ? 2 : 1}`,
    size,
    limit,
    unit,
    over,
    hasException,
    exceptions,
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
export function computeOutcomes({ projectId, projectName, settings = {}, features = [] }) {
  const unit = settings.unit ?? 'days';
  const limit = settings.allowance?.n ?? null;
  const rows = features
    .map((item) => summarizeFeature(item, settings))
    .sort((a, b) => String(b.updated).localeCompare(String(a.updated)));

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
        : exceptions.length ? `${exceptions.length} granted by engineering` : 'Every slice inside the limit',
    },
  ];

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
    bugs: BUG_CAUSES,
    integrations: { tracker: false, sourceControl: false },
  };
}
