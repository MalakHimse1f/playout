// PL-183: the autopilot toolbox is saved in playout.json; a tool whose path only this Mac has goes to local.json.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { call, world } from './helpers.test.js';

test('Advanced choices are saved in playout.json, this Mac\'s paths in local.json, and a bad shape is refused', async (t) => {
  const { server, p, dir } = await world(t);
  const put = (settings) => call(server, 'PUT', `/api/projects/${p}/files/playout.json`, { body: { text: JSON.stringify(settings) } });
  const { settings } = (await call(server, 'GET', `/api/projects/${p}`)).json;
  const mine = { id: 'custom-mine', kind: 'skill', name: 'My skill', source: '/Users/someone/skills/mine' };
  const shared = { id: 'custom-hn', kind: 'http', name: 'HN', source: 'https://hn.algolia.com/api/v1/search?query={query}' };
  const saved = await put({ ...settings, autopilot: { tools: { 'app-store-reviews': false }, custom: [shared, mine] } });
  assert.equal(saved.status, 200, saved.text);

  const file = JSON.parse(fs.readFileSync(path.join(dir, '.playout', 'playout.json'), 'utf8'));
  assert.deepEqual(file.autopilot, { tools: { 'app-store-reviews': false }, custom: [shared] }, 'no machine path in the shared file');
  const local = JSON.parse(fs.readFileSync(path.join(dir, '.playout', 'local.json'), 'utf8'));
  assert.deepEqual(local.autopilot, { custom: [mine] });
  const read = (await call(server, 'GET', `/api/projects/${p}`)).json.settings.autopilot;
  assert.deepEqual(read.custom.map((c) => c.id), ['custom-hn', 'custom-mine'], 'Playout works with both');

  // Removing this Mac's tool clears it from local.json.
  assert.equal((await put({ ...settings, autopilot: { custom: [shared] } })).status, 200);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, '.playout', 'local.json'), 'utf8')).autopilot, undefined);

  const bad = await put({ ...settings, autopilot: { custom: [{ ...shared, kind: 'shell' }] } });
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /Choose Skill, MCP server or Web source/);
});
