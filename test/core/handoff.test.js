import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import { itemState, renderHandoff, renderScenarioHandoff } from '../../src/core/handoff.js';
import { renderOrder } from '../../src/core/render.js';
import { orderUpdates, parseUpdate, takeUpdate, undoUpdate, updateIsFor } from '../../src/core/updates.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));
const outside = { by: 'Codex', seat: 'agent', at: '2026-12-05T10:00:00Z' };
const lane = { by: 'Lane', seat: 'product', at: '2026-12-05T11:00:00Z' };

/** The fixture, handed off and released, with the shell built. */
function released() {
  const record = load('habit-record');
  record.handoff = { by: 'Lane', at: '2026-12-04T08:00:00Z', version: R.specVersion(record), accepted: { by: 'Dev', at: '2026-12-04T09:00:00Z' } };
  for (const order of record.stage.plan.orders) record.orders[order.id] = { state: 'ready' };
  record.orders['app-shell'] = { state: 'done' };
  return record;
}

const update = (record, fields, name = '20261205-check-in-ab12.md', order = 'check-in') => parseUpdate([
  `order: ${order}`,
  `spec: ${R.specVersion(record)}`,
  ...Object.entries(fields).map(([k, v]) => `${k}: ${v}`),
].join('\n'), name);

test('an update file is read line by line and says what is missing', () => {
  const text = '```\nfeature: habit-tracker\norder: check-in\nstatus: Not done\nwhy: The row has no\n  room for a circle.\nby: Codex\n```\n';
  assert.deepEqual(parseUpdate(text, 'one.md'), { id: 'one', feature: 'habit-tracker', order: 'check-in', status: 'blocked', why: 'The row has no room for a circle.', by: 'Codex' });
  assert.equal(parseUpdate('status: done', 'a.md').error, 'It does not name a work order.');
  assert.equal(parseUpdate('order: x\nstatus: finished', 'a.md').error, 'Its status is not done, question or blocked.');
  assert.equal(parseUpdate('order: x\nstatus: question', 'a.md').error, 'It does not say why the work order is not done.');
  const record = released();
  assert.equal(updateIsFor(record, { order: 'check-in' }), true);
  assert.equal(updateIsFor(record, { order: 'check-in', feature: 'another' }), false);
  assert.equal(updateIsFor(record, { order: 'nothing' }), false);
});

test('an outside "done" marks only its order done, keeps who sent it, and a person can undo it', () => {
  const record = released();
  const { record: next, entry, log } = takeUpdate(record, update(record, { status: 'done', did: 'Added the circle.', checks: 'npm test passed', by: 'Codex' }), { who: outside, written: '2026-12-05T09:59:00Z' });
  assert.equal(next.orders['check-in'].state, 'done');
  assert.deepEqual([entry.applied, entry.by, entry.did, entry.checks, entry.before.state], [true, 'Codex', 'Added the circle.', 'npm test passed', 'ready']);
  assert.deepEqual([log.op, log.by, log.seat, log.args.order, log.args.status, log.args.applied], ['outside-update', 'Codex', 'agent', 'check-in', 'done', true]);
  assert.equal(R.specVersion(next), R.specVersion(record), 'the spec is untouched');
  assert.deepEqual([next.choices, next.stage, next.comments], [record.choices, record.stage, record.comments], 'decisions, plan and comments are untouched');
  // Reported done is not finished: its scenario has no verdict yet.
  const reported = itemState(next, 'check-in');
  assert.equal(reported.state, 'unchecked');
  assert.match(reported.lines[0], /^Built \(Codex reported it done from outside Playout on 2026-12-05\), but not confirmed against the spec yet\./);

  assert.throws(() => undoUpdate(next, '20261205-check-in-ab12', outside), /A person undoes/);
  const undone = undoUpdate(next, '20261205-check-in-ab12', lane);
  assert.equal(undone.record.orders['check-in'].state, 'ready');
  assert.equal(undone.log.op, 'outside-undo');
  assert.equal(undone.record.updates['20261205-check-in-ab12'].undone.by, 'Lane');
  assert.throws(() => undoUpdate(undone.record, '20261205-check-in-ab12', lane), /already undone/);
});

