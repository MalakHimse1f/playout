import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { OWN, applyStage, changeConcept, writeOwn, changeDiscovery, conceptDecisionsCurrent, conceptLayoutCurrent, specVersion, targetStates } from '../../src/core/record.js';
import { actor, openContext, update } from '../../src/server/stage.js';
import { runBuild } from '../../src/server/build.js';
import { createFeature, exportOutputs, rebuildOutputs, runPipeline, stagesBetween } from '../../src/server/pipeline.js';
import { PREVIOUS_PROTOTYPE_FILE, prototypeRevision } from '../../src/server/prototype.js';
import { featureDir, localFeatureDir, readRecord, recordRevision, saveRecord } from '../../src/server/store.js';
import { makeFeature, outputs, readOut, settings, usage } from './helpers.js';


test('a concept works without code, starts on one pose and exports a playable spec without work orders', async (t) => {
  const layout = structuredClone(outputs.layout);
  layout.appearance = { accent: '#355e55', surface: '#e8f3ef' };
  layout.flows = [{ from: 'habit-form', part: 'habit-name', action: 'See history', to: 'history' }];
  const allowance = { ...settings().allowance, n: 1 };
  const { dir, deps, agent } = await makeFeature(t, { over: { repo: null, kit: null, allowance }, script: { ground: { ...outputs.ground, catalog: [] }, layout } });
  const first = { depth: 'shallow', market: false, primary: 'iphone/portrait' };
  await assert.rejects(createFeature(dir, { brief: 'New concept', size: 'concept', concept: { ...first, primary: 'web/wide' }, deps }), /first device state/);
  const record = await createFeature(dir, { brief: 'Start a habit', size: 'concept', concept: first, deps });
  const ctx = openContext(dir, record.id, { deps });
  const result = await runPipeline(ctx, { auto: true });
  assert.equal(result.stopped, null);
  assert.deepEqual(result.ran.map(({ stage }) => stage), ['ground', 'research', 'facts', 'decisions', 'layout']);
  assert.ok(agent.calls.every(({ tools }) => tools === 'none'));
  assert.match(agent.calls.find(({ stage }) => stage === 'decisions').prompt, /up to three distinct product questions/);
  assert.equal(ctx.record.stage.plan, undefined);
  assert.deepEqual(ctx.record.slice, {});
  assert.match(readOut(ctx, 'out/spec.md'), /## Assumptions to validate/);
  assert.match(readOut(ctx, 'out/spec.md'), /Given a habit builder has a habit/);
  assert.doesNotMatch(readOut(ctx, 'out/spec.md'), /work orders|fits the allowance/i);
  const revision = specVersion(ctx.record);
  assert.ok(conceptLayoutCurrent(ctx.record));
  assert.match(readOut(ctx, 'out/spec.md'), new RegExp(revision));
  const html = readOut(ctx, 'out/prototype.html');
  assert.match(html, new RegExp(revision));
  const payload = JSON.parse(html.match(/<script id="model" type="application\/json">(.*?)<\/script>/s)[1]);
  assert.deepEqual(payload.poses.map(({ key }) => key), ['iphone/portrait']);
  assert.deepEqual(payload.journeys, [{ label: 'See history', screens: ['habit-form', 'history'] }]);
  assert.match(payload.screens[0].frames['iphone/portrait'].html, /data-part="habit-name" data-wf-tap/);
  assert.throws(() => readOut(ctx, 'out/backlog.json'), /ENOENT/);
  assert.equal(prototypeRevision(featureDir(dir, record.id)), revision);

  const decisions = structuredClone(ctx.record.stage.decisions);
  const selected = decisions.decisions[0].options.find(({ id }) => id === ctx.record.choices[decisions.decisions[0].id].option);
  selected.then = 'The next repeat is visible in Today.';
  assert.equal(conceptLayoutCurrent(applyStage(ctx.record, 'decisions', decisions).record), false);

  const noted = { ...ctx.record, notes: [{ id: 'note-1', on: { kind: 'screen', ref: 'habit-form' }, by: 'Sam', text: 'A failed save keeps the habit name.' }] };
  assert.notEqual(specVersion(noted), revision);
  assert.equal(prototypeRevision(featureDir(dir, record.id)), revision);
  await exportOutputs({ ...ctx, record: noted }, { pictures: false });
  assert.equal(prototypeRevision(featureDir(dir, record.id)), specVersion(noted));
  assert.equal(readOut(ctx, PREVIOUS_PROTOTYPE_FILE), html);
  assert.match(readOut(ctx, 'out/spec.md'), /A failed save keeps the habit name/);
  assert.match(readOut(ctx, 'out/slice.feature'), /A failed save keeps the habit name/);

  const changed = changeConcept(ctx.record, ['deep', true, first.primary, true], { by: 'Sam', seat: 'product', at: '2026-12-04' }, settings());
  assert.equal(changed.record.brief.concept.depth, 'deep');
  assert.equal(changed.record.layoutFor, 'concept-settings-changed');
  assert.equal(conceptDecisionsCurrent(changed.record), false);
  const waiting = await runPipeline({ ...ctx, record: changed.record }, { from: 'layout', auto: true });
  assert.deepEqual(waiting.waiting, { stage: 'layout', reason: 'concept', why: 'the decisions are from earlier concept settings' });
  assert.equal(prototypeRevision(featureDir(dir, record.id)), null);
  assert.match(readOut(ctx, PREVIOUS_PROTOTYPE_FILE), new RegExp(specVersion(noted)));
  assert.match(readOut(ctx, 'out/spec.md'), /saved layout is from an earlier revision/);
  assert.equal(conceptLayoutCurrent(changed.record), false);
  assert.notEqual(specVersion(changed.record), revision);
  assert.deepEqual(targetStates(changed.record, settings()).map(({ target, state }) => `${target}/${state}`), ['iphone/portrait', 'duo/closed']);
  assert.deepEqual(changed.record.choices, ctx.record.choices);
  const duoOnly = { ...ctx.project.settings, targets: [{ id: 'duo', states: ['closed'] }] };
  assert.equal(conceptLayoutCurrent(ctx.record, duoOnly), false);
  assert.notEqual(specVersion(ctx.record, duoOnly), revision);
});

test('feature discovery runs distinct read-only crews before producing one checked stage', async (t) => {
  let active = 0, max = 0;
  const observe = async (opts) => {
    if (opts.tools === 'read') {
      active++;
      max = Math.max(max, active);
      await new Promise(setImmediate);
      active--;
    }
    return outputs.ground;
  };
  const { dir, deps, agent } = await makeFeature(t, {
    files: { 'screen.js': 'export const title = "Habits";' },
    script: { ground: observe },
  });
  const discovery = {
    ground: [{ provider: 'codex', model: 'gpt-6.2-sol', effort: 'high' }, { provider: 'claude', model: 'sonnet', effort: 'medium' }],
    research: [{ provider: 'codex', effort: 'medium' }],
  };
  await assert.rejects(createFeature(dir, { brief: 'A large crew', discovery: { ground: Array(5).fill(null) }, deps }), /between one and 4/);
  const record = await createFeature(dir, { brief: 'Add a habit', discovery, deps });
  assert.deepEqual(record.brief.discovery, discovery);
  const ctx = openContext(dir, record.id, { deps });
  const result = await runPipeline(ctx, { to: 'facts' });
  assert.equal(result.stopped, null);
  assert.equal(max, 2);
  const calls = agent.calls.map(({ stage, tools, provider }) => [stage, tools, provider]);
  assert.deepEqual(calls, [
    ['ground', 'read', 'codex'], ['ground', 'read', 'claude'], ['ground', 'none', 'codex'],
    ['research', 'none', 'codex'], ['facts', 'none', 'claude'],
  ]);
  assert.match(agent.calls[0].prompt, /Read the current screen/);
  assert.match(agent.calls[1].prompt, /layout shell per selected target/);
  assert.match(agent.calls[2].prompt, /Discovery reports/);
  assert.deepEqual(ctx.record.runs[0].workers.map(({ focus, ok }) => [focus.split('.')[0], ok]), [
    ['Read the current screen and how a user reaches it', true],
    ['Trace the layout shell per selected target and pose', true],
  ]);
});

test('running discovery keeps its saved routing and rejects references invented in synthesis', async (t) => {
  let id, where, changed = false;
  const initial = { ground: [null, null], research: [{ provider: 'codex', effort: 'high' }] };
  const ground = async (opts) => {
    if (opts.prompt.includes('Discovery reports')) return {
      ...outputs.ground,
      navigation: { ...outputs.ground.navigation, footing: 'read', ref: 'invented.ts' },
    };
    if (!changed) {
      changed = true;
      const record = readRecord(where, id);
      const route = { ground: [null, null], research: [{ provider: 'claude', effort: 'medium' }] };
      saveRecord(where, changeDiscovery(record, route, { by: 'Sam', seat: 'product', at: '2026-12-04' }, true).record);
    }
    return outputs.ground;
  };
  const { dir, deps, agent } = await makeFeature(t, {
    files: { 'screen.js': 'export const title = "Habits";' }, script: { ground },
    over: { routing: { ...settings().routing, ground: { repair: false } } },
  });
  where = dir;
  const record = await createFeature(dir, { brief: 'Show habit history', discovery: initial, deps });
  id = record.id;
  const ctx = openContext(dir, id, { deps });
  const result = await runPipeline(ctx, { to: 'facts' });
  assert.equal(result.stopped, null);
  assert.equal(agent.calls.find(({ stage }) => stage === 'research').provider, 'codex');
  assert.equal(ctx.record.brief.discovery.research[0].provider, 'claude');
  assert.equal(ctx.record.stage.ground.navigation.ref, undefined);
  assert.match(ctx.record.runs[0].note, /kept one checked report/);
  assert.match(ctx.record.runs[0].errors.join(' '), /copy the evidence row exactly/);
});

test('research synthesis keeps each claim and its citations together', async (t) => {
  const reports = ['streaks', 'history'].map((id) => ({
    summary: `Research about ${id}.`,
    findings: [{ id, claim: `Users revisit ${id}.`, detail: 'The source shows this pattern.', footing: 'read', sources: [
      { title: id, ref: `https://example.com/${id}` },
    ] }],
    settled: [{ id, text: `Keep ${id} visible`, source: `https://example.com/${id}`, footing: 'read' }],
    notes: [],
  }));
  const research = (opts) => {
    if (opts.prompt.includes('Discovery reports')) {
      return { ...reports[0], findings: [{ ...reports[0].findings[0], sources: reports[1].findings[0].sources }], settled: [
        { ...reports[0].settled[0], source: 'made-up source' },
      ] };
    }
    return opts.prompt.includes('comparable products') ? reports[1] : reports[0];
  };
  const { dir, deps } = await makeFeature(t, {
    script: { research },
    over: { research: 'web', routing: { ...settings().routing, research: { repair: false } } },
  });
  const record = await createFeature(dir, { brief: 'Show history', discovery: { research: [null, null] }, deps });
  const ctx = openContext(dir, record.id, { deps });
  assert.equal((await runPipeline(ctx, { to: 'research' })).stopped, null);
  assert.deepEqual(ctx.record.stage.research.findings, reports[0].findings);
  assert.deepEqual(ctx.record.stage.research.settled, reports[0].settled);
  assert.match(ctx.record.runs.at(-1).errors.join(' '), /findings\[0\].*settled\[0\]/);
});

test('a project without available sources cannot acquire read evidence or lose its saved crew', async (t) => {
  const { dir, deps, agent } = await makeFeature(t, {
    files: { 'screen.js': 'export const title = "Habits";' },
    script: { ground: { ...outputs.ground, navigation: { ...outputs.ground.navigation, footing: 'read', ref: 'missing.ts:1' } } },
  });
  const record = await createFeature(dir, { brief: 'Show history', discovery: { ground: [null, null] }, deps });
  fs.unlinkSync(path.join(dir, 'screen.js'));
  const changed = changeDiscovery(record, { research: [{ provider: 'codex' }] }, { by: 'PM', seat: 'product', at: '2026-12-04' }, false);
  assert.deepEqual(changed.record.brief.discovery.ground, [null, null]);
  assert.equal((await runPipeline(openContext(dir, record.id, { deps }), { to: 'ground' })).stopped.stage, 'ground');
  assert.ok(agent.calls.every(({ tools }) => tools === 'none'));
  assert.match(readRecord(dir, record.id).runs.at(-1).errors.join(' '), /nothing was read/);
});

test('the stages follow from, to and the playbook steps', () => {
  assert.deepEqual(stagesBetween(settings()), ['ground', 'research', 'facts', 'decisions', 'layout', 'plan']);
  assert.deepEqual(stagesBetween(settings(), 'facts', 'decisions'), ['facts', 'decisions']);
  assert.deepEqual(stagesBetween({ playbook: { steps: ['brief', 'decide', 'backlog'] } }), ['ground', 'facts', 'decisions', 'plan']);
  assert.throws(() => stagesBetween(settings(), 'draw'), /unknown stage "draw"/);
  assert.throws(() => stagesBetween(settings(), 'plan', 'ground'), /comes after/);
});

test('a new feature takes its title from the brief and never replaces another', async (t) => {
  const { dir, deps, id } = await makeFeature(t);
  assert.equal(id, 'habit-tracker');
  const second = await createFeature(dir, { brief: '# Habit tracker', deps });
  assert.equal(second.id, 'habit-tracker-2');
  await assert.rejects(createFeature(dir, { brief: 'x', id, deps }), /exists already/);
  await assert.rejects(createFeature(dir, { brief: ' ', deps }), /needs a brief/);
});

test('an unattended run confirms, chooses, cuts to the allowance and writes every output', async (t) => {
  const { ctx, sheets, dir, id, agent } = await makeFeature(t);
  const result = await runPipeline(ctx, { auto: true });

  // The planner has no drawings: it is told which parts each screen draws, with their labels.
  const planPrompt = agent.calls.find((c) => c.stage === 'plan').prompt;
  assert.match(planPrompt, /"route":"\/habits\/new","scenarios":\["frequency"\],"shows":\["habit-name \\"Name\\""\]/);
  assert.match(planPrompt, /"route":"\/history","scenarios":\["history","missed"\],"shows":\["history-list","history-row"\]/);
  // And which states were drawn, so no done line asks for one that no screenshot shows.
  assert.match(planPrompt, /"states":\["iphone\/portrait"/);
  // And what the stages before it assumed, so no done line contradicts it.
  assert.match(planPrompt, /^## assumed$/m);

  assert.equal(result.stopped, null);
  assert.equal(result.ok, true);
  assert.deepEqual(result.ran.map((r) => r.stage), ['ground', 'research', 'facts', 'decisions', 'layout', 'plan']);
  const { record } = ctx;
  assert.deepEqual(Object.values(record.facts).map((f) => [f.answer, f.by, f.state]), [['self', 'auto', 'confirmed'], ['phone', 'auto', 'confirmed']]);
  assert.deepEqual(Object.fromEntries(Object.entries(record.choices).map(([k, c]) => [k, c.option])), { frequency: 'weekly', missed: 'reset', history: 'list' });
  assert.deepEqual(record.thin, { frequency: true });
  assert.deepEqual(record.signoffs, []);
  assert.deepEqual(record.exceptions, []);
  assert.equal(record.runs.reduce((sum, r) => sum + r.usage.total, 0), 6 * usage.total);

  const out = path.join(featureDir(dir, id), 'out');
  for (const file of ['spec.md', 'slice.feature', 'brief.md', 'backlog.json', 'screens.json', 'orders/form.md', 'orders/streak.md', 'orders/history.md']) {
    assert.ok(fs.existsSync(path.join(out, file)), file);
  }
  const local = localFeatureDir(dir, id);
  assert.ok(fs.existsSync(path.join(local, 'out', 'record.json')), 'the record copy is history, kept on this Mac');
  assert.ok(!fs.existsSync(path.join(out, 'record.json')));
  // The command's file names where the pictures go on this Mac; the tracked copy is the same list without it.
  const { out: shots, ...listed } = JSON.parse(readOut(ctx, 'out/screens.json'));
  assert.equal(shots, path.join(local, 'shots'));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, 'screens.json'), 'utf8')), listed);
  assert.deepEqual(listed, {
    today: '2026-12-03',
    states: [{ target: 'iphone', state: 'portrait' }],
    screens: [{ id: 'habit-form', route: '/habits/new' }, { id: 'history', route: '/history' }],
  });
  assert.deepEqual(sheets.calls, ['renderWires', 'contactSheet of 2']);
});

