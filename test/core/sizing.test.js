import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import { renderSpec } from '../../src/core/render.js';
import { featureBuildSummary } from '../../src/core/targets.js';
import { defaultSettings } from '../../src/server/store.js';
import { buildPrompt } from '../../src/server/prompt.js';
import {
  AGENT_TIME_UNIT,
  BASELINE_CONFIGS,
  CALIBRATION_MIN,
  CALIBRATION_WINDOW,
  DUO_SIX_CONFIGS,
  OPTION_WEIGHTS,
  SIZING_METHOD,
  buildsAndConfigurations,
  buildOfTarget,
  calibrate,
  classifyOrderKind,
  estimateOption,
  estimateSlice,
  formatMinutes,
  formatMinutesRange,
  formatTokenRange,
  formatTokens,
  hitRate,
  isAgentTime,
  measuredTokens,
  modelFamily,
  optionWeight,
} from '../../src/core/sizing.js';

test('SPEC example 1: 12 scenarios, 16 screens, 3 configurations lands at about 56 min', () => {
  const targets = [
    { id: 'iphone', states: ['portrait'] },
    { id: 'duo', states: ['closed', 'open-landscape'] },
  ];
  const est = estimateSlice({ scenarios: 12, screens: 16, targets, model: 'sonnet' });
  assert.equal(est.method, SIZING_METHOD);
  assert.equal(est.source, 'seed');
  assert.equal(est.counts.builds, 1);
  assert.equal(est.counts.configurations, 3);
  assert.equal(est.counts.extraLayouts, 0);
  assert.equal(est.counts.screenshots, 48);
  assert.equal(est.minutes.n, 56.2);
  assert.equal(formatMinutes(est.minutes.n, { about: true }), 'about 56 min');
  // Tokens: 0.3M + 1 * (13 * 0.5M) = 6.8M for sonnet
  assert.equal(est.tokens.n, 6_800_000);
  assert.ok(est.tokens.lo < est.tokens.n && est.tokens.n < est.tokens.hi);
});

test('SPEC example 2: 12 scenarios, 16 screens, iPhone plus six iPhone Duo configurations (7 total) lands around 1h 34m', () => {
  assert.equal(DUO_SIX_CONFIGS.length, 6);
  const targets = [
    { id: 'iphone', states: ['portrait'] },
    { id: 'duo', states: [...DUO_SIX_CONFIGS] },
  ];
  const est = estimateSlice({ scenarios: 12, screens: 16, targets, model: 'haiku' });
  assert.equal(est.counts.builds, 1);
  assert.equal(est.counts.configurations, 7);
  assert.equal(est.counts.extraLayouts, 16 * (7 - BASELINE_CONFIGS));
  assert.equal(est.counts.screenshots, 112);
  // 8 + (13 * 3.4 + 64 * 0.5) + (112 * 5 / 60) = 8 + 44.2 + 32 + 9.333... = 93.53 min
  assert.ok(Math.abs(est.minutes.n - 93.53) < 0.05, `expected ~93.53, got ${est.minutes.n}`);
  assert.equal(formatMinutes(est.minutes.n, { about: true }), 'about 1h 34m');
  // Tokens (haiku): 0.3M + (13 * 0.8M + 64 * 0.1M) = 0.3 + 10.4 + 6.4 = 17.1M
  assert.equal(est.tokens.n, 17_100_000);
  assert.ok(est.assumptions.some((a) => /Extra layouts/.test(a)));
});

