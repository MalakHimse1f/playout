// PL-439: every claim that cites a file is checked against it, not only an existing screen. One the file does not
// say becomes an assumption.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import { holdUnsupportedClaims } from '../../src/core/evidence.js';
import { citedReader, runStage } from '../../src/server/stage.js';
import { makeFeature, outputs } from './helpers.js';

test('a stack line that cites a PROJECT.md which does not mention SQLite is listed as an assumption', async (t) => {
  const ground = {
    ...outputs.ground,
    stack: [
      { k: 'storage', v: 'SQLite', footing: 'stated', ref: 'PROJECT.md' },
      { k: 'audience', v: 'One person on a phone', footing: 'stated', ref: 'PROJECT.md' },
    ],
  };
  const { ctx } = await makeFeature(t, { script: { ground } });
  const entry = await runStage(ctx, 'ground');
  assert.equal(entry.ok, true, entry.errors.join('; '));

  const [sqlite, phone] = ctx.record.stage.ground.stack;
  assert.equal(sqlite.footing, 'assumed');
  assert.match(sqlite.unsupported, /PROJECT\.md does not mention sqlite/);
  assert.equal(phone.footing, 'stated', 'a line the file says stays a fact');
  const listed = R.assumptions(ctx.record).filter((a) => a.kind === 'stack');
  assert.deepEqual(listed.map((a) => a.id), ['storage']);
  assert.match(listed[0].text, /^storage: SQLite \(cited evidence: PROJECT\.md does not mention sqlite\)$/);
});

test('conventions, navigation, catalog, support and settled lines that cite a file are checked the same way', () => {
  const files = { 'PROJECT.md': 'Habits. Data stays on the device. Lists use swipe to delete. Built with HabitRow.' };
  const read = (file) => files[file] ?? null;
  const ground = holdUnsupportedClaims({
    stack: [{ k: 'storage', v: 'SQLite', footing: 'read', ref: 'PROJECT.md:3' }],
    navigation: { pattern: 'Tab bar', places: ['Today'], footing: 'read', ref: 'App/Root.swift' },
    catalog: [
      { node: 'row', name: 'Row', built_with: 'HabitRow', kind: 'custom', footing: 'read', ref: 'PROJECT.md' },
      { node: 'list', name: 'List', built_with: 'LazyVGrid', kind: 'sdk', footing: 'read', ref: 'PROJECT.md' },
    ],
    conventions: [
      { id: 'delete', text: 'Lists use swipe to delete', footing: 'read', ref: 'PROJECT.md' },
      { id: 'confirm', text: 'Deletes are confirmed in an alert', footing: 'read', ref: 'PROJECT.md#deletes' },
    ],
    supports: { rtl: { v: 'Right to left', footing: 'read', ref: 'PROJECT.md' } },
    risk_areas: [],
    notes: [],
  }, read);
  assert.equal(ground.stack[0].footing, 'assumed');
  assert.equal(ground.navigation.footing, 'assumed');
  assert.match(ground.navigation.unsupported, /App\/Root\.swift could not be read/);
  assert.deepEqual(ground.catalog.map((e) => e.footing), ['read', 'assumed']);
  assert.deepEqual(ground.conventions.map((c) => c.footing), ['read', 'assumed']);
  assert.equal(ground.supports.rtl.footing, 'assumed');
  for (const line of [ground.stack[0], ground.navigation, ground.catalog[1], ground.conventions[1], ground.supports.rtl]) {
    assert.equal(line.changes_build, undefined, 'only an existing screen changes the build');
  }

  const decisions = holdUnsupportedClaims({
    decisions: [],
    settled: [
      { id: 'local', text: 'Data stays on the device.', source: 'PROJECT.md: data stays on the device', footing: 'stated' },
      { id: 'sync', text: 'Habits sync through iCloud.', source: 'PROJECT.md: habits sync', footing: 'stated' },
      { id: 'sheet', text: 'Adding opens a sheet.', source: 'iOS Human Interface Guidelines: sheets', footing: 'stated' },
    ],
    notes: [],
  }, read);
  assert.deepEqual(decisions.settled.map((l) => l.footing), ['stated', 'assumed', 'stated']);
  assert.match(decisions.settled[1].unsupported, /PROJECT\.md does not mention habits sync through icloud/);
});

test('a ref that names a person, a pinned scan or a page is not read as a file, and nothing changed keeps the object', () => {
  const read = () => { throw new Error('nothing here cites a file'); };
  const ground = {
    stack: [
      { k: 'storage', v: 'SQLite', footing: 'stated', ref: 'stated by Product, 2026-12-01' },
      { k: 'ui', v: 'SwiftUI', footing: 'read', ref: 'Package.swift, 1a2b3c4, 2026-12-01' },
      { k: 'os', v: 'iOS 17', footing: 'read', ref: 'https://example.com/Package.swift' },
      { k: 'sync', v: 'iCloud', footing: 'assumed', ref: 'PROJECT.md' },
    ],
    navigation: { pattern: 'Tab bar', places: [], footing: 'stated', ref: 'team rules' },
    catalog: [],
    conventions: [],
    risk_areas: [],
    notes: [],
  };
  assert.equal(holdUnsupportedClaims(ground, read), ground);
});

test('a cited name found in two folders is checked against each: the team rules in .playout/AGENTS.md are not lost behind the repo AGENTS.md', async (t) => {
  const ground = {
    ...outputs.ground,
    conventions: [
      { id: 'confirm', text: 'Deletes are confirmed in an alert', footing: 'stated', ref: 'AGENTS.md' },
      { id: 'undo', text: 'Deletes can be undone', footing: 'stated', ref: 'AGENTS.md' },
    ],
  };
  const files = {
    'AGENTS.md': '# Repo rules\n\nIndent with two spaces.\n',
    '.playout/AGENTS.md': '# Team rules\n\nDeletes are confirmed in an alert.\n',
  };
  const { ctx } = await makeFeature(t, { files, script: { ground } });
  const entry = await runStage(ctx, 'ground');
  assert.equal(entry.ok, true, entry.errors.join('; '));
  const [confirm, undo] = ctx.record.stage.ground.conventions;
  assert.equal(confirm.footing, 'stated', 'the team rules say it, so it stays a fact');
  assert.equal(undo.footing, 'assumed', 'neither file says it');
  assert.match(undo.unsupported, /AGENTS\.md does not mention deletes can undone/);
});

test('a ref that is an absolute path inside the project is read, and one outside it is not', async (t) => {
  const { ctx } = await makeFeature(t, { files: { 'Sources/Store.swift': 'import SwiftData\n\n@Model final class Habit {}\n' } });
  const inside = path.join(ctx.projectDir, 'Sources', 'Store.swift');
  const outside = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pl439-outside-')), 'Store.swift');
  t.after(() => fs.rmSync(path.dirname(outside), { recursive: true, force: true }));
  fs.writeFileSync(outside, 'import SwiftData\n');
  const read = citedReader(ctx);
  const ground = holdUnsupportedClaims({
    stack: [
      { k: 'storage', v: 'SwiftData', footing: 'read', ref: `${inside}:1` },
      { k: 'model', v: 'SwiftData', footing: 'read', ref: outside },
    ],
  }, read);
  assert.equal(ground.stack[0].footing, 'read', 'the file is inside the project and says it');
  assert.equal(ground.stack[1].footing, 'assumed', 'a file outside the project is never read');
  assert.match(ground.stack[1].unsupported, /could not be read/);
});
