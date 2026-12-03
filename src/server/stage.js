// Runs one agent stage: prompt, agent, JSON out of the reply, checks, one repair call, save.
import fs from 'node:fs';
import path from 'node:path';

import { STAGES } from '../core/shapes.js';
import { buildPrompt, catalogFor, kitCatalog, loadCore, RESEARCH_MODE, repairPrompt, wiresShape } from './prompt.js';
import { addMetric, hasSources, playoutHome, readProject, readRecord, saveRecord } from './store.js';

export const RECORD_STAGES = ['ground', 'research', 'facts', 'decisions', 'layout', 'plan'];

const STAGE_TIMEOUT_MS = 20 * 60_000;
const BUILD_TIMEOUT_MS = 60 * 60_000;
const MAX_ERRORS_SENT = 40;
const USAGE_KEYS = ['input', 'output', 'cache_read', 'cache_write', 'reasoning', 'total'];

// ---------- the seam to every module written elsewhere ----------
// `ctx.deps` may replace `runAgent`, `detectProviders`, `core` or `sheets`; tests pass fakes.

export const useCore = async (ctx) => ctx.deps?.core ?? loadCore();
export const useRunner = async (ctx) => ctx.deps?.runAgent ?? (await import('./runner/index.js')).runAgent;
export const useDetect = async (ctx) => ctx.deps?.detectProviders ?? (await import('./runner/index.js')).detectProviders;
export const useSheets = async (ctx) => ctx.deps?.sheets ?? import('./sheets.js');

// ---------- context ----------

/** `routing.<stage>` of `over` replaces the same stage of `base` field by field. */
export function mergeRouting(base = {}, over = {}) {
  const merged = { ...base };
  for (const [stage, fields] of Object.entries(over)) merged[stage] = { ...merged[stage], ...fields };
  return merged;
}

/** @returns {{ projectDir: string, featureId: string, project: object, record: object, routing: object, onEvent: Function, deps?: object }} */
export function openContext(dir, featureId, { routing, onEvent = () => {}, deps, signal } = {}) {
  const project = readProject(dir);
  return {
    projectDir: project.dir,
    featureId,
    project,
    record: readRecord(project.dir, featureId),
    routing: mergeRouting(project.settings.routing, routing),
    onEvent,
    deps,
    signal,
  };
}

/** The routing of one step: the default, overridden field by field by `routing.<name>`. */
export function routeFor(ctx, name) {
  const route = { ...ctx.routing?.default, ...ctx.routing?.[name] };
  if (!route.provider) throw new Error(`no agent for "${name}": set routing.default.provider in .playout/playout.json`);
  return route;
}

export const emit = (ctx, type, stage, text) => ctx.onEvent?.({ type, stage, text });

export const now = () => new Date().toISOString();

/** Who did something, as the record's operations want it: they never read a clock themselves. */
export const actor = (by, seat) => ({ by, seat, at: now() });

/** Record operations return `{ record, log }`. */
const unwrap = (result) => (result?.record ? result : { record: result, log: null });

/** Applies one operation to the record as it is on disk now, so changes made meanwhile are kept. */
export function update(ctx, operation) {
  const { record, log } = unwrap(operation(readRecord(ctx.projectDir, ctx.featureId)));
  saveRecord(ctx.projectDir, record, log);
  ctx.record = record;
  return record;
}

// ---------- one shaped reply ----------

/** The JSON value in a reply, also when a code fence or a sentence surrounds it. */
export function extractJson(text) {
  const source = String(text ?? '').trim();
  try {
    return JSON.parse(source);
  } catch {
    // look for it inside the text
  }
  let best = null;
  for (let start = 0; start < source.length; start++) {
    if (source[start] !== '{' && source[start] !== '[') continue;
    const end = closingBracket(source, start);
    if (end === -1) continue;
    try {
      const value = JSON.parse(source.slice(start, end + 1));
      if (!best || end - start > best.length) best = { value, length: end - start };
      start = end;
    } catch {
      // not JSON from here; try the next bracket
    }
  }
  if (best) return best.value;
  throw new Error(source ? 'no complete JSON value found in the reply' : 'the reply was empty');
}

function closingBracket(text, start) {
  let depth = 0;
  let quoted = false;
  for (let i = start; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '\\') i++;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === '{' || char === '[') depth++;
    else if (char === '}' || char === ']') {
      if (--depth === 0) return i;
    }
  }
  return -1;
}

const lines = (errors) => errors.map((e) => (e.path ? `${e.path}: ${e.msg}` : e.msg));

function inspect(core, text, shape, check) {
  let value;
  try {
    value = extractJson(text);
  } catch (error) {
    return { errors: [error.message] };
  }
  const shaped = core.validate(shape, value);
  if (!shaped.ok) return { errors: lines(shaped.errors) };
  return { value, errors: check ? lines(check(value)) : [] };
}

