// Builds a self-contained, offline walkthrough from the same device wireframes as Layout.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { DV } from '../../kits/devices/devices.js';
import { libraryKit, screenLibrary } from '../core/library.js';
import { componentPaint } from '../core/layout-studio.js';
import { shippedLayout, specVersion } from '../core/record.js';
import { frameSize, renderFrame, resolveWire } from '../core/wire.js';
import { deviceKitsFor, resolveKit } from './component-kits.js';
import { readText } from './store.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const style = read('../../kits/devices/devices.css') + '\n' + read('../web/css/wire.css') + '\n' + read('../web/prototype.css');
const player = read('../web/prototype.js');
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
      return [[key, { ...frameSize(target, state, drew, opts), html }]];
    }));
    return { id: entry.id, name: entry.name, frames };
  });
  if (!poses.size) return null;
  const primary = record.brief.concept.primary;
  const ordered = [...poses.values()];
  if (poses.has(primary)) ordered.unshift(...ordered.splice(ordered.findIndex(({ key }) => key === primary), 1));
  const model = safeJson({ screens, poses: ordered, flows: layout.flows, journeys: pathsFrom(layout.flows, screens[0].id), em: DV.EM });
  const accent = hex(layout.appearance?.accent, '#274b67');
  const surface = hex(layout.appearance?.surface, '#eef5f9');
  const title = esc(record.title);
  const revision = specVersion(record, project.settings);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="playout-revision" content="${revision}">
<meta http-equiv="Content-Security-Policy" content="${PROTOTYPE_CSP.split('; ').slice(1).join('; ')}">
<title>${title} · ${revision}</title><style>${style}
:root{--prototype-accent:${accent};--prototype-text:${textColor(accent)};--prototype-surface:${surface}}</style></head>
<body><header><div><p>Concept prototype · ${revision}</p><h1>${title}</h1></div><div class="toolbar">
<select id="screens" aria-label="Screen"></select><select id="poses" aria-label="Device and pose"></select>
<select id="journeys" aria-label="Journey"></select><button id="zoom" type="button">Actual size</button><button id="next" type="button">Step</button><button id="play" type="button">Play</button></div></header>
<main tabindex="-1" aria-label="Device preview"><div id="frame"></div></main>
<footer><div class="toolbar"><button id="back" type="button">Back</button><span id="nextLabel" role="status"></span><span id="fixtureNote">Sample data</span></div>
<div id="actions" aria-label="Actions on this screen"></div></footer>
<script id="model" type="application/json">${model}</script><script>${player}</script></body></html>`;
}
