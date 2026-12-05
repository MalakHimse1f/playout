// PL-028: delivery evidence for Outcomes is read through git and gh. A stub stands in for both: no test reaches GitHub.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { readEvidence } from '../../src/server/outcomes.js';

const PULLS = [{ number: 3, title: 'Habit tracker', headRefName: 'habit-tracker', body: '', createdAt: '2026-12-01T00:00:00Z', mergedAt: '2026-12-01T05:00:00Z', url: 'https://github.com/o/r/pull/3', commits: [] }];
const ISSUES = [{ number: 4, title: 'Bug in habit-tracker', body: '', labels: [{ name: 'spec-gap' }], createdAt: '2026-12-01T06:00:00Z', closedAt: '2026-12-02T00:00:00Z', url: 'https://github.com/o/r/issues/4' }];

/** A disposable project with one code folder; `top` is what `git rev-parse --show-toplevel` answers there. */
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'playout-evidence-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const app = path.join(root, 'app');
  fs.mkdirSync(app);
  return { root, app, project: { folders: [{ label: 'app', dir: app }] } };
}

/** Canned answers by command; `fail` names the commands that throw like execFile does. */
function stub({ fail = {}, top, pulls = PULLS, issues = ISSUES } = {}) {
  const calls = [];
  const run = async (cmd, args, cwd) => {
    const key = `${cmd} ${args[0]}`;
    calls.push({ key, args, cwd });
    if (fail[key]) throw fail[key];
    if (key === 'git rev-parse') return `${top ?? cwd}\n`;
    if (key === 'git log') return 'abc123\x1f2026-12-01T05:00:00Z\x1fMerge habit-tracker\n\nBody\n\0def456\x1f2026-11-30T00:00:00Z\x1fMerge other\n\0';
    if (key === 'gh pr') return JSON.stringify(pulls);
    if (key === 'gh issue') return JSON.stringify(issues);
    throw new Error(`unexpected ${key}`);
  };
  return { run, calls };
}

test('readEvidence reads merged pull requests and closed issues through gh, and merge commits through git, in the code folder', async (t) => {
  const { app, project } = fixture(t);
  const { run, calls } = stub();
  const ev = await readEvidence(project, run);
  assert.equal(ev.github.state, 'ok');
  assert.equal(ev.github.note, 'Read from GitHub through gh');
  assert.deepEqual(ev.github.pulls, PULLS);
  assert.deepEqual(ev.github.issues, ISSUES);
  assert.deepEqual(ev.merges.map((m) => m.sha), ['abc123', 'def456']);
  assert.match(ev.merges[0].message, /^Merge habit-tracker/);
  assert.ok(calls.every((c) => c.cwd === app));
  assert.equal(calls.some((c) => c.key === 'gh auth'), false);
  const pr = calls.find((c) => c.key === 'gh pr').args;
  assert.ok(pr.includes('merged') && pr.at(-1).split(',').includes('commits'));
});

test('readEvidence says when only the latest 200 pull requests or issues were read', async (t) => {
  const { project } = fixture(t);
  const many = Array.from({ length: 200 }, (_, n) => ({ ...PULLS[0], number: n }));
  const ev = await readEvidence(project, stub({ pulls: many }).run);
  assert.deepEqual(ev.github.capped, ['pull requests']);
  assert.equal(ev.github.note, 'Read from GitHub through gh: only the latest 200 pull requests');
});

test('readEvidence says why GitHub is unavailable and keeps local merges as the fallback', async (t) => {
  const { project } = fixture(t);
  const missing = Object.assign(new Error('spawn gh ENOENT'), { code: 'ENOENT' });
  const absent = await readEvidence(project, stub({ fail: { 'gh pr': missing } }).run);
  assert.deepEqual(absent.github, { state: 'missing', note: 'The gh command is not installed on this Mac' });
  assert.equal(absent.merges.length, 2);

  const signedOut = Object.assign(new Error('exit 4'), { code: 4, stderr: 'To get started with GitHub CLI, please run:  gh auth login' });
  const out = await readEvidence(project, stub({ fail: { 'gh pr': signedOut } }).run);
  assert.deepEqual(out.github, { state: 'signed-out', note: 'The gh command is not signed in to GitHub' });

  const noRemote = Object.assign(new Error('exit 1'), { code: 1, stderr: 'no git remotes found\nmore' });
  const failed = await readEvidence(project, stub({ fail: { 'gh pr': noRemote } }).run);
  assert.deepEqual(failed.github, { state: 'failed', note: 'GitHub could not be read: no git remotes found' });
});

test('readEvidence reads only a code folder that is the top of its own repository', async (t) => {
  const { root, project } = fixture(t);

  // Inside a bigger repository (Playout's home in a checkout, say): that repository's records are not this project's.
  const nested = stub({ top: root });
  const inside = await readEvidence(project, nested.run);
  assert.equal(inside.github.state, 'no-repo');
  assert.equal(inside.merges, null);
  assert.deepEqual(nested.calls.map((c) => c.key), ['git rev-parse']);

  const none = stub({ fail: { 'git rev-parse': new Error('not a git repository') } });
  assert.equal((await readEvidence(project, none.run)).github.state, 'no-repo');
  assert.equal(none.calls.some((c) => c.key.startsWith('gh')), false);

  const folderless = stub();
  const home = await readEvidence({ folders: [] }, folderless.run);
  assert.deepEqual(home.github, { state: 'no-folder', note: 'This project has no code folder on this Mac' });
  assert.deepEqual(folderless.calls, []);
  const gone = await readEvidence({ folders: [{ label: 'app', dir: path.join(root, 'moved-away') }] }, folderless.run);
  assert.equal(gone.github.state, 'no-folder');
});
