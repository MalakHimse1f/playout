// Ported from T3 Code (MIT) 7b7ca65f9a, provider-cursor: CursorAgentSdkWorker.ts,
// CursorAgentSdkWorkerProtocol.ts, CursorSdk.ts, sdk.ts and textGeneration.ts.
// See THIRD_PARTY_NOTICES.md.
//
// Isolated worker process that loads @cursor/sdk on demand and speaks newline-delimited JSON
// over stdio. Keeping the SDK in a child process isolates its native bindings, SQLite handles,
// and process-wide unhandled rejection quirks from Playout's main server.
import { createRequire } from 'node:module';

const requireFromHere = createRequire(import.meta.url);
const MAX_ERROR_CAUSE_DEPTH = 8;
const DISPOSE_TIMEOUT_MS = 5_000;
const CURSOR_SHELL_SPAWN_MARKERS = ['cursorsandbox', 'sandbox_helper', 'sandbox-helper'];

let sdkCache;
let sqliteCache;

function isCursorShellSpawnFailure(reason) {
  if (!reason || typeof reason !== 'object') return false;
  const syscall = reason.syscall;
  const code = reason.code;
  const spawnargs = reason.spawnargs;
  if (typeof syscall !== 'string' || !syscall.startsWith('spawn') || typeof code !== 'string') return false;
  if (!Array.isArray(spawnargs)) return false;
  return spawnargs.some((arg) => typeof arg === 'string' && CURSOR_SHELL_SPAWN_MARKERS.some((marker) => arg.includes(marker)));
}

function isCursorClosedStreamWrite(reason) {
  if (!(reason instanceof Error)) return false;
  if (reason.name === 'WriteIterableClosedError') return true;
  return reason.name === 'ConnectError' && reason.cause instanceof Error && reason.cause.code === 'ERR_STREAM_WRITE_AFTER_END';
}

function isCursorStallAbort(reason) {
  return (
    reason instanceof Error &&
    reason.name === 'AbortError' &&
    typeof reason.stack === 'string' &&
    /^\s+at (?:\S+\.)?onStall\b/m.test(reason.stack)
  );
}

process.on('unhandledRejection', (reason) => {
  if (isCursorShellSpawnFailure(reason) || isCursorClosedStreamWrite(reason) || isCursorStallAbort(reason)) {
    return;
  }
  process.stderr.write(`Cursor SDK worker unhandled rejection: ${reason instanceof Error ? reason.message : String(reason)}\n`);
  process.exit(1);
});

function loadSdk() {
  if (sdkCache) return sdkCache;
  const specifier = process.env.PLAYOUT_CURSOR_SDK_MODULE || '@cursor/sdk';
  sdkCache = requireFromHere(specifier);
  return sdkCache;
}

function loadSqlite() {
  if (sqliteCache !== undefined) return sqliteCache;
  const specifier = process.env.PLAYOUT_CURSOR_SQLITE_MODULE || '@cursor/sdk/sqlite';
  try {
    sqliteCache = requireFromHere(specifier);
  } catch {
    sqliteCache = null;
  }
  return sqliteCache;
}

function sdkErrorKind(cause) {
  if (!sdkCache || !cause || typeof cause !== 'object') return undefined;
  for (const kind of ['AuthenticationError', 'ConfigurationError', 'CursorSdkError']) {
    const Ctor = sdkCache[kind];
    if (typeof Ctor === 'function' && cause instanceof Ctor) return kind;
  }
  return undefined;
}

function serializeError(cause, depth = 0, seen = new Set()) {
  if (cause && typeof cause === 'object') {
    if (seen.has(cause)) return { name: 'Error', message: '[Circular error cause]' };
    seen.add(cause);
    const kind = sdkErrorKind(cause);
    return {
      name: typeof cause.name === 'string' && cause.name ? cause.name : 'Error',
      message: typeof cause.message === 'string' ? cause.message : String(cause),
      ...(typeof cause.code === 'string' ? { code: cause.code } : {}),
      ...(typeof cause.status === 'number' ? { status: cause.status } : {}),
      ...(kind ? { sdkErrorKind: kind } : {}),
      ...(depth < MAX_ERROR_CAUSE_DEPTH && cause.cause !== undefined
        ? { cause: serializeError(cause.cause, depth + 1, seen) }
        : {}),
    };
  }
  return { name: 'Error', message: String(cause) };
}

function serializeRunResult(result) {
  if (!result || typeof result !== 'object') return result;
  const out = { ...result };
  if (result.error !== undefined) out.error = serializeError(result.error);
  return out;
}

function cursorSandboxUnsupported(cause) {
  const seen = new Set();
  let current = cause;
  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current);
    if (typeof current.message === 'string' && current.message.includes('sandboxing is not supported')) {
      return true;
    }
    current = current.cause;
  }
  return false;
}

function withTimeout(promise, ms) {
  let timer;
  return Promise.race([
    promise,
    new Promise((resolve) => {
      timer = setTimeout(resolve, ms);
      timer.unref();
    }),
  ]).finally(() => clearTimeout(timer));
}

