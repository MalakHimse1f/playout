import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import * as R from '../../src/core/record.js';
import { registerRenderExtension, renderSpec, unregisterRenderExtension } from '../../src/core/render.js';
import { registerPlaybookCore, unregisterPlaybookCore } from '../../src/core/playbook-policy.js';
import { createPlaybookPackage, exportPlaybookOutputs } from '../../src/server/playbook.js';
import { STALE_MESSAGE } from '../../src/server/http.js';
import { registerExportHook, unregisterExportHook } from '../../src/server/pipeline.js';
import { readProject, readRecord, saveRecord } from '../../src/server/store.js';
import { VISITOR_ADDRESS, call, finished, join, world } from './helpers.test.js';

const remote = VISITOR_ADDRESS;
const get = (server, url, opts = {}) => call(server, 'GET', url, opts);
const post = (server, url, body, opts = {}) => call(server, 'POST', url, { ...opts, body });
const put = (server, url, body, opts = {}) => call(server, 'PUT', url, { ...opts, body });

function mountCore(t) {
  registerPlaybookCore({
    registerReadyCheck: R.registerReadyCheck,
    registerPolicyAdapter: R.registerPolicyAdapter,
    registerRenderExtension,
  });
  registerExportHook('playbook-outputs', exportPlaybookOutputs);
  t.after(() => {
    unregisterPlaybookCore({
      unregisterReadyCheck: R.unregisterReadyCheck,
      unregisterPolicyAdapter: R.unregisterPolicyAdapter,
      unregisterRenderExtension,
    });
    unregisterExportHook('playbook-outputs');
  });
}

