import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import {
  registerRenderExtension, renderBacklog, renderBrief, renderFeature, renderOrder, renderSpec, unregisterRenderExtension,
} from '../../src/core/render.js';
import { STAGES } from '../../src/core/shapes.js';
import {
  checkStage, registerShapeExtension, registerStageCheck, stageShape, unregisterShapeExtension, unregisterStageCheck, validate,
} from '../../src/core/validate.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));
const at = '2026-12-04T09:00:00Z';
const product = { by: 'Lane', seat: 'product', at };
const eng = { by: 'Morgan', seat: 'engineering', at };

test('old-record and old hand-off fixtures behave identically and never inherit live project changes', () => {
  const legacyDraft = load('habit-record');
  const legacyHandoff = load('legacy-v1-handoff');
  const originalProject = load('habit-project');

  assert.equal(legacyHandoff.handoff.snapshot, undefined);
  assert.equal(R.briefMode(legacyDraft), 'standard');
  assert.equal(R.briefOrigin(legacyDraft), null);
  assert.deepEqual(R.engineeringRefs(legacyDraft), []);
  assert.deepEqual(R.approvedDepartures(legacyDraft), []);
  assert.deepEqual(R.actualsFor(legacyDraft), []);
  assert.deepEqual(R.askProposals(legacyDraft), []);
  assert.deepEqual(R.surfaceInstances(legacyDraft), []);
  assert.equal(R.profileReference(legacyDraft, originalProject), null);
  assert.equal(R.priceScaleFor(legacyDraft, originalProject), null);
  assert.deepEqual(R.effectiveSteps(legacyDraft, originalProject), originalProject.playbook.steps);

  const baselineSpec = renderSpec(legacyHandoff, originalProject);
  const baselineFeature = renderFeature(legacyHandoff, originalProject);
  const baselineOrder = renderOrder(legacyHandoff, originalProject, 'history');
  const baselineBacklog = renderBacklog(legacyHandoff, originalProject);
  const baselineBrief = renderBrief(legacyHandoff, originalProject);
  const baselineTotals = R.totals(legacyHandoff, originalProject);
  const baselineReady = R.readyCheck(legacyHandoff, originalProject);

  // Mutate the live project: new profile, new scale, new allowance, new template, new kit pins.
  const driftedProject = {
    ...structuredClone(originalProject),
    unit: 'points',
    allowance: { n: 2, by: 'Morgan', on: '2026-12-10', route: 'words', basis: 'Tighter slices.' },
    profileRef: { v: 1, digest: 'live-profile-999', capturedAt: '2026-12-10T00:00:00Z' },
    kitPins: { devices: { id: 'fold-v2', digest: 'dev-999' } },
    playbook: {
      ...originalProject.playbook,
      template: 'ears',
      words: { slice: 'increment', 'work order': 'ticket' },
      scale: { id: 'tshirt', rev: '2', baseUnit: 'points', bands: [{ label: 'S', max: 2 }, { label: 'M', max: 4 }] },
    },
  };

  assert.equal(renderSpec(legacyHandoff, driftedProject), baselineSpec);
  assert.equal(renderFeature(legacyHandoff, driftedProject), baselineFeature);
  assert.equal(renderOrder(legacyHandoff, driftedProject, 'history'), baselineOrder);
  assert.deepEqual(renderBacklog(legacyHandoff, driftedProject), baselineBacklog);
  assert.equal(renderBrief(legacyHandoff, driftedProject), baselineBrief);
  assert.deepEqual(R.totals(legacyHandoff, driftedProject), baselineTotals);
  assert.deepEqual(R.readyCheck(legacyHandoff, driftedProject), baselineReady);

  // Old hand-offs never silently attach today's profile, scale, or kit pins.
  assert.equal(R.profileReference(legacyHandoff, driftedProject), null);
  assert.equal(R.priceScaleFor(legacyHandoff, driftedProject), null);
  assert.deepEqual(R.kitDigests(legacyHandoff, driftedProject), {});

  const compatSnap = R.handoffSnapshot(legacyHandoff);
  assert.equal(compatSnap.v, R.HANDOFF_SNAPSHOT_VERSION);
  assert.equal(compatSnap.legacy, true);
  assert.equal(compatSnap.specVersion, legacyHandoff.handoff.version);
  assert.equal(compatSnap.pricing.allowance, 10);
  assert.equal(compatSnap.pricing.unit, 'days');
  assert.equal(compatSnap.pricing.scale, null);

  // Even a minimal pre-policy hand-off keeps working cleanly.
  const bareHandoff = { ...structuredClone(legacyHandoff), handoff: { by: 'Lane', at: '2026-12-03T12:00:00Z', version: legacyHandoff.handoff.version, accepted: null } };
  assert.equal(R.handoffSnapshot(bareHandoff).legacy, true);
  assert.equal(R.profileReference(bareHandoff, driftedProject), null);
});

