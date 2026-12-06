// Zoom on a canvas that scrolls: the same control and steps as the Layout board. The buttons, + and -,
// 0 or Fit to see all of it, ⌘ or Ctrl and the wheel, and a mouse drag on the bare canvas to pan.
// At 100% the canvas is laid out as it always was; zooming scales that layout, it does not lay it out again.

import { h, icon, keys, reducedMotion } from './ui.js';

const STEP = 1.3;
const MIN = 0.3;
const MAX = 2.4;

// A press on one of these is theirs: it is not the start of a pan.
const HELD = 'button, a, input, textarea, select, label, summary, article, p, h2, h3, li, [role="button"], [role="radio"], [data-cp], .card, .sco-card, .fm-node, .dc-fc, .dc-frame';

/** canvasZoom({ canvas, content }) → { el, keys(), set(z), fit(), reset(), level, destroy() }. `canvas` scrolls `content`. */
export function canvasZoom({ canvas, content, pan = true }) {
  let z = 1;
  let fitted = false; // the last zoom was a fit: keep fitting when the canvas changes size

  const button = (cls, title, label, onclick, child) => h(`button.${cls}`, { type: 'button', title, attrs: { 'aria-label': label }, onclick }, child);
  const out = button('ly-zb', 'Zoom out (-)', 'Zoom out', () => set(z / STEP), icon('minus'));
  const pct = button('ly-pct', 'Back to 100%', 'Back to 100%', () => set(1), '100%');
  const inn = button('ly-zb', 'Zoom in (+)', 'Zoom in', () => set(z * STEP), icon('plus'));
  const all = button('ly-pct.zm-fit', 'Fit all of it (0)', 'Fit', () => fit(), 'Fit');
  const el = h('div.ly-zoom.zm', { attrs: { role: 'group', 'aria-label': 'Zoom' } }, out, pct, inn, all);

  const plain = () => Object.assign(content.style, { zoom: '', width: '', minWidth: '' });

  function sync() {
    pct.textContent = `${Math.round(z * 100)}%`;
    out.disabled = z <= MIN + 0.001;
    inn.disabled = z >= MAX - 0.001;
    canvas.classList.toggle('zm-zoomed', z !== 1);
  }

  /** The size of what is on the canvas at 100%. */
  function natural() {
    plain();
    const width = content.offsetWidth;
    content.style.minHeight = '0';
    const size = { width, wide: Math.max(width, content.scrollWidth), tall: content.scrollHeight };
    content.style.minHeight = '';
    return size;
  }

  function apply(next, size = natural()) {
    z = next;
    if (z === 1) plain();
    else Object.assign(content.style, { zoom: String(z), width: `${size.width}px`, minWidth: `${size.width}px` });
    sync();
  }

  /** Zooms about a point of the view (the middle by default). */
  function set(next, at = null, { animate = true } = {}) {
    let to = Math.max(MIN, Math.min(next, MAX));
    if (Math.abs(to - 1) < 0.04) to = 1;
    fitted = false;
    if (to === z) return;
    const x = at?.x ?? canvas.clientWidth / 2, y = at?.y ?? canvas.clientHeight / 2;
    const ratio = to / z;
    const left = (canvas.scrollLeft + x) * ratio - x, top = (canvas.scrollTop + y) * ratio - y;
    apply(to);
    canvas.scrollTo({ left, top, behavior: 'instant' });
    if (animate) settle(ratio);
  }

  function fit({ animate = true } = {}) {
    const was = z;
    const size = natural();
    if (!size.wide || !size.tall || !canvas.clientHeight) { apply(was, size); return; }
    let to = Math.max(MIN, Math.min(1, canvas.clientWidth / size.wide, canvas.clientHeight / size.tall));
    if (to > 0.99) to = 1;
    apply(to, size);
    fitted = true;
    canvas.scrollTo({ left: Math.max(0, (size.wide * to - canvas.clientWidth) / 2), top: 0, behavior: 'instant' });
    if (animate && to !== was) settle(to / was);
  }

  // glide from the old size to the new one
  function settle(ratio) {
    if (reducedMotion() || !content.animate) return;
    content.animate([{ transform: `scale(${1 / ratio})`, transformOrigin: '50% 30%' }, { transform: 'none', transformOrigin: '50% 30%' }], { duration: 420, easing: 'cubic-bezier(.22,1,.36,1)' });
  }

  let by = 0, point = null, waiting = 0;
  const wheel = (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    by += e.deltaY;
    point = { x: e.clientX - r.left, y: e.clientY - r.top };
    waiting ||= requestAnimationFrame(() => {
      waiting = 0;
      set(z * Math.exp(-by * 0.0022), point, { animate: false });
      by = 0;
    });
  };

  // ---------- drag to pan (the mouse; touch scrolls by itself) ----------
  let drag = null;
  const down = (e) => {
    if (!pan || e.pointerType !== 'mouse' || e.button !== 0 || e.target.closest(HELD)) return;
    if (e.target === canvas && (e.offsetX > canvas.clientWidth || e.offsetY > canvas.clientHeight)) return; // a scrollbar
    if (canvas.scrollWidth <= canvas.clientWidth && canvas.scrollHeight <= canvas.clientHeight) return;
    drag = { x: e.clientX, y: e.clientY, left: canvas.scrollLeft, top: canvas.scrollTop, id: e.pointerId, on: false };
  };
  const move = (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.on) {
      if (Math.hypot(dx, dy) < 6) return;
      drag.on = true;
      canvas.classList.add('zm-panning');
      canvas.setPointerCapture(drag.id);
    }
    e.preventDefault();
    canvas.scrollTo({ left: drag.left - dx, top: drag.top - dy, behavior: 'instant' });
  };
  const drop = () => { drag = null; canvas.classList.remove('zm-panning'); };

  const events = [['wheel', wheel, { passive: false }], ['pointerdown', down], ['pointermove', move], ['pointerup', drop], ['pointercancel', drop]];
  for (const [type, fn, options] of events) canvas.addEventListener(type, fn, options);

  // Measures again at 100% and scales that, keeping the place: for new content, or a canvas of another size.
  function refresh() {
    if (z === 1) return;
    const { scrollLeft: left, scrollTop: top } = canvas;
    apply(z);
    canvas.scrollTo({ left, top, behavior: 'instant' });
  }

  let size = '';
  const sizes = new ResizeObserver(() => {
    const now = `${canvas.clientWidth}x${canvas.clientHeight}`;
    if (size && now !== size && z !== 1) {
      if (fitted) fit({ animate: false });
      else refresh();
    }
    size = now;
  });
  sizes.observe(canvas);
  sync();

  return {
    el,
    set,
    fit,
    refresh,
    get level() { return z; },
    /** Back to 100%, at once. For when the canvas shows something else. */
    reset() { fitted = false; if (z !== 1) apply(1, { width: 0 }); },
    /** Keeps the zoom as it is: a fitted canvas is not fitted again when its content or size changes. */
    keep() { fitted = false; },
    /** Registers 0, + and -. `when` says whether the canvas is what the keys are for. Returns the unregister function. */
    keys(when = () => true) {
      const offs = [['0', () => fit()], ['+', () => set(z * STEP)], ['=', () => set(z * STEP)], ['-', () => set(z / STEP)]]
        .map(([key, fn]) => keys(key, () => { if (when()) fn(); }));
      return () => offs.forEach((off) => off());
    },
    destroy() {
      cancelAnimationFrame(waiting);
      sizes.disconnect();
      for (const [type, fn, options] of events) canvas.removeEventListener(type, fn, options);
    },
  };
}
