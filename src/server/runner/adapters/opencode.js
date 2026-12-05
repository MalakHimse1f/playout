// Ported from T3 Code (MIT) 7b7ca65f9a, provider-opencode: OpenCodeRuntime.ts, textGeneration.ts,
// v2/OpenCode2Client.ts and v2/textGeneration.ts. See THIRD_PARTY_NOTICES.md.
import { randomBytes } from 'node:crypto';
import net from 'node:net';
import path from 'node:path';
import { Readable } from 'node:stream';
import { createInterface } from 'node:readline';

import { count, emptyUsage, withoutEnv, withTempDir, withTotal } from '../lib/execute.js';
import { killTree, readLines, spawnCommand, whenDone } from '../lib/proc.js';
import { SESSION_DEFAULT } from '../t3/drivers.js';

const host = '127.0.0.1';

async function localPort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, host, resolve);
  });
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

// Starts `opencode serve` on a fresh port and waits until it listens there.
// Throws an error with inUse set when opencode reports that the port was already taken.
async function serve(command, scratch, password, signal) {
  const port = await localPort();
  signal.throwIfAborted();
  const url = 'http://' + host + ':' + port;
  const child = spawnCommand(command, ['serve', '--hostname=' + host, '--port=' + port], {
    cwd: scratch, env: environment(scratch, password),
  });
  const life = new AbortController();
  const abort = () => life.abort(signal.reason);
  signal.addEventListener('abort', abort, { once: true });
  if (signal.aborted) abort();
  child.stdin.on('error', () => {});
  child.stdin.end();
  let log = '';
  const note = (text) => { log = (log + text).slice(-4096); };
  child.stderr.on('data', note);
  const closed = new Promise((resolve) => whenDone(child, resolve));
  child.on('error', () => life.abort(new Error('OpenCode server could not start')));
  child.on('exit', () => life.abort(new Error('OpenCode server exited before the prompt finished')));
  const startup = AbortSignal.any([life.signal, AbortSignal.timeout(30_000)]);
  const stop = async () => {
    signal.removeEventListener('abort', abort);
    await killTree(child);
    await closed;
  };
  try {
    await new Promise((resolve, reject) => {
      const fail = () => reject(startup.reason);
      if (startup.aborted) return fail();
      startup.addEventListener('abort', fail, { once: true });
      readLines(child.stdout, (line) => {
        note(line + '\n');
        const reported = /server listening on\s+(https?:\/\/[^\s]+)/i.exec(line)?.[1];
        if (reported === url || reported === url + '/') {
          startup.removeEventListener('abort', fail);
          resolve();
        }
      }, () => life.abort(new Error('OpenCode server wrote an oversized log line')));
    });
    return { url, life, startup, stop };
  } catch (error) {
    await stop();
    if (!signal.aborted && /EADDRINUSE|address already in use|port \d+ in use/i.test(log)) error.inUse = true;
    throw error;
  }
}

function environment(scratch, password) {
  const settings = {
    OPENCODE_SERVER_USERNAME: 'opencode',
    OPENCODE_SERVER_PASSWORD: password,
    OPENCODE_PASSWORD: password,
    OPENCODE_CONFIG_DIR: path.join(scratch, 'config'),
    OPENCODE_CONFIG_CONTENT: '{"autoupdate":false}',
    OPENCODE_DISABLE_PROJECT_CONFIG: '1',
    OPENCODE_DISABLE_CLAUDE_CODE: '1',
    OPENCODE_DISABLE_DEFAULT_PLUGINS: '1',
    OPENCODE_DISABLE_AUTOUPDATE: '1',
    XDG_CONFIG_HOME: path.join(scratch, 'config'),
    XDG_DATA_HOME: path.join(scratch, 'data'),
    XDG_STATE_HOME: path.join(scratch, 'state'),
    XDG_CACHE_HOME: path.join(scratch, 'cache'),
    HOME: scratch,
    USERPROFILE: scratch,
    APPDATA: path.join(scratch, 'appdata'),
    LOCALAPPDATA: path.join(scratch, 'local'),
  };
  return { ...withoutEnv(process.env, [...Object.keys(settings), 'OPENCODE_CONFIG', 'OPENCODE_PERMISSION']), ...settings };
}

function addUsage(usage, tokens = {}) {
  usage.input += count(tokens.input);
  usage.output += count(tokens.output) + count(tokens.reasoning);
  usage.reasoning += count(tokens.reasoning);
  usage.cache_read += count(tokens.cache?.read);
  usage.cache_write += count(tokens.cache?.write);
}

async function promptV1(request, cwd, model, { effort, system, prompt }) {
  const requestIn = (pathname, method, body, signal) =>
    request(pathname + '?' + new URLSearchParams({ directory: cwd }), method, body, signal);
  const session = await requestIn('/session', 'POST', {
    title: 'Playout',
    permission: [{ permission: '*', pattern: '*', action: 'deny' }],
  });
  if (typeof session?.id !== 'string' || !session.id) throw new Error('OpenCode did not return a session ID');
  const route = '/session/' + encodeURIComponent(session.id);
  try {
    const result = await requestIn(route + '/message', 'POST', {
      ...(model ? { model: { providerID: model[1], modelID: model[2] } } : {}),
      ...(effort ? { variant: effort } : {}),
      ...(system ? { system } : {}),
      parts: [{ type: 'text', text: prompt }],
    });
    const info = result?.info;
    if (info?.error || info?.role !== 'assistant') {
      throw new Error(info?.error?.name === 'ProviderAuthError' ? 'OpenCode model authentication failed' : 'OpenCode prompt failed');
    }
    const usage = emptyUsage();
    addUsage(usage, info.tokens);
    return {
      text: (result.parts ?? []).filter((part) => part.type === 'text').map((part) => part.text).join('\n'),
      usage: withTotal(usage),
      model: info.providerID && info.modelID ? info.providerID + '/' + info.modelID : undefined,
      cost_usd: Number.isFinite(info.cost) ? info.cost : null,
    };
  } finally {
    await requestIn(route, 'DELETE', undefined, AbortSignal.timeout(1000)).catch(() => {});
  }
}

