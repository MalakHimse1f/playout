import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import { BEATS, createClock } from '../../src/web/js/spec/mock-clock.js';
import { fits, mockSteps, underIn } from '../../src/web/js/spec/mock-model.js';

const load = () => JSON.parse(readFileSync(new URL('../core/fixtures/habit-record.json', import.meta.url)));
const viewOf = (record) => ({ record, has: { decisions: Boolean(record.stage.decisions) }, decisions: R.allDecisions(record), path: R.path(record), scenarios: { 1: R.scenarios(record, 1) } });
const PHONE = { target: 'iphone', state: 'portrait' };
const OPEN = { target: 'duo', state: 'open-landscape' };
const CLOSED = { target: 'duo', state: 'closed' };
// A stand-in for drawnIn of decide/draw.js, which only a browser can load.
const draw = (covering = () => null) => ({
  drawnIn: (d) => {
    const [target, state] = String(d?.drawn_in ?? '').split('/');
    return target && state ? { target, state } : PHONE;
  },
  covering,
});
const stepsOf = (record, covering, on = PHONE) => mockSteps({ view: viewOf(record), settings: {}, draw: draw(covering), on });
const step = (steps, id) => steps.find((s) => s.id === id);
const option = (record, d, o) => R.allDecisions(record).find((x) => x.id === d).options.find((x) => x.id === o);
const chosenWire = (record, d) => option(record, d, record.choices[d].option).wire;

/** The habit record with two more decisions on Today: one drawn for the open Duo in two panes, then one for the phone. */
function withDuo() {
  const record = load();
  const list = record.stage.decisions.decisions;
  const at = list.findIndex((d) => d.id === 'avoid-logging');
  const base = list[at];
  const panes = { panes: [{ nav: { title: 'To do' }, body: [] }, { nav: { title: 'To avoid' }, body: [] }] };
  const duo = { ...structuredClone(base), id: 'open-duo', title: 'What the open Duo shows', drawn_in: 'duo/open-landscape',
    options: base.options.map((o, i) => ({ ...structuredClone(o), id: `duo-${i}`, wire: panes })) };
  const later = { ...structuredClone(base), id: 'past-days', title: 'Fixing a forgotten day',
    options: base.options.map((o, i) => ({ ...structuredClone(o), id: `past-${i}`, wire: { nav: { title: 'Today' }, body: [{ t: 'text', text: `past ${i}` }] } })) };
  list.splice(at + 1, 0, duo, later);
  record.choices['open-duo'] = { option: 'duo-0', by: 'Lane', at: '2026-12-03T10:06:00Z' };
  record.choices['past-days'] = { option: 'past-0', by: 'Lane', at: '2026-12-03T10:07:00Z' };
  return record;
}

test('the mock shows slice 1 in the order of the spec, each scenario with its Given, When and Then', () => {
  const record = load();
  const steps = stepsOf(record);
  const slice = R.scenarios(record, 1);
  assert.deepEqual(steps.map((s) => [s.n, s.id, s.then]), slice.map((s, i) => [i + 1, s.id, s.then]));
  assert.deepEqual([steps[0].given, steps[0].when], [slice[0].given, slice[0].when]);
});

test('a wireframe is only drawn on a device it fits', () => {
  const phone = { nav: { title: 'Today' }, body: [] };
  const split = { panes: [{ body: [] }, { body: [] }] };
  assert.equal(fits(phone, PHONE, PHONE), true);
  assert.equal(fits(phone, PHONE, CLOSED), true, 'a phone drawing fits the closed Duo, a screen of the same size class');
  assert.equal(fits(phone, PHONE, OPEN), false, 'but not the open one');
  assert.equal(fits(phone, OPEN, PHONE), false, 'and a drawing for the open Duo fits nothing smaller');
  assert.equal(fits(split, OPEN, OPEN), true, 'in its own pose a drawing always fits');
  assert.equal(fits(split, OPEN, PHONE), false, 'a two-pane drawing never goes on an iPhone');
  assert.equal(fits(split, OPEN, CLOSED), false);
  assert.equal(fits(phone, PHONE, { target: 'duo', state: 'book' }), false, 'nor a one-screen drawing on two screens');
  assert.equal(fits(phone, PHONE, { target: 'nowhere', state: 'x' }), false);
});

