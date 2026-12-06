import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { createJobs } from '../../src/server/jobs.js';
import { outputs, reply } from '../server/helpers.js';
import { builtOutside, call, finished, ground, interactive, listen, world } from './helpers.test.js';

const readRecord = async (server, base) => (await call(server, 'GET', base)).json.record;
const post = (server, url, body = {}) => call(server, 'POST', url, { body });

/** A scripted stage that waits until it is released or the caller stops it. */
function held(value) {
  let release;
  let started;
  const running = new Promise((resolve) => (started = resolve));
  const gate = new Promise((resolve) => (release = resolve));
  const script = async (opts) => {
    started();
    await Promise.race([gate, new Promise((resolve) => opts.signal.addEventListener('abort', resolve, { once: true }))]);
    return opts.signal.aborted ? reply('', { ok: false, error: 'aborted by the caller' }) : reply(value);
  };
  return { script, release, running };
}

test('a stage runs as a job and tells subscribers', async (t) => {
  const script = {
    ground: (opts) => {
      opts.onEvent({ type: 'status', text: 'starting' });
      opts.onEvent({ type: 'tool', text: 'Read PROJECT.md' });
      opts.onEvent({ type: 'text', text: 'Looking.' });
      return reply(ground);
    },
  };
  const { server, base, p, f } = await world(t, { script });
  const stream = listen(t, server, `?project=${p}&feature=${f}`);
  await stream.opened;
  assert.equal(stream.state.status, 200);
  assert.match(stream.state.type, /^text\/event-stream/);

  const started = await post(server, `${base}/run`, { stage: 'ground' });
  assert.equal(started.status, 200, started.text);
  const { id } = started.json.job;
  assert.deepEqual([started.json.job.kind, started.json.job.stage, started.json.job.state], ['run', 'ground', 'running']);

  const job = await finished(server, id);
  assert.equal(job.state, 'done', job.error);
  assert.ok(Date.parse(job.started) && Date.parse(job.ended));
  assert.equal(job.result.stage, 'ground');
  const types = job.events.map((e) => e.type);
  for (const type of ['status', 'tool', 'text', 'usage', 'done']) assert.ok(types.includes(type), type);
  const ended = job.events.find((e) => e.entry);
  assert.deepEqual([ended.type, ended.entry.stage, ended.entry.ok, ended.entry.usage.total], ['usage', 'ground', true, 180]);
  assert.equal(job.events.at(-1).type, 'done');
  assert.equal(job.events.at(-1).state, 'done');
  assert.ok((await readRecord(server, base)).stage.ground);

  const done = await stream.until((events) => events.find((e) => e.event === 'job' && e.data.type === 'done'), 'the done event');
  assert.equal(done.data.id, id);
  const changed = await stream.until((events) => events.find((e) => e.event === 'record'), 'a record event');
  assert.equal(changed.data.feature, f);
  assert.ok(changed.data.version && changed.data.by);
  assert.ok(stream.events.some((e) => e.event === 'job' && e.data.entry?.stage === 'ground'));
});

test('the pipeline runs from a button, and a failed stage fails the job', async (t) => {
  const { server, base } = await world(t);
  const auto = await finished(server, (await post(server, `${base}/run`, { auto: true })).json.job.id);
  assert.equal(auto.state, 'done', auto.error);
  assert.deepEqual(auto.result.ran.map((r) => r.stage), ['ground', 'research', 'facts', 'decisions', 'layout', 'plan']);
  assert.equal(auto.events.filter((e) => e.entry).length, 6);
  const record = await readRecord(server, base);
  assert.ok(record.stage.plan);

  const part = await finished(server, (await post(server, `${base}/run`, { from: 'plan', to: 'plan' })).json.job.id);
  assert.deepEqual(part.result.ran.map((r) => r.stage), ['plan']);
});

