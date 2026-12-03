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

test('a decision that changes no screen shows a small diagram', () => {
  assert.equal(picture(card('week-boundary', 'calendar')).type, 'diagram');
});

test('a line settled by convention and an open decision have no picture', () => {
  assert.equal(picture({ conv: true, s: { id: 'check-in' } }), null);
  assert.equal(picture({ open: true, d: decision('frequency') }), null);
});
