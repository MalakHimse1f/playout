// Ask to change a concept (PL-184): one agent run reworks one concept's screens and spec.md in place, with the drawing
// workers' prompt and checks (guidance/stages/draw.md, drawProblems), and bumps concept.json's revision. The files of
// the revision before are kept in concepts/<n>/previous/, so Undo puts them back. Other concepts are never read or
// written. A change that fails writes nothing.
//
// Which elements a change touches is known before the agent starts: the element the person picked on the canvas,
// plus every data-el id whose words all appear in the request ("make today's balance bigger" names balance-today).
// The job's request carries them, so the canvas marks them while it runs.
import fs from 'node:fs';
import path from 'node:path';

import { AUTOPILOT_SHAPES, drawProblems, elementIds } from '../core/autopilot.js';
import { conceptOf } from '../core/concept.js';
import { autopilotDir, deviceSize } from './autopilot.js';
import { inside } from './concepts.js';
import { block, guide, steering } from './prompt.js';
import { askForShape, emit, recordRun, routeFor, summary, useCore } from './stage.js';
import { readJson, writeFileAtomic, writeJson, writeTarget } from './store.js';

const N = /^[1-3]$/;
const SCREEN = /^[a-z0-9][a-z0-9-]*$/i;

const words = (text) => new Set(String(text).toLowerCase().replace(/[’']s\b/g, '').split(/[^a-z0-9]+/)
  .filter(Boolean).map((w) => (w.length > 3 ? w.replace(/s$/, '') : w)));

/**
 * The data-el ids a change touches, known before the agent starts: the picked one, and every id whose words all
 * appear in the request. ponytail: word match, so "the header" does not find "top-bar"; the picked element covers it.
 */
export function affectedElements(change, ids, picked) {
  const said = words(change);
  const named = ids.filter((id) => { const parts = [...words(id.replace(/-/g, ' '))]; return parts.length && parts.every((w) => said.has(w)); });
  return [...new Set([...(ids.includes(picked) ? [picked] : []), ...named])];
}

/** One concept's folder, its concept.json and its screens on disk; null when there is no such concept or it reaches outside. */
export function conceptFolder(projectDir, featureId, n) {
  if (!N.test(String(n))) return null;
  const root = path.join(autopilotDir(projectDir, featureId), 'concepts');
  const folder = path.join(root, String(n));
  if (!inside(root, folder)) return null;
  const concept = readJson(path.join(folder, 'concept.json'), null);
  if (!concept || !Array.isArray(concept.screens)) return null;
  const screens = concept.screens.filter((s) => SCREEN.test(s?.id ?? '')).map((s) => ({ id: s.id, title: String(s.title ?? s.id) }));
  const html = (id) => { try { return fs.readFileSync(path.join(folder, 'screens', `${id}.html`), 'utf8'); } catch { return ''; } };
  return { folder, concept, screens: screens.map((s) => ({ ...s, html: html(s.id) })) };
}

/** What the job starts from: the concept, and the elements it will mark. Null when the concept is not there. */
export function planChange(projectDir, featureId, n, change, picked) {
  const found = conceptFolder(projectDir, featureId, n);
  if (!found) return null;
  const ids = found.screens.flatMap((s) => elementIds(s.html));
  return { n: Number(n), name: found.concept.name, els: affectedElements(change, ids, picked) };
}

const PARTS = ['screens', 'spec.md', 'concept.json']; // concept.json last: the new revision shows once the rest is in
const NEXT = '.next';

/** Writes inside one concept's folder only, through no link (PL-205). Throws a StoreError otherwise. */
const writerFor = (projectDir, featureId, folder) => (file) => writeTarget(autopilotDir(projectDir, featureId), path.join(folder, file));
const guard = (at) => { for (const dir of ['screens', 'previous', NEXT]) at(path.join(dir, '-')); };

/**
 * Writes a change all-or-nothing (PL-203): the new revision is written whole to .next/ inside the concept first, so a
 * failed write leaves the concept as it was; then each part is swapped in by rename, the part it replaces going to
 * previous/ for Undo. ponytail: per-part renames, so a crash between two of them leaves a mix that Undo puts back.
 */
function writeChange(at, screens, spec, concept) {
  const folder = path.dirname(at('concept.json'));
  const next = at(NEXT);
  try {
    fs.rmSync(next, { recursive: true, force: true });
    fs.mkdirSync(next);
    for (const part of PARTS) if (fs.existsSync(path.join(folder, part))) fs.cpSync(path.join(folder, part), at(path.join(NEXT, part)), { recursive: true });
    for (const [id, html] of screens) writeFileAtomic(at(path.join(NEXT, 'screens', `${id}.html`)), html);
    writeFileAtomic(at(path.join(NEXT, 'spec.md')), spec);
    writeJson(at(path.join(NEXT, 'concept.json')), concept);
  } catch (error) {
    fs.rmSync(next, { recursive: true, force: true });
    throw error;
  }
  fs.rmSync(at('previous'), { recursive: true, force: true });
  fs.mkdirSync(at('previous'));
  for (const part of PARTS) {
    if (fs.existsSync(path.join(folder, part))) fs.renameSync(path.join(folder, part), at(path.join('previous', part)));
    if (fs.existsSync(path.join(next, part))) fs.renameSync(path.join(next, part), at(part));
  }
  fs.rmSync(next, { recursive: true, force: true });
}

/** Runs the change as one agent call. Writes only inside concepts/<n>/, and only when the reply passes the checks. */
export async function changeConcept(ctx, { n, change, els }) {
  const started = Date.now();
  const found = conceptFolder(ctx.projectDir, ctx.featureId, n);
  if (!found) return { ok: false, error: 'The change did not apply: that concept is not there.' };
  const { folder, concept, screens } = found;
  const at = writerFor(ctx.projectDir, ctx.featureId, folder);
  try { guard(at); } catch (refused) { return { ok: false, error: `The change did not apply: ${refused.message}` }; }
  const core = await useCore(ctx);
  const route = routeFor(ctx, 'visual');
  emit(ctx, 'stage-start', 'change', `${route.provider} ${route.model ?? ''} ${route.effort ?? ''}`.trim());
  ctx.onEvent?.({ type: 'status', stage: 'change', text: `Reworking ${concept.name}${els.length ? `: ${els.join(', ')}` : ''}` });
  const ask = await askForShape(ctx, {
    label: `change ${n}`, route, system: `${steering()}\n\n${guide('stages/draw.md')}`, shape: AUTOPILOT_SHAPES.draw,
    check: (value) => drawProblems(value, screens),
    prompt: [
      block('Brief', ctx.record.brief.text),
      block('Concept', { name: concept.name, pitch: concept.pitch, wedge: concept.wedge, direction: concept.direction, screens: screens.map(({ id, title }) => ({ id, title })) }),
      block('device', deviceSize(conceptOf(ctx.record)?.primary ?? 'iphone/portrait')),
      block('change', change),
      block('elements it names', els),
      ...screens.map((s) => block(`current screen ${s.id}`, s.html)),
      block('current spec', fs.existsSync(path.join(folder, 'spec.md')) ? fs.readFileSync(path.join(folder, 'spec.md'), 'utf8') : ''),
      block('output shape', core.describe(AUTOPILOT_SHAPES.draw)),
    ].join('\n\n'),
  });
  const stopped = Boolean(ctx.signal?.aborted);
  let error = stopped ? null : ask.ok ? null : `The change did not apply: ${ask.errors.at(-1) ?? 'no reply'}. ${concept.name} is as it was.`;
  if (ask.ok && !stopped) {
    try {
      writeChange(at, ask.value.screens.filter((screen) => screens.some((s) => s.id === screen.id)).map((s) => [s.id, s.html]),
        `${ask.value.spec.trim()}\n`, { ...concept, revision: (Number(concept.revision) || 1) + 1 });
    } catch (failed) {
      error = `The change did not apply: ${failed.message} ${concept.name} is as it was.`;
    }
  }
  const entry = recordRun(ctx, { stage: 'change', started, asks: [ask], ok: !stopped && !error, errors: error ? [error] : [] });
  emit(ctx, 'stage-end', 'change', summary(entry));
  if (stopped) return { ok: false, error: `Stopped. ${concept.name} is as it was.` };
  if (error) return { ok: false, error };
  return { ok: true, result: { n, revision: (Number(concept.revision) || 1) + 1, els } };
}

/** Undo: puts back the files of the revision before the last change. Returns the revision now on disk, or null. */
export function undoChange(projectDir, featureId, n) {
  const found = conceptFolder(projectDir, featureId, n);
  if (!found) return null;
  const previous = path.join(found.folder, 'previous');
  try { guard(writerFor(projectDir, featureId, found.folder)); } catch { return null; }
  if (!fs.existsSync(path.join(previous, 'concept.json'))) return null;
  // A file the revision before did not have (a spec.md the change wrote first) goes too.
  for (const name of ['concept.json', 'spec.md', 'screens']) {
    if (name !== 'concept.json') fs.rmSync(path.join(found.folder, name), { recursive: true, force: true });
    if (fs.existsSync(path.join(previous, name))) fs.cpSync(path.join(previous, name), path.join(found.folder, name), { recursive: true });
  }
  fs.rmSync(previous, { recursive: true, force: true });
  return { n: Number(n), revision: readJson(path.join(found.folder, 'concept.json'), {}).revision ?? null };
}
