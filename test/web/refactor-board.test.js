// PL-197: the refactor board's layout: yours on the left, one group per app, findings joined to screens by curves.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { CAPTION, CARD_W, STICKY_PX, anchor, appColumns, curve, estimate, layoutBoard, openingView, summaryLine } from '../../src/web/js/board/layout.js';
import { crosses } from '../../src/web/js/board/route.js';

const APPS = ['Headspace', 'Duolingo', 'Notion', 'Strava', 'Calm'];

/** The board as the server reads it: research for "onboarding" that found five apps. */
function onboarding() {
  const groups = [{ id: 'yours', kind: 'yours', title: 'Yours', source: null }];
  const cards = ['Create account', 'Verify email', 'Home'].map((title, i) => ({ id: `yours-${i + 1}`, group: 'yours', kind: 'image', title, app: 'Yours', w: 390, h: 844 }));
  cards.push({ id: 'finding', group: 'yours', kind: 'sticky', label: 'Breaks convention', text: 'Asks for an account before showing any value' });
  APPS.forEach((title, a) => {
    const id = title.toLowerCase();
    groups.push({ id, kind: 'app', title, source: { name: 'Mobbin', url: `https://mobbin.com/apps/${id}` } });
    for (let n = 1; n <= 2 + (a % 3); n++) cards.push({ id: `${id}-${n}`, group: id, kind: 'image', title: `Step ${n}`, app: title, w: 390, h: a === 2 ? 600 : 844 });
    cards.push({ id: `${id}-note`, group: id, kind: 'sticky', text: `${title} lets you try a session before it asks who you are` });
  });
  cards.push({ id: 'pattern', group: null, kind: 'sticky', label: 'Pattern', text: 'Value first: sign-up comes after the first session' });
  cards.push({ id: 'pattern-2', group: null, kind: 'text', title: 'Progressive profile', text: 'Ask for a name and goals one at a time, when they are needed.' });
  const arrows = [
    { id: 'a1', from: { id: 'finding', side: 'auto' }, to: { id: 'yours-1', side: 'auto' }, label: '' },
    { id: 'a2', from: { id: 'pattern', side: 'auto' }, to: { id: 'headspace-1', side: 'auto' }, label: 'this example shows it' },
    { id: 'a3', from: { id: 'pattern', side: 'right' }, to: { id: 'calm', side: 'left' }, label: '' },
  ];
  return { title: 'Onboarding', about: 'onboarding', groups, cards, arrows };
}

const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const within = (inner, outer) => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;

test('yours is one group on the left, each app has its own group, and every screen sits in its group', () => {
  const board = onboarding();
  const placed = layoutBoard(board);
  const group = new Map(placed.groups.map((g) => [g.id, g]));
  const yours = group.get('yours');
  for (const app of APPS) assert.ok(group.get(app.toLowerCase()).x > yours.x + yours.w, `${app} is right of yours`);
  for (const card of board.cards.filter((c) => c.group)) assert.ok(within(placed.cards.get(card.id), group.get(card.group)), `${card.id} is inside ${card.group}`);
  const pattern = placed.cards.get('pattern');
  assert.ok(pattern.x > yours.x + yours.w && pattern.x + pattern.w < Math.min(...placed.groups.slice(1).map((g) => g.x)), 'patterns stand between yours and the apps');
  assert.ok(placed.w > 0 && placed.h > 0);
  for (const box of [...placed.groups, ...placed.cards.values()]) assert.ok(box.x + box.w <= placed.w && box.y + box.h <= placed.h, 'everything is on the board');
});

test('nothing overlaps, so the board stays readable at any zoom', () => {
  const placed = layoutBoard(onboarding());
  const groups = placed.groups;
  for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) assert.ok(!overlap(groups[i], groups[j]), `${groups[i].id} and ${groups[j].id}`);
  const cards = [...placed.cards];
  for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) assert.ok(!overlap(cards[i][1], cards[j][1]), `${cards[i][0]} and ${cards[j][0]}`);
  assert.equal(appColumns(5), 3);
  assert.equal(appColumns(1), 1);
  assert.equal(appColumns(8), 3);
});

