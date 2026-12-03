// Ported from T3 Code (MIT) 7b7ca65f9a, provider-muse: sdk.ts, protocol.ts, modelCatalog.ts,
// textGeneration.ts and usage.ts. See THIRD_PARTY_NOTICES.md.
import { webcrypto } from 'node:crypto';

import { count, emptyUsage, withoutEnv, withTempDir, withTotal } from '../lib/execute.js';
import { killTree, readLines, spawnCommand, tail, whenDone } from '../lib/proc.js';
import { SESSION_DEFAULT } from '../t3/drivers.js';

const STARTUP_TIMEOUT_MS = 20_000;
const REQUEST_TIMEOUT_MS = 30_000;
const EXIT_GRACE_MS = 2_000;
const REASONING_EFFORTS = new Set(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']);
const USAGE_LIMIT = /usage limit|quota exceeded|rate limit/i;

function createUuidV7Mint() {
  let lastMs = -1;
  let sequence = 0;
  return () => {
    let now = Date.now();
    if (now <= lastMs) {
      now = lastMs;
      sequence += 1;
      if (sequence > 0x0fff) {
        now += 1;
        sequence = 0;
      }
    } else {
      sequence = 0;
    }
    lastMs = now;
    const bytes = new Uint8Array(16);
    webcrypto.getRandomValues(bytes);
    let ts = now;
    for (let i = 5; i >= 0; i -= 1) {
      bytes[i] = ts & 0xff;
      ts = Math.floor(ts / 256);
    }
    bytes[6] = 0x70 | ((sequence >> 8) & 0x0f);
    bytes[7] = sequence & 0xff;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  };
}

function usageFromMuse(reported) {
  if (!reported || typeof reported !== 'object') return emptyUsage();
  // Muse's cache counters are subsets of inputTokens; reasoningTokens is a subset of outputTokens.
  const totalInput = count(reported.inputTokens);
  const cacheRead = Math.min(totalInput, count(reported.cacheReadTokens ?? reported.cachedTokens));
  const cacheWrite = Math.min(totalInput - cacheRead, count(reported.cacheWriteTokens));
  const output = count(reported.outputTokens);
  const reasoning = Math.min(output, count(reported.reasoningTokens));
  return withTotal({
    input: totalInput - cacheRead - cacheWrite,
    output,
    cache_read: cacheRead,
    cache_write: cacheWrite,
    reasoning,
  });
}

function turnFailureDetail(completed) {
  const err = completed?.error;
  if (err?.quota !== undefined || (typeof err?.message === 'string' && USAGE_LIMIT.test(err.message))) {
    return 'Muse Code usage limit reached. Try again after it resets.';
  }
  if (err?.kind === 'authRequired') {
    return 'Muse Code is not signed in. Run `muse login` first.';
  }
  if (err?.kind === 'modelError') {
    return 'Muse Code model request failed. Try again or choose another Muse model.';
  }
  if (typeof err?.message === 'string' && err.message.trim()) return `Muse Code: ${err.message.trim()}`;
  if (typeof completed?.reason === 'string' && completed.reason.trim()) return `Muse Code: ${completed.reason.trim()}`;
  return `Muse Code turn ${completed?.terminal ?? 'failed'}`;
}

export async function museAdapter(opts, install, { signal, emit }) {
  if (opts.tools !== 'none') return { ok: false, error: 'Muse Code supports only the none tool level in Playout' };
  const requestedModel = opts.model && !SESSION_DEFAULT.has(opts.model) ? opts.model : undefined;
  if (opts.effort && !REASONING_EFFORTS.has(opts.effort)) {
    return { ok: false, error: `Muse Code does not support effort "${opts.effort}"` };
  }

  return withTempDir(async (scratch) => {
    signal.throwIfAborted();
    // Read-only flags disable shell and file writes; session logging stays on because Muse
    // derives SDK turn/item notifications from it.
    const args = ['serve', '--disable-shell', '--disable-write'];
    const env = { ...withoutEnv(process.env, ['META_API_KEY']), MUSE_NO_AUTO_UPDATE: '1', ...install.env };
    const child = spawnCommand(install.command, args, { cwd: scratch, env });

    const mintCommandId = createUuidV7Mint();
    const pending = new Map();
    const messages = new Map();
    const stderr = tail(child.stderr);
    let nextRequestId = 1;
    let settled = false;
    let sessionId;
    const turnId = mintCommandId();

    let failTransport;
    const broken = new Promise((_, reject) => { failTransport = reject; });
    broken.catch(() => {});

    let resolveTurn;
    let rejectTurn;
    const turnDone = new Promise((resolve, reject) => {
      resolveTurn = resolve;
      rejectTurn = reject;
    });
    turnDone.catch(() => {});

    const fail = (error) => {
      if (settled) return;
      settled = true;
      for (const entry of pending.values()) entry.reject(error);
      pending.clear();
      failTransport(error);
      rejectTurn(error);
    };

    const writeFrame = (frame) => {
      if (!child.stdin.writable) throw new Error('Muse MSP stdin is closed');
      child.stdin.write(`${JSON.stringify(frame)}\n`);
    };

    const request = (method, params, timeoutMs = REQUEST_TIMEOUT_MS) => {
      const id = nextRequestId++;
      let timer;
      const reply = new Promise((resolve, reject) => {
        pending.set(id, {
          resolve: (result) => { clearTimeout(timer); resolve(result); },
          reject: (error) => { clearTimeout(timer); reject(error); },
        });
        timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`Muse MSP ${method} timed out`));
        }, timeoutMs);
        timer.unref();
      });
      try {
        writeFrame({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) });
      } catch (error) {
        clearTimeout(timer);
        pending.delete(id);
        return Promise.reject(error);
      }
      return Promise.race([reply, broken]);
    };

    const notify = (method, params) => {
      writeFrame({ jsonrpc: '2.0', method, ...(params === undefined ? {} : { params }) });
    };

    const command = async (method, params, commandId = mintCommandId()) => {
      const payload = { ...params, commandId };
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        try {
          const ack = await request(method, payload);
          if (ack?.commandId !== undefined && ack.commandId !== commandId) {
            throw new Error(`Muse MSP ${method} ack echoed mismatched commandId`);
          }
          return ack;
        } catch (error) {
          const retryable =
            (error?.mspCode === -32001 && error?.mspKind === 'overloaded') ||
            (error?.mspCode === -32031 && error?.mspKind === 'backpressured');
          if (!retryable || attempt === 3) throw error;
          await new Promise((resolve) => setTimeout(resolve, 50 * attempt));
        }
      }
      throw new Error(`Muse MSP ${method} failed`);
    };

    const rejectInteractive = async (method, params) => {
      if (method === 'approval/requested') {
        if (params?.sessionId !== sessionId) return;
        rejectTurn(new Error('Muse Code requested an interactive approval during a none-tool run'));
        const deny = Array.isArray(params.availableChoices)
          ? params.availableChoices.find((choice) => choice?.decision === 'denied')
          : undefined;
        if (deny && typeof params.approvalId === 'string') {
          await command('approval/decide', {
            sessionId,
            approvalId: params.approvalId,
            requirementId: params.currentRequirementId,
            choiceId: deny.choiceId,
          }).catch(() => {});
        }
      } else if (method === 'userInput/requested') {
        if (params?.sessionId !== sessionId) return;
        rejectTurn(new Error('Muse Code requested user input during a none-tool run'));
        if (typeof params.userInputId === 'string') {
          await command('userInput/cancel', {
            sessionId,
            userInputId: params.userInputId,
            reason: 'Playout headless runs cannot prompt for user input.',
          }).catch(() => {});
        }
      }
    };

    const handleFrame = (frame) => {
      if (!frame || typeof frame !== 'object' || Array.isArray(frame) || frame.jsonrpc !== '2.0') {
        return fail(new Error('Muse MSP sent a malformed JSON-RPC 2.0 frame'));
      }
      if (typeof frame.method === 'string') {
        if (frame.id !== undefined) {
          try {
            writeFrame({
              jsonrpc: '2.0',
              id: frame.id,
              error: {
                code: -32601,
                message: `method not found: ${frame.method}`,
                data: { kind: 'methodNotFound', retryable: false },
              },
            });
          } catch {}
          rejectTurn(new Error('Muse Code sent an unsupported interactive server request'));
          return;
        }
        const params = frame.params ?? {};
        if (frame.method === 'item/updated' || frame.method === 'item/completed') {
          const item = params.item;
          if (params.sessionId !== sessionId || item?.turnId !== turnId || item.kind !== 'agentMessage') return;
          const previous = messages.get(item.itemId);
          if (!previous || (typeof item.revision === 'number' && item.revision > previous.revision)) {
            messages.set(item.itemId, item);
          }
          return;
        }
        if (frame.method === 'turn/completed') {
          if (params.sessionId !== sessionId || params.turnId !== turnId) return;
          if (params.terminal === 'completed') {
            const answer = [...messages.values()].findLast((item) => !item.retracted);
            if (answer?.truncated) {
              return rejectTurn(new Error('Muse Code returned a truncated response'));
            }
            const text = typeof answer?.text === 'string' ? answer.text.trim() : '';
            if (!text) return rejectTurn(new Error('Muse Code returned no text'));
            return resolveTurn({ text, usage: usageFromMuse(params.usage ?? answer?.usage) });
          }
          return rejectTurn(new Error(turnFailureDetail(params)));
        }
        if (frame.method === 'approval/requested' || frame.method === 'userInput/requested') {
          void rejectInteractive(frame.method, params);
          return;
        }
        if (frame.method === 'view/gap') {
          rejectTurn(new Error('Muse Code lost part of its response'));
        }
        return;
      }

      const entry = pending.get(frame.id);
      if (!entry) return;
      pending.delete(frame.id);
      if (Object.hasOwn(frame, 'error')) {
        const err = frame.error;
        const error = new Error(typeof err?.message === 'string' ? err.message : 'Muse MSP error');
        error.mspCode = err?.code;
        error.mspKind = err?.data?.kind ?? 'unknown';
        entry.reject(error);
      } else if (Object.hasOwn(frame, 'result') && frame.result && typeof frame.result === 'object') {
        entry.resolve(frame.result);
      } else {
        entry.reject(new Error('Muse MSP response must carry a result object or error'));
      }
    };

    readLines(
      child.stdout,
      (line) => {
        let frame;
        try {
          frame = JSON.parse(line);
        } catch {
          return fail(new Error('Muse MSP emitted invalid JSON'));
        }
        handleFrame(frame);
      },
      () => fail(new Error('Muse MSP frame exceeded the size limit')),
      install.maxLineBytes,
    );

    child.stdin.on('error', () => {});
    child.on('error', (error) => fail(new Error(`Muse Code could not start: ${error.message}`)));
    const exited = new Promise((resolve) => {
      whenDone(child, (code) => {
        const detail = stderr().trim();
        fail(new Error(`Muse Code exited with code ${code ?? 'unknown'} before finishing${detail ? `\n${detail}` : ''}`));
        resolve();
      });
    });

    const onAbort = () => fail(signal.reason ?? new Error('aborted'));
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) onAbort();

    let graceful = false;
    try {
      const initialized = await request(
        'initialize',
        {
          clientInfo: { name: 'playout', title: 'Playout', version: '0.1.0' },
          capabilities: { requestedCapabilities: [] },
        },
        STARTUP_TIMEOUT_MS,
      );
      if (initialized?.schema?.version !== 1 || typeof initialized?.schema?.fingerprint !== 'string') {
        throw new Error('Muse Code returned an unsupported MSP protocol envelope');
      }
      notify('initialized');

      const started = await command('session/start', {
        workspaceRoot: scratch,
        providerId: 'meta',
        ...(requestedModel ? { modelId: requestedModel } : {}),
        approvalMode: 'denyUnmatched',
      });
      sessionId = started?.session?.sessionId;
      if (typeof sessionId !== 'string' || !sessionId) {
        throw new Error('Muse Code did not return a session ID');
      }
      const reportedModel = typeof started.session?.modelId === 'string' ? started.session.modelId : undefined;
      emit('status', 'Muse Code session ready');

      const promptText = [opts.system, opts.prompt, 'Do not use tools or ask questions.'].filter(Boolean).join('\n\n');
      const acknowledged = command(
        'turn/start',
        {
          sessionId,
          input: [{ type: 'text', text: promptText }],
          ...(opts.effort ? { reasoningEffort: opts.effort } : {}),
        },
        turnId,
      );
      const outcome = await Promise.race([acknowledged.then(() => turnDone), turnDone]);
      graceful = true;
      emit('text', outcome.text);
      return {
        ok: true,
        text: outcome.text,
        usage: outcome.usage,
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
