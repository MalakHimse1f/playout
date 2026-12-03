// Ported from T3 Code (MIT) 7b7ca65f9a, provider-pi: rpc.ts, mcpInjection.ts,
// modelCapabilities.ts, textGeneration.ts and usage.ts. See THIRD_PARTY_NOTICES.md.
import { count, emptyUsage, withoutEnv, withTempDir, withTotal } from '../lib/execute.js';
import { killTree, readLines, spawnCommand, tail, whenDone } from '../lib/proc.js';
import { SESSION_DEFAULT } from '../t3/drivers.js';

const REQUEST_TIMEOUT_MS = 30_000;
const EXIT_GRACE_MS = 2_000;
const THINKING_LEVELS = new Set(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);
const INTERACTIVE_UI_METHODS = new Set(['select', 'confirm', 'input', 'editor']);
const REMOVED_ENV = ['T3_MCP_URL', 'T3_MCP_BEARER_TOKEN', 'T3_PI_MCP_EXTENSION_PATH', 'T3_PI_RUNTIME_MODE'];

// Pi provider names and model ids may both contain "/", so a slug only splits
// reliably through the { provider, id } pairs `get_available_models` reported.
export function resolvePiModelSlug(slug, reportedModels) {
  if (Array.isArray(reportedModels)) {
    for (const model of reportedModels) {
      if (typeof model?.provider === 'string' && typeof model?.id === 'string' && `${model.provider}/${model.id}` === slug) {
        return { provider: model.provider, modelId: model.id };
      }
    }
  }
  const separator = slug.indexOf('/');
  if (separator <= 0 || separator === slug.length - 1) return null;
  return { provider: slug.slice(0, separator), modelId: slug.slice(separator + 1) };
}

// Pi's `errorMessage` is the provider's raw response text and can echo credentials,
// so only a leading HTTP status reaches the error detail.
function turnErrorDetail(errorMessage) {
  const status = typeof errorMessage === 'string' ? /^([45]\d\d)\b/.exec(errorMessage)?.[1] : undefined;
  return status
    ? `Pi model provider returned HTTP ${status}`
    : 'Pi model provider reported an error';
}

function addUsage(usage, reported) {
  if (!reported || typeof reported !== 'object') return;
  const output = count(reported.output);
  usage.input += count(reported.input);
  usage.output += output;
  usage.cache_read += count(reported.cacheRead);
  usage.cache_write += count(reported.cacheWrite);
  usage.reasoning += Math.min(output, count(reported.reasoning));
}

function thinkingLevel(effort) {
  if (!effort) return null;
  if (effort === 'none') return 'off';
  return THINKING_LEVELS.has(effort) ? effort : null;
}

