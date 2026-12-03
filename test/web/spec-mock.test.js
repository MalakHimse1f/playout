import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import { createClock } from '../../src/web/js/spec/mock-clock.js';
import { mockSteps } from '../../src/web/js/spec/mock-model.js';

const load = () => JSON.parse(readFileSync(new URL('../core/fixtures/habit-record.json', import.meta.url)));
const viewOf = (record) => ({ record, has: { decisions: Boolean(record.stage.decisions) }, decisions: R.allDecisions(record), path: R.path(record), scenarios: { 1: R.scenarios(record, 1) } });
const PHONE = { target: 'iphone', state: 'portrait' };
// Stand-ins for the two helpers of decide/draw.js, which only a browser can load.
const draw = (covering = () => null) => ({
  drawnIn: () => PHONE,
  underFor: (record, screen) => {
    for (const d of R.allDecisions(record)) {
      if (d.screen !== screen) continue;
      const o = d.options.find((x) => x.id === (record.choices[d.id]?.option ?? d.proposed));
      if (o?.wire && !o.wire.over) return o.wire;
    }
    return null;
  },
  covering,
});
const stepsOf = (record, covering) => mockSteps({ view: viewOf(record), settings: {}, draw: draw(covering) });
const step = (steps, id) => steps.find((s) => s.id === id);
const option = (record, d, o) => R.allDecisions(record).find((x) => x.id === d).options.find((x) => x.id === o);

test('the mock plays slice 1 in the order of the spec, each scenario with its Given, When and Then', () => {
  const record = load();
  const steps = stepsOf(record);
  const slice = R.scenarios(record, 1);
  assert.deepEqual(steps.map((s) => [s.n, s.id, s.then]), slice.map((s, i) => [i + 1, s.id, s.then]));
  assert.deepEqual([steps[0].given, steps[0].when], [slice[0].given, slice[0].when]);
});

test('a sheet presented over a screen starts from that screen and then arrives over it', () => {
  const record = load();
  const s = step(stepsOf(record), 'frequency');
  const wire = option(record, 'frequency', record.choices.frequency.option).wire;
  assert.equal(s.picture.type, 'screen');
  assert.deepEqual([s.picture.target, s.picture.state], ['iphone', 'portrait']);
  assert.deepEqual(s.picture.after.screen, wire);
  assert.deepEqual(s.picture.after.under, draw().underFor(record, 'today'));
  assert.deepEqual(s.picture.before.screen, draw().underFor(record, 'today'));
});

test('a screen drawn for the first time starts empty, with its bars already there', () => {
  const record = load();
  const s = step(stepsOf(record), 'history');
  const wire = option(record, 'history', record.choices.history.option).wire;
  assert.deepEqual(s.picture.after.screen, wire);
  assert.deepEqual(s.picture.before.screen.body, []);
  assert.deepEqual(s.picture.before.screen.nav, wire.nav);
});

test('a scenario with no wireframe of its own plays on the layout screen that shows it, else as a diagram', () => {
  const record = load();
  const rule = step(stepsOf(record), 'week-boundary');
  assert.deepEqual([rule.picture.type, rule.rule], ['diagram', option(record, 'week-boundary', record.choices['week-boundary'].option).name]);
  assert.equal(step(stepsOf(record), 'check-in').rule, 'By convention');
  const shown = { target: 'iphone', state: 'portrait', screen: { nav: { title: 'Today' }, body: [] }, under: null };
  const s = step(stepsOf(record, (id) => (id === 'week-boundary' ? shown : null)), 'week-boundary');
  assert.deepEqual([s.picture.type, s.picture.after.screen, s.picture.before.screen], ['screen', shown.screen, shown.screen]);
});

test('a line settled by convention plays on its screen as it is, and without a screen as a diagram', () => {
  const record = load();
  const s = step(stepsOf(record), 'check-in');
  assert.equal(s.kind, 'settled');
  assert.equal(s.picture.type, 'screen');
  assert.deepEqual(s.picture.before, s.picture.after);
  record.stage.decisions.settled[0].screen = 'nowhere';
  assert.equal(step(stepsOf(record), 'check-in').picture.type, 'diagram');
});

test('before the decisions are drawn there is nothing to play', () => {
  const record = load();
  record.stage.decisions = null;
  record.choices = {};
  assert.deepEqual(stepsOf(record), []);
});

const TIMES = { whenAt: 100, thenAt: 200, len: 500 };

test('a step runs Given, then When, then Then, and the next one follows until the end', () => {
  const clock = createClock({ count: 2, ...TIMES });
  assert.deepEqual([clock.at().i, clock.at().beat, clock.at().playing], [0, 'given', false]);
  clock.tick(400);
  assert.equal(clock.at().beat, 'given', 'nothing moves until it is played');
  clock.play();
  clock.tick(100);
  assert.equal(clock.at().beat, 'when');
  clock.tick(100);
  assert.deepEqual([clock.at().beat, clock.at().progress], ['then', 0.4]);
  clock.tick(300);
  assert.deepEqual([clock.at().i, clock.at().beat], [1, 'given']);
  clock.tick(500);
  assert.deepEqual([clock.at().i, clock.at().beat, clock.at().playing, clock.at().progress], [1, 'then', false, 1]);
  clock.play();
  assert.deepEqual([clock.at().i, clock.at().beat, clock.at().playing], [0, 'given', true], 'play at the end starts over');
});

test('stepping while paused plays that scenario through to its Then and holds there', () => {
  const clock = createClock({ count: 3, ...TIMES });
  clock.next();
  assert.deepEqual([clock.at().i, clock.at().beat, clock.at().playing, clock.at().running], [1, 'given', false, true]);
  clock.tick(200);
  assert.equal(clock.at().beat, 'then');
  clock.tick(1000);
  assert.deepEqual([clock.at().i, clock.at().beat, clock.at().running], [1, 'then', false]);
  clock.prev();
  clock.prev();
  assert.equal(clock.at().i, 0, 'it stops at the first');
  clock.go(99);
  assert.equal(clock.at().i, 2, 'and at the last');
});

test('stepping while playing keeps playing, and pausing stops where it is', () => {
  const clock = createClock({ count: 3, ...TIMES });
  clock.play();
  clock.next();
  assert.deepEqual([clock.at().i, clock.at().playing], [1, true]);
  clock.tick(150);
  clock.toggle();
  clock.tick(1000);
  assert.deepEqual([clock.at().i, clock.at().beat, clock.at().playing, clock.at().running], [1, 'when', false, false]);
});

test('with motion reduced a step shows its Then at once and nothing runs on its own', () => {
  const clock = createClock({ count: 3, ...TIMES });
  clock.go(1, { still: true });
  assert.deepEqual([clock.at().i, clock.at().beat, clock.at().running], [1, 'then', false]);
});

test('a shorter slice keeps the clock on a step that exists', () => {
  const clock = createClock({ count: 3, ...TIMES });
  clock.go(2, { still: true });
  clock.resize(2);
  assert.equal(clock.at().i, 1);
  clock.resize(0);
  assert.deepEqual([clock.at().i, clock.at().running], [0, false]);
});
