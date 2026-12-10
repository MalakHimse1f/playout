import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { startServer } from '../../src/server/http.js';
import { PERMISSIONS, isLoopback, sameKey } from '../../src/server/session.js';
import { outputs, reply, tempDir, write } from '../server/helpers.js';
import { VISITOR_ADDRESS, call, finished, ground, join, keyOf, listen, serve, world } from './helpers.test.js';

const remote = VISITOR_ADDRESS;

test('without --share the server listens on this machine only', async (t) => {
  const server = await serve(t);
  assert.equal(server.host, '127.0.0.1');
  assert.equal(server.shareUrl, undefined);
  await assert.rejects(startServer({ port: 0, host: '0.0.0.0', deps: { print: () => {} } }), /--share/);
  for (const query of ['', '?key=anything']) {
    assert.equal((await call(server, 'GET', `/api/me${query}`, { remote })).status, 401, query);
  }
  assert.equal((await call(server, 'POST', '/api/join', { remote, body: { key: 'x', name: 'V', seat: 'product' } })).status, 403);
});

test('loopback requests must name this machine in Host', async (t) => {
  const server = await serve(t);
  const { port } = server;
  for (const host of [`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`, `LOCALHOST:${port}`]) {
    assert.equal((await call(server, 'GET', '/api/me', { headers: { host } })).status, 200, host);
  }
  for (const host of ['evil.example', `evil.example:${port}`, 'localhost', `localhost:${port + 1}`, `127.0.0.1.evil.example:${port}`, `192.168.1.10:${port}`]) {
    assert.equal((await call(server, 'GET', '/api/me', { headers: { host } })).status, 403, host);
    assert.equal((await call(server, 'GET', '/core/record.js', { headers: { host } })).status, 403, host);
  }
});

test('cross-site writes are refused', async (t) => {
  const { server, p, dir } = await world(t);
  const own = `http://127.0.0.1:${server.port}`;
  const put = (origin) => call(server, 'PUT', `/api/projects/${p}/files/PROJECT.md`, { body: { text: origin }, headers: { origin } });
  for (const origin of ['http://evil.example', 'null', `http://localhost:${server.port}`, 'http://127.0.0.1:1', 'garbage']) {
    assert.equal((await put(origin)).status, 403, origin);
    assert.equal((await call(server, 'POST', '/api/me', { body: { name: 'x', seat: 'lead' }, headers: { origin } })).status, 403, origin);
  }
  assert.doesNotMatch(fs.readFileSync(path.join(dir, '.playout', 'PROJECT.md'), 'utf8'), /evil/);
  assert.equal((await put(own)).status, 200);
});

test('bodies are limited to 2 MB and must be a JSON object', async (t) => {
  const server = await serve(t);
  const big = JSON.stringify({ name: 'x'.repeat(2 * 1024 * 1024), seat: 'lead' });
  const over = await call(server, 'POST', '/api/me', { raw: big });
  assert.equal(over.status, 413);
  const chunked = await call(server, 'POST', '/api/me', { raw: big, headers: { 'transfer-encoding': 'chunked', 'content-length': undefined } }).catch((e) => e);
  assert.equal(chunked.status, 413);
  for (const raw of ['{ nope', '[1]', '"x"', 'null']) {
    const response = await call(server, 'POST', '/api/me', { raw });
    assert.equal(response.status, 400, raw);
    assert.doesNotMatch(response.text, /nope/);
  }
});

test('--share listens on the network and prints one link with a 128-bit key', async (t) => {
  const server = await serve(t, { share: true });
  assert.equal(server.host, '0.0.0.0');
  const key = keyOf(server);
  assert.equal(Buffer.from(key, 'base64url').length, 16);
  assert.equal(server.printed.filter((line) => line.includes(key)).length, 1);
  assert.equal((await call(server, 'GET', '/api/me')).json.share.url, server.shareUrl);
  assert.notEqual(keyOf(await serve(t, { share: true })), key);
});

