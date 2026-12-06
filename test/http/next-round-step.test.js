// PL-265: the project page names the step the current slice reached. Right after the next round starts, the screens
// kept from slice 1 do not put slice 2 at Layout.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as R from '../../src/core/record.js';
import { saveRecord } from '../../src/server/store.js';
import { signedOff } from '../core/next-round-fixture.js';
import { call, world } from './helpers.test.js';

const rowOf = async (server, p, f) => (await call(server, 'GET', `/api/projects/${p}`)).json.features.find((x) => x.id === f);

test('the project page does not show Layout or Spec for a slice 2 that has just started', async (t) => {
  const { server, dir, p, f } = await world(t);
  const slice1 = { ...signedOff(), id: f };
  saveRecord(dir, slice1);
  assert.equal((await rowOf(server, p, f)).step, 'handed-off', 'slice 1 was laid out and handed off');

  saveRecord(dir, R.startNextRound(slice1, { by: 'Lane', seat: 'product', at: '2026-12-04T12:00:00Z' }).record);
  const row = await rowOf(server, p, f);
  assert.ok(!['layout', 'spec'].includes(row.step), `slice 2 shows ${row.step}`);
  assert.ok(row.steps.includes(row.step), 'the dots name one of its own steps');
});
