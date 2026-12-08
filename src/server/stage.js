// Runs one agent stage: prompt, agent, JSON out of the reply, checks, one repair call, save.
import { canonicalValue, collectUsedProfileEntries, profileRefFor, projectProfileToGround } from '../core/profile.js';
import { profileForFeature, resolveProfileForPrompt } from './profile-http.js';
import fs from 'node:fs';
import path from 'node:path';

import { settingsForSlice } from '../core/record.js';
import { STAGES } from '../core/shapes.js';
import { agentRoute, canBrowse, canReadCode, discoveryOf, stageRoute, webReference } from '../core/discovery.js';
import { conceptOf } from '../core/concept.js';
import { buildPrompt, catalogFor, editsPrompt, featureKit, kitCatalog, loadCore, RESEARCH_MODE, repairPrompt, wiresShape } from './prompt.js';
import { kitMetadata, resolveKit } from './component-kits.js';
import { addMetric, localFeatureDir, playoutHome, readProject, readRecord, recordRevision, saveRecord } from './store.js';
import { workspace } from './folders.js';
import { holdUnsupportedClaims } from '../core/evidence.js';
import { onSpace, readSpace } from './work-trees.js';

export const RECORD_STAGES = ['ground', 'research', 'facts', 'decisions', 'layout', 'plan'];

const STAGE_TIMEOUT_MS = 20 * 60_000;
const BUILD_TIMEOUT_MS = 60 * 60_000;
const MAX_ERRORS_SENT = 40;
const USAGE_KEYS = ['input', 'output', 'cache_read', 'cache_write', 'reasoning', 'total'];

// ---------- the seam to every module written elsewhere ----------
// `ctx.deps` may replace `runAgent`, `detectProviders`, `core`, `sheets` or `readSecret`; tests pass fakes.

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
  const record = readRecord(project.dir, featureId);
  // Once the feature has its own work tree (work-trees.js), its builds, checks and review work there.
  const built = onSpace(project, readSpace(project.dir, featureId));
  return {
    projectDir: project.dir,
    featureId,
    project: { ...built, settings: settingsForSlice(record, project.settings) },
    record,
    discovery: structuredClone(record.brief?.discovery ?? {}),
    marketResearch: conceptOf(record)?.market ?? (project.settings.research === 'web'),
    routing: mergeRouting(project.settings.routing, routing),
    onEvent,
    deps,
    signal,
  };
}

/** The routing of one step: the default, overridden field by field by `routing.<name>`. */
export function routeFor(ctx, name) {
  const route = stageRoute(ctx.routing, name);
  if (!route.provider) throw new Error(`no agent for "${name}": set routing.default.provider in .playout/playout.json`);
  return route;
}

/**
 * `ctx.about` is what the stage label cannot say about a call: it goes out with every event of that call. `fields` are
 * what only this event says, such as why a run waits for people.
 */
export const emit = (ctx, type, stage, text, fields) => ctx.onEvent?.({ type, stage, text, ...fields, ...ctx.about });

export const now = () => new Date().toISOString();

/** Who did something, as the record's operations want it: they never read a clock themselves. */
export const actor = (by, seat) => ({ by, seat, at: now() });

/** Record operations return `{ record, log }`. */
const unwrap = (result) => (result?.record ? result : { record: result, log: null });

/** Applies one operation to the record as it is on disk now, so changes made meanwhile are kept. */
export function update(ctx, operation) {
  const read = readRecord(ctx.projectDir, ctx.featureId);
  const { record, log } = unwrap(operation(read));
  // Saved only if the file is still what was read: an edit made outside in between is kept, and this one refused.
  const saved = saveRecord(ctx.projectDir, record, log, { base: recordRevision(read) });
  ctx.record = saved;
  return saved;
}

// ---------- one shaped reply ----------

