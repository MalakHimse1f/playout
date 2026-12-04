import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as C from '../../src/core/capabilities.js';
import * as R from '../../src/core/record.js';
import { askPromptHook, capabilitiesHttpPackage, layoutPromptHook, loadBuiltInSurfaceKits, surfacesExportHook } from '../../src/server/capabilities.js';
import { VISITOR_ADDRESS, call, finished, interactive, join, world } from './helpers.test.js';

const remote = VISITOR_ADDRESS;
const post = (server, url, body, opts = {}) => call(server, 'POST', url, { body, ...opts });

const proposal = {
  id: 'workout-read',
  subject: 'capability',
  key: 'workout-read',
  targets: ['iphone', 'duo'].map((target) => ({
    target, minOS: 'iOS 17', support: 'available', name: 'WidgetKit widget with HealthKit', forms: ['system-small'],
    limits: { permission: 'Health workouts', actions: ['open-app'], outcomes: { granted: 'show this week’s workouts', denied: 'offer manual entry', partial: 'show the shared types', 'no-data': 'say there are no workouts yet', unavailable: 'hide the widget' } },
    needs: ['HealthKit permission', 'Widget extension'], sources: [{ title: 'Apple WidgetKit', ref: 'https://developer.apple.com/documentation/widgetkit' }], footing: 'read',
  })),
  additions: [{ key: 'widget-extension', title: 'Read workout history', cost: { n: 3, lo: 2, hi: 4, basis: 'First widget extension and health access' } }],
  kitRefs: [{ kind: 'surfaces', id: 'ios-widgets' }],
};
const ask = { ...interactive.ask, sources: [{ title: 'Apple WidgetKit', ref: 'https://developer.apple.com/documentation/widgetkit' }], footing: 'read', proposal };

async function setup(t) {
  C.registerCapabilitiesCore();
  loadBuiltInSurfaceKits();
  t.after(() => C.unregisterCapabilitiesCore());
  return world(t, { ready: true, share: true, over: { research: 'web' }, script: { ask }, deps: { packages: [capabilitiesHttpPackage] } });
}

