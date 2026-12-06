// PL-396: an autopilot run whose Playout was killed is marked stopped when Playout starts, in the same start-up recovery
// that clears its .drawing/ (PL-209): state stopped with a plain note, `now` emptied, `finished` set. run.json says
// running only while a Playout process runs it: a run this process runs, or one another live Playout on this machine
// names as its own, is left as it is. The process is named in autopilot/.running.json, a local-only file, so run.json,
// a tracked file, holds no machine facts (docs/REPOSITORY-FORMAT.md section 5).
//
// A kill is simulated, not done: run.json and .drawing/ are put back as a run mid-drawing left them, naming a process
// that has ended.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { classifyProjectFile } from '../../src/core/project-files.js';
import { autopilotDir, readAutopilot, runAutopilot } from '../../src/server/autopilot.js';
import { recoverConcepts } from '../../src/server/concept-change.js';
import { createFeature } from '../../src/server/pipeline.js';
import { openContext } from '../../src/server/stage.js';
import { addProject } from '../../src/server/store.js';
import { call, serve } from '../http/helpers.test.js';
import { makeFeature, reply } from './helpers.js';

const tokens = JSON.parse(fs.readFileSync(new URL('../core/fixtures/visual-directions.json', import.meta.url), 'utf8')).options[0].tokens;
const SCREENS = ['Ledger', 'Day detail', 'Settings'].map((title) => ({ id: title.toLowerCase().replace(/[^a-z]+/g, '-'), title }));
const scout = { markdown: '## Competitors\n\nYNAB, Monarch, Copilot.', competitors: ['YNAB', 'Monarch', 'Copilot'], sources: [{ title: 'YNAB', ref: 'https://www.ynab.com' }], questions: ['Who is it for?'] };
const decided = { assumptions: [], concepts: [{ name: 'Runway', pitch: 'Runway.', wedge: 'Paycheck runway', direction: { name: 'Runway look', tokens }, screens: SCREENS }] };

/** A process id that was in use a moment ago and is not now. */
const deadPid = () => spawnSync(process.execPath, ['-e', '']).pid;

const runFile = (dir, id) => path.join(autopilotDir(dir, id), 'run.json');
const readRun = (dir, id) => JSON.parse(fs.readFileSync(runFile(dir, id), 'utf8'));
const writeRun = (dir, id, run) => fs.writeFileSync(runFile(dir, id), JSON.stringify(run));
const byFile = (dir, id) => path.join(autopilotDir(dir, id), '.running.json');
const readBy = (dir, id) => (fs.existsSync(byFile(dir, id)) ? JSON.parse(fs.readFileSync(byFile(dir, id), 'utf8')) : null);
const writeBy = (dir, id, by) => fs.writeFileSync(byFile(dir, id), JSON.stringify(by));

/**
 * A concept feature with an autopilot run in progress in this process, its drawing worker waiting until the run is
 * stopped. Returns the feature, the run's promise and its Stop.
 */
async function drawing(t) {
  let drawingStarted;
  const started = new Promise((resolve) => (drawingStarted = resolve));
  const draw = (opts) => {
    drawingStarted();
    return new Promise((resolve) => opts.signal.addEventListener('abort', () => resolve(reply('', { ok: false, error: 'aborted' })), { once: true }));
  };
  const feature = await makeFeature(t, { over: { repo: null, kit: null }, script: { scout, concepts: decided, draw } });
  const record = await createFeature(feature.dir, {
    brief: 'A personal finance app.', size: 'concept',
    concept: { depth: 'shallow', market: false, primary: 'iphone/portrait', autopilot: true }, deps: feature.deps,
  });
  const controller = new AbortController();
  const running = runAutopilot(openContext(feature.dir, record.id, { deps: feature.deps, signal: controller.signal }));
  t.after(() => controller.abort());
  await started;
  return { ...feature, id: record.id, running, stop: () => controller.abort() };
}

