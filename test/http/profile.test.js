import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import * as R from '../../src/core/record.js';
import {
  ENVELOPE_KIND,
  PROFILE_SCHEMA_VERSION,
  collectUsedProfileEntries,
  profileRefFor,
} from '../../src/core/profile.js';
import { STALE_MESSAGE } from '../../src/server/http.js';
import { createProfilePackage, profilePromptBlock } from '../../src/server/profile-http.js';
import { computeRepoFingerprint, createFreshnessMonitor } from '../../src/server/profile-scan.js';
import { listProfileRevisions, readCurrentProfile, readProfileRevision } from '../../src/server/profile-store.js';
import { buildPrompt, registerPromptHook, unregisterPromptHook } from '../../src/server/prompt.js';
import { readProject, readRecord, recordRevision, saveRecord } from '../../src/server/store.js';
import { VISITOR_ADDRESS, call, finished, join, world } from './helpers.test.js';

const remote = VISITOR_ADDRESS;
const post = (server, url, body, extra = {}) => call(server, 'POST', url, { body, ...extra });

function initGitRepo(repoDir) {
  fs.mkdirSync(path.join(repoDir, 'Sources'), { recursive: true });
  fs.writeFileSync(path.join(repoDir, 'project.yml'), 'name: StrengthApp\ndeploymentTarget:\n  iOS: "17.0"\n');
  fs.writeFileSync(path.join(repoDir, 'AGENTS.md'), '# Rules\n- Always confirm destructive deletes.\n- Privacy sign-off for health data.\n');
  fs.writeFileSync(path.join(repoDir, 'Sources', 'Charts.swift'), 'import SwiftUI\nstruct WeeklyChart: View { var body: some View { Text("Chart") } }\n');
  fs.writeFileSync(path.join(repoDir, 'Sources', 'TodayView.swift'), 'import SwiftUI\nstruct TodayView: View { var body: some View { TabView { WeeklyChart() } } }\n');
  execFileSync('git', ['init', '-q'], { cwd: repoDir });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repoDir });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: repoDir });
  execFileSync('git', ['add', '.'], { cwd: repoDir });
  execFileSync('git', ['commit', '-q', '-m', 'Initial commit'], { cwd: repoDir });
  return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoDir, encoding: 'utf8' }).trim();
}