test('an iPhone is never drawn split: a screen drawn in two panes for the open Duo is not the Given on a phone', () => {
  const record = withDuo();
  const onPhone = step(stepsOf(record, () => null, PHONE), 'past-days');
  assert.deepEqual([onPhone.picture.type, onPhone.picture.target, onPhone.picture.state], ['screen', 'iphone', 'portrait']);
  assert.deepEqual(onPhone.picture.before.screen, chosenWire(record, 'avoid-logging'), 'the Given stands on the phone drawing of Today');
  assert.ok(!onPhone.picture.before.screen.panes && !onPhone.picture.after.screen.panes);
  // on the open Duo the phone drawing does not fit, so the Layout screen for the open Duo stands in
  const laid = { target: 'duo', state: 'open-landscape', screen: { panes: [{ body: [] }, { body: [] }] }, under: null };
  const onOpen = step(stepsOf(record, (id, on) => (id === 'past-days' && on.state === 'open-landscape' ? laid : null), OPEN), 'past-days');
  assert.deepEqual([onOpen.picture.type, onOpen.picture.after.screen, onOpen.picture.laidOut], ['screen', laid.screen, true]);
});

test('a scenario decided for the open Duo shows its two panes there, and elsewhere its Layout screen or where it was drawn', () => {
  const record = withDuo();
  const open = step(stepsOf(record, () => null, OPEN), 'open-duo');
  assert.deepEqual([open.picture.type, open.picture.target, open.picture.state], ['screen', 'duo', 'open-landscape']);
  assert.deepEqual(open.picture.after.screen, chosenWire(record, 'open-duo'));
  assert.deepEqual(open.drawn, OPEN);
  const away = step(stepsOf(record, () => null, PHONE), 'open-duo');
  assert.deepEqual(away.picture, { type: 'elsewhere', target: 'duo', state: 'open-landscape' });
  const laid = { target: 'iphone', state: 'portrait', screen: { nav: { title: 'Today' }, body: [] }, under: null };
  const stood = step(stepsOf(record, (id) => (id === 'open-duo' ? laid : null), PHONE), 'open-duo');
  assert.deepEqual([stood.picture.type, stood.picture.before.screen, stood.picture.laidOut], ['screen', laid.screen, true]);
});

test('a sheet presented over a screen starts from that screen and then arrives over it', () => {
  const record = load();
  const s = step(stepsOf(record), 'frequency');
  const today = chosenWire(record, 'avoid-logging');
  assert.equal(s.picture.type, 'screen');
  assert.deepEqual([s.picture.target, s.picture.state], ['iphone', 'portrait']);
  assert.deepEqual(s.picture.after.screen, chosenWire(record, 'frequency'));
  assert.deepEqual(s.picture.after.under, today);
  assert.deepEqual(s.picture.before.screen, today);
});

test('a phone drawing is shown on the closed Duo as it is', () => {
  const record = load();
  const s = step(stepsOf(record, () => null, CLOSED), 'avoid-logging');
  assert.deepEqual([s.picture.type, s.picture.target, s.picture.state], ['screen', 'duo', 'closed']);
  assert.deepEqual(s.picture.after.screen, chosenWire(record, 'avoid-logging'));
  assert.equal(s.picture.laidOut, undefined);
});

test('a pose-specific Layout drawer wins over a compatible Decide drawing and starts closed', () => {
  const record = load();
  const base = { nav: { title: 'Threads' }, body: [{ t: 'text', text: 'Current conversation' }] };
  const screen = { ...base, sheet: { title: 'Thread list', edge: 'left' } };
  const shown = { ...CLOSED, screen, under: null };
  const s = step(stepsOf(record, (id) => (id === 'avoid-logging' ? shown : null), CLOSED), 'avoid-logging');
  assert.equal(s.picture.laidOut, true);
  assert.equal(s.picture.after.screen.sheet.edge, 'left');
  assert.equal(s.picture.before.screen.sheet, undefined);
  assert.deepEqual(s.picture.before.screen.body, base.body);

  const explicit = { screen: { nav: { title: 'Existing conversation' }, body: [] }, under: null };
  shown.before = explicit;
  assert.deepEqual(step(stepsOf(record, () => shown, CLOSED), 'avoid-logging').picture.before, explicit);
});

test('a screen drawn for the first time starts empty, with its bars already there', () => {
  const record = load();
  const s = step(stepsOf(record), 'history');
  const wire = chosenWire(record, 'history');
  assert.deepEqual(s.picture.after.screen, wire);
  assert.deepEqual(s.picture.before.screen.body, []);
  assert.deepEqual(s.picture.before.screen.nav, wire.nav);
});

