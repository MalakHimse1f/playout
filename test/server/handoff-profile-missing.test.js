// PL-177: a handed-off feature whose snapshot profile revision is missing stops the stage, gap or not.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { profilePromptBlock, resolveProfileForPrompt } from '../../src/server/profile-http.js';
import { commitProfileRevision } from '../../src/server/profile-store.js';

test('a handed-off feature that is not a gap stops in plain words when its snapshot revision is missing', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'playout-pl177-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const pinned = commitProfileRevision(dir, {
    route: 'manual', author: 'Morgan', reason: 'Stated', parentDigest: null,
    stack: [{ id: 'charts', key: 'Charts', value: 'Swift Charts', category: 'other', evidence: { kind: 'stated', by: 'Morgan', date: '2026-12-01' } }],
  }, { baseDigest: null, who: { by: 'Morgan', seat: 'engineering' }, reason: 'First scan' }).profile;
  const project = { dir, settings: {} };
  const record = { profileRef: { digest: pinned.digest }, handoff: { by: 'Lane', at: '2026-12-03T12:00:00Z', snapshot: { profile: { digest: pinned.digest } } } };
  assert.match(JSON.stringify(resolveProfileForPrompt(project, record)), /Swift Charts/);

  fs.rmSync(path.join(dir, '.playout', 'profile', 'revisions', pinned.digest), { recursive: true, force: true });
  const stops = (err) => err.message.includes(pinned.digest) && /handed off with can no longer be read/.test(err.message) && !err.message.includes(dir);
  assert.throws(() => resolveProfileForPrompt(project, record), stops);
  assert.throws(() => profilePromptBlock({ stageName: 'build', project, record }), stops, 'the profile block is not silently dropped');
  // A handed-off feature with no snapshot revision at all has no profile to give, and is not stopped.
  assert.equal(resolveProfileForPrompt(project, { handoff: { by: 'Lane', at: '2026-12-03T12:00:00Z', snapshot: {} } }), null);
});

// A stop reaches whoever watches the run, visitors too: it names the revision in plain words, never the file-system
// error or where this machine keeps the files.
test('an unreadable revision stops without the file-system error or a local path', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'playout-pl177-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const pinned = commitProfileRevision(dir, {
    route: 'manual', author: 'Morgan', reason: 'Stated', parentDigest: null,
    stack: [{ id: 'charts', key: 'Charts', value: 'Swift Charts', category: 'other', evidence: { kind: 'stated', by: 'Morgan', date: '2026-12-01' } }],
  }, { baseDigest: null, who: { by: 'Morgan', seat: 'engineering' }, reason: 'First scan' }).profile;
  const project = { dir, settings: {} };
  const handoff = { by: 'Lane', at: '2026-12-03T12:00:00Z', snapshot: { profile: { digest: pinned.digest } } };
  const records = [
    { profileRef: { digest: pinned.digest }, handoff },
    { brief: { origin: { feature: 'parent' } }, profileRef: { digest: pinned.digest }, handoff },
    { profileRef: { digest: pinned.digest } },
  ];
  const plain = (raw) => (err) => err.message.includes(pinned.digest)
    && !err.message.includes(raw) && !err.message.includes(dir) && !/[A-Za-z]:\\|\/(Users|home|tmp|var)\//.test(err.message);

  // Denied, as Node words it: the code and the full path of the file.
  const read = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', (file, ...rest) => {
    if (String(file).endsWith('PROFILE.md')) throw Object.assign(new Error(`EACCES: permission denied, open '${file}'`), { code: 'EACCES' });
    return read(file, ...rest);
  });
  for (const record of records) assert.throws(() => resolveProfileForPrompt(project, record), plain('EACCES'));
  t.mock.restoreAll();

  // Damaged: the parser's words are not passed on either.
  fs.writeFileSync(path.join(dir, '.playout', 'profile', 'revisions', pinned.digest, 'catalog.json'), '{ not json');
  for (const record of records) assert.throws(() => resolveProfileForPrompt(project, record), plain('JSON'));
});
