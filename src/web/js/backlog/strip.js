// The plan strip: one row per in-flight slot, one bar per work order across the days, the waves marked
// under them. It can be played as a preview: a playhead crosses the days and each bar fills as it would.
// The days are the plan's estimate. During a real build the bars show the build's states instead.

import { clear, h, icon, plural, reducedMotion } from '../ui.js';
import { amount, num, STATES, unitShort, unitWord } from './model.js';

const LANE_H = 30;

export function planStrip({ onSelect, onPreview, onLimit }) {
  const play = h('button.bl-play', { type: 'button', attrs: { 'aria-label': 'Play the plan as a preview' }, onclick: () => toggle() });
  const sub = h('span.bl-plan-sub');
  const limit = h('div.bl-limit');
  const slots = h('div.bl-slots');
  const saved = h('div.bl-saved', h('span'));
  const head = h('i.bl-head-line', { hidden: true });
  const bars = h('div.bl-bars', saved, head);
  const waves = h('div.bl-waves');
  const axis = h('div.bl-axis');
  const note = h('p.bl-plan-note');
  const el = h('section.bl-plan', { attrs: { 'aria-label': 'Plan' } },
    h('div.bl-plan-h', play, h('b', 'Plan'), sub, limit),
    h('div.bl-chart',
      h('div.bl-gutter', slots, h('div.bl-gk.bl-gk-w', 'wave'), h('div.bl-gk', 'day')),
      h('div.bl-track', bars, waves, axis)),
    note);

  const barOf = new Map();
  let model = null;
  let opts = {};
  let scale = 1;
  let t = 0;                 // the preview's day
  let playing = false;
  let shown = false;         // a preview is on screen, playing or paused
  let frame = 0;
  let lastKey = '';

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
      bar.title = `${item.key} ${item.order.title}\nDay ${num(item.start)} to ${num(item.end)}, wave ${item.wave}, ${amount(settings, item.order.est)}\n${STATES[item.state].name}${item.person ? ', a person first' : ''}`;
      bar.setAttribute('aria-label', bar.title.replaceAll('\n', '. '));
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
    waves.style.height = `${Math.max(1, ends.length) * 15 + 3}px`;
    clear(waves, spans.map((s) => h('button.bl-wave', {
      type: 'button',
      style: { left: pct(s.from), width: pct(s.to - s.from), top: `${s.row * 15 + 3}px` },
      title: `Wave ${s.wave}: ${s.ids.map((id) => model.byId.get(id).key).join(', ')}`,
      attrs: { 'aria-label': `Wave ${s.wave}: ${plural(s.ids.length, 'work order')}` },
      onmouseenter: () => traceWave(s.wave), onmouseleave: () => traceWave(null),
      onfocus: () => traceWave(s.wave), onblur: () => traceWave(null),
      onclick: () => onSelect(s.ids[0]),
    }, h('span', String(s.wave)))));

    const every = scale <= 16 ? 1 : scale <= 40 ? 2 : 5;
    clear(axis, Array.from({ length: scale }, (_, i) => ((i + 1) % every === 0 || scale <= 16)
      ? h('span', { style: { left: pct(i + 0.5) } }, String(i + 1)) : null));

    label();
    paintTime();
  }

  return { el, update, toggle, reset, dispose: () => { playing = false; cancelAnimationFrame(frame); } };
}
