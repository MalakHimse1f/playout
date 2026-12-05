// Project-level sizing summary, calibration samples, and estimate-vs-actual tracking (SPEC.md section 19).
// Reads finished work order measurements and frozen hand-off estimates from feature records on disk.

import {
  SIZING_METHOD,
  SIZING_NOTES,
  buildsAndConfigurations,
  calibrate,
  featureComparison,
  hitRate,
  isAgentTime,
  pastComparisons,
  modelFamily,
  recordOrderSamples,
} from '../core/sizing.js';
import { sliceNumber } from '../core/record.js';
import { listFeatures, readProject, readRecord } from './store.js';

/**
 * Each deeper estimate of a feature (its agent time, the actual's measure) beside what its slice took, once the slice has measured usage: the current
 * slice's from featureComparison, an earlier one's as `pastSlices` kept it when the next round started.
 */
export function deeperRows(record, cmp = featureComparison(record)) {
  const slice = sliceNumber(record);
  return (record.deeperEstimates ?? []).map((e) => {
    const past = record.pastSlices?.[e.slice - 1]?.actual;
    const actual = e.slice === slice ? (cmp?.actualMinutes != null ? cmp : null)
      : past?.minutes != null ? { actualMinutes: past.minutes, actualTokens: past.tokens, tokensUnknown: past.tokens == null, costUsd: past.costUsd ?? null, complete: true } : null;
    return {
      featureId: record.id,
      title: record.title,
      agents: e.agents,
      at: e.at,
      minutes: e.minutes,
      wall: e.wall ?? null,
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
      // Each slice before this round counts as a finished feature of its own.
      features.push(...pastComparisons(record));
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
