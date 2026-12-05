// PL-007: a web-only feature in a SwiftUI project describes its components from web evidence, never from SwiftUI.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { createFeature, exportOutputs, runPipeline } from '../../src/server/pipeline.js';
import { servesTargets } from '../../src/core/layout-studio.js';
import { checkStage } from '../../src/core/validate.js';
import { profileForFeature } from '../../src/server/profile-http.js';
import { openContext } from '../../src/server/stage.js';
import { featureDir } from '../../src/server/store.js';
import { fakeAgent, fakeSheets, outputs, projectFiles, tempDir, useHome, write } from './helpers.js';

const targets = [
  { id: 'iphone', states: ['portrait'], min_os: 'iOS 27' },
  { id: 'web', states: ['laptop'] },
];
const blockOf = (prompt, title) => JSON.parse(new RegExp(`^## ${title}\\n(.*)$`, 'm').exec(prompt)[1]);
const web = (node, built_with) => ({ node, name: node, built_with, kind: 'sdk', footing: 'assumed' });

// A stand-in that does what the ground and layout guides say: keep the kit it is given, else assume the
// controls of the feature's own targets; draw parts from the catalog it is given.
const script = {
  ground: (opts) => {
    const kit = blockOf(opts.prompt, 'kit');
    return {
      ...outputs.ground,
      footing_line: `No repository was read. Components are assumed from ${kit.length ? 'SwiftUI' : 'web'} defaults.`,
      stack: [{ k: 'platform', v: kit.length ? 'iPhone, iOS 27' : 'Web', footing: 'stated', ref: 'playout.json' }],
      catalog: kit.length ? outputs.ground.catalog : [web('field', '<input type="text">'), web('list', '<ul> of links'), web('row', '<li>')],
    };
  },
  facts: { ...outputs.facts, facts: outputs.facts.facts.map((f) => (f.kind !== 'platforms' ? f : { ...f, found: 'The web.', answers: [
    { id: 'web', label: 'The web only', detail: 'Browsers.', needs_eng: false, effects: [{ t: 'targets', keep: ['web'] }] },
    { id: 'both', label: 'iPhone and the web', detail: 'All.', needs_eng: false, effects: [] },
  ], proposed: 'web' })) },
  layout: (opts) => {
    const catalog = blockOf(opts.prompt, 'catalog');
    const target = blockOf(opts.prompt, 'states')[0].target;
    const state = target === 'web' ? 'laptop' : 'portrait';
    const builtWith = (node) => catalog.find((c) => c.node === node)?.built_with ?? node;
    return {
      ...outputs.layout,
      footing_line: blockOf(opts.prompt, 'ground').footing_line,
      parts: outputs.layout.parts.map((p) => ({ ...p, built_with: builtWith(p.node) })),
      screens: outputs.layout.screens.map((s) => ({ ...s, states: s.states.map((st) => ({ ...st, target, state })) })),
    };
  },
};

async function feature(t, chosen) {
  useHome(t);
  const dir = tempDir(t);
  write(dir, projectFiles({ targets, kit: 'swiftui' }));
  const agent = fakeAgent(script);
  const deps = { runAgent: agent.runAgent, sheets: fakeSheets() };
  const record = await createFeature(dir, { brief: '# Habit tracker\n\nSet habits and check in daily.', targets: chosen, deps });
  return { dir, id: record.id, agent, ctx: openContext(dir, record.id, { deps }) };
}

