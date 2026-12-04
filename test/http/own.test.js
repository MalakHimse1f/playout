// The answer in own words over HTTP: written, refused when stale, estimated by an agent on its own, noted, removed.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { call, finished, join, world } from './helpers.test.js';
import { outputs } from '../server/helpers.js';
import { OWN, writeOwn } from '../../src/core/record.js';
import { actor, update } from '../../src/server/stage.js';

const WORDS = 'A ring fills toward the weekly goal.';

/** Waits for the estimate the server started by itself, and returns its run. */
async function estimated(server, base) {
  for (let i = 0; i < 500; i++) {
    const { json } = await call(server, 'GET', base);
    const run = json.record.runs?.findLast((r) => r.stage === 'estimate');
    if (run && !json.jobs.length) return run;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('no estimate ran by itself');
}

test('an answer in own words is saved as the choice, estimated by an agent, and read back', async (t) => {
  const { server, base, agent } = await world(t, { ready: true });
  const op = (name, ...args) => call(server, 'POST', `${base}/op`, { body: { op: name, args } });

  const written = await op('writeOwn', 'frequency', WORDS, '');
  assert.equal(written.status, 200, written.text);
  assert.equal(written.json.record.choices.frequency.option, OWN);
  assert.equal(written.json.record.own.frequency.text, WORDS);
  const run = await estimated(server, base);
  assert.ok(run.ok, JSON.stringify(run.errors));
  const prompt = agent.calls.find((c) => c.stage === 'estimate').prompt;
  assert.ok(prompt.includes(WORDS), 'the agent is given the words');
  assert.ok(prompt.includes('A picker offers daily or times per week.'), 'and the proposed options to compare with');

  const { json } = await call(server, 'GET', base);
  assert.deepEqual(json.record.own.frequency.estimate.cost, outputs.estimate.cost);
  assert.equal(json.record.own.frequency.estimate.for, WORDS);
  assert.ok(json.record.runs.some((r) => r.stage === 'estimate' && r.ok));
  assert.equal(json.log.at(-1).op, 'run');
  assert.ok(json.log.some((l) => l.op === 'write-own' && l.args.text === WORDS));
  assert.ok(json.log.some((l) => l.op === 'estimate-own' && l.by === 'agent'));

  // Nothing left to estimate: the route says so instead of paying an agent.
  assert.equal((await call(server, 'POST', `${base}/estimate`, { body: {} })).status, 409);
});

test('words someone else saved meanwhile are not overwritten, and bad words are refused', async (t) => {
  const { server, base } = await world(t, { ready: true });
  const op = (name, ...args) => call(server, 'POST', `${base}/op`, { body: { op: name, args } });
  assert.equal((await op('writeOwn', 'frequency', 'First words.', '')).status, 200);
  await estimated(server, base);
  const stale = await op('writeOwn', 'frequency', 'Words from an old field.', '');
  assert.equal(stale.status, 409);
  assert.match(stale.json.error, /while you were writing\. Your words are kept/);
  assert.equal((await call(server, 'GET', base)).json.record.own.frequency.text, 'First words.');

  for (const words of ['', '   ', '<> **', 'x'.repeat(2001)]) assert.equal((await op('writeOwn', 'frequency', words, 'First words.')).status, 409, JSON.stringify(words.slice(0, 9)));
  assert.equal((await op('writeOwn', 'frequency', 42)).status, 400);

  // A choice made meanwhile, in another window, is not replaced by words or a note written before it.
  assert.equal((await op('choose', 'history', 'month')).status, 200);
  assert.match((await op('writeOwn', 'history', 'A calendar strip.', '', 'list')).json.error, /was chosen in another window while you were writing/);
  assert.match((await op('noteChoice', 'history', 'Weeks matter.', 'list')).json.error, /while you were writing your note/);
  assert.equal((await call(server, 'GET', base)).json.record.choices.history.option, 'month');
  assert.equal((await op('writeOwn', 'nope', 'Words.')).status, 409);
});

test('a note travels with a choice, and the answer can be removed again', async (t) => {
  const { server, base } = await world(t, { ready: true });
  const op = (name, ...args) => call(server, 'POST', `${base}/op`, { body: { op: name, args } });
  const chose = await op('choose', 'history', 'month', 'They look back by month.');
  assert.equal(chose.status, 200, chose.text);
  assert.equal(chose.json.record.choices.history.note, 'They look back by month.');
  assert.equal((await op('noteChoice', 'history', '')).json.record.choices.history.note, undefined);
  assert.equal((await op('choose', 'history', 'month', 7)).status, 400);
  // A note written while "month" was chosen, sent after another window chose "list": refused, "list" stands.
  assert.equal((await op('choose', 'history', 'list')).status, 200);
  const late = await op('choose', 'history', 'month', 'Months.', 'month');
  assert.equal(late.status, 409);
  assert.match(late.json.error, /was chosen in another window while you were writing your note\. Your note is kept/);
  assert.equal((await call(server, 'GET', base)).json.record.choices.history.option, 'list');
  // A note begun from no note, sent after someone noted "list": refused, theirs stands; begun from theirs, it is saved.
  assert.equal((await op('noteChoice', 'history', 'Theirs.', 'list', '')).status, 200);
  const over = await op('noteChoice', 'history', 'Mine.', 'list', '');
  assert.equal(over.status, 409);
  assert.match(over.json.error, /A note was added to this choice while you were writing yours/);
  assert.equal((await op('choose', 'history', 'list', 'Mine.', 'list', '')).status, 409, 'choosing with it is refused the same way');
  assert.equal((await op('noteChoice', 'history', 'Mine.', 'list', 'Theirs.')).json.record.choices.history.note, 'Mine.');
  assert.equal((await op('choose', 'history', 'list', 'Mine.')).status, 409, 'the same note again only repeats the log');

  await op('writeOwn', 'frequency', WORDS, '');
  await estimated(server, base);
  // Removing words someone changed since they were read is refused.
  assert.match((await op('clearOwn', 'frequency', 'Older words.')).json.error, /changed in another window since you looked\. Nothing was removed/);
  const removed = await op('clearOwn', 'frequency', WORDS);
  assert.equal(removed.status, 200, removed.text);
  assert.equal(removed.json.record.own.frequency, undefined);
  assert.equal(removed.json.record.choices.frequency, undefined, 'the decision is open again');
  // Words begun from the answer just removed are not saved unseen.
  assert.match((await op('writeOwn', 'frequency', 'Edited.', WORDS)).json.error, /removed while you were writing/);
  assert.match((await op('choose', 'frequency', OWN, 'A note.')).json.error, /has no option|no answer|There is no option/i);
});

test('one stage run on its own prices answers in own words first, as a run of several does', async (t) => {
  const { server, base, agent, open } = await world(t, { ready: true });
  // Written straight into the record, so no estimate has started by itself.
  update(open(), (record) => writeOwn(record, 'frequency', WORDS, '', actor('Lane', 'product')));
  const calls = agent.calls.length;
  const run = await call(server, 'POST', `${base}/run`, { body: { stage: 'layout' } });
  assert.equal(run.status, 200, run.text);
  assert.equal((await finished(server, run.json.job.id)).state, 'done');
  assert.deepEqual(agent.calls.slice(calls).map((c) => c.stage), ['estimate', 'layout']);
  assert.equal((await call(server, 'GET', base)).json.record.own.frequency.estimate.for, WORDS);
});

test('engineering cannot answer directly; a visitor in the product seat can', async (t) => {
  const { server, base } = await world(t, { ready: true, share: true });
  const vera = await join(server, { name: 'Vera', seat: 'engineering' });
  const refused = await call(server, 'POST', `${base}/op`, { remote: '192.168.1.44', cookie: vera, body: { op: 'writeOwn', args: ['frequency', WORDS, ''] } });
  assert.equal(refused.status, 409);
  assert.match(refused.json.error, /Only product answers a decision directly/);

  const pia = await join(server, { name: 'Pia', seat: 'product' });
  const done = await call(server, 'POST', `${base}/op`, { remote: '192.168.1.44', cookie: pia, body: { op: 'writeOwn', args: ['frequency', WORDS, ''] } });
  assert.equal(done.status, 200, done.text);
  assert.equal(done.json.record.own.frequency.by, 'Pia');
  await estimated(server, base);
});
