// PL-032: every agent that writes text for people is given Lane's humanizer rules, once, and told
// that quoted evidence, sources, code and the user's own words are copied, never rewritten.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { kitFeedbackSystem } from '../../src/server/assist.js';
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

test("the user's own words reach the agent untouched, dashes, curly quotes and stock phrases included", async (t) => {
  const { ctx } = await makeFeature(t);
  const own = 'Let’s dive in — habits live 2–4 weeks. “Not just a tracker, a coach.”';
  const record = { ...ctx.record, brief: { ...ctx.record.brief, text: own } };
  const { prompt } = await buildPrompt('ground', { project: ctx.project, record });
  assert.ok(prompt.includes(own));
});
