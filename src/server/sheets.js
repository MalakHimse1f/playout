// The pictures a person reviews: wireframes as PNG files, contact sheets,
// and wireframes beside screenshots of the built app.

import { screenLibrary } from '../core/library.js';
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DV } from '../../kits/devices/devices.js';
import { componentPaint } from '../core/layout-studio.js';
import { frameSize, renderFrame, resolveWire } from '../core/wire.js';
import { findBrowser, htmlToPng, pngSize } from './raster.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ENT = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ENT[c]);

let styles;
async function wireStyles() {
  styles ??= Promise.all([
    readFile(path.join(root, 'kits/devices/devices.css'), 'utf8'),
    readFile(path.join(root, 'src/web/css/wire.css'), 'utf8'),
  ]).then(parts => parts.join('\n'));
  return styles;
}

const BASE = `html,body{margin:0;padding:0;background:#fff;color:#000}
body{font:13px/1.4 "Geist","Segoe UI Variable Text","Segoe UI",-apple-system,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
*{box-sizing:border-box}`;

const page = (css, body) => `<!doctype html><html><head><meta charset="utf-8"><style>${BASE}\n${css}</style></head><body>${body}</body></html>`;

async function pool(items, size, work) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await work(items[i]);
    }
  }));
  return out;
}

const safeName = s => String(s).replace(/[^a-z0-9._-]+/gi, '-');
export const wireName = (screen, target, state) => `${safeName(screen)}__${safeName(target)}__${safeName(state)}.png`;

/** What one picture is drawn from: the screen as resolved for the state and the paint it takes. Null when there is none. */
export function wireInput(layout, entry, target, state, componentKit) {
  const screen = resolveWire(entry, target, state, layout);
  if (!screen) return null;
  return { screen, opts: { ...componentPaint({ ...layout, componentKit }, target), deviceKit: layout.deviceKits?.[target]?.kit, library: screenLibrary(layout, entry, target) } };
}

const stateKey = s => (typeof s === 'string' ? s : `${s.target}/${s.state}`);

/**
 * One PNG per screen and state, drawn in the device frame: <screen>__<target>__<state>.png.
 * layout: the layout stage's output. states: [{target,state}] or ["target/state"] to draw only those;
 * a screen is drawn in the states it lists. only: file names (wireName) to draw only those pictures.
 * One point is one CSS pixel, drawn at `scale` image pixels.
 * @returns {Promise<Array<{screen,target,state,file,ok,width?,height?,error?}>>}
 */
export async function renderWires(layout, { outDir, states, only, notes = false, scale = 2, componentKit, kitLabel } = {}) {
  if (!outDir) throw new Error('renderWires needs outDir.');
  await mkdir(outDir, { recursive: true });
  const jobs = [];
  for (const entry of Array.isArray(layout?.screens) ? layout.screens : []) {
    if (!entry) continue;
    const own = (entry.states ?? []).map(stateKey);
    const wanted = states?.length ? states.map(stateKey).filter(k => own.includes(k)) : own;
    for (const key of wanted) {
      const [target, state] = key.split('/');
      if (!only || only.includes(wireName(entry.id, target, state))) jobs.push({ entry, target, state });
    }
  }
  if (!jobs.length) return [];
  findBrowser(); // fail once, clearly, when there is no browser
  const css = await wireStyles();
  return pool(jobs, 4, async ({ entry, target, state }) => {
    const result = { screen: entry.id, target, state, file: path.resolve(outDir, wireName(entry.id, target, state)) };
    try {
      const input = wireInput(layout, entry, target, state, componentKit);
      if (!input) throw new Error(`Screen "${entry.id}" has no wireframe for ${target}/${state}.`);
      const { screen } = input;
      const opts = { notes, ...input.opts };
      const size = frameSize(target, state, screen, opts);
      const width = Math.ceil(size.w * DV.EM);
      const height = Math.ceil(size.h * DV.EM) + (kitLabel ? 25 : 0);
      const caption = kitLabel ? `<div style="font:600 13px/25px system-ui;text-align:center">${esc(kitLabel)}</div>` : '';
      const html = page(`${css}\n.shot{font-size:${DV.EM}px;width:${width}px;height:${height}px;overflow:hidden}`, `<div class="shot">${caption}${renderFrame(target, state, screen, opts)}</div>`);
      const png = await htmlToPng(html, { width, height, scale, out: result.file });
      return { ...result, ok: true, width: png.width, height: png.height };
    } catch (error) {
      return { ...result, ok: false, error: error.message };
    }
  });
}

