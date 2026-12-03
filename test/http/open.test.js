import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';

import { startServer } from '../../src/server/http.js';
import { listProjects } from '../../src/server/store.js';
import { makeFeature, projectFiles, tempDir, useHome, write } from '../server/helpers.js';
import { call, join, listen, serve, VISITOR_ADDRESS, world } from './helpers.test.js';

test('--open prints the address and opens it', async (t) => {
  useHome(t);
  const server = await serve(t, { open: true });
  assert.deepEqual(server.opened, [`${server.url}/`]);
  assert.ok(server.printed.some((line) => line.includes(server.url)));
  assert.deepEqual((await serve(t)).opened, []);
});

test('--open with a project and a feature registers the project and opens the feature', async (t) => {
  const { dir, id } = await makeFeature(t);
  assert.equal(listProjects().length, 0);
  const server = await serve(t, { open: true, projectDir: dir, featureId: id });
  assert.equal(listProjects().length, 1);
  const p = (await call(server, 'GET', '/api/projects')).json[0].id;
  assert.deepEqual(server.opened, [`${server.url}/p/${p}/f/${id}`]);
  await assert.rejects(serve(t, { open: true, projectDir: dir, featureId: 'nope' }), /no feature/);
  await assert.rejects(serve(t, { open: true, projectDir: tempDir(t), featureId: id }), /not a Playout project/);
});

test('when Playout already answers on the port, --open reuses it', async (t) => {
  useHome(t);
  const dir = tempDir(t);
  write(dir, projectFiles());
  const first = await serve(t);
  const opened = [];
  const printed = [];
  const deps = { print: (l) => printed.push(l), openUrl: (u) => opened.push(u) };
  const second = await startServer({ port: first.port, open: true, deps });
  assert.equal(second.reused, true);
  assert.equal(second.url, first.url);
  assert.deepEqual(opened, [`${first.url}/`]);
  await second.close();
  assert.equal((await call(first, 'GET', '/api/me')).status, 200, 'closing the second leaves the first');
  await assert.rejects(startServer({ port: first.port, deps }), /already running/);
});

test('a port taken by another program is an error', async (t) => {
  useHome(t); // starting a server reads the seats kept there
  const other = http.createServer((req, res) => res.end('{"name":"someone else"}'));
  await new Promise((resolve) => other.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => other.close(resolve)));
  const { port } = other.address();
  for (const open of [false, true]) {
    await assert.rejects(startServer({ port, open, deps: { print: () => {}, openUrl: () => assert.fail('opened') } }), /in use/);
  }
  await assert.rejects(startServer({ port: Number.NaN }), /port/);
  await assert.rejects(startServer({ port: 70000 }), /port/);
});

test('presence says who is looking at what', async (t) => {
  const { server, p, f } = await world(t, { share: true });
  const sam = await call(server, 'POST', '/api/me', { body: { name: 'Sam', seat: 'lead' } });
  const owner = listen(t, server, `?project=${p}&feature=${f}`, { cookie: sam.cookie });
  await owner.opened;
  await owner.until((events) => events.find((e) => e.event === 'presence'), 'presence');
  const cookie = await join(server, { name: 'Vera', seat: 'engineering' });
  const visitor = listen(t, server, '', { remote: VISITOR_ADDRESS, cookie });
  await visitor.opened;
  const both = await owner.until((events) => events.find((e) => e.event === 'presence' && e.data.people.length === 2), 'two people');
  assert.deepEqual(both.data.people, [{ name: 'Sam', seat: 'lead', feature: f }, { name: 'Vera', seat: 'engineering' }]);
  await call(server, 'POST', '/api/me', { remote: VISITOR_ADDRESS, cookie, body: { name: 'Vee', seat: 'product' } });
  await owner.until((events) => events.find((e) => e.event === 'presence' && e.data.people.some((x) => x.name === 'Vee')), 'the new name');
  visitor.close();
  await owner.until((events) => events.at(-1)?.event === 'presence' && events.at(-1).data.people.length === 1, 'one person again');
});

test('subscribers hear only about what they subscribed to', async (t) => {
  const { server, p, base, f } = await world(t, { ready: true });
  const mine = listen(t, server, `?project=${p}&feature=${f}`);
  const other = listen(t, server, `?project=${p}&feature=other`);
  await Promise.all([mine.opened, other.opened]);
  await call(server, 'POST', `${base}/op`, { body: { op: 'comment', args: [{ on: { kind: 'decision', ref: 'missed' }, kind: 'scope', text: 'x' }] } });
  await mine.until((events) => events.find((e) => e.event === 'record'), 'a record event');
  assert.equal(other.events.filter((e) => e.event === 'record').length, 0);
});
