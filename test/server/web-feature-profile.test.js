// PL-065: a web-only feature sees no components or wording of another platform from the profile or a team kit.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { buildInterviewProfile } from '../../src/core/profile.js';
import { settingsForSlice } from '../../src/core/record.js';
import { renderBacklog, renderSpec } from '../../src/core/render.js';
import { kitPlatforms, listKits, resolveKit, resolvedCatalog } from '../../src/server/component-kits.js';
import { runBuild } from '../../src/server/build.js';
import { createFeature, exportOutputs, runPipeline } from '../../src/server/pipeline.js';
import { profileForFeature, profilePromptBlock } from '../../src/server/profile-http.js';
import { commitProfileRevision } from '../../src/server/profile-store.js';
import { appendKitDecision } from '../../src/server/settings-log.js';
import { openContext } from '../../src/server/stage.js';
import { shipsTo } from '../../src/server/prompt.js';
import { addProject, featureDir, readProject } from '../../src/server/store.js';
import { projectId } from '../../src/server/http.js';
import { call, serve } from '../http/helpers.test.js';
import { fakeAgent, fakeSheets, outputs, projectFiles, tempDir, useHome, write } from './helpers.js';

const targets = [
  { id: 'iphone', states: ['portrait'], min_os: 'iOS 27' },
  { id: 'web', states: ['laptop'] },
];
const blockOf = (prompt, title) => JSON.parse(new RegExp(`^## ${title}\\n(.*)$`, 'm').exec(prompt)[1]);
const web = (node, built_with) => ({ node, name: node, built_with, kind: 'sdk', footing: 'assumed' });
const who = { by: 'Morgan', seat: 'engineering' };

// Ground keeps the kit it is given, else assumes web controls; layout draws parts from the catalog it is given.
const script = {
  ground: (opts) => {
    const kit = blockOf(opts.prompt, 'kit');
    return {
      ...outputs.ground,
      footing_line: 'No repository was read. Components are assumed from web defaults.',
      stack: [{ k: 'platform', v: 'Web', footing: 'stated', ref: 'playout.json' }],
      catalog: kit.length ? kit.map((e) => ({ ...e, footing: 'assumed' })) : [web('field', '<input type="text">'), web('list', '<ul> of links'), web('row', '<li>')],
    };
  },
  facts: outputs.facts,
  layout: (opts) => {
    const catalog = blockOf(opts.prompt, 'catalog');
    const builtWith = (node) => catalog.find((c) => c.node === node)?.built_with ?? node;
    return {
      ...outputs.layout,
      footing_line: blockOf(opts.prompt, 'ground').footing_line,
      parts: outputs.layout.parts.map((p) => ({ ...p, built_with: builtWith(p.node) })),
      screens: outputs.layout.screens.map((s) => ({ ...s, states: s.states.map((st) => ({ ...st, target: 'web', state: 'laptop' })) })),
    };
  },
};

async function webFeature(t, { kit = 'swiftui', files = {}, setup } = {}) {
  useHome(t);
  const dir = tempDir(t);
  write(dir, { ...projectFiles({ targets, kit }), ...files });
  setup?.(dir);
  const agent = fakeAgent(script);
  const deps = { runAgent: agent.runAgent, sheets: fakeSheets() };
  const record = await createFeature(dir, { brief: '# Habit tracker\n\nSet habits and check in daily.', targets: ['web'], deps });
  return { dir, id: record.id, agent, ctx: openContext(dir, record.id, { deps }) };
}

test('interview components with SwiftUI names and an unknown platform are not offered to a web-only feature', async (t) => {
  const { ctx } = await webFeature(t);
  const resolved = resolveKit(ctx.project, null);
  const profile = buildInterviewProfile({ appId: 'habits', appName: 'Habits', kitCatalog: resolvedCatalog(resolved), kitName: resolved.kit.name, kitPlatform: resolved.kit.platform });
  // A profile from before this fix: the built-in kit's catalog names no platform, so its components said "unknown".
  const stored = { ...profile, catalog: profile.catalog.map((c) => ({ ...c, platform: 'unknown' })) };
  assert.ok(stored.catalog.some((c) => /List/.test(c.built_with)));
  assert.deepEqual(profileForFeature(stored, ctx.project, ctx.record).catalog, []);
  // A new interview names the kit's platform on each component.
  assert.ok(profile.catalog.every((c) => c.platform === 'ios'));
  // A component that names its own platform is judged by it, whatever kit it names as its source.
  const named = { ...stored, catalog: [{ ...stored.catalog[0], platform: 'web' }, stored.catalog[1]] };
  assert.deepEqual(profileForFeature(named, ctx.project, ctx.record).catalog.map((c) => c.id), [stored.catalog[0].id]);

  commitProfileRevision(ctx.projectDir, stored, { baseDigest: null, who, reason: 'Interview' });
  const block = profilePromptBlock({ stageName: 'layout', project: ctx.project, record: ctx.record });
  assert.deepEqual(block.value.catalog, []);
});

