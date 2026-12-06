import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { runPipeline } from '../../src/server/pipeline.js';
import { drawPictures, folders, partsReport, runChecks, runCommand } from '../../src/server/review.js';
import { judgeScenario } from '../../src/core/record.js';
import { verdictState } from '../../src/core/verdicts.js';
import { update } from '../../src/server/stage.js';
import { localFeatureDir } from '../../src/server/store.js';
import { trustCommands } from '../../src/server/trust.js';
import { makeFeature, outputs, readOut, tempDir, useHome, withVerdicts, write } from './helpers.js';

// Takes one picture of the form and reports that history failed, as a project's screenshot command would.
const SCREENS = `
import fs from 'node:fs';
import path from 'node:path';
const manifest = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
fs.mkdirSync(manifest.out, { recursive: true });
const shots = manifest.screens.flatMap((screen) => manifest.states.map(({ target, state }) => {
  if (screen.id === 'history') return { screen: screen.id, target, state, ok: false, error: 'route not handled' };
  const file = screen.id + '__' + target + '__' + state + '.png';
  fs.writeFileSync(path.join(manifest.out, file), 'png');
  return { screen: screen.id, target, state, file, ok: true };
}));
fs.writeFileSync(path.join(manifest.out, 'shots.json'), JSON.stringify(shots));
`;

const project = {
  'tools/build.mjs': "console.log('built')",
  'tools/test.mjs': "for (let i = 1; i <= 70; i++) console.log('line ' + i); console.error('1 test failed'); process.exit(3)",
  'tools/screens.mjs': SCREENS,
  'Sources/Form.swift': 'TextField("Name").accessibilityIdentifier("habit-name")',
  'Sources/History.swift': 'List {}.accessibilityIdentifier("history-list") // history-row is not set',
};
const checks = { build: 'node tools/build.mjs', test: 'node tools/test.mjs', screens: 'node tools/screens.mjs' };

async function planned(t, options = {}) {
  const feature = await makeFeature(t, { files: project, over: { checks }, ...options });
  assert.equal((await runPipeline(feature.ctx, { auto: true })).ok, true);
  return feature;
}

test('checks are run and reported with their exit code and last lines, beside parts, shots and pictures', async (t) => {
  const { ctx, sheets, agent } = await planned(t, { over: { checks, review: { agent: false, rounds: 0 } } });
  const before = agent.calls.length;
  sheets.calls.length = 0;
  const result = await runChecks(ctx);

  assert.deepEqual(result.checks.map((c) => [c.name, c.ok, c.code]), [['build', true, 0], ['test', false, 3], ['screens', true, 0]]);
  const lines = result.checks[1].output.split('\n');
  assert.equal(lines.length, 60);
  assert.ok(lines.includes('line 70') && lines.includes('1 test failed') && !lines.includes('line 5'));
  assert.deepEqual([result.parts.found, result.parts.total], [2, 3]);
  assert.deepEqual(result.parts.list.map((p) => [p.id, p.found]), [['habit-name', true], ['history-list', true], ['history-row', false]]);
  assert.deepEqual([result.shots.ok, result.shots.total], [1, 2]);
  assert.equal(result.shots.list[1].error, 'route not handled');
  assert.deepEqual(result.pictures, { ok: true });
  assert.deepEqual(sheets.calls, ['renderWires', 'contactSheet of 2', 'compareAll of 2 wires']);
  assert.equal(agent.calls.length, before, 'no reviewing agent when the project turns it off');
  assert.ok(result.scenarios.length > 0 && result.scenarios.every((v) => v.v === 'unknown' && /No reviewing agent ran/.test(v.why)));
  assert.deepEqual(result.rounds, [], 'nothing is built yet, so nothing goes back to a builder');
  assert.deepEqual(JSON.parse(readOut(ctx, 'review.json')), result);
  assert.deepEqual(JSON.parse(readOut(ctx, 'metrics.json')).slice(-3).map((m) => m.stage), ['check:build', 'check:test', 'check:screens']);
});

