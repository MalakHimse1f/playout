import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { DV } from '../../kits/devices/devices.js';
import { renderSurfaceForm } from '../../kits/surfaces/render.js';
import { kitCheckProblemsByKind, kitDraftStatus } from '../../src/core/kit-checks.js';
import { createKitsHttpPackage, resolveKitByKind } from '../../src/server/component-kits.js';
import { projectId } from '../../src/server/http.js';
import { measureDeviceKit, measureSurfaceKit } from '../../src/server/kit-measure.js';
import { findBrowser } from '../../src/server/raster.js';
import { addProject, readProject, readRecord, saveRecord } from '../../src/server/store.js';
import { tempDir } from '../server/helpers.js';
import { call, finished, join, serve, VISITOR_ADDRESS } from './helpers.test.js';

const get = (s, url, options) => call(s, 'GET', url, options);
const post = (s, url, body, options) => call(s, 'POST', url, { ...options, body });
const passingDevice = async () => ({ style: [], moves: [], sizing: [], fixtures: 2 });
const passingSurface = async () => ({ style: [], moves: [], sizing: [], fixtures: 2 });

function speculativeFoldable(id = 'foldable-mini-r1', innerW = 740) {
  return {
    v: 1,
    id,
    target: 'foldable-mini',
    name: 'Foldable mini',
    platform: 'ios',
    group: 'foldable',
    vendor: 'Speculative',
    kind: 'fold',
    unit: 'pt',
    min_os: 'iOS 28',
    sources: ['Team fold study notes'],
    summary: 'Speculative pocket foldable with sourced estimates.',
    minimum: { tap: 'min-tap', text: 'min-text' },
    frame: {
      bodyW: 'body-w', bodyH: 'body-h', bodyR: 'body-r',
      thickness: 'thickness', gap: 'gap', spine: 'spine',
      displayW: 'inner-w', displayH: 'inner-h', displayR: 'disp-r',
      outerW: 'outer-w', outerH: 'outer-h', outerR: ['outer-r', 'disp-r', 'disp-r', 'outer-r'],
      foldAxis: 'vertical', foldWidth: 'fold-w',
    },
    sharedParts: ['ha', 'hb', 'hinge', 'cover'],
    motion: { type: 'fold-transition', states: ['closed', 'open'], duration: 'turn-ms', reducedMotion: 'endpoints' },
    states: [
      {
        id: 'closed', label: 'Closed', orient: 'portrait', pose: 'closed', display: 'outer',
        sharedParts: ['ha', 'hb', 'hinge', 'cover'],
        rig: { hinge: 0, fy: 90, focus: 'outer' },
        regions: [{ id: 'cover', role: 'cover', layer: 'out', display: 'outer', x: 0, y: 0, w: 370, h: 610, safe: { t: 48, r: 0, b: 28, l: 0 }, reserved: [], cls: { h: 'compact', v: 'regular' } }],
      },
      {
        id: 'open', label: 'Open', orient: 'landscape', pose: 'open', display: 'inner',
        sharedParts: ['ha', 'hb', 'hinge', 'cover'],
        rig: { hinge: 180, focus: 'inner' },
        regions: [{ id: 'main', role: 'main', layer: 'span', display: 'inner', x: 0, y: 0, w: innerW, h: 610, safe: { t: 24, r: 0, b: 28, l: 0 }, reserved: [], cls: { h: 'regular', v: 'regular' } }],
      },
    ],
    facts: {
      'min-tap': { v: 44, unit: 'pt', src: 'published', label: 'Min tap', source: { publisher: 'Apple', location: 'HIG Layout', date: '2026-01-01' } },
      'min-text': { v: 13, unit: 'pt', src: 'published', label: 'Min text', source: { publisher: 'Apple', location: 'HIG Type', date: '2026-01-01' } },
      'body-w': { v: 136, unit: 'mm', src: 'estimate', label: 'Open width', source: 'Team rumor mockup study' },
      'body-h': { v: 108, unit: 'mm', src: 'estimate', label: 'Body height', source: 'Team rumor mockup study' },
      'body-r': { v: 11, unit: 'mm', src: 'estimate', label: 'Body radius', source: 'Team rumor mockup study' },
      thickness: { v: 4.9, unit: 'mm', src: 'estimate', label: 'Half thickness', source: 'Team rumor mockup study' },
      gap: { v: 0.6, unit: 'mm', src: 'estimate', label: 'Closed gap', source: 'Team rumor mockup study' },
      spine: { v: 1.5, unit: 'mm', src: 'estimate', label: 'Hinge spine', source: 'Team rumor mockup study' },
      'inner-w': { v: innerW, unit: 'pt', src: 'estimate', label: 'Inner width', source: 'Estimated from 7.2 inch rumor panel' },
      'inner-h': { v: 610, unit: 'pt', src: 'estimate', label: 'Inner height', source: 'Estimated from 7.2 inch rumor panel' },
      'outer-w': { v: 370, unit: 'pt', src: 'estimate', label: 'Outer width', source: 'Half of inner display estimate' },
      'outer-h': { v: 610, unit: 'pt', src: 'estimate', label: 'Outer height', source: 'Matches inner height estimate' },
      'disp-r': { v: 44, unit: 'pt', src: 'estimate', label: 'Display radius', source: 'Team fold study' },
      'outer-r': { v: 8, unit: 'pt', src: 'estimate', label: 'Hinge corner radius', source: 'Team fold study' },
      'fold-w': { v: 22, unit: 'pt', src: 'estimate', label: 'Fold zone width', source: 'Team fold study' },
      'turn-ms': { v: 340, unit: 'ms', src: 'estimate', label: 'Fold duration', source: 'Playout spring timing' },
    },
  };
}