test('a footing written from the profile credits a web-only feature to the web stack only', async (t) => {
  const { ctx } = await webFeature(t);
  const stated = { kind: 'stated', by: 'Morgan', date: '2026-12-01' };
  commitProfileRevision(ctx.projectDir, {
    appId: 'habits', appName: 'Habits', route: 'interview',
    stack: [
      { id: 'ios', key: 'iOS', value: 'iOS 17+ · SwiftUI', category: 'platform', platform: 'iOS', evidence: stated },
      { id: 'web', key: 'Web', value: 'React 18', category: 'platform', platform: 'web', evidence: stated },
    ],
    catalog: [], conventions: [], riskAreas: [],
  }, { baseDigest: null, who, reason: 'Stated stack' });

  await runPipeline(ctx, { to: 'ground' });
  const { ground } = ctx.record.stage;
  assert.equal(ground.footing_line, 'No repository was read. Stack stated (React 18); components are assumed from defaults.');
  assert.doesNotMatch(JSON.stringify(ground.stack), /SwiftUI|iOS/);
});

test('a team-approved iOS kit is not named as a web-only feature\'s kit in its export', async (t) => {
  const shipped = JSON.parse(fs.readFileSync(new URL('../../kits/components/swiftui.json', import.meta.url), 'utf8'));
  const team = {
    v: 1, id: 'atlas-r1', name: 'Atlas', platform: 'ios', min_os: 'iOS 17', minimum: { tap: 'tap', text: 'text' },
    facts: Object.fromEntries(['tap', 'text', 'control-width', 'button-height'].map((key) => [key, shipped.facts[key]])),
    catalog: [{ ...shipped.catalog.find((part) => part.node === 'button'), name: 'Action', built_with: 'Atlas.Action', kind: 'design-system', limits: 'Minimum target {tap}.' }],
  };
  const { ctx, dir, id, agent } = await webFeature(t, {
    kit: 'atlas-r1',
    files: { '.playout/kits/components/atlas-r1.json': JSON.stringify(team) },
    setup: (root) => {
      const { digest } = listKits(readProject(root), null).kits.find((k) => k.id === 'atlas-r1');
      appendKitDecision(root, { op: 'kit-approve', kit: 'atlas-r1', digest, who: { ...who, at: '2026-12-01T00:00:00.000Z' } });
    },
  });
  assert.equal(resolveKit(ctx.project, ctx.record).status, 'approved');
  const result = await runPipeline(ctx, { auto: true });
  assert.equal(result.stopped, null);
  assert.deepEqual(blockOf(agent.calls.find((c) => c.stage === 'ground').prompt, 'kit'), []);

  await exportOutputs(ctx, { pictures: false });
  const out = path.join(featureDir(dir, id), 'out');
  for (const file of fs.readdirSync(out, { recursive: true }).filter((f) => /\.(md|json|feature)$/.test(f))) {
    assert.doesNotMatch(fs.readFileSync(path.join(out, file), 'utf8'), /atlas|Atlas/, file);
  }
  // What the browser renders from the saved record and the feature response.
  const settings = settingsForSlice(ctx.record, ctx.project.settings);
  assert.doesNotMatch(JSON.stringify(renderBacklog(ctx.record, settings)), /atlas|Atlas/);
  assert.doesNotMatch(renderSpec(ctx.record, settings), /atlas|Atlas/);
  const server = await serve(t);
  addProject(dir);
  const shown = (await call(server, 'GET', `/api/projects/${projectId(dir)}/features/${id}`)).json;
  assert.ok(shown.record, 'the feature response came back');
  assert.equal(shown.componentKit, undefined);
});

