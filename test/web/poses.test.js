// Pose ordering, pose-aware wireframe resolution, and flat-screen geometry (SPEC.md 7.12).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import test from 'node:test';

const core = new URL('../../src/core/', import.meta.url).href;
const kits = new URL('../../kits/', import.meta.url).href;
const hook = `export const resolve = (spec, context, next) => next(
  spec.startsWith('/core/') ? ${JSON.stringify(core)} + spec.slice(6)
  : spec.startsWith('/kits/') ? ${JSON.stringify(kits)} + spec.slice(6)
  : spec, context);`;
register(`data:text/javascript,${encodeURIComponent(hook)}`);

const { DV } = await import('../../kits/devices/devices.js');
const {
  flatGeo,
  hardwareMarks,
  isTargetPose,
  maxDeviceSize,
  nextPose,
  posesFor,
  poseSummary,
  regionRadii,
  renderFlatScreen,
  screenCorners,
  targetsOf,
  wireForPose,
} = await import('../../src/web/js/layout/poses.js');

const habitRecord = JSON.parse(readFileSync(new URL('../core/fixtures/habit-record.json', import.meta.url), 'utf8'));
const layout = habitRecord.stage.layout;
const shippedCols = [
  { key: 'iphone/portrait', target: 'iphone', state: 'portrait', device: 'iPhone 17' },
  { key: 'duo/closed', target: 'duo', state: 'closed', device: 'iPhone Duo' },
  { key: 'duo/open-landscape', target: 'duo', state: 'open-landscape', device: 'iPhone Duo' },
];

const approx = (a, b, tol = 0.03) => assert.ok(Math.abs(a - b) <= tol, `expected ${a} ≈ ${b} (±${tol})`);
const ptOf = (em) => em * DV.EM;

test('posesFor exposes every device-kit pose and marks Book, Tabletop and Tent as perspective', () => {
  const iphone = posesFor('iphone');
  assert.deepEqual(iphone.map((p) => p.id), ['portrait', 'landscape']);
  assert.equal(iphone.every((p) => !p.perspective), true);

  const duo = posesFor('duo');
  assert.deepEqual(duo.map((p) => p.id), [
    'closed', 'closed-landscape', 'open-landscape', 'open-portrait',
    'book', 'seated', 'tent', 'vertical-controls', 'split-view', 'open-back',
  ]);
  const byId = Object.fromEntries(duo.map((p) => [p.id, p]));
  assert.equal(byId.closed.perspective, false);
  assert.equal(byId['open-landscape'].perspective, false);
  assert.equal(byId['open-portrait'].perspective, false);
  assert.equal(byId.book.perspective, true);
  assert.equal(byId.book.hinge, 120);
  assert.equal(byId.seated.perspective, true);
  assert.equal(byId.seated.hinge, 110);
  assert.equal(byId.seated.short, 'Tabletop');
  assert.equal(byId.seated.alias, 'Tabletop mode');
  assert.equal(byId.tent.perspective, true);
  assert.equal(byId.tent.hinge, 64);

  assert.deepEqual(posesFor('no-such-device'), []);
});

test('targetsOf, isTargetPose and nextPose stay driven by DV and cycle through every pose', () => {
  const targets = targetsOf(shippedCols);
  assert.deepEqual(targets.map((t) => t.id), ['iphone', 'duo']);
  assert.deepEqual(targets[0].shipped, ['portrait']);
  assert.deepEqual(targets[1].shipped, ['closed', 'open-landscape']);
  assert.equal(targets[1].defaultState, 'open-landscape');

  assert.equal(isTargetPose(shippedCols, 'duo/book'), true);
  assert.equal(isTargetPose(shippedCols, 'duo/seated'), true);
  assert.equal(isTargetPose(shippedCols, 'iphone/landscape'), true);
  assert.equal(isTargetPose(shippedCols, 'ipad/portrait'), false);
  assert.equal(isTargetPose(shippedCols, 'duo/unknown'), false);

  // Walking forward through every pose of duo returns to the start after 10 steps.
  let cur = 'closed';
  const visited = [];
  for (let i = 0; i < 10; i++) {
    cur = nextPose('duo', cur, 1);
    visited.push(cur);
  }
  assert.equal(new Set(visited).size, 10);
  assert.equal(cur, 'closed');
  assert.equal(nextPose('iphone', 'portrait', -1), 'landscape');
});

test('maxDeviceSize envelopes every pose of every target so 3D frames stay at steady scale', () => {
  for (const t of DV.targets) {
    const max = maxDeviceSize(t.id);
    for (const s of t.states) {
      const sz = DV.size(t.id, s.id);
      assert.ok(max.w >= sz.w - 0.001, `${t.id}/${s.id} width ${sz.w} > max ${max.w}`);
      assert.ok(max.h >= sz.h - 0.001, `${t.id}/${s.id} height ${sz.h} > max ${max.h}`);
    }
  }
});

