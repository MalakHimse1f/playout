import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { runPipeline } from '../../src/server/pipeline.js';
import { featureDir, localFeatureDir } from '../../src/server/store.js';
import { makeFeature, reply, settings } from './helpers.js';

const SPEC = '# Feature Specification: Habit tracker\n\n- **FR-001**: A person can add a habit.\n';
const QUESTIONS = {
  questions: [{
    id: 'q1',
    question: 'Which frequencies can a habit have?',
    why: 'It decides what the form offers.',
    category: 'Functional Scope & Behavior',
    options: [{ id: 'a', text: 'Daily only.' }, { id: 'b', text: 'Daily or weekly.' }],
    recommended: 'b',
    reason: 'The brief asks for varying frequencies.',
  }],
  deferred: ['Reminders.'],
};

const withSpecKit = { routing: { ...settings().routing, decisions: { speckit: true } } };
const isSpecKit = (opts) => opts.system.startsWith('You are running two Spec Kit commands');

/** The fake agent for the stages, and one that plays Spec Kit: it writes spec.md in its folder and answers with `answers`. */
async function feature(t, { over = withSpecKit, answers = [QUESTIONS] } = {}) {
  const made = await makeFeature(t, { over });
  const kitCalls = [];
  const runAgent = async (opts) => {
    if (!isSpecKit(opts)) return made.agent.runAgent(opts);
    kitCalls.push(opts);
    if (opts.tools === 'write') fs.writeFileSync(path.join(opts.cwd, 'spec.md'), SPEC);
    return reply(answers[Math.min(kitCalls.length - 1, answers.length - 1)]);
  };
  const ctx = made.open({ deps: { ...made.deps, runAgent } });
  return { ...made, ctx, kitCalls, kitDir: path.join(featureDir(made.dir, made.id), 'speckit'), workDir: path.join(localFeatureDir(made.dir, made.id), 'speckit') };
}

test('Spec Kit is off unless the decisions route turns it on', async (t) => {
  const { ctx, kitCalls, kitDir, agent } = await feature(t, { over: {} });
  const result = await runPipeline(ctx, { auto: true, to: 'decisions' });
  assert.equal(result.ok, true, result.stopped?.why);
  assert.deepEqual(result.ran.map((r) => r.stage), ['ground', 'research', 'facts', 'decisions']);
  assert.equal(kitCalls.length, 0);
  assert.equal(fs.existsSync(kitDir), false);
  assert.doesNotMatch(agent.calls.find((c) => c.stage === 'decisions').prompt, /From Spec Kit/);
});

test('turned on, its two commands run before decisions, in a folder that holds them unchanged, and decisions is given what they wrote', async (t) => {
  const { ctx, kitCalls, kitDir, workDir, agent, dir } = await feature(t);
  const result = await runPipeline(ctx, { auto: true, to: 'decisions' });
  assert.equal(result.ok, true, result.stopped?.why);
  assert.deepEqual(result.ran.map((r) => r.stage), ['ground', 'research', 'facts', 'speckit', 'decisions']);

  // One call, in a folder of this Mac's outside the repository, with what Spec Kit needs and the shape of the reply.
  assert.equal(kitCalls.length, 1);
  const [call] = kitCalls;
  assert.equal(call.cwd, workDir);
  assert.ok(!workDir.startsWith(dir + path.sep), 'the agent never writes in the repository');
  // What it wrote is published into the repository's speckit folder, and only spec.md and clarify.json.
  assert.deepEqual(fs.readdirSync(kitDir).sort(), ['clarify.json', 'spec.md']);
  assert.equal(fs.readFileSync(path.join(kitDir, 'spec.md'), 'utf8'), SPEC);
  assert.equal(call.tools, 'write');
  assert.match(call.prompt, /## output shape\n[\s\S]*questions[\s\S]*recommended[\s\S]*deferred/);
  const vendor = new URL('../../vendor/spec-kit/', import.meta.url);
  for (const name of ['specify.md', 'clarify.md']) {
    assert.equal(fs.readFileSync(path.join(workDir, 'commands', name), 'utf8'), fs.readFileSync(new URL(`commands/${name}`, vendor), 'utf8'), name);
  }
  assert.equal(fs.readFileSync(path.join(workDir, '.specify', 'templates', 'spec-template.md'), 'utf8'), fs.readFileSync(new URL('spec-template.md', vendor), 'utf8'));
  assert.match(fs.readFileSync(path.join(workDir, 'brief.md'), 'utf8'), /^# Habit tracker\n\nSet habits and check in daily\.\n$/);
  assert.match(fs.readFileSync(path.join(workDir, 'context.md'), 'utf8'), /A habit tracker for one person on their phone\.[\s\S]*Scenarios are written as Given, When, Then\./);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(kitDir, 'clarify.json'), 'utf8')), QUESTIONS);

  // Decisions reads the spec and the questions.
  const { prompt } = agent.calls.find((c) => c.stage === 'decisions');
  assert.match(prompt, /## From Spec Kit\n/);
  assert.ok(prompt.includes('- **FR-001**: A person can add a habit.'));
  assert.ok(prompt.includes(JSON.stringify(QUESTIONS)));
  // What Spec Kit adds on its own is a suggestion: it is never required and never the footing of a line.
  assert.match(prompt, /adds that the brief does not ask for is a suggestion written by a model/);
  assert.match(prompt, /Its spec is never the footing of a line\./);

  // Its time and tokens are a run of their own, so the decide round can be compared with and without it.
  const run = ctx.record.runs.find((r) => r.stage === 'speckit');
  assert.equal(run.ok, true);
  assert.equal(run.usage.total, 180);
});

