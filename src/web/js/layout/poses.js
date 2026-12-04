// Device poses, pose-aware wireframe resolution, and flat-screen geometry.
// Pure ESM, no DOM access: imports and tests cleanly in Node and in the browser.
// Geometry matches the prototype's device kit and flat sheet (SPEC.md 7.12).

import { DV } from '../../../../kits/devices/devices.js';
import { arrangedWire } from '../../../core/layout-studio.js';
import { composeOver, frameFill, resolveWire } from '../../../core/wire.js';

const f3 = (n) => Math.round(n * 1000) / 1000;
const f2 = (n) => (+n).toFixed(3).replace(/\.?0+$/, '');
const HW_RE = /^(camera|Dynamic Island)$/;

const deviceTarget = (id) => DV.targets.find((target) => target.id === id);

/** The one name of each pose, wherever it is shown; any future device in DV falls back to its state label. */
export const SHORT_LABELS = {
  iphone: { portrait: 'Portrait', landscape: 'Landscape' },
  duo: {
    closed: 'Closed',
    'closed-landscape': 'Closed, landscape',
    'open-landscape': 'Open, landscape',
    'open-portrait': 'Open, portrait',
    book: 'Book',
    seated: 'Tabletop',
    tent: 'Tent',
    'vertical-controls': 'Vertical controls',
    'split-view': 'Split View',
    'open-back': 'Open, back',
  },
  ipad: {
    portrait: 'Portrait',
    landscape: 'Landscape',
    'window-wide': 'Window 900',
    'window-half': 'Window 585',
    'window-narrow': 'Window 320',
  },
  'android-fold': {
    closed: 'Folded',
    open: 'Unfolded',
    'open-landscape': 'Unfolded, rotated',
    tabletop: 'Tabletop',
    book: 'Book',
    'open-back': 'Back',
  },
  web: { phone: '390 px', tablet: '768 px', laptop: '1366 px', wide: '1920 px' },
  mac: { default: '1200 pt', narrow: '560 pt' },
  windows: { default: '1200 px', medium: '800 px', narrow: '600 px' },
};

const DEFAULT_POSE = {
  iphone: 'portrait',
  duo: 'open-landscape',
  ipad: 'landscape',
  'android-fold': 'open',
  web: 'laptop',
  mac: 'default',
  windows: 'default',
};

/** The name of a pose, the same everywhere it is shown. */
export function shortLabel(targetId, stateId) {
  const custom = SHORT_LABELS[targetId]?.[stateId];
  if (custom) return custom;
  try {
    return DV.state(targetId, stateId).label;
  } catch {
    return stateId;
  }
}

/** Ordered list of all poses declared by the device kit for `targetId`. */
export function posesFor(targetId) {
  const target = deviceTarget(targetId);
  if (!target) return [];
  return target.states.map((meta) => {
    const st = DV.state(targetId, meta.id);
    return {
      id: meta.id,
      key: `${targetId}/${meta.id}`,
      target: targetId,
      label: meta.label,
      short: shortLabel(targetId, meta.id),
      alias: meta.alias || '',
      orient: meta.orient || '',
      pose: meta.pose || '',
      display: meta.display || '',
      perspective: Boolean(st.rig?.persp),
      hinge: st.hinge?.angle?.v ?? null,
    };
  });
}

/** Unique target devices the project ships to, in order, each with its kit poses. */
export function targetsOf(cols) {
  const byId = new Map();
  for (const col of cols ?? []) {
    let entry = byId.get(col.target);
    if (!entry) {
      const target = deviceTarget(col.target);
      entry = {
        id: col.target,
        name: target?.name ?? col.device ?? col.target,
        kind: target?.kind ?? 'slab',
        shipped: [],
        defaultState: col.state,
        poses: posesFor(col.target),
      };
      byId.set(col.target, entry);
    }
    if (!entry.shipped.includes(col.state)) entry.shipped.push(col.state);
  }
  for (const entry of byId.values()) {
    const pref = DEFAULT_POSE[entry.id];
    if (pref && entry.shipped.includes(pref)) entry.defaultState = pref;
    else entry.defaultState = entry.shipped[0] ?? entry.poses[0]?.id ?? '';
  }
  return [...byId.values()];
}

