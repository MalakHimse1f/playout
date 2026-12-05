import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import * as R from '../../src/core/record.js';
import { renderSpec } from '../../src/core/render.js';
import { call, finished, ground, world } from './helpers.test.js';

const post = (server, url, body = {}) => call(server, 'POST', url, { body });

// A canned reply of the visual stage, as an agent drawing on two named approaches would give it.
const visual = JSON.parse(readFileSync(new URL('../core/fixtures/visual-directions.json', import.meta.url)));

const early = { ...ground, visual: 'early' };
const over = { review: { after_build: false } };

test('an early app gets a visual direction step; accepted tokens reach the spec and the build agent, Layout stays plain', async (t) => {
  const { server, p, base, agent } = await world(t, { ready: true, over, script: { ground: early, visual } });
  let { record, revision } = (await call(server, 'GET', base)).json;
  const settings = (await call(server, 'GET', `/api/projects/${p}`)).json.settings;
  const steps = R.effectiveSteps(record, settings);
  assert.equal(steps.indexOf('visual'), steps.indexOf('layout') - 1, 'the step sits before Layout');

  const started = await post(server, `${base}/visual`);
  assert.equal(started.status, 200, started.text);
  const job = await finished(server, started.json.job.id);
  assert.equal(job.state, 'done', job.error);

  const asked = agent.calls.find((c) => c.stage === 'visual');
  assert.equal(asked.tools ?? 'none', 'none', 'it fetches nothing');
  // The facts narrowed this feature to iPhone, so the tokens name a font for it alone.
  assert.match(asked.prompt, /^## targets\n\[\{"id":"iphone","name":"iPhone 17"\}\]$/m);
  ({ record, revision } = (await call(server, 'GET', base)).json);
  assert.deepEqual(record.visual.options.map((o) => o.id), ['paper', 'night']);
  assert.equal(R.approvedVisual(record), null);
  assert.doesNotMatch(renderSpec(record, settings), /Visual direction/, 'nothing reaches the spec before a direction is accepted');

  for (const [option, verdict] of [['night', 'rejected'], ['paper', 'accepted']]) {
    const done = await post(server, `${base}/op`, { op: 'reviewVisual', args: [option, verdict], base: revision });
    assert.equal(done.status, 200, done.text);
    revision = done.json.revision;
  }
  record = (await call(server, 'GET', base)).json.record;
  assert.equal(R.approvedVisual(record).id, 'paper');
  assert.equal(record.visual.verdicts.night.verdict, 'rejected');

  const spec = renderSpec(record, settings);
  assert.match(spec, /## Visual direction/);
  assert.match(spec, /Accepted direction: Calm paper/);
  assert.match(spec, /Type title: 28 pt, weight 700, line 34\. iPhone 17: New York\./);
  assert.match(spec, /Spacing: s 8, m 16/);
  assert.match(spec, /Radius: card 14/);
  assert.match(spec, /Color: background #faf7f2, surface #ffffff, text #1c1b19, accent #2f6b4f/);
  assert.match(spec, /Shadow card: x 0, y 4, blur 12, #000000 at 0.12 opacity/);
  assert.doesNotMatch(spec, /Bold night/, 'a rejected direction stays out');

  // Layout's wireframes are drawn without the direction: drawn again after the accept, the layout agent is not told it.
  const before = agent.calls.filter((c) => c.stage === 'layout').length;
  const relaid = await finished(server, (await post(server, `${base}/run`, { stage: 'layout' })).json.job.id);
  assert.equal(relaid.state, 'done', relaid.error);
  const layoutCalls = agent.calls.filter((c) => c.stage === 'layout');
  assert.ok(layoutCalls.length > before, 'Layout ran after the direction was accepted');
  assert.doesNotMatch(layoutCalls.at(-1).prompt, /Calm paper|New York|#2f6b4f|#faf7f2|visual direction/i);
  assert.equal(R.approvedVisual((await call(server, 'GET', base)).json.record).id, 'paper', 'drawing Layout again keeps the accepted direction');

  // Hand off and build: the build agent gets the accepted tokens.
  for (const op of ['handOff', 'accept']) assert.equal((await post(server, `${base}/op`, { op, args: [] })).status, 200);
  record = (await call(server, 'GET', base)).json.record;
  const orders = record.stage.plan.orders.filter((o) => o.owner === 'agent').map((o) => o.id);
  const build = await finished(server, (await post(server, `${base}/build`, { orders })).json.job.id);
  assert.equal(build.state, 'done', build.error);
  const built = agent.calls.find((c) => c.stage === 'build');
  assert.match(built.prompt, /^## visual direction \(accepted tokens/m);
  assert.match(built.prompt, /Type body: 17 pt, weight 400, line 22/);
  assert.equal((await post(server, `${base}/visual`)).status, 409, 'a handed-off direction is frozen');
});

test('an app with an established visual language has no visual direction step', async (t) => {
  const { server, p, base } = await world(t, { ready: true, over, script: { ground: { ...ground, visual: 'established' }, visual } });
  const { record } = (await call(server, 'GET', base)).json;
  const settings = (await call(server, 'GET', `/api/projects/${p}`)).json.settings;
  assert.equal(R.effectiveSteps(record, settings).includes('visual'), false);
  const refused = await post(server, `${base}/visual`);
  assert.equal(refused.status, 409);
  assert.match(refused.json.error, /already has a visual direction/);
});

test('the project page lists each feature with its own steps, Visual among them for an early app (PL-090)', async (t) => {
  const { server, p, f } = await world(t, { ready: true, script: { ground: early } });
  const row = (await call(server, 'GET', `/api/projects/${p}`)).json.features.find((x) => x.id === f);
  assert.ok(row.steps.includes('visual'), `steps were ${row.steps}`);
  assert.equal(row.steps.indexOf('visual'), row.steps.indexOf('layout') - 1);
});