test('a failing agent leaves a failed job with the reason', async (t) => {
  const { server, base } = await world(t, { script: { ground: reply('', { ok: false, error: 'not signed in' }) } });
  const one = await finished(server, (await post(server, `${base}/run`, { stage: 'ground' })).json.job.id);
  assert.equal(one.state, 'failed');
  assert.match(one.error, /not signed in/);
  const all = await finished(server, (await post(server, `${base}/run`, { auto: true })).json.job.id);
  assert.equal(all.state, 'failed');
  assert.match(all.error, /not signed in/);
  const early = await finished(server, (await post(server, `${base}/run`, { stage: 'layout' })).json.job.id);
  assert.equal(early.state, 'failed');
  assert.ok(early.error);
});

test('a run request that names nothing real is refused', async (t) => {
  const { server, base } = await world(t);
  for (const body of [{}, { stage: 'build' }, { stage: 5 }, { from: 'plan', to: 'ground' }, { from: 'nope' }, { auto: 'yes' }]) {
    assert.equal((await post(server, `${base}/run`, body)).status, 400, JSON.stringify(body));
  }
});

test('a layout or a plan is not run before the facts are confirmed and the decisions chosen', async (t) => {
  const { server, base, agent } = await world(t);
  await finished(server, (await post(server, `${base}/run`, { from: 'ground', to: 'facts', auto: true })).json.job.id);
  assert.equal((await finished(server, (await post(server, `${base}/run`, { stage: 'decisions' })).json.job.id)).state, 'done');
  const op = (name, ...args) => post(server, `${base}/op`, { op: name, args });
  const record = await readRecord(server, base);
  const [first] = record.stage.decisions.decisions;
  const fact = record.stage.facts.facts.find((x) => x.answers.some((a) => a.needs_eng));
  const ran = agent.calls.length;

  for (const stage of ['layout', 'plan']) {
    for (const body of [{ stage }, { from: stage }]) {
      const refused = await post(server, `${base}/run`, body);
      assert.equal(refused.status, 409, refused.text);
      assert.ok(refused.json.error.startsWith(`The ${stage} cannot run yet: `), refused.json.error);
      assert.ok(refused.json.error.includes(`"${first.title}" is not decided`), refused.json.error);
      assert.ok(!refused.json.error.includes('is not confirmed'), 'every fact was confirmed by the unattended run');
    }
  }
  assert.equal(agent.calls.length, ran, 'no agent was started');

  // A fact that waits on engineering is not confirmed.
  assert.equal((await op('askFact', fact.id, fact.answers.find((a) => a.needs_eng).id)).status, 200);
  assert.ok((await post(server, `${base}/run`, { stage: 'layout' })).json.error.includes(`the fact "${fact.q}" is not confirmed`));
  assert.equal((await op('confirmFact', fact.id, fact.proposed)).status, 200);

  // A range that starts earlier is accepted, and stops by itself.
  const range = await finished(server, (await post(server, `${base}/run`, { from: 'decisions', to: 'layout' })).json.job.id);
  assert.equal(range.state, 'done', range.error);
  assert.equal(range.result.waiting.stage, 'layout');

  const auto = await finished(server, (await post(server, `${base}/run`, { from: 'layout', to: 'layout', auto: true })).json.job.id);
  assert.equal(auto.state, 'done', auto.error);
  const done = await finished(server, (await post(server, `${base}/run`, { stage: 'plan' })).json.job.id);
  assert.equal(done.state, 'done', done.error);
});

test('one job per feature runs at a time, and it can be stopped', async (t) => {
  const stage = held(ground);
  const { server, base } = await world(t, { script: { ground: stage.script } });
  const { id } = (await post(server, `${base}/run`, { stage: 'ground' })).json.job;
  await stage.running;

  const second = await post(server, `${base}/run`, { stage: 'ground' });
  assert.equal(second.status, 409);
  // PL-397: the refusal says what runs in plain words, never its id; the id goes beside it for a page to follow.
  assert.equal(second.json.error, 'Playout is still reading the brief. Wait for it to finish, or stop it, then try again.');
  assert.deepEqual(second.json.job, { id, kind: 'run' });
  assert.equal((await post(server, `${base}/ask`, { question: 'x?' })).status, 409);

  const stopped = await post(server, `/api/jobs/${id}/stop`);
  assert.equal(stopped.status, 200);
  const job = await finished(server, id);
  assert.equal(job.state, 'stopped');
  assert.equal(job.events.at(-1).type, 'done');
  assert.equal((await readRecord(server, base)).stage.ground, undefined);
  stage.release();
});

