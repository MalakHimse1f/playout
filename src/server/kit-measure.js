import { readFile } from 'node:fs/promises';
import { DV } from '../../kits/devices/devices.js';
import { renderSurfaceForm, surfaceBounds, surfaceFact } from '../../kits/surfaces/render.js';
import { INTERACTIVE, PLATFORM_TAP, resolvePresetSettings } from '../core/kit-checks.js';
import { simulatePlaybookTrial } from '../core/playbook-policy.js';
import { kitMotion, renderKitSpecimen } from '../core/wire.js';
import { measureHtml } from './raster.js';

const cssFile = new URL('../web/css/wire.css', import.meta.url);
const devicesCssFile = new URL('../../kits/devices/devices.css', import.meta.url);
export const SHORT_LABEL = 'Save';
export const LONG_LABEL = 'Save these changes';
export const platformTap = PLATFORM_TAP;
const platformText = { pt: 13, dp: 12, px: 12 };
const supported = { ios: ['iphone', 'duo', 'ipad'], android: ['android-fold'], web: ['web'], mac: ['mac'], windows: ['windows'], desktop: ['web', 'windows'] };

export function kitRegions(kit, settings) {
  const wanted = (settings.targets ?? []).flatMap((pick) => {
    const target = DV.targets.find((t) => t.id === (pick.id ?? pick));
    if (!target) return [{ target: pick.id ?? pick, state: pick.states?.[0] ?? 'unknown' }];
    if (!supported[kit.platform]?.includes(target.id)) return [];
    return (pick.states ?? target.states.slice(0, 1).map((s) => s.id)).map((state) => ({ target: target.id, state }));
  });
  const unit = { ios: 'pt', android: 'dp', web: 'px', mac: 'pt', windows: 'px', desktop: 'px' }[kit.platform];
  // Regions that hold screen content in wire.js place(): skip system chrome rails (iPhone Duo vertical
  // strip, compact icon-only nav rails under 160 wide) and the other app's half in Split View.
  const contentRegion = (region, all) => region.unit === unit
    && region.role !== 'strip'
    && !(region.id === 'left' && all.some((other) => other.id === 'strip-left'))
    && !((region.id === 'sidebar' || region.id === 'nav') && region.w < 160);
  const regions = ({ target, state }) => {
    try {
      const all = DV.viewport(target, state).regions;
      return all.filter((region) => contentRegion(region, all)).map((region) => ({ ...region, target, state }));
    } catch { return [{ target, state }]; }
  };
  const applicable = wanted.flatMap(regions);
  if (applicable.length) return applicable;
  const device = DV.targets.find((t) => t.id === supported[kit.platform]?.[0])
    ?? DV.targets.find((t) => DV.viewport(t.id, t.states[0].id).regions.some((region) => region.unit === unit));
  return device ? regions({ target: device.id, state: device.states[0].id }) : [];
}