test('an update that arrives twice, late, or for an older version changes nothing, and is kept to be seen', () => {
  const record = released();
  const first = takeUpdate(record, update(record, { status: 'done', did: 'Added it.' }), { who: outside }).record;
  const twice = takeUpdate(first, update(record, { status: 'done', did: 'Added it.' }, 'again.md'), { who: outside });
  assert.deepEqual([twice.entry.applied, twice.entry.same], [false, '20261205-check-in-ab12']);
  assert.deepEqual(orderUpdates(twice.record, 'check-in').map((u) => u.id), ['20261205-check-in-ab12'], 'a repeat is not listed');

  const old = takeUpdate(record, parseUpdate('order: check-in\nspec: 0000aaaa\nstatus: done', 'old.md'), { who: outside });
  assert.equal(old.record.orders['check-in'].state, 'ready');
  assert.match(old.entry.reason, /written for spec version 0000aaaa/);

  const late = takeUpdate(record, update(record, { status: 'done' }, 'late.md'), { who: outside, written: '2026-12-05T08:00:00Z', changedAt: '2026-12-05T09:00:00Z' });
  assert.deepEqual([late.entry.applied, late.entry.reason, late.record.orders['check-in'].state], [false, 'The work order changed after this was written.', 'ready']);
  assert.throws(() => takeUpdate(late.record, update(record, { status: 'done' }, 'late.md'), { who: outside }), /already taken in/);
});

test('an outside question holds what waits for it, and undoing it withdraws the question', () => {
  const record = released();
  const { record: next, entry } = takeUpdate(record, update(record, { status: 'question', why: 'Should a week start on Monday?' }, 'q.md', 'frequency'), { who: outside });
  assert.equal(next.orders.frequency.state, 'question');
  assert.equal(next.comments.find((c) => c.id === entry.comment).author, 'Codex');
  assert.deepEqual([next.orders['week-boundary'].state, next.orders['missed-day'].state], ['held', 'held']);
  assert.match(itemState(next, 'frequency').lines[0], /Held by an open question: "Should a week start on Monday\?"/);
  assert.match(itemState(next, 'missed-day').lines[0], /^Held: it waits on the open question on HT-2 /);

  const undone = undoUpdate(next, 'q', lane).record;
  assert.equal(undone.orders.frequency.state, 'ready');
  assert.notEqual(undone.orders['missed-day'].state, 'held');
  assert.equal(undone.comments.find((c) => c.id === entry.comment).state, 'withdrawn');

  const blocked = takeUpdate(record, update(record, { status: 'blocked', why: 'The list cannot scroll.' }, 'b.md'), { who: outside }).record;
  assert.equal(blocked.orders['check-in'].state, 'held');
  assert.match(itemState(blocked, 'check-in').lines[0], /Held: Codex stopped on it from outside Playout: "The list cannot scroll\."/);
  // A person released it since, so the update is no longer what holds it.
  const released2 = R.setOrderState(blocked, 'check-in', 'ready', lane).record;
  assert.throws(() => undoUpdate(released2, 'b', lane), /changed since/);
});

test('where an item stands, for each state the list shows', () => {
  const record = released();
  assert.equal(itemState(record, 'check-in').state, 'ready');
  const draft = load('habit-record');
  const waiting = itemState(draft, 'check-in');
  assert.equal(waiting.state, 'waiting');
  assert.match(waiting.lines[0], /^Waiting for HT-1 "App opens on today with demo data", not done yet\./);
  assert.equal(itemState(record, 'check-in', { running: ['check-in'] }).state, 'building');
  const held = R.setOrderState(record, 'check-in', 'held', lane).record;
  assert.deepEqual(itemState(held, 'check-in').lines.slice(0, 1), ['Held: a person said not to start it yet.']);
  const built = itemState(record, 'app-shell', {
    builds: [{ at: '2026-12-04T10:00:00Z', orders: ['app-shell'], reply: { done: true, summary: 'Shell and demo data.', checks: [{ cmd: 'npm test', ok: true }] } }],
    review: { at: '2026-12-04T11:00:00Z', checks: [{ name: 'build', ok: true }, { name: 'test', ok: false }], review: { verdict: 'fix', findings: [{}, {}] } },
  });
  assert.equal(built.state, 'done', 'an enabling order has no scenario to check');
  assert.ok(built.lines.includes('Last build in Playout, 2026-12-04: finished. "Shell and demo data." Checks: npm test passed.'));
  assert.ok(built.lines.includes('Last review of the feature, 2026-12-04: checks build passed, test failed. The reviewing agent said fix first, with 2 findings for the whole feature.'));
});