test('without a key the app itself loads, and nothing of any project does', async (t) => {
  const { server, p, f, dir } = await world(t, { share: true, ready: true });
  const dead = { remote, cookie: 'playout_session=made-up' };
  for (const url of ['/', '/p/abc/f/def?key=wrong', '/web/js/app.js', '/web/css/wire.css', '/core/record.js', '/kits/devices/devices.js']) {
    const response = await call(server, 'GET', url, dead);
    assert.equal(response.status, 200, url);
    assert.equal(response.setCookie, undefined, url);
    assert.ok(!response.text.includes(dir), url);
  }
  assert.match((await call(server, 'GET', '/some/old/link?key=wrong', dead)).text, /<!doctype html>/i);

  const jobId = 'whatever';
  const feature = `/api/projects/${p}/features/${f}`;
  const closed = [
    ['GET', '/api/me'], ['POST', '/api/me'], ['GET', '/api/share'], ['POST', '/api/share'], ['GET', '/api/providers'], ['GET', '/api/kits'],
    ['GET', '/api/projects'], ['POST', '/api/projects'], ['GET', `/api/projects/${p}`], ['PUT', `/api/projects/${p}/files/PROJECT.md`],
    ['GET', `/api/projects/${p}/files/templates/ours.md`], ['PUT', `/api/projects/${p}/files/templates/ours.md`],
    ['POST', `/api/projects/${p}/setup`], ['POST', `/api/projects/${p}/setup/apply`], ['POST', `/api/projects/${p}/features`], ['GET', feature],
    ...['op', 'run', 'ask', 'draft', 'build', 'review', 'export'].map((name) => ['POST', `${feature}/${name}`]),
    ['GET', `/api/jobs/${jobId}`], ['POST', `/api/jobs/${jobId}/stop`], ['GET', '/api/events'], ['GET', '/api/nothing'], ['GET', '/api'],
    ['GET', `/files/${p}/${f}/out/spec.md`], ['GET', `/files/${p}/${f}/record.json`], ['GET', '/files'], ['POST', '/'], ['PUT', '/web/js/app.js'],
  ];
  for (const [method, url] of closed) {
    const response = await call(server, method, url, { ...dead, ...(method === 'GET' ? {} : { body: {} }) });
    assert.equal(response.status, 401, `${method} ${url}`);
  }
  for (const url of ['/web/../../../package.json', '/web/%2e%2e/server/http.js', '/core/..%2fserver%2fhttp.js', '/kits/%5c..%5cpackage.json']) {
    const response = await call(server, 'GET', url, dead);
    assert.ok(response.status >= 400, `${url}: ${response.status}`);
    assert.doesNotMatch(response.text, /createServer|"scripts"/, url);
  }
});

test('a visitor is told the names of folders, never where they are', async (t) => {
  const outside = tempDir(t);
  write(outside, { 'tool.txt': 'x' });
  const detectProviders = async () => [{ id: 'claude', available: true, path: path.join(outside, 'claude.exe'), note: `found in ${outside}` }];
  const { server, p, f, base, dir } = await world(t, { share: true, ready: true, over: { repo: outside }, deps: { detectProviders } });
  const out = path.join(dir, '.playout', 'features', f, 'out');
  write(out, { 'notes.md': `Built in ${dir} and ${dir.replaceAll('\\', '/')}\n`, 'commands.json': JSON.stringify({ cmd: `node x.mjs ${path.join(outside, 'a.json')}` }) });
  const cookie = await join(server);
  const where = [dir, outside, os.homedir()].flatMap((folder) => [folder, folder.replaceAll('\\', '/'), JSON.stringify(folder).slice(1, -1)]).map((s) => s.toLowerCase());
  const clean = (text, what) => {
    for (const folder of where) assert.ok(!text.toLowerCase().includes(folder), `${what} says where ${folder} is`);
  };

  for (const url of ['/api/projects', `/api/projects/${p}`, base, '/api/providers', `/files/${p}/${f}/out/notes.md`, `/files/${p}/${f}/out/commands.json`, `/files/${p}/${f}/record.json`]) {
    const response = await call(server, 'GET', url, { remote, cookie });
    assert.equal(response.status, 200, url);
    clean(response.text, url);
  }
  const seen = (await call(server, 'GET', `/api/projects/${p}`, { remote, cookie })).json;
  assert.deepEqual([seen.dir, seen.settings.repo], [path.basename(dir), path.basename(outside)]);
  assert.deepEqual((await call(server, 'GET', '/api/providers', { remote, cookie })).json[0].path, 'claude.exe');
  assert.equal((await call(server, 'GET', `/files/${p}/${f}/out/notes.md`, { remote, cookie })).text, `Built in ${path.basename(dir)} and ${path.basename(dir)}\n`);

  const own = (await call(server, 'GET', `/api/projects/${p}`)).json;
  // Version 2 files keep a folder beside the project by a path from it (docs/REPOSITORY-FORMAT.md section 9).
  assert.deepEqual([own.dir, own.settings.repo], [dir, `../${path.basename(outside)}`]);
  assert.ok((await call(server, 'GET', `/files/${p}/${f}/out/notes.md`)).text.includes(dir));
});

