import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import {
  registerRenderExtension, renderBacklog, renderBrief, renderOrder, renderSpec, unregisterRenderExtension,
} from '../../src/core/render.js';
import {
  PLAYBOOK_PRESETS,
  approveDeparture,
  backRole,
  changedPlaybookParts,
  checkPartOwnership,
  commentBackingSummary,
  createPortableBundle,
  diffPlaybooks,
  effectiveStepsAdapter,
  isScreenless,
  mapWorkOrders,
  pinPlaybook,
  playbookReadyChecks,
  registerPlaybookCore,
  requestDeparture,
  requiredBackingRoles,
  setSlotAnswer,
  simulatePlaybookTrial,
  unregisterPlaybookCore,
  validatePlaybook,
  validatePortableBundle,
} from '../../src/core/playbook-policy.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));
const at = '2026-12-04T10:00:00Z';
const lane = { by: 'Lane', seat: 'product', identity: 'owner:browser-lane', at };
const morgan = { by: 'Morgan', seat: 'engineering', identity: 'visitor:seat-morgan', at };
const sam = { by: 'Sam', seat: 'product', identity: 'visitor:seat-sam', at };

function withPlaybookCore(t) {
  registerPlaybookCore({
    registerReadyCheck: R.registerReadyCheck,
    registerPolicyAdapter: R.registerPolicyAdapter,
    registerRenderExtension,
  });
  t.after(() => unregisterPlaybookCore({
    unregisterReadyCheck: R.unregisterReadyCheck,
    unregisterPolicyAdapter: R.unregisterPolicyAdapter,
    unregisterRenderExtension,
  }));
}