function writeMessage(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

const activeGenerations = new Map();

async function openStore(sdk, cwd, stateRoot) {
  const sqlite = loadSqlite();
  if (sqlite?.SqliteLocalAgentStore?.open) {
    return sqlite.SqliteLocalAgentStore.open({ workspaceRef: cwd, stateRoot });
  }
  if (typeof sdk.JsonlLocalAgentStore === 'function') {
    return new sdk.JsonlLocalAgentStore({ workspaceRef: cwd, stateRoot });
  }
  if (sdk.JsonlLocalAgentStore?.open) {
    return sdk.JsonlLocalAgentStore.open({ workspaceRef: cwd, stateRoot });
  }
  throw new Error('Cursor SDK has no local agent store available');
}

async function runTextGenerate(req, controller) {
  let sdk;
  try {
    sdk = loadSdk();
  } catch (cause) {
    throw { method: 'textGenerate.load', cause };
  }
  if (!sdk?.Agent?.create) {
    throw { method: 'textGenerate.load', cause: new Error('Cursor SDK did not export Agent.create') };
  }

  let store;
  try {
    store = await openStore(sdk, req.cwd, req.stateRoot);
  } catch (cause) {
    throw { method: 'textGenerate.store', cause };
  }
  const boundStore = Object.assign(store, { persistRunEvents: false });

  const runPrompt = async (sandboxEnabled) => {
    const options = {
      apiKey: req.apiKey,
      mode: 'agent',
      tools: [],
      model: req.model,
      local: {
        cwd: req.cwd,
        store: boundStore,
        autoReview: false,
        sandboxOptions: { enabled: sandboxEnabled },
        settingSources: [],
        enableAgentRetries: true,
      },
    };
    let agent;
    try {
      agent = await sdk.Agent.create(options);
    } catch (cause) {
      throw { method: 'textGenerate.create', cause };
    }
    if (controller.cancelled) {
      await disposeAgent(agent);
      return { id: 'cancelled', status: 'cancelled' };
    }
    let run;
    try {
      try {
        run = await agent.send(req.prompt);
      } catch (cause) {
        throw { method: 'textGenerate.send', cause };
      }
      controller.cancelRun = () => {
        if (run.status === 'running') return withTimeout(Promise.resolve(run.cancel()).catch(() => {}), DISPOSE_TIMEOUT_MS);
        return Promise.resolve();
      };
      if (controller.cancelled) await controller.cancelRun();
      try {
        return await run.wait();
      } catch (cause) {
        throw { method: 'textGenerate.wait', cause };
      }
    } finally {
      controller.cancelRun = null;
      if (run?.status === 'running') {
        await withTimeout(Promise.resolve(run.cancel()).catch(() => {}), DISPOSE_TIMEOUT_MS);
      }
      await disposeAgent(agent);
    }
  };

  try {
    try {
      return await runPrompt(true);
    } catch (error) {
      // The SDK may reject sandboxing in create or lazily in send (e.g. on Windows).
      // Empty cwd, tools: [], and settingSources: [] keep the retry isolated from user projects.
      if (!controller.cancelled && cursorSandboxUnsupported(error?.cause ?? error)) {
        return await runPrompt(false);
      }
      throw error;
    }
  } finally {
    if (typeof store?.dispose === 'function') {
      await withTimeout(Promise.resolve(store.dispose()).catch(() => {}), DISPOSE_TIMEOUT_MS);
    }
  }
}

async function disposeAgent(agent) {
  if (!agent) return;
  const dispose = agent[Symbol.asyncDispose]?.bind(agent) ?? agent.close?.bind(agent);
  if (typeof dispose === 'function') {
    await withTimeout(Promise.resolve(dispose()).catch(() => {}), DISPOSE_TIMEOUT_MS);
  }
}

async function handleRequest(req) {
  if (req.type === 'textGenerate') {
    const controller = { cancelled: false, cancelRun: null };
    activeGenerations.set(req.id, controller);
    try {
      const result = await runTextGenerate(req, controller);
      writeMessage({ type: 'response', id: req.id, ok: true, result: serializeRunResult(result) });
    } catch (error) {
      const method = typeof error?.method === 'string' ? error.method : 'textGenerate';
      const cause = error?.method ? error.cause : error;
      writeMessage({ type: 'response', id: req.id, ok: false, error: { method, cause: serializeError(cause) } });
    } finally {
      activeGenerations.delete(req.id);
    }
    return;
  }

  if (req.type === 'cancelTextGenerate') {
    const controller = activeGenerations.get(req.textGenerateId);
    if (controller) {
      controller.cancelled = true;
      void controller.cancelRun?.();
    }
    writeMessage({ type: 'response', id: req.id, ok: true, result: null });
    return;
  }

  if (req.type === 'close') {
    for (const controller of activeGenerations.values()) {
      controller.cancelled = true;
      void controller.cancelRun?.();
    }
    writeMessage({ type: 'response', id: req.id, ok: true, result: null });
    process.stdin.pause();
    process.exit(0);
    return;
  }

  writeMessage({
    type: 'response',
    id: req.id,
    ok: false,
    error: { method: String(req.type ?? 'unknown'), cause: { name: 'Error', message: `Unsupported worker request "${req.type}"` } },
  });
}

let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  let newline;
  while ((newline = buffer.indexOf('\n')) !== -1) {
    const line = buffer.slice(0, newline).replace(/\r$/, '');
    buffer = buffer.slice(newline + 1);
    if (!line.trim()) continue;
    let parsed;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    if (parsed && typeof parsed === 'object') void handleRequest(parsed);
  }
});
process.stdin.on('end', () => {
  for (const controller of activeGenerations.values()) {
    controller.cancelled = true;
    void controller.cancelRun?.();
  }
  process.exit(0);
});