test('playbook trial on released snapshot mutates nothing, compares saved vs proposed, and preserves released export after apply', async (t) => {
  mountCore(t);
  const { server, dir, p, f, base } = await world(t, { ready: true, share: true, deps: { packages: [createPlaybookPackage()] } });
  const ownerProd = await post(server, '/api/me', { name: 'Lane', seat: 'product' });
  const visitorEng = await join(server, { name: 'Morgan', seat: 'engineering' });

  // Hand off the first slice so we have a real released snapshot.
  const handed = await post(server, `${base}/op`, { op: 'handOff', args: [] }, { cookie: ownerProd.cookie });
  assert.equal(handed.status, 200, handed.text);
  const releasedBefore = readRecord(dir, f);
  const specBefore = renderSpec(releasedBefore, readProject(dir).settings);

  // Create a second active (unhanded-off) feature to verify legacy pinning before changing project defaults.
  const activeRes = await post(server, `/api/projects/${p}/features`, { brief: 'Track weekly streaks.', title: 'Weekly streaks' });
  assert.equal(activeRes.status, 200, activeRes.text);
  const activeId = activeRes.json.record.id;

  // Proposed playbook adds an analytics slot and tracker output mapping.
  const projBefore = (await get(server, `/api/projects/${p}`)).json;
  const proposedPlaybook = {
    ...projBefore.settings.playbook,
    slots: [{ id: 'event', label: 'Analytics event', level: 'scenario', sizes: ['feature'], readers: ['engineering'] }],
    outputs: { format: 'tracker-json', tracker: 'GitHub', fields: { title: 'title', body: 'scenarioMarkdown', estimate: 'size' }, harness: 'work-order-md' },
  };

  // Pure trial preview on released slice (both owner and visitor can preview, zero disk mutation).
  const recordFile = path.join(dir, '.playout', 'features', f, 'record.json');
  const rawBefore = fs.readFileSync(recordFile, 'utf8');
  const preview = await post(server, `/api/projects/${p}/playbook/preview`, {
    playbook: proposedPlaybook,
    base: projBefore.revision,
    snapshotId: f,
  });
  assert.equal(preview.status, 200, preview.text);
  assert.equal(preview.json.hasPastSlices, true);
  assert.equal(preview.json.comparedCount, 1);
  assert.equal(preview.json.wouldFailCount, 1);
  assert.equal(preview.json.selected.saved.pass, true);
  assert.equal(preview.json.selected.proposed.pass, false);
  assert.ok(preview.json.selected.newlyFailing.some((c) => c.id === 'playbook-slots'));
  assert.ok(preview.json.selected.proposed.mappedOrders.items.length > 0);
  assert.equal(fs.readFileSync(recordFile, 'utf8'), rawBefore, 'preview never mutates disk');

  // Visitor can also preview; stale base returns 409.
  const guestPreview = await post(server, `/api/projects/${p}/playbook/preview`, { playbook: proposedPlaybook }, { remote, cookie: visitorEng });
  assert.equal(guestPreview.status, 200);
  const stalePreview = await post(server, `/api/projects/${p}/playbook/preview`, { playbook: proposedPlaybook, base: 'stale-rev' });
  assert.equal(stalePreview.status, 409);
  assert.equal(stalePreview.json.error, STALE_MESSAGE);

  // Visitor in product seat can propose; engineering (visitor) approves engineering-owned slots/outputs; owner applies!
  const propRes = await post(server, `/api/projects/${p}/playbook/proposals`, {
    title: 'Require analytics event',
    reason: 'Every feature scenario needs an event.',
    playbook: proposedPlaybook,
    base: projBefore.revision,
    requestId: 'prop-event-1',
  }, { cookie: ownerProd.cookie });
  assert.equal(propRes.status, 200, propRes.text);
  const propId = propRes.json.proposal.id;
  // Replaying same requestId returns committed proposal once.
  const propReplay = await post(server, `/api/projects/${p}/playbook/proposals`, {
    title: 'Require analytics event',
    reason: 'Every feature scenario needs an event.',
    playbook: proposedPlaybook,
    base: projBefore.revision,
    requestId: 'prop-event-1',
  }, { cookie: ownerProd.cookie });
  assert.equal(propReplay.json.replayed, true);
  assert.equal(propReplay.json.proposal.id, propId);

  // Owner in product seat cannot apply engineering-owned change before engineering approves.
  const earlyApply = await post(server, `/api/projects/${p}/playbook/proposals/${propId}/apply`, {
    base: projBefore.revision,
  }, { cookie: ownerProd.cookie });
  assert.equal(earlyApply.status, 403);

  // Visitor in engineering seat approves the proposal (cannot apply because visitor is not machine owner).
  const engAppr = await post(server, `/api/projects/${p}/playbook/proposals/${propId}/approve`, {
    outcome: 'approve',
    proposalDigest: propRes.json.proposal.digest,
    reason: 'Checked trial on Habit tracker.',
    requestId: 'appr-eng-1',
  }, { remote, cookie: visitorEng });
  assert.equal(engAppr.status, 200, engAppr.text);
  assert.equal(engAppr.json.proposal.readyToApply, true);

  const visitorApply = await post(server, `/api/projects/${p}/playbook/proposals/${propId}/apply`, {}, { remote, cookie: visitorEng });
  assert.equal(visitorApply.status, 403);

  // The current draft and released slice keep the rules they started with.
  const applied = await post(server, `/api/projects/${p}/playbook/proposals/${propId}/apply`, {
    base: projBefore.revision,
    proposalDigest: propRes.json.proposal.digest,
    requestId: 'apply-event-1',
  }, { cookie: ownerProd.cookie });
  assert.equal(applied.status, 200, applied.text);
  assert.deepEqual(applied.json.pinnedFeatures, []);
  assert.equal(readRecord(dir, activeId).playbookPin.playbook.slots, undefined);
  assert.equal(readProject(dir).settings.playbook.slots.length, 1);

  // Old released slice renders identically to before.
  const specAfter = renderSpec(readRecord(dir, f), readProject(dir).settings);
  assert.equal(specAfter, specBefore);

  // Export hook writes mapped-orders.json and mapped-orders.md for a slice using the new playbook.
  const nextRes = await post(server, `/api/projects/${p}/features`, { brief: 'Export test feature.' });
  assert.equal(nextRes.status, 200);
  const expJob = await post(server, `/api/projects/${p}/features/${nextRes.json.record.id}/run`, { from: 'ground', to: 'plan', auto: true });
  assert.equal(expJob.status, 200, expJob.text);
  const doneJob = await finished(server, expJob.json.job.id);
  assert.equal(doneJob.state, 'done', doneJob.error);
  const mappedJsonPath = path.join(dir, '.playout', 'features', nextRes.json.record.id, 'out', 'mapped-orders.json');
  const mappedMdPath = path.join(dir, '.playout', 'features', nextRes.json.record.id, 'out', 'mapped-orders.md');
  assert.ok(fs.existsSync(mappedJsonPath), 'mapped-orders.json written beside backlog.json');
  assert.ok(fs.existsSync(mappedMdPath), 'mapped-orders.md written beside orders');
});