test('a web-only feature in a SwiftUI project is researched, laid out and exported from web evidence', async (t) => {
  const { ctx, agent, dir, id } = await feature(t, ['web']);
  const result = await runPipeline(ctx, { auto: true });
  assert.equal(result.stopped, null);

  const ground = agent.calls.find((c) => c.stage === 'ground').prompt;
  assert.deepEqual(blockOf(ground, 'kit'), [], 'the SwiftUI kit builds for no target of this feature');
  assert.doesNotMatch(ground, /Component kit revision/);
  const layout = agent.calls.find((c) => c.stage === 'layout').prompt;
  assert.doesNotMatch(blockOf(layout, 'catalog').map((c) => c.built_with).join(' '), /SwiftUI|List|TextField/);

  const { record } = ctx;
  assert.match(record.stage.ground.footing_line, /assumed from web defaults/);
  assert.equal(record.kitGround.fits, false, 'only this marker lifts the node limits of later stages');
  assert.deepEqual(record.stage.layout.parts.map((p) => [p.built_with, p.footing]), [
    ['<input type="text">', 'assumed'], ['<ul> of links', 'assumed'], ['<li>', 'assumed'],
  ]);

  await exportOutputs(ctx, { pictures: false });
  const out = path.join(featureDir(dir, id), 'out');
  const spec = fs.readFileSync(path.join(out, 'spec.md'), 'utf8');
  assert.match(spec, /assumed from web defaults/);
  assert.match(spec, /\| Name field \| habit-name \| {2}\| assumed \|/);
  for (const file of ['spec.md', 'slice.feature', 'backlog.json', 'screens.json']) {
    assert.doesNotMatch(fs.readFileSync(path.join(out, file), 'utf8'), /SwiftUI/, file);
  }
});

test('a feature that ships to the iPhone keeps the SwiftUI kit', async (t) => {
  const { ctx, agent } = await feature(t, ['iphone']);
  await runPipeline(ctx, { to: 'ground' });
  const kit = blockOf(agent.calls[0].prompt, 'kit');
  assert.ok(kit.some((entry) => entry.node === 'list' && /List/.test(entry.built_with)));
  assert.match(ctx.record.stage.ground.footing_line, /SwiftUI/);
});

test('a kit or component serves a feature only when it builds for one of its targets', () => {
  assert.equal(servesTargets('ios', ['web']), false);
  assert.equal(servesTargets('ios', ['web', 'ipad']), true);
  assert.equal(servesTargets('desktop', ['web']), true);
  assert.equal(servesTargets('Web', ['web']), true);
  // Nothing known to rule it out keeps it.
  assert.equal(servesTargets(undefined, ['web']), true);
  assert.equal(servesTargets('unknown', ['web']), true);
  assert.equal(servesTargets('ios', ['kiosk']), true);
  assert.equal(servesTargets('ios', []), true);
});

test('a web-only feature is given only the profile components that build for the web', async (t) => {
  const { ctx } = await feature(t, ['web']);
  const profile = { catalog: [{ id: 'list', platform: 'ios' }, { id: 'table', platform: 'web' }, { id: 'card', platform: 'unknown' }] };
  assert.deepEqual(profileForFeature(profile, ctx.project, ctx.record).catalog.map((c) => c.id), ['table', 'card']);
});

const swiftui = JSON.parse(fs.readFileSync(new URL('../../kits/components/swiftui.json', import.meta.url), 'utf8'));

test('ground run again is held against the kit it is given, whatever the last ground stored', () => {
  const short = { ...outputs.ground, catalog: outputs.ground.catalog.slice(2) };
  // Never grounded; grounded with no kit; grounded while the kit fit none of the targets (then iPhone was added).
  for (const kitGround of [undefined, null, { id: 'swiftui', status: 'built-in', fits: false }]) {
    const record = { stage: {}, kitPin: { id: 'swiftui' }, ...(kitGround === undefined ? {} : { kitGround }) };
    const problems = checkStage('ground', short, { record, project: { kit: 'swiftui' }, catalog: swiftui.catalog });
    assert.match(problems.map((p) => p.msg).join(' '), /keep every kit entry and never rename one; missing: nav, nav-item/, JSON.stringify(kitGround));
  }
});

test('a project with no kit key keeps later stages to what ground found', () => {
  const ground = { ...outputs.ground, catalog: [{ node: 'field', name: 'field', built_with: 'TextField', kind: 'sdk', footing: 'assumed' }] };
  const record = { brief: { size: 'feature' }, facts: {}, choices: {}, stage: { ground }, kitGround: null };
  const problems = checkStage('decisions', outputs.decisions, { record, project: {} }).map((p) => p.msg).join(' ');
  assert.match(problems, /"picker" is not in the catalog/);
  // Only the marker that a run writes for a kit of another platform lifts the limit.
  const lifted = checkStage('decisions', outputs.decisions, { record: { ...record, kitGround: { id: 'swiftui', fits: false } }, project: {} });
  assert.doesNotMatch(lifted.map((p) => p.msg).join(' '), /is not in the catalog/);
});
