// One way to run a coding agent on the user's own subscription: Claude Code, Codex, or any ACP agent.
import os from 'node:os';

import { acpAdapter } from './adapters/acp.js';
import { claudeAdapter } from './adapters/claude.js';
import { codexAdapter } from './adapters/codex.js';
import { cursorAdapter, cursorInstall } from './adapters/cursor.js';
import { museAdapter } from './adapters/muse.js';
import { openCodeAdapter } from './adapters/opencode.js';
import { piAdapter } from './adapters/pi.js';
import { loadConfiguredProviders } from './config.js';
import { execute } from './lib/execute.js';
import { resolveCommand, runProcess } from './lib/proc.js';
import { antigravityInstall, geminiInstall } from './presets.js';
import { loadsProjectConfig } from '../agent-config.js';
import { untrustedAgentConfigs } from '../trust.js';
import { harnessCatalog, harnessCompatibility } from './t3/catalog.js';
import { T3_DRIVERS } from './t3/drivers.js';

const VERSION_TIMEOUT_MS = 10_000;

// What each CLI accepts; nothing here is fetched.
const CATALOG = {
  claude: {
    models: ['haiku', 'sonnet', 'opus', 'fable', 'claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5', 'claude-fable-5-2'],
    efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
  },
  codex: {
    models: ['gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.1-terra', 'gpt-6.1-sol', 'gpt-6-astra', 'gpt-6-luna'],
    efforts: ['low', 'medium', 'high', 'xhigh'],
  },
  antigravity: {
    models: ['gemini-4-neon', 'gemini-4-carbon', 'gemini-4-hydrogen', 'claude-opus-5-5', 'claude-sonnet-5-5'],
    efforts: ['low', 'medium', 'high', 'xhigh'],
  },
  gemini: { models: [], efforts: [] },
};

async function output(command, args, env) {
  let text = '';
  await runProcess({
    command,
    args,
    env,
    cwd: os.tmpdir(),
    signal: AbortSignal.timeout(VERSION_TIMEOUT_MS),
    onLine: (line) => {
      if (text.length < 20_000) text += `${line}\n`;
    },
  });
  return text;
}

const versionIn = (text) => /\d+\.\d+\.\d+[\w.-]*/.exec(text)?.[0] ?? null;

function cliEntry(id, adapter, name) {
  const command = resolveCommand(name);
  return {
    id,
    kind: id,
    adapter,
    ...CATALOG[id],
    path: command?.path ?? null,
    note: command ? 'sign-in is checked on first run' : `\`${name}\` is not on PATH`,
    install: command && { command },
    version: command ? async () => versionIn(await output(command, ['--version'])) : null,
  };
}

function buildRegistry() {
  const list = [cliEntry('claude', claudeAdapter, 'claude'), cliEntry('codex', codexAdapter, 'codex')];

  const antigravity = antigravityInstall();
  list.push({
    id: 'antigravity',
    kind: 'acp',
    adapter: acpAdapter,
    ...CATALOG.antigravity,
    path: antigravity.path,
    note: antigravity.note,
    install: antigravity.command && antigravity,
    version: async () => antigravity.version ?? (antigravity.command ? versionIn(await output(antigravity.command, ['--version'], antigravity.baseEnv)) : null),
  });

  const gemini = resolveCommand('gemini');
  if (gemini) {
    let help;
    const install = async () => geminiInstall(gemini, await (help ??= output(gemini, ['--help'])));
    list.push({
      id: 'gemini',
      kind: 'acp',
      adapter: acpAdapter,
      ...CATALOG.gemini,
      path: gemini.path,
      note: geminiInstall(gemini).note,
      install,
      version: async () => versionIn(await output(gemini, ['--version'])),
    });
  }

  // The other harnesses T3 Code ships, with their native transports.
  for (const driver of T3_DRIVERS) {
    if (!driver.playout || list.some((e) => e.id === driver.playout)) continue;
    if (driver.playout === 'cursor') {
      const sdk = cursorInstall();
      list.push({
        id: driver.playout,
        kind: driver.protocol,
        adapter: cursorAdapter,
        models: [],
        efforts: [],
        path: sdk.path,
        runs: true,
        note: sdk.note,
        install: sdk.command && sdk,
        version: sdk.version ? async () => sdk.version : null,
      });
      continue;
    }
    const command = driver.binary ? resolveCommand(driver.binary) : null;
    const adapter = driver.protocol === 'acp' ? acpAdapter : { opencode: openCodeAdapter, pi: piAdapter, muse: museAdapter }[driver.playout];
    const runs = Boolean(adapter);
    list.push({
      id: driver.playout,
      kind: driver.protocol,
      adapter,
      models: [],
      efforts: [],
      path: command?.path ?? null,
      runs,
      note: !runs ? driver.missing : command ? 'sign-in is checked on first run' : `\`${driver.binary}\` is not on PATH`,
      install: runs && command && { command, args: driver.acpArgs ?? ['acp'], env: {}, modelOption: 'model', effortOption: 'thought_level' },
      version: command ? async () => versionIn(await output(command, ['--version'])) : null,
    });
  }

  const configured = loadConfiguredProviders();
  for (const provider of configured.providers) {
    const command = resolveCommand(provider.command, { ...process.env, ...provider.env });
    list.push({
      id: provider.id,
      kind: 'acp',
      adapter: acpAdapter,
      models: provider.models,
      efforts: provider.efforts,
      path: command?.path ?? null,
      note: command ? 'from the providers file' : `command \`${provider.command}\` was not found`,
      install: command && { ...provider, command },
      version: null,
    });
  }
  if (configured.warnings.length) {
    for (const entry of list) entry.note = [entry.note, ...configured.warnings].join('; ');
  }
  return new Map(list.map((entry) => [entry.id, entry]));
}