test('all three routes produce one schema; two features share accepted revision; import works without a repository', async (t) => {
  const pkg = createProfilePackage();
  t.after(() => pkg.stopMonitors());

  const { server, p, dir } = await world(t, { deps: { packages: [pkg] } });
  const commit = initGitRepo(dir);

  // 1. Connected repository scan -> staged proposal -> owner engineering applies
  const scanRes = await post(server, `/api/projects/${p}/profile/proposals`, { kind: 'scan' });
  assert.equal(scanRes.status, 200, scanRes.text);
  const doneJob = await finished(server, scanRes.json.job.id);
  assert.equal(doneJob.state, 'done', doneJob.error);
  const scanProposal = doneJob.result.proposal;
  assert.equal(scanProposal.candidate.route, 'connected');
  assert.equal(scanProposal.candidate.sourceMeta.commit, commit);

  const applyScan = await post(server, `/api/projects/${p}/profile/proposals/${scanProposal.id}/apply`, {
    baseDigest: null,
    reason: 'Publish initial connected scan',
    requestId: 'apply-scan-1',
  });
  assert.equal(applyScan.status, 200, applyScan.text);
  const rev1Digest = applyScan.json.profile.digest;
  assert.ok(rev1Digest);

  // Replay with same requestId returns idempotent response without creating a second revision
  const replayScan = await post(server, `/api/projects/${p}/profile/proposals/${scanProposal.id}/apply`, {
    baseDigest: null,
    reason: 'Publish initial connected scan',
    requestId: 'apply-scan-1',
  });
  assert.equal(replayScan.status, 200);
  assert.equal(replayScan.json.replayed, true);
  assert.equal(listProfileRevisions(dir).length, 1);

  // Export portable envelope from connected scan
  const envRes = await post(server, `/api/projects/${p}/profile/export`, { mode: 'envelope' });
  assert.equal(envRes.status, 200, envRes.text);
  const envelope = envRes.json.envelope;
  assert.equal(envelope.kind, ENVELOPE_KIND);

  // 2. Second project with NO repository imports the portable scan envelope
  const noRepoProject = await post(server, '/api/projects', { name: 'PM Workspace' });
  assert.equal(noRepoProject.status, 200, noRepoProject.text);
  const p2 = noRepoProject.json.id;
  assert.equal(noRepoProject.json.hasRepo, false);

  // Scanning a no-repo project is cleanly refused
  const noRepoScan = await post(server, `/api/projects/${p2}/profile/proposals`, { kind: 'scan' });
  assert.equal(noRepoScan.status, 409);

  // Importing works on a machine/project with no repository and retains originating file, SHA, date
  const importProp = await post(server, `/api/projects/${p2}/profile/proposals`, { kind: 'import', envelope });
  assert.equal(importProp.status, 200, importProp.text);
  const applyImport = await post(server, `/api/projects/${p2}/profile/proposals/${importProp.json.proposal.id}/apply`, {
    baseDigest: null,
    reason: 'Import scan from engineering',
  });
  assert.equal(applyImport.status, 200, applyImport.text);
  const importedProfile = applyImport.json.profile;
  assert.equal(importedProfile.route, 'import');
  const readLine = importedProfile.stack.find((s) => s.evidence.kind === 'read');
  assert.equal(readLine.evidence.file, 'project.yml');
  assert.equal(readLine.evidence.commit, commit);
  assert.equal(readLine.evidence.imported, true);

  // Two features on the imported project adopt and reference the exact same accepted revision
  const f1 = (await post(server, `/api/projects/${p2}/features`, { brief: 'Workout summary card' })).json;
  const f2 = (await post(server, `/api/projects/${p2}/features`, { brief: 'Weekly streak badge' })).json;
  const adopt1 = await post(server, `/api/projects/${p2}/profile/adopt`, { featureId: f1.record.id, base: f1.revision });
  const adopt2 = await post(server, `/api/projects/${p2}/profile/adopt`, { featureId: f2.record.id, base: f2.revision });
  assert.equal(adopt1.status, 200, adopt1.text);
  assert.equal(adopt2.status, 200, adopt2.text);
  assert.equal(adopt1.json.profileRef.digest, importedProfile.digest);
  assert.equal(adopt2.json.profileRef.digest, importedProfile.digest);

  // 3. Interview route: saves partial draft, allows Unknown, produces same schema
  const draftRes = await post(server, `/api/projects/${p2}/profile/proposals`, {
    kind: 'interview',
    draftOnly: true,
    answers: { platforms: 'iPhone', framework: 'SwiftUI', minOS: 'Unknown', designSystem: '', fixed: '' },
  });
  assert.equal(draftRes.status, 200);
  assert.equal(draftRes.json.draft.answers.platforms, 'iPhone');

  const interviewProp = await post(server, `/api/projects/${p2}/profile/proposals`, {
    kind: 'interview',
    answers: { platforms: 'iPhone', framework: 'SwiftUI', minOS: 'Unknown', designSystem: 'Strength UI', fixed: 'Confirm deletes' },
  });
  assert.equal(interviewProp.status, 200, interviewProp.text);
  assert.equal(interviewProp.json.proposal.candidate.v, PROFILE_SCHEMA_VERSION);
  assert.equal(interviewProp.json.proposal.candidate.route, 'interview');
});

