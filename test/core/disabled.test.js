// A control drawn disabled: nav items and the button node.
import assert from 'node:assert/strict';
import test from 'node:test';

import { DEFS } from '../../src/core/shapes.js';
import { validate } from '../../src/core/validate.js';
import { renderFrame, renderScreen } from '../../src/core/wire.js';

const item = (extra) => ({ label: 'Save', id: 'save', ...extra });
const icon = (extra) => item({ icon: 'check', ...extra });
const button = (extra) => ({ t: 'button', id: 'save', label: 'Save', kind: 'primary', ...extra });

const PLACES = {
  'navigation bar': (extra) => renderScreen({ nav: { title: 'T', trail: [item(extra)] }, body: [] }),
  'sheet bar': (extra) => renderScreen({ body: [], sheet: { id: 's', title: 'S', trail: [item(extra)], body: [] } }),
  'vertical bar': (extra) => renderFrame('duo', 'closed', { nav: { title: 'T', trail: [icon(extra)] }, body: [] }),
  'vertical bar under a sheet': (extra) => renderFrame('duo', 'closed', { body: [], sheet: { id: 's', title: 'S', trail: [icon(extra)], body: [] } }),
  body: (extra) => renderScreen({ body: [button(extra)] }),
};

for (const [place, draw] of Object.entries(PLACES)) {
  test(`disabled in the ${place}: marked, and unchanged without the field`, () => {
    const plain = draw({});
    const off = draw({ disabled: true });
    assert.notEqual(off, plain);
    assert.match(off, /class="[^"]*\bwf-off\b[^"]*" data-part="save"[^>]* aria-disabled="true"/);
    assert.equal(off.replace(' wf-off', '').replace(' aria-disabled="true"', ''), plain, 'nothing else differs');
    assert.equal(draw({ disabled: false }), plain);
    assert.doesNotMatch(plain, /wf-off|aria-disabled/);
  });
}

test('the shape takes disabled on a nav item and a button, as a boolean only', () => {
  const screen = (disabled) => ({
    nav: { title: 'T', lead: [item({ disabled })], trail: [item({ disabled })] },
    body: [button({ disabled })],
    sheet: { id: 's', lead: [item({ disabled })], trail: [item({ disabled })], body: [] },
  });
  assert.deepEqual(validate(DEFS.Screen, screen(true)).errors, []);
  assert.equal(validate(DEFS.Screen, screen('yes')).errors.length, 5);
});
