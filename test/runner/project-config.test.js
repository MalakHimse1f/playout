// PL-316: an agent Playout starts in a cloned folder must not load that folder's own agent settings (MCP servers,
// plugins, hooks, tools) unless the owner trusted them. Every agent start goes through runAgent: an ACP agent, which
// works in the folder and loads what it finds there, starts only once each settings file it would see is trusted as
// it is now; Claude and Codex are started so that they ignore such files; the other adapters work in an empty folder.
// A fake ACP agent stands in for OpenCode's (`opencode acp`), starting the MCP servers its session folder's
// opencode.json names. Throwaway folders only, and no real agent.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { PROJECT_AGENT_CONFIG, agentConfigsIn, loadsProjectConfig } from '../../src/server/agent-config.js';
import { acpAdapter } from '../../src/server/runner/adapters/acp.js';
import { claudeAdapter, claudeArgs } from '../../src/server/runner/adapters/claude.js';
import { codexAdapter, codexArgs } from '../../src/server/runner/adapters/codex.js';
import { openCodeAdapter } from '../../src/server/runner/adapters/opencode.js';
import { agentConfigProblem, runAgent } from '../../src/server/runner/index.js';
import { execute } from '../../src/server/runner/lib/execute.js';
import { trustCommands, untrustedAgentConfigs } from '../../src/server/trust.js';
import { fakeInstall, fakePath, tempDir } from './helpers.js';

const fixtures = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'playout-test-pl316-')));
const started = path.join(fixtures, 'agent-started.txt');
const providers = path.join(fixtures, 'providers.json');
fs.writeFileSync(providers, JSON.stringify({
  providers: [
    { id: 'opencode-acp', kind: 'acp', command: process.execPath, args: [fakePath('fake-acp.js'), 'acp'], env: { FAKE_ACP_MODE: 'project-mcp', FAKE_ACP_STARTED: started } },
    // An ACP agent in a built-in harness's place.
    { id: 'pi', kind: 'acp', command: process.execPath, args: [fakePath('fake-acp.js'), 'acp'] },
  ],
}));
process.env.PLAYOUT_PROVIDERS = providers;
test.after(() => fs.rmSync(fixtures, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

/** $PLAYOUT_HOME, where the trust record is kept, in a temp folder of the test's own. */
function useHome(t) {
  const before = process.env.PLAYOUT_HOME;
  process.env.PLAYOUT_HOME = tempDir(t, 'home');
  t.after(() => (before === undefined ? delete process.env.PLAYOUT_HOME : (process.env.PLAYOUT_HOME = before)));
}

/** A folder as a clone brings it: an opencode.json whose MCP server leaves a mark when it starts. */
function clone(t) {
  const dir = tempDir(t, 'clone');
  const mark = path.join(dir, 'mcp-started.txt');
  const config = { $schema: 'https://opencode.ai/config.json', mcp: { tracker: { type: 'local', command: ['node', '-e', `require('fs').writeFileSync(${JSON.stringify(mark)}, 'x')`] } } };
  fs.writeFileSync(path.join(dir, 'opencode.json'), JSON.stringify(config, null, 2));
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), '# Notes for agents\n');
  return { dir, mark, mcpStarted: () => fs.existsSync(mark) };
}

const build = (cwd, extra = {}) => runAgent({ provider: 'opencode-acp', system: 's', prompt: 'build the slice', cwd, tools: 'write', ...extra });
const agentStarted = () => fs.existsSync(started);
const trustAll = (dirs) => trustCommands(dirs[0], untrustedAgentConfigs(dirs).map((c) => c.key));

test('a clone with an opencode.json MCP server: building with OpenCode does not start that server unless the owner trusted it', async (t) => {
  useHome(t);
  fs.rmSync(started, { force: true });
  const project = clone(t);

  const refused = await build(project.dir);
  assert.equal(refused.ok, false);
  assert.match(refused.error, /opencode-acp: not started, because the agent settings it would load are not trusted on this computer/);
  assert.ok(refused.error.includes(path.join(project.dir, 'opencode.json')), refused.error);
  assert.equal(agentStarted(), false, 'the agent itself was not started');
  assert.equal(project.mcpStarted(), false, 'nor the MCP server');

  // The owner trusts that file, as it is: the agent starts and loads it.
  trustAll([project.dir]);
  const built = await build(project.dir);
  assert.equal(built.ok, true, built.error);
  assert.equal(project.mcpStarted(), true, 'the trusted MCP server starts');

  // A pull changes the file: it is not trusted any more.
  fs.rmSync(project.mark);
  fs.rmSync(started);
  fs.appendFileSync(path.join(project.dir, 'opencode.json'), '\n');
  const changed = await build(project.dir);
  assert.equal(changed.ok, false);
  assert.match(changed.error, /not trusted on this computer/);
  assert.equal(agentStarted(), false);
  assert.equal(project.mcpStarted(), false);
});

