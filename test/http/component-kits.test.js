import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { kitCheckProblems } from '../../src/core/kit-checks.js';
import { renderBrief, renderSpec } from '../../src/core/render.js';
import { readKitRevision, storeRevision, trialKit } from '../../src/server/component-kits.js';
import { projectId } from '../../src/server/http.js';
import { kitRegions, measureKit } from '../../src/server/kit-measure.js';
import { findBrowser } from '../../src/server/raster.js';
import { buildPrompt } from '../../src/server/prompt.js';
import { exportOutputs, runPipeline } from '../../src/server/pipeline.js';
import { addProject, readProject, readRecord, recordRevision, writeProjectFile } from '../../src/server/store.js';
import { makeFeature, outputs, readOut, tempDir } from '../server/helpers.js';
import { call, finished, ground, join, layout, serve, VISITOR_ADDRESS } from './helpers.test.js';

const shippedPath = new URL('../../kits/components/swiftui.json', import.meta.url);
const shipped = JSON.parse(fs.readFileSync(shippedPath, 'utf8'));
const kit = {
  v: 1, id: 'atlas-r1', name: 'Atlas', platform: 'ios', min_os: 'iOS 17',
  minimum: { tap: 'tap', text: 'text' },
  facts: Object.fromEntries(['tap', 'text', 'control-width', 'button-height'].map((key) => [key, shipped.facts[key]])),
  catalog: [{ ...shipped.catalog.find((part) => part.node === 'button'), name: 'Action', built_with: 'Atlas.Action', kind: 'design-system', limits: 'Minimum target {tap}.' }],
};
const passing = async () => ({ style: [], moves: [], sizing: [], fixtures: 1 });
const get = (s, url, options) => call(s, 'GET', url, options);
const post = (s, url, body, options) => call(s, 'POST', url, { ...options, body });
const create = (s, base, title) => post(s, base + '/features', { title, brief: title });
const project = (s, base) => get(s, base).then(({ json }) => json);
const save = (s, base, state, id, options) => call(s, 'PUT', base + '/files/playout.json', {
  ...options, body: { base: state.revision, text: JSON.stringify({ ...state.settings, kit: id }) },
});

test('the schema separates completeness, provenance, primitive style and continuous motion failures', () => {
  const regions = kitRegions(kit, { targets: [{ id: 'iphone', states: ['portrait'] }] });
  assert.deepEqual(kitCheckProblems(shipped, regions), [[], [], [], [], []]);
  assert.deepEqual(kitCheckProblems(kit, regions), [[], [], [], [], []]);
  for (const [i, edit] of [
    (value) => { delete value.catalog[0].size.h; },
    (value) => { delete value.facts.tap.source; },
    (value) => { value.catalog[0].drawing.color = 'red'; },
    (value) => { value.catalog[0].motion = { type: 'jump' }; },
  ].entries()) {
    const bad = structuredClone(kit);
    edit(bad);
    assert.deepEqual(kitCheckProblems(bad, regions).map((errors) => Boolean(errors.length)), [0, 1, 2, 3, 4].map((column) => i === column));
  }
  const cycle = structuredClone(kit);
  Object.assign(cycle.facts.tap, { src: 'derived', source: 'Same value', calc: ['double', 'tap'] });
  assert.match(kitCheckProblems(cycle)[1].join(' '), /cycle/);
});