test('a client that arrives while a job runs is told of it, in the feature and on the stream', async (t) => {
  const stage = held(ground);
  const script = {
    ground: (opts) => {
      opts.onEvent({ type: 'tool', text: 'Read PROJECT.md' });
      return stage.script(opts);
    },
  };
  const { server, base, p, f } = await world(t, { script });
  assert.deepEqual((await call(server, 'GET', base)).json.jobs, []);
  const { id } = (await post(server, `${base}/run`, { stage: 'ground' })).json.job;
  await stage.running;

  const [running] = (await call(server, 'GET', base)).json.jobs;
  assert.deepEqual([running.id, running.kind, running.stage, running.state, running.type], [id, 'run', 'ground', 'running', 'status']);
  assert.deepEqual(running.request, { stage: 'ground' });
  assert.ok(Date.parse(running.started));
  assert.ok(running.events.some((e) => e.text === 'Read PROJECT.md' && e.id === id));

  for (const query of [`?project=${p}&feature=${f}`, `?project=${p}`, '']) {
    const stream = listen(t, server, query);
    const first = await stream.until((events) => events.find((e) => e.event === 'job'), 'the running job, replayed');
    assert.deepEqual([first.data.id, first.data.state, first.data.events.length], [id, 'running', running.events.length], query);
    stream.close();
  }
  const elsewhere = listen(t, server, `?project=${p}&feature=another`);
  await elsewhere.opened;

  stage.release();
  assert.equal((await finished(server, id)).state, 'done');
  assert.deepEqual((await call(server, 'GET', base)).json.jobs, []);
  assert.ok(!elsewhere.events.some((e) => e.event === 'job'));
});

test('closing the server stops what is running', async (t) => {
  const stage = held(ground);
  const { server, base } = await world(t, { script: { ground: stage.script } });
  await post(server, `${base}/run`, { stage: 'ground' });
  await stage.running;
  await server.close();
  await assert.rejects(call(server, 'GET', '/api/me'));
});

