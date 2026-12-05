import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  addProject, featureDir, freeFeatureId, hasSources, listFeatures, listProjects, readProject, readRecord,
  repoFiles, saveRecord, writeProjectFile,
} from '../../src/server/store.js';
import { tempDir, useHome, write } from './helpers.js';

test('init creates .playout from defaults and options, keeps existing files and registers once', (t) => {
  const home = useHome(t);
  const dir = tempDir(t);
  write(dir, { '.playout/PROJECT.md': 'mine\n', 'AGENTS.md': 'repo rules\n' });

  const project = addProject(dir, { name: 'Habits', targets: ['duo'] });
  addProject(dir, {});

  assert.equal(project.projectMd, 'mine\n');
  assert.equal(project.repoAgentsMd, 'repo rules\n');
  assert.equal(project.repoDir, dir);
  assert.deepEqual(project.settings.targets, [{ id: 'duo', states: ['closed', 'open-landscape'] }]);
  // A new project starts with what the measured attempts found best: a mid-size model plans, a small one builds.
  assert.deepEqual(project.settings.routing, { default: { provider: 'claude', model: 'sonnet', effort: 'medium' }, build: { model: 'haiku' } });
  assert.deepEqual(listProjects(), [{ dir, name: 'Habits' }]);
  assert.ok(fs.existsSync(path.join(home, 'projects.json')));
});

test('a project without a repository lives under the home folder', (t) => {
  const home = useHome(t);
  const project = addProject(null, { name: 'Idea Only' });
  assert.equal(project.dir, path.join(home, 'projects', 'idea-only'));
  assert.equal(project.repoDir, null);
});

test('records are saved atomically with an appended log', (t) => {
  useHome(t);
  const dir = tempDir(t);
  addProject(dir, { name: 'P' });
  saveRecord(dir, { id: 'one', title: 'One', created: '1', updated: '1' }, { op: 'new' });
  saveRecord(dir, { id: 'one', title: 'One', created: '1', updated: '2' }, [{ op: 'a' }, { op: 'b' }]);

  assert.equal(readRecord(dir, 'one').updated, '2');
  const log = fs.readFileSync(path.join(featureDir(dir, 'one'), 'log.jsonl'), 'utf8').trim().split('\n');
  assert.deepEqual(log.map((line) => JSON.parse(line).op), ['new', 'a', 'b']);
  assert.deepEqual(fs.readdirSync(featureDir(dir, 'one')).sort(), ['log.jsonl', 'record.json']);
  assert.deepEqual(listFeatures(dir).map((f) => f.id), ['one']);
  assert.equal(freeFeatureId(dir, 'One'), 'one-2');
});

test('errors say what to do', (t) => {
  useHome(t);
  const dir = tempDir(t);
  assert.throws(() => readProject(dir), (error) => /is not a Playout project/.test(error.message) && error.noProject === dir);
  addProject(dir, { name: 'P' });
  assert.throws(() => readRecord(dir, 'nope'), /no feature "nope"/);
  assert.throws(() => featureDir(dir, '../escape'), /not a feature id/);
  assert.throws(() => writeProjectFile(dir, 'playout.json', '{'), /not valid JSON/);
  assert.throws(() => writeProjectFile(dir, 'other.md', ''), /can be written/);
});

test('repository walking leaves out hidden and generated folders', (t) => {
  const dir = tempDir(t);
  write(dir, { 'README.md': 'x', '.playout/a.js': 'x', 'node_modules/m/i.js': 'x', 'build/o.swift': 'x' });
  assert.equal(hasSources(dir), false);
  write(dir, { 'Sources/App.swift': 'x' });
  assert.equal(hasSources(dir), true);
  assert.deepEqual([...repoFiles(dir)], ['README.md', 'Sources/App.swift']);
});
