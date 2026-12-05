// The log in words, for every kind of line it can hold.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import test from 'node:test';

const core = new URL('../../src/core/', import.meta.url).href;
const hook = `export const resolve = (spec, context, next) => next(spec.startsWith('/core/') ? ${JSON.stringify(core)} + spec.slice(6) : spec, context);`;
register(`data:text/javascript,${encodeURIComponent(hook)}`);

globalThis.document ??= { addEventListener() {} };
const { isPoint, logWords } = await import('../../src/web/js/bar/words.js');
const record = JSON.parse(readFileSync(new URL('../core/fixtures/habit-record.json', import.meta.url)));

test('each line of the log reads as a sentence that names what it was about', () => {
  const say = (op, args) => logWords({ op, args, seat: 'product' }, record);
  const title = record.stage.decisions.decisions[0].title;
  const option = record.stage.decisions.decisions[0].options[1].name;
  assert.equal(say('choose', { decision: 'frequency', option: 'weekdays', undone: [] }), `Chose “${option}” for “${title}”`);
  assert.equal(say('set-slice', { decision: 'frequency', slice: 2, with: [] }), `Moved “${title}” to slice 2`);
  assert.equal(say('ask-exception', { over: 2 }), 'Asked engineering for an exception to the slice limit');
  assert.equal(say('ask-signoff', { decision: 'missed-day', option: 'grace', flag: 'data-model' }).startsWith('Requested sign-off for “'), true);
  const restored = say('restore', { point: { op: 'choose', args: { decision: 'frequency', option: 'weekdays' } } });
  assert.equal(restored, `Restored the point: Chose “${option}” for “${title}”`);
  assert.doesNotMatch(restored, /“[^”]*“|”[^“]*”/);
  assert.equal(say('set-targets', { targets: ['iphone'], added: [], removed: ['duo'] }), 'Removed iPhone Duo from this feature');
  assert.equal(say('set-targets', { targets: ['iphone', 'duo'], added: ['duo'], removed: [] }), 'Added iPhone Duo to this feature');
  assert.equal(say('ask-target', { target: 'ipad' }), 'Asked engineering to price adding iPad 11-inch');
  assert.equal(say('something-new', {}), 'something-new');
  assert.equal(say('deeper-estimate', { agents: 3, slice: 2, minutes: 40, wall: 18, tokens: 2_000_000 }), 'Estimated slice 2 from the code: about 40 min of agent time, about 18 min with 3 agents');
  assert.deepEqual(['choose', 'set-thin', 'comment', 'sign-off', 'write-own', 'clear-own', 'note-choice', 'estimate-own'].map((op) => isPoint({ op, args: {} })), [true, true, false, false, true, true, true, false]);
});

test('answers in own words and notes read as sentences too', () => {
  const say = (op, args) => logWords({ op, args, seat: 'product' }, record, { unit: 'd' });
  const title = record.stage.decisions.decisions[0].title;
  const option = record.stage.decisions.decisions[0].options[1].name;
  assert.equal(say('choose', { decision: 'frequency', option: 'weekdays', note: 'Fewer taps.', undone: [] }), `Chose “${option}” for “${title}”, noting “Fewer taps.”`);
  assert.equal(say('write-own', { decision: 'frequency', text: 'A ring fills toward the weekly goal.\nTap it for the days.', undone: [] }), `Answered “${title}” in own words: “A ring fills toward the weekly goal.”`);
  assert.equal(say('clear-own', { decision: 'frequency', text: 'x', chosen: true }), `Removed the answer in own words to “${title}”, so it is open again`);
  assert.equal(say('note-choice', { decision: 'frequency', option: 'weekdays', note: 'Fewer taps.' }), `Noted on “${option}” for “${title}”: “Fewer taps.”`);
  assert.equal(say('note-choice', { decision: 'frequency', option: 'weekdays', note: '' }), `Removed the note on “${title}”`);
  assert.match(say('estimate-own', { decision: 'frequency', n: 2, lo: 1.5, hi: 3 }), new RegExp(`^Estimated the answer in own words to “${title}” at 2`));
  // A line about an answer in own words names the words it was about, whatever they say now.
  assert.equal(say('reprice', { decision: 'frequency', option: '_own', n: 9, why: 'A custom ring.', words: 'Old words.\nMore.' }), 'Priced “Old words.” at 9 d: A custom ring.');
  assert.equal(say('choose', { decision: 'frequency', option: '_own', undone: [], words: 'Old words.' }), `Chose “Old words.” for “${title}”`);
});
