import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import { scopePicture } from '../../src/web/js/scope/picture-model.js';

const record = JSON.parse(readFileSync(new URL('../core/fixtures/habit-record.json', import.meta.url)));
const decision = (id) => R.allDecisions(record).find((d) => d.id === id);
const UNDER = { nav: { title: 'Today' }, body: [] };
// Stand-ins for the two helpers of decide/draw.js, which only a browser can load.
const draw = { drawnIn: () => ({ target: 'iphone', state: 'portrait' }), underFor: (_, screen) => (screen === 'today' ? UNDER : null) };
const card = (d, option, more = {}) => ({ d: decision(d), s: { id: d, option }, ...more });
const picture = (c) => scopePicture({ record, settings: {}, card: c, draw });

test('a card shows the wireframe of the option it ships, over the screen it is presented on', () => {
  const p = picture(card('frequency', 'weekdays'));
  assert.deepEqual([p.type, p.target, p.state], ['screen', 'iphone', 'portrait']);
  assert.deepEqual(p.screen, decision('frequency').options.find((o) => o.id === 'weekdays').wire);
  assert.deepEqual(p.under, UNDER);
});

test('the thin version and the full one waiting in slice 2 each show their own picture', () => {
  const thin = picture(card('history', 'week'));
  const full = picture(card('history', 'month', { full: true }));
  assert.equal(thin.under, null);
  assert.notDeepEqual(thin.screen, full.screen);
  assert.notEqual(thin.key, full.key);
  assert.equal(thin.key, picture(card('history', 'week')).key, 'the same card keeps its picture');
});

test('a decision that changes no screen draws its diagram from the chosen option', () => {
  const calendar = picture(card('week-boundary', 'calendar'));
  const rolling = picture(card('week-boundary', 'rolling'));
  const grace = picture(card('missed-day', 'grace'));
  const reset = picture(card('missed-day', 'reset'));

  assert.equal(calendar.type, 'diagram');
  assert.equal(grace.type, 'diagram');
  assert.equal(calendar.diagram.rule, 'Calendar week');
  assert.match(calendar.diagram.then, /Monday/);
  assert.deepEqual(calendar.diagram.states, []);
  assert.deepEqual(calendar.diagram.flags, []);

  assert.equal(grace.diagram.rule, 'One free miss');
  assert.match(grace.diagram.then, /keeps the streak/);
  assert.equal(grace.diagram.states.length, 1);
  assert.equal(grace.diagram.states[0].s, 'empty');
  assert.deepEqual(grace.diagram.flags, ['data-model']);

  assert.equal(reset.diagram.rule, 'Streak resets');
  assert.deepEqual(reset.diagram.flags, []);

  assert.notEqual(calendar.key, grace.key);
  assert.notEqual(calendar.key, rolling.key);
  assert.notEqual(grace.key, reset.key);
  assert.notDeepEqual(calendar.diagram, grace.diagram);
  assert.notDeepEqual(grace.diagram, reset.diagram);
});

test('a line settled by convention and an open decision have no picture', () => {
  assert.equal(picture({ conv: true, s: { id: 'check-in' } }), null);
  assert.equal(picture({ open: true, d: decision('frequency') }), null);
});