test('changed catalog entry flags only dependent release; freshness coalesces; overdue handover asks for new scan; old release stays reproducible', async (t) => {
  let fakeNow = new Date('2026-10-01T12:00:00.000Z');
  const pkg = createProfilePackage({ now: () => fakeNow });
  t.after(() => pkg.stopMonitors());

  const { server, p, dir, f } = await world(t, { ready: true, deps: { packages: [pkg] } });
  initGitRepo(dir);

  // Scan and publish rev1
  const scan1 = await post(server, `/api/projects/${p}/profile/proposals`, { kind: 'scan' });
  const job1 = await finished(server, scan1.json.job.id);
  const rev1 = (await post(server, `/api/projects/${p}/profile/proposals/${job1.result.proposal.id}/apply`, {
    baseDigest: null,
    reason: 'Initial scan',
  })).json.profile;

  // Pin rev1 on feature f (uses chart) and hand it off; create feature f2 (unrelated, uses button only)
  const rec1 = readRecord(dir, f);
  rec1.profileRef = profileRefFor(rev1, { 'catalog:weeklychart': 'h1', 'catalog:chart': 'h1' });
  saveRecord(dir, rec1);
  const handOffRes = await post(server, `/api/projects/${p}/features/${f}/op`, { op: 'handOff', args: [] });
  assert.equal(handOffRes.status, 200, handOffRes.text);
  const pinnedDigestBefore = handOffRes.json.record.handoff.snapshot.profile.digest;
  assert.equal(pinnedDigestBefore, rev1.digest);

  const f2 = (await post(server, `/api/projects/${p}/features`, { brief: 'Simple button tweak' })).json;
  const rec2 = readRecord(dir, f2.record.id);
  rec2.profileRef = profileRefFor(rev1, { 'catalog:button': 'b1' });
  saveRecord(dir, rec2);

  // Correct WeeklyChart -> flags ONLY the dependent release (f), NOT f2
  fakeNow = new Date('2026-10-05T12:00:00.000Z');
  const corrRes = await post(server, `/api/projects/${p}/profile/proposals`, {
    kind: 'correction',
    baseDigest: rev1.digest,
    section: 'catalog',
    id: 'weeklychart',
    patch: { limits: 'Supports compact and regular widths.' },
    reason: 'Added compact width support',
  });
  assert.equal(corrRes.status, 200, corrRes.text);
  assert.deepEqual(corrRes.json.proposal.impact.map((i) => i.featureId), [f]);
  assert.equal(corrRes.json.proposal.impact[0].released, true);

  const rev2 = (await post(server, `/api/projects/${p}/profile/proposals/${corrRes.json.proposal.id}/apply`, {
    baseDigest: rev1.digest,
    reason: 'Publish chart update',
  })).json.profile;
  assert.notEqual(rev2.digest, rev1.digest);

  // Old release stays reproducible and refuses adopt (409); prompt hook resolves old pinned revision for f!
  const adoptReleased = await post(server, `/api/projects/${p}/profile/adopt`, {
    featureId: f,
    base: recordRevision(readRecord(dir, f)),
  });
  assert.equal(adoptReleased.status, 409);
  registerPromptHook('build', 'profile', profilePromptBlock);
  t.after(() => unregisterPromptHook('build', 'profile'));
  const releasedPrompt = await buildPrompt('build', {
    project: readProject(dir),
    record: readRecord(dir, f),
    extra: { orders: [readRecord(dir, f).stage.plan.orders[0].id] },
  });
  assert.ok(releasedPrompt.prompt.includes(rev1.digest), 'released feature prompt must stay pinned to rev1');
  assert.ok(!releasedPrompt.prompt.includes(rev2.digest), 'released feature prompt must not jump to rev2');

  // Undo creates a new revision restoring rev1
  const undoProp = await post(server, `/api/projects/${p}/profile/proposals`, { kind: 'undo', targetDigest: rev1.digest, reason: 'Undo chart update' });
  assert.equal(undoProp.status, 200);
  const rev3 = (await post(server, `/api/projects/${p}/profile/proposals/${undoProp.json.proposal.id}/apply`, {
    baseDigest: rev2.digest,
    reason: 'Restore rev1',
  })).json.profile;
  assert.equal(rev3.route, 'undo');
  assert.equal(rev3.parentDigest, rev2.digest);
  assert.equal(readProfileRevision(dir, rev1.digest).profile.digest, rev1.digest);

  // Freshness monitor coalesces rapid triggers into one callback
  let changesSeen = 0;
  const monitor = createFreshnessMonitor({
    repoDir: dir,
    debounceMs: 40,
    intervalMs: 0,
    initialFingerprint: computeRepoFingerprint(dir),
    onFingerprintChanged: () => { changesSeen += 1; },
  });
  t.after(() => monitor.stop());
  fs.appendFileSync(path.join(dir, 'AGENTS.md'), '\n- Extra rule line.\n');
  monitor.trigger('watch');
  monitor.trigger('watch');
  monitor.trigger('watch');
  await new Promise((r) => setTimeout(r, 140));
  assert.equal(changesSeen, 1, 'rapid changes must coalesce into a single check');

  // Overdue handover asks for a new scan at configured age
  const env = (await post(server, `/api/projects/${p}/profile/export`, { mode: 'envelope' })).json.envelope;
  env.evidenceMeta.scannedAt = '2026-10-01T00:00:00.000Z';
  const impProp = (await post(server, `/api/projects/${p}/profile/proposals`, { kind: 'import', envelope: env })).json.proposal;
  await post(server, `/api/projects/${p}/profile/proposals/${impProp.id}/apply`, {
    baseDigest: rev3.digest,
    reason: 'Import aged scan',
  });
  await post(server, `/api/projects/${p}/profile/freshness`, { handoverMaxAgeDays: 14 });
  fakeNow = new Date('2026-12-03T12:00:00.000Z');
  const status = await call(server, 'GET', `/api/projects/${p}/profile`);
  assert.equal(status.json.freshness.newScanRequested, true);
  assert.match(status.json.freshness.notice, /New scan requested/);
});