test('handOff freezes a versioned snapshot of playbook, profile, kits, price scale, and engineering refs', () => {
  const scale = { id: 'tshirt', rev: '1', baseUnit: 'points', bands: [{ label: 'XS', max: 1 }, { label: 'S', max: 2 }, { label: 'M', max: 4 }, { label: 'L', max: 8 }, { label: 'XL', max: 13 }] };
  const project = {
    ...load('habit-project'),
    unit: 'points',
    allowance: { n: 8, by: 'Morgan', on: '2026-12-03', route: 'words', basis: 'Standard L slice.' },
    profileRef: { v: 1, digest: 'prof-abc', capturedAt: at, used: { WeeklyChart: 'h1' } },
    kitPins: { surfaces: { id: 'ios-widgets', digest: 'surf-1' } },
    playbook: { ...load('habit-project').playbook, scale },
  };
  const draft = {
    ...load('habit-record'),
    kitPin: { id: 'swiftui', digest: 'comp-1' },
    engineeringRefs: [
      { id: 'eng-1', question: 'Background refresh?', decisions: ['history'], scenarios: ['history'], owner: 'Morgan', link: 'docs/adr/0012.md', status: 'decided', effects: [{ kind: 'none' }], created: product, decided: eng },
    ],
  };

  const handed = R.handOff(draft, product, project).record;
  const snap = R.handoffSnapshot(handed);
  assert.equal(snap.v, 1);
  assert.equal(snap.legacy, undefined);
  assert.equal(snap.specVersion, handed.handoff.version);
  assert.equal(snap.profile.digest, 'prof-abc');
  assert.deepEqual(snap.kits, { components: { id: 'swiftui', digest: 'comp-1' }, surfaces: { id: 'ios-widgets', digest: 'surf-1' } });
  assert.deepEqual(snap.pricing.scale, scale);
  assert.equal(snap.engineeringRefs.length, 1);
  assert.equal(snap.engineeringRefs[0].id, 'eng-1');
  assert.equal(snap.groundFooting, draft.stage.ground.footing_line);

  // Live project changes afterwards do not alter frozen selectors, unless ignoreFrozenPolicy is set for simulation.
  const newerProject = {
    ...structuredClone(project),
    allowance: { n: 20, by: 'Morgan', on: '2026-12-20', route: 'words', basis: 'Bigger.' },
    playbook: { ...project.playbook, template: 'story', scale: { id: 'tshirt', rev: '2', baseUnit: 'points', bands: [{ label: 'S', max: 5 }] } },
  };
  assert.equal(R.priceScaleFor(handed, newerProject).rev, '1');
  assert.equal(R.totals(handed, newerProject).allowance, 8);
  assert.equal(R.effectivePolicy(handed, newerProject).source, 'handoff-snapshot');

  const simPolicy = R.effectivePolicy(handed, newerProject, { ignoreFrozenPolicy: true });
  assert.equal(simPolicy.source, 'override');
  assert.equal(simPolicy.playbook.template, 'story');
  assert.equal(R.totals(handed, newerProject, { ignoreFrozenPolicy: true }).allowance, 20);
});

