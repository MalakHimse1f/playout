import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import * as R from '../../src/core/record.js';
import { DEFAULT_TSHIRT_SCALE, canonicalSignatureId } from '../../src/core/pricing.js';
import { STALE_MESSAGE } from '../../src/server/http.js';
import { createPricingPackage } from '../../src/server/pricing.js';
import { readSettingsHistory } from '../../src/server/settings-log.js';
import { addProject, readRecord, saveRecord } from '../../src/server/store.js';
import { write } from '../server/helpers.js';
import { VISITOR_ADDRESS, call, join, world } from './helpers.test.js';

const get = (server, url, opts = {}) => call(server, 'GET', url, opts);
const post = (server, url, body, opts = {}) => call(server, 'POST', url, { ...opts, body });
const put = (server, url, value, opts = {}) => call(server, 'PUT', url, { ...opts, body: { ...opts.body, text: JSON.stringify(value) } });
const loadFixture = (name) => JSON.parse(fs.readFileSync(new URL(`../core/fixtures/${name}.json`, import.meta.url), 'utf8'));

function signedRecord(id, title, { work, cost = 2, newInfra = false } = {}) {
  const base = loadFixture('habit-record');
  const rec = structuredClone(base);
  rec.id = id;
  rec.title = title;
  rec.handoff = null;
  rec.prices = {};
  rec.actuals = [];
  rec.stage.decisions.decisions = [rec.stage.decisions.decisions[0]];
  rec.stage.decisions.decisions[0].id = 'perm';
  rec.stage.decisions.decisions[0].title = 'Permission flow';
  rec.stage.decisions.decisions[0].options = [{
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
      ...(work ? { signature: { work, component: 'sdk', newInfra, targetFamilies: 1, customLayouts: 0, newFilesBand: '1-2' } } : {}),
    },
  }];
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
  return rec;
}

