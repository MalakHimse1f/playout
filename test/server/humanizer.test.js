// PL-032: every agent that writes text for people is given Lane's humanizer rules, once, and told
// that quoted evidence, sources, code and the user's own words are copied, never rewritten.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { checkStage } from '../../src/core/validate.js';
import { kitFeedbackSystem } from '../../src/server/assist.js';
import { componentKitSystem, typedSystemPrompt } from '../../src/server/kit-proposal.js';
import { arrangePrompt, redrawPrompt } from '../../src/server/layout-requests.js';
import { runPipeline } from '../../src/server/pipeline.js';
import { buildPrompt, humanizer, loadCore } from '../../src/server/prompt.js';
import { makeFeature } from './helpers.js';

const EXEMPT = /never apply to what you quote or copy: evidence, sources and `ref` values, code, identifiers, commands, paths, and the user's own words/;
const times = (text, part) => text.split(part).length - 1;

test('docs/HUMANIZER.md holds the skill rules without its frontmatter, and says it is refreshed by hand', () => {
  const file = fs.readFileSync(new URL('../../docs/HUMANIZER.md', import.meta.url), 'utf8');
  assert.match(file.split('\n')[0], /~\/\.claude\/skills\/humanizer\/SKILL\.md.*refreshed by hand/);
  assert.doesNotMatch(file, /^---$|^name: humanizer$|^license:/m, 'no skill frontmatter');
  for (const heading of ['### 1. Not X but Y', '### 8. Dashes as the universal connector', '### 12. Overused AI words', '### 22. Chatbot residue', '### 26. Re-explaining what the reader knows', '## When not to act']) {
    assert.ok(file.includes(heading), heading);
  }
  const rules = humanizer();
  assert.ok(rules.startsWith('# Humanizer: remove AI writing patterns'), 'agents get the rules, not the line about where they came from');
});

test('every stage of a run is given the humanizer rules once, after steering that exempts quotes and own words', async (t) => {
  const { ctx, agent } = await makeFeature(t);
  const result = await runPipeline(ctx, { auto: true });
  assert.equal(result.ok, true);
  const rules = humanizer();
  assert.deepEqual([...new Set(agent.calls.map((c) => c.stage))], ['ground', 'research', 'facts', 'decisions', 'layout', 'plan']);
  for (const call of agent.calls) {
    assert.equal(times(call.system, rules), 1, call.stage);
    assert.match(call.system, EXEMPT, call.stage);
  }

  const core = await loadCore();
  const { project, record } = ctx;
  for (const stage of ['review', 'ask', 'deeper', 'setup']) {
    assert.equal(times((await buildPrompt(stage, { project, record, core })).system, rules), 1, stage);
  }
  const screen = record.stage.layout.screens[0].id;
  assert.equal(times(redrawPrompt(core, project, record, [{ id: 'r1', on: { ref: screen }, text: 'Move it up.' }]).system, rules), 1, 'layout comment replies');
  assert.equal(times(arrangePrompt(core, project, record, { screen }).system, rules), 1, 'arranged versions');
  const kit = await kitFeedbackSystem();
  assert.equal(times(kit, rules), 1, 'kit comment replies');
  assert.match(kit, /owner's own words exactly/);
});

test('words the agent quotes keep their dashes: a found that quotes the brief, a settled source, fixture text', () => {
  const record = JSON.parse(fs.readFileSync(new URL('../core/fixtures/habit-record.json', import.meta.url), 'utf8'));
  const project = JSON.parse(fs.readFileSync(new URL('../core/fixtures/habit-project.json', import.meta.url), 'utf8'));
  record.brief.text += '\n- Habits live 2–4 weeks.';
  const ctx = { record, project };
  const facts = structuredClone(record.stage.facts);
  facts.facts[0].found = 'The brief says “Habits live 2–4 weeks.” and "one person — on their phone".';
  assert.deepEqual(checkStage('facts', facts, ctx), []);
  facts.facts[0].found = 'Habits live 2–4 weeks.';
  assert.match(checkStage('facts', facts, ctx).map((p) => `${p.path}: ${p.msg}`).join('\n'), /found: uses an en dash/, 'unquoted, the rule stands');

  const research = structuredClone(record.stage.research);
  research.settled[0].source = 'Apple HIG – Tab bars';
  assert.deepEqual(checkStage('research', research, ctx), []);

  const layout = structuredClone(record.stage.layout);
  layout.fixture = { ...layout.fixture, sample: 'Run – 5 km' };
  layout.screens[0].states[0].screen.body.push({ t: 'text', v: 'Run – 5 km' });
  assert.deepEqual(checkStage('layout', layout, ctx).filter((p) => /dash/.test(p.msg)), [], 'fixture text copied into a wire');
  layout.fixture.sample = 'Run 5 km';
  assert.ok(checkStage('layout', layout, ctx).some((p) => /en dash/.test(p.msg)), 'text not in the fixture is checked');
});

test('per-screen wireframe calls get steering without the rules', async (t) => {
  const { ctx } = await makeFeature(t);
  await runPipeline(ctx, { auto: true });
  const { system } = await buildPrompt('decisions', { project: ctx.project, record: ctx.record, extra: { wiresFor: ctx.record.stage.decisions.decisions.find((d) => d.kind === 'screen').id, drafted: ctx.record.stage.decisions } });
  assert.ok(system.startsWith('# Steering for every Playout agent'));
  assert.equal(times(system, humanizer()), 0);
});

test('kit proposals get the rules for their summary and missing prose', async () => {
  const rules = humanizer();
  assert.equal(times(await componentKitSystem(), rules), 1, 'component kit');
  for (const kind of ['devices', 'surfaces', 'presets']) assert.equal(times(typedSystemPrompt(kind), rules), 1, kind);
});
