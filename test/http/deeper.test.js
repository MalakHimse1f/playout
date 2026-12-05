import assert from 'node:assert/strict';
import { test } from 'node:test';

import { call, finished, world } from './helpers.test.js';

const post = (server, url, body = {}) => call(server, 'POST', url, { body });

/** A canned deeper estimate, as an agent that read the code would reply. */
const deeper = {
  minutes: { n: 40, lo: 30, hi: 55 },
  wall: { n: 18, lo: 14, hi: 25 },
  tokens: { n: 2_000_000, lo: 1_500_000, hi: 3_000_000 },
  basis: 'Two new views; the store already keeps habits.',
  evidence: [{ file: 'Sources/HabitStore.swift', why: 'Habits already persist, so check-ins add one field.' }],
  notes: [],
};
// A project with code: the folder has a source file, and the build's canned check runs.
const files = { 'Sources/HabitStore.swift': 'struct HabitStore {}\n', 'tools/test.mjs': '' };
const over = { checks: { test: 'node tools/test.mjs' }, review: { after_build: false } };

test('a deeper estimate reads the code for the chosen agent count, and the project keeps it beside the slice’s actuals', async (t) => {
  const { server, p, base, agent } = await world(t, { ready: true, over, files, script: { deeper } });

  assert.equal((await post(server, `${base}/deeper`, { agents: 0 })).status, 400, 'an agent count from 1 to 8');
  const started = await post(server, `${base}/deeper`, { agents: 3 });
  assert.equal(started.status, 200, started.text);
  const job = await finished(server, started.json.job.id);
  assert.equal(job.state, 'done', job.error);

  // The agent read the project's code folder, and was told the count and the first estimate.
  const asked = agent.calls.find((c) => c.stage === 'deeper');
  assert.equal(asked.tools, 'read');
  assert.match(asked.prompt, /^## agents\n3$/m);
  assert.match(asked.prompt, /^## slice\n1$/m);
  assert.match(asked.prompt, /^## first estimate\n/m);
  assert.match(asked.prompt, /HabitStore|your working directory/);

  let { record } = (await call(server, 'GET', base)).json;
  assert.equal(record.deeperEstimates.length, 1);
  assert.equal(record.deeperEstimates[0].agents, 3);
  assert.deepEqual(record.deeperEstimates[0].minutes, deeper.minutes);
  assert.deepEqual(record.deeperEstimates[0].wall, deeper.wall);
  assert.equal(record.deeperEstimates[0].evidence[0].file, 'Sources/HabitStore.swift');
  assert.ok(record.runs.some((r) => r.stage === 'deeper' && r.ok));

  // Before anything is built, the project's estimates hold the estimate and no actuals yet.
  let sizing = (await call(server, 'GET', `/api/projects/${p}/sizing`)).json;
  assert.equal(sizing.estimates.length, 1);
  assert.equal(sizing.estimates[0].agents, 3);
  assert.equal(sizing.estimates[0].actualMinutes, null);

  // Hand off, accept and build every order: the slice records its usage.
  for (const op of ['handOff', 'accept']) {
    const done = await post(server, `${base}/op`, { op, args: [] });
    assert.equal(done.status, 200, done.text);
  }
  // A handed-off slice's estimate is frozen: no deeper estimate runs for it.
  const frozen = await post(server, `${base}/deeper`, { agents: 2 });
  assert.equal(frozen.status, 409);
  assert.match(frozen.json.error, /handed off/);
  record = (await call(server, 'GET', base)).json.record;
  // Agents build their orders; a person marks theirs done.
  const [agents, people] = [false, true].map((person) => record.stage.plan.orders.filter((o) => (o.owner === 'person') === person).map((o) => o.id));
  const build = await finished(server, (await post(server, `${base}/build`, { orders: agents })).json.job.id);
  assert.equal(build.state, 'done', build.error);
  for (const id of people) assert.equal((await post(server, `${base}/op`, { op: 'setOrderState', args: [id, 'done'] })).status, 200);

  sizing = (await call(server, 'GET', `/api/projects/${p}/sizing`)).json;
  const [row] = sizing.estimates;
  assert.equal(row.agents, 3);
  assert.deepEqual(row.minutes, deeper.minutes);
  assert.deepEqual(row.wall, deeper.wall);
  assert.deepEqual(row.tokens, deeper.tokens);
  assert.ok(Number.isFinite(row.actualMinutes) && row.actualMinutes >= 0, 'actual time is there');
  assert.ok(row.actualTokens > 0, 'actual tokens are there');
  assert.ok(row.costUsd > 0, 'actual cost is there');
  assert.equal(row.complete, true);
});

test('a project without code has no deeper estimate to run', async (t) => {
  const { server, base, agent } = await world(t, { ready: true, script: { deeper } });
  const refused = await post(server, `${base}/deeper`, { agents: 2 });
  assert.equal(refused.status, 409);
  assert.match(refused.json.error, /no code/);
  assert.ok(!agent.calls.some((c) => c.stage === 'deeper'));
});

test('every file a deeper estimate rests on is in the code folders: a repair fixes or drops any other', async (t) => {
  const made = { ...deeper, evidence: [...deeper.evidence, { file: 'Sources/Nowhere.swift', why: 'Made up.' }, { file: '../../etc/hosts', why: 'Outside.' }] };
  const { server, base, agent } = await world(t, { ready: true, over, files, script: { deeper: [made, deeper] } });
  const job = await finished(server, (await post(server, `${base}/deeper`, { agents: 2 })).json.job.id);
  assert.equal(job.state, 'done', job.error);
  const calls = agent.calls.filter((c) => c.stage === 'deeper');
  assert.equal(calls.length, 2, 'one repair');
  assert.match(calls[1].prompt, /Sources\/Nowhere\.swift" is not a file in the code folders/);
  assert.match(calls[1].prompt, /etc\/hosts" is not a file in the code folders/);
  const { record } = (await call(server, 'GET', base)).json;
  assert.deepEqual(record.deeperEstimates[0].evidence.map((e) => e.file), ['Sources/HabitStore.swift']);
});