/** Kills the run as a dead process would leave it: run.json and .drawing/ as they were mid-drawing, naming `pid`. */
async function killed(t, { pid = deadPid(), host = os.hostname() } = {}) {
  const run = await drawing(t);
  const ap = autopilotDir(run.dir, run.id);
  const left = readRun(run.dir, run.id);
  assert.equal(left.state, 'running');
  assert.ok(left.now.length, 'a run mid-drawing has live lines');
  run.stop();
  await run.running;
  fs.mkdirSync(path.join(ap, '.drawing', '1', 'screens'), { recursive: true });
  fs.writeFileSync(path.join(ap, '.drawing', '1', 'concept.json'), '{"name":"Runway"}');
  writeRun(run.dir, run.id, left);
  writeBy(run.dir, run.id, { pid, host, started: left.started });
  return { ...run, ap, left };
}

test('PL-396 Start after a killed run: the run shows as stopped, not running', async (t) => {
  const { dir, id, ap, left } = await killed(t);
  addProject(dir);

  const server = await serve(t); // Playout starts
  const run = readRun(dir, id);
  assert.equal(run.state, 'stopped');
  assert.deepEqual(run.now, [], 'no live lines');
  assert.ok(run.finished && Date.parse(run.finished) >= Date.parse(left.started), 'finished is set');
  assert.equal(readBy(dir, id), null, 'it names no process once it ended');
  assert.deepEqual(run.steps.filter((s) => s.state === 'running'), [], 'no step says running');
  assert.ok(run.steps.some((s) => s.state === 'stopped'), 'the step it was drawing says stopped');
  assert.equal(run.note, 'Playout stopped while this run was going. No concepts were kept.');
  assert.equal(fs.existsSync(path.join(ap, '.drawing')), false, 'its unfinished drawing is cleared, as before');
  assert.ok(server.printed.includes(`Playout found an interrupted autopilot run in ${id} and marked it stopped.`), server.printed.join('\n'));

  // What the Brief reads: the feature's run says stopped, and no job runs it.
  const [project] = (await call(server, 'GET', '/api/projects')).json;
  const feature = (await call(server, 'GET', `/api/projects/${project.id}/features/${id}`)).json;
  assert.equal(feature.autopilot.state, 'stopped');
  assert.deepEqual(feature.jobs ?? [], [], 'no job runs it');
});

test('PL-396: the note says the concepts on the canvas are kept when a killed run leaves earlier ones', async (t) => {
  const { dir, id, ap } = await killed(t);
  fs.mkdirSync(path.join(ap, 'concepts', '1'), { recursive: true });
  fs.writeFileSync(path.join(ap, 'concepts', '1', 'concept.json'), JSON.stringify({ name: 'Earlier', pitch: 'p', screens: [] }));
  assert.deepEqual(recoverConcepts(dir).map((r) => [r.feature, r.outcome]), [[id, 'stopped']]);
  assert.equal(readRun(dir, id).note, 'Playout stopped while this run was going. The concepts on the canvas are kept.');
  assert.deepEqual(readAutopilot(dir, id).concepts.map((c) => c.name), ['Earlier']);
  assert.deepEqual(recoverConcepts(dir), [], 'once stopped, there is nothing more to settle');
});

test('PL-396: a run this Playout process runs is left running, its drawing in place', async (t) => {
  const run = await drawing(t);
  const ap = autopilotDir(run.dir, run.id);
  const before = readRun(run.dir, run.id);
  const by = readBy(run.dir, run.id);
  assert.deepEqual({ pid: by.pid, host: by.host }, { pid: process.pid, host: os.hostname() }, 'the local-only file names the process that runs it');
  assert.deepEqual(recoverConcepts(run.dir), [], 'another start in this process finds nothing to settle');
  assert.equal(readRun(run.dir, run.id).state, 'running');
  run.stop();
  assert.equal((await run.running).result.state, 'stopped');
  assert.equal(readBy(run.dir, run.id), null, 'a run that ended names no process');
  // The same files once this process no longer runs it, as a crash of an earlier Playout with this pid would leave them.
  writeRun(run.dir, run.id, before);
  writeBy(run.dir, run.id, by);
  fs.mkdirSync(path.join(ap, '.drawing'), { recursive: true });
  assert.deepEqual(recoverConcepts(run.dir).map((r) => r.outcome), ['stopped']);
  assert.equal(readRun(run.dir, run.id).state, 'stopped');
});