/**
 * Asks an agent for one JSON value of a shape. A reply that fails the checks gets exactly one repair call.
 * `repairTools` and `repairContext: false` keep a repair from redoing work that is already on disk.
 * @returns {Promise<{ ok: boolean, value?: any, errors: string[], tries: number, usage: object, cost_usd: number|null,
 *   provider: string, model: string|null, effort: string|null }>}
 */
export async function askForShape(ctx, { label, route, system, prompt, shape, check, tools = 'none', cwd, addDirs, commands, repairTools = tools, repairContext = true }) {
  const core = await useCore(ctx);
  const runAgent = await useRunner(ctx);
  const scratch = path.join(playoutHome(), 'scratch');
  if (!cwd) fs.mkdirSync(scratch, { recursive: true });
  const call = (text, callTools) =>
    runAgent({
      provider: route.provider,
      model: route.model,
      effort: route.effort,
      system,
      prompt: text,
      // An empty folder keeps a project's own instruction files out of stages that read nothing.
      cwd: cwd ?? scratch,
      tools: callTools,
      addDirs,
      commands: callTools === 'write' ? commands : undefined,
      timeoutMs: route.timeout_ms ?? (tools === 'write' ? BUILD_TIMEOUT_MS : STAGE_TIMEOUT_MS),
      signal: ctx.signal,
      onEvent: (e) => e.type !== 'text' && emit(ctx, 'agent', label, e.text),
    });

  const replies = [await call(prompt, tools)];
  const errors = [];
  let result = null;
  if (replies[0].ok) {
    result = inspect(core, replies[0].text, shape, check);
    errors.push(...result.errors);
    if (result.errors.length) {
      emit(ctx, 'note', label, `the reply had ${result.errors.length} error(s), asking for a corrected one`);
      const again = repairPrompt({ prompt: repairContext ? prompt : null, reply: replies[0].text, errors: result.errors.slice(0, MAX_ERRORS_SENT), core, shape });
      replies.push(await call(again, repairTools));
      result = replies[1].ok ? inspect(core, replies[1].text, shape, check) : null;
      errors.push(...(result ? result.errors.map((e) => `after repair: ${e}`) : [`after repair: ${replies[1].error}`]));
    }
  } else errors.push(replies[0].error);

  const ok = Boolean(result) && result.errors.length === 0;
  const last = replies.at(-1);
  return {
    ok,
    value: ok ? result.value : undefined,
    errors,
    tries: replies.length,
    ...spent(replies),
    provider: last.provider ?? route.provider,
    model: last.model ?? route.model ?? null,
    effort: last.effort ?? route.effort ?? null,
  };
}

function spent(parts) {
  const usage = Object.fromEntries(USAGE_KEYS.map((key) => [key, parts.reduce((sum, p) => sum + (p.usage?.[key] ?? 0), 0)]));
  const costs = parts.map((p) => p.cost_usd).filter((c) => typeof c === 'number');
  return { usage, cost_usd: costs.length ? costs.reduce((a, b) => a + b, 0) : null };
}

/** Builds the RunEntry of one step from its asks and stores it in the record and in metrics.json. */
export function recordRun(ctx, { stage, started, asks, ok, errors = asks.flatMap((a) => a.errors), note }) {
  const { provider, model, effort } = asks[0];
  const entry = {
    stage,
    at: new Date(started).toISOString(),
    ok,
    provider,
    model,
    effort,
    ms: Date.now() - started,
    ...spent(asks),
    tries: asks.reduce((sum, a) => sum + a.tries, 0),
    errors,
    ...(note ? { note } : {}),
  };
  update(ctx, (record) => ({
    record: { ...record, runs: [...(record.runs ?? []), entry] },
    log: { at: now(), by: 'playout', seat: 'agent', op: 'run', args: { stage, ok } },
  }));
  addMetric(ctx.projectDir, ctx.featureId, entry);
  return entry;
}

// ---------- pipeline stages ----------

function access(ctx, stage) {
  const { project } = ctx;
  if (stage === 'ground' && hasSources(project.repoDir)) return { tools: 'read', cwd: project.repoDir };
  return { tools: 'none' };
}