export async function piAdapter(opts, install, { signal, emit }) {
  if (opts.tools !== 'none') return { ok: false, error: 'Pi supports only the none tool level in Playout' };
  const requestedModel = opts.model && !SESSION_DEFAULT.has(opts.model) ? opts.model : null;
  if (requestedModel && !resolvePiModelSlug(requestedModel, undefined)) {
    return { ok: false, error: 'Pi models must use provider/model format' };
  }
  const level = thinkingLevel(opts.effort);
  if (opts.effort && !level) {
    return { ok: false, error: `Pi does not support effort "${opts.effort}"` };
  }

  return withTempDir(async (scratch) => {
    signal.throwIfAborted();
    // Ephemeral, offline, no extensions, no tools: keeps user sign-in without mutating workspace or Pi sessions.
    const args = ['--mode', 'rpc', '--no-session', '--offline', '--no-extensions', '--no-tools'];
    const env = { ...withoutEnv(process.env, REMOVED_ENV), ...install.env };
    const child = spawnCommand(install.command, args, { cwd: scratch, env });

    const pending = new Map();
    const stderr = tail(child.stderr);
    let nextId = 1;
    let settled = false;
    let turnError;
    let reportedModel;
    let costUsd = null;
    const usage = emptyUsage();

    let failTransport;
    const broken = new Promise((_, reject) => { failTransport = reject; });
    broken.catch(() => {});

    let resolveTurn;
    const turnDone = new Promise((resolve) => { resolveTurn = resolve; });

    const fail = (error) => {
      if (settled) return;
      settled = true;
      for (const entry of pending.values()) entry.reject(error);
      pending.clear();
      failTransport(error);
    };

    const send = (record) => {
      if (!child.stdin.writable) throw new Error('Pi RPC stdin is closed');
      child.stdin.write(`${JSON.stringify(record)}\n`);
    };

    const request = (record, timeoutMs = REQUEST_TIMEOUT_MS) => {
      const id = `playout-${nextId++}`;
      let timer;
      const reply = new Promise((resolve, reject) => {
        pending.set(id, {
          resolve: (value) => { clearTimeout(timer); resolve(value); },
          reject: (error) => { clearTimeout(timer); reject(error); },
        });
        timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`Pi RPC ${record.type ?? 'request'} timed out`));
        }, timeoutMs);
        timer.unref();
      });
      try {
        send({ ...record, id });
      } catch (error) {
        clearTimeout(timer);
        pending.delete(id);
        return Promise.reject(error);
      }
      return Promise.race([reply, broken]);
    };

    const onRecord = (record) => {
      if (record.type === 'response' && typeof record.id === 'string') {
        const entry = pending.get(record.id);
        if (!entry) return;
        pending.delete(record.id);
        if (record.success === true) {
          entry.resolve(record.data);
        } else {
          const detail = typeof record.error === 'string' && record.error.trim()
            ? record.error.trim()
            : 'unknown error';
          const error = new Error(`Pi RPC ${record.command ?? 'request'} failed: ${detail}`);
          error.piCommand = record.command;
          error.piDetail = detail;
          entry.reject(error);
        }
        return;
      }

      if (record.type === 'extension_ui_request' && typeof record.id === 'string') {
        if (INTERACTIVE_UI_METHODS.has(record.method)) {
          try { send({ type: 'extension_ui_response', id: record.id, cancelled: true }); } catch {}
        }
        return;
      }

      if (record.type === 'message_end' && record.message?.role === 'assistant') {
        const message = record.message;
        if (typeof message.provider === 'string' && typeof message.model === 'string') {
          reportedModel = `${message.provider}/${message.model}`;
        }
        addUsage(usage, message.usage);
        const totalCost = message.usage?.cost?.total;
        if (typeof totalCost === 'number' && Number.isFinite(totalCost) && totalCost > 0) {
          costUsd = (costUsd ?? 0) + totalCost;
        }
        // Keep only the latest error status, since Pi can retry and still answer.
        turnError = message.stopReason === 'error' ? turnErrorDetail(message.errorMessage) : undefined;
        return;
      }

      if (record.type === 'agent_settled') {
        if (record.aborted === true && !turnError) turnError = 'Pi aborted the turn';
        resolveTurn();
      }
    };

    readLines(
      child.stdout,
      (line) => {
        if (!line.startsWith('{')) return;
        let record;
        try {
          record = JSON.parse(line);
        } catch {
          return;
        }
        if (record && typeof record === 'object' && !Array.isArray(record)) onRecord(record);
      },
      () => fail(new Error('Pi RPC output line exceeded the size limit')),
      install.maxLineBytes,
    );

    child.stdin.on('error', () => {});
    child.on('error', (error) => fail(new Error(`Pi could not start: ${error.message}`)));
    const exited = new Promise((resolve) => {
      whenDone(child, (code) => {
        const detail = stderr().trim();
        fail(new Error(`Pi exited with code ${code ?? 'unknown'} before finishing${detail ? `\n${detail}` : ''}`));
        resolve();
      });
    });

    const onAbort = () => fail(signal.reason ?? new Error('aborted'));
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) onAbort();

    let graceful = false;
    try {
      if (requestedModel) {
        const inventory = await request({ type: 'get_available_models' }).catch(() => undefined);
        const parsed = resolvePiModelSlug(requestedModel, inventory?.models);
        if (!parsed) return { ok: false, error: 'Pi models must use provider/model format' };
        try {
          await request({ type: 'set_model', provider: parsed.provider, modelId: parsed.modelId });
        } catch (error) {
          return {
            ok: false,
            error: `Pi rejected model "${requestedModel}": ${error.piDetail ?? error.message}. ` +
              'Models from Pi extensions are unavailable because headless runs pass --no-extensions.',
          };
        }
      }

      if (level) {
        // Pi rejects xhigh/max for models without a thinkingLevelMap entry; keep Pi's default on rejection.
        await request({ type: 'set_thinking_level', level }).catch((error) => {
          if (!error?.piCommand) throw error;
        });
      }

      emit('status', 'Pi RPC session ready');
      const message = [opts.system, opts.prompt].filter(Boolean).join('\n\n');
      await request({ type: 'prompt', message });
      await Promise.race([turnDone, broken]);
      if (turnError) return { ok: false, error: turnError, model: reportedModel };

      const last = await request({ type: 'get_last_assistant_text' });
      const text = typeof last?.text === 'string' ? last.text.trim() : '';
      if (!text) return { ok: false, error: 'Pi returned no text', model: reportedModel };

      graceful = true;
      emit('text', text);
      return {
        ok: true,
        text,
        usage: withTotal(usage),
        cost_usd: costUsd,
        model: reportedModel,
        turns: 1,
        stop: 'completed',
      };
    } finally {
      signal.removeEventListener('abort', onAbort);
      if (graceful) {
        child.stdin.end();
        let timer;
        await Promise.race([exited, new Promise((resolve) => { timer = setTimeout(resolve, EXIT_GRACE_MS); })]);
        clearTimeout(timer);
      }
      await killTree(child);
      await exited;
    }
  });
}
