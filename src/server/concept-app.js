// Make a demo (PL-185, "Make it work" until PL-208): one agent turns a drawn concept (its screens and spec) into a quick
// clickable demo of its happy paths, concepts/<n>/app/index.html, which the concepts canvas runs sandboxed in a device
// frame. PL-208: a demo, not the app (Lane). The agent replies with the taps that tie the drawn screens together (where
// each goes, and canned texts a tap changes); Playout builds the page from the drawn screens and that wiring.
// It runs on the Visual design agent, as drawing does, and tells the job what it is doing in the shape of autopilot's
// live list. It writes nothing but that one file in the concept's folder (and the run's entry, as every agent run does).
import fs from 'node:fs';
import path from 'node:path';

import { AUTOPILOT_SHAPES, demoHtml, demoProblems } from '../core/autopilot.js';
import { conceptOf } from '../core/concept.js';
import { deviceSize } from './autopilot.js';
import { block, guide, steering } from './prompt.js';
import { askForShape, emit, now, recordRun, routeFor, summary, useCore } from './stage.js';
import { writeFileAtomic, writeTarget } from './store.js';

export const APP_FILE = 'app/index.html';

/**
 * Where the prototype is written: app/index.html of the concept's folder, or null when app/, the folder, or a folder
 * between it and the autopilot folder `root` (concepts/) is a link or leads out of it, so nothing is ever written
 * through a link to another place.
 */
export function appTarget(root, folder) {
  try {
    const target = writeTarget(root, path.join(folder, APP_FILE));
    return fs.statSync(path.dirname(target), { throwIfNoEntry: false })?.isDirectory() === false ? null : target;
  } catch { return null; }
}

/**
 * @param {object} ctx the job's feature context
 * @param {{ n: number, root: string, folder: string, concept: object, screens: { id: string, title: string, html: string }[], spec: string }} source
 *   the concept as the canvas read it from its folder
 */
export async function runConceptApp(ctx, { n, root, folder, concept, screens, spec }) {
  const started = Date.now();
  const route = routeFor(ctx, 'visual');
  const core = await useCore(ctx);
  const run = { n, state: 'running', started: now(), now: [], steps: [{ id: 'read', label: `Read ${screens.length} screen${screens.length === 1 ? '' : 's'} and the spec`, state: 'done', worker: 'app' }] };
  const tell = (text) => ctx.onEvent?.({ type: 'status', stage: 'app', text, app: structuredClone(run) });

  emit(ctx, 'stage-start', 'app', `${route.provider} ${route.model ?? ''} ${route.effort ?? ''}`.trim());
  const building = `Building concept ${n}: ${concept.name} as a clickable demo`;
  run.steps.push({ id: 'build', label: building, state: 'running', worker: 'app' });
  run.now = [{ worker: 'app', label: building, since: now() }];
  tell(building);

  const primary = conceptOf(ctx.record)?.primary ?? 'iphone/portrait';
  const ask = await askForShape(ctx, {
    label: 'app', route, system: `${steering()}\n\n${guide('stages/app.md')}`, shape: AUTOPILOT_SHAPES.demo,
    check: (value) => demoProblems(value, screens),
    prompt: [block('Brief', ctx.record.brief.text),
      block('Concept', { name: concept.name, pitch: concept.pitch, wedge: concept.wedge, direction: concept.direction }),
      block('device', deviceSize(primary)),
      ...screens.map((s) => block(`screen ${s.id}: ${s.title}`, s.html)),
      block('spec', spec),
      block('output shape', core.describe(AUTOPILOT_SHAPES.demo))].join('\n\n'),
  });
  const stopped = Boolean(ctx.signal?.aborted);
  const target = ask.ok && !stopped ? appTarget(root, folder) : null; // checked again right before writing
  const ok = Boolean(target);
  if (ok) writeFileAtomic(target, demoHtml(screens, ask.value, concept.name));
  const error = ok ? undefined : stopped ? 'Stopped'
    : ask.ok ? 'The prototype was not written: app/ in the concept folder is a link or not a folder.'
    : `The prototype could not be built: ${ask.errors.at(-1) ?? 'no reply'}`;
  Object.assign(run.steps[1], { state: ok ? 'done' : stopped ? 'stopped' : 'failed', label: ok ? `Built concept ${n}: ${concept.name} as a clickable demo` : building });
  Object.assign(run, { state: ok ? 'done' : stopped ? 'stopped' : 'failed', now: [], ...(error ? { error } : {}) });
  tell(ok ? 'The demo is ready' : error);
  const entry = recordRun(ctx, { stage: 'app', started, asks: [ask], ok });
  emit(ctx, 'stage-end', 'app', summary(entry));
  return { ok, result: { n, state: run.state }, error };
}
