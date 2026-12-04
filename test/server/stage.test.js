import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { buildPrompt, loadCore } from '../../src/server/prompt.js';
import { actor, applyEdits, extractJson, mergeRouting, problemLines, routeFor, runStage, update } from '../../src/server/stage.js';
import { makeFeature, outputs, readOut, reply, usage, wires } from './helpers.js';

test('the JSON value is found in a fenced or talkative reply', () => {
  assert.deepEqual(extractJson('{"a":1}'), { a: 1 });
  assert.deepEqual(extractJson('Here you go:\n```json\n{"a":"}"}\n```\nDone.'), { a: '}' });
  assert.deepEqual(extractJson('I used [x] here. {"a":[1,2]} ok'), { a: [1, 2] });
  assert.throws(() => extractJson('{"a":'), /no complete JSON/);
  assert.throws(() => extractJson(''), /empty/);
});

test('a quote or a line break left unescaped inside a string is mended, and the whole value is kept', () => {
  const whole = { decisions: [{ id: 'a', why: 'The brief says "varying frequencies" here.' }, { id: 'b', why: 'Plain.' }], notes: [] };
  const broken = '{"decisions":[{"id":"a","why":"The brief says "varying frequencies" here."},{"id":"b","why":"Plain."}],"notes":[]}';
  assert.deepEqual(extractJson(broken), whole, 'not the largest part that happens to parse');
  assert.deepEqual(extractJson(`Here it is:\n\`\`\`json\n${broken}\n\`\`\``), whole);
  assert.deepEqual(extractJson('{"a":"says "hi", then goes","b":["x "y" z","w"]}'), { a: 'says "hi", then goes', b: ['x "y" z', 'w'] });
  assert.deepEqual(extractJson('{"a":"he said "yes": fine","b":1}'), { a: 'he said "yes": fine', b: 1 });
  assert.deepEqual(extractJson('{"a":"line one\nline two\tend","b":"kept \\"as is\\""}'), { a: 'line one\nline two\tend', b: 'kept "as is"' });
  // Two values side by side are not one value with quotes to mend.
  assert.deepEqual(extractJson('{"a": 1} and then {"b": [2, 3]}'), { b: [2, 3] });
  assert.throws(() => extractJson('{"a":"cut off in the mid'), /no complete JSON/);
});

test('routing of a stage overrides the default field by field', () => {
  const routing = mergeRouting({ default: { provider: 'claude', model: 'sonnet' }, build: { mode: 'single' } }, { build: { model: 'opus' } });
  assert.deepEqual(routeFor({ routing }, 'build'), { provider: 'claude', model: 'opus', mode: 'single' });
  assert.throws(() => routeFor({ routing: {} }, 'facts'), /routing\.default\.provider/);
});

test('a Claude model a step borrowed stays behind when the default moves to another agent', () => {
  const project = { default: { provider: 'claude', model: 'sonnet' }, build: { model: 'haiku', group: 3 } };
  const moved = mergeRouting(project, { default: { provider: 'codex', model: 'their-model' } });
  assert.deepEqual(routeFor({ routing: moved }, 'build'), { provider: 'codex', group: 3 });
  assert.equal(routeFor({ routing: project }, 'build').model, 'haiku');
  // A step that names its own agent keeps its model.
  const kept = mergeRouting(project, { default: { provider: 'codex' }, build: { provider: 'claude' } });
  assert.equal(routeFor({ routing: kept }, 'build').model, 'haiku');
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
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(ctx.projectDir, '.playout', 'features', ctx.featureId, 'replies', 'facts.txt'), 'utf8')), broken, 'the reply that failed is kept');
});

