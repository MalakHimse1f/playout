// PL-612: the Owner seat decides alone. A pick there is the choice at once, a comment holding the decision does not
// stop it, and every gate that waits for product or engineering lets the Owner through. Product and engineering
// still need two distinct people, and records from before the Owner seat read as before.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import { approveDeparture, checkPartOwnership, registerPlaybookCore, requestDeparture, unregisterPlaybookCore } from '../../src/core/playbook-policy.js';
import * as H from '../../src/core/history.js';
import { holds } from '../../src/core/seats.js';
import { draftOptions, pickVersion, proposePick } from '../../src/web/js/decide/versions.js';

const fixture = () => JSON.parse(readFileSync(new URL('../core/fixtures/habit-record.json', import.meta.url)));
const at = '2026-12-10T08:00:00Z';
const who = {
  owner: { by: 'Sole', seat: 'owner', identity: 'owner:browser-a', at },
  product: { by: 'Sole', seat: 'product', identity: 'owner:browser-a', at },
  engineering: { by: 'Sole', seat: 'engineering', identity: 'owner:browser-a', at },
  agent: { by: 'agent', seat: 'agent', at },
};
const decision = (record, id) => record.stage.decisions.decisions.find((d) => d.id === id);

const OPS = {
  comment: (r, [c], w) => R.comment(r, c, w),
  addVersion: (r, [c, v], w) => R.addVersion(r, c, v, w),
  back: (r, [c, o], w) => R.back(r, c, o, w),
  settle: (r, [c], w) => R.settle(r, c, w),
};
function desk(record, seat) {
  const box = { record, seat, sent: [] };
  box.actions = { async applyOp(op, ...args) {
    box.sent.push(op);
    box.record = OPS[op](box.record, args, who[box.seat]).record;
    return box.record;
  } };
  box.ctx = () => ({ record: () => box.record, seat: box.seat });
  return box;
}

function withPolicy(t) {
  registerPlaybookCore({ registerReadyCheck: R.registerReadyCheck, registerPolicyAdapter: R.registerPolicyAdapter, registerRenderExtension: () => {} });
  t.after(() => unregisterPlaybookCore({ unregisterReadyCheck: R.unregisterReadyCheck, unregisterPolicyAdapter: R.unregisterPolicyAdapter, unregisterRenderExtension: () => {} }));
}

// An open comment holding "history", with a version that picks "week", as an engineering pick leaves it.
function held() {
  let record = fixture();
  record = R.comment(record, { on: { kind: 'decision', ref: 'history' }, kind: 'requirement', text: 'Choose “week”.' }, who.engineering).record;
  const cid = record.comments.at(-1).id;
  record = R.addVersion(record, cid, { name: 'Week', kind: 'other-option', pick: 'week', decision: 'history', why: 'Picked.' }, who.engineering).record;
  record = R.back(record, cid, record.comments.at(-1).versions[0].id, who.engineering).record;
  return { record, cid };
}

test('a pick in the Owner seat is the choice at once', () => {
  const chosen = R.choose(fixture(), 'history', 'week', who.owner);
  assert.equal(chosen.record.choices.history.option, 'week');
  assert.equal(chosen.record.choices.history.by, 'Sole');
});

test('the Owner can choose a decision a comment holds; the comment is settled by the Owner and stays readable', (t) => {
  withPolicy(t);
  const { record, cid } = held();
  assert.equal(R.locked(record, 'history'), 'it has an open comment');
  assert.equal(R.locked(record, 'history', 'owner'), null);
  assert.throws(() => R.choose(record, 'history', 'week', who.product), /cannot change directly/);
  const { record: next, log } = R.choose(record, 'history', 'week', who.owner);
  assert.equal(next.choices.history.option, 'week');
  const c = next.comments.find((x) => x.id === cid);
  assert.equal(c.state, 'settled');
  assert.equal(c.outcome, c.versions[0].id);
  assert.deepEqual(c.closed, { by: 'Sole', at, seat: 'owner' });
  assert.equal(c.text, 'Choose “week”.');
  assert.deepEqual(log.args.settled, [cid]);
  assert.equal(R.locked(next, 'history'), 'the owner settled it');
});

test('in the Owner seat a pick on a held decision, or an agent-built own answer, settles in one press', async (t) => {
  withPolicy(t);
  const box = desk(held().record, 'owner');
  const open = box.record.comments.find((c) => c.state === 'open');
  const picked = await pickVersion(box.actions, box.ctx(), open.id, open.versions[0].id);
  assert.deepEqual([picked.settled, box.sent], [true, ['back', 'settle']]);
  assert.equal(box.record.choices.history.option, 'week');

  const own = desk(fixture(), 'engineering');
  own.record = R.comment(own.record, { on: { kind: 'decision', ref: 'history' }, kind: 'requirement', text: 'In my own words: a year at a glance.' }, who.engineering).record;
  const cid = own.record.comments.at(-1).id;
  const built = { ...structuredClone(decision(own.record, 'history').options[0]), id: 'year', name: 'A year at a glance', then: 'They see the whole year.' };
  own.record = R.addVersion(own.record, cid, { name: built.name, kind: 'new-option', decision: 'history', option: built, why: 'Drafted.' }, who.agent).record;
  own.seat = 'owner';
  const [drafted] = draftOptions(own.record, decision(own.record, 'history'));
  assert.equal((await pickVersion(own.actions, own.ctx(), drafted.thread.id, drafted.version.id)).settled, true);
  assert.equal(own.record.choices.history.option, 'year');
  assert.equal(own.record.choices.history.by, 'Sole');
});