/** Runs one record stage and applies its output. Returns the stored RunEntry; `ok: false` leaves the stage as it was. */
export async function runStage(ctx, stageName) {
  if (!RECORD_STAGES.includes(stageName)) throw new Error(`unknown stage "${stageName}": use one of ${RECORD_STAGES.join(', ')}`);
  const started = Date.now();
  const core = await useCore(ctx);
  const route = routeFor(ctx, stageName);
  const { settings } = ctx.project;
  const offline = stageName === 'research' && settings.research !== RESEARCH_MODE;
  if (offline) emit(ctx, 'note', stageName, 'the agent runner cannot browse yet: research runs from memory and every finding is "assumed"');
  // `ground` is held against the kit, also when it runs again; every later stage against what ground found.
  const catalog = stageName === 'ground' ? kitCatalog(ctx.project) : catalogFor(ctx.project, ctx.record);
  const checkContext = { record: ctx.record, project: { ...settings, research: RESEARCH_MODE }, catalog };
  const check = (value) => core.checkStage(stageName, value, checkContext);
  emit(ctx, 'stage-start', stageName, `${route.provider} ${route.model ?? ''} ${route.effort ?? ''}`.trim());

  const run = stageName === 'decisions' && route.split ? splitDecisions : oneReply;
  const { asks, ok, value, errors } = await run(ctx, { stageName, route, check, core });

  let applied = ok;
  let problem = null;
  if (ok) {
    try {
      update(ctx, (record) => core.applyStage(record, stageName, value, actor('agent', 'agent')));
    } catch (error) {
      applied = false;
      problem = `could not apply the output: ${error.message}`;
    }
  }
  const all = errors ?? asks.flatMap((a) => a.errors);
  const note = offline ? `asked for "${settings.research}" research, ran in "${RESEARCH_MODE}": the runner cannot browse` : undefined;
  const entry = recordRun(ctx, { stage: stageName, started, asks, ok: applied, errors: problem ? [...all, problem] : all, note });
  emit(ctx, 'stage-end', stageName, summary(entry));
  return entry;
}

export const summary = (entry) =>
  `${entry.ok ? 'done' : 'failed'} in ${Math.round(entry.ms / 1000)} s, ${entry.usage.total} tokens, ${entry.tries} call(s)${entry.ok ? '' : `: ${entry.errors.slice(-3).join('; ')}`}`;

async function oneReply(ctx, { stageName, route, check }) {
  const built = await buildPrompt(stageName, { project: ctx.project, record: ctx.record, core: await useCore(ctx) });
  const ask = await askForShape(ctx, { label: stageName, route, ...built, shape: STAGES[stageName], check, ...access(ctx, stageName) });
  return { asks: [ask], ok: ask.ok, value: ask.value };
}

// ---------- decisions in two steps: the questions first, then one call per screen decision for its wireframes ----------

// Stands in for a wire not drawn yet. Distinct per option, since two options may not share a drawing.
const placeholder = (option) => ({ nav: { title: option.id }, body: [] });

/** The decisions with the wires of `wired` (decision id → option id → wire); other screen options get a placeholder. */
function withWires(output, wired = new Map()) {
  return {
    ...output,
    decisions: output.decisions.map((d) => {
      if (d.kind !== 'screen') return d;
      return { ...d, options: d.options.map((o) => ({ ...o, wire: wired.get(d.id)?.get(o.id) ?? placeholder(o) })) };
    }),
  };
}

const byOption = (reply) => new Map(reply.wires.map((w) => [w.option, w.wire]));

async function splitDecisions(ctx, { route, check, core }) {
  const input = { project: ctx.project, record: ctx.record, core };
  const first = await askForShape(ctx, {
    label: 'decisions',
    route,
    ...(await buildPrompt('decisions', { ...input, extra: { noWires: true } })),
    shape: STAGES.decisions,
    check: (value) => check(withWires(value)),
  });
  if (!first.ok) return { asks: [first], ok: false };

  const screens = first.value.decisions.filter((d) => d.kind === 'screen');
  const drawings = await Promise.all(
    screens.map(async (decision) => {
      const label = `decisions/${decision.id}`;
      return askForShape(ctx, {
        label,
        route,
        ...(await buildPrompt('decisions', { ...input, extra: { wiresFor: decision.id, drafted: first.value } })),
        shape: wiresShape,
        check: (reply) => {
          const wires = byOption(reply);
          const missing = decision.options.filter((o) => !wires.has(o.id));
          if (missing.length || wires.size !== decision.options.length) {
            return [{ path: 'wires', msg: `give exactly one wire for each option: ${decision.options.map((o) => o.id).join(', ')}` }];
          }
          return check(withWires(first.value, new Map([[decision.id, wires]])));
        },
      });
    }),
  );
  const asks = [first, ...drawings];
  if (drawings.some((d) => !d.ok)) return { asks, ok: false };

  const value = withWires(first.value, new Map(screens.map((d, i) => [d.id, byOption(drawings[i].value)])));
  const merged = lines(check(value));
  return { asks, ok: merged.length === 0, value, errors: [...asks.flatMap((a) => a.errors), ...merged] };
}