// This function runs in the fixture page. Its only inputs are escaped specimen HTML and validated numbers.
function measure(fixtures) {
  const style = [], moves = [], sizing = [];
  function overflow(element, range) {
    for (let box = element; box && !box.classList.contains('fixture'); box = box.parentElement) {
      const b = box.getBoundingClientRect(), css = getComputedStyle(box);
      if ((css.overflowX !== 'visible' && (range.left < b.left - 1 || range.right > b.right + 1))
        || (css.overflowY !== 'visible' && (range.top < b.top - 1 || range.bottom > b.bottom + 1))) return true;
    }
    return false;
  }
  function labelBounds(element, label) {
    const walk = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const words = [];
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      if (node.textContent !== label) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      words.push({ element: node.parentElement, rect: range.getBoundingClientRect(), lines: range.getClientRects().length });
    }
    return words;
  }
  const px = (n) => Math.round(n * 10) / 10;
  for (const [i, f] of fixtures.entries()) {
    const host = document.getElementById(`fixture-${i}`);
    const el = host.querySelector('.wf-kit-part');
    if (!el) { style.push(`${f.title}: primitive did not render.`); continue; }
    const box = el.getBoundingClientRect(), pane = host.getBoundingClientRect();
    const labels = labelBounds(el, f.label);
    const clipped = labels.some(({ element, rect, lines }) => overflow(element, rect) || rect.left < box.left - 1
      || rect.right > box.right + 1 || rect.top < box.top - 1 || rect.bottom > box.bottom + 1 || (!f.wrap && lines > 1));
    const small = labels.length ? Math.min(...labels.map(({ element }) => parseFloat(getComputedStyle(element).fontSize))) : null;
    if (f.thumbnail) {
      if (clipped || (small !== null && small * .62 < 8)) style.push(`${f.title}: thumbnail label ${clipped ? 'clips' : `is ${px(small * .62)} CSS px; needs 8 CSS px`}.`);
      continue;
    }
    if (box.width + 0.5 < f.w || box.height + 0.5 < f.h) sizing.push(`${f.title}: measured ${px(box.width)} × ${px(box.height)} ${f.unit}; needs ${f.w} × ${f.h} ${f.unit}.`);
    if (box.left < pane.left - 1 || box.right > pane.right + 1 || box.bottom > pane.bottom + 1) sizing.push(`${f.title}: part does not fit in the ${px(pane.width)} × ${px(pane.height)} ${f.unit} pane.`);
    if (clipped) sizing.push(`${f.title}: “${f.label}” clips or wraps outside its declared behavior.`);
    if (small !== null && small + .1 < f.text) sizing.push(`${f.title}: label is ${px(small)} ${f.unit}; needs ${f.text} ${f.unit}.`);
    if (f.motion) {
      const { from, to, duration } = f.motion;
      const animation = el.animate([{ width: `${from}px` }, { width: `${to}px` }], { duration, easing: 'linear', fill: 'both' });
      animation.pause();
      for (const sample of [0, .25, .5, .75, 1]) {
        animation.currentTime = duration * sample;
        const b = el.getBoundingClientRect(), expected = from + (to - from) * sample;
        if (el !== host.querySelector('.wf-kit-part') || ![b.width, b.height, b.x, b.y].every(Number.isFinite)
          || Math.abs(b.width - expected) > 1 || b.right > pane.right + 1 || b.left < pane.left - 1) {
          moves.push(`${f.title} at ${sample * 100}%: width ${px(b.width)} ${f.unit}; expected ${px(expected)} ${f.unit} inside the pane.`);
        }
      }
      animation.cancel();
    }
  }
  document.body.textContent = '';
  const report = document.createElement('pre');
  report.id = 'report';
  report.textContent = encodeURIComponent(JSON.stringify({ style, moves, sizing }));
  document.body.append(report);
}

function pane(region) {
  const { w, h, safe, reserved } = region;
  const usable = { ...safe };
  for (const box of reserved) {
    if (box.y <= safe.t) usable.t = Math.max(usable.t, box.y + box.h);
    if (box.y + box.h >= h - safe.b) usable.b = Math.max(usable.b, h - box.y);
    if (box.x <= safe.l) usable.l = Math.max(usable.l, box.x + box.w);
    if (box.x + box.w >= w - safe.r) usable.r = Math.max(usable.r, w - box.x);
  }
  return { width: w - usable.l - usable.r - 32, height: h - usable.t - usable.b - 32 };
}

export async function measureKit(kit, regions) {
  if (!regions.length) throw new Error('There are no applicable device fixtures.');
  const css = await readFile(cssFile, 'utf8');
  const fact = (id) => kit.facts[id]?.v;
  const fixtures = [];
  const html = [];
  function add(part, state, region, label, thumbnail = false) {
    const { unit, target } = region;
    const { width, height } = thumbnail ? { width: 328, height: 420 } : pane(region);
    const tap = INTERACTIVE.has(part.node) ? Math.max(fact(kit.minimum.tap), platformTap[unit]) : 0;
    const motion = state === 'rest' && label === SHORT_LABEL && !thumbnail ? kitMotion(kit, part) : null;
    fixtures.push({
      title: `${part.name} · ${thumbnail ? 'thumbnail' : `${target}/${region.state}/${region.id}`} · ${state}`, label, unit, thumbnail,
      w: Math.max(fact(part.size.w), tap), h: Math.max(fact(part.size.h), tap), text: Math.max(fact(kit.minimum.text), platformText[unit]),
      wrap: !!part.drawing.wrap, motion,
    });
    html.push(`<div class="fixture" id="fixture-${fixtures.length - 1}" style="width:${width}px;height:${height}px">${renderKitSpecimen(kit, part, { state, label })}</div>`);
  }
  for (const part of kit.catalog) {
    for (const state of part.drawing.states) {
      add(part, state, regions[0], SHORT_LABEL, true);
      for (const region of regions) {
        add(part, state, region, SHORT_LABEL);
        add(part, state, region, LONG_LABEL);
      }
    }
  }
  const input = JSON.stringify(fixtures).replaceAll('<', '\\u003c');
  const page = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'"><style>*{box-sizing:border-box}${css}.fixture{position:relative;overflow:hidden}.fixture>.wf{position:static}</style><body>${html.join('')}<script>(${measure})(${input})</script></body>`;
  return { ...await readMeasurement(page), fixtures: fixtures.length };
}

