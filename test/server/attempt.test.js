import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { runAttempt } from '../../src/server/attempt.js';
import { fakeAgent, fakeSheets, outputs, projectFiles, reply, tempDir, useHome, usage, write } from './helpers.js';

function setup(t, { script } = {}) {
  useHome(t);
  const root = tempDir(t);
  write(path.join(root, 'scaffold'), {
    'AGENTS.md': 'Keep it small.\n',
    'Sources/App.swift': '"habit-name"',
    'tools/ok.mjs': "console.log('ok')",
    '.git/HEAD': 'the scaffold\'s own history',
    'build/old.o': 'x',
    'node_modules/m/index.js': 'x',
  });
  const { '.playout/playout.json': playout, ...files } = projectFiles({ checks: { build: 'node tools/ok.mjs' } });
  write(path.join(root, 'sample'), {
    'brief.md': '# Habit tracker\n\nSet habits and check in daily.\n',
    '.playout/PROJECT.md': files['.playout/PROJECT.md'],
    '.playout/AGENTS.md': files['.playout/AGENTS.md'],
    '.playout/playout.json': playout,
  });
  write(root, { 'config.json': { routing: { default: { model: 'haiku' } }, research: 'recall', playbook: { inflight: 1 } } });
  // The build reply names the project's own check command, as the build check asks.
  const agent = fakeAgent({ build: { ...outputs.build, checks: [{ cmd: 'node tools/ok.mjs', ok: true }] }, ...script });
  const options = {
    scaffold: path.join(root, 'scaffold'),
    sample: path.join(root, 'sample'),
    out: path.join(root, 'run'),
    config: path.join(root, 'config.json'),
    trust: true, // the owner looked at the sample's command and trusts it (PL-148)
    deps: { runAgent: agent.runAgent, sheets: fakeSheets() },
  };
  const read = (name) => fs.readFileSync(path.join(options.out, name), 'utf8');
  return { root, agent, options, read, attempt: () => JSON.parse(read('attempt.json')) };
}

const commits = (app) => execFileSync('git', ['log', '--format=%s', '--reverse'], { cwd: app, encoding: 'utf8' }).trim().split('\n');

test('an attempt copies, plans, builds, checks and leaves everything beside attempt.json', async (t) => {
  const { options, read, attempt, agent } = setup(t);
  const result = await runAttempt({ ...options, id: 'a1' });

  assert.equal(result.failure, null);
  assert.equal(result.ok, true);
  assert.deepEqual(attempt(), result);
  assert.equal(result.id, 'a1');
  assert.deepEqual(result.stages.map((s) => s.stage), ['ground', 'research', 'facts', 'decisions', 'layout', 'plan', 'build', 'build', 'build']);
  assert.equal(result.tokens.total, 9 * usage.total);
  assert.equal(result.tokens.by_stage.build.total, 3 * usage.total);
  assert.equal(result.tokens.cache_read, 9 * usage.cache_read);
  assert.ok(Math.abs(result.cost_usd - 0.09) < 1e-9);
  assert.deepEqual(result.checks.map((c) => [c.name, c.ok]), [['build', true]]);
  assert.deepEqual(result.parts, { found: 1, total: 3 });
  assert.deepEqual(result.shots, { ok: 0, total: 2 });
  assert.ok(agent.calls.every((c) => c.model === 'haiku' && c.provider === 'claude'));

  const app = path.join(options.out, 'app');
  assert.ok(!fs.existsSync(path.join(app, 'build')) && !fs.existsSync(path.join(app, 'node_modules')));
  assert.deepEqual(commits(app), ['scaffold and project files', 'spec, wireframes and work orders', 'build', 'checks']);
  assert.equal(JSON.parse(fs.readFileSync(path.join(app, '.playout', 'playout.json'), 'utf8')).playbook.inflight, 1);
  for (const file of ['brief.md', 'out/spec.md', 'out/record.json', 'out/screens.json', 'metrics.json', 'review.json']) read(file);
  assert.match(read('brief.md'), /check in daily/);
  await assert.rejects(runAttempt(options), /fresh --out folder/);
});

test('--to stops after that stage, without build or checks', async (t) => {
  const { options, agent } = setup(t);
  const result = await runAttempt({ ...options, to: 'facts' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.stages.map((s) => s.stage), ['ground', 'research', 'facts']);
  assert.deepEqual(result.checks, []);
  assert.equal(agent.calls.length, 3);
  assert.equal(fs.existsSync(path.join(options.out, 'review.json')), false);
});

test('a failed stage is written down with what was spent', async (t) => {
  const { options, attempt } = setup(t, { script: { research: reply('', { ok: false, error: 'rate limited' }) } });
  await runAttempt(options);
  assert.equal(attempt().ok, false);
  assert.deepEqual(attempt().failure, { at: 'research', error: 'rate limited' });
  assert.equal(attempt().tokens.total, 2 * usage.total);
});

test('a build that stops is still checked', async (t) => {
  // No JSON at all, also after the repair: the order can be told neither done nor open.
  const { options, attempt } = setup(t, { script: { build: 'I could not finish.' } });
  await runAttempt(options);
  assert.equal(attempt().failure.at, 'build');
  assert.match(attempt().failure.error, /^form: /);
  assert.equal(attempt().checks.length, 1);
  assert.deepEqual(attempt().build, { built: [], open: [], skipped: [], stopped: ['form'], never: ['streak', 'history'] });
});

test('an order reported stuck is left open when the project\'s checks pass, and the attempt goes on', async (t) => {
  const stuck = { ...outputs.build, done: false, summary: 'Stuck.', checks: [] };
  const fine = { ...outputs.build, checks: [{ cmd: 'node tools/ok.mjs', ok: true }] };
  const { options, attempt } = setup(t, { script: { build: (opts) => reply(/^# Build the form$/m.test(opts.prompt) ? stuck : fine) } });
  await runAttempt(options);
  assert.equal(attempt().failure, null);
  assert.deepEqual(attempt().build.open, [{ orders: ['form'], why: 'Stuck.' }]);
  assert.deepEqual([...attempt().build.built].sort(), ['history', 'streak']);
  assert.deepEqual([attempt().build.stopped, attempt().build.never], [[], []]);
});

test('nothing usable still leaves attempt.json saying where and why', async (t) => {
  const { options, attempt, root } = setup(t);
  await runAttempt({ ...options, scaffold: path.join(root, 'missing') });
  assert.equal(attempt().failure.at, 'config');
  assert.match(attempt().failure.error, /does not exist/);

  const bad = setup(t);
  write(bad.root, { 'config.json': { checks: {} } });
  await runAttempt(bad.options);
  assert.match(bad.attempt().failure.error, /--config accepts routing, research, playbook/);
});
