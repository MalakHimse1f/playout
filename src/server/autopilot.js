// Concept autopilot (PL-181): one orchestrator run researches, answers its own questions, decides one to three distinct
// concepts and has workers draw them in parallel. It writes .playout/features/<id>/autopilot/
// (docs/REPOSITORY-FORMAT.md section 5) and tells the job what it is doing now after every change.
//
// PL-208: research is one worker per source (competitors, App Store reviews, community posts), each with its own live
// line. Each concept covers the whole app (8 to 12 screens): its entry screen is drawn first, then the rest by a few
// workers at once, all with the same direction and the entry screen as their style reference. A run draws into
// autopilot/.drawing/ and swaps it in at the end, so the last run's concepts stay until the new ones exist.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { AUTOPILOT_SHAPES, conceptSlug, conceptsProblems, connectTools, credentialsFor, distinctConcepts, drawProblems, joinSpecs, researchLine, runTools, screenBatches, screensFor, shipsToIos, toolsFor } from '../core/autopilot.js';
import { agentRoute, connectsMcp } from '../core/discovery.js';
import { conceptOf } from '../core/concept.js';
import { deviceById, featureTargetIds } from '../core/targets.js';
import { DV } from '../../kits/devices/devices.js';
import { drawnSizeProblems } from './page-size.js';
import { block, guide, steering } from './prompt.js';
import { readSecret as osSecret } from './secrets.js';
import { askForShape, emit, lookupFor, now, recordRun, routeFor, summary, useCore } from './stage.js';
import { StoreError, featureDir, processAlive, readJson, renamePath, writeFileAtomic, writeJson, writeTarget } from './store.js';

export const autopilotDir = (projectDir, featureId) => path.join(featureDir(projectDir, featureId), 'autopilot');
/** Where a run draws its concepts until it swaps them in (PL-208). */
export const DRAWING = '.drawing';
/** Where the last run's concepts wait while the new ones are swapped in, until the swap is through. */
const REPLACED = '.replaced';
/**
 * PL-396: the Playout process running the run ({ pid, host, started }), only while it runs. A dot file, so local-only
 * and never tracked: run.json is a tracked file and holds no machine facts (docs/REPOSITORY-FORMAT.md section 5).
 */
const RUNNING = '.running.json';

const RF = { recursive: true, force: true };
const has = (file) => Boolean(fs.lstatSync(file, { throwIfNoEntry: false }));

/**
 * PL-209: a run's swap of its concepts that a killed Playout left halfway is finished or rolled back. The last run's
 * concepts wait in .replaced/ only during the swap, so .replaced/ is its marker: with no concepts/ beside it the new
 * ones never came in and the last run's go back; with concepts/ beside it the new ones are in and the last run's go.
 * Returns 'finished', 'rolled back' or null.
 */
function settleReplaced(dir) {
  const at = (file) => writeTarget(dir, path.join(dir, file)); // never through a link (PL-205)
  if (!has(at(REPLACED))) return null;
  if (has(at('concepts'))) { fs.rmSync(at(REPLACED), RF); return 'finished'; }
  renamePath(at(REPLACED), at('concepts'));
  return 'rolled back';
}

/** The autopilot folders whose run this process runs now (PL-396): run.json says running only while one does. */
const live = new Set();
/** The folder by its real path, so a project named another way (a link, other letter case) is still known as one. */
function liveKey(dir) {
  const full = path.resolve(dir);
  try { return fs.realpathSync.native(full); } catch { /* not made yet: before a first run's first save */ }
  try { return path.join(fs.realpathSync.native(path.dirname(full)), path.basename(full)); } catch { return full; }
}

/**
 * PL-396: whether the run in `dir` may still be going on. This process knows its own runs. A run that says running is
 * named in .running.json by the process running it: one on this machine goes on while that process is alive, and one on
 * another machine cannot be told, so it counts as going on. A run that names no process (written before runs named
 * theirs, or a clone made while it ran, the file being local-only), or names this process, which does not run it, ended
 * when its Playout did.
 */