test('transactional acceptance: confirms/corrects with name, crash+retry yields one revision & acceptance, stale returns 409, visitor queues proposal', async (t) => {
  let failOnce = true;
  const pkg = createProfilePackage({
    afterAcceptFiles: () => {
      if (failOnce) {
        failOnce = false;
        throw new Error('Simulated crash after staging files');
      }
    },
  });
  t.after(() => pkg.stopMonitors());

  const { server, p, dir, f, base } = await world(t, { share: true, ready: true, deps: { packages: [pkg] } });
  initGitRepo(dir);

  // Publish initial profile rev1
  const scan = await post(server, `/api/projects/${p}/profile/proposals`, { kind: 'scan' });
  const done = await finished(server, scan.json.job.id);
  const rev1 = (await post(server, `/api/projects/${p}/profile/proposals/${done.result.proposal.id}/apply`, {
    baseDigest: null,
    reason: 'Initial scan',
  })).json.profile;

  // Hand off feature f
  const rec = readRecord(dir, f);
  rec.profileRef = profileRefFor(rev1, collectUsedProfileEntries(rec, rev1).used);
  saveRecord(dir, rec);
  const handOff = await post(server, `${base}/op`, { op: 'handOff', args: [] });
  assert.equal(handOff.status, 200, handOff.text);
  const handedFp = handOff.json.revision;

  // Stale profileBaseDigest is refused with 409 STALE_MESSAGE
  const staleAccept = await post(server, `${base}/op`, {
    op: 'accept',
    args: [{
      items: [{ kind: 'component', id: 'button', action: 'correct', value: 'StrengthButton' }],
      profileBaseDigest: '000000000000000000000000',
    }],
    base: handedFp,
    requestId: 'accept-stale-1',
  });
  assert.equal(staleAccept.status, 409);
  assert.equal(staleAccept.json.error, STALE_MESSAGE);

  // Visitor in engineering seat submitting a profile correction queues proposal & sets "Waiting for profile correction"
  const visitorCookie = await join(server, { name: 'Vera', seat: 'engineering' });
  const submitCorrection = (fingerprint, requestId) => post(server, `${base}/op`, {
    op: 'accept',
    args: [{
      items: [{ kind: 'component', id: 'button', action: 'correct', value: 'StrengthButton', reason: 'Use design system button' }],
      profileBaseDigest: rev1.digest,
    }],
    base: fingerprint,
    requestId,
  }, { remote, cookie: visitorCookie });
  const firstProposal = await submitCorrection(handedFp, 'visitor-accept-dismissed');
  assert.equal(firstProposal.status, 200, firstProposal.text);
  assert.equal((await submitCorrection(firstProposal.json.revision, 'visitor-accept-while-pending')).status, 409);
  const dismissed = await post(server, `/api/projects/${p}/profile/proposals/${firstProposal.json.proposal.id}/dismiss`, {});
  assert.equal(dismissed.status, 200, dismissed.text);
  const reopened = readRecord(dir, f);
  assert.equal(reopened.profilePendingCorrection, undefined);
  assert.equal(reopened.handoff.accepted, null);

  const visitorAccept = await submitCorrection(recordRevision(reopened), 'visitor-accept-1');
  assert.equal(visitorAccept.status, 200, visitorAccept.text);
  assert.equal(visitorAccept.json.waitingForProfileCorrection, true);
  assert.equal(visitorAccept.json.record.handoff.accepted, null);
  assert.equal(visitorAccept.json.record.profilePendingCorrection.status, 'pending');
  // Profile revision on disk was NOT mutated by visitor
  assert.equal(readCurrentProfile(dir).profile.digest, rev1.digest);

  // Visitor cannot apply, scan, import, or export directly (all 403), nor pass path params (400)
  assert.equal((await post(server, `/api/projects/${p}/profile/proposals`, { kind: 'scan' }, { remote, cookie: visitorCookie })).status, 403);
  assert.equal((await post(server, `/api/projects/${p}/profile/proposals/${visitorAccept.json.proposal.id}/apply`, { baseDigest: rev1.digest, reason: 'x' }, { remote, cookie: visitorCookie })).status, 403);
  assert.equal((await post(server, `/api/projects/${p}/profile/export`, { mode: 'envelope' }, { remote, cookie: visitorCookie })).status, 403);
  assert.equal((await call(server, 'GET', `/api/projects/${p}/profile?path=/etc/passwd`, { remote, cookie: visitorCookie })).status, 400);
  // Visitor GET masks machine paths
  const vGet = await call(server, 'GET', `/api/projects/${p}/profile`, { remote, cookie: visitorCookie });
  assert.equal(vGet.status, 200);
  assert.ok(!vGet.text.toLowerCase().includes(dir.toLowerCase()), 'visitor projection must not leak local paths');

  const concurrent = await post(server, `/api/projects/${p}/profile/proposals`, {
    kind: 'correction', section: 'navigation', id: 'main', patch: { pattern: 'Bottom tabs' }, reason: 'Update navigation',
  });
  assert.equal(concurrent.status, 200, concurrent.text);

  // Owner engineering applies visitor's correction proposal -> clears pending hold on feature
  const applyVisitorProp = await post(server, `/api/projects/${p}/profile/proposals/${visitorAccept.json.proposal.id}/apply`, {
    baseDigest: rev1.digest,
    reason: 'Approved Vera button correction',
  });
  assert.equal(applyVisitorProp.status, 200, applyVisitorProp.text);
  const rev2 = applyVisitorProp.json.profile;
  const afterApproval = readRecord(dir, f);
  assert.equal(afterApproval.profilePendingCorrection.status, 'applied');
  assert.equal(afterApproval.handoff.version, handOff.json.record.handoff.version);
  assert.equal(afterApproval.handoff.accepted, null);
  assert.equal(applyVisitorProp.json.returnedForRevision, undefined);

  const staleProposal = await post(server, `/api/projects/${p}/profile/proposals/${concurrent.json.proposal.id}/apply`, {
    baseDigest: rev2.digest, reason: 'Publish the navigation proposal', requestId: 'stale-proposal-new-base',
  });
  assert.equal(staleProposal.status, 409, staleProposal.text);
  assert.equal(readCurrentProfile(dir).profile.digest, rev2.digest);

  // Now simulate crash during owner engineering transactional acceptance + retry with same requestId
  const latestFp = recordRevision(readRecord(dir, f));
  const payload = {
    op: 'accept',
    args: [{
      items: [
        { kind: 'convention', id: 'empty-chart', action: 'correct', value: 'Show manual-entry prompt when empty', reason: 'Verified in app' },
      ],
      profileBaseDigest: rev2.digest,
      reason: 'Confirm and correct on accept',
    }],
    base: latestFp,
    requestId: 'owner-accept-atomic-1',
  };
  // First attempt throws inside afterAcceptFiles after staging .transaction.json -> 500
  const crashed = await post(server, `${base}/op`, payload);
  assert.equal(crashed.status, 500);

  // Retry with the exact same requestId recovers the transaction and replays cleanly -> ONE profile revision & ONE acceptance!
  const retried = await post(server, `${base}/op`, payload);
  assert.equal(retried.status, 200, retried.text);
  assert.equal(retried.json.replayed, true);
  assert.ok(retried.json.record.handoff.accepted);
  assert.equal(retried.json.record.handoff.accepted.receipt.corrected, 1);
  assert.equal(listProfileRevisions(dir).length, 3, 'exactly rev1, rev2 (visitor prop), and one rev3 (atomic accept)');

  // Also test local export into a separate approved repo root
  const separateRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'playout-export-repo-'));
  t.after(() => fs.rmSync(separateRepo, { recursive: true, force: true }));
  const projJsonPath = path.join(dir, '.playout', 'playout.json');
  const settings = JSON.parse(fs.readFileSync(projJsonPath, 'utf8'));
  settings.repo = separateRepo;
  fs.writeFileSync(projJsonPath, JSON.stringify(settings, null, 2));
  const blindExport = await post(server, `/api/projects/${p}/profile/export`, { mode: 'repo', includeAgentsSection: true });
  assert.equal(blindExport.status, 400, 'an export over the repository\'s profile names the one the person saw');
  assert.equal(blindExport.json.reason, 'no-base');
  const { repoRevision } = (await call(server, 'GET', `/api/projects/${p}/profile`)).json;
  const expRepo = await post(server, `/api/projects/${p}/profile/export`, { mode: 'repo', includeAgentsSection: true, base: repoRevision });
  assert.equal(expRepo.status, 200, expRepo.text);
  const again = await post(server, `/api/projects/${p}/profile/export`, { mode: 'repo', includeAgentsSection: true, base: repoRevision });
  assert.equal(again.status, 409, 'the pointer changed since that read');
  assert.ok(fs.existsSync(path.join(separateRepo, '.playout', 'profile', 'current.json')));
  assert.ok(fs.existsSync(path.join(separateRepo, '.playout', 'profile', 'AGENTS-interface.md')));
});