test('an attended run waits where people have to decide', async (t) => {
  const { ctx, agent } = await makeFeature(t);
  const result = await runPipeline(ctx);
  assert.equal(result.ok, true);
  assert.deepEqual(result.waiting, { stage: 'decisions', reason: 'facts', why: 'the facts need a confirmed answer' });
  assert.equal(agent.calls.length, 3);
  assert.deepEqual(ctx.record.facts, {});
});

test('--to facts with auto leaves the facts confirmed, and a later run resumes', async (t) => {
  const { ctx } = await makeFeature(t);
  await runPipeline(ctx, { to: 'facts', auto: true });
  assert.equal(Object.keys(ctx.record.facts).length, 2);
  const rest = await runPipeline(ctx, { from: 'decisions', auto: true });
  assert.equal(rest.stopped, null);
  assert.equal(ctx.record.stage.plan.orders.length, 3);
});

test('a failing stage stops the run and says why', async (t) => {
  const { ctx, agent } = await makeFeature(t, { script: { facts: { facts: [], notes: [] } } });
  const result = await runPipeline(ctx, { auto: true });
  assert.equal(result.ok, false);
  assert.equal(result.stopped.stage, 'facts');
  assert.match(result.stopped.why, /platforms/);
  // ground, research, then facts three times: the reply, the edits to it, the full repair.
  assert.equal(agent.calls.length, 5);
});

