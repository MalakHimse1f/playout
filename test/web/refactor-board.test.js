// PL-197, PL-212: the refactor board's layout: a step matrix. Steps across, yours as the first row and each app a row
// below, a screen per cell, each finding right under the screen it is about. It reads by position: no key, no arrow web.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { CAPTION, COL_W, FINDING_PX, estimate, layoutBoard, openingView, summaryLine } from '../../src/web/js/board/layout.js';
import { crosses } from '../../src/web/js/board/route.js';

const STEPS = ['Welcome', 'Create account', 'Account form', 'Notifications', 'Connect bank', 'Dashboard'];
const APPS = ['YNAB', 'Monarch', 'Copilot', 'Rocket Money', 'Goodbudget'];

/** The board as the server reads it: a six-screen onboarding compared with five apps, three findings. */
function onboarding() {
  const steps = STEPS.map((title, i) => ({ id: `step-${i + 1}`, title }));
  const rows = [{ id: 'yours', kind: 'yours', title: 'Yours', source: null, note: '', more: false, screens: STEPS.map((title, i) => ({ id: `y${i + 1}`, title, w: 390, h: 844 })) }];
  const cells = steps.map((s, i) => ({ row: 'yours', step: s.id, screen: `y${i + 1}` }));
  APPS.forEach((title, a) => {
    const id = title.toLowerCase().replace(/ /g, '-');
    rows.push({ id, kind: 'app', title, source: { name: 'Mobbin', url: `https://mobbin.com/${id}` }, note: `${title} does it its way`, more: a >= 3, screens: [1, 2, 3, 4].map((n) => ({ id: `s${n}`, title: `Step ${n}`, w: 390, h: a === 1 ? 600 : 844 })) });
    for (const [n, step] of [[1, 'step-1'], [2, 'step-2'], [3, a % 2 ? 'step-5' : 'step-6']]) cells.push({ row: id, step, screen: `s${n}` });
  });
  const findings = [
    { id: 'f1', text: 'Asks for the bank before showing any value', row: 'yours', step: 'step-5' },
    { id: 'f2', text: 'Lets you connect the bank later', row: 'monarch', step: 'step-5' },
    { id: 'f3', text: 'Asks phone and birth date with no reason', row: 'yours', step: 'step-3' },
  ];
  return { title: 'Refactor onboarding', about: 'onboarding', question: 'How soon should we ask for the bank?', takeaway: 'Show value before the bank.', steps, rows, cells, findings, arrows: [] };
}

const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('steps are columns and rows are apps: every screen of a step shares its column, yours is the first row', () => {
  const board = onboarding();
  const placed = layoutBoard(board);
  const step = new Map(placed.steps.map((s) => [s.id, s]));
  for (const c of board.cells.filter((x) => !board.rows.find((r) => r.id === x.row).more)) {
    const box = placed.cells.get(`${c.row}/${c.step}`);
    assert.equal(box.x, step.get(c.step).x, `${c.row} at ${c.step} is in its step's column`);
    assert.equal(box.w, COL_W);
  }
  const rows = placed.rows;
  assert.deepEqual(rows.map((r) => r.id), ['yours', 'ynab', 'monarch', 'copilot'], 'yours first, then the three apps of the overview');
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i].y >= rows[i - 1].y + rows[i - 1].h, 'rows run down in order');
  for (const s of placed.steps) assert.ok(s.y + s.h <= rows[0].y, 'the steps are named above the rows');
  for (const [key, box] of placed.cells) {
    const row = rows.find((r) => r.id === key.split('/')[0]);
    assert.ok(box.y >= row.y && box.y + box.h <= row.y + row.h, `${key} is inside its row`);
  }
  assert.ok(![...placed.cells.keys()].some((k) => k.startsWith('rocket-money/')), 'apps past the overview are not drawn until asked for');
});

test('a finding sits right under the screen it is about, closer to it than to the next row', () => {
  const board = onboarding();
  const placed = layoutBoard(board);
  for (const f of board.findings) {
    const note = placed.findings.get(f.id);
    const cell = placed.cells.get(`${f.row}/${f.step}`);
    assert.equal(note.x, cell.x, `${f.id} is in its screen's column`);
    const gap = note.y - (cell.y + cell.h);
    assert.ok(gap >= 0 && gap <= 12, `${f.id} is ${gap}px under its screen`);
    const row = placed.rows.find((r) => r.id === f.row);
    const next = placed.rows[placed.rows.indexOf(row) + 1];
    assert.ok(note.y + note.h <= row.y + row.h && (!next || next.y - (row.y + row.h) > gap), 'inside its row, and the gap to the next row is wider');
  }
});

test('nothing overlaps, there are no arrows by default, and the layout is the same every time', () => {
  const board = onboarding();
  const placed = layoutBoard(board);
  const boxes = [...placed.cells.values(), ...placed.findings.values(), ...placed.steps];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) assert.ok(!overlap(boxes[i], boxes[j]), `${i} and ${j}`);
  for (const box of [...placed.rows, ...boxes]) assert.ok(box.x + box.w <= placed.w && box.y + box.h <= placed.h, 'everything is on the board');
  assert.deepEqual(placed.arrows, []);
  assert.deepEqual(layoutBoard(board), layoutBoard(board));
  const tall = layoutBoard(board, { heightOf: () => 300 });
  assert.equal(tall.findings.get('f1').h, 300, 'the measured height is used');
  assert.equal(summaryLine(board), '5 apps · 6 steps · 3 findings');
});

