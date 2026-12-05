// Wireframe JSON → HTML. The format is the one in guidance/wire.md.
// Pure: runs in a browser and in Node, returns strings, never touches either's APIs.
// Styles: src/web/css/wire.css (and kits/devices/devices.css for frames).
//
// All sizes are in platform points. In CSS one point is var(--wp): 1px by default,
// and the frame's own scale inside a device region.

import { libraryDrawing } from './library.js';
import { DV } from '../../kits/devices/devices.js';
import { arrangedWire } from './layout-studio.js';
import { behaviorMark, behaviorsOf } from './behaviors.js';

// ---------------------------------------------------------------- reading loose input

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const obj = v => (isObj(v) ? v : null);
const arr = v => (Array.isArray(v) ? v : []);
const str = v => (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? String(v) : '');
const ENT = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = v => str(v).replace(/[&<>"']/g, c => ENT[c]);
const unit = v => { const n = Number(v); return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0; };
const r1 = n => Math.round(n * 10) / 10;
const pt = n => `calc(${r1(n)}*var(--wp))`;

const SHARES = { '1/4': 1 / 4, '1/3': 1 / 3, '2/5': 2 / 5, '1/2': 1 / 2, '3/5': 3 / 5, '2/3': 2 / 3, '3/4': 3 / 4, full: 1 };
const share = w => (Object.hasOwn(SHARES, str(w)) ? SHARES[str(w)] : null);

const MAX_DEPTH = 10;
const NOTES_EM = 15;

// ---------------------------------------------------------------- icons

const dot = (x, y, r = 1.5) => `<circle cx="${x}" cy="${y}" r="${r}" fill="currentColor" stroke="none"/>`;
const path = d => `<path d="${d}"/>`;
const circ = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}"/>`;

const ICONS = {
  plus: path('M12 5v14M5 12h14'),
  gear: circ(12, 12, 2.8) + circ(12, 12, 6.8) + path('M12 2.6v2.6M12 18.8v2.6M2.6 12h2.6M18.8 12h2.6M5.4 5.4l1.8 1.8M16.8 16.8l1.8 1.8M18.6 5.4l-1.8 1.8M7.2 16.8l-1.8 1.8'),
  chart: path('M5.5 20v-8M12 20V4M18.5 20v-5.5'),
  list: path('M9.5 6.5H20M9.5 12H20M9.5 17.5H20') + dot(4.8, 6.5) + dot(4.8, 12) + dot(4.8, 17.5),
  check: path('M5 12.6l4.6 4.6L19 7.4'),
  calendar: '<rect x="3.8" y="5" width="16.4" height="15.2" rx="3.4"/>' + path('M3.8 10h16.4M8.4 3v3.6M15.6 3v3.6'),
  flame: path('M12.4 3c.2 3.6 6 5.9 6 11.4a6.4 6.4 0 0 1-12.8 0c0-2.2.9-4 2.4-5.4.2 1.8 1 2.9 2.2 3.4C9.600 8.600 10.600 5.400 12.400 3z'),
  bell: path('M6.4 16.4v-5.6a5.6 5.6 0 0 1 11.2 0v5.6l1.6 2H4.8zM10.2 21h3.6'),
  person: circ(12, 8, 3.9) + path('M4.8 20.4c1.1-3.9 3.8-5.9 7.2-5.9s6.1 2 7.2 5.9'),
  more: dot(5.2, 12, 1.7) + dot(12, 12, 1.7) + dot(18.8, 12, 1.7),
  back: path('M14.6 5l-7 7 7 7'),
  close: path('M6.4 6.4l11.2 11.2M17.6 6.4L6.4 17.6'),
  search: circ(10.6, 10.6, 6.2) + path('M15.2 15.2l5 5'),
  edit: path('M4.4 19.6l1-4.4L15.8 4.8a2.1 2.1 0 0 1 3 0l.4.4a2.1 2.1 0 0 1 0 3L8.8 18.6zM13.8 6.8l3.4 3.4'),
  trash: path('M4.4 6.8h15.2M9.4 6.8V4.4h5.2v2.4M6.4 6.8l.9 13h9.4l.9-13M10.2 10.6v5.6M13.8 10.6v5.6'),
  star: path('M12 3.6l2.55 5.3 5.85.75-4.3 4.05 1.1 5.8L12 16.65 6.8 19.5l1.1-5.8-4.3-4.05 5.85-.75z'),
  ban: circ(12, 12, 8.4) + path('M6.1 6.1l11.8 11.8'),
  clock: circ(12, 12, 8.4) + path('M12 7.2V12l3.3 2'),
  info: circ(12, 12, 8.4) + path('M12 11v5.6') + dot(12, 7.8, 1.25),
};
export const ICON_NAMES = Object.keys(ICONS);

const svg = (inner, cls, extra = '') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra}>${inner}</svg>`;

/** One icon by name. Any other name draws a plain square. */
export function icon(name) {
  const n = str(name);
  if (Object.hasOwn(ICONS, n)) return svg(ICONS[n], `wf-ic wf-ic-${n}`);
  return svg('<rect x="4.5" y="4.5" width="15" height="15" rx="1.5"/>', 'wf-ic wf-ic-unknown', ` data-icon="${esc(n)}"`);
}

const G_CHECK = () => svg(ICONS.check, 'wf-ic wf-ic-bold');
const G_CHEV = svg(path('M9 5l7 7-7 7'), 'wf-chev');
const G_UPDOWN = svg(path('M7.5 9.5L12 5l4.5 4.5M7.5 14.5L12 19l4.5-4.5'), 'wf-updown');
const G_X = svg(path('M7.5 7.5l9 9M16.5 7.5l-9 9'), 'wf-ic wf-ic-bold');
const G_DASH = svg(path('M6.5 12h11'), 'wf-ic wf-ic-bold');
const G_BANG = '<i class="wf-bang"></i>';
const G_TRAY = svg(path('M3.5 13.5L6.4 5.6h11.2l2.9 7.9v5.4a1.1 1.1 0 0 1-1.1 1.1H4.6a1.1 1.1 0 0 1-1.1-1.1zM3.5 13.5h4.7l1.4 2.6h4.8l1.4-2.6h4.7'), 'wf-tray', ' style="stroke-width:1.3"');

// ---------------------------------------------------------------- render context, parts

function context(screen, opts) {
  const o = isObj(opts) ? opts : {};
  const pins = new Map();
  if (o.notes) notesOf(screen).forEach((n, i) => {
    if (!n.part) return;
    if (!pins.has(n.part)) pins.set(n.part, []);
    pins.get(n.part).push(i + 1);
  });
  const kit = new Map();
  const catalog = Array.isArray(o.catalog) ? o.catalog : arr(obj(o.catalog)?.catalog);
  catalog.forEach(e => { if (isObj(e)) kit.set(str(e.node), e); });
  // from: the control a dialog on the surface being drawn comes from. anchor: the kind of part found for it.
  const behaviors = new Map(behaviorsOf(screen).map(b => [b.part, b]));
  return { pins, pinned: new Set(), kit, componentKit: o.componentKit, components: o.components, taps: new Set(arr(screen?.studioTaps)), from: '', anchor: '', behaviors, behaved: new Set() };
}

// The scroll or motion behavior of a part (PL-195), drawn on its first occurrence: { attr, style, mark } or null.
function behave(ctx, key, opts) {
  const b = ctx.behaviors?.get(key);
  if (!b || ctx.behaved.has(key)) return null;
  ctx.behaved.add(key);
  return behaviorMark(b, opts);
}

function notesOf(screen) {
  return arr(obj(screen)?.notes).map(n => (isObj(n) ? { part: str(n.part), text: str(n.text) } : { part: '', text: str(n) })).filter(n => n.text);
}

// The attributes and the note pin of a part. A pin lands on the first drawn occurrence.
function part(ctx, id, type) {
  const key = str(id);
  if (!key) return { attr: '', pin: '', style: '' };
  let attr = ` data-part="${esc(key)}"`;
  if (ctx.taps.has(key)) attr += ' data-wf-tap';
  const e = ctx.kit.get(type);
  if (e) attr += ` data-kit="${esc(e.kind)}"`;
  // The dialog is placed from the first drawn occurrence.
  if (key === ctx.from && !ctx.anchor) {
    ctx.anchor = type;
    attr += ' data-anchor';
  }
  let pin = '';
  if (ctx.pins.has(key) && !ctx.pinned.has(key)) {
    ctx.pinned.add(key);
    pin = `<i class="wf-pin">${ctx.pins.get(key).join(' ')}</i>`;
  }
  const b = behave(ctx, key);
  if (b) { attr += b.attr; pin += b.mark; }
  return { attr, pin, style: b?.style ?? '' };
}

function box(ctx, node, cls, inner, style = '', attrs = '') {
  const p = part(ctx, node.id, node.t);
  if (p.attr) attrs += ` data-wf-node="${esc(node.t)}"`;
  if (p.style) style = [style, p.style].filter(Boolean).join(';');
  if (node.studioText === 'smaller' || node.studioText === 'truncate') attrs += ` data-wf-text="${node.studioText}"`;
  if (node.kitPaint) {
    const { css, classes, state } = node.kitPaint;
    style = [style, css].filter(Boolean).join(';');
    cls += ` ${classes}`;
    if (state) attrs += ` data-kit-state="${state}"`;
  }
  return `<div class="${cls}"${p.attr}${attrs}${style ? ` style="${style}"` : ''}>${inner}${p.pin}</div>`;
}

const unknown = (ctx, node, label, style = '') => box(ctx, node, 'wf-unknown', `<span>${esc(label) || '?'}</span>`, style);

// ---------------------------------------------------------------- nodes

const ROWLIKE = new Set(['row', 'field', 'toggle', 'stepper', 'picker']);
const isRow = n => isObj(n) && ROWLIKE.has(n.t);
const present = list => arr(list).filter(n => n !== null && n !== undefined);

// A node that is not a row, standing as one row of a group.
const cell = (ctx, node, depth) => (isRow(node) ? draw(ctx, node, { depth, grouped: true }) : `<div class="wf-cell">${draw(ctx, node, { depth, grouped: true })}</div>`);

// A run of rows outside a list still sits in one inset group, as a SwiftUI Form draws it.
function flow(ctx, nodes, depth) {
  let out = '';
  let run = [];
  let adjusted = [];
  const close = () => {
    if (run.length) out += `<div class="wf-group">${run.join('')}</div>`;
    run = [];
  };
  const closeAdjusted = () => {
    if (adjusted.length) out += studioRow(ctx, adjusted, depth);
    adjusted = [];
  };
  for (const n of arr(nodes)) {
    if (n === null || n === undefined) continue;
    if (share(n.studioWidth) !== null) { close(); adjusted.push(n); continue; }
    closeAdjusted();
    if (isObj(n) && ROWLIKE.has(n.t)) run.push(draw(ctx, n, { depth, grouped: true }));
    else { close(); out += draw(ctx, n, { depth }); }
  }
  close();
  closeAdjusted();
  return out;
}

function studioRow(ctx, nodes, depth) {
  return `<div class="wf-studio-row">${nodes.map((node) => {
    const width = share(node.studioWidth);
    const style = width === null ? '' : `width:calc(${(width * 100).toFixed(5)}% - ${pt(10 * (1 - width))})`;
    return `<div class="wf-studio-cell"${style ? ` style="${style}"` : ''}>${draw(ctx, node, { depth })}</div>`;
  }).join('')}</div>`;
}

// env: { depth, grouped (already inside a group, list or card), style (flex share inside an h) }
function draw(ctx, node, env) {
  if (!isObj(node)) return unknown(ctx, {}, str(node), env.style);
  if (node.studioText === 'shorter') {
    const short = (value) => typeof value === 'string' && value.length > 12
      ? `${value.slice(0, 11).replace(/\s+\S*$/, '').trimEnd()}…` : value;
    node = { ...node };
    for (const name of ['label', 'title', 'sub', 'value', 'text', 'action', 'footer', 'name']) if (typeof node[name] === 'string') node[name] = short(node[name]);
    if (node.t === 'text') node.v = short(node.v);
    if (['seg', 'chips'].includes(node.t)) node.items = arr(node.items).map(short);
  }
  const preferred = node.id && Object.hasOwn(ctx.components ?? {}, node.id) ? ctx.components[node.id] : null;
  const kit = preferred ? preferred.paint : ctx.componentKit;
  const kitPart = preferred ? preferred.paint?.entry : kit?.catalog?.find((entry) => entry.node === node.t);
  if (kitPart?.drawing && !node.kitPaint) {
    const state = node.disabled ? 'disabled' : node.focused ? 'focus' : '';
    let drawn = node;
    if (kitPart.node === 'custom' && kitPart.drawing.children) drawn = kitNode(kitPart.drawing, node.label || node.name, state);
    if (kitPart.node === 'button' && !node.kind && Object.hasOwn(kitButton, kitPart.drawing.variant)) drawn = { ...node, kind: kitButton[kitPart.drawing.variant] };
    node = { ...drawn, id: node.id, kitPaint: kitPaint(kit, kitPart, state) };
  }
  const type = str(node.t);
  if (env.depth > MAX_DEPTH) return unknown(ctx, node, 'nested too deep', env.style);
  const fn = Object.hasOwn(NODES, type) ? NODES[type] : null;
  if (!fn) return unknown(ctx, node, type || 'node without a type', env.style);
  if (ROWLIKE.has(type) && !env.grouped) {
    return `<div class="wf-group"${env.style ? ` style="${env.style}"` : ''}>${fn(ctx, node, { ...env, grouped: true, style: '' })}</div>`;
  }
  return fn(ctx, node, env);
}

const kids = (ctx, node, env, extra) => present(node.c).map(n => draw(ctx, n, { depth: env.depth + 1, ...extra })).join('');

function leadMark(lead) {
  const v = str(lead);
  if (!v || v === 'none') return '';
  if (v === 'check') return '<i class="wf-lead wf-check"></i>';
  if (v === 'checked') return `<i class="wf-lead wf-check wf-on">${G_CHECK()}</i>`;
  if (v === 'ring') return '<i class="wf-lead wf-lring"><svg viewBox="0 0 24 24" aria-hidden="true"><circle class="wf-track" cx="12" cy="12" r="9.5"/><circle class="wf-arc" cx="12" cy="12" r="9.5" stroke-dasharray="39.8 59.7" transform="rotate(-90 12 12)"/></svg></i>';
  if (v === 'dot') return '<i class="wf-lead wf-dot"></i>';
  if (v.startsWith('icon:')) return `<i class="wf-lead wf-leadicon">${icon(v.slice(5))}</i>`;
  return `<i class="wf-lead wf-leadicon" title="${esc(v)}">${icon(v)}</i>`;
}

const toggleCtl = on => `<i class="wf-switch${on ? ' wf-on' : ''}"><i></i></i>`;
const stepperCtl = () => '<i class="wf-stepctl"><i class="wf-minus"></i><i class="wf-plus"></i></i>';

function trailMark(trail) {
  const v = str(trail);
  if (!v || v === 'none') return '';
  if (v === 'chevron') return G_CHEV;
  if (v === 'toggle-on' || v === 'toggle-off') return toggleCtl(v === 'toggle-on');
  if (v === 'check') return `<i class="wf-tcheck">${G_CHECK()}</i>`;
  if (v === 'stepper') return stepperCtl();
  if (v.startsWith('badge:')) return `<span class="wf-badge">${esc(v.slice(6))}</span>`;
  if (v.startsWith('button:')) return `<span class="wf-tbtn">${esc(v.slice(7))}</span>`;
  return `<span class="wf-tunknown">${esc(v)}</span>`;
}

function rowBox(ctx, node, { cls = '', lead = '', title, sub = '', value = '', trail = '', caption = '', attrs = '' }, style) {
  const classes = `wf-row${cls ? ` ${cls}` : ''}${sub ? ' wf-has-sub' : ''}${lead ? ' wf-has-lead' : ''}`;
  const main = `<span class="wf-main"><span class="wf-t">${esc(title)}</span>${sub ? `<span class="wf-s">${esc(sub)}</span>` : ''}${caption}</span>`;
  return box(ctx, node, classes, `${lead}${main}${value}${trail}`, style, attrs);
}

// The lead or trail control of a row, when it is tapped apart from the row, is a part of its own.
function control(ctx, id, html) {
  const p = part(ctx, id, 'action');
  return `<span class="wf-act"${p.attr}>${html}${p.pin}</span>`;
}

// The rows drawn inside `render` are one list: `ctx.swipes` holds the swipe captions already shown in it.
function oneList(ctx, render) {
  const outer = ctx.swipes;
  ctx.swipes = new Set();
  try { return render(); } finally { ctx.swipes = outer; }
}

function row(ctx, n, env) {
  let lead = leadMark(n.lead);
  let trail = trailMark(n.trail);
  if (str(n.act)) {
    const onTrail = trail && (!lead || /^(button:|toggle-|stepper)/.test(str(n.trail)));
    if (onTrail) trail = control(ctx, n.act, trail);
    else if (lead) lead = control(ctx, n.act, lead);
  }
  const swipe = arr(n.swipe).map(str).filter(Boolean).join(', ');
  // Swipe actions are out of sight until the swipe: a small caption under the row lists them. In a list it stands
  // under the first row that has those actions, not under every row.
  const repeated = swipe && ctx.swipes?.has(swipe);
  if (swipe) ctx.swipes?.add(swipe);
  const caption = swipe && !repeated ? `<span class="wf-swipe">${icon('back')}<span>Swipe: ${esc(swipe)}</span></span>` : '';
  const attrs = swipe ? ` data-swipe="${esc(swipe)}"` : '';
  return rowBox(ctx, n, { cls: n.selected === true ? 'wf-selected' : '', lead, title: n.title, sub: str(n.sub), value: valueSpan(n.value), trail, caption, attrs }, env.style);
}

// In a SwiftUI form the label is the placeholder; the typed text replaces it.
function field(ctx, n, env) {
  const value = str(n.value);
  const hint = str(n.hint);
  const error = str(n.error);
  const entry = `<span class="wf-entry${value ? '' : ' wf-ph'}">${esc(value || n.label)}</span>`;
  const under = error ? `<span class="wf-err">${G_BANG}<span>${esc(error)}</span></span>` : hint ? `<span class="wf-s">${esc(hint)}</span>` : '';
  return box(ctx, n, `wf-row wf-field${under ? ' wf-has-sub' : ''}${error ? ' wf-invalid' : ''}`, `<span class="wf-main" aria-label="${esc(n.label)}">${entry}${under}</span>`, env.style);
}

const valueSpan = (v, cls = '') => (str(v) ? `<span class="wf-val${cls}">${esc(v)}</span>` : '');

// A disabled control keeps its shape and is drawn dimmer (nav items and buttons).
const offClass = c => (c.disabled === true ? ' wf-off' : '');
const offAttr = c => (c.disabled === true ? ' aria-disabled="true"' : '');

function buttonBox(ctx, node, label, kind, iconName, style) {
  const k = ['primary', 'secondary', 'plain', 'destructive'].includes(kind) ? kind : 'secondary';
  return box(ctx, node, `wf-btn wf-btn-${k}${offClass(node)}`, `${iconName ? icon(iconName) : ''}<span>${esc(label)}</span>`, style, offAttr(node));
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

// A title such as "December 2026" puts the days under their true weekdays (weeks start on Monday).
function monthShape(title) {
  const m = /([A-Za-z]{3,})\.?\s+(\d{4})/.exec(str(title));
  const i = m ? MONTHS.findIndex(n => n.startsWith(m[1].toLowerCase())) : -1;
  if (i < 0) return { offset: 0, days: 31, dated: false };
  const y = Number(m[2]);
  return { offset: (new Date(Date.UTC(y, i, 1)).getUTCDay() + 6) % 7, days: new Date(Date.UTC(y, i + 1, 0)).getUTCDate(), dated: true };
}

// Placeholder chart data: fixed for a given label, so a screen always draws the same.
function series(seed, n) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return Array.from({ length: n }, () => {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    return (h >>> 8) / 16777216;
  });
}

function chartBody(kind, seed) {
  if (kind === 'line') {
    const v = series(seed, 9).map((x, i) => 0.18 + 0.4 * x + 0.36 * (i / 8));
    const xy = v.map((y, i) => [r1(6 + i * 36), r1(96 - y * 88)]);
    const grid = [8, 52, 96].map(y => `<line class="wf-grid-l" x1="0" y1="${y}" x2="300" y2="${y}"/>`).join('');
    const [ex, ey] = xy[xy.length - 1];
    return `<svg class="wf-line" viewBox="0 0 300 104" aria-hidden="true">${grid}<polyline points="${xy.map(p => p.join(',')).join(' ')}"/><circle cx="${ex}" cy="${ey}" r="4"/></svg>`;
  }
  if (kind === 'heat') {
    const cells = series(seed, 7 * 18).map(x => `<i class="wf-h${x < 0.22 ? 0 : x < 0.46 ? 1 : x < 0.76 ? 2 : 3}"></i>`).join('');
    return `<div class="wf-heat">${cells}</div>`;
  }
  const v = series(seed, 7);
  return `<div class="wf-bars">${v.map((x, i) => `<i${i === v.length - 1 ? ' class="wf-on"' : ''} style="height:${Math.round(24 + x * 76)}%"></i>`).join('')}</div>`;
}

const NODES = {
  // Each node of a section is a row of its group; a list inside it is a group of its own.
  section(ctx, n, env) {
    const head = str(n.title) ? `<div class="wf-shead">${esc(n.title)}</div>` : '';
    const foot = str(n.footer) ? `<div class="wf-sfoot">${esc(n.footer)}</div>` : '';
    let groups = '';
    let run = [];
    const close = () => {
      if (run.length) groups += `<div class="wf-group">${run.join('')}</div>`;
      run = [];
    };
    oneList(ctx, () => {
      for (const c of present(n.c)) {
        if (isObj(c) && (c.t === 'list' || c.t === 'section')) { close(); groups += draw(ctx, c, { depth: env.depth + 1 }); }
        else run.push(cell(ctx, c, env.depth + 1));
      }
    });
    close();
    if (present(n.c).some((child) => child.studioWidth)) groups = oneList(ctx, () => flow(ctx, n.c, env.depth + 1));
    return box(ctx, n, 'wf-section', `${head}${groups}${foot}`, env.style);
  },
  list(ctx, n, env) {
    const children = present(n.c);
    const content = oneList(ctx, () => children.some((child) => child.studioWidth)
      ? flow(ctx, children, env.depth + 1) : children.map((child) => cell(ctx, child, env.depth + 1)).join(''));
    return box(ctx, n, 'wf-group wf-list', content, env.style);
  },
  card(ctx, n, env) {
    return box(ctx, n, 'wf-card', present(n.c).some((child) => child.studioWidth) ? flow(ctx, n.c, env.depth + 1) : kids(ctx, n, env, { grouped: true }), env.style);
  },
  h(ctx, n, env) {
    const children = present(n.c);
    const gaps = 10 * Math.max(0, children.length - 1);
    const inner = children.map(c => {
      const s = share(obj(c)?.w);
      const style = s === null ? '' : `flex:0 1 calc((100% - ${pt(gaps)})*${+s.toFixed(4)})`;
      return draw(ctx, c, { depth: env.depth + 1, style });
    }).join('');
    const align = ['top', 'center', 'bottom'].includes(n.align) ? n.align : 'center';
    return box(ctx, n, `wf-h wf-a-${align}`, children.some((child) => child.studioWidth) ? studioRow(ctx, children, env.depth + 1) : inner, env.style);
  },
  v(ctx, n, env) { return box(ctx, n, 'wf-v', flow(ctx, n.c, env.depth + 1), env.style); },
  grid(ctx, n, env) {
    const children = present(n.c);
    if (children.some((child) => child.studioWidth)) return box(ctx, n, 'wf-v', studioRow(ctx, children, env.depth + 1), env.style);
    const cols = Math.min(7, Math.max(1, Math.round(Number(n.cols)) || 2));
    const own = `grid-template-columns:repeat(${cols},minmax(0,1fr))`;
    return box(ctx, n, 'wf-gridbox', kids(ctx, n, env), env.style ? `${own};${env.style}` : own);
  },

  text(ctx, n, env) {
    const s = ['large-title', 'title', 'headline', 'body', 'caption'].includes(n.s) ? n.s : 'body';
    return box(ctx, n, `wf-text wf-${s}${n.dim ? ' wf-dimtext' : ''}`, `<span>${esc(n.v)}</span>`, env.style);
  },
  row,
  button(ctx, n, env) { return buttonBox(ctx, n, n.label, n.kind, str(n.icon), env.style); },
  seg(ctx, n, env) {
    const items = arr(n.items);
    if (!items.length) return unknown(ctx, n, 'seg without items', env.style);
    return box(ctx, n, 'wf-seg', items.map((t, i) => `<span class="wf-segi${i === Number(n.active) ? ' wf-on' : ''}">${esc(t)}</span>`).join(''), env.style);
  },
  field,
  toggle(ctx, n, env) { return rowBox(ctx, n, { cls: 'wf-toggle', title: n.label, trail: toggleCtl(n.on === true) }, env.style); },
  stepper(ctx, n, env) { return rowBox(ctx, n, { cls: 'wf-stepper', title: n.label, value: valueSpan(n.value), trail: stepperCtl() }, env.style); },
  picker(ctx, n, env) { return rowBox(ctx, n, { cls: 'wf-picker', title: n.label, value: valueSpan(n.value), trail: G_UPDOWN }, env.style); },
  chips(ctx, n, env) {
    const on = new Set(arr(n.on).map(Number));
    return box(ctx, n, 'wf-chips', arr(n.items).map((t, i) => `<span class="wf-chip${on.has(i) ? ' wf-on' : ''}"><span>${esc(t)}</span></span>`).join(''), env.style);
  },
  week(ctx, n, env) {
    const days = arr(n.days);
    const marks = arr(n.marks);
    const count = Math.min(14, Math.max(days.length, marks.length));
    if (!count) return unknown(ctx, n, 'week without days', env.style);
    const glyph = { done: G_CHECK(), missed: G_X, skipped: G_DASH, today: '', none: '', off: '' };
    const cells = Array.from({ length: count }, (_, i) => {
      const m = Object.hasOwn(glyph, str(marks[i])) ? str(marks[i]) : 'none';
      return `<span class="wf-day wf-d-${m}"><b>${esc(days[i])}</b><i class="wf-mark wf-m-${m}">${glyph[m]}</i></span>`;
    }).join('');
    return box(ctx, n, 'wf-week wf-panel', cells, env.style);
  },
  month(ctx, n, env) {
    const shape = monthShape(n.title);
    const marked = new Map(arr(n.marks).map(m => { const s = str(m); return s.startsWith('!') ? [Number(s.slice(1)), 'missed'] : [Number(s), 'done']; }));
    const head = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(d => `<b>${shape.dated ? d : ''}</b>`).join('');
    const days = Array.from({ length: shape.days }, (_, i) => {
      const m = marked.get(i + 1);
      return `<span class="wf-md${m ? ` wf-md-${m}` : ''}"${i === 0 && shape.offset ? ` style="grid-column-start:${shape.offset + 1}"` : ''}><i>${i + 1}</i></span>`;
    }).join('');
    const title = str(n.title) ? `<div class="wf-ptitle">${esc(n.title)}</div>` : '';
    return box(ctx, n, 'wf-month wf-panel', `${title}${shape.dated ? `<div class="wf-mhead">${head}</div>` : ''}<div class="wf-mgrid">${days}</div>`, env.style);
  },
  progress(ctx, n, env) {
    const v = unit(n.v);
    const label = str(n.label) ? `<div class="wf-plabel"><span>${esc(n.label)}</span><em>${Math.round(v * 100)}%</em></div>` : '';
    return box(ctx, n, 'wf-progress', `${label}<div class="wf-track"><i style="width:${r1(v * 100)}%"></i></div>`, env.style);
  },
  ring(ctx, n, env) {
    const v = unit(n.v);
    const c = 2 * Math.PI * 44;
    const draws = v > 0 ? `<circle class="wf-arc" cx="50" cy="50" r="44" stroke-dasharray="${r1(v * c)} ${r1(c)}" transform="rotate(-90 50 50)"/>` : '';
    const inner = `<div class="wf-ringbox"><svg viewBox="0 0 100 100" aria-hidden="true"><circle class="wf-track" cx="50" cy="50" r="44"/>${draws}</svg><b>${Math.round(v * 100)}%</b></div>${str(n.label) ? `<span class="wf-rlabel">${esc(n.label)}</span>` : ''}`;
    return box(ctx, n, 'wf-ring', inner, env.style);
  },
  chart(ctx, n, env) {
    const kind = ['bar', 'line', 'heat'].includes(n.kind) ? n.kind : 'bar';
    const label = str(n.label) ? `<div class="wf-ptitle">${esc(n.label)}</div>` : '';
    return box(ctx, n, `wf-chart wf-chart-${kind} wf-panel`, `${label}${chartBody(kind, `${str(n.id)}${str(n.label)}${kind}`)}`, env.style);
  },
  stat(ctx, n, env) {
    return box(ctx, n, 'wf-stat wf-panel', `<span class="wf-slabel">${esc(n.label)}</span><b>${esc(n.value)}</b>${str(n.sub) ? `<span class="wf-ssub">${esc(n.sub)}</span>` : ''}`, env.style);
  },
  banner(ctx, n, env) {
    return box(ctx, n, 'wf-banner', `${icon('info')}<span class="wf-btext">${esc(n.text)}</span>${str(n.action) ? `<span class="wf-baction">${esc(n.action)}</span>` : ''}`, env.style);
  },
  empty(ctx, n, env) {
    return box(ctx, n, 'wf-empty', `${G_TRAY}<b>${esc(n.title)}</b>${str(n.text) ? `<p>${esc(n.text)}</p>` : ''}${str(n.action) ? `<div class="wf-btn wf-btn-primary"><span>${esc(n.action)}</span></div>` : ''}`, env.style);
  },
  image(ctx, n, env) {
    const m = /^\s*(\d+(?:\.\d+)?)\s*[:/x]\s*(\d+(?:\.\d+)?)\s*$/.exec(str(n.ratio));
    const ratio = m && Number(m[1]) > 0 && Number(m[2]) > 0 ? `${m[1]}/${m[2]}` : '16/9';
    const own = `aspect-ratio:${ratio}`;
    return box(ctx, n, 'wf-image', str(n.label) ? `<span>${esc(n.label)}</span>` : '', env.style ? `${own};${env.style}` : own);
  },
  divider(ctx, n, env) { return box(ctx, n, 'wf-divider', '', env.style); },
  spacer(ctx, n, env) { return box(ctx, n, 'wf-spacer', '', env.style); },
  custom(ctx, n, env) {
    const lines = Math.min(10, Math.max(0, Math.round(Number(n.lines)) || 0));
    const bars = Array.from({ length: lines }, (_, i) => `<i style="width:${[92, 76, 84, 58, 88, 68][i % 6]}%"></i>`).join('');
    return box(ctx, n, 'wf-custom', `<span class="wf-cname">${esc(n.name) || 'custom'}</span>${str(n.label) ? `<span class="wf-clabel">${esc(n.label)}</span>` : ''}${bars}`, env.style);
  },
};

/** Every node type this renderer draws. */
export const NODE_TYPES = Object.keys(NODES);

const kitPrimitive = { nav: 'row', 'nav-item': 'button', tabs: 'seg', tab: 'button', panes: 'h', sheet: 'card', alert: 'card', action: 'button' };
const kitButton = { primary: 'primary', secondary: 'secondary', plain: 'plain', outline: 'destructive' };
const kitChoices = ['Save', 'Later'];

function kitNode(drawing, label, state, depth = 0) {
  const t = Object.hasOwn(kitPrimitive, drawing.node) ? kitPrimitive[drawing.node] : drawing.node === 'custom' && drawing.children ? 'v' : drawing.node;
  const sample = { t, label, title: label, text: t === 'empty' ? '' : label, name: label, disabled: state === 'disabled' };
  if (t === 'button') sample.kind = Object.hasOwn(kitButton, drawing.variant) ? kitButton[drawing.variant] : 'secondary';
  if (t === 'toggle') sample.on = state === 'focus';
  if (t === 'week') sample.days = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  if (['seg', 'chips'].includes(t)) sample.items = [label, kitChoices[1]];
  if (['progress', 'ring'].includes(t)) sample.v = 0.5;
  if (t === 'stat') sample.value = 'Today';
  if (['h', 'v', 'grid', 'card', 'list', 'section'].includes(t)) {
    sample.c = depth < 2 && Array.isArray(drawing.children) && drawing.children.length
      ? drawing.children.slice(0, 4).filter(isObj).map((child) => kitNode(child, child.label || label, state, depth + 1))
      : [{ t: 'text', text: label }];
  }
  return sample;
}

const kitValue = (kit, ref) => {
  const n = kit?.facts?.[ref]?.v;
  return Number.isFinite(n) && n > 0 ? n : null;
};

function kitPaint(kit, entry, state = '') {
  const { drawing, size } = entry;
  const w = kitValue(kit, size?.w), h = kitValue(kit, size?.h), text = kitValue(kit, size?.text ?? kit.minimum?.text);
  const corner = ['square', 'rounded', 'capsule'].includes(drawing.corner) ? drawing.corner : 'house';
  const growth = ['fixed', 'horizontal', 'vertical', 'both'].includes(size?.grow) ? size.grow : 'fixed';
  const css = [['w', w], ['h', h], ['text', text]].filter(([, v]) => v).map(([k, v]) => `--wk-${k}:${pt(v)}`).join(';');
  return { css, classes: `wf-kit-part wf-kit-${corner} wf-kit-${growth}${drawing.wrap ? ' wf-kit-wrap' : ''}`, state: ['rest', 'focus', 'disabled'].includes(state) ? state : '' };
}

/** A stand-alone instance of the same primitive and geometry used in a team wireframe. */
export function renderKitSpecimen(kit, entry, { label, state = 'rest' } = {}) {
  if (!isObj(entry?.drawing) || typeof entry.drawing.node !== 'string') return '';
  const node = kitNode(entry.drawing, label || entry.drawing.label || entry.name, state);
  if (!Object.hasOwn(NODES, node.t)) return '';
  return `<div class="wf wf-kit-fixture">${draw(context({}, {}), { ...node, kitPaint: kitPaint(kit, entry, state) }, { depth: 1, grouped: true })}</div>`;
}

/** Endpoints for the review player and its browser measurement. */
export function kitMotion(kit, entry) {
  if (entry?.motion?.type !== 'linear-width') return null;
  const { from, to, duration } = entry.motion;
  const values = { from: kitValue(kit, from), to: kitValue(kit, to), duration: kitValue(kit, duration) };
  return Object.values(values).every(Boolean) ? values : null;
}

// ---------------------------------------------------------------- bars

const itemsOf = list => arr(list).filter(isObj);

function navItem(ctx, item, { prominent = false, round = false } = {}) {
  const p = part(ctx, item.id, 'nav-item');
  const iconName = str(item.icon);
  const label = str(item.label);
  const cls = `${prominent ? ' wf-on' : ''}${offClass(item)}`;
  if (iconName || round) return `<span class="wf-nb wf-nb-icon${cls}"${p.attr}${offAttr(item)}${label ? ` aria-label="${esc(label)}"` : ''}>${icon(iconName)}${p.pin}</span>`;
  return `<span class="wf-nb wf-nb-text${cls}"${p.attr}${offAttr(item)}><span>${esc(label) || '&nbsp;'}</span>${p.pin}</span>`;
}

const backItem = (label, bare) => `<span class="wf-nb ${bare || !str(label) ? 'wf-nb-icon' : 'wf-nb-back'}" aria-label="Back">${icon('back')}${bare || !str(label) ? '' : `<span>${esc(label)}</span>`}</span>`;

// In a vertical bar, icon items and Back move to the side; items that are only text stay across the top.
function splitNav(nav) {
  const n = obj(nav);
  if (!n) return { keep: null, side: [] };
  const lead = itemsOf(n.lead);
  const trail = itemsOf(n.trail);
  const side = [];
  if (str(n.back)) side.push({ back: str(n.back) });
  side.push(...lead.filter(i => str(i.icon)), ...trail.filter(i => str(i.icon)));
  return { keep: { ...n, back: undefined, lead: lead.filter(i => !str(i.icon)), trail: trail.filter(i => !str(i.icon)) }, side };
}

function navBar(ctx, nav, { compactH = false, vertical = false, keepRow = false } = {}) {
  const n = obj(nav);
  if (!n) return '';
  const large = !!n.large && !compactH;
  const lead = (str(n.back) ? backItem(n.back, false) : '') + itemsOf(n.lead).map(i => navItem(ctx, i)).join('');
  const trail = itemsOf(n.trail).map(i => navItem(ctx, i, { prominent: false })).join('');
  const bare = large && vertical && !keepRow && !lead && !trail;
  const bar = bare ? '' : `<div class="wf-navbar"><div class="wf-navlead">${lead}</div>${large ? '' : `<div class="wf-navtitle">${esc(n.title)}</div>`}<div class="wf-navtrail">${trail}</div></div>`;
  return `<div class="wf-nav ${large ? 'wf-nav-large' : 'wf-nav-inline'}${bare ? ' wf-nav-bare' : ''}">${bar}${large ? `<div class="wf-largetitle">${esc(n.title)}</div>` : ''}</div>`;
}

const tabsOf = tabs => { const t = obj(tabs); return t && itemsOf(t.items).length ? { items: itemsOf(t.items), active: Number(t.active) || 0 } : null; };

function tabItem(ctx, t, on, { cls = 'wf-tab', withIcon = true, withLabel = true } = {}) {
  const p = part(ctx, t.id, 'tab');
  return `<span class="${cls}${on ? ' wf-on' : ''}"${p.attr}${withLabel ? '' : ` aria-label="${esc(t.label)}"`}>${withIcon ? icon(str(t.icon)) : ''}${withLabel ? `<span>${esc(t.label)}</span>` : ''}${p.pin}</span>`;
}

const tabBar = (ctx, tabs, cls) => `<div class="wf-tabs ${cls}"><div class="wf-tabcap">${tabs.items.map((t, i) => tabItem(ctx, t, i === tabs.active, { withIcon: cls !== 'wf-tabs-top' })).join('')}</div></div>`;

// ---------------------------------------------------------------- sheet, alert

const isSideDrawer = (sheet) => sheet?.edge === 'left' || sheet?.edge === 'right';

// A sheet's top bar (12 pt above it and its 56 pt row) stays clear of a camera or another region the device keeps
// inside the safe area, like the iPhone Duo's inner camera: the sheet starts below it and keeps its bottom edge.
const SHEET_HEAD = 68;
function sheetBox(region, safe, sheet, opts) {
  const g = sheetPlace(region, safe, sheet, opts);
  if (isSideDrawer(sheet)) return g;
  const inside = q => q.x < region.w - safe.r && q.x + q.w > safe.l && q.y + q.h > safe.t;
  const top = arr(region.reserved).filter(q => inside(q) && q.x < g.x + g.w && q.x + q.w > g.x && q.y < g.y + SHEET_HEAD && q.y + q.h > g.y)
    .reduce((y, q) => Math.max(y, q.y + q.h + 8), g.y);
  return { ...g, y: top, h: g.h - (top - g.y) };
}

function sheetPlace(region, safe, sheet, { inset = false } = {}) {
  const { w, h } = region;
  const compactH = region.cls.v === 'compact';
  const medium = sheet.detent === 'medium';
  if (isSideDrawer(sheet)) {
    const width = Math.min(420, Math.max(1, w - 12));
    return { kind: sheet.edge, x: sheet.edge === 'left' ? 0 : w - width, y: 0, w: width, h };
  }
  if (inset) {
    const height = medium ? h * 0.58 : h - safe.t - 20;
    return { kind: 'inset', x: 10, y: h - height - 10, w: w - safe.r - 20, h: height };
  }
  if (w - safe.l - safe.r >= 560 && !compactH) {
    const width = Math.min(560, w - safe.l - safe.r - 96);
    const room = h - safe.t - safe.b;
    const height = medium ? Math.min(room - 80, Math.max(400, h * 0.58)) : Math.min(room - 24, h * 0.9);
    return { kind: 'center', x: (w - width) / 2, y: safe.t + (room - height) / 2 + (safe.b ? 6 : 0), w: width, h: height };
  }
  if (compactH) return { kind: 'large', x: safe.l, y: 10, w: w - safe.l * 2, h: h - 10 };
  if (medium) { const height = Math.round(h * 0.54); return { kind: 'medium', x: 8, y: h - height - 8, w: w - 16, h: height }; }
  const y = safe.t + 10;
  return { kind: 'large', x: 0, y, w, h: h - y };
}

function sheetLayer(ctx, region, safe, sheet, { vertical = false, inset = false } = {}) {
  const g = sheetBox(region, safe, sheet, { inset });
  const pick = list => itemsOf(list).filter(i => !(vertical && str(i.icon)));
  const lead = pick(sheet.lead).map(i => navItem(ctx, i)).join('');
  const trail = pick(sheet.trail).map(i => navItem(ctx, i, { prominent: true })).join('');
  const header = str(sheet.title) || lead || trail
    ? `<div class="wf-shbar"><div class="wf-navlead">${lead}</div><div class="wf-navtitle">${esc(sheet.title)}</div><div class="wf-navtrail">${trail}</div></div>` : '';
  const side = isSideDrawer(sheet);
  const sidePad = vertical || sheet.edge === 'right' ? safe.r : 0;
  const topPad = side ? `padding-top:${pt(safe.t + 8)};` : '';
  const leftPad = sheet.edge === 'left' ? `padding-left:${pt(safe.l)};` : '';
  const bottom = g.kind === 'large' || side ? safe.b + 12 : g.kind === 'medium' ? Math.max(safe.b - 8, 14) : 18;
  const flush = g.kind === 'large' ? ' wf-flush' : '';
  const geo = `left:${pt(g.x)};top:${pt(g.y)};width:${pt(g.w)};height:${pt(g.h)}`;
  const p = part(ctx, sheet.id, 'sheet');
  return `<div class="wf-dim"></div><div class="wf-sheet wf-sheet-${g.kind}${flush} wf-detent-${sheet.detent === 'medium' ? 'medium' : 'large'}"${p.attr} style="${geo}">${p.pin}${side ? '' : '<i class="wf-grabber"></i>'}<div class="wf-shin" style="${topPad}${leftPad}padding-right:${pt(sidePad)}">${header}<div class="wf-body wf-shbody${side || studioScrolls(sheet.body) ? ' wf-scroll-pane' : ''}" style="padding-bottom:${pt(bottom)}">${flow(ctx, sheet.body, 1)}</div></div><div class="wf-fade wf-soft" style="height:${pt(bottom)}"></div></div>`;
}

const DESTRUCTIVE = /^(delete|remove|discard|reset|erase)\b/i;
const CANCEL = /^(cancel|keep|not now|never ?mind|dismiss)\b/i;

// An action is { label, role?, id? }. A bare string takes its role from its words.
function actionsOf(alert) {
  const list = arr(alert.actions).map(a => {
    if (isObj(a)) return { label: str(a.label), id: a.id, role: str(a.role) || (CANCEL.test(str(a.label)) ? 'cancel' : '') };
    const label = str(a);
    return { label, role: CANCEL.test(label) ? 'cancel' : DESTRUCTIVE.test(label) ? 'destructive' : '' };
  }).filter(a => a.label);
  return list.length ? list : [{ label: 'OK', role: '' }];
}

function actionButton(ctx, a, kind) {
  const p = part(ctx, a.id, 'action');
  return `<div class="wf-btn wf-btn-${kind}"${p.attr}><span>${esc(a.label)}</span>${p.pin}</div>`;
}

// The arrow of a dialog toward its control, pointing up. It fills the gap between the two.
const ARROW = '<svg viewBox="0 0 30 13" preserveAspectRatio="none" aria-hidden="true"><path class="wf-arrow-fill" d="M0 13V12C7 12 10 1 15 1S23 12 30 12V13Z"/><path class="wf-arrow-line" d="M0 12.5C7 12.5 10 .5 15 .5S23 12.5 30 12.5"/></svg>';
// The side of the card is chosen while the page is laid out, so there is an arrow for each; one has room.
const ARROWS = `<i class="wf-arrow wf-arrow-up">${ARROW}</i><i class="wf-arrow wf-arrow-down">${ARROW}</i>`;

// style "alert": a card in the middle of a dimmed screen. style "dialog": a small card beside the control it
// comes from, over a screen that is not dimmed. anchor: the kind of part found for that control, '' for none.
// aside: when the control is in the side bar instead, how far down the screen it sits, 0 to 1.
function alertLayer(ctx, region, alert, safe, anchor, aside) {
  const dialog = alert.style === 'dialog';
  let actions = actionsOf(alert);
  const stacked = dialog || actions.length > 2 || actions.some(a => a.label.length > 13);
  const rank = a => (a.role === 'destructive' ? 0 : a.role === 'cancel' ? 2 : 1);
  // The system's card shows no Cancel: a tap outside the card cancels. The action stays in the wireframe for the builder.
  const shown = actions.filter(a => a.role !== 'cancel');
  if (dialog) actions = (shown.length ? shown : actions).sort((a, b) => rank(a) - rank(b));
  const kind = a => (a.role === 'destructive' ? 'destructive' : a.role === 'cancel' || dialog ? 'secondary' : 'primary');
  const p = part(ctx, alert.id, 'alert');
  const title = str(alert.title) ? `<b>${esc(alert.title)}</b>` : '';
  const text = str(alert.text) ? `<p>${esc(alert.text)}</p>` : '';
  // A card from a bar button grows out of the button and covers it. From anything else it sits next to it.
  const place = !dialog ? '' : anchor ? (anchor === 'nav-item' ? ' wf-onto' : ' wf-beside') : aside !== undefined ? ' wf-aside' : '';
  const cls = `wf-alert${dialog ? ' wf-dialog' : ''}${place}${dialog && !text ? ' wf-lone' : ''}`;
  // The margins a dialog keeps from the edges of the screen, and where it sits when it is aside.
  const edges = ['t', 'r', 'b', 'l'].map(s => `--wf-${s}:${pt(Math.max(safe[s], 10))}`);
  if (place === ' wf-aside') edges.push(`--wf-at:${pct(aside)}`);
  const card = `<div class="${cls}"${p.attr}${dialog ? ` style="${edges.join(';')}"` : ''}>${title}${text}<div class="wf-actions${stacked ? ' wf-stacked' : ''}">${actions.map(a => actionButton(ctx, a, kind(a))).join('')}</div>${p.pin}</div>`;
  if (dialog) return `${card}${place === ' wf-beside' ? ARROWS : ''}`;
  return `<div class="wf-alertlayer" style="padding:${pt(safe.t)} ${pt(safe.r)} ${pt(safe.b)} ${pt(safe.l)}">${card}</div>`;
}

// What is behind a sheet or an alert is dimmed. Behind a dialog it is not.
const dims = (sheet, alert) => !!obj(sheet) || (!!obj(alert) && alert.style !== 'dialog');

// ---------------------------------------------------------------- a surface: what fills one region

function paneShares(panes) {
  const known = panes.map(p => share(p.w));
  const used = known.reduce((a, s) => a + (s || 0), 0);
  const missing = known.filter(s => s === null).length;
  const filled = known.map(s => (s === null ? Math.max(1 - used, 0.2 * missing) / missing : s));
  const total = filled.reduce((a, s) => a + s, 0) || 1;
  return filled.map(s => s / total);
}

const pct = s => `${+(s * 100).toFixed(4)}%`;

// No bar or title starts hard against the top edge, even where the platform reports no inset.
const MIN_TOP = 12;

function safeOf(region) {
  const s = { t: 0, r: 0, b: 0, l: 0, ...region.safe };
  s.t = Math.max(s.t, MIN_TOP);
  // A tablet window's own controls sit over its top left corner.
  if (arr(region.reserved).some(q => q.id === 'window controls')) s.t = Math.max(s.t, 40);
  return s;
}

const TABZONE = 62;
const tabOffset = safe => Math.max(safe.b - 13, 12);

// o: { nav, body, panes, tabs, tabsAt: 'bottom'|'top'|'none', vertical (bars live in a side strip),
//      sheet, alert, dim, insetSheet, aside }
function surface(ctx, region, o) {
  const safe = safeOf(region);
  const compactH = region.cls.v === 'compact';
  const tabs = o.tabsAt === 'none' ? null : tabsOf(o.tabs);
  const bottomTabs = tabs && o.tabsAt !== 'top';
  const zone = bottomTabs ? tabOffset(safe) + TABZONE : 0;
  const bottomPad = bottomTabs ? zone + 12 : safe.b + 16;
  const panes = arr(o.panes).filter(isObj);
  const vertical = !!o.vertical;
  const screenNav = vertical ? splitNav(o.nav).keep : obj(o.nav);
  const alert = obj(o.alert);
  ctx.from = alert?.style === 'dialog' ? str(alert.from) : '';
  ctx.anchor = '';

  let top = '';
  let topUsed = false;
  if (tabs && o.tabsAt === 'top') { top += `<div style="height:${pt(safe.t + 8)}"></div>${tabBar(ctx, tabs, 'wf-tabs-top')}`; topUsed = true; }
  if (screenNav) {
    const moves = behave(ctx, 'nav', { edge: 'top' });
    top += `<div class="wf-edge"${moves?.attr ?? ''} style="padding:${pt(topUsed ? 0 : safe.t)} ${pt(safe.r)} 0 ${pt(safe.l)}">${navBar(ctx, screenNav, { compactH, vertical })}${moves?.mark ?? ''}</div>`;
    topUsed = true;
  }

  const bodyHTML = (nodes, l, r, add = '', first = '') => `<div class="wf-body${studioScrolls(nodes) ? ' wf-scroll-pane' : ''}" style="padding-left:${pt(l + 16)};padding-right:${pt(r + 16)};padding-bottom:${pt(bottomPad)}">${first}${flow(ctx, nodes, 1)}${add}</div>`;

  // Library components drawn in the content: some sit above it (tabs, breadcrumbs), the rest after it.
  const additions = ctx.libraryInline?.get(region.id) ?? '';
  const leading = ctx.libraryTop?.get(region.id) ?? '';
  let content;
  if (panes.length) {
    const shares = paneShares(panes);
    const hasRow = nav => !!obj(nav) && (!nav.large || !!str(nav.back) || itemsOf(nav.lead).length + itemsOf(nav.trail).length > 0);
    // With a vertical bar, every pane but a sidebar gives its icon controls and Back to the bar.
    const toBar = p => vertical && p.role !== 'sidebar';
    const kept = p => (toBar(p) ? splitNav(p.nav).keep : obj(p.nav));
    const neighboursHaveRow = panes.slice(0, -1).some(p => hasRow(kept(p)));
    content = `<div class="wf-panes">${panes.map((p, i) => {
      const first = i === 0;
      const last = i === panes.length - 1;
      const l = first ? safe.l : 0;
      const r = last ? safe.r : 0;
      const role = ['sidebar', 'content', 'detail'].includes(p.role) ? p.role : 'content';
      const nav = kept(p);
      // The screen's nav behavior (PL-207) moves the first pane nav: a wide state has no screen nav.
      const moves = nav ? behave(ctx, 'nav', { edge: 'top' }) : null;
      const head = nav ? `<div class="wf-edge"${moves?.attr ?? ''} style="padding:0 ${pt(r)} 0 ${pt(l)}">${navBar(ctx, nav, { compactH, vertical: toBar(p), keepRow: neighboursHaveRow })}${moves?.mark ?? ''}</div>` : '';
      const mark = part(ctx, p.id, 'panes');
      return `<div class="wf-pane wf-pane-${role}"${mark.attr} style="flex:0 0 ${pct(shares[i])};padding-top:${pt(topUsed ? 0 : safe.t)}">${head}${bodyHTML(p.body, l, r, last ? additions : '', last ? leading : '')}${mark.pin}</div>`;
    }).join('')}</div>`;
  } else {
    const spacer = topUsed ? '' : `<div style="flex:none;height:${pt(safe.t)}"></div>`;
    content = spacer + bodyHTML(o.body, safe.l, safe.r, additions, leading);
  }

  let over = '';
  if (bottomTabs) {
    over += `<div class="wf-fade" style="height:${pt(zone + 14)}"></div>`;
    const moves = behave(ctx, 'tabs');
    over += `<div class="wf-tabslot"${moves?.attr ?? ''} style="left:${pt(safe.l)};right:${pt(safe.r)};bottom:${pt(tabOffset(safe))}">${tabBar(ctx, tabs, 'wf-tabs-bottom')}${moves?.mark ?? ''}</div>`;
  } else {
    // Content that runs past the bottom edge scrolls: it fades out under the home indicator.
    over += `<div class="wf-fade wf-soft" style="height:${pt(Math.max(safe.b + 4, 16))}"></div>`;
  }
  const sheet = obj(o.sheet);
  if (sheet) over += sheetLayer(ctx, region, safe, sheet, { vertical: vertical && !isSideDrawer(sheet) && !o.insetSheet && sheetIsNarrow(region, safe), inset: !!o.insetSheet });
  // The search ends here: the dialog's own parts are not its control.
  ctx.from = '';
  if (alert) over += alertLayer(ctx, region, alert, safe, ctx.anchor, o.aside);
  if (o.dim && !sheet && !alert) over += '<div class="wf-dim"></div>';

  // A full-height sheet starts inside the navigation bar's row: the buttons beneath it are not left peeking out.
  const covered = sheet && sheetBox(region, safe, sheet, { inset: !!o.insetSheet }).kind === 'large';

  return `<div class="wf-host"><div class="wf${compactH ? ' wf-compact-h' : ''}${panes.length ? ' wf-split' : ''}${covered ? ' wf-covered' : ''}"><div class="wf-screen">${top}${content}</div>${over}</div></div>`;
}

const studioScrolls = (nodes, depth = 0) => depth <= MAX_DEPTH && present(nodes).some((node) => node.studioScroll || studioScrolls(node.c, depth + 1));

const sheetIsNarrow = (region, safe) => region.w - safe.l - safe.r < 560 || region.cls.v === 'compact';

// ---------------------------------------------------------------- the vertical bar (iPhone Duo)

const PITCH = 58.5;

function verticalBar(ctx, strip, host, o) {
  const safe = { t: 0, r: 0, b: 0, l: 0, ...strip.safe };
  const sheet = obj(o.sheet);
  const alert = obj(o.alert);
  const wrap = inner => `<div class="wf-host"><div class="wf wf-strip">${inner}</div></div>`;
  const stack = (items, top, confirm = new Set()) => `<div class="wf-stack" style="top:${pt(top)}">${items.map(i => (i.back !== undefined ? backItem(i.back, true) : navItem(ctx, i, { round: true, prominent: confirm.has(i) }))).join('')}</div>`;

  const hostSafe = safeOf(host);
  if (sheet && !isSideDrawer(sheet) && !o.insetSheet && sheetIsNarrow(host, hostSafe)) {
    // On a narrow display the sheet's own controls take the bar; the sheet itself is drawn underneath.
    const g = sheetBox(host, hostSafe, sheet);
    const items = [...itemsOf(sheet.lead), ...itemsOf(sheet.trail)].filter(i => str(i.icon));
    return wrap(stack(items, Math.max(safe.t + 4, g.y - strip.y + 16), new Set(itemsOf(sheet.trail))));
  }

  const tabs = tabsOf(o.tabs);
  const tabsHeight = tabs ? tabs.items.length * 54 + 8 : 0;
  let items = o.items;
  const room = Math.max(0, Math.floor((strip.h - safe.t - safe.b - tabsHeight - 8) / PITCH));
  if (items.length > room) items = [...items.slice(0, Math.max(0, room - 1)), { icon: 'more', label: 'More' }];
  let inner = stack(items, safe.t + 4);
  if (tabs) inner += `<div class="wf-vtabs" style="bottom:${pt(safe.b)}">${tabs.items.map((t, i) => tabItem(ctx, t, i === tabs.active)).join('')}</div>`;
  return wrap(`<div class="wf-barset${dims(sheet, alert) || o.dim ? ' wf-dimmed' : ''}">${inner}</div>`);
}

// ---------------------------------------------------------------- placing a screen on a device

function sidebarSurface(ctx, region, tabs, dim) {
  const t = tabsOf(tabs);
  const narrow = region.w < 120;
  const items = t ? t.items.map((x, i) => tabItem(ctx, x, i === t.active, { cls: 'wf-sideitem', withLabel: !narrow })).join('') : '';
  return `<div class="wf-host"><div class="wf wf-sidebar${narrow ? ' wf-sidebar-narrow' : ''}"><div class="wf-sidelist">${items}</div>${dim ? '<div class="wf-dim"></div>' : ''}</div></div>`;
}

const otherApp = () => '<div class="wf-host"><div class="wf wf-other"><span>Another app</span></div></div>';

// Decides which region gets what, following the device kit's rules for the state.
function place(ctx, targetId, screen, vp) {
  const by = Object.fromEntries(vp.regions.map(r => [r.id, r]));
  const s = obj(screen) || {};
  const panes = arr(s.panes).filter(isObj);
  const many = panes.length > 1;
  const strip = by.strip || null;
  const vertical = !!strip;
  // What goes in the vertical bar: the screen's icon controls, then those of each pane drawn beside it that is not a
  // sidebar, leading to trailing. One Back at most.
  const sideOf = list => {
    const items = [...splitNav(s.nav).side, ...list.filter(p => p.role !== 'sidebar').flatMap(p => splitNav(p.nav).side)];
    return items.filter((item, i) => item.back === undefined || items.findIndex(x => x.back !== undefined) === i);
  };
  let barItems = sideOf(panes);
  const overlaid = dims(s.sheet, s.alert);
  const out = {};

  const tabsAt = region => {
    if (vertical) return 'none';
    if (targetId === 'ipad' && region.cls.h === 'regular') return 'top';
    if (['web', 'windows', 'mac'].includes(targetId) && region.w >= 600) return 'top';
    return 'bottom';
  };
  const bar = (host, extra = {}) => {
    if (strip) out.strip = () => verticalBar(ctx, strip, host, { items: barItems, tabs: s.tabs, sheet: s.sheet, alert: s.alert, ...extra });
  };
  // The control of a dialog may have moved to the side bar: how far down the host it sits, else undefined.
  const aside = host => {
    const from = s.alert?.style === 'dialog' ? str(s.alert.from) : '';
    const i = from ? barItems.findIndex(x => str(x.id) === from) : -1;
    return strip && i >= 0 ? unit((strip.y - host.y + (strip.safe?.t || 0) + 4 + i * PITCH) / host.h) : undefined;
  };

  const side = by.sidebar || (by.nav && by.main ? by.nav : null);
  if (side) {
    const own = many && panes[0].role === 'sidebar' && side.w >= 160 ? panes[0] : null;
    const rest = own ? panes.slice(1) : panes;
    out[side.id] = own
      ? () => surface(ctx, side, { nav: own.nav, body: own.body, dim: overlaid })
      : () => sidebarSurface(ctx, side, s.tabs, overlaid);
    out.main = () => surface(ctx, by.main, { nav: s.nav, body: s.body, panes: rest, tabs: s.tabs, tabsAt: own ? 'top' : 'none', sheet: s.sheet, alert: s.alert });
  } else if (by.left && by.right && !by['strip-left']) {
    // Folded like a book: one side each, nothing across the fold, sheets and alerts on the trailing side.
    const first = many ? panes[0] : { nav: s.nav, body: s.body };
    barItems = many ? sideOf(panes.slice(1)) : barItems;
    out.left = () => surface(ctx, by.left, { nav: many ? first.nav || s.nav : s.nav, body: first.body, dim: overlaid });
    out.right = () => surface(ctx, by.right, { panes: many ? panes.slice(1) : [], body: [], tabs: s.tabs, tabsAt: tabsAt(by.right), vertical, sheet: s.sheet, alert: s.alert, insetSheet: true, aside: aside(by.right) });
    bar(by.right, { insetSheet: true });
  } else if (by.top && by.bottom) {
    // Seated: what is looked at goes up, what is touched goes down.
    const up = many ? panes[panes.length - 1] : { nav: s.nav, body: s.body };
    const down = many ? panes.slice(0, -1) : [];
    out.top = () => surface(ctx, by.top, { nav: many ? up.nav || s.nav : s.nav, body: up.body, dim: overlaid });
    out.bottom = () => surface(ctx, by.bottom, { panes: down, body: [], tabs: s.tabs, tabsAt: 'bottom', sheet: s.sheet, alert: s.alert, insetSheet: true });
  } else {
    const split = !!by['strip-left'];
    const main = split ? by.right : by.main || by.cover || vp.regions.find(r => r.role !== 'strip');
    if (split) { out.left = otherApp; out['strip-left'] = () => ''; }
    out[main.id] = () => surface(ctx, main, { nav: s.nav, body: s.body, panes, tabs: s.tabs, tabsAt: tabsAt(main), vertical, sheet: s.sheet, alert: s.alert, aside: aside(main) });
    bar(main);
  }
  return out;
}

/**
 * A moment that is only a sheet or an alert (`over`), laid on the screen beneath it.
 * under: that screen. Without it the moment is drawn on a blank screen that names what belongs there.
 * Any screen without `over` comes back unchanged.
 */
export function composeOver(screen, under) {
  const s = obj(screen);
  if (!s || !str(s.over)) return screen;
  const base = obj(under) || { body: [{ t: 'text', s: 'caption', dim: true, v: `Presented over "${str(s.over)}"` }] };
  // The moment's own notes and behaviors: the screen beneath is not scrolled while a sheet or an alert is up.
  const out = { ...base, notes: s.notes, behaviors: s.behaviors };
  if (s.studioTaps || base.studioTaps) out.studioTaps = [...arr(base.studioTaps), ...arr(s.studioTaps)];
  delete out.over;
  if (obj(s.sheet)) { out.sheet = s.sheet; delete out.alert; }
  if (obj(s.alert)) out.alert = s.alert;
  return out;
}

/**
 * The viewport of one pose with the reserved regions a screen keeps clear of. A region there only while it is active,
 * like the iPhone Duo's inner camera, counts only in a pose that draws its reserved regions (Vertical controls):
 * elsewhere the system moves the interface aside when it appears. Regions that are always there always count.
 */
export function heldViewport(targetId, stateId, deviceKit) {
  const viewport = deviceKit ? DV.viewportForKit(deviceKit, stateId) : DV.viewport(targetId, stateId);
  const state = deviceKit ? DV.stateForKit(deviceKit, stateId) : DV.state(targetId, stateId);
  if (state.guides) return viewport;
  const passing = new Set(state.regions.flatMap(r => arr(r.reserved).filter(q => /\bonly while\b/i.test(str(q.note))).map(q => `${r.id}/${q.id}`)));
  if (!passing.size) return viewport;
  return { ...viewport, regions: viewport.regions.map(r => ({ ...r, reserved: arr(r.reserved).filter(q => !passing.has(`${r.id}/${q.id}`)) })) };
}

/** fill(region) for DV.render and DV.setState: the screen laid out in the regions of one state. */
export function frameFill(targetId, stateId, screen, opts = {}) {
  const shown = composeOver(screen, obj(opts)?.under);
  const viewport = heldViewport(targetId, stateId, opts.deviceKit);
  const ctx = context(shown, opts);
  // A library pattern, such as a floating button, can carry a behavior too.
  // It can lead somewhere too: a flow from it makes it a control in the prototype.
  const drawing = libraryDrawing(opts.library, viewport.regions, id => behave(ctx, id), id => ctx.taps.has(id));
  ctx.libraryInline = drawing.inline;
  ctx.libraryTop = drawing.top;
  // Fixed library bars and columns move the screen's content out of their way.
  const pushed = drawing.push.size ? {
    ...viewport,
    regions: viewport.regions.map((r) => {
      const p = drawing.push.get(r.id);
      if (!p) return r;
      const safe = { t: 0, r: 0, b: 0, l: 0, ...r.safe };
      return { ...r, safe: { t: safe.t + p.t, r: safe.r + p.r, b: safe.b + p.b, l: safe.l + p.l } };
    }),
  } : viewport;
  const map = place(ctx, targetId, shown, pushed);
  return region => (map[region.id]?.() ?? '') + (drawing.layers.get(region.id) ?? '');
}

const notesAside = notes => `<ol class="wf-notes">${notes.map((n, i) => `<li><i>${i + 1}</i><span>${esc(n.text)}</span></li>`).join('')}</ol>`;

/**
 * The screen inside its device frame, laid out at the state's real proportions.
 * Scale it with font-size on an ancestor (19.65px draws one point as one pixel).
 * opts: { notes, guides, pad, cls, catalog, under (the screen beneath, for a screen with `over`) }.
 * Unknown target or state ids throw.
 */
export function renderFrame(targetId, stateId, screen, opts = {}) {
  const o = isObj(opts) ? opts : {};
  const dvOpts = { guides: !!o.guides };
  if (typeof o.pad === 'number') dvOpts.pad = o.pad;
  if (o.cls) dvOpts.cls = str(o.cls);
  const fill = frameFill(targetId, stateId, screen, o);
  const frame = o.deviceKit ? DV.renderKit(o.deviceKit, stateId, fill, dvOpts) : DV.render(targetId, stateId, fill, dvOpts);
  const notes = o.notes ? notesOf(screen) : [];
  return notes.length ? `<div class="wf-framed">${frame}${notesAside(notes)}</div>` : frame;
}

/** The size of what renderFrame returns, in em of the frame. */
export function frameSize(targetId, stateId, screen, opts = {}) {
  const o = isObj(opts) ? opts : {};
  const padding = typeof o.pad === 'number' ? { pad: o.pad } : undefined;
  const s = o.deviceKit ? DV.sizeForKit(o.deviceKit, stateId, padding) : DV.size(targetId, stateId, padding);
  return o.notes && notesOf(screen).length ? { w: s.w + NOTES_EM + 1, h: s.h } : { w: s.w, h: s.h };
}

/**
 * One screen without a frame: navigation bar, body or panes, tab bar, sheet, alert.
 * opts: { width, height (points), safe: {t,r,b,l}, notes, catalog, under }.
 * One point is var(--wp), 1px unless an ancestor sets it.
 */
export function renderScreen(screen, opts = {}) {
  const o = isObj(opts) ? opts : {};
  const w = Number(o.width) > 0 ? Number(o.width) : 402;
  const h = Number(o.height) > 0 ? Number(o.height) : 874;
  const region = { id: 'screen', w, h, y: 0, safe: { t: 0, r: 0, b: 0, l: 0, ...obj(o.safe) }, cls: { h: w >= 600 ? 'regular' : 'compact', v: h < 500 ? 'compact' : 'regular' }, reserved: [] };
  const shown = composeOver(screen, o.under);
  const ctx = context(shown, o);
  const s = obj(shown) || {};
  const html = surface(ctx, region, { nav: s.nav, body: s.body, panes: s.panes, tabs: s.tabs, tabsAt: 'bottom', sheet: s.sheet, alert: s.alert });
  const alone = `<div class="wf-alone" style="width:${pt(w)};height:${pt(h)}">${html}</div>`;
  const notes = o.notes ? notesOf(shown) : [];
  return notes.length ? `<div class="wf-framed wf-framed-alone">${alone}${notesAside(notes)}</div>` : alone;
}

/**
 * The wireframe a layout screen shows in one state, following same_as ("target/state").
 * entry: one item of the layout stage's `screens`. Pass the layout to have a screen with `over`
 * laid on the screen it names, in the same state. Returns the Screen or null.
 */
export function resolveWire(entry, targetId, stateId, layout, seen = new Set()) {
  const states = arr(obj(entry)?.states).filter(isObj);
  let want = `${targetId}/${stateId}`;
  const tried = new Set();
  let screen = null;
  while (!screen && !tried.has(want)) {
    tried.add(want);
    const s = states.find(x => `${x.target}/${x.state}` === want);
    if (!s) return null;
    if (isObj(s.screen)) screen = s.screen;
    else if (s.same_as) want = str(s.same_as);
    else return null;
  }
  screen = arrangedWire(screen, layout, entry?.id, targetId, stateId);
  if (!screen || !str(screen.over) || !layout) return screen;
  seen.add(entry);
  const below = arr(obj(layout)?.screens).find(x => obj(x)?.id === screen.over);
  const under = below && !seen.has(below) ? resolveWire(below, targetId, stateId, layout, seen) : null;
  return composeOver(screen, under);
}