test('PL-396: a run another live Playout on this machine, or one on another machine, names as its own is left as it is', async (t) => {
  for (const by of [{ pid: process.ppid, host: os.hostname() }, { pid: deadPid(), host: `not-${os.hostname()}` }]) {
    const { dir, id, ap } = await killed(t, by);
    const before = fs.readFileSync(runFile(dir, id), 'utf8');
    assert.deepEqual(recoverConcepts(dir), [], JSON.stringify(by));
    assert.equal(fs.readFileSync(runFile(dir, id), 'utf8'), before, 'run.json is untouched');
    assert.equal(readBy(dir, id)?.pid, by.pid, 'and so is the file naming its process');
    assert.equal(fs.existsSync(path.join(ap, '.drawing', '1', 'concept.json')), true, 'and so is its drawing');
  }
});

test('PL-396: a run that names no process (from before runs named theirs, or a clone made mid-run) is marked stopped on start', async (t) => {
  const { dir, id } = await killed(t);
  fs.rmSync(byFile(dir, id));
  assert.deepEqual(recoverConcepts(dir).map((r) => r.outcome), ['stopped']);
  assert.equal(readRun(dir, id).state, 'stopped');
});

test('PL-396: a project added after start has its killed run marked stopped when it is added', async (t) => {
  const { dir, id } = await killed(t);
  const server = await serve(t); // Playout is running; the project is not in its list yet
  assert.equal(readRun(dir, id).state, 'running');
  const added = await call(server, 'POST', '/api/projects', { body: { name: 'Later', dir } });
  assert.equal(added.status, 200, JSON.stringify(added.json));
  assert.equal(readRun(dir, id).state, 'stopped');
});

test('PL-396: run.json, a tracked file, never names the machine or process: that is in a local-only file', async (t) => {
  const run = await drawing(t);
  const text = fs.readFileSync(runFile(run.dir, run.id), 'utf8');
  assert.equal(JSON.parse(text).state, 'running');
  assert.equal(JSON.parse(text).by, undefined, 'no by in run.json');
  assert.ok(!text.includes(os.hostname()), 'no host name in run.json');
  assert.ok(!text.includes(`${process.pid}`) || !/"pid"/.test(text), 'no pid in run.json');
  assert.equal(readBy(run.dir, run.id).host, os.hostname(), 'the host is named locally');
  const rel = path.relative(path.join(run.dir, '.playout'), byFile(run.dir, run.id)).split(path.sep).join('/');
  assert.equal(classifyProjectFile(rel), 'local', `${rel} is local-only`);
  // What a visitor or the app reads of the run carries no machine facts either.
  assert.equal(readAutopilot(run.dir, run.id).by, undefined);
  run.stop();
  await run.running;
  assert.ok(!fs.readFileSync(runFile(run.dir, run.id), 'utf8').includes(os.hostname()));
  assert.equal(readBy(run.dir, run.id), null, 'the local file goes when the run ends');
});

test('PL-396: a failed run, as a stopped one, leaves no file naming its process', async (t) => {
  const feature = await makeFeature(t, { over: { repo: null, kit: null }, script: { scout: () => { throw new Error('boom'); } } });
  const record = await createFeature(feature.dir, {
    brief: 'A personal finance app.', size: 'concept',
    concept: { depth: 'shallow', market: false, primary: 'iphone/portrait', autopilot: true }, deps: feature.deps,
  });
  const out = await runAutopilot(openContext(feature.dir, record.id, { deps: feature.deps }));
  assert.equal(out.result.state, 'failed');
  assert.equal(readRun(feature.dir, record.id).state, 'failed');
  assert.equal(readBy(feature.dir, record.id), null);
});

test('PL-396: a stale file naming a process beside a run that ended is removed on start', async (t) => {
  const { dir, id, left } = await killed(t);
  writeRun(dir, id, { ...left, state: 'stopped', now: [] });
  recoverConcepts(dir);
  assert.equal(readBy(dir, id), null);
  assert.equal(readRun(dir, id).state, 'stopped');
});
