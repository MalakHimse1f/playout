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

test('a cited path that leaves the project through a junction or link is not read', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pl219-'));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'pl219-outside-'));
  const links = [path.join(dir, 'link'), path.join(dir, 'secret.md')];
  try {
    fs.writeFileSync(path.join(outside, 'secret.md'), 'The Streak screen.');
    fs.symlinkSync(outside, links[0], 'junction');
    let fileLink = true;
    try { fs.symlinkSync(path.join(outside, 'secret.md'), links[1], 'file'); } catch { fileLink = false; }
    const read = citedReader({ project: {}, projectDir: dir });
    assert.equal(read('link/secret.md'), null, 'a junction out of the project is not followed');
    if (fileLink) assert.equal(read('secret.md'), null, 'a file link out of the project is not followed');
    else t.diagnostic('file links need a privilege here: only the junction was checked');
  } finally {
    // The links go first, so removing the folder never reaches through one.
    for (const link of links) { try { fs.unlinkSync(link); } catch { /* not made */ } }
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('a cited file is read only up to the cap, never whole', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pl219-'));
  const big = path.join(dir, 'Big.md');
  const whole = fs.readFileSync;
  try {
    fs.writeFileSync(big, `The Streak screen.\n${'x'.repeat(3_000_000)}`);
    fs.readFileSync = (file, ...rest) => {
      if (typeof file === 'string' && path.resolve(file) === path.resolve(big)) throw new Error('read the whole file');
      return whole(file, ...rest);
    };
    const text = citedReader({ project: {}, projectDir: dir })('Big.md');
    assert.ok(typeof text === 'string' && text.startsWith('The Streak screen.'), 'the head of the file is read');
    assert.ok(text.length <= 1_000_000);
  } finally {
    fs.readFileSync = whole;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
