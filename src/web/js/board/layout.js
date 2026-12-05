// The refactor board's layout (PL-197, a step matrix since PL-212): where every step, row, screen and finding goes.
// Pure: the page measures what it cannot know (a finding's height) and passes it in, so the layout is the same in a
// test as on the page.
//
//              Welcome    Create account    Connect bank    ...      the steps, in order
//   Yours      [screen]   [screen]          [screen]                 the person's screens, framed in ink
//                         [finding]                                  a finding sits right under the screen it is about
//   YNAB       [screen]                     [screen]                 an app's screen at each step, blanks where it has none
//   ...
//
// The board reads by position: the column is the step, the row is the app. Arrows are rare (a finding has at most one,
// and only when position cannot show the link); they route through the gaps between rows and columns (route.js).

import { routeArrow } from './route.js';

export { anchor, curve, facing } from './route.js';

export const COL_W = 220;          // a step's column: its screens and findings are this wide
export const FLOW_W = 132;         // a screen in an opened row's whole flow
export const PHONE = 19.5 / 9;     // the height of a screen whose image is missing, per unit of width
export const THUMB = 0.9;          // in the matrix a tall screen shows its top, at most this high per unit of width
export const CAPTION = 30;         // a screen's title under it
export const FINDING_PX = 24;      // the size of a finding's words at 100% (board.css)
const MARGIN = 48;                 // around the board
const LABEL_W = 176;               // the row names, on the left
const COL_GAP = 28;                // between steps
const ROW_GAP = 40;                // between rows: wider than a screen and its finding, so each pair reads as one
const NOTE_GAP = 10;               // between a screen and its finding
const HEAD = 56;                   // the step names, on top
const PAD = 16;                    // inside a row's frame
const FLOW_HEAD = 34;              // an opened row's note, above its flow
const FLOW_GAP = 16;               // between screens of a flow

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Height over width of a screen's picture, kept between a wide banner and a tall phone. */
export function imageRatio(screen) {
  return screen?.w && screen?.h ? clamp(screen.h / screen.w, 0.45, 2.4) : PHONE;
}

/** A screen's height in the matrix: its top at most THUMB high, and its title. */
export const cellHeight = (screen) => Math.round(COL_W * Math.min(imageRatio(screen), THUMB)) + CAPTION;

/** A screen's height in an opened flow: the whole picture, and its title. */
export const flowHeight = (screen) => Math.round(FLOW_W * imageRatio(screen)) + CAPTION;

/** A finding's height before it is drawn: about 14 characters a line at its size. The page measures the real one. */
export function estimate(finding) {
  return 30 + Math.ceil((finding.text?.length ?? 0) / 14) * 31;
}

/** The rows on the board: "Yours" and the overview's apps, and the rest when `more` is on. */
export const visibleRows = (board, more = false) => board.rows.filter((r) => more || !r.more);

/**
 * The whole board: { w, h, steps: [{ id, x, y, w, h }], rows: [{ id, x, y, w, h, flow }], cells: Map "row/step" →
 * { x, y, w, h, screen }, findings: Map id → { x, y, w, h }, flows: Map row → [{ id, x, y, w, h }], arrows }.
 * `open` is the rows whose whole flow is shown; `more` shows the apps past the overview.
 */