/** Whether `colKey` ("target/state") is a valid device-kit pose for one of the project's targets. */
export function isTargetPose(cols, colKey) {
  if (!colKey || !colKey.includes('/')) return false;
  const [target, state] = colKey.split('/');
  if (!(cols ?? []).some((c) => c.target === target)) return false;
  try {
    DV.state(target, state);
    return true;
  } catch {
    return false;
  }
}

/** Step forward or backward through a target's poses, wrapping around. */
export function nextPose(targetId, stateId, step = 1) {
  const list = posesFor(targetId);
  if (!list.length) return stateId;
  const i = list.findIndex((p) => p.id === stateId);
  if (i < 0) return list[0].id;
  return list[(i + step + list.length) % list.length].id;
}

/** Largest framed `{ w, h }` in em across every pose of `targetId`, so scale stays steady while folding. */
export function maxDeviceSize(targetId, pad) {
  const target = deviceTarget(targetId);
  if (!target) return { w: 23, h: 47 };
  let w = 0;
  let h = 0;
  const opts = typeof pad === 'number' ? { pad } : undefined;
  for (const s of target.states) {
    const sz = DV.size(targetId, s.id, opts);
    if (sz.w > w) w = sz.w;
    if (sz.h > h) h = sz.h;
  }
  return { w: f3(w), h: f3(h) };
}

function mainRegions(st) {
  const list = st.regions.filter((r) => r.role !== 'strip' && r.id !== 'sidebar' && r.id !== 'nav');
  return list.length ? list : st.regions;
}

function primaryViewportRegion(vp) {
  const by = Object.fromEntries(vp.regions.map((r) => [r.id, r]));
  if (by['strip-left'] && by.right) return by.right;
  return vp.regions.find((r) => r.role !== 'strip' && r.id !== 'sidebar' && r.id !== 'nav') ?? vp.regions[0];
}

/** Human-readable pose dimensions, size class, hinge angle, and device-kit metadata. */
export function poseSummary(targetId, stateId) {
  const st = DV.state(targetId, stateId);
  const main = mainRegions(st);
  const r0 = main[0];
  const unit = r0?.unit || 'pt';
  let dim;
  if (st.kind === 'win' && targetId !== 'web' && st.displays?.[0]) {
    const d = st.displays[0];
    dim = `${d.pt.w} × ${d.pt.h} ${d.unit || unit}`;
  } else if (main.length > 1 && main[0].pt.w === main[1].pt.w && main[0].pt.h === main[1].pt.h) {
    dim = `2 × ${Math.round(main[0].pt.w)} × ${Math.round(main[0].pt.h)} ${unit}`;
  } else {
    dim = `${Math.round(r0.pt.w)} × ${Math.round(r0.pt.h)} ${unit}`;
  }
  const cls = r0?.cls?.v ? `${r0.cls.h} × ${r0.cls.v}` : (r0?.cls?.h || '');
  const facts = Object.values(st.body || {});
  const bodyCounts = {
    total: facts.length,
    published: facts.filter((x) => x.src === 'published').length,
    derived: facts.filter((x) => x.src === 'derived').length,
    estimate: facts.filter((x) => x.src === 'estimate').length,
  };
  return {
    target: targetId,
    state: stateId,
    targetName: st.targetName,
    label: st.label,
    short: shortLabel(targetId, stateId),
    alias: st.alias || '',
    dim,
    cls,
    unit,
    perspective: Boolean(st.rig?.persp),
    hinge: st.hinge ?? null,
    fold: st.fold ?? null,
    posture: st.posture ?? '',
    rules: st.rules ?? [],
    displays: st.displays ?? [],
    safePt: r0?.safePt ?? null,
    safeSrc: r0?.src?.safe ?? '',
    bodyCounts,
  };
}

/**
 * Resolves the wireframe a screen shows in ANY pose of a target, even when that pose
 * is not explicitly listed in `entry.states`. Driven by DV viewport size class & display.
 */
