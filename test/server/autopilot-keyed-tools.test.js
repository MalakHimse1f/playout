// PL-200: a keyed autopilot tool that is on is connected to the agent for the run, not only named in its prompt. Tavily,
// turned on with its key in the OS credential store, becomes an MCP server of the Claude Code research run; the key
// stays in memory and the run's environment, never in a project file, a prompt, an argument or the config file.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { connectTools, runTools } from '../../src/core/autopilot.js';
import { autopilotDir, runAutopilot } from '../../src/server/autopilot.js';
import { createFeature } from '../../src/server/pipeline.js';
import { openContext } from '../../src/server/stage.js';
import { claudeAdapter } from '../../src/server/runner/adapters/claude.js';
import { execute } from '../../src/server/runner/lib/execute.js';
import { fakeInstall, tempDir } from '../runner/helpers.js';
import { makeFeature } from './helpers.js';

const KEY = 'tvly-fake-test-key-0123456789';
const TAVILY = { name: 'tavily', url: 'https://mcp.tavily.com/mcp/', key: KEY };
const tokens = JSON.parse(readFileSync(new URL('../core/fixtures/visual-directions.json', import.meta.url))).options[0].tokens;
const scout = { markdown: '## Competitors\n\nYNAB.', competitors: ['YNAB'], sources: [{ title: 'YNAB', ref: 'https://www.ynab.com' }], questions: [] };
const decided = { assumptions: [], concepts: [{ name: 'Runway', pitch: 'p', wedge: 'Paycheck runway', direction: { name: 'Paper', tokens }, screens: [{ id: 'home', title: 'Home' }] }] };
const drawing = { screens: [{ id: 'home', html: '<h1 data-el="title">Runway</h1>' }], spec: '## Home\n\n### title\nThe app name.' };

/** A web-research concept with Tavily on and the other research workers off, and the credential store it reads. */
async function tavilyRun(t, { secrets = { 'Playout Tavily': KEY }, provider } = {}) {
  const feature = await makeFeature(t, { over: { repo: null, kit: null }, script: { scout, concepts: decided, draw: drawing } });
  const file = path.join(feature.dir, '.playout', 'playout.json');
  const settings = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify({
    ...settings,
    ...(provider ? { routing: { default: { provider } } } : {}),
    autopilot: { tools: { 'search-api': true, 'web-search': false, 'app-store-reviews': false } },
  }));
  const asked = [];
  const deps = { ...feature.deps, readSecret: async (name) => { asked.push(name); return secrets[name] ?? null; } };
  const record = await createFeature(feature.dir, {
    brief: 'A personal finance app.', size: 'concept', deps,
    concept: { depth: 'shallow', market: true, primary: 'iphone/portrait', autopilot: true },
  });
  const result = await runAutopilot(openContext(feature.dir, record.id, { deps }));
  return { ...feature, id: record.id, result, asked };
}

/** Every file under a folder whose bytes hold the text. */
function filesHolding(dir, text) {
  const found = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    const full = path.join(entry.parentPath ?? entry.path, entry.name);
    if (fs.readFileSync(full).includes(text)) found.push(full);
  }
  return found;
}

test('Tavily on with its key in the keychain is connected to the Claude Code research agent for the run', async (t) => {
  const { dir, id, agent, result, asked } = await tavilyRun(t);
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(asked, ['Playout Tavily'], 'the key is read from the credential store by its name');

  const research = agent.calls.find((c) => c.stage === 'scout');
  assert.equal(research.tools, 'web');
  assert.deepEqual(research.mcp, [TAVILY], 'the research agent has Tavily as an MCP server');
  assert.match(research.prompt, /Tavily \(MCP server tavily\) is connected for this run/);
  assert.doesNotMatch(research.prompt, /TAVILY_API_KEY/, 'no longer told to look for a key where it runs');
  for (const call of agent.calls) {
    assert.ok(!call.prompt.includes(KEY) && !call.system.includes(KEY), `the key is in no prompt (${call.stage})`);
    if (call.stage !== 'scout') assert.equal(call.mcp, undefined, `only research is connected (${call.stage})`);
  }
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(autopilotDir(dir, id), 'run.json'), 'utf8')).tools, ['research-workflow', 'search-api', 'frontend-design']);
  assert.deepEqual(filesHolding(dir, KEY), [], 'the key is written to no project file');
});

test('with no key saved, or a provider Playout cannot connect, Tavily stays a note and nothing is connected', async (t) => {
  const none = await tavilyRun(t, { secrets: {} });
  assert.equal(none.result.ok, true, none.result.error);
  const research = none.agent.calls.find((c) => c.stage === 'scout');
  assert.equal(research.mcp, undefined);
  assert.match(research.prompt, /otherwise skip it and say so/);

  const tools = runTools({ web: true, choices: { tools: { 'search-api': true } } });
  assert.deepEqual(connectTools(tools, new Map()).servers, []);
  assert.deepEqual(connectTools(tools, new Map([['Playout Tavily', KEY]])).servers, [TAVILY]);
  assert.ok(!JSON.stringify(connectTools(tools, new Map([['Playout Tavily', KEY]])).tools).includes(KEY), 'the key is in no tool text');

  const codex = await tavilyRun(t, { provider: 'codex' });
  assert.deepEqual(codex.asked, [], 'no key is read for a provider that cannot be connected');
  const browsing = codex.agent.calls.find((c) => c.stage === 'scout');
  assert.deepEqual([browsing.provider, browsing.tools, browsing.mcp], ['codex', 'web', undefined]);
});

test('Claude Code gets the server in a run-only config that names the key\'s variable, never the key', async (t) => {
  const result = await execute(claudeAdapter, {
    provider: 'claude', system: 's', prompt: 'ok', cwd: tempDir(t), tools: 'web', mcp: [TAVILY],
  }, fakeInstall('fake-claude.js'));
  assert.equal(result.ok, true, result.error);
  const seen = JSON.parse(result.text);
  const { argv } = seen;
  assert.ok(argv.includes('--strict-mcp-config'));
  assert.ok(argv[argv.indexOf('--mcp-config') + 2].startsWith('--'), 'a flag ends the --mcp-config list');
  const from = argv.indexOf('--allowedTools') + 1;
  let to = from;
  while (to < argv.length && !argv[to].startsWith('--')) to++;
  assert.deepEqual(argv.slice(from, to), ['WebSearch', 'WebFetch', 'mcp__tavily'], 'its tools are allowed');
  assert.deepEqual(JSON.parse(seen.mcpConfig), {
    mcpServers: { tavily: { type: 'http', url: 'https://mcp.tavily.com/mcp/', headers: { Authorization: 'Bearer ${PLAYOUT_MCP_TAVILY_KEY}' } } },
  });
  assert.deepEqual(seen.mcpEnv, { PLAYOUT_MCP_TAVILY_KEY: KEY }, 'the key is in the run\'s environment only');
  assert.ok(!argv.some((a) => a.includes(KEY)), 'the key is in no argument');
  assert.ok(!fs.existsSync(seen.mcpFile), 'the config is removed with the run');

  const read = await execute(claudeAdapter, { provider: 'claude', prompt: 'ok', cwd: tempDir(t), tools: 'read', mcp: [TAVILY] }, fakeInstall('fake-claude.js'));
  assert.match(read.error, /only to a web run/);
  const plain = await execute(claudeAdapter, { provider: 'claude', prompt: 'ok', cwd: tempDir(t), tools: 'web', mcp: [{ ...TAVILY, url: 'http://mcp.tavily.com/mcp/' }] }, fakeInstall('fake-claude.js'));
  assert.match(plain.error, /https URL/);
});
