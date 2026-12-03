// Restore and what product asks engineering for, through the server: who may do them.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as R from '../../src/core/record.js';
import { readRecord, saveRecord } from '../../src/server/store.js';
import { VISITOR_ADDRESS, call, join, outputs, world } from './helpers.test.js';

test('restore and the two requests are product acts, and the server counts the log lines itself', async (t) => {
  const { server, base, dir, f } = await world(t, { share: true, over: { allowance: { n: 3, by: 'Sam', on: '2026-12-03', route: 'words', basis: 'one piece of work' } } });
  const { record } = R.applyStage(readRecord(dir, f), 'decisions', outputs.decisions);
  record.stage.facts = outputs.facts;
  for (const fact of outputs.facts.facts) record.facts[fact.id] = { state: 'confirmed', answer: fact.proposed, by: 'Pia', at: '2026-12-03T08:00:00Z' };
  saveRecord(dir, record);

  const { cookie } = await call(server, 'GET', '/api/me');
  const op = (name, args, as = { cookie }) => call(server, 'POST', `${base}/op`, { ...as, body: { op: name, args } });
  const sit = (name, seat) => call(server, 'POST', '/api/me', { cookie, body: { name, seat } });
  await sit('Pia', 'product');
  for (const [d, o] of [['frequency', 'weekly'], ['missed', 'keep'], ['history', 'month']]) assert.equal((await op('choose', [d, o])).status, 200);
  const lines = (await call(server, 'GET', base, { cookie })).json.log;
  const first = lines.find((l) => l.op === 'choose').n;

  const eng = await join(server, { name: 'Dev', seat: 'engineering' });
  const visitor = { cookie: eng, remote: VISITOR_ADDRESS };
  assert.equal((await op('restore', [first], visitor)).status, 409, 'engineering does not restore');
  assert.equal((await op('requestException', [], visitor)).status, 409, 'engineering grants, it does not ask');

  const asked = await op('requestException', []);
  assert.equal(asked.status, 200, asked.text);
  assert.equal(asked.json.record.asks.at(-1).by, 'Pia');

  const back = await op('restore', [first]);
  assert.equal(back.status, 200, back.text);
  assert.deepEqual(Object.keys(back.json.record.choices), ['frequency']);
  assert.equal((await op('restore', ['1'])).status, 400, 'a point is a number');
});
