import { readFile } from 'node:fs/promises';
import { DV } from '../../kits/devices/devices.js';
import { INTERACTIVE } from '../core/kit-checks.js';
import { kitMotion, renderKitSpecimen } from '../core/wire.js';
import { measureHtml } from './raster.js';

const cssFile = new URL('../web/css/wire.css', import.meta.url);
export const SHORT_LABEL = 'Save';
export const LONG_LABEL = 'Save these changes';
export const platformTap = { pt: 44, dp: 48, px: 24 };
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