function teamSurfaceKit(id = 'glance-widget-r1') {
  const base = JSON.parse(fs.readFileSync(new URL('../../kits/surfaces/ios-widgets.json', import.meta.url), 'utf8'));
  return { ...base, id, target: 'weekly-glance', name: 'Weekly glance widgets' };
}

function teamPresetKit(id = 'small-batches-r1', { removeDecide = false, allowance = 4 } = {}) {
  const base = JSON.parse(fs.readFileSync(new URL('../../kits/presets/continuous.json', import.meta.url), 'utf8'));
  const steps = removeDecide ? base.playbook.steps.filter((s) => s !== 'decide') : base.playbook.steps;
  return {
    ...base,
    id,
    preset: 'small-batches',
    name: 'Small batches team preset',
    playbook: { ...base.playbook, steps },
    facts: {
      ...base.facts,
      allowance: { ...base.facts.allowance, v: allowance, source: 'Team planning notes by Morgan' },
    },
  };
}

test('all shipped declarative device, surface and preset kits pass mechanical checks and preserve DV API', () => {
  for (const kind of ['devices', 'surfaces', 'presets']) {
    const dir = path.join('kits', kind);
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'schema.json');
    assert.ok(files.length >= 2, `${kind} has built-in kits`);
    for (const file of files) {
      const kit = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      assert.deepEqual(kitCheckProblemsByKind(kind, kit), [[], [], [], [], []], `${kind}/${file}`);
    }
  }

  // DV overlay registration replaces target without mutating builtIns
  const fold = speculativeFoldable();
  assert.equal(kitDraftStatus(fold).draft, true);
  assert.match(DV.renderKit(fold, 'closed'), /dv-fold/);
  assert.match(DV.renderKit(fold, 'open'), /dv-fold/);
  DV.registerOverlay('foldable-mini', fold);
  assert.ok(DV.targets.some((t) => t.id === 'foldable-mini'));
  assert.equal(DV.builtIns.some((t) => t.id === 'foldable-mini'), false);
  assert.equal(DV.viewport('foldable-mini', 'open').regions[0].w, 740);
  DV.clearOverlay('foldable-mini');
  assert.equal(DV.targets.some((t) => t.id === 'foldable-mini'), false);

  // Surface renderer outputs monochrome lo-fi HTML with zones and guides
  const surf = teamSurfaceKit();
  const html = renderSurfaceForm(surf, 'system-small', { guides: true });
  assert.match(html, /sf-frame/);
  assert.match(html, /sf-g-safe/);
  assert.match(html, /sf-g-zone/);
});

