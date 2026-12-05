import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import * as E from '../../src/core/engineering-refs.js';
import * as R from '../../src/core/record.js';
import { runBuild } from '../../src/server/build.js';
import { runPipeline } from '../../src/server/pipeline.js';
import { actor, update } from '../../src/server/stage.js';
import { localFeatureDir } from '../../src/server/store.js';
import { makeFeature, outputs, readOut, reply, usage } from './helpers.js';

const esc = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A feature with its three work orders: form and history side by side, then streak, which is a person's. */
async function planned(t, { build, ...options } = {}) {
  let running = 0;
  const seen = { most: 0 };
  const agent = async (opts) => {
    seen.most = Math.max(seen.most, ++running);
    await new Promise((resolve) => setImmediate(resolve));
    running -= 1;
    return typeof build === 'function' ? build(opts) : reply(build ?? outputs.build);
  };
  const feature = await makeFeature(t, { ...options, script: { build: agent } });
  assert.equal((await runPipeline(feature.ctx, { auto: true })).ok, true);
  const calls = () => feature.agent.calls.filter((c) => c.stage === 'build');
  return { ...feature, calls, seen };
}

const covered = (result) => result.entries.map((e) => e.note);

test('per-order: one writing agent per order, a wave side by side, and a person\'s order left alone', async (t) => {
  const { ctx, calls, seen, dir, events } = await planned(t, {
    over: { checks: { build: 'tools/build.sh', test: 'node tools/test.mjs', screens: 'node tools/shots.mjs && echo done', allow: ['xcrun'] } },
  });
  const result = await runBuild(ctx);

  assert.equal(result.ok, true);
  assert.deepEqual(result.built, ['form', 'history']);
  assert.deepEqual(result.skipped, ['streak']);
  assert.deepEqual(covered(result), ['orders: form', 'orders: history']);
  assert.equal(seen.most, 2);
  const [first] = calls();
  assert.equal(first.tools, 'write');
  assert.equal(first.cwd, dir);
  assert.deepEqual(first.commands, ['tools/build.sh', 'node tools/test.mjs', 'xcrun']);
  assert.ok(events.some((e) => e.type === 'note' && /put it in a script/.test(e.text)));
  assert.match(first.system, /# The wireframe format/);
  assert.match(first.system, /Keep all permission and sandbox settings in place, including those used by the project's build tools/);
  assert.match(first.system, /Report the check as failed, name the restriction, and leave that check unverified/);
  assert.match(first.prompt, /## wireframes\n\[\{"id":"habit-form"/);
  assert.match(first.prompt, /AGENTS\.md is the law/);
  assert.match(first.prompt, /Leave your changes in the working tree/);
  // Lean orders: no file list, no waiting order, no estimate. The project's rules and the way to report a bad line
  // are stated once for the call; an exported order carries both, since it is read on its own.
  assert.doesNotMatch(first.prompt, /scope drift|## Waits for|## Files|estimate:|One pull request/);
  assert.equal(first.prompt.match(/## a line that is wrong or cannot work/g).length, 1);
  assert.doesNotMatch(first.prompt, /## spec \(context only\)/);
  assert.match(readOut(ctx, 'out/orders/form.md'), /## If a line here is wrong or cannot work\n[\s\S]*order: form\nspec: /);
  assert.match(first.prompt, /## check commands \(the only commands that go in `checks`\)\ntools\/build\.sh\nnode tools\/test\.mjs\n/);
  assert.match(first.prompt, /## flows \(the taps that lead to and from these screens\)\n\[/);
  assert.doesNotMatch(first.prompt, /"id":"history-list"/, 'only the parts and screens of this order');
  assert.deepEqual([ctx.record.orders.form.state, ctx.record.orders.history.state, ctx.record.orders.streak.state], ['done', 'done', 'draft']);
  assert.deepEqual(JSON.parse(readOut(ctx, 'out/builds.json')).map((b) => b.orders), [['form'], ['history']]);
  assert.deepEqual(ctx.record.runs.at(-1).usage, usage);
});

test('the screenshot command is handed over complete, with a file that lists the screens of the call\'s orders', async (t) => {
  const { ctx, calls } = await planned(t, { over: { checks: { build: 'tools/build.sh', test: 'tools/test.sh', screens: 'node tools/screens.mjs' } } });
  await runBuild(ctx, { orders: ['form'] });
  const [call] = calls();
  // The command's file and the pictures are on this Mac only, under $PLAYOUT_HOME: named in full.
  const folder = localFeatureDir(ctx.projectDir, ctx.featureId);
  assert.match(call.prompt, new RegExp(`## check commands \\(the only commands that go in \`checks\`\\)\\ntools/build\\.sh\\ntools/test\\.sh\\nnode tools/screens\\.mjs ${esc(folder)}/out/screens-form\\.json\\n`));
  assert.match(call.prompt, new RegExp(`## screenshots\\n.*Run it as written\\. It saves one picture for each screen and state in ${esc(folder)}/build-shots/form/, named`));
  // The agent may run the command with that file: the runner allows a command with and without arguments.
  assert.deepEqual(call.commands, ['tools/build.sh', 'tools/test.sh', 'node tools/screens.mjs']);
  assert.deepEqual(call.addDirs, [`${folder}/build-shots/form`], 'pictures outside the folders are the agent\'s to write');
  assert.ok(!fs.existsSync(path.join(ctx.projectDir, '.playout', 'features', ctx.featureId, 'out', 'screens-form.json')), 'nothing of this Mac in the repository');
  assert.deepEqual(JSON.parse(readOut(ctx, 'out/screens-form.json')), {
    out: `${folder}/build-shots/form`,
    today: '2026-12-03',
    states: [{ target: 'iphone', state: 'portrait' }],
    screens: [{ id: 'habit-form', route: '/habits/new' }],
  });
  // The review's own file still lists every screen, and its pictures go elsewhere.
  assert.equal(JSON.parse(readOut(ctx, 'out/screens.json')).screens.length, 2);
  assert.equal(JSON.parse(readOut(ctx, 'out/screens.json')).out, `${folder}/shots`);
  assert.equal(JSON.parse(fs.readFileSync(path.join(ctx.projectDir, '.playout', 'features', ctx.featureId, 'out', 'screens.json'), 'utf8')).out, undefined);
});

test('an order without a screen, and a screenshot command the agent may not run, get no such file', async (t) => {
  const build = { ...outputs.build, checks: [{ cmd: 'tools/build.sh', ok: true }] };
  const { ctx, calls } = await planned(t, { build, over: { checks: { build: 'tools/build.sh', screens: 'node tools/screens.mjs' } } });
  // "streak" draws no screen.
  await runBuild(ctx, { orders: ['form', 'history', 'streak'], standIn: true });
  const streak = calls().find((c) => c.about.orders.includes('streak'));
  assert.doesNotMatch(streak.prompt, /## screenshots/);
  assert.match(streak.prompt, /\nnode tools\/screens\.mjs\n/);

  const piped = await planned(t, { over: { checks: { build: 'tools/build.sh', screens: 'node tools/screens.mjs | tee log' } } });
  await runBuild(piped.ctx, { orders: ['form'] });
  assert.doesNotMatch(piped.calls()[0].prompt, /## screenshots/);
});

test('inflight 1 builds one order at a time, and done orders are not built again', async (t) => {
  const { ctx, calls, seen } = await planned(t, { over: { playbook: { inflight: 1 } } });
  await runBuild(ctx);
  assert.equal(seen.most, 1);
  const again = await runBuild(ctx, { standIn: true });
  assert.deepEqual(again.built, ['streak']);
  assert.equal(calls().length, 3);
});

test('waves: one call per wave; single: one call for everything', async (t) => {
  const waves = await planned(t, { routing: { build: { mode: 'waves' } } });
  assert.deepEqual(covered(await runBuild(waves.ctx, { standIn: true })), ['orders: form, history', 'orders: streak']);

  const single = await planned(t, { routing: { build: { mode: 'single' } } });
  const result = await runBuild(single.ctx, { standIn: true });
  assert.equal(result.entries.length, 1);
  assert.deepEqual([...result.built].sort(), ['form', 'history', 'streak']);

  const unknown = await planned(t, { routing: { build: { mode: 'swarm' } } });
  await assert.rejects(runBuild(unknown.ctx), /use per-order, waves, single/);
});

test('an order that comes back not done stops the build and keeps its question', async (t) => {
  const stuck = { ...outputs.build, done: false, summary: 'The week is not defined.', checks: [], questions: ['When does a week start?'] };
  const { ctx, calls } = await planned(t, { build: (opts) => reply(opts.prompt.includes('Build the form') ? stuck : outputs.build) });
  const result = await runBuild(ctx, { standIn: true });

  assert.equal(result.ok, false);
  assert.deepEqual(result.stopped.orders, ['form']);
  assert.match(result.stopped.why, /week is not defined/);
  assert.deepEqual(result.built, ['history']);
  assert.equal(calls().length, 2, 'streak waits on the failed order and is never started');
  assert.equal(ctx.record.orders.form.state, 'question');
  assert.deepEqual((await runBuild(ctx, { standIn: true })).skipped, ['form', 'streak']);
});

test('a product question on an order opens its discussion', async (t) => {
  const stuck = { ...outputs.build, done: false, summary: 'The week is not defined.', checks: [], questions: ['When does a week start?'] };
  const { ctx } = await planned(t, { build: (opts) => reply(opts.prompt.includes('Build the form') ? stuck : outputs.build) });
  await runBuild(ctx);

  assert.equal(ctx.record.orders.form.state, 'question');
  assert.equal(ctx.record.orders.form.kind, undefined);
  assert.ok(ctx.record.comments.some((c) => c.on.kind === 'order' && c.on.ref === 'form' && c.text === 'When does a week start?'));
});

test('an engineering stop goes to the named owner of the order\'s engineering record and holds the order', async (t) => {
  const question = 'Does the week reset run in a background task?';
  const stuck = { ...outputs.build, done: false, summary: 'The reset needs an architecture call.', checks: [], questions: [], engineering: [{ question, ref: 'eng-1' }] };
  const { ctx } = await planned(t, { build: (opts) => reply(opts.prompt.includes('Build the form') ? stuck : outputs.build) });
  update(ctx, (record) => E.flagEngineeringQuestion(record, { question: 'Where does the weekly reset run?', scenarios: ['frequency'], owner: 'Morgan' },
    actor('Sam', 'engineering')));
  const result = await runBuild(ctx);

  assert.equal(result.ok, false);
  const stop = ctx.record.orders.form;
  assert.deepEqual([stop.state, stop.kind, stop.owner, stop.refId, stop.question], ['question', 'engineering', 'Morgan', 'eng-1', question]);
  assert.equal(ctx.record.orders.streak.state, 'held', 'what waits on it is held for engineering too');
  assert.ok(!ctx.record.comments.some((c) => c.on.kind === 'order' && c.on.ref === 'form'), 'no product discussion is opened');
  assert.deepEqual((await runBuild(ctx)).skipped, ['form', 'streak']);
});

test('a reply with both kinds stops for engineering and still opens each product question', async (t) => {
  const both = { ...outputs.build, done: false, summary: 'Two open points.', checks: [], questions: ['When does a week start?', 'Show the kind?'],
    engineering: [{ question: 'Where does the weekly reset run?', ref: 'eng-1' }] };
  const { ctx } = await planned(t, { build: (opts) => reply(opts.prompt.includes('Build the form') ? both : outputs.build) });
  update(ctx, (record) => E.flagEngineeringQuestion(record, { question: 'Where does the weekly reset run?', scenarios: ['frequency'], owner: 'Morgan' },
    actor('Sam', 'engineering')));
  await runBuild(ctx);

  assert.deepEqual([ctx.record.orders.form.kind, ctx.record.orders.form.owner], ['engineering', 'Morgan']);
  const asked = ctx.record.comments.filter((c) => c.on.kind === 'order' && c.on.ref === 'form' && c.kind === 'question').map((c) => c.text);
  assert.deepEqual(asked, ['When does a week start?', 'Show the kind?']);
});

test('an engineering entry with a blank question is no stop', async (t) => {
  const blank = { ...outputs.build, done: false, summary: 'Not finished.', checks: [], questions: [], engineering: [{ question: '   ', ref: '' }] };
  const { ctx } = await planned(t, { build: (opts) => reply(opts.prompt.includes('Build the form') ? blank : outputs.build) });
  const result = await runBuild(ctx);

  assert.equal(result.ok, false);
  assert.equal(ctx.record.orders.form.state, 'held');
  assert.equal(ctx.record.orders.form.kind, undefined);
});

test('unattended, an order with a question and passing checks is gone past and stays open', async (t) => {
  const asked = { ...outputs.build, done: false, summary: 'The detail shows no kind.', questions: ['Should the detail show the kind?'] };
  const build = (opts) => reply(/^# Build the form$/m.test(opts.prompt) ? asked : outputs.build);
  assert.ok(asked.checks.length && asked.checks.every((c) => c.ok), 'the reply lists checks, and they passed');

  const { ctx, calls, events } = await planned(t, { build });
  const result = await runBuild(ctx, { standIn: true });
  assert.equal(result.ok, true);
  assert.equal(result.stopped, null);
  assert.deepEqual(result.open, [{ orders: ['form'], why: 'Should the detail show the kind?' }]);
  assert.deepEqual([...result.built].sort(), ['history', 'streak']);
  assert.equal(calls().length, 3, 'streak waits on form and is built all the same');
  assert.equal(ctx.record.orders.form.state, 'question', 'the question is kept for a person');
  assert.ok(events.some((e) => e.type === 'note' && /nobody is here to answer: going on/.test(e.text)));

  const attended = await planned(t, { build });
  const stopped = await runBuild(attended.ctx);
  assert.equal(stopped.ok, false, 'with a person there to answer, the same reply stops the build');
  assert.deepEqual(stopped.open, []);
});

test('unattended, a check reported as failed or not run is settled by the program running build and tests itself', async (t) => {
  // The agent ran its test command in a form the permission rules refuse, and says so.
  const refused = {
    ...outputs.build,
    done: false,
    summary: 'The test command was refused, so the tests are written but not run.',
    checks: [{ cmd: 'node build.mjs', ok: true }, { cmd: 'node test.mjs', ok: false, note: 'refused' }],
  };
  const fine = { ...outputs.build, checks: [{ cmd: 'node build.mjs', ok: true }, { cmd: 'node test.mjs', ok: true }] };
  const build = (opts) => reply(/^# Build the form$/m.test(opts.prompt) ? refused : fine);
  const checks = { build: 'node build.mjs', test: 'node test.mjs' };
  const passing = { 'build.mjs': '', 'test.mjs': '' };

  const sound = await planned(t, { build, over: { checks }, files: passing });
  const result = await runBuild(sound.ctx, { standIn: true });
  assert.equal(result.ok, true, result.stopped?.why);
  assert.deepEqual(result.open, [{ orders: ['form'], why: 'The test command was refused, so the tests are written but not run.' }]);
  assert.deepEqual([...result.built].sort(), ['history', 'streak']);
  assert.equal(sound.ctx.record.orders.form.state, 'held', 'it stays open for a person');
  assert.ok(sound.events.some((e) => e.type === 'note' && /form is not reported done, the build and the tests pass when the program runs them/.test(e.text)));

  // When the tests really fail, the build stops and says which command failed.
  const broken = await planned(t, { build, over: { checks }, files: { ...passing, 'test.mjs': 'process.exit(3);' } });
  const stopped = await runBuild(broken.ctx, { standIn: true });
  assert.equal(stopped.ok, false);
  assert.deepEqual(stopped.stopped.orders, ['form']);
  assert.match(stopped.stopped.why, /^form: node test\.mjs failed \(exit 3\)\. The test command was refused/);
  assert.deepEqual(stopped.open, []);

  // With a person there to answer, nothing is run for them: the report stops the build.
  const attended = await planned(t, { build, over: { checks }, files: passing });
  assert.equal((await runBuild(attended.ctx)).ok, false);
});

const BUILD = 'node build.mjs';
const TEST = 'node test.mjs';
const blocked = (cmd) => ({ cmd, ok: false, blocked: true, note: 'sandbox denied access to the simulator' });
const pending = { ...outputs.build, done: false, lines_met: true, checks: [blocked(BUILD)] };
const handoffChecks = { build: BUILD, test: TEST };
const marked = (name) => `import fs from 'node:fs'; fs.appendFileSync('${name}', '.');`;
const handoffReports = (ctx) => JSON.parse(readOut(ctx, 'out/builds.json'));

test('an explicit handoff runs owner checks and takes the blocked screenshots before marking the order done', async (t) => {
  const screens = 'node screens.mjs';
  const { ctx, events, dir, calls } = await planned(t, {
    over: { checks: { ...handoffChecks, screens } },
    // The agent reports the command as it was handed over: its file is on this Mac, under $PLAYOUT_HOME.
    build: (opts) => reply({ ...pending, checks: [blocked(BUILD), blocked(`${screens} ${localFeatureDir(opts.cwd, 'habit-tracker')}/out/screens-form.json`)] }),
    files: { 'build.mjs': marked('built'), 'test.mjs': marked('tested'), 'screens.mjs': `
      import fs from 'node:fs';
      const {out, screens, states} = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
      fs.mkdirSync(out, {recursive: true});
      for (const {id} of screens) for (const {target, state} of states) fs.writeFileSync(out + '/' + id + '__' + target + '__' + state + '.png', 'picture');
    ` },
  });
  const result = await runBuild(ctx, { orders: ['form'] });
  assert.deepEqual(result.built, ['form'], result.stopped?.why);
  assert.equal(calls().length, 1);
  assert.equal(ctx.record.orders.form.state, 'done');
  assert.match(ctx.record.runs.at(-1).note, /Playout ran the project checks/);
  assert.ok(events.some((e) => e.type === 'stage-end' && /Playout ran the project checks/.test(e.text)));
  assert.ok(readOut(ctx, 'log.jsonl').trim().split('\n').map(JSON.parse).some((e) => e.op === 'order-state' && e.by === 'playout'));
  const [report] = handoffReports(ctx);
  assert.equal(report.reply.done, false, 'keep the agent’s report intact');
  assert.equal(report.checks_run_by, 'Playout');
  assert.deepEqual(report.checks[0].map(({ name, ok }) => [name, ok]), [['build', true], ['test', true], ['screens', true]]);
  assert.equal(fs.readFileSync(path.join(dir, 'tested'), 'utf8'), '.');
  assert.equal(readOut(ctx, 'build-shots/form/habit-form__iphone__portrait.png'), 'picture');
});

test('a failed Playout check gives one fix agent the output and reruns the owner checks', async (t) => {
  let repo;
  const { ctx, calls, dir } = await planned(t, {
    over: { checks: handoffChecks }, routing: { fix: { model: 'sonnet' } },
    build: ({ prompt }) => {
      if (prompt.includes('## Playout check failures')) fs.writeFileSync(path.join(repo, 'test.mjs'), marked('fixed'));
      return reply(pending);
    },
    files: { 'build.mjs': marked('built'), 'test.mjs': "console.error('The date rule is wrong'); process.exit(3)" },
  });
  repo = dir;
  const result = await runBuild(ctx, { orders: ['form'] });
  assert.deepEqual(result.built, ['form'], result.stopped?.why);
  assert.equal(calls().length, 2);
  assert.equal(calls()[1].model, 'sonnet');
  assert.match(calls()[1].prompt, /The date rule is wrong/);
  assert.equal(result.entries[0].usage.total, usage.total * 2);
  assert.equal(fs.readFileSync(path.join(dir, 'built'), 'utf8'), '..');
  assert.deepEqual(handoffReports(ctx)[0].checks.map((checks) => checks.at(-1).ok), [false, true]);
});

test('still failing after one fix holds the order and shows the failure and skipped screenshots', async (t) => {
  const { ctx, calls, events } = await planned(t, {
    over: { checks: { ...handoffChecks, screens: 'node screens.mjs' } }, build: pending,
    files: { 'build.mjs': "console.error('Broken build'); process.exit(7)" },
  });
  const result = await runBuild(ctx, { orders: ['form'], standIn: true });
  assert.equal(calls().length, 2);
  assert.equal(ctx.record.orders.form.state, 'held');
  assert.match(result.stopped.why, /node build\.mjs failed \(exit 7\)\nBroken build/);
  assert.equal(events.filter((e) => e.check?.name === 'screens' && /Screenshots not run: the build failed/.test(e.text)).length, 2);
});

test('a blocked screenshot command that makes no pictures is reported even when it exits zero', async (t) => {
  const screens = 'node screens.mjs';
  const { ctx, calls } = await planned(t, {
    over: { checks: { build: BUILD, screens } },
    build: { ...pending, checks: [{ cmd: BUILD, ok: true }, blocked(screens)] },
    files: { 'build.mjs': '', 'screens.mjs': '' },
  });
  const result = await runBuild(ctx, { orders: ['form'] });
  assert.equal(calls().length, 2);
  assert.equal(ctx.record.orders.form.state, 'held');
  assert.match(result.stopped.why, /Screenshots not taken: habit-form__iphone__portrait.png/);
});

test('an open question, an unmet line, and a claim found only in prose cannot authorize completion', async (t) => {
  for (const [build, state] of [
    [{ ...pending, questions: ['When is the cut-off?'] }, 'question'],
    [{ ...pending, lines_met: false }, 'held'],
    [{ ...pending, lines_met: undefined, summary: 'All lines are met.' }, 'held'],
    [{ ...outputs.build, checks: [{ cmd: BUILD, ok: true }], questions: ['When is the cut-off?'] }, 'question'],
  ]) {
    const { ctx, dir } = await planned(t, { over: { checks: handoffChecks }, build, files: { 'build.mjs': marked('built') } });
    assert.equal((await runBuild(ctx, { orders: ['form'] })).ok, false);
    assert.equal(ctx.record.orders.form.state, state);
    assert.equal(fs.existsSync(path.join(dir, 'built')), false);
  }
});

test('an agent cannot add an executable check through a handoff', async (t) => {
  const { ctx, dir } = await planned(t, {
    over: { checks: handoffChecks }, build: { ...pending, checks: [blocked(`${BUILD} && node other.mjs`)] },
    files: { 'build.mjs': marked('built'), 'other.mjs': marked('other') },
  });
  const result = await runBuild(ctx, { orders: ['form'] });
  assert.equal(result.ok, false);
  assert.match(result.stopped.why, /use the exact project check command/);
  assert.equal(fs.existsSync(path.join(dir, 'other')), false);
  assert.equal(fs.existsSync(path.join(dir, 'built')), false);
});

test('stopping a Playout check prevents further commands, an agent fix, and completion', async (t) => {
  const { dir, open, calls } = await planned(t, {
    over: { checks: handoffChecks }, build: pending,
    files: { 'build.mjs': "setTimeout(() => {}, 60000)", 'test.mjs': marked('tested') },
  });
  const stop = new AbortController();
  const ctx = open({ signal: stop.signal, onEvent: (e) => {
    if (e.check?.state === 'running') setTimeout(() => stop.abort(), 100);
  } });
  // A stop ends in a result that says how the build cleaned up; here the folder is not under git.
  const result = await runBuild(ctx, { orders: ['form'] });
  assert.equal(result.ok, false);
  assert.deepEqual(result.stopped, { orders: ['form'], why: 'stopped' });
  assert.deepEqual(result.cleanup, { git: false });
  assert.equal(calls().length, 1);
  assert.equal(ctx.record.orders.form.state, 'draft');
  assert.equal(fs.existsSync(path.join(dir, 'tested')), false);
});

test('Playout respects the owner check timeout and makes just one fix attempt', async (t) => {
  const { ctx, calls } = await planned(t, {
    over: { checks: { build: BUILD, timeout_ms: 100 } }, build: pending,
    files: { 'build.mjs': 'setTimeout(() => {}, 60000)' },
  });
  const result = await runBuild(ctx, { orders: ['form'] });
  assert.equal(calls().length, 2);
  assert.equal(ctx.record.orders.form.state, 'held');
  assert.match(result.stopped.why, /node build\.mjs timed out/);
  assert.ok(handoffReports(ctx)[0].checks.every(([check]) => check.timed_out));
});

const hold = (ctx, id) => update(ctx, (record) => R.setOrderState(record, id, 'held', actor('Sam', 'engineering')));

test('a held order is left by a build of every open order, and stays held while others are built', async (t) => {
  const { ctx, calls, events } = await planned(t, { over: { playbook: { inflight: 1 } } });
  hold(ctx, 'form');
  const all = await runBuild(ctx);
  assert.deepEqual(all.built, ['history']);
  assert.deepEqual([all.skipped, all.held], [['form', 'streak'], ['form']]);
  assert.deepEqual([ctx.record.orders.form.state, ctx.record.orders.history.state], ['held', 'done']);
  assert.ok(events.some((e) => e.type === 'note' && /^held \(or waiting on a held order\): form\./.test(e.text)));
  assert.ok(events.some((e) => e.type === 'note' && /^left for a person \(or waiting on one\): streak\./.test(e.text)));

  const unattended = await runBuild(ctx, { standIn: true });
  assert.deepEqual([unattended.built, unattended.held], [[], ['form', 'streak']]);
  assert.equal(calls().length, 1);

  const named = await runBuild(ctx, { orders: ['form'] });
  assert.deepEqual([named.built, named.held], [['form'], []]);
  assert.equal(ctx.record.orders.form.state, 'done');
});

test('an order held because its build failed waits to be named or released', async (t) => {
  let fail = true;
  const { ctx } = await planned(t, { over: { playbook: { inflight: 1 } }, build: () => reply(fail ? { ...outputs.build, done: false, summary: 'No.', questions: [] } : outputs.build) });
  assert.equal((await runBuild(ctx)).ok, false);
  assert.equal(ctx.record.orders.form.state, 'held');
  fail = false;
  const again = await runBuild(ctx);
  assert.deepEqual([again.built, again.held], [['history'], ['form']]);
  assert.equal(ctx.record.orders.form.state, 'held');
});

test('the events of a build say its plan, and each call says its orders', async (t) => {
  const { ctx, events } = await planned(t);
  events.length = 0;
  await runBuild(ctx);
  const plans = events.filter((e) => e.build);
  assert.deepEqual(plans.map((e) => e.build), [{ steps: [['form', 'history']], calls: [2], left: ['streak'], at_once: 2 }]);
  const of = (type) => events.filter((e) => e.type === type).map((e) => [e.stage, e.orders]);
  assert.deepEqual(of('stage-start'), [['build form', ['form']], ['build history', ['history']]]);
  assert.deepEqual(of('stage-end').sort(), [['build form', ['form']], ['build history', ['history']]]);
  assert.ok(events.filter((e) => e.stage?.startsWith('build ')).every((e) => e.orders?.length === 1));
});

test('a read that failed and a refused command do not hold an order back', async (t) => {
  const noisy = {
    ...outputs.build,
    checks: [
      { cmd: 'cat AGENTS.md screens.json', ok: false, note: 'It exited 1: screens.json does not exist.' },
      { cmd: 'One combined shell script', ok: false, note: 'Denied by the permission mode.' },
      { cmd: 'tools/build.sh', ok: true },
      { cmd: 'node tools/test.mjs', ok: true },
    ],
  };
  const { ctx } = await planned(t, { over: { checks: { build: 'tools/build.sh', test: 'node tools/test.mjs' } }, build: noisy });
  const result = await runBuild(ctx);
  assert.equal(result.ok, true);
  assert.deepEqual(result.entries.map((e) => e.tries), [1, 1]);
});

test('a bad reply is repaired without write access, since the work is already on disk', async (t) => {
  const { ctx, calls } = await planned(t, {
    routing: { build: { mode: 'single' } },
    build: (opts) => reply(opts.tools === 'write' ? 'I built it all.' : outputs.build),
  });
  const result = await runBuild(ctx);
  assert.equal(result.ok, true);
  assert.equal(result.entries[0].tries, 2);
  assert.equal(calls()[1].tools, 'none');
  assert.equal(calls()[1].commands, undefined);
  assert.doesNotMatch(calls()[1].prompt, /## work orders/);
});

test('named orders only: they are built in schedule order and nothing else is touched', async (t) => {
  const { ctx, calls } = await planned(t);
  const result = await runBuild(ctx, { orders: ['history'] });
  assert.deepEqual([result.built, result.skipped], [['history'], []]);
  assert.equal(calls().length, 1);
  assert.deepEqual([ctx.record.orders.history.state, ctx.record.orders.form?.state ?? 'draft'], ['done', 'draft']);

  const both = await runBuild(ctx, { orders: ['streak', 'form'], standIn: true });
  assert.deepEqual(covered(both), ['orders: form', 'orders: streak'], 'the schedule decides the order, not the list');
  assert.equal(calls().length, 3);
});

test('a named order that waits for one neither done nor named is refused before any agent starts', async (t) => {
  const { ctx, calls } = await planned(t);
  await assert.rejects(runBuild(ctx, { orders: ['history', 'streak'], standIn: true }), /^Error: "streak" waits for "form": build that one first, or name both\.$/);
  assert.equal(calls().length, 0);
  await runBuild(ctx, { orders: ['form'] });
  assert.deepEqual((await runBuild(ctx, { orders: ['streak'], standIn: true })).built, ['streak'], 'a done order is waited for no longer');
});

test('an id that names no work order is refused before any agent starts', async (t) => {
  const { ctx, calls } = await planned(t);
  await assert.rejects(runBuild(ctx, { orders: ['form', 'nope'] }), /There is no work order "nope"/);
  assert.equal(calls().length, 0);
});

test('group: that many orders of the schedule in a row share one call, in the order they wait for each other', async (t) => {
  const pairs = await planned(t, { routing: { build: { group: 2 } } });
  const result = await runBuild(pairs.ctx, { standIn: true });
  assert.deepEqual(covered(result), ['orders: form, history', 'orders: streak']);
  assert.equal(pairs.seen.most, 1);
  assert.deepEqual([...result.built].sort(), ['form', 'history', 'streak']);

  const one = await planned(t, { routing: { build: { group: 1 } }, over: { playbook: { inflight: 1 } } });
  assert.equal((await runBuild(one.ctx, { standIn: true })).entries.length, 3);
});