test('a reply that is JSON but fails the checks is repaired by edits to it', async (t) => {
  const broken = { facts: [outputs.facts.facts[0]], notes: [] };
  const missing = JSON.stringify(outputs.facts.facts[1]);
  const edits = `<<<<<<< SEARCH\n],"notes":[]}\n=======\n,${missing}],"notes":[]}\n>>>>>>> REPLACE`;
  const { ctx, agent } = await makeFeature(t, { script: { facts: [broken, edits] } });
  await runStage(ctx, 'ground');
  const entry = await runStage(ctx, 'facts');

  assert.equal(entry.ok, true);
  assert.equal(entry.tries, 2);
  assert.deepEqual(ctx.record.stage.facts.facts, outputs.facts.facts);
  const asked = agent.calls.at(-1).prompt;
  assert.match(asked, /## your previous reply\n\{"facts":\[/, 'the reply is shown compact, so its text can be searched');
  assert.match(asked, /<<<<<<< SEARCH/);
  assert.doesNotMatch(entry.errors.join('\n'), /after edits/);
});

test('edits that do not clear the errors are followed by one full repair', async (t) => {
  const broken = { facts: [outputs.facts.facts[0]], notes: [] };
  const useless = '<<<<<<< SEARCH\n"notes":[]\n=======\n"notes":[]\n>>>>>>> REPLACE';
  const { ctx, agent } = await makeFeature(t, { script: { facts: [broken, useless, outputs.facts] } });
  await runStage(ctx, 'ground');
  const entry = await runStage(ctx, 'facts');

  assert.equal(entry.ok, true);
  assert.equal(entry.tries, 3);
  assert.match(entry.errors.join('\n'), /after edits: .*platforms fact/);
  assert.match(agent.calls.at(-1).prompt, /Reply with the corrected full JSON value/);
});

test('`repair: "full"` in the routing skips the edits', async (t) => {
  const broken = { facts: [outputs.facts.facts[0]], notes: [] };
  const { ctx, agent } = await makeFeature(t, { script: { facts: [broken, outputs.facts] }, routing: { facts: { repair: 'full' } } });
  await runStage(ctx, 'ground');
  const entry = await runStage(ctx, 'facts');
  assert.equal(entry.ok, true);
  assert.equal(entry.tries, 2);
  assert.doesNotMatch(agent.calls.at(-1).prompt, /<<<<<<< SEARCH/);
});

test('edits replace every occurrence, report what they could not find, and name repeated mistakes once', () => {
  const text = '{"a":[{"t":"button","label":"Kept"},{"t":"button","label":"Kept"}]}';
  const reply = 'Here:\n<<<<<<< SEARCH\n{"t":"button","label":"Kept"}\n=======\n{"t":"button","id":"keep","label":"Kept"}\n>>>>>>> REPLACE\n<<<<<<< SEARCH\nnot there\n=======\n>>>>>>> REPLACE';
  const edited = applyEdits(text, reply);
  assert.equal(edited.count, 2);
  assert.equal(edited.text, '{"a":[{"t":"button","id":"keep","label":"Kept"},{"t":"button","id":"keep","label":"Kept"}]}');
  assert.deepEqual(edited.missed, ['not there']);
  assert.equal(applyEdits(text, '{"a":[]}').count, 0);

  const value = JSON.parse(text);
  const lines = problemLines(value, [
    { path: 'a[0].id', msg: 'every button needs a part id' },
    { path: 'a[1].id', msg: 'every button needs a part id' },
    { path: '', msg: 'something about the whole' },
  ]);
  assert.deepEqual(lines, [
    '- a[0].id: every button needs a part id (the same in 2 places)\n  it is this: {"t":"button","label":"Kept"}',
    '- something about the whole',
  ]);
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

const readOnline = { ...outputs.research, findings: [{ ...outputs.research.findings[0], footing: 'read', sources: [{ title: 'Help page', ref: 'https://example.com/help' }] }] };

async function researched(t, over, script) {
  const feature = await makeFeature(t, { over, script: { research: script } });
  await runStage(feature.ctx, 'ground');
  const entry = await runStage(feature.ctx, 'research');
  return { ...feature, entry, calls: feature.agent.calls.filter((c) => c.stage === 'research'), notes: feature.events.filter((e) => e.type === 'note' && e.stage === 'research').map((e) => e.text) };
}

test('a project that turns the web on researches with the web tools only, and may say what it read', async (t) => {
  const { entry, calls, notes, ctx } = await researched(t, { research: 'web' }, readOnline);
  assert.equal(entry.ok, true, entry.errors.join(' '));
  assert.equal(entry.tries, 1);
  assert.equal(calls[0].tools, 'web');
  assert.match(calls[0].prompt, /## mode\nweb/);
  assert.equal(ctx.record.stage.research.findings[0].footing, 'read');
  assert.deepEqual([entry.note, notes], [undefined, []]);
  assert.deepEqual([entry.lookup, 'lookup_why' in entry], ['web', false]);
  assert.deepEqual(ctx.record.runs.map((r) => r.lookup), [undefined, 'web'], 'ground looks nothing up');
});

test('a title-only web citation reaches repair instead of crashing validation', async (t) => {
  const titleOnly = { ...readOnline, findings: [{ ...readOnline.findings[0], sources: [{ title: 'Public Help' }] }] };
  const { entry, calls } = await researched(t, { research: 'web' }, [titleOnly, outputs.research]);
  assert.equal(entry.ok, true, entry.errors.join(' '));
  assert.deepEqual(calls.map((c) => c.tools), ['web', 'none']);
  assert.match(entry.errors[0], /HTTP or HTTPS URL/);
});

test('a reply from the web is repaired without searching again', async (t) => {
  const unsourced = { ...readOnline, findings: [{ ...readOnline.findings[0], sources: [{ title: '', ref: 'https://example.com/help' }] }] };
  const { entry, calls } = await researched(t, { research: 'web' }, [unsourced, readOnline]);
  assert.equal(entry.ok, true, entry.errors.join(' '));
  assert.deepEqual(calls.map((c) => c.tools), ['web', 'none']);
});

test('a tool-free web repair cannot introduce a new page', async (t) => {
  const unsourced = { ...readOnline, findings: [{ ...readOnline.findings[0], sources: [] }] };
  const { entry, calls } = await researched(t, { research: 'web' }, [unsourced, readOnline]);
  assert.equal(entry.ok, false);
  assert.deepEqual(calls.map((c) => c.tools), ['web', 'none', 'none']);
  assert.match(entry.errors.at(-1), /keep only pages named in the original reply/);
});

test('a tool-free web repair cannot attach a page to a different finding', async (t) => {
  const source = { title: 'History docs', ref: 'https://example.com/help' };
  const first = { ...readOnline, findings: [
    { ...readOnline.findings[0], id: 'history', claim: 'The history shows dates.', sources: [source] },
    { ...readOnline.findings[0], id: 'alerts', claim: 'Alerts go to the inbox.', sources: [] },
  ] };
  const rewrite = structuredClone(first);
  rewrite.findings[1].sources = [source];
  const { entry } = await researched(t, { research: 'web' }, [first, rewrite]);
  assert.equal(entry.ok, false);
  assert.match(entry.errors.at(-1), /findings\[1\].sources.*original reply/);
});

for (const [name, over, why, missed] of [
  ['the setting is recall', { research: 'recall' }, /web research is off/, false],
  ['the setting is missing', { research: undefined }, /web research is off/, false],
  ['the step runs on another provider', { research: 'web', routing: { default: { provider: 'pi' } } }, /"pi" has no web research mode here/, true],
]) {
  test(`research runs from memory when ${name}, and says why`, async (t) => {
    const { entry, calls, notes, ctx } = await researched(t, over, [readOnline, outputs.research]);
    assert.equal(entry.ok, true, entry.errors.join(' '));
    assert.equal(entry.tries, 2, 'a finding that claims to have been read is refused');
    assert.equal(calls[0].tools, 'none');
    assert.match(calls[0].prompt, /## mode\nrecall/);
    assert.match(notes[0], why);
    if (missed) assert.match(entry.note, why);
    else assert.equal(entry.note, undefined);
    assert.equal(entry.lookup, 'recall');
    if (missed) assert.equal(entry.lookup_why, '"pi" has no web research mode here');
    else assert.equal('lookup_why' in entry, false);
    assert.deepEqual(ctx.record.runs.at(-1), entry);
  });
}

const bare = {
  ...outputs.decisions,
  decisions: outputs.decisions.decisions.map((d) => ({ ...d, options: d.options.map(({ wire, ...o }) => o) })),
};
const drawn = (ids) => ({ wires: ids.map((id) => ({ option: id, wire: wires[id] })) });
const splitReply = (draw) => (opts) => (opts.prompt.includes('## draw this decision') ? draw(opts) : bare);
// A repair prompt quotes the old reply, so the match is on the block that names the decision.
const drawBoth = (opts) => (/## draw this decision\s+\{"id":"frequency"/.test(opts.prompt) ? drawn(['weekly', 'daily']) : drawn(['list', 'month']));

test('split decisions: the questions first, then one drawing call per screen decision, merged', async (t) => {
  const start = { wire: { nav: { title: 'Habits' }, body: [{ t: 'button', id: 'add-habit', label: 'Add habit' }] }, action: 'add-habit' };
  const draw = (opts) => {
    const reply = drawBoth(opts);
    return reply.wires.some(({ option }) => option === 'daily') ? { ...reply, start } : reply;
  };
  const { ctx, agent } = await makeFeature(t, { script: { decisions: splitReply(draw) }, routing: { decisions: { split: true } } });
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
  assert.deepEqual(frequency.start, start);
  assert.equal(history.start, undefined);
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

test('a question is answered with what the feature has settled, a line each', async (t) => {
  const { ctx } = await makeFeature(t);
  const core = await loadCore();
  const ask = () => buildPrompt('ask', { project: ctx.project, record: ctx.record, extra: { question: 'Could this be a widget?' } });
  const settledOf = async () => /\n## decided\n([\s\S]*?)\n\n## /.exec((await ask()).prompt)?.[1];

  assert.equal((await runStage(ctx, 'ground')).ok, true);
  assert.equal(await settledOf(), undefined, 'nothing is settled yet, so there is no block');
  for (const stage of ['research', 'facts']) assert.equal((await runStage(ctx, stage)).ok, true);
  update(ctx, (r) => core.confirmFact(r, 'who', 'self', actor('Sam', 'product')));
  update(ctx, (r) => core.confirmFact(r, 'platforms', 'phone', actor('Sam', 'product')));
  assert.equal((await runStage(ctx, 'decisions')).ok, true);

  const [who] = ctx.record.stage.facts.facts;
  const [first, ...others] = core.path(ctx.record);
  update(ctx, (r) => core.choose(r, first.id, first.proposed, actor('Sam', 'product')));
  const open = await settledOf();
  assert.ok(open.includes(`Confirmed facts:\n- ${who.q}: ${who.answers.find((a) => a.id === 'self').label}\n`), open);
  assert.ok(open.includes(`- ${first.title}: ${first.options.find((o) => o.id === first.proposed).name}\n`), open);
  assert.ok(open.includes(`- ${others[0].title}: open`), open);
  assert.doesNotMatch(open, /Screens:/);

  for (const d of others) update(ctx, (r) => core.choose(r, d.id, d.proposed, actor('Sam', 'product')));
  assert.equal((await runStage(ctx, 'layout')).ok, true);
  const drawn = await settledOf();
  const [screen] = ctx.record.stage.layout.screens;
  assert.ok(drawn.includes(`Screens:\n- ${screen.name}: ${screen.route}`), drawn);
  assert.doesNotMatch(drawn, /"t":|wire/, 'names, not drawings');
  assert.doesNotMatch(drawn, /: open$/m);

  // A line settled by convention that has behavior is listed by its text.
  const convention = structuredClone(ctx.record);
  convention.stage.decisions.settled = [{ id: 'on-device', text: 'Habits stay on this device.', then: 'Nothing is sent.' }];
  const built = await buildPrompt('ask', { project: ctx.project, record: convention, extra: { question: 'x' } });
  assert.match(built.prompt, /Settled by convention:\n- Habits stay on this device\./);
});

test('drafting and reviewing read the project and the team rules, as the other stages do', async (t) => {
  const { ctx } = await makeFeature(t);
  for (const stage of ['ground', 'research', 'facts']) assert.equal((await runStage(ctx, stage)).ok, true);
  const record = structuredClone(ctx.record);
  record.stage.decisions = outputs.decisions;
  record.stage.layout = outputs.layout;
  record.stage.plan = outputs.plan;
  record.comments.push({ id: 'c1', on: { kind: 'decision', ref: 'frequency' }, kind: 'scope', author: 'Dev', seat: 'engineering', text: 'Less.', replies: [], versions: [] });
  const project = { ...ctx.project, projectMd: 'A habit app for one person.', teamMd: 'We write user stories.' };
  for (const [stage, extra] of [['draft', { commentId: 'c1' }], ['review', { checks: [], parts: {}, shots: [] }]]) {
    const { prompt } = await buildPrompt(stage, { project, record, extra });
    assert.match(prompt, /## PROJECT\.md\nA habit app for one person\./, stage);
    assert.match(prompt, /## Team rules \(\.playout\/AGENTS\.md\)\nWe write user stories\./, stage);
  }
});

test('a question is given the unit, the allowance and what each option costs', async (t) => {
  const decisions = structuredClone(outputs.decisions);
  decisions.decisions[0].options[0].cost = { n: 8, lo: 6, hi: 11, basis: 'one screen' };
  const { ctx } = await makeFeature(t, { script: { decisions } });
  const core = await loadCore();
  for (const stage of ['ground', 'research', 'facts']) assert.equal((await runStage(ctx, stage)).ok, true);
  update(ctx, (r) => core.confirmFact(r, 'who', 'self', actor('Sam', 'product')));
  update(ctx, (r) => core.confirmFact(r, 'platforms', 'phone', actor('Sam', 'product')));
  assert.equal((await runStage(ctx, 'decisions')).ok, true);
  update(ctx, (r) => core.choose(r, 'frequency', 'weekly', actor('Sam', 'product')));

  const { prompt } = await buildPrompt('ask', { project: ctx.project, record: ctx.record, extra: { question: 'What does weekly cost?' } });
  assert.ok(prompt.includes('## unit\n{"unit":"days","allowance_per_slice":10,"basis":"one piece of work"}\n'), prompt);
  assert.ok(prompt.includes('- How often a habit repeats: The weekly way\n  options: The weekly way 8 (6 to 11), chosen; The daily way 3 (3 to 3), thin\n'), prompt);
  assert.ok(prompt.includes('- What a missed day does: open\n  options: The reset way 1 (1 to 1), thin; The keep way 2 (2 to 2)\n'), prompt);

  // An engineer's price is the one the answer works from.
  const priced = core.reprice(ctx.record, 'frequency', 'weekly', 4, 'We have a picker.', actor('Dev', 'engineering')).record;
  const again = await buildPrompt('ask', { project: ctx.project, record: priced, extra: { question: 'x' } });
  assert.ok(again.prompt.includes('The weekly way 4 (4 to 4), chosen'), again.prompt);
});