// PL-118: the done scenario. A SwiftUI project with an interview profile and an approved iOS team kit.
test('a web-only feature\'s Ground, Plan and Build prompts and footing never name SwiftUI or the iOS kit', async (t) => {
  const shipped = JSON.parse(fs.readFileSync(new URL('../../kits/components/swiftui.json', import.meta.url), 'utf8'));
  const team = {
    v: 1, id: 'atlas-r1', name: 'Atlas', platform: 'ios', min_os: 'iOS 17', minimum: { tap: 'tap', text: 'text' },
    facts: Object.fromEntries(['tap', 'text', 'control-width', 'button-height'].map((key) => [key, shipped.facts[key]])),
    catalog: [{ ...shipped.catalog.find((part) => part.node === 'button'), name: 'Action', built_with: 'Atlas.Action', kind: 'design-system', limits: 'Minimum target {tap}.' }],
  };
  const { ctx, agent } = await webFeature(t, {
    kit: 'atlas-r1',
    files: { '.playout/kits/components/atlas-r1.json': JSON.stringify(team) },
    setup: (root) => {
      const { digest } = listKits(readProject(root), null).kits.find((k) => k.id === 'atlas-r1');
      appendKitDecision(root, { op: 'kit-approve', kit: 'atlas-r1', digest, who: { ...who, at: '2026-12-01T00:00:00.000Z' } });
    },
  });
  const resolved = resolveKit(ctx.project, null);
  assert.equal(resolved.status, 'approved');
  // The interview: platforms and framework stated, the oldest OS left to the kit's defaults ("Defaults from Atlas").
  const profile = buildInterviewProfile({
    appId: 'habits', appName: 'Habits', answers: { platforms: 'iOS and web', framework: 'SwiftUI' },
    kitCatalog: resolvedCatalog(resolved), kitName: resolved.kit.name, kitPlatform: resolved.kit.platform,
  });
  commitProfileRevision(ctx.projectDir, profile, { baseDigest: null, who, reason: 'Interview' });

  assert.equal((await runPipeline(ctx, { auto: true })).stopped, null);
  await runBuild(ctx);
  const prompts = agent.calls.filter((c) => ['ground', 'plan', 'build'].includes(c.stage));
  assert.deepEqual([...new Set(prompts.map((c) => c.stage))], ['ground', 'plan', 'build']);
  // The system text is the stage's fixed guide, the same for every feature; the prompt carries the project.
  for (const call of prompts) assert.doesNotMatch(call.prompt, /swiftui|atlas/i, call.stage);
  const { ground } = ctx.record.stage;
  assert.doesNotMatch(JSON.stringify({ footing: ground.footing_line, stack: ground.stack, catalog: ground.catalog }), /swiftui|atlas/i);
});

test('kits that share a name are told apart by id, and read once for a project', (t) => {
  useHome(t);
  const dir = tempDir(t);
  const shipped = JSON.parse(fs.readFileSync(new URL('../../kits/components/swiftui.json', import.meta.url), 'utf8'));
  const kit = (id, platform) => ({ ...shipped, id, name: 'Atlas', platform });
  write(dir, {
    ...projectFiles({ targets }),
    '.playout/kits/components/atlas-ios.json': JSON.stringify(kit('atlas-ios', 'ios')),
    '.playout/kits/components/atlas-web.json': JSON.stringify(kit('atlas-web', 'web')),
  });
  const project = readProject(dir);
  const kits = kitPlatforms(project);
  assert.equal(kits.get('atlas-ios'), 'ios');
  assert.equal(kits.get('atlas-web'), 'web');
  assert.equal(kits.get('Atlas'), undefined, 'a shared name names no platform');
  assert.equal(kitPlatforms(project), kits);
});

test('a stack line that names no platform reaches a feature only when the project\'s kit builds for it', async (t) => {
  const { ctx } = await webFeature(t);
  const profile = buildInterviewProfile({ appId: 'habits', appName: 'Habits', answers: { platforms: 'iOS and web', framework: 'SwiftUI' }, kitName: 'SwiftUI, iOS 27' });
  const lines = (record) => profileForFeature({ ...profile, stack: [...profile.stack, { id: 'analytics', key: 'Analytics', value: 'Amplitude', category: 'analytics' }] }, ctx.project, record).stack.map((s) => s.id);
  assert.deepEqual(lines(ctx.record), ['analytics']);
  assert.deepEqual(lines({ ...ctx.record, targets: ['iphone', 'web'] }), ['platforms', 'ui-framework', 'oldest-os', 'analytics']);
  // The project's iOS kit builds for an iPhone-only feature: its own SwiftUI lines stay.
  assert.deepEqual(lines({ ...ctx.record, targets: ['iphone'] }), ['platforms', 'ui-framework', 'oldest-os', 'analytics']);
});

test('a feature with no target states keeps every stack line, with or without a kit', async (t) => {
  const { ctx } = await webFeature(t);
  const profile = buildInterviewProfile({ appId: 'habits', appName: 'Habits', answers: { platforms: 'iOS and web', framework: 'SwiftUI' }, kitName: 'SwiftUI, iOS 27' });
  const record = { ...ctx.record, targets: ['iphone'] };
  for (const kit of ['swiftui', null]) {
    const project = { ...ctx.project, settings: { ...ctx.project.settings, kit, targets: [{ id: 'iphone', states: [] }, { id: 'web', states: ['laptop'] }] } };
    assert.deepEqual(shipsTo(project, record), []);
    assert.deepEqual(profileForFeature(profile, project, record).stack.map((s) => s.id), ['platforms', 'ui-framework', 'oldest-os'], String(kit));
  }
});
