// Fake Pi RPC process for runner tests. Speaks Pi's LF-delimited JSONL RPC protocol over stdio.
import assert from 'node:assert/strict';

if (!process.argv[2]) process.exit(0);

const [mode, ...args] = process.argv.slice(2);
assert.deepEqual(args, ['--mode', 'rpc', '--no-session', '--offline', '--no-extensions', '--no-tools']);
assert.equal(process.env.T3_MCP_URL, undefined);
assert.equal(process.env.T3_MCP_BEARER_TOKEN, undefined);
assert.equal(process.env.T3_PI_MCP_EXTENSION_PATH, undefined);
assert.equal(process.env.T3_PI_RUNTIME_MODE, undefined);

const send = (record) => process.stdout.write(`${JSON.stringify(record)}\n`);
let selectedModel = null;
let selectedThinking = null;
let uiCancelled = false;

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

function handle(record) {
  const response = { type: 'response', id: record.id, command: record.type };

  if (record.type === 'extension_ui_response') {
    uiCancelled = record.cancelled === true;
    return;
  }

  if (record.type === 'get_available_models') {
    return send({
      ...response,
      success: true,
      data: {
        models: [
          { provider: 'openrouter', id: 'openai/gpt-5' },
          { provider: 'anthropic', id: 'claude-sonnet-5-5' },
        ],
      },
    });
  }

  if (record.type === 'set_model') {
    if (mode === 'bad-model') {
      return send({ ...response, success: false, error: `Model not found: ${record.provider}/${record.modelId}` });
    }
    selectedModel = `${record.provider}/${record.modelId}`;
    return send({ ...response, success: true });
  }

  if (record.type === 'set_thinking_level') {
    if (mode === 'reject-thinking') {
      return send({ ...response, success: false, error: 'Unsupported thinking level' });
    }
    selectedThinking = record.level;
    return send({ ...response, success: true });
  }

  if (record.type === 'prompt') {
    assert.equal(record.message, 'system\n\nprompt');
    send({ ...response, success: true });
    if (mode === 'hang') return;
    if (mode === 'crash') {
      process.stderr.write('fatal pi crash\n');
      process.exit(2);
    }
    if (mode === 'provider-error') {
      send({
        type: 'message_end',
        message: {
          role: 'assistant',
          provider: 'anthropic',
          model: 'claude-sonnet-5-5',
          stopReason: 'error',
          errorMessage: '429 rate limited Bearer sk-secret-token-should-not-leak',
        },
      });
      return send({ type: 'agent_settled' });
    }
    if (mode === 'ui-confirm') {
      send({ type: 'extension_ui_request', id: 'ui-1', method: 'confirm', title: 'Allow?' });
      setTimeout(() => {
        send({
          type: 'message_end',
          message: {
            role: 'assistant',
            provider: 'anthropic',
            model: 'claude-sonnet-5-5',
            stopReason: 'stop',
            usage: { input: 10, output: 4, cacheRead: 2, cacheWrite: 1, reasoning: 1 },
          },
        });
        send({ type: 'agent_settled' });
      }, 25);
      return;
    }
    // Retry then succeed: first error is cleared by later assistant message.
    if (mode === 'retry-ok') {
      send({
        type: 'message_end',
        message: { role: 'assistant', stopReason: 'error', errorMessage: '503 temporary' },
      });
    }
    send({
      type: 'message_end',
      message: {
        role: 'assistant',
        provider: selectedModel ? selectedModel.split('/')[0] : 'anthropic',
        model: selectedModel ? selectedModel.slice(selectedModel.indexOf('/') + 1) : 'claude-sonnet-5-5',
        stopReason: 'stop',
        usage: {
          input: 40,
          output: 8,
          cacheRead: 20,
          cacheWrite: 10,
          reasoning: 3,
          cost: { total: 0.0125 },
        },
      },
    });
    return send({ type: 'agent_settled' });
  }

  if (record.type === 'get_last_assistant_text') {
    const text = mode === 'ui-confirm'
      ? `cancelled=${uiCancelled}`
      : JSON.stringify({ model: selectedModel, thinking: selectedThinking });
    return send({ ...response, success: true, data: { text } });
  }

  return send({ ...response, success: true });
}