test('pure selectors handle price scales, single-slice mode, screenless skipWhen, departures, and engineering holds', () => {
  const scale = { id: 'tshirt', rev: '1', baseUnit: 'points', bands: [{ label: 'XS', max: 1 }, { label: 'S', max: 2 }, { label: 'M', max: 4 }, { label: 'L', max: 8 }, { label: 'XL', max: 13 }] };
  assert.equal(R.formatSize(4, { unit: 'points', scale }), 'M');
  assert.equal(R.formatSize(9, { unit: 'points', scale }), 'XL');
  assert.equal(R.formatSize(15, { unit: 'points', scale }), 'Over XL (15 points)');

  // Single-scenario mode skips Scope while keeping Research and Decide.
  const single = R.newRecord({ id: 'fix-1', title: 'Fix', brief: 'Fix revocation.', size: 'fix', mode: 'single', origin: { feature: 'habit', version: 'v1', order: 'wo-1' }, at, by: 'Lane' }).record;
  assert.equal(R.briefMode(single), 'single');
  assert.deepEqual(R.briefOrigin(single), { feature: 'habit', version: 'v1', order: 'wo-1' });
  assert.ok(!R.effectiveSteps(single, load('habit-project')).includes('scope'));

  // skipWhen screenless keeps Layout before decisions exist, and skips it only for screenless slices.
  const projSkip = { ...load('habit-project'), playbook: { ...load('habit-project').playbook, skipWhen: [{ step: 'layout', when: 'screenless' }] } };
  assert.ok(R.effectiveSteps(single, projSkip).includes('layout'), 'before decisions exist, layout stays pending');
  const screenSlice = load('habit-record');
  assert.ok(R.effectiveSteps(screenSlice, projSkip).includes('layout'), 'slice with screens keeps layout');
  const systemOnly = structuredClone(screenSlice);
  systemOnly.stage.decisions.decisions = systemOnly.stage.decisions.decisions.filter((d) => d.kind === 'system');
  systemOnly.stage.decisions.settled = [];
  assert.ok(!R.effectiveSteps(systemOnly, projSkip).includes('layout'), 'screenless slice skips layout');

  // Approved departures cannot remove Research or Decide.
  const departed = { ...structuredClone(screenSlice), departures: [{ id: 'dep-1', step: 'decide', scope: 'slice-1', reason: 'Try skip', status: 'approved' }, { id: 'dep-2', step: 'layout', scope: 'slice-1', reason: 'No visual change', status: 'approved' }] };
  const steps = R.effectiveSteps(departed, load('habit-project'));
  assert.ok(steps.includes('decide'), 'guarantee: decide cannot be removed');
  assert.ok(!steps.includes('layout'), 'permitted departure skips layout');

  // Engineering holds check open refs on chosen slice-1 options.
  const withHold = {
    ...structuredClone(screenSlice),
    engineeringRefs: [{ id: 'eng-1', question: 'Background refresh?', decisions: ['history'], options: ['history/month'], scenarios: ['history'], status: 'open', created: product }],
  };
  assert.equal(R.openEngineeringHolds(withHold, load('habit-project')).length, 1);
  assert.equal(R.openEngineeringHolds(withHold, { ...load('habit-project'), playbook: { ...load('habit-project').playbook, holdOpenEngineering: false } }).length, 0);
  const movedToSlice2 = R.setSlice(withHold, 'history', 2, product).record;
  assert.equal(R.openEngineeringHolds(movedToSlice2, load('habit-project')).length, 0);

  // Actuals selector filters out superseded entries.
  const withActuals = {
    ...structuredClone(screenSlice),
    actuals: [
      { id: 'a1', releaseId: 'r1', amount: 3, unit: 'points', shipDate: '2026-12-05', evidence: 'First' },
      { id: 'a2', releaseId: 'r1', amount: 4, unit: 'points', shipDate: '2026-12-06', evidence: 'Corrected', supersedes: 'a1' },
    ],
  };
  assert.deepEqual(R.actualsFor(withActuals, 'r1').map((a) => a.id), ['a2']);
});

test('deferFact sets assumed with deferred origin, passes continue check, and holds hand-off', () => {
  const draft = load('habit-record');
  delete draft.facts.audience;
  const deferred = R.deferFact(draft, 'audience', product);
  assert.equal(deferred.record.facts.audience.state, 'assumed');
  assert.equal(deferred.record.facts.audience.origin, 'deferred');
  assert.equal(deferred.record.facts.audience.by, 'Lane');
  assert.equal(deferred.log.op, 'defer-fact');
  assert.equal(R.factsReadyToContinue(deferred.record).ok, true);
  assert.equal(R.factsConfirmedForRelease(deferred.record).ok, false);
  assert.match(R.footingLine(deferred.record), /1 fact is assumed/);
  assert.match(renderSpec(deferred.record, load('habit-project')), /assumed \(deferred by Lane\), not yet confirmed/);

  // Cannot hand off while assumed.
  assert.throws(() => R.handOff(deferred.record, product, load('habit-project')), /Facts confirmed/);

  // Cannot defer when every answer needs unpriced engineering work.
  const blocked = structuredClone(draft);
  blocked.stage.facts.facts[0].answers.forEach((a) => { a.needs_eng = true; });
  assert.throws(() => R.deferFact(blocked, 'audience', product), /Ask engineering to price it/);

  // Agent cannot call deferFact.
  assert.throws(() => R.deferFact(draft, 'audience', { by: 'agent', seat: 'agent', at }), /Only product or engineering/);
});