function goingOn(dir, run) {
  if (live.has(liveKey(dir))) return true;
  if (run?.state !== 'running') return false;
  let by = null;
  try { by = readJson(writeTarget(dir, path.join(dir, RUNNING)), null); } catch { /* unreadable: names no process */ }
  if (!by || typeof by !== 'object') return false;
  if (by.host !== os.hostname()) return true;
  return Number.isInteger(by.pid) && by.pid !== process.pid && processAlive(by.pid);
}

/** PL-396: a run its Playout left running is marked stopped, saying so plainly and what stayed on the canvas. */
function stopLeftRun(dir, file, run) {
  const concepts = path.join(dir, 'concepts');
  const kept = fs.existsSync(concepts) && fs.readdirSync(concepts).some((n) => /^[1-3]$/.test(n) && fs.existsSync(path.join(concepts, n, 'concept.json')));
  writeJson(file, {
    ...run, state: 'stopped', finished: now(), now: [],
    steps: (Array.isArray(run.steps) ? run.steps : []).map((s) => (s?.state === 'running' ? { ...s, state: 'stopped' } : s)),
    note: `Playout stopped while this run was going. ${kept ? 'The concepts on the canvas are kept.' : 'No concepts were kept.'}`,
  });
}

/**
 * On start (PL-209): settles a run's swap of its concepts (settleReplaced), removes the .drawing/ of a run that was
 * killed before it ended (concepts drawn there were never in), and marks a run.json its Playout left running as stopped
 * (PL-396). A run that is going on (goingOn) is left as it is. Returns what it did ('finished' or 'rolled back' for the
 * swap, else 'stopped', or 'cleared' for the drawing alone) or null.
 */
export function settleRun(dir) {
  if (!fs.existsSync(dir)) return null;
  const file = writeTarget(dir, path.join(dir, 'run.json'));
  let run = null;
  try { run = readJson(file, null); } catch { /* an unreadable run.json is not a run to mark */ }
  if (goingOn(dir, run)) return null;
  fs.rmSync(writeTarget(dir, path.join(dir, RUNNING)), { force: true }); // a run that is not going on names no process
  const outcome = settleReplaced(dir);
  const drawing = writeTarget(dir, path.join(dir, DRAWING));
  const cleared = has(drawing);
  if (cleared) fs.rmSync(drawing, RF);
  const stopped = run?.state === 'running';
  if (stopped) stopLeftRun(dir, file, run);
  return outcome ?? (stopped ? 'stopped' : cleared ? 'cleared' : null);
}

/** The last run as the app shows it: run.json, and the concepts drawn so far with their files. Null before any run. */
export function readAutopilot(projectDir, featureId) {
  const dir = autopilotDir(projectDir, featureId);
  const run = readJson(path.join(dir, 'run.json'), null);
  if (!run) return null;
  const folder = path.join(dir, 'concepts');
  const numbers = fs.existsSync(folder) ? fs.readdirSync(folder).filter((n) => /^[1-3]$/.test(n)).sort() : [];
  const concepts = numbers.flatMap((n) => {
    const concept = readJson(path.join(folder, n, 'concept.json'), null);
    return concept ? [{ n: Number(n), name: concept.name, pitch: concept.pitch, screens: concept.screens, spec: `concepts/${n}/spec.md` }] : [];
  });
  return { ...run, concepts };
}

const system = (name) => `${steering()}\n\n${guide(`stages/${name}.md`)}`;

/** The first device and pose with its screen size from the device kit, as the drawing workers draw at it. */
export function deviceSize(primary) {
  const [target, state] = primary.split('/');
  const region = DV.viewport(target, state)?.regions?.find((r) => r.role === 'main');
  const name = `${deviceById(target)?.name ?? target}, ${state}`;
  return region ? `${name}: ${region.w} x ${region.h} ${region.unit} (draw each screen at this size, 1 ${region.unit} = 1 CSS px)` : name;
}

