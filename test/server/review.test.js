import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { runPipeline } from '../../src/server/pipeline.js';
import { drawPictures, folders, partsReport, runChecks, runCommand } from '../../src/server/review.js';
import { makeFeature, outputs, readOut, tempDir, write } from './helpers.js';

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
  const { ctx, sheets, agent } = await planned(t);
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
  assert.equal(agent.calls.length, before, 'no reviewing agent without routing.review');
  assert.deepEqual(JSON.parse(readOut(ctx, 'review.json')), result);
  assert.deepEqual(JSON.parse(readOut(ctx, 'metrics.json')).slice(-3).map((m) => m.stage), ['check:build', 'check:test', 'check:screens']);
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
  const dir = tempDir(t);
  write(dir, { 'slow.mjs': "console.log('started'); setTimeout(() => {}, 60000)" });
  const result = await runCommand('node slow.mjs', { cwd: dir, timeoutMs: 1500 });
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

test('with review and fix routed, serious findings get one build call and the checks run again', async (t) => {
  const { ctx, agent } = await planned(t, { routing: { review: { model: 'opus' }, fix: { effort: 'high' } } });
  const result = await runChecks(ctx);

  const [review, fix] = agent.calls.slice(-2);
  assert.equal(review.stage, 'review');
  assert.equal(review.model, 'opus');
  assert.equal(review.tools, 'read');
  assert.match(review.prompt, /## parts_report\n\{"found":2,"total":3,"missing":\["history-row"\]\}/);
  assert.equal(fix.tools, 'write');
  assert.equal(fix.effort, 'high');
  assert.match(fix.prompt, /## review findings to fix now\n.*missing its label/);
  assert.deepEqual(ctx.record.runs.slice(-2).map((r) => r.stage), ['review', 'fix']);
  assert.equal(result.fix.ok, true);
  assert.equal(result.review.verdict, 'fix');
  assert.equal(result.before.checks.length, 3);
  assert.equal(result.checks.length, 3);
});

test('minor findings alone start no fix', async (t) => {
  const minor = { verdict: 'pass', findings: [{ ...outputs.review.findings[0], sev: 'minor' }], notes: [] };
  const { ctx, dir, id } = await planned(t, { script: { review: minor }, routing: { review: {}, fix: {} } });
  const result = await runChecks(ctx);
  assert.equal(result.fix, undefined);
  assert.equal(ctx.record.runs.at(-1).stage, 'review');
  assert.ok(fs.existsSync(path.join(dir, '.playout', 'features', id, 'shots', 'shots.json')));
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
      if (event.type === 'check-start') setTimeout(() => stop.abort(), 200);
    },
  });
  ctx.project.settings.checks = { build: 'node tools/slow.mjs', test: 'node tools/mark.mjs', screens: 'node tools/mark.mjs' };
  const before = agent.calls.length;
  events.length = 0;
  sheets.calls.length = 0;

  await assert.rejects(runChecks(ctx), /the review was stopped/);
  assert.deepEqual(events.filter((e) => e.type === 'check-start').map((e) => e.stage), ['build']);
  assert.equal(fs.existsSync(path.join(dir, 'ran')), false);
  assert.deepEqual(sheets.calls, []);
  assert.equal(agent.calls.length, before);
  assert.equal(fs.existsSync(path.join(dir, '.playout', 'features', id, 'review.json')), false);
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
