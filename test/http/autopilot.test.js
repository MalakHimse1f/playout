// PL-181: "Let the agent run it" is a concept setting, Start autopilot runs one job, and the feature reply carries the run.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { reply } from '../server/helpers.js';
import { call, finished, world } from './helpers.test.js';

const post = (server, url, body = {}) => call(server, 'POST', url, { body });
const tokens = JSON.parse(readFileSync(new URL('../core/fixtures/visual-directions.json', import.meta.url))).options[0].tokens;

const script = {
  scout: { markdown: '## Competitors\n\nYNAB.', sources: [], questions: ['Who is the target user?'] },
  concepts: {
    assumptions: [{ question: 'Who is the target user?', answer: 'People paid twice a month.', why: 'From the brief.' }],
    concepts: [{ name: 'Runway', pitch: 'How long the money lasts.', wedge: 'Paycheck runway', direction: { name: 'Calm', tokens }, screens: [{ id: 'home', title: 'Home' }] }],
  },
  draw: reply({ screens: [{ id: 'home', html: '<h1 data-el="title">Runway</h1>' }], spec: '## Home\n\n### title\nThe name.' }),
};

test('a concept chooses "Let the agent run it", starts autopilot and gets its concepts back', async (t) => {
  const { server, p } = await world(t, { over: { repo: null, kit: null }, script });
  const made = await post(server, `/api/projects/${p}/features`, {
    brief: 'A personal finance app', size: 'concept', concept: { depth: 'shallow', market: false, primary: 'iphone/portrait' },
  });
  assert.equal(made.status, 200, made.text);
  const base = `/api/projects/${p}/features/${made.json.record.id}`;
  let { record, revision } = (await call(server, 'GET', base)).json;
  assert.equal(record.brief.concept.autopilot, undefined, 'guide each step by default');

  const op = await post(server, `${base}/op`, { op: 'changeConcept', args: ['shallow', false, 'iphone/portrait', false, true], base: revision });
  assert.equal(op.status, 200, op.text);
  ({ record } = (await call(server, 'GET', base)).json);
  assert.equal(record.brief.concept.autopilot, true);

  const started = await post(server, `${base}/autopilot`);
  assert.equal(started.status, 200, started.text);
  assert.deepEqual([started.json.job.kind, started.json.job.stage], ['autopilot', 'autopilot']);
  const job = await finished(server, started.json.job.id);
  assert.equal(job.state, 'done', job.error);
  assert.ok(job.events.some((e) => e.autopilot?.now?.[0]?.label === 'Drawing concept 1: Runway, Home first'), 'the live list goes out with the job');

  const { autopilot } = (await call(server, 'GET', base)).json;
  assert.equal(autopilot.state, 'done');
  assert.deepEqual(autopilot.assumptions.map((a) => a.question), ['Who is the target user?']);
  assert.deepEqual(autopilot.concepts.map((c) => [c.n, c.name, c.spec]), [[1, 'Runway', 'concepts/1/spec.md']]);
  const f = made.json.record.id;
  const spec = await call(server, 'GET', `/files/${p}/${f}/autopilot/concepts/1/spec.md`);
  assert.equal(spec.status, 200);
  assert.match(spec.text, /^### title$/m);
});

test('autopilot is for concepts only', async (t) => {
  const { server, base } = await world(t);
  const refused = await post(server, `${base}/autopilot`);
  assert.equal(refused.status, 409);
  assert.match(refused.json.error, /concept/);
});
