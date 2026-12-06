// Shared by the HTTP tests. It holds no tests of its own.
import fs from 'node:fs';
import http from 'node:http';

import { startServer } from '../../src/server/http.js';
import { runPipeline } from '../../src/server/pipeline.js';
import { addProject } from '../../src/server/store.js';
import { fakeAgent, fakeSheets, makeFeature, outputs, ownHome } from '../server/helpers.js';

export const VISITOR_ADDRESS = '192.168.1.44';

/** One request. `remote` stands in for the address the request comes from. */
// A settings write names the revision it was read at (docs/REPOSITORY-FORMAT.md section 6): a test that sends none
// reads it first, as a client does. `noBase: true` sends the write exactly as given.
const SETTINGS_WRITE = /^\/api\/projects\/([^/]+)\/(?:files\/.+|setup\/apply)$/;
export async function call(server, method, path, options = {}) {
  const { body, noBase } = options;
  const write = SETTINGS_WRITE.exec(path);
  if (write && (method === 'PUT' || method === 'POST') && !noBase && body && typeof body === 'object' && !Array.isArray(body) && !('base' in body) && body.preview !== true) {
    const read = await send(server, 'GET', `/api/projects/${write[1]}`, { remote: options.remote, cookie: options.cookie });
    if (read.json?.revision) options = { ...options, body: { ...body, base: read.json.revision } };
  }
  // A feature edit names the revision it was based on (section 6): a test that does not say otherwise edits the one
  // on disk now. Comments and replies overwrite nothing and go without one.
  const op = OP_WRITE.exec(path);
  if (op && method === 'POST' && !noBase && body && typeof body === 'object' && !('base' in body) && !['comment', 'reply'].includes(body.op)) {
    const read = await send(server, 'GET', op[1], { remote: options.remote, cookie: options.cookie });
    if (read.json?.revision) options = { ...options, body: { ...body, base: read.json.revision } };
  }
  // A kit trial on a feature is based on the feature's revision too.
  const trial = TRIAL.exec(path);
  if (trial && method === 'POST' && !noBase && body && typeof body.feature === 'string' && !('base' in body)) {
    const read = await send(server, 'GET', `${trial[1]}/features/${body.feature}`, { remote: options.remote, cookie: options.cookie });
    if (read.json?.revision) options = { ...options, body: { ...body, base: read.json.revision } };
  }
  // A playbook proposal, its apply and a role change name the revision they were based on.
  const playbook = PLAYBOOK_WRITE.exec(path);
  if (playbook && method === 'POST' && !noBase && body && typeof body === 'object' && !('base' in body)) {
    const url = playbook[2] === 'roles' ? `${playbook[1]}/playbook/roles` : playbook[1];
    const read = await send(server, 'GET', url, { remote: options.remote, cookie: options.cookie });
    if (read.json?.revision) options = { ...options, body: { ...body, base: read.json.revision } };
  }
  return send(server, method, path, options);
}
const PLAYBOOK_WRITE = /^(\/api\/projects\/[^/]+)\/playbook\/(import|proposals|proposals\/[^/]+\/apply|roles)$/;
const TRIAL = /^(\/api\/projects\/[^/]+)\/kits\/.+\/trial$/;
const OP_WRITE = /^(\/api\/projects\/[^/]+\/features\/[^/]+)\/(?:op|reports\/[^/]+|corrections|gaps)$/;

function send(server, method, path, { body, raw, headers = {}, remote, cookie } = {}) {
  const { port } = server;
  const payload = raw ?? (body === undefined ? null : JSON.stringify(body));
  const sent = {
    host: remote ? `192.168.1.10:${port}` : `127.0.0.1:${port}`,
    ...(payload === null ? {} : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) }),
    ...(remote ? { 'x-test-remote': remote } : {}),
    ...(cookie ? { cookie } : {}),
    ...headers,
  };
  for (const [name, value] of Object.entries(sent)) if (value === undefined) delete sent[name];
  return new Promise((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port, method, path, headers: sent, agent: false }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => {
        const buffer = Buffer.concat(chunks);
        const text = buffer.toString('utf8');
        let json;
        try {
          json = JSON.parse(text);
        } catch {
          json = undefined;
        }
        const set = response.headers['set-cookie']?.[0];
        resolve({ status: response.statusCode, headers: response.headers, text, json, buffer, cookie: set?.split(';')[0], setCookie: set });
      });
    });
    request.on('error', reject);
    request.end(payload ?? undefined);
  });
}

