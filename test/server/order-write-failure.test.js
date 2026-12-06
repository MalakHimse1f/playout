// PL-169: one order file that cannot be written affects only that file's feature. The rebuild and the export go on,
// the record of what Playout wrote is saved, and the feature says which of its orders are out of date, in plain words.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { createFeature, exportOutputs, ordersOutOfDate, rebuildOutputs, runPipeline, writeOrders } from '../../src/server/pipeline.js';
import { openContext, useCore } from '../../src/server/stage.js';
import { featureDir, listFeatures, localFeatureDir, readRecord, recordRevision, saveRecord } from '../../src/server/store.js';
import { makeFeature } from './helpers.js';

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const ordersOf = (dir, id) => path.join(featureDir(dir, id), 'out', 'orders');
const manifestOf = (dir, id) => JSON.parse(fs.readFileSync(path.join(localFeatureDir(dir, id), 'out', 'generated.json'), 'utf8'));
/** A folder where the order file should be: no system can write the file (chmod does nothing on Windows). */
const block = (file) => { fs.rmSync(file, { recursive: true, force: true }); fs.mkdirSync(file); };
const PLAIN = 'a folder has the name the file needs';

test('Rebuild continues past a failed order', async (t) => {
  // Given two features with exported orders
  const first = await makeFeature(t);
  assert.equal((await runPipeline(first.ctx, { auto: true })).ok, true);
  const second = await createFeature(first.dir, { brief: '# Reading list\n\nKeep the books to read next.', deps: first.deps });
  assert.equal((await runPipeline(openContext(first.dir, second.id, { deps: first.deps }), { auto: true })).ok, true);
  assert.deepEqual(listFeatures(first.dir).map((f) => f.id), [first.id, second.id], 'the rebuild takes them in this order');
  const theirs = ordersOf(first.dir, second.id);
  const wanted = Object.fromEntries(fs.readdirSync(theirs).map((name) => [name, fs.readFileSync(path.join(theirs, name), 'utf8')]));
  assert.ok(Object.keys(wanted).length, 'the second feature has orders');
  for (const name of Object.keys(wanted)) fs.rmSync(path.join(theirs, name)); // a fresh checkout without them

  // When the rebuild can't write the first feature's order file
  const ours = ordersOf(first.dir, first.id);
  const form = fs.readFileSync(path.join(ours, 'form.md'), 'utf8');
  block(path.join(ours, 'history.md'));
  const rebuilt = await rebuildOutputs(first.dir, first.deps);

  // Then the second feature's orders are still rebuilt
  assert.ok(rebuilt.includes(second.id), 'the rebuild reached the second feature');
  for (const [name, text] of Object.entries(wanted)) assert.equal(fs.readFileSync(path.join(theirs, name), 'utf8'), text, `${name} is back`);
  assert.equal(fs.readFileSync(path.join(ours, 'form.md'), 'utf8'), form, 'and the first feature\'s other orders are as the record gives');
  // And the first feature shows that its orders are out of date
  assert.deepEqual(ordersOutOfDate(first.dir, first.id), [{ file: 'history.md', order: 'history', why: PLAIN }]);
  assert.deepEqual(ordersOutOfDate(first.dir, second.id), []);

  // Once the file can be written, the next rebuild writes it and the mark goes.
  fs.rmSync(path.join(ours, 'history.md'), { recursive: true });
  await rebuildOutputs(first.dir, first.deps);
  assert.ok(fs.statSync(path.join(ours, 'history.md')).isFile());
  assert.deepEqual(ordersOutOfDate(first.dir, first.id), []);
});