export function layoutBoard(board, { heightOf = estimate, open = new Set(), more = false } = {}) {
  const rows = visibleRows(board, more);
  const shown = new Set(rows.map((r) => r.id));
  const colX = new Map(board.steps.map((s, i) => [s.id, MARGIN + LABEL_W + i * (COL_W + COL_GAP)]));
  const screenOf = (row, id) => row.screens.find((s) => s.id === id) ?? null;
  const cells = new Map();
  const findings = new Map();
  const flows = new Map();
  const outRows = [];
  const right = MARGIN + LABEL_W + Math.max(1, board.steps.length) * (COL_W + COL_GAP) - COL_GAP;

  let y = MARGIN + HEAD;
  for (const row of rows) {
    const top = y + PAD;
    const mine = board.cells.filter((c) => c.row === row.id);
    let bottom = top + 40;
    for (const c of mine) {
      const screen = screenOf(row, c.screen);
      const box = { x: colX.get(c.step), y: top, w: COL_W, h: cellHeight(screen), screen: c.screen };
      cells.set(`${row.id}/${c.step}`, box);
      bottom = Math.max(bottom, box.y + box.h);
    }
    for (const f of board.findings.filter((x) => x.row === row.id)) {
      const cell = cells.get(`${row.id}/${f.step}`);
      const box = { x: colX.get(f.step), y: (cell ? cell.y + cell.h : top) + NOTE_GAP, w: COL_W, h: heightOf(f) };
      findings.set(f.id, box);
      bottom = Math.max(bottom, box.y + box.h);
    }
    let flow = null;
    if (open.has(row.id) && row.screens.length) {
      const fy = bottom + ROW_GAP / 2 + FLOW_HEAD;
      const boxes = row.screens.map((s, i) => ({ id: s.id, x: MARGIN + LABEL_W + i * (FLOW_W + FLOW_GAP), y: fy, w: FLOW_W, h: flowHeight(s) }));
      flows.set(row.id, boxes);
      flow = { y: fy - FLOW_HEAD };
      bottom = Math.max(...boxes.map((b) => b.y + b.h));
    }
    const box = { id: row.id, x: MARGIN, y, w: Math.max(right, ...(flows.get(row.id) ?? []).map((b) => b.x + b.w)) + PAD - MARGIN, h: bottom + PAD - y, flow };
    outRows.push(box);
    y = box.y + box.h + ROW_GAP;
  }
  const steps = board.steps.map((s) => ({ id: s.id, x: colX.get(s.id), y: MARGIN, w: COL_W, h: HEAD - 12 }));
  const w = Math.max(right + PAD, ...outRows.map((r) => r.x + r.w)) + MARGIN;
  const h = Math.max(y - ROW_GAP, MARGIN + HEAD) + MARGIN;

  // Arrows: the lanes are the gaps between the columns and between the rows, and the margins.
  const xs = [MARGIN / 2, MARGIN + LABEL_W - COL_GAP / 2, ...board.steps.map((s) => colX.get(s.id) + COL_W + COL_GAP / 2), w - MARGIN / 2].filter((x) => x > 0 && x < w);
  const ys = [MARGIN / 2, ...outRows.map((r) => r.y + r.h + ROW_GAP / 2), h - MARGIN / 2].filter((v) => v > 0 && v < h);
  const lanes = { xs, ys, w, h };
  const boxes = [...cells.values(), ...findings.values()];
  const arrows = board.arrows.flatMap((a) => {
    const from = findings.get(a.from);
    const to = cells.get(`${a.to.row}/${a.to.step}`) ?? null;
    if (!from || !to || !shown.has(a.to.row)) return [];
    const target = { ...to, h: to.h - CAPTION, foot: CAPTION };
    const obstacles = boxes.filter((b) => b !== from && b !== to);
    const end = (box) => ({ box, frame: null, side: 'auto', others: [] });
    return [{ id: a.id, from: a.from, to: `${a.to.row}/${a.to.step}`, label: a.label, ...routeArrow(end(from), end(target), obstacles, lanes, a.id) }];
  });

  return { w, h, steps, rows: outRows, cells, findings, flows, arrows };
}

/** The line under the board's title: what it compares, and how much more is a click away. */
export function summaryLine(board) {
  const n = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
  const apps = board.rows.filter((r) => r.kind !== 'yours');
  return [n(apps.length, 'app'), n(board.steps.length, 'step'), n(board.findings.length, 'finding')].join(' · ');
}

/**
 * Where the board opens in a view of { w, h }: all of it when a finding's words can still be read (at least `minText`
 * pixels); else as wide as the view allows while they can, from the top left, scrolled across to the first finding
 * when it would be out of view. { fit, zoom, left?, top? }.
 */
export function openingView(placed, board, view, { minText = 11 } = {}) {
  const all = Math.min(1, view.w / placed.w, view.h / placed.h);
  if (all * FINDING_PX >= minText) return { fit: true, zoom: all };
  const zoom = clamp(view.w / placed.w, minText / FINDING_PX, 1);
  const first = board.findings.map((f) => placed.findings.get(f.id)).find(Boolean);
  const left = first && (first.x + first.w) * zoom > view.w ? Math.max(0, first.x * zoom - 16) : 0;
  return { fit: false, zoom, left, top: 0 };
}
