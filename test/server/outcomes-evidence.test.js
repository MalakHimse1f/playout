// PL-028: delivery evidence for Outcomes is read through git and gh. A stub stands in for both: no test reaches GitHub.

import assert from 'node:assert/strict';
import test from 'node:test';

import { readEvidence } from '../../src/server/outcomes.js';

const PULLS = [{ number: 3, title: 'Habit tracker', headRefName: 'habit-tracker', body: '', createdAt: '2026-12-01T00:00:00Z', mergedAt: '2026-12-01T05:00:00Z', url: 'https://github.com/o/r/pull/3' }];
const ISSUES = [{ number: 4, title: 'Bug in habit-tracker', body: '', labels: [{ name: 'spec-gap' }], closedAt: '2026-12-02T00:00:00Z', url: 'https://github.com/o/r/issues/4' }];

/** Canned answers by command; `fail` names the commands that throw like execFile does. */
function stub({ fail = {} } = {}) {
  const calls = [];
  const run = async (cmd, args, cwd) => {
    const key = `${cmd} ${args[0]}`;
    calls.push({ key, args, cwd });
    if (fail[key]) throw fail[key];
    if (key === 'git log') return 'abc123\x1f2026-12-01T05:00:00Z\x1fMerge habit-tracker\n\nBody\n\0def456\x1f2026-11-30T00:00:00Z\x1fMerge other\n\0';
    if (key === 'gh auth') return '';
    if (key === 'gh pr') return JSON.stringify(PULLS);
    if (key === 'gh issue') return JSON.stringify(ISSUES);
    throw new Error(`unexpected ${key}`);
  };
  return { run, calls };
}

test('readEvidence reads merged pull requests and closed issues through gh, and merge commits through git', async () => {
  const { run, calls } = stub();
  const ev = await readEvidence('/repo', run);
  assert.equal(ev.github.state, 'ok');
  assert.deepEqual(ev.github.pulls, PULLS);
  assert.deepEqual(ev.github.issues, ISSUES);
  assert.deepEqual(ev.merges.map((m) => m.sha), ['abc123', 'def456']);
  assert.match(ev.merges[0].message, /^Merge habit-tracker/);
  assert.ok(calls.every((c) => c.cwd === '/repo'));
  const pr = calls.find((c) => c.key === 'gh pr').args;
  assert.deepEqual(pr.slice(0, 3), ['pr', 'list', '--state']);
  assert.ok(pr.includes('merged'));
});

test('readEvidence says why GitHub is unavailable and keeps local merges as the fallback', async () => {
  const missing = Object.assign(new Error('spawn gh ENOENT'), { code: 'ENOENT' });
  const absent = await readEvidence('/repo', stub({ fail: { 'gh auth': missing } }).run);
  assert.deepEqual(absent.github, { state: 'missing', note: 'The gh command is not installed on this Mac' });
  assert.equal(absent.merges.length, 2);

  const signedOut = Object.assign(new Error('exit 1'), { code: 1, stderr: 'You are not logged into any GitHub hosts.' });
  const out = await readEvidence('/repo', stub({ fail: { 'gh auth': signedOut } }).run);
  assert.equal(out.github.state, 'signed-out');

  const noRemote = Object.assign(new Error('exit 1'), { code: 1, stderr: 'no git remotes found\nmore' });
  const failed = await readEvidence('/repo', stub({ fail: { 'gh pr': noRemote } }).run);
  assert.deepEqual(failed.github, { state: 'failed', note: 'GitHub could not be read: no git remotes found' });

  const { run, calls } = stub({ fail: { 'git log': new Error('not a git repository') } });
  const noRepo = await readEvidence('/home', run);
  assert.equal(noRepo.github.state, 'no-repo');
  assert.equal(noRepo.merges, null);
  assert.equal(calls.some((c) => c.key.startsWith('gh')), false); // gh is never asked outside a repository
});