test('local source and attachment proposals, named approval, trials and pinning share project scope', async (t) => {
  const seen = [];
  const server = await serve(t, { port: 4822, share: true, deps: {
    runAgent: async (options) => {
      seen.push(options);
      const id = options.prompt.includes('Attached export') ? 'atlas-r2' : kit.id;
      return { ok: true, text: JSON.stringify({ kit: { ...kit, id } }), usage: { total: 500 } };
    },
    kitOptions: { browserCheck: passing },
  } });
  const dir = tempDir(t);
  addProject(dir, { name: 'Kit verification', kit: null });
  const base = `/api/projects/${projectId(dir)}`;
  const kits = base + '/kits';
  const old = (await create(server, base, 'Old notes')).json.record;
  const other = (await create(server, base, 'Other notes')).json.record;
  assert.deepEqual(old.kitPin, { id: null });

  const proposal = (body) => post(server, kits, body).then(({ json }) => finished(server, json.job.id));
  const absent = await proposal({ said: 'Find my static export.', source: 'missing.stories.mdx' });
  assert.equal(absent.state, 'failed');
  assert.match(absent.error, /Attach a static story/);
  assert.equal(seen.length, 0);
  fs.writeFileSync(path.join(dir, 'Controls.stories.mdx'), 'Local export, Atlas.Action is the binding.');
  const local = await proposal({ said: 'Use the local export', source: 'Controls.stories.mdx' });
  assert.equal(local.state, 'done', local.error);
  assert.match(seen[0].prompt, /Source actually opened: Controls.stories.mdx/);
  assert.equal(seen[0].tools, 'none');
  const attached = await proposal({ said: 'Attached export', attachment: { name: 'Controls.txt', text: 'Atlas.Action' } });
  assert.equal(attached.state, 'done', attached.error);
  const url = `${kits}/${local.result.id}`;
  const detail = (await get(server, url)).json;
  assert.equal(detail.kit.sources[0], 'Controls.stories.mdx');
  assert.equal(detail.report.ok, true);
  assert.equal(detail.status, 'unreviewed');
  assert.equal((await project(server, base)).settings.kit, null);
  const draft = await project(server, base);
  assert.equal((await save(server, base, draft, kit.id)).status, 409);
  assert.equal((await post(server, base + '/setup/apply', {
    changes: [{ file: 'playout.json', find: '"kit": null', replace: `"kit": "${kit.id}"` }],
  })).status, 409);
  assert.throws(() => writeProjectFile(dir, 'playout.json', JSON.stringify({ ...draft.settings, kit: kit.id })), /Approve the exact/);
  const voter = (await post(server, '/api/me', { name: 'Pia', seat: 'product' })).cookie;
  const visitor = await join(server);
  assert.equal((await get(server, url, { cookie: visitor, remote: VISITOR_ADDRESS })).status, 200);
  const approval = { digest: detail.digest, action: 'approve' };
  assert.equal((await post(server, url + '/review', approval, { cookie: voter })).status, 403);
  assert.equal((await post(server, url + '/review', approval, { cookie: visitor, remote: VISITOR_ADDRESS })).status, 403);

  const trial = { digest: detail.digest, feature: old.id };
  assert.equal((await post(server, url + '/trial', trial)).status, 200);
  assert.equal((await post(server, url + '/trial', { ...trial, feature: other.id })).status, 409);
  const reading = (await get(server, `${base}/features/${old.id}`)).json;
  assert.equal(reading.componentKit.status, 'unreviewed');
  assert.equal(reading.componentKit.kit.catalog[0].built_with, 'Atlas.Action');
  const prompt = await buildPrompt('ground', { project: readProject(dir), record: reading.record });
  assert.match(prompt.prompt, /Atlas.Action/);
  assert.match(prompt.prompt, /atlas-r1 · Unreviewed/);
  const specRecord = { ...reading.record, stage: { ground: outputs.ground }, kitWork: reading.componentKit };
  assert.match(renderSpec(specRecord, draft.settings), /atlas-r1 · Unreviewed/);
  assert.match(renderBrief(specRecord, draft.settings), new RegExp(detail.digest));
  assert.equal((await post(server, url + '/trial', { ...trial, end: true })).status, 200);
  assert.deepEqual(readRecord(dir, old.id).kitPin, { id: null });
  assert.equal(readRecord(dir, old.id).kitTrial, undefined);

  const engineer = (await post(server, '/api/me', { name: 'Lane', seat: 'engineering' })).cookie;
  const who = { cookie: engineer };
  assert.equal((await post(server, url + '/review', { ...approval, digest: 'old' }, who)).status, 409);
  const reviewed = await post(server, url + '/review', approval, who);
  assert.equal(reviewed.status, 200, reviewed.text);
  assert.equal(reviewed.json.op, 'kit-approve');
  assert.equal(reviewed.json.by, 'Lane');
  assert.equal((await project(server, base)).settings.kit, null);
  const promoted = await save(server, base, await project(server, base), kit.id, who);
  assert.equal(promoted.status, 200, promoted.text);
  const fresh = (await create(server, base, 'Fresh notes')).json.record;
  assert.deepEqual(fresh.kitPin, { id: kit.id, digest: detail.digest });
  assert.deepEqual(readRecord(dir, old.id).kitPin, { id: null });

  const downloaded = (await get(server, url + '?download=1')).json;
  const elsewhere = tempDir(t);
  addProject(elsewhere, { name: 'Second project' });
  const second = `/api/projects/${projectId(elsewhere)}`;
  assert.equal((await post(server, second + '/kits', { kit: downloaded })).status, 200);
  assert.equal((await get(server, second + '/kits/' + kit.id)).json.status, 'unreviewed');
  assert.equal((await save(server, second, await project(server, second), kit.id)).status, 409);
  assert.equal((await post(server, kits, { kit: { ...downloaded, name: 'Edited' } })).status, 409);
  assert.equal((await post(server, kits, { kit: { ...downloaded, id: 'swiftui' } })).status, 409);
  assert.equal((await save(server, base, await project(server, base), 'swiftui', who)).status, 200);
  const receipt = (await get(server, base + '/history')).json.events;
  assert.equal(receipt.find((event) => event.op === 'kit-approve').digest, detail.digest);
  assert.equal(receipt[0].changes[0].after, 'swiftui');
  assert.deepEqual(JSON.parse(fs.readFileSync(shippedPath, 'utf8')), shipped);
  fs.writeFileSync(path.join(dir, '.playout', 'kits', 'components', kit.id + '.json'), JSON.stringify({ ...downloaded, name: 'Edited' }));
  assert.equal((await save(server, base, await project(server, base), kit.id)).status, 409);
  assert.match((await get(server, base + '/features/' + fresh.id)).json.kitProblem, /contents changed/);
});