test('a question about a platform is answered', async (t) => {
  const { server, base, agent } = await world(t, { ready: true });
  const job = await finished(server, (await post(server, `${base}/ask`, { question: 'Could this be a widget?' })).json.job.id);
  assert.equal(job.state, 'done', job.error);
  // The fixture's platforms fact keeps the iPhone only: the question is asked, and answered, for it alone.
  assert.deepEqual(job.result, { ...interactive.ask, per_target: interactive.ask.per_target.filter((x) => x.target === 'iphone') });
  const asked = agent.calls.find((c) => c.stage === 'ask');
  assert.match(asked.prompt, /^## targets\n\[\{"id":"iphone"/m);
  assert.doesNotMatch(/^## targets\n(.*)$/m.exec(asked.prompt)[1], /duo/);
  assert.match(asked.prompt, /Could this be a widget\?/);
  assert.equal(asked.tools, 'none');
  assert.equal(job.events.find((e) => e.entry).entry.stage, 'ask');
  assert.equal((await readRecord(server, base)).runs.at(-1).stage, 'ask');
  assert.equal((await post(server, `${base}/ask`, { question: ' ' })).status, 400);
});

test('a draft adds its versions to the comment, for people to back', async (t) => {
  const { server, base, agent } = await world(t, { ready: true });
  const commented = await post(server, `${base}/op`, { op: 'comment', args: [{ on: { kind: 'decision', ref: 'frequency' }, kind: 'scope', text: 'Simpler please.' }] });
  const id = commented.json.record.comments.at(-1).id;

  const job = await finished(server, (await post(server, `${base}/draft`, { comment: id, answer: 'Only daily.' })).json.job.id);
  assert.equal(job.state, 'done', job.error);
  assert.match(agent.calls.find((c) => c.stage === 'draft').prompt, /Only daily\./);
  const thread = (await readRecord(server, base)).comments.find((c) => c.id === id);
  assert.deepEqual(thread.versions.map((v) => [v.decision, v.pick, v.author]), [['frequency', 'daily', 'agent']]);
  assert.deepEqual(job.result.versions.map((v) => v.id), thread.versions.map((v) => v.id));

  const again = await finished(server, (await post(server, `${base}/draft`, { comment: id })).json.job.id);
  assert.equal(again.state, 'done', again.error);
  const ids = (await readRecord(server, base)).comments.find((c) => c.id === id).versions.map((v) => v.id);
  assert.equal(new Set(ids).size, 2, 'a taken version id gets a new one');

  assert.equal((await post(server, `${base}/draft`, { comment: 'c99' })).status, 404);
  assert.equal((await post(server, `${base}/draft`, {})).status, 400);
});

test('a comment on a line settled by convention is answered and kept, and no draft is started for it', async (t) => {
  const { server, base, agent } = await world(t, { ready: true });
  const op = (name, ...args) => post(server, `${base}/op`, { op: name, args });
  const [line] = (await readRecord(server, base)).stage.research.settled;
  const id = (await op('comment', { on: { kind: 'decision', ref: line.id }, kind: 'question', text: 'Why one tap?' })).json.record.comments.at(-1).id;
  const ran = agent.calls.length;

  const refused = await post(server, `${base}/draft`, { comment: id });
  assert.equal(refused.status, 409, refused.text);
  assert.equal(refused.json.error, `"${line.text}" is settled by convention, so there is no version to draft for it. Reply to the comment, or settle it by keeping it.`);
  assert.equal(agent.calls.length, ran);

  assert.equal((await op('reply', id, 'Common to these apps.')).status, 200);
  const { cookie } = await call(server, 'GET', '/api/me');
  const as = (url, body) => call(server, 'POST', url, { cookie, body });
  for (const seat of ['product', 'engineering']) {
    assert.equal((await as('/api/me', { name: 'Lane', seat })).status, 200);
    assert.equal((await as(`${base}/op`, { op: 'back', args: [id, 'keep'] })).status, 200);
  }
  const settled = await op('settle', id);
  assert.equal(settled.status, 200, settled.text);
  assert.equal(settled.json.record.comments.at(-1).state, 'settled');
});

test('a draft that asks back returns the question and adds nothing', async (t) => {
  const { server, base } = await world(t, { ready: true, script: { draft: { question: 'Less of what?', versions: [], notes: [] } } });
  const commented = await post(server, `${base}/op`, { op: 'comment', args: [{ on: { kind: 'decision', ref: 'frequency' }, kind: 'scope', text: 'Less.' }] });
  const job = await finished(server, (await post(server, `${base}/draft`, { comment: commented.json.record.comments.at(-1).id })).json.job.id);
  assert.equal(job.state, 'done', job.error);
  assert.equal(job.result.question, 'Less of what?');
});

test('set-up is proposed by a job and applied only when sent back', async (t) => {
  const { server, p, dir, agent } = await world(t);
  const file = path.join(dir, '.playout', 'playout.json');
  const started = await post(server, `/api/projects/${p}/setup`, { said: 'We estimate in points.', examples: 'old spec' });
  assert.equal(started.status, 200, started.text);
  const job = await finished(server, started.json.job.id);
  assert.equal(job.state, 'done', job.error);
  const { base: revision, proposedBy, ...proposal } = job.result;
  assert.ok(revision);
  assert.equal(proposedBy, 'claude');
  assert.deepEqual(proposal, interactive.setup);
  assert.match(agent.calls.at(-1).prompt, /We estimate in points\.[\s\S]*old spec/);
  assert.equal(job.events.find((e) => e.entry).entry.stage, 'setup');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).unit, 'days', 'a proposal changes nothing');

  const applied = await post(server, `/api/projects/${p}/setup/apply`, { changes: job.result.changes });
  assert.equal(applied.json.settings.unit, 'points');
  assert.equal((await post(server, `/api/projects/${p}/setup`, {})).status, 400);
});

