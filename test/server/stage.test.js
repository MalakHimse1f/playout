import assert from 'node:assert/strict';
import test from 'node:test';

import { buildPrompt, loadCore } from '../../src/server/prompt.js';
import { actor, extractJson, mergeRouting, routeFor, runStage, update } from '../../src/server/stage.js';
import { makeFeature, outputs, readOut, reply, usage, wires } from './helpers.js';

test('the JSON value is found in a fenced or talkative reply', () => {
  assert.deepEqual(extractJson('{"a":1}'), { a: 1 });
  assert.deepEqual(extractJson('Here you go:\n```json\n{"a":"}"}\n```\nDone.'), { a: '}' });
  assert.deepEqual(extractJson('I used [x] here. {"a":[1,2]} ok'), { a: [1, 2] });
  assert.throws(() => extractJson('{"a":'), /no complete JSON/);
  assert.throws(() => extractJson(''), /empty/);
});

test('routing of a stage overrides the default field by field', () => {
  const routing = mergeRouting({ default: { provider: 'claude', model: 'sonnet' }, build: { mode: 'single' } }, { build: { model: 'opus' } });
  assert.deepEqual(routeFor({ routing }, 'build'), { provider: 'claude', model: 'opus', mode: 'single' });
  assert.throws(() => routeFor({ routing: {} }, 'facts'), /routing\.default\.provider/);
});

test('a stage is stored with its run entry and metrics', async (t) => {
  const { ctx, agent } = await makeFeature(t);
  const entry = await runStage(ctx, 'ground');

  assert.equal(entry.ok, true);
  assert.equal(entry.tries, 1);
  assert.deepEqual(entry.usage, usage);
  assert.equal(entry.cost_usd, 0.01);
  assert.equal(ctx.record.stage.ground.footing_line, outputs.ground.footing_line);
  assert.deepEqual(ctx.record.runs, [entry]);
  assert.deepEqual(JSON.parse(readOut(ctx, 'metrics.json')), [entry]);
  assert.match(readOut(ctx, 'log.jsonl'), /"op":"stage"/);
  assert.equal(agent.calls[0].tools, 'none');
  assert.equal(agent.calls[0].model, 'sonnet');
});

test('ground is held against the kit, also when it runs again', async (t) => {
  const short = { ...outputs.ground, catalog: outputs.ground.catalog.slice(1) };
  const { ctx } = await makeFeature(t, { script: { ground: [outputs.ground, short] } });
  assert.equal((await runStage(ctx, 'ground')).ok, true);
  const again = await runStage(ctx, 'ground');
  assert.equal(again.ok, false);
  assert.match(again.errors.join(' '), /keep every kit entry/);
});

