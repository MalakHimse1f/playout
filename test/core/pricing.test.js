import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import {
  DEFAULT_TSHIRT_SCALE,
  UNKNOWN,
  applyRefreshedEstimateOp,
  buildPriceBasis,
  buildPricingIndex,
  canonicalSignatureId,
  derivePricingView,
  deriveWorkSignature,
  describeSignature,
  effectiveOptionCost,
  isKnownSignature,
  isOrdinalUnitName,
  isScaleCompatible,
  normalizeSignature,
  recordActualOp,
  scaleSummaryFor,
  snapToScale,
  suggestOptionPrice,
  sumOnScale,
  validateImportedOutcomes,
  validateScale,
} from '../../src/core/pricing.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));
const product = (at = '2026-12-01T10:00:00Z') => ({ by: 'Lane', seat: 'product', at });
const eng = (by = 'Morgan', at = '2026-12-02T10:00:00Z') => ({ by, seat: 'engineering', at });

function makeSignedFeature(id, title, { work, component = 'sdk', newInfra = false, cost = 2, unit = 'points', scale = null } = {}) {
  const base = load('habit-record');
  const rec = structuredClone(base);
  rec.id = id;
  rec.title = title;
  rec.handoff = null;
  rec.prices = {};
  rec.actuals = [];
  rec.stage.decisions.decisions = [rec.stage.decisions.decisions[0]];
  rec.stage.decisions.decisions[0].id = 'perm';
  rec.stage.decisions.decisions[0].title = 'Permission flow';
  rec.stage.decisions.decisions[0].options = [
    {
      ...rec.stage.decisions.decisions[0].options[0],
      id: 'sdk-opt',
      name: 'Use system flow',
      thin: true,
      flags: newInfra ? ['new-infrastructure'] : [],
      cost: {
        n: cost,
        lo: cost,
        hi: cost + 1,
        basis: 'Permission prompt and fallback',
        ...(work ? { signature: { work, component, newInfra, targetFamilies: 1, customLayouts: 0, newFilesBand: '1-2' } } : {}),
      },
    },
  ];
  rec.choices = { perm: { option: 'sdk-opt', by: 'Lane', at: '2026-12-01T09:00:00Z' } };
  rec.stage.decisions.settled = [];
  rec.stage.layout.screens = [rec.stage.layout.screens[0]];
  rec.stage.layout.screens[0].scenarios = ['perm'];
  rec.stage.plan.orders = [{
    ...rec.stage.plan.orders[0],
    id: 'wo-1',
    title: 'Implement permission flow',
    scenario: 'perm',
    est: cost,
    touches: ['Sources/Permissions.swift'],
  }];
  const proj = {
    ...load('habit-project'),
    unit,
    allowance: { n: 8, by: 'Morgan', on: '2026-12-01', route: 'words', basis: 'Standard slice.' },
    playbook: {
      ...load('habit-project').playbook,
      signoff: [],
      ...(scale ? { scale } : {}),
    },
  };
  return { record: rec, project: proj };
}

test('T-shirt scale validates bounds, rejects ordinal-only units, and sums numerically before banding', () => {
  assert.equal(isOrdinalUnitName('shirts'), true);
  assert.equal(isOrdinalUnitName('t-shirts'), true);
  assert.equal(isOrdinalUnitName('points'), false);

  const valid = validateScale(DEFAULT_TSHIRT_SCALE, 'points');
  assert.equal(valid.ok, true);
  assert.equal(valid.scale.id, 'tshirt');
  assert.equal(valid.scale.bands.length, 5);

  const badUnit = validateScale({ ...DEFAULT_TSHIRT_SCALE, baseUnit: 'shirts' }, 'shirts');
  assert.equal(badUnit.ok, false);
  assert.match(badUnit.errors.join(' '), /cannot be a numeric base unit/i);

  const badOrder = validateScale({
    id: 'bad', rev: '1', baseUnit: 'points',
    bands: [{ label: 'S', max: 4 }, { label: 'M', max: 2 }],
  }, 'points');
  assert.equal(badOrder.ok, false);

  // S + S = M (4)
  const ss = sumOnScale(['S', 'S'], { unit: 'points', scale: DEFAULT_TSHIRT_SCALE, allowance: 'L' });
  assert.equal(ss.total, 4);
  assert.equal(ss.label, 'M');
  assert.equal(ss.over, 0);
  assert.equal(ss.summaryLabel, 'M of L');

  // L + XS = XL (9) and exceeds an L (8) allowance
  const lxs = sumOnScale(['L', 'XS'], { unit: 'points', scale: DEFAULT_TSHIRT_SCALE, allowance: 'L' });
  assert.equal(lxs.total, 9);
  assert.equal(lxs.label, 'XL');
  assert.equal(lxs.over, 1);
  assert.equal(lxs.summaryLabel, 'XL of L');

  // Above XL: Over XL (15 points)
  const huge = sumOnScale(['XL', 'S'], { unit: 'points', scale: DEFAULT_TSHIRT_SCALE, allowance: 'L' });
  assert.equal(huge.total, 15);
  assert.equal(huge.label, 'Over XL (15 points)');
  assert.equal(huge.over, 7);

  // Snapping floors at 0 and snaps to declared scale bands
  assert.equal(snapToScale(-2, DEFAULT_TSHIRT_SCALE), 0);
  assert.equal(snapToScale(3, DEFAULT_TSHIRT_SCALE), 4);
  assert.equal(snapToScale(15, DEFAULT_TSHIRT_SCALE), 15);

  // Compatibility excludes changed scale revisions or units
  assert.equal(isScaleCompatible(
    { unit: 'points', scaleId: 'tshirt', scaleRev: '1' },
    { unit: 'points', scaleId: 'tshirt', scaleRev: '1' },
  ), true);
  assert.equal(isScaleCompatible(
    { unit: 'points', scaleId: 'tshirt', scaleRev: '1' },
    { unit: 'points', scaleId: 'tshirt', scaleRev: '2' },
  ), false);
  assert.equal(isScaleCompatible(
    { unit: 'points', scaleId: 'tshirt', scaleRev: '1' },
    { unit: 'days', scaleId: 'tshirt', scaleRev: '1' },
  ), false);
  assert.equal(isScaleCompatible(
    { unit: 'points', scaleId: 'tshirt', scaleRev: '1' },
    { unit: 'points', scaleId: null, scaleRev: null },
  ), false);
});

