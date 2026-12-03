// Small pieces the settings sections share.

import { renderFrame, frameSize } from '/core/wire.js';
import { clear, h, icon } from '../ui.js';

/** Re-renders `box` and gives the focus back to the control that had it (matched by data-k). */
export function repaint(box, ...children) {
  const held = box.contains(document.activeElement) ? document.activeElement.closest('[data-k]')?.dataset.k : null;
  const at = held && 'selectionStart' in document.activeElement ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
  clear(box, ...children);
  if (!held) return;
  const next = box.querySelector(`[data-k="${CSS.escape(held)}"]`);
  next?.focus({ preventScroll: true });
  if (at && next && 'selectionStart' in next) { try { next.setSelectionRange(...at); } catch { /* number inputs have no selection */ } }
}

/** Sets an input's value unless the person is typing in it. */
export function reflect(input, value) {
  const text = value === undefined || value === null ? '' : String(value);
  if (document.activeElement !== input && input.value !== text) input.value = text;
}

/** One setting: its name and a line about it on the left, the control on the right. */
export const row = (label, about, ...control) => h('div.sx-row', h('div.sx-lab', h('b', label), about ? h('span', about) : null), h('div.sx-ctl', control));

/** Toggle chips. `items`: [{ id, name, on, locked?, title? }]. */
export const chips = (key, items, toggle) => h('div.chips', items.map((it) => h(`button.chip${it.on ? '.on' : ''}${it.locked ? '.lock' : ''}`, {
  type: 'button', data: { k: `${key}-${it.id}` }, title: it.locked ?? it.title ?? '',
  attrs: { 'aria-pressed': String(Boolean(it.on)), 'aria-disabled': it.locked ? 'true' : null },
  onclick: () => { if (!it.locked) toggle(it.id, !it.on); },
}, it.name)));

export const segmented = (key, label, items, current, pick) => h('div.seg', { attrs: { role: 'radiogroup', 'aria-label': label } },
  items.map((it) => h(`button${it.id === current ? '.on' : ''}`, { type: 'button', data: { k: `${key}-${it.id}` }, title: it.title ?? '', disabled: it.disabled, attrs: { role: 'radio', 'aria-checked': String(it.id === current) }, onclick: () => { if (it.id !== current) pick(it.id); } }, it.name)));

export const toggle = (key, label, on, set) => h(`button.sx-sw${on ? '.on' : ''}`, { type: 'button', data: { k: key }, attrs: { role: 'switch', 'aria-checked': String(on), 'aria-label': label }, onclick: () => set(!on) }, h('i'), h('span', on ? 'On' : 'Off'));

export function select(key, label, options, value, pick, props = {}) {
  const el = h('select.sel', { data: { k: key }, attrs: { 'aria-label': label }, ...props },
    options.map((o) => h('option', { value: o.id, disabled: o.disabled }, o.name)));
  el.value = value ?? '';
  el.addEventListener('change', () => pick(el.value));
  return el;
}

/** A number with minus and plus. */
export function stepper(key, label, value, { min = 1, max = 99, step = 1, disabled } = {}, set) {
  const to = (n) => set(Math.min(max, Math.max(min, Math.round(n * 100) / 100)));
  const input = h('input.in.sx-num', { type: 'number', min, max, step, value: value ?? '', disabled, data: { k: `${key}-n` }, attrs: { 'aria-label': label, inputmode: 'decimal' } });
  input.addEventListener('change', () => { const n = Number(input.value); if (input.value.trim() && Number.isFinite(n)) to(n); else input.value = value ?? ''; });
  return h('div.sx-step',
    h('button', { type: 'button', data: { k: `${key}-less` }, disabled: disabled || (value ?? min) <= min, attrs: { 'aria-label': `Less: ${label}` }, onclick: () => to((value ?? min) - step) }, '−'),
    input,
    h('button', { type: 'button', data: { k: `${key}-more` }, disabled: disabled || (value ?? min) >= max, attrs: { 'aria-label': `More: ${label}` }, onclick: () => to((value ?? 0) + step) }, '+'));
}

/**
 * One state of a device as a small precise outline from the device kit, `height` pixels tall at most
 * and `width` wide at most. An unknown state draws a dashed box.
 */
export function outline(targetId, stateId, size = {}) {
  const key = `${targetId}/${stateId}/${size.height}/${size.width}`;
  let drawn = outlines.get(key);
  if (!drawn) { drawn = draw(targetId, stateId, size); outlines.set(key, drawn); }
  return drawn.cloneNode(true);
}
const outlines = new Map();
const DESKTOP = new Set(['web', 'mac', 'windows']);

function draw(targetId, stateId, { height = 72, width = 96 }) {
  const box = h('span.sx-dev', { attrs: { 'aria-hidden': 'true' }, style: { height: `${height}px` } });
  try {
    const size = frameSize(targetId, stateId, {});
    const px = Math.min(height / size.h, width / size.w);
    // Phones are drawn at their final size, which keeps their lines crisp. A desktop window that small cannot
    // lay out its title text, so it is drawn larger, shrunk as a whole and given an edge of our own.
    const window_ = DESKTOP.has(targetId);
    const drawn = window_ ? Math.max(px, 6) : px;
    const frame = h('span.sx-frame', { style: { fontSize: `${drawn}px`, transform: `scale(${(px / drawn).toFixed(5)})` } });
    frame.innerHTML = renderFrame(targetId, stateId, {}); // the one HTML string wire.js returns, which it escapes itself
    const holder = h(`span.sx-hold${window_ ? '.win' : ''}`, { style: { width: `${(size.w * px).toFixed(1)}px`, height: `${(size.h * px).toFixed(1)}px` } }, frame);
    holder.inert = true;
    box.append(holder);
  } catch {
    box.append(h('span.sx-nodev', '?'));
  }
  return box;
}

/** A settings section. `body` sits in a fieldset, so a reader who cannot change it cannot press anything in it. */
export function sectionBox({ id, title, file, lead }) {
  const body = h('fieldset.st-sec-b');
  const el = h('section.st-sec', { id: `st-${id}`, attrs: { 'aria-label': title } },
    h('div.st-sec-h', h('h2', title, file ? h('em', file) : null), lead ? h('p', lead) : null),
    body);
  return { el, body };
}

/** A quiet line with an icon: something a person should know, not a control. */
export const note = (text, name = 'doc') => h('p.sx-note', icon(name), h('span', text));

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // A page opened over plain http from another machine has no clipboard API.
    const area = h('textarea', { value: text, style: { position: 'fixed', opacity: '0' } });
    document.body.append(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    area.remove();
    return ok;
  }
}
