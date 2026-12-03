// Restore from the log, and what product asks engineering for.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as H from '../../src/core/history.js';
import * as R from '../../src/core/record.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));
const project = (n = 10) => { const p = load('habit-project'); p.allowance.n = n; return p; };
const product = { by: 'Lane', seat: 'product', at: '2026-12-04T08:00:00Z' };
const eng = { by: 'Dev', seat: 'engineering', at: '2026-12-04T09:00:00Z' };
const later = (who, minute) => ({ ...who, at: `2026-12-04T10:${String(minute).padStart(2, '0')}:00Z` });

// The habit record with nothing chosen, and a log built by the operations themselves.
function fresh() {
  const record = load('habit-record');
  record.choices = {};
  return { record, log: [] };
}
const does = (state, op) => { const done = op(state.record); return { record: done.record, log: [...state.log, done.log] }; };
const chosen = (record) => Object.fromEntries(Object.entries(record.choices).map(([id, c]) => [id, c.option]));

function decided() {
  let s = fresh();
  for (const [d, o] of [['frequency', 'weekdays'], ['avoid-logging', 'confirm'], ['week-boundary', 'calendar'], ['missed-day', 'grace'], ['history', 'month']]) {
    s = does(s, (r) => R.choose(r, d, o, product));
  }
  return s;
}

test('restore brings back the choices from a point of the log, and keeps the log', () => {
  const s = decided();
  const { record, log } = H.restore(s.record, s.log, 1, later(product, 1));
  assert.deepEqual(chosen(record), { frequency: 'weekdays', 'avoid-logging': 'confirm' });
  assert.deepEqual(record.choices.frequency, s.record.choices.frequency);
  assert.equal(log.op, 'restore');
  assert.deepEqual(log.args.changed, ['week-boundary', 'missed-day', 'history']);
  // restoring the restore's own point, and going forward again, both work from the log alone
  const lines = [...s.log, log];
  const forward = H.restore(record, lines, 4, later(product, 2));
  assert.deepEqual(chosen(forward.record), chosen(s.record));
  assert.deepEqual(chosen({ ...forward.record, ...H.standingAt(forward.record, [...lines, forward.log], 5) }), chosen(record));
});

test('restore brings back slices and cuts, and drops an exception', () => {
  let s = decided();
  s = does(s, (r) => R.setThin(r, 'history', true, product));
  s = does(s, (r) => R.grantException(r, 'Launch.', eng, project(3)));
  const { record, log } = H.restore(s.record, s.log, 4, later(product, 1));
  assert.deepEqual([record.thin, record.exceptions], [{}, []]);
  assert.equal(log.args.cleared.length, 1);
  assert.deepEqual(H.restore(record, [...s.log, log], 5, later(product, 2)).record.thin, { history: true });

  const cut = does(decided(), (r) => R.setSlice(r, 'history', 2, product));
  const back = H.restore(cut.record, cut.log, 4, later(product, 3));
  assert.deepEqual(back.record.slice, {});
  assert.deepEqual(H.restore(back.record, [...cut.log, back.log], 5, later(product, 4)).record.slice, { history: 2 });
});

test('only product restores, not past a hand-off, a settled step or an open comment', () => {
  const s = decided();
  assert.throws(() => H.restore(s.record, s.log, 1, eng), /Only product restores an earlier point/);
  assert.throws(() => H.restore(s.record, s.log, 4, product), /already stand/);
  assert.throws(() => H.restore(s.record, s.log, 99, product), /no such point/);
  assert.throws(() => H.restore({ ...s.record, handoff: { by: 'Lane' } }, s.log, 1, product), /Handed off already/);
  const talked = R.comment(s.record, { on: { kind: 'decision', ref: 'history' }, kind: 'style', text: 'Too big.' }, eng).record;
  assert.throws(() => H.restore(talked, s.log, 1, product), /has an open comment\. Settle it first/);
  // a comment on a step that stays as it is stands in nobody's way
  const aside = R.comment(s.record, { on: { kind: 'decision', ref: 'frequency' }, kind: 'style', text: 'Fine?' }, eng).record;
  assert.equal(H.restore(aside, s.log, 1, later(product, 1)).record.comments[0].state, 'open');
  const settled = structuredClone(talked);
  settled.comments[0].state = 'settled';
  assert.throws(() => H.restore(settled, s.log, 1, product), /was settled with engineering\. Restore would undo it/);
});

test('product asks for an exception; it stands until granted or until the slice changes', () => {
  const s = decided();
  const tight = project(3);
  assert.throws(() => H.requestException(s.record, eng, tight), /Engineering grants it/);
  assert.throws(() => H.requestException(s.record, product, project(100)), /within the limit/);
  const { record, log } = H.requestException(s.record, product, tight);
  assert.equal(log.op, 'ask-exception');
  assert.equal(H.pendingException(record).by, 'Lane');
  assert.deepEqual(chosen(record), chosen(s.record));
  assert.throws(() => H.requestException(record, product, tight), /already been asked/);
  assert.equal(H.pendingException(R.choose(record, 'history', 'week', later(product, 1)).record), null);
  assert.equal(H.pendingException(R.grantException(record, 'Launch.', eng, tight).record), null);
});

test('product asks for a sign-off; it stands until engineering gives it', () => {
  const s = decided();
  s.record.signoffs = [];
  const ask = (r, who = product) => H.requestSignoff(r, 'missed-day', 'grace', 'data-model', who, project());
  assert.throws(() => ask(s.record, eng), /Engineering gives it/);
  assert.throws(() => H.requestSignoff(s.record, 'missed-day', 'grace', 'privacy', product, project()), /does not touch/);
  const { record, log } = ask(s.record);
  assert.deepEqual(log.args, { decision: 'missed-day', option: 'grace', flag: 'data-model' });
  assert.equal(H.pendingSignoff(record, 'missed-day', 'grace', 'data-model').by, 'Lane');
  assert.deepEqual(record.signoffs, []);
  assert.throws(() => ask(record), /already been asked/);
  const signed = R.signOff(record, 'missed-day', 'grace', 'data-model', eng).record;
  assert.equal(H.pendingSignoff(signed, 'missed-day', 'grace', 'data-model'), null);
  assert.throws(() => ask(signed), /already signed/);
});