test('Ask keeps one proposal per run and leaves the spec intact; product adds it once at the quoted cost', async (t) => {
  const { server, base, p } = await setup(t);
  const product = await join(server, { name: 'Pat', seat: 'product' });
  const engineering = await join(server, { name: 'Morgan', seat: 'engineering' });

  // The fixture's platforms fact keeps the iPhone only; this feature ships to both targets.
  const both = await post(server, `${base}/op`, { op: 'setTargets', args: [['iphone', 'duo']] }, { remote, cookie: product });
  assert.equal(both.status, 200, both.text);
  const first = (await call(server, 'GET', base)).json;
  const job = await finished(server, (await post(server, `${base}/ask`, { question: 'Could we show this week’s workouts in a widget?' })).json.job.id);
  assert.equal(job.state, 'done', job.error);

  // Someone else's answer cannot be kept by a visitor.
  const notMine = await post(server, `${base}/ask-proposals`, { job: job.id }, { remote, cookie: product });
  assert.equal(notMine.status, 403);
  assert.equal((await post(server, `${base}/ask-proposals`, { job: '../x' })).status, 400);

  const kept = await post(server, `${base}/ask-proposals`, { job: job.id, question: 'Could we show this week’s workouts in a widget?' });
  assert.equal(kept.status, 200, kept.text);
  assert.equal(kept.json.created, true);
  const again = await post(server, `${base}/ask-proposals`, { job: job.id });
  assert.equal(again.json.created, false);
  assert.equal(again.json.proposal.id, kept.json.proposal.id);

  const afterKeep = (await call(server, 'GET', base)).json;
  assert.equal(R.askProposals(afterKeep.record).length, 1);
  assert.equal(R.specVersion(afterKeep.record), R.specVersion(first.record), 'Ask leaves the spec intact');
  assert.equal(afterKeep.record.askProposals[0].answer, ask.answer, 'the answer stays after reload');

  // Engineering cannot add to the slice; product can, once, with a request id that replays.
  const settings = afterKeep.project?.settings ?? null;
  const eng = await post(server, `${base}/op`, { op: 'addAskProposal', args: [kept.json.proposal.id] }, { remote, cookie: engineering });
  assert.equal(eng.status, 409);
  const body = { op: 'addAskProposal', args: [kept.json.proposal.id], base: afterKeep.fingerprint, requestId: 'add-workout-read-1' };
  const added = await post(server, `${base}/op`, body, { remote, cookie: product });
  assert.equal(added.status, 200, added.text);
  const replay = await post(server, `${base}/op`, body, { remote, cookie: product });
  assert.equal(replay.json.replayed, true);
  const stale = await post(server, `${base}/op`, { ...body, requestId: 'add-workout-read-2' }, { remote, cookie: product });
  assert.equal(stale.status, 409);
  assert.match(stale.json.error, /This changed/);

  const record = added.json.record;
  assert.equal(R.allDecisions(record).filter((d) => d.id === 'cap-workout-read').length, 1);
  const before = R.scenarios(first.record, 1).length;
  assert.equal(R.scenarios(record, 1).length, before + 1);
  const quote = record.askProposals[0].applied.quote;
  assert.equal(quote.n, 3, 'the fixture project prices in days: the quoted cost is the addition');
  void settings;

  // Retrying without a request id still keeps one addition.
  const retry = await post(server, `${base}/op`, { op: 'addAskProposal', args: [kept.json.proposal.id] }, { remote, cookie: product });
  assert.equal(retry.status, 200);
  assert.equal(R.allDecisions(retry.json.record).filter((d) => d.id === 'cap-workout-read').length, 1);

  // Missing revocation holds hand-off; engineering first-use sign-off survives reload.
  let ready = R.readyCheck(retry.json.record, (await call(server, 'GET', `/api/projects/${p}`)).json.settings);
  assert.equal(ready.find((l) => l.id === 'capability-outcomes').pass, false);
  const signed = await post(server, `${base}/op`, { op: 'signOff', args: ['cap-workout-read', 'add', 'new-infrastructure'] }, { remote, cookie: engineering });
  assert.equal(signed.status, 200, signed.text);
  const described = await post(server, `${base}/op`, { op: 'describeOutcome', args: [kept.json.proposal.id, 'revoked', { then: 'stop reading workouts and offer manual entry' }] }, { remote, cookie: product });
  assert.equal(described.status, 200, described.text);
  const reloaded = (await call(server, 'GET', base)).json;
  ready = R.readyCheck(reloaded.record, (await call(server, 'GET', `/api/projects/${p}`)).json.settings);
  assert.equal(ready.find((l) => l.id === 'capability-signoff').pass, true);
  assert.equal(ready.find((l) => l.id === 'capability-outcomes').pass, true);

  // Surfaces: measured at native size through the read route.
  const surfaces = await call(server, 'GET', `${base}/surfaces`, { remote, cookie: product });
  assert.equal(surfaces.status, 200, surfaces.text);
  assert.equal(surfaces.json.frames.length, 2);
  assert.ok(surfaces.json.frames.every((f) => f.measured.frame.w === 158 && f.measured.frame.h === 158));
  assert.ok(surfaces.json.kits['ios-widgets']);

  // Cutting it is the ordinary decision path.
  const cut = await post(server, `${base}/op`, { op: 'setSlice', args: ['cap-workout-read', 2] }, { remote, cookie: product });
  assert.equal(cut.status, 200, cut.text);
  assert.equal(R.scenarios(cut.json.record, 1).length, before);
});

test('a visitor cannot request kit generation through Ask', async (t) => {
  const { server, base, p } = await setup(t);
  const product = await join(server, { name: 'Pat', seat: 'product' });
  const engineering = await join(server, { name: 'Morgan', seat: 'engineering' });
  for (const cookie of [product, engineering]) {
    const asked = await post(server, `/api/projects/${p}/kits`, { kind: 'surfaces', said: 'A weekly glance widget' }, { remote, cookie });
    assert.equal(asked.status, 403);
  }
  // Keeping an answer never starts a job.
  const job = await finished(server, (await post(server, `${base}/ask`, { question: 'Widget?' }, { remote, cookie: product })).json.job.id);
  const kept = await post(server, `${base}/ask-proposals`, { job: job.id }, { remote, cookie: product });
  assert.equal(kept.status, 200, kept.text);
  const state = (await call(server, 'GET', base)).json;
  assert.ok(!state.job || state.job.state !== 'running');
});

test('the ask and layout prompts carry surface kits and additions', () => {
  const block = (title, value) => `${title}
${value}`;
  const settings = { targets: [{ id: 'iphone', states: ['portrait'], min_os: 'iOS 27' }, { id: 'duo', states: ['closed'], min_os: 'iOS 27' }], unit: 'days' };
  const askText = askPromptHook({ project: { settings }, block });
  assert.match(askText, /ios-widgets/);
  assert.match(askText, /system-small/);
  assert.match(askText, /"min_os":"iOS 27"/);
  const who = { by: 'Pat', seat: 'product', at: 'now' };
  const { record } = R.newRecord({ id: 'f', title: 'F', brief: 'B', at: 'now', by: 'Pat' });
  assert.equal(layoutPromptHook({ project: { settings }, record, block }), null);
  const kept = C.keepAskProposal(record, proposal, { job: 'j1' }, who, settings);
  const added = C.addAskProposal(kept.record, kept.proposal.id, who, settings).record;
  const layoutText = layoutPromptHook({ project: { settings }, record: added, block });
  assert.match(layoutText, /cap-workout-read-revoked/);
  assert.match(layoutText, /"form":"system-small"/);
});

