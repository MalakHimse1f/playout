// The device kit and the component kit.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { EXAMPLES, GALLERY } from '../../kits/components/examples.js';
import { DV } from '../../kits/devices/devices.js';
import { DEFS } from '../../src/core/shapes.js';
import { validate } from '../../src/core/validate.js';
import { renderFrame } from '../../src/core/wire.js';

const kit = JSON.parse(readFileSync(new URL('../../kits/components/swiftui.json', import.meta.url), 'utf8'));
const every = DV.targets.flatMap(t => t.states.map(s => [t.id, s.id]));

test('viewport gives each region of every state a size in points and a size class', () => {
  assert.ok(every.length >= 30);
  for (const [target, state] of every) {
    const vp = DV.viewport(target, state);
    assert.ok(vp.regions.length, `${target}/${state}`);
    for (const r of vp.regions) {
      assert.ok(r.w > 0 && r.h > 0, `${target}/${state} ${r.id} size`);
      // Desktop windows and the web have width classes only: their height class is empty.
      assert.match(r.cls.h, /^(compact|regular|small|medium|expanded|large|extra-large)$/, `${target}/${state} ${r.id} width class`);
      assert.equal(typeof r.cls.v, 'string', `${target}/${state} ${r.id} height class`);
    }
  }
  assert.throws(() => DV.viewport('iphone', 'sideways'));
});

test('a screen with everything on it draws in every state of every device', () => {
  const screen = { ...EXAMPLES.screens[0].states[2].screen, sheet: GALLERY.find(g => g.title === 'Medium sheet').screen.sheet };
  for (const [target, state] of every) {
    const html = renderFrame(target, state, screen);
    assert.match(html, /wf-sheet/, `${target}/${state}`);
    assert.match(html, /data-part="habit-row"/, `${target}/${state}`);
    assert.doesNotMatch(html, /undefined|NaN/, `${target}/${state}`);
  }
});

test('the SwiftUI kit has one complete entry for every node type and screen region', () => {
  const nodes = kit.catalog.map(e => e.node);
  assert.equal(new Set(nodes).size, nodes.length, 'no node twice');
  const wanted = [...Object.keys(DEFS.Node[2]), 'nav', 'nav-item', 'tabs', 'tab', 'panes', 'sheet', 'alert', 'action'];
  assert.deepEqual(wanted.filter(n => !nodes.includes(n)), []);
  assert.deepEqual(nodes.filter(n => !wanted.includes(n)), []);
  for (const e of kit.catalog) {
    assert.ok(e.name && e.built_with, e.node);
    assert.equal(e.kind, 'sdk', e.node);
  }
});

test('the example screens match the wireframe shapes', () => {
  for (const entry of EXAMPLES.screens) {
    for (const s of entry.states) {
      if (!s.screen) continue;
      assert.deepEqual(validate(DEFS.Screen, s.screen).errors, [], `${entry.id} ${s.target}/${s.state}`);
    }
  }
});

test('a catalog marks each part with the kind that builds it', () => {
  const html = renderFrame('iphone', 'portrait', { body: [{ t: 'button', id: 'go', label: 'Go' }] }, { catalog: kit });
  assert.match(html, /data-part="go" data-kit="sdk"/);
});