test('slots, checklists, and length budget enforce exact scenario/reader failures while fix uses its own checklist', (t) => {
  withPlaybookCore(t);
  const project = structuredClone(load('habit-project'));
  project.playbook = {
    ...project.playbook,
    slots: [
      { id: 'event', label: 'Analytics event', level: 'scenario', sizes: ['feature'], readers: ['engineering'] },
    ],
    checklists: {
      fix: ['expected-result'],
      improvement: ['audience', 'expected-result'],
      feature: ['audience', 'outcome', 'failure-state'],
    },
    maxLines: { spec: 400, scenario: 40, width: 80, label: 'Standard budget' },
  };
  const draft = structuredClone(load('habit-record'));
  const firstScenario = R.scenarios(draft, 1)[0];

  // Missing required slot names the scenario and reader.
  const initialChecks = R.readyCheck(draft, project);
  const slotLine = initialChecks.find((l) => l.id === 'playbook-slots');
  assert.ok(slotLine, 'playbook-slots line emitted');
  assert.equal(slotLine.pass, false);
  assert.match(slotLine.detail, new RegExp(firstScenario.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(slotLine.detail, /Analytics event/);
  assert.match(slotLine.detail, /engineering/);

  // Blank value fails.
  assert.throws(
    () => setSlotAnswer(draft, { slot: 'event', scopeId: firstScenario.id, refKind: 'decision', refId: firstScenario.id, value: '   ' }, lane, project),
    /cannot be blank/i,
  );
  // Dangling decision reference fails.
  assert.throws(
    () => setSlotAnswer(draft, { slot: 'event', scopeId: firstScenario.id, refKind: 'decision', refId: 'does-not-exist', value: 'habit_logged' }, lane, project),
    /unknown decision/i,
  );
  // Dangling convention reference fails.
  assert.throws(
    () => setSlotAnswer(draft, { slot: 'event', scopeId: firstScenario.id, refKind: 'convention', refId: 'no-such-conv', value: 'standard_event' }, lane, project),
    /unknown convention/i,
  );

  // Fill every slice-1 scenario: mix of decision ref, valid convention ref, and justified N/A.
  const convId = draft.stage.ground.conventions[0].id;
  let filled = draft;
  const allS = R.scenarios(draft, 1);
  allS.forEach((s, idx) => {
    if (idx === 0) {
      filled = setSlotAnswer(filled, { slot: 'event', scopeId: s.id, refKind: 'decision', refId: s.id, value: 'habit_checked_off' }, lane, project).record;
    } else if (idx === 1) {
      filled = setSlotAnswer(filled, { slot: 'event', scopeId: s.id, refKind: 'convention', refId: convId, value: 'convention_event' }, lane, project).record;
    } else {
      filled = setSlotAnswer(filled, { slot: 'event', scopeId: s.id, refKind: 'na', naReason: 'Background sync has no user-triggered event.' }, lane, project).record;
    }
  });

  const afterFill = R.readyCheck(filled, project);
  assert.equal(afterFill.find((l) => l.id === 'playbook-slots').pass, true);
  assert.equal(afterFill.find((l) => l.id === 'playbook-checklist').pass, true);
  assert.equal(afterFill.find((l) => l.id === 'playbook-length').pass, true);

  // Spec renders filled slots and justified N/A cleanly.
  const specMd = renderSpec(filled, project);
  assert.match(specMd, /## Detail profile/);
  assert.match(specMd, /habit_checked_off/);
  assert.match(specMd, /Does not apply, because Background sync/);

  // Fix size uses its own checklist and does NOT demand feature-only analytics slot.
  const fixDraft = structuredClone(draft);
  fixDraft.brief.size = 'fix';
  const fixChecks = R.readyCheck(fixDraft, project);
  assert.equal(fixChecks.find((l) => l.id === 'playbook-slots'), undefined);
  assert.equal(fixChecks.find((l) => l.id === 'playbook-checklist').label, 'Fix checklist complete');
  assert.equal(fixChecks.find((l) => l.id === 'playbook-checklist').pass, true);

  // Over-length spec fails maxLines budget.
  const tightProject = { ...project, playbook: { ...project.playbook, maxLines: { spec: 12, width: 80, label: 'Tiny budget' } } };
  const tightChecks = R.readyCheck(filled, tightProject);
  const lenLine = tightChecks.find((l) => l.id === 'playbook-length');
  assert.equal(lenLine.pass, false);
  assert.match(lenLine.detail, /over Tiny budget/);
});

test('screenless skips Layout everywhere after Decide, restores on screen/surface, and departures enforce guarantees', (t) => {
  withPlaybookCore(t);
  const project = structuredClone(load('habit-project'));
  project.playbook = { ...project.playbook, skipWhen: [{ step: 'layout', when: 'screenless' }] };

  // Before decisions exist, screenless is unknown so Layout remains pending in steps.
  const fresh = R.newRecord({ id: 'api-job', title: 'Nightly rollup', brief: 'Roll up metrics.', at, by: 'Lane', seat: 'product' }).record;
  assert.equal(isScreenless(fresh), 'unknown');
  assert.ok(R.effectiveSteps(fresh, project).includes('layout'));

  // System-only decisions make slice screenless -> Layout skipped everywhere.
  const systemOnly = structuredClone(load('habit-record'));
  for (const d of systemOnly.stage.decisions.decisions) d.kind = 'system';
  systemOnly.stage.decisions.settled = [];
  assert.equal(isScreenless(systemOnly), true);
  assert.equal(R.effectiveSteps(systemOnly, project).includes('layout'), false);
  const ready = R.readyCheck(systemOnly, project);
  assert.equal(ready.find((l) => l.id === 'layout').pass, true);

  // Switching one decision back to screen restores Layout.
  const withScreen = structuredClone(systemOnly);
  withScreen.stage.decisions.decisions[0].kind = 'screen';
  assert.equal(isScreenless(withScreen), false);
  assert.ok(R.effectiveSteps(withScreen, project).includes('layout'));

  // Adding a surface instance also restores Layout.
  const withSurface = structuredClone(systemOnly);
  withSurface.surfaces = [{ id: 'surf-1', subjectId: 'cap-1', target: 'iphone', kitId: 'ios-widgets', digest: 'd1', form: 'small', state: 'default' }];
  assert.equal(isScreenless(withSurface), false);
  assert.ok(R.effectiveSteps(withSurface, project).includes('layout'));

  // Departure trying to remove Decide or Research is rejected with guarantee and alternative.
  assert.throws(
    () => requestDeparture(withScreen, { step: 'decide', reason: 'Move fast.' }, lane, project),
    /guarantee 1.*Instead:/i,
  );
  assert.throws(
    () => requestDeparture(withScreen, { step: 'research', reason: 'Already know.' }, lane, project),
    /guarantee 6.*Instead:/i,
  );
  assert.throws(
    () => requestDeparture(withScreen, { rule: 'two-backers', reason: 'Solo.' }, lane, project),
    /guarantee 5.*Instead:/i,
  );

  // Permitted departure (skip layout) needs two distinct humans and shows approver + reason on spec.
  let rec = requestDeparture(withScreen, { step: 'layout', scope: 'slice-1', reason: 'Reuses existing sheet.' }, lane, project).record;
  assert.ok(R.effectiveSteps(rec, project).includes('layout')); // still pending!
  rec = approveDeparture(rec, 'dep-1', 'approved', lane, project).record;
  assert.equal(rec.departures[0].status, 'pending');
  // Same identity switching seat to engineering is refused!
  assert.throws(
    () => approveDeparture(rec, 'dep-1', 'approved', { ...lane, seat: 'engineering', by: 'Other Name' }, project),
    /Waiting for a second person/i,
  );
  // Distinct human in engineering seat approves -> departure becomes active and appears on spec.
  rec = approveDeparture(rec, 'dep-1', 'approved', morgan, project).record;
  assert.equal(rec.departures[0].status, 'approved');
  assert.equal(R.effectiveSteps(rec, project).includes('layout'), false);
  const spec = renderSpec(rec, project);
  assert.match(spec, /## Playbook departures/);
  assert.match(spec, /Skip layout/);
  assert.match(spec, /Reuses existing sheet/);
  assert.match(spec, /Lane \(product\) and Morgan \(engineering\)/);
});

test('visual change requires Design backer and same identity under two names/seats cannot settle', (t) => {
  withPlaybookCore(t);
  const project = structuredClone(load('habit-project'));
  project.playbook = {
    ...project.playbook,
    backingRules: [{ id: 'visual-design', when: 'screen', roles: ['product', 'engineering', 'design'] }],
  };
  let rec = structuredClone(load('habit-record'));
  const screenDec = R.allDecisions(rec).find((d) => d.kind === 'screen');
  const altOpt = screenDec.options.find((o) => o.id !== rec.choices[screenDec.id].option).id;

  rec = R.comment(rec, { on: { kind: 'decision', ref: screenDec.id }, kind: 'style', text: 'Adjust layout.' }, lane).record;
  rec = R.addVersion(rec, 'c1', { id: 'v1', name: 'Switch option', kind: 'other-option', pick: altOpt, why: 'Cleaner flow.' }, lane).record;

  assert.deepEqual(requiredBackingRoles(rec, rec.comments[0], project).sort(), ['design', 'engineering', 'product']);

  // Lane backs as product.
  rec = R.back(rec, 'c1', 'v1', lane, project).record;

  // Lane switches seat and display name (same identity!) -> cannot supply engineering approval.
  assert.throws(
    () => R.back(rec, 'c1', 'v1', { by: 'Lane Renamed', seat: 'engineering', identity: lane.identity, at }, project),
    /Waiting for a second person/i,
  );

  // Morgan (distinct identity) backs as engineering, but Design is still missing -> cannot settle.
  rec = R.back(rec, 'c1', 'v1', morgan, project).record;
  assert.throws(
    () => R.settle(rec, 'c1', lane, project),
    /design/i,
  );

  // Unassigned person cannot back as design.
  assert.throws(
    () => backRole(rec, 'c1', 'design', 'v1', sam, project, []),
    /assigned the "design" backing role/i,
  );
  // Lane (even if assigned design) cannot supply design because Lane already backed product.
  assert.throws(
    () => backRole(rec, 'c1', 'design', 'v1', lane, project, ['design']),
    /Waiting for a second person/i,
  );

  // Sam (third distinct person with assigned design role) backs a DIFFERENT outcome ('keep') -> cannot settle.
  let mismatched = backRole(rec, 'c1', 'design', 'keep', sam, project, ['design']).record;
  assert.throws(() => R.settle(mismatched, 'c1', lane, project), /same outcome|Waiting for required backing/i);

  // Sam backs 'v1' -> all three distinct humans agree -> settles cleanly!
  rec = backRole(rec, 'c1', 'design', 'v1', sam, project, ['design']).record;
  const summary = commentBackingSummary(rec, rec.comments[0], project);
  assert.equal(summary.canSettle, true);
  rec = R.settle(rec, 'c1', lane, project).record;
  assert.equal(rec.comments[0].state, 'settled');
  assert.equal(rec.choices[screenDec.id].option, altOpt);
});

test('validatePlaybook rejects guarantee violations, unsafe outputs, and checks part ownership', () => {
  const badSteps = validatePlaybook({ steps: ['brief', 'research', 'spec'] });
  assert.equal(badSteps.ok, false);
  assert.equal(badSteps.errors[0].guarantee, 1);
  assert.ok(badSteps.errors[0].alternative);

  const badBackers = validatePlaybook({ backers: ['product'] });
  assert.equal(badBackers.ok, false);
  assert.equal(badBackers.errors[0].guarantee, 5);

  const badOutputs = validatePlaybook({
    outputs: {
      format: 'tracker-json',
      tracker: 'GitHub',
      url: 'https://api.github.com/repos/org/repo/issues',
      fields: { title: 'title', script: 'exec(rm -rf)' },
    },
  });
  assert.equal(badOutputs.ok, false);
  assert.ok(badOutputs.errors.some((e) => /never accepts a URL|command|script/i.test(e.msg)));
  assert.ok(badOutputs.errors.some((e) => /not allowed/i.test(e.msg)));

  // Part ownership checks
  const before = { playbook: { steps: ['brief', 'research', 'decide', 'scope', 'layout', 'spec', 'backlog'], facts: ['audience'], slots: [] } };
  const afterEng = { playbook: { ...before.playbook, slots: [{ id: 'ev', label: 'Event', level: 'scenario' }] } };
  const engChanged = changedPlaybookParts(before, afterEng);
  assert.equal(checkPartOwnership({ parts: engChanged.parts, person: lane }).ok, false);
  assert.equal(checkPartOwnership({ parts: engChanged.parts, person: morgan }).ok, true);

  const afterJoint = { playbook: { ...before.playbook, steps: ['brief', 'research', 'decide', 'layout', 'spec', 'backlog'] } };
  const jointChanged = changedPlaybookParts(before, afterJoint);
  assert.equal(checkPartOwnership({ parts: jointChanged.parts, person: lane }).ok, false);
  assert.equal(checkPartOwnership({ parts: jointChanged.parts, person: morgan }).ok, false);
  assert.equal(checkPartOwnership({
    parts: jointChanged.parts,
    person: lane,
    approvals: [
      { seat: 'product', identity: 'owner:same', outcome: 'approve' },
      { seat: 'engineering', identity: 'owner:same', outcome: 'approve' },
    ],
  }).ok, false);
  assert.equal(checkPartOwnership({
    parts: jointChanged.parts,
    person: lane,
    approvals: [
      { seat: 'product', identity: 'owner:lane', outcome: 'approve' },
      { seat: 'engineering', identity: 'visitor:morgan', outcome: 'approve' },
    ],
  }).ok, true);
});

test('portable bundle excludes private/host fields, validates bindings, and trial simulator never mutates released snapshot', (t) => {
  withPlaybookCore(t);
  const project = structuredClone(load('habit-project'));
  const richSettings = {
    ...project,
    repo: 'C:\\Users\\Lane\\secret-repo',
    checks: { build: 'npm run build' },
    routing: { default: { provider: 'claude', api_key: 'sk-12345678901234567890' } },
    playbook: {
      ...project.playbook,
      slots: [{ id: 'event', label: 'Analytics event', level: 'scenario', sizes: ['feature'], readers: ['engineering'] }],
      backingRules: [{ id: 'design-screen', when: 'screen', roles: ['product', 'engineering', 'design'] }],
      outputs: { format: 'tracker-json', tracker: 'GitHub', fields: { title: 'title', body: 'scenarioMarkdown', estimate: 'size' }, harness: 'work-order-md' },
    },
  };

  const bundle = createPortableBundle(richSettings, { kitRefs: [{ kind: 'components', id: 'atlas', digest: 'abc123' }] });
  const rawText = JSON.stringify(bundle);
  assert.equal(rawText.includes('secret-repo'), false);
  assert.equal(rawText.includes('npm run build'), false);
  assert.equal(rawText.includes('sk-123456'), false);
  assert.equal(bundle.repo, undefined);
  assert.equal(bundle.checks, undefined);
  assert.equal(bundle.routing, undefined);

  const check = validatePortableBundle(bundle, { knownKits: [{ kind: 'components', id: 'swiftui' }], assignedRoles: {} });
  assert.equal(check.ok, true);
  assert.equal(check.missingBindings.kits.length, 1);
  assert.equal(check.missingBindings.kits[0].id, 'atlas');
  assert.deepEqual(check.missingBindings.roles, ['design']);

  // Trial simulation on a released snapshot compares saved vs proposed without mutation.
  const released = structuredClone(load('legacy-v1-handoff'));
  const beforeJson = JSON.stringify(released);
  const trial = simulatePlaybookTrial([released], project, richSettings);
  assert.equal(JSON.stringify(released), beforeJson, 'trial never mutates snapshot');
  assert.equal(trial.hasPastSlices, true);
  assert.equal(trial.noHistoricalTrial, false);
  assert.equal(trial.comparedCount, 1);
  assert.equal(trial.wouldFailCount, 1);
  assert.equal(trial.selected.saved.pass, true);
  assert.equal(trial.selected.proposed.pass, false);
  assert.ok(trial.selected.newlyFailing.some((c) => c.id === 'playbook-slots'));
  assert.ok(trial.selected.proposed.mappedOrders.items.length > 0);

  // With no past snapshot, reports noHistoricalTrial and separates draft preview.
  const draftOnly = structuredClone(load('habit-record'));
  const draftTrial = simulatePlaybookTrial([draftOnly], project, richSettings);
  assert.equal(draftTrial.hasPastSlices, false);
  assert.equal(draftTrial.noHistoricalTrial, true);
  assert.equal(draftTrial.comparedCount, 0);
  assert.equal(draftTrial.draftResults.length, 1);
  assert.ok(diffPlaybooks(project.playbook, PLAYBOOK_PRESETS[0].playbook).length > 0);
});

test('old records and old hand-offs behave identically with playbook core registered', (t) => {
  const legacyHandoff = load('legacy-v1-handoff');
  const originalProject = load('habit-project');
  const beforeSpec = renderSpec(legacyHandoff, originalProject);
  const beforeBacklog = renderBacklog(legacyHandoff, originalProject);
  const beforeOrder = renderOrder(legacyHandoff, originalProject, 'history');
  const beforeBrief = renderBrief(legacyHandoff, originalProject);
  const beforeReady = R.readyCheck(legacyHandoff, originalProject);

  withPlaybookCore(t);

  assert.equal(renderSpec(legacyHandoff, originalProject), beforeSpec);
  assert.deepEqual(renderBacklog(legacyHandoff, originalProject), beforeBacklog);
  assert.equal(renderOrder(legacyHandoff, originalProject, 'history'), beforeOrder);
  assert.equal(renderBrief(legacyHandoff, originalProject), beforeBrief);
  assert.deepEqual(R.readyCheck(legacyHandoff, originalProject), beforeReady);
});
