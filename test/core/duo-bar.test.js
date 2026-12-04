import assert from 'node:assert/strict';
import test from 'node:test';

import { frameFill } from '../../src/core/wire.js';

// The panes of a two-list screen, with an Add button on the first one: on an open iPhone Duo it sits in the side bar.
const twoLists = {
  panes: [
    { role: 'content', w: '1/2', nav: { title: 'Today', large: true, trail: [{ icon: 'plus', label: 'Add habit', id: 'add-habit' }] }, body: [{ t: 'text', v: 'To do' }] },
    { role: 'content', w: '1/2', nav: { title: 'To avoid' }, body: [{ t: 'text', v: 'To avoid' }] },
  ],
};

const regions = (screen, state) => {
  const fill = frameFill('duo', state, screen);
  return { strip: fill({ id: 'strip' }), main: fill({ id: 'main' }) };
};

test('open iPhone Duo: icon controls of every pane but a sidebar go to the vertical bar', () => {
  const { strip, main } = regions(twoLists, 'open-landscape');
  assert.match(strip, /aria-label="Add habit"/);
  assert.doesNotMatch(main, /aria-label="Add habit"/);
  assert.match(main, /To avoid/);
});

test('a sidebar keeps its own controls', () => {
  const screen = { panes: [{ ...twoLists.panes[0], role: 'sidebar' }, { ...twoLists.panes[1], role: 'detail' }] };
  const { strip, main } = regions(screen, 'open-landscape');
  assert.doesNotMatch(strip, /aria-label="Add habit"/);
  assert.match(main, /aria-label="Add habit"/);
});
