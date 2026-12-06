import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';

import { PROJECT_GITIGNORE } from '../../src/core/project-files.js';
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

test('the habit-tracker sample serves as shipped and leaves its files unchanged', async (t) => {
  const dir = path.join(tempDir(t), 'habit-tracker');
  fs.cpSync(new URL('../../samples/habit-tracker', import.meta.url), dir, { recursive: true });
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' });
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'sample');
  const server = await serve(t, { open: true, projectDir: dir });
  const [project] = (await call(server, 'GET', '/api/projects')).json;
  assert.equal(project.name, 'Habit tracker');
  for (const page of ['', '/history', '/outcomes', '/sizing']) assert.equal((await call(server, 'GET', `/api/projects/${project.id}${page}`)).status, 200);
  // It ships the .gitignore Playout offers now, so it is not offered an update that would change the Playout checkout (PL-143).
  assert.equal(fs.readFileSync(path.join(dir, '.playout', '.gitignore'), 'utf8'), PROJECT_GITIGNORE);
  assert.equal((await call(server, 'GET', `/api/projects/${project.id}`)).json.olderGitignore, undefined);
  assert.equal(git('status', '--porcelain', '--untracked-files=all'), '');
});

test('a project whose file is gone says how to set it up from the web page, not the command line', async (t) => {
  const { dir } = await makeFeature(t);
  const server = await serve(t, { projectDir: dir });
  const [project] = (await call(server, 'GET', '/api/projects')).json;
  fs.rmSync(path.join(dir, '.playout', 'playout.json'));
  const { status, json } = await call(server, 'GET', `/api/projects/${project.id}`);
  assert.equal(status, 409);
  assert.match(json.error, /New project/);
  assert.doesNotMatch(json.error, /playout init/);
});

test('a folder without a project says where it looked for the project file', async (t) => {
  const dir = tempDir(t);
  await assert.rejects(serve(t, { projectDir: dir }), (error) => error.message.includes(path.join(dir, '.playout', 'playout.json')));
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

test('a test server takes a port the OS picks, even beside another Playout on the port it names', async (t) => {
  const first = await serve(t);
  const second = await serve(t, { port: first.port });
  assert.notEqual(second.port, first.port);
  assert.equal((await call(second, 'GET', '/api/me')).status, 200);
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
  const joined = await owner.until((events) => events.find((e) => e.event === 'presence' && e.data.people.length === 1), 'the visitor');
  assert.deepEqual(joined.data.people, [{ name: 'Vera', seat: 'engineering' }]);
  const seen = await visitor.until((events) => events.find((e) => e.event === 'presence' && e.data.people.length === 1), 'the owner');
  assert.deepEqual(seen.data.people, [{ name: 'Sam', seat: 'lead', feature: f }]);
  await call(server, 'POST', '/api/me', { remote: VISITOR_ADDRESS, cookie, body: { name: 'Vee', seat: 'product' } });
  await owner.until((events) => events.find((e) => e.event === 'presence' && e.data.people.some((x) => x.name === 'Vee')), 'the new name');
  visitor.close();
  await owner.until((events) => events.at(-1)?.event === 'presence' && events.at(-1).data.people.length === 0, 'alone again');
});

test('presence counts a browser once, under its present seat, and never tells it about itself', async (t) => {
  const { server, p, f } = await world(t);
  const sit = async (name, seat, cookie) => (await call(server, 'POST', '/api/me', { cookie, body: { name, seat } })).cookie ?? cookie;
  const mine = await sit('Sam', 'lead');
  const theirs = await sit('Pia', 'product');
  const windows = [listen(t, server, `?project=${p}&feature=${f}`, { cookie: mine }), listen(t, server, `?project=${p}`, { cookie: mine })];
  await Promise.all(windows.map((w) => w.opened));
  const told = (stream) => stream.events.filter((e) => e.event === 'presence').at(-1)?.data.people;
  const until = (stream, people, what) => stream.until(() => JSON.stringify(told(stream)) === JSON.stringify(people), what);
  await until(windows[0], [], 'nobody else');

  const other = listen(t, server, `?project=${p}`, { cookie: theirs });
  await other.opened;
  await until(other, [{ name: 'Sam', seat: 'lead', feature: f }], 'Sam once for two windows');
  for (const w of windows) await until(w, [{ name: 'Pia', seat: 'product' }], 'Pia');

  await sit('Sam', 'engineering', mine);
  await until(other, [{ name: 'Sam', seat: 'engineering', feature: f }], 'the new seat, once');
  for (const w of windows) {
    await until(w, [{ name: 'Pia', seat: 'product' }], 'still only Pia');
    assert.ok(w.events.every((e) => e.event !== 'presence' || e.data.people.every((x) => x.name !== 'Sam')), 'never itself');
  }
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
