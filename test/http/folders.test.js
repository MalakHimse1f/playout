// Attaching labeled folders to a project, when it is made and later, over the API.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { tempDir, useHome, write } from '../server/helpers.js';
import { VISITOR_ADDRESS, call, join, serve, world } from './helpers.test.js';

test('a new project takes one or more folders, each with a label, and refuses a list that cannot work', async (t) => {
  useHome(t);
  const server = await serve(t);
  const web = tempDir(t);
  const api = tempDir(t);
  const add = (body) => call(server, 'POST', '/api/projects', { body });

  const twice = await add({ name: 'Habits', folders: [{ label: 'web', path: web }, { label: 'Web', path: api }] });
  assert.equal(twice.status, 400);
  assert.match(twice.json.error, /Two folders are labeled “Web”/);
  assert.deepEqual([twice.json.index, twice.json.field], [1, 'label']);
  const nested = await add({ name: 'Habits', folders: [{ label: 'web', path: web }, { label: 'src', path: path.join(web, 'src') }] });
  assert.equal(nested.status, 400);
  const short = await add({ name: 'Habits', folders: [{ label: 'web', path: 'code\\web' }] });
  assert.match(short.json.error, /not a full path/);
  const shape = await add({ name: 'Habits', folders: 'C:\\code' });
  assert.equal(shape.status, 400);

  // A folder that is not there is offered, and made only when asked for by its path.
  const later = path.join(api, 'server');
  const missing = await add({ name: 'Habits', folders: [{ label: 'web', path: web }, { label: 'API', path: later }] });
  assert.deepEqual([missing.status, missing.json.missing, missing.json.folder], [400, true, later]);
  assert.equal(fs.existsSync(path.join(web, '.playout')), false, 'a refused request makes nothing');
  const made = await add({ name: 'Habits', folders: [{ label: 'web app', path: web }, { label: 'API', path: later }], create: [later] });
  assert.equal(made.status, 200, made.text);
  assert.equal(made.json.dir, web);
  assert.deepEqual(made.json.settings.folders, [{ label: 'web app', path: '.' }, { label: 'API', path: later }]);
  assert.deepEqual(made.json.folders.map((f) => [f.label, f.dir, f.found]), [['web app', web, true], ['API', later, true]]);
  assert.equal(made.json.hasRepo, true);

  const loose = await add({ name: 'Loose', folders: [] });
  assert.equal(loose.status, 200, loose.text);
  assert.deepEqual([loose.json.folders, loose.json.hasRepo], [[], false]);
});

test('folders change later in playout.json, held to the same rules, and a visitor is told only their names', async (t) => {
  const api = tempDir(t);
  write(api, { 'AGENTS.md': `API rules. Keep ${api} tidy.` });
  const { server, p, base, dir } = await world(t, { share: true, ready: true });
  const put = (settings) => call(server, 'PUT', `/api/projects/${p}/files/playout.json`, { body: { text: JSON.stringify(settings) } });
  const before = (await call(server, 'GET', `/api/projects/${p}`)).json;
  assert.deepEqual(before.folders.map((f) => [f.label, f.path]), [[path.basename(dir), '.']], 'an older "repo" reads as one folder named after it');

  const { repo: _, ...rest } = before.settings;
  fs.mkdirSync(path.join(api, 'src'), { recursive: true });
  const inside = await put({ ...rest, folders: [{ label: 'app', path: '.' }, { label: 'API', path: api }, { label: 'src', path: path.join(api, 'src') }] });
  assert.equal(inside.status, 400);
  assert.match(inside.json.error, /src is inside API/);
  const gone = await put({ ...rest, folders: [{ label: 'app', path: '.' }, { label: 'API', path: path.join(api, 'nope') }] });
  assert.match(gone.json.error, /There is no folder/);
  const saved = await put({ ...rest, folders: [{ label: 'app', path: '.' }, { label: 'API', path: api }] });
  assert.equal(saved.status, 200, saved.text);
  assert.deepEqual(saved.json.folders.map((f) => [f.label, f.found, Boolean(f.agentsMd)]), [['app', true, false], ['API', true, true]]);

  // The build dialog hears about each folder.
  const repo = (await call(server, 'GET', `${base}/build/repo`)).json;
  assert.deepEqual(repo.folders.map((f) => [f.label, f.git]), [['app', false], ['API', false]]);

  const cookie = await join(server);
  const seen = await call(server, 'GET', `/api/projects/${p}`, { remote: VISITOR_ADDRESS, cookie });
  assert.equal(seen.status, 200);
  for (const folder of [api, api.replaceAll('\\', '/'), JSON.stringify(api).slice(1, -1)]) {
    assert.ok(!seen.text.toLowerCase().includes(folder.toLowerCase()), `the visitor is told where ${folder} is`);
  }
  assert.deepEqual(seen.json.folders.map((f) => [f.label, f.dir]), [['app', path.basename(dir)], ['API', path.basename(api)]]);
  const visitorPut = await call(server, 'PUT', `/api/projects/${p}/files/playout.json`, { remote: VISITOR_ADDRESS, cookie, body: { text: JSON.stringify({ ...rest, folders: [] }) } });
  assert.equal(visitorPut.status, 403, 'only the owner attaches folders');
});