test('work signatures normalize missing inputs to unknown, derive counts from evidence, and deduplicate price basis', () => {
  const unknown = normalizeSignature({});
  assert.equal(unknown.work, UNKNOWN);
  assert.equal(isKnownSignature(unknown), false);
  assert.equal(canonicalSignatureId(unknown), null);

  const { record, project } = makeSignedFeature('cam', 'Camera import', { work: 'permission-flow', newInfra: true });
  const dec = record.stage.decisions.decisions[0];
  const opt = dec.options[0];
  const derived = deriveWorkSignature(record, dec, opt, project);
  assert.equal(derived.work, 'permission-flow');
  assert.equal(derived.newInfra, true);
  assert.equal(derived.targetFamilies, 1);
  assert.equal(derived.newFilesBand, '1-2');
  assert.match(describeSignature(derived), /permission flow/);

  // Deduplicates additive costs so the same work is never added twice.
  const basis = buildPriceBasis({
    base: 2,
    additives: [
      { key: 'target:duo', label: 'extra target Duo', cost: 1 },
      { key: 'target:duo', label: 'extra target Duo duplicate', cost: 1 },
      { key: 'custom:chart', label: 'custom chart', cost: 1.5 },
    ],
    filesCount: 3,
    newFilesCount: 2,
    statesCount: 2,
    targetFamilies: 2,
    nearestExample: { featureTitle: 'Camera import', planned: 3, actual: 4, unit: 'points' },
  });
  assert.equal(basis.additives.length, 2);
  assert.equal(basis.total, 4.5);
  assert.match(basis.summary, /Like Camera import: planned 3, took 4 points/);
});

