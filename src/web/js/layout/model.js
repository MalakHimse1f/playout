// What the Layout and Spec steps read out of a layout: the target states, the wireframe a screen shows
// in each, its parts, the scenarios it covers, the screenshots of the built app, and the framed drawing.
// Drawing is wire.js's work. Its HTML string is the only HTML put into the page here; it escapes itself.

import { DV } from '/kits/devices/devices.js';
import { screenLibrary } from '/core/library.js';
import * as R from '/core/record.js';
import { arrangedWire, componentFor, componentPaint } from '/core/layout-studio.js';
import { frameSize, renderFrame, resolveWire } from '/core/wire.js';
import { api } from '../api.js';
import { libraryEntryKeys, playLibraryEntries } from '../library-entry.js';
import { h } from '../ui.js';
import { poseFill, renderFlatScreen, shortLabel, wireForPose } from './poses.js';

export const keyOf = (c) => `${c.target}/${c.state}`;

const known = (target, state) => {
  try { return DV.state(target, state); } catch { return null; }
};

/** Names and size of one target state: { key, target, state, device, label, name, points }. */
export function column({ target, state }) {
  const d = known(target, state);
  let points = '';
  try {
    const regions = DV.viewport(target, state).regions;
    const main = regions.find((r) => r.id !== 'strip' && r.role !== 'strip') ?? regions[0];
    points = `${Math.round(main.w)} × ${Math.round(main.h)}`;
  } catch { /* an unknown device has no size */ }
  const device = d?.targetName ?? target;
  const label = d ? shortLabel(target, state) : state;
  return { key: `${target}/${state}`, target, state, device, label, name: `${device} (${label})`, points, ok: Boolean(d) };
}

/** The target states the feature ships to, as columns. */
export const columns = (record, settings) => R.targetStates(record, settings ?? {}).map(column);

/**
 * What one screen of the layout shows in one state:
 * { raw (its own wireframe), wire (laid over the screen beneath when it is only a sheet or an alert),
 *   sameAs (the column it borrows from), under (the layout screen beneath) }.
 */
export function wireOf(layout, entry, col) {
  const own = entry.states.find((s) => s.target === col.target && s.state === col.state);
  const raw = arrangedWire(resolveWire(entry, col.target, col.state), layout, entry.id, col.target, col.state);
  const wire = resolveWire(entry, col.target, col.state, layout);
  const under = raw?.over ? layout.screens.find((s) => s.id === raw.over) ?? null : null;
  return { raw, wire, under, sameAs: own?.same_as ? column({ target: own.same_as.split('/')[0], state: own.same_as.split('/')[1] }) : null };
}

/** Width and height of a framed state, in em of the frame. 1em of the frame is 19.65 pt. */
export function sizeOf(col) {
  try { return frameSize(col.target, col.state, {}); } catch { return { w: 23, h: 47 }; }
}

/** The pixel size of a frame's em that makes the framed state `height` pixels tall. */
export const emFor = (col, { width = Infinity, height = Infinity }) => {
  const s = sizeOf(col);
  return Math.min(width / s.w, height / s.h);
};

/**
 * The framed wireframe as an element. `em` is the size of one frame em in px.
 * Anything that cannot be drawn says so inside a box of the same size.
 */
export function frame(layout, entry, col, em, { cls = '', guides = false } = {}) {
  const el = h(`div.lx-frame${cls ? `.${cls}` : ''}`, { style: { fontSize: `${em}px` }, attrs: { 'aria-hidden': 'true' } });
  let html = null;
  try {
    const { wire } = wireOf(layout, entry, col);
    if (wire) html = renderFrame(col.target, col.state, wire, { ...componentPaint(layout, col.target), library: screenLibrary(layout, entry, col.target), guides });
  } catch (error) {
    console.warn('wire.js:', error.message);
  }
  if (html) el.innerHTML = html; // the one HTML string: wire.js escapes the record's text itself
  else {
    const s = sizeOf(col);
    el.append(h('div.lx-nodraw', { style: { width: `${s.w}em`, height: `${s.h}em` } }, h('span', 'Not drawn')));
  }
  return el;
}

/** An empty device in this state: what a screen will be drawn into. */
export function blankFrame(col, em) {
  const el = h('div.lx-frame.blank', { style: { fontSize: `${em}px` }, attrs: { 'aria-hidden': 'true' } });
  try { el.innerHTML = renderFrame(col.target, col.state, { body: [] }); } catch { /* unknown device: nothing to draw */ }
  return el;
}

const liveFrames = new WeakMap();

/**
 * Mounts or updates a live 3D device frame in place via DV.setState so the hardware
 * folds and turns smoothly in 3D when the pose changes. Returns the .dv element.
 */