test('part ownership and guarantees are enforced on raw settings saves, templates, setup/apply, and undo', async (t) => {
  mountCore(t);
  const { server, p } = await world(t, { share: true, deps: { packages: [createPlaybookPackage()] } });
  const ownerProd = await post(server, '/api/me', { name: 'Lane', seat: 'product' });
  const visitorEng = await join(server, { name: 'Morgan', seat: 'engineering' });

  const proj = (await get(server, `/api/projects/${p}`)).json;
  const baseSettings = proj.settings;

  // Guarantee violation on raw PUT playout.json (removing Decide) -> 400 with guarantee text.
  const noDecide = { ...baseSettings, playbook: { ...baseSettings.playbook, steps: ['brief', 'research', 'spec'] } };
  const badSave = await put(server, `/api/projects/${p}/files/playout.json`, { text: JSON.stringify(noDecide) }, { cookie: ownerProd.cookie });
  assert.equal(badSave.status, 400);
  assert.match(badSave.json.error, /Guarantee 1/i);

  // Product cannot write engineering-owned slots via raw PUT playout.json.
  const withSlots = { ...baseSettings, playbook: { ...baseSettings.playbook, slots: [{ id: 'ev', label: 'Event', level: 'scenario' }] } };
  const prodSlots = await put(server, `/api/projects/${p}/files/playout.json`, { text: JSON.stringify(withSlots) }, { cookie: ownerProd.cookie });
  assert.equal(prodSlots.status, 403);
  assert.match(prodSlots.json.error, /Engineering owns/i);

  // Product cannot edit lead-owned backers.
  const withBackers = { ...baseSettings, playbook: { ...baseSettings.playbook, backingRules: [{ when: 'screen', roles: ['product', 'engineering', 'design'] }] } };
  const prodBackers = await put(server, `/api/projects/${p}/files/playout.json`, { text: JSON.stringify(withBackers) }, { cookie: ownerProd.cookie });
  assert.equal(prodBackers.status, 403);
  assert.match(prodBackers.json.error, /lead seat/i);

  // Joint part (steps / template): raw PUT without two distinct human approvals is refused (409).
  const switchedTpl = { ...baseSettings, playbook: { ...baseSettings.playbook, template: 'story' } };
  const soloTpl = await put(server, `/api/projects/${p}/files/playout.json`, { text: JSON.stringify(switchedTpl) }, { cookie: ownerProd.cookie });
  assert.equal(soloTpl.status, 409);

  // Raw template write PUT /files/templates/ours.md also enforces joint ownership!
  const soloTemplateFile = await put(server, `/api/projects/${p}/files/templates/ours.md`, { text: '# {{title}}\n\n{{summary}}\n' }, { cookie: ownerProd.cookie });
  assert.equal(soloTemplateFile.status, 409);

  // Create a joint proposal for template switch.
  const prop = await post(server, `/api/projects/${p}/playbook/proposals`, {
    title: 'Use story template',
    reason: 'Team prefers user stories.',
    playbook: switchedTpl.playbook,
    base: proj.revision,
  }, { cookie: ownerProd.cookie });
  assert.equal(prop.status, 200, prop.text);
  const pid = prop.json.proposal.id;
  const digest = prop.json.proposal.digest;

  // Lane approves as product.
  const p1 = await post(server, `/api/projects/${p}/playbook/proposals/${pid}/approve`, { outcome: 'approve', proposalDigest: digest }, { cookie: ownerProd.cookie });
  assert.equal(p1.status, 200, p1.text);

  // Lane switches seat and display name (same browser cookie / identity!) -> refused!
  await post(server, '/api/me', { name: 'Lane Renamed', seat: 'engineering' }, { cookie: ownerProd.cookie });
  const sameHuman = await post(server, `/api/projects/${p}/playbook/proposals/${pid}/approve`, { outcome: 'approve', proposalDigest: digest }, { cookie: ownerProd.cookie });
  assert.equal(sameHuman.status, 409);
  assert.match(sameHuman.json.error, /Waiting for a second person/i);

  // Morgan (distinct visitor identity in engineering seat) approves -> now setup/apply succeeds!
  const p2 = await post(server, `/api/projects/${p}/playbook/proposals/${pid}/approve`, { outcome: 'approve', proposalDigest: digest }, { remote, cookie: visitorEng });
  assert.equal(p2.status, 200, p2.text);
  assert.equal(p2.json.proposal.readyToApply, true);

  const applied = await post(server, `/api/projects/${p}/setup/apply`, {
    base: proj.revision,
    changes: [{ file: 'playout.json', find: '"template": "gwt"', replace: '"template": "story"', why: 'Use story template.' }],
  }, { cookie: ownerProd.cookie });
  assert.equal(applied.status, 200, applied.text);
  assert.equal(applied.json.settings.playbook.template, 'story');

  // Undo (restore) enforces the exact same joint ownership rules!
  const undoBlocked = await post(server, `/api/projects/${p}/setup/apply`, {
    restore: applied.json.receipt.id,
    base: applied.json.revision,
  }, { cookie: ownerProd.cookie });
  assert.equal(undoBlocked.status, 409);
});

