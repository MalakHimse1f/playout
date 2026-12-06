// Ask to change a concept (PL-184): one agent run reworks one concept's screens and spec.md in place, with the drawing
// workers' prompt and checks (guidance/stages/draw.md, drawProblems), and bumps concept.json's revision. The files of
// the revision before are kept in concepts/<n>/previous/, so Undo puts them back. Other concepts are never read or
// written. A change that fails writes nothing.
//
// Which elements a change touches is known before the agent starts: the element the person picked on the canvas,
// plus every data-el id whose words all appear in the request ("make today's balance bigger" names balance-today).
// The job's request carries them, so the canvas marks them while it runs.
//
// PL-186: a concept with a demo (app/index.html, PL-185) changes as a whole, so screens, spec and demo stay
// consistent. PL-211: the agent never returns the built page, which can outgrow one reply: once the screens are
// changed, the demo is rebuilt from them as Make a demo builds it, the agent writing only the taps. All of it lands in
// one swap; previous/ keeps the app too, and Undo puts it back.
//
// PL-202: previous/change.json names the change Undo puts back ({ job, change, at }: the job that ran it, its words,
// when it landed). Undo names the job it undoes, and is refused for any other: a change that is no longer the latest
// cannot be undone from an old toast or Ask entry. The canvas and Ask read the same file (lastChange) to offer Undo.
// PL-211: Make a demo clears previous/ through the same swap (concept-swap.js), so Undo is only ever for the latest step.
//
// PL-408: when the demo rebuild fails, the screens reply that passed its checks is kept on this machine
// (concept-kept.js), so a retry of the same change on the same concept rebuilds only the demo.
import fs from 'node:fs';
import path from 'node:path';

import { AUTOPILOT_SHAPES, demoHtml, drawProblems, elementIds } from '../core/autopilot.js';
import { conceptOf } from '../core/concept.js';
import { autopilotDir, deviceSize, settleRun } from './autopilot.js';
import { APP_FILE, askDemo } from './concept-app.js';
import { conceptBase, dropChange, keepChange, keptChange } from './concept-kept.js';
import { NEXT, RF, has, settleSwap, stageParts, swap } from './concept-swap.js';
import { inside, lastChange } from './concepts.js';
import { relativeTo } from './mask.js';
import { drawnSizeProblems } from './page-size.js';
import { block, guide, steering } from './prompt.js';
import { askForShape, emit, recordRun, routeFor, summary, useCore } from './stage.js';
import { StoreError, listFeatures, readJson, writeFileAtomic, writeJson, writeTarget } from './store.js';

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

const specOf = (folder) => (fs.existsSync(path.join(folder, 'spec.md')) ? fs.readFileSync(path.join(folder, 'spec.md'), 'utf8') : '');

// Review of PL-211: the reply holds only the screens the change touches (a big concept may not fit one reply, which
// is why drawing splits it, PL-208); the rest stay as drawn. Every check is made on the concept as it would be.
const merged = (screens, value) => screens.map((s) => ({ ...s, html: value.screens.find((v) => v.id === s.id)?.html ?? s.html }));

/**
 * PL-408: the screens reply a failed demo rebuild kept for this change, when the concept is as it was when the reply
 * was checked and the reply still passes the checks; else null.
 */
function keptScreens(projectDir, featureId, n, found, spec, change, els) {
  if (!found.app) return null;
  const value = keptChange(projectDir, featureId, n, { change, els, base: conceptBase(found, spec) });
  return value && !drawProblems({ ...value, screens: merged(found.screens, value) }, found.screens).length ? value : null;
}

/**
 * What the job starts from: the concept, and the elements it will mark. Null when the concept is not there.
 * `demoOnly` when a retry will rebuild only the demo, from the screens the last try checked (PL-408).
 */
export function planChange(projectDir, featureId, n, change, picked) {
  const found = conceptFolder(projectDir, featureId, n);
  if (!found) return null;
  const ids = [...new Set([...found.screens.flatMap((s) => elementIds(s.html)), ...elementIds(found.app ?? '')])];
  const els = affectedElements(change, ids, picked);
  const demoOnly = Boolean(change) && Boolean(keptScreens(projectDir, featureId, n, found, specOf(found.folder), change, els));
  return { n: Number(n), name: found.concept.name, els, ...(demoOnly ? { demoOnly } : {}) };
}

