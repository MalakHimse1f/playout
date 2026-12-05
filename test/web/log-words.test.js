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

test('proposing and accepting a visual direction reads in plain words, not op names', async () => {
  const R = await import('../../src/core/record.js');
  const at = '2026-12-05T09:00:00Z';
  const early = structuredClone(record);
  early.stage.ground = { ...early.stage.ground, visual: 'early' };
  const directions = JSON.parse(readFileSync(new URL('../core/fixtures/visual-directions.json', import.meta.url)));
  const proposed = R.setVisual(early, directions, { by: 'agent', seat: 'agent', at });
  const [first, second] = directions.options;
  const accepted = R.reviewVisual(proposed.record, first.id, 'accepted', { by: 'Lane', seat: 'product', at });
  const rejected = R.reviewVisual(accepted.record, second.id, 'rejected', { by: 'Lane', seat: 'product', at });
  const cleared = R.reviewVisual(rejected.record, second.id, 'clear', { by: 'Lane', seat: 'product', at });
  const final = cleared.record;
  const lines = [{ op: 'run', args: { stage: 'visual', ok: true } }, proposed.log, accepted.log, rejected.log, cleared.log];
  assert.deepEqual(lines.map((line) => logWords(line, final)), [
    'Ran visual directions',
    `Proposed ${directions.options.length} visual directions`,
    `Accepted the visual direction “${first.name}”`,
    `Rejected the visual direction “${second.name}”`,
    `Took back the verdict on the visual direction “${second.name}”`,
  ]);
});

test('a link to a backlog question is said in words, drafted or by hand (PL-109)', () => {
  const [d] = record.stage.decisions.decisions;
  const say = (op, args) => logWords({ op, args, seat: 'product' }, record);
  assert.equal(say('link-decision', { decision: d.id, link: { item: 'SS-040', decision: 'D-03' } }), `Linked “${d.title}” to SS-040 D-03`);
  assert.equal(say('link-decision', { decision: d.id, link: null }), `Unlinked “${d.title}” from its backlog question`);
  assert.equal(say('stage', { stage: 'decisions', linked: [{ decision: d.id, file: 'D-03' }] }), `Wrote the decisions, linking “${d.title}” to D-03`);
  assert.equal(say('stage', { stage: 'decisions', dropped: [{ decision: 'gone', file: 'D-04' }] }), 'Wrote the decisions, the link to D-04 went with a decision no longer drafted');
});

// Every op a feature log line is written with, read from the source so a new op cannot slip through unworded.
const SOURCES = ['src/core', 'src/server'];
const OP = /operate\([\w.]+, who, '([\w-]+)'|seat: [\w.']+, op: '([\w-]+)'/g;
// ponytail: known gaps, each a backlog candidate. Word one, then drop it here; the test fails until you do.
const UNWORDED = ['add-ask-proposal', 'answer-target-support', 'assign-engineering-ref', 'change-concept', 'change-discovery', 'defer-fact',
  'describe-outcome', 'engineering-build-stop', 'flag-engineering-question', 'full-path', 'keep-ask-proposal', 'link', 'measureLayout', 'migrate',
  'profile-correction-applied', 'resolve-engineering-ref', 'resolve-engineering-stop', 'set-surface-content'];

test('every op a log line is written with has wording, apart from the listed gaps', async () => {
  const { readdirSync } = await import('node:fs');
  const root = new URL('../../', import.meta.url);
  const ops = new Set();
  for (const dir of SOURCES) {
    for (const file of readdirSync(new URL(dir, root), { recursive: true }).filter((f) => f.endsWith('.js'))) {
      for (const m of readFileSync(new URL(`${dir}/${file}`, root), 'utf8').matchAll(OP)) ops.add(m[1] ?? m[2]);
    }
  }
  assert.ok(ops.has('visual') && ops.has('choose'), 'the scan finds ops');
  // The fallback returns the op itself and cannot throw, so a throw on empty args still means the op has wording.
  const raw = (op) => { try { return logWords({ op, args: {} }, record) === op; } catch { return false; } };
  assert.deepEqual([...ops].filter(raw).sort(), UNWORDED);
});