test('Book and Tabletop flat geometry matches open inner display dimensions with 27 pt fold zone', () => {
  const openLand = flatGeo('duo', 'open-landscape');
  const openPort = flatGeo('duo', 'open-portrait');
  const book = flatGeo('duo', 'book');
  const seated = flatGeo('duo', 'seated');

  // Book (951 x 669 pt): left 462 + fold 27 + right 462
  approx(ptOf(openLand.W), 951, 0.5);
  approx(ptOf(openLand.H), 669, 0.5);
  approx(ptOf(book.W), ptOf(openLand.W), 0.5);
  approx(ptOf(book.H), ptOf(openLand.H), 0.5);
  assert.equal(book.fold.axis, 'vertical');
  approx(ptOf(book.fold.w), 27, 0.5);
  approx(ptOf(book.fold.x), 462, 0.5);

  // Tabletop / Seated (669 x 951 pt): top 462 + fold 27 + bottom 462
  approx(ptOf(openPort.W), 669, 0.5);
  approx(ptOf(openPort.H), 951, 0.5);
  approx(ptOf(seated.W), ptOf(openPort.W), 0.5);
  approx(ptOf(seated.H), ptOf(openPort.H), 0.5);
  assert.equal(seated.fold.axis, 'horizontal');
  approx(ptOf(seated.fold.h), 27, 0.5);
  approx(ptOf(seated.fold.y), 462, 0.5);
});

test('flat screen keeps true per-corner radii: asymmetric 8 pt hinge vs 59 pt free on Duo outer screen', () => {
  // Duo closed upright: hinge on left (TL=8, TR=59, BR=59, BL=8)
  const closedGeo = flatGeo('duo', 'closed');
  const closedCorners = screenCorners('duo', 'closed');
  assert.equal(closedCorners.hingeSide, 'l');
  const coverRad = regionRadii(closedGeo.items.find((i) => i.r.id === 'cover'), closedGeo, closedCorners).map(ptOf);
  approx(coverRad[0], 8, 0.3);
  approx(coverRad[1], 59, 0.3);
  approx(coverRad[2], 59, 0.3);
  approx(coverRad[3], 8, 0.3);

  // Duo closed landscape: hinge rotates to top (TL=8, TR=8, BR=59, BL=59)
  const clGeo = flatGeo('duo', 'closed-landscape');
  const clCorners = screenCorners('duo', 'closed-landscape');
  assert.equal(clCorners.hingeSide, 't');
  const clRad = regionRadii(clGeo.items.find((i) => i.r.id === 'cover'), clGeo, clCorners).map(ptOf);
  approx(clRad[0], 8, 0.3);
  approx(clRad[1], 8, 0.3);
  approx(clRad[2], 59, 0.3);
  approx(clRad[3], 59, 0.3);

  // Duo book: outer corners 59 pt, fold edge 0 pt
  const bookGeo = flatGeo('duo', 'book');
  const bookCorners = screenCorners('duo', 'book');
  const leftRad = regionRadii(bookGeo.items.find((i) => i.r.id === 'left'), bookGeo, bookCorners).map(ptOf);
  const rightRad = regionRadii(bookGeo.items.find((i) => i.r.id === 'right'), bookGeo, bookCorners).map(ptOf);
  approx(leftRad[0], 59, 0.3);
  assert.equal(leftRad[1], 0);
  assert.equal(leftRad[2], 0);
  approx(leftRad[3], 59, 0.3);
  assert.equal(rightRad[0], 0);
  approx(rightRad[1], 59, 0.3);
  approx(rightRad[2], 59, 0.3);
  assert.equal(rightRad[3], 0);

  // Duo seated: outer corners 59 pt, horizontal fold edge 0 pt
  const seatGeo = flatGeo('duo', 'seated');
  const seatCorners = screenCorners('duo', 'seated');
  const topRad = regionRadii(seatGeo.items.find((i) => i.r.id === 'top'), seatGeo, seatCorners).map(ptOf);
  const botRad = regionRadii(seatGeo.items.find((i) => i.r.id === 'bottom'), seatGeo, seatCorners).map(ptOf);
  approx(topRad[0], 59, 0.3);
  approx(topRad[1], 59, 0.3);
  assert.equal(topRad[2], 0);
  assert.equal(topRad[3], 0);
  assert.equal(botRad[0], 0);
  assert.equal(botRad[1], 0);
  approx(botRad[2], 59, 0.3);
  approx(botRad[3], 59, 0.3);

  // iPhone 17: 62 pt on all four corners in portrait and landscape
  for (const s of ['portrait', 'landscape']) {
    const g = flatGeo('iphone', s);
    const c = screenCorners('iphone', s);
    const rad = regionRadii(g.items[0], g, c).map(ptOf);
    for (const v of rad) approx(v, 62, 0.3);
  }
});

