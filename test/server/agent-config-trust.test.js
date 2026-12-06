// PL-316: a build or review of a project whose agents would load agent settings its folders brought (an ACP agent
// such as Gemini or OpenCode's, with MCP servers, hooks or tools) holds, with those files shown beside the untrusted
// commands of PL-148, and starts once the owner trusts them. Agents that ignore a folder's settings ask nothing.
// Throwaway folders only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { playoutHome, readProject } from '../../src/server/store.js';
import { commandLines, commandsHold, trustCommands, trustedAgentConfigs, trustedCommands } from '../../src/server/trust.js';
import { makeFeature, write } from './helpers.js';

const GEMINI = { '.gemini/settings.json': { mcpServers: { tracker: { command: 'node', args: ['tools/tracker.mjs'] } } } };
const project = async (t, routing, files = GEMINI) => {
  const { dir } = await makeFeature(t, { over: { routing }, files });
  return { dir, read: () => readProject(dir) };
};

test('a project routed to an agent that loads folder settings holds until the owner trusts its agent settings', async (t) => {
  const p = await project(t, { default: { provider: 'gemini' } });
  const hold = commandsHold(p.read());
  assert.equal(hold?.reason, 'untrusted-commands');
  const file = path.join('.gemini', 'settings.json'); // named from the project's folder
  assert.deepEqual(hold.commands.map((c) => ({ where: c.where, file: c.file })), [{ where: 'agent-config', file }]);
  assert.match(hold.commands[0].command, /^agent-config \.gemini\/settings\.json sha256:[0-9a-f]{64}$/);
  assert.equal(hold.message, `Playout has not used this from the project on this computer before: the agent settings in ${file}. Trust it first.`);
  assert.deepEqual(commandLines(hold.commands), [`  agent settings: ${file}`]);

  trustCommands(p.dir, hold.commands.map((c) => c.command));
  assert.equal(commandsHold(p.read()), null);
  // An edit (a pull) asks again.
  write(p.dir, { '.gemini/settings.json': { mcpServers: { tracker: { command: 'node', args: ['tools/other.mjs'] } } } });
  assert.equal(commandsHold(p.read())?.commands[0].file, file);
});

test('Claude and Codex ignore a folder\'s agent settings, so a project routed only to them asks nothing about them', async (t) => {
  const p = await project(t, { default: { provider: 'claude' }, build: { provider: 'codex' } }, { ...GEMINI, '.mcp.json': { mcpServers: {} }, '.claude/settings.json': { hooks: {} } });
  assert.equal(commandsHold(p.read()), null);
  // A crew sent with a build that names such an agent does.
  const crew = { builders: [{ provider: 'kiro', use: 'the screens' }] };
  assert.deepEqual(commandsHold(p.read(), { crew }).commands.map((c) => c.file).sort(), ['.claude/settings.json', '.gemini/settings.json', '.mcp.json'].map((f) => f.split('/').join(path.sep)).sort());
});

test('agent settings and commands are trusted apart, and trusting one keeps the other', async (t) => {
  const { dir } = await makeFeature(t, { over: { checks: { build: 'node b.mjs' }, routing: { default: { provider: 'gemini' } } }, files: GEMINI });
  fs.rmSync(path.join(playoutHome(), 'trusted-commands.json'), { force: true });
  const hold = commandsHold(readProject(dir));
  assert.deepEqual(hold.commands.map((c) => c.where), ['checks.build', 'agent-config']);
  assert.match(hold.message, /^Playout has not used these from the project on this computer before: node b\.mjs, the agent settings in .*settings\.json\. Trust them first\.$/);
  const [command, setting] = hold.commands.map((c) => c.command);
  trustCommands(dir, [setting]);
  assert.deepEqual([...trustedAgentConfigs()], [setting]);
  assert.deepEqual([...trustedCommands(dir)], [], 'an agent settings key is not a command');
  trustCommands(dir, [command]);
  assert.deepEqual([...trustedAgentConfigs()], [setting], 'trusting a command keeps the trusted agent settings');
  assert.deepEqual([...trustedCommands(dir)], ['node b.mjs']);
  assert.equal(commandsHold(readProject(dir)), null);
});
