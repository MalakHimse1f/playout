// Ask to change a concept (PL-184): one agent run reworks one concept's screens and spec.md in place, with the drawing
// workers' prompt and checks (guidance/stages/draw.md, drawProblems), and bumps concept.json's revision. The files of
// the revision before are kept in concepts/<n>/previous/, so Undo puts them back. Other concepts are never read or
// written. A change that fails writes nothing.
//
// Which elements a change touches is known before the agent starts: the element the person picked on the canvas,
// plus every data-el id whose words all appear in the request ("make today's balance bigger" names balance-today).
// The job's request carries them, so the canvas marks them while it runs.
//
// PL-186: a concept with a working prototype (app/index.html, PL-185) changes as a whole: the same one run also
// returns the app, checked as Make it work checks it against the new screens, so screens, spec and prototype stay
// consistent. previous/ keeps the app too, and Undo puts it back.
import fs from 'node:fs';
import path from 'node:path';

import { AUTOPILOT_SHAPES, appProblems, drawProblems, elementIds } from '../core/autopilot.js';
import { conceptOf } from '../core/concept.js';
import { autopilotDir, deviceSize } from './autopilot.js';
import { APP_FILE, appTarget } from './concept-app.js';
import { inside } from './concepts.js';
import { block, guide, steering } from './prompt.js';
import { askForShape, emit, recordRun, routeFor, summary, useCore } from './stage.js';
import { readJson, writeFileAtomic, writeJson } from './store.js';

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
  const appFile = inside(folder, path.join(folder, APP_FILE)); // the working prototype, read only from inside the folder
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

const copyIn = (from, to) => {
  fs.rmSync(to, { recursive: true, force: true });
  fs.mkdirSync(to, { recursive: true });
  for (const name of ['concept.json', 'spec.md', 'screens', 'app']) {
    if (fs.existsSync(path.join(from, name))) fs.cpSync(path.join(from, name), path.join(to, name), { recursive: true });
  }
};

/** Runs the change as one agent call. Writes only inside concepts/<n>/, and only when the reply passes the checks. */
export async function changeConcept(ctx, { n, change, els }) {
  const started = Date.now();
  const found = conceptFolder(ctx.projectDir, ctx.featureId, n);
  if (!found) return { ok: false, error: 'The change did not apply: that concept is not there.' };
  const { folder, concept, screens, app } = found;
  const screensDir = path.join(folder, 'screens');
  if (fs.existsSync(screensDir) && !inside(folder, screensDir)) return { ok: false, error: 'The change did not apply: the concept\'s screens folder points outside it.' };
  const appLink = 'The change did not apply: app/ in the concept\'s folder is a link or not a folder.';
  let appDir = false;
  try { appDir = Boolean(fs.lstatSync(path.join(folder, 'app'))); } catch { /* no prototype */ }
  if (appDir && !appTarget(fs.realpathSync(folder))) return { ok: false, error: appLink }; // never read or copied through a link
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
  const target = app && ask.ok && !stopped ? appTarget(fs.realpathSync(folder)) : null; // checked again right before writing
  const linked = Boolean(app && ask.ok && !stopped && !target);
  const ok = ask.ok && !stopped && !linked;
  const error = stopped ? null : linked ? appLink : ask.ok ? null : `The change did not apply: ${ask.errors.at(-1) ?? 'no reply'}. ${concept.name} is as it was.`;
  if (ok) {
    copyIn(folder, path.join(folder, 'previous'));
    if (target) writeFileAtomic(target, ask.value.app);
    for (const screen of ask.value.screens) {
      if (screens.some((s) => s.id === screen.id)) writeFileAtomic(path.join(screensDir, `${screen.id}.html`), screen.html);
    }
    writeFileAtomic(path.join(folder, 'spec.md'), `${ask.value.spec.trim()}\n`);
    writeJson(path.join(folder, 'concept.json'), { ...concept, revision: (Number(concept.revision) || 1) + 1 });
  }
  const entry = recordRun(ctx, { stage: 'change', started, asks: [ask], ok, errors: error ? [error] : [] });
  emit(ctx, 'stage-end', 'change', summary(entry));
  if (stopped) return { ok: false, error: `Stopped. ${concept.name} is as it was.` };
  if (!ok) return { ok: false, error };
  return { ok: true, result: { n, revision: (Number(concept.revision) || 1) + 1, els, ...(app ? { app: true } : {}) } };
}

/** Undo: puts back the files of the revision before the last change. Returns the revision now on disk, or null. */
export function undoChange(projectDir, featureId, n) {
  const found = conceptFolder(projectDir, featureId, n);
  if (!found) return null;
  const previous = path.join(found.folder, 'previous');
  if (!inside(found.folder, previous) || !fs.existsSync(path.join(previous, 'concept.json'))) return null;
  // A file the revision before did not have (a spec.md the change wrote first) goes too. The prototype goes back only
  // when the change replaced it: one built by Make it work after the change stays.
  const names = ['concept.json', 'spec.md', 'screens', ...(fs.existsSync(path.join(previous, 'app')) ? ['app'] : [])];
  for (const name of names) {
    if (name !== 'concept.json') fs.rmSync(path.join(found.folder, name), { recursive: true, force: true });
    if (fs.existsSync(path.join(previous, name))) fs.cpSync(path.join(previous, name), path.join(found.folder, name), { recursive: true });
  }
  fs.rmSync(previous, { recursive: true, force: true });
  return { n: Number(n), revision: readJson(path.join(found.folder, 'concept.json'), {}).revision ?? null };
}