async function embed(file) {
  const [data, size] = await Promise.all([readFile(file), pngSize(file)]);
  return { src: `data:image/png;base64,${data.toString('base64')}`, ...size };
}

// "today__duo__closed.png" → the screen, then the device state in words
function describeFile(file) {
  const base = path.basename(file).replace(/\.png$/i, '');
  const [screen, target, state] = base.split('__');
  if (!state) return { title: base, sub: '' };
  let where = `${target} ${state}`;
  try {
    const s = DV.state(target, state);
    where = `${s.targetName}, ${s.label.toLowerCase()}`;
  } catch { /* a target the kit does not have */ }
  return { title: screen, sub: where };
}

const CAPTION = `.cap{display:flex;flex-direction:column;align-items:center;gap:1px;height:40px;text-align:center}
.cap b,.cap span{max-width:100%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.cap b{font-size:14px;font-weight:600;line-height:20px}
.cap span{font-size:12px;line-height:17px;color:#555}
h1{margin:0;font-size:20px;line-height:28px;font-weight:600;letter-spacing:-.01em;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}`;

/**
 * One PNG with labeled thumbnails. files: paths, or {file, label, sub}.
 * @returns {Promise<{file,width,height}>}
 */
export async function contactSheet(files, { out, title = '', columns = 3, scale = 1.5 } = {}) {
  if (!out) throw new Error('contactSheet needs an output path.');
  const list = (files ?? []).map(f => (typeof f === 'string' ? { file: f } : f)).filter(f => f?.file);
  if (!list.length) throw new Error('contactSheet needs at least one image.');
  const cols = Math.max(1, Math.min(Math.round(columns) || 3, list.length));
  const cellW = 380;
  const maxH = 480;
  const gap = 28;
  const pad = 32;
  const cells = await Promise.all(list.map(async item => {
    const img = await embed(item.file);
    const k = Math.min(cellW / img.width, maxH / img.height);
    const named = describeFile(item.file);
    return { ...img, w: Math.round(img.width * k), h: Math.round(img.height * k), title: item.label ?? named.title, sub: item.sub ?? (item.label ? '' : named.sub) };
  }));
  const rows = [];
  for (let i = 0; i < cells.length; i += cols) rows.push(cells.slice(i, i + cols));
  const rowH = rows.map(r => Math.max(...r.map(c => c.h)));
  const width = pad * 2 + cols * cellW + (cols - 1) * gap;
  const head = title ? 28 + gap : 0;
  const height = pad * 2 + head + rowH.reduce((a, h) => a + h + 8 + 40, 0) + (rows.length - 1) * gap;
  const body = rows.map((row, r) => `<div class="row">${row.map(c => `<figure><div class="img" style="height:${rowH[r]}px"><img src="${c.src}" width="${c.w}" height="${c.h}" alt=""></div><figcaption class="cap"><b>${esc(c.title)}</b><span>${esc(c.sub)}</span></figcaption></figure>`).join('')}</div>`).join('');
  const css = `${CAPTION}
.sheet{width:${width}px;padding:${pad}px;display:flex;flex-direction:column;gap:${gap}px}
.row{display:flex;gap:${gap}px}
figure{margin:0;width:${cellW}px;display:flex;flex-direction:column;gap:8px}
.img{display:flex;align-items:center;justify-content:center}
img{display:block}`;
  const png = await htmlToPng(page(css, `<div class="sheet">${title ? `<h1>${esc(title)}</h1>` : ''}${body}</div>`), { width, height, scale, out });
  return { file: png.file, width: png.width, height: png.height };
}

/**
 * The wireframe beside the app screenshot at the same height, labeled, for a reviewer.
 * @returns {Promise<{file,width,height}>}
 */
export async function compareSheet({ wire, shot, out, label = '', scale = 1 } = {}) {
  if (!wire || !shot || !out) throw new Error('compareSheet needs wire, shot and out.');
  const images = await Promise.all([embed(wire), embed(shot)]);
  const H = 960;
  const pad = 32;
  const gap = 40;
  const drawn = images.map(i => ({ ...i, h: H, w: Math.round(i.width * H / i.height) }));
  const colW = drawn.map(d => Math.max(d.w, 240));
  const width = pad * 2 + colW[0] + colW[1] + gap;
  const height = pad * 2 + (label ? 28 + 20 : 0) + 20 + 12 + H;
  const names = ['Wireframe', 'Built app'];
  const css = `${CAPTION}
.sheet{width:${width}px;padding:${pad}px}
h1{margin-bottom:20px}
.pair{display:flex;gap:${gap}px;align-items:flex-start}
figure{margin:0;display:flex;flex-direction:column;align-items:center;gap:12px}
figcaption{font-size:14px;font-weight:600;line-height:20px}
img{display:block}
figure+figure{position:relative}
figure+figure::before{content:"";position:absolute;left:${-gap / 2}px;top:0;bottom:0;border-left:1px solid #cfcfcf}`;
  const body = `<div class="sheet">${label ? `<h1>${esc(label)}</h1>` : ''}<div class="pair">${drawn.map((d, i) => `<figure style="width:${colW[i]}px"><figcaption>${names[i]}</figcaption><img src="${d.src}" width="${d.w}" height="${d.h}" alt=""></figure>`).join('')}</div></div>`;
  const png = await htmlToPng(page(css, body), { width, height, scale, out });
  return { file: png.file, width: png.width, height: png.height };
}