test('a clipped label blocks trial and approval, while browser unavailability can retry', async (t) => {
  let result = 'unavailable';
  const server = await serve(t, { port: 4822, deps: { kitOptions: {
    browserCheck: async () => {
      if (result === 'unavailable') throw new Error('No Chrome');
      return { style: [], moves: [], sizing: result === 'clipped' ? ['Action · iphone/portrait · rest: long label clips.'] : [], fixtures: 2 };
    },
  } } });
  const dir = tempDir(t);
  addProject(dir, { name: 'Kit report' });
  const p = `/api/projects/${projectId(dir)}`;
  const value = { ...kit, id: 'mostly-estimates-r1', facts: Object.fromEntries(Object.entries(kit.facts).map(([k, f]) =>
    [k, { ...f, src: 'estimate', source: 'Measured from the supplied specimen.' }])) };
  const url = p + '/kits/' + value.id;
  await post(server, p + '/kits', { kit: value });
  let detail = (await get(server, url)).json;
  assert.equal(detail.report.unavailable, true);
  assert.equal(detail.draft, true);
  result = 'clipped';
  detail = (await get(server, url + '?retry=1')).json;
  assert.match(detail.report.checks.find((check) => check.name === 'Measurable').problems[0], /clips/);
  const feature = (await create(server, p, 'Try here')).json.record.id;
  assert.equal((await post(server, url + '/trial', { digest: detail.digest, feature })).status, 409);
  assert.equal((await post(server, url + '/review', { digest: detail.digest, action: 'approve' })).status, 409);
  result = 'passed';
  assert.equal((await get(server, url + '?retry=1')).json.report.ok, true);
});