test('pricing evidence end to end: reprice, recordActual, refreshEstimate, mixed/missing actuals, and seat guards', async (t) => {
  const pkg = createPricingPackage();
  const { server, p, dir } = await world(t, {
    share: true,
    over: {
      unit: 'points',
      allowance: { n: 8, by: 'Morgan', on: '2026-12-01', route: 'words', basis: 'Standard L slice.' },
      playbook: {
        steps: ['brief', 'research', 'decide', 'scope', 'layout', 'spec', 'backlog'],
        facts: ['audience'],
        required_states: ['empty', 'error'],
        signoff: [],
        template: 'gwt',
        words: {},
        acceptance: true,
        inflight: 2,
        backers: ['product', 'engineering'],
      },
    },
    deps: { packages: [pkg] },
  });

  const engOwner = await post(server, '/api/me', { name: 'Morgan', seat: 'engineering' });
  const prodOwner = await post(server, '/api/me', { name: 'Lane', seat: 'product' });
  const visitorCookie = await join(server, { name: 'Vera', seat: 'engineering' });

  // Seed four features on disk: camera-import (to reprice + hand off + record actual),
  // workout-summary (new matching feature), csv-export (unrelated), photo-picker (handed off without actual).
  const cam = signedRecord('camera-import', 'Camera import', { work: 'permission-flow', cost: 2 });
  const workout = signedRecord('workout-summary', 'Workout summary', { work: 'permission-flow', cost: 2 });
  const csv = signedRecord('csv-export', 'CSV export', { work: 'csv-export', cost: 2 });
  const photo = signedRecord('photo-picker', 'Photo picker', { work: 'permission-flow', cost: 3 });

  for (const rec of [cam, workout, csv, photo]) saveRecord(dir, rec);

  // 1. Morgan reprices camera-import from 2 to 3.
  const camUrl = `/api/projects/${p}/features/camera-import`;
  const repRes = await post(server, `${camUrl}/op`, { op: 'reprice', args: ['perm', 'sdk-opt', 3, 'Includes revocation flow.'] }, { cookie: engOwner.cookie });
  assert.equal(repRes.status, 200, repRes.text);

  // Hand off camera-import (planned 3) and photo-picker (planned 3, left without actual).
  const handCam = await post(server, `${camUrl}/op`, { op: 'handOff', args: [] }, { cookie: prodOwner.cookie });
  assert.equal(handCam.status, 200, handCam.text);
  const handPhoto = await post(server, `/api/projects/${p}/features/photo-picker/op`, { op: 'handOff', args: [] }, { cookie: prodOwner.cookie });
  assert.equal(handPhoto.status, 200, handPhoto.text);

  // 2. Check suggestion on workout-summary BEFORE recording camera-import's actual.
  const workoutQuery = `/api/projects/${p}/pricing/examples?feature=workout-summary&decision=perm&option=sdk-opt`;
  const sug1 = await get(server, workoutQuery);
  assert.equal(sug1.status, 200, sug1.text);
  assert.equal(sug1.json.suggestion.n, 3);
  assert.equal(sug1.json.suggestion.reprice.by, 'Morgan');
  assert.equal(sug1.json.missingActuals.some((m) => m.featureId === 'photo-picker'), true);

  // Unrelated feature csv-export stays untouched (low confidence, agent estimate 2).
  const sugCsv = await get(server, `/api/projects/${p}/pricing/examples?feature=csv-export&decision=perm&option=sdk-opt`);
  assert.equal(sugCsv.status, 200);
  assert.equal(sugCsv.json.suggestion.n, 2);
  assert.equal(sugCsv.json.suggestion.confidence, 'low');

  // 3. Visitor cannot record actual (403); unauthenticated remote gets 401 on pricing/examples.
  assert.equal((await get(server, workoutQuery, { remote: VISITOR_ADDRESS })).status, 401);
  const camFresh = await get(server, camUrl);
  const relVer = camFresh.json.record.handoff.version;
  const vActual = await post(server, `${camUrl}/op`, {
    op: 'recordActual',
    args: [relVer, null, 4, 'points', '2026-12-04', 'Shipped order WO-09'],
    base: camFresh.json.fingerprint,
  }, { remote: VISITOR_ADDRESS, cookie: visitorCookie });
  assert.equal(vActual.status, 403);

  // Safe read query checks on GET /pricing/examples (400 on path params or traversal).
  assert.equal((await get(server, `/api/projects/${p}/pricing/examples?path=/etc/passwd`)).status, 400);
  assert.equal((await get(server, `/api/projects/${p}/pricing/examples?signatureId=../bad`)).status, 400);

  // Visitor CAN read sanitized pricing examples (no machine path leaked).
  const vExamples = await get(server, workoutQuery, { remote: VISITOR_ADDRESS, cookie: visitorCookie });
  assert.equal(vExamples.status, 200, vExamples.text);
  assert.equal(vExamples.json.suggestion.n, 3);
  assert.equal(vExamples.text.toLowerCase().includes(dir.toLowerCase()), false);

  // 4. Owner engineering records actual = 4 for camera-import with stale-base guard and requestId replay.
  const staleActual = await post(server, `${camUrl}/op`, {
    op: 'recordActual',
    args: [relVer, null, 4, 'points', '2026-12-04', 'Shipped order WO-09'],
    base: '0000000000000000',
    requestId: 'actual-cam-1',
  }, { cookie: engOwner.cookie });
  assert.equal(staleActual.status, 409);
  assert.equal(staleActual.json.error, STALE_MESSAGE);

  const recActual = await post(server, `${camUrl}/op`, {
    op: 'recordActual',
    args: [relVer, null, 4, 'points', '2026-12-04', 'Shipped order WO-09'],
    base: camFresh.json.fingerprint,
    requestId: 'actual-cam-1',
  }, { cookie: engOwner.cookie });
  assert.equal(recActual.status, 200, recActual.text);
  assert.equal(recActual.json.record.actuals.length, 1);
  assert.equal(recActual.json.record.actuals[0].planned, 3);
  assert.equal(recActual.json.record.actuals[0].amount, 4);

  // Replaying same requestId returns replayed: true without adding a duplicate actual.
  const replayActual = await post(server, `${camUrl}/op`, {
    op: 'recordActual',
    args: [relVer, null, 4, 'points', '2026-12-04', 'Shipped order WO-09'],
    base: camFresh.json.fingerprint,
    requestId: 'actual-cam-1',
  }, { cookie: engOwner.cookie });
  assert.equal(replayActual.status, 200);
  assert.equal(replayActual.json.replayed, true);
  assert.equal(readRecord(dir, 'camera-import').actuals.length, 1);

  // 5. Workout summary now receives 3 + (4 - 3) = 4 ONCE, and refreshEstimate freezes it.
  const sug2 = await get(server, workoutQuery);
  assert.equal(sug2.status, 200);
  assert.equal(sug2.json.suggestion.n, 4);
  assert.equal(sug2.json.suggestion.examples.length, 1);
  assert.equal(sug2.json.suggestion.examples[0].featureId, 'camera-import');

  // Query directly by signatureId as well.
  const sigId = canonicalSignatureId({ work: 'permission-flow', component: 'sdk', newInfra: false, targetFamilies: 1, customLayouts: 0, newFilesBand: '1-2' });
  const bySig = await get(server, `/api/projects/${p}/pricing/examples?signatureId=${sigId}`);
  assert.equal(bySig.status, 200);
  assert.equal(bySig.json.reprice.by, 'Morgan');
  assert.equal(bySig.json.examples.length, 1);

  const wBefore = await get(server, `/api/projects/${p}/features/workout-summary`);
  const refRes = await post(server, `/api/projects/${p}/features/workout-summary/op`, {
    op: 'refreshEstimate',
    args: ['perm', 'sdk-opt'],
    base: wBefore.json.fingerprint,
    requestId: 'refresh-w-1',
  }, { cookie: engOwner.cookie });
  assert.equal(refRes.status, 200, refRes.text);
  assert.equal(refRes.json.record.pricing.options['perm/sdk-opt'].n, 4);

  // Legacy v1 hand-off fixture continues to work cleanly.
  const legacy = loadFixture('legacy-v1-handoff');
  saveRecord(dir, { ...legacy, id: 'legacy-old' });
  const allExamples = await get(server, `/api/projects/${p}/pricing/examples`);
  assert.equal(allExamples.status, 200);
});