test('malformed geometry, unsourced numbers, overflowing zones and presets removing Decide fail with specific reasons', () => {
  // Malformed device geometry: safe insets swallow the region & reserved overflows
  const badDev = speculativeFoldable('bad-dev-r1');
  badDev.states[0].regions[0].safe = { t: 400, r: 0, b: 300, l: 0 };
  badDev.states[1].regions[0].reserved = [{ id: 'notch', x: 700, y: 0, w: 100, h: 30 }];
  const devChecks = kitCheckProblemsByKind('devices', badDev);
  assert.ok(devChecks[4].some((m) => /no usable content rectangle/.test(m)));
  assert.ok(devChecks[4].some((m) => /exceeds region bounds/.test(m)));

  // Unsourced fact
  const unsourced = speculativeFoldable('unsourced-r1');
  delete unsourced.facts['body-w'].source;
  const srcChecks = kitCheckProblemsByKind('devices', unsourced);
  assert.ok(srcChecks[1].some((m) => /facts\.body-w/.test(m)));

  // Surface with tiny interactive tap zone & overflowing zone
  const badSurf = teamSurfaceKit('bad-surf-r1');
  badSurf.forms[0].interactiveZones.push({ id: 'tiny', label: 'Tiny', x: 140, y: 140, w: 30, h: 30, action: 'app-intent' });
  const surfChecks = kitCheckProblemsByKind('surfaces', badSurf);
  assert.ok(surfChecks[4].some((m) => /overflows form/.test(m)));
  assert.ok(surfChecks[4].some((m) => /needs at least 44 pt/.test(m)));

  // Preset removing Decide
  const noDecide = teamPresetKit('no-decide-r1', { removeDecide: true });
  const presetChecks = kitCheckProblemsByKind('presets', noDecide);
  assert.ok(presetChecks[2].some((m) => /decide/i.test(m)), presetChecks[2].join('\n'));
});