/** Subscribes to /api/events and collects what arrives. */
export function listen(t, server, query = '', { remote, cookie } = {}) {
  const events = [];
  const waiting = new Set();
  const state = { status: 0, closed: false };
  const headers = { host: remote ? `192.168.1.10:${server.port}` : `127.0.0.1:${server.port}`, ...(remote ? { 'x-test-remote': remote } : {}), ...(cookie ? { cookie } : {}) };
  const wake = () => waiting.forEach((check) => check());
  let request;
  const opened = new Promise((resolve, reject) => {
    request = http.get({ host: '127.0.0.1', port: server.port, path: `/api/events${query}`, headers, agent: false }, (response) => {
      state.status = response.statusCode;
      state.type = response.headers['content-type'];
      let rest = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => {
        rest += chunk;
        for (let end = rest.indexOf('\n\n'); end !== -1; end = rest.indexOf('\n\n')) {
          const block = rest.slice(0, end);
          rest = rest.slice(end + 2);
          const name = /^event: (.*)$/m.exec(block)?.[1];
          const data = /^data: (.*)$/m.exec(block)?.[1];
          if (name) events.push({ event: name, data: JSON.parse(data) });
        }
        wake();
      });
      response.on('close', () => {
        state.closed = true;
        wake();
      });
      resolve();
    });
    request.on('error', (error) => (state.status ? null : reject(error)));
  });
  t.after(() => request.destroy());
  const until = (predicate, what = 'an event', ms = HANG_MS) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiting.delete(check);
        reject(new Error(`timed out after ${ms} ms waiting for ${what}; got ${JSON.stringify(events).slice(0, 2000)}`));
      }, ms);
      const check = () => {
        const found = predicate(events, state);
        if (!found) return;
        clearTimeout(timer);
        waiting.delete(check);
        resolve(found);
      };
      waiting.add(check);
      check();
    });
  return { events, state, opened, until, close: () => request.destroy() };
}

// How long a wait on an event may take before the test is called hung. Not a measure of speed: an event comes in
// milliseconds on an idle Mac and in seconds on a loaded one, and a wait ends as soon as it comes.
const HANG_MS = 30_000;

/**
 * Waits until the server is watching a folder, by making a change that is not the one under test until the page is
 * told of it. The system starts watching a moment after the server asks it to, with no word when it has, and a change
 * made before then is never seen: on a busy Mac that moment can come after a test's first change. The change under
 * test is then made once, and must be told without a second try. Each try waits twice as long as the one before.
 */
export async function watching(stream, change, predicate, what) {
  const end = Date.now() + HANG_MS;
  for (let ms = 500; ; ms = Math.min(ms * 2, 8000)) {
    change();
    try {
      return await stream.until(predicate, what, Math.max(1, Math.min(ms, end - Date.now())));
    } catch (error) {
      if (Date.now() >= end) throw error;
    }
  }
}

/**
 * Waits until a job has ended and returns it. PL-211: the wait is bounded by time (HANG_MS), not by a count of polls.
 * 500 polls 10 ms apart gave up after about 5 s on a Mac (10 s on Windows, whose timers tick every 15.6 ms), less than
 * a build in a real repository (some 95 git processes) takes on a loaded machine, and the poll then left the build
 * running past its test. Each poll is a request the same process answers, so the polls back off rather than compete
 * with the job they wait for.
 */
export async function finished(server, id) {
  const end = Date.now() + HANG_MS;
  for (let ms = 10; ; ms = Math.min(ms * 2, 100)) {
    const { json } = await call(server, 'GET', `/api/jobs/${id}`);
    if (json.state !== 'running') return json;
    if (Date.now() >= end) throw new Error(`job ${id} did not end within ${HANG_MS} ms`);
    await new Promise((resolve) => setTimeout(resolve, ms));
  }
}

/**
 * Marks one work order done, as a person does after building it outside Playout: the slice then has a build, which a
 * review needs (PL-135). Returns the order's id.
 */
export async function builtOutside(server, base) {
  const { record } = (await call(server, 'GET', base)).json;
  const orders = record.stage.plan.orders;
  const id = (orders.find((o) => !o.waits?.length) ?? orders[0]).id;
  const done = await call(server, 'POST', `${base}/op`, { body: { op: 'setOrderState', args: [id, 'done'] } });
  if (done.status !== 200) throw new Error(done.text);
  return id;
}

const kit = JSON.parse(fs.readFileSync(new URL('../../kits/components/swiftui.json', import.meta.url), 'utf8'));

/** A `ground` reply that keeps every entry of the real component kit, as the checks require. */
export const ground = {
  ...outputs.ground,
  catalog: kit.catalog.map(({ node, name, built_with }) => ({ node, name, built_with, kind: 'sdk', footing: 'assumed' })),
};

