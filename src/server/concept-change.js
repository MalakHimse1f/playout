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
import { autopilotDir, deviceSize, settleRun } from './autopilot.js';
import { APP_FILE } from './concept-app.js';
import { inside, lastChange } from './concepts.js';
import { block, guide, steering } from './prompt.js';
import { askForShape, emit, recordRun, routeFor, summary, useCore } from './stage.js';
import { StoreError, listFeatures, readJson, renamePath, writeFileAtomic, writeJson, writeTarget } from './store.js';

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
/** The concept's scratch folder for a change or an Undo: local only (a dot folder, never tracked), never kept. */
const NEXT = '.next';
/** The marker in .next/ a swap writes before its first rename (PL-209): which moves it makes, and whether all are made. */
const MARKER = 'swap.json';
const RF = { recursive: true, force: true };

/** Writes inside one concept's folder only, through no link (PL-205). Throws a StoreError otherwise. */
const writerFor = (projectDir, featureId, folder) => (file) => writeTarget(autopilotDir(projectDir, featureId), path.join(folder, file));
const guard = (at) => { for (const dir of ['screens', 'app', 'previous', NEXT]) at(path.join(dir, '-')); };

const has = (file) => Boolean(fs.lstatSync(file, { throwIfNoEntry: false }));

// A change moves the new parts in from .next/ and the old ones to .next/previous/; Undo moves previous/'s back in and
// the changed ones to .next/. Folders are named with forward slashes in the marker.
const KINDS = { change: { from: NEXT, aside: `${NEXT}/previous` }, undo: { from: 'previous', aside: NEXT } };

/** The renames a swap makes, in order: for each part, the one there goes aside, then the one in `from` comes in. */
function planSwap(at, kind, parts) {
  const { from, aside } = KINDS[kind];
  return parts.flatMap((part) => [
    ...(has(at(part)) ? [[part, `${aside}/${part}`]] : []),
    ...(has(at(`${from}/${part}`)) ? [[`${from}/${part}`, part]] : []),
  ]);
}

/** A marker as a swap wrote it, or null: only the renames a change or an Undo makes, between the concept's own parts. */
function readMarker(at) {
  let marker;
  try { marker = readJson(at(`${NEXT}/${MARKER}`), null); } catch { return null; } // cut short or not JSON
  const kind = Object.hasOwn(KINDS, marker?.kind) ? KINDS[marker.kind] : null; // not __proto__, constructor and the like
  if (!kind || !Array.isArray(marker.moves) || !['moving', 'swapped'].includes(marker.state)) return null;
  const allowed = (a, b) => APP_PARTS.some((part) => (a === part && b === `${kind.aside}/${part}`) || (a === `${kind.from}/${part}` && b === part));
  return marker.moves.every((m) => Array.isArray(m) && m.length === 2 && allowed(...m)) ? marker : null;
}

/**
 * Whether a rename of the swap has been made: its source is gone, or its destination is there. Each `from` part and
 * each `aside` part is moved by one rename only, and the renames are made in order, so the first one that has not
 * been made is where the swap stopped.
 */
const made = (at, [a, b]) => !has(at(a)) || has(at(b));

/** Moves back the first `count` renames, last first. Throws when the disk refuses one: the marker stays for later. */
function moveBack(at, moves, count) {
  for (const [a, b] of moves.slice(0, count).reverse()) renamePath(at(b), at(a));
}

/** After every rename is made: the revision before becomes previous/ (a change) or goes (Undo), and .next/ goes. */
function finish(at, kind) {
  if (kind === 'change') {
    // If the revision before cannot become previous/, there is no Undo rather than a stale one.
    if (has(at(`${NEXT}/previous`))) {
      fs.rmSync(at('previous'), RF);
      try { renamePath(at(`${NEXT}/previous`), at('previous')); } catch { fs.rmSync(at('previous'), RF); }
    }
  } else fs.rmSync(at('previous'), RF);
  fs.rmSync(at(NEXT), RF); // the marker goes last, with .next/
}