test('job events a visitor hears say folder names only', async (t) => {
  const script = { ground: (opts) => {
    opts.onEvent({ type: 'tool', text: `Read ${path.join(os.homedir(), 'secret.txt')}` });
    return reply(ground);
  } };
  const { server, base, p, f } = await world(t, { share: true, script });
  const cookie = await join(server);
  const visitor = listen(t, server, `?project=${p}&feature=${f}`, { remote, cookie });
  const owner = listen(t, server, `?project=${p}&feature=${f}`);
  await Promise.all([visitor.opened, owner.opened]);
  await finished(server, (await call(server, 'POST', `${base}/run`, { body: { stage: 'ground' } })).json.job.id);
  const heard = (stream) => stream.until((events) => events.find((e) => e.data.text?.includes('secret.txt')), 'the tool line');
  assert.equal((await heard(visitor)).data.text, `Read ~${path.sep}secret.txt`);
  assert.equal((await heard(owner)).data.text, `Read ${path.join(os.homedir(), 'secret.txt')}`);
});

test('another machine needs the key', async (t) => {
  const { server, p } = await world(t, { share: true });
  const key = keyOf(server);
  for (const url of ['/api/me', '/api/projects', `/api/projects/${p}`, '/api/events']) {
    assert.equal((await call(server, 'GET', url, { remote })).status, 401, url);
    assert.equal((await call(server, 'GET', `${url}?key=wrong`, { remote })).status, 401, url);
    assert.equal((await call(server, 'GET', url, { remote, cookie: 'playout_session=made-up' })).status, 401, url);
  }

  const landed = await call(server, 'GET', `/core/record.js?key=${key}`, { remote });
  assert.equal(landed.status, 200);
  assert.match(landed.setCookie, /HttpOnly/);
  assert.match(landed.setCookie, /SameSite=Lax/);
  const guest = landed.cookie;
  assert.equal((await call(server, 'GET', '/core/plan.js', { remote, cookie: guest })).status, 200, 'the cookie carries the key to the modules');
  const me = await call(server, 'GET', '/api/me', { remote, cookie: guest });
  assert.deepEqual([me.json.owner, me.json.name, me.json.seat, me.json.share], [false, null, null, { on: true }]);
  assert.equal((await call(server, 'GET', '/api/projects', { remote, cookie: guest })).status, 401, 'no reading before giving a name');
  assert.equal((await call(server, 'GET', `/api/projects?key=${key}`, { remote })).status, 401);
});

test('a visitor joins with the key, a name and a seat', async (t) => {
  const server = await serve(t, { share: true });
  const key = keyOf(server);
  const attempt = (body, from = remote) => call(server, 'POST', '/api/join', { remote: from, body });
  assert.equal((await attempt({ name: 'V', seat: 'product' })).status, 401);
  assert.equal((await attempt({ key: `${key.slice(0, -1)}!`, name: 'V', seat: 'product' })).status, 401);
  assert.equal((await attempt({ key, name: '', seat: 'product' })).status, 400);
  assert.equal((await attempt({ key, name: 'V', seat: 'lead' })).status, 400);
  assert.equal((await attempt({ key, name: 'V', seat: 'owner' })).status, 400, 'a shared link cannot take the Owner seat (PL-612)');
  const joined = await attempt({ key, name: 'Vera', seat: 'engineering' });
  assert.equal(joined.status, 200);
  assert.deepEqual([joined.json.name, joined.json.seat, joined.json.owner], ['Vera', 'engineering', false]);
  assert.match(joined.setCookie, /^playout_session=[\w-]{22,}; /);
  assert.match(joined.setCookie, /HttpOnly; SameSite=Lax/);
  assert.equal((await call(server, 'GET', '/api/projects', { remote, cookie: joined.cookie })).status, 200);
  assert.doesNotMatch(JSON.stringify((await call(server, 'GET', '/api/me', { remote, cookie: joined.cookie })).json), new RegExp(key));
  assert.equal((await call(server, 'POST', '/api/me', { remote, cookie: joined.cookie, body: { name: 'Vera', seat: 'lead' } })).status, 400);
  assert.equal((await call(server, 'POST', '/api/me', { remote, cookie: joined.cookie, body: { name: 'Vera', seat: 'owner' } })).status, 400);
});

