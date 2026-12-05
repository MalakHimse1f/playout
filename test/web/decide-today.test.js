// An option's details in Decide put what exists today beside what choosing it would change,
// with the file it was read from, or what is unknown when nothing was read.

import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

const core = new URL('../../src/core/', import.meta.url).href;
const hook = `export const resolve = (spec, context, next) => next(spec.startsWith('/core/') ? ${JSON.stringify(core)} + spec.slice(6) : spec, context);`;
register(`data:text/javascript,${encodeURIComponent(hook)}`);
if (!globalThis.document) globalThis.document = { addEventListener() {}, removeEventListener() {}, querySelector: () => null };

const { NO_CODE_SOURCE, todayAndChange } = await import('../../src/web/js/decide/words.js');

test('one option points to its code evidence and the other states what is unknown', () => {
  const read = todayAndChange({ today: 'A morning reminder.', today_ref: 'Sources/Reminders.swift', change: 'Adds an evening time.' });
  assert.deepEqual(read, { today: 'A morning reminder.', source: 'Sources/Reminders.swift', gap: null, change: 'Adds an evening time.' });
  const unread = todayAndChange({ today: 'Unknown whether reminders exist.', change: 'Adds a reminder at a chosen time.' });
  assert.equal(unread.source, null);
  assert.equal(unread.gap, NO_CODE_SOURCE);
  assert.equal(unread.today, 'Unknown whether reminders exist.');
});

test('own words and options written before today was asked show no such section', () => {
  assert.equal(todayAndChange({ own: true, today: 'x', change: 'y' }), null);
  assert.equal(todayAndChange({ then: 'A list.' }), null);
});
