// Ask to change a concept (PL-184): one agent run reworks one concept's screens and spec.md in place, with the drawing
// workers' prompt and checks (guidance/stages/draw.md, drawProblems), and bumps concept.json's revision. The files of
// the revision before are kept in concepts/<n>/previous/, so Undo puts them back. Other concepts are never read or
// written. A change that fails writes nothing.
//
// Which elements a change touches is known before the agent starts: the element the person picked on the canvas,
// plus every data-el id whose words all appear in the request ("make today's balance bigger" names balance-today).
// The job's request carries them, so the canvas marks them while it runs.
//
// PL-186: a concept with a demo (app/index.html, PL-185) changes as a whole: the same one run also
// returns the app, checked as Make a demo checks it against the new screens, so screens, spec and prototype stay
// consistent. previous/ keeps the app too, and Undo puts it back.
//
// PL-202: previous/change.json names the change Undo puts back ({ job, change, at }: the job that ran it, its words,
// when it landed). Undo names the job it undoes, and is refused for any other: a change that is no longer the latest
// cannot be undone from an old toast or Ask entry. The canvas and Ask read the same file (lastChange) to offer Undo.
import fs from 'node:fs';
import path from 'node:path';

import { AUTOPILOT_SHAPES, appProblems, drawProblems, elementIds } from '../core/autopilot.js';
import { conceptOf } from '../core/concept.js';
import { autopilotDir, deviceSize } from './autopilot.js';
import { APP_FILE } from './concept-app.js';
import { inside, lastChange } from './concepts.js';
import { block, guide, steering } from './prompt.js';
import { askForShape, emit, recordRun, routeFor, summary, useCore } from './stage.js';
import { StoreError, readJson, renamePath, writeFileAtomic, writeJson, writeTarget } from './store.js';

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
  const appFile = inside(folder, path.join(folder, APP_FILE)); // the demo, read only from inside the folder
  let app = null;
  try { app = appFile && fs.readFileSync(appFile, 'utf8'); } catch { /* none */ }
  return { folder, concept, screens: screens.map((s) => ({ ...s, html: html(s.id) })), app: app || null };
}

/** What the job starts from: the concept, and the elements it will mark. Null when the concept is not there. */
export function planChange(projectDir, featureId, n, change, picked) {
  const found = conceptFolder(projectDir, featureId, n);
  if (!found) return null;
  const ids = [...new Set([...found.screens.flatMap((s) => elementIds(s.html)), ...elementIds(found.app ?? '')])];
  return { n: Number(n), name: found.concept.name, els: affectedElements(change, ids, picked) };
}

// What a change rewrites, concept.json last: the new revision shows once the rest is in. A concept with a working
// prototype (PL-186) changes its app/ too.
const PARTS = ['screens', 'spec.md', 'concept.json'];
const APP_PARTS = ['screens', 'spec.md', 'app', 'concept.json'];
const NEXT = '.next';

/** Writes inside one concept's folder only, through no link (PL-205). Throws a StoreError otherwise. */
const writerFor = (projectDir, featureId, folder) => (file) => writeTarget(autopilotDir(projectDir, featureId), path.join(folder, file));
const guard = (at) => { for (const dir of ['screens', 'app', 'previous', NEXT]) at(path.join(dir, '-')); };

const has = (file) => Boolean(fs.lstatSync(file, { throwIfNoEntry: false }));

/**
 * Moves each of `parts` from the concept's `from` folder into the concept, the part it replaces going to `aside`:
 * all or nothing. A rename that fails moves back what was already moved, last first, and throws.
 */
function swapIn(at, from, aside, parts) {
  const moved = [];
  const move = (a, b) => { renamePath(at(a), at(b)); moved.push([b, a]); };
  try {
    for (const part of parts) {
      if (has(at(part))) move(part, path.join(aside, part));
      if (has(at(path.join(from, part)))) move(path.join(from, part), part);
    }
  } catch (error) {
    for (const [a, b] of moved.reverse()) { try { renamePath(at(a), at(b)); } catch { /* a crash-like mix: Undo puts it back */ } }
    throw error;
  }
}

/**
 * Writes a change all-or-nothing (PL-203): the new revision is written whole to .next/ inside the concept first, so a
 * failed write leaves the concept as it was; then the parts are swapped in by rename (swapIn), the ones they replace
 * going to .next/previous/, which becomes previous/ for Undo once all are in. A failed swap moves everything back and
 * keeps the last change's previous/. .next/ never stays. ponytail: a crash (not an error) between two renames leaves
 * a mix that Undo puts back.
 */
function writeChange(at, { screens, spec, concept, app, meta }) {
  const parts = app == null ? PARTS : APP_PARTS;
  const next = at(NEXT);
  fs.rmSync(next, { recursive: true, force: true });
  try {
    fs.mkdirSync(next);
    for (const part of parts) if (has(at(part))) fs.cpSync(at(part), at(path.join(NEXT, part)), { recursive: true });
    for (const [id, html] of screens) writeFileAtomic(at(path.join(NEXT, 'screens', `${id}.html`)), html);
    writeFileAtomic(at(path.join(NEXT, 'spec.md')), spec);
    if (app != null) writeFileAtomic(at(path.join(NEXT, APP_FILE)), app);
    writeJson(at(path.join(NEXT, 'concept.json')), concept);
    fs.mkdirSync(at(path.join(NEXT, 'previous')));
    writeJson(at(path.join(NEXT, 'previous', 'change.json')), meta);
    swapIn(at, NEXT, path.join(NEXT, 'previous'), parts);
    // The change is in. If its revision before cannot become previous/, there is no Undo rather than a stale one.
    try {
      fs.rmSync(at('previous'), { recursive: true, force: true });
      renamePath(at(path.join(NEXT, 'previous')), at('previous'));
    } catch { fs.rmSync(at('previous'), { recursive: true, force: true }); }
  } finally {
    fs.rmSync(next, { recursive: true, force: true });
  }
}

