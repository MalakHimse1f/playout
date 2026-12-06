// PL-169: an order file Playout could not write again is out of date. The feature says so, in plain words, and the
// copied text an agent is given carries the order itself and says not to follow that file.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import * as R from '../../src/core/record.js';
import { handoffHttpPackage } from '../../src/server/handoff.js';
import { readRecord } from '../../src/server/store.js';
import { updatesHttpPackage } from '../../src/server/updates.js';
import { call, world } from './helpers.test.js';

const packages = [handoffHttpPackage, updatesHttpPackage];

test('a copied order whose file is out of date carries the order and says not to follow the file', async (t) => {
  const { server, base, dir, f } = await world(t, { ready: true, deps: { packages } });
  const record = readRecord(dir, f);
  const [blocked, other] = R.planOrders(record).map((o) => o.id);
  const orders = path.join(dir, '.playout', 'features', f, 'out', 'orders');
  // A folder where the order file should be: it cannot be written on any system.
  fs.rmSync(path.join(orders, `${blocked}.md`), { force: true });
  fs.mkdirSync(path.join(orders, `${blocked}.md`));

  const copied = await call(server, 'POST', `${base}/handoff`, { body: { order: blocked } });
  assert.equal(copied.status, 200, copied.text);
  assert.equal(copied.json.problem, undefined, 'the other files were written');
  const file = path.join(orders, `${blocked}.md`);
  assert.ok(copied.json.text.includes(`- The work order is below. Its file, ${file}, is out of date: Playout could not write it again, so do not follow that file.`), copied.json.text);
  assert.ok(!copied.json.text.includes(`- The work order: ${file}.`), 'not pointed at as the order');
  assert.match(copied.json.text, new RegExp(`## The work order\\n\\n---\\nid: ${blocked}\\n`), 'the order is in the text');

  // The feature shows it, in plain words, and so does an export; another order is pointed at as before.
  const said = [{ file: `${blocked}.md`, order: blocked, why: 'a folder has the name the file needs' }];
  const feature = await call(server, 'GET', base);
  assert.deepEqual(feature.json.ordersOutOfDate, said);
  const exported = await call(server, 'POST', `${base}/export`, { body: {} });
  assert.equal(exported.status, 200, exported.text);
  assert.deepEqual(exported.json.ordersOutOfDate, said);
  const fine = await call(server, 'POST', `${base}/handoff`, { body: { order: other } });
  assert.ok(fine.json.text.includes(`- The work order: ${path.join(orders, `${other}.md`)}.`));
  assert.ok(!fine.json.text.includes('## The work order\n'));

  // Once it can be written, the next copy writes it and points at it again.
  fs.rmSync(file, { recursive: true });
  const again = await call(server, 'POST', `${base}/handoff`, { body: { order: blocked } });
  assert.ok(again.json.text.includes(`- The work order: ${file}.`));
  assert.equal((await call(server, 'GET', base)).json.ordersOutOfDate, undefined);
});