export function wireForPose(layout, entry, targetId, stateId, seen = new Set()) {
  if (!entry) return { raw: null, wire: null, under: null, sameAs: null, adapted: false, unused: false };
  const exactOwn = (entry.states ?? []).find((s) => s.target === targetId && s.state === stateId);
  if (exactOwn) {
    const raw = arrangedWire(resolveWire(entry, targetId, stateId), layout, entry.id, targetId, stateId);
    const wire = resolveWire(entry, targetId, stateId, layout);
    const under = raw?.over ? (layout?.screens ?? []).find((x) => x.id === raw.over) ?? null : null;
    const sameAs = exactOwn.same_as ? splitKey(exactOwn.same_as) : null;
    return { raw, wire, under, sameAs, adapted: false, unused: false };
  }

  // On foldables, the back/outer display while open is unused unless explicitly drawn.
  if (stateId === 'open-back') {
    return { raw: null, wire: null, under: null, sameAs: null, adapted: false, unused: true };
  }

  const candidates = (entry.states ?? []).filter((s) => Boolean(resolveWire(entry, s.target, s.state)));
  if (!candidates.length) {
    return { raw: null, wire: null, under: null, sameAs: null, adapted: false, unused: false };
  }

  const viewport = (target, state) => {
    const kit = layout.deviceKits?.[target]?.kit;
    return kit ? DV.viewportForKit(kit, state) : DV.viewport(target, state);
  };
  let wantVp = null;
  let wantMain = null;
  try {
    wantVp = viewport(targetId, stateId);
    wantMain = primaryViewportRegion(wantVp);
  } catch { /* unknown target/state */ }

  let best = candidates[0];
  let bestScore = -1;
  for (const c of candidates) {
    let score = 0;
    if (c.target === targetId) score += 100;
    if (wantMain) {
      try {
        const cVp = viewport(c.target, c.state);
        const cMain = primaryViewportRegion(cVp);
        if (cMain.cls.h && cMain.cls.h === wantMain.cls.h) score += 40;
        if (cMain.display && cMain.display === wantMain.display) score += 20;
        if (cVp.orient && cVp.orient === wantVp.orient) score += 5;
      } catch { /* ignore unknown candidate state */ }
    }
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }

  const raw = arrangedWire(resolveWire(entry, best.target, best.state), layout, entry.id, targetId, stateId);
  let wire = raw;
  let under = null;
  if (raw?.over && layout) {
    under = (layout.screens ?? []).find((x) => x.id === raw.over) ?? null;
    if (under && !seen.has(entry)) {
      const nextSeen = new Set(seen);
      nextSeen.add(entry);
      const underRes = wireForPose(layout, under, targetId, stateId, nextSeen);
      wire = composeOver(raw, underRes.wire);
    } else {
      wire = composeOver(raw, null);
    }
  }
  return { raw, wire, under, sameAs: { target: best.target, state: best.state }, adapted: true, unused: false };
}

function splitKey(key) {
  const [target, state] = String(key).split('/');
  return target && state ? { target, state } : null;
}

/** Lo-fi placeholder fill for a display not used in the current pose (e.g. outer display when open-back). */
export const unusedFill = () => '<div class="wf-host"><div class="wf wf-unused"><span>Not used while open</span></div></div>';

/** fill(region) for DV.render, DV.setState and renderFlatScreen. */
export function poseFill(targetId, stateId, wire, opts = {}) {
  if (opts.unused) return () => unusedFill();
  if (!wire) return () => '';
  return frameFill(targetId, stateId, wire, opts);
}

// ---------- flat screen geometry (SPEC.md 7.12, matching prototype stGeo / flatHTML) ----------

/**
 * Where each region sits when the device is laid flat, never in perspective.
 * Partially folded poses lay their two halves side-by-side (book) or stacked (tabletop)
 * with the folding exclusion zone between them, using the exact same dimensions as the 3D frame.
 */
export function flatGeo(targetId, stateId, kit) {
  const st = kit ? DV.stateForKit(kit, stateId) : DV.state(targetId, stateId);
  const regions = st.regions;
  const isHalf = (r) => r.layer === 'a' || r.layer === 'b';
  const findHalf = (role) => regions.find((r) => r.role === role && isHalf(r));
  const lf = findHalf('left');
  const rt = findHalf('right');
  const tp = findHalf('top');
  const bt = findHalf('bottom');
  const ox = {};
  const oy = {};
  let fold = null;
  if (lf && rt) {
    ox[rt.layer] = lf.w + rt.x;
    fold = { x: lf.w, y: 0, w: f3(2 * rt.x), h: lf.h, axis: 'vertical' };
  } else if (tp && bt) {
    oy[bt.layer] = tp.h + bt.y;
    fold = { x: 0, y: tp.h, w: tp.w, h: f3(2 * bt.y), axis: 'horizontal' };
  }
  const items = regions.map((r) => ({ r, x: r.x + (ox[r.layer] || 0), y: r.y + (oy[r.layer] || 0) }));
  const x0 = Math.min(...items.map((i) => i.x));
  const y0 = Math.min(...items.map((i) => i.y));
  for (const i of items) {
    i.x = f3(i.x - x0);
    i.y = f3(i.y - y0);
  }
  if (fold) {
    fold.x = f3(fold.x - x0);
    fold.y = f3(fold.y - y0);
  }
  const W = f3(Math.max(...items.map((i) => i.x + i.r.w)));
  const H = f3(Math.max(...items.map((i) => i.y + i.r.h)));
  return { items, W, H, fold, st };
}

