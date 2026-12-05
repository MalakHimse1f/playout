import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as N from '../../src/core/layout-notes.js';
import { outputs } from '../server/helpers.js';

const who = (by = 'Lane', seat = 'lead') => ({ by, seat, at: '2026-12-03T10:00:00Z' });
const base = () => ({ id: 'f', updated: null, stage: { layout: structuredClone(outputs.layout) }, comments: [] });
const pin = (part) => ({ x: 0.4, y: 0.2, label: 'Name', target: 'iphone', state: 'portrait', part });

test('a note keeps the words as written, on a screen or a part of this layout', () => {
  const { record, log } = N.addNote(base(), { on: { kind: 'screen', ref: 'habit-form' }, pin: pin('habit-name'), text: '  Fade the field in.  ' }, who());
  assert.equal(record.notes[0].text, '  Fade the field in.  ', 'PL-114: not trimmed');
  assert.equal(record.notes[0].pin.part, 'habit-name');
  assert.equal(log.op, 'addNote');
  assert.throws(() => N.addNote(base(), { on: { kind: 'screen', ref: 'nope' }, text: 'x' }, who()), N.NoteRefused);
  assert.throws(() => N.addNote(base(), { on: { kind: 'screen', ref: 'history' }, pin: pin('nope'), text: 'x' }, who()), /part of this layout/);
  assert.throws(() => N.addNote(base(), { on: { kind: 'screen', ref: 'history' }, text: '  ' }, who()), /empty/);
  const edited = N.editNote(record, 'n1', 'Slide it in.', who('Vera', 'engineering')).record;
  assert.equal(edited.notes[0].text, 'Slide it in.');
  assert.equal(N.removeNote(edited, 'n1', who()).record.notes.length, 0);
});

test('nothing changes what a handed-off slice says', () => {
  const handed = { ...base(), handoff: { by: 'Lane' } };
  assert.throws(() => N.addNote(handed, { on: { kind: 'screen', ref: 'history' }, text: 'x' }, who()), /handed off/);
  assert.throws(() => N.askAgent(handed, { on: { kind: 'screen', ref: 'history' }, text: 'x' }, who()), /handed off/);
});

test('an agent answers each request: a drawn one changes the screen, one it cannot draw becomes a note', () => {
  let record = base();
  record.stage.layout.studio = { check: { issues: [{ key: 'old' }] } };
  record = N.askAgent(record, { on: { kind: 'screen', ref: 'habit-form' }, pin: pin('habit-name'), text: 'Call it "Habit name"' }, who()).record;
  record = N.askAgent(record, { on: { kind: 'screen', ref: 'history' }, text: 'Bounce the list when it loads' }, who()).record;
  assert.deepEqual(N.waiting(record).map((r) => r.id), ['r1', 'r2']);
  record = N.startRequests(record, ['r1', 'r2'], who('agent', 'agent')).record;
  assert.equal(N.working(record).length, 2);
  assert.throws(() => N.dropRequest(record, 'r1', who()), /working on it/);

  const form = structuredClone(record.stage.layout.screens.find((s) => s.id === 'habit-form'));
  form.states[0].screen.body[0].label = 'Habit name';
  record = N.answerRequests(record, {
    screens: [form],
    answers: [
      { request: 'r1', outcome: 'drawn', reply: 'Renamed the field.' },
      { request: 'r2', outcome: 'spec', reply: "I can't show this in a drawing. I added it to the spec." },
    ],
  }, who('agent', 'agent')).record;

  const [r1, r2] = record.requests;
  assert.equal(r1.state, 'drawn');
  assert.equal(r1.reply, 'Renamed the field.');
  assert.equal(record.stage.layout.screens.find((s) => s.id === 'habit-form').states[0].screen.body[0].label, 'Habit name');
  assert.equal(record.stage.layout.studio.check, undefined, 'the old measure no longer describes the drawing');
  assert.equal(r2.state, 'noted');
  assert.equal(record.notes.length, 1);
  assert.equal(record.notes[0].text, 'Bounce the list when it loads');
  assert.equal(record.notes[0].by, 'Lane', 'the note is in the words of the person who said it');
  assert.equal(r2.note, record.notes[0].id);
  assert.equal(record.stage.layout.parts.length, outputs.layout.parts.length, 'no part leaves the list');
});

test('a failed request can be sent again, and taken back while it waits', () => {
  let record = N.askAgent(base(), { on: { kind: 'screen', ref: 'history' }, text: 'Show a total' }, who()).record;
  record = N.startRequests(record, ['r1'], who()).record;
  record = N.failRequests(record, ['r1'], 'The agent could not finish this change.', who()).record;
  assert.equal(record.requests[0].state, 'failed');
  record = N.askAgain(record, 'r1', who()).record;
  assert.equal(record.requests[0].state, 'waiting');
  assert.equal(record.requests[0].reply, undefined);
  assert.equal(N.dropRequest(record, 'r1', who()).record.requests.length, 0);
});

test('a merge keeps parts named in other ways than id, and adds new ones', () => {
  const layout = { screens: [{ id: 's', states: [{ screen: { body: [{ t: 'row', id: 'row', act: 'toggle' }] } }] }], parts: [{ id: 'row' }, { id: 'toggle' }] };
  const merged = N.mergeLayout(layout, { screens: [{ id: 's', states: [{ screen: { body: [{ t: 'row', id: 'row', act: 'toggle' }, { t: 'button', id: 'new' }] } }] }], parts: [{ id: 'new' }] });
  assert.deepEqual(merged.parts.map((p) => p.id), ['row', 'toggle', 'new']);
});

test('a note reaches only the work orders that build its part or screen', () => {
  let record = base();
  record = N.addNote(record, { on: { kind: 'screen', ref: 'habit-form' }, pin: pin('habit-name'), text: 'Fade it in.' }, who()).record;
  record = N.addNote(record, { on: { kind: 'screen', ref: 'history' }, text: 'Scroll to today.' }, who()).record;
  const [form, streak, history] = outputs.plan.orders;
  assert.deepEqual(N.orderNotes(record, form).map((n) => n.text), ['Fade it in.']);
  assert.deepEqual(N.orderNotes(record, streak), []);
  assert.deepEqual(N.orderNotes(record, history).map((n) => n.text), ['Scroll to today.']);
  const [screen] = record.stage.layout.screens;
  const part = record.stage.layout.parts.find((p) => p.id === 'habit-name');
  assert.equal(N.noteLine(record, record.notes[0]), `${screen.name}, ${part.name}: Fade it in. (Lane)`);
});
