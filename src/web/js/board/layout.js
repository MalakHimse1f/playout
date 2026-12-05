// The refactor board's layout (PL-197): where every group, card and arrow goes. Pure: the page measures what it
// cannot know (a sticky's height) and passes it in, so the layout is the same in a test as on the page.
//
//   left        "Yours": the person's current screens and the stickies about them
//   middle      stickies and text cards in no group: the patterns found, stacked
//   right       one group per app, in up to three masonry columns
//
// Arrows (route.js) are curves that cross no group, screen or sticky: direct when the way is clear, else through the
// gaps between groups.

import { routeArrow } from './route.js';

export { anchor, curve, facing } from './route.js';

export const CARD_W = { image: 172, sticky: 204, text: 244 };
export const PHONE = 19.5 / 9;    // the height of a screen whose image is missing, per unit of width
const MARGIN = 80;                // around the board
const GAP = 150;                  // between the three areas, room for arrows
const COLUMN_GAP = 72;            // between app columns
const STACK_GAP = 64;             // between groups in one column
const PAD = 22;                   // inside a group
const HEAD = 62;                  // a group's name and source
const NOTE = 20;                  // a group's note under its name
const GUTTER = 18;                // between cards in a group
const PER_ROW = 4;                // screens in one row of a group
export const CAPTION = 30;        // a screen's title under it

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** A screen card's height: its picture at the card's width, and the caption under it. */
export const screenHeight = (card) => Math.round(CARD_W.image * imageRatio(card)) + CAPTION;

/** A sticky's height before it is drawn: about 20 characters a line. The page measures the real one. */
export function estimate(card) {
  if (card.kind === 'image') return screenHeight(card);
  const lines = Math.ceil((card.text?.length ?? 0) / (card.kind === 'text' ? 30 : 20)) + (card.label || card.title ? 1 : 0);
  return 30 + lines * 21;
}

/** Height over width of an image card's picture, kept between a wide banner and a tall phone. */
export function imageRatio(card) {
  return card.w && card.h ? clamp(card.h / card.w, 0.45, 2.4) : PHONE;
}

/** Cards in rows of at most `per` that are no wider than `max`: their boxes, relative to the rows' top left. */
function rows(cards, heightOf, per, max = Infinity) {
  const boxes = [];
  let x = 0, y = 0, tall = 0, wide = 0, inRow = 0;
  for (const card of cards) {
    const w = CARD_W[card.kind];
    if (inRow && (inRow >= per || x + w > max)) { y += tall + GUTTER; x = 0; tall = 0; inRow = 0; }
    const h = heightOf(card);
    boxes.push({ id: card.id, x, y, w, h });
    x += w + GUTTER; tall = Math.max(tall, h); wide = Math.max(wide, x - GUTTER); inRow += 1;
  }
  return { boxes, w: wide, h: boxes.length ? y + tall : 0 };
}

/** One group's box and its cards' boxes, relative to the group's top left: its screens, then its stickies under them. */
function groupBox(group, cards, heightOf) {
  const screens = rows(cards.filter((c) => c.kind === 'image'), heightOf, PER_ROW);
  const notes = rows(cards.filter((c) => c.kind !== 'image'), heightOf, 3, Math.max(screens.w, CARD_W.sticky * 2 + GUTTER));
  const top = HEAD + (group.note ? NOTE : 0);
  const below = top + screens.h + (screens.h && notes.h ? GUTTER + 6 : 0);
  const boxes = [
    ...screens.boxes.map((b) => ({ ...b, x: b.x + PAD, y: b.y + top })),
    ...notes.boxes.map((b) => ({ ...b, x: b.x + PAD, y: b.y + below })),
  ];
  return { id: group.id, w: Math.max(260, Math.max(screens.w, notes.w) + PAD * 2), h: below + notes.h + PAD, boxes };
}

/** How many app columns: one or two apps stack, three or four take two columns, more take three. */
export const appColumns = (n) => clamp(Math.ceil(n / 2), 1, 3);

