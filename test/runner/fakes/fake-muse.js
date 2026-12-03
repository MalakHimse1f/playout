// Fake Muse Code MSP server for runner tests. Speaks MSP JSON-RPC 2.0 NDJSON over stdio.
import assert from 'node:assert/strict';

if (!process.argv[2]) process.exit(0);

const [mode, ...args] = process.argv.slice(2);
assert.deepEqual(args, ['serve', '--disable-shell', '--disable-write']);
assert.equal(process.env.META_API_KEY, undefined);
assert.equal(process.env.MUSE_NO_AUTO_UPDATE, '1');

const send = (frame) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...frame })}\n`);
let initialized = false;
let sessionId = null;
let overloadAttempts = 0;

let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  let newline;
  while ((newline = buffer.indexOf('\n')) !== -1) {
    const line = buffer.slice(0, newline).replace(/\r$/, '');
    buffer = buffer.slice(newline + 1);
    if (!line) continue;
    handle(JSON.parse(line));
  }
});

function handle(frame) {
  assert.equal(frame.jsonrpc, '2.0');

  if (frame.method === 'initialize') {
    assert.deepEqual(frame.params.capabilities, { requestedCapabilities: [] });
    if (mode === 'bad-schema') {
      return send({ id: frame.id, result: { schema: { version: 99, fingerprint: 'bad' } } });
    }
    return send({
      id: frame.id,
      result: {
        schema: { version: 1, fingerprint: 'test-fingerprint' },
        grantedCapabilities: [],
      },
    });
  }

  if (frame.method === 'initialized') {
    initialized = true;
    return;
  }

  if (frame.method === 'session/start') {
    assert.equal(initialized, true);
    assert.equal(frame.params.providerId, 'meta');
    assert.equal(frame.params.approvalMode, 'denyUnmatched');
    assert.equal(frame.params.workspaceRoot, process.cwd());
    assert.equal(typeof frame.params.commandId, 'string');
    if (mode === 'overload-once' && overloadAttempts === 0) {
      overloadAttempts += 1;
      return send({
        id: frame.id,
        error: { code: -32001, message: 'busy', data: { kind: 'overloaded', retryable: true } },
      });
    }
    sessionId = 'muse-sess-1';
    return send({
      id: frame.id,
      result: { session: { sessionId, modelId: frame.params.modelId ?? 'muse-default' } },
    });
  }

  if (frame.method === 'turn/start') {
    assert.equal(frame.params.sessionId, sessionId);
    const turnId = frame.params.commandId;
    assert.equal(typeof turnId, 'string');
    const text = frame.params.input?.[0]?.text ?? '';
    assert.match(text, /system\n\nprompt\n\nDo not use tools or ask questions\./);
    if (mode === 'hang') {
      return send({ id: frame.id, result: { turnId, commandId: turnId } });
    }
    if (mode === 'crash') {
      process.stderr.write('muse boom\n');
      process.exit(1);
    }
    if (mode === 'approval') {
      send({ id: frame.id, result: { turnId, commandId: turnId } });
      return send({
        method: 'approval/requested',
        params: {
          sessionId,
          approvalId: 'apr-1',
          currentRequirementId: { approvalId: 'apr-1', sourceIndex: 0 },
          availableChoices: [{ choiceId: 'deny-1', decision: 'denied' }],
        },
      });
    }
    if (mode === 'user-input') {
      send({ id: frame.id, result: { turnId, commandId: turnId } });
      return send({
        method: 'userInput/requested',
        params: { sessionId, userInputId: 'ui-1' },
      });
    }
    if (mode === 'auth-required') {
      send({ id: frame.id, result: { turnId, commandId: turnId } });
      return send({
        method: 'turn/completed',
        params: { sessionId, turnId, terminal: 'failed', error: { kind: 'authRequired', message: 'not logged in' } },
      });
    }
    if (mode === 'quota') {
      send({ id: frame.id, result: { turnId, commandId: turnId } });
      return send({
        method: 'turn/completed',
        params: { sessionId, turnId, terminal: 'failed', error: { kind: 'modelError', message: 'limit', quota: { resetsAtMs: 123 } } },
      });
    }
    if (mode === 'truncated') {
      send({ id: frame.id, result: { turnId, commandId: turnId } });
      send({
        method: 'item/completed',
        params: { sessionId, item: { itemId: 'm1', kind: 'agentMessage', revision: 1, turnId, text: 'cut off', truncated: true } },
      });
      return send({ method: 'turn/completed', params: { sessionId, turnId, terminal: 'completed' } });
    }

    // Notifications may arrive before turn/start ack; test out-of-order revisions and retracted items.
    send({
      method: 'item/updated',
      params: { sessionId, item: { itemId: 'm1', kind: 'agentMessage', revision: 2, turnId, text: JSON.stringify({ effort: frame.params.reasoningEffort ?? null }) } },
    });
    send({
      method: 'item/updated',
      params: { sessionId, item: { itemId: 'm1', kind: 'agentMessage', revision: 1, turnId, text: 'stale' } },
    });
    send({
      method: 'item/completed',
      params: { sessionId, item: { itemId: 'm2', kind: 'agentMessage', revision: 1, turnId, text: 'retracted', retracted: true } },
    });
    send({
      method: 'turn/completed',
      params: {
        sessionId,
        turnId,
        terminal: 'completed',
        usage: {
          inputTokens: 70,
          outputTokens: 12,
          cachedTokens: 20,
          cacheReadTokens: 20,
          cacheWriteTokens: 10,
          reasoningTokens: 4,
        },
      },
    });
    return send({ id: frame.id, result: { turnId, commandId: turnId } });
  }

  if (frame.method === 'approval/decide' || frame.method === 'userInput/cancel') {
    return send({ id: frame.id, result: { commandId: frame.params.commandId } });
  }

  return send({ id: frame.id, result: {} });
}