test('reprice + shipped actuals adjust matching features once, respect direct reprice, and keep mixed/missing visible', () => {
  // Feature 1: Camera import (estimated 2, repriced by Morgan to 3, handed off at 3, shipped actual 4)
  const f1 = makeSignedFeature('camera-import', 'Camera import', { work: 'permission-flow', cost: 2 });
  const repriced = R.reprice(f1.record, 'perm', 'sdk-opt', 3, 'Includes revocation state.', eng('Morgan', '2026-12-01T12:00:00Z'));
  const handed1 = R.handOff(repriced.record, product('2026-12-01T14:00:00Z'), f1.project);
  const actual1 = recordActualOp(
    handed1.record,
    handed1.record.handoff.version,
    null,
    4,
    'points',
    '2026-12-04',
    'Shipped order WO-09 with revocation edge case.',
    eng('Morgan', '2026-12-04T15:00:00Z'),
    f1.project,
  );

  // Feature 2: Unrelated work signature (must stay untouched)
  const f2 = makeSignedFeature('export-csv', 'CSV export', { work: 'csv-export', cost: 2 });

  // Feature 3: Handed off with NO actual recorded yet (visible in missingActuals)
  const f3 = makeSignedFeature('photo-picker', 'Photo picker', { work: 'permission-flow', cost: 3 });
  const handed3 = R.handOff(f3.record, product('2026-12-03T10:00:00Z'), f3.project);

  // Feature 4: Mixed-work aggregate slice (2 scenarios) with slice-level actual of 10 (never allotted to single option)
  const f4base = load('habit-record');
  f4base.id = 'mixed-slice';
  f4base.title = 'Mixed slice';
  f4base.handoff = null;
  const f4proj = { ...f1.project, allowance: { n: 12, by: 'Morgan', on: '2026-12-01', route: 'words', basis: 'Big.' } };
  const handed4 = R.handOff(f4base, product('2026-12-02T10:00:00Z'), f4proj);
  const actual4 = recordActualOp(
    handed4.record,
    handed4.record.handoff.version,
    null,
    10,
    'points',
    '2026-12-05',
    'Whole mixed slice total.',
    eng('Morgan', '2026-12-05T10:00:00Z'),
    f4proj,
  );

  // Feature 5: New matching feature (Workout summary)
  const f5 = makeSignedFeature('workout-summary', 'Workout summary', { work: 'permission-flow', cost: 2 });

  // Case A: Index with Morgan's reprice only (before actual1)
  const indexBeforeActual = buildPricingIndex({
    projectId: 'strength',
    records: [repriced.record, f2.record, handed3.record, actual4.record],
    logsByFeature: { 'camera-import': [repriced.log] },
    settings: f1.project,
  });
  const dec5 = f5.record.stage.decisions.decisions[0];
  const opt5 = dec5.options[0];
  const sugBefore = suggestOptionPrice({ record: f5.record, decision: dec5, option: opt5, project: f5.project, index: indexBeforeActual });
  assert.equal(sugBefore.n, 3);
  assert.equal(sugBefore.reprice.by, 'Morgan');
  assert.equal(sugBefore.source, 'reprice');
  assert.equal(sugBefore.missingActuals.length, 1);
  assert.equal(sugBefore.missingActuals[0].featureId, 'photo-picker');
  assert.equal(sugBefore.mixedBundles.length, 1);
  assert.equal(sugBefore.mixedBundles[0].featureId, 'mixed-slice');

  // Case B: Index with Morgan's reprice + 3-planned/4-actual shipped example
  const indexAfterActual = buildPricingIndex({
    projectId: 'strength',
    records: [actual1.record, f2.record, handed3.record, actual4.record],
    logsByFeature: { 'camera-import': [repriced.log, actual1.log] },
    settings: f1.project,
  });
  const sugAfter = suggestOptionPrice({ record: f5.record, decision: dec5, option: opt5, project: f5.project, index: indexAfterActual });
  assert.equal(sugAfter.n, 4); // baseline 3 + residual (4 - 3) = 4, applied ONCE
  assert.equal(sugAfter.lo, 3);
  assert.equal(sugAfter.hi, 4);
  assert.equal(sugAfter.exampleCount, 1);
  assert.equal(sugAfter.examples[0].featureId, 'camera-import');
  assert.equal(sugAfter.confidence, 'high');

  // Unrelated work is untouched and marked low confidence
  const dec2 = f2.record.stage.decisions.decisions[0];
  const sugUnrelated = suggestOptionPrice({ record: f2.record, decision: dec2, option: dec2.options[0], project: f2.project, index: indexAfterActual });
  assert.equal(sugUnrelated.n, 2);
  assert.equal(sugUnrelated.confidence, 'low');
  assert.equal(sugUnrelated.examples.length, 0);

  // Unknown signature cannot match by accident
  const fUnknown = makeSignedFeature('mystery', 'Mystery', { work: null, cost: 2 });
  const decU = fUnknown.record.stage.decisions.decisions[0];
  const sugUnknown = suggestOptionPrice({ record: fUnknown.record, decision: decU, option: decU.options[0], project: fUnknown.project, index: indexAfterActual });
  assert.equal(sugUnknown.n, 2);
  assert.equal(sugUnknown.confidence, 'low');
  assert.equal(sugUnknown.reprice, null);

  // Refresh estimate freezes into record.pricing without touching agent output
  const refreshed = applyRefreshedEstimateOp(f5.record, 'perm', 'sdk-opt', sugAfter, eng('Morgan', '2026-12-06T10:00:00Z'));
  assert.equal(effectiveOptionCost(refreshed.record, dec5, opt5).n, 4);
  assert.equal(refreshed.record.stage.decisions.decisions[0].options[0].cost.n, 2);

  // Direct re-pricing on this feature wins over historical estimates
  const direct = R.reprice(refreshed.record, 'perm', 'sdk-opt', 5, 'Extra audit logging here.', eng('Morgan', '2026-12-06T12:00:00Z'));
  const sugDirect = suggestOptionPrice({ record: direct.record, decision: dec5, option: opt5, project: f5.project, index: indexAfterActual });
  assert.equal(sugDirect.source, 'direct-reprice');
  assert.equal(sugDirect.n, 5);
  assert.throws(() => applyRefreshedEstimateOp(direct.record, 'perm', 'sdk-opt', sugAfter, eng('Morgan', '2026-12-06T13:00:00Z')), /Direct engineering re-pricing/);
});