/**
 * The whole board: { w, h, groups: [{ id, x, y, w, h }], cards: Map id → { x, y, w, h }, arrows: [{ id, d, mid, from, to }] }.
 * `heightOf(card)` gives a card's height (the page measures; the estimate stands in otherwise).
 */
export function layoutBoard(board, heightOf = estimate) {
  const byGroup = new Map(board.groups.map((g) => [g.id, []]));
  const loose = [];
  for (const card of board.cards) (byGroup.get(card.group) ?? loose).push(card);
  const groups = new Map(board.groups.map((g) => [g.id, groupBox(g, byGroup.get(g.id), heightOf)]));
  const placed = new Map(); // group id → { x, y }
  const yours = board.groups.filter((g) => g.kind === 'yours');
  const apps = board.groups.filter((g) => g.kind !== 'yours');

  // Left: "Yours", one above the other if the research wrote more than one.
  let x = MARGIN, y = MARGIN, right = MARGIN;
  for (const g of yours) {
    placed.set(g.id, { x, y });
    y += groups.get(g.id).h + STACK_GAP;
    right = Math.max(right, x + groups.get(g.id).w);
  }
  const middleX = yours.length ? right + GAP : MARGIN;

  // Right: the apps, each to the column that is shortest so far.
  const loosed = rows(loose, heightOf, 1);
  const width = Math.max(0, ...loosed.boxes.map((b) => b.w));
  const appsX = loose.length ? middleX + width + GAP : middleX;
  const columns = Array.from({ length: appColumns(apps.length) }, () => ({ h: 0, w: 0, groups: [] }));
  for (const g of apps) {
    const column = columns.reduce((a, b) => (b.h < a.h ? b : a));
    column.groups.push(g.id);
    column.h += groups.get(g.id).h + STACK_GAP;
    column.w = Math.max(column.w, groups.get(g.id).w);
  }
  let cx = appsX;
  for (const column of columns) {
    let cy = MARGIN;
    for (const gid of column.groups) { placed.set(gid, { x: cx, y: cy }); cy += groups.get(gid).h + STACK_GAP; }
    if (column.groups.length) cx += column.w + COLUMN_GAP;
  }

  const bottom = Math.max(MARGIN, ...[...placed].map(([gid, at]) => at.y + groups.get(gid).h));
  const cards = new Map();
  const outGroups = [];
  for (const g of board.groups) {
    const at = placed.get(g.id);
    const box = groups.get(g.id);
    outGroups.push({ id: g.id, x: at.x, y: at.y, w: box.w, h: box.h });
    for (const b of box.boxes) cards.set(b.id, { x: at.x + b.x, y: at.y + b.y, w: b.w, h: b.h });
  }
  // Middle: the patterns, a column centered beside the groups, a little looser than a grid.
  const middleTop = MARGIN + Math.max(0, (bottom - MARGIN - loosed.h - (loose.length - 1) * (GAP / 3 - GUTTER)) / 2);
  loosed.boxes.forEach((b, i) => cards.set(b.id, { x: middleX + (i % 2 ? 18 : 0), y: middleTop + b.y + i * (GAP / 3 - GUTTER), w: b.w, h: b.h }));

  const all = [...outGroups, ...cards.values()];
  const w = Math.max(...all.map((b) => b.x + b.w), MARGIN) + MARGIN;
  const h = Math.max(...all.map((b) => b.y + b.h), MARGIN) + MARGIN;

  // The lanes arrows may take: the margins, the gaps between the areas and columns, and between stacked groups.
  const xs = new Set([MARGIN / 2, w - MARGIN / 2]);
  const ys = new Set([MARGIN / 2, h - MARGIN / 2]);
  if (yours.length) xs.add((right + middleX) / 2);
  if (loose.length) xs.add((middleX + width + 18 + appsX) / 2);
  for (const g of outGroups) {
    xs.add(g.x + g.w + (g.x + g.w < appsX ? GAP : COLUMN_GAP) / 2);
    ys.add(g.y + g.h + STACK_GAP / 2);
  }
  const lanes = { xs: [...xs].filter((x) => x > 0 && x < w).sort((a, b) => a - b), ys: [...ys].filter((y) => y > 0 && y < h).sort((a, b) => a - b), w, h };

  // An arrow to a screen meets its picture from the side or above, and the title under it from below.
  const kinds = new Map(board.cards.map((c) => [c.id, c.kind]));
  const groupOf = new Map(board.cards.map((c) => [c.id, c.group]));
  const frameOf = new Map(outGroups.map((g) => [g.id, g]));
  const end = (e, other) => {
    const card = cards.get(e.id);
    if (!card) return frameOf.has(e.id) ? { box: frameOf.get(e.id), frame: null, side: e.side, others: [], group: e.id } : null;
    const group = groupOf.get(e.id);
    const box = kinds.get(e.id) === 'image' ? { ...card, h: card.h - CAPTION, foot: CAPTION } : card;
    const others = group ? [...cards].filter(([cid]) => cid !== e.id && cid !== other && groupOf.get(cid) === group).map(([, b]) => b) : [];
    return { box, frame: frameOf.get(group) ?? null, side: e.side, others, group };
  };
  const arrows = board.arrows.flatMap((a) => {
    const from = end(a.from, a.to.id), to = end(a.to, a.from.id);
    if (!from || !to) return [];
    const mine = new Set([a.from.id, a.to.id, from.group, to.group].filter(Boolean));
    const obstacles = [
      ...outGroups.filter((g) => !mine.has(g.id)),
      ...[...cards].filter(([cid]) => !mine.has(cid) && !mine.has(groupOf.get(cid))).map(([, b]) => b),
    ];
    return [{ id: a.id, from: a.from.id, to: a.to.id, label: a.label, ...routeArrow(from, to, obstacles, lanes, a.id) }];
  });

  return { w, h, groups: outGroups, cards, arrows };
}

