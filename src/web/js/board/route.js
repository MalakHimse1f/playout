// Arrows on the refactor board (PL-197): a curve from one end to the other that crosses no group, screen or sticky
// on its way. A direct curve when the way is clear; otherwise a route through the gaps between groups (the lanes),
// drawn with round corners. An arrow too short to see attaches from the side instead.
//
// A box is { x, y, w, h, foot? } (a screen's foot is its title: an arrow from below meets the title, not the picture).
// An end's `frame` is the group it sits in, or null: it leaves its frame before it turns.

const NORMAL = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] };
const SIDES = Object.keys(NORMAL);
const LEAD = 22;          // how far past its frame an arrow goes straight before it turns
const MIN_LENGTH = 72;    // an arrow shorter than this attaches from the side
const INFLATE = 8;        // room kept around what an arrow passes
const RADIUS = 56;        // round corners on a routed arrow
const SAMPLES = 28;       // points along a direct curve, for the check

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const r1 = (n) => Math.round(n * 10) / 10;

/** The middle of one side of a box. A box with a `foot` is met below that foot. */
export function anchor(box, side) {
  const [nx, ny] = NORMAL[side];
  return { x: box.x + box.w / 2 + (nx * box.w) / 2, y: box.y + box.h / 2 + (ny * box.h) / 2 + (side === 'bottom' ? box.foot ?? 0 : 0) };
}

/** The side of `box` that faces `other`: left or right unless `other` is more above or below than beside. */
export function facing(box, other) {
  const dx = (other.x + other.w / 2) - (box.x + box.w / 2);
  const dy = (other.y + other.h / 2) - (box.y + box.h / 2);
  if (Math.abs(dx) * box.h >= Math.abs(dy) * box.w) return dx >= 0 ? 'right' : 'left';
  return dy >= 0 ? 'bottom' : 'top';
}

