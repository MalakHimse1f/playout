// A small Agent Client Protocol client: JSON-RPC 2.0, one message per line, over the agent's stdio.
// One process, one session, one prompt.
import fs from 'node:fs';

import { count, emptyUsage, withoutEnv, withTempDir, withTotal } from '../lib/execute.js';
import { resolveAgentPath, isInside } from '../lib/paths.js';
import { killTree, readLines, spawnCommand, tail, whenDone } from '../lib/proc.js';
import { redact } from '../lib/redact.js';
import { permissionAllowed } from './acp-policy.js';

const MAX_TEXT_CHARS = 4 * 1024 * 1024;
const MAX_READ_BYTES = 10 * 1024 * 1024;
const EXIT_GRACE_MS = 5000;
const AUTH_REQUIRED = -32000;
const SIGN_IN_LINK = /authenticate the ACP server|__PLAYOUT_AUTH_URL__/;
const RULES = {
  none: 'Do not use tools, read or write files, run commands, or ask questions. Reply with text only.',
  read: 'Only read files. Do not edit files or run commands: such requests are refused and can end your turn.',
  write: 'Edit files and run commands only inside the current directory: other requests are refused and can end your turn.',
};
const VERSION = '0.1.0';

class SignInRequired extends Error {
  constructor() {
    super('sign-in required');
  }
}

class RpcError extends Error {
  constructor(method, error) {
    super(`${method} failed (${error?.code}): ${error?.message ?? 'unknown error'}${error?.data?.details ? ` ${error.data.details}` : ''}`);
    this.code = error?.code;
    this.needsAuth = error?.code === AUTH_REQUIRED || /no browser is available/i.test(error?.message ?? '');
  }
}

/**
 * Token counts in whatever form the agent reports them, or null.
 * Agents differ in whether cached and thought tokens are inside the input and output counts;
 * totalTokens says which, so that nothing is counted twice or dropped.
 */
export function usageFromPrompt(result) {
  const usage = result?.usage ?? result?._meta?.usage;
  if (usage) {
    let input = count(usage.inputTokens);
    let output = count(usage.outputTokens);
    const cacheRead = count(usage.cachedReadTokens);
    const cacheWrite = count(usage.cachedWriteTokens);
    const reasoning = count(usage.thoughtTokens);
    const cached = cacheRead + cacheWrite;
    const total = count(usage.totalTokens);
    if (total) {
      const extra = total - input - output;
      if (extra === cached + reasoning) output += reasoning;
      else if (extra === reasoning && reasoning) {
        output += reasoning;
        input = count(input - cached);
      } else if (extra === 0) input = count(input - cached);
    }
    return withTotal({ input, output, cache_read: cacheRead, cache_write: cacheWrite, reasoning });
  }
  const quota = result?._meta?.quota?.token_count;
  if (!quota) return null;
  return withTotal({ ...emptyUsage(), input: count(quota.input_tokens), output: count(quota.output_tokens) });
}

const optionValues = (option) => (option?.options ?? []).flatMap((entry) => entry.options ?? [entry]).map((entry) => entry.value);

const findOption = (options, id, category) =>
  options.find((option) => option.id === id) ?? options.find((option) => option.category === category);

/** Starts the agent and speaks JSON-RPC with it. `broken` rejects when the conversation cannot continue. */
function connect(install, cwd, handlers) {
  const env = { ...(install.baseEnv ?? process.env), ...install.env };
  const child = spawnCommand(install.command, install.args ?? [], { cwd, env });
  let fail;
  const broken = new Promise((resolve, reject) => (fail = reject));
  broken.catch(() => {});
  const pending = new Map();
  let nextId = 1;
  const send = (message) => {
    if (child.stdin.writable) child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  };

  const receive = (line) => {
    if (SIGN_IN_LINK.test(line)) return fail(new SignInRequired());
    if (!line.startsWith('{')) return; // stray logging
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return fail(new Error('malformed protocol message from the agent'));
    }
    if (message.method === undefined) {
      const waiting = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) waiting?.reject(new RpcError(waiting.method, message.error));
      else waiting?.resolve(message.result ?? {});
    } else if (message.id === undefined) {
      handlers.notification(message.method, message.params ?? {});
    } else {
      try {
        const result = handlers.request(message.method, message.params ?? {});
        send({ id: message.id, result });
      } catch (error) {
        send({ id: message.id, error: { code: error.code ?? -32603, message: error.message } });
      }
    }
  };

  const stderr = tail(child.stderr);
  child.stderr.on('data', (chunk) => {
    if (SIGN_IN_LINK.test(chunk)) fail(new SignInRequired());
  });
  readLines(child.stdout, receive, () => fail(new Error('a protocol line was too large')), install.maxLineBytes);
  child.on('error', (error) => fail(new Error(`could not start: ${error.message}`)));
  child.stdin.on('error', () => {});
  const exited = new Promise((resolve) => {
    whenDone(child, (code) => {
      fail(new Error(`exited with code ${code} before finishing.\n${stderr().trim()}`));
      resolve();
    });
  });

  return {
    child,
    broken,
    fail,
    notify: (method, params) => send({ method, params }),
    request(method, params) {
      const id = nextId++;
      const reply = new Promise((resolve, reject) => pending.set(id, { method, resolve, reject }));
      send({ id, method, params });
      return Promise.race([reply, broken]);
    },
    /** Lets the agent close its files; kills the tree if it does not leave. */
    async close(graceful) {
      if (graceful) {
        child.stdin.end();
        let timer;
        await Promise.race([exited, new Promise((resolve) => (timer = setTimeout(resolve, EXIT_GRACE_MS)))]);
        clearTimeout(timer);
      }
      await killTree(child);
      await exited;
    },
  };
}