/**
 * The one swap a change and Undo make (PL-203, PL-209): all of `parts` move in by rename, all or nothing. Before the
 * first rename, .next/swap.json names every rename it will make; once all are made it says so. A rename that fails
 * moves back what was moved, last first, and throws. If Playout is killed, or a move back fails too, the marker stays,
 * and settleSwap puts the concept back together the next time Playout starts or changes it: wholly old or wholly new.
 */
function swap(at, kind, parts) {
  const moves = planSwap(at, kind, parts);
  const marker = at(`${NEXT}/${MARKER}`);
  writeJson(marker, { kind, moves, state: 'moving' });
  let count = 0;
  try {
    for (const [a, b] of moves) { renamePath(at(a), at(b)); count += 1; }
  } catch (error) {
    try {
      moveBack(at, moves, count);
      fs.rmSync(at(NEXT), RF);
    } catch { error.unsettled = true; }
    throw error;
  }
  // Every rename is made, so the change or Undo is in from here on and is never reported as failed. A marker that
  // cannot say so stays "moving" with .next/: settleSwap reads every rename as made on disk and finishes the swap.
  try { writeJson(marker, { kind, moves, state: 'swapped' }); } catch { return; }
  try { finish(at, kind); } catch { /* the swap is made: settleSwap finishes it */ }
}

/**
 * Puts back together a concept whose change or Undo was interrupted (PL-209), from the marker its swap wrote: when
 * every rename was made, the swap is finished (the new revision stays); otherwise the renames made are moved back
 * (the revision before stays). A .next/ with no marker never reached its first rename and is removed. Returns
 * 'finished', 'rolled back', 'cleared', or null when there was nothing to do. Throws a StoreError, touching nothing,
 * when the marker is not one a swap writes.
 */
export function settleSwap(at) {
  if (!has(at(NEXT))) return null;
  if (!has(at(`${NEXT}/${MARKER}`))) { fs.rmSync(at(NEXT), RF); return 'cleared'; }
  const marker = readMarker(at);
  if (!marker) throw new StoreError(409, `An interrupted change left ${NEXT}/${MARKER} in a form Playout does not write, so it was left as it is.`);
  const stopped = marker.moves.findIndex((m) => !made(at, m));
  if (marker.state === 'swapped' || stopped < 0) { finish(at, marker.kind); return 'finished'; }
  moveBack(at, marker.moves, stopped);
  fs.rmSync(at(NEXT), RF);
  return 'rolled back';
}

/**
 * Writes a change all-or-nothing (PL-203): the new revision is written whole to .next/ inside the concept first, so a
 * failed write leaves the concept as it was; then swap() moves the parts in, the ones they replace going to
 * .next/previous/, which becomes previous/ for Undo once all are in. A failed swap moves everything back and keeps the
 * last change's previous/. A change interrupted earlier is settled first, never thrown away.
 */
function writeChange(at, { screens, spec, concept, app, meta }) {
  const parts = app == null ? PARTS : APP_PARTS;
  settleSwap(at);
  try {
    fs.mkdirSync(at(NEXT));
    // An exclusive copy: a link put into .next/ meanwhile is not written through. COPYFILE_EXCL alone is not enough:
    // with force (cpSync's default) a folder's copy opens a file already there and writes through a hard link.
    const exclusive = { recursive: true, force: false, errorOnExist: true, mode: fs.constants.COPYFILE_EXCL };
    for (const part of parts) if (has(at(part))) fs.cpSync(at(part), at(`${NEXT}/${part}`), exclusive);
    for (const [id, html] of screens) writeFileAtomic(at(`${NEXT}/screens/${id}.html`), html);
    writeFileAtomic(at(`${NEXT}/spec.md`), spec);
    if (app != null) writeFileAtomic(at(`${NEXT}/${APP_FILE}`), app);
    writeJson(at(`${NEXT}/concept.json`), concept);
    fs.mkdirSync(at(`${NEXT}/previous`));
    writeJson(at(`${NEXT}/previous/change.json`), meta);
    swap(at, 'change', parts);
  } catch (error) {
    // Until a rename is made, .next/ is only a copy; a swap that could not move back keeps it for settleSwap.
    if (!error.unsettled) fs.rmSync(at(NEXT), RF);
    throw error;
  }
}

