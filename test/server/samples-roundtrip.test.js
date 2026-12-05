// PL-050's round trip: every sample and test project, in throwaway folders, is moved, saved, cloned fresh and
// opened again, and nothing is lost (docs/REPOSITORY-FORMAT.md sections 5 and 10).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { PROJECT_GITATTRIBUTES, PROJECT_GITIGNORE, classifyProjectFile, isTrackedProjectFile } from '../../src/core/project-files.js';
import { exportOutputs, rebuildOutputs } from '../../src/server/pipeline.js';
import { openContext } from '../../src/server/stage.js';
import { addProject, listFeatures, localFeatureDir, readProject, readRecord, saveRecord, writeProjectFile } from '../../src/server/store.js';
import { fakeSheets, tempDir, useHome } from './helpers.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const from = (rel) => path.join(ROOT, rel);
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

const RECORDS = ['samples/trail-notes/record.json', 'test/core/fixtures/habit-record.json', 'test/core/fixtures/legacy-v1-handoff.json'];
const PROJECTS = [
  // The sample ships moved already (PL-124); the test project still covers the move from version 1.
  { name: 'habit-tracker sample', v: 2, files: { 'PROJECT.md': 'samples/habit-tracker/.playout/PROJECT.md', 'AGENTS.md': 'samples/habit-tracker/.playout/AGENTS.md', 'playout.json': 'samples/habit-tracker/.playout/playout.json', 'settings-log.jsonl': 'samples/habit-tracker/.playout/settings-log.jsonl' } },
  { name: 'habit test project', files: { 'playout.json': 'test/core/fixtures/habit-project.json' } },
];

function hashTree(root) {
  const out = {};
  const walk = (rel) => {
    for (const entry of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const next = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(next);
      else out[next] = `${createHash('sha256').update(fs.readFileSync(path.join(root, next))).digest('hex')} ${fs.statSync(path.join(root, next)).mtimeMs}`;
    }
  };
  walk('');
  return out;
}

/** Every regenerable file under a project's .playout (tracked outputs included), by path, with its bytes as text. */
function regenerable(dot) {
  const out = {};
  const walk = (rel) => {
    for (const entry of fs.readdirSync(path.join(dot, rel), { withFileTypes: true })) {
      const next = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(next);
      else if (['regenerable', 'tracked-output'].includes(classifyProjectFile(next)) && next.startsWith('features/')) out[next] = fs.readFileSync(path.join(dot, next), 'utf8');
    }
  };
  walk('');
  return out;
}

/** What a person sees of a record: everything but the times a save moves. */
const content = ({ updated: _, ...rest }) => rest;

