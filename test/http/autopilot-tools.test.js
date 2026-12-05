// PL-183: the autopilot toolbox is saved in playout.json; a tool whose path only this Mac has goes to local.json.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { VISITOR_ADDRESS, call, join, world } from './helpers.test.js';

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

const localFile = (dir) => path.join(dir, '.playout', 'local.json');
const writeLocal = (dir, custom) => {
  const now = fs.existsSync(localFile(dir)) ? JSON.parse(fs.readFileSync(localFile(dir), 'utf8')) : { v: 1, folders: {} };
  fs.writeFileSync(localFile(dir), JSON.stringify({ ...now, autopilot: { custom } }));
};

test('a web source with a key in its address stays on this Mac, out of playout.json and the settings log', async (t) => {
  const { server, p, dir } = await world(t);
  const { settings } = (await call(server, 'GET', `/api/projects/${p}`)).json;
  const keyed = [
    { id: 'custom-a', kind: 'http', name: 'A', source: 'https://api.example.com/search?q={query}&key=abc' },
    { id: 'custom-b', kind: 'http', name: 'B', source: 'https://api.example.com/search?access_token=abc' },
    { id: 'custom-c', kind: 'http', name: 'C', source: 'https://api.example.com/s?q={query}&sig=x1' },
    { id: 'custom-d', kind: 'http', name: 'D', source: 'https://api.example.com/s?q={query}&k=Zx81bQ0r7Lw2Yt5Pq9Hs3Vn6' },
  ];
  const open = { id: 'custom-hn', kind: 'http', name: 'HN', source: 'https://hn.algolia.com/api/v1/search?query={query}&tags=story' };
  const saved = await call(server, 'PUT', `/api/projects/${p}/files/playout.json`, { body: { text: JSON.stringify({ ...settings, autopilot: { custom: [open, ...keyed] } }) } });
  assert.equal(saved.status, 200, saved.text);
  const shared = fs.readFileSync(path.join(dir, '.playout', 'playout.json'), 'utf8') + fs.readFileSync(path.join(dir, '.playout', 'settings-log.jsonl'), 'utf8');
  for (const secret of ['key=abc', 'access_token', 'sig=x1', 'Zx81bQ0r7Lw2Yt5Pq9Hs3Vn6']) assert.ok(!shared.includes(secret), secret);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, '.playout', 'playout.json'), 'utf8')).autopilot.custom, [open]);
  assert.deepEqual(JSON.parse(fs.readFileSync(localFile(dir), 'utf8')).autopilot.custom.map((c) => c.id), keyed.map((c) => c.id));
});

test('this Mac\'s tool whose id a shared tool took gets a free id, and a bad one in local.json is left out, not fatal', async (t) => {
  const { server, p, dir } = await world(t);
  const { settings } = (await call(server, 'GET', `/api/projects/${p}`)).json;
  const shared = { id: 'custom-notes', kind: 'http', name: 'Notes', source: 'https://example.com/notes?q={query}' };
  const file = path.join(dir, '.playout', 'playout.json');
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), autopilot: { custom: [shared] } }));
  writeLocal(dir, [
    { id: 'custom-notes', kind: 'skill', name: 'Notes', source: '/Users/someone/skills/notes' },
    { id: 'custom-bad', kind: 'shell', name: 'Bad', source: 'rm -rf /' },
  ]);
  const project = (await call(server, 'GET', `/api/projects/${p}`)).json;
  assert.deepEqual(project.settings.autopilot.custom.map((c) => [c.id, c.kind]), [['custom-notes', 'http'], ['custom-notes-2', 'skill']]);
  assert.match(project.absent.map((a) => a.why).join(), /The autopilot tool "Bad" is left out: Choose Skill, MCP server or Web source/);
  const again = await call(server, 'PUT', `/api/projects/${p}/files/playout.json`, { body: { text: JSON.stringify({ ...project.settings, name: `${settings.name} 2` }) } });
  assert.equal(again.status, 200, again.text);
  assert.deepEqual(JSON.parse(fs.readFileSync(localFile(dir), 'utf8')).autopilot.custom.map((c) => c.id), ['custom-notes-2'], 'saved under its free id');
});

test('a visitor is not shown this Mac\'s tool paths or keyed addresses; the owner is', async (t) => {
  const { server, p, dir } = await world(t, { share: true, ready: true });
  writeLocal(dir, [
    { id: 'custom-mine', kind: 'skill', name: 'Mine', source: '/Users/someone/skills/mine' },
    { id: 'custom-keyed', kind: 'mcp', name: 'Keyed', source: 'npx -y search-mcp --token=sk-abcdefghijklmnopqrstuvwx' },
  ]);
  const owner = (await call(server, 'GET', `/api/projects/${p}`)).json.settings.autopilot.custom;
  assert.equal(owner[0].source, '/Users/someone/skills/mine');
  const cookie = await join(server);
  const seen = await call(server, 'GET', `/api/projects/${p}`, { remote: VISITOR_ADDRESS, cookie });
  assert.equal(seen.status, 200);
  assert.deepEqual(seen.json.settings.autopilot.custom.map((c) => c.source), ['(kept on the owner\'s computer)', '(kept on the owner\'s computer)']);
  assert.ok(!seen.text.includes('skills/mine') && !seen.text.includes('sk-abcdef'));
});