export async function readMeasurement(page) {
  const dom = await measureHtml(page);
  const report = /<pre id="report">([^<]+)<\/pre>/.exec(dom)?.[1];
  if (!report) throw new Error('Chrome did not return a fixture measurement.');
  return JSON.parse(decodeURIComponent(report));
}

// Browser-side measurement for declarative device kits (equal scale, regions, safe areas, reduced-motion endpoints).
function measureDevices(fixtures) {
  const style = [], moves = [], sizing = [];
  const px = (n) => Math.round(n * 10) / 10;
  for (const [i, f] of fixtures.entries()) {
    const host = document.getElementById(`dev-fixture-${i}`);
    const root = host?.querySelector('.dv');
    if (!root) { style.push(`${f.title}: device frame did not render.`); continue; }
    const rb = root.getBoundingClientRect();
    if (![rb.width, rb.height].every((n) => Number.isFinite(n) && n > 10)) {
      sizing.push(`${f.title}: frame collapsed to ${px(rb.width)} x ${px(rb.height)} px.`);
      continue;
    }
    const regions = [...root.querySelectorAll('.dv-region')];
    if (regions.length < f.regionCount) {
      sizing.push(`${f.title}: expected ${f.regionCount} regions, rendered ${regions.length}.`);
    }
    for (const region of regions) {
      const box = region.getBoundingClientRect();
      if (![box.width, box.height, box.left, box.top].every(Number.isFinite) || box.width < 1 || box.height < 1) {
        sizing.push(`${f.title} (${region.dataset.region}): region has degenerate geometry.`);
      }
      if (f.checkOverflow && (box.left < rb.left - 4 || box.right > rb.right + 4 || box.top < rb.top - 4 || box.bottom > rb.bottom + 4)) {
        sizing.push(`${f.title} (${region.dataset.region}): region overflows device frame bounds.`);
      }
    }
    if (f.endpoint && (!Number.isFinite(rb.width) || !Number.isFinite(rb.height))) {
      moves.push(`${f.title}: reduced-motion endpoint produced non-finite bounds.`);
    }
  }
  document.body.textContent = '';
  const report = document.createElement('pre');
  report.id = 'report';
  report.textContent = encodeURIComponent(JSON.stringify({ style, moves, sizing }));
  document.body.append(report);
}

export async function measureDeviceKit(kit) {
  const states = Array.isArray(kit?.states) ? kit.states : [];
  if (!states.length) throw new Error('The device kit has no states to measure.');
  const css = await readFile(devicesCssFile, 'utf8');
  const motionStates = new Set(Array.isArray(kit?.motion?.states) ? kit.motion.states : []);
  const fixtures = [];
  const html = [];
  const fill = (region) => `<div style="width:100%;height:100%;font-size:13px">${region.id}</div>`;
  for (const state of states) {
    const rendered = DV.renderKit(kit, state.id, fill, { guides: true });
    fixtures.push({
      title: `${kit.name} · ${state.label}`,
      state: state.id,
      regionCount: state.regions?.length ?? 0,
      checkOverflow: kit.kind !== 'fold',
      endpoint: motionStates.has(state.id),
    });
    html.push(`<div class="dev-fixture" id="dev-fixture-${fixtures.length - 1}" style="font-size:10px;display:inline-block;margin:8px">${rendered}</div>`);
  }
  const input = JSON.stringify(fixtures).replaceAll('<', '\\u003c');
  const page = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'"><style>*{box-sizing:border-box}*,*::before,*::after{animation:none!important;transition:none!important}${css}</style><body>${html.join('')}<script>(${measureDevices})(${input})</script></body>`;
  return { ...await readMeasurement(page), fixtures: fixtures.length };
}