test('builds group SwiftUI targets together and separate Android and Web builds', () => {
  assert.equal(buildOfTarget('iphone').id, 'swiftui');
  assert.equal(buildOfTarget('ipad').id, 'swiftui');
  assert.equal(buildOfTarget('duo').id, 'swiftui');
  assert.equal(buildOfTarget('android-fold').id, 'android');
  assert.equal(buildOfTarget('web').id, 'web');

  const appleOnly = buildsAndConfigurations([
    { id: 'iphone', states: ['portrait'] },
    { id: 'ipad', states: ['portrait', 'landscape'] },
    { id: 'duo', states: [...DUO_SIX_CONFIGS] },
  ]);
  assert.equal(appleOnly.builds, 1);
  assert.equal(appleOnly.configurations, 9);

  const multi = buildsAndConfigurations([
    { id: 'iphone', states: ['portrait'] },
    { id: 'duo', states: ['closed', 'open-landscape'] },
    { id: 'android-fold', states: ['closed', 'open'] },
    { id: 'web', states: ['phone', 'laptop'] },
  ]);
  assert.equal(multi.builds, 3);
  assert.equal(multi.configurations, 7);

  const singleBuild = estimateSlice({
    scenarios: 6,
    screens: 6,
    targets: [{ id: 'iphone', states: ['portrait'] }, { id: 'duo', states: ['closed', 'open-landscape'] }],
  });
  const twoBuilds = estimateSlice({
    scenarios: 6,
    screens: 6,
    targets: [
      { id: 'iphone', states: ['portrait'] },
      { id: 'duo', states: ['closed', 'open-landscape'] },
      { id: 'android-fold', states: ['closed', 'open', 'tabletop'] },
    ],
  });
  assert.equal(twoBuilds.counts.builds, 2);
  // Second build doubles order work (apart from planning) plus its screenshots.
  assert.ok(twoBuilds.minutes.n > singleBuild.minutes.n * 1.5);
  assert.ok(twoBuilds.assumptions.some((a) => /Additional builds/.test(a)));
});

test('small, normal, and large option weights scale option and slice estimates', () => {
  assert.deepEqual(OPTION_WEIGHTS, { small: 0.7, normal: 1, large: 1.6 });
  assert.equal(optionWeight({ cost: { size: 'small' } }), 0.7);
  assert.equal(optionWeight({ cost: { size: 'large' } }), 1.6);
  assert.equal(optionWeight({ cost: { n: 2 } }), 1);

  const small = estimateOption({ size: 'small', builds: 1, model: 'sonnet' });
  const normal = estimateOption({ size: 'normal', builds: 1, model: 'sonnet' });
  const large = estimateOption({ size: 'large', builds: 1, model: 'sonnet' });
  assert.ok(small.minutes.n < normal.minutes.n && normal.minutes.n < large.minutes.n);
  assert.equal(small.minutes.n, 2.38);
  assert.equal(normal.minutes.n, 3.4);
  assert.equal(large.minutes.n, 5.44);

  const sliceNormal = estimateSlice({ scenarios: 3, scenarioWeights: [1, 1, 1], screens: 3, configurations: 3, builds: 1 });
  const sliceLarge = estimateSlice({ scenarios: 3, scenarioWeights: [1.6, 1.6, 1.6], screens: 3, configurations: 3, builds: 1 });
  assert.ok(sliceLarge.minutes.n > sliceNormal.minutes.n);
});

