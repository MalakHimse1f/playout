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