// Browser-side measurement for surface kits (native bounds, tap zones, thumbnail legibility).
function measureSurfaces(fixtures) {
  const style = [], moves = [], sizing = [];
  const px = (n) => Math.round(n * 10) / 10;
  for (const [i, f] of fixtures.entries()) {
    const host = document.getElementById(`sf-fixture-${i}`);
    const frame = host?.querySelector('.sf-frame');
    if (!frame) { style.push(`${f.title}: surface frame did not render.`); continue; }
    const box = frame.getBoundingClientRect();
    const label = frame.querySelector('.sf-label');
    if (f.thumbnail) {
      if (label) {
        const font = parseFloat(getComputedStyle(label).fontSize) * f.scale;
        const lb = label.getBoundingClientRect();
        if (font + 0.1 < 8) style.push(`${f.title}: thumbnail label is ${px(font)} CSS px; needs 8 CSS px.`);
        if (lb.right > box.right + 1 || lb.bottom > box.bottom + 1) style.push(`${f.title}: thumbnail label clips outside the frame.`);
      }
      continue;
    }
    if (Math.abs(box.width - f.w) > 1.5 || Math.abs(box.height - f.h) > 1.5) {
      sizing.push(`${f.title}: measured ${px(box.width)} x ${px(box.height)} ${f.unit}; expected ${f.w} x ${f.h} ${f.unit}.`);
    }
    if (label) {
      const lb = label.getBoundingClientRect();
      const font = parseFloat(getComputedStyle(label).fontSize);
      if (font + 0.1 < f.minText) sizing.push(`${f.title}: label is ${px(font)} ${f.unit}; needs ${f.minText} ${f.unit}.`);
      if (lb.right > box.right + 1 || lb.bottom > box.bottom + 1) sizing.push(`${f.title}: label clips outside the surface frame.`);
    }
    for (const zone of frame.querySelectorAll('.sf-zone-box')) {
      const zb = zone.getBoundingClientRect();
      const action = zone.dataset.zoneAction;
      if (zb.left < box.left - 1 || zb.top < box.top - 1 || zb.right > box.right + 1 || zb.bottom > box.bottom + 1) {
        sizing.push(`${f.title} (${zone.dataset.zoneId}): interactive zone overflows frame.`);
      }
      if (action !== 'none' && (zb.width + 0.5 < f.minTap || zb.height + 0.5 < f.minTap)) {
        sizing.push(`${f.title} (${zone.dataset.zoneId}): tap zone is ${px(zb.width)} x ${px(zb.height)} ${f.unit}; needs ${f.minTap} ${f.unit}.`);
      }
    }
  }
  document.body.textContent = '';
  const report = document.createElement('pre');
  report.id = 'report';
  report.textContent = encodeURIComponent(JSON.stringify({ style, moves, sizing }));
  document.body.append(report);
}

const SURFACE_MEASURE_CSS = `
*{box-sizing:border-box}
.sf-wrap{position:relative;display:inline-block;overflow:hidden}
.sf-frame{position:relative;box-shadow:inset 0 0 0 2px #222;background:#fff;color:#141414;font:13px/1.3 system-ui,sans-serif;overflow:hidden}
.sf-safe{position:relative;width:100%;height:100%;display:flex;flex-direction:column;justify-content:space-between;gap:4px}
.sf-head{display:flex;align-items:center;justify-content:space-between;gap:4px}
.sf-compact{display:flex;align-items:center;justify-content:space-between;gap:6px;height:100%}
.sf-label{font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sf-val{font-size:24px;font-weight:650;line-height:1.1}
.sf-val-sm{font-size:13px;font-weight:600;white-space:nowrap}
.sf-cap{font-size:11px;color:#555;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sf-bars{display:flex;align-items:flex-end;gap:3px;height:24px}
.sf-bars i{flex:1;background:#666;border-radius:2px}
.sf-zone-box{position:absolute;pointer-events:none}
`;