/** Runs the change as one agent call. Writes only inside concepts/<n>/, and only when the reply passes the checks. */
export async function changeConcept(ctx, { n, change, els }) {
  const started = Date.now();
  const found = conceptFolder(ctx.projectDir, ctx.featureId, n);
  if (!found) return { ok: false, error: 'The change did not apply: that concept is not there.' };
  const { folder, concept, screens, app } = found;
  const at = writerFor(ctx.projectDir, ctx.featureId, folder); // screens/, app/, previous/ and .next/: never a link
  try { guard(at); } catch (refused) { return { ok: false, error: `The change did not apply: ${refused.message}` }; }
  const shape = app ? AUTOPILOT_SHAPES.change : AUTOPILOT_SHAPES.draw;
  const core = await useCore(ctx);
  const route = routeFor(ctx, 'visual');
  emit(ctx, 'stage-start', 'change', `${route.provider} ${route.model ?? ''} ${route.effort ?? ''}`.trim());
  ctx.onEvent?.({ type: 'status', stage: 'change', text: `Reworking ${concept.name}${app ? ' and its prototype' : ''}${els.length ? `: ${els.join(', ')}` : ''}` });
  const ask = await askForShape(ctx, {
    label: `change ${n}`, route, system: `${steering()}\n\n${guide('stages/draw.md')}${app ? `\n\n${guide('stages/app.md')}` : ''}`, shape,
    // The app is checked against the new screens: every element they draw is in it.
    check: (value) => [...drawProblems(value, screens), ...(app ? appProblems({ html: value.app }, value.screens) : [])],
    prompt: [
      block('Brief', ctx.record.brief.text),
      block('Concept', { name: concept.name, pitch: concept.pitch, wedge: concept.wedge, direction: concept.direction, screens: screens.map(({ id, title }) => ({ id, title })) }),
      block('device', deviceSize(conceptOf(ctx.record)?.primary ?? 'iphone/portrait')),
      block('change', change),
      block('elements it names', els),
      ...screens.map((s) => block(`current screen ${s.id}`, s.html)),
      block('current spec', fs.existsSync(path.join(folder, 'spec.md')) ? fs.readFileSync(path.join(folder, 'spec.md'), 'utf8') : ''),
      ...(app ? [block('current app', app)] : []),
      block('output shape', core.describe(shape)),
    ].join('\n\n'),
  });
  const stopped = Boolean(ctx.signal?.aborted);
  let error = stopped ? null : ask.ok ? null : `The change did not apply: ${ask.errors.at(-1) ?? 'no reply'}. ${concept.name} is as it was.`;
  if (ask.ok && !stopped) {
    try {
      writeChange(at, {
        screens: ask.value.screens.filter((screen) => screens.some((s) => s.id === screen.id)).map((s) => [s.id, s.html]),
        spec: `${ask.value.spec.trim()}\n`,
        concept: { ...concept, revision: (Number(concept.revision) || 1) + 1 },
        app: app ? ask.value.app : null,
        meta: { job: ctx.jobId ?? null, change, at: new Date().toISOString() },
      });
    } catch (failed) {
      error = `The change did not apply: ${failed.message} ${concept.name} is as it was.`;
    }
  }
  const entry = recordRun(ctx, { stage: 'change', started, asks: [ask], ok: !stopped && !error, errors: error ? [error] : [] });
  emit(ctx, 'stage-end', 'change', summary(entry));
  if (stopped) return { ok: false, error: `Stopped. ${concept.name} is as it was.` };
  if (error) return { ok: false, error };
  return { ok: true, result: { n, revision: (Number(concept.revision) || 1) + 1, els, ...(app ? { app: true } : {}) } };
}

/**
 * Undo: puts back the files of the revision before the last change, all or nothing (swapIn), through no link. A part
 * the revision before did not have (a spec.md the change wrote first) goes too. `job` names the change to undo: only
 * the latest, the one previous/change.json names, is undone (PL-202). Returns the revision now on disk, or null when
 * there is nothing to undo; throws when the disk refuses or the change is not the latest, leaving the concept as it was.
 */
export function undoChange(projectDir, featureId, n, job = null) {
  const found = conceptFolder(projectDir, featureId, n);
  if (!found) return null;
  const at = writerFor(projectDir, featureId, found.folder);
  try { guard(at); } catch { return null; }
  if (!has(at(path.join('previous', 'concept.json')))) return null;
  if ((job ?? null) !== (lastChange(found.folder)?.job ?? null)) {
    throw new StoreError(409, `${found.concept.name} has changed since, so that change cannot be undone. Undo is for the latest change only.`);
  }
  fs.rmSync(at(NEXT), { recursive: true, force: true });
  try {
    fs.mkdirSync(at(NEXT));
    // The prototype goes back only when the change replaced it: one built by Make a demo after the change stays.
    swapIn(at, 'previous', NEXT, has(at(path.join('previous', 'app'))) ? APP_PARTS : PARTS);
  } catch (error) {
    throw new StoreError(500, `Undo did not apply: ${error.message} ${found.concept.name} is as it was.`);
  } finally {
    fs.rmSync(at(NEXT), { recursive: true, force: true });
  }
  fs.rmSync(at('previous'), { recursive: true, force: true });
  return { n: Number(n), revision: readJson(at('concept.json'), {}).revision ?? null };
}