test('a scenario with no wireframe of its own is shown on the layout screen that shows it, else as a diagram', () => {
  const record = load();
  const rule = step(stepsOf(record), 'week-boundary');
  assert.deepEqual([rule.picture.type, rule.rule, rule.drawn], ['diagram', option(record, 'week-boundary', record.choices['week-boundary'].option).name, null]);
  assert.equal(step(stepsOf(record), 'check-in').rule, 'By convention');
  const shown = { target: 'iphone', state: 'portrait', screen: { nav: { title: 'Today' }, body: [] }, under: null };
  const s = step(stepsOf(record, (id) => (id === 'week-boundary' ? shown : null)), 'week-boundary');
  assert.deepEqual([s.picture.type, s.picture.after.screen, s.picture.before.screen, s.picture.laidOut], ['screen', shown.screen, shown.screen, undefined]);
});

test('a line settled by convention is shown on its screen as it is, and without a screen as a diagram', () => {
  const record = load();
  const s = step(stepsOf(record), 'check-in');
  assert.equal(s.kind, 'settled');
  assert.equal(s.picture.type, 'screen');
  assert.deepEqual(s.picture.before, s.picture.after);
  record.stage.decisions.settled[0].screen = 'nowhere';
  assert.equal(step(stepsOf(record), 'check-in').picture.type, 'diagram');
});

test('before the decisions are drawn there is nothing to show', () => {
  const record = load();
  record.stage.decisions = null;
  record.choices = {};
  assert.deepEqual(stepsOf(record), []);
});

const DWELL = { given: 100, when: 100, then: 200 };
const where = (clock) => `${clock.at().i}:${clock.at().beat}`;

test('each scenario is three slides, Given, When and Then, and Play walks them in order to the last', () => {
  assert.deepEqual(BEATS, ['given', 'when', 'then']);
  const clock = createClock({ count: 2, dwell: DWELL });
  assert.deepEqual([where(clock), clock.at().playing, clock.at().slides], ['0:given', false, 6]);
  clock.tick(1000);
  assert.equal(where(clock), '0:given', 'nothing moves until it is played');
  clock.play();
  const seen = [where(clock)];
  for (let t = 0; t < 40; t++) if (clock.tick(50)) seen.push(where(clock));
  assert.deepEqual(seen, ['0:given', '0:when', '0:then', '1:given', '1:when', '1:then']);
  assert.equal(clock.at().playing, false, 'it stops on the last slide');
  clock.play();
  assert.deepEqual([where(clock), clock.at().playing], ['0:given', true], 'Play on the last slide starts over');
});

test('Given, When or Then can be picked, which stops playing', () => {
  const clock = createClock({ count: 3, dwell: DWELL });
  clock.play();
  clock.go(1, 'then');
  assert.deepEqual([where(clock), clock.at().playing], ['1:then', false]);
  clock.go(2, 'given');
  assert.equal(where(clock), '2:given');
  clock.go(0, 'when');
  assert.equal(where(clock), '0:when');
  clock.go(99);
  assert.equal(where(clock), '2:given', 'a scenario past the end is the last');
  clock.tick(5000);
  assert.equal(where(clock), '2:given', 'a picked slide stays');
});

test('next and back step one slide, across scenarios, and stop at the ends', () => {
  const clock = createClock({ count: 2, dwell: DWELL });
  clock.prev();
  assert.equal(where(clock), '0:given');
  clock.next(); clock.next(); clock.next();
  assert.equal(where(clock), '1:given');
  clock.prev();
  assert.equal(where(clock), '0:then');
  for (let k = 0; k < 9; k++) clock.next();
  assert.equal(where(clock), '1:then');
  clock.play();
  clock.next();
  assert.equal(clock.at().playing, false, 'stepping stops playing');
});

test('a shorter slice keeps the clock on a slide that exists', () => {
  const clock = createClock({ count: 3, dwell: DWELL });
  clock.go(2, 'then');
  clock.resize(2);
  assert.equal(where(clock), '1:given');
  clock.resize(0);
  assert.deepEqual([where(clock), clock.at().playing], ['0:given', false]);
  clock.play();
  assert.equal(clock.at().playing, false, 'nothing plays with nothing to show');
});

test('the screen behind a sheet comes from a drawing that fits the device, whichever decision is listed first', () => {
  const record = withDuo();
  const list = record.stage.decisions.decisions;
  const duo = list.find((d) => d.id === 'open-duo');
  list.splice(list.indexOf(duo), 1);
  list.unshift(duo);
  const behind = underIn(record, duo.screen, PHONE, {}, draw());
  assert.ok(behind && !behind.panes, 'an iPhone never gets the open Duo panes behind a sheet');
  assert.deepEqual(underIn(record, duo.screen, OPEN, {}, draw()), chosenWire(record, 'open-duo'));
});