test('behavior-changing correction returns slice for revision; ordinary visitor engineering acceptance works; owner product seat cannot publish', async (t) => {
  const pkg = createProfilePackage();
  t.after(() => pkg.stopMonitors());

  const { server, p, dir, f, base } = await world(t, { share: true, ready: true, deps: { packages: [pkg] } });
  initGitRepo(dir);

  // Visitor submits interview suggestion; owner in product seat cannot apply (403); owner switches to engineering and applies
  const visitorProd = await join(server, { name: 'Pat', seat: 'product' });
  const vInterview = await post(server, `/api/projects/${p}/profile/proposals`, {
    kind: 'interview',
    answers: { platforms: 'iPhone', framework: 'SwiftUI', minOS: 'iOS 17', designSystem: 'Strength UI', fixed: 'Confirm deletes' },
  }, { remote, cookie: visitorProd });
  assert.equal(vInterview.status, 200, vInterview.text);

  // Owner sets seat to product -> 403 on apply
  const ownerProd = await post(server, '/api/me', { name: 'Lane', seat: 'product' });
  const ownerCookie = ownerProd.headers['set-cookie']?.[0]?.split(';')[0];
  const deniedApply = await post(server, `/api/projects/${p}/profile/proposals/${vInterview.json.proposal.id}/apply`, {
    baseDigest: null,
    reason: 'Try from product seat',
  }, { cookie: ownerCookie });
  assert.equal(deniedApply.status, 403);

  // Owner switches to engineering -> 200 on apply
  await post(server, '/api/me', { name: 'Morgan', seat: 'engineering' }, { cookie: ownerCookie });
  const okApply = await post(server, `/api/projects/${p}/profile/proposals/${vInterview.json.proposal.id}/apply`, {
    baseDigest: null,
    reason: 'Approve interview baseline',
  }, { cookie: ownerCookie });
  assert.equal(okApply.status, 200, okApply.text);
  const rev1 = okApply.json.profile;

  // Hand off f, then owner engineering submits a correction with changesProductBehavior: true -> returns slice for revision!
  await post(server, '/api/me', { name: 'Lane', seat: 'lead' }, { cookie: ownerCookie });
  const hand1 = await post(server, `${base}/op`, { op: 'handOff', args: [] }, { cookie: ownerCookie });
  assert.equal(hand1.status, 200, hand1.text);

  const returned = await post(server, `${base}/op`, {
    op: 'accept',
    args: [{
      items: [{
        kind: 'convention',
        id: 'confirm-deletes',
        action: 'correct',
        value: 'Archive instead of hard delete',
        changesProductBehavior: true,
        reason: 'Policy changed to soft archive',
      }],
      profileBaseDigest: rev1.digest,
    }],
    base: hand1.json.revision,
    requestId: 'accept-behavior-change-1',
  }, { cookie: ownerCookie });
  assert.equal(returned.status, 200, returned.text);
  assert.equal(returned.json.returnedForRevision, true);
  assert.equal(returned.json.record.handoff, null, 'slice must be returned for revision before release');
  assert.ok(returned.json.profile, 'profile correction still recorded');

  // Re-hand off and let a joined VISITOR engineering seat accept with confirmations only (no profile writes) -> succeeds!
  const hand2 = await post(server, `${base}/op`, { op: 'handOff', args: [] }, { cookie: ownerCookie });
  assert.equal(hand2.status, 200, hand2.text);
  const visitorEng = await join(server, { name: 'Dev', seat: 'engineering' });
  const visitorConfirm = await post(server, `${base}/op`, {
    op: 'accept',
    args: [{
      items: [{ kind: 'component', id: 'button', action: 'confirm' }],
    }],
    base: hand2.json.revision,
    requestId: 'visitor-confirm-1',
  }, { remote, cookie: visitorEng });
  assert.equal(visitorConfirm.status, 200, visitorConfirm.text);
  assert.ok(visitorConfirm.json.record.handoff.accepted);
  assert.equal(visitorConfirm.json.record.handoff.accepted.by, 'Dev');
  assert.equal(visitorConfirm.json.receipt.confirmed, 1);
});

