import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { parseTargets, runEnd } from '../../src/server/cli.js';
import { runPipeline, WAITING } from '../../src/server/pipeline.js';
import { localFeatureDir, readRecord } from '../../src/server/store.js';
import { OWN } from '../../src/core/record.js';
import { makeFeature, tempDir, useHome, write } from './helpers.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const playout = (...args) => spawnSync(process.execPath, [path.join(root, 'bin', 'playout.js'), ...args], { encoding: 'utf8', env: process.env, timeout: 60_000 });

test('targets are read as a list of targets and their states', () => {
  assert.deepEqual(parseTargets('iphone, duo/closed,duo/open-landscape'), ['iphone', { id: 'duo', states: ['closed', 'open-landscape'] }]);
  assert.equal(parseTargets(undefined), undefined);
});

// PL-370: the command line keeps its --auto hint where --auto would go on, and says what to do for every reason.
test('a run that waits for people ends by saying what for and what to do from the command line', () => {
  const end = (stage, reason) => runEnd({ ok: true, ran: [], stopped: null, waiting: { stage, reason, why: WAITING[reason] } });
  assert.deepEqual(Object.keys(WAITING).sort(), ['concept', 'decisions', 'facts'], 'every reason a run waits has a hint here');
  assert.equal(end('decisions', 'facts'), 'waiting before decisions: the facts need a confirmed answer. Confirm them in the Decide step, or run with --auto.');
  assert.equal(end('layout', 'decisions'), 'waiting before layout: decisions are still open. Choose them with playout choose, or run with --auto.');
  // A run with --auto waits here too: it says how to redraw them instead.
  assert.equal(end('layout', 'concept'), 'waiting before layout: the decisions are from earlier concept settings. Run with --from decisions to redraw them.');
  assert.equal(runEnd({ ok: true, ran: [], stopped: null, waiting: null }), 'done');
  assert.equal(runEnd({ ok: false, ran: [], stopped: { stage: 'layout', why: 'no reply' }, waiting: null }), 'stopped at layout: no reply');
});

test('init, projects, new and export work from the command line', (t) => {
  useHome(t);
  const dir = tempDir(t);

  const init = playout('init', dir, '--name', 'Habits', '--targets', 'iphone/portrait', '--json');
  assert.equal(init.status, 0, init.stderr);
  assert.equal(JSON.parse(init.stdout).name, 'Habits');
  assert.match(playout('projects').stdout, /^Habits\t/);

  write(dir, { 'brief.md': '# Streaks\n\nShow a streak.\n' });
  const made = playout('new', dir, '--brief', path.join(dir, 'brief.md'));
  assert.equal(made.stdout.trim(), 'streaks', made.stderr);
  assert.equal(playout('new', dir, '--brief', 'Add reminders', '--id', 'remind').stdout.trim(), 'remind');

  const exported = playout('export', dir, 'streaks');
  assert.equal(exported.status, 0, exported.stderr);
  const machine = JSON.parse(playout('export', dir, 'streaks', '--json').stdout);
  assert.equal(machine.out, exported.stdout.trim());
  // The exported record copy is history: it stays on this Mac, under $PLAYOUT_HOME.
  assert.equal(machine.artifacts.record, path.join(localFeatureDir(dir, 'streaks'), 'out', 'record.json'));
  assert.ok(fs.existsSync(machine.artifacts.record));
  assert.ok(!fs.existsSync(path.join(machine.out, 'record.json')));
  assert.equal(machine.artifacts.spec, null);
});

test('mistakes exit non-zero and say what to do, on stderr', (t) => {
  useHome(t);
  const dir = tempDir(t);

  const unknown = playout('dance');
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /unknown command "dance"[\s\S]*Usage:/);
  assert.equal(playout('run', dir).status, 2);

  const empty = playout('run', dir, 'x');
  assert.equal(empty.status, 1);
  assert.match(empty.stderr, /playout init/);
  assert.equal(empty.stdout, '');

  playout('init', dir);
  playout('new', dir, '--brief', 'Add reminders', '--id', 'remind');
  assert.match(playout('build', dir, 'remind').stderr, /up to "plan" first/);
  const attempt = playout('attempt', '--sample', dir);
  assert.equal(attempt.status, 2);
  assert.match(attempt.stderr, /missing --scaffold/);
  assert.equal(playout('--help').status, 0);
});

const web = fs.existsSync(path.join(root, 'src', 'server', 'http.js'));

test('serve hands over to the web server', { skip: !web }, (t) => {
  useHome(t);
  const result = playout('serve', '--port', '70000');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /port is a number/);
});

test('serve says so while there is no web app', { skip: web }, () => {
  for (const args of [[], ['serve']]) {
    const result = playout(...args);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /web app not built yet/);
  }
});

test('build takes --order, more than once', (t) => {
  useHome(t);
  const dir = tempDir(t);
  playout('init', dir);
  playout('new', dir, '--brief', 'Add reminders', '--id', 'remind');
  const file = path.join(dir, '.playout', 'features', 'remind', 'record.json');
  const record = JSON.parse(fs.readFileSync(file, 'utf8'));
  record.stage.plan = { orders: [{ id: 'first', waits: [] }, { id: 'second', waits: ['first'] }, { id: 'third', waits: ['second'] }] };
  fs.writeFileSync(file, JSON.stringify(record));

  const waiting = playout('build', dir, 'remind', '--order', 'first', '--order', 'third');
  assert.equal(waiting.status, 1);
  assert.match(waiting.stderr, /"third" waits for "second"/);
  assert.match(playout('build', dir, 'remind', '--order', 'first', '--order', 'nope').stderr, /no work order "nope"/);
});

