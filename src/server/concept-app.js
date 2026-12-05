// Make it work (PL-185): one agent turns a drawn concept (its screens and spec) into a working, self-contained web
// app, concepts/<n>/app/index.html, which the concepts canvas runs sandboxed in a device frame. It runs on the Visual
// design agent, as drawing does, and tells the job what it is doing in the shape of autopilot's live list. It writes
// nothing but that one file in the concept's folder (and the run's entry, as every agent run does).
import fs from 'node:fs';
import path from 'node:path';

import { AUTOPILOT_SHAPES, appProblems } from '../core/autopilot.js';
import { conceptOf } from '../core/concept.js';
import { deviceSize } from './autopilot.js';
import { block, guide, steering } from './prompt.js';
import { askForShape, emit, now, recordRun, routeFor, summary, useCore } from './stage.js';
import { writeFileAtomic } from './store.js';

export const APP_FILE = 'app/index.html';
export const APP_TIMEOUT_MS = 45 * 60_000;

/**
 * Where the prototype is written: app/index.html of the concept's folder, or null when app/ (or the folder) is a link
 * or leads out of it, so nothing is ever written through a link to another place.
 */
export function appTarget(folder) {
  try {
    const real = fs.realpathSync(folder);
    if (real !== path.resolve(folder)) return null; // the folder was read at its real path; a link now stands there
    const dir = path.join(folder, 'app');
    let stat = null;
    try { stat = fs.lstatSync(dir); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (stat && (!stat.isDirectory() || fs.realpathSync(dir) !== path.join(real, 'app'))) return null;
    return path.join(real, APP_FILE);
  } catch { return null; }
}

/**
 * @param {object} ctx the job's feature context
 * @param {{ n: number, folder: string, concept: object, screens: { id: string, title: string, html: string }[], spec: string }} source
 *   the concept as the canvas read it from its folder
 */
export async function runConceptApp(ctx, { n, folder, concept, screens, spec }) {
  const started = Date.now();
  // PL-208: a concept is the whole app (8 to 12 screens), so its prototype gets longer than a stage's 20 minutes.
  const visual = routeFor(ctx, 'visual');
  const route = { ...visual, timeout_ms: visual.timeout_ms ?? APP_TIMEOUT_MS };
  const core = await useCore(ctx);
  const run = { n, state: 'running', started: now(), now: [], steps: [{ id: 'read', label: `Read ${screens.length} screen${screens.length === 1 ? '' : 's'} and the spec`, state: 'done', worker: 'app' }] };
  const tell = (text) => ctx.onEvent?.({ type: 'status', stage: 'app', text, app: structuredClone(run) });

  emit(ctx, 'stage-start', 'app', `${route.provider} ${route.model ?? ''} ${route.effort ?? ''}`.trim());
  const building = `Building concept ${n}: ${concept.name} as a working app`;
  run.steps.push({ id: 'build', label: building, state: 'running', worker: 'app' });
  run.now = [{ worker: 'app', label: building, since: now() }];
  tell(building);

  const primary = conceptOf(ctx.record)?.primary ?? 'iphone/portrait';
  const ask = await askForShape(ctx, {
    label: 'app', route, system: `${steering()}\n\n${guide('stages/app.md')}`, shape: AUTOPILOT_SHAPES.app,
    check: (value) => appProblems(value, screens),
    prompt: [block('Brief', ctx.record.brief.text),
      block('Concept', { name: concept.name, pitch: concept.pitch, wedge: concept.wedge, direction: concept.direction }),
      block('device', deviceSize(primary)),
      ...screens.map((s) => block(`screen ${s.id}: ${s.title}`, s.html)),
      block('spec', spec),
      block('output shape', core.describe(AUTOPILOT_SHAPES.app))].join('\n\n'),
  });
  const stopped = Boolean(ctx.signal?.aborted);
  const target = ask.ok && !stopped ? appTarget(folder) : null; // checked again right before writing
  const ok = Boolean(target);
  if (ok) writeFileAtomic(target, ask.value.html);
  const error = ok ? undefined : stopped ? 'Stopped'
    : ask.ok ? 'The prototype was not written: app/ in the concept folder is a link or not a folder.'
    : `The prototype could not be built: ${ask.errors.at(-1) ?? 'no reply'}`;
  Object.assign(run.steps[1], { state: ok ? 'done' : stopped ? 'stopped' : 'failed', label: ok ? `Built concept ${n}: ${concept.name} as a working app` : building });
  Object.assign(run, { state: ok ? 'done' : stopped ? 'stopped' : 'failed', now: [], ...(error ? { error } : {}) });
  tell(ok ? 'The prototype is ready' : error);
  const entry = recordRun(ctx, { stage: 'app', started, asks: [ask], ok });
  emit(ctx, 'stage-end', 'app', summary(entry));
  return { ok, result: { n, state: run.state }, error };
}
