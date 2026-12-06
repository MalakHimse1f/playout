// PL-182: the concepts canvas's model: tabs, swatches, and the spec entry for each data-el.
import assert from 'node:assert/strict';
import test from 'node:test';

import { SCREEN_SANDBOX, showTabs, specFor, swatches, tabLabel } from '../../src/web/js/concepts/model.js';

const concepts = (n) => Array.from({ length: n }, (_, i) => ({ n: i + 1, name: ['Runway', 'Daybook', 'What-if'][i] }));

test('one tab per concept, and no tab bar for a single concept', () => {
  assert.equal(showTabs(concepts(3)), true);
  assert.deepEqual(concepts(3).map(tabLabel), ['1 · Runway', '2 · Daybook', '3 · What-if']);
  assert.equal(showTabs(concepts(1)), false);
});

test('screens are sandboxed without allow-same-origin', () => {
  assert.equal(SCREEN_SANDBOX.split(/\s+/).includes('allow-same-origin'), false);
});

test('a direction shows up to four of its colors', () => {
  assert.deepEqual(swatches({ font: 'Inter', bg: '#FAF8F4', ink: '#1C1B19', accent: 'oklch(0.6 0.1 150)', warn: '#c0392b', line: '#e5e1da' }).map((s) => s.name), ['bg', 'ink', 'accent', 'warn']);
  assert.deepEqual(swatches([{ name: 'bg', value: '#fff' }, { name: 'gap', value: 8 }]), [{ name: 'bg', value: '#fff' }]);
});

const SPEC = `# Runway spec

## Ledger (ledger)

The day-by-day list of money in and out.

### balance-today
Ending balance for today. Tap: day detail.
- Empty: "$0.00"

### ledger-row
One transaction.

## Add purchase

- \`amount-field\`: The amount, in dollars.
  Required.
- **save-button** — Saves and goes back.
`;

test('the spec of a screen has an entry for each of its elements, in order', () => {
  const screens = [{ id: 'ledger', title: 'Ledger' }, { id: 'add', title: 'Add purchase' }];
  const ledger = specFor(SPEC, screens[0], screens);
  assert.equal(ledger.intro, 'The day-by-day list of money in and out.');
  assert.deepEqual(ledger.entries.map((e) => e.id), ['balance-today', 'ledger-row']);
  assert.match(ledger.entries[0].text, /^Ending balance for today\. Tap: day detail\.\n- Empty/);
  const add = specFor(SPEC, screens[1], screens);
  assert.deepEqual(add.entries, [{ id: 'amount-field', text: 'The amount, in dollars.\nRequired.' }, { id: 'save-button', text: 'Saves and goes back.' }]);
  assert.deepEqual(specFor(SPEC, { id: 'gone', title: 'Gone' }, [...screens, { id: 'gone', title: 'Gone' }]).entries, [], 'a screen the spec does not name has no entries');
});

test('a spec whose headings name no screen is read in screen order', () => {
  const screens = [{ id: 'a', title: 'First' }, { id: 'b', title: 'Second' }];
  assert.deepEqual(specFor('## One\n### x\nX.\n## Two\n### y\nY.', screens[1], screens).entries.map((e) => e.id), ['y']);
});

// PL-185: the working prototype.
import { APP_SANDBOX, appRun, screenOf } from '../../src/web/js/concepts/model.js';

test('the working prototype runs its scripts and forms, still without allow-same-origin, top navigation or popups', () => {
  assert.deepEqual(APP_SANDBOX.split(/\s+/), ['allow-scripts', 'allow-forms']);
});

test('a tap in the prototype shows the spec of the screen that describes it', () => {
  const screens = [{ id: 'ledger', title: 'Ledger' }, { id: 'add', title: 'Add purchase' }];
  assert.equal(screenOf(SPEC, screens, 'amount-field').id, 'add');
  assert.equal(screenOf(SPEC, screens, 'balance-today').id, 'ledger');
  assert.equal(screenOf(SPEC, screens, 'made-up').id, 'ledger', 'an element the spec does not name keeps the first screen');
});

