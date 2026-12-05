// PL-183: the autopilot toolbox. Tools turned off in Advanced are not used; tools a person adds are; App Store reviews
// apply only to a concept that ships to iOS; a GPT model for visual design gets a quiet note. A fake agent runs it all.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { autopilotProblem, customToolProblem, recommendedForVisual, runTools, shipsToIos, VISUAL_NOTE, weakAtVisual } from '../../src/core/autopilot.js';
import { autopilotDir, runAutopilot } from '../../src/server/autopilot.js';
import { createFeature } from '../../src/server/pipeline.js';
import { openContext } from '../../src/server/stage.js';
import { makeFeature } from './helpers.js';

const ids = (tools) => tools.map((t) => t.id);
const skill = { id: 'custom-jtbd', kind: 'skill', name: 'Jobs to be done', source: 'skills/jtbd' };

test('turning App Store reviews off leaves it out of the run; it applies only to iOS', () => {
  assert.ok(ids(runTools({ web: true, ios: true })).includes('app-store-reviews'));
  assert.ok(!ids(runTools({ web: true, ios: true, choices: { tools: { 'app-store-reviews': false } } })).includes('app-store-reviews'));
  assert.ok(!ids(runTools({ web: true, ios: false })).includes('app-store-reviews'), 'a concept that does not ship to iOS');
  assert.ok(ids(runTools({ web: true, ios: true, choices: { tools: { 'hacker-news': true } } })).includes('hacker-news'), 'an optional tool turned on is used');
  assert.equal(shipsToIos(['iphone']), true);
  assert.equal(shipsToIos(['ipad', 'mac']), true);
  assert.equal(shipsToIos(['mac', 'android-fold']), false);
});

test('a skill the person adds is on and used in every step until it is turned off', () => {
  const on = runTools({ web: false, choices: { custom: [skill] } }).find((t) => t.id === 'custom-jtbd');
  assert.equal(on.step, 'any');
  assert.match(on.how, /skills\/jtbd/);
  assert.ok(!ids(runTools({ web: false, choices: { custom: [skill], tools: { 'custom-jtbd': false } } })).includes('custom-jtbd'));
});

test('what a person adds is checked by shape only', () => {
  assert.equal(customToolProblem(skill), null);
  assert.equal(customToolProblem({ ...skill, kind: 'mcp', source: 'npx -y @playwright/mcp@0.0.41' }), null);
  assert.equal(customToolProblem({ ...skill, kind: 'http', source: 'https://hn.algolia.com/api/v1/search?query={query}' }), null);
  assert.equal(customToolProblem({ ...skill, kind: 'skill', source: 'https://github.com/obra/superpowers' }), null);
  assert.match(customToolProblem({ ...skill, kind: 'shell' }), /Skill, MCP server or Web source/);
  assert.match(customToolProblem({ ...skill, kind: 'http', source: 'file:///etc/passwd' }), /http or https/);
  assert.match(customToolProblem({ ...skill, kind: 'http', source: 'https://me:pw@example.com/' }), /sign-in/);
  assert.match(customToolProblem({ ...skill, kind: 'mcp', source: 'run\nrm -rf /' }), /one line/);
  assert.match(customToolProblem({ ...skill, id: 'web-search' }), /id/);
  assert.equal(autopilotProblem({ tools: { 'app-store-reviews': false, 'custom-elsewhere': true }, custom: [skill] }), null);
  assert.match(autopilotProblem({ tools: { 'app-store-reviews': 'no' } }), /true or false/);
  assert.match(autopilotProblem({ tools: { rm: true } }), /not in the toolbox/);
  assert.match(autopilotProblem({ custom: [skill, skill] }), /its own id/);
  assert.match(autopilotProblem({ run: [] }), /not an autopilot setting/);
});

test('visual design: GPT models get a quiet note, Opus and Gemini Neon are recommended', () => {
  assert.equal(weakAtVisual({ provider: 'codex', model: 'gpt-6.2-sol' }), true);
  assert.equal(weakAtVisual({ provider: 'codex' }), true, 'Codex runs a GPT model by default');
  assert.equal(weakAtVisual({ provider: 'claude', model: 'opus', effort: 'high' }), false);
  assert.equal(VISUAL_NOTE.startsWith('GPT models are weaker at visual design'), true);
  assert.equal(recommendedForVisual('claude-opus-5-5'), true);
  assert.equal(recommendedForVisual('gemini-neon'), true);
  assert.equal(recommendedForVisual('gpt-6.2-sol'), false);
});

const tokens = JSON.parse(readFileSync(new URL('../core/fixtures/visual-directions.json', import.meta.url))).options[0].tokens;
const scout = { markdown: '## Competitors\n\nYNAB.', sources: [], questions: [] };
const drawing = {
  screens: [{ id: 'home', html: '<h1 data-el="title">Runway</h1>' }],
  spec: '## Home\n\n### title\nThe app name.',
};
const decided = { assumptions: [], concepts: [{ name: 'Runway', pitch: 'p', wedge: 'Paycheck runway', direction: { name: 'Paper', tokens }, screens: [{ id: 'home', title: 'Home' }] }] };

test('the run uses exactly the tools that are on, plus the ones the person added', async (t) => {
  const feature = await makeFeature(t, { over: { repo: null, kit: null }, script: { scout, concepts: decided, draw: drawing } });
  const settingsFile = path.join(feature.dir, '.playout', 'playout.json');
  const settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
  fs.writeFileSync(settingsFile, JSON.stringify({ ...settings, autopilot: { tools: { 'research-workflow': false }, custom: [skill] } }));
  const record = await createFeature(feature.dir, {
    brief: 'A personal finance app.', size: 'concept', deps: feature.deps,
    concept: { depth: 'shallow', market: false, primary: 'iphone/portrait', autopilot: true },
  });
  const ctx = openContext(feature.dir, record.id, { deps: feature.deps });
  const result = await runAutopilot(ctx);
  assert.equal(result.ok, true, result.error);
  const run = JSON.parse(fs.readFileSync(path.join(autopilotDir(feature.dir, record.id), 'run.json'), 'utf8'));
  assert.deepEqual(run.tools, ['frontend-design', 'custom-jtbd']);
  const [research, , draw] = feature.agent.calls;
  assert.doesNotMatch(research.prompt, /research-workflow/, 'a tool turned off is not given to the agent');
  assert.match(research.prompt, /custom-jtbd/);
  assert.match(draw.prompt, /frontend-design[\s\S]*custom-jtbd/);
});

test('a masked source sent back is put back from local.json, never saved as the mask', async (t) => {
  const { splitFolders } = await import('../../src/server/migrate.js');
  const { MASKED_SOURCE } = await import('../../src/core/autopilot.js');
  const { tempDir, write } = await import('./helpers.js');
  const root = tempDir(t);
  write(root, { '.playout/local.json': JSON.stringify({ v: 1, folders: {}, autopilot: { custom: [{ ...skill, source: '/Users/someone/skills/jtbd' }] } }) });
  const masked = { ...skill, source: MASKED_SOURCE };
  const gone = { ...skill, id: 'custom-gone', source: MASKED_SOURCE };
  const split = splitFolders(root, { v: 2, name: 'x', targets: [], autopilot: { custom: [masked, gone] } });
  assert.deepEqual(split.localTools, [{ ...skill, source: '/Users/someone/skills/jtbd' }]);
  assert.equal(split.settings.autopilot.custom, undefined);
});
