// PL-066: ground made while the project's kit built for the feature's targets goes out of date when the targets
// change which kits build for it, and the next run redoes it.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createFeature, priceOwnFirst, runPipeline } from '../../src/server/pipeline.js';
import { confirmFact, eligibleFactAnswer, groundCurrent, readyCheck, setTargets, unestimated, writeOwn } from '../../src/core/record.js';
import { openContext, update } from '../../src/server/stage.js';
import { fakeAgent, fakeSheets, outputs, projectFiles, tempDir, useHome, write } from './helpers.js';

const targets = [
  { id: 'iphone', states: ['portrait'], min_os: 'iOS 27' },
  { id: 'ipad', states: ['portrait'], min_os: 'iOS 27' },
  { id: 'web', states: ['laptop'] },
];
const blockOf = (prompt, title) => JSON.parse(new RegExp(`^## ${title}\\n(.*)$`, 'm').exec(prompt)[1]);
const web = (node, built_with) => ({ node, name: node, built_with, kind: 'sdk', footing: 'assumed' });
const who = { by: 'Lane', seat: 'product', at: '2026-12-05T00:00:00Z' };

const script = {
  ground: (opts) => {
    const kit = blockOf(opts.prompt, 'kit');
    return {
      ...outputs.ground,
      footing_line: `No repository was read. Components are assumed from ${kit.length ? 'SwiftUI' : 'web'} defaults.`,
      catalog: kit.length ? outputs.ground.catalog : [web('field', '<input type="text">'), web('list', '<ul> of links'), web('row', '<li>')],
    };
  },
  facts: { ...outputs.facts, facts: outputs.facts.facts.map((f) => (f.kind !== 'platforms' ? f : { ...f, found: 'The web.', answers: [
    { id: 'web', label: 'The web only', detail: 'Browsers.', needs_eng: false, effects: [{ t: 'targets', keep: ['web'] }] },
    { id: 'both', label: 'iPhone and the web', detail: 'All.', needs_eng: false, effects: [] },
  ], proposed: 'web' })) },
};

// A facts answer narrows only a feature that names no targets of its own: it ships to the project's targets.
async function grounded(t, chosen) {
  useHome(t);
  const dir = tempDir(t);
  write(dir, projectFiles({ targets, kit: 'swiftui' }));
  const agent = fakeAgent(script);
  const deps = { runAgent: agent.runAgent, sheets: fakeSheets() };
  const { id } = await createFeature(dir, { brief: '# Habit tracker\n\nSet habits and check in daily.', ...(chosen ? { targets: chosen } : {}), deps });
  const ctx = openContext(dir, id, { deps });
  assert.equal((await runPipeline(ctx, { to: 'facts' })).stopped, null);
  assert.match(ctx.record.stage.ground.footing_line, /SwiftUI/);
  return { ctx, agent };
}

const footingLine = (ctx) => readyCheck(ctx.record, ctx.project.settings).find((l) => l.id === 'footing');

test('a facts answer that narrows the targets off the kit puts ground out of date, and the next run redoes it', async (t) => {
  const { ctx, agent } = await grounded(t);
  assert.equal(groundCurrent(ctx.record, ctx.project.settings), true);
  const platforms = ctx.record.stage.facts.facts.find((f) => f.kind === 'platforms');
  update(ctx, (record) => confirmFact(record, platforms.id, 'web', who));
  // PL-170: a stage run on its own waits for people before it redoes ground, so every other fact is confirmed too.
  for (const fact of ctx.record.stage.facts.facts.filter((f) => f.id !== platforms.id)) {
    update(ctx, (record) => confirmFact(record, fact.id, eligibleFactAnswer(fact).id, who));
  }

  assert.equal(groundCurrent(ctx.record, ctx.project.settings), false);
  assert.equal(footingLine(ctx).pass, false);
  assert.match(footingLine(ctx).detail, /run ground again/);

  const before = agent.calls.length;
  const ran = await priceOwnFirst(ctx, 'decisions');
  assert.equal(ran.ok, true);
  assert.deepEqual(agent.calls.slice(before).map((c) => c.stage), ['ground']);
  assert.deepEqual(blockOf(agent.calls.at(-1).prompt, 'kit'), []);
  assert.doesNotMatch(ctx.record.stage.ground.footing_line, /SwiftUI/);
  assert.equal(ctx.record.kitGround.fits, false);
  assert.equal(groundCurrent(ctx.record, ctx.project.settings), true);
  assert.equal(footingLine(ctx).pass, true);
});

test('a target change that leaves the same kits building for the feature keeps ground current', async (t) => {
  const { ctx, agent } = await grounded(t);
  update(ctx, (record) => setTargets(record, ['iphone', 'ipad'], who, ctx.project.settings));
  assert.equal(groundCurrent(ctx.record, ctx.project.settings), true);
  const before = agent.calls.length;
  await priceOwnFirst(ctx, 'decisions');
  assert.equal(agent.calls.length, before, 'nothing runs again');
});

test('a run of later stages redoes out-of-date ground first', async (t) => {
  const { ctx, agent } = await grounded(t);
  const platforms = ctx.record.stage.facts.facts.find((f) => f.kind === 'platforms');
  update(ctx, (record) => confirmFact(record, platforms.id, 'web', who));
  const before = agent.calls.length;
  assert.equal((await runPipeline(ctx, { from: 'decisions', to: 'decisions' })).waiting.stage, 'decisions');
  assert.equal(agent.calls.length, before, 'a run that waits for people runs nothing, ground neither');
  await runPipeline(ctx, { from: 'decisions', to: 'decisions', auto: true });
  assert.deepEqual(agent.calls.slice(before).map((c) => c.stage), ['ground', 'decisions']);
});

// PL-116: a range prices answers in own words only after it is not waiting for people and ground is current again.
test('a range waits before pricing, then redoes out-of-date ground before it prices answers in own words', async (t) => {
  const { ctx, agent } = await grounded(t);
  assert.equal((await runPipeline(ctx, { from: 'decisions', to: 'decisions', auto: true })).ok, true);
  update(ctx, (record) => setTargets(record, ['iphone'], who, ctx.project.settings));
  update(ctx, (record) => writeOwn(record, 'frequency', 'Count a week as kept when four days are done.', '', who));
  update(ctx, (record) => {
    const { history, ...choices } = record.choices;
    return { ...record, choices };
  });
  assert.equal(groundCurrent(ctx.record, ctx.project.settings), false);
  assert.equal(unestimated(ctx.record).length, 1);

  const before = agent.calls.length;
  assert.equal((await runPipeline(ctx, { from: 'layout', to: 'layout' })).waiting.stage, 'layout');
  assert.equal(agent.calls.length, before, 'a run that waits for people prices nothing and runs no ground');

  const result = await runPipeline(ctx, { from: 'layout', to: 'layout', auto: true });
  assert.equal(result.ok, true, JSON.stringify(result.stopped));
  assert.deepEqual(agent.calls.slice(before).map((c) => c.stage), ['ground', 'estimate', 'layout']);
});
