// Builds a self-contained, offline walkthrough from the same device wireframes as Layout.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { DV } from '../../kits/devices/devices.js';
import { libraryKit, screenLibrary } from '../core/library.js';
import { contrast } from '../core/color.js';
import { componentPaint } from '../core/layout-studio.js';
import { approvedVisual, shippedLayout, specVersion } from '../core/record.js';
import { frameSize, renderFrame, resolveWire } from '../core/wire.js';
import { behaviorsOf, scrollRange } from '../core/behaviors.js';
import { deviceKitsFor, resolveKit } from './component-kits.js';
import { readText } from './store.js';
import { familyFor, tokenValue, typeRole } from '../web/js/visual/sample.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const style = read('../../kits/devices/devices.css') + '\n' + read('../web/css/wire.css') + '\n' + read('../web/prototype.css');
// The scroll player is Layout's own (PL-195), inlined: the prototype runs offline from one file.
const player = `${read('../web/js/layout/scroll.js').replace(/^export /gm, '')}
${read('../web/prototype.js')}`;
const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const safeJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c');
const hex = (value, fallback) => /^#[\da-f]{6}$/i.test(value ?? '') ? value : fallback;

export const PROTOTYPE_FILE = 'out/prototype.html';
export const PREVIOUS_PROTOTYPE_FILE = 'out/prototype.previous.html';
export const PROTOTYPE_CSP = "sandbox allow-scripts; default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";

export function prototypeRevision(dir) {
  const html = readText(path.join(dir, PROTOTYPE_FILE));
  return html?.match(/<meta name="playout-revision" content="([\da-f]{8})">/)?.[1]
    ?? html?.match(/<p>Concept prototype · ([\da-f]{8})<\/p>/)?.[1]
    ?? null;
}

function pathsFrom(flows, start) {
  return flows.filter((flow) => flow.from === start).map((flow) => {
    const screens = [start, flow.to];
    while (screens.length < 8) {
      const next = flows.find((item) => item.from === screens.at(-1) && !screens.includes(item.to));
      if (!next) break;
      screens.push(next.to);
    }
    return { label: flow.action, screens };
  });
}

