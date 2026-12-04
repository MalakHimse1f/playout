import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import * as R from '../../src/core/record.js';
import { registerRenderExtension, renderBacklog, renderBrief, renderOrder, renderSpec, unregisterRenderExtension } from '../../src/core/render.js';
import {
  ENVELOPE_KIND,
  PROFILE_SCHEMA_VERSION,
  applyProfileCorrection,
  buildInterviewProfile,
  buildUndoProfile,
  collectUsedProfileEntries,
  computeProfileDigest,
  computeProfileImpact,
  diffProfiles,
  formatEvidence,
  isHandoverOverdue,
  normalizeProfile,
  parseProfileMarkdown,
  profileFootingLine,
  profileFromEnvelope,
  profileReadyCheck,
  profileRefFor,
  profileRenderExtension,
  projectProfileToGround,
  renderAgentsInterfaceSection,
  serializeCatalogJson,
  serializeProfileMarkdown,
  validateEvidence,
  validatePortableEnvelope,
  validateProfile,
} from '../../src/core/profile.js';

const loadFixture = (name) => JSON.parse(fs.readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));

function sampleProfile(overrides = {}) {
  return normalizeProfile({
    v: PROFILE_SCHEMA_VERSION,
    appId: 'strength-app',
    appName: 'Strength app',
    route: 'connected',
    date: '2026-12-02T10:00:00.000Z',
    author: 'Morgan',
    reason: 'Connected repository scan',
    parentDigest: null,
    sourceMeta: { repoName: 'strength-app', commit: '4f2c1a9b8e1234567890abcdef1234567890abcd', dirty: false, scannedAt: '2026-12-02T10:00:00.000Z' },
    stack: [
      { id: 'platform-ios', key: 'iOS', value: 'iOS 17+ · SwiftUI', category: 'platform', platform: 'iOS', minOS: 'iOS 17', framework: 'SwiftUI', evidence: { kind: 'read', repo: 'strength-app', file: 'project.yml', commit: '4f2c1a9b8e1234567890abcdef1234567890abcd', date: '2026-12-02' } },
      { id: 'lib-analytics', key: 'Analytics', value: 'TelemetryDeck', category: 'analytics', evidence: { kind: 'stated', by: 'Morgan', date: '2026-11-30' } },
    ],
    designSystem: {
      name: 'Strength UI',
      package: 'StrengthUI',
      tokens: 'Tokens.swift',
      docs: 'https://design.example.com/strength',
      evidence: { kind: 'stated', by: 'Morgan', date: '2026-11-30' },
    },
    navigation: {
      pattern: 'Tab bar with navigation stack',
      places: ['Today', 'Workouts', 'History'],
      evidence: { kind: 'read', repo: 'strength-app', file: 'Sources/App.swift', commit: '4f2c1a9b8e1234567890abcdef1234567890abcd', date: '2026-12-02' },
    },
    conventions: [
      { id: 'empty-chart', text: 'Missing workouts use an empty chart.', evidence: { kind: 'assumed', basis: 'Standard iOS fitness app default' } },
    ],
    riskAreas: [
      { id: 'health-privacy', area: 'HealthKit data access', owner: 'Morgan', evidence: { kind: 'stated', by: 'Morgan', date: '2026-11-30' } },
    ],
    catalog: [
      {
        id: 'chart',
        node: 'chart',
        name: 'WeeklyChart',
        platform: 'ios',
        kind: 'design-system',
        source: 'Sources/Charts.swift',
        built_with: 'WeeklyChart',
        purpose: 'Weekly workout bar chart',
        variants: ['regular'],
        minimum: '300 x 140 pt',
        growth: 'horizontal',
        text: 'Axis labels scale with Dynamic Type',
        capacity: '7 bars',
        placement: ['card', 'inline'],
        states: ['rest', 'empty', 'loading'],
        osFloor: 'iOS 17',
        usageCount: 3,
        owner: 'Design systems',
        limits: 'Supports regular width only.',
        evidence: { kind: 'read', repo: 'strength-app', file: 'Sources/Charts.swift', commit: '4f2c1a9b8e1234567890abcdef1234567890abcd', date: '2026-12-02' },
      },
      {
        id: 'button',
        node: 'button',
        name: 'Button',
        platform: 'ios',
        kind: 'sdk',
        source: 'SwiftUI',
        built_with: 'Button(.borderedProminent)',
        purpose: 'Primary action button',
        osFloor: 'iOS 17',
        usageCount: 'unknown',
        owner: 'unknown',
        limits: 'Minimum 44 pt tap target.',
        evidence: { kind: 'assumed', basis: 'SwiftUI standard control' },
      },
    ],
    ...overrides,
  });
}

