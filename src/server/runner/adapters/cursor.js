// Ported from T3 Code (MIT) 7b7ca65f9a, provider-cursor: CursorAgentSdkProcessRunner.ts,
// CursorAgentSdkWorkerProtocol.ts, CursorAgentSdk.ts, sdkModel.ts and textGeneration.ts.
// See THIRD_PARTY_NOTICES.md.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { count, emptyUsage, withoutEnv, withTempDir, withTotal } from '../lib/execute.js';
import { envValue, killTree, readLines, spawnCommand, tail, whenDone } from '../lib/proc.js';
import { SESSION_DEFAULT } from '../t3/drivers.js';

const requireFromHere = createRequire(import.meta.url);
const WORKER_PATH = fileURLToPath(new URL('./cursor-worker.js', import.meta.url));
const CLOSE_TIMEOUT_MS = 2_000;
const USAGE_LIMIT_CODE = /^(?:resource_exhausted|rate_limited(?:_changeable)?|\w*_usage_limit|\w*_rate_limit(?:_exceeded)?)$/i;

const STAGE_DETAIL = {
  'textGenerate.load': 'Grok Build SDK (@cursor/sdk) could not be loaded.',
  'textGenerate.store': 'Grok Build SDK agent store could not be opened.',
  'textGenerate.create': 'Grok Build SDK agent could not be created.',
  'textGenerate.dispose': 'Grok Build SDK agent could not be disposed.',
  'textGenerate.send': 'Grok Build SDK request could not be sent.',
  'textGenerate.cancel': 'Grok Build SDK run could not be cancelled.',
  'textGenerate.wait': 'Grok Build SDK run failed.',
};

/** Resolves the @cursor/sdk installation without loading it at server startup. */
export function cursorInstall(resolve = (specifier) => requireFromHere.resolve(specifier)) {
  try {
    const sdkEntry = resolve('@cursor/sdk');
    let version = null;
    try {
      const pkg = JSON.parse(fs.readFileSync(resolve('@cursor/sdk/package.json'), 'utf8'));
      if (typeof pkg.version === 'string') version = pkg.version;
    } catch {}
    return {
      command: { file: process.execPath, prefixArgs: [WORKER_PATH], path: sdkEntry },
      path: sdkEntry,
      version,
      env: {},
      note: 'sign-in is checked on first run',
    };
  } catch {
    return {
      command: null,
      path: null,
      version: null,
      env: {},
      note: '@cursor/sdk is not installed; run `npm install`',
    };
  }
}

export function cursorModelSelection(model, effort) {
  const id = !model || SESSION_DEFAULT.has(model) ? 'default' : model;
  return {
    id,
    ...(effort ? { params: [{ id: 'effort', value: effort }] } : {}),
  };
}

function isUsageLimit(error) {
  if (!error || typeof error !== 'object') return false;
  return (
    error.name === 'RateLimitError' ||
    error.status === 429 ||
    (typeof error.code === 'string' && USAGE_LIMIT_CODE.test(error.code))
  );
}

function workerFailureMessage(failure) {
  const cause = failure?.cause;
  if (isUsageLimit(cause)) return 'Grok Build usage limit reached. Try again later.';
  if (cause?.sdkErrorKind === 'AuthenticationError' || cause?.status === 401 || cause?.code === 'unauthenticated') {
    return 'Grok Build authentication failed. Check your Grok Build credential in the environment.';
  }
  const detail = STAGE_DETAIL[failure?.method] ?? 'Grok Build SDK worker failed.';
  const reason = typeof cause?.message === 'string' && cause.message.trim() ? cause.message.trim() : null;
  if (reason?.includes('sandboxing is not supported')) return `Grok Build cannot sandbox on this computer, so Playout did not run it. ${reason}`;
  return reason ? `${detail} ${reason}` : detail;
}

function resultFailureMessage(result) {
  if (result?.status === 'cancelled') return 'Grok Build request was cancelled.';
  if (result?.status === 'error') {
    if (isUsageLimit(result.error)) return 'Grok Build usage limit reached. Try again later.';
    if (result.error?.sdkErrorKind === 'AuthenticationError' || result.error?.status === 401 || result.error?.code === 'unauthenticated') {
      return 'Grok Build authentication failed. Check your Grok Build credential in the environment.';
    }
    const reason = typeof result.error?.message === 'string' && result.error.message.trim() ? result.error.message.trim() : null;
    return reason ? `Grok Build request failed: ${reason}` : 'Grok Build request finished with an error.';
  }
  return 'Grok Build returned no text.';
}

function usageFromCursor(reported) {
  if (!reported || typeof reported !== 'object') return emptyUsage();
  let input = count(reported.inputTokens);
  const output = count(reported.outputTokens);
  const cacheRead = count(reported.cacheReadTokens);
  const cacheWrite = count(reported.cacheWriteTokens);
  const reasoning = Math.min(output, count(reported.reasoningTokens));
  const total = count(reported.totalTokens);
  // TokenUsage normally reports disjoint counts; handle folded input defensively.
  if (total > 0 && total === input + output && cacheRead + cacheWrite > 0) {
    input = count(input - cacheRead - cacheWrite);
  }
  return withTotal({ input, output, cache_read: cacheRead, cache_write: cacheWrite, reasoning });
}