test('custom Design backer invite binds visitor identity without granting owner access and enables screen comment settlement', async (t) => {
  mountCore(t);
  const { server, p, base, dir, f } = await world(t, { ready: true, share: true, deps: { packages: [createPlaybookPackage()] } });
  const legacy = readRecord(dir, f);
  delete legacy.playbookPin;
  saveRecord(dir, legacy);
  const lead = await post(server, '/api/me', { name: 'Alex', seat: 'lead' });
  const visitorEng = await join(server, { name: 'Morgan', seat: 'engineering' });
  const visitorDes = await join(server, { name: 'Sam', seat: 'product' });

  // Lead configures Design backing rule on screen decisions.
  const proj = (await get(server, `/api/projects/${p}`)).json;
  const withDesignRule = {
    ...proj.settings,
    playbook: {
      ...proj.settings.playbook,
      backingRules: [{ id: 'screen-design', when: 'screen', roles: ['product', 'engineering', 'design'] }],
    },
  };
  const saved = await put(server, `/api/projects/${p}/files/playout.json`, { text: JSON.stringify(withDesignRule) }, { cookie: lead.cookie });
  assert.equal(saved.status, 200, saved.text);

  // Lead issues an owner-bound invite code for Design role.
  const inv = await post(server, `/api/projects/${p}/playbook/invites`, { role: 'design', label: 'Sam' }, { cookie: lead.cookie });
  assert.equal(inv.status, 200, inv.text);
  assert.ok(inv.json.code);

  // Visitor cannot issue invites (403).
  const guestInv = await post(server, `/api/projects/${p}/playbook/invites`, { role: 'qa' }, { remote, cookie: visitorDes });
  assert.equal(guestInv.status, 403);

  // Sam (visitor) claims invite code -> bound to design role, STILL has zero machine access (403 on import).
  const claimed = await post(server, `/api/projects/${p}/playbook/invites/claim`, { code: inv.json.code }, { remote, cookie: visitorDes });
  assert.equal(claimed.status, 200, claimed.text);
  assert.equal(claimed.json.claimed.role, 'design');
  // Invites (code hashes, who made and claimed them) stay on this Mac; the tracked roles file holds the roles only.
  const tracked = fs.readFileSync(path.join(dir, '.playout', 'playbook-roles.json'), 'utf8');
  assert.doesNotMatch(tracked, /codeHash|claimedBy|createdBy|invites/);
  const local = JSON.parse(fs.readFileSync(path.join(dir, '.playout', 'playbook-invites.json'), 'utf8'));
  assert.equal(local.invites[0].claimedBy !== null && local.invites[0].codeHash.length, 64);
  const stillVisitor = await post(server, `/api/projects/${p}/playbook/import`, { presetId: 'sprint' }, { remote, cookie: visitorDes });
  assert.equal(stillVisitor.status, 403);

  // Open a comment on a screen decision and add a version.
  await post(server, '/api/me', { name: 'Lane', seat: 'product' }, { cookie: lead.cookie });
  const ownerCookie = lead.cookie;
  const feat = (await get(server, base)).json.record;
  const screenDec = R.allDecisions(feat).find((d) => d.kind === 'screen');
  const alt = screenDec.options.find((o) => o.id !== feat.choices[screenDec.id].option).id;
  await post(server, `${base}/op`, { op: 'comment', args: [{ on: { kind: 'decision', ref: screenDec.id }, kind: 'style', text: 'Refine screen.' }] }, { cookie: ownerCookie });
  await post(server, `${base}/op`, { op: 'addVersion', args: ['c1', { id: 'v1', name: 'Alt', kind: 'other-option', pick: alt, why: 'Better visual hierarchy.' }] }, { cookie: ownerCookie });

  // Product (owner) + Engineering (Morgan) back -> cannot settle yet without Design (Sam).
  const pb1 = await post(server, `${base}/op`, { op: 'back', args: ['c1', 'v1'] }, { cookie: ownerCookie });
  assert.equal(pb1.status, 200, pb1.text);
  const pb2 = await post(server, `${base}/op`, { op: 'back', args: ['c1', 'v1'] }, { remote, cookie: visitorEng });
  assert.equal(pb2.status, 200, pb2.text);
  const noDesign = await post(server, `${base}/op`, { op: 'settle', args: ['c1'] }, { cookie: ownerCookie });
  assert.equal(noDesign.status, 409);
  assert.match(noDesign.json.error, /design/i);

  // Sam backs as design via backRole -> now settles cleanly!
  const designBack = await post(server, `${base}/op`, { op: 'backRole', args: ['c1', 'design', 'v1'] }, { remote, cookie: visitorDes });
  assert.equal(designBack.status, 200, designBack.text);
  const settled = await post(server, `${base}/op`, { op: 'settle', args: ['c1'] }, { cookie: ownerCookie });
  assert.equal(settled.status, 200, settled.text);
  assert.equal(settled.json.record.comments[0].state, 'settled');
});

