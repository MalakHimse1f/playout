// PL-216: Agent activity, one list of every agent job in this Playout, across projects and features.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { activityFeed, activityList, activityRow, buildRow, byAudience, describeJob, insidePlayout, KINDS } from '../../src/server/activity.js';
import { reply } from '../server/helpers.js';
import { VISITOR_ADDRESS, call, finished, ground, join, listen, world } from './helpers.test.js';

const post = (server, url, body = {}, options = {}) => call(server, 'POST', url, { body, ...options });

/** A ground stage that says what it is doing, then waits until it is released or stopped. */
function held(says) {
  let release;
  let started;
  const running = new Promise((resolve) => (started = resolve));
  const gate = new Promise((resolve) => (release = resolve));
  const script = async (opts) => {
    opts.onEvent({ type: 'status', text: says });
    started();
    await Promise.race([gate, new Promise((resolve) => opts.signal.addEventListener('abort', resolve, { once: true }))]);
    return opts.signal.aborted ? reply('', { ok: false, error: 'aborted by the caller' }) : reply(ground);
  };
  return { script, release, running };
}

async function until(check, what) {
  const end = Date.now() + 30_000;
  for (;;) {
    const found = await check();
    if (found) return found;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

test('a running job is listed on every page with its label, project, feature, step, start and the page it lands on', async (t) => {
  const stage = held('Reading the brief and PROJECT.md');
  const { server, base, p, f } = await world(t, { script: { ground: stage.script } });
  // A page of another project, and the home page: neither hears this feature's job events, both hear its activity.
  const elsewhere = listen(t, server, '?project=another&feature=other');
  const home = listen(t, server);
  await Promise.all([elsewhere.opened, home.opened]);

  const { id } = (await post(server, `${base}/run`, { stage: 'ground' })).json.job;
  await stage.running;
  const row = await until(async () => (await call(server, 'GET', '/api/activity')).json.jobs.find((j) => j.id === id && j.step), 'the step');
  assert.deepEqual(
    { label: row.label, project: row.project, feature: row.feature, kind: row.kind, state: row.state, step: row.step, open: row.open, stoppable: row.stoppable },
    { label: 'Reading the brief', project: p, feature: f, kind: 'run', state: 'running', step: 'Reading the brief and PROJECT.md', open: `/p/${p}/f/${f}/brief`, stoppable: true },
  );
  assert.ok(Date.parse(row.started));
  assert.ok(typeof row.agent === 'string' && row.agent.length > 0, 'the agent it runs on, the one it started (PL-229, PL-239)');
  assert.equal(row.projectName, (await call(server, 'GET', '/api/projects')).json.find((x) => x.id === p).name, 'the project by its name');

  for (const stream of [elsewhere, home]) {
    const told = await stream.until((events) => events.find((e) => e.event === 'activity' && e.data.job?.id === id), 'an activity event');
    assert.equal(told.data.job.label, 'Reading the brief');
    assert.equal(stream.events.some((e) => e.event === 'job'), stream === home, 'job events stay with their feature');
  }
  // A page that opens now is told of the job at once.
  const late = listen(t, server, '?project=another');
  const first = await late.until((events) => events.find((e) => e.event === 'activity'), 'the list');
  assert.deepEqual(first.data.jobs.map((j) => j.id), [id]);

  // Stopped from the list: the row says so and stays a while among the recent ones.
  assert.equal((await post(server, `/api/jobs/${id}/stop`)).status, 200);
  assert.equal((await finished(server, id)).state, 'stopped');
  const stopped = (await call(server, 'GET', '/api/activity')).json.jobs.find((j) => j.id === id);
  assert.equal(stopped.state, 'stopped');
  assert.ok(Date.parse(stopped.ended));
  assert.equal(stopped.stoppable, undefined);
  await home.until((events) => events.find((e) => e.event === 'activity' && e.data.job?.id === id && e.data.job.state === 'stopped'), 'the stopped row');
  stage.release();
});

test('a visitor sees the jobs without Stop and without the machine\'s folders', async (t) => {
  let dir;
  const stage = {
    script: async (opts) => {
      opts.onEvent({ type: 'status', text: `Reading ${path.join(dir, 'PROJECT.md')}` });
      await new Promise((resolve) => opts.signal.addEventListener('abort', resolve, { once: true }));
      return reply('', { ok: false, error: 'aborted by the caller' });
    },
  };
  const made = await world(t, { share: true, script: { ground: stage.script } });
  dir = made.dir;
  const { server, base } = made;
  const { id } = (await post(server, `${base}/run`, { stage: 'ground' })).json.job;
  const cookie = await join(server);
  const visitor = { remote: VISITOR_ADDRESS, cookie };
  const row = await until(async () => (await call(server, 'GET', '/api/activity', visitor)).json.jobs.find((j) => j.id === id && j.step?.includes('PROJECT.md')), 'the step');
  assert.equal(row.stoppable, undefined, 'no Stop for a visitor');
  assert.ok(!row.step.includes(dir), row.step);
  assert.match(row.step, /PROJECT\.md/);
  const stream = listen(t, server, '', visitor);
  const first = await stream.until((events) => events.find((e) => e.event === 'activity'), 'the list');
  const told = first.data.jobs.find((j) => j.id === id);
  assert.equal(told.stoppable, undefined);
  assert.ok(!JSON.stringify(first.data).includes(dir));
  assert.equal((await post(server, `/api/jobs/${id}/stop`, {}, visitor)).status, 403);
  assert.equal((await call(server, 'GET', '/api/activity')).json.jobs.find((j) => j.id === id).stoppable, true, 'the owner may stop it');
  await post(server, `/api/jobs/${id}/stop`);
  await finished(server, id);
});

test('every kind of job the server starts says what it is and where its result shows up, inside Playout', () => {
  const src = path.join(import.meta.dirname, '../../src/server');
  const kinds = new Set();
  for (const name of fs.readdirSync(src).filter((n) => n.endsWith('.js'))) {
    const text = fs.readFileSync(path.join(src, name), 'utf8');
    for (const m of text.matchAll(/featureJob\([^\n]*?,\s*'([\w-]+)',\s*(?:'[\w-]+'|stage)/g)) kinds.add(m[1]);
    for (const m of text.matchAll(/startJob\(\{[\s\S]*?kind:\s*(?:'([\w-]+)'|`)/g)) if (m[1]) kinds.add(m[1]);
  }
  for (const kind of ['devices', 'surfaces', 'presets']) kinds.add(`${kind.slice(0, -1)}-kit`); // component-kits.js names these
  assert.ok(kinds.size >= 20, [...kinds].join(' '));
  for (const kind of kinds) {
    assert.ok(Object.hasOwn(KINDS, kind), `${kind} is in KINDS`);
    const about = describeJob({ kind, project: 'pennywise', feature: 'what-if first', stage: 'research', request: { n: 2, concept: 2, name: 'Ledger' } });
    assert.ok(about.label && !/undefined/.test(about.label), `${kind}: ${about.label}`);
    assert.ok(insidePlayout(about.open) && about.open.startsWith('/p/pennywise/'), `${kind}: ${about.open}`);
  }
  assert.equal(describeJob({ kind: 'concept-app', project: 'a', feature: 'b', request: { concept: 2, name: 'Ledger' } }).label, 'Building concept 2: Ledger');
  assert.equal(describeJob({ kind: 'autopilot', project: 'a', feature: 'b' }).open, '/p/a/f/b/concepts');
  assert.equal(describeJob({ kind: 'run', stage: 'facts', project: 'a b', feature: 'c' }).open, '/p/a%20b/f/c/decide');
  for (const stage of ['ground', 'research', 'facts', 'decisions', 'layout', 'plan', 'estimate', 'speckit', 'export']) {
    assert.notEqual(describeJob({ kind: 'run', stage, project: 'a', feature: 'b' }).label, 'Working on the feature', `a run on ${stage} says so`);
  }
  assert.throws(() => describeJob({ kind: 'mystery', project: 'a' }), /KINDS/);
  for (const out of ['//evil.example/x', 'https://evil.example', '/\\evil', '/p/../../etc', 'javascript:alert(1)', 'p/a', '', null]) {
    assert.equal(insidePlayout(out), false, String(out));
  }
  assert.equal(describeJob({ kind: 'autopilot', project: '..', feature: '..' }).open, '/', 'a page that would leave its folder is the home page');
});

test('the activity feed tells a start, a stop and an end at once, and a running job at most once a second', async () => {
  const sent = [];
  const feed = activityFeed((job) => sent.push(`${job.id}:${job.state}${job.stopping ? ':stopping' : ''}`), 40);
  const job = { id: 'a', state: 'running' };
  feed.changed(job);
  feed.changed(job);
  feed.changed(job);
  assert.deepEqual(sent, ['a:running']);
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.deepEqual(sent, ['a:running', 'a:running'], 'the steps in between come once, after the wait');
  job.stopping = true;
  feed.changed(job);
  assert.deepEqual(sent.at(-1), 'a:running:stopping');
  feed.changed(job);
  job.state = 'stopped';
  feed.changed(job);
  assert.deepEqual(sent.slice(2), ['a:running:stopping', 'a:stopped:stopping'], 'an end is told at once, and a waiting one is dropped');
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(sent.length, 4);
  feed.close();
});

test('the first step says the agent at work, not Starting; a newer stage says its own agent', () => {
  const job = (events) => ({ id: 'j', kind: 'run', stage: 'research', state: 'running', started: new Date().toISOString(), project: 'a', feature: 'b', events });
  assert.equal(activityRow(job([{ type: 'stage-start', stage: 'research', text: 'claude opus high' }]), true).step, 'Working with claude opus high');
  assert.equal(activityRow(job([{ type: 'status', text: 'Reading the brief' }, { type: 'stage-end', stage: 'ground' }, { type: 'stage-start', stage: 'research', text: 'codex gpt-5 medium' }]), true).step, 'Working with codex gpt-5 medium');
  assert.equal(activityRow(job([{ type: 'stage-start', stage: 'research', text: 'claude' }, { type: 'status', text: 'claude opus high' }, { type: 'status', text: 'Reading reviews' }]), true).step, 'Reading reviews');
  assert.equal(activityRow(job([]), true).step, null, 'nothing has happened yet, and no agent is known');
  // PL-229: a job that prints no stage line names its agent, never Starting: the one it started, as it keeps it (PL-239).
  const runsOn = { provider: 'claude', model: 'opus', effort: 'high' };
  assert.equal(activityRow({ ...job([]), runsOn }, true).step, 'Working with claude opus high');
  assert.equal(activityRow({ ...job([]), runsOn }, true).agent, 'claude opus high');
  assert.equal(activityRow({ ...job([]), agent: 'claude sonnet medium' }, true).agent, undefined, 'no agent guessed when the job was asked for');
});

test('a build of a backlog item from the phone is a row too: its item, the project page, Stop for the owner only, and no machine path', () => {
  const view = {
    id: '20261205120000-1', project: 'pennywise', repo: 'app', item: 'SS-001', title: 'Tiny change', state: 'running',
    branch: 'playout/ss-001-20261205120000', started: '2026-12-05T12:00:00.000Z', status: 'In progress',
    agents: [{ name: 'builder', provider: 'claude', state: 'running', lastActivity: 'Committed SS-001.txt', at: '2026-12-05T12:01:00.000Z' }],
  };
  assert.deepEqual(buildRow(view, true, 'Pennywise'), {
    id: 'backlog-build-20261205120000-1', label: 'Building SS-001: Tiny change', project: 'pennywise', projectName: 'Pennywise', feature: null,
    kind: 'backlog-build', state: 'running', step: 'Committed SS-001.txt', agent: 'claude', started: view.started, stoppable: true, open: '/p/pennywise',
  });
  assert.equal(buildRow(view, false).stoppable, undefined, 'a visitor stops it from the phone, with the key');
  assert.equal(buildRow({ ...view, stopping: true }, true).stoppable, undefined);
  const failed = buildRow({ ...view, state: 'failed', ended: '2026-12-05T12:05:00.000Z', note: 'The agent did not finish: not signed in.' }, false);
  assert.equal(failed.step, null);
  assert.equal(failed.error, 'The agent did not finish: not signed in.');
  assert.equal(failed.stoppable, undefined);
  assert.equal(buildRow({ ...view, stopping: true }, true).step, 'Stopping');
  const list = activityList([], true, Date.parse('2026-12-05T12:30:00Z'), [failed, buildRow({ ...view, state: 'done', ended: '2026-12-05T09:00:00.000Z' }, true)]);
  assert.deepEqual(list.map((r) => r.state), ['failed'], 'an hour after it ended a build is gone');
});

test('PL-229: each activity row is built once for the owner and once for visitors, however many pages are open', () => {
  let made = 0;
  const rowFor = byAudience((owner) => { made += 1; return { owner }; });
  const streams = [true, false, true, true, false, undefined].map((forOwner) => ({ res: { forOwner } }));
  const sent = streams.map((stream) => rowFor(stream.res.forOwner));
  assert.equal(made, 2);
  assert.equal(sent[0], sent[2], 'the same row for every owner page');
  assert.deepEqual(sent.map((r) => r.owner), [true, false, true, true, false, false]);
  const http = fs.readFileSync(path.join(import.meta.dirname, '../../src/server/http.js'), 'utf8');
  assert.equal(http.match(/byAudience\(/g)?.length, 2, 'both feeds build their rows once per audience');
  assert.doesNotMatch(http, /sendEach\('activity', \(stream\) => \(\{ job: (?:activityRow|buildRow)/);
});

// ---------- PL-236: an ended run is named by what it ran, not by the export stage every run ends in ----------

const runJob = (state, stage, ran, more = {}) => ({
  id: 'r', kind: 'run', state, stage, project: 'a', feature: 'b', started: '2026-12-05T11:00:00.000Z',
  ...(state === 'running' ? {} : { ended: '2026-12-05T11:05:00.000Z' }),
  events: ran.map((s) => ({ type: 'usage', stage: s, entry: { stage: s, ok: true } })), ...more,
});

test('PL-236: a finished run says the stages it ran, as the feature page names them; a running one says its stage', () => {
  const done = activityRow(runJob('done', 'export', ['ground', 'research']), true);
  assert.equal(done.label, 'Ground to Research');
  assert.equal(done.state, 'done', 'and the row says it is done beside its name');
  assert.equal(activityRow(runJob('done', 'export', ['facts']), true).label, 'Facts');
  assert.equal(activityRow(runJob('done', 'export', ['ground', 'research', 'ground']), true).label, 'Ground to Research', 'ground run again is the same stage');
  assert.equal(activityRow(runJob('running', 'research', ['ground']), true).label, 'Researching');
  // A run stopped or failed in a stage worked on it: the stage it ended in closes its range.
  assert.equal(activityRow(runJob('failed', 'layout', ['ground', 'research'], { error: 'no reply' }), true).label, 'Ground to Layout');
  assert.equal(activityRow(runJob('stopped', 'research', []), true).label, 'Research');
});

test('PL-236: a run that ended waiting for people is named by what it ran, else by the stage it waits before, never Writing the outputs', () => {
  const facts = { stage: 'decisions', reason: 'facts', why: 'the facts need a confirmed answer' };
  const waits = { result: { ran: [], stopped: null, waiting: facts } };
  // A single Decisions run that waited before it ran anything stays on its stage; a range goes on to the export stage.
  const single = activityRow(runJob('done', 'decisions', [], waits), true);
  assert.equal(single.label, 'Decisions');
  assert.deepEqual(single.waiting, facts);
  assert.equal(activityRow(runJob('done', 'export', [], waits), true).label, 'Decisions');
  const range = activityRow(runJob('done', 'export', ['ground', 'research', 'facts'], waits), true);
  assert.equal(range.label, 'Ground to Facts');
  for (const row of [single, range]) assert.doesNotMatch(row.label, /Writing the outputs|Drafting/);
});
