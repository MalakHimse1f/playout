// Project-level sizing summary, calibration samples, and estimate-vs-actual tracking (SPEC.md section 19).
// Reads finished work order measurements and frozen hand-off estimates from feature records on disk.

import {
  SIZING_METHOD,
  SIZING_NOTES,
  buildsAndConfigurations,
  calibrate,
  hitRate,
  isAgentTime,
  measuredTokens,
  modelFamily,
} from '../core/sizing.js';
import { sliceNumber } from '../core/record.js';
import { listFeatures, readProject, readRecord } from './store.js';

const round = (n) => Math.round(n * 100) / 100;

/** Extracts normalized finished work order samples from one feature record. */
export function recordOrderSamples(record, fallbackBuild = null) {
  const fromLog = Array.isArray(record?.sizingRuns) ? record.sizingRuns : [];
  const seen = new Set();
  const list = [];
  const push = (item) => {
    if (!item || !Number.isFinite(item.minutes)) return;
    const key = `${item.orderId ?? ''}|${item.at ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    list.push({
      featureId: record.id,
      featureTitle: record.title,
      orderId: item.orderId ?? null,
      at: item.at ?? record.updated ?? '',
      method: item.method ?? SIZING_METHOD,
      kind: item.kind === 'layout' ? 'layout' : 'behavior',
      build: item.build ?? fallbackBuild,
      model: item.model ?? null,
      provider: item.provider ?? null,
      minutes: item.minutes,
      tokens: item.tokens === 'unknown' || !Number.isFinite(item.tokens) || item.tokens <= 0 ? null : item.tokens,
      tokensUnknown: item.tokens === 'unknown' || !Number.isFinite(item.tokens) || item.tokens <= 0,
      ...(typeof item.cost_usd === 'number' ? { cost_usd: item.cost_usd } : {}),
      ok: true,
    });
  };
  for (const item of fromLog) push(item);
  for (const [orderId, entry] of Object.entries(record?.orders ?? {})) {
    if (entry?.state === 'done' && entry.actual) push({ orderId, ...entry.actual });
  }
  return list;
}

/** Compares a feature's frozen hand-off estimate against its recorded run/order actuals, if any. */
export function featureComparison(record) {
  const frozen = record?.handoff?.snapshot?.sizing ?? null;
  if (!frozen) return null;
  const planOrders = record?.stage?.plan?.orders ?? [];
  const totalOrders = planOrders.length;
  const doneOrders = planOrders.filter((o) => record?.orders?.[o.id]?.state === 'done').length;
  const orderSamples = recordOrderSamples(record);
  const runs = Array.isArray(record?.runs) ? record.runs : [];
  const buildRuns = runs.filter((r) => r.stage === 'build' || r.stage === 'fix');
  const planRuns = runs.filter((r) => ['ground', 'research', 'facts', 'decisions', 'layout', 'plan'].includes(r.stage));

  const hasBuildData = orderSamples.length > 0 || buildRuns.length > 0;
  if (!hasBuildData) {
    return {
      featureId: record.id,
      title: record.title,
      handedOffAt: record.handoff.at ?? frozen.capturedAt ?? null,
      method: frozen.method ?? SIZING_METHOD,
      source: frozen.source ?? 'seed',
      model: frozen.model ?? null,
      counts: frozen.counts ?? null,
      estimatedMinutes: frozen.minutes ?? null,
      estimatedTokens: frozen.tokens ?? null,
      actualMinutes: null,
      actualTokens: null,
      tokensUnknown: false,
      costUsd: null,
      completedOrders: doneOrders,
      totalOrders,
      complete: false,
      inMinutesRange: null,
      inTokensRange: null,
    };
  }

  const orderMinutes = orderSamples.length
    ? orderSamples.reduce((acc, s) => acc + s.minutes, 0)
    : buildRuns.reduce((acc, r) => acc + ((r.ms ?? 0) / 60_000), 0);
  const planningMinutes = planRuns.reduce((acc, r) => acc + ((r.ms ?? 0) / 60_000), 0);
  const actualMinutes = round(orderMinutes + planningMinutes);

  const tokenSources = orderSamples.length
    ? orderSamples.map((s) => (s.tokensUnknown ? null : s.tokens))
    : buildRuns.map((r) => measuredTokens(r.usage));
  const planTokenSources = planRuns.map((r) => measuredTokens(r.usage));
  const allTokenSources = [...tokenSources, ...planTokenSources];
  const anyUnknown = allTokenSources.some((v) => v === null);
  const knownTokens = allTokenSources.filter((v) => v !== null);
  const actualTokens = !anyUnknown && knownTokens.length ? Math.round(knownTokens.reduce((a, b) => a + b, 0)) : null;

  const reportedCosts = [
    ...orderSamples.map((s) => s.cost_usd),
    ...planRuns.map((r) => r.cost_usd),
  ].filter((c) => typeof c === 'number');
  const costUsd = reportedCosts.length ? Math.round(reportedCosts.reduce((a, b) => a + b, 0) * 10000) / 10000 : null;

  const complete = totalOrders > 0 ? doneOrders >= totalOrders : orderSamples.length > 0;
  const estMin = frozen.minutes ?? null;
  const estTok = frozen.tokens ?? null;
  const inMinutesRange = complete && estMin ? actualMinutes >= estMin.lo && actualMinutes <= estMin.hi : null;
  const inTokensRange = complete && estTok && actualTokens !== null
    ? actualTokens >= estTok.lo && actualTokens <= estTok.hi
    : null;

  return {
    featureId: record.id,
    title: record.title,
    handedOffAt: record.handoff.at ?? frozen.capturedAt ?? null,
    method: frozen.method ?? SIZING_METHOD,
    source: frozen.source ?? 'seed',
    model: frozen.model ?? null,
    counts: frozen.counts ?? null,
    estimatedMinutes: estMin,
    estimatedTokens: estTok,
    actualMinutes,
    actualTokens,
    tokensUnknown: anyUnknown || knownTokens.length === 0,
    costUsd,
    completedOrders: doneOrders,
    totalOrders,
    complete,
    inMinutesRange,
    inTokensRange,
  };
}

/**
 * Each deeper estimate of a feature beside what its slice took (featureComparison), once the slice has measured
 * usage. An estimate made for an earlier slice keeps no actuals here: the current ones are another slice's.
 */
export function deeperRows(record, cmp = featureComparison(record)) {
  const slice = sliceNumber(record);
  return (record.deeperEstimates ?? []).map((e) => {
    const actual = e.slice === slice && cmp?.actualMinutes != null ? cmp : null;
    return {
      featureId: record.id,
      title: record.title,
      agents: e.agents,
      at: e.at,
      minutes: e.minutes,
      tokens: e.tokens,
      basis: e.basis,
      actualMinutes: actual?.actualMinutes ?? null,
      actualTokens: actual?.actualTokens ?? null,
      tokensUnknown: Boolean(actual?.tokensUnknown),
      costUsd: actual?.costUsd ?? null,
      complete: Boolean(actual?.complete),
    };
  });
}

/**
 * Computes the project's live sizing report: builds/configurations from targets,
 * calibration state (seed vs measured at 5, last 20 window), estimate-vs-actual comparisons,
 * hit rates, and plain-English assumptions.
 */
export function projectSizing(dir) {
  const project = readProject(dir);
  const settings = project.settings ?? {};
  const targetSummary = buildsAndConfigurations(settings.targets ?? []);
  const primaryBuild = targetSummary.byBuild[0]?.id ?? null;
  const buildModel = settings.routing?.build?.model ?? settings.routing?.default?.model ?? 'default';

  const samples = [];
  const features = [];
  const estimates = [];
  for (const entry of listFeatures(dir)) {
    try {
      const record = readRecord(dir, entry.id);
      samples.push(...recordOrderSamples(record, primaryBuild));
      const cmp = featureComparison(record);
      if (cmp) features.push(cmp);
      estimates.push(...deeperRows(record, cmp));
    } catch {
      // skip unreadable feature records
    }
  }

  samples.sort((a, b) => String(a.at).localeCompare(String(b.at)));

  const behavior = calibrate(samples, { model: buildModel, build: primaryBuild, kind: 'behavior' });
  const layout = calibrate(samples, { model: buildModel, build: primaryBuild, kind: 'layout' });

  const finishedFeatures = features.filter((f) => f.complete);
  const minutesHit = hitRate(finishedFeatures.map((f) => ({ estimated: f.estimatedMinutes, actual: f.actualMinutes })));
  const tokensHit = hitRate(finishedFeatures.map((f) => ({ estimated: f.estimatedTokens, actual: f.actualTokens })));

  // Also track order-level hit rate against the behavior calibration range when no full slices have finished yet.
  const orderMinutesHit = hitRate(
    samples
      .filter((s) => s.kind === 'behavior' && modelFamily(s.model) === behavior.model)
      .map((s) => ({ estimated: behavior.minutes, actual: s.minutes })),
  );

  return {
    method: SIZING_METHOD,
    unit: settings.unit ?? 'days',
    agentTime: isAgentTime(settings),
    model: modelFamily(buildModel),
    rawModel: buildModel,
    targets: targetSummary,
    calibration: {
      behavior,
      layout,
    },
    samples,
    features,
    estimates,
    hitRate: {
      minutes: minutesHit,
      tokens: tokensHit,
      orders: orderMinutesHit,
    },
    notes: SIZING_NOTES,
  };
}