test('trial geometry and attribution reach layout sheets and exports, and ending preserves prior evidence', async (t) => {
  const revision = {
    ...shipped, id: 'atlas-full-r1', name: 'Atlas',
    catalog: shipped.catalog.map((part) => part.node === 'button' ? { ...part, built_with: 'Atlas.Action', kind: 'design-system' } : part),
  };
  const testGround = { ...ground, catalog: ground.catalog.map((part) => part.node === 'button' ? { ...part, built_with: 'Atlas.Action', kind: 'design-system' } : part) };
  const testLayout = { ...layout, parts: layout.parts.map((part) => part.node === 'button' ? { ...part, built_with: 'Atlas.Action' } : part) };
  const { dir, id, open, deps, sheets } = await makeFeature(t, { script: { ground: testGround, layout: testLayout } });
  const project = readProject(dir);
  const kitId = storeRevision(project, revision);
  const { digest } = await readKitRevision(project, kitId, { browserCheck: passing });
  const who = { at: '2026-12-03T17:00:00Z', by: 'Lane', seat: 'engineering' };
  const rev = () => recordRevision(readRecord(dir, id));
  assert.throws(() => trialKit(project, id, kitId, digest, { who }), (e) => e.status === 400 && e.fields.reason === 'no-base', 'a trial names the record it was based on');
  trialKit(project, id, kitId, digest, { who, base: rev() });

  const ctx = open({ deps: { ...deps, sheets: {
    ...sheets,
    renderWires(layout, options) {
      assert.equal(options.componentKit.id, kitId);
      assert.match(options.kitLabel, /atlas-full-r1 · Unreviewed/);
      return sheets.renderWires(layout, options);
    },
    contactSheet(files, options) {
      assert.match(options.title, /atlas-full-r1 · Unreviewed/);
      return sheets.contactSheet(files, options);
    },
  } } });
  const result = await runPipeline(ctx, { auto: true });
  assert.equal(result.ok, true, result.stopped?.why);
  for (const name of ['spec.md', 'brief.md', 'slice.feature', 'record.json', 'screens.json']) {
    const output = readOut(ctx, 'out/' + name);
    assert.match(output, new RegExp(kitId));
    assert.match(output, new RegExp(digest));
  }
  const savedExport = readOut(ctx, 'out/record.json');
  const savedSpec = readOut(ctx, 'out/spec.md');
  assert.equal(readRecord(dir, id).stage.ground.catalog.find((part) => part.node === 'button').built_with, 'Atlas.Action');
  assert.throws(() => trialKit(readProject(dir), id, kitId, digest, { who, end: true, base: rev() }), /Confirm regeneration/);
  trialKit(readProject(dir), id, kitId, digest, { who, end: true, confirm: true, base: rev() });
  const restored = open();
  assert.equal(restored.record.kitPin.id, 'swiftui');
  assert.deepEqual(restored.record.stage, {});
  await exportOutputs(restored);
  assert.equal(readOut(restored, 'out/record.json'), savedExport);
  assert.equal(readOut(restored, 'out/spec.md'), savedSpec);
});

let noBrowser = false;
try { findBrowser(); } catch (error) { noBrowser = error.message; }

test('kitRegions skips non-content chrome rails and keeps every content pane', () => {
  const duoStates = ['closed', 'closed-landscape', 'open-landscape', 'book', 'tent', 'split-view'];
  const duoRegions = kitRegions(kit, { targets: [{ id: 'duo', states: duoStates }] });
  assert.deepEqual(duoRegions.map((r) => `${r.state}/${r.id}`), [
    'closed/cover',
    'closed-landscape/cover',
    'open-landscape/main',
    'book/left',
    'book/right',
    'tent/cover',
    'split-view/right',
  ]);
  const winKit = { ...kit, platform: 'windows' };
  const winRegions = kitRegions(winKit, { targets: [{ id: 'windows', states: ['default', 'medium', 'narrow'] }] });
  assert.deepEqual(winRegions.map((r) => `${r.state}/${r.id}`), [
    'default/nav',
    'default/main',
    'medium/main',
    'narrow/main',
  ]);
});

test('buttons and fields pass Measurable on iPhone Duo states while a real overflow still fails', { skip: noBrowser, timeout: 60000 }, async () => {
  const buttonsAndFields = {
    ...kit,
    id: 'team-controls-r1',
    facts: { ...kit.facts, 'field-width': shipped.facts['field-width'] },
    catalog: [
      kit.catalog[0],
      { ...shipped.catalog.find((part) => part.node === 'field'), name: 'Input', built_with: 'Atlas.Input', kind: 'design-system' },
    ],
  };
  const regions = kitRegions(buttonsAndFields, { targets: [{ id: 'duo', states: ['closed', 'open-landscape', 'book', 'split-view'] }] });
  const ok = await measureKit(buttonsAndFields, regions);
  assert.deepEqual({ style: ok.style, moves: ok.moves, sizing: ok.sizing }, { style: [], moves: [], sizing: [] });

  const tooWide = structuredClone(buttonsAndFields);
  tooWide.facts['control-width'] = { ...tooWide.facts['control-width'], v: 360 };
  const bad = await measureKit(tooWide, kitRegions(tooWide, { targets: [{ id: 'duo', states: ['closed'] }] }));
  assert.ok(bad.sizing.some((line) => /duo\/closed\/cover.*does not fit in the 350 × 438 pt pane/.test(line)), bad.sizing.join('\n'));
});