// What a change rewrites, concept.json last: the new revision shows once the rest is in. A concept with a working
// prototype (PL-186) changes its app/ too.
const PARTS = ['screens', 'spec.md', 'concept.json'];
const APP_PARTS = ['screens', 'spec.md', 'app', 'concept.json'];

/** Writes inside one concept's folder only, through no link (PL-205). Throws a StoreError otherwise. */
const writerFor = (projectDir, featureId, folder) => (file) => writeTarget(autopilotDir(projectDir, featureId), path.join(folder, file));
const guard = (at) => { for (const dir of ['screens', 'app', 'previous', NEXT]) at(path.join(dir, '-')); };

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
    stageParts(at, parts);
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
 * Settles an interrupted change, Undo or Make a demo of concept n (settleSwap), from its folder alone: an interrupted
 * swap can leave it without concept.json. Returns what it did ({ outcome, step }), or null. A folder that is a link, or
 * reaches one, is left alone.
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
 * On start (PL-209): every concept of every feature of a project is put back together after a change, Undo or demo a
 * killed Playout left halfway, and every autopilot run's swap of its concepts is finished or rolled back
 * (settleRun). Returns what was done: [{ feature, n, outcome }] for a run's swap, and [{ feature, n, step, outcome }]
 * for a concept's, step naming the kind of swap (change, undo or demo, or null when unknown: PL-407); outcome is an
 * error message when it could not be settled.
 */
export function recoverConcepts(projectDir) {
  const done = [];
  for (const { id } of listFeatures(projectDir)) {
    try {
      const outcome = settleRun(autopilotDir(projectDir, id));
      if (outcome) done.push({ feature: id, n: null, outcome });
    } catch (error) { done.push({ feature: id, n: null, outcome: error.message }); }
    for (const n of ['1', '2', '3']) {
      try {
        const settled = settleConcept(projectDir, id, n);
        if (settled) done.push({ feature: id, n: Number(n), step: settled.step, outcome: settled.outcome });
      } catch (error) { done.push({ feature: id, n: Number(n), step: error.step ?? null, outcome: error.message }); }
    }
  }
  return done;
}

/**
 * Runs the change: one agent call reworks the screens and spec; a concept with a demo then has it rebuilt from the
 * changed screens, a second call writing only the taps (PL-211). Writes only inside concepts/<n>/, and only when every
 * reply passes its checks.
 */