test('recordFingerprint is deterministic and key-order independent', () => {
  const a = { b: 2, a: { y: 1, x: [3, 4] } };
  const b = { a: { x: [3, 4], y: 1 }, b: 2 };
  assert.equal(R.recordFingerprint(a), R.recordFingerprint(b));
  assert.equal(R.recordFingerprint(a).length, 16);
  assert.notEqual(R.recordFingerprint(a), R.recordFingerprint({ ...a, b: 3 }));
});

test('core registration seams (readyCheck, policyAdapter, render, shapes, validate) work cleanly and unregister', () => {
  const record = load('habit-record');
  const project = load('habit-project');

  R.registerReadyCheck('test-ext', () => [{ id: 'ext-check', label: 'Extra check', pass: false, detail: 'Missing slot' }]);
  R.registerPolicyAdapter('test-policy', {
    checkSettle: (rec, comment) => {
      if (comment.backedIdentity?.product && comment.backedIdentity.product === comment.backedIdentity.engineering) {
        return 'Distinct people must back both seats.';
      }
      return null;
    },
  });
  registerRenderExtension('test-render', {
    specBlocks: () => '## Extension block\n\nRendered via seam.',
    backlogFields: () => ({ extension_tag: 'ok' }),
  });
  registerShapeExtension('research', 'test-shape', { 'ext_refs?': ['string'] });
  registerStageCheck('research', 'test-check', (report, out) => {
    if (out.ext_refs?.includes('bad')) report('ext_refs', 'contains bad ref');
  });

  try {
    const checks = R.readyCheck(record, project);
    assert.ok(checks.some((l) => l.id === 'ext-check' && !l.pass));

    // Distinct-identity settle guard through policy adapter seam.
    const c = R.comment(record, { on: { kind: 'decision', ref: 'history' }, kind: 'scope', text: 'Check' }, product).record;
    const b1 = R.back(c, 'c1', 'keep', { ...product, identity: 'owner:same' }).record;
    const b2 = R.back(b1, 'c1', 'keep', { ...eng, identity: 'owner:same' }).record;
    assert.throws(() => R.settle(b2, 'c1', product), /Distinct people/);

    assert.match(renderSpec(record, project), /## Extension block/);
    assert.equal(renderBacklog(record, project).extension_tag, 'ok');

    // Optional shape extension & semantic stage check.
    const sampleResearch = { ...record.stage.research, ext_refs: ['bad'] };
    assert.equal(validate(stageShape('research'), sampleResearch).ok, true);
    assert.ok(checkStage('research', sampleResearch, { project }).some((e) => e.path === 'ext_refs'));

    // Rejects non-optional shape extensions.
    assert.throws(() => registerShapeExtension('research', 'bad', { required: 'string' }), /optional/);

    // Optional Cost.signature and STAGES.ask.proposal validate cleanly while legacy Ask stays valid.
    const askLegacy = { answer: 'Yes.', per_target: [{ target: 'iphone', name: 'WidgetKit', exists: true, shows: 'Summary', taps: 'Open app', updates: 'Timeline', needs: [] }, { target: 'duo', name: 'WidgetKit', exists: true, shows: 'Summary', taps: 'Open app', updates: 'Timeline', needs: [] }], adds: [], sources: [], footing: 'assumed', notes: [] };
    assert.equal(validate(STAGES.ask, askLegacy).ok, true);
    const askWithProposal = {
      ...askLegacy,
      proposal: {
        id: 'prop-1', subject: 'surface', key: 'weekly-widget',
        targets: [{ target: 'iphone', minOS: 'iOS 27', support: 'available', name: 'WidgetKit', forms: ['small'], needs: ['Widget extension'], sources: [], footing: 'assumed' }],
        additions: [{ key: 'widget-ext', title: 'Add weekly widget', cost: { n: 2, lo: 2, hi: 4, basis: 'First widget extension', signature: { work: 'widget-surface', component: 'sdk', newInfra: true, targetFamilies: 1 } } }],
      },
    };
    assert.equal(validate(STAGES.ask, askWithProposal).ok, true);
  } finally {
    R.unregisterReadyCheck('test-ext');
    R.unregisterPolicyAdapter('test-policy');
    unregisterRenderExtension('test-render');
    unregisterShapeExtension('research', 'test-shape');
    unregisterStageCheck('research', 'test-check');
  }
});