test('it runs once for a feature: a later decide round reads what is there', async (t) => {
  const { ctx, kitCalls } = await feature(t);
  await runPipeline(ctx, { auto: true, to: 'decisions' });
  const again = await runPipeline(ctx, { auto: true, from: 'decisions', to: 'decisions' });
  assert.deepEqual(again.ran.map((r) => r.stage), ['decisions']);
  assert.equal(kitCalls.length, 1);
});

test('a reply that keeps Spec Kit’s own upper-case ids is corrected by edits, in a call without tools', async (t) => {
  const theirs = { questions: [{ ...QUESTIONS.questions[0], id: 'Q1' }], deferred: [] };
  const edits = '<<<<<<< SEARCH\n"id":"Q1"\n=======\n"id":"q1"\n>>>>>>> REPLACE';
  const { ctx, kitCalls, kitDir } = await feature(t, { answers: [theirs, edits] });
  const result = await runPipeline(ctx, { auto: true, to: 'decisions' });
  assert.equal(result.ok, true, result.stopped?.why);
  assert.deepEqual(kitCalls.map((c) => c.tools), ['write', 'none']);
  assert.equal(JSON.parse(fs.readFileSync(path.join(kitDir, 'clarify.json'), 'utf8')).questions[0].id, 'q1');
});

test('a run that writes no spec stops the pipeline at Spec Kit, and decisions does not start', async (t) => {
  const made = await makeFeature(t, { over: withSpecKit });
  const runAgent = async (opts) => (isSpecKit(opts) ? reply(QUESTIONS) : made.agent.runAgent(opts));
  const ctx = made.open({ deps: { ...made.deps, runAgent } });
  const result = await runPipeline(ctx, { auto: true, to: 'decisions' });
  assert.equal(result.ok, false);
  assert.equal(result.stopped.stage, 'speckit');
  assert.match(result.stopped.why, /the specification was not written to spec\.md/);
  assert.equal(made.agent.calls.some((c) => c.stage === 'decisions'), false);
});

test('a spec saved in the repository while the agent worked is kept: nothing is published, and the run says it changed', async (t) => {
  const made = await makeFeature(t, { over: withSpecKit });
  const kitDir = path.join(featureDir(made.dir, made.id), 'speckit');
  const newer = '# Spec written by Lane while the agent ran\n';
  const runAgent = async (opts) => {
    if (!isSpecKit(opts)) return made.agent.runAgent(opts);
    fs.writeFileSync(path.join(opts.cwd, 'spec.md'), SPEC);
    fs.mkdirSync(kitDir, { recursive: true });
    fs.writeFileSync(path.join(kitDir, 'spec.md'), newer); // someone else's save, mid-run
    return reply(QUESTIONS);
  };
  const ctx = made.open({ deps: { ...made.deps, runAgent } });
  const result = await runPipeline(ctx, { auto: true, to: 'decisions' });
  assert.equal(result.ok, false);
  assert.equal(result.stopped.stage, 'speckit');
  assert.equal(result.stopped.why, 'This changed. Review the latest version.');
  assert.equal(fs.readFileSync(path.join(kitDir, 'spec.md'), 'utf8'), newer, 'the newer file stays');
  assert.equal(fs.existsSync(path.join(kitDir, 'clarify.json')), false, 'nothing published');
});