let registry;
const providers = () => (registry ??= buildRegistry());
let detected;

/** One harness as the picker shows it: T3 Code's catalog and rating over what the adapter accepts. */
async function snapshot(entry) {
  const version = (await entry.version?.().catch(() => null)) ?? null;
  const catalog = harnessCatalog(entry.id, entry);
  const compatibility = entry.install ? harnessCompatibility(entry.id, version) : null;
  return {
    id: entry.id,
    kind: entry.kind,
    name: catalog.name,
    driver: catalog.driver,
    available: Boolean(entry.install) && entry.runs !== false,
    runs: entry.runs !== false,
    version,
    path: entry.path,
    models: catalog.models,
    efforts: catalog.efforts,
    modelInfo: catalog.modelInfo,
    defaultModel: catalog.defaultModel,
    quickModel: catalog.quickModel,
    ...(compatibility ? { compatibility } : {}),
    note: entry.note,
  };
}

/**
 * @returns {Promise<Array<{ id: string, kind: 'claude'|'codex'|'acp', available: boolean, version: string|null,
 *   path: string|null, models: string[], efforts: string[], note: string }>>}
 */
export async function detectProviders() {
  detected ??= Promise.all(
    [...providers().values()].map(async (entry) => ({
      ...(await snapshot(entry)),
    })),
  );
  return structuredClone(await detected);
}

/**
 * Why this agent may not start on these options, or null (PL-316). An ACP agent works in the project's own folders
 * and loads the agent settings it finds there (MCP servers, hooks, tools): it starts only once the owner trusted every
 * such file it would see, as it is now. Claude and Codex are started so they ignore them, and the other adapters, and
 * any agent given no tools, work in an empty folder. `opts` are runAgent's, checked (absolute folders).
 */
export function agentConfigProblem(entry, opts) {
  if (opts.tools === 'none' || !(entry.adapter === acpAdapter || loadsProjectConfig(entry.id))) return null;
  const found = untrustedAgentConfigs([opts.cwd, ...(opts.addDirs ?? []), ...(opts.writeDirs ?? [])]);
  if (!found.length) return null;
  const files = found.map((c) => c.file).join(', ');
  return `${entry.id}: not started, because the agent settings it would load are not trusted on this computer: ${files}. `
    + 'They can start MCP servers, hooks or tools. Start the build again in Playout to see and trust them, or run `playout trust <project folder>`.';
}

/** The adapter, behind the PL-316 check: every agent start goes through here. */
const guarded = (entry) => (opts, install, context) => {
  const problem = agentConfigProblem(entry, opts);
  return problem ? { ok: false, error: problem } : entry.adapter(opts, install, context);
};

/**
 * Runs one agent on one prompt. Never throws: failures come back with `ok: false` and `error`.
 * @param {{ provider: string, model?: string, effort?: string, system: string, prompt: string, cwd: string,
 *   tools: 'none'|'read'|'write'|'web', addDirs?: string[], writeDirs?: string[], commands?: string[],
 *   mcp?: Array<{ name: string, url: string, key: string }>, timeoutMs?: number, signal?: AbortSignal,
 *   onEvent?: (e: { type: 'text'|'tool'|'status', text: string }) => void }} opts
 * @returns {Promise<{ ok: boolean, text: string, error: string|null,
 *   usage: { input: number, output: number, cache_read: number, cache_write: number, reasoning: number, total: number },
 *   cost_usd: number|null, ms: number, turns: number|null, provider: string, model: string|null,
 *   effort: string|null, stop: string|null, note?: string }>}
 */
export async function runAgent(opts) {
  let entry;
  let problem = null;
  try {
    entry = providers().get(opts?.provider);
    if (!entry) problem = `unknown provider "${opts?.provider}"; known: ${[...providers().keys()].join(', ')}`;
    else if (!entry.install) problem = `provider "${entry.id}" is not available: ${entry.note}`;
    // The other adapters would read 'web' as leave to read files.
    else if (opts.tools === 'web' && !['claude', 'codex'].includes(entry.kind)) problem = `provider "${entry.id}" has no web tool level`;
    // Only Claude Code is given MCP servers for one run (PL-200); another agent would be told of tools it does not have.
    else if (opts.mcp?.length && entry.kind !== 'claude') problem = `provider "${entry.id}" cannot connect MCP servers for a run`;
  } catch (error) {
    problem = `providers could not be read: ${error.message}`;
  }
  if (problem) return execute(async () => ({ ok: false, error: problem }), opts, {});
  return execute(guarded(entry), opts, entry.install);
}