async function promptV2(request, cwd, model, { effort, system, prompt }, signal) {
  const stream = await request('/api/event', 'GET', undefined, signal, true);
  const input = Readable.fromWeb(stream.body);
  const lines = createInterface({ input, crlfDelay: Infinity });
  const events = lines[Symbol.asyncIterator]();
  let route;
  try {
    const session = await request('/api/session', 'POST', {
      title: 'Playout',
      location: { directory: cwd },
      ...(model ? { model: { providerID: model[1], id: model[2], ...(effort ? { variant: effort } : {}) } } : {}),
      permissions: [{ action: '*', resource: '*', effect: 'deny' }],
    });
    if (typeof session?.data?.id !== 'string' || !session.data.id) throw new Error('OpenCode did not return a session ID');
    const id = session.data.id;
    route = '/api/session/' + encodeURIComponent(id);
    await request(route + '/prompt', 'POST', { text: [system, prompt].filter(Boolean).join('\n\n') });
    const texts = new Map();
    const usage = emptyUsage();
    let reportedModel;
    for await (const line of events) {
      if (!line.startsWith('data:')) continue;
      const { type, data } = JSON.parse(line.slice(5));
      if (data?.sessionID !== id) continue;
      if (type === 'session.text.ended') texts.set(data.assistantMessageID + ':' + data.ordinal, data.text);
      if (type === 'session.step.started' && data.model?.providerID && data.model.id) {
        reportedModel = data.model.providerID + '/' + data.model.id;
      }
      if (type === 'session.step.ended' || type === 'session.step.failed') addUsage(usage, data.tokens);
      if (type === 'permission.asked') {
        await request(route + '/permission/' + encodeURIComponent(data.id) + '/reply', 'POST', { decision: 'reject' });
      }
      if (type === 'session.execution.succeeded') {
        return { text: [...texts.values()].join('\n'), usage: withTotal(usage), model: reportedModel };
      }
      if (type === 'session.execution.failed' || type === 'session.execution.interrupted') {
        throw new Error('OpenCode ' + type.split('.').at(-1) + ' the prompt');
      }
    }
    throw new Error('OpenCode event stream ended before the prompt completed');
  } finally {
    lines.close();
    input.destroy();
    if (route) await request(route, 'DELETE', undefined, AbortSignal.timeout(1000)).catch(() => {});
  }
}

export async function openCodeAdapter(opts, install, { signal, emit }) {
  if (opts.tools !== 'none') return { ok: false, error: 'OpenCode supports only the none tool level in Playout' };
  const requested = opts.model && !SESSION_DEFAULT.has(opts.model);
  const model = requested ? /^([^/]+)\/(.+)$/.exec(opts.model) : null;
  if (requested && !model) return { ok: false, error: 'OpenCode models must use provider/model format' };

  return withTempDir(async (scratch) => {
    const password = randomBytes(32).toString('base64url');
    // ponytail: localPort closes its probe before opencode binds, so another process can take the port in between.
    // Retry with a fresh port, but only when opencode says the address is in use.
    let server;
    for (let attempt = 1; !server; attempt++) {
      try {
        server = await serve(install.command, scratch, password, signal);
      } catch (error) {
        if (!error.inUse || attempt === 3) throw error;
      }
    }
    const { url, life, startup, stop } = server;
    try {
      const authorization = 'Basic ' + Buffer.from('opencode:' + password).toString('base64');
      async function request(route, method, body, requestSignal = life.signal, raw = false) {
        const response = await fetch(url + route, {
          method, signal: requestSignal, redirect: 'error',
          headers: { authorization, ...(body ? { 'content-type': 'application/json' } : {}) },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
        if (raw && response.ok) return response;
        if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
          await response.body?.cancel();
          throw new Error('OpenCode ' + method + ' returned HTTP ' + response.status + ' or an unsupported response');
        }
        return response.json();
      }
      const server = await request('/api/info', 'GET', undefined, startup).catch(() => null);
      const v2 = /^2\./.test(server?.data?.version ?? server?.version ?? '');
      if (!v2) {
        const health = await request('/global/health', 'GET', undefined, startup);
        if (!/^1\./.test(health?.version ?? '') || health.healthy !== true) throw new Error('Unsupported OpenCode server version');
      }
      emit('status', 'OpenCode server ready');
      const result = v2
        ? await promptV2(request, scratch, model, opts, life.signal)
        : await promptV1(request, scratch, model, opts);
      if (!result.text.trim()) throw new Error('OpenCode returned no text');
      emit('text', result.text);
      return { ...result, ok: true, turns: 1, stop: 'completed' };
    } finally {
      await stop();
    }
  });
}
