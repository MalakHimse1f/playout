// The flow map: every path through a feature, over the center and the right pane so the step it was opened
// from keeps its state. Opened from the top bar or F, from Decide, Scope or Spec. F or Esc goes back.

import { canVisit, flowMap, flowWhyNot } from '/core/flow.js';
import { sliceNumber } from '/core/record.js';
import { createPins, cardBadge } from '../comments/pins.js';
import { markers, orth } from '../decide/draw.js';
import { threadSections, threadsOfDecision } from '../decide/threads.js';
import { clear, h, icon, keys, reducedMotion, toast } from '../ui.js';
import { canvasZoom } from '../zoom.js';

const FROM = { decide: 'the mocks', scope: 'the scope board', spec: 'the spec' };

const WIDE = 280;    // a step
const BETWEEN = 76;  // between columns
const STACKED = 48;  // between alternatives in one column
const ROWS = 124;    // between rows: room for the wires that wrap and the arrows that cross
const EDGE = 70;     // around the map
const PORT = 40;     // where a wire comes into a step, from its top
const NS = 'http://www.w3.org/2000/svg';

const svg = (name, attrs = {}, ...children) => {
  const el = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  el.append(...children);
  return el;
};

/**
 * mountFlow(shell, { state, actions, frame }) → { button, toggle(), close(), step(id), destroy() }.
 * `frame`: { projectId, featureId, drawer, current(), steps(), go(id), openDecision(id), shownDecision(), closeLeft(), closeBranches() }.
 */