/** What a failed change or Undo left: the concept as it was, or, when a rename could not be moved back, a swap to settle. */
const afterFailure = (name, error) => (error.unsettled ? `Playout puts ${name} back together, wholly as it was or wholly changed, when it next starts.` : `${name} is as it was.`);

/**
 * Settles an interrupted change or Undo of concept n (settleSwap), from its folder alone: an interrupted swap can leave
 * it without concept.json. Returns what it did, or null. A folder that is a link, or reaches one, is left alone.
 */
export function settleConcept(projectDir, featureId, n) {
  if (!N.test(String(n))) return null;
  const root = path.join(autopilotDir(projectDir, featureId), 'concepts');
  const folder = path.join(root, String(n));
  if (!inside(root, folder)) return null;
  const at = writerFor(projectDir, featureId, folder);
  try { guard(at); } catch { return null; }
  return settleSwap(at);
}

/**
 * On start (PL-209): every concept of every feature of a project is put back together after a change or Undo a
 * killed Playout left halfway, and every autopilot run's swap of its concepts is finished or rolled back
 * (settleRun). Returns what was done: [{ feature, n, outcome }] (n is null for a run's swap; outcome is an error
 * message when it could not be settled).
 */
export function recoverConcepts(projectDir) {
  const done = [];
  for (const { id } of listFeatures(projectDir)) {
    const note = (n, outcome) => { if (outcome) done.push({ feature: id, n, outcome }); };
    try { note(null, settleRun(autopilotDir(projectDir, id))); } catch (error) { note(null, error.message); }
    for (const n of ['1', '2', '3']) {
      try { note(Number(n), settleConcept(projectDir, id, n)); } catch (error) { note(Number(n), error.message); }
    }
  }
  return done;
}

/** Runs the change as one agent call. Writes only inside concepts/<n>/, and only when the reply passes the checks. */
export async function changeConcept(ctx, { n, change, els }) {
  const started = Date.now();
  try { settleConcept(ctx.projectDir, ctx.featureId, n); } catch (refused) { return { ok: false, error: `The change did not apply: ${refused.message}` }; }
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
      error = `The change did not apply: ${failed.message} ${afterFailure(concept.name, failed)}`;
    }
  }
  const entry = recordRun(ctx, { stage: 'change', started, asks: [ask], ok: !stopped && !error, errors: error ? [error] : [] });
  emit(ctx, 'stage-end', 'change', summary(entry));
  if (stopped) return { ok: false, error: `Stopped. ${concept.name} is as it was.` };
  if (error) return { ok: false, error };
  return { ok: true, result: { n, revision: (Number(concept.revision) || 1) + 1, els, ...(app ? { app: true } : {}) } };
}

/**
 * Undo: puts back the files of the revision before the last change, all or nothing (swap), through no link. A part
 * the revision before did not have (a spec.md the change wrote first) goes too. `job` names the change to undo: only
 * the latest, the one previous/change.json names, is undone (PL-202). Returns the revision now on disk, or null when
 * there is nothing to undo; throws when the disk refuses or the change is not the latest, leaving the concept as it was.
 */
export function undoChange(projectDir, featureId, n, job = null) {
  settleConcept(projectDir, featureId, n); // an interrupted change or Undo first (PL-209)
  const found = conceptFolder(projectDir, featureId, n);
  if (!found) return null;
  const at = writerFor(projectDir, featureId, found.folder);
  try { guard(at); } catch { return null; }
  if (!has(at(path.join('previous', 'concept.json')))) return null;
  if ((job ?? null) !== (lastChange(found.folder)?.job ?? null)) {
    throw new StoreError(409, `${found.concept.name} has changed since, so that change cannot be undone. Undo is for the latest change only.`);
  }
  try {
    fs.mkdirSync(at(NEXT));
    // The prototype goes back only when the change replaced it: one built by Make a demo after the change stays.
    swap(at, 'undo', has(at(path.join('previous', 'app'))) ? APP_PARTS : PARTS);
  } catch (error) {
    if (!error.unsettled) fs.rmSync(at(NEXT), RF);
    throw new StoreError(500, `Undo did not apply: ${error.message} ${afterFailure(found.concept.name, error)}`);
  }
  return { n: Number(n), revision: readJson(at('concept.json'), {}).revision ?? null };
}