function textColor(color) {
  const [r, g, b] = color.slice(1).match(/../g).map((channel) => {
    const n = parseInt(channel, 16) / 255;
    return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000' : '#fff';
}

// Wireframe parts painted plain white; a direction paints them its surface.
export const WHITE_PARTS = '.wf-nb,.wf-tabcap,.wf-vtabs,.wf-group,.wf-card,.wf-btn-destructive,.wf-chip,.wf-panel,.wf-image>span,.wf-custom,.wf-unknown,.wf-alert';
// Parts filled with ink that draw white text or marks on it; a direction draws those in its background, which the
// text color is held to 4.5:1 against. Selected nav buttons and primary buttons take the accent instead (prototype.css).
export const ON_INK = ['.wf-check.wf-on', '.wf-chip.wf-on', '.wf-m-done', '.wf-md-done>i'];
export const ON_INK_MARKS = ['.wf-bang::before', '.wf-bang::after', '.wf-switch.wf-on>i'];

/** The prototype's colors and type as CSS: the accepted visual direction's tokens, else the layout agent's appearance. */
export function prototypeLook(record, appearance) {
  const option = approvedVisual(record);
  if (!option) {
    const accent = hex(appearance?.accent, '#274b67');
    const surface = hex(appearance?.surface, '#eef5f9');
    return `:root{--prototype-accent:${accent};--prototype-text:${textColor(accent)};--prototype-surface:${surface}}`;
  }
  const c = (name, fallback) => hex(tokenValue(option.tokens.color, name), fallback);
  const [bg, surface, ink, accent] = [c('background', '#ffffff'), c('surface', '#ffffff'), c('text', '#000000'), c('accent', '#274b67')];
  // Black or white, whichever has more contrast on the accent.
  const onAccent = contrast(accent, '#ffffff') >= contrast(accent, '#000000') ? '#ffffff' : '#000000';
  const mix = (share) => `color-mix(in srgb,${ink} ${share}%,${bg})`;
  const [body, title] = [typeRole(option, 'body'), typeRole(option, 'title')];
  const pt = (n) => `calc(${Number(n)} * var(--wp))`;
  const family = (role, target) => `'${familyFor(role, target).replace(/[^\w .-]/g, '')}',system-ui,sans-serif`;
  // A frame names its target, so each target gets its own families; the first family covers any other.
  const fonts = (target) => {
    const at = target ? `[data-dv-target="${target.replace(/[^\w-]/g, '')}"] ` : '';
    return `${at}:is(.wf,.lbc){--wf-sans:${family(body, target)}}${at}.wf .wf-largetitle,${at}.wf .wf-navtitle{font-family:${family(title, target)}}`;
  };
  const targets = [...new Set(option.tokens.type.flatMap((t) => t.font.map((f) => f.target)))];
  return `:root{--prototype-accent:${accent};--prototype-text:${onAccent};--prototype-surface:${surface}}`
    + `.wf,.lbc{--ink:${ink};--t2:${mix(70)};--t3:${mix(50)};--hair:${mix(12)};--bd:${mix(24)};--wire:${mix(16)};--f1:${bg};--f2:${surface};--bg:${surface}}`
    + `.wf :where(${WHITE_PARTS}),.wf .wf-segi.wf-on{background:${surface}}.wf .wf-arrow-fill{fill:${surface}}`
    + `${ON_INK.map((x) => `.wf ${x}`).join(',')}{color:${bg}}${ON_INK_MARKS.map((x) => `.wf ${x}`).join(',')}{background:${bg}}`
    + `.wf{font-size:${pt(body.size)};line-height:${Number((body.line / body.size).toFixed(3))};font-weight:${Number(body.weight)}}`
    + `.wf .wf-largetitle{font-size:${pt(title.size)};line-height:${pt(title.line)};font-weight:${Number(title.weight)}}`
    + [null, ...targets].map(fonts).join('');
}

export function renderPrototype(record, project) {
  const drawing = shippedLayout(record, project.settings);
  if (!drawing?.screens.length) return null;
  const kit = resolveKit(project, record);
  const devices = deviceKitsFor(project, record);
  const layout = {
    ...drawing,
    libraryKit: libraryKit(kit),
    appComponents: project.settings.layoutComponents,
    componentKit: kit?.status === 'legacy' ? undefined : kit?.kit,
  };
  const poses = new Map();
  const screens = layout.screens.map((entry) => {
    const flows = layout.flows.filter(({ from, part }) => from === entry.id && part);
    const frames = Object.fromEntries(entry.states.flatMap(({ target, state }) => {
      const wire = resolveWire(entry, target, state, layout);
      if (!wire) return [];
      const deviceKit = devices[target]?.kit;
      const config = deviceKit ? DV.stateForKit(deviceKit, state) : DV.state(target, state);
      const key = `${target}/${state}`;
      poses.set(key, { key, label: `${config.targetName} · ${config.label}` });
      const opts = { ...componentPaint(layout, target), deviceKit, library: screenLibrary(layout, entry, target) };
      const drew = { ...wire, studioTaps: flows.map(({ part }) => part) };
      const html = renderFrame(target, state, drew, opts);
      const moves = behaviorsOf(wire);
      return [[key, { ...frameSize(target, state, drew, opts), html, ...(moves.length ? { scroll: scrollRange(moves) } : {}) }]];
    }));
    return { id: entry.id, name: entry.name, frames };
  });
  if (!poses.size) return null;
  const primary = record.brief.concept.primary;
  const ordered = [...poses.values()];
  if (poses.has(primary)) ordered.unshift(...ordered.splice(ordered.findIndex(({ key }) => key === primary), 1));
  const model = safeJson({ screens, poses: ordered, flows: layout.flows, journeys: pathsFrom(layout.flows, screens[0].id), em: DV.EM });
  const title = esc(record.title);
  const revision = specVersion(record, project.settings);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="playout-revision" content="${revision}">
<meta http-equiv="Content-Security-Policy" content="${PROTOTYPE_CSP.split('; ').slice(1).join('; ')}">
<title>${title} · ${revision}</title><style>${style}
${prototypeLook(record, layout.appearance)}</style></head>
<body><header><div><p>Concept prototype · ${revision}</p><h1>${title}</h1></div><div class="toolbar">
<select id="screens" aria-label="Screen"></select><select id="poses" aria-label="Device and pose"></select>
<select id="journeys" aria-label="Journey"></select><button id="zoom" type="button">Actual size</button><button id="next" type="button">Step</button><button id="play" type="button">Play</button></div></header>
<main tabindex="-1" aria-label="Device preview"><div id="frame"></div></main>
<footer><div class="toolbar"><button id="back" type="button">Back</button><span id="nextLabel" role="status"></span><span id="fixtureNote">Sample data</span>
<label id="scrollBox" hidden title="Scroll the device to play how its parts move">Scroll <input id="scroll" type="range" min="0" max="320" step="1" value="0"></label></div>
<div id="actions" aria-label="Actions on this screen"></div></footer>
<script id="model" type="application/json">${model}</script><script>${player}</script></body></html>`;
}
