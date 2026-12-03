// The owner's agent for help, the switcher's choice reaching the run, and comment threads on a kit component.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { checkAgent, withAgent } from '../../src/server/assist.js';
import { projectId } from '../../src/server/http.js';
import { addProject } from '../../src/server/store.js';
import { tempDir } from '../server/helpers.js';
import { VISITOR_ADDRESS, call, finished, join, serve } from './helpers.test.js';

const shipped = JSON.parse(fs.readFileSync(new URL('../../kits/components/swiftui.json', import.meta.url), 'utf8'));
const kit = {
  v: 1, id: 'atlas-r1', name: 'Atlas', platform: 'ios', min_os: 'iOS 17',
  minimum: { tap: 'tap', text: 'text' },
  facts: Object.fromEntries(['tap', 'text', 'control-width', 'button-height'].map((key) => [key, shipped.facts[key]])),
  catalog: [{ ...shipped.catalog.find((part) => part.node === 'button'), name: 'Action', built_with: 'Atlas.Action', kind: 'design-system', limits: 'Minimum target {tap}.' }],
};
const passing = async () => ({ style: [], moves: [], sizing: [], fixtures: 1 });
const harnesses = [
  { id: 'claude', name: 'Claude', available: true, models: ['claude-haiku-5-5', 'claude-opus-5-5'], efforts: ['low', 'high'],
    modelInfo: [{ slug: 'claude-haiku-5-5', efforts: [{ id: 'low' }, { id: 'high' }] }, { slug: 'claude-opus-5-5', efforts: [{ id: 'low' }, { id: 'high' }] }] },
  { id: 'codex', name: 'Codex', available: true, models: ['gpt-6-luna'], efforts: ['low'], modelInfo: [{ slug: 'gpt-6-luna', efforts: [{ id: 'low' }] }] },
  { id: 'pi', name: 'Pi', available: false, runs: false, models: [], efforts: [], modelInfo: [], note: 'not ported yet' },
];
const get = (s, url, options) => call(s, 'GET', url, options);
const post = (s, url, body, options) => call(s, 'POST', url, { ...options, body });

test('a choice of agent is checked against the harnesses that run here', () => {
  assert.equal(checkAgent(undefined, harnesses), null);
  assert.deepEqual(checkAgent({ provider: 'codex', model: 'gpt-6-luna', effort: 'low' }, harnesses), { provider: 'codex', model: 'gpt-6-luna', effort: 'low' });
  assert.deepEqual(checkAgent({ provider: 'claude', model: '', effort: '' }, harnesses), { provider: 'claude' });
  assert.throws(() => checkAgent({ provider: 'pi' }, harnesses), /cannot run here: not ported yet/);
  assert.throws(() => checkAgent({ provider: 'nope' }, harnesses), /no agent called "nope"/);
  assert.throws(() => checkAgent({ provider: 'codex', model: 'claude-opus-5-5' }, harnesses), /does not offer/);
  assert.throws(() => checkAgent({ provider: 'codex', model: 'gpt-6-luna', effort: 'max' }, harnesses), /effort is not offered/);
  assert.throws(() => checkAgent({ provider: 'claude', model: 'a b; rm' }, harnesses), /not one a harness takes/);
  assert.throws(() => checkAgent('claude', harnesses), /Pick an agent/);
});

test('an agent for one step replaces the whole route, so a Claude model never follows another harness', () => {
  const routing = { default: { provider: 'claude', model: 'opus', effort: 'high' }, setup: { model: 'haiku', timeout_ms: 9 } };
  assert.deepEqual(withAgent(routing, 'setup', { provider: 'codex' }).setup, { model: undefined, timeout_ms: 9, provider: 'codex', effort: undefined });
  assert.equal(withAgent(routing, 'setup', null), routing);
});

test('only the owner sets an agent for help, and the kit request runs on the agent picked in the dialog', async (t) => {
  const seen = [];
  const server = await serve(t, { share: true, deps: {
    detectProviders: async () => harnesses,
    kitOptions: { browserCheck: passing },
    runAgent: async (options) => {
      seen.push(options);
      return { ok: true, text: JSON.stringify({ kit: { ...kit, id: `atlas-r${seen.length + 1}` } }), usage: { total: 10 }, provider: options.provider, model: options.model, effort: options.effort };
    },
  } });
  assert.equal((await get(server, '/api/me')).json.agent, null);
  assert.equal((await post(server, '/api/me/agent', { agent: { provider: 'pi' } })).status, 409);
  const saved = await post(server, '/api/me/agent', { agent: { provider: 'codex', model: 'gpt-6-luna', effort: 'low' } });
  assert.equal(saved.status, 200, saved.text);
  assert.deepEqual((await get(server, '/api/me')).json.agent, { provider: 'codex', model: 'gpt-6-luna', effort: 'low' });
  const visitor = await join(server);
  assert.equal((await post(server, '/api/me/agent', { agent: { provider: 'claude' } }, { cookie: visitor, remote: VISITOR_ADDRESS })).status, 403);
  assert.equal((await get(server, '/api/me', { cookie: visitor, remote: VISITOR_ADDRESS })).json.agent, undefined);

  const dir = tempDir(t);
  addProject(dir, { name: 'Kit help', kit: null });
  fs.writeFileSync(`${dir}/Controls.stories.mdx`, 'Atlas.Action is the binding.');
  const kits = `/api/projects/${projectId(dir)}/kits`;
  // No choice in the dialog: the owner's agent for help.
  const first = await post(server, kits, { said: 'Use the local export', source: 'Controls.stories.mdx' });
  assert.equal((await finished(server, first.json.job.id)).state, 'done');
  assert.deepEqual([seen[0].provider, seen[0].model, seen[0].effort], ['codex', 'gpt-6-luna', 'low']);
  // The switcher's choice wins for this one request.
  const second = await post(server, kits, { said: 'Again', source: 'Controls.stories.mdx', agent: { provider: 'claude', model: 'claude-haiku-5-5', effort: 'low' } });
  assert.equal((await finished(server, second.json.job.id)).state, 'done');
  assert.deepEqual([seen[1].provider, seen[1].model, seen[1].effort], ['claude', 'claude-haiku-5-5', 'low']);
  assert.equal((await post(server, kits, { said: 'Bad', source: 'Controls.stories.mdx', agent: { provider: 'codex', effort: 'max' } })).status, 400);
  assert.equal((await post(server, '/api/me/agent', { agent: null })).json.agent, null);
});