test('a tall phone screen shows its top in the matrix and opens whole in its row\'s flow', () => {
  const board = onboarding();
  const placed = layoutBoard(board, { open: new Set(['ynab']) });
  const cell = placed.cells.get('yours/step-1');
  assert.ok(cell.h - CAPTION <= COL_W * 0.75 + 1, 'the matrix crops a phone screen to its top');
  const flow = placed.flows.get('ynab');
  assert.equal(flow.length, 4, 'the whole flow, every screen in order');
  for (let i = 1; i < flow.length; i++) assert.ok(flow[i].x > flow[i - 1].x && flow[i].y === flow[0].y);
  assert.ok(flow[0].h - CAPTION > flow[0].w * 2, 'a flow screen is shown whole');
  const row = placed.rows.find((r) => r.id === 'ynab');
  assert.ok(flow.every((b) => b.y + b.h <= row.y + row.h), 'the flow opens inside its row');
  const closed = layoutBoard(board);
  assert.ok(placed.rows.find((r) => r.id === 'monarch').y > closed.rows.find((r) => r.id === 'monarch').y, 'the rows below move down');
  const more = layoutBoard(board, { more: true });
  assert.deepEqual(more.rows.map((r) => r.id), ['yours', 'ynab', 'monarch', 'copilot', 'rocket-money', 'goodbudget'], 'and the other apps are a click away');
});

test('an arrow, when a finding has one, goes from the finding to its screen without crossing another', () => {
  const board = onboarding();
  board.arrows = [{ id: 'a1', from: 'f2', to: { row: 'yours', step: 'step-6' }, label: 'skips ahead' }, { id: 'a2', from: 'f3', to: { row: 'rocket-money', step: 'step-1' }, label: '' }];
  const placed = layoutBoard(board);
  assert.deepEqual(placed.arrows.map((a) => a.id), ['a1'], 'an arrow to a row not on the board is not drawn');
  const arrow = placed.arrows[0];
  const ends = [placed.findings.get('f2'), placed.cells.get('yours/step-6')];
  const others = [...placed.cells.values(), ...placed.findings.values()].filter((b) => !ends.includes(b));
  for (const box of others) for (let i = 1; i < arrow.points.length; i++) assert.ok(!crosses(arrow.points[i - 1], arrow.points[i], box), 'it crosses no other screen or finding');
});

test('the board opens on the decision, with no key, and its findings readable', () => {
  const canvas = fs.readFileSync(new URL('../../src/web/js/board/canvas.js', import.meta.url), 'utf8');
  assert.doesNotMatch(canvas, /legend|Sticky = |Arrow = /i, 'no key telling people what stickies and arrows are');
  assert.match(canvas, /data\.question[\s\S]*data\.takeaway/, 'the question and the takeaway head the board');
  const css = fs.readFileSync(new URL('../../src/web/css/board.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /rb-legend/);
  assert.match(css, new RegExp(`\\.rb-finding p \\{ font-size: ${FINDING_PX}px`), 'the finding size the layout assumes');

  const board = onboarding();
  const placed = layoutBoard(board);
  const desk = openingView(placed, board, { w: 1440, h: 760 });
  assert.equal(desk.fit, true, 'a desk opens on the whole matrix at Fit');
  assert.ok(desk.zoom * FINDING_PX >= 11, `findings are ${(desk.zoom * FINDING_PX).toFixed(1)}px at Fit`);
  const phone = openingView(placed, board, { w: 390, h: 640 });
  assert.equal(phone.fit, false);
  assert.ok(phone.zoom * FINDING_PX >= 11 - 1e-9);
  const first = placed.findings.get('f1');
  assert.ok(first.x * phone.zoom - phone.left >= 0 && (first.x + first.w) * phone.zoom - phone.left <= 390, 'a phone opens with the first finding in view');
  assert.equal(estimate({ text: '' }), 30);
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

test('opening a row or more apps keeps the zoom: a board at Fit is not fitted again when it grows', () => {
  const canvas = fs.readFileSync(new URL('../../src/web/js/board/canvas.js', import.meta.url), 'utf8');
  const redraw = canvas.slice(canvas.indexOf('function redraw()'), canvas.indexOf('function paint('));
  assert.match(redraw, /zoom\.keep\(\)[\s\S]*draw\(\)/, 'redraw keeps the zoom before it draws');
  const zoom = fs.readFileSync(new URL('../../src/web/js/zoom.js', import.meta.url), 'utf8');
  assert.match(zoom, /keep\(\) \{ fitted = false; \}/, 'keep() stops refitting when the canvas changes size');
});

test('row names stay pinned at the left edge while the matrix scrolls across (a phone)', () => {
  const css = fs.readFileSync(new URL('../../src/web/css/board.css', import.meta.url), 'utf8');
  const rule = css.match(/\.rb-row header \{([^}]*)\}/)?.[1] ?? '';
  assert.match(rule, /position: sticky/);
  assert.match(rule, /left: 0/);
  assert.match(rule, /background:/, 'readable over the screens it passes');
  assert.match(rule, /z-index: [5-9]/, 'above the screens and findings');
});