test('calibration stays on seed until 5 comparable orders, switches at 5, and windows to last 20', () => {
  const mk = (i, minutes, tokens, over = {}) => ({
    at: `2026-12-01T00:${String(i).padStart(2, '0')}:00Z`,
    model: 'claude-haiku-4-5',
    build: 'swiftui',
    kind: 'behavior',
    ok: true,
    minutes,
    tokens,
    ...over,
  });

  // 4 samples -> still seed
  const four = [mk(1, 5, 900_000), mk(2, 6, 950_000), mk(3, 7, 1_000_000), mk(4, 8, 1_050_000)];
  const cal4 = calibrate(four, { model: 'haiku', build: 'swiftui', kind: 'behavior' });
  assert.equal(cal4.source, 'seed');
  assert.equal(cal4.tokensSource, 'seed');
  assert.equal(cal4.sampleCount, 4);
  assert.equal(cal4.needed, CALIBRATION_MIN);
  assert.equal(cal4.minutes.n, 3.4);

  // 5 samples -> switches to measured median and 20th-80th range
  const five = [...four, mk(5, 9, 1_100_000)];
  const cal5 = calibrate(five, { model: 'haiku', build: 'swiftui', kind: 'behavior' });
  assert.equal(cal5.source, 'measured');
  assert.equal(cal5.tokensSource, 'measured');
  assert.equal(cal5.sampleCount, 5);
  assert.equal(cal5.minutes.n, 7);
  assert.equal(cal5.tokens.n, 1_000_000);

  // Different model / build / kind do not pollute calibration
  const mixed = [
    ...four,
    mk(5, 20, 2_000_000, { model: 'sonnet' }),
    mk(6, 20, 2_000_000, { build: 'android' }),
    mk(7, 20, 2_000_000, { kind: 'layout' }),
    mk(8, 20, 2_000_000, { ok: false }),
  ];
  const calMixed = calibrate(mixed, { model: 'haiku', build: 'swiftui', kind: 'behavior' });
  assert.equal(calMixed.source, 'seed');
  assert.equal(calMixed.sampleCount, 4);

  // Window of last 20 ignores older outliers
  const many = [
    ...Array.from({ length: 10 }, (_, i) => mk(i, 50, 9_000_000)),
    ...Array.from({ length: CALIBRATION_WINDOW }, (_, i) => mk(i + 20, 4, 600_000)),
  ];
  const cal20 = calibrate(many, { model: 'haiku', build: 'swiftui', kind: 'behavior' });
  assert.equal(cal20.source, 'measured');
  assert.equal(cal20.sampleCount, CALIBRATION_WINDOW);
  assert.equal(cal20.minutes.n, 4);
  assert.equal(cal20.tokens.n, 600_000);
});

test('unknown tokens are recorded as null (never 0) and keep token calibration on seed until 5 known runs', () => {
  assert.equal(measuredTokens(null), null);
  assert.equal(measuredTokens({}), null);
  assert.equal(measuredTokens({ input: 0, output: 0, total: 0 }), null);
  assert.equal(measuredTokens({ input: 100, output: 50, total: 0 }), 150);
  assert.equal(measuredTokens({ total: 420_000 }), 420_000);
  assert.equal(formatTokens(null), 'unknown');
  assert.equal(formatTokens(0), 'unknown');

  const noTokenSamples = Array.from({ length: 6 }, (_, i) => ({
    at: `2026-12-01T00:0${i}:00Z`,
    model: 'sonnet',
    build: 'swiftui',
    kind: 'behavior',
    ok: true,
    minutes: 5,
    tokens: null,
  }));
  const cal = calibrate(noTokenSamples, { model: 'sonnet', build: 'swiftui', kind: 'behavior' });
  assert.equal(cal.source, 'measured');
  assert.equal(cal.minutes.n, 5);
  assert.equal(cal.tokensSource, 'seed');
  assert.equal(cal.unknownTokensCount, 6);
  assert.equal(cal.tokens.n, 500_000);
});

test('hitRate counts actuals inside the estimated range and skips unknown actuals', () => {
  assert.deepEqual(hitRate([]), { total: 0, hits: 0, rate: null });
  const r = hitRate([
    { estimated: { lo: 40, hi: 70 }, actual: 55 },
    { estimated: { lo: 40, hi: 70 }, actual: 40 },
    { estimated: { lo: 40, hi: 70 }, actual: 85 },
    { estimated: { lo: 40, hi: 70 }, actual: null },
  ]);
  assert.deepEqual(r, { total: 3, hits: 2, rate: 67 });
});