for (const sample of PROJECTS) {
  test(`round trip: ${sample.name} with every sample record moves, saves, clones fresh and opens the same`, async (t) => {
    useHome(t);
    const deps = { sheets: fakeSheets() };
    const dir = path.join(tempDir(t), 'project');
    const dot = path.join(dir, '.playout');
    fs.mkdirSync(dot, { recursive: true });
    for (const [name, source] of Object.entries(sample.files)) fs.copyFileSync(from(source), path.join(dot, name));
    if (!sample.files['PROJECT.md']) fs.writeFileSync(path.join(dot, 'PROJECT.md'), '# Habits\n');
    if (!sample.files['AGENTS.md']) fs.writeFileSync(path.join(dot, 'AGENTS.md'), 'Given, When, Then.\n');
    for (const source of RECORDS) {
      const record = JSON.parse(fs.readFileSync(from(source), 'utf8'));
      // Two fixtures share an id: the copy of the second gets one of its own, as a second feature would.
      if (fs.existsSync(path.join(dot, 'features', record.id))) record.id = `${record.id}-2`;
      fs.mkdirSync(path.join(dot, 'features', record.id), { recursive: true });
      fs.writeFileSync(path.join(dot, 'features', record.id, 'record.json'), `${JSON.stringify(record, null, 2)}\n`);
      fs.writeFileSync(path.join(dot, 'features', record.id, 'log.jsonl'), `${JSON.stringify({ at: record.created, by: 'playout', seat: 'agent', op: 'example', args: {} })}\n`);
    }
    const ids = listFeatures(dir).map((f) => f.id);
    assert.equal(ids.length, RECORDS.length);
    const before = Object.fromEntries(ids.map((id) => [id, readRecord(dir, id)]));
    const settingsBefore = JSON.parse(fs.readFileSync(path.join(dot, 'playout.json'), 'utf8'));
    assert.equal(settingsBefore.v, sample.v ?? 1);

    // Moved: version 2, and every record reads the same.
    addProject(dir);
    const moved = JSON.parse(fs.readFileSync(path.join(dot, 'playout.json'), 'utf8'));
    assert.deepEqual({ ...moved, v: settingsBefore.v }, settingsBefore, 'only "v" changed: these settings name no full path');
    assert.equal(moved.v, 2);
    for (const id of ids) assert.deepEqual(readRecord(dir, id), before[id], `${id} reads the same after the move`);
    const afterMove = hashTree(dot);
    readProject(dir);
    assert.deepEqual(hashTree(dot), afterMove, 'opening it again changes nothing');

    // Saved: outputs written (pictures drawn by stand-in sheets), a record and the project prose saved the usual way.
    for (const id of ids) await exportOutputs(openContext(dir, id, { deps }), { pictures: true });
    const first = ids[0];
    saveRecord(dir, { ...readRecord(dir, first), updated: new Date().toISOString() }, { at: new Date().toISOString(), by: 'Lane', seat: 'lead', op: 'touch', args: {} });
    writeProjectFile(dir, 'PROJECT.md', `${fs.readFileSync(path.join(dot, 'PROJECT.md'), 'utf8')}\nSaved once more.\n`);
    // Every regenerable output, tracked or not: what a fresh checkout must get back.
    const outputs = regenerable(dot);
    assert.ok(Object.keys(outputs).some((rel) => rel.endsWith('/out/spec.md')), 'the decided samples have specs');
    assert.ok(Object.keys(outputs).some((rel) => /\/out\/wires\/[^/]+\.png$/.test(rel)), 'and drawings');
    assert.ok(Object.keys(outputs).some((rel) => rel.endsWith('/wires.key')));

    // Spec Kit's published files for one feature: canonical, so the clone gets its working files back from them.
    fs.mkdirSync(path.join(dot, 'features', first, 'speckit'), { recursive: true });
    fs.writeFileSync(path.join(dot, 'features', first, 'speckit', 'spec.md'), '# Spec\n');
    fs.writeFileSync(path.join(dot, 'features', first, 'speckit', 'clarify.json'), '{ "questions": [] }\n');

    // Committed with the offered ignore file, cloned fresh, and opened with an empty Playout home.
    fs.writeFileSync(path.join(dot, '.gitignore'), PROJECT_GITIGNORE);
    fs.writeFileSync(path.join(dot, '.gitattributes'), PROJECT_GITATTRIBUTES);
    git(dir, 'init', '-q');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'throwaway');
    for (const file of git(dir, 'ls-files').trim().split('\n')) {
      assert.ok(isTrackedProjectFile(file.replace(/^\.playout\//, '')), `${file} is tracked by the format`);
      assert.ok(!fs.readFileSync(path.join(dir, file), 'utf8').includes(dir), `${file} names the machine folder`);
    }
    const clone = path.join(tempDir(t), 'clone');
    git(path.dirname(clone), 'clone', '-q', dir, clone);
    const home = process.env.PLAYOUT_HOME;
    process.env.PLAYOUT_HOME = tempDir(t);
    try {
      // A partial checkout: one feature keeps its tracked drawings with one edited by hand and one missing, and no
      // wires.key (it is this Mac's); the others lost their outputs.
      const drawn = ids.find((id) => fs.existsSync(path.join(clone, '.playout', 'features', id, 'out', 'wires')));
      const wires = path.join(clone, '.playout', 'features', drawn, 'out', 'wires');
      const pngs = fs.readdirSync(wires).filter((name) => name.includes('__')).sort();
      assert.ok(pngs.length >= 2 && !fs.existsSync(path.join(clone, '.playout', 'features', drawn, 'wires.key')));
      fs.writeFileSync(path.join(wires, pngs[0]), 'edited by hand');
      fs.rmSync(path.join(wires, pngs[1]));
      for (const id of ids.filter((id) => id !== drawn)) fs.rmSync(path.join(clone, '.playout', 'features', id, 'out'), { recursive: true, force: true });
      addProject(clone);
      const rebuilt = await rebuildOutputs(clone, deps);
      assert.ok(rebuilt.length >= 2);
      for (const id of ids) assert.deepEqual(content(readRecord(clone, id)), content(readRecord(dir, id)), `${id} reads the same in the clone`);
      assert.deepEqual(regenerable(path.join(clone, '.playout')), outputs, 'every regenerable output rebuilt as it was');
      // Spec Kit's commands and context come back beside its canonical files.
      const work = path.join(localFeatureDir(clone, first), 'speckit');
      for (const rel of ['commands/specify.md', 'commands/clarify.md', 'context.md']) assert.ok(fs.existsSync(path.join(work, rel)), `speckit/${rel} rebuilt`);
      assert.equal(fs.readFileSync(path.join(clone, '.playout', 'PROJECT.md'), 'utf8'), fs.readFileSync(path.join(dot, 'PROJECT.md'), 'utf8'));
      assert.deepEqual(readProject(clone).absent, []);
    } finally {
      process.env.PLAYOUT_HOME = home;
    }
  });
}