test('build cannot start while a visitor behavior correction awaits approval or product review', (t) => {
  useHome(t);
  const dir = tempDir(t);
  const config = path.join(dir, 'routing.json');
  write(dir, { 'routing.json': { build: { provider: 'test-no-agent', mode: 'invalid-if-reached' } } });
  assert.equal(playout('init', dir).status, 0);
  assert.equal(playout('new', dir, '--brief', 'Add reminders', '--id', 'remind').status, 0);
  const file = path.join(dir, '.playout', 'features', 'remind', 'record.json');
  const record = JSON.parse(fs.readFileSync(file, 'utf8'));
  record.stage.plan = { orders: [{ id: 'setup', waits: [] }] };
  record.profilePendingCorrection = { status: 'pending' };
  record.assumptionResolutions = { items: [{ action: 'correct', changesProductBehavior: true }] };
  fs.writeFileSync(file, JSON.stringify(record));
  const pending = playout('build', dir, 'remind', '--config', config);
  assert.equal(pending.status, 1);
  assert.match(pending.stderr, /Waiting for profile correction/);

  record.profilePendingCorrection.status = 'applied';
  record.comments.push({ on: { kind: 'slice', ref: 'abc' }, state: 'open' });
  fs.writeFileSync(file, JSON.stringify(record));
  const review = playout('build', dir, 'remind', '--config', config, '--order', 'setup', '--all');
  assert.equal(review.status, 1);
  assert.match(review.stderr, /Product must review the correction before work can start/);

  record.comments[0].state = 'settled';
  fs.writeFileSync(file, JSON.stringify(record));
  const settled = playout('build', dir, 'remind', '--config', config);
  assert.match(settled.stderr, /mode "invalid-if-reached" is unknown/);
});

test('choose takes a proposed option with a note, or an answer in own words as text or from a file', async (t) => {
  const { ctx, dir, id } = await makeFeature(t);
  await runPipeline(ctx, { to: 'facts', auto: true });
  await runPipeline(ctx, { to: 'decisions' });
  const record = () => readRecord(dir, id);

  const own = playout('choose', dir, id, 'frequency', '--own', 'Count a week as kept when four days are done.', '--json');
  assert.equal(own.status, 0, own.stderr);
  assert.deepEqual([JSON.parse(own.stdout).option, JSON.parse(own.stdout).own.text], [OWN, 'Count a week as kept when four days are done.']);
  // --own is always the words: a long line is not taken for a path, nor a word that names a file.
  const long = `Keep the streak ${'for one missed day a week, '.repeat(14)}and say so on the day.`;
  assert.ok(long.length > 380);
  const written = playout('choose', dir, id, 'missed', '--own', long);
  assert.equal(written.status, 0, written.stderr);
  assert.equal(written.stdout.trim(), 'missed: own words');
  assert.equal(record().own.missed.text, long);
  write(dir, { 'missed.md': 'Keep the streak for one missed day a week.\n\nSay so on the day.\n' });
  assert.equal(playout('choose', dir, id, 'missed', '--own', path.join(dir, 'missed.md')).status, 0);
  // The person's words are kept exactly, a path in them included.
  assert.equal(record().own.missed.text, path.join(dir, 'missed.md'), 'a file name given to --own is the words');
  assert.equal(playout('choose', dir, id, 'missed', '--own-file', path.join(dir, 'missed.md')).status, 0);
  assert.equal(record().own.missed.text, 'Keep the streak for one missed day a week.\n\nSay so on the day.');
  assert.equal(record().own.missed.by, 'command line');
  // Words that start with a dash go in after "=".
  assert.equal(playout('choose', dir, id, 'missed', '--own=--note keeps the streak').status, 0);
  assert.equal(record().own.missed.text, '--note keeps the streak');
  assert.match(playout('--help').stdout, /--own=<text> when the words start with a dash/);
  const missing = playout('choose', dir, id, 'missed', '--own-file', path.join(dir, 'nope.md'));
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /no file/);

  assert.equal(playout('choose', dir, id, 'history', 'month', '--note', 'They look back by month.').status, 0);
  assert.equal(record().choices.history.note, 'They look back by month.');

  assert.equal(playout('choose', dir, id, 'history', 'month', '--own', 'Both.').status, 2);
  assert.equal(playout('choose', dir, id, 'history', '--own', 'Words.', '--own-file', path.join(dir, 'missed.md')).status, 2);
  assert.equal(playout('choose', dir, id, 'history', '--own', 'Words.', '--note', 'A note.').status, 2);
  const blank = playout('choose', dir, id, 'history', '--own', '   ');
  assert.equal(blank.status, 1);
  assert.match(blank.stderr, /An answer/);
  assert.match(playout('choose', dir, id, 'nope', 'month').stderr, /no decision "nope"/);
  assert.equal(record().choices.history.option, 'month', 'a refused answer changes nothing');
});