test('portable playbook bundle round-trips between two projects and enforces safe read query & masking', async (t) => {
  mountCore(t);
  const { server, p } = await world(t, { ready: true, share: true, deps: { packages: [createPlaybookPackage()] } });
  const visitor = await join(server, { name: 'Pat', seat: 'product' });

  // Safe read query rejects filesystem path params on GET /playbook/export.
  const badQuery = await get(server, `/api/projects/${p}/playbook/export?path=../../etc/passwd`);
  assert.equal(badQuery.status, 400);

  // Export portable bundle.
  const exp = await get(server, `/api/projects/${p}/playbook/export`, { remote, cookie: visitor });
  assert.equal(exp.status, 200, exp.text);
  assert.equal(exp.json.kind, 'playout-playbook-bundle');
  assert.equal(exp.json.repo, undefined);
  assert.equal(exp.json.checks, undefined);
  assert.equal(exp.json.routing, undefined);

  // Modify bundle as a second team and import into project (owner only).
  const teamTwoBundle = {
    ...exp.json,
    name: 'Team Two Playbook',
    playbook: {
      ...exp.json.playbook,
      slots: [{ id: 'a11y', label: 'Accessibility note', level: 'scenario', sizes: ['feature'], readers: ['engineering'] }],
    },
  };
  const guestImport = await post(server, `/api/projects/${p}/playbook/import`, { bundle: teamTwoBundle }, { remote, cookie: visitor });
  assert.equal(guestImport.status, 403);

  const imported = await post(server, `/api/projects/${p}/playbook/import`, { bundle: teamTwoBundle, createProposal: true });
  assert.equal(imported.status, 200, imported.text);
  assert.equal(imported.json.ok, true);
  assert.ok(imported.json.diff.some((d) => d.field === 'slots'));
  assert.ok(imported.json.proposal.id);
});