const BUILD_ONLY = { review: { after_build: false } }; // the review a build starts on its own: after-build.test.js

test('work orders are built, all of them or the ones named', async (t) => {
  const { server, base, agent } = await world(t, { ready: true, over: BUILD_ONLY });
  assert.equal((await post(server, `${base}/build`, { orders: ['nope'] })).status, 400);
  assert.equal((await post(server, `${base}/build`, { orders: 'form' })).status, 400);
  const blocked = await post(server, `${base}/build`, { orders: ['streak'] });
  assert.equal(blocked.status, 409);
  assert.match(blocked.json.error, /form/);

  const one = await finished(server, (await post(server, `${base}/build`, { orders: ['history'] })).json.job.id);
  assert.equal(one.state, 'done', one.error);
  assert.deepEqual(one.result.built, ['history']);
  assert.equal(agent.calls.filter((c) => c.stage === 'build').length, 1);
  let record = await readRecord(server, base);
  assert.equal(record.orders.history.state, 'done');
  assert.notEqual(record.orders.form?.state, 'done', 'an order that was not named is left as it was');

  const rest = await finished(server, (await post(server, `${base}/build`)).json.job.id);
  assert.deepEqual(rest.result.built, ['form']);
  assert.deepEqual(rest.result.skipped, ['streak']);
  assert.equal(rest.events.find((e) => e.entry).entry.stage, 'build');
  assert.deepEqual(rest.events.find((e) => e.build).build, { steps: [['form']], calls: [1], left: ['streak'], at_once: 2 });
  assert.deepEqual([rest.events.find((e) => e.entry).orders, one.events.find((e) => e.entry).orders], [['form'], ['history']]);
  record = await readRecord(server, base);
  assert.equal(record.orders.form.state, 'done');
});

test('a running build says what was asked, and each of its events says its orders', async (t) => {
  const stage = held(outputs.build);
  const script = {
    build: (opts) => {
      opts.onEvent({ type: 'tool', text: 'Edit Form.swift' });
      opts.onEvent({ type: 'text', text: 'Writing the form.' });
      return stage.script(opts);
    },
  };
  const { server, base, p, f } = await world(t, { ready: true, script, over: BUILD_ONLY });
  const stream = listen(t, server, `?project=${p}&feature=${f}`);
  await stream.opened;
  const { job } = (await post(server, `${base}/build`, { orders: ['history'] })).json;
  assert.deepEqual(job.request, { stage: 'build', orders: ['history'] });
  await stage.running;

  const [running] = (await call(server, 'GET', base)).json.jobs;
  assert.deepEqual(running.request, { stage: 'build', orders: ['history'] });
  assert.deepEqual(running.events.filter((e) => ['tool', 'text'].includes(e.type)).map((e) => [e.type, e.stage, e.orders]), [['tool', 'build', ['history']], ['text', 'build', ['history']]]);
  const live = await stream.until((events) => events.find((e) => e.event === 'job' && e.data.build), 'the plan of the build');
  assert.deepEqual([live.data.request, live.data.build], [running.request, { steps: [['history']], calls: [1], left: [], at_once: 2 }]);

  stage.release();
  await finished(server, job.id);
});

test('building needs a plan and a repository', async (t) => {
  const { server, base } = await world(t);
  const response = await post(server, `${base}/build`);
  assert.equal(response.status, 409);
  assert.match(response.json.error, /plan/);
});