const seed = (text) => [...String(text)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

/** A curved arrow from one box to another: { d, mid, start, end, points }. "auto" sides face each other. */
export function curve(from, to, fromSide = 'auto', toSide = 'auto', key = '') {
  const a = NORMAL[fromSide] ? fromSide : facing(from, to);
  const b = NORMAL[toSide] ? toSide : facing(to, from);
  const p0 = anchor(from, a), p3 = anchor(to, b);
  const dist = Math.hypot(p3.x - p0.x, p3.y - p0.y) || 1;
  const reach = clamp(dist * 0.38, 40, 240);
  // A bow across the line, one way or the other by the arrow's id, so arrows in line still read as curves.
  const bow = (seed(key) % 2 ? 1 : -1) * clamp(dist * 0.12, 12, 90);
  const px = -(p3.y - p0.y) / dist, py = (p3.x - p0.x) / dist;
  const [ax, ay] = NORMAL[a], [bx, by] = NORMAL[b];
  const p1 = { x: p0.x + ax * reach + px * bow, y: p0.y + ay * reach + py * bow };
  const p2 = { x: p3.x + bx * reach + px * bow, y: p3.y + by * reach + py * bow };
  const at = (t) => ({ x: (1 - t) ** 3 * p0.x + 3 * (1 - t) ** 2 * t * p1.x + 3 * (1 - t) * t ** 2 * p2.x + t ** 3 * p3.x, y: (1 - t) ** 3 * p0.y + 3 * (1 - t) ** 2 * t * p1.y + 3 * (1 - t) * t ** 2 * p2.y + t ** 3 * p3.y });
  const points = Array.from({ length: SAMPLES + 1 }, (_, i) => at(i / SAMPLES));
  const mid = at(0.5);
  return {
    d: `M${r1(p0.x)} ${r1(p0.y)} C${r1(p1.x)} ${r1(p1.y)} ${r1(p2.x)} ${r1(p2.y)} ${r1(p3.x)} ${r1(p3.y)}`,
    mid: { x: r1(mid.x), y: r1(mid.y) },
    start: { x: r1(p0.x), y: r1(p0.y), side: a },
    end: { x: r1(p3.x), y: r1(p3.y), side: b },
    points,
  };
}

/** Whether the segment p–q passes through the rectangle r. */
export function crosses(p, q, r) {
  let t0 = 0, t1 = 1;
  const dx = q.x - p.x, dy = q.y - p.y;
  for (const [edge, delta] of [[p.x - r.x, -dx], [r.x + r.w - p.x, dx], [p.y - r.y, -dy], [r.y + r.h - p.y, dy]]) {
    if (delta === 0) { if (edge < 0) return false; continue; }
    const t = edge / delta;
    if (delta < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
}

const grow = (r, by = INFLATE) => ({ x: r.x - by, y: r.y - by, w: r.w + by * 2, h: r.h + by * 2 });
const hits = (points, rects) => {
  let n = 0;
  for (const r of rects) for (let i = 1; i < points.length; i++) if (crosses(points[i - 1], points[i], r)) { n += 1; break; }
  return n;
};
const lengthOf = (points) => points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - points[i].x, p.y - points[i].y), 0);

/** The point where an end leaves its side and its frame, LEAD past it. */
function leave(box, side, frame) {
  const a = anchor(box, side);
  const [nx, ny] = NORMAL[side];
  const edge = frame ? anchor({ ...frame, foot: 0 }, side) : a;
  const out = nx ? Math.max(0, (edge.x - a.x) * nx) : Math.max(0, (edge.y - a.y) * ny);
  return { a, e: { x: a.x + nx * (out + LEAD), y: a.y + ny * (out + LEAD) } };
}

/** The sides an end can use: those from which it reaches the edge of its frame without passing another card. */
function sidesOf(box, frame, others, wanted) {
  if (NORMAL[wanted]) return [wanted];
  if (!frame) return SIDES;
  return SIDES.filter((side) => { const { a, e } = leave(box, side, frame); return !others.some((r) => crosses(a, e, grow(r, 2))); });
}

/** A polyline without repeated points or points in line with their neighbours. */
function tidy(points) {
  const out = [];
  for (const p of points) if (!out.length || Math.hypot(p.x - out.at(-1).x, p.y - out.at(-1).y) > 0.5) out.push(p);
  return out.filter((p, i) => {
    if (i === 0 || i === out.length - 1) return true;
    const a = out[i - 1], b = out[i + 1];
    return Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) > 0.5;
  });
}