test('a finding about yours is a sticky, and a curved arrow from it ends on your screen', () => {
  const board = onboarding();
  const placed = layoutBoard(board);
  const arrow = placed.arrows.find((a) => a.from === 'finding');
  assert.equal(arrow.to, 'yours-1');
  const screen = placed.cards.get('yours-1');
  const end = anchor({ ...screen, h: screen.h - CAPTION, foot: CAPTION }, arrow.end.side); // the picture, or below its title
  assert.deepEqual([arrow.end.x, arrow.end.y], [Math.round(end.x * 10) / 10, Math.round(end.y * 10) / 10], 'the arrow ends on the screen\'s edge');
  const [x0, y0, x1, y1, x2, y2, x3, y3] = arrow.d.replace(/[MC]/g, ' ').trim().split(/\s+/).map(Number);
  const cross = (ax, ay, bx, by) => ax * by - ay * bx;
  assert.ok(Math.abs(cross(x1 - x0, y1 - y0, x3 - x0, y3 - y0)) + Math.abs(cross(x2 - x0, y2 - y0, x3 - x0, y3 - y0)) > 1, 'it curves');
  assert.equal(anchor({ x: 0, y: 0, w: 10, h: 10, foot: CAPTION }, 'bottom').y, 10 + CAPTION, 'from below, an arrow meets a screen under its title, not across it');
  const sides = placed.arrows.find((a) => a.id === 'a3');
  assert.deepEqual([sides.start.side, sides.end.side, sides.to], ['right', 'left', 'calm'], 'named sides are kept; an arrow may point at a group');
  assert.equal(placed.arrows.find((a) => a.id === 'a2').label, 'this example shows it');
});

test('two ends in line still meet with a curve', () => {
  const a = { x: 0, y: 0, w: 100, h: 50 };
  const b = { x: 400, y: 0, w: 100, h: 50 };
  const { d, start, end } = curve(a, b, 'auto', 'auto', 'x');
  assert.deepEqual([start.side, end.side], ['right', 'left']);
  const ys = d.replace(/[MC]/g, ' ').trim().split(/\s+/).map(Number).filter((_, i) => i % 2);
  assert.ok(new Set(ys).size > 1, 'the control points leave the line');
});

test('the layout is the same every time and uses the measured heights', () => {
  const board = onboarding();
  assert.deepEqual(layoutBoard(board), layoutBoard(board));
  const tall = layoutBoard(board, (c) => (c.kind === 'image' ? estimate(c) : 300));
  assert.equal(tall.cards.get('finding').h, 300);
  assert.equal(tall.cards.get('finding').w, CARD_W.sticky);
  assert.equal(summaryLine(board), '5 apps · 17 screens · 7 findings');
});

test('the board opens at /p/:project/f/:feature/refactor and pans and zooms like the other canvases', () => {
  const app = fs.readFileSync(new URL('../../src/web/js/app.js', import.meta.url), 'utf8');
  assert.match(app, /name: 'refactor', re: \/\^\\\/p\\\/\(\[\^\/\]\+\)\\\/f\\\/\(\[\^\/\]\+\)\\\/refactor/);
  assert.ok(app.indexOf("name: 'refactor'") < app.indexOf("name: 'feature'"), 'before the workspace route takes it as a step');
  const canvas = fs.readFileSync(new URL('../../src/web/js/board/canvas.js', import.meta.url), 'utf8');
  assert.match(canvas, /canvasZoom\(\{ canvas, content: board \}\)/);
  assert.doesNotMatch(canvas, /innerHTML|iframe/, 'nothing on the board runs a script of its own');
  const index = fs.readFileSync(new URL('../../src/web/index.html', import.meta.url), 'utf8');
  assert.match(index, /\/web\/css\/board\.css/);
});