export async function measureSurfaceKit(kit) {
  const forms = Array.isArray(kit?.forms) ? kit.forms : [];
  if (!forms.length) throw new Error('The surface kit has no forms to measure.');
  const minTap = surfaceFact(kit, kit?.minimum?.tap) ?? 44;
  const minText = surfaceFact(kit, kit?.minimum?.text) ?? 13;
  const fixtures = [];
  const html = [];
  for (const form of forms) {
    const b = surfaceBounds(kit, form);
    for (const state of form.states ?? ['default']) {
      fixtures.push({
        title: `${form.name} · ${state}`,
        w: b.w, h: b.h, unit: kit.unit, minTap, minText, scale: 1, thumbnail: false,
      });
      html.push(`<div class="sf-fixture" id="sf-fixture-${fixtures.length - 1}">${renderSurfaceForm(kit, form.id, { state, scale: 1 })}</div>`);
    }
    fixtures.push({
      title: `${form.name} · thumbnail`,
      w: b.w, h: b.h, unit: kit.unit, minTap, minText, scale: 0.62, thumbnail: true,
    });
    html.push(`<div class="sf-fixture" id="sf-fixture-${fixtures.length - 1}">${renderSurfaceForm(kit, form.id, { state: 'default', scale: 0.62, thumbnail: true })}</div>`);
  }
  const input = JSON.stringify(fixtures).replaceAll('<', '\\u003c');
  const page = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'"><style>${SURFACE_MEASURE_CSS}</style><body>${html.join('')}<script>(${measureSurfaces})(${input})</script></body>`;
  return { ...await readMeasurement(page), fixtures: fixtures.length };
}

const SAMPLE_SLICE = {
  v: 1,
  id: 'sample-slice',
  title: 'Workout summary',
  created: '2026-12-01T10:00:00Z',
  updated: '2026-12-01T12:00:00Z',
  brief: { text: 'Show weekly workouts and allow quick logging.', size: 'feature' },
  stage: {
    ground: { stack: [], navigation: { pattern: 'TabView', footing: 'stated' }, catalog: [], conventions: [], risks: [], footing_line: 'Sample slice for preset comparison.' },
    facts: { facts: [{ id: 'audience', kind: 'audience', q: 'Who is this for?', proposed: 'lifters', answers: [{ id: 'lifters', label: 'Regular lifters', effects: [] }] }] },
    decisions: {
      decisions: [{
        id: 'summary-view', title: 'Weekly summary view', kind: 'screen', must: true,
        given: 'A lifter opens the app', when: 'they open Summary',
        options: [
          { id: 'bars', label: 'Weekly bar chart', then: 'Show seven daily bars and total workouts.', cost: { n: 4, lo: 3, hi: 5 }, thin: true, states: [{ s: 'empty', text: 'Show empty state' }, { s: 'error', text: 'Show retry banner' }], flags: [], effects: [] },
          { id: 'full', label: 'Detailed breakdown', then: 'Show bars, streaks and exercise history.', cost: { n: 6, lo: 5, hi: 8 }, thin: false, states: [{ s: 'empty', text: 'Show empty state' }, { s: 'error', text: 'Show retry banner' }], flags: [], effects: [] },
        ],
      }],
      settled: [],
    },
    layout: { fixture: { today: '2026-12-03', weekday: 'Thursday' }, screens: [{ id: 'summary', title: 'Summary', route: '/summary', scenarios: ['summary-view'], states: [{ target: 'iphone', state: 'portrait', screen: { body: [] } }] }], parts: [] },
  },
  facts: { audience: { answer: 'lifters', by: 'Morgan', at: '2026-12-01T11:00:00Z', state: 'confirmed' } },
  choices: { 'summary-view': { option: 'bars', by: 'Lane', at: '2026-12-01T11:10:00Z' } },
  slice: {}, thin: {}, prices: {}, signoffs: [], exceptions: [],
  extra: { decisions: [], options: {} }, comments: [], handoff: null, orders: {}, runs: [],
};

/** Pure simulator for rule preset kits: compares saved/built-in settings vs candidate preset on real or sample slices. */
export function simulatePresetKit(kit, { records = [], baseSettings = {}, selectedId = null } = {}) {
  const proposedSettings = resolvePresetSettings(kit, baseSettings);
  const usable = Array.isArray(records) ? records.filter((r) => r?.stage?.decisions) : [];
  const sampleFallback = usable.length === 0;
  const pool = sampleFallback ? [SAMPLE_SLICE] : usable;
  const trial = simulatePlaybookTrial(pool, baseSettings, proposedSettings, { selectedId });
  const problems = [];
  if (!trial.validation.ok) {
    for (const err of trial.validation.errors) problems.push(`${err.path}: ${err.msg}`);
  }
  if (!trial.selected) {
    problems.push('Could not evaluate a slice under this preset.');
  } else if (trial.selected.proposed.spec.startsWith('Spec preview unavailable:')) {
    problems.push(trial.selected.proposed.spec);
  }
  return {
    ok: problems.length === 0,
    problems,
    sampleFallback,
    proposedSettings,
    trial,
  };
}