test('ground reads the repository only when it has source files', async (t) => {
  const { ctx, agent, dir } = await makeFeature(t, { files: { 'Sources/App.swift': '// app' } });
  await runStage(ctx, 'ground');
  assert.equal(agent.calls[0].tools, 'read');
  assert.equal(agent.calls[0].cwd, dir);
  assert.match(agent.calls[0].prompt, /## repo\n.*your working directory/);
});

test('an invalid reply gets one repair call that carries the errors and the old reply', async (t) => {
  const broken = { facts: [outputs.facts.facts[0]], notes: [] };
  const { ctx, agent } = await makeFeature(t, { script: { facts: [broken, `Sure:\n\`\`\`json\n${JSON.stringify(outputs.facts)}\n\`\`\``] } });
  await runStage(ctx, 'ground');
  const entry = await runStage(ctx, 'facts');

  assert.equal(entry.ok, true);
  assert.equal(entry.tries, 2);
  assert.equal(entry.usage.total, 2 * usage.total);
  assert.equal(entry.cost_usd, 0.02);
  assert.match(entry.errors.join('\n'), /platforms fact/);
  const repair = agent.calls.at(-1).prompt;
  assert.match(repair, /## your previous reply/);
  assert.match(repair, /platforms fact/);
  assert.equal(ctx.record.stage.facts.facts.length, 2);
});

test('a stage that stays invalid fails, stores why and leaves the record stage empty', async (t) => {
  const { ctx, agent } = await makeFeature(t, { script: { ground: 'no JSON here' } });
  const entry = await runStage(ctx, 'ground');

  assert.equal(entry.ok, false);
  assert.equal(entry.tries, 2);
  assert.match(entry.errors.at(-1), /after repair: no complete JSON/);
  assert.equal(ctx.record.stage.ground, undefined);
  assert.equal(ctx.record.runs.length, 1);
  assert.equal(agent.calls.length, 2);
});

test('a failed agent call is not repaired', async (t) => {
  const { ctx, agent } = await makeFeature(t, { script: { ground: reply('', { ok: false, error: 'claude: sign-in required', cost_usd: null }) } });
  const entry = await runStage(ctx, 'ground');
  assert.equal(entry.ok, false);
  assert.deepEqual(entry.errors, ['claude: sign-in required']);
  assert.equal(entry.cost_usd, null);
  assert.equal(agent.calls.length, 1);
});

test('research runs from memory, and says so when the project asked for the web', async (t) => {
  const read = { ...outputs.research, findings: [{ ...outputs.research.findings[0], footing: 'read', sources: ['https://example.com'] }] };
  const { ctx, agent, events } = await makeFeature(t, { over: { research: 'web' }, script: { research: [read, outputs.research] } });
  await runStage(ctx, 'ground');
  const entry = await runStage(ctx, 'research');
  assert.equal(entry.ok, true);
  assert.equal(entry.tries, 2, 'a finding that claims to have been read is refused');
  assert.equal(agent.calls[1].tools, 'none');
  assert.match(agent.calls[1].prompt, /## mode\nrecall/);
  assert.match(entry.note, /cannot browse/);
  assert.ok(events.some((e) => e.type === 'note' && /cannot browse/.test(e.text)));
});

const bare = {
  ...outputs.decisions,
  decisions: outputs.decisions.decisions.map((d) => ({ ...d, options: d.options.map(({ wire, ...o }) => o) })),
};
const drawn = (ids) => ({ wires: ids.map((id) => ({ option: id, wire: wires[id] })) });
const splitReply = (draw) => (opts) => (opts.prompt.includes('## draw this decision') ? draw(opts) : bare);
// A repair prompt quotes the old reply, so the match is on the block that names the decision.
const drawBoth = (opts) => (/## draw this decision\s+\{"id":"frequency"/.test(opts.prompt) ? drawn(['weekly', 'daily']) : drawn(['list', 'month']));

test('split decisions: the questions first, then one drawing call per screen decision, merged', async (t) => {
  const { ctx, agent } = await makeFeature(t, { script: { decisions: splitReply(drawBoth) }, routing: { decisions: { split: true } } });
  await runStage(ctx, 'ground');
  const entry = await runStage(ctx, 'decisions');

  assert.deepEqual(entry.errors, []);
  assert.equal(entry.tries, 3);
  assert.equal(entry.usage.total, 3 * usage.total);
  const [, first, ...drawing] = agent.calls;
  assert.match(first.prompt, /Leave out every `wire`/);
  assert.doesNotMatch(first.system, /# The wireframe format/);
  assert.equal(drawing.length, 2);
  assert.match(drawing[0].system, /# The wireframe format/);
  const [frequency, missed, history] = ctx.record.stage.decisions.decisions;
  assert.deepEqual(frequency.options.map((o) => o.wire), [wires.weekly, wires.daily]);
  assert.deepEqual(history.options.map((o) => o.wire), [wires.list, wires.month]);
  assert.equal(missed.options[0].wire, undefined);
});

test('split decisions: a bad drawing gets its own repair, and still bad fails the stage', async (t) => {
  const onceBad = new Set();
  const draw = (opts) => {
    if (opts.prompt.includes('## your previous reply')) return drawBoth(opts);
    onceBad.add(opts.prompt);
    return drawn(['weekly']);
  };
  const repaired = await makeFeature(t, { script: { decisions: splitReply(draw) }, routing: { decisions: { split: true } } });
  await runStage(repaired.ctx, 'ground');
  const good = await runStage(repaired.ctx, 'decisions');
  assert.equal(good.ok, true);
  assert.equal(good.tries, 5);

  const failing = await makeFeature(t, { script: { decisions: splitReply(() => drawn(['weekly'])) }, routing: { decisions: { split: true } } });
  await runStage(failing.ctx, 'ground');
  const bad = await runStage(failing.ctx, 'decisions');
  assert.equal(bad.ok, false);
  assert.match(bad.errors.join('\n'), /exactly one wire for each option/);
  assert.equal(failing.ctx.record.stage.decisions, undefined);
});

test('each stage is given what its guide lists, compactly', async (t) => {
  const { ctx } = await makeFeature(t);
  const core = await loadCore();
  for (const stage of ['ground', 'research', 'facts']) assert.equal((await runStage(ctx, stage)).ok, true);
  update(ctx, (r) => core.confirmFact(r, 'who', 'self', actor('Sam', 'product')));
  update(ctx, (r) => core.confirmFact(r, 'platforms', 'phone', actor('Sam', 'product')));
  assert.equal((await runStage(ctx, 'decisions')).ok, true);
  for (const [decision, option] of [['frequency', 'daily'], ['missed', 'reset'], ['history', 'list']]) {
    update(ctx, (r) => core.choose(r, decision, option, actor('Sam', 'product')));
  }

  const input = { project: ctx.project, record: ctx.record };
  const layout = await buildPrompt('layout', input);
  assert.match(layout.system, /# Steering/);
  assert.match(layout.system, /# Stage: layout/);
  assert.match(layout.system, /# The wireframe format/);
  assert.match(layout.prompt, /## scenarios\n\[\{"id":"frequency"/);
  assert.match(layout.prompt, /a habit builder has a habit/);
  assert.doesNotMatch(layout.prompt, /3 a week/, 'only the chosen option is drawn');
  assert.match(layout.prompt, /"target":"iphone"/);
  assert.doesNotMatch(layout.prompt, /"target":"duo"/, 'the confirmed platform answer narrows the targets');
  assert.match(layout.prompt, /## Brief \(size: feature\)/);
  assert.match(layout.prompt, /## output shape/);
  assert.doesNotMatch(layout.prompt, /\n {2}"[a-z_]+": /, 'no pretty-printed JSON');

  const facts = await buildPrompt('facts', input);
  assert.doesNotMatch(facts.system, /# The wireframe format/);
  assert.doesNotMatch(facts.prompt, /built_with/, 'the catalog is only for stages that draw');
  await assert.rejects(buildPrompt('plan', input), /output of "layout"/);
});
