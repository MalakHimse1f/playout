import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { blockers, schedule, sharedFile } from '../../src/core/plan.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));
const order = (id, est, waits = [], touches = [id], owner = 'agent') => ({ id, est, waits, touches, owner });
const rowsById = (plan) => Object.fromEntries(plan.rows.map((r) => [r.id, r]));

test('orders wait for what they name', () => {
  const plan = schedule([order('b', 1, ['a']), order('a', 2)]);
  assert.deepEqual(plan.waves, [['a'], ['b']]);
  assert.deepEqual([rowsById(plan).b.start, plan.days], [2, 3]);
});

test('two orders on one file run one after the other', () => {
  const plan = schedule([order('a', 1, [], ['x.swift (new)']), order('b', 1, [], ['x.swift'])]);
  assert.deepEqual(plan.waves, [['a'], ['b']]);
  assert.equal(plan.days, 2);
});

test('a folder holds its files', () => {
  assert.equal(sharedFile({ touches: ['App/Model/'] }, { touches: ['App/Model/Habit.swift'] }), 'App/Model/Habit.swift');
  assert.equal(sharedFile({ touches: ['App/Model.swift'] }, { touches: ['App/Model/Habit.swift'] }), null);
});

test('a shared file never contradicts a wait', () => {
  const plan = schedule([order('a', 1, ['b'], ['x']), order('b', 1, [], ['x'])]);
  assert.deepEqual(plan.rows.map((r) => r.id), ['b', 'a']);
});

test('the in-flight limit, lanes and people', () => {
  const four = ['a', 'b', 'c', 'd'].map((id) => order(id, 1));
  assert.equal(schedule(four).days, 2);
  assert.equal(schedule(four, { inflight: 4 }).days, 1);
  assert.equal(schedule(four, { inflight: 1 }).days, 4);
  assert.deepEqual(schedule(four).rows.map((r) => r.lane), [0, 1, 0, 1]);
  assert.equal(schedule([order('a', 1, [], ['a'], 'person')]).rows[0].person, true);
});

test('fractions add up', () => {
  const plan = schedule([order('a', 0.1), order('b', 0.2, ['a']), order('c', 0.3), order('d', 1, ['b', 'c'])]);
  assert.deepEqual([rowsById(plan).d.start, plan.days], [0.3, 1.3]);
});

test('mistakes are named', () => {
  assert.throws(() => schedule([order('a', 1, ['b']), order('b', 1, ['a'])]), /waits for itself/);
  assert.throws(() => schedule([order('a', 1, ['z'])]), /does not exist/);
  assert.deepEqual(schedule([]), { waves: [], rows: [], days: 0 });
});

test('the fixture plan', () => {
  const { orders } = load('habit-record').stage.plan;
  const plan = schedule(orders, { inflight: 2 });
  assert.equal(plan.rows.length, 7);
  assert.equal(plan.days, 6);
  assert.deepEqual(blockers(orders).get('avoid-logging'), [{ id: 'app-shell', file: null }, { id: 'check-in', file: 'App/Today/TodayView.swift' }]);
});

// A small seeded generator, so that a failure can be repeated.
function random(seed) {
  let state = seed;
  return (n) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state >>> 8) % n;
  };
}

test('random plans never break a wait, a shared file or the limit', () => {
  const files = ['a', 'b', 'c', 'd/', 'd/e', 'f', 'g', 'h'];
  for (let seed = 1; seed <= 600; seed++) {
    const next = random(seed);
    const count = 1 + next(12);
    const made = Array.from({ length: count }, (_, i) => order(
      `o${i}`,
      (1 + next(8)) / 4,
      Array.from({ length: i }, (_, j) => `o${j}`).filter(() => next(5) === 0),
      Array.from({ length: next(3) }, () => files[next(files.length)]),
    ));
    // Waits only point back, so shuffling the list keeps it free of cycles.
    const orders = made.map((o) => [next(1000), o]).sort((a, b) => a[0] - b[0]).map(([, o]) => o);
    const inflight = 1 + next(4);
    const plan = schedule(orders, { inflight });
    const rows = rowsById(plan);
    const where = `seed ${seed}`;
    assert.equal(plan.rows.length, count, where);
    assert.equal(plan.waves.flat().length, count, where);
    for (const o of orders) {
      const row = rows[o.id];
      assert.ok(Math.abs(row.end - row.start - o.est) < 1e-9, where);
      assert.ok(row.lane < inflight, where);
      for (const id of o.waits) assert.ok(rows[id].end <= row.start, `${where}: ${o.id} before ${id} ended`);
      for (const other of orders) {
        if (other === o) continue;
        const together = rows[other.id].start < row.end && row.start < rows[other.id].end;
        if (!together) continue;
        assert.equal(sharedFile(o, other), null, `${where}: ${o.id} and ${other.id}`);
        assert.notEqual(rows[other.id].lane, row.lane, where);
      }
      const running = plan.rows.filter((r) => r.start <= row.start && row.start < r.end).length;
      assert.ok(running <= inflight, `${where}: ${running} in flight`);
    }
    assert.equal(plan.days, Math.max(...plan.rows.map((r) => r.end)), where);
  }
});