test('approving a visitor behavior correction reopens the exact hand-off for product review', async (t) => {
  const { server, p, dir, f, base } = await world(t, {
    share: true, ready: true, deps: { packages: [createProfilePackage()] },
  });
  const op = (op, args = [], extra) => post(server, `${base}/op`, { op, args }, extra);
  const handoff = await op('handOff');
  assert.equal(handoff.status, 200, handoff.json.error);
  const version = handoff.json.record.handoff.version;
  const cookie = await join(server, { name: 'Vera', seat: 'engineering' });
  const visitor = { remote, cookie };
  const submitted = await op('accept', [{
    items: [
      { kind: 'component', id: 'button', action: 'correct', value: 'StrengthButton' },
      { kind: 'note', id: 'empty-state', action: 'correct', value: 'Show a setup prompt when empty', changesProductBehavior: true },
    ],
    profileBaseDigest: null,
  }], visitor);
  assert.equal(submitted.status, 200, submitted.json.error);
  assert.equal(submitted.json.waitingForProfileCorrection, true);
  assert.equal(submitted.json.record.handoff.version, version);
  assert.equal((await op('accept')).status, 409);
  assert.equal((await post(server, `${base}/build`, {})).status, 409);

  const url = `/api/projects/${p}/profile/proposals/${submitted.json.proposal.id}/apply`;
  const payload = { baseDigest: null, reason: 'Verified the corrections', requestId: 'approve-visitor-behavior' };
  const approved = await post(server, url, payload);
  assert.equal(approved.status, 200, approved.json.error);
  const record = readRecord(dir, f);
  assert.equal(record.handoff, null, 'approval must reopen the handed-off spec');
  assert.equal(approved.json.returnedForRevision, true);
  assert.equal(record.profileRef.digest, approved.json.profile.digest);
  assert.equal(record.profilePendingCorrection.status, 'applied');
  assert.ok(Object.values(record.orders).every(({ state }) => state === 'draft'));
  const review = record.comments.find((comment) => comment.on.kind === 'slice');
  assert.equal(review.on.ref, version);
  assert.equal(review.author, 'Vera');
  assert.match(review.text, /Show a setup prompt when empty/);
  assert.equal(record.assumptionResolutions.returnedForRevision, true);

  const retry = await post(server, url, payload);
  assert.equal(retry.status, 200, retry.json.error);
  assert.equal(retry.json.replayed, true);
  assert.equal(readRecord(dir, f).comments.length, record.comments.length);
  assert.equal(listProfileRevisions(dir).length, 1);
  assert.equal((await op('accept')).status, 409);
  assert.equal((await op('handOff')).status, 409);
  assert.equal((await post(server, `${base}/build`, {})).status, 409);
  assert.equal((await op('setOrderState', [Object.keys(record.orders)[0], 'ready'])).status, 409);
  assert.equal((await op('withdraw', [review.id], visitor)).status, 409);
  assert.equal((await op('back', [review.id, 'keep'], visitor)).status, 200);
  assert.equal((await op('settle', [review.id], visitor)).status, 409);
  const product = { remote, cookie: await join(server, { name: 'Pat', seat: 'product' }) };
  assert.equal((await op('back', [review.id, 'keep'], product)).status, 200);
  assert.equal((await op('settle', [review.id], product)).status, 200);
  assert.equal((await op('handOff')).status, 200);
  assert.equal((await op('accept', [], visitor)).status, 200);
  const appliedAfterAcceptance = await post(server, url, payload);
  assert.equal(appliedAfterAcceptance.status, 200, appliedAfterAcceptance.json.error);
  assert.equal(appliedAfterAcceptance.json.replayed, true);
  assert.equal(readRecord(dir, f).handoff.accepted.by, 'Vera');
});