export async function cursorAdapter(opts, install, { signal, emit }) {
  if (opts.tools !== 'none') return { ok: false, error: 'Grok Build supports only the none tool level in Playout' };

  const mergedEnv = { ...process.env, ...install.env };
  const apiKey = envValue(mergedEnv, 'CURSOR_API_KEY')?.trim();
  if (!apiKey) {
    return { ok: false, error: 'Grok Build is not signed in: set the Grok Build environment credential first' };
  }

  return withTempDir(async (scratch) => {
    signal.throwIfAborted();
    const workspace = path.join(scratch, 'workspace');
    const stateRoot = path.join(scratch, 'state');
    const configDir = path.join(scratch, 'config');
    await fs.promises.mkdir(workspace, { recursive: true });
    await fs.promises.mkdir(stateRoot, { recursive: true });
    await fs.promises.mkdir(configDir, { recursive: true });

    // Keep the worker's ambient Cursor config pointed at the scratch dir so it never reads or writes ~/.cursor.
    const workerEnv = {
      ...withoutEnv(mergedEnv, ['CURSOR_API_KEY', 'CURSOR_CONFIG_DIR']),
      CURSOR_CONFIG_DIR: configDir,
    };
    const child = spawnCommand(install.command, install.args ?? [], { cwd: workspace, env: workerEnv });

    const pending = new Map();
    const stderr = tail(child.stderr);
    let nextId = 1;
    let settled = false;

    let failTransport;
    const broken = new Promise((_, reject) => { failTransport = reject; });
    broken.catch(() => {});

    const fail = (error) => {
      if (settled) return;
      settled = true;
      for (const entry of pending.values()) entry.reject(error);
      pending.clear();
      failTransport(error);
    };

    const writeFrame = (frame) => {
      if (!child.stdin.writable) throw new Error('Grok Build worker stdin is closed');
      child.stdin.write(`${JSON.stringify(frame)}\n`);
    };

    const requestWithId = (id, payload) => {
      const reply = new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
      try {
        writeFrame(payload);
      } catch (error) {
        pending.delete(id);
        return Promise.reject(error);
      }
      return Promise.race([reply, broken]);
    };

    readLines(
      child.stdout,
      (line) => {
        if (!line.trim()) return;
        let frame;
        try {
          frame = JSON.parse(line);
        } catch {
          return fail(new Error('Grok Build worker emitted invalid JSON'));
        }
        if (frame?.type !== 'response' || typeof frame.id !== 'number') return;
        const entry = pending.get(frame.id);
        if (!entry) return;
        pending.delete(frame.id);
        if (frame.ok === true) {
          entry.resolve(frame.result);
        } else {
          const error = new Error(workerFailureMessage(frame.error));
          error.workerFailure = frame.error;
          entry.reject(error);
        }
      },
      () => fail(new Error('Grok Build worker output exceeded the size limit')),
      install.maxLineBytes,
    );

    child.stdin.on('error', () => {});
    child.on('error', (error) => fail(new Error(`Grok Build worker could not start: ${error.message}`)));
    const exited = new Promise((resolve) => {
      whenDone(child, (code) => {
        const detail = stderr().trim();
        fail(new Error(`Grok Build worker exited with code ${code ?? 'unknown'} before finishing${detail ? `\n${detail}` : ''}`));
        resolve();
      });
    });

    let activeTextGenerateId = null;
    const onAbort = () => {
      if (activeTextGenerateId !== null && child.stdin.writable) {
        try {
          writeFrame({ id: nextId++, type: 'cancelTextGenerate', textGenerateId: activeTextGenerateId });
        } catch {}
      }
      fail(signal.reason ?? new Error('aborted'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) onAbort();

    let graceful = false;
    try {
      emit('status', 'Grok Build SDK worker ready');
      const prompt = [opts.system, opts.prompt].filter(Boolean).join('\n\n');
      const model = cursorModelSelection(opts.model, opts.effort);
      activeTextGenerateId = nextId++;
      const result = await requestWithId(activeTextGenerateId, {
        id: activeTextGenerateId,
        type: 'textGenerate',
        prompt,
        apiKey,
        model,
        cwd: workspace,
        stateRoot,
      });
      activeTextGenerateId = null;

      const text = typeof result?.result === 'string' ? result.result.trim() : '';
      if (result?.status !== 'finished' || !text) {
        return { ok: false, error: resultFailureMessage(result), model: result?.model?.id };
      }

      graceful = true;
      emit('text', text);
      return {
        ok: true,
        text,
        usage: usageFromCursor(result.usage),
        model: result.model?.id ?? (model.id === 'default' ? undefined : model.id),
        turns: 1,
        stop: 'completed',
      };
    } finally {
      signal.removeEventListener('abort', onAbort);
      if (graceful && child.stdin.writable) {
        const closeId = nextId++;
        try {
          writeFrame({ id: closeId, type: 'close' });
        } catch {}
        child.stdin.end();
        let timer;
        await Promise.race([exited, new Promise((resolve) => { timer = setTimeout(resolve, CLOSE_TIMEOUT_MS); })]);
        clearTimeout(timer);
      }
      await killTree(child);
      await exited;
    }
  });
}