/** Per-corner screen radii (in em) and hinge edge ('l', 't', or '') derived from the device kit's facts. */
export function screenCorners(targetId, stateId, kit) {
  const target = kit ? DV.buildTarget(kit) : deviceTarget(targetId);
  const st = kit ? DV.stateForKit(kit, stateId) : DV.state(targetId, stateId);
  const facts = target?.facts || {};
  const emOf = (k) => (facts[k] && typeof facts[k].v === 'number' ? f3(facts[k].v / DV.EM) : null);
  const dispR = emOf('dispR');
  const winR = emOf('radius');
  const r = dispR != null ? dispR : winR != null ? winR : targetId === 'android-fold' ? f3(50 / DV.EM) : 0.45;
  const h = emOf('outerHingeR');
  const out = st.layers?.out;
  // On an outer display with a hinge side, the hinge edge is left when upright and top when rotated -90° to landscape.
  const hingeSide = h != null && out ? (out.rot === -90 ? 't' : 'l') : '';
  return { r, h, hingeSide };
}

/** Corner radii `[tl, tr, br, bl]` in em for one region on the flat screen. */
export function regionRadii(item, geo, corners) {
  const eps = 0.02;
  const r = item.r;
  if (r.role === 'strip') return [0, 0, 0, 0];
  const L = item.x < eps;
  const T = item.y < eps;
  const Rt = item.x + r.w > geo.W - eps;
  const B = item.y + r.h > geo.H - eps;
  const pick = (edgeA, edgeB, hEdge, vEdge) => {
    if (!edgeA || !edgeB) return 0;
    return corners.hingeSide === hEdge || corners.hingeSide === vEdge ? corners.h : corners.r;
  };
  return [
    pick(L, T, 'l', 't'),
    pick(Rt, T, 'r', 't'),
    pick(Rt, B, 'r', 'b'),
    pick(L, B, 'l', 'b'),
  ];
}

/** Solid hardware shapes inside the display (camera circle, Dynamic Island pill) in flat-screen em coordinates. */
export function hardwareMarks(targetId, stateId, geo = flatGeo(targetId, stateId), deviceKit) {
  const out = [];
  const hasOwn = geo.items.some((i) => i.r.reserved.some((z) => HW_RE.test(z.id)));
  if (hasOwn) {
    for (const i of geo.items) {
      for (const z of i.r.reserved) {
        if (HW_RE.test(z.id)) out.push({ id: z.id, x: f3(i.x + z.x), y: f3(i.y + z.y), w: z.w, h: z.h });
      }
    }
    return out;
  }
  // A rotated slab (e.g. iPhone landscape) turns the portrait Dynamic Island with the screen.
  if (geo.st.kind === 'slab' && geo.st._draw?.rot === -90 && geo.items.length === 1) {
    const target = deviceKit ? DV.buildTarget(deviceKit) : deviceTarget(targetId);
    const port = target?.states.find((z) => z.orient === 'portrait');
    const portState = port && (deviceKit ? DV.stateForKit(deviceKit, port.id) : DV.state(targetId, port.id));
    const m = portState?.regions?.[0];
    if (m && Math.abs(m.w - geo.H) < 0.05) {
      for (const z of m.reserved) {
        if (HW_RE.test(z.id)) out.push({ id: z.id, x: z.y, y: f3(m.w - z.x - z.w), w: z.h, h: z.w });
      }
    }
  }
  return out;
}

