import assert from 'node:assert/strict';
import test from 'node:test';

import { beatsFor, cameraOffset } from '../../src/web/js/decide/playback-plan.js';
import { startingWire } from '../../src/web/js/decide/scene.js';
import { draftOptions, settledDraft } from '../../src/web/js/decide/versions.js';

test('replay visits Given and When before every Then, and preview targets one outcome', () => {
  const keys = ['daily', 'weekly', 'draft:comment/v1'];
  const names = (steps) => steps.map((step) => step.key ?? step.beat);
  assert.deepEqual(names(beatsFor(keys)), ['given', 'when', ...keys]);
  assert.deepEqual(names(beatsFor(keys, keys[2])), ['given', 'when', keys[2]]);
  assert.ok(beatsFor(keys).every(({ hold }) => hold > 0));
});

test('camera keeps a fitting beat in view, centers a Then, and leads with the top of a tall frame', () => {
  assert.equal(cameraOffset(40, 130, 360, 16), 0);
  assert.equal(cameraOffset(290, 130, 360, 16), 76);
  assert.equal(cameraOffset(275, 200, 360, 16, true), 195);
  assert.equal(cameraOffset(160, 400, 360, 16, true), 144);
  assert.equal(cameraOffset(-30, 160, 360, 16), -46);
});

test('Given uses a preceding chosen screen beneath a sheet, with a neutral frame otherwise', () => {
  const today = { nav: { title: 'Today' }, body: [{ t: 'text', v: 'First habit' }] };
  const prior = { id: 'today', screen: 'today', options: [{ id: 'list', wire: today }] };
  const form = { id: 'form', screen: 'habit-form', options: [{ wire: { over: 'today', sheet: { title: 'New habit' } } }] };
  const record = { choices: { today: { option: 'list' } } };
  assert.equal(startingWire(record, [prior, form], form), today);
  assert.equal(startingWire(record, [form, prior], form).nav.title, 'New habit');
  assert.equal(startingWire({ choices: {} }, [prior, form], form).body[0].t, 'custom');
});

test('open drafts have distinct canvas keys and settled drafting credit follows the accepted option', () => {
  const decision = { id: 'repeat' };
  const version = { id: 'v1', kind: 'new-option', decision: 'repeat', option: { id: 'weekly' }, author: 'Test agent' };
  const thread = (id, state, versions = [version]) => ({ id, state, versions });
  const record = { comments: [thread('a', 'open'), thread('b', 'open'), thread('c', 'withdrawn'), thread('d', 'open', [{ ...version, kind: 'other-option' }]), { ...thread('e', 'settled'), outcome: 'v1' }] };
  assert.deepEqual(draftOptions(record, decision).map(({ key }) => key), ['draft:a/v1', 'draft:b/v1']);
  assert.deepEqual(draftOptions(record, { id: 'another-step' }), []);
  assert.equal(settledDraft(record, 'repeat', 'weekly'), version);
  assert.equal(settledDraft(record, 'repeat', 'daily'), null);
});