function readTextFile(params, roots, cwd) {
  const refuse = (message, code = -32602) => Object.assign(new Error(message), { code });
  if (!isInside(params.path, roots, cwd)) throw refuse('that file is outside the directories this run may read');
  const file = resolveAgentPath(params.path, cwd);
  const info = fs.statSync(file, { throwIfNoEntry: false });
  if (!info?.isFile()) throw refuse('file not found', -32002);
  if (info.size > MAX_READ_BYTES) throw refuse('file is too large');
  const content = fs.readFileSync(file, 'utf8');
  if (!params.line && !params.limit) return { content };
  const from = Math.max((params.line ?? 1) - 1, 0);
  return { content: content.split('\n').slice(from, params.limit ? from + params.limit : undefined).join('\n') };
}

async function converse(opts, install, { signal, emit }, cwd) {
  const writeDirs = opts.tools === 'write' ? opts.writeDirs ?? [] : [];
  const readRoots = opts.tools === 'none' ? [] : [cwd, ...opts.addDirs, ...writeDirs];
  const writeRoots = [cwd, ...writeDirs];
  const extraDirs = [...opts.addDirs, ...writeDirs];
  const toolCalls = new Map();
  let sessionId;
  let text = '';
  let toolSinceText = false;
  let unanswered = null; // a rejection the agent has not spoken after
  let cost = null;

  const merge = (call) => {
    const known = toolCalls.get(call.toolCallId) ?? {};
    const sent = Object.fromEntries(Object.entries(call).filter(([, value]) => value !== null && value !== undefined));
    const merged = { ...known, ...sent };
    toolCalls.set(call.toolCallId, merged);
    return merged;
  };

  const handlers = {
    notification(method, params) {
      if (method !== 'session/update' || params.sessionId !== sessionId) return;
      const update = params.update ?? {};
      if (update.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text') {
        if (toolSinceText && text) text += '\n\n';
        toolSinceText = false;
        unanswered = null;
        text += update.content.text;
        if (text.length > MAX_TEXT_CHARS) connection.fail(new Error('the answer was too large'));
        emit('text', update.content.text);
      } else if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') {
        const call = merge({ ...update, sessionUpdate: undefined });
        toolSinceText = true;
        if (update.sessionUpdate === 'tool_call') emit('tool', `${call.kind ?? 'tool'} ${call.title ?? ''}`);
      } else if (update.sessionUpdate === 'usage_update' && update.cost?.currency === 'USD') {
        cost = update.cost.amount;
      }
    },
    request(method, params) {
      if (method === 'session/request_permission') {
        const call = merge(params.toolCall ?? {});
        const allow = permissionAllowed(opts.tools, call, { cwd, readRoots, writeRoots });
        const option = (params.options ?? []).find((entry) => entry.kind === (allow ? 'allow_once' : 'reject_once'));
        const asked = `${call.kind ?? 'tool'} ${call.title ?? ''}`.trim();
        if (!allow || !option) unanswered = asked;
        emit('tool', `${allow && option ? 'allowed' : 'rejected'}: ${asked}`);
        return { outcome: option ? { outcome: 'selected', optionId: option.optionId } : { outcome: 'cancelled' } };
      }
      if (method === 'fs/read_text_file') return readTextFile(params, readRoots, cwd);
      throw Object.assign(new Error(`${method} is not available in this run`), { code: -32601 });
    },
  };

  if (signal.aborted) return { ok: false };
  const connection = connect(install, cwd, handlers);
  const onAbort = () => {
    if (sessionId) connection.notify('session/cancel', { sessionId });
    connection.fail(new Error('stopped'));
  };
  signal.addEventListener('abort', onAbort, { once: true });

  let finished = false;
  let model;
  let effort = null;
  const notes = [];
  try {
    const init = await connection.request('initialize', {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: opts.tools !== 'none', writeTextFile: false }, terminal: false },
      clientInfo: { name: 'playout-runner', version: VERSION },
    });
    let authenticated = false;
    const authenticate = async () => {
      authenticated = true;
      await connection.request('authenticate', { methodId: install.authMethod });
    };
    if (install.authEagerly && install.authMethod) await authenticate();

    const rules = writeDirs.length
      ? `Edit files and run commands only inside the current directory and these folders: ${writeDirs.join(', ')}. Other requests are refused and can end your turn.`
      : RULES[opts.tools];
    const system = [opts.system, rules].filter(Boolean).join('\n\n');
    const appends = init.agentCapabilities?._meta?.antigravity?.systemPrompt?.append === true;
    const newSession = () =>
      connection.request('session/new', {
        cwd,
        mcpServers: [],
        ...(opts.tools !== 'none' && extraDirs.length && init.agentCapabilities?.sessionCapabilities?.additionalDirectories
          ? { additionalDirectories: extraDirs }
          : {}),
        ...(appends ? { _meta: { antigravity: { systemPrompt: { append: system } } } } : {}),
      });
    let session;
    try {
      session = await newSession();
    } catch (error) {
      if (!error.needsAuth || authenticated || !install.authMethod) throw error;
      await authenticate();
      session = await newSession();
    }
    sessionId = session.sessionId;
    emit('status', 'session started');

    let options = session.configOptions ?? [];
    const setOption = async (id, value) => {
      const reply = await connection.request('session/set_config_option', { sessionId, configId: id, value });
      options = reply.configOptions ?? options;
    };

    // A saved auto-approve mode would let the agent act without asking us.
    const modes = session.modes;
    if (modes && modes.currentModeId !== 'default' && modes.availableModes?.some((mode) => mode.id === 'default')) {
      await connection.request('session/set_mode', { sessionId, modeId: 'default' });
    }

    const modelOption = () => findOption(options, install.modelOption, 'model');
    const unknown = (what, value, offered) => new Error(`${what} "${value}" is not offered by this agent; use: ${offered.join(', ')}`);
    if (opts.model) {
      const option = modelOption();
      const listed = session.models?.availableModels?.map((entry) => entry.modelId);
      if (option) {
        if (!optionValues(option).includes(opts.model)) throw unknown('model', opts.model, optionValues(option));
        await setOption(option.id, opts.model);
      } else if (listed) {
        if (!listed.includes(opts.model)) throw unknown('model', opts.model, listed);
        await connection.request('session/set_model', { sessionId, modelId: opts.model });
      } else {
        throw new Error('this agent offers no model selection; leave model unset');
      }
    }
    model = opts.model ?? modelOption()?.currentValue ?? session.models?.currentModelId;
    const effortOption = findOption(options, install.effortOption, 'thought_level');
    if (opts.effort && effortOption) {
      if (!optionValues(effortOption).includes(opts.effort)) throw unknown('effort', opts.effort, optionValues(effortOption));
      await setOption(effortOption.id, opts.effort);
      effort = opts.effort;
    } else if (opts.effort) {
      notes.push('this agent has no effort option; effort was ignored');
    } else {
      effort = effortOption?.currentValue ?? null;
    }

    const prompt = appends ? opts.prompt : `# System instructions\n\n${system}\n\n# Task\n\n${opts.prompt}`;
    const result = await connection.request('session/prompt', { sessionId, prompt: [{ type: 'text', text: prompt }] });
    finished = true;

    const usage = usageFromPrompt(result);
    if (!usage) notes.push('the agent reported no token usage');
    const stop = result.stopReason ?? null;
    let error = null;
    if (stop !== 'end_turn') error = `the agent stopped early: ${stop}`;
    else if (unanswered) error = `stopped after a rejected request: ${redact(unanswered)}`;
    else if (!text && opts.tools !== 'write') error = 'returned no text';
    return {
      ok: error === null,
      text: text.trim(),
      error: error && `${opts.provider}: ${error}`,
      usage: usage ?? emptyUsage(),
      cost_usd: cost,
      model,
      effort,
      stop,
      note: notes.join('; '),
    };
  } catch (error) {
    const signIn = error instanceof SignInRequired || error.needsAuth;
    const hint = install.signInHint ? ` ${install.signInHint}` : '';
    return {
      ok: false,
      text: text.trim(),
      error: redact(`${opts.provider}: ${signIn ? `sign-in required.${hint}` : error.message}`),
      cost_usd: cost,
      model,
      effort,
      note: notes.join('; '),
    };
  } finally {
    signal.removeEventListener('abort', onAbort);
    await connection.close(finished);
  }
}

export function acpAdapter(opts, install, context) {
  // A text-only agent still has its own file tools, so it is given nothing to look at.
  const inWorkspace = (setup) =>
    opts.tools === 'none' ? withTempDir((empty) => converse(opts, setup, context, empty)) : converse(opts, setup, context, opts.cwd);
  if (!install.privateTemp) return inWorkspace(install);
  // Some agents treat everything under the temp directory as theirs to write. Give them an empty one.
  return withTempDir((temp) =>
    inWorkspace({
      ...install,
      baseEnv: withoutEnv(install.baseEnv ?? process.env, ['TEMP', 'TMP', 'TMPDIR']),
      env: { ...install.env, TEMP: temp, TMP: temp, TMPDIR: temp },
    }),
  );
}