function flatGuidesHTML(r) {
  const s = r.safe;
  const any = s.t || s.r || s.b || s.l;
  const safe = any ? `<i class="st-safe" style="inset:${f2(s.t)}em ${f2(s.r)}em ${f2(s.b)}em ${f2(s.l)}em"></i>` : '';
  const res = r.reserved
    .filter((z) => !HW_RE.test(z.id))
    .map((z) => `<i class="st-res" style="left:${f2(z.x)}em;top:${f2(z.y)}em;width:${f2(z.w)}em;height:${f2(z.h)}em"><em>${z.id}</em></i>`)
    .join('');
  return safe + res;
}

function flatChromeHTML(geo) {
  const st = geo.st;
  const layers = st.layers;
  const out = [];
  const put = (x, y, l) => {
    if (l?.chrome) {
      out.push(`<div class="dv-chrome st-chr" style="left:${f2(x)}em;top:${f2(y)}em;right:auto;bottom:auto;width:${f2(l.w / DV.EM)}em;height:${f2(l.h / DV.EM)}em"><div class="dv-cl">${l.chrome}</div></div>`);
    }
  };
  if (layers) {
    for (const k of Object.keys(layers)) {
      const i = geo.items.find((q) => q.r.layer === k);
      if (i) put(i.x - i.r.x, i.y - i.r.y, layers[k]);
    }
  } else if (st.kind === 'slab' && st._draw?.layer && geo.items.length === 1 && Math.abs(st._draw.layer.w / DV.EM - geo.W) < 0.05) {
    put(0, 0, st._draw.layer);
  }
  return out.join('');
}

/**
 * Renders the flat screen for `(targetId, stateId)` with its true hardware outline:
 * per-corner radii, solid camera / Dynamic Island, system chrome, folding zone, and optional guides.
 * Returns `{ html, W, H, geo }`.
 */
export function renderFlatScreen(targetId, stateId, wire, opts = {}) {
  const geo = flatGeo(targetId, stateId, opts.deviceKit);
  const corners = screenCorners(targetId, stateId, opts.deviceKit);
  const fill = poseFill(targetId, stateId, wire, opts);
  const showGuides = Boolean(opts.guides || (opts.poseGuides !== false && geo.st.guides));

  const regions = geo.items.map((item) => {
    const r = item.r;
    const strip = r.role === 'strip';
    const rad = regionRadii(item, geo, corners).map((v) => `${f2(v)}em`).join(' ');
    const inner = `<div class="dv-region" data-region="${r.id}" data-role="${r.role}">${fill(r) || ''}</div>`;
    return `<div class="st-rg${strip ? ' strip' : ''}" data-r="${r.id}" style="left:${f2(item.x)}em;top:${f2(item.y)}em;width:${f2(r.w)}em;height:${f2(r.h)}em;border-radius:${rad}">${inner}${showGuides && !strip ? flatGuidesHTML(r) : ''}</div>`;
  }).join('');

  let foldHTML = '';
  if (geo.fold) {
    const fd = geo.fold;
    const zero = fd.w < 0.01 || fd.h < 0.01;
    if (zero) {
      const cls = fd.axis === 'vertical' ? 'st-fold-line v' : 'st-fold-line h';
      foldHTML = `<i class="${cls}" style="left:${f2(fd.x)}em;top:${f2(fd.y)}em;width:${fd.axis === 'vertical' ? '0' : f2(fd.w) + 'em'};height:${fd.axis === 'horizontal' ? '0' : f2(fd.h) + 'em'}"></i>`;
    } else {
      foldHTML = `<i class="st-fold${fd.axis === 'vertical' ? ' v' : ''}" style="left:${f2(fd.x)}em;top:${f2(fd.y)}em;width:${f2(fd.w)}em;height:${f2(fd.h)}em"></i>`;
    }
  }

  const hw = geo.st.kind === 'win'
    ? ''
    : hardwareMarks(targetId, stateId, geo, opts.deviceKit)
      .map((z) => `<i class="st-hw" style="left:${f2(z.x)}em;top:${f2(z.y)}em;width:${f2(z.w)}em;height:${f2(z.h)}em"></i>`)
      .join('');
  const chr = geo.st.kind === 'win' ? '' : flatChromeHTML(geo);
  const cls = `st-fl${showGuides ? ' st-guides' : ''}`;
  return {
    html: `<div class="${cls}" data-flat-target="${targetId}" data-flat-state="${stateId}" style="width:${f2(geo.W)}em;height:${f2(geo.H)}em">${regions}${foldHTML}${chr}${hw}</div>`,
    W: geo.W,
    H: geo.H,
    geo,
  };
}