test('recordActual supports superseding receipts, rejects mismatched unit or unhanded-off record, and preserves old hand-offs on scale change', () => {
  const f1 = makeSignedFeature('cam', 'Camera import', { work: 'permission-flow', cost: 4, unit: 'points', scale: DEFAULT_TSHIRT_SCALE });
  assert.throws(() => recordActualOp(f1.record, 'v1', null, 4, 'points', '2026-12-04', 'Too early', eng(), f1.project), /handed-off/);

  const handed = R.handOff(f1.record, product('2026-12-01T14:00:00Z'), f1.project).record;
  assert.equal(scaleSummaryFor(handed, f1.project).summaryLabel, 'M of L');

  // Wrong unit refused
  assert.throws(() => recordActualOp(handed, handed.handoff.version, null, 4, 'days', '2026-12-04', 'Wrong unit', eng(), f1.project), /hand-off unit "points"/);

  // First actual recorded
  const first = recordActualOp(handed, handed.handoff.version, null, 4, 'points', '2026-12-04', 'Initial count', eng('Morgan', '2026-12-04T10:00:00Z'), f1.project).record;
  assert.equal(R.actualsFor(first).length, 1);
  assert.equal(R.actualsFor(first)[0].amount, 4);

  // Correction supersedes prior receipt
  const corrected = recordActualOp(first, handed.handoff.version, null, 6, 'points', '2026-12-05', 'Included follow-up fix', eng('Morgan', '2026-12-05T10:00:00Z'), f1.project).record;
  assert.equal(corrected.actuals.length, 2);
  assert.equal(R.actualsFor(corrected).length, 1);
  assert.equal(R.actualsFor(corrected)[0].amount, 6);
  assert.equal(R.actualsFor(corrected)[0].supersedes, 'act-1');

  // Changing project scale preserves old hand-off and excludes incompatible examples
  const newScale = { id: 'tshirt', rev: '2', baseUnit: 'points', bands: [{ label: 'S', max: 3 }, { label: 'L', max: 10 }] };
  const updatedProject = { ...f1.project, playbook: { ...f1.project.playbook, scale: newScale } };
  assert.equal(scaleSummaryFor(corrected, updatedProject).summaryLabel, 'M of L'); // old hand-off stays on rev 1!
  assert.equal(derivePricingView(corrected, updatedProject).scale.rev, '1');

  const fNew = makeSignedFeature('new-perm', 'New permission', { work: 'permission-flow', cost: 4, unit: 'points', scale: newScale });
  const index = buildPricingIndex({ projectId: 'p1', records: [corrected], logsByFeature: {}, settings: updatedProject });
  const decN = fNew.record.stage.decisions.decisions[0];
  const sug = suggestOptionPrice({ record: fNew.record, decision: decN, option: decN.options[0], project: updatedProject, index });
  assert.equal(sug.exampleCount, 0); // rev 1 example excluded under rev 2 scale!
  assert.equal(sug.confidence, 'low');
});

test('validateImportedOutcomes accepts bounded exports, keeps missing signals null, and blocks credentials or bad URLs', () => {
  const ok = validateImportedOutcomes({
    source: 'Jira + GitHub',
    items: [
      { externalId: 'ENG-10', title: 'Camera import', link: 'https://tracker.example/ENG-10', size: 4, unit: 'points', completedAt: '2026-12-01', acceptedFirstTime: true, waitDays: 1.5 },
      { externalId: 'ENG-11', title: 'Offline cache', size: 4, unit: 'points', completedAt: '2026-12-02', acceptedFirstTime: false },
    ],
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.items.length, 2);
  assert.equal(ok.items[1].waitDays, null);
  assert.equal(ok.items[1].reworked, null);
  assert.equal(ok.items[1].spill, null);

  const badSecret = validateImportedOutcomes({ api_key: 'sk-123', items: [{ externalId: 'X', size: 2, unit: 'points', completedAt: '2026-12-01' }] });
  assert.equal(badSecret.ok, false);
  assert.match(badSecret.errors[0], /credentials/i);

  const badUrl = validateImportedOutcomes({ items: [{ externalId: 'X', size: 2, unit: 'points', completedAt: '2026-12-01', link: 'javascript:alert(1)' }] });
  assert.equal(badUrl.ok, false);
  assert.match(badUrl.errors[0], /http or https/i);

  const badUnit = validateImportedOutcomes({ items: [{ externalId: 'X', size: 2, unit: 'shirts', completedAt: '2026-12-01' }] });
  assert.equal(badUnit.ok, false);
});