/** The board with long arrows: from the middle to screens in the second and third app columns, and across rows. */
function crowded() {
  const board = onboarding();
  board.arrows.push(
    { id: 'b1', from: { id: 'pattern-2', side: 'auto' }, to: { id: 'notion-3', side: 'auto' }, label: '' },
    { id: 'b2', from: { id: 'pattern', side: 'auto' }, to: { id: 'strava-2', side: 'auto' }, label: '' },
    { id: 'b3', from: { id: 'pattern-2', side: 'auto' }, to: { id: 'duolingo-2', side: 'auto' }, label: '' },
    { id: 'b4', from: { id: 'headspace-note', side: 'auto' }, to: { id: 'yours-2', side: 'auto' }, label: '' },
  );
  return board;
}

test('no arrow crosses a group, screen or sticky other than the two it joins', () => {
  const board = crowded();
  const placed = layoutBoard(board);
  const groupOf = new Map(board.cards.map((c) => [c.id, c.group]));
  const grown = (r) => ({ x: r.x - 2, y: r.y - 2, w: r.w + 4, h: r.h + 4 });
  for (const arrow of placed.arrows) {
    const ends = new Set([arrow.from, arrow.to, groupOf.get(arrow.from), groupOf.get(arrow.to)].filter(Boolean));
    const others = [
      ...placed.groups.filter((g) => !ends.has(g.id)).map((g) => [g.id, g]),
      ...[...placed.cards].filter(([id]) => id !== arrow.from && id !== arrow.to),
    ];
    const pts = arrow.points;
    for (const [id, box] of others) {
      // The ends' own groups are crossed on the way out; nothing inside them is.
      if (ends.has(id)) continue;
      for (let i = 1; i < pts.length; i++) assert.ok(!crosses(pts[i - 1], pts[i], grown(box)), `${arrow.id} (${arrow.from} → ${arrow.to}) crosses ${id}`);
    }
  }
  assert.equal(placed.arrows.length, board.arrows.length);
  for (const arrow of placed.arrows) assert.ok(arrow.points.every((q) => q.x >= 0 && q.y >= 0 && q.x <= placed.w && q.y <= placed.h), `${arrow.id} stays on the board`);
});

test('every arrow is long enough to see: a sticky right under its screen is joined from the side', () => {
  const placed = layoutBoard(crowded());
  for (const arrow of placed.arrows) {
    const length = arrow.points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - arrow.points[i].x, p.y - arrow.points[i].y), 0);
    assert.ok(length >= 72, `${arrow.id} is ${Math.round(length)}px`);
  }
  const under = placed.arrows.find((a) => a.from === 'finding');
  assert.notEqual(under.start.side, 'top', 'not straight up the gap between them');
  assert.notEqual(under.end.side, 'bottom', 'nor down through the sticky to come back up');
});

test('the board opens readable: all of it when its stickies can be read, else yours and the first pattern', () => {
  const board = onboarding();
  const placed = layoutBoard(board);
  const wide = openingView(placed, board, { w: placed.w, h: placed.h });
  assert.deepEqual([wide.fit, wide.zoom], [true, 1], 'a window the size of the board');

  for (const view of [{ w: 1440, h: 806 }, { w: 390, h: 640 }]) {
    const open = openingView(placed, board, view);
    assert.equal(open.fit, false, `${view.w}: fitting all of it would be too small`);
    assert.ok(open.zoom * STICKY_PX >= 11 - 1e-9, `${view.w}: sticky words are ${(open.zoom * STICKY_PX).toFixed(1)}px`);
    const yours = placed.groups.find((g) => g.id === 'yours');
    assert.ok(open.left <= yours.x * open.zoom && open.top <= yours.y * open.zoom, `${view.w}: "Yours" is in view from its top left`);
  }
  const desk = openingView(placed, board, { w: 1440, h: 806 });
  const pattern = placed.cards.get('pattern');
  assert.ok((pattern.x + pattern.w) * desk.zoom - desk.left <= 1440, 'on a desk, the first pattern is in view too');
});