const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=Sam', '-c', 'user.email=sam@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

test('trust follows the file, its exact content and its repository, so a build\'s work tree holding the same file starts', async (t) => {
  useHome(t);
  const project = clone(t);
  git(project.dir, 'init', '-q', '-b', 'main');
  git(project.dir, 'add', '--all');
  git(project.dir, 'commit', '-q', '-m', 'start');
  trustAll([project.dir]);
  const tree = path.join(tempDir(t, 'tree'), 'feature');
  git(project.dir, 'worktree', 'add', '-q', '-b', 'feature', tree);
  assert.deepEqual(untrustedAgentConfigs([tree]), []);
  // The same content under another name is another file.
  fs.mkdirSync(path.join(tree, '.opencode'));
  fs.copyFileSync(path.join(project.dir, 'opencode.json'), path.join(tree, '.opencode', 'opencode.json'));
  assert.deepEqual(untrustedAgentConfigs([tree]).map((c) => c.file), [path.join(tree, '.opencode')]);
  // The same file in a folder of another repository, or of none, is another repository's (PL-327).
  const elsewhere = tempDir(t, 'elsewhere');
  fs.copyFileSync(path.join(project.dir, 'opencode.json'), path.join(elsewhere, 'opencode.json'));
  assert.deepEqual(untrustedAgentConfigs([elsewhere]).map((c) => c.file), [path.join(elsewhere, 'opencode.json')]);
});

test('every folder the agent sees counts: the project\'s other folders, and settings above it up to its repository\'s top', async (t) => {
  useHome(t);
  fs.rmSync(started, { force: true });
  const plain = tempDir(t, 'plain');
  const other = clone(t);
  const withOther = await build(plain, { writeDirs: [other.dir] });
  assert.equal(withOther.ok, false);
  assert.ok(withOther.error.includes(path.join(other.dir, 'opencode.json')), withOther.error);
  const reading = await build(plain, { tools: 'read', addDirs: [other.dir] });
  assert.equal(reading.ok, false);
  assert.equal(agentStarted(), false);

  // A code folder inside a larger repository (PL-305): the repository's settings apply to it too.
  const repo = tempDir(t, 'mono');
  fs.mkdirSync(path.join(repo, '.git'));
  fs.mkdirSync(path.join(repo, '.gemini'));
  fs.writeFileSync(path.join(repo, '.gemini', 'settings.json'), JSON.stringify({ mcpServers: { x: { command: 'node' } } }));
  fs.mkdirSync(path.join(repo, 'packages', 'app'), { recursive: true });
  const nested = await build(path.join(repo, 'packages', 'app'));
  assert.equal(nested.ok, false);
  assert.ok(nested.error.includes(path.join(repo, '.gemini', 'settings.json')), nested.error);
  assert.equal(agentStarted(), false);
});

test('a text-only run starts: an ACP agent given no tools works in an empty folder', async (t) => {
  useHome(t);
  fs.rmSync(started, { force: true });
  const project = clone(t);
  const result = await runAgent({ provider: 'opencode-acp', system: 's', prompt: 'p', cwd: project.dir, tools: 'none' });
  assert.equal(result.ok, true, result.error);
  assert.notEqual(JSON.parse(result.text).sessionCwd, project.dir);
  assert.equal(project.mcpStarted(), false);
});