test('a review runs the checks, and tells of each as a check', async (t) => {
  const { server, base } = await world(t, { ready: true, over: { checks: { test: 'node -e "process.exit(0)"' } } });
  await builtOutside(server, base);
  const job = await finished(server, (await post(server, `${base}/review`)).json.job.id);
  assert.equal(job.state, 'done', job.error);
  assert.deepEqual(job.request, { stage: 'review' });
  assert.deepEqual(job.result.checks.map((c) => [c.name, c.ok]), [['test', true]]);
  assert.deepEqual(job.events.filter((e) => e.check).map((e) => [e.type, e.stage, e.check.name, e.check.state]), [['check', 'review', 'test', 'running'], ['check', 'review', 'test', 'passed']]);
  assert.deepEqual([...new Set(job.events.map((e) => e.stage))], ['review'], 'a check is not a stage');
  assert.ok((await call(server, 'GET', base)).json.files.some((f) => f.startsWith('out/')));
});

test('the feature lists the files a build and a review leave', async (t) => {
  const { server, base } = await world(t, { ready: true, over: { checks: { test: 'node -e "process.exit(0)"' }, ...BUILD_ONLY } });
  const listed = async () => (await call(server, 'GET', base)).json.files.filter((f) => ['review.json', 'metrics.json', 'out/builds.json'].includes(f)).sort();
  assert.ok(!(await listed()).includes('review.json'));
  await finished(server, (await post(server, `${base}/build`, { orders: ['history'] })).json.job.id);
  await finished(server, (await post(server, `${base}/review`)).json.job.id);
  assert.deepEqual(await listed(), ['metrics.json', 'out/builds.json', 'review.json']);
});

test('a job never drops a build\'s plan or how a check went', async () => {
  const jobs = createJobs({ publish: () => {} });
  const job = jobs.start({ scope: 'a', kind: 'build', stage: 'build', run: async (handle) => {
    handle.event('status', { build: { steps: [['form']], left: [] } });
    handle.event('check', { check: { name: 'build', state: 'passed' } });
    for (let i = 0; i < 700; i++) handle.event('status', { text: String(i) });
    return { ok: true };
  } });
  await job.settled;
  const { events } = jobs.view(job);
  assert.equal(events.length, 500);
  assert.deepEqual([events[0].build.steps, events[1].check.name], [[['form']], 'build']);
});

test('jobs keep only their last 500 events', async () => {
  const seen = [];
  const jobs = createJobs({ publish: (job, event) => seen.push(event) });
  const job = jobs.start({ scope: 'a', kind: 'run', stage: 'ground', run: async (handle) => {
    for (let i = 0; i < 700; i++) handle.event('status', { text: String(i) });
    return { ok: true, result: 1 };
  } });
  assert.throws(() => jobs.start({ scope: 'a', kind: 'run', stage: 'ground', run: async () => ({ ok: true }) }), new RegExp(job.id));
  await job.settled;
  const view = jobs.view(jobs.get(job.id));
  assert.equal(view.events.length, 500);
  assert.equal(view.events.at(-2).text, '699');
  assert.equal(seen.length, 701);
  assert.deepEqual(Object.keys(view).sort(), ['ended', 'events', 'id', 'kind', 'result', 'stage', 'started', 'state']);
});

test('a job that throws has failed, and old jobs are forgotten', async () => {
  const jobs = createJobs({ publish: () => {} });
  const first = jobs.start({ scope: 's0', kind: 'run', stage: 'x', run: () => { throw new Error('boom'); } });
  await first.settled;
  assert.deepEqual([first.state, first.error], ['failed', 'boom']);
  for (let i = 1; i <= 120; i++) await jobs.start({ scope: `s${i}`, kind: 'run', stage: 'x', run: async () => ({ ok: true }) }).settled;
  assert.equal(jobs.get(first.id), undefined);
});

