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
