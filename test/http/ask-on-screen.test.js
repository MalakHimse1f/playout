// Ask is about the thing on screen, and runs on the agent the owner picks for that one question.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { VISITOR_ADDRESS, call, finished, interactive, join, world } from './helpers.test.js';

const remote = VISITOR_ADDRESS;
const post = (s, url, body, options) => call(s, 'POST', url, { ...options, body });
const harnesses = [
  { id: 'claude', name: 'Claude', available: true, models: ['claude-opus-5-5'], efforts: ['low', 'high'], modelInfo: [{ slug: 'claude-opus-5-5', efforts: [{ id: 'low' }, { id: 'high' }] }] },
  { id: 'codex', name: 'Codex', available: true, models: ['gpt-6-luna'], efforts: ['low'], modelInfo: [{ slug: 'gpt-6-luna', efforts: [{ id: 'low' }] }] },
];

test('a question asked from something on screen carries it to the agent, on the agent picked for it', async (t) => {
  const seen = [];
  const ask = (opts) => { seen.push(opts); return interactive.ask; };
  const { server, base } = await world(t, { ready: true, share: true, script: { ask }, deps: { detectProviders: async () => harnesses } });
  const about = { kind: 'option', ref: 'frequency/weekdays', label: 'How often a good habit is due: Weekdays', detail: 'Then pick weekdays.' };

  const job = await finished(server, (await post(server, `${base}/ask`, { question: 'What could go wrong here?', about, agent: { provider: 'codex', model: 'gpt-6-luna', effort: 'low' } })).json.job.id);
  assert.equal(job.state, 'done', JSON.stringify(job.error));
  const last = seen.at(-1);
  assert.match(last.prompt, /on screen/);
  assert.match(last.prompt, /frequency\/weekdays/);
  assert.deepEqual([last.provider, last.model, last.effort], ['codex', 'gpt-6-luna', 'low']);

  // without a pick, the project's routing for Ask
  await finished(server, (await post(server, `${base}/ask`, { question: 'And the whole feature?' })).json.job.id);
  assert.doesNotMatch(seen.at(-1).prompt, /on screen/);
  assert.notEqual(seen.at(-1).provider, 'codex');

  assert.equal((await post(server, `${base}/ask`, { question: 'Hm?', about: { kind: 'nope', label: 'x' } })).status, 400);
  assert.equal((await post(server, `${base}/ask`, { question: 'Hm?', about: { kind: 'fact', ref: 'audience', label: '' } })).status, 400);
  assert.equal((await post(server, `${base}/ask`, { question: 'Hm?', agent: { provider: 'pi' } })).status, 400);

  const product = await join(server, { name: 'Pat', seat: 'product' });
  assert.equal((await post(server, `${base}/ask`, { question: 'Mine?', agent: { provider: 'codex' } }, { remote, cookie: product })).status, 403, 'a visitor asks on the owner’s choice');
  const visitor = await finished(server, (await post(server, `${base}/ask`, { question: 'Mine?', about }, { remote, cookie: product })).json.job.id);
  assert.equal(visitor.state, 'done');
});