export function morphFrame(host, layout, entry, target, state, { guides = false, poseGuides = true } = {}) {
  const key = `${entry.id}/${target}/${state}`;
  const previous = liveFrames.get(host) === key ? libraryEntryKeys(host) : undefined;
  liveFrames.set(host, key);
  const res = wireForPose(layout, entry, target, state);
  const fill = poseFill(target, state, res.wire, { unused: res.unused, ...componentPaint(layout, target), library: screenLibrary(layout, entry, target) });
  const dvOpts = { guides: Boolean(guides), poseGuides };
  const existing = host.querySelector(':scope > .dv');
  if (existing) {
    try {
      const frame = DV.setState(existing, target, state, fill, dvOpts);
      playLibraryEntries(host, previous);
      return frame;
    } catch (error) {
      console.warn('DV.setState:', error.message);
    }
  }
  try {
    host.innerHTML = DV.render(target, state, fill, dvOpts);
    playLibraryEntries(host, previous);
    return host.querySelector(':scope > .dv');
  } catch (error) {
    console.warn('DV.render:', error.message);
    const s = sizeOf({ target, state });
    host.replaceChildren(h('div.lx-nodraw', { style: { width: `${s.w}em`, height: `${s.h}em` } }, h('span', 'Not drawn')));
    return null;
  }
}

/**
 * Flat screen element with the display's true outline (per-corner radii, solid camera/island,
 * system chrome, fold region, optional safe/reserved guides). Never in perspective.
 */
export function flatFrame(layout, entry, target, state, em, { cls = '', guides = false, poseGuides = true } = {}) {
  const el = h(`div.lx-flat${cls ? `.${cls}` : ''}`, { style: { fontSize: `${em}px` }, attrs: { 'aria-hidden': 'true' } });
  const res = wireForPose(layout, entry, target, state);
  try {
    const rendered = renderFlatScreen(target, state, res.wire, { guides, poseGuides, unused: res.unused, ...componentPaint(layout, target), library: screenLibrary(layout, entry, target) });
    el.innerHTML = rendered.html;
    el.dataset.w = String(rendered.W);
    el.dataset.h = String(rendered.H);
  } catch (error) {
    console.warn('flatFrame:', error.message);
  }
  return el;
}

/**
 * The parts of one wireframe, once each, with how many times each is drawn:
 * [{ id, node, name, builtWith, footing, count }].
 */
export function partsOf(layout, wire, platform) {
  if (!wire) return [];
  const listed = new Map((layout.parts ?? []).map((p) => [p.id, p]));
  const found = new Map();
  for (const part of R.wireParts(wire)) {
    const seen = found.get(part.id);
    if (seen) { seen.count += 1; continue; }
    const p = listed.get(part.id);
    const binding = layout.componentKit?.catalog.find((entry) => entry.node === part.node);
    const preferred = componentFor(layout, part, platform);
    found.set(part.id, {
      id: part.id, node: part.node, name: p?.name ?? part.id, builtWith: preferred?.builtWith ?? p?.built_with ?? binding?.built_with ?? null,
      platform: preferred ? platform : layout.componentKit?.platform, footing: preferred ? 'stated' : p?.footing ?? 'assumed', count: 1,
    });
  }
  return [...found.values()];
}

/** The scenarios of the record by id: { n (the number in the spec, or null), s, slice }. */
export function scenarioIndex(view) {
  const out = new Map();
  view.scenarios[1].forEach((s, i) => out.set(s.id, { n: i + 1, s, slice: 1 }));
  for (const s of view.scenarios[2]) if (!out.has(s.id)) out.set(s.id, { n: null, s, slice: 2 });
  return out;
}

/** What a scenario id on a screen is called, also when no choice has made it a scenario yet. */
export function scenarioOf(view, index, id) {
  const hit = index.get(id);
  if (hit) return hit;
  const d = view.decisions.find((x) => x.id === id);
  return d ? { n: null, s: { id, title: d.title, given: d.given, when: d.when, then: null }, slice: null } : { n: null, s: { id, title: id }, slice: null };
}

/** Given, When, Then of one scenario, as a block. */
export function gwt(s, cls = '') {
  const rows = [['Given', s.given], ['When', s.when], ['Then', s.then]];
  return h(`dl.lx-gwt${cls ? `.${cls}` : ''}`, rows.map(([k, v]) => [h('dt', k), h(`dd${v ? '' : '.none'}`, v || 'Not decided yet')]));
}

/** The layout screens that show a scenario. */
export const screensFor = (layout, scenarioId) => (layout?.screens ?? []).filter((s) => s.scenarios.includes(scenarioId));

// ---------- the built app ----------

const picture = (folder, screen, col) => `${folder}/${screen}__${col.target}__${col.state}.png`;

/** The screenshot of the built app and the comparison sheet for one frame, when the feature folder has them. */
export function builtOf(files, screenId, col) {
  const has = (p) => (files?.includes(p) ? p : null);
  return { shot: has(picture('shots', screenId, col)), compare: has(picture('compare', screenId, col)) };
}

/** Where the browser reads a file of the open feature. */
export const fileUrl = (state, path) => api.fileUrl(state.project.id, state.feature.id, path);

/** Whether a sentence says the spec could not be written because of the project's template. */
export const aboutTemplate = (sentence) => /spec template ".+" is missing|^Template: /.test(sentence ?? '');
/** Where the template is chosen and edited. */
export const playbookPath = (projectId) => `/p/${encodeURIComponent(projectId)}/settings/playbook`;
