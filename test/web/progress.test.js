import assert from 'node:assert/strict';
import test from 'node:test';

import { canRunAgain, checkWords, cleanupWords, progressOf, runName, sameBuild, stripWords, tally } from '../../src/web/js/backlog/progress.js';

const plan = { type: 'status', stage: 'build', build: { steps: [['form', 'history'], ['streak']], left: [] } };
const of = (orders, type = 'status', more = {}) => ({ type, stage: 'build', orders, ...more });
const ended = (orders, ok = true) => of(orders, 'usage', { entry: { stage: 'build', ok } });
const check = (name, state) => ({ type: 'check', stage: 'review', check: { name, state, command: `run ${name}` } });

test('a build says which orders are in flight, queued and finished', () => {
  const none = progressOf([]);
  assert.deepEqual([none.steps, none.inflight, none.queued], [[], [], []]);
  const going = progressOf([plan, of(['form']), of(['history']), ended(['form'])]);
  assert.deepEqual([going.step, going.inflight, going.queued, [...going.finished]], [0, ['history'], ['streak'], [['form', true]]]);
  const next = progressOf([plan, ended(['form']), ended(['history'], false)]);
  assert.deepEqual([next.step, next.inflight, next.queued], [1, ['streak'], []]);
});

test('a review says what it is doing, and its checks start over after a fix', () => {
  const doing = (events) => progressOf(events).doing;
  assert.deepEqual(doing([check('build', 'running')]), { kind: 'check', name: 'build' });
  assert.equal(doing([check('build', 'running'), check('build', 'passed')]), null);
  assert.deepEqual(doing([{ type: 'status', stage: 'review', step: 'reviewer' }]), { kind: 'reviewer' });
  const fix = { type: 'status', stage: 'fix', orders: ['form'] };
  assert.deepEqual(doing([fix]), { kind: 'fix', orders: ['form'] });
  const again = progressOf([check('build', 'passed'), check('test', 'failed'), fix, fix, { ...fix, type: 'usage' }, check('build', 'running')]);
  assert.deepEqual(again.checks.map((c) => [c.name, c.state]), [['build', 'running']]);
});

test('a check that was not run is neither passed nor failed', () => {
  const checks = [{ ok: false }, { ok: null, not_run: 'the build failed' }, { ok: null, not_run: 'the build failed' }];
  assert.deepEqual(tally(checks), { passed: 0, failed: 1, ran: 1, notRun: 2, total: 3 });
  assert.equal(checkWords(checks), '1 failed, 2 not run');
  assert.equal(checkWords([{ ok: true }, { ok: true }]), '2 of 2 passed');
  assert.equal(checkWords([]), 'no checks ran');
});

const keyOf = (id) => ({ form: 'HT-1', history: 'HT-2', streak: 'HT-3' })[id] ?? id;
const job = (over) => ({ state: 'running', kind: 'run', plan: [], stages: {}, entries: [], lines: [], line: 'Starting', ...over });
const words = (over, reply) => stripWords(job(over), reply, keyOf);

test('the strip names what is happening for each kind of job', () => {
  const named = (w) => [w.title, w.what];
  assert.deepEqual(named(words({ stage: 'layout', plan: ['layout'] })), ['Layout', '']);
  assert.deepEqual(named(words({ stage: 'facts', plan: ['ground', 'research', 'facts'] })), ['Facts', '3 of 3']);
  assert.deepEqual(named(words({ stage: 'export', plan: ['ground', 'export'] })), ['Export', '']);
  assert.deepEqual(named(words({ kind: 'build', stage: 'build' }, { events: [plan] })), ['Build', 'HT-1, HT-2']);
  assert.deepEqual(named(words({ kind: 'build', stage: 'build', request: { stage: 'build', orders: ['form', 'history', 'streak'] } })), ['Build', 'HT-1, HT-2 +1']);
  assert.deepEqual(named(words({ kind: 'review', stage: 'review' }, { events: [check('test', 'running')] })), ['Review', 'Tests']);
  assert.deepEqual(named(words({ kind: 'ask', stage: 'ask' })), ['Ask', '']);
  assert.deepEqual(named(words({ kind: 'draft', stage: 'draft' })), ['Draft', '']);
  assert.deepEqual(named(words({ kind: 'setup', stage: 'setup' })), ['Set-up', '']);
});