// PL-234: a tab bar's id is on several screens; the spec follows the screen the tap was made on.
test('a tap on an id several screens share shows the spec entry of the screen shown', () => {
  const spec = '## Ledger\n\n### tab-home\nOn the ledger.\n\n## Settings\n\n### tab-home\nOn settings.\n\n### theme\nLight or dark.\n';
  const screens = [{ id: 'ledger', title: 'Ledger' }, { id: 'settings', title: 'Settings' }];
  assert.equal(screenOf(spec, screens, 'tab-home', 'settings').id, 'settings', 'Settings, the screen shown');
  assert.equal(screenOf(spec, screens, 'tab-home', 'ledger').id, 'ledger');
  assert.equal(screenOf(spec, screens, 'tab-home').id, 'ledger', 'a demo that does not say its screen keeps the first that names it');
  assert.equal(screenOf(spec, screens, 'theme', 'ledger').id, 'settings', 'a screen that does not name the id gives way to one that does');
  assert.equal(screenOf(spec, screens, null, 'settings').id, 'settings', 'a tap on nothing keeps the screen shown');
});

test('Make it work shows its live list from the job, for its own concept only', () => {
  const live = { n: 2, state: 'running', now: [{ worker: 'app', label: 'Building concept 2: Daybook as a clickable demo' }], steps: [{ id: 'read', label: 'Read 2 screens and the spec', state: 'done' }] };
  const job = { id: 'j1', kind: 'concept-app', state: 'running', stage: 'app', request: { stage: 'app', concept: 2 }, app: live };
  assert.deepEqual(appRun(job, 2).now.map((x) => x.label), ['Building concept 2: Daybook as a clickable demo']);
  assert.equal(appRun(job, 1), null, 'another concept shows none');
  assert.equal(appRun({ ...job, state: 'failed', error: 'no reply' }, 2).state, 'failed');
  assert.equal(appRun({ kind: 'concept-app', state: 'running', request: { concept: 2 } }, 2).now[0].label, 'Starting', 'before its first event');
  assert.equal(appRun({ kind: 'autopilot', state: 'running' }, 2), null);
});

// PL-186: an Ask change to a concept with a prototype locks the prototype on screen while it runs.
import { landedText, prototypeLocked } from '../../src/web/js/concepts/model.js';

test('the prototype is locked only while a change to its own concept runs, and only where it is shown', () => {
  const runway = { n: 1, app: '123' };
  assert.equal(prototypeLocked({ n: 1, els: [] }, runway, 'prototype'), true);
  assert.equal(prototypeLocked(null, runway, 'prototype'), false, 'no change running');
  assert.equal(prototypeLocked({ n: 2, els: [] }, runway, 'prototype'), false, 'a change to another concept');
  assert.equal(prototypeLocked({ n: 1, els: [] }, runway, 'screens'), false, 'the screens view shows its own working marks');
  assert.equal(prototypeLocked({ n: 1, els: [] }, { n: 1, app: null }, 'prototype'), false, 'no prototype yet');
  assert.equal(landedText(runway, 'prototype'), 'Prototype updated');
  assert.equal(landedText(runway, 'screens'), 'Concept updated');
  assert.equal(landedText(null, 'prototype'), 'Concept updated');
});

// PL-397: while a step runs on the feature, Make a demo (and Rebuild) is held, not dead: it reads as unavailable, and
// pressing it shows the server's refusal. Its description says what to do, never that it waits: the step is refused,
// not queued.
import { readFileSync } from 'node:fs';

test('PL-397 Make a demo is held, not dead, while a step runs, and says to wait or stop rather than that it queues', () => {
  const canvas = readFileSync(new URL('../../src/web/js/concepts/canvas.js', import.meta.url), 'utf8');
  const button = canvas.slice(canvas.indexOf("owner && concept.screens.length ? h(`button.btn.sm"), canvas.indexOf("concept.app ? 'Rebuild' : 'Make a demo'"));
  assert.ok(button.length > 0, 'the Make a demo button');
  assert.doesNotMatch(button, /disabled: busy/, 'pressable while held');
  assert.match(button, /'\.held'/);
  assert.match(button, /'aria-disabled': busy \? 'true' : null/);
  assert.match(button, /onclick: \(\) => makeItWork\(concept\)/, 'pressing it asks the server, which says what runs');
  const title = /title: busy \? '([^']+)'/.exec(button)?.[1] ?? '';
  assert.match(title, /^Wait for the step running on this feature to finish, or stop it/, 'what to do, as the refusal says it');
  assert.doesNotMatch(title, /\bwaits\b/i, 'a held step is refused, never queued');
});