test('after a failed build no further check runs: tests and screenshots are recorded as not run', async (t) => {
  const files = { ...project, 'tools/build.mjs': 'process.exit(2)', 'tools/mark.mjs': "import fs from 'node:fs'; fs.writeFileSync('ran', '')" };
  const { open, events, dir, id } = await planned(t, { files });
  const ctx = open();
  ctx.project.settings.checks = { build: 'node tools/build.mjs', test: 'node tools/mark.mjs', screens: 'node tools/mark.mjs' };
  // Pictures of an earlier run, which must not count for this one.
  const { shots } = folders(ctx);
  write(shots, { 'shots.json': [{ screen: 'habit-form', target: 'iphone', state: 'portrait', file: 'old.png', ok: true }], 'old.png': 'png' });
  events.length = 0;
  const result = await runChecks(ctx);

  assert.deepEqual(result.checks.map((c) => [c.name, c.ok, c.not_run ?? null, c.ms === 0]), [
    ['build', false, null, false], ['test', null, 'the build failed', true], ['screens', null, 'the build failed', true],
  ]);
  assert.equal(result.checks[2].cmd, 'node tools/mark.mjs');
  assert.equal(fs.existsSync(path.join(dir, 'ran')), false);
  assert.deepEqual([result.shots.ok, result.shots.not_run], [0, 'the build failed']);
  assert.ok(result.shots.list.every((s) => !s.ok && s.error === 'not taken: the build failed'));
  assert.deepEqual(events.filter((e) => e.check).map((e) => [e.check.name, e.check.state, e.text.replace(/in \d+ s/, 'in N s')]), [
    ['build', 'running', 'Build: node tools/build.mjs'],
    ['build', 'failed', 'Build failed (exit 2) in N s'],
    ['test', 'not_run', 'Tests not run: the build failed'],
    ['screens', 'not_run', 'Screenshots not run: the build failed'],
  ]);
  assert.ok(events.filter((e) => e.check).every((e) => e.type === 'check' && e.stage === 'review'));
  assert.deepEqual(JSON.parse(readOut(ctx, 'metrics.json')).filter((m) => m.stage.startsWith('check:')).map((m) => m.stage), ['check:build']);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(localFeatureDir(dir, id), 'review.json'))), result);
});

test('a review says when it compares and when the reviewing agent works', async (t) => {
  const { open, events } = await planned(t, { routing: { review: {} } });
  events.length = 0;
  await runChecks(open());
  assert.deepEqual([...new Set(events.filter((e) => e.step).map((e) => e.step))], ['compare', 'reviewer']);
  const reviewer = events.filter((e) => e.step === 'reviewer');
  assert.deepEqual([reviewer[0].type, reviewer.at(-1).type], ['stage-start', 'stage-end']);
});

test('a missing browser leaves the checks standing and says why there are no pictures', async (t) => {
  const { ctx } = await planned(t);
  ctx.deps = { ...ctx.deps, sheets: { renderWires: async () => { throw new Error('no browser found'); } } };
  const result = await runChecks(ctx);
  assert.deepEqual(result.pictures, { ok: false, error: 'no browser found' });
  assert.equal(result.checks.length, 3);
});

test('the pictures that are there stay readable while they are drawn again', async (t) => {
  const { ctx, sheets } = await planned(t);
  const { out, wires } = folders(ctx);
  assert.equal((await drawPictures(ctx)).ok, true);
  const there = fs.readdirSync(wires).sort();
  assert.ok(there.some((name) => name.startsWith('sheet-')) && there.some((name) => name.includes('__')));
  fs.writeFileSync(path.join(wires, 'old.png'), 'png');

  const during = [];
  const look = () => during.push(fs.readdirSync(wires).sort());
  ctx.deps = {
    ...ctx.deps,
    sheets: {
      ...sheets,
      renderWires: async (...args) => (look(), sheets.renderWires(...args)),
      contactSheet: async (...args) => (look(), sheets.contactSheet(...args)),
    },
  };
  assert.equal((await drawPictures(ctx)).ok, true);
  assert.equal(during.length, 2);
  for (const seen of during) assert.deepEqual(seen, [...there, 'old.png'].sort());
  assert.deepEqual(fs.readdirSync(wires).sort(), there, 'swapped for the new pictures');
  assert.deepEqual(fs.readdirSync(out).filter((name) => name.startsWith('.')), [], 'nothing is left aside');
});