/** The research workers (PL-208): one per source, each a stage of its own guidance. */
const SOURCES = [
  { id: 'competitors', stage: 'scout', label: 'Finding the competitors and what they offer', shape: 'scout' },
  { id: 'reviews', stage: 'reviews', label: 'Reading App Store reviews', shape: 'complaints', tool: 'app-store-reviews', web: true },
  { id: 'community', stage: 'community', label: 'Reading forum and Reddit posts', shape: 'complaints', tool: 'web-search', web: true },
];

/** What a complaints worker gets wrong: fewer than three competitors covered, or a complaint without its page. */
function complaintsProblems(value, web) {
  const problems = [];
  const covered = new Set([...value.complaints.map((c) => c.competitor), ...value.missing.map((m) => m.competitor)].map((n) => n.trim().toLowerCase()));
  if (covered.size < 3) problems.push({ path: 'complaints', msg: 'cover at least three of the main competitors: first-hand complaints with their source, or a "missing" entry saying plainly you found none' });
  if (web) value.complaints.forEach((c, i) => { if (!/^https?:\/\//.test(c.source.ref ?? '')) problems.push({ path: `complaints[${i}].source.ref`, msg: 'give the URL of the page the complaint is on' }); });
  return problems;
}

/** research.md from the workers' reports: the field, then first-hand complaints per competitor, then every source. */
export function researchMarkdown({ field, reports, web }) {
  const named = [...(field?.competitors ?? [])];
  const key = (name) => name.trim().toLowerCase();
  for (const r of reports) for (const c of r.value.complaints) if (!named.some((n) => key(n) === key(c.competitor))) named.push(c.competitor);
  const lines = ['## First-hand complaints', ''];
  if (!reports.length) lines.push(web ? 'No reviews or community posts were read in this run.' : 'Research ran from memory, so no first-hand complaints were read: every complaint here is assumed.', '');
  else {
    for (const name of named) {
      const said = reports.flatMap((r) => r.value.complaints.filter((c) => key(c.competitor) === key(name)).map((c) => ({ ...c, from: r.label })));
      const why = reports.flatMap((r) => r.value.missing.filter((m) => key(m.competitor) === key(name)).map((m) => `${r.label}: ${m.why}`));
      lines.push(`### ${name}`, '');
      if (said.length) for (const c of said) lines.push(`- ${c.complaint} (${c.source.ref ? `[${c.source.title}](${c.source.ref})` : c.source.title})`);
      else lines.push(`- Could not find first-hand complaints about ${name}.${why.length ? ` ${why.join(' ')}` : ''}`);
      lines.push('');
    }
  }
  const sources = [...(field?.sources ?? []), ...reports.flatMap((r) => r.value.complaints.map((c) => c.source))]
    .filter((s, i, all) => all.findIndex((x) => (x.ref ?? x.title) === (s.ref ?? s.title)) === i)
    .map((s) => `- ${s.ref ? `[${s.title}](${s.ref})` : s.title}`);
  return `${(field?.markdown ?? '## Competitors\n\nThe competitors could not be researched in this run.').trim()}\n\n${lines.join('\n').trim()}\n\n## Sources\n\n${sources.join('\n') || '- None: written from what the agent knows, so every claim is assumed.'}\n`;
}

/** The keys stored under these names, as a Map of name to key; a name with no key (or a store that fails) is left out. */
async function keysFor(names, readSecret) {
  const keys = new Map();
  for (const name of names) {
    const key = await Promise.resolve().then(() => readSecret(name)).catch(() => null);
    if (typeof key === 'string' && key.trim()) keys.set(name, key.trim());
  }
  return keys;
}

export async function runAutopilot(ctx) {
  const started = Date.now();
  const dir = autopilotDir(ctx.projectDir, ctx.featureId);
  const record = ctx.record;
  const concept = conceptOf(record);
  if (!concept) throw new Error('Autopilot designs concepts: this brief is not a concept.');
  const researchRoute = agentRoute(routeFor(ctx, 'research'), ctx.discovery?.research?.[0]);
  const lookup = lookupFor(ctx, 'scout', researchRoute);
  // The toolbox as the project set it (PL-183): what is on, plus the person's own; App Store reviews only for iOS.
  const ios = shipsToIos(featureTargetIds(record, ctx.project.settings));
  const toolsOn = runTools({ web: lookup.mode === 'web', ios, choices: ctx.project.settings.autopilot });
  // PL-200: a keyed tool that is on is connected to the research agent for this run, its key read from the OS
  // credential store into memory only (`ctx.deps.readSecret` in tests). A provider Playout cannot connect is told to skip it.
  const { tools, servers } = lookup.mode === 'web' && connectsMcp(researchRoute.provider)
    ? connectTools(toolsOn, await keysFor(credentialsFor(toolsOn), ctx.deps?.readSecret ?? osSecret))
    : { tools: toolsOn, servers: [] };
  const run = { state: 'running', started: now(), finished: null, tools: tools.map((t) => t.id), now: [], steps: [], assumptions: [] };
  const asks = [];
  const stopped = () => Boolean(ctx.signal?.aborted);
  const core = await useCore(ctx);
  const shapeOf = (name) => block('output shape', core.describe(AUTOPILOT_SHAPES[name]));
  const drawing = path.join(dir, DRAWING);

  emit(ctx, 'stage-start', 'autopilot', `${researchRoute.provider} ${researchRoute.model ?? ''} ${researchRoute.effort ?? ''}`.trim());
  const at = (file) => writeTarget(dir, path.join(dir, file)); // every write: no link on the way out of autopilot/ (PL-205)
  const save = (text) => {
    writeJson(at('run.json'), run);
    ctx.onEvent?.({ type: 'status', stage: 'autopilot', text: text ?? run.now.at(-1)?.label ?? 'Autopilot', autopilot: readAutopilot(ctx.projectDir, ctx.featureId) });
  };
  const begin = (id, label, worker) => {
    run.steps.push({ id, label, state: 'running', worker });
    run.now.push({ worker, label, since: now() });
    save(label);
  };
  /** A worker's live line says what its agent does now; its step keeps the worker's own label. */
  const say = (worker, label) => {
    const line = run.now.find((n) => n.worker === worker);
    if (!line || line.label === label || run.state !== 'running') return;
    line.label = label;
    save(label);
  };
  const end = (id, state, label) => {
    const step = run.steps.find((s) => s.id === id);
    Object.assign(step, { state, ...(label ? { label } : {}) });
    run.now = run.now.filter((n) => n.worker !== step.worker);
    save(step.label);
  };
  let closed = null;
  const close = (state, error) => {
    if (closed) return closed;
    // The drawn concepts replace the last run's only when this run has some to show (PL-208). The last run's are moved
    // aside first and put back when the swap fails (Windows refuses a rename while a file in it is open), so a failed
    // swap never leaves the canvas empty.
    const fresh = fs.existsSync(drawing) && fs.readdirSync(path.join(drawing)).some((n) => /^[1-3]$/.test(n) && fs.existsSync(path.join(drawing, n, 'concept.json')));
    const earlier = readAutopilot(ctx.projectDir, ctx.featureId)?.concepts.length ?? 0;
    if (fresh && (state === 'done' || (state === 'stopped' && !earlier))) {
      const concepts = at('concepts'); // never through a link (PL-205)
      const aside = at(REPLACED);
      try {
        settleReplaced(dir); // the last run's concepts a killed swap left aside come back first, never removed (PL-209)
        if (fs.existsSync(concepts)) fs.renameSync(concepts, aside);
        try {
          fs.renameSync(drawing, concepts);
        } catch (swap) {
          if (fs.existsSync(aside)) fs.renameSync(aside, concepts);
          throw swap;
        }
        fs.rmSync(aside, { recursive: true, force: true });
      } catch (swap) {
        state = 'failed';
        error = `The new concepts could not replace the earlier ones (${swap.code ?? 'the folder was busy'}), so the earlier ones are kept. Run autopilot again.`;
      }
    }
    try { fs.rmSync(drawing, { recursive: true, force: true }); } catch { /* the next run clears it first */ }
    run.state = state;
    run.finished = now();
    run.now = [];
    if (error) run.error = error;
    for (const step of run.steps) if (step.state === 'running') step.state = state === 'stopped' ? 'stopped' : 'failed';
    save(state === 'done' ? 'Autopilot finished' : state === 'stopped' ? 'Autopilot stopped' : error);
    unmark();
    const entry = recordRun(ctx, { stage: 'autopilot', started, asks: asks.length ? asks : [{ ...researchRoute, ok: false, errors: [], tries: 0 }], ok: state === 'done', errors: error ? [error] : [] });
    emit(ctx, 'stage-end', 'autopilot', summary(entry));
    closed = { ok: state === 'done', result: { state, concepts: readAutopilot(ctx.projectDir, ctx.featureId).concepts.length }, error };
    return closed;
  };
  // PL-396: while it runs, this process is named in the local-only .running.json (and known in `live`), so a later start
  // can tell a run that is going on from one its Playout left. Both go once the run has ended, however it ends.
  const unmark = () => {
    live.delete(liveKey(dir));
    try { fs.rmSync(at(RUNNING), { force: true }); } catch { /* the next start removes it */ }
  };
  writeJson(at(RUNNING), { pid: process.pid, host: os.hostname(), started: run.started });
  live.add(liveKey(dir));
  // Stop ends the run at once (PL-208): its workers' agents are told to stop and nothing they return is written.
  let onAbort;
  const aborted = new Promise((resolve) => {
    onAbort = () => resolve(close('stopped'));
    if (stopped()) onAbort();
    else ctx.signal?.addEventListener('abort', onAbort, { once: true });
  });
  const driving = drive();
  driving.catch(() => {}); // after a stop the run has ended; what its workers do next is not waited for
  try {
    return await Promise.race([driving, aborted]);
  } catch (error) {
    // Anything unexpected still ends the run: run.json never stays "running" behind a finished job.
    if (run.state === 'running') return close('failed', `Autopilot failed: ${error.message}`);
    throw error;
  } finally {
    ctx.signal?.removeEventListener('abort', onAbort);
    unmark();
  }

  async function drive() {

  run.steps.push({ id: 'brief', label: 'Read the brief', state: 'done', worker: 'orchestrator' });
  const brief = block('Brief', record.brief.text);
  const settings = block('Concept settings', { depth: concept.depth, first_device: concept.primary, market_research: concept.market });

  // 1. Research: one worker per source, all at once, each with its own live line.
  const web = lookup.mode === 'web';
  const sources = SOURCES.filter((s) => s.id === 'competitors' || (web && run.tools.includes(s.tool)));
  const researchTools = toolsFor(tools, 'research');
  const researched = await Promise.all(sources.map(async (source) => {
    const id = `research-${source.id}`;
    begin(id, source.label, id);
    const memo = {};
    const watched = { ...ctx, onEvent: (e) => { if (e.type === 'agent') { const line = researchLine(e.text, memo); if (line) say(id, line); } ctx.onEvent?.(e); } };
    const ask = (retry) => askForShape(watched, {
      label: source.stage, route: researchRoute, system: system(source.stage), shape: AUTOPILOT_SHAPES[source.shape], ...lookup.access,
      ...(servers.length ? { mcp: servers } : {}),
      check: source.shape === 'complaints' ? (value) => complaintsProblems(value, web) : undefined,
      prompt: [brief, settings, block('tools', researchTools), block('mode', lookup.mode),
        retry ? block('retry', retry) : null, shapeOf(source.shape)].filter(Boolean).join('\n\n'),
    });
    let reply = await ask();
    asks.push(reply);
    // App Store reviews and posts can come back empty: one more try, with the fallbacks spelled out.
    if (source.shape === 'complaints' && !stopped() && (!reply.ok || !reply.value.complaints.length)) {
      say(id, `${source.label}: trying again with fallbacks`);
      reply = await ask(reply.ok
        ? 'The first try found no first-hand complaints. Use the fallbacks in your guidance now (other storefronts, most helpful reviews, the app pages, other forums) before saying none exist.'
        : `The first try failed (${reply.errors.at(-1) ?? 'no reply'}). Try again, using the fallbacks in your guidance.`);
      asks.push(reply);
    }
    if (stopped()) return null;
    const found = reply.ok && source.shape === 'complaints' ? reply.value.complaints.length : null;
    end(id, reply.ok ? 'done' : 'failed', reply.ok
      ? source.shape === 'scout' ? `Found ${reply.value.competitors?.length ?? 0} competitor${reply.value.competitors?.length === 1 ? '' : 's'} in ${reply.value.sources.length} source${reply.value.sources.length === 1 ? '' : 's'}` : `${source.label.replace(/^Reading /, 'Read ')}: ${found} complaint${found === 1 ? '' : 's'}`
      : `${source.label} did not finish: ${reply.errors.at(-1) ?? 'no reply'}`);
    return { source, reply };
  }));
  if (stopped()) return close('stopped');
  const field = researched.find((r) => r.source.id === 'competitors');
  if (!field.reply.ok) return close('failed', `Research failed: ${field.reply.errors.at(-1) ?? 'no reply'}`);
  const reports = researched.filter((r) => r.source.shape === 'complaints' && r.reply.ok).map((r) => ({ label: r.source.id === 'reviews' ? 'App Store reviews' : 'Community posts', value: r.reply.value }));
  const research = researchMarkdown({ field: field.reply.value, reports, web });
  writeFileAtomic(at('research.md'), research);

  // 2. The orchestrator answers the research's questions and decides the concepts.
  begin('concepts', 'Answering open questions and choosing concepts', 'orchestrator');
  const route = routeFor(ctx, 'visual');
  const decided = await askForShape(ctx, {
    label: 'concepts', route, system: system('concepts'), shape: AUTOPILOT_SHAPES.concepts,
    check: (value) => conceptsProblems(value, concept.depth),
    prompt: [brief, settings, block('screens per concept', screensFor(concept.depth).whole
      ? 'The whole app: typically 8 to 12 screens (6 at the least), as your guidance says.'
      : 'Shallow depth: the shortest journey that shows the idea, 3 to 5 screens.'),
    block('Research', research), block('questions', field.reply.value.questions),
      shapeOf('concepts')].join('\n\n'),
  });
  asks.push(decided);
  if (stopped()) return close('stopped');
  if (!decided.ok) return close('failed', `Choosing concepts failed: ${decided.errors.at(-1) ?? 'no reply'}`);
  run.assumptions = decided.value.assumptions;
  const chosen = distinctConcepts(decided.value.concepts);
  const dropped = decided.value.concepts.length - chosen.length;
  end('concepts', 'done', `${chosen.length} concept${chosen.length === 1 ? '' : 's'} chosen${dropped ? ` (${dropped} too alike dropped)` : ''}`);

  // 3. Every concept at once; in each, the entry screen first, then the rest a few screens per worker. The concepts
  // are drawn in .drawing/ and swapped in when the run ends, so the last run's stay on the canvas until then.
  fs.rmSync(drawing, { recursive: true, force: true });
  const drawn = await Promise.all(chosen.map((c, i) => drawConcept(c, i + 1)));
  if (stopped()) return close('stopped');
  return drawn.some(Boolean) ? close('done') : close('failed', 'No concept could be drawn.');

  async function drawConcept(c, n) {
    const batches = screenBatches(c.screens);
    const drawBatch = async (screens, k, reference) => {
      const id = `draw-${n}-${k + 1}`;
      const names = screens.map((s) => s.title).join(', ');
      begin(id, k === 0 ? `Drawing concept ${n}: ${c.name}, ${names} first` : `Drawing concept ${n}: ${c.name}, ${names}`, `concept-${n}-${k + 1}`);
      const ask = await askForShape(ctx, {
        label: `draw ${n}.${k + 1}`, route, system: system('draw'), shape: AUTOPILOT_SHAPES.draw,
        check: async (value) => [...drawProblems(value, screens, { strict: true }), ...await drawnSizeProblems(value, screens)],
        prompt: [brief, block('Research', research), block('Concept', c), block('draw these screens', screens),
          reference ? block(`style reference: ${reference.title}`, reference.html) : null,
          block('device', deviceSize(concept.primary)), block('tools', toolsFor(tools, 'draw')),
          shapeOf('draw')].filter(Boolean).join('\n\n'),
      });
      asks.push(ask);
      if (stopped()) return null;
      end(id, ask.ok ? 'done' : 'failed', ask.ok ? `Drew concept ${n}: ${names}` : `Concept ${n}: ${names} could not be drawn`);
      return ask.ok ? { screens, value: ask.value } : null;
    };
    const first = await drawBatch(batches[0], 0);
    if (!first) return false;
    const entry = first.value.screens.find((s) => s.id === batches[0][0].id);
    const rest = await Promise.all(batches.slice(1).map((screens, k) => drawBatch(screens, k + 1, { title: batches[0][0].title, html: entry.html })));
    if (stopped()) return false;
    // A concept keeps every screen that was drawn; a part that failed says so in its step.
    const parts = [first, ...rest.filter(Boolean)];
    const html = new Map(parts.flatMap((p) => p.value.screens.filter((s) => p.screens.some((x) => x.id === s.id)).map((s) => [s.id, s.html])));
    const screens = c.screens.filter((s) => html.has(s.id)).map((s) => ({ ...s, file: `screens/${s.id}.html` }));
    // PL-209: each concept is written whole to a temp folder, then renamed in: a failed save leaves no part of it.
    const folder = path.join(DRAWING, String(n));
    const temp = path.join(DRAWING, `.${n}.next`);
    try {
      at(path.join(folder, 'screens', '-')); // the folder it goes to, refused when it is a link or reaches one (PL-205)
      fs.rmSync(at(temp), RF);
      for (const screen of screens) writeFileAtomic(at(path.join(temp, screen.file)), html.get(screen.id));
      writeFileAtomic(at(path.join(temp, 'spec.md')), joinSpecs(parts.map((p) => p.value.spec), screens));
      writeJson(at(path.join(temp, 'concept.json')), { id: conceptSlug(c.name, n), name: c.name, pitch: c.pitch, wedge: c.wedge, direction: c.direction, screens, revision: 1 });
      renamePath(at(temp), at(folder));
    } catch (error) {
      try { fs.rmSync(at(temp), RF); } catch { /* the run's .drawing/ goes when it ends */ }
      begin(`save-${n}`, `Saving concept ${n}: ${c.name}`, `concept-${n}`);
      // PL-234: the file system's own message names the machine's paths; its code says what failed. Playout's own
      // refusals (writeTarget) name the folder inside the feature only.
      end(`save-${n}`, 'failed', error instanceof StoreError ? `Concept ${n}: ${c.name} could not be saved: ${error.message}`
        : `Concept ${n}: ${c.name} could not be saved (${error.code ?? 'the folder could not be written'}).`);
      return false;
    }
    return true;
  }
  }
}