test('job events name plain stages, whatever the work is labelled inside', async (t) => {
  const { server, base } = await world(t, { over: BUILD_ONLY });
  const auto = await finished(server, (await post(server, `${base}/run`, { auto: true })).json.job.id);
  const stages = [...new Set(auto.events.map((e) => e.stage))];
  assert.deepEqual(stages, ['ground', 'research', 'facts', 'decisions', 'layout', 'plan', 'export'], 'the stand-in is not a stage; writing the files at the end is one');
  assert.ok(auto.events.some((e) => e.text?.includes('thin version') || e.text?.includes('later slice')), 'but what they did is told');
  const built = await finished(server, (await post(server, `${base}/build`)).json.job.id);
  assert.deepEqual([...new Set(built.events.map((e) => e.stage))], ['build']);
});

test('a set-up job is told to the project, not to someone inside a feature', async (t) => {
  const { server, p, f } = await world(t);
  const project = listen(t, server, `?project=${p}`);
  const feature = listen(t, server, `?project=${p}&feature=${f}`);
  await Promise.all([project.opened, feature.opened]);
  await finished(server, (await post(server, `/api/projects/${p}/setup`, { said: 'Points.' })).json.job.id);
  await project.until((events) => events.find((e) => e.event === 'job' && e.data.type === 'done'), 'the done event');
  assert.equal(feature.events.filter((e) => e.event === 'job').length, 0);
  assert.ok(feature.events.some((e) => e.event === 'presence'));
});

const claimed = { ...interactive.ask, footing: 'read', sources: [{ title: 'Docs', ref: 'https://example.com/docs' }] };