test('end-to-end ask, review, stale digest, one-feature trial, overlay, remeasurement, presets and visitor isolation', async (t) => {
  const seen = [];
  const foldR1 = speculativeFoldable('foldable-mini-r1', 740);
  const foldR2 = speculativeFoldable('foldable-mini-r2', 780);
  const surfR1 = teamSurfaceKit('glance-widget-r1');
  const presetR1 = teamPresetKit('small-batches-r1', { allowance: 4 });
  const kitsPkg = createKitsHttpPackage({ kitOptions: { deviceCheck: passingDevice, surfaceCheck: passingSurface } });

  const server = await serve(t, {
    port: 4856,
    share: true,
    deps: {
      packages: [kitsPkg],
      runAgent: async (options) => {
        seen.push(options);
        if (options.prompt.includes('Kind: devices')) {
          const kit = options.prompt.includes('updated vendor numbers') ? foldR2 : foldR1;
          return { ok: true, text: JSON.stringify({ kit }), usage: { total: 400 } };
        }
        if (options.prompt.includes('Kind: surfaces')) {
          return { ok: true, text: JSON.stringify({ kit: surfR1 }), usage: { total: 350 } };
        }
        if (options.prompt.includes('Kind: presets')) {
          return { ok: true, text: JSON.stringify({ kit: presetR1 }), usage: { total: 300 } };
        }
        return { ok: false, text: '{}' };
      },
    },
  });

  const dir = tempDir(t);
  addProject(dir, { name: 'Multi-kind kits' });
  const base = `/api/projects/${projectId(dir)}`;

  // GET /api/kits merges built-in surfaces and presets alongside devices, components, templates
  const catalog = (await get(server, '/api/kits')).json;
  assert.ok(catalog.surfaces.some((s) => s.id === 'ios-widgets'));
  assert.ok(catalog.surfaces.some((s) => s.id === 'ios-live-activities'));
  assert.ok(catalog.presets.some((p) => p.id === 'sprint'));
  assert.ok(catalog.presets.some((p) => p.id === 'continuous'));
  assert.ok(catalog.presets.some((p) => p.id === 'fixed-appetite'));

  // Unsafe source rejected (path traversal & private URL)
  const traversalJob = (await post(server, `${base}/kits`, { kind: 'devices', said: 'Add device', source: '../outside.txt' })).json;
  const traversalDone = await finished(server, traversalJob.job.id);
  assert.equal(traversalDone.state, 'failed');
  assert.match(traversalDone.error, /Unsafe|source/i);

  const privUrlJob = (await post(server, `${base}/kits`, { kind: 'devices', said: 'Add device', source: 'http://127.0.0.1:4856/api/me' })).json;
  const privUrlDone = await finished(server, privUrlJob.job.id);
  assert.equal(privUrlDone.state, 'failed');
  assert.equal(seen.length, 0);

  // Add each kind by asking (no source-code edit, tools: 'none')
  fs.writeFileSync(path.join(dir, 'fold-notes.md'), 'Foldable mini rumored 740x610 inner, 370x610 outer.');
  const devJob = (await post(server, `${base}/kits`, { kind: 'devices', said: 'Add foldable mini', source: 'fold-notes.md' })).json;
  const devDone = await finished(server, devJob.job.id);
  assert.equal(devDone.state, 'done', devDone.error);
  assert.equal(devDone.result.id, 'foldable-mini-r1');
  assert.equal(seen[0].tools, 'none');

  const surfJob = (await post(server, `${base}/kits`, { kind: 'surfaces', said: 'Add weekly glance widgets', attachment: { name: 'widget.md', text: 'Small and medium widgets, timeline refresh.' } })).json;
  const surfDone = await finished(server, surfJob.job.id);
  assert.equal(surfDone.state, 'done', surfDone.error);
  assert.equal(surfDone.result.id, 'glance-widget-r1');

  const presetJob = (await post(server, `${base}/kits`, { kind: 'presets', said: 'Add small batches preset', attachment: { name: 'rules.md', text: 'Allowance 4 days, 2 orders in flight.' } })).json;
  const presetDone = await finished(server, presetJob.job.id);
  assert.equal(presetDone.state, 'done', presetDone.error);
  assert.equal(presetDone.result.id, 'small-batches-r1');

  // Inspect speculative foldable: passes 5 checks, marked unreviewed + Draft kit
  const devUrl = `${base}/kits/by-kind/devices/foldable-mini-r1`;
  const devDetail = (await get(server, devUrl)).json;
  assert.equal(devDetail.report.ok, true);
  assert.equal(devDetail.status, 'unreviewed');
  assert.equal(devDetail.draft, true);
  assert.equal(devDetail.reference.id, 'duo');

  // Safe read query rejects filesystem path parameters
  assert.equal((await get(server, `${devUrl}?path=../../etc/passwd`)).status, 400);

  // Create two editable features for one-feature trial & remeasurement tests
  const f1 = (await post(server, `${base}/features`, { title: 'Workout summary', brief: 'Weekly workouts' })).json.record;
  const f2 = (await post(server, `${base}/features`, { title: 'History log', brief: 'Workout log' })).json.record;

  // Start unreviewed trial on f1 -> blocks trial on f2 & blocks handOff on f1
  const blindTrial = await call(server, 'POST', `${devUrl}/trial`, { body: { feature: f1.id, digest: devDetail.digest }, noBase: true });
  assert.equal(blindTrial.status, 400, 'a trial with no revision of the feature is refused');
  assert.equal(blindTrial.json.reason, 'no-base');
  assert.equal((await post(server, `${devUrl}/trial`, { feature: f1.id, digest: devDetail.digest })).status, 200);
  assert.equal((await post(server, `${devUrl}/trial`, { feature: f2.id, digest: devDetail.digest })).status, 409);
  const f1During = readRecord(dir, f1.id);
  assert.equal(f1During.kitTrials.devices.id, 'foldable-mini-r1');
  assert.equal(f1During.kitTrials.devices.draft, true);
  const resolvedDuring = resolveKitByKind(readProject(dir), 'devices', 'foldable-mini', f1During);
  assert.equal(resolvedDuring.trial, true);
  assert.equal(resolvedDuring.status, 'unreviewed');
  const blockedHandoff = await post(server, `${base}/features/${f1.id}/op`, { op: 'handOff', args: [] });
  assert.equal(blockedHandoff.status, 409);
  assert.match(blockedHandoff.json.error, /kit trial/i);

  // End trial restores clean state
  assert.equal((await post(server, `${devUrl}/trial`, { feature: f1.id, digest: devDetail.digest, end: true })).status, 200);
  assert.equal(readRecord(dir, f1.id).kitTrials, undefined);

  // Visitor & seat checks
  const visitor = await join(server);
  assert.equal((await get(server, devUrl, { cookie: visitor, remote: VISITOR_ADDRESS })).status, 200);
  // Visitor CANNOT generate, import, review, trial, or apply
  assert.equal((await post(server, `${base}/kits`, { kind: 'devices', said: 'Hack', attachment: { name: 'a.txt', text: 'x' } }, { cookie: visitor, remote: VISITOR_ADDRESS })).status, 403);
  assert.equal((await post(server, `${devUrl}/review`, { action: 'approve', digest: devDetail.digest }, { cookie: visitor, remote: VISITOR_ADDRESS })).status, 403);
  assert.equal((await post(server, `${devUrl}/trial`, { feature: f1.id, digest: devDetail.digest }, { cookie: visitor, remote: VISITOR_ADDRESS })).status, 403);
  assert.equal((await post(server, `${devUrl}/apply`, { digest: devDetail.digest }, { cookie: visitor, remote: VISITOR_ADDRESS })).status, 403);

  // Visitor CAN suggest in a part thread without triggering generation, cannot accept/withdraw
  const sug = await post(server, `${devUrl}/threads`, { part: 'open', text: 'Widen the inner bezel to 4 pt.' }, { cookie: visitor, remote: VISITOR_ADDRESS });
  assert.equal(sug.status, 200, sug.text);
  assert.equal(sug.json.suggested, true);
  assert.equal(sug.json.thread.comments[0].from, 'visitor');
  assert.equal((await post(server, `${devUrl}/threads/${sug.json.thread.id}`, { action: 'withdraw' }, { cookie: visitor, remote: VISITOR_ADDRESS })).status, 403);
  assert.equal((await post(server, `${devUrl}/threads/${sug.json.thread.id}`, { action: 'withdraw' })).status, 200);

  // Product owner seat cannot approve; engineering seat cannot approve under stale digest; exact digest succeeds
  const productCookie = (await post(server, '/api/me', { name: 'Pia', seat: 'product' })).cookie;
  const engCookie = (await post(server, '/api/me', { name: 'Morgan', seat: 'engineering' })).cookie;
  assert.equal((await post(server, `${devUrl}/review`, { action: 'approve', digest: devDetail.digest }, { cookie: productCookie })).status, 403);
  assert.equal((await post(server, `${devUrl}/review`, { action: 'approve', digest: 'stale-digest' }, { cookie: engCookie })).status, 409);
  const approved = await post(server, `${devUrl}/review`, { action: 'approve', digest: devDetail.digest }, { cookie: engCookie });
  assert.equal(approved.status, 200, approved.text);
  assert.equal(approved.json.op, 'kit-approve');
  assert.equal(approved.json.by, 'Morgan');
  // Stays Draft kit after approval because majority of facts are estimates
  assert.equal((await get(server, devUrl)).json.draft, true);

  // Apply overlay for foldable-mini -> visible in project settings, does not touch shipped files
  const projBefore = (await get(server, base)).json;
  const applied = await post(server, `${devUrl}/apply`, { digest: devDetail.digest, base: projBefore.revision, requestId: 'req-ov-1' }, { cookie: engCookie });
  assert.equal(applied.status, 200, applied.text);
  assert.equal(applied.json.settings.kitOverlays.devices['foldable-mini'].id, 'foldable-mini-r1');
  assert.equal((await get(server, base)).json.deviceKits['foldable-mini'].digest, devDetail.digest);

  // Pin f1 as draft on r1 and f2 as released snapshot on r1
  const rec1 = readRecord(dir, f1.id);
  saveRecord(dir, { ...rec1, kitPins: { devices: { id: 'foldable-mini-r1', target: 'foldable-mini', digest: devDetail.digest } } });
  const rec2 = readRecord(dir, f2.id);
  saveRecord(dir, {
    ...rec2,
    kitPins: { devices: { id: 'foldable-mini-r1', target: 'foldable-mini', digest: devDetail.digest } },
    handoff: { by: 'Lane', at: '2026-12-03T10:00:00Z', version: 'v1', accepted: null, snapshot: { v: 1, kits: { devices: { id: 'foldable-mini-r1', target: 'foldable-mini', digest: devDetail.digest } } } },
  });

  // Update vendor numbers (r2), approve and apply -> f1 draft flagged in staleDrafts, f2 released preserves r1 digest!
  const dev2Job = (await post(server, `${base}/kits`, { kind: 'devices', said: 'Apply updated vendor numbers', source: 'fold-notes.md', previous: 'foldable-mini-r1' }, { cookie: engCookie })).json;
  const dev2Done = await finished(server, dev2Job.job.id);
  assert.equal(dev2Done.state, 'done', dev2Done.error);
  const dev2Detail = (await get(server, `${base}/kits/by-kind/devices/foldable-mini-r2`)).json;
  assert.equal((await post(server, `${base}/kits/by-kind/devices/foldable-mini-r2/review`, { action: 'approve', digest: dev2Detail.digest }, { cookie: engCookie })).status, 200);
  // An apply with no revision is refused and writes nothing (section 6: every write sends the revision it was based on).
  const settingsBefore = fs.readFileSync(path.join(dir, '.playout', 'playout.json'), 'utf8');
  const blind = await post(server, `${base}/kits/by-kind/devices/foldable-mini-r2/apply`, { digest: dev2Detail.digest }, { cookie: engCookie });
  assert.equal(blind.status, 400, blind.text);
  assert.equal(blind.json.reason, 'no-base');
  assert.equal(fs.readFileSync(path.join(dir, '.playout', 'playout.json'), 'utf8'), settingsBefore);
  const applied2 = await post(server, `${base}/kits/by-kind/devices/foldable-mini-r2/apply`, { digest: dev2Detail.digest, base: (await get(server, base)).json.revision }, { cookie: engCookie });
  assert.equal(applied2.status, 200, applied2.text);
  assert.equal(applied2.json.staleDrafts.length, 1);
  assert.equal(applied2.json.staleDrafts[0].featureId, f1.id);
  // Released feature f2 still resolves to r1 digest, new feature resolves to r2!
  const projNow = readProject(dir);
  assert.equal(resolveKitByKind(projNow, 'devices', 'foldable-mini', readRecord(dir, f2.id)).digest, devDetail.digest);
  assert.equal(resolveKitByKind(projNow, 'devices', 'foldable-mini', null).digest, dev2Detail.digest);
  assert.equal((await get(server, `${base}/features/${f2.id}`)).json.deviceKits['foldable-mini'].digest, devDetail.digest);
  const next = await post(server, `${base}/features`, { brief: 'Use the revised foldable.' });
  assert.equal(next.status, 200, next.text);
  assert.equal(next.json.record.kitPins.devices.byTarget['foldable-mini'].digest, dev2Detail.digest);

  // Preset trial runs in pure simulator with zero disk mutation
  const presetUrl = `${base}/kits/by-kind/presets/small-batches-r1`;
  const presetDetail = (await get(server, presetUrl)).json;
  assert.equal(presetDetail.report.ok, true);
  assert.match(presetDetail.report.checks[3].detail, /Static rules · no frame/);
  const beforeFiles = fs.readFileSync(path.join(dir, '.playout', 'playout.json'), 'utf8');
  const sim = await post(server, `${presetUrl}/trial`, { digest: presetDetail.digest }, { cookie: engCookie });
  assert.equal(sim.status, 200, sim.text);
  assert.equal(sim.json.noMutation, true);
  assert.equal(fs.readFileSync(path.join(dir, '.playout', 'playout.json'), 'utf8'), beforeFiles);

  // Export download JSON & import into a second project
  const exported = (await get(server, `${devUrl}?download=1`)).json;
  const dir2 = tempDir(t);
  addProject(dir2, { name: 'Second project' });
  const base2 = `/api/projects/${projectId(dir2)}`;
  const imported = await post(server, `${base2}/kits`, { kind: 'devices', kit: exported });
  assert.equal(imported.status, 200, imported.text);
  assert.equal((await get(server, `${base2}/kits/by-kind/devices/foldable-mini-r1`)).json.status, 'unreviewed');
  // Reserved built-in ID rejected on import
  assert.equal((await post(server, `${base2}/kits`, { kind: 'devices', kit: { ...exported, id: 'iphone' } })).status, 409);

  // Legacy component kit routes still work cleanly
  const swift = await get(server, `${base}/kits/swiftui`);
  assert.equal(swift.status, 200);
  assert.equal(swift.json.status, 'built-in');
});

