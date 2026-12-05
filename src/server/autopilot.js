// Concept autopilot (PL-181): one orchestrator run researches, answers its own questions, decides one to three distinct
// concepts and has a worker per concept draw them in parallel. It writes .playout/features/<id>/autopilot/
// (docs/REPOSITORY-FORMAT.md section 5) and tells the job what it is doing now after every change.
import fs from 'node:fs';
import path from 'node:path';

import { AUTOPILOT_SHAPES, conceptSlug, distinctConcepts, drawProblems, runTools, shipsToIos, toolsFor } from '../core/autopilot.js';
import { agentRoute } from '../core/discovery.js';
import { conceptOf } from '../core/concept.js';
import { deviceById, featureTargetIds } from '../core/targets.js';
import { DV } from '../../kits/devices/devices.js';
import { block, guide, steering } from './prompt.js';
import { askForShape, emit, lookupFor, now, recordRun, routeFor, summary, useCore } from './stage.js';
import { featureDir, readJson, writeFileAtomic, writeJson, writeTarget } from './store.js';

export const autopilotDir = (projectDir, featureId) => path.join(featureDir(projectDir, featureId), 'autopilot');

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
  const tools = runTools({ web: lookup.mode === 'web', ios, choices: ctx.project.settings.autopilot });
  const run = { state: 'running', started: now(), finished: null, tools: tools.map((t) => t.id), now: [], steps: [], assumptions: [] };
  const asks = [];
  const stopped = () => Boolean(ctx.signal?.aborted);
  const core = await useCore(ctx);
  const shapeOf = (name) => block('output shape', core.describe(AUTOPILOT_SHAPES[name]));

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
  const end = (id, state, label) => {
    const step = run.steps.find((s) => s.id === id);
    Object.assign(step, { state, ...(label ? { label } : {}) });
    run.now = run.now.filter((n) => n.worker !== step.worker);
    save(step.label);
  };
  const close = (state, error) => {
    run.state = state;
    run.finished = now();
    run.now = [];
    if (error) run.error = error;
    for (const step of run.steps) if (step.state === 'running') step.state = state === 'stopped' ? 'stopped' : 'failed';
    save(state === 'done' ? 'Autopilot finished' : state === 'stopped' ? 'Autopilot stopped' : error);
    const entry = recordRun(ctx, { stage: 'autopilot', started, asks, ok: state === 'done', errors: error ? [error] : [] });
    emit(ctx, 'stage-end', 'autopilot', summary(entry));
    return { ok: state === 'done', result: { state, concepts: readAutopilot(ctx.projectDir, ctx.featureId).concepts.length }, error };
  };
  try {
    return await drive();
  } catch (error) {
    // Anything unexpected still ends the run: run.json never stays "running" behind a finished job.
    if (run.state === 'running') return close('failed', `Autopilot failed: ${error.message}`);
    throw error;
  }

  async function drive() {

  run.steps.push({ id: 'brief', label: 'Read the brief', state: 'done', worker: 'orchestrator' });
  const brief = block('Brief', record.brief.text);
  const settings = block('Concept settings', { depth: concept.depth, first_device: concept.primary, market_research: concept.market });

  // 1. Research, with the toolbox.
  begin('research', 'Researching competitors, reviews and complaints', 'research');
  const scout = await askForShape(ctx, {
    label: 'scout', route: researchRoute, system: system('scout'), shape: AUTOPILOT_SHAPES.scout, ...lookup.access,
    prompt: [brief, settings, block('tools', toolsFor(tools, 'research')),
      block('mode', lookup.mode), shapeOf('scout')].join('\n\n'),
  });
  asks.push(scout);
  if (stopped()) return close('stopped');
  if (!scout.ok) return close('failed', `Research failed: ${scout.errors.at(-1) ?? 'no reply'}`);
  const sources = scout.value.sources.map((s) => `- ${s.ref ? `[${s.title}](${s.ref})` : s.title}`).join('\n');
  const research = `${scout.value.markdown.trim()}\n\n## Sources\n\n${sources || '- None: written from what the agent knows, so every claim is assumed.'}\n`;
  writeFileAtomic(at('research.md'), research);
  const read = scout.value.sources.length;
  end('research', 'done', `Researched ${read} source${read === 1 ? '' : 's'}`);

  // 2. The orchestrator answers the research's questions and decides the concepts.
  begin('concepts', 'Answering open questions and choosing concepts', 'orchestrator');
  const route = routeFor(ctx, 'visual');
  const decided = await askForShape(ctx, {
    label: 'concepts', route, system: system('concepts'), shape: AUTOPILOT_SHAPES.concepts,
    check: (value) => (value.concepts.length < 1 || value.concepts.length > 3 ? [{ path: 'concepts', msg: 'decide one to three concepts' }] : []),
    prompt: [brief, settings, block('Research', research), block('questions', scout.value.questions),
      shapeOf('concepts')].join('\n\n'),
  });
  asks.push(decided);
  if (stopped()) return close('stopped');
  if (!decided.ok) return close('failed', `Choosing concepts failed: ${decided.errors.at(-1) ?? 'no reply'}`);
  run.assumptions = decided.value.assumptions;
  const chosen = distinctConcepts(decided.value.concepts);
  const dropped = decided.value.concepts.length - chosen.length;
  end('concepts', 'done', `${chosen.length} concept${chosen.length === 1 ? '' : 's'} chosen${dropped ? ` (${dropped} too alike dropped)` : ''}`);

  // 3. One worker per concept, all at once. Only now are the last run's concepts cleared, so a run that stops or fails
  // before drawing keeps them; concepts of two runs are never mixed.
  fs.rmSync(at('concepts'), { recursive: true, force: true });
  const drawn = await Promise.all(chosen.map(async (c, i) => {
    const n = i + 1;
    const id = `draw-${n}`;
    begin(id, `Drawing concept ${n}: ${c.name}`, `concept-${n}`);
    const ask = await askForShape(ctx, {
      label: `draw ${n}`, route, system: system('draw'), shape: AUTOPILOT_SHAPES.draw,
      check: (value) => drawProblems(value, c.screens),
      prompt: [brief, block('Research', research), block('Concept', c), block('device', deviceSize(concept.primary)),
        block('tools', toolsFor(tools, 'draw')),
        shapeOf('draw')].join('\n\n'),
    });
    asks.push(ask);
    if (stopped()) return false;
    if (!ask.ok) {
      end(id, 'failed', `Concept ${n}: ${c.name} could not be drawn`);
      return false;
    }
    const folder = path.join('concepts', String(n));
    const screens = c.screens.map((s) => ({ ...s, file: `screens/${s.id}.html` }));
    try {
      for (const screen of ask.value.screens) {
        if (screens.some((s) => s.id === screen.id)) writeFileAtomic(at(path.join(folder, 'screens', `${screen.id}.html`)), screen.html);
      }
      writeFileAtomic(at(path.join(folder, 'spec.md')), `${ask.value.spec.trim()}\n`);
      writeJson(at(path.join(folder, 'concept.json')), { id: conceptSlug(c.name, n), name: c.name, pitch: c.pitch, wedge: c.wedge, direction: c.direction, screens, revision: 1 });
    } catch (error) {
      end(id, 'failed', `Concept ${n}: ${c.name} could not be saved: ${error.message}`);
      return false;
    }
    end(id, 'done', `Drew concept ${n}: ${c.name}`);
    return true;
  }));
  if (stopped()) return close('stopped');
  return drawn.some(Boolean) ? close('done') : close('failed', 'No concept could be drawn.');
  }
}
