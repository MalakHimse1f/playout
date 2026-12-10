// Shared interface helpers. No framework: elements are built with h(), never from strings of record text.
//   h, text, clear, esc         building nodes
//   icon                        the icon set (static SVG, trusted)
//   installSprings, motion      real spring curves for CSS and for element.animate
//   enter, leave, flip, swap    blur-in and blur-out, FLIP moves, cross-fades
//   menu, popover, dialog, toast, keys
//   relTime, clock, plural, initials, seatName, footingTag

// ---------- building nodes ----------

/**
 * h('div.card.soft', { onclick, data: { id }, style: { left: '4px' }, attrs: { role: 'list' } }, child, 'text', [more])
 * The tag may carry classes after dots. Strings become text nodes, so record text is never parsed as HTML.
 * Props: class (string or object of booleans), text, on<event>, data, style, attrs, and any DOM property (value, disabled, hidden, title, type, href…).
 */
export function h(tag, props, ...children) {
  if (props instanceof Node || typeof props === 'string' || Array.isArray(props) || props == null || typeof props === 'number') {
    if (props != null) children.unshift(props);
    props = {};
  }
  const [name, ...classes] = tag.split('.');
  const svg = SVG_TAGS.has(name);
  const el = svg ? document.createElementNS('http://www.w3.org/2000/svg', name) : document.createElement(name || 'div');
  if (classes.length) el.setAttribute('class', classes.join(' '));
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false && !key.startsWith('aria')) continue;
    if (key === 'class') {
      const extra = typeof value === 'string' ? value : Object.keys(value).filter((k) => value[k]).join(' ');
      if (extra) el.setAttribute('class', [el.getAttribute('class'), extra].filter(Boolean).join(' '));
    } else if (key === 'text') el.textContent = value;
    else if (key === 'data') for (const [k, v] of Object.entries(value)) { if (v != null) el.dataset[k] = v; }
    else if (key === 'style') {
      if (typeof value === 'string') el.style.cssText = value;
      else for (const [k, v] of Object.entries(value)) { if (v != null) k.startsWith('--') ? el.style.setProperty(k, v) : (el.style[k] = v); }
    } else if (key === 'attrs') for (const [k, v] of Object.entries(value)) { if (v != null && v !== false) el.setAttribute(k, v === true ? '' : v); }
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key.startsWith('aria')) el.setAttribute(key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`), value);
    else if (svg) el.setAttribute(key, value);
    else el[key] = value;
  }
  append(el, children);
  return el;
}
const SVG_TAGS = new Set(['svg', 'path', 'circle', 'rect', 'line', 'g', 'defs', 'marker', 'polyline', 'text']);

function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false || child === true) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

/** Replaces an element's children. */
export function clear(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

/** The one escape helper, for the rare place that must build an HTML string. Prefer h(). */
export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

// ---------- icons: static paths, 16 by 16, stroke ----------

const ICONS = {
  brand: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M4 10h4c3.5 0 3.5-6 7-6M8 10h7M8 10c3.5 0 3.5 6 7 6"/><circle cx="4" cy="10" r="2" fill="currentColor" stroke="none"/><circle cx="16" cy="4" r="1.6" fill="#fff"/><circle cx="16" cy="10" r="2" fill="currentColor" stroke="none"/><circle cx="16" cy="16" r="1.6" fill="#fff"/></svg>',
  ok: '<svg class="i-ok" viewBox="0 0 10 10" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.2 5.2l1.9 1.9 3.8-4.2"/></svg>',
  x: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
  plus: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M8 3v10M3 8h10"/></svg>',
  minus: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M3 8h10"/></svg>',
  pane: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="1.8" y="2.5" width="12.4" height="11" rx="2"/><path d="M6 2.5v11"/></svg>',
  rules: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M2.5 4.5h5.7M11.8 4.5h1.7M2.5 11.5h1.7M7.8 11.5h5.7"/><circle cx="10" cy="4.5" r="1.7"/><circle cx="6" cy="11.5" r="1.7"/></svg>',
  log: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2.6 8a5.4 5.4 0 1 0 1.7-3.9"/><path d="M2.4 2.4v2.9h2.9"/><path d="M8 5.2V8l2 1.4"/></svg>',
  replay: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.6 8a5.4 5.4 0 1 0 1.7-3.9"/><path d="M2.4 2.4v2.9h2.9"/></svg>',
  stop: '<svg viewBox="0 0 16 16" fill="currentColor"><rect x="4" y="4" width="8" height="8" rx="1.5"/></svg>',
  play: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M5 3.2v9.6c0 .5.5.8.9.5l7.3-4.8a.6.6 0 0 0 0-1L5.9 2.7c-.4-.3-.9 0-.9.5z"/></svg>',
  folder: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M1.8 4.2c0-.6.5-1 1-1h3.4l1.5 1.6h5.5c.6 0 1 .4 1 1v6.4c0 .6-.4 1-1 1H2.8c-.5 0-1-.4-1-1z"/></svg>',
  doc: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M4 1.8h5.2L12.5 5v9.2H4z"/><path d="M9 1.8V5h3.5M6 8h4.5M6 10.6h4.5"/></svg>',
  people: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><circle cx="6" cy="5.4" r="2.4"/><path d="M1.8 13.4c.5-2.4 2.2-3.6 4.2-3.6s3.7 1.2 4.2 3.6"/><path d="M10.6 3.2a2.3 2.3 0 0 1 0 4.4M12 9.9c1.2.4 2 1.6 2.3 3.5"/></svg>',
  device: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="4.2" y="1.6" width="7.6" height="12.8" rx="1.8"/><path d="M7 12.2h2" stroke-linecap="round"/></svg>',
  gauge: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M2.4 11.6a6 6 0 1 1 11.2 0"/><path d="M8 9.6l2.6-3"/></svg>',
  agent: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><rect x="2.4" y="4.4" width="11.2" height="8.4" rx="2.2"/><path d="M8 4.4V2.2" stroke-linecap="round"/><circle cx="5.8" cy="8.6" r=".9" fill="currentColor"/><circle cx="10.2" cy="8.6" r=".9" fill="currentColor"/></svg>',
  kit: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/></svg>',
  search: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="7" cy="7" r="4.2"/><path d="M10.2 10.2l3.4 3.4"/></svg>',
  arrow: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8h10M9 4l4 4-4 4"/></svg>',
  'arrow-up': '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 13V3M4 7l4-4 4 4"/></svg>',
  back: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M13 8H3M7 4L3 8l4 4"/></svg>',
  chev: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 6.2L8 9.7l3.5-3.5"/></svg>',
  dots: '<svg viewBox="0 0 16 16" fill="currentColor"><circle cx="3.5" cy="8" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="12.5" cy="8" r="1.3"/></svg>',
  seat: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><circle cx="8" cy="5.4" r="2.6"/><path d="M3 13.6c.6-2.7 2.6-4 5-4s4.4 1.3 5 4"/></svg>',
  activity: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M1.8 8.4h2.6l1.8-4.6 3.4 8.6 1.8-4h2.8"/></svg>',
  enter: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12.5 3.5v4.2a1.6 1.6 0 0 1-1.6 1.6H4"/><path d="M6.4 6.6L3.6 9.3l2.8 2.8"/></svg>',
};

// ---------- agent work: one sign for it everywhere (PL-216) ----------

/** The spinner that says an agent is working: in a tab, a live list, the activity button. */
export const spinner = () => h('i.wk-spin', { attrs: { 'aria-hidden': 'true' } });

/** An agent at work: the spinner and what it is doing. */
export const working = (text = 'working') => h('span.wk', spinner(), h('span', text));

/** Puts the working sign at the end of `el` (a tab, a caption), or takes it off. */
export function markWorking(el, on, text = 'working') {
  if (!el) return;
  const sign = [...el.children].find((c) => c.classList.contains('wk'));
  if (on && !sign) el.append(working(text));
  if (!on) sign?.remove();
}

/** An icon as an element. Names are listed in ICONS. */
export function icon(name, cls) {
  const t = document.createElement('template');
  t.innerHTML = ICONS[name] ?? ICONS.dots;
  const el = t.content.firstElementChild;
  el.setAttribute('aria-hidden', 'true');
  if (cls) el.setAttribute('class', cls);
  return el;
}

// ---------- motion: real spring curves ----------

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * A damped spring sampled into CSS linear(): stiffness k, damping c, unit mass.
 * Returns { css, T } where T is the settling time in seconds (to 0.2% of the distance).
 * Ported unchanged from the prototype.
 */
export function spring(k, c, n = 40) {
  const w0 = Math.sqrt(k), z = c / (2 * Math.sqrt(k)), wd = w0 * Math.sqrt(1 - z * z), T = -Math.log(0.002) / (z * w0), p = [];
  for (let i = 0; i <= n; i++) {
    const t = (T * i) / n;
    p.push((1 - Math.exp(-z * w0 * t) * (Math.cos(wd * t) + ((z * w0) / wd) * Math.sin(wd * t))).toFixed(3));
  }
  p[n] = '1';
  return { css: `linear(${p.join(',')})`, T };
}

/** The two named curves, for element.animate(). Filled in by installSprings(); the CSS fallbacks until then. */
export const motion = {
  spring: { easing: 'cubic-bezier(.3,1.35,.6,1)', duration: 550 },
  glide: { easing: 'cubic-bezier(.22,1,.36,1)', duration: 800 },
  soft: { easing: 'cubic-bezier(.22,1,.36,1)', duration: 350 },
};

/** Writes the real spring curves into --spring/--spring-d and --glide/--glide-d. Call once at boot. */
export function installSprings(root = document.documentElement) {
  if (!(window.CSS && CSS.supports('transition-timing-function', 'linear(0, .5, 1)'))) return;
  const a = spring(220, 18), b = spring(120, 18);
  motion.spring = { easing: a.css, duration: Math.round(a.T * 1000) };
  motion.glide = { easing: b.css, duration: Math.round(b.T * 1000) };
  if (reducedMotion()) return;
  root.style.setProperty('--spring', a.css);
  root.style.setProperty('--spring-d', `${a.T.toFixed(2)}s`);
  root.style.setProperty('--glide', b.css);
  root.style.setProperty('--glide-d', `${b.T.toFixed(2)}s`);
}

const curve = (name) => motion[name] ?? motion.glide;
const run = (el, frames, name, extra = {}) => {
  if (reducedMotion() || !el?.animate) return { finished: Promise.resolve() };
  const { easing, duration } = curve(name);
  return el.animate(frames, { easing, duration, fill: 'backwards', ...extra });
};

/** Blur in: from below, small and blurred, to rest. `i` staggers siblings. */
export function enter(el, { i = 0, y = 10, name = 'glide', blur = 8 } = {}) {
  return run(el, [{ opacity: 0, transform: `translateY(${y}px) scale(.98)`, filter: `blur(${blur}px)` }, { opacity: 1, transform: 'none', filter: 'blur(0)' }], name, { delay: i * 45 });
}

/** Blur out, then remove. Resolves when it is gone. */
export async function leave(el, { remove = true } = {}) {
  if (!el?.isConnected) return;
  const a = run(el, [{ opacity: 1, filter: 'blur(0)', transform: 'none' }, { opacity: 0, filter: 'blur(6px)', transform: 'translateY(-4px) scale(.98)' }], 'soft', { fill: 'forwards', duration: 260 });
  await a.finished.catch(() => {});
  if (remove) el.remove();
}

/**
 * FLIP: records where `els` are, runs `mutate`, then glides each one from where it was to where it is.
 * Elements are matched by identity, or by `key` when `mutate` rebuilds them and `now()` returns the new ones.
 * Missing ones are left to the caller.
 */
export function flip(els, mutate, { key = (el) => el, now = () => els } = {}) {
  const before = new Map([...els].map((el) => [key(el), el.getBoundingClientRect()]));
  mutate();
  for (const el of [...now()]) {
    const a = before.get(key(el));
    if (!a || !el.isConnected) continue;
    const b = el.getBoundingClientRect();
    const zoom = el.currentCSSZoom || 1; // inside a zoomed canvas a translate is scaled with the rest
    const dx = (a.left - b.left) / zoom, dy = (a.top - b.top) / zoom;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
    run(el, [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], 'glide');
  }
}

/** Cross-fade the children of `el` to new ones: the old blur out while the new blur in. */
export function swap(el, ...children) {
  if (reducedMotion() || !el.firstChild) return clear(el, ...children);
  clear(el, ...children);
  for (const [i, child] of [...el.children].entries()) enter(child, { i, y: 6, blur: 6 });
  return el;
}

/** A one-off bump on a number or chip that just changed. */
export const bump = (el) => run(el, [{ transform: 'scale(1.14)' }, { transform: 'none' }], 'spring');

// ---------- popovers and menus ----------

let openPop = null;

/** Closes whichever popover is open. */
export function closePopover() {
  const pop = openPop;
  openPop = null;
  if (!pop) return;
  pop.cleanup();
  pop.onClose?.();
  pop.el.classList.add('out');
  setTimeout(() => pop.el.remove(), 200);
}

/**
 * Opens a popover under `anchor`. `content` is a node or a function (close) => node.
 * Closes on Escape, on a click outside, and when another opens. Returns { el, close }.
 * It closes when the window resizes too, unless `follow`: then it moves with its anchor, and stays open while a
 * phone's address bar comes and goes (PL-229). `onClose` is called however it closes (PL-238).
 */
export function popover(anchor, content, { align = 'end', cls = '', minWidth, follow = false, onClose } = {}) {
  if (openPop?.anchor === anchor) { closePopover(); return null; }
  closePopover();
  const el = h(`div.pop${cls ? `.${cls}` : ''}`, { attrs: { role: 'dialog' } });
  const close = () => { if (openPop?.el === el) closePopover(); };
  append(el, [typeof content === 'function' ? content(close) : content]);
  // Opened from inside a dialog, it lies above that dialog.
  const over = anchor.closest?.('.dlg-scrim');
  if (over) el.style.zIndex = 'calc(var(--z-dialog) + 1)';
  if (minWidth) el.style.minWidth = typeof minWidth === 'number' ? `${minWidth}px` : minWidth;
  document.body.append(el);
  place(el, anchor, align);
  const outside = (e) => {
    if (el.contains(e.target) || anchor.contains(e.target)) return;
    if (e.target === over) e.preventDefault(); // a press beside the dialog closes the popover and leaves the dialog
    close();
  };
  const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); anchor.focus?.(); } };
  const resize = () => {
    if (follow && anchor.isConnected) { place(el, anchor, align); return; }
    const held = el.contains(document.activeElement);
    close();
    if (held) anchor.focus({ preventScroll: true });
  };
  setTimeout(() => document.addEventListener('pointerdown', outside, true));
  document.addEventListener('keydown', esc, true);
  window.addEventListener('resize', resize);
  openPop = { el, anchor, onClose, cleanup: () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', esc, true); window.removeEventListener('resize', resize); } };
  el.querySelector('input, button:not([disabled]), [tabindex]')?.focus({ preventScroll: true });
  return { el, close };
}

function place(el, anchor, align) {
  const r = anchor.getBoundingClientRect();
  const w = el.offsetWidth, vw = innerWidth, vh = innerHeight;
  let left = align === 'start' ? r.left : r.right - w;
  left = Math.max(8, Math.min(left, vw - w - 8));
  let top = r.bottom + 6;
  if (top + el.offsetHeight > vh - 8 && r.top - el.offsetHeight - 6 > 8) top = r.top - el.offsetHeight - 6;
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
  if (align === 'start') el.classList.add('left');
}

/**
 * A menu of actions: items are { label, hint?, icon?, on, disabled?, checked? } or 'sep'.
 * Arrow keys move, Enter picks, Escape closes.
 */
export function menu(anchor, items, { title, align = 'end' } = {}) {
  return popover(anchor, (close) => {
    const rows = [];
    const box = h('div', { attrs: { role: 'menu' } },
      title ? h('div.pop-h', h('b', title)) : null,
      items.map((item) => {
        if (item === 'sep') return h('div.pop-sep');
        const row = h(`button.pop-r${item.icon ? '' : '.plain'}`, {
          attrs: { role: 'menuitem' }, disabled: item.disabled,
          onclick: () => { close(); item.on?.(); },
        }, item.icon ? icon(item.icon) : null, h('strong', item.label), item.hint ? h('span', item.hint) : null, item.checked ? h('i.dot') : null);
        rows.push(row);
        return row;
      }));
    box.addEventListener('keydown', (e) => {
      const i = rows.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        rows[(i + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length]?.focus();
      }
    });
    return box;
  }, { align });
}

// ---------- dialogs ----------

/**
 * A modal dialog. `body` is a node or (api) => node, where api = { close(value), shake(), error(text), busy(bool) }.
 * `actions`: [{ label, primary?, focus?, on?(api) → value | Promise, keep? }]. An action's `on` may throw a sentence to show it.
 * Focus starts on the action with `focus` (the safe choice of a dialog that asks for trust), else the last action.
 * Resolves with the value the dialog closed with, or null on Cancel or Escape.
 */
export function dialog({ title, sub, body, actions = [], wide = false, cls = '' }) {
  return new Promise((resolve) => {
    let done = false;
    const prevFocus = document.activeElement;
    const prevKey = prevFocus?.closest?.('[data-k]')?.dataset.k; // finds the control again if a repaint replaced it
    const err = h('span.err', { attrs: { role: 'status', 'aria-live': 'polite' } });
    const box = h(`div.dlg${wide ? '.wide' : ''}${cls ? `.${cls}` : ''}`, { attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': title } });
    const scrim = h('div.dlg-scrim', box);
    const buttons = [];
    const popped = () => Boolean(openPop && box.contains(openPop.anchor)); // a popover of this dialog is open
    const api = {
      close(value = null) {
        if (done) return;
        done = true;
        if (popped()) closePopover();
        document.removeEventListener('keydown', onKey, true);
        scrim.classList.add('out');
        setTimeout(() => scrim.remove(), 240);
        const back = prevFocus?.isConnected || !prevKey ? prevFocus : document.querySelector(`[data-k="${CSS.escape(prevKey)}"]`);
        back?.focus?.({ preventScroll: true });
        resolve(value);
      },
      shake() { box.classList.remove('shake'); void box.offsetWidth; box.classList.add('shake'); },
      error(text) { err.textContent = text ?? ''; if (text) api.shake(); },
      busy(on, which) { for (const b of buttons) { b.disabled = Boolean(on); b.classList.toggle('busy', Boolean(on) && b === which); } },
    };
    const trigger = async (action, button) => {
      if (!action.on) return api.close(null);
      api.error('');
      api.busy(true, button);
      try {
        const value = await action.on(api);
        if (value !== undefined && !action.keep) api.close(value);
      } catch (error) {
        api.error(error?.message ?? String(error));
      } finally {
        if (!done) api.busy(false);
      }
    };
    const primary = actions.find((a) => a.primary);
    const onKey = (e) => {
      if (e.key === 'Escape') { if (popped()) return; e.preventDefault(); e.stopPropagation(); api.close(null); } // the popover takes its own Escape
      else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && primary) { e.preventDefault(); trigger(primary, buttons[actions.indexOf(primary)]); }
      else if (e.key === 'Tab') trapFocus(e, box);
    };
    append(box, [
      h('div.dlg-h', h('div', h('h2', title), sub ? h('p', sub) : null), h('button.icon-btn', { attrs: { 'aria-label': 'Close' }, onclick: () => api.close(null) }, icon('x'))),
      h('div.dlg-b', typeof body === 'function' ? body(api) : body),
      actions.length ? h('div.dlg-f', err, actions.map((action) => {
        const b = h(`button.btn${action.primary ? '.pri' : ''}`, { type: 'button', attrs: { autofocus: action.focus ? '' : null }, onclick: () => trigger(action, b) }, action.label, action.primary ? h('kbd', `${modKey()} ⏎`) : null);
        buttons.push(b);
        return b;
      })) : null,
    ]);
    scrim.addEventListener('pointerdown', (e) => { if (e.target === scrim && !e.defaultPrevented) api.close(null); });
    document.addEventListener('keydown', onKey, true);
    document.body.append(scrim);
    requestAnimationFrame(() => (box.querySelector('[autofocus], input, textarea, select') ?? buttons.at(-1))?.focus());
  });
}

function trapFocus(e, box) {
  const items = $$('button:not([disabled]), input, textarea, select, [tabindex]:not([tabindex="-1"])', box)
    .filter((x) => x.offsetParent !== null && getComputedStyle(x).visibility === 'visible');
  if (!items.length) return;
  const first = items[0], last = items.at(-1);
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

// ---------- toasts ----------

let toastBox;
/**
 * A short message at the bottom. `quiet` is the white one used for refusals. `action` = { label, on }. A later toast
 * takes its place. `keep`: it stays, beside later toasts, until Dismiss is pressed (then `onDismiss`); its action
 * leaves it up.
 */
export function toast(message, { quiet = false, action, ms = 3200, keep = false, onDismiss } = {}) {
  toastBox ??= stack().appendChild(h('div.toasts', { attrs: { role: 'status', 'aria-live': 'polite' } }));
  for (const old of [...toastBox.children]) if (!old.classList.contains('keep')) old.remove();
  const out = () => { t.classList.add('out'); setTimeout(() => t.remove(), 400); };
  const t = h(`div.toast${quiet ? '.quiet' : ''}${keep ? '.keep' : ''}`, h('span', message),
    action ? h('button', { type: 'button', onclick: () => { action.on(); if (!keep) out(); } }, action.label) : null,
    keep ? h('button', { type: 'button', onclick: () => { out(); onDismiss?.(); } }, 'Dismiss') : null);
  toastBox.append(t);
  clearActions(toastBox);
  if (!keep) setTimeout(out, action ? ms + 2000 : ms);
  return t;
}

/**
 * A toast never sits on a step's bottom actions: where its place in the CSS would cover them (a narrow screen puts the
 * panel's buttons at the foot of the screen, and Ask opens as a sheet from the bottom on a phone), it rises to just
 * above the highest one it would cover, but never past the top bar: on a short screen it sits over the top of what it
 * rises above. It stays put when rising would cover the field being typed in, such as a reply just above the actions.
 * ponytail: measured once when the toast shows; a pane that grows while it is up is not followed.
 */
function clearActions(box) {
  box.style.bottom = '';
  box.style.top = '';
  if (getComputedStyle(stack()).display !== 'contents') return; // on a phone the stack keeps clear of them
  const at = box.getBoundingClientRect();
  const over = (r, a) => r.width && r.left < a.right && r.right > a.left && r.top < a.bottom && r.bottom > a.top;
  const covered = [...document.querySelectorAll('.sec-act, .bl-picks:not([hidden]), .sx-card, .ak.sheet:not(.out)')].map((el) => el.getBoundingClientRect())
    .filter((r) => over(r, at));
  if (!covered.length) return;
  const topBar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--top-h')) || 0;
  const bottom = Math.max(Math.min(...covered.map((r) => r.top)) - 8, topBar + 8 + at.height);
  const focused = document.activeElement;
  if (focused && focused !== document.body && over(focused.getBoundingClientRect(), { left: at.left, right: at.right, top: bottom - at.height, bottom })) return;
  box.style.bottom = `${innerHeight - bottom}px`;
}

/**
 * Toasts and live notes share one stack (PL-119). On a wide screen each keeps its own place (the stack is display:
 * contents); on a phone it is one column under the top bar, across the screen, the toast first so its action is never
 * cut off. Its height stops above whatever sits at the foot of the step (the panel, its actions, an open Ask sheet), and
 * is measured again when any of them changes size, a view or sheet comes or goes, or the window turns.
 */
let stackEl;
const BELOW = '.right, .sec-act, .bl-picks:not([hidden]), .sx-card, .ak';
export function stack() {
  if (stackEl) return stackEl;
  stackEl = document.body.appendChild(h('div.toast-stack'));
  const watch = new ResizeObserver(fitStack);
  const seen = new WeakSet();
  let queued = false;
  const follow = () => {
    queued = false;
    for (const el of document.querySelectorAll(BELOW)) if (!seen.has(el)) { seen.add(el); watch.observe(el); }
    fitStack();
  };
  new MutationObserver(() => { if (!queued) { queued = true; setTimeout(follow); } }).observe(document.body, { childList: true, subtree: true });
  addEventListener('resize', fitStack);
  follow();
  return stackEl;
}

function fitStack() {
  // Words kept from a closed field stay until dismissed: on a phone the page moves down under them (--kept-h on .top),
  // so they never hide the top of the step.
  const kept = getComputedStyle(stackEl).display !== 'contents' && stackEl.querySelector('.toast.keep');
  document.documentElement.style.setProperty('--kept-h', kept ? `${Math.ceil(kept.getBoundingClientRect().height) + 16}px` : '0px');
  if (getComputedStyle(stackEl).display === 'contents') return;
  const top = stackEl.getBoundingClientRect().top;
  let floor = innerHeight;
  for (const el of document.querySelectorAll(BELOW)) {
    if (el.matches('.ak.out, .ak:not(.sheet)')) continue;
    // The sheet slides up with a transform: where it comes to rest is the bottom of the screen less its height.
    const r = el.matches('.ak') ? { top: innerHeight - el.offsetHeight, height: el.offsetHeight } : el.getBoundingClientRect();
    if (r.height && r.top > top) floor = Math.min(floor, r.top);
  }
  // ponytail: never under 48px, one line of toast, so on a sheet near full height it sits over the sheet's header.
  stackEl.style.maxHeight = `${Math.max(floor - 8 - top, 48)}px`;
}

// ---------- keyboard shortcuts ----------

const shortcuts = new Map();

/**
 * Registers a key for as long as the returned function is not called. Keys: 'n', 'Escape', 'mod+Enter', 'shift+?', '[', '1'.
 * Ignored while typing in a field, unless { inFields: true }.
 */
export function keys(combo, fn, { inFields = false } = {}) {
  const entry = { fn, inFields };
  const list = shortcuts.get(combo) ?? [];
  list.push(entry);
  shortcuts.set(combo, list);
  return () => {
    const now = shortcuts.get(combo) ?? [];
    shortcuts.set(combo, now.filter((x) => x !== entry));
  };
}

document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || document.querySelector('.dlg-scrim')) return;
  const mod = e.metaKey || e.ctrlKey;
  const combo = `${mod ? 'mod+' : ''}${e.altKey ? 'alt+' : ''}${e.shiftKey && e.key.length > 1 ? 'shift+' : ''}${e.key.length === 1 ? e.key.toLowerCase() : e.key}`;
  const list = shortcuts.get(combo);
  if (!list?.length) return;
  const typing = e.target.closest?.('input, textarea, select, [contenteditable="true"]');
  const entry = [...list].reverse().find((x) => !typing || x.inFields);
  if (!entry) return;
  e.preventDefault();
  entry.fn(e);
});

// ---------- words and numbers ----------

/**
 * Plain text written in Markdown habits, as nodes: "# " lines become headings, "- " or "1. " lines lists,
 * blank lines split paragraphs. Nothing is parsed as HTML; inline marks (**, `) are left as written.
 */
