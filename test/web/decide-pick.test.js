// Decide: a pick is one press with no reason asked, and an answer in own words, once an agent builds it out as a
// version, is picked like any option and becomes the choice.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import { draftOptions, pickVersion, proposePick } from '../../src/web/js/decide/versions.js';

const fixture = () => JSON.parse(readFileSync(new URL('../core/fixtures/habit-record.json', import.meta.url)));
const at = '2026-12-10T08:00:00Z';
const who = { product: { by: 'Pat', seat: 'product', at }, engineering: { by: 'Dev', seat: 'engineering', at }, agent: { by: 'agent', seat: 'agent', at } };

// The ops a pick may send, applied by core as the server does. Anything else (a composer asking why) fails the test.
const OPS = {
  comment: (r, [c], w) => R.comment(r, c, w),
  addVersion: (r, [c, v], w) => R.addVersion(r, c, v, w),
  back: (r, [c, o], w) => R.back(r, c, o, w),
  settle: (r, [c], w) => R.settle(r, c, w),
};
function desk(record) {
  const box = { record, seat: 'engineering', sent: [] };
  box.actions = { async applyOp(op, ...args) {
    assert.ok(OPS[op], `unexpected op ${op}`);
    box.sent.push(op);
    box.record = OPS[op](box.record, args, who[box.seat]).record;
    return box.record;
  } };
  box.ctx = () => ({ record: () => box.record, seat: box.seat });
  return box;
}
const decision = (record, id) => record.stage.decisions.decisions.find((d) => d.id === id);

test('picking an option that only a version can change asks for no reason, and both seats picking it makes it the choice', async () => {
  const box = desk(fixture());
  const d = decision(box.record, 'history');
  const week = d.options.find((o) => o.id === 'week');
  const first = await proposePick(box.actions, box.ctx(), d, week, undefined);
  assert.deepEqual(box.sent, ['comment', 'addVersion', 'back']);
  const thread = box.record.comments.find((c) => c.id === first.commentId);
  assert.equal(thread.versions[0].pick, 'week');
  assert.equal(thread.backing.engineering, thread.versions[0].id);
  assert.equal(first.settled, false);
  assert.equal(box.record.choices.history.option, 'month');
  box.seat = 'product';
  const open = box.record.comments.find((c) => c.state === 'open').id;
  const second = await proposePick(box.actions, box.ctx(), d, week, open);
  assert.equal(second.settled, true);
  assert.equal(box.record.choices.history.option, 'week');
  assert.deepEqual(box.sent, ['comment', 'addVersion', 'back', 'back', 'settle']);
});

test('an answer in own words the agent built out is picked like any option, and is the choice after a reload', async () => {
  const box = desk(fixture());
  // Engineering proposes its own words; a stub agent builds them out as a new option on that comment.
  box.record = R.comment(box.record, { on: { kind: 'decision', ref: 'history' }, kind: 'requirement', text: 'In my own words: a year at a glance.' }, who.engineering).record;
  const cid = box.record.comments.at(-1).id;
  const built = { ...structuredClone(decision(box.record, 'history').options[0]), id: 'year', name: 'A year at a glance', then: 'They see the whole year.' };
  box.record = R.addVersion(box.record, cid, { name: built.name, kind: 'new-option', decision: 'history', option: built, why: 'Drafted from their words.' }, who.agent).record;
  const [drafted] = draftOptions(box.record, decision(box.record, 'history'));
  assert.equal(drafted.option.id, 'year');
  assert.equal((await pickVersion(box.actions, box.ctx(), drafted.thread.id, drafted.version.id)).backed, true);
  box.seat = 'product';
  const picked = await pickVersion(box.actions, box.ctx(), drafted.thread.id, drafted.version.id);
  assert.equal(picked.settled, true);
  const reloaded = JSON.parse(JSON.stringify(box.record));
  assert.equal(reloaded.choices.history.option, 'year');
  assert.ok(reloaded.extra.options.history.some((o) => o.id === 'year'));
});

test('the lead seat backs nothing: a pick there sends no backing, and the step says to switch seats', async () => {
  const box = desk(fixture());
  box.record = R.comment(box.record, { on: { kind: 'decision', ref: 'history' }, kind: 'requirement', text: 'In my own words: a year at a glance.' }, who.engineering).record;
  const cid = box.record.comments.at(-1).id;
  const built = { ...structuredClone(decision(box.record, 'history').options[0]), id: 'year', name: 'A year at a glance', then: 'They see the whole year.' };
  box.record = R.addVersion(box.record, cid, { name: built.name, kind: 'new-option', decision: 'history', option: built, why: 'Drafted from their words.' }, who.agent).record;
  const [drafted] = draftOptions(box.record, decision(box.record, 'history'));
  box.seat = 'lead';
  const picked = await pickVersion(box.actions, box.ctx(), drafted.thread.id, drafted.version.id);
  assert.deepEqual([picked.backed, picked.settled, box.sent], [false, false, []]);
  const step = readFileSync(new URL('../../src/web/js/steps/decide.js', import.meta.url), 'utf8');
  assert.match(step, /switch to product or engineering to back it/);
  // Once settled, the draft's card is keyed by its option id, so focus can go back to it.
  assert.match(step, /picked\.settled \? drafted\.option\.id : drafted\.key/);
});