test('a command over its time is stopped', async (t) => {
  useHome(t);
  const dir = tempDir(t);
  write(dir, { 'slow.mjs': "console.log('started'); setTimeout(() => {}, 60000)" });
  trustCommands(dir, ['node slow.mjs']); // only a trusted command runs (PL-148)
  const result = await runCommand('node slow.mjs', { projectDir: dir, cwd: dir, timeoutMs: 1500 });
  assert.equal(result.ok, false);
  assert.equal(result.timed_out, true);
  assert.match(result.output, /stopped after 1500 ms/);
  assert.ok(result.ms < 30000);
});

test('the parts report reads source files only, and wants the id quoted', (t) => {
  const dir = tempDir(t);
  write(dir, { 'a.ts': "id('one')", 'b.kt': 'tag(`two`)', 'notes.md': '"three"', 'node_modules/x/c.js': '"three"', 'd.swift': '// three' });
  const report = partsReport(dir, [{ id: 'one' }, { id: 'two' }, { id: 'three' }]);
  assert.deepEqual(report.list.map((p) => [p.id, p.files]), [['one', ['a.ts']], ['two', ['b.kt']], ['three', []]]);
});

const passing = { ...project, 'tools/test.mjs': '' };
/** Every work order marked done, as after a build. */
const builtAll = (ctx) => update(ctx, (record) => ({ ...record, orders: Object.fromEntries(Object.keys(record.orders).map((id) => [id, { state: 'done' }])) }));