test('a comment on a kit component gets an answer or a checked revision, and ends with accept or withdraw', async (t) => {
  const replies = [];
  const seen = [];
  const server = await serve(t, { share: true, deps: {
    detectProviders: async () => harnesses,
    kitOptions: { browserCheck: passing },
    runAgent: async (options) => {
      seen.push(options);
      return { ok: true, text: JSON.stringify(replies.shift()), usage: { total: 7 }, provider: options.provider, model: options.model, effort: options.effort };
    },
  } });
  const dir = tempDir(t);
  addProject(dir, { name: 'Kit threads', kit: null });
  const base = `/api/projects/${projectId(dir)}/kits`;
  assert.equal((await post(server, base, { kit })).status, 200);
  const threads = `${base}/atlas-r1/threads`;

  assert.equal((await post(server, threads, { part: 'toggle', text: 'Wider?' })).status, 400);
  assert.equal((await post(server, threads, { part: 'button', text: 'x'.repeat(900) })).status, 400);
  const visitor = await join(server);
  assert.equal((await post(server, threads, { part: 'button', text: 'Hi' }, { cookie: visitor, remote: VISITOR_ADDRESS })).status, 403);

  replies.push({ reply: 'It is 44 points high, the platform minimum.' });
  const opened = await post(server, threads, { part: 'button', text: 'How tall is the action button?', agent: { provider: 'codex', model: 'gpt-6-luna', effort: 'low' } });
  assert.equal(opened.status, 200, opened.text);
  assert.equal((await finished(server, opened.json.job.id)).state, 'done');
  assert.equal(seen[0].provider, 'codex');
  assert.equal(seen[0].tools, 'none');
  assert.match(seen[0].prompt, /Component in question: button/);
  let thread = (await get(server, threads)).json.threads[0];
  assert.deepEqual(thread.comments.map((c) => c.from), ['owner', 'agent']);
  assert.equal(thread.comments[1].agent.provider, 'codex');
  assert.equal((await post(server, `${threads}/${thread.id}`, { action: 'accept' })).status, 409);

  replies.push({ reply: 'Renamed it Primary action.', kit: { ...kit, id: 'atlas-r1', catalog: [{ ...kit.catalog[0], name: 'Primary action' }] } });
  const replied = await post(server, `${threads}/${thread.id}`, { action: 'reply', text: 'Call it Primary action.' });
  assert.equal((await finished(server, replied.json.job.id)).state, 'done');
  thread = (await get(server, threads)).json.threads[0];
  const proposal = thread.comments.at(-1).proposal;
  assert.equal(proposal.kit, 'atlas-r2');
  assert.equal(proposal.from, 'atlas-r1');
  assert.deepEqual(thread.kits, ['atlas-r1', 'atlas-r2']);
  assert.equal((await get(server, `${base}/atlas-r2`)).json.kit.catalog[0].name, 'Primary action');
  // The new revision shows the thread too, and accepting leaves approval to the review.
  assert.equal((await get(server, `${base}/atlas-r2/threads`)).json.threads.length, 1);
  const accepted = await post(server, `${threads}/${thread.id}`, { action: 'accept' });
  assert.equal(accepted.json.thread.status, 'accepted');
  assert.equal(accepted.json.thread.closed.kit, 'atlas-r2');
  assert.equal((await get(server, `${base}/atlas-r2`)).json.status === 'approved', false);
  assert.equal((await post(server, `${threads}/${thread.id}`, { action: 'reply', text: 'More' })).status, 409);

  replies.push('not an object');
  const again = await post(server, threads, { part: 'button', text: 'Make it red.' });
  assert.equal((await finished(server, again.json.job.id)).state, 'failed');
  const failed = (await get(server, threads)).json.threads.at(-1);
  assert.equal(failed.comments.at(-1).failed, true);
  const withdrawn = await post(server, `${threads}/${failed.id}`, { action: 'withdraw' });
  assert.equal(withdrawn.json.thread.status, 'withdrawn');
});
