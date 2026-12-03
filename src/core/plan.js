// Work orders to waves and a schedule. What may run together is computed, not chosen:
// an order waits for what it names, and for an earlier order that touches the same file.

const DEFAULT_INFLIGHT = 2;

const clean = (path) => path.replace(/\s*\(new\)$/, '').replace(/\/+$/, '').trim();

/** The file or folder two orders both change, or null. */
export function sharedFile(a, b) {
  for (const x of a.touches.map(clean)) {
    for (const y of b.touches.map(clean)) {
      if (x === y || y.startsWith(`${x}/`)) return y;
      if (x.startsWith(`${y}/`)) return x;
    }
  }
  return null;
}

// Every order after everything it waits for, otherwise in the order given.
function inOrder(orders) {
  const byId = new Map(orders.map((o) => [o.id, o]));
  const placed = [];
  const state = new Map();
  const visit = (order) => {
    if (state.get(order.id) === 'done') return;
    if (state.get(order.id) === 'open') throw new Error(`Work order "${order.id}" waits for itself.`);
    state.set(order.id, 'open');
    for (const id of order.waits) {
      if (!byId.has(id)) throw new Error(`Work order "${order.id}" waits for "${id}", which does not exist.`);
      visit(byId.get(id));
    }
    state.set(order.id, 'done');
    placed.push(order);
  };
  orders.forEach(visit);
  return placed;
}

/** For each order id, what it waits for and why: [{ id, file }], `file` null when the order names it. */
export function blockers(orders) {
  const sorted = inOrder(orders);
  return new Map(sorted.map((order, i) => {
    const named = order.waits.map((id) => ({ id, file: null }));
    const shared = sorted.slice(0, i)
      .filter((other) => !order.waits.includes(other.id))
      .map((other) => ({ id: other.id, file: sharedFile(other, order) }))
      .filter((b) => b.file);
    return [order.id, [...named, ...shared]];
  }));
}

/**
 * At most `inflight` orders at once. Times are in the unit of `est`; `days` is the whole length.
 * @returns {{ waves: string[][], rows: { id: string, start: number, end: number, lane: number, person: boolean }[], days: number }}
 */
export function schedule(orders, { inflight = DEFAULT_INFLIGHT } = {}) {
  const sorted = inOrder(orders);
  const after = blockers(orders);
  const level = new Map();
  for (const order of sorted) level.set(order.id, 1 + Math.max(-1, ...after.get(order.id).map((b) => level.get(b.id))));
  const waves = [];
  for (const order of sorted) (waves[level.get(order.id)] ??= []).push(order.id);

  // Whole hundredths, so that sums of 0.1 and 0.2 still meet.
  const length = (order) => Math.round(order.est * 100);
  const pending = [...sorted].sort((a, b) => level.get(a.id) - level.get(b.id));
  const lanes = Math.max(1, inflight);
  const done = new Set();
  let running = [];
  const rows = [];
  let now = 0;
  while (pending.length || running.length) {
    for (const row of running.filter((r) => r.end <= now)) done.add(row.id);
    running = running.filter((r) => r.end > now);
    const next = running.length < lanes ? pending.findIndex((o) => after.get(o.id).every((b) => done.has(b.id))) : -1;
    if (next < 0) {
      if (running.length) now = Math.min(...running.map((r) => r.end));
      continue;
    }
    const [order] = pending.splice(next, 1);
    let lane = 0;
    while (running.some((r) => r.lane === lane)) lane++;
    const row = { id: order.id, start: now, end: now + length(order), lane, person: order.owner === 'person' };
    rows.push(row);
    running.push(row);
  }
  const scaled = rows.map((r) => ({ ...r, start: r.start / 100, end: r.end / 100 }));
  return { waves, rows: scaled, days: Math.max(0, ...scaled.map((r) => r.end)) };
}