test('with web research on, a question is answered from the web and may say what it read', async (t) => {
  const { server, base, agent } = await world(t, { ready: true, over: { research: 'web' }, script: { ask: claimed } });
  const job = await finished(server, (await post(server, `${base}/ask`, { question: 'Widget?' })).json.job.id);
  assert.equal(job.state, 'done', job.error);
  assert.equal(job.result.footing, 'read');
  const asked = agent.calls.find((c) => c.stage === 'ask');
  assert.equal(asked.tools, 'web');
  assert.match(asked.prompt, /## mode\s+web/);
});

test('research runs from memory, so an answer that claims to have read something is sent back', async (t) => {
  const { server, base, agent } = await world(t, { ready: true, script: { ask: [claimed, interactive.ask] } });
  const job = await finished(server, (await post(server, `${base}/ask`, { question: 'Widget?' })).json.job.id);
  assert.equal(job.state, 'done', job.error);
  assert.equal(job.result.footing, 'assumed');
  assert.equal(job.events.find((e) => e.entry).entry.tries, 2);
  assert.match(agent.calls.find((c) => c.stage === 'ask').prompt, /## mode\s+recall/);
});

test('a research or ask run says on its job and in its entry how it looked things up', async (t) => {
  const waiting = held(interactive.ask);
  const { server, base, p, f } = await world(t, { ready: true, over: { research: 'web' }, script: { ask: waiting.script } });
  const { id } = (await post(server, `${base}/ask`, { question: 'Widget?' })).json.job;
  await waiting.running;
  assert.equal((await call(server, 'GET', `/api/jobs/${id}`)).json.lookup, 'web');
  assert.equal((await call(server, 'GET', base)).json.jobs[0].lookup, 'web');
  const stream = listen(t, server, `?project=${p}&feature=${f}`);
  const replayed = await stream.until((events) => events.find((e) => e.event === 'job'), 'the running job');
  assert.equal(replayed.data.lookup, 'web');
  waiting.release();
  const job = await finished(server, id);
  assert.deepEqual([job.state, job.lookup, 'lookup_why' in job], ['done', 'web', false]);
  assert.equal(job.events.find((e) => e.entry).entry.lookup, 'web');
  assert.equal((await readRecord(server, base)).runs.at(-1).lookup, 'web');

  const planned = await finished(server, (await post(server, `${base}/run`, { stage: 'plan' })).json.job.id);
  assert.equal('lookup' in planned, false, 'a plan looks nothing up');
  assert.equal('lookup' in planned.result, false);
});

test('an ask that could not browse says why', async (t) => {
  const { server, base } = await world(t, { ready: true, over: { research: 'web', routing: { default: { provider: 'pi' } } } });
  const job = await finished(server, (await post(server, `${base}/ask`, { question: 'Widget?' })).json.job.id);
  assert.equal(job.state, 'done', job.error);
  const why = '"pi" has no web research mode here';
  assert.deepEqual([job.lookup, job.lookup_why], ['recall', why]);
  const entry = (await readRecord(server, base)).runs.at(-1);
  assert.deepEqual([entry.stage, entry.lookup, entry.lookup_why], ['ask', 'recall', why]);
});

test('a stopped review ends as stopped and runs no further check', async (t) => {
  const files = { 'slow.mjs': 'setTimeout(() => {}, 60000)', 'mark.mjs': "import fs from 'node:fs'; fs.writeFileSync('ran', '')" };
  const { server, base, dir } = await world(t, { ready: true, files, over: { checks: { build: 'node slow.mjs', test: 'node mark.mjs' } } });
  await builtOutside(server, base);
  const { id } = (await post(server, `${base}/review`)).json.job;
  for (let i = 0; i < 500 && !(await call(server, 'GET', `/api/jobs/${id}`)).json.events.some((e) => e.check?.state === 'running'); i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  await post(server, `/api/jobs/${id}/stop`);
  const job = await finished(server, id);
  assert.deepEqual([job.state, job.error], ['stopped', 'the review was stopped']);
  assert.equal(fs.existsSync(path.join(dir, 'ran')), false);
});

test('the lines of an edit, and the text between them, are never shown as progress', async (t) => {
  const script = {
    ground: (opts) => {
      const say = (text) => opts.onEvent({ type: 'text', text });
      // As one whole block, then in small pieces that cut the marker lines in two.
      say('Fixing two names.\n<<<<<<< SEARCH\n"name": "secret old one"\n=======\n"name": "secret new one"\n>>>>>>> REPLACE');
      for (const piece of ['<<<<', '<<< SEAR', 'CH\nsecret old two', '\n====', '===\nsecret new two\n>>>>>>> REP', 'LACE\nBoth names are fixed.']) say(piece);
      say('<<<<<<< SEARCH\nsecret old three');
      say('=======\nsecret new three');
      say('>>>>>>> REPLACE');
      say('Done with the names.');
      return reply(ground);
    },
  };
  const { server, base } = await world(t, { script });
  const { id } = (await post(server, `${base}/run`, { stage: 'ground' })).json.job;
  const job = await finished(server, id);
  assert.equal(job.state, 'done', job.error);
  assert.deepEqual(job.events.filter((e) => e.type === 'text').map((e) => e.text.trim()), ['Fixing two names.', 'Both names are fixed.', 'Done with the names.']);
  assert.doesNotMatch(JSON.stringify(job.events), /secret|SEARCH|REPLACE|<<<<|====|>>>>/);
});

test('a set-up proposal that changes the allowance without a new basis is sent back to the agent', async (t) => {
  const bare = { ...interactive.setup, changes: [{ file: 'playout.json', why: 'More room.', find: '"n": 10', replace: '"n": 12' }] };
  const whole = { ...bare, changes: [...bare.changes, { file: 'playout.json', why: 'Say why.', find: '"basis": "one piece of work"', replace: '"basis": "What we took last month."' }] };
  const { server, p } = await world(t, { script: { setup: [bare, whole] } });
  const started = await post(server, `/api/projects/${p}/setup`, { said: 'We take twelve days.' });
  const job = await finished(server, started.json.job.id);
  assert.equal(job.state, 'done', job.error);
  assert.deepEqual(job.result.changes, whole.changes);
  assert.match(job.events.find((e) => e.entry).entry.errors[0], /^changes: the allowance changed, so it needs a new basis/);
});