test('hardwareMarks places solid Dynamic Island and outer camera, rotating with iPhone landscape', () => {
  const ipPort = hardwareMarks('iphone', 'portrait');
  assert.equal(ipPort.length, 1);
  assert.equal(ipPort[0].id, 'Dynamic Island');
  approx(ptOf(ipPort[0].w), 125, 0.5);
  approx(ptOf(ipPort[0].h), 37, 0.5);

  const ipLand = hardwareMarks('iphone', 'landscape');
  assert.equal(ipLand.length, 1);
  assert.equal(ipLand[0].id, 'Dynamic Island');
  approx(ptOf(ipLand[0].w), 37, 0.5);
  approx(ptOf(ipLand[0].h), 125, 0.5);
  approx(ptOf(ipLand[0].x), 14, 0.5);

  const duoClosed = hardwareMarks('duo', 'closed');
  assert.equal(duoClosed.length, 1);
  assert.equal(duoClosed[0].id, 'camera');
  approx(ptOf(duoClosed[0].w), 37, 0.5);
  approx(ptOf(duoClosed[0].h), 37, 0.5);
});

test('wireForPose resolves exact states, adapts extra poses by size class, and marks open-back unused', () => {
  const today = layout.screens.find((s) => s.id === 'today');
  const form = layout.screens.find((s) => s.id === 'habit-form');

  const exactOpen = wireForPose(layout, today, 'duo', 'open-landscape');
  assert.equal(exactOpen.adapted, false);
  assert.ok(Array.isArray(exactOpen.wire.panes));

  // Regular inner poses (book, seated, open-portrait) adapt from duo/open-landscape (2 panes)
  for (const pose of ['book', 'seated', 'open-portrait', 'vertical-controls']) {
    const res = wireForPose(layout, today, 'duo', pose);
    assert.equal(res.adapted, true, pose);
    assert.equal(res.sameAs.state, 'open-landscape', pose);
    assert.ok(Array.isArray(res.wire.panes), pose);
  }

  // Compact poses (closed-landscape, tent, split-view) adapt from duo/closed (single column)
  for (const pose of ['closed-landscape', 'tent', 'split-view']) {
    const res = wireForPose(layout, today, 'duo', pose);
    assert.equal(res.adapted, true, pose);
    assert.equal(res.sameAs.state, 'closed', pose);
    assert.ok(Array.isArray(res.wire.body), pose);
  }

  // iPhone landscape adapts from iPhone portrait
  const ipLand = wireForPose(layout, today, 'iphone', 'landscape');
  assert.equal(ipLand.adapted, true);
  assert.equal(ipLand.sameAs.state, 'portrait');
  assert.ok(Array.isArray(ipLand.wire.body));

  // Over-screen (sheet) composes over the adapted underlying screen in Book and Tabletop
  const formBook = wireForPose(layout, form, 'duo', 'book');
  assert.ok(formBook.wire.sheet);
  assert.ok(Array.isArray(formBook.wire.panes));

  // Open-back marks the outer display unused when not explicitly drawn
  const back = wireForPose(layout, today, 'duo', 'open-back');
  assert.equal(back.unused, true);
});

test('renderFlatScreen draws every state of every device cleanly with chrome, fold zones and guides', () => {
  const today = layout.screens.find((s) => s.id === 'today');
  for (const t of DV.targets) {
    for (const s of t.states) {
      const res = wireForPose(layout, today, t.id, s.id);
      const flat = renderFlatScreen(t.id, s.id, res.wire, { guides: true, unused: res.unused });
      assert.ok(flat.W > 0 && flat.H > 0, `${t.id}/${s.id} dimensions`);
      assert.match(flat.html, /class="st-fl/, `${t.id}/${s.id}`);
      assert.doesNotMatch(flat.html, /undefined|NaN/, `${t.id}/${s.id}`);
      if (t.id === 'duo' && (s.id === 'book' || s.id === 'seated')) {
        assert.match(flat.html, /class="st-fold/, `${t.id}/${s.id} fold zone`);
      }
      if (t.id === 'duo' && s.id === 'closed') {
        assert.match(flat.html, /class="st-hw"/, 'Duo closed solid camera');
        assert.match(flat.html, /9:41/, 'Duo closed system time');
      }
      if (s.id === 'open-back') {
        assert.match(flat.html, /wf-unused/, `${t.id}/${s.id} unused placeholder`);
      }
      const sum = poseSummary(t.id, s.id);
      assert.ok(sum.dim.length > 0 && sum.targetName === t.name, `${t.id}/${s.id} summary`);
    }
  }
});

test('a pose that draws its own guides leaves them out when asked, so Layout shows guides only when Guides is on', () => {
  const fill = () => '';
  assert.match(DV.render('duo', 'vertical-controls', fill), /dv-g-res/, 'the kit still draws them by default');
  assert.doesNotMatch(DV.render('duo', 'vertical-controls', fill, { poseGuides: false }), /dv-g-res/);
  assert.match(DV.render('duo', 'vertical-controls', fill, { guides: true, poseGuides: false }), /dv-g-res/, 'Guides on still draws them');
  const wire = wireForPose(layout, layout.screens[0], 'duo', 'vertical-controls').wire;
  assert.doesNotMatch(renderFlatScreen('duo', 'vertical-controls', wire, { poseGuides: false }).html, /st-guides/);
  assert.match(renderFlatScreen('duo', 'vertical-controls', wire, {}).html, /st-guides/);
});
