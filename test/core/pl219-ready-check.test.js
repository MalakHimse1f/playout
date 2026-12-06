// PL-219: the ready check does not skip a requested screen, holds the slice on an assumption that changes the build
// until an owner decides it, turns unsupported evidence into an assumption, and backlog.json says "ready to hand off"
// only once acceptance is set.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import { holdUnsupportedClaims } from '../../src/core/evidence.js';
import { renderBacklog, renderOrder, renderSpec } from '../../src/core/render.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));
const project = () => load('habit-project');
const product = { by: 'Lane', seat: 'product', at: '2026-12-06T08:00:00Z' };
const line = (record, id) => R.readyCheck(record, project()).find((l) => l.id === id);

// Every scenario of slice 1 is system work: no decision is a screen and no settled line is behavior.
function systemOnly(brief) {
  const r = load('habit-record');
  r.brief.text = brief;
  for (const d of r.stage.decisions.decisions) d.kind = 'system';
  r.stage.decisions.settled = r.stage.decisions.settled.filter((s) => !s.then);
  return r;
}

const MIDNIGHT = 'Assumed (changes the build): an unmarked today keeps yesterday\'s streak until midnight.';
const withMidnight = () => {
  const r = load('habit-record');
  r.stage.decisions.notes = [...r.stage.decisions.notes, MIDNIGHT];
  return r;
};

test('a requested screen is not skipped: a system-only slice with drawings gets scenario and state coverage', () => {
  const r = systemOnly('# Habit streak\n\nA streak screen that shows how many days in a row a habit was kept.');
  assert.ok(R.scenarios(r, 1).every((s) => s.kind === 'system'));
  assert.ok(r.stage.layout.screens.length > 0);
  const passing = line(r, 'layout');
  assert.notEqual(passing.detail, 'No screen in this slice');
  assert.match(passing.detail, /screens? on \d+ device sizes?/);
  // Coverage is really checked: a scenario that sits on no screen fails the line.
  for (const screen of r.stage.layout.screens) screen.scenarios = screen.scenarios.filter((id) => id !== 'week-boundary');
  const failing = line(r, 'layout');
  assert.equal(failing.pass, false);
  assert.match(failing.detail, /is on no screen/);
  assert.doesNotMatch(failing.detail, /No screen in this slice/);
});

test('a truly screenless slice still passes with "No screen in this slice"', () => {
  const brief = '# Nightly recount\n\nRecount every streak overnight. No screen changes and no new page.';
  assert.equal(R.briefAsksForScreen(brief), false);
  assert.equal(R.briefAsksForScreen('Show the streak on the Today screen.'), true);
  const r = systemOnly(brief);
  delete r.stage.layout;
  const l = line(r, 'layout');
  assert.equal(l.pass, true);
  assert.equal(l.detail, 'No screen in this slice');
});