test('an allowance no cut can meet stops the run with what to do, granting nothing', async (t) => {
  const tight = settings().allowance;
  const decisions = {
    ...outputs.decisions,
    decisions: outputs.decisions.decisions.map((d) => ({ ...d, must: true })),
    notes: ['The thin options are over the allowance.'],
  };
  decisions.decisions[2] = { ...decisions.decisions[2], must: false };
  const { ctx, agent } = await makeFeature(t, { over: { allowance: { ...tight, n: 1 } }, script: { decisions } });
  const result = await runPipeline(ctx, { auto: true });
  assert.equal(result.ok, false);
  assert.equal(result.stopped.stage, 'layout');
  assert.match(result.stopped.why, /no cut brings it within.*Raise "allowance"/);
  assert.deepEqual(ctx.record.exceptions, []);
  assert.equal(agent.calls.some((c) => c.stage === 'layout'), false);
});

test('the stand-in never confirms an answer that waits on engineering', async (t) => {
  const facts = structuredClone(outputs.facts);
  facts.facts[0].proposed = 'team';
  const { ctx } = await makeFeature(t, { script: { facts } });
  await runPipeline(ctx, { to: 'facts', auto: true });
  assert.equal(ctx.record.facts.who.answer, 'self');
});

test('a project with its own spec template exports in it, and builders are shown it', async (t) => {
  const playbook = { ...settings().playbook, template: 'templates/ours.md' };
  const files = { '.playout/templates/ours.md': '# Our format: {{title}}\n\n{{#scenarios}}\n* {{title}}: {{thenClause}}\n{{/scenarios}}\n' };
  const { ctx, agent, dir, open } = await makeFeature(t, { over: { playbook }, files });
  const result = await runPipeline(ctx, { auto: true });
  assert.equal(result.ok, true, result.stopped?.why);
  assert.match(readOut(ctx, 'out/spec.md'), /# Our format: Habit tracker\n\n\* How often a habit repeats:/);
  assert.doesNotMatch(agent.calls[0].prompt, /templateText/);
  await runBuild(ctx, { orders: ['form'] });
  // A builder gets its work orders, not the people's spec.
  assert.doesNotMatch(agent.calls.at(-1).prompt, /## spec \(context only\)|# Our format: Habit tracker/);
  assert.match(agent.calls.at(-1).prompt, /## work orders\n---\nid: form\n/);

  fs.rmSync(path.join(dir, '.playout', 'templates', 'ours.md'));
  await exportOutputs(open());
  assert.match(readOut(ctx, 'out/spec.md'), /# Our format: Habit tracker/);
});

test('a template outside .playout/ is not read', async (t) => {
  const playbook = { ...settings().playbook, template: '../secret.md' };
  const { ctx } = await makeFeature(t, { over: { playbook }, files: { 'secret.md': 'not for the spec' } });
  assert.equal(ctx.project.settings.templateText, undefined);
});

test('a title read off the brief is its first sentence, else its first line cut between words', async (t) => {
  const { dir, deps } = await makeFeature(t);
  const title = async (brief) => (await createFeature(dir, { brief, deps })).title;
  assert.equal(
    await title('A shared grocery list for a household. Add items, mark them bought, and keep staples that come back every week.'),
    'A shared grocery list for a household',
  );
  assert.equal(await title('## Streaks\n\nShow them.'), 'Streaks');
  assert.equal(await title('Can a habit be paused? Say for how long.'), 'Can a habit be paused?');
  assert.equal(await title('Reminders for e.g. water and reading. Nothing else.'), 'Reminders for e.g. water and reading');
  assert.equal(
    await title('Let everyone at home share one grocery list, mark what was bought and keep it, and bring staples back'),
    'Let everyone at home share one grocery list, mark what was bought and keep it',
  );
  const long = 'A sentence that runs well past the eighty characters that a title is allowed to take up in the list. Short.';
  assert.equal(await title(long), 'A sentence that runs well past the eighty characters that a title is allowed to');
  assert.equal(await title('x'.repeat(100)), 'x'.repeat(80));
});

test('an unattended run prices answers in own words before the layout and never writes one itself', async (t) => {
  // Priced at 3 the slice adds up to what the stand-in plan's orders say.
  const { ctx, agent } = await makeFeature(t, { script: { estimate: { ...outputs.estimate, cost: { n: 3, lo: 2, hi: 4, basis: 'one screen state and one rule' } } } });
  await runPipeline(ctx, { to: 'facts', auto: true });
  await runPipeline(ctx, { to: 'decisions' });
  const words = 'Count a week as kept when four days are done.';
  update(ctx, (record) => writeOwn(record, 'frequency', words, '', actor('Lane', 'product')));
  // Words left behind on a decision that is open again: --auto still takes a proposed option there.
  update(ctx, (record) => ({ ...record, own: { ...record.own, history: { text: 'A calendar strip.', ...actor('Lane', 'product') } } }));
  assert.equal(ctx.record.choices.history, undefined);
  const result = await runPipeline(ctx, { from: 'layout', auto: true });
  assert.equal(result.ok, true, JSON.stringify(result.stopped));
  assert.deepEqual(result.ran.map((r) => r.stage), ['estimate', 'layout', 'plan']);
  const { record } = ctx;
  assert.equal(record.own.frequency.estimate.for, words);
  assert.deepEqual(Object.fromEntries(Object.entries(record.choices).map(([k, c]) => [k, c.option])), { frequency: OWN, missed: 'reset', history: 'list' });
  assert.ok(agent.calls.find((c) => c.stage === 'estimate').prompt.includes(words));
  assert.ok(agent.calls.find((c) => c.stage === 'layout').prompt.includes(`"own":true`), 'the layout is told the answer is in own words');
  assert.ok(agent.calls.find((c) => c.stage === 'plan').prompt.includes(words), 'the plan builds the words');
});

test('a done line that says how to build is sent back, and the exported order keeps observable done lines and the project rule', async (t) => {
  const rule = 'Habits are stored with SwiftData.';
  const ground = { ...outputs.ground, conventions: [{ id: 'storage', text: rule, footing: 'stated', ref: 'PROJECT.md' }] };
  const how = (done) => ({ ...outputs.plan, orders: outputs.plan.orders.map((o) => (o.id === 'form' ? { ...o, done } : o)) });
  const plans = [how(['Save stores the habit with SwiftData in Sources/Store.swift.']), how(['A saved habit is still listed after the app is opened again.'])];
  // The rule cites PROJECT.md, so PROJECT.md says it (PL-439: a convention its file does not say becomes an assumption).
  const files = { '.playout/PROJECT.md': `# Habits\n\nA habit tracker for one person on their phone. ${rule}\n` };
  const { ctx, agent, dir, id } = await makeFeature(t, { files, script: { ground, plan: plans }, routing: { plan: { repair: 'full' } } });
  const result = await runPipeline(ctx, { auto: true });
  assert.equal(result.ok, true, JSON.stringify(result.stopped));

  const repair = agent.calls.filter((c) => c.stage === 'plan').at(-1).prompt;
  assert.match(repair, /orders\[0\]\.done\[0\]: says how to build it \("Sources\/Store\.swift"\)/);
  const order = fs.readFileSync(path.join(featureDir(dir, id), 'out', 'orders', 'form.md'), 'utf8');
  const section = (name) => new RegExp(`## ${name}\\n\\n([\\s\\S]*?)(?:\\n## |$)`).exec(order)?.[1] ?? '';
  assert.equal(section('Done when').trim(), '- A saved habit is still listed after the app is opened again.');
  assert.match(section('Project rules'), /- Habits are stored with SwiftData\./);
});

test('an export removes only order files its manifest says it wrote: a saved snapshot that looks like an order is kept', async (t) => {
  const { ctx, dir, id, open } = await makeFeature(t);
  assert.equal((await runPipeline(ctx, { auto: true })).ok, true);
  const orders = path.join(featureDir(dir, id), 'out', 'orders');
  fs.mkdirSync(path.join(orders, 'snapshots'), { recursive: true });
  fs.writeFileSync(path.join(orders, 'snapshots', 'earlier.json'), '{"kept":true}');
  fs.writeFileSync(path.join(orders, 'notes.md'), 'Lane\'s notes.\n');
  // A snapshot someone saved: its header names its own file, exactly as an order Playout writes would.
  fs.writeFileSync(path.join(orders, 'gone.md'), '---\nid: gone\nfeature: "Habit tracker"\n---\n');
  await exportOutputs(open(), { pictures: false });
  assert.equal(fs.readFileSync(path.join(orders, 'snapshots', 'earlier.json'), 'utf8'), '{"kept":true}');
  assert.equal(fs.readFileSync(path.join(orders, 'notes.md'), 'utf8'), 'Lane\'s notes.\n');
  assert.equal(fs.readFileSync(path.join(orders, 'gone.md'), 'utf8'), '---\nid: gone\nfeature: "Habit tracker"\n---\n', 'not Playout\'s: kept');
  assert.ok(fs.existsSync(path.join(orders, 'form.md')));

  // An order Playout wrote leaves the plan: its file goes, unless it was edited since.
  const record = readRecord(dir, id);
  const { orders: planned } = record.stage.plan;
  fs.appendFileSync(path.join(orders, 'streak.md'), 'Edited by hand.\n');
  const left = planned.filter((o) => o.id !== 'history' && o.id !== 'streak');
  saveRecord(dir, { ...record, stage: { ...record.stage, plan: { ...record.stage.plan, orders: left } } }, null, { base: recordRevision(record) });
  await exportOutputs(open(), { pictures: false });
  assert.equal(fs.existsSync(path.join(orders, 'history.md')), false, 'Playout\'s, as written, and no longer planned: removed');
  assert.match(fs.readFileSync(path.join(orders, 'streak.md'), 'utf8'), /Edited by hand\.\n$/, 'edited by hand: kept');
  assert.ok(fs.existsSync(path.join(orders, 'gone.md')));
});

test('a rebuild checks every generated output against the record: a deleted order and an edited spec come back', async (t) => {
  const { ctx, dir, id, deps } = await makeFeature(t);
  assert.equal((await runPipeline(ctx, { auto: true })).ok, true);
  const out = path.join(featureDir(dir, id), 'out');
  const spec = fs.readFileSync(path.join(out, 'spec.md'), 'utf8');
  const order = fs.readFileSync(path.join(out, 'orders', 'history.md'), 'utf8');
  assert.deepEqual(await rebuildOutputs(dir, deps), [], 'nothing to do when every output is what the record gives');
  fs.rmSync(path.join(out, 'orders', 'history.md'));
  assert.deepEqual(await rebuildOutputs(dir, deps), [id]);
  assert.equal(fs.readFileSync(path.join(out, 'orders', 'history.md'), 'utf8'), order);
  fs.writeFileSync(path.join(out, 'spec.md'), `${spec}\nEdited by hand.\n`);
  assert.deepEqual(await rebuildOutputs(dir, deps), [id]);
  assert.equal(fs.readFileSync(path.join(out, 'spec.md'), 'utf8'), spec);
  // A fresh clone has no drawings: screens.json comes back from the record all the same.
  const screens = fs.readFileSync(path.join(out, 'screens.json'), 'utf8');
  fs.rmSync(path.join(out, 'screens.json'));
  fs.rmSync(path.join(out, 'wires'), { recursive: true, force: true });
  assert.deepEqual(await rebuildOutputs(dir, deps), [id]);
  assert.equal(fs.readFileSync(path.join(out, 'screens.json'), 'utf8'), screens);
  // Where nothing can draw, a checkout's tracked drawings stay as they are, unchecked, with no key.
  const pictures = fs.readdirSync(path.join(out, 'wires')).sort();
  assert.ok(pictures.length);
  fs.rmSync(path.join(featureDir(dir, id), 'wires.key'));
  deps.sheets.renderWires = async () => { throw new Error('no browser'); };
  await rebuildOutputs(dir, deps);
  assert.deepEqual(fs.readdirSync(path.join(out, 'wires')).sort(), pictures);
  assert.equal(fs.existsSync(path.join(featureDir(dir, id), 'wires.key')), false);
});