test('feature ops (setSlotAnswer, requestDeparture, approveDeparture), setup changes preview, and no-historical-trial receipt work end to end', async (t) => {
  mountCore(t);
  const { server, p, base } = await world(t, { ready: true, share: true, deps: { packages: [createPlaybookPackage()] } });
  const ownerProd = await post(server, '/api/me', { name: 'Lane', seat: 'product' });
  const visitorEng = await join(server, { name: 'Morgan', seat: 'engineering' });

  // Preview setup changes array on a project with NO released snapshot -> noHistoricalTrial: true + draft preview.
  const proj = (await get(server, `/api/projects/${p}`)).json;
  const setupPreview = await post(server, `/api/projects/${p}/playbook/preview`, {
    changes: [{ file: 'playout.json', find: '"inflight": 2', replace: '"inflight": 3', why: 'Allow 3 orders in flight.' }],
    base: proj.revision,
  });
  assert.equal(setupPreview.status, 200, setupPreview.text);
  assert.equal(setupPreview.json.hasPastSlices, false);
  assert.equal(setupPreview.json.noHistoricalTrial, true);
  assert.equal(setupPreview.json.draftResults.length, 1);

  // Proposal created & applied with no past slice records "[no historical trial]" in settings history.
  const prop = await post(server, `/api/projects/${p}/playbook/proposals`, {
    title: 'Raise in-flight limit and add slot',
    reason: 'Require analytics event on features.',
    playbook: {
      ...proj.settings.playbook,
      inflight: 3,
      slots: [{ id: 'event', label: 'Analytics event', level: 'scenario', sizes: ['feature'], readers: ['engineering'] }],
    },
    base: proj.revision,
  }, { cookie: ownerProd.cookie });
  assert.equal(prop.status, 200, prop.text);
  assert.equal(prop.json.proposal.trial.noHistoricalTrial, true);
  await post(server, `/api/projects/${p}/playbook/proposals/${prop.json.proposal.id}/approve`, {
    outcome: 'approve',
    proposalDigest: prop.json.proposal.digest,
  }, { remote, cookie: visitorEng });
  const applied = await post(server, `/api/projects/${p}/playbook/proposals/${prop.json.proposal.id}/apply`, {
    base: proj.revision,
    proposalDigest: prop.json.proposal.digest,
  }, { cookie: ownerProd.cookie });
  assert.equal(applied.status, 200, applied.text);
  assert.match(applied.json.receipt.changes[0].why, /no historical trial/i);

  // Feature ops: setSlotAnswer on a new slice that inherits the slot rule.
  const feat2Res = await post(server, `/api/projects/${p}/features`, { brief: 'Track daily water.' });
  const f2 = feat2Res.json.record.id;
  const base2 = `/api/projects/${p}/features/${f2}`;
  await finished(server, (await post(server, `${base2}/run`, { from: 'ground', to: 'decisions', auto: true })).json.job.id);
  const rec2 = (await get(server, base2)).json.record;
  const firstScen = R.scenarios(rec2, 1)[0];

  const badSlot = await post(server, `${base2}/op`, {
    op: 'setSlotAnswer',
    args: [{ slot: 'event', scopeId: firstScen.id, refKind: 'decision', refId: 'missing-id', value: 'water_logged' }],
  }, { cookie: ownerProd.cookie });
  assert.equal(badSlot.status, 409);

  const okSlot = await post(server, `${base2}/op`, {
    op: 'setSlotAnswer',
    args: [{ slot: 'event', scopeId: firstScen.id, refKind: 'decision', refId: firstScen.id, value: 'water_logged' }],
  }, { cookie: ownerProd.cookie });
  assert.equal(okSlot.status, 200, okSlot.text);
  assert.equal(okSlot.json.record.slotAnswers[`event::${firstScen.id}`].value, 'water_logged');

  // Departure: removing Decide is refused with guarantee; skipping Layout needs two distinct humans.
  const badDep = await post(server, `${base2}/op`, {
    op: 'requestDeparture',
    args: [{ step: 'decide', reason: 'Skip decisions.' }],
  }, { cookie: ownerProd.cookie });
  assert.equal(badDep.status, 409);
  assert.match(badDep.json.error, /guarantee 1/i);

  const reqDep = await post(server, `${base2}/op`, {
    op: 'requestDeparture',
    args: [{ step: 'layout', scope: 'slice-1', reason: 'Uses existing screen unchanged.' }],
  }, { cookie: ownerProd.cookie });
  assert.equal(reqDep.status, 200, reqDep.text);
  const depId = reqDep.json.record.departures[0].id;

  // Lane approves as product; Morgan (visitor, engineering) approves -> departure becomes approved!
  const dep1 = await post(server, `${base2}/op`, { op: 'approveDeparture', args: [depId, 'approved'] }, { cookie: ownerProd.cookie });
  assert.equal(dep1.status, 200, dep1.text);
  assert.equal(dep1.json.record.departures[0].status, 'pending');
  const dep2 = await post(server, `${base2}/op`, { op: 'approveDeparture', args: [depId, 'approved'] }, { remote, cookie: visitorEng });
  assert.equal(dep2.status, 200, dep2.text);
  assert.equal(dep2.json.record.departures[0].status, 'approved');
});

