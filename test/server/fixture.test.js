// The real core, device kit and component kit under the pipeline, with the habit tracker record the
// core tests use standing in for the agents.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildPrompt, loadCore } from '../../src/server/prompt.js';
import { createFeature, runPipeline } from '../../src/server/pipeline.js';
import { actor, openContext, update } from '../../src/server/stage.js';
import { fakeSheets, reply, stageOf, tempDir, useHome, write } from './helpers.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
// Far below any model's window: a prompt that passes this has started to repeat itself.
const PROMPT_LIMIT = 40_000;

test('the habit tracker goes from brief to work orders on the real modules, with small prompts', async (t) => {
  useHome(t);
  const dir = tempDir(t);
  const fixture = JSON.parse(read('test/core/fixtures/habit-record.json'));
  write(dir, {
    '.playout/PROJECT.md': read('samples/habit-tracker/.playout/PROJECT.md'),
    '.playout/AGENTS.md': read('samples/habit-tracker/.playout/AGENTS.md'),
    '.playout/playout.json': read('test/core/fixtures/habit-project.json'),
  });
  const sizes = [];
  const deps = {
    sheets: fakeSheets(),
    runAgent: async (opts) => {
      sizes.push([stageOf(opts), opts.prompt.length]);
      return reply(fixture.stage[stageOf(opts)]);
    },
  };
  const core = await loadCore();
  const { id } = await createFeature(dir, { brief: read('samples/habit-tracker/brief.md'), deps });
  const ctx = openContext(dir, id, { deps, routing: { default: { provider: 'claude' } } });
  const run = async (options) => assert.deepEqual((await runPipeline(ctx, options)).stopped, null);

  await run({ to: 'facts' });
  for (const [fact, { answer }] of Object.entries(fixture.facts)) update(ctx, (r) => core.confirmFact(r, fact, answer, actor('Sam', 'product')));
  await run({ from: 'decisions', to: 'decisions' });
  for (const [decision, { option }] of Object.entries(fixture.choices)) update(ctx, (r) => core.choose(r, decision, option, actor('Sam', 'product')));
  await run({ from: 'layout' });

  assert.deepEqual(sizes.map(([stage]) => stage), ['ground', 'research', 'facts', 'decisions', 'layout', 'plan']);
  const orders = ctx.record.stage.plan.orders.map((o) => o.id);
  for (const [stage, extra] of [['build', { orders }], ['review', { checks: [], parts: {}, shots: {} }]]) {
    const built = await buildPrompt(stage, { project: ctx.project, record: ctx.record, extra });
    sizes.push([stage, built.prompt.length]);
  }
  for (const [stage, length] of sizes) assert.ok(length < PROMPT_LIMIT, `${stage} prompt is ${length} characters`);
});