/** A `layout` reply whose fixture names the weekday of its day, as the checks require. */
export const layout = { ...outputs.layout, fixture: { ...outputs.layout.fixture, today: '2026-12-03', weekday: 'Thursday' } };

export const interactive = {
  ask: {
    answer: 'Yes, as a widget.',
    per_target: ['iphone', 'duo'].map((target) => ({ target, name: 'WidgetKit widget', exists: true, shows: 'Today', taps: 'Opens the app', updates: 'Timeline', needs: ['Widget extension'] })),
    adds: [], sources: [], footing: 'assumed', notes: [],
  },
  draft: { question: '', versions: [{ id: 'v1', name: 'Daily only', kind: 'other-option', pick: 'daily', why: 'They asked for less.' }], notes: [] },
  setup: {
    reply: 'I will switch the unit to points.',
    changes: [
      { file: 'playout.json', why: 'The team estimates in points.', find: '"unit": "days"', replace: '"unit": "points"' },
      { file: 'playout.json', why: 'Points represent relative effort.', find: '"basis": "one piece of work"', replace: '"basis": "Points represent relative effort."' },
    ],
    refused: [], notes: [],
  },
};

export async function serve(t, { deps = {}, ...options } = {}) {
  ownHome(t); // no test reaches the real home, and no two share the seats kept there
  const printed = [];
  const opened = [];
  const server = await startServer({
    ...options,
    port: 0, // the OS picks a free one, so a test never meets another Playout or test run on a fixed port
    deps: {
      print: (line) => printed.push(line),
      openUrl: (url) => opened.push(url),
      remoteAddress: (req) => req.headers['x-test-remote'] ?? req.socket.remoteAddress,
      detectProviders: async () => [{ id: 'claude', available: true }],
      packages: [],
      ...deps,
    },
  });
  t.after(() => server.close());
  server.port = Number(new URL(server.url).port);
  server.printed = printed;
  server.opened = opened;
  return server;
}

/**
 * A canned Ask answer, given for the devices the feature ships to: the prompt's `targets` block lists them, and an
 * answer covers each of them once, in that order. A device the canned answer leaves out copies its first entry.
 * Takes what a fake agent's script takes for a stage: a value, a list taken one per call, or a function.
 */
export function askFor(script) {
  const fit = (value, opts) => {
    // A whole agent result carries the answer as its text.
    if (value?.ok && typeof value.text === 'string' && value.text.startsWith('{')) {
      return { ...value, text: JSON.stringify(fit(JSON.parse(value.text), opts)) };
    }
    if (!value || typeof value !== 'object' || !Array.isArray(value.per_target)) return value;
    const listed = /^## targets\n(.*)$/m.exec(opts.prompt ?? '')?.[1];
    if (!listed) return value;
    const ids = JSON.parse(listed).map((t) => t.id ?? t);
    const line = (id) => value.per_target.find((x) => x.target === id) ?? { ...value.per_target[0], target: id };
    return { ...value, per_target: ids.map(line) };
  };
  if (script === undefined) return undefined;
  let calls = 0;
  return async (opts) => {
    const next = Array.isArray(script) ? script[Math.min(calls, script.length - 1)] : script;
    calls++;
    return fit(typeof next === 'function' ? await next(opts) : next, opts);
  };
}

/**
 * A server with one registered project and one feature. `ready` runs the pipeline first, so that the
 * record holds every stage.
 */
export async function world(t, { ready = false, script = {}, share = false, over, files, deps = {}, sub } = {}) {
  const asks = { ...interactive, ...script };
  const feature = await makeFeature(t, { script: { ground, layout, ...asks, ask: askFor(asks.ask) }, over, files, sub });
  addProject(feature.dir);
  if (ready) {
    const result = await runPipeline(feature.open(), { auto: true });
    if (!result.ok) throw new Error(result.stopped.why);
  }
  const server = await serve(t, { share, deps: { ...feature.deps, ...deps } });
  const projects = await call(server, 'GET', '/api/projects');
  const p = projects.json[0].id;
  return { ...feature, server, p, f: feature.id, base: `/api/projects/${p}/features/${feature.id}` };
}

export const keyOf = (server) => new URL(server.shareUrl).searchParams.get('key');

/** Signs a visitor in from another machine and returns their cookie. */
export async function join(server, { name = 'Vera', seat = 'engineering' } = {}) {
  const response = await call(server, 'POST', '/api/join', { remote: VISITOR_ADDRESS, body: { key: keyOf(server), name, seat } });
  if (response.status !== 200) throw new Error(`join failed: ${response.status} ${response.text}`);
  return response.cookie;
}

export { fakeAgent, fakeSheets, outputs };