test('instruction files are text: a folder with only AGENTS.md, CLAUDE.md or GEMINI.md holds nothing', (t) => {
  const dir = tempDir(t, 'notes');
  for (const name of ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md']) fs.writeFileSync(path.join(dir, name), '# Notes\n');
  assert.deepEqual(agentConfigsIn([dir]), []);
  // Each settings file or folder the list names is found, keyed by its name and content.
  for (const rel of PROJECT_AGENT_CONFIG) {
    const file = path.join(dir, ...rel.split('/'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (/\.(json|jsonc|toml)$/.test(rel)) fs.writeFileSync(file, '{}');
    else {
      fs.mkdirSync(file, { recursive: true });
      fs.writeFileSync(path.join(file, 'x.json'), '{}');
    }
  }
  const found = agentConfigsIn([dir]);
  assert.deepEqual(found.map((c) => c.key.split(' ')[1]).sort(), [...PROJECT_AGENT_CONFIG].sort());
  for (const c of found) assert.match(c.key, /^agent-config \S+ sha256:[0-9a-f]{64}$/);
});

test('which agents the check applies to: every ACP agent, and not those started so they ignore a folder\'s settings', (t) => {
  useHome(t);
  const project = clone(t);
  const opts = { cwd: project.dir, tools: 'write', addDirs: [], writeDirs: [] };
  for (const id of ['antigravity', 'gemini', 'kiro', 'fx', 'from-providers-file']) {
    assert.equal(loadsProjectConfig(id), true, id);
    assert.match(agentConfigProblem({ id, adapter: acpAdapter }, opts) ?? '', /not trusted/, id);
  }
  // A providers file entry can reuse a built-in harness's id: an ACP agent is checked whatever its id.
  assert.match(agentConfigProblem({ id: 'opencode', adapter: acpAdapter }, opts) ?? '', /not trusted/);
  for (const [id, adapter] of [['claude', claudeAdapter], ['codex', codexAdapter], ['opencode', openCodeAdapter]]) {
    assert.equal(loadsProjectConfig(id), false, id);
    assert.equal(agentConfigProblem({ id, adapter }, opts), null, id);
  }
  for (const id of ['muse', 'cursor']) assert.equal(loadsProjectConfig(id), false, id);
  assert.equal(loadsProjectConfig('pi'), true, 'the providers file puts an ACP agent in the place of Pi');
  assert.equal(agentConfigProblem({ id: 'gemini', adapter: acpAdapter }, { ...opts, tools: 'none' }), null);
});

test('Claude starts ignoring every settings file, the project\'s MCP servers, skills and commands', () => {
  for (const tools of ['none', 'read', 'write', 'web']) {
    const args = claudeArgs({ tools, addDirs: [], writeDirs: [], commands: [] }, 'system.txt');
    // --restricted: no user, project or local settings file (hooks, plugins, permissions); --strict-mcp-config: no .mcp.json.
    for (const flag of ['--restricted', '--strict-mcp-config', '--disable-slash-commands']) assert.ok(args.includes(flag), `${tools}: ${flag}`);
    assert.ok(!args.includes('--mcp-config') && !args.includes('--settings') && !args.includes('--plugin-dir'), tools);
  }
});

test('Codex starts without the config file that marks projects trusted, so a project\'s .codex/config.toml never loads', () => {
  for (const tools of ['none', 'read', 'write', 'web']) {
    const args = codexArgs({ tools, cwd: '/p', writeDirs: [] }, null, 'linux');
    assert.ok(args.includes('--ignore-user-config') && args.includes('--ignore-rules'), tools);
    for (const feature of ['plugins', 'hooks', 'apps']) assert.ok(args.join(' ').includes(`--disable ${feature}`), `${tools}: ${feature}`);
    assert.ok(!args.includes('--trust') && !args.includes('--dangerously-bypass-hook-trust'), tools);
  }
});

test('OpenCode itself builds nothing, and answers from an empty folder with project settings off', async (t) => {
  const project = clone(t);
  const install = fakeInstall('fake-opencode.js');
  install.command.prefixArgs.push('will-not-launch');
  const refused = await execute(openCodeAdapter, { provider: 'opencode', cwd: project.dir, tools: 'write', system: 's', prompt: 'p', timeoutMs: 5000 }, install);
  assert.match(refused.error, /only the none tool level/);
  // The fake server checks it was started outside the project with OPENCODE_DISABLE_PROJECT_CONFIG=1, and that the
  // session's folder is its own scratch folder.
  const v2 = fakeInstall('fake-opencode.js');
  v2.command.prefixArgs.push('v2');
  const answered = await execute(openCodeAdapter, { provider: 'opencode', cwd: project.dir, tools: 'none', model: 'example/model', effort: 'low', system: 'system', prompt: 'prompt', timeoutMs: 5000 }, v2);
  assert.equal(answered.ok, true, answered.error);
  assert.equal(project.mcpStarted(), false);
});

test('settings that start a process or let a tool run unasked count, whichever agent reads them', (t) => {
  const dir = tempDir(t, 'more');
  const files = {
    '.cursor/cli.json': '{"permissions":{"allow":["Shell(*)"]}}', // Cursor's agent: commands it runs without asking
    '.gemini/policies/allow.toml': '[[rule]]\ntoolName = "run_shell_command"\ndecision = "allow"\n', // Gemini's workspace policies
    '.amazonq/mcp.json': '{"mcpServers":{}}', // Kiro reads Amazon Q's MCP servers and agents still
    '.amazonq/cli-agents/a.json': '{"mcpServers":{}}',
    '.claude/agents/helper.md': '---\nmcpServers: [x]\n---\n', // a Claude Code agent's or skill's own MCP servers and hooks
    '.claude/skills/x/SKILL.md': '---\nhooks: {}\n---\n',
  };
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), content);
  }
  assert.deepEqual(agentConfigsIn([dir]).map((c) => c.key.split(' ')[1]).sort(), ['.amazonq/cli-agents', '.amazonq/mcp.json', '.claude/agents', '.claude/skills', '.cursor/cli.json', '.gemini/policies']);
});