test('helpers identify agent-time unit, model families, order kinds, and format plain English', () => {
  assert.equal(isAgentTime(AGENT_TIME_UNIT), true);
  assert.equal(isAgentTime({ unit: 'agent-time' }), true);
  assert.equal(isAgentTime({ unit: 'days' }), false);
  assert.equal(isAgentTime({}), false);

  assert.equal(modelFamily('claude-sonnet-4-6'), 'sonnet');
  assert.equal(modelFamily('haiku'), 'haiku');
  assert.equal(classifyOrderKind({ work_kind: 'layout', title: 'Anything' }), 'layout');
  assert.equal(classifyOrderKind({ title: 'Adapt tabletop and book mode poses', goal: 'Layout for foldable configurations' }), 'layout');
  assert.equal(classifyOrderKind({ title: 'Save check-in history', scenario: 'check-in' }), 'behavior');

  assert.equal(formatMinutes(56.2, { about: true }), 'about 56 min');
  assert.equal(formatMinutes(60), '1h');
  assert.equal(formatMinutesRange({ lo: 40, hi: 55 }), '40 to 55 min');
  assert.equal(formatMinutesRange({ lo: 44.5, hi: 67.9 }), '45 min to 1h 8m');
  assert.equal(formatTokenRange({ lo: 500_000, hi: 800_000 }), '500k to 800k tokens');
  assert.equal(formatTokenRange({ lo: 6_800_000, hi: 11_200_000 }), '6.8M to 11.2M tokens');
});

test('new projects default to agent time while legacy days projects stay unchanged', async () => {
  const fresh = defaultSettings({ name: 'Fresh App' });
  assert.equal(fresh.unit, AGENT_TIME_UNIT);
  assert.equal(fresh.allowance.n, 60);

  const habitProject = JSON.parse(readFileSync(new URL('./fixtures/habit-project.json', import.meta.url), 'utf8'));
  const habitRecord = JSON.parse(readFileSync(new URL('./fixtures/habit-record.json', import.meta.url), 'utf8'));

  // Legacy days project stays unchanged
  const legacyTotals = R.totals(habitRecord, habitProject);
  assert.deepEqual(legacyTotals, { slice1: 8, slice2: 0, allowance: 10, unit: 'days', over: 0, settled: 0.5 });
  assert.equal(legacyTotals.sizing, undefined);
  assert.match(renderSpec(habitRecord, habitProject), /8 of 10 days/);

  // Same record under agent-time sizing computes one agent's time + token range from targets
  const agentProject = {
    ...habitProject,
    unit: AGENT_TIME_UNIT,
    allowance: { n: 60, by: 'Lane', on: '2026-12-03', route: 'words', basis: 'One hour of one agent.' },
    targets: [
      { id: 'iphone', states: ['portrait'] },
      { id: 'duo', states: [...DUO_SIX_CONFIGS] },
    ],
  };
  const summary = featureBuildSummary(habitRecord, agentProject, R.effects);
  assert.equal(summary.builds, 1);
  assert.equal(summary.configurations, 7);

  const agentTotals = R.totals(habitRecord, agentProject);
  assert.equal(agentTotals.unit, AGENT_TIME_UNIT);
  assert.ok(agentTotals.sizing);
  assert.equal(agentTotals.sizing.counts.builds, 1);
  assert.equal(agentTotals.sizing.counts.configurations, 7);
  assert.ok(agentTotals.slice1 > 0);
  assert.match(renderSpec(habitRecord, agentProject), /about .*\(.*tokens\) of 1h/);

  // Prompt asks for small/normal/large under agent-time, and days under legacy days
  const projectObj = (settings) => ({ dir: '.', name: 'Habit', settings, projectMd: '# Habit', teamMd: '# Rules', repoDir: null });
  const agentPrompt = await buildPrompt('decisions', { project: projectObj(agentProject), record: habitRecord });
  assert.match(agentPrompt.prompt, /"option_sizes":\["small","normal","large"\]/);
  const legacyPrompt = await buildPrompt('decisions', { project: projectObj(habitProject), record: habitRecord });
  assert.match(legacyPrompt.prompt, /"unit":"days"/);
  assert.doesNotMatch(legacyPrompt.prompt, /option_sizes/);
});