export function mountFlow(shell, { state, actions, frame }) {
  let open = null; // what lives while the map is on screen
  const mark = svg('svg', { viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.4', 'aria-hidden': 'true' },
    ...[[1.5, 6], [10.5, 1.5], [10.5, 10.5]].map(([x, y]) => svg('rect', { x, y, width: 4, height: 4, rx: 1 })),
    svg('path', { d: 'M5.5 8h2c1.5 0 1.5-4.5 3-4.5M7.5 8c1.5 0 1.5 4.5 3 4.5' }));
  const button = h('button.btn.sm.fb-btn.fm-toggle', { type: 'button', title: 'Flow map (F)', ariaPressed: 'false', onclick: () => toggle() },
    mark, h('span.fb-label', 'Flow map'), h('kbd', 'F'));

  const canvas = h('div.canvas.fm-canvas', { tabIndex: -1, attrs: { 'aria-label': 'Flow map' } });
  const center = h('main.center.fm-center', { hidden: true, attrs: { 'aria-label': 'Flow map' } }, canvas);
  const side = h('aside.right.fm-side', { hidden: true, attrs: { 'aria-label': 'How to read the flow map' } });
  shell.append(center, side);

  const offF = keys('f', () => toggle());

  function available() {
    return Boolean(FROM[frame.current()]);
  }

  /** The button follows the step, and whether there is anything to map yet. */
  function sync() {
    const record = state.get().feature?.record;
    button.disabled = !available();
    button.classList.toggle('fb-waits', Boolean(available() && record && flowWhyNot(record)));
    button.setAttribute('aria-pressed', String(Boolean(open)));
    button.classList.toggle('on', Boolean(open));
  }

  function toggle() {
    if (open) { close(); return; }
    const record = state.get().feature?.record;
    if (!available() || !record) return;
    const why = flowWhyNot(record);
    if (why) { toast(why, { quiet: true }); return; }
    show();
  }

  function show() {
    frame.closeBranches();
    frame.drawer.close();
    const from = frame.current();
    const cleanups = [];
    const focused = document.activeElement;
    const covered = [...shell.querySelectorAll(':scope > .center:not(.fm-center, .br-center), :scope > .right:not(.fm-side, .br-inspector)')];
    covered.forEach((el) => { el.inert = true; });
    shell.classList.add('fm-open');
    center.hidden = side.hidden = false;

    const world = h('div.fm-world');
    const sheet = h('div.fm-sheet', world); // what zooms: the world keeps the size its drawing gave it
    clear(canvas, sheet);
    const zoom = canvasZoom({ canvas, content: sheet });
    cleanups.push(() => zoom.destroy());
    const comment = h('button.btn.quiet.sm', { type: 'button', title: 'Comment on a step or an option (C)', data: { cpToggle: '' }, onclick: () => pins.toggle() }, icon('plus'), h('span.dc-dock-l', 'Comment'), h('kbd', 'C'));
    const dock = h('div.dc-dock.fm-dock', { data: { cp: '' }, attrs: { role: 'toolbar', 'aria-label': 'Flow map' } }, comment, h('i.dc-dsep'), zoom.el);
    center.append(dock);
    cleanups.push(() => dock.remove());

    const ctx = {
      state: {
        get: state.get,
        select: (selector, fn, options) => { const off = state.select(selector, fn, options); cleanups.push(off); return off; },
      },
      actions,
      frame: { projectId: frame.projectId, featureId: frame.featureId, closeLeft: frame.closeLeft, onCleanup: (fn) => cleanups.push(fn) },
    };
    const mine = { from, cleanups, covered, focused, zoom, thread: null, current: from === 'decide' ? frame.shownDecision() : null };
    open = mine;

    // ---------- comment mode: steps and options take pins, and each step carries one badge ----------
    const pins = createPins({
      ctx, host: center, inside: '.fm-node', miss: 'Click a step or one of its options to comment on it.',
      drawings: () => drawings(), selected: () => mine.thread,
      onOpen: (id) => { mine.thread = id; paintSide(); },
    });
    mine.pins = pins;

    function drawings() {
      const view = state.get().view;
      if (!view) return [];
      return [...world.querySelectorAll('.fm-node')].flatMap((node) => {
        const d = view.decisions.find((x) => x.id === node.dataset.node);
        if (!d) return [];
        const options = [...node.querySelectorAll('.fm-opt')].flatMap((el) => {
          const o = d.options.find((x) => x.id === el.dataset.o);
          if (!o) return [];
          const ref = `${d.id}/${o.id}`;
          return [{ el, on: { kind: 'option', ref }, at: 'step', label: o.name, about: `${d.title}: ${o.name}`, badge: true, holds: (c) => c.on.kind === 'option' && c.on.ref === ref }];
        });
        return [{ el: node, on: { kind: 'decision', ref: d.id }, at: 'step', label: 'Step', about: d.title, badge: true, holds: (c) => c.on.ref === d.id || c.on.ref.startsWith(`${d.id}/`) }, ...options];
      });
    }

    // ---------- the side panel ----------
    function paintSide() {
      const { view, project, kits, feature } = state.get();
      const found = mine.thread && feature.record.comments.find((c) => c.id === mine.thread);
      if (found) {
        const look = {
          decision: (id) => view.decisions.find((d) => d.id === id) ?? null,
          fact: (id) => view.facts.find((f) => f.id === id) ?? null,
          settled: (id) => (feature.record.stage.decisions?.settled ?? []).find((l) => l.id === id) ?? null,
          unit: project?.settings?.unit ?? 'days', kits,
        };
        clear(side, threadSections({ ...ctx, repaint: paintSide }, found, look, { onClose: () => { mine.thread = null; paintSide(); pins.refresh(); } }));
        return;
      }
      mine.thread = null;
      const map = flowMap(feature.record);
      const legend = (cls, text) => h('li', h(`i${cls}`, { attrs: { 'aria-hidden': 'true' } }), text);
      clear(side,
        h('div.sec', h('div.sec-k', 'Flow map'), h('h3', 'Every path through this feature'),
          h('p', `This is the decision logic behind the mocks. ${map.decided} of ${map.onPath} steps on your path are decided. Click a step to revisit it.`)),
        h('div.sec', { style: { '--d': 1 } }, h('h4', 'How to read it'),
          h('ul.fm-leg', legend('', 'Your path so far'), legend('.possible', 'A branch you could still take'), legend('.effect', 'A choice here changes a step there'), legend('.only', 'A step that only exists on some paths'))),
        h('div.sec-act', h('button.btn.pri.wide', { type: 'button', onclick: () => close() }, `Back to ${FROM[mine.from]}`, h('kbd', 'F'))));
    }

    // ---------- the map ----------
    let drawn = '';
    function paint(first = false) {
      const record = state.get().feature?.record;
      if (!record) return;
      if (flowWhyNot(record)) { close(); return; }
      paintSide();
      const key = JSON.stringify([record.updated, record.choices, record.comments.map((c) => [c.id, c.state, c.replies.length])]);
      if (key === drawn) return;
      drawn = key;
      const keep = { left: canvas.scrollLeft, top: canvas.scrollTop };
      const focusedNode = document.activeElement?.closest?.('.fm-node')?.dataset.node;
      world.classList.toggle('still', !first);
      build(world, flowMap(record), record, mine.current, pick);
      if (!first) {
        zoom.refresh();
        canvas.scrollTo({ ...keep, behavior: 'instant' });
      }
      if (focusedNode) world.querySelector(`.fm-node[data-node="${CSS.escape(focusedNode)}"]`)?.focus({ preventScroll: true });
      pins.refresh();
    }

    function pick(id) {
      const record = state.get().feature.record;
      const map = flowMap(record);
      if (id === 'end') {
        if (!map.done) { toast('Decide every step on your path first', { quiet: true }); return; }
        close();
        if (mine.from !== 'scope') frame.go('scope');
        return;
      }
      const step = map.steps.find((s) => s.id === id);
      if (!step.on) { toast(step.condition, { quiet: true }); return; }
      if (!canVisit(record, id)) { toast('Decide the earlier steps first', { quiet: true }); return; }
      close({ restore: false });
      frame.openDecision(id);
    }

    // The keys are the map's while it is open: the step under it hears none of them.
    const onKey = (e) => {
      if (e.defaultPrevented || document.querySelector('.dlg-scrim, .pop:not(.out)')) return;
      const typing = e.target.closest?.('input, textarea, select, [contenteditable="true"]');
      if (typing) {
        if (e.key === 'Escape' && !pins.on) { e.preventDefault(); e.stopPropagation(); e.target.blur(); }
        return;
      }
      if (e.key === 'Tab' || e.key === '[') return;
      if (e.key === 'Escape' && pins.on) return; // comment mode's own Escape, registered after every other
      e.stopPropagation();
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const take = (fn) => { e.preventDefault(); fn(); };
      const k = e.key.toLowerCase();
      if (k === 'escape') {
        take(() => {
          if (frame.drawer.isOpen) frame.drawer.close();
          else if (shell.classList.contains('left-open')) frame.closeLeft();
          else if (mine.thread) { mine.thread = null; paintSide(); pins.refresh(); }
          else close();
        });
      } else if (k === 'f') take(() => close());
      else if (k === 'c') take(() => pins.toggle());
      else if (k === '0') take(() => zoom.fit());
      else if (k === '+' || k === '=') take(() => zoom.set(zoom.level * 1.3));
      else if (k === '-') take(() => zoom.set(zoom.level / 1.3));
      else if (/^[1-9]$/.test(k) && frame.steps()[k - 1]) take(() => { const to = frame.steps()[k - 1]; close(); frame.go(to); });
      else if ((k === 'enter' || k === ' ') && e.target.matches?.('.fm-node')) take(() => e.target.click());
    };
    window.addEventListener('keydown', onKey, true);
    cleanups.push(() => window.removeEventListener('keydown', onKey, true));

    ctx.state.select((s) => [s.feature?.record, s.me, s.project?.settings], () => paint(), { now: false });
    paint(true);
    sync();
    // arrive from close up, then settle on all of it
    zoom.fit({ animate: false });
    if (!reducedMotion()) world.animate?.([{ transform: 'scale(1.18)', opacity: 0, filter: 'blur(8px)' }, { transform: 'none', opacity: 1, filter: 'blur(0)' }], { duration: 900, easing: 'cubic-bezier(.65,0,.2,1)' });
    canvas.focus({ preventScroll: true });
  }

  function close({ restore = true } = {}) {
    if (!open) return;
    const was = open;
    open = null;
    for (const fn of was.cleanups.splice(0).reverse()) try { fn(); } catch (error) { console.error(error); }
    center.hidden = side.hidden = true;
    shell.classList.remove('fm-open');
    was.covered.forEach((el) => { el.inert = false; });
    clear(canvas);
    clear(side);
    sync();
    if (restore && was.focused?.isConnected) was.focused.focus?.({ preventScroll: true });
  }

  const off = state.select((s) => s.feature?.record, sync, { now: false });

  return {
    button,
    toggle,
    close,
    get isOpen() { return Boolean(open); },
    /** The workspace changed step: the map is of what was there. */
    step() { close({ restore: false }); sync(); },
    destroy() { close({ restore: false }); off(); offF(); },
  };
}

// ---------- drawing ----------

function build(world, map, record, current, pick) {
  const byId = new Map(map.steps.map((s) => [s.id, s]));
  const nodes = new Map(map.steps.map((s, i) => [s.id, node(s, i, record, s.id === current, pick)]));
  const end = h(`button.fm-pill${map.done ? '' : '.wait'}`, {
    type: 'button', data: { node: 'end' }, title: map.done ? 'Go to Scope' : 'Decide every step on your path first',
    attrs: { 'aria-disabled': map.done ? null : 'true' }, onclick: () => pick('end'),
  }, 'Scope');
  const wires = svg('svg', { class: 'wires fm-wires', 'aria-hidden': 'true' });
  const frames = h('div.fm-frames');
  world.replaceChildren(frames, wires, ...nodes.values(), end);
  world.style.width = world.style.height = '';

  // columns in rows, so the map stays about as wide as it is tall
  const perRow = Math.max(3, Math.ceil(Math.sqrt(map.columns.length * 1.5)));
  const rows = [];
  for (let i = 0; i < map.columns.length; i += perRow) rows.push(map.columns.slice(i, i + perRow));
  const boxes = new Map();
  let top = EDGE, right = 0;
  rows.forEach((row, r) => {
    const heights = row.map((ids) => ids.reduce((a, id) => a + nodes.get(id).offsetHeight, 0) + STACKED * (ids.length - 1));
    const tallest = Math.max(...heights);
    row.forEach((ids, c) => {
      const x = EDGE + c * (WIDE + BETWEEN);
      let y = top + Math.round((tallest - heights[c]) / 2);
      for (const id of ids) {
        const el = nodes.get(id);
        Object.assign(el.style, { left: `${x}px`, top: `${y}px` });
        boxes.set(id, { x, y, w: WIDE, h: el.offsetHeight, row: r, col: c, rowTop: top });
        y += el.offsetHeight + STACKED;
      }
      right = Math.max(right, x + WIDE);
    });
    if (r === rows.length - 1) {
      const x = EDGE + row.length * (WIDE + BETWEEN), y = top + Math.round(tallest / 2) - 20;
      Object.assign(end.style, { left: `${x}px`, top: `${y}px` });
      boxes.set('end', { x, y, w: end.offsetWidth, h: end.offsetHeight, row: r, col: row.length, rowTop: top });
      right = Math.max(right, x + end.offsetWidth);
    }
    top += tallest + ROWS;
  });

  paintFrames(frames, map, rows, boxes, byId);
  const bottom = paintWires(wires, map, nodes, boxes);
  const height = Math.max(top - ROWS + EDGE, bottom + 24);
  Object.assign(world.style, { width: `${Math.max(right + EDGE, (EDGE * 2) + WIDE)}px`, height: `${height}px` });
}

function node(step, i, record, current, pick) {
  const kind = step.kind === 'system' ? 'Diagram decision' : 'Screen decision';
  const state = step.chosen ? (step.later ? `slice ${sliceNumber(record) + 1}` : 'decided') : null;
  const el = h(`div.fm-node${step.on ? '' : '.ghost'}${current ? '.cur' : ''}`, {
    data: { node: step.id }, tabIndex: 0, style: { '--d': i },
    attrs: { role: 'button', 'aria-label': `${step.title}. ${kind}${state ? `, ${state}` : ''}${step.on ? '' : `. ${step.condition}`}` },
    onclick: () => pick(step.id),
  },
  h('div.fm-k', h('span', kind), state ? h('span', state) : null),
  h('div.fm-t', step.title),
  h('div.fm-w', h('b', 'When'), ' ', step.when),
  h('ul.fm-opts', step.options.map((o, j) => h('li.fm-opt', {
    data: { o: o.id }, class: { chosen: step.chosen === o.id, off: Boolean(o.ruledOut) },
    title: o.ruledOut ? `Ruled out: ${o.ruledOut}` : o.name,
  }, h('i', String(j + 1)), h('span', o.name), step.chosen === o.id ? h('em.sr', 'chosen') : o.ruledOut ? h('em.sr', 'ruled out') : null))),
  step.on ? null : h('div.fm-if', step.condition),
  cardBadge(threadsOfDecision(record, step.id)));
  return el;
}

// Steps under one Given are framed together.
function paintFrames(host, map, rows, boxes, byId) {
  let said = null;
  for (const row of rows) {
    const runs = [];
    for (const ids of row) {
      const text = byId.get(ids[0]).given;
      const last = runs.at(-1);
      if (last?.given === text) last.ids.push(...ids);
      else runs.push({ given: text, ids: [...ids] });
    }
    for (const run of runs) {
      const list = run.ids.map((id) => boxes.get(id));
      const x = Math.min(...list.map((b) => b.x)), y = Math.min(...list.map((b) => b.y));
      const w = Math.max(...list.map((b) => b.x + b.w)) - x, tall = Math.max(...list.map((b) => b.y + b.h)) - y;
      const label = said === run.given ? 'the same, continued' : run.given.replace(/\.$/, '');
      said = run.given;
      host.append(h('div.fm-frame', { style: { left: `${x - 22}px`, top: `${y - 30}px`, width: `${w + 44}px`, height: `${tall + 50}px` } },
        h('span', { title: run.given }, h('b', 'Given'), ' ', label)));
    }
  }
}

function paintWires(root, map, nodes, boxes) {
  root.append(markers('fm'));
  const out = (from, option) => {
    const box = boxes.get(from);
    const row = [...nodes.get(from).querySelectorAll('.fm-opt')].find((el) => el.dataset.o === option);
    return [box.x + box.w + 13, box.y + row.offsetTop + row.offsetHeight / 2];
  };
  const rank = { off: 0, possible: 1, taken: 2 };
  for (const wire of [...map.wires].sort((a, b) => rank[a.kind] - rank[b.kind])) {
    const source = boxes.get(wire.from), target = boxes.get(wire.to);
    const a = out(wire.from, wire.option);
    const b = [target.x, target.y + (wire.to === 'end' ? target.h / 2 : PORT)];
    let d;
    if (target.row === source.row) {
      const dx = Math.max(40, (b[0] - a[0]) * 0.5);
      d = `M${a[0] - 13} ${a[1]}C${a[0] + dx} ${a[1]} ${b[0] - dx} ${b[1]} ${b[0] - 3} ${b[1]}`;
    } else {
      // into the next row: out, down into the gap between the rows, back to the left, and in
      const channel = target.rowTop - Math.round(ROWS / 2) - 6;
      d = orth([[a[0] - 13, a[1]], [a[0] + 22, a[1]], [a[0] + 22, channel], [target.x - 36, channel], [target.x - 36, b[1]], [b[0] - 3, b[1]]], 10);
    }
    root.append(svg('path', { d, class: wire.kind, 'data-wire': `${wire.from}/${wire.option}` }));
    if (wire.kind === 'taken' && !reducedMotion()) root.append(svg('circle', { class: 'pk', r: 3.5 }, svg('animateMotion', { dur: '1.8s', repeatCount: 'indefinite', path: d })));
  }

  // what a choice here changes there
  const placed = [];
  let bottom = 0, under = 0;
  for (const link of map.links) {
    const s = boxes.get(link.from), t = boxes.get(link.to);
    const sx = s.x + s.w / 2, tx = t.x + t.w / 2;
    let d, x, y;
    if (t.y > s.y + s.h || t.y + t.h < s.y) {
      const down = t.y > s.y;
      const y1 = down ? s.y + s.h + 2 : s.y - 2, y2 = down ? t.y - 6 : t.y + t.h + 6;
      const mid = (y1 + y2) / 2;
      d = `M${sx} ${y1}C${sx} ${mid} ${tx} ${mid} ${tx} ${y2}`;
      [x, y] = [(sx + tx) / 2, mid];
    } else {
      const floor = Math.max(s.y + s.h, t.y + t.h) + 44 + (under++ % 3) * 24;
      d = orth([[sx + 30, s.y + s.h + 2], [sx + 30, floor], [tx - 30, floor], [tx - 30, t.y + t.h + 6]], 10);
      [x, y] = [(sx + tx) / 2, floor];
    }
    const group = svg('g', { class: `fm-link${link.live ? ' live' : ''}` });
    const text = svg('text', { class: 'lab', x, y: y + 4 }, `${link.text}${link.more ? ` and ${link.more} more` : ''}`);
    const back = svg('rect', { class: 'labbg', rx: 5, height: 24 });
    const line = svg('path', { d, 'marker-end': `url(#fm-${link.live ? 'h' : 'g'})` });
    group.append(svg('title', {}, link.all.join('\n')), line, back, text);
    root.append(group);
    const width = text.getComputedTextLength() + 20;
    const clash = (px, py) => placed.some((p) => Math.abs(p.x - px) < (p.width + width) / 2 && Math.abs(p.y - py) < 26);
    // the words sit on their arrow, clear of the steps: halfway along if that is free
    const covers = (px, py) => [...boxes.values()].some((b) => px + width / 2 > b.x && px - width / 2 < b.x + b.w && py + 12 > b.y - 44 && py - 12 < b.y + b.h); // 44: the Given above it
    const along = (t) => { const p = line.getPointAtLength(line.getTotalLength() * t); return [p.x, p.y]; };
    [x, y] = [[x, y], ...[0.3, 0.7, 0.18, 0.82, 0.08].map(along)].find(([px, py]) => !covers(px, py) && !clash(px, py)) ?? [x, y];
    while (clash(x, y)) y += 28;
    placed.push({ x, y, width });
    text.setAttribute('x', x);
    text.setAttribute('y', y + 4);
    for (const [k, v] of Object.entries({ x: x - width / 2, y: y - 13, width })) back.setAttribute(k, v);
    bottom = Math.max(bottom, y + 16);
  }
  return bottom;
}
