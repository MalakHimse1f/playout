import assert from 'node:assert/strict';
import test from 'node:test';

import DV from '../../kits/devices/devices.js';
import { LIBRARY, NODE_COMPONENT, RULE_NAMES, applicable, deviceStates, libraryPartName, mockHtml, namesFor, placementsFor, ruleFor } from '../../src/core/library.js';

const byId = (id) => LIBRARY.components.find((c) => c.id === id);
const stateIds = (target) => DV.targets.find((t) => t.id === target).states.map((s) => s.id);
const TARGETS = DV.targets.map((t) => t.id);

test('every component names a real kit entry, has every device target, and says what it is for', () => {
  const ids = new Set();
  for (const c of LIBRARY.components) {
    assert.ok(c.id && c.title && c.purpose && c.shape, c.id);
    assert.ok(!ids.has(c.id), `duplicate ${c.id}`);
    ids.add(c.id);
    for (const kit of Object.keys(LIBRARY.kits)) assert.ok(kit in c.names, `${c.id} names ${kit}`);
    for (const target of TARGETS) assert.ok(target in c.where, `${c.id} has no placement for ${target}`);
  }
  assert.equal(LIBRARY.components.length, 26);
});

test('every placement names a real device target and state, and a real rule', () => {
  for (const c of LIBRARY.components) {
    for (const [target, where] of Object.entries(c.where)) {
      assert.ok(TARGETS.includes(target), `${c.id}: unknown target ${target}`);
      if (typeof where === 'string' || where === null) {
        if (typeof where === 'string') assert.ok(RULE_NAMES.includes(where), `${c.id}/${target}: rule ${where}`);
        continue;
      }
      for (const [key, rule] of Object.entries(where)) {
        if (key === 'default') {
          assert.ok(rule === null || RULE_NAMES.includes(rule), `${c.id}/${target}: rule ${rule}`);
          continue;
        }
        assert.ok(stateIds(target).includes(key), `${c.id}/${target}: unknown state ${key}`);
        assert.ok(rule === null || RULE_NAMES.includes(rule), `${c.id}/${target}/${key}: rule ${rule}`);
      }
    }
  }
});

test('each applicable component draws a mock with a shape in every device state it applies to', () => {
  let mocks = 0;
  for (const c of LIBRARY.components) {
    for (const { target, state } of deviceStates()) {
      const html = mockHtml(c, target, state);
      if (!applicable(c, target, state)) {
        assert.equal(html, null, `${c.id} ${target}/${state} should have no mock`);
        continue;
      }
      mocks += 1;
      assert.match(html, /lib-mock/, `${c.id} ${target}/${state}`);
      assert.match(html, /class="lib-shape/, `${c.id} ${target}/${state} has no shape`);
    }
  }
  assert.ok(mocks > 300, `only ${mocks} mocks`);
});

test('an iPhone bottom sheet sits in the lower half of the screen', () => {
  const sheet = byId('bottom-sheet');
  const [p] = placementsFor(ruleFor(sheet, 'iphone', 'portrait'), 'iphone', 'portrait', sheet.size);
  assert.equal(p.region.id, 'main');
  assert.equal(p.top, 50);
  assert.equal(p.height, 50);
  assert.equal(p.width, 100);
});

test('a Duo book sheet stays in one panel and does not cross the fold', () => {
  const sheet = byId('bottom-sheet');
  const [p] = placementsFor(ruleFor(sheet, 'duo', 'book'), 'duo', 'book', sheet.size);
  assert.equal(p.region.id, 'right');
  assert.equal(p.width, 100);
  assert.equal(p.top, 50);
});

test('a side sheet uses the trailing side, and the Duo book side panel is the right region', () => {
  const side = byId('side-sheet');
  const [open] = placementsFor(ruleFor(side, 'duo', 'open-landscape'), 'duo', 'open-landscape', side.size);
  assert.equal(open.region.id, 'main');
  assert.equal(open.left, 60);
  assert.equal(open.width, 40);
  const [book] = placementsFor(ruleFor(side, 'duo', 'book'), 'duo', 'book', side.size);
  assert.equal(book.region.id, 'right');
});

test('a phone tab bar sits at the bottom, and iPad uses the top', () => {
  const tabs = byId('tab-bar');
  const [phone] = placementsFor(ruleFor(tabs, 'iphone', 'portrait'), 'iphone', 'portrait', tabs.size);
  assert.equal(phone.top, 88);
  const [pad] = placementsFor(ruleFor(tabs, 'ipad', 'portrait'), 'ipad', 'portrait', tabs.size);
  assert.equal(pad.top, 0);
});

test('a library component is absent where its platform has no such control', () => {
  assert.equal(applicable(byId('checkbox'), 'iphone', 'portrait'), false);
  assert.equal(applicable(byId('bottom-sheet'), 'mac', 'default'), false);
  assert.equal(applicable(byId('popover-menu'), 'iphone', 'portrait'), false);
});

test('names come only from a library kit; a team kit or a project with no kit gets none', () => {
  assert.equal(namesFor('swiftui', 'bottom-sheet'), '.sheet with presentation detents');
  assert.equal(namesFor('compose-m3', 'bottom-sheet'), 'ModalBottomSheet');
  assert.equal(namesFor('team-kit-7', 'bottom-sheet'), null);
  assert.equal(libraryPartName(undefined, 'sheet'), null);
  assert.equal(libraryPartName(null, 'sheet'), null);
  assert.equal(libraryPartName('team-kit-7', 'sheet'), null);
  assert.equal(libraryPartName('swiftui', 'text'), null);
  assert.equal(libraryPartName('swiftui', 'sheet'), '.sheet with presentation detents');
});

test('every wire node that maps to a library component names a component that exists', () => {
  for (const id of Object.values(NODE_COMPONENT)) assert.ok(byId(id), id);
});