test('external history import previews without disk mutation, deduplicates linked local releases, preserves unknown signals, and blocks visitors', async (t) => {
  const pkg = createPricingPackage();
  const { server, p, dir } = await world(t, {
    share: true,
    over: {
      unit: 'points',
      allowance: { n: 8, by: 'Morgan', on: '2026-12-01', route: 'words', basis: 'Standard L slice.' },
    },
    deps: { packages: [pkg] },
  });

  const engOwner = await post(server, '/api/me', { name: 'Morgan', seat: 'engineering' });
  const prodOwner = await post(server, '/api/me', { name: 'Lane', seat: 'product' });
  const visitorCookie = await join(server, { name: 'Vera', seat: 'engineering' });

  // Seed one local completed feature of size 4 points so import deduplication is proved.
  const daysAgo = (n) => new Date(Date.now() - n * 86_400_000).toISOString();
  await get(server, `/api/projects/${p}/history`);
  const ledgerFile = path.join(dir, '.playout', 'settings-log.jsonl');
  const [baseline] = fs.readFileSync(ledgerFile, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  baseline.at = daysAgo(40);
  fs.writeFileSync(ledgerFile, `${JSON.stringify(baseline)}\n`);
  write(dir, {
    '.playout/features/local-recap/record.json': { id: 'local-recap', title: 'Weekly recap', stage: {}, created: daysAgo(25), updated: daysAgo(15), brief: { size: 'feature' } },
    '.playout/features/local-recap/log.jsonl': [
      { at: daysAgo(20), op: 'hand-off', by: 'Lane', seat: 'product', args: { version: 'rel-1', size: 4, unit: 'points', spill: 0, released: false } },
      { at: daysAgo(18), op: 'accept', by: 'Morgan', seat: 'engineering', args: { version: 'rel-1' } },
    ].map((e) => JSON.stringify(e)).join('\n') + '\n',
  });

  const importBody = {
    source: 'Jira + GitHub',
    items: [
      // Linked to local-recap -> MUST deduplicate so it counts once!
      { externalId: 'ENG-1', title: 'Weekly recap', localFeatureId: 'local-recap', size: 4, unit: 'points', completedAt: daysAgo(18), acceptedFirstTime: true, waitDays: 2 },
      // External items (one with missing rework/spill/wait -> stays null/unknown)
      { externalId: 'ENG-2', title: 'Camera import', link: 'https://tracker.example/ENG-2', size: 4, unit: 'points', completedAt: daysAgo(14), acceptedFirstTime: true, waitDays: 1.5, reworked: false, spill: 0 },
      { externalId: 'ENG-3', title: 'Manual log', size: 4, unit: 'points', completedAt: daysAgo(10), acceptedFirstTime: true },
      { externalId: 'ENG-4', title: 'Big migration', size: 8, unit: 'points', completedAt: daysAgo(8), acceptedFirstTime: false, waitDays: 4, reworked: true, spill: 1 },
      { externalId: 'ENG-5', title: 'Big sync', size: 8, unit: 'points', completedAt: daysAgo(5), acceptedFirstTime: false, waitDays: 5 },
    ],
  };

  // Visitor & product seat are refused (403).
  assert.equal((await post(server, `/api/projects/${p}/pricing/import`, importBody, { remote: VISITOR_ADDRESS, cookie: visitorCookie })).status, 403);
  assert.equal((await post(server, `/api/projects/${p}/pricing/import`, importBody, { cookie: prodOwner.cookie })).status, 403);

  // Preview produces reducer output with zero disk mutation.
  const preview = await post(server, `/api/projects/${p}/pricing/import`, { ...importBody, preview: true }, { cookie: engOwner.cookie });
  assert.equal(preview.status, 200, preview.text);
  assert.equal(preview.json.preview, true);
  assert.equal(preview.json.linkedLocal, 1);
  assert.equal(preview.json.added, 4);
  assert.equal(preview.json.unknownSignals.waitDays, 1);
  assert.equal(preview.json.unknownSignals.reworked, 2);
  assert.equal(preview.json.unknownSignals.spill, 2);
  assert.equal(fs.existsSync(path.join(dir, '.playout', 'pricing-import.json')), false);

  // Commit persists atomically and feeds /history reducer.
  const committed = await post(server, `/api/projects/${p}/pricing/import`, { ...importBody, base: preview.json.revision, requestId: 'imp-req-1' }, { cookie: engOwner.cookie });
  assert.equal(committed.status, 200, committed.text);
  assert.equal(committed.json.added, 4);
  assert.equal(committed.json.linkedLocal, 1);

  // Replay with same requestId is idempotent.
  const replayed = await post(server, `/api/projects/${p}/pricing/import`, { ...importBody, base: preview.json.revision, requestId: 'imp-req-1' }, { cookie: engOwner.cookie });
  assert.equal(replayed.status, 200);
  assert.equal(replayed.json.replayed, true);

  // History reducer counts local-recap + ENG-2 + ENG-3 = 3 items in size-4 group (NOT 4!).
  const hist = await get(server, `/api/projects/${p}/history`);
  assert.equal(hist.status, 200);
  const g4 = hist.json.evidence.groups.find((g) => g.size === 4);
  const g8 = hist.json.evidence.groups.find((g) => g.size === 8);
  assert.equal(g4.reviewed, 3);
  assert.equal(g4.firstPass, 3);
  assert.equal(g4.spill, null); // ENG-3 lacks spill -> unknown, never fabricated as 0
  assert.equal(g8.reviewed, 2);
  assert.equal(g8.firstPass, 0);
  assert.equal(hist.json.evidence.proposed, 4);
});

test('scale changes validate bounds, block free-text shirts and visitors, preserve old hand-offs, and exclude incompatible history', async (t) => {
  const pkg = createPricingPackage();
  const { server, p, dir } = await world(t, {
    share: true,
    over: {
      unit: 'points',
      allowance: { n: 8, by: 'Morgan', on: '2026-12-01', route: 'words', basis: 'Standard L slice.' },
    },
    deps: { packages: [pkg] },
  });

  const engOwner = await post(server, '/api/me', { name: 'Morgan', seat: 'engineering' });
  const prodOwner = await post(server, '/api/me', { name: 'Lane', seat: 'product' });
  const visitorCookie = await join(server, { name: 'Vera', seat: 'engineering' });
  const url = `/api/projects/${p}`;
  const start = (await get(server, url)).json;

  // Reject free-text unit "shirts".
  const badShirts = await put(server, `${url}/files/playout.json`, {
    ...start.settings,
    unit: 'shirts',
    allowance: { ...start.settings.allowance, basis: 'Try shirts.' },
  }, { cookie: engOwner.cookie });
  assert.equal(badShirts.status, 400);

  // Visitor & product seat cannot set playbook.scale.
  const withScale = {
    ...start.settings,
    allowance: { ...start.settings.allowance, basis: 'Adopt T-shirt scale mapped to points.' },
    playbook: { ...start.settings.playbook, scale: DEFAULT_TSHIRT_SCALE },
  };
  assert.equal((await put(server, `${url}/files/playout.json`, withScale, { remote: VISITOR_ADDRESS, cookie: visitorCookie })).status, 403);
  assert.equal((await put(server, `${url}/files/playout.json`, withScale, { cookie: prodOwner.cookie })).status, 403);

  // Owner engineering saves T-shirt scale.
  const savedScale = await put(server, `${url}/files/playout.json`, withScale, { cookie: engOwner.cookie, body: { base: start.revision } });
  assert.equal(savedScale.status, 200, savedScale.text);
  assert.equal(savedScale.json.settings.playbook.scale.id, 'tshirt');

  // Seed imported items on scale rev 1.
  const daysAgo = (n) => new Date(Date.now() - n * 86_400_000).toISOString();
  const imp = await post(server, `${url}/pricing/import`, {
    source: 'Tracker',
    items: [
      { externalId: 'T-1', size: 4, unit: 'points', scaleId: 'tshirt', scaleRev: '1', completedAt: daysAgo(5), acceptedFirstTime: true, waitDays: 1 },
      { externalId: 'T-2', size: 4, unit: 'points', scaleId: 'tshirt', scaleRev: '1', completedAt: daysAgo(3), acceptedFirstTime: true, waitDays: 2 },
    ],
  }, { cookie: engOwner.cookie });
  assert.equal(imp.status, 200, imp.text);
  assert.equal(imp.json.evidence.groups[0].sizeLabel, 'M');

  // Hand off a feature under scale rev 1.
  const f1 = signedRecord('rev1-slice', 'Rev 1 slice', { work: 'permission-flow', cost: 4 });
  saveRecord(dir, f1);
  const handed = await post(server, `${url}/features/rev1-slice/op`, { op: 'handOff', args: [] }, { cookie: prodOwner.cookie });
  assert.equal(handed.status, 200, handed.text);
  assert.equal(R.priceScaleFor(handed.json.record, savedScale.json.settings).rev, '1');

  // Upgrade project scale to rev 2 -> old hand-off stays rev 1, and rev 1 history items are excluded as incompatible!
  const withRev2 = {
    ...savedScale.json.settings,
    allowance: { ...savedScale.json.settings.allowance, basis: 'Updated band bounds for rev 2.' },
    playbook: {
      ...savedScale.json.settings.playbook,
      scale: { ...DEFAULT_TSHIRT_SCALE, rev: '2', bands: [{ label: 'S', max: 3 }, { label: 'M', max: 6 }, { label: 'L', max: 10 }] },
    },
  };
  const savedRev2 = await put(server, `${url}/files/playout.json`, withRev2, { cookie: engOwner.cookie, body: { base: savedScale.json.revision } });
  assert.equal(savedRev2.status, 200, savedRev2.text);

  const oldRec = readRecord(dir, 'rev1-slice');
  assert.equal(R.priceScaleFor(oldRec, savedRev2.json.settings).rev, '1');

  const histRev2 = readSettingsHistory(dir);
  assert.equal(histRev2.evidence.groups.length, 0);
  assert.equal(histRev2.evidence.excludedIncompatible, 2);
});
