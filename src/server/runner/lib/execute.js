// The part every adapter shares: option checks, timeout and abort, timing, and "never throws".
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { redact } from './redact.js';

const DEFAULT_TIMEOUT_MS = 600_000;
const MODEL = /^[A-Za-z0-9][\w.:/[\]-]{0,200}$/;
const EFFORT = /^[A-Za-z][\w-]{0,40}$/;
const TOOLS = ['none', 'read', 'write', 'web'];
const COMMAND = /^[\w./-]+(?: [\w./-]+)*$/;
const MCP_NAME = /^[a-z][a-z0-9-]{0,30}$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f\s]/;

/**
 * MCP servers connected for one web run (PL-200): [{ name, url, key }], an https URL and a key with no spaces, which
 * the adapter keeps out of its arguments and files.
 */
function mcpServers(value, tools) {
  const servers = value ?? [];
  if (!Array.isArray(servers)) throw new Error('mcp must be a list of servers');
  if (servers.length && tools !== 'web') throw new Error('mcp servers are connected only to a web run');
  const names = new Set();
  for (const server of servers) {
    let url = null;
    try { url = new URL(server?.url); } catch { /* refused below */ }
    if (!MCP_NAME.test(server?.name ?? '') || names.has(server.name)) throw new Error('each mcp server needs its own plain name');
    if (url?.protocol !== 'https:' || url.username || url.password) throw new Error(`mcp server "${server.name}" needs an https URL without sign-in details`);
    if (typeof server.key !== 'string' || !server.key || CONTROL.test(server.key)) throw new Error(`mcp server "${server.name}" needs its key`);
    names.add(server.name);
  }
  return servers.map(({ name, url, key }) => ({ name, url, key }));
}

export const emptyUsage = () => ({ input: 0, output: 0, cache_read: 0, cache_write: 0, reasoning: 0, total: 0 });

export const count = (value) => (Number.isFinite(value) && value > 0 ? Math.round(value) : 0);

export function withTotal(usage) {
  return { ...usage, total: usage.input + usage.output + usage.cache_read + usage.cache_write };
}

/** A temporary directory that is removed afterwards, whatever happens. */
export async function withTempDir(task) {
  const directory = fs.realpathSync.native(await fs.promises.mkdtemp(path.join(os.tmpdir(), 'playout-runner-')));
  try {
    return await task(directory);
  } finally {
    await fs.promises.rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }).catch(() => {});
  }
}

/** Drops variables, matching names the way the operating system does. */
export function withoutEnv(env, names) {
  const drop = new Set(names.map((name) => name.toUpperCase()));
  return Object.fromEntries(Object.entries(env).filter(([key]) => !drop.has(key.toUpperCase())));
}

function normalize(raw) {
  const opts = raw ?? {};
  if (typeof opts.prompt !== 'string' || opts.prompt === '') throw new Error('prompt must be a non-empty string');
  if (opts.system !== undefined && typeof opts.system !== 'string') throw new Error('system must be a string');
  if (!TOOLS.includes(opts.tools)) throw new Error(`tools must be one of ${TOOLS.join(', ')}`);
  if (opts.model && !MODEL.test(opts.model)) throw new Error('model has characters that are not allowed');
  if (opts.effort && !EFFORT.test(opts.effort)) throw new Error('effort has characters that are not allowed');
  const directory = (value, name) => {
    if (typeof value !== 'string' || !fs.statSync(value, { throwIfNoEntry: false })?.isDirectory()) {
      throw new Error(`${name} is not a directory: ${value}`);
    }
    return path.resolve(value);
  };
  const commands = opts.commands ?? [];
  if (!Array.isArray(commands) || commands.some((c) => typeof c !== 'string' || !COMMAND.test(c))) {
    throw new Error('commands must be plain command prefixes such as "tools/build.sh"');
  }
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error('timeoutMs must be a positive number');
  return {
    ...opts,
    system: opts.system ?? '',
    model: opts.model || undefined,
    effort: opts.effort || undefined,
    cwd: directory(opts.cwd, 'cwd'),
    addDirs: (opts.addDirs ?? []).map((value) => directory(value, 'addDirs entry')),
    // Further folders a write run may change besides cwd. Every other run leaves them alone.
    writeDirs: opts.tools === 'write' ? (opts.writeDirs ?? []).map((value) => directory(value, 'writeDirs entry')) : [],
    commands,
    mcp: mcpServers(opts.mcp, opts.tools),
    timeoutMs: Math.min(timeoutMs, 2 ** 31 - 1),
  };
}

function emitter(listener) {
  return (type, text) => {
    if (!listener || !text) return;
    try {
      listener({ type, text: type === 'text' ? String(text) : redact(text).slice(0, 500) });
    } catch {
      // progress is best effort
    }
  };
}

/**
 * @param {(opts: object, install: object, context: { signal: AbortSignal, emit: Function }) => Promise<object>} adapter
 * @param {object} raw the options of runAgent
 * @param {object|(() => object|Promise<object>)} install how to start the agent
 */
export async function execute(adapter, raw, install) {
  const started = Date.now();
  const controller = new AbortController();
  let ended = null;
  const end = (reason) => {
    ended ??= reason;
    controller.abort();
  };
  const onAbort = () => end('aborted');
  let timer;
  let outcome;
  try {
    const opts = normalize(raw);
    if (opts.signal?.aborted) onAbort();
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    timer = setTimeout(end, opts.timeoutMs, 'timeout');
    const resolved = typeof install === 'function' ? await install() : install;
    outcome = ended ? {} : await adapter(opts, resolved, { signal: controller.signal, emit: emitter(opts.onEvent) });
  } catch (error) {
    outcome = { ok: false, error: error?.message ?? String(error) };
  } finally {
    clearTimeout(timer);
    raw?.signal?.removeEventListener?.('abort', onAbort);
  }
  if (ended && !outcome.ok) {
    outcome.error = ended === 'timeout' ? `timed out after ${raw.timeoutMs ?? DEFAULT_TIMEOUT_MS} ms` : 'aborted by the caller';
    outcome.stop = ended;
  }
  const ok = outcome.ok === true;
  return {
    ok,
    text: outcome.text ?? '',
    error: ok ? null : redact(outcome.error || 'the agent failed without a message').slice(0, 4000),
    usage: outcome.usage ?? emptyUsage(),
    cost_usd: outcome.cost_usd ?? null,
    ms: Date.now() - started,
    turns: outcome.turns ?? null,
    provider: raw?.provider ?? null,
    model: outcome.model ?? raw?.model ?? null,
    effort: outcome.effort !== undefined ? outcome.effort : (raw?.effort ?? null),
    stop: outcome.stop ?? null,
    ...(outcome.note ? { note: outcome.note } : {}),
  };
}