test('invites an older Playout kept in playbook-roles.json leave the tracked file as soon as the project opens', async (t) => {
  mountCore(t);
  const { server, p, dir } = await world(t, { share: true, deps: { packages: [createPlaybookPackage()] } });
  const code = 'older-invite-code';
  const hash = (await import('node:crypto')).createHash('sha256').update(code).digest('hex');
  fs.writeFileSync(path.join(dir, '.playout', 'playbook-roles.json'), JSON.stringify({ v: 1, roles: {}, invites: [{ id: 'inv-old', role: 'design', label: 'Sam', codeHash: hash, createdBy: 'Lane', at: '2026-12-01T10:00:00.000Z', claimedBy: null, claimedAt: null }] }));
  readProject(dir);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, '.playout', 'playbook-roles.json'), 'utf8')).invites, undefined, 'moved on open, before any roles write');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, '.playout', 'playbook-invites.json'), 'utf8')).invites[0].codeHash, hash);
  const sam = await join(server, { name: 'Sam', seat: 'product' });
  const claimed = await post(server, `/api/projects/${p}/playbook/invites/claim`, { code }, { remote, cookie: sam });
  assert.equal(claimed.status, 200, claimed.text);
  const tracked = JSON.parse(fs.readFileSync(path.join(dir, '.playout', 'playbook-roles.json'), 'utf8'));
  assert.equal(tracked.invites, undefined, 'dropped from the tracked file on the next write');
  assert.equal(tracked.roles.design.length, 1);
  const local = JSON.parse(fs.readFileSync(path.join(dir, '.playout', 'playbook-invites.json'), 'utf8'));
  assert.equal(local.invites[0].id, 'inv-old');
  assert.ok(local.invites[0].claimedBy);
});

test('a playbook proposal, an import proposal, an apply and a role change with no revision are refused and write nothing', async (t) => {
  const { server, p, dir } = await world(t, { share: true, deps: { packages: [createPlaybookPackage()] } });
  const files = () => ['playout.json', 'playbook-proposals.json', 'playbook-roles.json'].map((name) => (fs.existsSync(path.join(dir, '.playout', name)) ? fs.readFileSync(path.join(dir, '.playout', name), 'utf8') : null));
  const before = files();
  const blind = (url, body) => call(server, 'POST', `/api/projects/${p}/playbook/${url}`, { body, noBase: true });
  for (const [url, body] of [
    ['proposals', { title: 'x', reason: 'y', playbook: { inflight: 3 } }],
    ['import', { presetId: 'sprint', createProposal: true }],
    ['roles', { role: 'design', identity: 'owner:lane' }],
  ]) {
    const refused = await blind(url, body);
    assert.equal(refused.status, 400, `${url}: ${refused.text}`);
    assert.equal(refused.json.reason, 'no-base');
  }
  const made = await post(server, `/api/projects/${p}/playbook/proposals`, { title: 'x', reason: 'y', playbook: { inflight: 3 } });
  assert.equal(made.status, 200, made.text);
  const apply = await blind(`proposals/${made.json.proposal.id}/apply`, { proposalDigest: made.json.proposal.digest });
  assert.equal(apply.status, 400, apply.text);
  assert.equal(JSON.parse(files()[0]).playbook?.inflight, JSON.parse(before[0]).playbook?.inflight);
  assert.equal(files()[2], before[2], 'no role written');
});

test('the Owner seat applies a playbook proposal alone, with nobody else approving (PL-612)', async (t) => {
  mountCore(t);
  const { server, p, dir } = await world(t, { deps: { packages: [createPlaybookPackage()] } });
  const product = await post(server, '/api/me', { name: 'Sole', seat: 'product' });
  const made = await post(server, `/api/projects/${p}/playbook/proposals`, { title: 'Fewer in flight', reason: 'One person.', playbook: { inflight: 3 } });
  assert.equal(made.status, 200, made.text);
  const id = made.json.proposal.id;
  const listed = (await get(server, `/api/projects/${p}/playbook/proposals`)).json.proposals.find((x) => x.id === id);
  assert.equal(listed.readyToApply, false, 'for any other seat an approval is still missing');
  const body = (requestId) => ({ proposalDigest: made.json.proposal.digest, requestId });
  assert.equal((await post(server, `/api/projects/${p}/playbook/proposals/${id}/apply`, body('apply-product'), { cookie: product.cookie })).status, 403);
  const applied = await post(server, `/api/projects/${p}/playbook/proposals/${id}/apply`, body('apply-owner'));
  assert.equal(applied.status, 200, applied.text);
  assert.equal(readProject(dir).settings.playbook.inflight, 3);
});
