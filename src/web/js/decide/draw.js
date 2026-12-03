// Drawing for Decide and Scope: an option's wireframe in its real device frame (through /core/wire.js),
// orthogonal wires between cards, and the arrival motion of the play-out.

import { renderFrame, frameSize } from '/core/wire.js';
import { allDecisions } from '/core/record.js';
import { h, motion, reducedMotion } from '../ui.js';

/** The device frame and wireframe styles. index.html does not link them yet, so the step adds them once. */
export function ensureWireStyles() {
  for (const href of ['/kits/devices/devices.css', '/web/css/wire.css']) {
    if (document.querySelector(`link[rel="stylesheet"][href="${href}"]`)) continue;
    document.head.append(h('link', { rel: 'stylesheet', href }));
  }
}

/** Where a decision's wireframes are drawn: its `drawn_in`, else the project's first target and its first state. */
export function drawnIn(decision, settings) {
  const [t, s] = String(decision?.drawn_in ?? '').split('/');
  if (t && s) return { target: t, state: s };
  const first = settings?.targets?.[0];
  if (!first) return { target: 'iphone', state: 'portrait' };
  const id = typeof first === 'string' ? first : first.id;
  const states = typeof first === 'string' ? [] : first.states ?? [];
  return { target: id, state: states[0] ?? 'portrait' };
}

/**
 * The screen a sheet or alert is presented over (`over`), drawn from the decision that lives on that screen:
 * its chosen option, else its proposed one. Null when no decision draws it.
 */
export function underFor(record, screenId) {
  if (!screenId) return null;
  for (const d of allDecisions(record)) {
    if (d.screen !== screenId) continue;
    const pick = record.choices[d.id]?.option ?? d.proposed;
    const o = d.options.find((x) => x.id === pick) ?? d.options[0];
    if (o?.wire && !o.wire.over) return o.wire;
  }
  return null;
}

/**
 * A wireframe inside its device frame, as an element. Sized to `height` px, narrowed to `maxWidth`.
 * The HTML comes from wire.js, which escapes the record's text itself.
 */
export function frameEl(target, state, screen, { height = 360, maxWidth = 420, under = null, cls = '' } = {}) {
  const box = h(`div.dc-frame${cls ? `.${cls}` : ''}`);
  try {
    const size = frameSize(target, state, screen);
    let fs = height / size.h;
    if (size.w * fs > maxWidth) fs = maxWidth / size.w;
    box.style.fontSize = `${fs.toFixed(3)}px`;
    box.style.width = `${(size.w * fs).toFixed(1)}px`;
    box.style.height = `${(size.h * fs).toFixed(1)}px`;
    box.innerHTML = renderFrame(target, state, screen, { under });
  } catch (error) {
    box.classList.add('dc-frame-x');
    box.style.width = `${Math.round(height * 0.5)}px`;
    box.style.height = `${height}px`;
    box.replaceChildren(h('span', `This wireframe cannot be drawn on ${target}, ${state}.`), h('small', error.message));
  }
  return box;
}

/** The frame's width at a given height, for laying out columns before drawing. */
export function frameWidth(target, state, screen, height, maxWidth) {
  try {
    const size = frameSize(target, state, screen);
    return Math.min(maxWidth, size.w * (height / size.h));
  } catch {
    return height * 0.5;
  }
}

/** An orthogonal path with rounded corners through the points. */
export function orth(pts, r = 8) {
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
    const k1 = Math.min(r, Math.hypot(x1 - x0, y1 - y0) / 2), k2 = Math.min(r, Math.hypot(x2 - x1, y2 - y1) / 2);
    const ax = x1 - Math.sign(x1 - x0) * k1, ay = y1 - Math.sign(y1 - y0) * k1;
    const bx = x1 + Math.sign(x2 - x1) * k2, by = y1 + Math.sign(y2 - y1) * k2;
    d += ` L${ax},${ay} Q${x1},${y1} ${bx},${by}`;
  }
  const [xl, yl] = pts.at(-1);
  return `${d} L${xl},${yl}`;
}

/** The arrow heads the wires use. */
export function markers(prefix) {
  const head = (id, fill) => h('marker', { id, viewBox: '0 0 8 8', refX: '7', refY: '4', markerWidth: '9', markerHeight: '9', markerUnits: 'userSpaceOnUse', orient: 'auto' }, h('path', { d: 'M0 0l8 4-8 4z', style: `fill:${fill};stroke:none` }));
  return h('defs', head(`${prefix}-h`, '#000'), head(`${prefix}-g`, '#b4b4b4'));
}

/**
 * Arrives: floats up out of a blur on the glide spring, after `delay` ms. Never holds input:
 * the element is in place and clickable from the start; only its look animates.
 */
export function arrive(el, delay = 0, { y = 18, x = 0, blur = 10, scale = 0.97, name = 'glide' } = {}) {
  if (reducedMotion() || !el?.animate) return null;
  const { easing, duration } = motion[name] ?? motion.glide;
  return el.animate([
    { opacity: 0, transform: `translate(${x}px, ${y}px) scale(${scale})`, filter: `blur(${blur}px)` },
    { opacity: 1, transform: 'none', filter: 'blur(0)' },
  ], { duration, easing, delay, fill: 'backwards' });
}

/** Finishes every running animation inside `root` at once, for someone who acts before it ends. */
export function rush(root) {
  for (const a of root?.getAnimations?.({ subtree: true }) ?? []) {
    try { a.finish(); } catch { /* infinite ones cannot finish */ }
  }
}