/** The line under the board's title: how many apps and screens it compares. */
export function summaryLine(board) {
  const apps = board.groups.filter((g) => g.kind !== 'yours').length;
  const screens = board.cards.filter((c) => c.kind === 'image').length;
  const findings = board.cards.filter((c) => c.kind === 'sticky').length;
  const n = (count, one, many) => `${count} ${count === 1 ? one : many}`;
  return [n(apps, 'app', 'apps'), n(screens, 'screen', 'screens'), n(findings, 'finding', 'findings')].join(' · ');
}

/** The size of a sticky's words, in pixels at 100% (board.css). */
export const STICKY_PX = 17;

/**
 * Where the board opens in a view of { w, h }: all of it when a sticky's words can still be read (at least `minText`
 * pixels), else at a readable zoom on "Yours" and the first pattern beside it. { fit } or { zoom, left, top }.
 */
export function openingView(placed, board, view, { minText = 11, pad = 40 } = {}) {
  const all = Math.min(1, view.w / placed.w, view.h / placed.h);
  if (all * STICKY_PX >= minText) return { fit: true, zoom: all };
  const yours = new Set(board.groups.filter((g) => g.kind === 'yours').map((g) => g.id));
  const pattern = board.cards.find((c) => !c.group);
  const focus = [...placed.groups.filter((g) => yours.has(g.id)), ...(pattern ? [placed.cards.get(pattern.id)] : [])];
  if (!focus.length && placed.groups.length) focus.push(placed.groups[0]);
  const x = Math.min(...focus.map((b) => b.x)), y = Math.min(...focus.map((b) => b.y));
  const r = { x, y, w: Math.max(...focus.map((b) => b.x + b.w)) - x, h: Math.max(...focus.map((b) => b.y + b.h)) - y };
  const zoom = clamp(Math.min(view.w / (r.w + pad * 2), view.h / (r.h + pad * 2)), minText / STICKY_PX, 1);
  return { fit: false, zoom, left: Math.max(0, (r.x - pad) * zoom), top: Math.max(0, (r.y - pad) * zoom) };
}