test('an assumption that changes the build holds the slice and is named', () => {
  const r = withMidnight();
  const held = R.heldAssumptions(r);
  assert.equal(held.length, 1);
  assert.equal(held[0].changesBuild, true);
  const l = line(r, 'assumptions');
  assert.equal(l.pass, false);
  assert.match(l.detail, /unmarked today keeps yesterday's streak until midnight/);
  // One that does not change the build still passes and stays listed for engineering.
  const plain = load('habit-record');
  plain.stage.decisions.notes = ['Assumed a habit name is at most 40 characters.'];
  assert.equal(line(plain, 'assumptions').pass, true);
  assert.ok(R.assumptions(plain).some((a) => a.text.startsWith('Assumed a habit name') && !a.changesBuild));
  // Records written before the flag existed: an unmarked assumption does not change the build.
  assert.equal(line(load('habit-record'), 'assumptions').pass, true);
});

test('an accepted default is shown with its owner in the hand-off, and the ready check passes', () => {
  const r = withMidnight();
  const [held] = R.heldAssumptions(r);
  const accepted = R.decideAssumption(r, held.key, 'accept', null, product).record;
  assert.deepEqual(R.readyCheck(accepted, project()).filter((l) => !l.pass), []);
  assert.equal(R.heldAssumptions(accepted).length, 0);
  const spec = renderSpec(accepted, project());
  assert.match(spec, /unmarked today keeps yesterday's streak until midnight\. Accepted as the default by Lane \(product\)\./);
  assert.ok(renderBacklog(accepted, project()).for_engineering_to_confirm.some((t) => /Accepted as the default by Lane \(product\)/.test(t)));
  // The hand-off goes through with it.
  assert.ok(R.handOff(accepted, product, project()).record.handoff);
  // An answer replaces the default and is listed with its owner too.
  const answered = R.decideAssumption(r, held.key, 'answer', 'The streak resets at midnight.', product).record;
  assert.match(renderSpec(answered, project()), /Answered by Lane \(product\): The streak resets at midnight\./);
  assert.notEqual(R.specVersion(answered), R.specVersion(r));
  assert.throws(() => R.decideAssumption(r, held.key, 'accept', null, { ...product, seat: 'agent' }), /decides an assumption/);
});

test('unsupported evidence becomes an assumption instead of a fact', () => {
  const r = load('habit-record');
  const [screen] = r.stage.layout.screens;
  const pose = screen.states[0];
  pose.based_on = 'streak';
  r.stage.ground.existing_screens = [{
    id: 'streak', name: 'Streak', layout: 'The streak count sits above a week strip.', footing: 'read', ref: 'PROJECT.md',
    poses: [`${pose.target}/${pose.state}`],
  }];
  const files = { 'PROJECT.md': '# Project\n\nDescribe your project here: who it is for and what it does.\n' };
  r.stage.ground = holdUnsupportedClaims(r.stage.ground, (file) => files[file] ?? null);
  const claim = r.stage.ground.existing_screens[0];
  assert.equal(claim.footing, 'assumed');
  assert.match(claim.unsupported, /PROJECT\.md does not mention streak/);
  const listed = R.assumptions(r).find((a) => a.kind === 'screen');
  assert.ok(listed, 'listed with the other assumptions');
  assert.match(listed.text, /^Streak: /);
  const order = r.stage.plan.orders.find((o) => o.screens.includes(screen.id));
  const text = renderOrder(r, project(), order.id);
  assert.match(text, /Existing: Streak \(assumed\)/);
  assert.doesNotMatch(text, /Existing: Streak \(read\)/);
  // Evidence that says it stays a fact.
  const read = holdUnsupportedClaims({ existing_screens: [{ ...claim, footing: 'read', unsupported: undefined }] },
    () => 'The Streak screen shows the current streak.');
  assert.equal(read.existing_screens[0].footing, 'read');
});

test('backlog status follows acceptance: a passed ready check with acceptance unset is not "ready to hand off"', () => {
  const r = load('habit-record');
  const unset = project();
  delete unset.playbook.acceptance;
  assert.ok(R.readyCheck(r, unset).every((l) => l.pass));
  const status = renderBacklog(r, unset).slice.status;
  assert.notEqual(status, 'ready to hand off');
  assert.equal(status, 'acceptance not set');
  assert.equal(renderBacklog(r, project()).slice.status, 'ready to hand off');
});

test('the screen-word guess honours the negations it names, and a screen reader is not a screen', () => {
  for (const brief of ['Recount overnight, without a new page.', 'No screens or pages change.', 'Without any new screen.', 'Works with screen readers and needs no screen.']) {
    assert.equal(R.briefAsksForScreen(brief), false, brief);
  }
  for (const brief of ['A streak screen.', 'No sync; show it on a new page.', 'Add a settings tab.', 'The form asks for a name.']) {
    assert.equal(R.briefAsksForScreen(brief), true, brief);
  }
});

test('a slice handed off before the change is not pulled back by the screen guess', () => {
  const r = systemOnly('# Habit streak\n\nA streak screen that shows how many days in a row a habit was kept.');
  delete r.stage.layout;
  r.handoff = { by: 'Lane', at: '2026-11-01T08:00:00Z', version: R.specVersion(r), accepted: null };
  const l = line(r, 'layout');
  assert.equal(l.pass, true);
  assert.equal(l.detail, 'No screen in this slice');
});
