// Per-feature target selection (SPEC.md 7.12, 7.14, 7.15).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import { renderBrief, renderFeature, renderSpec } from '../../src/core/render.js';
import { excludedTargets, featureTargetIds, groupedFeatureTargets, targetsAnswerNote, unshippedDevices } from '../../src/core/targets.js';

const project = JSON.parse(readFileSync(new URL('./fixtures/habit-project.json', import.meta.url)));
const baseRecord = JSON.parse(readFileSync(new URL('./fixtures/habit-record.json', import.meta.url)));
const pm = { by: 'Maya', seat: 'product', at: '2026-12-03T12:00:00Z' };
const eng = { by: 'Dev', seat: 'engineering', at: '2026-12-03T12:05:00Z' };
const lead = { by: 'Lena', seat: 'lead', at: '2026-12-03T12:06:00Z' };

test('setTargets narrows a feature to a subset of project targets and updates layout, check, and spec', () => {
  const before = structuredClone(baseRecord);
  assert.deepEqual(featureTargetIds(before, project, R.effects), ['iphone', 'duo']);
  assert.equal(R.targetStates(before, project).length, 3);

  const { record, log } = R.setTargets(before, ['iphone'], pm, project);
  assert.equal(log.op, 'set-targets');
  assert.deepEqual(log.args, { targets: ['iphone'], added: [], removed: ['duo'] });
  assert.deepEqual(featureTargetIds(record, project, R.effects), ['iphone']);
  assert.deepEqual(R.targetStates(record, project), [{ target: 'iphone', state: 'portrait' }]);
  assert.deepEqual(excludedTargets(record, project, R.effects).map((t) => t.id), ['duo']);

  // Ready check counts only the enabled target states.
  const layoutCheck = R.readyCheck(record, project).find((l) => l.id === 'layout');
  assert.equal(layoutCheck.pass, true);
  assert.match(layoutCheck.detail, /on 1 device size$/);

  // Spec, .feature and brief drop the switched-off device from layouts and list it out of scope.
  const spec = renderSpec(record, project);
  assert.match(spec, /iPhone Duo.*not a target of this feature/);
  assert.doesNotMatch(spec, /duo\/closed/);
  assert.match(renderFeature(record, project), /iPhone Duo: not a target of this feature/);
  assert.match(renderBrief(record, project), /iPhone Duo \(not a target of this feature\)/);

  // Switching the device back on restores it cleanly.
  const { record: restored, log: log2 } = R.setTargets(record, ['iphone', 'duo'], eng, project);
  assert.deepEqual(log2.args.added, ['duo']);
  assert.equal(R.targetStates(restored, project).length, 3);
});

test('setTargets enforces at least one target, project targets only, seat rules, and hand-off lock', () => {
  assert.throws(() => R.setTargets(baseRecord, [], pm, project), /at least one target/);
  assert.throws(() => R.setTargets(baseRecord, ['ipad'], pm, project), /not a target this app ships to/);
  assert.throws(() => R.setTargets(baseRecord, ['iphone'], lead, project), /Leadership/);

  const handedOff = { ...structuredClone(baseRecord), handoff: { by: 'Maya', at: '2026-12-03T12:10:00Z', version: 'abc', accepted: null } };
  assert.throws(() => R.setTargets(handedOff, ['iphone'], pm, project), /locked once the slice is handed off/);
});

test('requestTarget logs an engineering pricing ask for an unshipped platform and groups targets cleanly', () => {
  const unshipped = unshippedDevices(project);
  assert.ok(unshipped.some((d) => d.id === 'ipad'));
  assert.ok(!unshipped.some((d) => d.id === 'iphone'));

  const groups = groupedFeatureTargets(baseRecord, project, R.effects);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].name, 'iOS');
  assert.deepEqual(groups[0].targets.map((t) => t.id), ['iphone', 'duo']);

  const { record, log } = R.requestTarget(baseRecord, 'ipad', pm, project);
  assert.equal(log.op, 'ask-target');
  assert.equal(log.args.target, 'ipad');
  assert.equal(record.targetRequests.length, 1);
  assert.equal(record.targetRequests[0].target, 'ipad');

  assert.throws(() => R.requestTarget(baseRecord, 'iphone', pm, project), /already a target of this project/);
});

// PL-117: the feature's own list wins over a facts answer about targets, and the facts answer says so.
test('a facts answer the feature\'s own targets override says it did not change them', () => {
  const answered = structuredClone(baseRecord);
  answered.facts.platforms.answer = 'iphone';
  // Without the feature's own list the answer narrows, and there is nothing to note.
  assert.deepEqual(featureTargetIds(answered, project, R.effects), ['iphone']);
  assert.equal(targetsAnswerNote(answered, project, R.effects, 'platforms'), null);

  // The feature names both devices: they stay, and the answer notes it changed nothing.
  const own = { ...answered, targets: ['iphone', 'duo'] };
  assert.deepEqual(featureTargetIds(own, project, R.effects), ['iphone', 'duo']);
  assert.equal(targetsAnswerNote(own, project, R.effects, 'platforms'), 'The answer “iPhone first” did not change this feature\'s devices. The devices picked for this feature win.');

  // The same devices as the answer: nothing to note.
  assert.equal(targetsAnswerNote({ ...answered, targets: ['iphone'] }, project, R.effects, 'platforms'), null);
});

// PL-171: when several facts set targets, each fact's note names its own answer, never the last fact's.
test('each fact\'s note on targets its feature\'s own devices override names that fact\'s own answer', () => {
  const two = structuredClone(baseRecord);
  two.facts.platforms.answer = 'iphone';
  two.stage.facts.facts.push({
    id: 'fold', kind: 'constraint', q: 'Does it need the open Duo?', found: 'Asked in the brief.', footing: 'stated', ref: 'brief.md',
    answers: [{ id: 'duo-only', label: 'Only the open Duo', detail: 'One device.', needs_eng: false, effects: [{ t: 'targets', keep: ['duo'] }] }],
    proposed: 'duo-only', why: 'The brief says so.',
  });
  two.facts.fold = { state: 'confirmed', answer: 'duo-only', by: 'Maya', at: pm.at };
  two.targets = ['iphone', 'duo'];
  const note = (label) => `The answer “${label}” did not change this feature's devices. The devices picked for this feature win.`;
  assert.equal(targetsAnswerNote(two, project, R.effects, 'platforms'), note('iPhone first'));
  assert.equal(targetsAnswerNote(two, project, R.effects, 'fold'), note('Only the open Duo'));
  // A fact with no answer about targets has nothing to note.
  assert.equal(targetsAnswerNote(two, project, R.effects, 'audience'), null);
  // A fact whose answer matches the feature's devices notes nothing, whatever another fact says.
  assert.equal(targetsAnswerNote({ ...two, targets: ['iphone'] }, project, R.effects, 'platforms'), null);
  assert.equal(targetsAnswerNote({ ...two, targets: ['iphone'] }, project, R.effects, 'fold'), note('Only the open Duo'));
});
