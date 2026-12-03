import assert from 'node:assert/strict';
import test from 'node:test';

import { beatsFor, cameraOffset } from '../../src/web/js/decide/playback-plan.js';
import { namesAction, startingWire } from '../../src/web/js/decide/scene.js';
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

test('Given prefers an explicit screen and can use a preceding chosen screen beneath a sheet', () => {
  const today = { nav: { title: 'Today' }, body: [{ t: 'text', v: 'First habit' }] };
  const prior = { id: 'today', screen: 'today', options: [{ id: 'list', wire: today }] };
  const form = { id: 'form', screen: 'habit-form', options: [{ wire: { over: 'today', sheet: { title: 'New habit' } } }] };
  const record = { choices: { today: { option: 'list' } } };
  assert.equal(startingWire(record, [prior, form], form), today);
  assert.deepEqual(startingWire(record, [form, prior], form), { nav: { title: 'Today' }, body: [] });
  const explicit = { ...form, start: { wire: { nav: { title: 'Already open' }, body: [] } } };
  assert.equal(startingWire(record, [prior, explicit], explicit), explicit.start.wire);
});

test('legacy setup keeps shared parts and leaves out values and controls that differ', () => {
  const wire = (value, extra, nav, tabs) => ({ nav, tabs, body: [
    { t: 'section', title: 'Details', c: [{ t: 'field', id: 'name', label: 'Name', value }, { t: 'button', id: 'save', label: 'Save habit' }, extra] },
    { t: 'text', v: 'Visible before the choice', s: 'caption' },
    { t: 'seg', id: 'repeat', items: ['Daily', 'Weekly'], active: tabs.active ? 1 : 0 },
  ] });
  const home = { id: 'home', label: 'Home' }, more = { id: 'more', label: 'More' };
  const decision = { id: 'edit', screen: 'form', options: [
    { wire: wire('Run', { t: 'toggle', id: 'daily', label: 'Daily', on: true }, { title: 'Edit' }, { items: [home, more], active: 0 }) },
    { wire: wire('Read', { t: 'field', id: 'goal', label: 'Goal' }, { title: 'Edit' }, { items: [home, { id: 'help', label: 'Help' }, more], active: 2 }) },
  ] };
  const start = startingWire({ choices: {} }, [decision], decision);
  assert.deepEqual(start.body[0].c, [{ t: 'field', id: 'name', label: 'Name' }, { t: 'button', id: 'save', label: 'Save habit' }]);
  assert.equal(start.body[1].v, 'Visible before the choice');
  assert.deepEqual(start.body[2], { t: 'seg', id: 'repeat', items: ['Daily', 'Weekly'], active: -1 });
  assert.deepEqual(start.tabs, { items: [home, more], active: -1 });
});

test('legacy setup can keep a common sheet over the common body of its named screen', () => {
  const sheet = (kind) => ({ over: 'today', sheet: { id: 'form', title: 'New habit', body: [{ t: 'field', id: 'name', label: 'Name' }, { t: 'text', v: kind }] } });
  const form = { id: 'add', screen: 'habit-form', options: [{ wire: sheet('Daily') }, { wire: sheet('Weekly') }] };
  const later = { id: 'list', screen: 'today', options: ['One way', 'Another'].map((v) => ({ wire: { nav: { title: 'Today', trail: [{ id: 'add-habit', label: 'Add habit' }] }, body: [{ t: 'row', id: 'habit', title: 'Run' }, { t: 'text', v }] } })) };
  const start = startingWire({ choices: {} }, [form, later], form);
  assert.deepEqual(start.body, [{ t: 'row', id: 'habit', title: 'Run' }]);
  assert.deepEqual(start.sheet.body, [{ t: 'field', id: 'name', label: 'Name' }]);
  assert.equal(start.over, undefined);
  const opensSheet = { ...form, when: 'They tap Add habit.' };
  const beforeOpening = startingWire({ choices: {} }, [opensSheet, later], opensSheet);
  assert.equal(beforeOpening.sheet, undefined);
  assert.equal(beforeOpening.nav.trail[0].id, 'add-habit');
});

test('a When must name the real control as the object of an action', () => {
  assert.equal(namesAction('They tap the button labeled “Save habit”.', 'Save habit'), true);
  assert.equal(namesAction('They tap History after checking the Run goal.', 'History'), true);
  assert.equal(namesAction('They tap Search to find a habit to save.', 'Save habit'), false);
  assert.equal(namesAction('A day passes while Save habit is visible.', 'Save habit'), false);
  assert.equal(namesAction('They tap Save draft.', 'Save'), false);
  assert.equal(namesAction('They do not press Save habit.', 'Save habit'), false);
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
