// PL-219: the ground stage's claim of an existing screen is checked against the file it cites, on disk.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { citedReader } from '../../src/server/stage.js';
import { holdUnsupportedClaims } from '../../src/core/evidence.js';

test('a cited PROJECT.md that does not mention the Streak screen turns the claim into an assumption', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pl219-'));
  try {
    fs.mkdirSync(path.join(dir, '.playout'));
    fs.writeFileSync(path.join(dir, '.playout', 'PROJECT.md'), '# Project\n\nDescribe your project here.\n');
    fs.writeFileSync(path.join(dir, 'Streak.swift'), 'struct StreakView: View { /* the Streak screen */ }\n');
    fs.writeFileSync(path.join(os.tmpdir(), `${path.basename(dir)}-outside.md`), 'Streak');
    const read = citedReader({ project: {}, projectDir: dir });
    assert.equal(read('../' + `${path.basename(dir)}-outside.md`), null, 'a cited path never leaves the project');
    const ground = holdUnsupportedClaims({
      existing_screens: [
        { name: 'Streak', layout: 'Count above a week strip.', footing: 'read', ref: 'PROJECT.md' },
        { name: 'Streak', layout: 'Count above a week strip.', footing: 'read', ref: 'Streak.swift:1' },
        { name: 'History', layout: 'A month grid.', footing: 'stated', ref: 'Missing.swift' },
      ],
    }, read);
    const [project, code, missing] = ground.existing_screens;
    assert.deepEqual([project.footing, project.changes_build], ['assumed', true]);
    assert.match(project.unsupported, /PROJECT\.md does not mention streak/);
    assert.equal(code.footing, 'read');
    assert.equal(missing.footing, 'assumed');
    assert.match(missing.unsupported, /Missing\.swift could not be read/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(path.join(os.tmpdir(), `${path.basename(dir)}-outside.md`), { force: true });
  }
});