/** A polyline as a path with round corners; and its middle, for a label. */
function rounded(points) {
  let d = `M${r1(points[0].x)} ${r1(points[0].y)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1], p = points[i], b = points[i + 1];
    const inLen = Math.hypot(p.x - a.x, p.y - a.y), outLen = Math.hypot(b.x - p.x, b.y - p.y);
    const r = Math.min(RADIUS, inLen / 2, outLen / 2);
    const s = { x: p.x + ((a.x - p.x) / inLen) * r, y: p.y + ((a.y - p.y) / inLen) * r };
    const t = { x: p.x + ((b.x - p.x) / outLen) * r, y: p.y + ((b.y - p.y) / outLen) * r };
    d += ` L${r1(s.x)} ${r1(s.y)} Q${r1(p.x)} ${r1(p.y)} ${r1(t.x)} ${r1(t.y)}`;
  }
  const last = points.at(-1);
  d += ` L${r1(last.x)} ${r1(last.y)}`;
  let half = lengthOf(points) / 2, mid = points[0];
  for (let i = 1; i < points.length; i++) {
    const step = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    if (step >= half) { const k = half / step; mid = { x: points[i - 1].x + (points[i].x - points[i - 1].x) * k, y: points[i - 1].y + (points[i].y - points[i - 1].y) * k }; break; }
    half -= step;
  }
  return { d, mid: { x: r1(mid.x), y: r1(mid.y) } };
}

/** The ways from one lead point to another through the lanes, simplest first: [level, waypoints between them]. */
function* ways(e, p, { xs, ys }) {
  yield [1, []];
  yield [1, [{ x: e.x, y: p.y }]];
  yield [1, [{ x: p.x, y: e.y }]];
  for (const x of xs) yield [2, [{ x, y: e.y }, { x, y: p.y }]];
  for (const y of ys) yield [2, [{ x: e.x, y }, { x: p.x, y }]];
  for (const y of ys) for (const x1 of xs) for (const x2 of xs) yield [3, [{ x: x1, y: e.y }, { x: x1, y }, { x: x2, y }, { x: x2, y: p.y }]];
  for (const x of xs) for (const y1 of ys) for (const y2 of ys) yield [3, [{ x: e.x, y: y1 }, { x, y: y1 }, { x, y: y2 }, { x: p.x, y: y2 }]];
}

/**
 * One arrow: { d, mid, start, end, points }. `from` and `to` are { box, frame, side, others }: the end's box, the
 * group it sits in (or null), the side asked for, and the cards beside it in that group. `obstacles` are the other
 * boxes on the board; `lanes` the gaps between them and the board's size ({ xs, ys, w, h }): no arrow leaves the board.
 */
export function routeArrow(from, to, obstacles, lanes, key = '') {
  // An end leaves by a side whose way out passes no other card, the arrow's other end included.
  const fromSides = sidesOf(from.box, from.frame, [...from.others, to.box], from.side);
  const toSides = sidesOf(to.box, to.frame, [...to.others, from.box], to.side);
  const near = [...obstacles, ...from.others, ...to.others].map((r) => grow(r));
  const ends = [from.box, to.box].map((r) => grow(r, 2));
  // Once out, a routed arrow keeps clear of the groups it leaves and enters too.
  const frames = [from.frame, to.frame].filter(Boolean).map((r) => grow(r, 4));
  const off = (points) => (lanes.w ? points.filter((q) => q.x < 4 || q.y < 4 || q.x > lanes.w - 4 || q.y > lanes.h - 4).length : 0);
  let best = null;
  const offer = (score, make) => { if (!best || score < best.score) best = { score, make }; };

  // A direct curve, when it is clear and long enough to see.
  const facingPair = [NORMAL[from.side] ? from.side : facing(from.box, to.box), NORMAL[to.side] ? to.side : facing(to.box, from.box)];
  const pairs = [facingPair, ...fromSides.flatMap((a) => toSides.map((b) => [a, b]))];
  for (const [a, b] of pairs) {
    if (!fromSides.includes(a) || !toSides.includes(b)) continue;
    const c = curve(from.box, to.box, a, b, key);
    const length = lengthOf(c.points);
    // Its own ends count too, once it has left them: a curve must not loop back across where it starts or ends.
    offer((hits(c.points, near) + hits(c.points.slice(3, -3), ends) + off(c.points)) * 1e5 + (length < MIN_LENGTH ? 1e4 : 0) + length + (a === facingPair[0] && b === facingPair[1] ? 0 : 40), () => c);
  }
  if (best.score < 1e4) return best.make();

  // Otherwise through the lanes, as simply as the way allows.
  for (const a of fromSides) {
    const s = leave(from.box, a, from.frame);
    for (const b of toSides) {
      const t = leave(to.box, b, to.frame);
      for (const [level, mids] of ways(s.e, t.e, lanes)) {
        const middle = [s.e, ...mids, t.e];
        const crossed = hits(middle, [...near, ...ends, ...frames]) + off(middle);
        const points = tidy([s.a, ...middle, t.a]);
        const length = lengthOf(points);
        offer(crossed * 1e5 + level * 300 + points.length * 30 + length, () => ({ ...rounded(points), start: { x: r1(s.a.x), y: r1(s.a.y), side: a }, end: { x: r1(t.a.x), y: r1(t.a.y), side: b }, points }));
      }
    }
  }
  return best.make();
}