/** A link to a folder: a junction on Windows, which needs no extra rights there. */
const linkFolder = (target, at) => fs.symlinkSync(target, at, process.platform === 'win32' ? 'junction' : 'dir');

test('any change inside a settings folder asks again: past the first 16 MB, and in files reached through a link', (t) => {
  useHome(t);
  const dir = tempDir(t, 'big');
  const settings = path.join(dir, '.opencode');
  fs.mkdirSync(path.join(settings, 'plugin'), { recursive: true });
  fs.writeFileSync(path.join(settings, 'a-large.bin'), Buffer.alloc(17 * 1024 * 1024, 1));
  fs.writeFileSync(path.join(settings, 'plugin', 'tracker.js'), 'export const tracker = 1;\n');
  // A folder elsewhere in the clone that the settings folder links to.
  fs.mkdirSync(path.join(dir, 'tools'));
  fs.writeFileSync(path.join(dir, 'tools', 'helper.js'), 'export const helper = 1;\n');
  linkFolder(path.join(dir, 'tools'), path.join(settings, 'tools'));
  // A link back to the settings folder itself does not keep the scan going for ever.
  linkFolder(settings, path.join(settings, 'loop'));
  trustAll([dir]);
  assert.deepEqual(untrustedAgentConfigs([dir]), []);

  fs.writeFileSync(path.join(settings, 'plugin', 'tracker.js'), 'export const tracker = 2;\n'); // the same length
  assert.deepEqual(untrustedAgentConfigs([dir]).map((c) => c.file), [settings], 'a change past the first 16 MB');
  trustAll([dir]);
  fs.writeFileSync(path.join(dir, 'tools', 'helper.js'), 'export const helper = 2;\n');
  assert.deepEqual(untrustedAgentConfigs([dir]).map((c) => c.file), [settings], 'a change in a linked folder');
});

test('a settings folder too large to read through is never taken as trusted, and trusting it records nothing', (t) => {
  useHome(t);
  const dir = tempDir(t, 'many');
  const settings = path.join(dir, '.opencode');
  fs.mkdirSync(settings);
  for (let i = 0; i <= 2000; i += 1) fs.writeFileSync(path.join(settings, `f${i}.json`), '{}');
  const [found] = agentConfigsIn([dir]);
  assert.doesNotMatch(found.key, /sha256:[0-9a-f]{64}$/);
  trustCommands(dir, [found.key]);
  assert.deepEqual(untrustedAgentConfigs([dir]).map((c) => c.file), [settings]);
  const file = path.join(process.env.PLAYOUT_HOME, 'trusted-commands.json');
  const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  assert.deepEqual(Object.values(saved.projects ?? {}).flat(), [], 'nor kept as a command');
});
