import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { createProfilePackage } from '../../src/server/profile-http.js';
import { commitProfileRevision } from '../../src/server/profile-store.js';
import { tempDir } from '../server/helpers.js';
import { call, world } from './helpers.test.js';

const post = (server, url, body) => call(server, 'POST', url, { body });

/** Every file under a folder's .playout/profile/, relative to the folder. */
function filesIn(root) {
  const base = path.join(root, '.playout', 'profile');
  if (!fs.existsSync(base)) return [];
  return fs.readdirSync(base, { recursive: true })
    .map((rel) => path.join(base, rel))
    .filter((file) => fs.statSync(file).isFile())
    .map((file) => path.relative(root, file).split(path.sep).join('/'))
    .sort();
}

/** A project whose two code folders, web (primary) and API, sit outside it, with one profile revision. */
async function twoFolders(t, folders) {
  const pkg = createProfilePackage();
  t.after(() => pkg.stopMonitors());
  // Both folders sit outside the project, so .playout/profile/ in each holds only what the export wrote.
  const [web, api] = ['web', 'api'].map((name) => fs.mkdirSync(path.join(tempDir(t, `${name}-`), name), { recursive: true }));
  const { server, p, dir } = await world(t, { over: { repo: undefined, folders: folders ?? [{ label: 'web', path: web }, { label: 'API', path: api }] }, deps: { packages: [pkg] } });
  const profile = commitProfileRevision(dir, {
    route: 'manual', author: 'Morgan', reason: 'Stated', parentDigest: null,
    stack: [{ id: 'ui', key: 'UI', value: 'React', category: 'other', evidence: { kind: 'stated', by: 'Morgan', date: '2026-12-05' } }],
  }, { baseDigest: null, who: { by: 'Morgan', seat: 'engineering' }, reason: 'First' }).profile;
  const read = async () => (await call(server, 'GET', `/api/projects/${p}/profile`)).json;
  return { server, dir, web, api, profile, read, url: `/api/projects/${p}/profile/export` };
}

// PL-030: the primary code folder by default; the owner can add the others, and the reply names every file written.
test('a profile export goes to the primary code folder unless the owner ticks others, and reports each file written', async (t) => {
  const { server, web, api, profile, read, url } = await twoFolders(t);

  const first = await read();
  assert.deepEqual(first.exportFolders.map((f) => [f.label, f.path, f.primary]), [['web', web, true], ['API', api, false]]);

  // Default: only the primary folder.
  const plain = await post(server, url, { mode: 'repo', includeAgentsSection: true, base: first.repoRevision });
  assert.equal(plain.status, 200, plain.text);
  assert.deepEqual(plain.json.destinations.map((d) => [d.label, d.primary]), [['web', true]]);
  assert.deepEqual([...plain.json.destinations[0].written].sort(), filesIn(web));
  assert.ok(plain.json.destinations[0].written.includes(`.playout/profile/revisions/${profile.digest}/PROFILE.md`));
  assert.deepEqual(filesIn(api), [], 'the other folder stays untouched');

  // A folder that is not one of the project's is refused, and nothing is written.
  const unknown = await post(server, url, { mode: 'repo', folders: [{ label: 'elsewhere', base: 'none:none' }] });
  assert.equal(unknown.status, 400, unknown.text);
  const none = await post(server, url, { mode: 'repo', folders: [] });
  assert.equal(none.status, 400, none.text);

  // A stale pointer in one folder stops the whole export before anything is written.
  const second = await read();
  const [primary, other] = second.exportFolders;
  const stale = await post(server, url, { mode: 'repo', includeAgentsSection: true, folders: [{ label: 'API', base: other.revision }, { label: 'web', base: first.repoRevision }] });
  assert.equal(stale.status, 409, stale.text);
  assert.deepEqual(filesIn(api), [], 'the stale web pointer kept the API folder unwritten');

  // Both ticked: each folder gets its copy, and the reported files are the ones on disk.
  const both = await post(server, url, { mode: 'repo', includeAgentsSection: true, folders: [{ label: 'web', base: primary.revision }, { label: 'API', base: other.revision }] });
  assert.equal(both.status, 200, both.text);
  const reported = Object.fromEntries(both.json.destinations.map((d) => [d.label, [...d.written].sort()]));
  assert.deepEqual(reported, { web: filesIn(web), API: filesIn(api) });
  assert.equal(filesIn(web).length, 4);
  assert.equal(both.json.written.length, 8);
  assert.equal(JSON.parse(fs.readFileSync(path.join(api, '.playout', 'profile', 'current.json'), 'utf8')).digest, profile.digest);
});

test('a folder that fails after another was written still reports the folder already written', async (t) => {
  const { server, web, api, read, url } = await twoFolders(t);
  // The API folder's revisions path is a file, so its write fails after web is written.
  fs.mkdirSync(path.join(api, '.playout', 'profile'), { recursive: true });
  fs.writeFileSync(path.join(api, '.playout', 'profile', 'revisions'), 'in the way');
  const [w, a] = (await read()).exportFolders;
  const failed = await post(server, url, { mode: 'repo', includeAgentsSection: true, folders: [{ label: 'web', base: w.revision }, { label: 'API', base: a.revision }] });
  assert.ok(failed.status >= 400, failed.text);
  assert.ok(failed.json.error);
  assert.deepEqual(failed.json.destinations.map((d) => d.label), ['web']);
  assert.deepEqual([...failed.json.destinations[0].written].sort(), filesIn(web));
});

test('the project folder itself is refused as an export folder', async (t) => {
  const { server, dir, read, url } = await twoFolders(t, [{ label: 'app', path: '.' }]);
  const before = fs.readFileSync(path.join(dir, '.playout', 'profile', 'current.json'), 'utf8');
  const refused = await post(server, url, { mode: 'repo', includeAgentsSection: true, base: (await read()).repoRevision });
  assert.equal(refused.status, 409, refused.text);
  assert.equal(refused.json.error, 'This code folder is the project folder; export into a separate folder.');
  assert.equal(fs.readFileSync(path.join(dir, '.playout', 'profile', 'current.json'), 'utf8'), before, 'the project profile store is untouched');
});