test('an export with one order it cannot write saves what it did write, so a dropped order is never taken for a hand edit', async (t) => {
  const { ctx, dir, id, open, events } = await makeFeature(t);
  assert.equal((await runPipeline(ctx, { auto: true })).ok, true);
  const orders = ordersOf(dir, id);
  const planned = readRecord(dir, id).stage.plan.orders.map((o) => o.id);
  assert.equal(planned[0], 'form', 'written first');
  assert.ok(planned.includes('streak'));
  // The streak order as an earlier Playout wrote it, and recorded it: this export writes it again.
  const manifest = path.join(localFeatureDir(dir, id), 'out', 'generated.json');
  fs.writeFileSync(path.join(orders, 'streak.md'), 'as an earlier export wrote it\n');
  fs.writeFileSync(manifest, JSON.stringify({ ...manifestOf(dir, id), 'orders/streak.md': digest('as an earlier export wrote it\n') }));
  block(path.join(orders, 'form.md')); // the first order in the plan cannot be written

  await exportOutputs(open(), { pictures: false });
  const streak = fs.readFileSync(path.join(orders, 'streak.md'));
  assert.notEqual(streak.toString(), 'as an earlier export wrote it\n', 'the orders after the failed one are written');
  assert.equal(manifestOf(dir, id)['orders/streak.md'], digest(streak), 'and recorded as Playout\'s');
  assert.equal(manifestOf(dir, id)['orders/form.md'] !== undefined, true, 'the one not written keeps what was recorded');
  assert.deepEqual(ordersOutOfDate(dir, id).map((o) => o.order), ['form']);
  assert.ok(events.some((e) => e.type === 'note' && e.text === `the work order form.md was not written again: ${PLAIN}`), 'said in plain words');

  // The streak order leaves the plan: Playout wrote that file, so it is removed, not kept as a hand edit.
  const record = readRecord(dir, id);
  const left = record.stage.plan.orders.filter((o) => o.id !== 'streak');
  saveRecord(dir, { ...record, stage: { ...record.stage, plan: { ...record.stage.plan, orders: left } } }, null, { base: recordRevision(record) });
  await exportOutputs(open(), { pictures: false });
  assert.equal(fs.existsSync(path.join(orders, 'streak.md')), false, 'removed as Playout wrote it');
  assert.equal(manifestOf(dir, id)['orders/streak.md'], undefined);
  assert.deepEqual(ordersOutOfDate(dir, id).map((o) => o.order), ['form'], 'the blocked one is still out of date');
});

test('a dropped order whose file cannot be removed stays Playout\'s, and the next write removes it', async (t) => {
  const { ctx, dir, id, open } = await makeFeature(t);
  assert.equal((await runPipeline(ctx, { auto: true })).ok, true);
  const orders = ordersOf(dir, id);
  const record = readRecord(dir, id);
  const dropped = record.stage.plan.orders.at(-1).id;
  const target = path.join(orders, `${dropped}.md`);
  assert.ok(manifestOf(dir, id)[`orders/${dropped}.md`], 'Playout wrote it');
  const left = record.stage.plan.orders.filter((o) => o.id !== dropped);
  saveRecord(dir, { ...record, stage: { ...record.stage, plan: { ...record.stage.plan, orders: left } } }, null, { base: recordRevision(record) });

  // Another program holds the file: it cannot be removed this time (a mock, as no system blocks it the same way).
  const rmSync = fs.rmSync;
  const held = t.mock.method(fs, 'rmSync', (file, options) => {
    if (path.resolve(String(file)) === path.resolve(target)) throw Object.assign(new Error(`EBUSY: resource busy or locked, unlink '${file}'`), { code: 'EBUSY', syscall: 'unlink' });
    return rmSync(file, options);
  });
  await exportOutputs(open(), { pictures: false });
  assert.ok(fs.existsSync(target), 'not removed');
  assert.ok(manifestOf(dir, id)[`orders/${dropped}.md`], 'still Playout\'s, so it is not taken for a hand edit');
  assert.deepEqual(ordersOutOfDate(dir, id), [{ file: `${dropped}.md`, order: dropped, why: 'another program has the file open' }]);

  held.mock.restore();
  await exportOutputs(open(), { pictures: false });
  assert.equal(fs.existsSync(target), false, 'removed by the next write');
  assert.equal(manifestOf(dir, id)[`orders/${dropped}.md`], undefined);
  assert.deepEqual(ordersOutOfDate(dir, id), []);
});

test('a bug rendering an order still fails the write, and an order it did not reach keeps its out-of-date mark', async (t) => {
  const { ctx, dir, id, open } = await makeFeature(t);
  assert.equal((await runPipeline(ctx, { auto: true })).ok, true);
  const orders = ordersOf(dir, id);
  const planned = readRecord(dir, id).stage.plan.orders.map((o) => o.id);
  const last = planned.at(-1);
  assert.notEqual(last, planned[0]);
  block(path.join(orders, `${last}.md`));
  await exportOutputs(open(), { pictures: false });
  assert.deepEqual(ordersOutOfDate(dir, id).map((o) => o.order), [last]);

  // A bug rendering the first order stops the write before it reaches the blocked one: its file is still out of date.
  const core = await useCore(open());
  const broken = { ...core, renderOrder: () => { throw new Error('a bug rendering an order'); } };
  assert.throws(() => writeOrders(open(), broken), /a bug rendering an order/);
  assert.deepEqual(ordersOutOfDate(dir, id).map((o) => o.order), [last], 'the mark stays until a write of it succeeds');

  // Once it can be written, the next write clears it.
  fs.rmSync(path.join(orders, `${last}.md`), { recursive: true });
  await exportOutputs(open(), { pictures: false });
  assert.deepEqual(ordersOutOfDate(dir, id), []);
});