let noBrowser = false;
try { findBrowser(); } catch (error) { noBrowser = error.message; }

test('headless Chrome measures speculative foldable device kit and surface kit (valid passes, overflowing fails)', { skip: noBrowser, timeout: 60000 }, async () => {
  const fold = speculativeFoldable('chrome-fold-r1');
  const foldReport = await measureDeviceKit(fold);
  assert.deepEqual({ style: foldReport.style, moves: foldReport.moves, sizing: foldReport.sizing }, { style: [], moves: [], sizing: [] });

  const surf = teamSurfaceKit('chrome-surf-r1');
  const surfReport = await measureSurfaceKit(surf);
  assert.deepEqual({ style: surfReport.style, moves: surfReport.moves, sizing: surfReport.sizing }, { style: [], moves: [], sizing: [] });

  const badSurf = teamSurfaceKit('chrome-surf-bad-r1');
  badSurf.forms[0].interactiveZones.push({ id: 'overflow-btn', label: 'Overflow', x: 140, y: 140, w: 50, h: 50, action: 'app-intent' });
  const badReport = await measureSurfaceKit(badSurf);
  assert.ok(badReport.sizing.some((m) => /overflows frame/.test(m)), badReport.sizing.join('\n'));
});

test('preset apply enforces part ownership and new kit web/css files follow interface rules', async (t) => {
  const kitsPkg = createKitsHttpPackage({ kitOptions: { deviceCheck: passingDevice, surfaceCheck: passingSurface } });
  const server = await serve(t, { port: 4857, deps: { packages: [kitsPkg] } });
  const dir = tempDir(t);
  addProject(dir, { name: 'Preset ownership' });
  const base = `/api/projects/${projectId(dir)}`;
  const engCookie = (await post(server, '/api/me', { name: 'Morgan', seat: 'engineering' })).cookie;

  // Preset changing a joint part (template: 'gwt' -> 'ears') requires both product and engineering approvals
  const jointPreset = teamPresetKit('ears-preset-r1', { allowance: 5 });
  jointPreset.playbook.template = 'ears';
  assert.equal((await post(server, `${base}/kits`, { kind: 'presets', kit: jointPreset }, { cookie: engCookie })).status, 200);
  const det = (await get(server, `${base}/kits/by-kind/presets/ears-preset-r1`, { cookie: engCookie })).json;
  assert.equal((await post(server, `${base}/kits/by-kind/presets/ears-preset-r1/review`, { action: 'approve', digest: det.digest }, { cookie: engCookie })).status, 200);
  const denied = await post(server, `${base}/kits/by-kind/presets/ears-preset-r1/apply`, { digest: det.digest, base: (await get(server, base)).json.revision }, { cookie: engCookie });
  assert.equal(denied.status, 403);
  assert.match(denied.json.error, /product and engineering/i);

  // Same identity in both seats is still rejected
  const dup = await post(server, `${base}/kits/by-kind/presets/ears-preset-r1/apply`, {
    digest: det.digest,
    base: (await get(server, base)).json.revision,
    approvals: [
      { seat: 'product', identity: 'owner:same', outcome: 'approve' },
      { seat: 'engineering', identity: 'owner:same', outcome: 'approve' },
    ],
  }, { cookie: engCookie });
  assert.equal(dup.status, 403);
  assert.match(dup.json.error, /distinct people/i);

  // Two distinct identities succeed and apply preset for new slices
  const ok = await post(server, `${base}/kits/by-kind/presets/ears-preset-r1/apply`, {
    digest: det.digest,
    base: (await get(server, base)).json.revision,
    approvals: [
      { seat: 'product', identity: 'visitor:lane', outcome: 'approve' },
      { seat: 'engineering', identity: 'owner:morgan', outcome: 'approve' },
    ],
  }, { cookie: engCookie });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json.settings.playbook.template, 'ears');
  assert.equal(ok.json.settings.allowance.n, 5);

  // Static check on our new web/CSS files: no <details>, no <select>, no border-left, no em dashes
  const reviewJs = fs.readFileSync('src/web/js/settings/kit-review.js', 'utf8');
  const kitsJs = fs.readFileSync('src/web/js/settings/kits.js', 'utf8');
  const kindsCss = fs.readFileSync('src/web/css/kit-kinds.css', 'utf8');
  assert.doesNotMatch(reviewJs, /<details|<select|'\s*details\b|'\s*select\b|\u2014/);
  assert.doesNotMatch(kitsJs, /<details|<select|\u2014/);
  assert.doesNotMatch(kindsCss, /border-left|\u2014/);
});