export function prose(text, cls = 'prose') {
  const root = h(`div.${cls}`);
  let list = null, para = null;
  for (const raw of String(text ?? '').split('\n')) {
    const line = raw.trimEnd();
    const head = /^(#{1,6})\s+(.*)$/.exec(line);
    const item = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (!line.trim()) { list = para = null; continue; }
    if (head) { list = para = null; root.append(h(`p.ph${Math.min(head[1].length, 3)}`, head[2])); continue; }
    if (item) {
      para = null;
      if (!list) root.append(list = h(/^\s*\d/.test(line) ? 'ol' : 'ul'));
      list.append(h('li', item[1]));
      continue;
    }
    list = null;
    if (para) para.append(' ', line.trim());
    else root.append(para = h('p', line.trim()));
  }
  return root;
}

/** A folder path with the home folder written as ~. */
export const shortDir = (dir) => String(dir ?? '').replace(/^[A-Za-z]:\\Users\\[^\\]+/, '~').replace(/^\/(Users|home)\/[^/]+/, '~');

export const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

/** The label of the modifier key on this machine, for kbd hints: ⌘ on a Mac, Ctrl elsewhere. */
export const modKey = () => (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl');

/** "just now", "4 minutes ago", "yesterday", "3 Dec". */
export function relTime(iso, now = Date.now()) {
  const t = Date.parse(iso);
  if (!iso || Number.isNaN(t)) return '';
  const s = Math.round((now - t) / 1000);
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${plural(m, 'minute')} ago`;
  const hr = Math.round(m / 60);
  if (hr < 24) return `${plural(hr, 'hour')} ago`;
  const d = Math.round(hr / 24);
  if (d === 1) return 'yesterday';
  if (d < 7) return `${d} days ago`;
  return new Date(t).toLocaleDateString('en-US', { day: 'numeric', month: 'short', ...(new Date(t).getFullYear() !== new Date(now).getFullYear() ? { year: 'numeric' } : {}) });
}

/** Elapsed time as m:ss or h:mm:ss. */
export function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
  return hh ? `${hh}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${mm}:${String(ss).padStart(2, '0')}`;
}

/** 48213 → "48k", 1203 → "1.2k". */
export function compact(n) {
  if (n == null) return '';
  if (n < 1000) return String(n);
  if (n < 10000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  if (n < 1e6) return `${Math.round(n / 1000)}k`;
  return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
}

export const initials = (name) => String(name ?? '?').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '?';

export const SEATS = {
  product: { name: 'Product', short: 'P', does: 'Decides, cuts scope, hands off' },
  engineering: { name: 'Engineering', short: 'E', does: 'Owns team rules, prices options, signs off' },
  lead: { name: 'Lead', short: 'L', does: 'Can act for either seat. The record shows who it was' },
  owner: { name: 'Owner', short: 'O', does: 'Decides alone. Picks become the choice.' },
  agent: { name: 'Agent', short: 'A', does: 'Researches and drafts. Never decides' },
};
export const seatName = (seat) => SEATS[seat]?.name ?? seat ?? '';

/** The footing mark for one line: read, stated or assumed. Used the same way everywhere. */
export function footingTag(footing) {
  const f = ['read', 'stated', 'assumed'].includes(footing) ? footing : 'assumed';
  const title = { read: 'Read from the code', stated: 'Stated by a person', assumed: 'Assumed from the platform’s usual way. Not confirmed' }[f];
  return h(`i.ft.${f}`, { title }, f);
}

/** A person: avatar and name, with the seat. */
export function whoChip({ name, seat }, { full = false } = {}) {
  return h('span.who', h(`i.av${seat === 'product' ? '.f' : ''}`, initials(name)), h('b', name), full && seat ? h('span', seatName(seat)) : null);
}