test('the copied text points at the files, or carries the order when there are none to point at', () => {
  const record = released();
  const state = itemState(record, 'check-in');
  const where = { order: 'C:\\tmp\\p\\.playout\\features\\habit-tracker\\out\\orders\\check-in.md', wires: 'C:\\tmp\\p\\out\\wires\\', spec: 'C:\\tmp\\p\\out\\spec.md', code: [{ label: 'app', dir: 'C:\\tmp\\p' }], project: 'C:\\tmp\\p', updates: '`C:\\tmp\\p\\.playout\\updates\\`', command: 'node "C:\\pl\\bin\\playout.js"' };
  const text = renderHandoff(record, {}, 'check-in', { state, where });
  assert.match(text, /^# HT-3: Check off a habit today\n/);
  assert.ok(text.includes(`- The work order: ${where.order}.`));
  assert.ok(text.includes('- Ready: nothing it waits for is open.'));
  assert.ok(text.includes(`order: check-in\nspec: ${R.specVersion(record)}\nstatus: done, question or blocked`));
  assert.ok(text.includes('update "C:\\tmp\\p" --order check-in'));
  assert.doesNotMatch(text, /## Goal/, 'the order is read from its file');
  assert.doesNotMatch(text, /—/);

  const inline = renderHandoff(record, {}, 'check-in', { state });
  assert.match(inline, /## The work order\n\n---\nid: check-in/);
  assert.ok(inline.includes('Each drawing is `.playout/features/habit-tracker/out/wires/<screen>__<target>__<state>.png`.'));
  assert.doesNotMatch(inline, /[A-Z]:\\|\/Users\/|node "/, 'no path of a machine and no command');

  const first = R.scenarios(record, 1)[0];
  const check = renderScenarioHandoff(record, first.id);
  assert.match(check, /It needs no build work\. Someone checks it when the slice is released\./);
  assert.ok(check.includes(`Given ${first.given}`));
  assert.throws(() => renderScenarioHandoff(record, first.id, { later: true }), /no scenario/);
});

test('a settled question travels with its order: in the exported order and the copied text, on that order only', () => {
  const sam = { by: 'Sam', seat: 'engineering', at: '2026-12-05T12:00:00Z' };
  const asked = takeUpdate(released(), update(released(), { status: 'question', why: 'Should a week start on Monday?' }, 'q.md', 'frequency'), { who: outside });
  let record = R.reply(asked.record, asked.entry.comment, 'Yes, Monday, as in the rest of the app.', lane).record;
  record = R.back(record, asked.entry.comment, 'keep', lane).record;
  record = R.back(record, asked.entry.comment, 'keep', sam).record;
  record = R.settle(record, asked.entry.comment, lane, {}).record;
  assert.equal(record.orders.frequency.state, 'ready', 'settling releases the order');

  const answer = 'Asked "Should a week start on Monday?" Lane answered "Yes, Monday, as in the rest of the app." Lane and Sam settled it and kept the choice as it is.';
  const order = renderOrder(record, {}, 'frequency');
  assert.ok(order.includes(`## Answered\n\n- ${answer}`), 'the exported order carries it');
  assert.ok(renderOrder(record, {}, 'frequency', { forAgent: true }).includes(answer), 'and so does the order a Playout builder is given');
  const state = itemState(record, 'frequency');
  assert.equal(state.state, 'ready');
  assert.ok(state.lines.includes(`A question on it is settled. Build to the answer: ${answer}`));
  const where = { order: '/tmp/p/out/orders/frequency.md', wires: '/tmp/p/out/wires/', updates: '`/tmp/p/.playout/updates/`' };
  assert.ok(renderHandoff(record, {}, 'frequency', { state, where }).includes(answer), 'the copied text carries it even when the order is a file');

  for (const other of ['check-in', 'missed-day']) {
    assert.doesNotMatch(renderOrder(record, {}, other), /## Answered|Monday, as in/, `${other} does not get it`);
    assert.ok(!itemState(record, other).lines.some((l) => l.includes('settled')));
  }
  assert.doesNotMatch(order, /—/);
});