test('product and engineering still need two distinct people', async (t) => {
  withPolicy(t);
  const box = desk(fixture(), 'engineering');
  const d = decision(box.record, 'history');
  const first = await proposePick(box.actions, box.ctx(), d, d.options.find((o) => o.id === 'week'), undefined);
  assert.equal(first.settled, false);
  const version = box.record.comments.find((c) => c.id === first.commentId).versions[0].id;
  assert.throws(() => R.back(box.record, first.commentId, version, who.product), /Waiting for a second person to back product/);
  assert.throws(() => R.back(box.record, first.commentId, version, { ...who.product, seat: 'lead' }), /Backing is an act/);
});

test('the Owner passes the other seat gates; other seats are not let through', (t) => {
  withPolicy(t);
  const record = fixture();
  assert.throws(() => R.grantException(record, 'Ship it.', who.product), /Only engineering/);
  assert.equal(R.grantException(record, 'Ship it.', who.owner).record.exceptions.at(-1).by, 'Sole');
  const asked = requestDeparture(record, { step: 'layout', reason: 'No screens.' }, who.owner).record;
  const id = asked.departures.at(-1).id;
  const approved = approveDeparture(asked, id, 'approved', who.owner).record.departures.at(-1);
  assert.equal(approved.status, 'approved');
  assert.throws(() => approveDeparture(approveDeparture(asked, id, 'approved', who.product).record, id, 'approved', who.engineering), /second person/);
  const parts = [{ id: 'steps', label: 'Steps', owners: ['product', 'engineering'], joint: true }, { id: 'backers', label: 'Required backers', owners: ['lead'] }];
  assert.equal(checkPartOwnership({ parts, person: { seat: 'owner' } }).ok, true);
  assert.equal(checkPartOwnership({ parts, person: { seat: 'engineering' } }).ok, false);
  assert.equal(holds('owner', ['engineering']), true);
  assert.equal(holds('lead', ['product']), false);
  assert.equal(holds('engineering', ['product']), false);
});

test('records from before the Owner seat read as before', () => {
  const old = fixture();
  assert.equal(R.recordShapeProblem(old), null);
  // A comment settled by product and engineering, as older records have it: no seat on its close.
  const { record, cid } = held();
  const settled = structuredClone(record);
  Object.assign(settled.comments.find((c) => c.id === cid), { state: 'settled', outcome: 'keep' });
  assert.equal(R.recordShapeProblem(settled), null);
  assert.equal(R.locked(settled, 'history'), 'product and engineering settled it');
  // And a record the Owner wrote survives the trip through its file.
  const written = JSON.parse(JSON.stringify(R.choose(record, 'history', 'week', who.owner).record));
  assert.equal(R.recordShapeProblem(written), null);
  assert.equal(written.choices.history.option, 'week');
});

test('the seat picker offers Owner, with its plain description, to the person running Playout only', () => {
  const chrome = readFileSync(new URL('../../src/web/js/chrome.js', import.meta.url), 'utf8');
  assert.match(chrome, /me\.owner === false \? \['product', 'engineering'\] : \['owner', 'product', 'engineering', 'lead'\]/);
  const ui = readFileSync(new URL('../../src/web/js/ui.js', import.meta.url), 'utf8');
  assert.match(ui, /owner: \{ name: 'Owner', short: 'O', does: 'Decides alone\. Picks become the choice\.' \}/);
});

test('a playbook proposal offers the Owner Apply, and never says it waits for a second person', () => {
  const playbook = readFileSync(new URL('../../src/web/js/settings/playbook.js', import.meta.url), 'utf8');
  assert.match(playbook, /const missing = owner \? \[\] : prop\.missingApprovals \?\? \[\];/);
  assert.match(playbook, /const canApply = !ctx\.readOnly\(\) && \(prop\.readyToApply \|\| owner\);/);
});

test('a decision the Owner chose over a comment does not hold the Owner: note, move, restore; product is still held', (t) => {
  withPolicy(t);
  const { record } = held();
  const { record: chosen, log } = R.choose(record, 'history', 'week', who.owner);
  assert.equal(R.noteChoice(chosen, 'history', 'For the first release.', who.owner).record.choices.history.note, 'For the first release.');
  assert.equal(R.setSlice(chosen, 'history', 2, who.owner).record.slice.history, 2);
  assert.throws(() => R.noteChoice(chosen, 'history', 'Mine.', who.product), /the owner settled it/);
  assert.throws(() => R.setSlice(chosen, 'history', 2, who.product), /the owner settled it/);
  const lines = [{ at, by: 'Lane', seat: 'product', op: 'choose', args: { decision: 'history', option: 'month' } }, log];
  assert.equal(H.restoreWhy(chosen, lines, 0, 'owner'), null);
  assert.equal(H.restore(chosen, lines, 0, who.owner).record.choices.history.option, 'month');
  assert.match(H.restoreWhy(chosen, lines, 0), /owner settled it/);
});
