// The plan strip: one row per in-flight slot, one bar per work order across the days, the waves marked
// under them. It can be played as a preview: a playhead crosses the days and each bar fills as it would.
// The days are the plan's estimate. During a real build the bars show the build's states instead.
// Each bar, wave and day shows a hint at once on hover or keyboard focus (PL-550). The strip zooms in for room to read
// the titles and scrolls sideways when zoomed, with chevrons at the edges that have more to see.

import { clear, h, icon, plural, reducedMotion } from '../ui.js';
import { amount, num, STATES, unitShort, unitWord } from './model.js';

const LANE_H = 30;
const ZOOMS = [1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32];
const MAX_ZOOM = 40;
const MARKS = '.bl-bar, .bl-wave, .bl-day';
let tips = 0;

/** `zoomKey` names where this browser keeps the strip's zoom, one per feature; without one no zoom is kept. */
export function planStrip({ onSelect, onPreview, onLimit, zoomKey = null }) {
  const play = h('button.bl-play', { type: 'button', attrs: { 'aria-label': 'Play the plan as a preview' }, onclick: () => toggle() });
  const sub = h('span.bl-plan-sub');
  const limit = h('div.bl-limit');
  const slots = h('div.bl-slots');
  const saved = h('div.bl-saved', h('span'));
  const head = h('i.bl-head-line', { hidden: true });
  const bars = h('div.bl-bars', saved, head);
  const waves = h('div.bl-waves');
  const axis = h('div.bl-axis', { attrs: { role: 'group', 'aria-label': 'Days' } });
  const note = h('p.bl-plan-note');
  const zoomOut = h('button', { type: 'button', attrs: { 'aria-label': 'Zoom out' }, onclick: () => zoomStep(-1) }, icon('minus', 'step-sign'));
  const zoomFit = h('button.bl-zoom-fit', { type: 'button', onclick: () => setZoom(1) }, 'Fit');
  const zoomIn = h('button', { type: 'button', attrs: { 'aria-label': 'Zoom in' }, onclick: () => zoomStep(1) }, icon('plus', 'step-sign'));
  const track = h('div.bl-track', bars, waves, axis);
  const scroller = h('div.bl-scroll', track);
  const chevL = h('button.bl-chev.bl-chev-l', { type: 'button', hidden: true, attrs: { 'aria-label': 'Scroll the plan left' }, onclick: () => scrollStep(-1) }, icon('chev'));
  const chevR = h('button.bl-chev.bl-chev-r', { type: 'button', hidden: true, attrs: { 'aria-label': 'Scroll the plan right' }, onclick: () => scrollStep(1) }, icon('chev'));
  const waveKey = h('div.bl-gk.bl-gk-w', 'wave');
  const chart = h('div.bl-chart',
    h('div.bl-gutter', slots, waveKey, h('div.bl-gk', 'day')),
    h('div.bl-port', chevL, scroller, chevR));
  const el = h('section.bl-plan', { attrs: { 'aria-label': 'Plan' } },
    h('div.bl-plan-h', play, h('b', 'Plan'), sub, limit,
      h('div.bl-step.bl-zoom', { attrs: { role: 'group', 'aria-label': 'Zoom' } }, zoomOut, zoomFit, zoomIn)),
    chart,
    note);
  // The hint: one card for the strip, on the page itself so the strip's scrolling never cuts it.
  const tip = h('div.bl-tip', { id: `bl-tip-${++tips}`, hidden: true, attrs: { role: 'tooltip' } });

  const barOf = new Map();
  const waveOf = new Map();  // wave number → its mark
  let model = null;
  let opts = {};
  let scale = 1;
  let t = 0;                 // the preview's day
  let playing = false;
  let shown = false;         // a preview is on screen, playing or paused
  let frame = 0;
  let lastKey = '';
  let zoom = 1;
  let maxZoom = MAX_ZOOM;
  let zoomRead = false;
  let axisScale = 0;
  let tipFor = null;         // the bar, wave or day the hint shows for

  const pct = (day) => `${(day / scale) * 100}%`;
  const label = () => {
    play.replaceChildren(playing ? h('i.bl-pause') : icon(shown && t >= model.days ? 'replay' : 'play'));
    play.setAttribute('aria-label', playing ? 'Pause the preview' : 'Play the plan as a preview');
    play.title = playing ? 'Pause the preview (P)' : 'Play the plan as a preview (P)';
  };

  function paintNote() {
    if (opts.live) {
      clear(note, h('b', 'A build is running.'), ' The bars show what it has done. The days are the plan’s estimate, not the time passed.');
      return;
    }
    if (shown) {
      const flying = model.plan.rows.filter((r) => r.start < t && r.end > t).length;
      const merged = model.plan.rows.filter((r) => r.end <= t).length;
      clear(note, h('span.tag', 'Preview'), ` Day ${num(Math.min(t, model.days))} of ${num(model.days)}: ${flying} in flight, ${merged} merged. Nothing is running. `,
        h('button.lk', { type: 'button', onclick: () => reset() }, 'Clear'));
      return;
    }
    clear(note, 'Play it for a preview of the order of work. Nothing runs.');
  }

  function paintTime() {
    head.hidden = !shown;
    head.style.left = pct(Math.min(t, model.days));
    el.classList.toggle('previewing', shown);
    for (const row of model.plan.rows) {
      const bar = barOf.get(row.id);
      if (!bar) continue;
      const p = shown ? Math.max(0, Math.min(1, (t - row.start) / (row.end - row.start || 1))) : 0;
      bar.style.setProperty('--p', p);
      bar.dataset.preview = !shown ? '' : p >= 1 ? 'merged' : p > 0 ? 'flight' : 'later';
    }
    paintNote();
    const states = shown ? new Map(model.plan.rows.map((r) => [r.id, r.end <= t ? 'merged' : r.start < t ? 'flight' : ''])) : null;
    const key = states ? [...states.values()].join() : '';
    if (key !== lastKey) { lastKey = key; onPreview(states); }
  }

  function toggle() {
    if (!model || opts.live) return;
    if (playing) { playing = false; cancelAnimationFrame(frame); label(); return; }
    if (!shown || t >= model.days) t = 0;
    shown = true;
    playing = true;
    label();
    const total = Math.min(9000, Math.max(3600, model.days * 750));
    if (reducedMotion()) { // step from one finish to the next instead of gliding
      const next = model.plan.rows.map((r) => r.end).filter((e) => e > t).sort((a, b) => a - b)[0] ?? model.days;
      t = next;
      playing = false;
      label();
      paintTime();
      return;
    }
    let prev = performance.now();
    const step = (now) => {
      if (!playing || !el.isConnected) return;
      t = Math.min(model.days, t + ((now - prev) / total) * model.days);
      prev = now;
      if (t >= model.days) playing = false;
      paintTime();
      if (playing) frame = requestAnimationFrame(step);
      else label();
    };
    paintTime();
    frame = requestAnimationFrame(step);
  }

  function reset() {
    playing = false;
    shown = false;
    t = 0;
    cancelAnimationFrame(frame);
    label();
    paintTime();
  }

  /** Marks what one bar stands on and what stands on it, while it is hovered or focused. */
  function trace(id) {
    const item = id ? model.byId.get(id) : null;
    el.classList.toggle('tracing', Boolean(item));
    for (const [other, bar] of barOf) {
      bar.classList.toggle('self', other === id);
      bar.classList.toggle('dep', Boolean(item?.blockedBy.some((b) => b.id === other)));
    }
  }
  function traceWave(wave) {
    el.classList.toggle('tracing', Boolean(wave));
    for (const [id, bar] of barOf) { bar.classList.toggle('self', model.byId.get(id).wave === wave); bar.classList.remove('dep'); }
  }

  // ---------- hints ----------
  const line = (x) => h('li', h('b', x.key), ` ${x.order.title}`);
  const runsOn = (d) => model.items.filter((x) => x.start < d + 1 - 1e-9 && x.end > d + 1e-9);
  /** What the hint says of a bar, a wave or a day. */
  function describe(mark) {
    const { settings } = opts;
    if (mark.dataset.id) {
      const item = model.byId.get(mark.dataset.id);
      if (!item) return null;
      const waits = item.blockedBy.map((b) => model.byId.get(b.id)).filter(Boolean);
      return [
        h('b.bl-tip-h', `${item.key} · ${item.order.title}`),
        h('span', `Estimate ${amount(settings, item.order.est)}, day ${num(item.start)} to ${num(item.end)}, wave ${item.wave}`),
        h('span', waits.length ? `Waits on ${waits.map((x) => `${x.key} ${x.order.title}`).join(', ')}` : 'Waits on nothing'),
        h('span', `State: ${STATES[item.state].name}${item.person ? ', a person first' : ''}`),
      ];
    }
    if (mark.dataset.wave) {
      const n = Number(mark.dataset.wave);
      const ids = model.plan.waves[n - 1] ?? [];
      return [h('b.bl-tip-h', `Wave ${n} runs ${plural(ids.length, 'work order')}`), h('ul', ids.map((id) => model.byId.get(id)).filter(Boolean).map(line))];
    }
    if (mark.dataset.day) {
      const d = Number(mark.dataset.day);
      const on = runsOn(d);
      return [h('b.bl-tip-h', on.length ? `Day ${d + 1} runs ${plural(on.length, 'work order')}` : `Nothing runs on day ${d + 1}`), on.length ? h('ul', on.map(line)) : null];
    }
    return null;
  }

  function hint(mark) {
    const body = model && mark?.isConnected ? describe(mark) : null;
    if (!body) { unhint(); return; }
    if (tipFor && tipFor !== mark) tipFor.removeAttribute('aria-describedby');
    tipFor = mark;
    clear(tip, body);
    if (!tip.isConnected) document.body.append(tip);
    tip.hidden = false;
    // the hint's words are the mark's description, for a screen reader as for the eye
    mark.setAttribute('aria-describedby', tip.id);
    placeTip();
    document.addEventListener('keydown', escTip, true);
    addEventListener('scroll', placeTip, true);
    addEventListener('resize', placeTip);
  }
  function unhint() {
    if (!tipFor) return;
    tipFor.removeAttribute('aria-describedby');
    tipFor = null;
    tip.hidden = true;
    document.removeEventListener('keydown', escTip, true);
    removeEventListener('scroll', placeTip, true);
    removeEventListener('resize', placeTip);
  }
  /** Escape closes the hint and leaves focus where it is; the step's own Escape waits for the next press. */
  function escTip(e) {
    if (e.key !== 'Escape' || !tipFor) return;
    e.preventDefault();
    e.stopPropagation();
    unhint();
  }
  /** Above the mark's visible part, below it when there is no room above, always inside the viewport. */
  function placeTip() {
    if (!tipFor) return;
    if (!tipFor.isConnected) { unhint(); return; }
    const r = tipFor.getBoundingClientRect();
    const v = scroller.getBoundingClientRect();
    const a = Math.max(r.left, v.left), b = Math.min(r.right, v.right);
    const mid = a < b ? (a + b) / 2 : r.left + r.width / 2;
    const w = tip.offsetWidth, ht = tip.offsetHeight;
    const vw = document.documentElement.clientWidth || innerWidth, vh = innerHeight;
    const left = Math.max(8, Math.min(mid - w / 2, vw - w - 8));
    let top = r.top - ht - 6;
    if (top < 8) top = r.bottom + 6;
    top = Math.max(8, Math.min(top, vh - ht - 8));
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  }
  const markOf = (node) => node?.closest?.(MARKS) ?? null;
  scroller.addEventListener('mouseover', (e) => { const m = markOf(e.target); if (m && m !== tipFor) hint(m); });
  scroller.addEventListener('mouseout', (e) => {
    const m = markOf(e.target);
    if (!m || m !== tipFor || m.contains(e.relatedTarget)) return;
    const f = document.activeElement;
    if (f !== m && scroller.contains(f) && f.matches(MARKS) && f.matches(':focus-visible')) hint(f);
    else if (!(f === m && m.matches(':focus-visible'))) unhint();
  });
  scroller.addEventListener('focusin', (e) => { const m = markOf(e.target); if (m) hint(m); });
  scroller.addEventListener('focusout', (e) => { const m = markOf(e.target); if (m && m === tipFor && !m.matches(':hover')) unhint(); });
  // the arrow keys walk the bars in their order, and the waves and the days
  scroller.addEventListener('keydown', (e) => {
    if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const m = markOf(e.target);
    if (!m) return;
    const all = m.classList.contains('bl-bar') ? model.items.map((x) => barOf.get(x.id)).filter(Boolean)
      : [...scroller.querySelectorAll(m.classList.contains('bl-wave') ? '.bl-wave' : '.bl-day')];
    const next = all[all.indexOf(m) + (e.key === 'ArrowRight' ? 1 : -1)];
    e.preventDefault();
    next?.focus();
  });
  // one day of the axis is in the tab order: the one focused last
  axis.addEventListener('focusin', (e) => {
    if (!e.target.classList?.contains('bl-day')) return;
    for (const day of axis.children) day.tabIndex = day === e.target ? 0 : -1;
  });

  // ---------- zoom and scroll ----------
  let measure = null;
  /** The zoom at which every bar's whole title fits, from the width of its words. */
  function titlesFit() {
    const w = scroller.clientWidth;
    const first = model?.items.length ? barOf.get(model.items[0].id) : null;
    if (!w || !first) return 8;
    const [n, words] = first.lastElementChild.children;
    measure ??= document.createElement('canvas').getContext('2d');
    const fontN = getComputedStyle(n).font, fontW = getComputedStyle(words).font;
    let need = 1;
    for (const item of model.items) {
      // a stopped or questioned order's mark ("× ", "? ") comes before its number
      const b = barOf.get(item.id)?.lastElementChild.firstElementChild;
      const mark = b ? getComputedStyle(b, '::before').content : 'none';
      const pre = mark && mark !== 'none' && mark !== 'normal' ? mark.replace(/^"|"$/g, '') : '';
      measure.font = fontN;
      const nw = measure.measureText(pre + String(item.n)).width;
      measure.font = fontW;
      // the mark and number, the words, the gap, the padding, the borders, a person's dot, and a little room
      const total = nw + measure.measureText(item.order.title).width + 5 + 12 + 4 + (item.person ? 10 : 0) + 4;
      need = Math.max(need, total / ((Math.max(1e-6, item.end - item.start) / scale) * w));
    }
    return need;
  }
  function paintZoom() {
    const on = zoom > 1;
    track.style.width = `${zoom * 100}%`;
    el.classList.toggle('zoomed', on);
    zoomFit.textContent = on ? `${Math.round(zoom * 100)}%` : 'Fit';
    zoomFit.setAttribute('aria-label', on ? `Fit the whole plan, now ${Math.round(zoom * 100)}%` : 'The whole plan fits');
    // aria-disabled, not disabled: a button pressed to its end keeps the focus
    zoomOut.setAttribute('aria-disabled', String(!on));
    zoomIn.setAttribute('aria-disabled', String(zoom >= maxZoom - 1e-3));
    paintAxis();
  }
  function setZoom(next, at = scroller.clientWidth / 2) {
    if (!model) return;
    next = Math.max(1, Math.min(maxZoom, next));
    if (next < 1.02) next = 1;
    const left = (scroller.scrollLeft + at) * (next / zoom) - at;
    zoom = next;
    paintZoom();
    scroller.scrollLeft = Math.max(0, left);
    edges();
    placeTip();
    if (zoomKey) try { zoom > 1 ? localStorage.setItem(zoomKey, String(Math.round(zoom * 1000) / 1000)) : localStorage.removeItem(zoomKey); } catch { /* a private window keeps no zoom */ }
  }
  function zoomStep(dir) {
    const steps = [...ZOOMS.filter((z) => z < maxZoom - 1e-3), maxZoom];
    const next = dir > 0 ? steps.find((z) => z > zoom + 1e-3) : steps.findLast((z) => z < zoom - 1e-3);
    if (next) setZoom(next);
  }
  /** A chevron shows at each edge that has more to scroll to. */
  function edges() {
    const room = scroller.scrollWidth - scroller.clientWidth;
    const canL = scroller.scrollLeft > 1, canR = scroller.scrollLeft < room - 1;
    const was = document.activeElement;
    chevL.hidden = !canL;
    chevR.hidden = !canR;
    if (was === chevL && !canL) (canR ? chevR : zoomFit).focus({ preventScroll: true });
    if (was === chevR && !canR) (canL ? chevL : zoomFit).focus({ preventScroll: true });
  }
  function scrollStep(dir) {
    scroller.scrollBy({ left: dir * scroller.clientWidth * 0.8, behavior: reducedMotion() ? 'auto' : 'smooth' });
    edges();
  }
  scroller.addEventListener('scroll', () => { edges(); placeTip(); }, { passive: true });
  // Ctrl or Cmd with the wheel zooms about the day under the pointer, and a pinch arrives as the same. A plain wheel scrolls.
  chart.addEventListener('wheel', (e) => {
    if (!(e.ctrlKey || e.metaKey) || !model) return;
    e.preventDefault();
    const box = scroller.getBoundingClientRect();
    const dy = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
    setZoom(zoom * Math.exp(-dy / 300), Math.max(0, Math.min(scroller.clientWidth, e.clientX - box.left)));
  }, { passive: false });
  /** The most it zooms: far enough for every title to fit, and at least four times. */
  function fitRoom() {
    if (!model) return;
    maxZoom = Math.min(MAX_ZOOM, Math.max(4, Math.ceil(titlesFit() * 20) / 20));
    if (!zoomRead && scroller.clientWidth) {
      zoomRead = true;
      let kept = 0;
      if (zoomKey) try { kept = Number(localStorage.getItem(zoomKey)) || 0; } catch { /* none kept */ }
      if (kept > 1) zoom = Math.min(maxZoom, kept);
    }
    if (zoom > maxZoom) zoom = maxZoom;
    paintZoom();
    edges();
  }
  const resized = typeof ResizeObserver === 'function' ? new ResizeObserver(() => fitRoom()) : null;
  resized?.observe(scroller);

  /** Which days carry their number: every one when there is room for it. */
  function paintAxis() {
    if (!model) return;
    const perDay = (scroller.clientWidth * zoom) / scale;
    let every = scale <= 16 ? 1 : scale <= 40 ? 2 : 5;
    if (perDay >= 22) every = 1;
    else if (perDay >= 11) every = Math.min(every, 2);
    // Every day stays a mark to hover and focus; only its number hides, so a focused day keeps the focus at any zoom.
    const days = [...axis.children];
    for (const day of days) day.firstElementChild.hidden = (Number(day.dataset.day) + 1) % every !== 0;
    const focusable = days.find((d) => d.tabIndex === 0) ?? days[0];
    for (const day of days) day.tabIndex = day === focusable ? 0 : -1;
  }

  function update(next, options) {
    const changed = model && (next.days !== model.days || next.inflight !== model.inflight || next.items.length !== model.items.length);
    model = next;
    opts = options;
    if (opts.live && shown) { playing = false; shown = false; t = 0; cancelAnimationFrame(frame); }
    if (changed && shown) { playing = false; shown = false; t = 0; cancelAnimationFrame(frame); }
    const { settings } = opts;
    const u = unitShort(settings);
    scale = Math.max(1, Math.ceil(Math.max(model.sum, model.days) - 1e-9));
    const lanes = model.inflight;
    play.disabled = Boolean(opts.live);

    sub.textContent = `${plural(model.items.length, 'work order')}, ${model.inflight} in flight, done on day ${num(model.days)}`;
    clear(limit, opts.canLimit
      ? [h('span', 'In flight'),
        h('div.bl-step',
          h('button', { type: 'button', disabled: lanes <= 1, attrs: { 'aria-label': 'One fewer in flight' }, onclick: () => onLimit(lanes - 1) }, icon('minus', 'step-sign')),
          h('b', String(lanes)),
          h('button', { type: 'button', disabled: lanes >= 8, attrs: { 'aria-label': 'One more in flight' }, onclick: () => onLimit(lanes + 1) }, icon('plus', 'step-sign')))]
      : h('span', { title: 'Engineering sets the in-flight limit' }, `${lanes} in flight, a team rule`));

    clear(slots, Array.from({ length: lanes }, (_, i) => h('div.bl-slot', { title: `In-flight slot ${i + 1}` }, String(i + 1))));
    bars.style.height = `${lanes * LANE_H}px`;
    bars.style.setProperty('--day', `${100 / scale}%`);

    const live = new Set();
    for (const item of model.items) {
      live.add(item.id);
      let bar = barOf.get(item.id);
      if (!bar) {
        bar = h('button.bl-bar', {
          type: 'button', data: { id: item.id },
          onclick: () => onSelect(item.id),
          onmouseenter: () => trace(item.id), onmouseleave: () => trace(null),
          onfocus: () => trace(item.id), onblur: () => trace(null),
        }, h('i.bl-fill'), h('span.bl-bar-t'));
        bar.style.setProperty('--i', barOf.size);
        barOf.set(item.id, bar);
        bars.append(bar);
      }
      bar.style.left = pct(item.start);
      bar.style.width = pct(item.end - item.start);
      bar.style.top = `${item.lane * LANE_H + 3}px`;
      bar.dataset.state = item.state;
      bar.classList.toggle('person', item.person);
      bar.classList.toggle('on', opts.selected === item.id);
      const text = bar.lastElementChild;
      clear(text, h('b', String(item.n)), h('span', item.order.title));
      bar.setAttribute('aria-label', `${item.key} ${item.order.title}`); // the rest is its hint, its description
    }
    for (const [id, bar] of barOf) if (!live.has(id)) { bar.remove(); barOf.delete(id); }

    const showSaved = model.saved > 0 && model.saved / scale > 0.04;
    saved.hidden = !showSaved;
    if (showSaved) {
      saved.style.left = pct(model.days);
      saved.style.width = pct(model.sum - model.days);
      const wide = model.saved / scale > 0.28;
      saved.firstElementChild.textContent = model.saved / scale > 0.1 ? `${num(model.saved)} ${wide ? unitWord(settings, model.saved) : u} sooner${wide ? ' than one at a time' : ''}` : '';
      saved.title = `${amount(settings, model.saved)} sooner than one work order at a time`;
    }

    // the waves: a bracket from each wave's first start to its last end, stacked where they overlap
    const spans = model.plan.waves.map((ids, i) => {
      const rows = model.plan.rows.filter((r) => ids.includes(r.id));
      return { wave: i + 1, ids, from: Math.min(...rows.map((r) => r.start)), to: Math.max(...rows.map((r) => r.end)) };
    });
    const ends = [];
    for (const s of spans) {
      let row = ends.findIndex((end) => end <= s.from + 1e-9);
      if (row < 0) row = ends.length;
      ends[row] = s.to;
      s.row = row;
    }
    const wavesH = Math.max(1, ends.length) * 15 + 3;
    waves.style.height = `${wavesH}px`;
    waveKey.style.height = `${wavesH + 2}px`; // the gutter's day stays beside the axis, whatever scrollbar lies under it
    // A wave's mark is kept from one paint to the next, as a bar is, so a focused wave keeps the focus and its hint
    // while a running build paints the strip again.
    for (const s of spans) {
      let mark = waveOf.get(s.wave);
      if (!mark) {
        const n = s.wave;
        mark = h('button.bl-wave', {
          type: 'button',
          data: { wave: String(n) },
          attrs: { 'aria-label': `Wave ${n}` },
          onmouseenter: () => traceWave(n), onmouseleave: () => traceWave(null),
          onfocus: () => traceWave(n), onblur: () => traceWave(null),
          onclick: () => { const first = model.plan.waves[n - 1]?.[0]; if (first) onSelect(first); },
        }, h('span', String(n)));
        waveOf.set(n, mark);
      }
      mark.style.left = pct(s.from);
      mark.style.width = pct(s.to - s.from);
      mark.style.top = `${s.row * 15 + 3}px`;
      // in wave order, for Tab and the arrow keys; a mark already in its place is not moved, which would blur it
      const at = waves.children[s.wave - 1] ?? null;
      if (at !== mark) waves.insertBefore(mark, at);
    }
    for (const [n, mark] of waveOf) if (n > spans.length) { mark.remove(); waveOf.delete(n); }

    // one mark per day, its number under the middle of the day; the zoom says which marks show
    if (axisScale !== scale) {
      axisScale = scale;
      clear(axis, Array.from({ length: scale }, (_, i) => h('button.bl-day', {
        type: 'button', tabIndex: -1, data: { day: String(i) },
        style: { left: pct(i), width: pct(1) },
        attrs: { 'aria-label': `Day ${i + 1}` },
        onclick: () => { const first = runsOn(i)[0]; if (first) onSelect(first.id); },
      }, h('span', String(i + 1)))));
    }
    fitRoom();

    label();
    paintTime();
    if (tipFor) hint(tipFor); // its bar may have changed under it, or its wave gone
  }

  function dispose() {
    playing = false;
    cancelAnimationFrame(frame);
    unhint();
    tip.remove();
    resized?.disconnect();
  }

  return { el, update, toggle, reset, dispose };
}