const VALUE_START = /^(?:["{[\-\d]|true|false|null)/;

/** Whether the quote before `from` ends its string: what follows is what may follow a key, or a value, in JSON. */
function endsString(text, from, { key, inObject }) {
  const rest = text.slice(from, from + 64).trimStart();
  if (key) return rest[0] === ':';
  if (rest === '' || rest[0] === '}' || rest[0] === ']') return true;
  if (rest[0] !== ',') return false;
  const next = rest.slice(1).trimStart();
  return inObject ? next[0] === '"' : VALUE_START.test(next);
}

/**
 * The text with what a model forgets to escape inside a string escaped: a quote that does not end the string,
 * and a line break. Null when there was nothing of the kind.
 */
function escapeInStrings(text) {
  const open = []; // the brackets around here
  let out = '';
  let mended = 0;
  let string = null; // inside one: whether it is a key
  let before = ''; // the last character outside a string that was not a space
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (!string) {
      if (char === '"') string = { key: open.at(-1) === '{' && (before === '{' || before === ','), inObject: open.at(-1) === '{' };
      else if (char === '{' || char === '[') open.push(char);
      else if (char === '}' || char === ']') open.pop();
      if (char.trim()) before = char;
      out += char;
    } else if (char === '\\') {
      out += char + (text[++i] ?? '');
    } else if (char === '"' && endsString(text, i + 1, string)) {
      string = null;
      out += char;
    } else if (char === '"' || char === '\n' || char === '\r' || char === '\t') {
      out += { '"': '\\"', '\n': '\\n', '\r': '', '\t': '\\t' }[char];
      mended++;
    } else out += char;
  }
  return mended ? out : null;
}

/**
 * The JSON value in a reply, also when a code fence or a sentence surrounds it, or when all that is wrong with it
 * is a quote or a line break left unescaped inside a string.
 */
export function extractJson(text) {
  const source = String(text ?? '').trim();
  try {
    return JSON.parse(source);
  } catch {
    // look for it inside the text
  }
  const from = source.search(/[{[]/);
  const to = Math.max(source.lastIndexOf('}'), source.lastIndexOf(']'));
  const mended = from !== -1 && to > from ? escapeInStrings(source.slice(from, to + 1)) : null;
  if (mended) {
    try {
      return JSON.parse(mended);
    } catch {
      // more is wrong with it than that
    }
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

/** `parsed` is the JSON found in the reply, also when it fails the checks; `raw` keeps each error's path. A check may
 * answer later (PL-210: the page-size check renders the prototype). */
async function inspect(core, text, shape, check) {
  let parsed;
  try {
    parsed = extractJson(text);
  } catch (error) {
    return { errors: [error.message], raw: [] };
  }
  const shaped = core.validate(shape, parsed);
  if (!shaped.ok) return { parsed, errors: lines(shaped.errors), raw: shaped.errors };
  const raw = check ? await check(parsed) : [];
  return { parsed, value: parsed, errors: lines(raw), raw };
}

// ---------- repairing a reply by editing it ----------

const EDIT = /<{5,} SEARCH\r?\n([\s\S]*?)\r?\n={5,}\r?\n([\s\S]*?)\r?\n?>{5,} REPLACE/g;
const STEP = /\.?([^.[\]]+)|\[(\d+)\]/y;
const NEAR_CHARS = 240;

/** The object an error's path points into, as the text it has in the compact reply, so the agent can search for it. */
function near(value, errorPath) {
  let at = value;
  let found = null;
  STEP.lastIndex = 0;
  while (STEP.lastIndex < errorPath.length) {
    const step = STEP.exec(errorPath);
    if (!step || at === null || typeof at !== 'object') break;
    at = at[step[2] !== undefined ? Number(step[2]) : step[1]];
    if (at && typeof at === 'object' && !Array.isArray(at)) found = at;
  }
  const text = found ? JSON.stringify(found) : '';
  return text && text.length <= NEAR_CHARS ? text : '';
}

/** The errors as lines for the agent: the same mistake in many places is one line with a count. */
export function problemLines(value, raw) {
  const groups = new Map();
  for (const { path: where = '', msg } of raw) {
    const here = where ? near(value, where) : '';
    const key = `${msg}\n${here}`;
    const group = groups.get(key) ?? { msg, here, paths: [] };
    group.paths.push(where);
    groups.set(key, group);
  }
  return [...groups.values()].map(({ msg, here, paths }) => {
    const where = paths[0] ? `${paths[0]}: ` : '';
    const more = paths.length > 1 ? ` (the same in ${paths.length} places)` : '';
    return `- ${where}${msg}${more}${here ? `\n  it is this: ${here}` : ''}`;
  });
}

/** Applies the SEARCH and REPLACE edits in `reply` to `text`. Every occurrence of a search text is replaced. */
export function applyEdits(text, reply) {
  const edits = [...String(reply).matchAll(EDIT)].map(([, search, replace]) => ({ search: search.trim(), replace: replace.trim() }));
  const missed = [];
  let edited = text;
  for (const { search, replace } of edits) {
    if (search && edited.includes(search)) edited = edited.split(search).join(replace);
    else missed.push(search.slice(0, 80));
  }
  return { count: edits.length, text: edited, missed };
}

const EDIT_OPENS = /^\s*<{5,} SEARCH/;
const EDIT_CLOSES = /^\s*>{5,} REPLACE/;
const EDIT_MARK = /^\s*(<{2,}|>{2,}|={3,})|^\s*[<>=]+\s*$/; // also a marker line that has only started to arrive

/**
 * An agent's text as progress may show it: without the lines of an edit and what stands between them. One for each
 * call. The text comes in whole blocks or in small pieces that cut a line anywhere.
 */
export function withoutEdits() {
  let inside = false;
  let line = ''; // the line the text so far ends in
  return (text) => {
    const shown = [];
    String(text).split('\n').forEach((piece, i) => {
      line = i ? piece : line + piece;
      // A small piece carries that line on, a whole block starts one of its own: either reading counts.
      const reads = (pattern) => pattern.test(line) || pattern.test(piece);
      if (inside ? reads(EDIT_CLOSES) : reads(EDIT_OPENS)) {
        inside = !inside;
        line = '';
      } else if (!inside && !reads(EDIT_MARK)) shown.push(piece);
    });
    const left = shown.join('\n');
    return left.trim() ? left : '';
  };
}

/** Keeps a first reply that failed its checks beside the feature, the last one per step: a guide is corrected from it. */
function keepReply(ctx, label, text) {
  if (!ctx.projectDir || !ctx.featureId) return;
  try {
    const folder = path.join(localFeatureDir(ctx.projectDir, ctx.featureId), 'replies');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, `${label.replace(/[^\w-]+/g, '-')}.txt`), text);
  } catch {
    // a reply that cannot be kept changes nothing
  }
}

// Key citations by the assertion or platform that supplied them, independent of list order.
function citedPages(report) {
  const list = (items) => Array.isArray(items) ? items : [];
  const claimKey = (owner, ref) => JSON.stringify([owner, ref]);
  const pages = (sources, path, owner) => list(sources).flatMap((source, i) => {
    const ref = typeof source?.ref === 'string' ? webReference(source.ref) : null;
    return ref ? [{ path: `${path}[${i}].ref`, key: claimKey(owner, ref) }] : [];
  });
  return [
    ...pages(report?.sources, 'sources', ['answer']),
    ...list(report?.findings).flatMap((finding, i) => pages(finding?.sources, `findings[${i}].sources`, ['finding', finding?.claim])),
    ...list(report?.proposal?.targets).flatMap((target, i) =>
      pages(target?.sources, `proposal.targets[${i}].sources`, ['target', target?.target])),
    ...list(report?.settled).flatMap((line, i) => {
      if (typeof line?.source !== 'string') return [];
      return [...line.source.matchAll(/https?:\/\/[^\s<>]+/gi)].flatMap(([url]) => {
        const ref = webReference(url.replace(/[).,\]]+$/, ''));
        return ref ? [{ path: `settled[${i}].source`, key: claimKey(['settled', line.text], ref) }] : [];
      });
    }),
  ];
}

/**
 * Asks an agent for one shaped JSON reply. If validation fails, it can try a small edit and then a full repair.
 * `repairTools` and `repairContext: false` keep a repair from repeating work already done by the first call.
 */
export async function askForShape(ctx, { label, route, system, prompt, shape, check, tools = 'none', cwd, addDirs, writeDirs, commands, mcp, repairTools = tools, repairContext = true }) {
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
      // Folders a writing call may change besides cwd: the project's other folders.
      writeDirs: callTools === 'write' ? writeDirs : undefined,
      commands: callTools === 'write' ? commands : undefined,
      // MCP servers connected for this run (PL-200): only to a call that may browse, never to a repair that searches nothing.
      mcp: callTools === 'web' ? mcp : undefined,
      timeoutMs: route.timeout_ms ?? (tools === 'write' ? BUILD_TIMEOUT_MS : STAGE_TIMEOUT_MS),
      signal: ctx.signal,
      about: ctx.about,
      onEvent: (e) => e.type !== 'text' && emit(ctx, 'agent', label, e.text),
    });

  const context = repairContext ? prompt : null;
  const replies = [await call(prompt, tools)];
  const errors = [];
  let result = null;
  if (replies[0].ok) {
    let text = replies[0].text;
    result = await inspect(core, text, shape, check);
    const originalPages = tools === 'web' && repairTools === 'none'
      ? new Set(citedPages(result.parsed).map(({ key }) => key)) : null;
    const checkRepair = originalPages ? async (value) => [
      ...((await check?.(value)) ?? []),
      ...citedPages(value).filter(({ key }) => !originalPages.has(key)).map(({ path }) => ({
        path, msg: 'keep only pages named in the original reply; mark unsupported claims assumed',
      })),
    ] : check;
    errors.push(...result.errors);
    if (result.errors.length && route.repair !== false) keepReply(ctx, label, text);

    // First the cheap repair: edits to the reply. It needs a reply that is JSON; `repair: "full"` in the routing skips it.
    if (result.errors.length && result.parsed !== undefined && route.repair !== false && route.repair !== 'full' && !ctx.signal?.aborted) {
      emit(ctx, 'note', label, `the reply had ${result.errors.length} error(s), asking for edits to it`);
      const compact = JSON.stringify(result.parsed);
      const problems = problemLines(result.parsed, result.raw).slice(0, MAX_ERRORS_SENT);
      const reply = await call(editsPrompt({ prompt: context, reply: compact, problems, core, shape }), repairTools);
      replies.push(reply);
      text = compact;
      if (reply.ok) {
        const edited = applyEdits(compact, reply.text);
        // A reply without edits is taken as the corrected full value.
        const after = await inspect(core, edited.count ? edited.text : reply.text, shape, checkRepair);
        if (after.parsed !== undefined) {
          result = after;
          text = edited.count ? edited.text : JSON.stringify(after.parsed);
        }
        errors.push(...(after.parsed === undefined ? ['after edits: the edits left no valid JSON, so they were dropped'] : after.errors.map((e) => `after edits: ${e}`)));
      } else errors.push(`after edits: ${reply.error}`);
    }

    if (result.errors.length && route.repair !== false && !ctx.signal?.aborted) {
      emit(ctx, 'note', label, `the reply had ${result.errors.length} error(s), asking for a corrected one`);
      const again = repairPrompt({ prompt: context, reply: text, errors: result.errors.slice(0, MAX_ERRORS_SENT), core, shape });
      const reply = await call(again, repairTools);
      replies.push(reply);
      result = reply.ok ? await inspect(core, reply.text, shape, checkRepair) : null;
      errors.push(...(result ? result.errors.map((e) => `after repair: ${e}`) : [`after repair: ${reply.error}`]));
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
export function recordRun(ctx, { stage, started, asks, ok, errors = asks.flatMap((a) => a.errors), note, looked, workers }) {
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
    ...(workers?.length ? { workers } : {}),
    ...looked,
  };
  update(ctx, (record) => ({
    record: { ...record, runs: [...(record.runs ?? []), entry] },
    log: { at: now(), by: 'playout', seat: 'agent', op: 'run', args: { stage, ok } },
  }));
  addMetric(ctx.projectDir, ctx.featureId, entry);
  return entry;
}

// ---------- looking things up ----------

/**
 * Research and Ask can use the web with a supporting provider when the project enables it.
 * The other routes use recall and report the reason.
 * `ctx.onLookup` is told which, as the run's entry will record it.
 * @returns {{ mode: 'web'|'recall', looked: { lookup: 'web'|'recall', lookup_why?: string }, access: object, missed?: string }}
 *   `looked` goes to recordRun and `access` to askForShape; `missed` says why a project that asked for the web did not get it
 */
export function lookupFor(ctx, label, route) {
  const wanted = ctx.marketResearch ?? conceptOf(ctx.record)?.market ?? (ctx.project.settings.research === 'web');
  const how = (mode, why) => {
    const looked = { lookup: mode, ...(why ? { lookup_why: why } : {}) };
    ctx.onLookup?.(looked);
    return { mode, looked };
  };
  // A repair only restates the reply, so it searches nothing again.
  if (wanted && canBrowse(route.provider)) return { ...how('web'), access: { tools: 'web', repairTools: 'none' } };
  const why = wanted
    ? `"${route.provider}" has no web research mode here`
    : conceptOf(ctx.record) ? 'web research is off in Concept settings' : 'web research is off, and "research": "web" in playout.json turns it on';
  emit(ctx, 'note', label, `${label} runs from memory and what it finds is "assumed": ${why}`);
  return { ...how(RESEARCH_MODE, wanted && why), access: { tools: 'none' }, ...(wanted ? { missed: `asked for "web" research, ran in "${RESEARCH_MODE}": ${why}` } : {}) };
}

// ---------- pipeline stages ----------

function access(ctx, stage) {
  const { project } = ctx;
  const space = stage === 'ground' && !conceptOf(ctx.record) && workspace(project, { sources: true });
  // It reads the folders that have code, and nothing else.
  if (space) return { tools: 'read', cwd: space.cwd, addDirs: space.others };
  return { tools: 'none' };
}

const CITED_CAP = 1_000_000; // bytes of a cited file read at most

const inside = (base, full) => full !== base && full.startsWith(base.endsWith(path.sep) ? base : base + path.sep);

/** The first `CITED_CAP` bytes of a file, never the whole of a bigger one. */
function readHead(full) {
  const fd = fs.openSync(full, 'r');
  try {
    const buffer = Buffer.alloc(Math.min(CITED_CAP, fs.fstatSync(fd).size));
    const n = fs.readSync(fd, buffer, 0, buffer.length, 0);
    return buffer.subarray(0, n).toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Reads a file a stage cited, relative to the project's code folders, the project folder and its `.playout` folder
 * (PL-219), or by an absolute path inside one of them (PL-439: the prompt gives the folders as absolute paths). Gives
 * its text, a list of texts when the path names a file in more than one of them (PL-439: `AGENTS.md` is both the
 * repository's rules and, in `.playout`, the team's), or null when no such file is inside them. Only reads: a cited
 * path never leaves those folders, not through `..`, a drive or an absolute path outside them, nor through a link or
 * junction (its real path has to be inside too), and nothing outside them is looked at. At most the first
 * `CITED_CAP` bytes of a file are read.
 */
export function citedReader(ctx) {
  let folders = [];
  try { folders = (workspace(ctx.project, { sources: false })?.folders ?? []).map((f) => f.dir); } catch { /* no code folders */ }
  const bases = [...new Set([...folders, ctx.projectDir, ctx.projectDir && path.join(ctx.projectDir, '.playout')]
    .filter(Boolean).map((dir) => path.resolve(dir)))];
  const real = (p) => { try { return fs.realpathSync.native(p); } catch { return null; } };
  // Before any file is touched: Windows paths match in any case. A path outside every folder, a share's included, is never looked up.
  const within = process.platform === 'win32' ? (base, full) => inside(base.toLowerCase(), full.toLowerCase()) : inside;
  return (file) => {
    if (typeof file !== 'string' || !file || file.includes('\0') || (/^[a-z]:/i.test(file) && !path.isAbsolute(file))) return null;
    const found = new Map();
    for (const base of bases) {
      const full = path.resolve(base, file);
      if (!within(base, full)) continue;
      const realBase = real(base);
      const realFull = real(full);
      if (!realBase || !realFull || !inside(realBase, realFull) || found.has(realFull)) continue;
      try {
        if (fs.statSync(realFull).isFile()) found.set(realFull, readHead(realFull));
      } catch { /* not in this folder */ }
    }
    const texts = [...found.values()];
    return texts.length > 1 ? texts : texts[0] ?? null;
  };
}

/** Runs one record stage and applies its output. Returns the stored RunEntry; `ok: false` leaves the stage as it was. */
export async function runStage(ctx, stageName) {
  if (!RECORD_STAGES.includes(stageName)) throw new Error(`unknown stage "${stageName}": use one of ${RECORD_STAGES.join(', ')}`);
  const started = Date.now();
  ctx.project = { ...ctx.project }; // a fresh object per run: kitPlatforms is read once for it
  const core = await useCore(ctx);
  const baseRoute = routeFor(ctx, stageName);
  const { settings } = ctx.project;
  const sourceAccess = access(ctx, stageName);
  const choices = ctx.discovery ?? ctx.record.brief?.discovery ?? {};
  const hasCode = stageName === 'ground' ? sourceAccess.tools === 'read'
    : stageName !== 'facts' || !choices.research?.[0] || (!conceptOf(ctx.record) && Boolean(workspace(ctx.project, { sources: true })));
  const crew = discoveryOf(choices, stageName, { hasCode, stageOverride: ctx.routing?.[stageName] })
    .map((choice) => agentRoute(baseRoute, choice));
  const route = crew[0] ?? baseRoute;
  const parallel = crew.length > 1 && (stageName !== 'ground' || sourceAccess.tools === 'read');
  const lookup = stageName === 'research' && !parallel ? lookupFor(ctx, stageName, route) : null;
  // `ground` is held against the kit, also when it runs again; every later stage against what ground found.
  const resolved = resolveKit(ctx.project, ctx.record);
  const catalog = stageName === 'ground' ? kitCatalog(ctx.project, ctx.record) : catalogFor(ctx.project, ctx.record);
  const given = ctx.record; // what the agent works from; people may change the record meanwhile
  const profile = conceptOf(given) ? null : resolveProfileForPrompt(ctx.project, given);
  const noSource = conceptOf(given) || (stageName === 'ground' && sourceAccess.tools !== 'read' && !profile);
  const checkContext = { record: given, project: { ...settings, ...(noSource ? { repo: null } : {}), research: lookup?.mode ?? RESEARCH_MODE }, catalog };
  const check = (value, mode = checkContext.project.research) => core.checkStage(stageName, value, { ...checkContext, project: { ...checkContext.project, research: mode } });
  emit(ctx, 'stage-start', stageName, `${route.provider} ${route.model ?? ''} ${route.effort ?? ''}`.trim());

  const run = parallel ? gatherDiscovery : stageName === 'decisions' && route.split ? splitDecisions : oneReply;
  const { asks, ok, value, errors, workers, usedLookup, note } = await run(ctx, { stageName, route, crew, check, core, lookup, sourceAccess });
  if (usedLookup) ctx.onLookup?.(usedLookup.looked);

  let applied = ok;
  let problem = null;
  if (ok) {
    try {
      update(ctx, (record) => {
        if (resolveKit(readProject(ctx.projectDir), record)?.digest !== resolved?.digest) {
          throw new Error('the component kit changed during this run; run the stage again');
        }
        let output = value;
        if (stageName === 'ground' && profile) {
          const grounded = projectProfileToGround(profileForFeature(profile, ctx.project, given));
          const merge = (agentRows, profileRows, key) => {
            const rows = new Map(agentRows.map((row) => [row[key], row]));
            for (const row of profileRows) rows.set(row[key], row);
            return [...rows.values()];
          };
          output = {
            ...value,
            footing_line: grounded.footing_line,
            stack: merge(value.stack, grounded.stack.filter((row) => row.v !== 'unknown'), 'k'),
            navigation: grounded.navigation.pattern === 'unknown' ? value.navigation : grounded.navigation,
            catalog: merge(value.catalog, grounded.catalog, 'node'),
            conventions: merge(value.conventions, grounded.conventions, 'id'),
            risk_areas: [...new Set([...value.risk_areas, ...grounded.risk_areas])],
            ...(grounded.supports ? { supports: { ...value.supports, ...grounded.supports } } : {}),
            ...(grounded.fixed ? { fixed: { ...value.fixed, ...grounded.fixed } } : {}),
          };
        }
        // A claim whose cited file does not say it becomes an assumption (PL-219, PL-439, PL-601).
        if (['ground', 'research', 'facts', 'decisions'].includes(stageName)) output = holdUnsupportedClaims(output, citedReader(ctx));
        const changed = core.applyStage(record, stageName, output, actor('agent', 'agent'), given);
        if (profile && !record.handoff && (stageName === 'ground' || record.profileRef)) {
          changed.record.profileRef = profileRefFor(profile, collectUsedProfileEntries(changed.record, profile).used);
        }
        // The kit the feature is described with: none when it builds for no target of the feature.
        changed.record.kitWork = kitMetadata(featureKit(ctx.project, given));
        // `fits: false` when the kit builds for none of the feature's targets: what ground found then limits no later drawing
        // `platform` lets a later target change tell whether the kit still builds for the feature (core groundCurrent).
        if (stageName === 'ground') changed.record.kitGround = resolved && { ...kitMetadata(resolved), platform: resolved.kit.platform, ...(featureKit(ctx.project, given) ? {} : { fits: false }) };
        if (changed.record.kitWork) changed.log.args.kit = changed.record.kitWork;
        return changed;
      });
    } catch (error) {
      applied = false;
      problem = `could not apply the output: ${error.message}`;
    }
  }
  const all = errors ?? asks.flatMap((a) => a.errors);
  const entry = recordRun(ctx, { stage: stageName, started, asks, ok: applied, errors: problem ? [...all, problem] : all, note: note ?? (usedLookup ?? lookup)?.missed, looked: (usedLookup ?? lookup)?.looked, workers });
  emit(ctx, 'stage-end', stageName, summary(entry));
  return entry;
}

export const summary = (entry) =>
  `${entry.ok ? 'done' : 'failed'} in ${Math.round(entry.ms / 1000)} s, ${entry.usage.total} tokens, ${entry.tries} call(s)${entry.ok ? '' : `: ${entry.errors.slice(-3).join('; ')}`}`;

function sourceProblem(route, sourceAccess) {
  return sourceAccess.tools === 'read' && !canReadCode(route.provider)
    ? `"${route.provider}" cannot read code here. Choose another code explorer on Brief or in the project routing.`
    : null;
}

async function oneReply(ctx, { stageName, route, check, lookup, sourceAccess }) {
  const problem = sourceProblem(route, sourceAccess);
  if (problem) return { asks: [{ ...route, ok: false, errors: [problem], tries: 0 }], ok: false };
  const built = await buildPrompt(stageName, { project: ctx.project, record: ctx.record, core: await useCore(ctx), extra: { mode: lookup?.mode, market: ctx.marketResearch } });
  const ask = await askForShape(ctx, { label: stageName, route, ...built, shape: STAGES[stageName], check, ...(lookup?.access ?? sourceAccess) });
  return { asks: [ask], ok: ask.ok, value: ask.value };
}

const DISCOVERY_FOCUS = {
  ground: [
    'Read the current screen and how a user reaches it. Trace the controls and observable states nearest the brief.',
    'Trace the layout shell per selected target and pose. Find existing wide, narrow, folded and desktop differences. Cite where each is drawn.',
    'Find the actual component and design-system bindings for existing controls the new mock will touch.',
    'Find adjacent states, empty and failure behavior, and other conventions the proposed change should preserve.',
  ],
  research: [
    'Focus on the audience’s job and the outcomes that would show the proposed change works.',
    'Focus on comparable products and observable interaction patterns that could change a decision.',
    'Focus on accessibility, platform conventions and behavior at narrow or uncommon sizes.',
    'Focus on likely edge cases, uncertainty and what a person could validate cheaply.',
  ],
};

function workerSummary(ask, focus) {
  return { provider: ask.provider, model: ask.model, effort: ask.effort, focus, ok: ask.ok, tries: ask.tries, usage: ask.usage };
}

function evidenceRows(value, stage, at = '') {
  if (Array.isArray(value)) return value.flatMap((item, i) => evidenceRows(item, stage, `${at}[${i}]`));
  if (!value || typeof value !== 'object') return [];
  if (value.footing && (stage === 'research' || value.ref || value.footing !== 'assumed')) {
    const { id, ...claim } = value;
    const section = at.replace(/\[\d+\]/g, '');
    return [{ path: at, key: JSON.stringify([section, canonicalValue(claim)]) }];
  }
  return Object.entries(value).flatMap(([key, child]) => evidenceRows(child, stage, at ? `${at}.${key}` : key));
}

async function gatherDiscovery(ctx, { stageName, crew, check, core, sourceAccess }) {
  const inputs = { project: ctx.project, record: ctx.record, core };
  const tasks = crew.map(async (worker, i) => {
    const focus = DISCOVERY_FOCUS[stageName][i];
    const label = `${stageName} ${i + 1}`;
    const lookup = stageName === 'research' ? lookupFor({ ...ctx, onLookup: undefined }, label, worker) : null;
    const mode = lookup?.mode ?? RESEARCH_MODE;
    emit(ctx, 'agent', label, `${worker.provider} ${worker.model ?? ''} ${worker.effort ?? ''} · ${focus}`.trim());
    let ask;
    try {
      const problem = sourceProblem(worker, sourceAccess);
      if (problem) throw new Error(problem);
      const built = await buildPrompt(stageName, { ...inputs, extra: { mode, focus, market: ctx.marketResearch } });
      ask = await askForShape(ctx, {
        label, route: worker, ...built, shape: STAGES[stageName], check: (value) => check(value, mode),
        ...(lookup?.access ?? sourceAccess),
      });
    } catch (error) {
      ask = { ...worker, ok: false, errors: [error.message], tries: 0 };
    }
    return { ask, focus, lookup };
  });
  const reports = await Promise.all(tasks);
  const asks = reports.map(({ ask }) => ask);
  const qualified = reports.filter(({ ask }) => ask.ok);
  const workers = reports.map(({ ask, focus }) => workerSummary(ask, focus));
  const usedLookup = qualified.find(({ lookup }) => lookup?.mode === 'web')?.lookup ?? (qualified[0] ?? reports[0]).lookup;
  if (!qualified.length || ctx.signal?.aborted) return { asks, ok: false, workers, usedLookup };
  const missed = reports.length - qualified.length;
  const warning = missed ? `${missed} of ${reports.length} workers did not finish. Review the run for details.` : null;
  if (qualified.length === 1) {
    const value = qualified[0].ask.value;
    return { asks, ok: true, value: warning ? { ...value, notes: [...value.notes, warning] } : value, workers, usedLookup, note: warning };
  }
  const mode = usedLookup?.mode ?? RESEARCH_MODE;
  const instructions = 'Select useful evidence rows from the checked discovery reports. Copy each complete research finding and settled line, and each Ground row with a citation or stated or read footing, exactly. IDs may change to avoid collisions. Keep the claim and its source together. Prefer direct evidence and preserve differences between targets. Use the summary and notes to describe disagreements.';
  const route = crew[reports.indexOf(qualified[0])];
  const evidence = qualified.map(({ focus, ask }) => ({ focus, report: ask.value }));
  const known = new Set(evidence.flatMap(({ report }) => evidenceRows(report, stageName).map(({ key }) => key)));
  const checkSynthesis = (value) => [
    ...check(value, mode),
    ...evidenceRows(value, stageName).filter(({ key }) => !known.has(key))
      .map(({ path }) => ({ path, msg: 'copy the evidence row exactly from a checked worker report, keeping the claim, footing and sources together' })),
  ];
  let combined;
  try {
    const built = await buildPrompt(stageName, { ...inputs, extra: { mode, evidence, market: ctx.marketResearch } });
    combined = await askForShape(ctx, {
      label: `${stageName} synthesis`, route, ...built, system: `${built.system}\n\n${instructions}`,
      shape: STAGES[stageName], check: checkSynthesis, tools: 'none',
    });
  } catch (error) {
    combined = { ...route, ok: false, errors: [error.message], tries: 0 };
  }
  if (ctx.signal?.aborted) return { asks: [combined, ...asks], ok: false, workers, usedLookup };
  // A checked worker report is useful when a separate synthesis call fails.
  const fallback = qualified.find(({ lookup }) => lookup === usedLookup) ?? qualified[0];
  const value = combined.ok ? combined.value : fallback.ask.value;
  const note = [warning, combined.ok ? null : 'Synthesis failed. Playout kept one checked report.'].filter(Boolean).join(' ') || undefined;
  return {
    asks: [combined, ...asks], ok: true, value: note ? { ...value, notes: [...value.notes, note] } : value,
    workers, usedLookup, note,
  };
}

// ---------- decisions in two steps: the questions first, then one call per screen decision for its wireframes ----------

// Stands in for a wire not drawn yet. Distinct per option, since two options may not share a drawing.
const placeholder = (option) => ({ nav: { title: option.id }, body: [] });

/** Attach the drawings from each screen's reply. Undrawn options get placeholders for the first check. */
function withWires(output, wired = new Map()) {
  return {
    ...output,
    decisions: output.decisions.map((d) => {
      if (d.kind !== 'screen') return d;
      const drawing = wired.get(d.id);
      const wires = new Map(drawing?.wires.map((item) => [item.option, item.wire]));
      return { ...d, ...(drawing?.start ? { start: drawing.start } : {}), options: d.options.map((o) => ({ ...o, wire: wires.get(o.id) ?? placeholder(o) })) };
    }),
  };
}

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
          const ids = new Set(reply.wires.map(({ option }) => option));
          if (reply.wires.length !== decision.options.length || decision.options.some((o) => !ids.has(o.id))) {
            return [{ path: 'wires', msg: `give exactly one wire for each option: ${decision.options.map((o) => o.id).join(', ')}` }];
          }
          return check(withWires(first.value, new Map([[decision.id, reply]])));
        },
      });
    }),
  );
  const asks = [first, ...drawings];
  if (drawings.some((d) => !d.ok)) return { asks, ok: false };

  const value = withWires(first.value, new Map(screens.map((d, i) => [d.id, drawings[i].value])));
  const merged = lines(check(value));
  return { asks, ok: merged.length === 0, value, errors: [...asks.flatMap((a) => a.errors), ...merged] };
}