test('all three routes (connected, import, interview) produce one valid schema and round-trip PROFILE.md', () => {
  const connected = sampleProfile();
  assert.equal(validateProfile(connected).ok, true);

  // Markdown with bounded JSON front matter round-trip (no YAML)
  const md = serializeProfileMarkdown(connected);
  assert.ok(md.startsWith('---\n{'));
  const parsed = parseProfileMarkdown(md);
  assert.equal(parsed.meta.v, PROFILE_SCHEMA_VERSION);
  assert.equal(parsed.meta.digest, connected.digest);
  assert.equal(parsed.meta.appId, 'strength-app');
  const catDoc = JSON.parse(serializeCatalogJson(connected));
  assert.equal(catDoc.entries.length, 2);

  // Import envelope -> same schema, keeps originating file, SHA, date under Engineer's scan
  const envelope = {
    v: PROFILE_SCHEMA_VERSION,
    kind: ENVELOPE_KIND,
    appId: connected.appId,
    appName: connected.appName,
    evidenceMeta: {
      repoName: 'strength-app',
      commit: '4f2c1a9b8e1234567890abcdef1234567890abcd',
      dirty: false,
      scannedAt: '2026-12-02T10:00:00.000Z',
      scannedBy: 'Morgan',
    },
    stack: connected.stack,
    designSystem: connected.designSystem,
    navigation: connected.navigation,
    conventions: connected.conventions,
    riskAreas: connected.riskAreas,
    catalog: connected.catalog,
  };
  assert.equal(validatePortableEnvelope(envelope).ok, true);
  const imported = profileFromEnvelope(envelope, { appId: 'strength-app', appName: 'Strength app', importedAt: '2026-12-03T00:00:00.000Z', importedBy: 'Lane' });
  assert.equal(validateProfile(imported).ok, true);
  assert.equal(imported.route, 'import');
  assert.match(formatEvidence(imported.stack[0].evidence), /Engineer's scan · project\.yml · 4f2c1a9 · 2026-12-02/);
  assert.match(profileFootingLine(imported), /Engineer's scan of strength-app at 4f2c1a9/);

  // Interview route -> same schema, supports partial replies and Unknown, fills kit defaults as assumed
  const interview = buildInterviewProfile({
    appId: 'strength-app',
    appName: 'Strength app',
    answers: {
      platforms: 'iPhone',
      framework: 'SwiftUI',
      minOS: 'Unknown',
      designSystem: '',
      fixed: 'Confirm destructive deletes; privacy sign-off for health data',
    },
    kitCatalog: [{ node: 'button', name: 'Button', built_with: 'Button', kind: 'sdk', limits: '44pt' }],
    kitName: 'SwiftUI, iOS 27',
    by: 'Lane',
    date: '2026-12-03T00:00:00.000Z',
  });
  assert.equal(validateProfile(interview).ok, true);
  assert.equal(interview.route, 'interview');
  assert.equal(interview.stack.find((s) => s.id === 'platforms').evidence.kind, 'stated');
  assert.equal(interview.stack.find((s) => s.id === 'oldest-os').evidence.kind, 'assumed');
  assert.equal(interview.catalog[0].evidence.kind, 'assumed');
  assert.equal(interview.riskAreas.length, 1);
});

test('dirty or unversioned files cannot earn a commit citation', () => {
  const dirtyErrs = validateEvidence({
    kind: 'read',
    repo: 'app',
    file: 'Package.swift',
    commit: '4f2c1a9',
    date: '2026-12-02',
    dirty: true,
  });
  assert.ok(dirtyErrs.some((e) => /dirty or unversioned/i.test(e.msg)));

  const unversionedErrs = validateEvidence({
    kind: 'read',
    repo: 'app',
    file: 'Package.swift',
    commit: '4f2c1a9',
    date: '2026-12-02',
    unversioned: true,
  });
  assert.ok(unversionedErrs.some((e) => /dirty or unversioned/i.test(e.msg)));

  // normalizeProfile strips commit when dirty or unversioned
  const normalized = sampleProfile({
    stack: [{ id: 's1', key: 'iOS', value: 'iOS 17', category: 'platform', evidence: { kind: 'read', repo: 'app', file: 'project.yml', commit: '4f2c1a9', date: '2026-12-02', dirty: true } }],
  });
  assert.equal(normalized.stack[0].evidence.commit, null);
  assert.equal(validateProfile(normalized).ok, true);
});

test('portable envelope rejects source bodies, absolute paths, credentials, and commands', () => {
  const base = {
    v: PROFILE_SCHEMA_VERSION,
    kind: ENVELOPE_KIND,
    appId: 'app',
    appName: 'App',
    evidenceMeta: { repoName: 'app', commit: null, dirty: false, scannedAt: '2026-12-02T00:00:00.000Z', scannedBy: 'Eng' },
    stack: [],
    designSystem: { name: 'unknown', package: 'unknown', tokens: 'unknown', docs: 'unknown', evidence: { kind: 'assumed', basis: 'default' } },
    navigation: { pattern: 'unknown', places: [], evidence: { kind: 'assumed', basis: 'default' } },
    conventions: [],
    riskAreas: [],
    catalog: [],
  };
  assert.equal(validatePortableEnvelope(base).ok, true);

  assert.equal(validatePortableEnvelope({ ...base, sourceCode: 'import SwiftUI' }).ok, false);
  assert.equal(validatePortableEnvelope({ ...base, commands: ['rm -rf /'] }).ok, false);
  assert.equal(validatePortableEnvelope({
    ...base,
    stack: [{ id: 'x', key: 'Path', value: 'C:\\Users\\Lane\\secret', category: 'other', evidence: { kind: 'stated', by: 'Eng', date: '2026-12-02' } }],
  }).ok, false);
  assert.equal(validatePortableEnvelope({
    ...base,
    stack: [{ id: 'x', key: 'Key', value: 'ghp_1234567890abcdefghijklmnop', category: 'other', evidence: { kind: 'stated', by: 'Eng', date: '2026-12-02' } }],
  }).ok, false);
});

test('projectProfileToGround preserves legacy shape and overlays preferences without overwriting catalog facts', () => {
  const profile = sampleProfile();
  const ground = projectProfileToGround(profile, {
    preferences: { 'ios/button': { built_with: 'StrengthPrimaryButton', by: 'Morgan' } },
  });
  assert.match(ground.footing_line, /strength-app at 4f2c1a9/);
  const btn = ground.catalog.find((c) => c.node === 'button');
  assert.equal(btn.built_with, 'StrengthPrimaryButton');
  assert.equal(btn.footing, 'stated');
  // Original profile catalog remains untouched
  assert.equal(profile.catalog.find((c) => c.node === 'button').built_with, 'Button(.borderedProminent)');
});

test('diff, impact, correction, undo, handover age, and AGENTS.md fragment', () => {
  const v1 = sampleProfile();
  const v2 = applyProfileCorrection(v1, {
    section: 'catalog',
    id: 'chart',
    patch: { limits: 'Supports compact and regular widths.' },
    by: 'Morgan',
    date: '2026-12-03T12:00:00.000Z',
    reason: 'Charts updated to fit compact phone width',
  });
  assert.notEqual(v1.digest, v2.digest);
  assert.equal(v2.parentDigest, v1.digest);
  const chartV2 = v2.catalog.find((c) => c.id === 'chart');
  assert.equal(chartV2.evidence.kind, 'stated');
  assert.equal(chartV2.evidence.by, 'Morgan');
  assert.match(chartV2.evidence.priorSource, /Charts\.swift/);

  const diff = diffProfiles(v1, v2);
  assert.equal(diff.changed.length, 1);
  assert.equal(diff.changed[0].entryKey, 'catalog:chart');

  // Feature A uses chart (released), Feature B uses button only (unrelated)
  const featA = {
    id: 'weekly-recap',
    title: 'Weekly recap',
    handoff: {
      by: 'Lane',
      at: '2026-12-02T12:00:00.000Z',
      version: 'abc123',
      snapshot: { v: 1, profile: profileRefFor(v1, { 'catalog:chart': 'oldhash' }) },
    },
  };
  const featB = {
    id: 'settings-tweak',
    title: 'Settings tweak',
    profileRef: profileRefFor(v1, { 'catalog:button': 'btnhash' }),
  };
  const impact = computeProfileImpact(diff, [featA, featB], v2);
  assert.equal(impact.length, 1);
  assert.equal(impact[0].featureId, 'weekly-recap');
  assert.equal(impact[0].released, true);
  assert.equal(impact[0].canAdopt, false);

  // Undo publishes a new revision restoring v1's chart limits
  const v3 = buildUndoProfile(v2, v1, { by: 'Morgan', date: '2026-12-03T13:00:00.000Z', reason: 'Revert chart width note' });
  assert.equal(v3.parentDigest, v2.digest);
  assert.equal(v3.route, 'undo');
  assert.equal(v3.catalog.find((c) => c.id === 'chart').limits, 'Supports regular width only.');
  assert.notEqual(computeProfileDigest(v3), v2.digest);

  // Handover overdue check
  const importedOld = sampleProfile({
    route: 'import',
    sourceMeta: { repoName: 'strength-app', commit: '4f2c1a9', scannedAt: '2026-10-01T00:00:00.000Z', imported: true },
  });
  const age = isHandoverOverdue(importedOld, { now: new Date('2026-12-03T00:00:00.000Z'), maxAgeDays: 30 });
  assert.equal(age.overdue, true);
  assert.ok(age.ageDays >= 60);

  // AGENTS.md interface section
  const frag = renderAgentsInterfaceSection(v2);
  assert.match(frag, /## Interface profile/);
  assert.match(frag, new RegExp(`playout://profile/${v2.digest}`));
});

test('readyCheck passes disclosed component assumption alone, blocks pending visitor correction, and preserves legacy hand-off', () => {
  const record = loadFixture('habit-record');
  const project = loadFixture('habit-project');
  const profile = sampleProfile();
  const { used } = collectUsedProfileEntries(record, profile);
  assert.ok(Object.keys(used).length > 0);

  R.registerReadyCheck('profile', profileReadyCheck);
  registerRenderExtension('profile', profileRenderExtension);
  try {
    // Disclosed component assumption alone passes footing
    const assumedRecord = structuredClone(record);
    assumedRecord.stage.ground.catalog = assumedRecord.stage.ground.catalog.map((c) => ({ ...c, footing: 'assumed' }));
    const ready = R.readyCheck(assumedRecord, project);
    assert.equal(ready.find((l) => l.id === 'footing').pass, true);
    assert.equal(ready.find((l) => l.id === 'assumptions').pass, true);

    // Pending visitor profile correction holds release
    const waiting = structuredClone(record);
    waiting.profilePendingCorrection = { status: 'pending', proposalId: 'corr-1', by: 'Vera', seat: 'engineering', at: '2026-12-03T00:00:00.000Z' };
    const waitingReady = R.readyCheck(waiting, project);
    const hold = waitingReady.find((l) => l.id === 'profile-correction');
    assert.equal(hold.pass, false);
    assert.equal(hold.label, 'Waiting for profile correction');

    // Legacy v1 handed-off record NEVER gets today's live project profile attached
    const legacy = loadFixture('legacy-v1-handoff');
    const liveProject = { ...project, profileRef: profileRefFor(profile, used) };
    const spec = renderSpec(legacy, liveProject);
    assert.ok(!spec.includes(profile.digest), 'old hand-off must not attach live profile');

    // New record with pinned profileRef renders profile revision in spec, order, backlog, and brief
    const pinned = structuredClone(record);
    pinned.profileRef = profileRefFor(profile, used);
    assert.match(renderSpec(pinned, project), new RegExp(profile.digest));
    const firstOrderId = pinned.stage.plan.orders[0].id;
    // A work order does not hand the agent the whole stack: the profile stays with the spec and the brief.
    assert.doesNotMatch(renderOrder(pinned, project, firstOrderId), new RegExp(profile.digest));
    assert.equal(renderBacklog(pinned, project).profile.digest, profile.digest);
    assert.match(renderBrief(pinned, project), new RegExp(`playout://profile/${profile.digest}`));
  } finally {
    R.unregisterReadyCheck('profile');
    unregisterRenderExtension('profile');
  }
});
