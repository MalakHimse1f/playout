// A visual direction's device sample: the brief's sample screen drawn in a device frame with the direction's tokens.
// Only the Visual step draws these. Layout's wireframes never read a direction, so they stay plain.

import { DV } from '../../../../kits/devices/devices.js';

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** A token's value by name, else the first of its kind. */
export const tokenValue = (list, name) => (list.find((x) => x.name === name) ?? list[0])?.value;

/** A type role by name, else the first. */
export const typeRole = (option, role) => option.tokens.type.find((t) => t.role === role) ?? option.tokens.type[0];

/** The family a type role uses on a target, else its first. */
export const familyFor = (role, target) => (role.font.find((f) => f.target === target) ?? role.font[0])?.family ?? '';

// Points to the frame's em: one em is DV.EM points.
const em = (pt) => `${Number((pt / DV.EM).toFixed(4))}em`;

const rgba = (hex, alpha) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${alpha})`;
};

/** Black or white, whichever reads on `hex`. */
export function onColor(hex) {
  const lin = (i) => {
    const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const l = 0.2126 * lin(0) + 0.7152 * lin(1) + 0.0722 * lin(2);
  return l > 0.4 ? '#111111' : '#ffffff';
}

/** The `fill` for DV.render: the sample screen in every region of the frame, one column on a phone, a sidebar when wide (the frame's own, when it has one). */
export function sampleFill(option, target, state) {
  const framed = DV.viewport(target, state).regions.some((r) => r.role === 'left' || r.role === 'right');
  const { spacing, radius, color, shadow } = option.tokens;
  const c = (name) => tokenValue(color, name);
  const steps = spacing.map((x) => x.value).sort((a, b) => a - b);
  const [s, m] = [steps[0], steps[Math.min(1, steps.length - 1)]];
  const card = tokenValue(radius, 'card');
  const button = tokenValue(radius, 'button');
  const sh = shadow[0];
  const depth = `${em(sh.x)} ${em(sh.y)} ${em(sh.blur)} ${rgba(sh.color, sh.opacity)}`;
  const text = (role, words, more = '') => {
    const t = typeRole(option, role);
    return `<div style="font:${t.weight} ${em(t.size)}/${Number((t.line / t.size).toFixed(3))} '${familyFor(t, target).replace(/[^\w .-]/g, '')}',system-ui,sans-serif;${more}">${esc(words)}</div>`;
  };
  const { title, items, action } = option.sample;
  const rows = items.map((item, i) => `<div style="padding:${em(s)} 0;${i ? `border-top:1px solid ${rgba(c('text'), 0.12)}` : ''}">${text('body', item)}</div>`).join('');
  const main = `<div style="display:flex;flex-direction:column;gap:${em(m)};min-width:0">${text('title', title)}`
    + `<div style="background:${c('surface')};border-radius:${em(card)};box-shadow:${depth};padding:${em(s)} ${em(m)}">${rows}</div>`
    + `<div style="align-self:flex-start;background:${c('accent')};color:${onColor(c('accent'))};border-radius:${em(button)};padding:${em(s)} ${em(m)}">${text('body', action, 'font-weight:600')}</div></div>`;
  const nav = `<div style="display:flex;flex-direction:column;gap:${em(s)}">${items.map((item, i) => text('body', item, i ? 'opacity:.7' : `color:${c('accent')}`)).join('')}</div>`;
  // A sidebar region gets the places, every other region the screen; a wide one without a sidebar draws its own.
  return (region) => {
    if (region.role === 'strip') return '';
    const safe = region.safePt ?? { t: 0, r: 0, b: 0, l: 0 };
    const pad = `padding:${em(safe.t + m)} ${em(safe.r + m)} ${em(safe.b + m)} ${em(safe.l + m)}`;
    const sidebar = region.role === 'left' || region.role === 'right';
    const wide = !sidebar && !framed && region.pt.w >= 900;
    const body = sidebar ? nav : wide
      ? `<div style="display:grid;grid-template-columns:${em(220)} 1fr;gap:${em(m)};height:100%"><div style="padding-right:${em(m)};border-right:1px solid ${rgba(c('text'), 0.12)}">${nav}</div>${main}</div>`
      : main;
    const shade = sidebar ? `background:${c('surface')}` : `background:${c('background')}`;
    return `<div class="vs-sample" style="position:absolute;inset:0;overflow:hidden;box-sizing:border-box;${shade};color:${c('text')};${pad}">${body}</div>`;
  };
}

/** The sample in the frame of one device pose, as HTML. */
export const sampleHTML = (option, target, state) => DV.render(target, state, sampleFill(option, target, state), { poseGuides: false });

/** The frame's size in em, to scale it into a box. */
export const sampleSize = (target, state) => DV.size(target, state);