test('a visitor reads, comments, backs, chooses, asks and drafts, in their seat', async (t) => {
  const { server, base, p, f, dir } = await world(t, { ready: true, share: true });
  const cookie = await join(server, { name: 'Pat', seat: 'product' });
  const as = (method, url, body) => call(server, method, url, { remote, cookie, body });
  const op = (name, ...args) => as('POST', `${base}/op`, { op: name, args });

  for (const url of ['/api/me', '/api/providers', '/api/kits', '/api/projects', `/api/projects/${p}`, base]) assert.equal((await as('GET', url)).status, 200, url);
  assert.equal((await as('GET', `/files/${p}/${f}/out/spec.md`)).status, 200);

  const chosen = await op('choose', 'history', 'month');
  assert.equal(chosen.status, 200, chosen.text);
  assert.equal(chosen.json.record.choices.history.by, 'Pat');
  const commented = await op('comment', { on: { kind: 'decision', ref: 'missed' }, kind: 'scope', text: 'Hm.' });
  const id = commented.json.record.comments.at(-1).id;
  assert.equal((await op('back', id, 'keep')).status, 200);
  assert.equal((await op('reprice', 'history', 'month', 1, 'x')).status, 409, 'the record rules the seat');
  const log = fs.readFileSync(path.join(dir, '.playout', 'features', f, 'log.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual([log.at(-1).by, log.at(-1).seat], ['Pat', 'product']);

  for (const [url, body] of [[`${base}/ask`, { question: 'Widget?' }], [`${base}/draft`, { comment: id }]]) {
    const started = await as('POST', url, body);
    assert.equal(started.status, 200, started.text);
    await finished(server, started.json.job.id);
    assert.equal((await as('GET', `/api/jobs/${started.json.job.id}`)).status, 200);
  }
});

test('a visitor changes no files, applies nothing, builds nothing and cannot end sharing', async (t) => {
  const { server, base, p, dir, agent } = await world(t, { ready: true, share: true });
  const cookie = await join(server);
  const calls = agent.calls.length;
  const snapshot = () => ['PROJECT.md', 'AGENTS.md', 'playout.json'].map((n) => fs.readFileSync(path.join(dir, '.playout', n), 'utf8')).join();
  const before = snapshot();
  const refused = [
    ['POST', '/api/projects', { name: 'x' }],
    ['PUT', `/api/projects/${p}/files/PROJECT.md`, { text: 'x' }],
    ['POST', `/api/projects/${p}/setup`, { said: 'x' }],
    ['POST', `/api/projects/${p}/setup/apply`, { changes: [{ file: 'AGENTS.md', replace: 'x' }] }],
    ['POST', `/api/projects/${p}/features`, { brief: 'x' }],
    ['POST', `${base}/run`, { auto: true }],
    ['POST', `${base}/build`, {}],
    ['POST', `${base}/review`, {}],
    ['POST', `${base}/export`, {}],
    ['POST', `${base}/op`, { op: 'setOrderState', args: ['form', 'done'] }],
    ['GET', '/api/share'],
    ['POST', '/api/share', { on: false }],
  ];
  for (const [method, url, body] of refused) {
    const response = await call(server, method, url, { remote, cookie, body });
    assert.equal(response.status, 403, `${method} ${url}: ${response.text}`);
  }
  assert.equal(snapshot(), before);
  assert.equal(agent.calls.length, calls, 'no agent was started');
  assert.equal((await call(server, 'GET', '/api/share')).json.on, true);
});

test('the permission table lets a visitor do exactly the listed things', () => {
  const visitors = Object.entries(PERMISSIONS).filter(([, who]) => who !== 'owner').map(([name]) => name).sort();
  // backlog.build and outside.submit reach their handlers without a session: each handler checks the key itself.
  assert.deepEqual(visitors, ['app.load', 'ask', 'backlog.build', 'draft', 'estimate', 'job.stop', 'join', 'me.read', 'me.write', 'op', 'outside.submit', 'read']);
});

test('a visitor stops only their own jobs', async (t) => {
  let hold = false;
  const waiting = (opts) => new Promise((resolve) => opts.signal.addEventListener('abort', () => resolve(reply('', { ok: false, error: 'aborted' })), { once: true }));
  const { server, base } = await world(t, { ready: true, share: true, script: { ask: waiting, plan: (opts) => (hold ? waiting(opts) : undefined) ?? reply(outputs.plan) } });
  hold = true;
  const cookie = await join(server);
  const run = (await call(server, 'POST', `${base}/run`, { body: { stage: 'plan' } })).json.job.id;
  assert.equal((await call(server, 'POST', `/api/jobs/${run}/stop`, { remote, cookie, body: {} })).status, 403);
  await call(server, 'POST', `/api/jobs/${run}/stop`, { body: {} });
  await finished(server, run);
  const ask = (await call(server, 'POST', `${base}/ask`, { remote, cookie, body: { question: 'x?' } })).json.job.id;
  assert.equal((await call(server, 'POST', `/api/jobs/${ask}/stop`, { remote, cookie, body: {} })).status, 200);
  assert.equal((await finished(server, ask)).state, 'stopped');
});

test('the owner removes a seat: that visitor is out, the others stay, the old link is dead', async (t) => {
  const server = await serve(t, { share: true });
  const gone = await join(server, { name: 'Gone', seat: 'product' });
  const kept = await join(server, { name: 'Kept', seat: 'engineering' });
  const stream = listen(t, server, '', { remote, cookie: gone });
  await stream.opened;
  const oldKey = keyOf(server);
  const seats = (await call(server, 'GET', '/api/share')).json.seats;
  assert.deepEqual(seats.map((s) => [s.name, s.seat]), [['Gone', 'product'], ['Kept', 'engineering']]);
  assert.ok(seats.every((s) => !gone.includes(s.id)), 'a seat id is not the session id');

  const removed = await call(server, 'POST', '/api/share', { body: { remove: seats[0].id } });
  assert.equal(removed.status, 200);
  assert.ok(removed.json.url && !removed.json.url.includes(oldKey));
  await stream.until((_, state) => state.closed, 'the stream to close');
  assert.equal((await call(server, 'GET', '/api/me', { remote, cookie: gone })).status, 401);
  const dead = await call(server, 'GET', `/?key=${oldKey}`, { remote });
  assert.deepEqual([dead.status, dead.setCookie], [200, undefined], 'the page loads, and the old key opens nothing');
  assert.equal((await call(server, 'GET', `/api/me?key=${oldKey}`, { remote })).status, 401);
  assert.equal((await call(server, 'POST', '/api/join', { remote, body: { key: oldKey, name: 'Gone', seat: 'product' } })).status, 401);
  assert.equal((await call(server, 'GET', '/api/me', { remote, cookie: kept })).status, 200);
  assert.equal((await call(server, 'POST', '/api/share', { body: { remove: 'nope' } })).status, 404);
  assert.equal(server.printed.filter((line) => line.includes('key=')).length, 1, 'a new key is never printed');
});

test('ending sharing puts every visitor out', async (t) => {
  const server = await serve(t, { share: true });
  const cookie = await join(server);
  const key = keyOf(server);
  const stream = listen(t, server, '', { remote, cookie });
  await stream.opened;
  const ended = await call(server, 'POST', '/api/share', { body: { on: false } });
  assert.deepEqual(ended.json, { on: false, seats: [] });
  await stream.until((_, state) => state.closed, 'the stream to close');
  assert.equal((await call(server, 'GET', '/api/me', { remote, cookie })).status, 401);
  assert.equal((await call(server, 'GET', `/?key=${key}`, { remote })).setCookie, undefined);
  assert.equal((await call(server, 'GET', `/api/me?key=${key}`, { remote })).status, 401);
  assert.equal((await call(server, 'POST', '/api/join', { remote, body: { key, name: 'V', seat: 'product' } })).status, 403);
  assert.deepEqual((await call(server, 'GET', '/api/me')).json.share, { on: false });
  assert.equal((await call(server, 'POST', '/api/share', { body: { on: true } })).status, 400);
});

test('a request passed on by a proxy is not the owner', async (t) => {
  const server = await serve(t, { share: true });
  for (const headers of [{ 'x-forwarded-for': '203.0.113.9' }, { forwarded: 'for=203.0.113.9' }, { 'x-real-ip': '203.0.113.9' }]) {
    assert.equal((await call(server, 'GET', '/api/me', { headers })).status, 401, JSON.stringify(headers));
  }
});

test('which addresses are this machine, and how keys compare', () => {
  for (const address of ['127.0.0.1', '127.1.2.3', '::1', '::ffff:127.0.0.1']) assert.equal(isLoopback(address), true, address);
  for (const address of ['192.168.1.2', '10.0.0.1', '::ffff:192.168.1.2', 'fe80::1', '', undefined, '1270.0.0.1']) assert.equal(isLoopback(address), false, String(address));
  assert.equal(sameKey('abc', 'abc'), true);
  for (const other of ['abd', 'ab', 'abcd', '', undefined, null, 5, ['abc']]) assert.equal(sameKey('abc', other), false, String(other));
  assert.equal(sameKey(null, null), false);
});
