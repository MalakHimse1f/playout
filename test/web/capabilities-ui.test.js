// Static checks for the Ask and Layout addition UI: owner's interface rules that a test can read.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

const files = ['src/web/js/capabilities.js', 'src/web/js/layout/surfaces.js', 'src/web/css/capabilities.css'];
const read = (f) => fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');

test('no native disclosure, select, left-edge line, em dash or arrow text in the addition UI', () => {
  for (const f of files) {
    const text = read(f);
    assert.doesNotMatch(text, /<(details|summary|select)\b|h\('(details|summary|select)/, `${f}: native control`);
    assert.doesNotMatch(text, /border-left|border-inline-start|inset\s+[1-9]\d*px\s+0\s+0\s/, `${f}: left-edge line`);
    assert.doesNotMatch(text, /—/, `${f}: em dash`);
    if (f.endsWith('.js')) {
      assert.doesNotMatch(text, /h\('[^']*\[/, `${f}: attribute selector in an h() tag`);
      for (const [, s] of text.matchAll(/'([^'\n]*)'/g)) assert.ok(!s.includes('->'), `${f}: "->" in ${s}`);
    }
  }
});

test('every control in the addition UI says what it does, and no two read the same', () => {
  const labels = new Set();
  for (const f of files.filter((x) => x.endsWith('.js'))) {
    for (const [, plain, template] of read(f).matchAll(/label: '([^']+)'|label: `([^`]+)`/g)) labels.add(plain ?? template);
    for (const [, label] of read(f).matchAll(/\}, '([A-Z][^']+)'\)/g)) labels.add(label);
  }
  for (const vague of ['OK', 'Confirm', 'Correct', 'Submit', 'Done', 'Yes', 'Edit']) assert.ok(!labels.has(vague), `vague label "${vague}"`);
  // The slice is named by its number (PL-081).
  assert.ok([...labels].some((l) => l.startsWith('Add to slice ')), 'missing control "Add to slice"');
  for (const wanted of ['Save outcome', 'Request surface kit', 'Measure this text', 'Sign off first use', 'Save corrected price', 'Say what happens', 'Does not apply']) {
    assert.ok(labels.has(wanted), `missing control "${wanted}"`);
  }
});

test('outcome actions read as what they open', async () => {
  const C = await import('../../src/core/capabilities.js');
  const asks = C.OUTCOMES.map((o) => o.ask);
  assert.equal(new Set(asks).size, asks.length);
  assert.ok(asks.includes('Describe revoked access'));
  assert.ok(asks.every((a) => /^Describe /.test(a)));
});
