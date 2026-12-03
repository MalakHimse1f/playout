// Fake Grok Build (Cursor SDK) worker process for runner tests.
// Speaks T3 Code's CursorAgentSdkWorkerProtocol NDJSON frames over stdio.
import assert from 'node:assert/strict';

if (!process.argv[2]) process.exit(0);

const [mode] = process.argv.slice(2);
assert.equal(process.env.CURSOR_API_KEY, undefined);
assert.ok(process.env.CURSOR_CONFIG_DIR);

const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);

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

function handle(req) {
  if (req.type === 'close') {
    send({ type: 'response', id: req.id, ok: true, result: null });
    process.exit(0);
  }

  if (req.type === 'cancelTextGenerate') {
    return send({ type: 'response', id: req.id, ok: true, result: null });
  }

  if (req.type === 'textGenerate') {
    assert.equal(req.apiKey, 'fake-cursor-key');
    assert.equal(req.prompt, 'system\n\nprompt');
    assert.equal(req.cwd, process.cwd());
    assert.ok(req.stateRoot && req.stateRoot !== req.cwd);

    if (mode === 'hang') return;
    if (mode === 'crash') {
      process.stderr.write('worker crashed\n');
      process.exit(3);
    }
    if (mode === 'auth-error') {
      return send({
        type: 'response',
        id: req.id,
        ok: false,
        error: { method: 'textGenerate.send', cause: { name: 'AuthenticationError', message: 'bad token', status: 401, sdkErrorKind: 'AuthenticationError' } },
      });
    }
    if (mode === 'rate-limit') {
      return send({
        type: 'response',
        id: req.id,
        ok: true,
        result: { id: 'run-1', status: 'error', error: { message: 'quota', code: 'PRO_USER_USAGE_LIMIT' } },
      });
    }
    if (mode === 'empty') {
      return send({
        type: 'response',
        id: req.id,
        ok: true,
        result: { id: 'run-1', status: 'finished', result: '   ' },
      });
    }
    return send({
      type: 'response',
      id: req.id,
      ok: true,
      result: {
        id: 'run-1',
        status: 'finished',
        result: JSON.stringify({ model: req.model }),
        model: { id: req.model.id === 'default' ? 'composer-2' : req.model.id },
        usage: {
          inputTokens: 40,
          outputTokens: 12,
          cacheReadTokens: 20,
          cacheWriteTokens: 10,
          reasoningTokens: 4,
          totalTokens: 82,
        },
      },
    });
  }
}