export async function changeConcept(ctx, { n, change, els }) {
  const started = Date.now();
  // PL-210: a disk error names files relative to the concept, never where it is on this machine.
  const said = (error) => relativeTo(path.join(autopilotDir(ctx.projectDir, ctx.featureId), 'concepts', String(n)), error.message);
  try { settleConcept(ctx.projectDir, ctx.featureId, n); } catch (refused) { return { ok: false, error: `The change did not apply: ${said(refused)}` }; }
  const found = conceptFolder(ctx.projectDir, ctx.featureId, n);
  if (!found) return { ok: false, error: 'The change did not apply: that concept is not there.' };
  const { folder, concept, screens, app } = found;
  const at = writerFor(ctx.projectDir, ctx.featureId, folder); // screens/, app/, previous/ and .next/: never a link
  try { guard(at); } catch (refused) { return { ok: false, error: `The change did not apply: ${said(refused)}` }; }
  const shape = AUTOPILOT_SHAPES.draw;
  const spec = specOf(folder);
  // PL-408: a retry of a change whose demo rebuild failed takes the screens the last try checked; any other change, or
  // a concept changed since, drops them.
  const kept = keptScreens(ctx.projectDir, ctx.featureId, n, found, spec, change, els);
  if (!kept) dropChange(ctx.projectDir, ctx.featureId, n);
  const core = await useCore(ctx);
  const route = routeFor(ctx, 'visual');
  emit(ctx, 'stage-start', 'change', `${route.provider} ${route.model ?? ''} ${route.effort ?? ''}`.trim());
  ctx.onEvent?.({ type: 'status', stage: 'change', text: kept
    ? `Rebuilding only the demo of ${concept.name}: its changed screens were checked by the last try`
    : `Reworking ${concept.name}${app ? ' and its prototype' : ''}${els.length ? `: ${els.join(', ')}` : ''}` });
  const ask = kept ? { ok: true, value: kept } : await askForShape(ctx, {
    label: `change ${n}`, route, system: `${steering()}\n\n${guide('stages/draw.md')}`, shape,
    check: async (value) => [...drawProblems({ ...value, screens: merged(screens, value) }, screens), ...await drawnSizeProblems(value, screens)],
    prompt: [
      block('Brief', ctx.record.brief.text),
      block('Concept', { name: concept.name, pitch: concept.pitch, wedge: concept.wedge, direction: concept.direction, screens: screens.map(({ id, title }) => ({ id, title })) }),
      block('device', deviceSize(conceptOf(ctx.record)?.primary ?? 'iphone/portrait')),
      block('change', change),
      block('elements it names', els),
      ...screens.map((s) => block(`current screen ${s.id}`, s.html)),
      block('current spec', spec),
      block('output shape', core.describe(shape)),
    ].join('\n\n'),
  });
  const asks = kept ? [] : [ask];
  // PL-408: checked screens are kept until the change lands, so a failed rebuild is retried alone.
  const keeping = Boolean(kept) || (ask.ok && Boolean(app) && keepChange(ctx.projectDir, ctx.featureId, n, { change, els, base: conceptBase(found, spec), value: ask.value }));
  let demo = null;
  let demoError = null;
  if (ask.ok && app && !ctx.signal?.aborted) {
    // PL-211: the demo is rebuilt from the changed screens (in the concept's order) as Make a demo builds it; the agent
    // replies with the taps only, never the page.
    const changed = merged(screens, ask.value);
    if (!kept) ctx.onEvent?.({ type: 'status', stage: 'change', text: `Rebuilding the demo of ${concept.name} from the changed screens` });
    const wiring = await askDemo(ctx, { label: `change ${n} demo`, route, core, concept, screens: changed, spec: ask.value.spec });
    asks.push(wiring);
    if (wiring.ok) demo = demoHtml(changed, wiring.value, concept.name);
    else demoError = wiring.errors.at(-1) ?? 'no reply';
  }
  const stopped = Boolean(ctx.signal?.aborted);
  let error = stopped ? null
    : !ask.ok ? `The change did not apply: ${ask.errors.at(-1) ?? 'no reply'}. ${concept.name} is as it was.`
    : demoError ? `The change did not apply: the demo could not be rebuilt from the changed screens: ${demoError}. ${concept.name} is as it was.${keeping ? ' Its changed screens are kept, so trying again rebuilds only the demo.' : ''}`
    : null;
  if (!error && !stopped) {
    try {
      writeChange(at, {
        screens: ask.value.screens.filter((screen) => screens.some((s) => s.id === screen.id)).map((s) => [s.id, s.html]),
        spec: `${ask.value.spec.trim()}\n`,
        concept: { ...concept, revision: (Number(concept.revision) || 1) + 1 },
        app: app ? demo : null,
        meta: { job: ctx.jobId ?? null, change, at: new Date().toISOString() },
      });
      dropChange(ctx.projectDir, ctx.featureId, n);
    } catch (failed) {
      error = `The change did not apply: ${said(failed)} ${afterFailure(concept.name, failed)}`;
    }
  }
  // A retry stopped before its rebuild asked nothing, so it has no run to record.
  const entry = asks.length ? recordRun(ctx, { stage: 'change', started, asks, ok: !stopped && !error, errors: error ? [error] : [],
    ...(kept ? { note: 'only the demo was rebuilt: the changed screens were checked by the last try' } : {}) }) : null;
  emit(ctx, 'stage-end', 'change', entry ? summary(entry) : 'Stopped');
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
    // The prototype goes back only when the change replaced it (Make a demo after a change clears previous/: PL-211).
    swap(at, 'undo', has(at(path.join('previous', 'app'))) ? APP_PARTS : PARTS);
  } catch (error) {
    if (!error.unsettled) fs.rmSync(at(NEXT), RF);
    throw new StoreError(500, `Undo did not apply: ${relativeTo(found.folder, error.message)} ${afterFailure(found.concept.name, error)}`);
  }
  dropChange(projectDir, featureId, n); // PL-408: screens kept for a retry were checked against the undone revision
  return { n: Number(n), revision: readJson(at('concept.json'), {}).revision ?? null };
}