test('the strip says how each job ended', () => {
  const over = (more, reply) => words({ state: 'done', ...more }, reply);
  assert.equal(over({ stage: 'export', plan: ['ground', 'research', 'export'], entries: [{ stage: 'ground' }, { stage: 'research' }] }).title, 'Ground to Research done');
  const waiting = over({ stage: 'decisions', plan: ['decisions', 'layout'], entries: [{ stage: 'decisions' }], waiting: { stage: 'layout', reason: 'decisions', why: 'decisions are still open' } });
  assert.deepEqual([waiting.title, waiting.line], ['Decisions done', 'Waiting before Layout: decisions are still open. Choose them in Decide, then lay it out again.']);
  assert.deepEqual([over({ kind: 'build' }, { result: { built: ['form'] } }).what, over({ kind: 'build' }, { result: { built: [] } }).what], ['HT-1', 'nothing to build']);
  assert.equal(over({ kind: 'review' }, { result: { checks: [{ ok: false }, { not_run: 'x' }] } }).what, '1 failed, 1 not run');
  const failed = words({ state: 'failed', kind: 'build', error: 'form, history: no reply' }, { result: { stopped: { orders: ['form'] } } });
  assert.deepEqual([failed.title, failed.what, failed.line], ['Build failed', 'HT-1', 'HT-1, HT-2: no reply']);
  assert.equal(words({ state: 'stopped', kind: 'review' }).line, 'Stopped. The last result is unchanged.');
  assert.equal(words({ state: 'failed', stage: 'export', stages: { layout: 'failed', export: 'running' } }).title, 'Layout failed');
});

// PL-236: the one name of an ended run, which Agent activity's rows say here and from the server (src/server/activity.js)
test('an ended run is named by the first and last stages it ran, else by the stage it waits before', () => {
  const entries = (...stages) => stages.map((stage) => ({ stage }));
  assert.equal(runName({ entries: entries('ground', 'research'), stage: 'export' }), 'Ground to Research');
  assert.equal(runName({ entries: entries('facts'), stage: 'facts' }), 'Facts');
  assert.equal(runName({ entries: entries('ground', 'research', 'ground'), stage: 'export' }), 'Ground to Research');
  assert.equal(runName({ entries: entries('ground'), stage: 'layout' }), 'Ground to Layout', 'stopped in Layout, it worked on Layout');
  const waiting = { stage: 'decisions', reason: 'facts', why: 'x' };
  assert.equal(runName({ entries: [], waiting, stage: 'export' }), 'Decisions');
  assert.equal(runName({ entries: entries('ground', 'facts'), waiting, stage: 'decisions' }), 'Ground to Facts', 'not the stage it waits before');
  assert.equal(runName({ entries: [], stage: 'export' }), 'Run');
});

test('run again is offered where the same run can be started, and builds what it set out to build', () => {
  assert.equal(canRunAgain(job({ request: { stage: 'layout' } })), true);
  assert.equal(canRunAgain(job({ request: {} })), false);
  assert.equal(canRunAgain(job({ kind: 'build', request: { stage: 'build' } })), true);
  assert.equal(canRunAgain(job({ kind: 'review', request: { stage: 'review' } })), true);
  assert.equal(canRunAgain(job({ kind: 'ask', request: { stage: 'ask' } })), false);

  assert.deepEqual(sameBuild({ orders: ['history'] }, [plan], {}), ['history']);
  assert.equal(sameBuild({}, [], {}), null);
  const record = { stage: { plan: { orders: [{ id: 'form', waits: [] }, { id: 'history', waits: [] }, { id: 'streak', waits: ['form'] }] } }, orders: { form: { state: 'held', by: 'agent' } } };
  assert.deepEqual(sameBuild({}, [plan], record), ['form', 'history', 'streak']);
  record.orders.form = { state: 'held', by: 'Lane' };
  assert.deepEqual(sameBuild({}, [plan], record), ['history']);
});

test('a change to a drawing reads in plain words in the job strip, not by its stage name', () => {
  assert.equal(words({ kind: 'redraw', stage: 'redraw', state: 'running' }).title, 'Changing the drawing');
  assert.equal(words({ kind: 'redraw', stage: 'redraw', state: 'done' }).title, 'Drawing changed');
  assert.equal(words({ kind: 'redraw', stage: 'redraw', state: 'stopped' }).title, 'Drawing change stopped');
  assert.equal(words({ kind: 'redraw', stage: 'redraw', state: 'failed', error: 'no reply' }).title, 'Drawing change failed');
});

test('a stop across several folders says how it left each one, by its label', () => {
  const words = cleanupWords({
    git: { commits: [{ label: 'iOS app', title: 'Form' }, { label: 'API', title: 'Form' }] },
    cleanup: {
      git: true,
      folders: [
        { label: 'iOS app', branch: 'playout/stopped-a', restored: [], removed: ['app/b.swift'], left: [] },
        { label: 'API', branch: null, restored: [], removed: [], left: [] },
      ],
      plain: ['docs'],
    },
  });
  assert.equal(words, 'One finished step stays committed. iOS app: the unfinished work is on the branch playout/stopped-a, and the one file the agents changed is back as at the last commit. API: the agents had changed nothing since the last commit. docs: not under git, so what the agents changed there stays as it is. Your own changes were not touched.');
});