test('surface sheets: a row per frame, an empty labeled row per absent target, and a check result', async () => {
  const { surfaceSheetRows, renderSurfaces } = await import('../../src/server/sheets.js');
  const { surfaceCheckResult } = await import('../../src/server/checks.js');
  const [widgets] = loadBuiltInSurfaceKits().filter((k) => k.id === 'ios-widgets');
  const kits = { 'ios-widgets': { kit: widgets } };
  const good = C.measureSurface(widgets, 'system-small', { content: { title: 'Workouts', value: '4' } });
  const bad = C.measureSurface(widgets, 'system-small', { content: { title: 'Workouts this week across every device you own and use', value: '4 sessions', caption: 'Strength, running, cycling, swimming, rowing, yoga, walking and stretching all counted here' } });
  const frames = [
    { id: 'a', target: 'iphone', form: 'system-small', kitId: 'ios-widgets', measured: good },
    { id: 'b', target: 'duo', form: 'system-small', kitId: 'ios-widgets', measured: bad },
  ];
  const absent = [{ target: 'web', device: 'Web browser', sentence: 'Web browser has no widget, so this feature offers none there.' }];
  const rows = surfaceSheetRows(frames, kits, absent);
  assert.deepEqual(rows.map((r) => r.status), ['Fits', '1 issue', 'Empty by decision']);
  assert.equal(rows[2].empty, true);
  assert.match(rows[2].sentence, /offers none there/);
  const check = surfaceCheckResult({ frames });
  assert.equal(check.ok, false);
  assert.match(check.output, /overflows/);
  assert.equal(surfaceCheckResult({ frames: [] }), null);

  const drawn = [];
  const out = await renderSurfaces({ frames, kits, absent }, {
    outDir: process.env.PLAYOUT_HOME ?? '.', deps: { css: '', htmlToPng: async (html, o) => { drawn.push({ html, ...o }); return { width: o.width * 2, height: o.height * 2 }; } },
    contentOf: (f) => (f.id === 'b' ? { title: 'Long title' } : { title: 'Workouts' }),
  });
  assert.equal(out.length, 3);
  assert.ok(out.every((o) => o.ok));
  assert.deepEqual([drawn[0].width, drawn[0].height], [158, 158], 'drawn at native frame size');
  assert.match(drawn[0].html, /Workouts/);
  assert.match(drawn[2].html, /offers none there/);
});

test('export writes surfaces.json with measured frames and absent targets, and nothing without additions', async () => {
  C.registerCapabilitiesCore();
  loadBuiltInSurfaceKits();
  try {
    const settings = { targets: [{ id: 'iphone', states: ['portrait'] }, { id: 'duo', states: ['closed'] }, { id: 'web', states: ['wide'] }], unit: 'days' };
    const who = { by: 'Pat', seat: 'product', at: 'now' };
    const { record } = R.newRecord({ id: 'f', title: 'F', brief: 'B', at: 'now', by: 'Pat' });
    const written = [];
    const writeJson = (file, value) => written.push({ file, value });
    await surfacesExportHook({ record, project: { settings }, out: 'out', writeJson });
    assert.equal(written.length, 0);
    const withWeb = { ...proposal, targets: [...proposal.targets, { target: 'web', support: 'none', name: 'No widget', forms: [], limits: {}, needs: [], sources: [] }] };
    const kept = C.keepAskProposal({ ...record, targets: ['iphone', 'duo', 'web'] }, withWeb, { job: 'j1' }, who, settings);
    const added = C.addAskProposal(kept.record, kept.proposal.id, who, settings).record;
    await surfacesExportHook({ record: added, project: { settings }, out: 'out', writeJson });
    assert.equal(written.length, 1);
    assert.match(written[0].file, /surfaces\.json$/);
    assert.ok(written[0].value.frames.length >= 1);
    assert.ok(written[0].value.frames.every((f) => f.measured));
    assert.deepEqual(written[0].value.absent.map((a) => a.target), ['web']);
  } finally {
    C.unregisterCapabilitiesCore();
  }
});
