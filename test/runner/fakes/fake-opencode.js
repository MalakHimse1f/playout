import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

if (!process.argv[2]) process.exit(0);

const args = process.argv.slice(2);
const mode = args.shift();
const port = Number(args[2]?.split('=')[1]);
assert.deepEqual(args, ['serve', '--hostname=127.0.0.1', '--port=' + port]);
assert.equal(process.cwd(), process.env.XDG_DATA_HOME && path.dirname(process.env.XDG_DATA_HOME));
assert.equal(process.env.OPENCODE_DISABLE_PROJECT_CONFIG, '1');
assert.equal(process.env.OPENCODE_CONFIG, undefined);
assert.equal(process.env.OPENCODE_PERMISSION, undefined);
assert.ok(process.env.OPENCODE_PASSWORD);
assert.equal(process.env.OPENCODE_PASSWORD, process.env.OPENCODE_SERVER_PASSWORD);

// "busy": the first start finds its port taken, as when another process grabs it after Playout picked it.
if (mode === 'busy' && !fs.existsSync('busy')) {
  fs.writeFileSync('busy', '');
  console.error('error: Failed to start server. Is port ' + port + ' in use?\n code: "EADDRINUSE"');
  process.exit(1);
}

let events;
const usage = { input: 40, output: 5, reasoning: 3, cache: { read: 20, write: 10 } };
const on = (res, object, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(object));
const event = (type, extra) => events.write('data: ' + JSON.stringify({ type, data: { sessionID: 'sid', ...extra } }) + '\n\n');
const server = http.createServer(async (req, res) => {
  assert.equal(req.headers.authorization, 'Basic ' + Buffer.from('opencode:' + process.env.OPENCODE_PASSWORD).toString('base64'));
  const endpoint = new URL(req.url, 'http://127.0.0.1');
  const route = endpoint.pathname;
  let input = '';
  for await (const chunk of req) input += chunk;
  const body = input && JSON.parse(input);
  if (route === '/api/info') return mode === 'v2' ? on(res, { data: { version: '2.1.0' } }) : on(res, {}, 404);
  if (route === '/global/health') return on(res, { healthy: true, version: '1.12.0' });
  if (route === '/session') {
    assert.equal(endpoint.searchParams.get('directory'), process.cwd());
    assert.deepEqual(body.permission, [{ permission: '*', pattern: '*', action: 'deny' }]);
    return on(res, { id: 'sid' });
  }
  if (route === '/session/sid/message') {
    if (mode === 'hang') return;
    assert.deepEqual(body.model, { providerID: 'example', modelID: 'model' });
    assert.equal(body.variant, 'low');
    assert.equal(body.system, 'system');
    assert.deepEqual(body.parts, [{ type: 'text', text: 'prompt' }]);
    return on(res, { info: { role: 'assistant', providerID: 'example', modelID: 'model', tokens: usage }, parts: [{ type: 'text', text: 'ok' }] });
  }
  if (route === '/api/event') {
    events = res;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write('data: {"type":"server.connected"}\n\n');
    return;
  }
  if (route === '/api/session') {
    assert.ok(events);
    assert.deepEqual(body.location, { directory: process.cwd() });
    assert.deepEqual(body.model, { providerID: 'example', id: 'model', variant: 'low' });
    assert.deepEqual(body.permissions, [{ action: '*', resource: '*', effect: 'deny' }]);
    return on(res, { data: { id: 'sid' } });
  }
  if (route === '/api/session/sid/prompt') {
    assert.equal(body.text, 'system\n\nprompt');
    event('permission.asked', { id: 'perm' });
    return on(res, { data: {} });
  }
  if (route === '/api/session/sid/permission/perm/reply') {
    assert.deepEqual(body, { decision: 'reject' });
    event('session.step.ended', { tokens: usage });
    event('session.text.ended', { assistantMessageID: 'reply', ordinal: 0, text: 'ok' });
    event('session.execution.succeeded', {});
    return on(res, { data: {} });
  }
  if (req.method === 'DELETE') return on(res, true);
  return on(res, {}, 404);
});
server.listen(port, '127.0.0.1', () => console.log('server listening on http://127.0.0.1:' + port));