test('a verdict for every scenario: the agent says met or missed, Playout adds the screens that show it', async (t) => {
  const review = (opts) => withVerdicts(outputs.review, opts.prompt, { history: 'missed' });
  const { ctx, agent } = await planned(t, { files: passing, script: { review }, over: { checks, review: { rounds: 0 } } });
  const result = await runChecks(ctx);

  const call = agent.calls.at(-1);
  assert.equal(call.stage, 'review');
  assert.match(call.prompt, /## scenarios\n\[\{"id":"frequency"/);
  const byId = Object.fromEntries(result.scenarios.map((v) => [v.id, v]));
  assert.equal(byId.history.v, 'missed');
  assert.equal(byId.frequency.v, 'met');
  assert.deepEqual(byId.history.evidence.map((e) => [e.kind, e.where, e.shot]), [['screen', 'History, iphone portrait', false]]);
  assert.match(byId.history.evidence[0].note, /route not handled/);
  assert.deepEqual(byId.frequency.evidence.map((e) => e.kind), ['code', 'screen']);
  assert.equal(byId.frequency.evidence[1].shot, true);

  // The record has them too, so Spec and Backlog read the same.
  const state = verdictState(ctx.record);
  assert.equal(ctx.record.verdicts.at, result.at);
  assert.equal(state.items.find((x) => x.id === 'history').shown, 'missed');
  assert.equal(state.finished, false);
});

test('a missed scenario goes back to a builder, then Playout runs the checks and the review again', async (t) => {
  const review = [
    (opts) => withVerdicts(outputs.review, opts.prompt, { history: 'missed' }),
    (opts) => withVerdicts({ ...outputs.review, findings: [] }, opts.prompt),
  ];
  const script = { review: (opts) => review[Math.min(script.n++, 1)](opts) };
  script.n = 0;
  const { ctx, agent } = await planned(t, { files: passing, script, routing: { review: { model: 'opus' }, fix: { effort: 'high' } } });
  builtAll(ctx);
  const result = await runChecks(ctx, { trigger: 'build' });

  const [first, fix, again] = agent.calls.slice(-3);
  assert.deepEqual([first.stage, fix.stage, again.stage], ['review', 'build', 'review']);
  assert.equal(first.model, 'opus');
  assert.equal(fix.tools, 'write');
  assert.equal(fix.effort, 'high');
  assert.match(fix.prompt, /## review findings to fix now\n.*"scenario":"history".*"missed":"No code does this\."/);
  assert.match(fix.prompt, /## work orders\n[\s\S]*history/);
  assert.deepEqual(result.rounds.map((r) => [r.n, r.by, r.scenarios, r.orders, r.ok]), [[1, 'playout', ['history'], ['history'], true]]);
  assert.equal(result.trigger, 'build');
  assert.equal(result.stopped, undefined);
  assert.ok(result.scenarios.every((v) => v.v === 'met'));
  assert.deepEqual(ctx.record.runs.slice(-3).map((r) => r.stage), ['review', 'fix', 'review']);
  assert.equal(verdictState(ctx.record).finished, true);
  assert.deepEqual(ctx.record.verdicts.rounds.map((r) => r.scenarios), [['history']]);
});

test('fix rounds stop at the project limit, and the misses wait for a person', async (t) => {
  const review = (opts) => withVerdicts(outputs.review, opts.prompt, { history: 'missed' });
  const { ctx, agent } = await planned(t, { files: passing, script: { review }, over: { checks, review: { rounds: 1 } } });
  builtAll(ctx);
  const result = await runChecks(ctx);
  assert.deepEqual(agent.calls.slice(-3).map((c) => c.stage), ['review', 'build', 'review']);
  assert.equal(result.rounds.length, 1);
  assert.equal(result.stopped, 'rounds');
  const state = verdictState(ctx.record);
  assert.equal(state.id, 'needs');
  assert.deepEqual(state.needs.map((x) => x.id), ['history']);
  assert.equal(ctx.record.verdicts.stopped, 'rounds');
});

test('fix rounds stop when the agent time reaches an allowance in agent time', async (t) => {
  const review = (opts) => withVerdicts(outputs.review, opts.prompt, { history: 'missed' });
  const { ctx, agent } = await planned(t, { files: passing, script: { review }, over: { checks } });
  ctx.project.settings.unit = 'agent-time';
  ctx.project.settings.allowance = { ...ctx.project.settings.allowance, n: 1 };
  // An earlier review already took two minutes of agent time, so the allowance of one is used up however fast this
  // machine runs the review below.
  update(ctx, (record) => ({ ...record, runs: [...record.runs, { stage: 'review', at: new Date().toISOString(), ok: true, ms: 120000 }] }));
  const before = agent.calls.length;
  const result = await runChecks(ctx);
  assert.deepEqual(agent.calls.slice(before).map((c) => c.stage), ['review']);
  assert.equal(result.stopped, 'allowance');
  assert.ok(result.limits.spent >= 2 && result.limits.allowance === 1);
});

test('a miss a person accepted with a reason needs nobody and goes to no builder', async (t) => {
  const review = (opts) => withVerdicts(outputs.review, opts.prompt, { history: 'missed' });
  const { ctx, agent } = await planned(t, { files: passing, script: { review }, over: { checks, review: { rounds: 0 } } });
  builtAll(ctx);
  await runChecks(ctx);
  const who = { by: 'Sam', seat: 'product', at: new Date().toISOString() };
  assert.throws(() => judgeScenario(ctx.record, 'history', 'accept', ' ', who), /reason/);
  update(ctx, (record) => judgeScenario(record, 'history', 'accept', 'The week view is enough for now.', who));
  let state = verdictState(ctx.record);
  assert.equal(state.items.find((x) => x.id === 'history').shown, 'accepted');
  assert.equal(state.finished, true);

  ctx.project.settings.review = { rounds: 2 };
  const before = agent.calls.length;
  await runChecks(ctx);
  assert.deepEqual(agent.calls.slice(before).map((c) => c.stage), ['review'], 'the accepted miss is not sent back');
  state = verdictState(ctx.record);
  assert.equal(state.items.find((x) => x.id === 'history').call.why, 'The week view is enough for now.');
});

test('a person sends a miss to a builder: one round on it, then the review, and no round after', async (t) => {
  const review = (opts) => withVerdicts(outputs.review, opts.prompt, { history: 'missed' });
  const { ctx, agent } = await planned(t, { files: passing, script: { review }, over: { checks, review: { rounds: 0 } } });
  await runChecks(ctx);
  ctx.project.settings.review = { rounds: 3 };
  const before = agent.calls.length;
  const result = await runChecks(ctx, { send: ['history'], by: 'Sam' });
  assert.deepEqual(agent.calls.slice(before).map((c) => c.stage), ['build', 'review']);
  assert.match(agent.calls.at(-2).prompt, /"scenario":"history"/);
  assert.deepEqual(result.rounds.map((r) => [r.n, r.by, r.scenarios]), [[1, 'Sam', ['history']]]);
  await assert.rejects(runChecks(ctx, { send: ['nothing'] }), /No work order builds those scenarios/);
});

test('when the app is built again, the verdicts are older than the app and nothing reads finished', async (t) => {
  const { ctx } = await planned(t, { files: passing, over: { checks, review: { rounds: 0 } } });
  builtAll(ctx);
  await runChecks(ctx);
  assert.equal(verdictState(ctx.record).finished, true);
  update(ctx, (record) => ({ ...record, runs: [...record.runs, { stage: 'build', at: new Date(Date.now() + 1000).toISOString(), ms: 1 }] }));
  const state = verdictState(ctx.record);
  assert.equal(state.finished, false);
  assert.equal(state.id, 'unchecked');
  assert.ok(state.items.every((x) => x.shown === 'none' && x.why === 'Built again since this verdict.'));
});

test('minor findings alone start no fix', async (t) => {
  const minor = { verdict: 'pass', findings: [{ ...outputs.review.findings[0], sev: 'minor' }], notes: [] };
  const { ctx, dir, id } = await planned(t, { script: { review: minor }, routing: { review: {}, fix: {} } });
  const result = await runChecks(ctx);
  assert.equal(result.fix, undefined);
  assert.equal(ctx.record.runs.at(-1).stage, 'review');
  assert.ok(fs.existsSync(path.join(localFeatureDir(dir, id), 'shots', 'shots.json')), 'screenshots stay on this Mac');
  assert.ok(!fs.existsSync(path.join(dir, '.playout', 'features', id, 'shots')), 'and out of the repository');
});

const SLOW = { 'tools/slow.mjs': 'setTimeout(() => {}, 60000)', 'tools/mark.mjs': "import fs from 'node:fs'; fs.writeFileSync('ran', '')" };

test('a stop during a check ends the review: no further check, no picture, no agent', async (t) => {
  const { open, agent, sheets, events, dir, id } = await planned(t, {
    files: { ...project, ...SLOW },
    routing: { review: {}, fix: {} },
  });
  const stop = new AbortController();
  const ctx = open({
    signal: stop.signal,
    onEvent: (event) => {
      events.push(event);
      if (event.check?.state === 'running') setTimeout(() => stop.abort(), 200);
    },
  });
  ctx.project.settings.checks = { build: 'node tools/slow.mjs', test: 'node tools/mark.mjs', screens: 'node tools/mark.mjs' };
  trustCommands(dir, ['node tools/slow.mjs', 'node tools/mark.mjs']); // as the owner would before a review (PL-148)
  const before = agent.calls.length;
  events.length = 0;
  sheets.calls.length = 0;

  await assert.rejects(runChecks(ctx), /the review was stopped/);
  assert.deepEqual(events.filter((e) => e.type === 'check').map((e) => [e.check.name, e.check.state]), [['build', 'running'], ['build', 'failed']]);
  assert.equal(fs.existsSync(path.join(dir, 'ran')), false);
  assert.deepEqual(sheets.calls, []);
  assert.equal(agent.calls.length, before);
  assert.equal(fs.existsSync(path.join(localFeatureDir(dir, id), 'review.json')), false);
});

test('a stop during the reviewing agent starts no repair and no fix', async (t) => {
  const stop = new AbortController();
  const review = () => {
    stop.abort();
    return 'not a review';
  };
  const { open, agent } = await planned(t, { script: { review }, routing: { review: {}, fix: {} } });
  const before = agent.calls.length;
  await assert.rejects(runChecks(open({ signal: stop.signal })), /the review was stopped/);
  assert.deepEqual(agent.calls.slice(before).map((c) => c.stage), ['review']);
});

test('the parts report leaves out alerts and dialogs: the system presents them and they take no identifier', (t) => {
  const dir = tempDir(t);
  write(dir, { 'a.swift': '.accessibilityIdentifier("confirm-delete")' });
  const report = partsReport(dir, [{ id: 'delete-dialog', node: 'alert' }, { id: 'confirm-delete', node: 'action' }]);
  assert.deepEqual([report.found, report.total, report.list.map((p) => p.id)], [1, 1, ['confirm-delete']]);
});