async function pngsIn(dir) {
  try {
    return (await readdir(dir)).filter(f => /\.png$/i.test(f)).sort();
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

/**
 * One compare PNG for every wireframe that has a screenshot of the same name, and index.html listing them.
 * @returns {Promise<{ pairs: Array<{name,wire,shot,file,ok,error?}>, missingShots: string[], missingWires: string[], index: string }>}
 */
export async function compareAll({ wiresDir, shotsDir, outDir } = {}) {
  if (!wiresDir || !shotsDir || !outDir) throw new Error('compareAll needs wiresDir, shotsDir and outDir.');
  const [pictures, shots] = await Promise.all([pngsIn(wiresDir), pngsIn(shotsDir)]);
  // The wires folder also holds a contact sheet per state, `sheet-<target>-<state>.png`: not a wireframe.
  const wires = pictures.filter(n => !n.startsWith('sheet-') || n.includes('__'));
  const shotSet = new Set(shots);
  const wireSet = new Set(wires);
  const names = wires.filter(n => shotSet.has(n));
  const missingShots = wires.filter(n => !shotSet.has(n));
  const missingWires = shots.filter(n => !wireSet.has(n));
  await mkdir(outDir, { recursive: true });
  const pairs = await pool(names, 3, async name => {
    const d = describeFile(name);
    const pair = { name, wire: path.resolve(wiresDir, name), shot: path.resolve(shotsDir, name), file: path.resolve(outDir, name) };
    try {
      await compareSheet({ wire: pair.wire, shot: pair.shot, out: pair.file, label: d.sub ? `${d.title} on ${d.sub}` : d.title });
      return { ...pair, ok: true };
    } catch (error) {
      return { ...pair, ok: false, error: error.message };
    }
  });
  const href = file => encodeURIComponent(path.basename(file));
  const figures = pairs.map(p => {
    const d = describeFile(p.name);
    return `<section><h2>${esc(d.title)} <span>${esc(d.sub)}</span></h2>${p.ok ? `<a href="${href(p.file)}"><img src="${href(p.file)}" alt="Wireframe beside the built app: ${esc(d.title)}"></a>` : `<p>This pair could not be drawn: ${esc(p.error)}</p>`}</section>`;
  }).join('\n');
  // Relative links: the page is served to visitors too, and works wherever the feature folder is.
  const from = file => path.relative(path.resolve(outDir), file).split(path.sep).map(encodeURIComponent).join('/');
  const missing = (title, list, dir) => (list.length ? `<section><h2>${title}</h2><ul>${list.map(n => `<li><a href="${esc(from(path.resolve(dir, n)))}">${esc(n)}</a></li>`).join('')}</ul></section>` : '');
  const css = `body{padding:32px;max-width:1200px;margin:0 auto}
h1{font-size:20px;font-weight:600;margin:0 0 24px}
h2{font-size:14px;font-weight:600;margin:0 0 10px}
h2 span{font-weight:400;color:#555;margin-left:6px}
section{border-top:1px solid #e6e6e6;padding:20px 0}
img{display:block;max-width:100%;max-height:80vh;height:auto}
a{color:#000}`;
  const empty = pairs.length ? '' : '<p>No wireframe has a screenshot of the same name.</p>';
  const index = path.resolve(outDir, 'index.html');
  await writeFile(index, `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Wireframes beside the app</title><style>${BASE}\n${css}</style></head><body><h1>Wireframes beside the built app</h1>${empty}${figures}${missing('Wireframes with no screenshot', missingShots, wiresDir)}${missing('Screenshots with no wireframe', missingWires, shotsDir)}</body></html>`, 'utf8');
  return { pairs, missingShots, missingWires, index };
}

// ---------- surfaces outside the app (Ask → slice → Layout) ----------

/** A surface kit whose form shows this sample text instead of the kit's own specimen. */
export function withSurfaceContent(kit, formId, content = {}) {
  const copy = structuredClone(kit);
  const form = copy.forms?.find((f) => f.id === formId);
  if (form) form.specimen = { ...(form.specimen ?? {}), title: content.title || form.specimen?.title || form.name, value: content.value ?? '', caption: content.caption ?? '', bars: [] };
  return copy;
}

export const surfaceName = (id) => `surface__${safeName(id)}.png`;

/**
 * The flat-sheet rows for surfaces: one per frame (measured), and one deliberately empty, labeled row per absent target.
 * frames: from surfaceProjection(). absent: [{ target, device, sentence }].
 */
export function surfaceSheetRows(frames = [], kits = {}, absent = []) {
  const rows = frames.map((f) => {
    const kit = kits[f.kitId]?.kit;
    const form = kit?.forms?.find((x) => x.id === f.form);
    const m = f.measured ?? {};
    return {
      id: f.id, target: f.target, form: f.form, title: form?.name ?? f.form, kit: kit?.name ?? null,
      size: m.frame ? `${m.frame.w} × ${m.frame.h} pt` : null,
      status: m.missing ? 'No frame' : m.ok ? 'Fits' : `${m.issues.length} ${m.issues.length === 1 ? 'issue' : 'issues'}`,
      issues: (m.issues ?? []).map((i) => i.text), empty: false,
    };
  });
  for (const a of absent) rows.push({ id: `absent-${a.target}`, target: a.target, form: null, title: `${a.device} · no equivalent`, kit: null, size: null, status: 'Empty by decision', issues: [], sentence: a.sentence, empty: true });
  return rows;
}

const SURFACE_CSS = `.shot{display:inline-block;padding:0}
.sf-empty-cell{display:flex;align-items:center;justify-content:center;width:100%;height:100%;border:2px dashed #999;border-radius:18px;color:#555;font:500 13px/1.3 system-ui;text-align:center;padding:12px;box-sizing:border-box}`;

/**
 * One PNG per surface frame at its native size, with the sample text it was measured with, and one labeled
 * empty PNG per absent target. `contentOf(frame)` gives the text. Returns [{ id, file, ok, width?, height?, error? }].
 */
export async function renderSurfaces({ frames = [], kits = {}, absent = [] } = {}, { outDir, scale = 2, contentOf = () => ({}), deps = {} } = {}) {
  if (!outDir) throw new Error('renderSurfaces needs outDir.');
  await mkdir(outDir, { recursive: true });
  const png = deps.htmlToPng ?? htmlToPng;
  const jobs = [
    ...frames.filter((f) => kits[f.kitId]?.kit).map((f) => ({ kind: 'frame', f })),
    ...absent.map((a) => ({ kind: 'absent', a })),
  ];
  if (!jobs.length) return [];
  if (!deps.htmlToPng) findBrowser();
  const css = deps.css ?? await readFile(path.join(root, 'src/web/css/kit-kinds.css'), 'utf8').catch(() => '');
  const { renderSurfaceForm, surfaceBounds } = await import('../../kits/surfaces/render.js');
  return pool(jobs, 4, async (job) => {
    if (job.kind === 'absent') {
      const file = path.resolve(outDir, surfaceName(`absent-${job.a.target}`));
      try {
        const html = page(`${SURFACE_CSS}`, `<div class="shot" style="width:220px;height:140px"><div class="sf-empty-cell">${esc(job.a.sentence)}</div></div>`);
        const out = await png(html, { width: 220, height: 140, scale, out: file });
        return { id: `absent-${job.a.target}`, file, ok: true, width: out.width, height: out.height };
      } catch (error) {
        return { id: `absent-${job.a.target}`, file, ok: false, error: error.message };
      }
    }
    const { f } = job;
    const file = path.resolve(outDir, surfaceName(f.id));
    try {
      const kit = withSurfaceContent(kits[f.kitId].kit, f.form, contentOf(f));
      const form = kit.forms.find((x) => x.id === f.form);
      const b = surfaceBounds(kit, form);
      const html = page(`:root{--ink:#000;--paper:#fff;--sans:system-ui,sans-serif}\n${css}\n${SURFACE_CSS}`, `<div class="shot">${renderSurfaceForm(kit, f.form, { scale: 1 })}</div>`);
      const out = await png(html, { width: Math.ceil(b.w), height: Math.ceil(b.h), scale, out: file });
      return { id: f.id, file, ok: true, width: out.width, height: out.height };
    } catch (error) {
      return { id: f.id, file, ok: false, error: error.message };
    }
  });
}
