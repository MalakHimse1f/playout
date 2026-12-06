// PL-132: playbook slot answers belong to the slice they were given in. After "Start next round" the new slice's slots
// start unanswered, and slice 1's answers stay on the record as history.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import { registerRenderExtension, renderBacklog, renderSpec, unregisterRenderExtension } from '../../src/core/render.js';
import {
  mapWorkOrders, playbookReadyChecks, registerPlaybookCore, setSlotAnswer, unregisterPlaybookCore,
} from '../../src/core/playbook-policy.js';
import { signedOff } from './next-round-fixture.js';

const project = JSON.parse(readFileSync(new URL('./fixtures/habit-project.json', import.meta.url)));
project.playbook = {
  ...project.playbook,
  slots: [
    { id: 'flag', label: 'Feature flag', level: 'slice', readers: ['engineering'] },
    { id: 'event', label: 'Analytics event', level: 'scenario', readers: ['engineering'] },
  ],
};
const lane = { by: 'Lane', seat: 'product', identity: 'owner:browser-lane', at: '2026-12-04T12:00:00Z' };
const later = { ...lane, at: '2026-12-04T13:00:00Z' };

/** Slice 1's answers, given before its hand-off: the slice's flag and one scenario's event. */
const slice1Answers = (stamp = true) => ({
  'flag::slice-1': {
    slot: 'flag', scopeId: 'slice-1', value: 'habit_v1', refKind: 'decision', refId: 'frequency',
    by: 'Lane', at: '2026-12-04T07:00:00Z', ...(stamp ? { slice: 1 } : {}),
  },
  'event::frequency': {
    slot: 'event', scopeId: 'frequency', value: 'goal_set', refKind: 'decision', refId: 'frequency',
    by: 'Lane', at: '2026-12-04T07:05:00Z', ...(stamp ? { slice: 1 } : {}),
  },
});

function secondRound(answers = slice1Answers()) {
  const record = signedOff();
  record.slotAnswers = answers;
  assert.equal(R.slotAnswers(record)['flag::slice-1'].value, 'habit_v1', 'slice 1 answered its flag');
  return R.startNextRound(record, lane).record;
}

function withPlaybookCore(t) {
  registerPlaybookCore({ registerReadyCheck: R.registerReadyCheck, registerPolicyAdapter: R.registerPolicyAdapter, registerRenderExtension });
  t.after(() => unregisterPlaybookCore({ unregisterReadyCheck: R.unregisterReadyCheck, unregisterPolicyAdapter: R.unregisterPolicyAdapter, unregisterRenderExtension }));
}

test('Slot answers in round 2: slice 2\'s slots start unanswered, and slice 1\'s stay on the record', (t) => {
  withPlaybookCore(t);
  for (const stamp of [true, false]) {
    const next = secondRound(slice1Answers(stamp));
    assert.equal(R.sliceNumber(next), 2);
    assert.deepEqual(R.slotAnswers(next), {}, `no answer carries over (stamped: ${stamp})`);
    assert.deepEqual(Object.keys(next.slotAnswers).sort(), ['event::frequency', 'flag::slice-1'], 'kept as history');
    assert.deepEqual(R.pastSlotAnswers(next).map((a) => [a.slot, R.slotAnswerSlice(next, a)]), [['flag', 1], ['event', 1]]);

    const line = playbookReadyChecks(next, project).find((l) => l.id === 'playbook-slots');
    assert.equal(line.pass, false, 'the ready check asks slice 2 for its own answers');
    assert.ok(line.items.some((i) => i.slotId === 'flag' && i.scopeId === 'slice-1'));
    assert.ok(line.items.some((i) => i.slotId === 'event' && i.scopeId === 'frequency'), 'a scenario kept in slice 2 is unanswered too');

    const spec = renderSpec(next, project);
    assert.match(spec, /Feature flag\*\* \(engineering\): Omitted/);
    assert.doesNotMatch(spec, /habit_v1|goal_set/);
    assert.equal(renderBacklog(next, project).slot_answers, undefined);
    const mapped = mapWorkOrders(next, { ...project, playbook: { ...project.playbook, outputs: { fields: { title: 'title', slots: 'slotAnswers' } } } });
    assert.ok(mapped.items.length > 0);
    assert.ok(mapped.items.every((item) => item.slots.length === 0), 'mapped work orders carry no slice 1 answer');
  }
});

test('slice 2 answers its own slots without touching slice 1\'s', (t) => {
  withPlaybookCore(t);
  const next = secondRound();
  let rec = setSlotAnswer(next, { slot: 'flag', refKind: 'decision', refId: 'history', value: 'habit_v2' }, lane, project).record;
  assert.deepEqual(rec.slotAnswers['flag::slice-1'], slice1Answers()['flag::slice-1'], 'slice 1\'s answer is unchanged');
  assert.equal(rec.slotAnswers['flag::slice-1::2'].slice, 2, 'the answer names the slice it is for');
  assert.equal(R.slotAnswers(rec)['flag::slice-1'].value, 'habit_v2');

  // Answering again in slice 2 replaces slice 2's answer only.
  rec = setSlotAnswer(rec, { slot: 'flag', refKind: 'decision', refId: 'history', value: 'habit_v2b' }, later, project).record;
  assert.deepEqual(Object.keys(rec.slotAnswers).sort(), ['event::frequency', 'flag::slice-1', 'flag::slice-1::2']);
  assert.equal(R.slotAnswers(rec)['flag::slice-1'].value, 'habit_v2b');
  assert.equal(rec.slotAnswers['flag::slice-1'].value, 'habit_v1');
  assert.match(renderSpec(rec, project), /Feature flag\*\*: habit_v2b/);
});

test('slice 1 keeps storing an answer under its slot and scope, replacing its own', (t) => {
  withPlaybookCore(t);
  const record = structuredClone(signedOff());
  record.handoff = null;
  let rec = setSlotAnswer(record, { slot: 'flag', refKind: 'decision', refId: 'frequency', value: 'a' }, lane, project).record;
  rec = setSlotAnswer(rec, { slot: 'flag', refKind: 'decision', refId: 'frequency', value: 'b' }, later, project).record;
  assert.deepEqual(Object.keys(rec.slotAnswers), ['flag::slice-1']);
  assert.equal(rec.slotAnswers['flag::slice-1'].value, 'b');
  assert.equal(rec.slotAnswers['flag::slice-1'].slice, 1);
});

test('an answer from before a round kept its start time answers no later slice', () => {
  const next = secondRound(slice1Answers(false));
  delete next.pastSlices[0].started;
  assert.deepEqual(R.slotAnswers(next), {});
  assert.equal(Object.keys(next.slotAnswers).length, 2);
});

test('server and web code read slot answers only through the record helpers', () => {
  const root = new URL('../../src/', import.meta.url);
  const files = ['server', 'web/js'].flatMap((dir) => readdirSync(new URL(`${dir}/`, root), { recursive: true })
    .filter((f) => String(f).endsWith('.js')).map((f) => `${dir}/${String(f).replaceAll('\\', '/')}`));
  files.push('core/playbook-policy.js', 'core/render.js');
  assert.ok(files.length > 20);
  // A map read straight off the record (record.slotAnswers?.[key], Object.values(record.slotAnswers)) skips the slice check.
  const direct = /\.slotAnswers\s*(?:\?\?|\?\.|\.|\[|[),;\]])/;
  assert.deepEqual(files.filter((f) => direct.test(readFileSync(new URL(f, root), 'utf8'))), []);
});
