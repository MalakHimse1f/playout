import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DV } from '../../kits/devices/devices.js';
import { components, componentLine, docFor, groups, kits, libraryDrawing, libraryKit, nameFor, partBinding, placement, screenComponents } from '../../src/core/library.js';
import { renderFrame } from '../../src/core/wire.js';
import { editLayout, specVersion } from '../../src/core/record.js';
import { renderSpec } from '../../src/core/render.js';
import habit from './fixtures/habit-record.json' with { type: 'json' };

const draw = (id, target, state, kit) => placement(id, target, DV.viewport(target, state).regions, kit);

test('library patterns fit a real region in every device pose', () => {
  for (const device of DV.targets) {
    for (const { id: pose } of device.states) {
      const regions = DV.viewport(device.id, pose).regions;
      for (const { id } of components) {
        const result = draw(id, device.id, pose);
        assert.ok(regions.some((region) => region.id === result.host.id), `${device.id}/${pose}/${id}`);
        assert.ok(result.caption);
      }
    }
  }
});

test('every component draws in every kit, device and pose, and links to its platform page', () => {
  assert.ok(components.length >= 40);
  for (const item of components) {
    assert.ok(groups.includes(item.group), item.id);
    assert.doesNotMatch(`${item.title} ${item.description}`, /—/, item.id);
    for (const [kit, name] of Object.entries(item.names)) {
      assert.ok(name && kits[kit], `${item.id} ${kit}`);
      assert.match(docFor(item.id, kit), /^https:\/\//, `${item.id} ${kit}`);
    }
  }
  for (const kit of ['', ...Object.keys(kits)]) {
    for (const device of DV.targets) {
      for (const { id: pose } of device.states) {
        const regions = DV.viewport(device.id, pose).regions;
        const drawing = libraryDrawing({ ids: components.map(({ id }) => id), target: device.id, kit }, regions);
        const html = [...drawing.inline.values(), ...drawing.top.values(), ...drawing.layers.values()].join('');
        for (const { id } of components) assert.match(html, new RegExp(`lbc-kind-${id}(?![\\w-])`), `${kit}/${device.id}/${pose}/${id}`);
        assert.doesNotMatch(html, /undefined|NaN|—/, `${kit}/${device.id}/${pose}`);
      }
    }
  }
});

test('a project without a kit gets drawings but no component names', () => {
  for (const { id } of components) assert.equal(nameFor(id, '', 'iphone'), null);
  assert.equal(nameFor('tab-bar', 'swiftui', 'iphone'), 'TabView');
  assert.equal(nameFor('tab-bar', 'swiftui', 'web'), null);
});

test('navigation sits where each platform puts it', () => {
  const md = (id, pose) => draw(id, 'android-fold', pose, 'compose-material3');
  assert.equal(md('tab-bar', 'closed').mode, 'tabs');
  assert.equal(md('tab-bar', 'open').mode, 'rail');
  assert.equal(md('tab-bar', 'book').mode, 'rail');
  assert.equal(md('tab-bar', 'tabletop').host.id, 'bottom');
  assert.equal(md('toolbar', 'closed').mode, 'bottom-bar');
  assert.equal(md('toolbar', 'open').mode, 'floating');
  assert.equal(md('sidebar', 'closed').mode, 'left');
  assert.equal(md('sidebar', 'open').mode, 'rail');
  assert.equal(draw('tab-bar', 'ipad', 'portrait', 'swiftui').mode, 'top');
  assert.equal(draw('tab-bar', 'iphone', 'portrait', 'swiftui').mode, 'tabs');
  assert.equal(draw('tab-bar', 'duo', 'closed', 'swiftui').host.id, 'strip');
  assert.equal(draw('search', 'iphone', 'portrait', 'swiftui').mode, 'bottom');
  assert.equal(draw('search', 'ipad', 'landscape', 'swiftui').mode, 'top-trailing');
  assert.equal(draw('sidebar', 'iphone', 'portrait', 'swiftui').mode, 'stack');
  assert.equal(draw('sidebar', 'mac', 'default', 'swiftui').host.id, 'sidebar');
  const web = (id, pose, kit) => draw(id, 'web', pose, kit);
  for (const kit of ['mui', 'shadcn']) {
    assert.equal(web('tab-bar', 'phone', kit).mode, 'tabs');
    assert.equal(web('tab-bar', 'laptop', kit).mode, 'top');
    assert.equal(web('sidebar', 'phone', kit).mode, 'left');
    assert.equal(web('sidebar', 'laptop', kit).mode, 'rail');
  }
  assert.equal(draw('toast', 'android-fold', 'closed', 'compose-material3').entry, 'bottom');
  assert.equal(draw('toast', 'iphone', 'portrait', 'swiftui').entry, 'top');
});

test('fixed bars move the content aside and Mac toolbar items go in the window toolbar', () => {
  const push = (id, target, pose, kit) => {
    const regions = DV.viewport(target, pose).regions;
    return libraryDrawing({ ids: [id], target, kit }, regions).push;
  };
  assert.equal(push('tab-bar', 'android-fold', 'open', 'compose-material3').get('main').l, 80);
  assert.equal(push('navigation-bar', 'iphone', 'portrait', 'swiftui').get('main').t, 54);
  assert.equal(push('tab-bar', 'web', 'phone', 'shadcn').get('main').b, 64);
  assert.equal(push('dialog', 'iphone', 'portrait', 'swiftui').size, 0);
  const flat = { body: [{ t: 'text', v: 'Hello' }] };
  const plain = renderFrame('android-fold', 'open', flat);
  const railed = renderFrame('android-fold', 'open', flat, { library: { ids: ['tab-bar'], target: 'android-fold', kit: 'compose-material3' } });
  const left = (html) => Number(html.match(/class="wf-body[^"]*" style="padding-left:calc\(([\d.]+)\*/)[1]);
  assert.equal(left(railed) - left(plain), 80);
  for (const id of ['navigation-bar', 'toolbar', 'search', 'menu']) {
    const regions = DV.viewport('mac', 'default').regions;
    const html = libraryDrawing({ ids: [id], target: 'mac', kit: 'swiftui' }, regions).layers.get('main');
    assert.match(html, /lk-up/, id);
  }
});

test('SwiftUI sheets adapt to compact height, regular width and the Duo fold', () => {
  const sheet = (target, state) => draw('bottom-sheet', target, state, 'swiftui');
  assert.equal(sheet('iphone', 'portrait').mode, 'bottom');
  assert.deepEqual([sheet('iphone', 'landscape').mode, sheet('iphone', 'landscape').entry], ['cover', 'bottom']);
  assert.equal(sheet('ipad', 'portrait').mode, 'centered');
  assert.equal(sheet('ipad', 'window-narrow').mode, 'bottom');
  assert.equal(sheet('duo', 'closed').coverBar, true);
  assert.equal(sheet('duo', 'open-landscape').mode, 'centered');
  assert.equal(sheet('duo', 'book').host.id, 'right');
  assert.equal(sheet('duo', 'book').entry, 'away');
  assert.equal(sheet('duo', 'seated').host.id, 'bottom');
  assert.equal(draw('side-panel', 'iphone', 'portrait', 'swiftui').mode, 'bottom');
  assert.equal(draw('side-panel', 'ipad', 'portrait', 'swiftui').mode, 'inspector');
});

test('entry directions distinguish presentations from controls that stay on the screen', () => {
  const ipad = (id) => draw(id, 'ipad', 'portrait', 'swiftui').entry;
  assert.equal(ipad('side-panel'), 'side');
  assert.equal(ipad('bottom-sheet'), 'bottom'); // an iPad form sheet is centered but still slides up from the bottom
  assert.equal(ipad('dialog'), 'center');
  assert.equal(ipad('popover'), 'anchor');
  for (const id of ['navigation-bar', 'tab-bar', 'sidebar', 'button', 'text-field', 'progress']) assert.equal(ipad(id), '', id);
});

test('Android and web sheets use their own edge and adapt to the available region', () => {
  assert.equal(draw('bottom-sheet', 'android-fold', 'open', 'compose-material3').narrowSheet, true);
  assert.equal(draw('bottom-sheet', 'android-fold', 'tabletop', 'compose-material3').host.id, 'bottom');
  assert.equal(draw('bottom-sheet', 'android-fold', 'book', 'compose-material3').host.id, 'right');
  for (const kit of ['mui', 'shadcn']) {
    const pose = DV.targets.find(({ id }) => id === 'web').states[0].id;
    assert.equal(draw('bottom-sheet', 'web', pose, kit).entry, 'bottom');
    assert.equal(draw('side-panel', 'web', pose, kit).entry, 'side');
    assert.equal(nameFor('bottom-sheet', kit, 'iphone'), null);
  }
});

test('the same drawing puts inline controls in the body and overlays in their device region', () => {
  const html = renderFrame('duo', 'book', { body: [] }, { library: { ids: ['button', 'bottom-sheet'], target: 'duo', kit: 'swiftui' } });
  assert.match(html, /wf-body[^>]*><div[^>]*data-library-component="button" data-entry=""/);
  assert.match(html, /lbc-book[^>]*data-library-component="bottom-sheet" data-entry="away"/);
  assert.doesNotMatch(html, /lbc-entering|onclick|<button/);
});

test('manual additions change the spec version and survive as screen-specific choices', () => {
  const record = structuredClone(habit);
  const screen = record.stage.layout.screens[0];
  const who = { by: 'Product', seat: 'product', at: record.updated };
  const add = { kind: 'library', screen: screen.id, component: 'bottom-sheet', value: true };
  const { record: changed } = editLayout(record, add, who, {});
  assert.deepEqual(screenComponents(changed.stage.layout, screen), ['bottom-sheet']);
  assert.notEqual(specVersion(record), specVersion(changed));
  const plain = renderSpec({ ...changed, kitWork: null });
  assert.match(plain, /Screen components[\s\S]*Bottom sheet/);
  assert.doesNotMatch(plain, /Bottom sheet \(\.sheet\)/);
  const named = renderSpec({ ...changed, kitWork: { id: 'swiftui', status: 'built-in' } });
  assert.match(named, /Bottom sheet \(\.sheet\)/);
  const { record: removed } = editLayout(changed, { ...add, value: false }, who, {});
  assert.deepEqual(screenComponents(removed.stage.layout, screen), []);
  assert.equal(specVersion(record), specVersion(removed));
  assert.throws(() => editLayout(record, { ...add, component: '__proto__' }, who, {}), /library component/);
});

test('bindings come from the selected built-in kit, an approved team kit, or a matching repository finding', () => {
  const part = { node: 'button', built_with: 'FancyButton', footing: 'read' };
  const stage = { ground: { catalog: [{ ...part, ref: 'Sources/Buttons.swift:9' }] } };
  assert.equal(partBinding({ stage }, part, ['iphone']), 'FancyButton');
  assert.equal(partBinding({ stage: {} }, part, ['iphone']), '');
  assert.equal(partBinding({ stage }, { ...part, built_with: 'GuessButton' }, ['iphone']), '');
  const team = { id: 'atlas', status: 'approved', bindings: { button: 'AtlasButton' } };
  assert.equal(partBinding({ stage: {}, kitWork: team }, part, ['iphone']), 'AtlasButton');
  assert.equal(componentLine({ kitWork: team }, { states: [{ target: 'iphone' }] }, 'button'), 'Button (AtlasButton)');
  const trial = { ...team, status: 'unreviewed' };
  assert.equal(partBinding({ stage: {}, kitWork: trial }, part, ['iphone']), '');
  assert.equal(libraryKit({ id: 'swiftui', status: 'legacy' }), null);
  assert.equal(nameFor('bottom-sheet', 'swiftui', 'iphone'), '.sheet');
  assert.equal(nameFor('side-panel', 'swiftui', 'iphone'), '.inspector');
  assert.equal(nameFor('checkbox', 'swiftui', 'iphone'), null);
});
