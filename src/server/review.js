// Holds the built app against the slice: the project's own checks, the part ids in the source,
// wireframes beside screenshots, and optionally a reviewing agent and one round of fixes.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { STAGES } from '../core/shapes.js';
import { buildCall } from './build.js';
import { buildPrompt } from './prompt.js';
import { killTree, whenDone } from './runner/lib/proc.js';
import { redact } from './runner/lib/redact.js';
import { askForShape, emit, now, recordRun, routeFor, summary, useCore, useSheets } from './stage.js';
import { addMetric, featureDir, isSource, readJson, repoFiles, replaceFolder, writeJson } from './store.js';

const CHECK_TIMEOUT_MS = 20 * 60_000;
const OUTPUT_LINES = 60;
const LINE_CHARS = 2000;

export function folders(ctx) {
  const feature = featureDir(ctx.projectDir, ctx.featureId);
  return { feature, out: path.join(feature, 'out'), wires: path.join(feature, 'out', 'wires'), shots: path.join(feature, 'shots'), compare: path.join(feature, 'compare') };
}

/** Each (target, state) the layout draws. */
export function shotStates(layout) {
  const seen = new Map();
  for (const screen of layout.screens) {
    for (const { target, state } of screen.states) seen.set(`${target}/${state}`, { target, state });
  }
  return [...seen.values()];
}

/** Writes out/screens.json, the input of the project's screenshot command. */
export function writeScreensManifest(ctx) {
  const layout = ctx.record.stage.layout;
  const { out, shots } = folders(ctx);
  const relative = path.relative(ctx.project.repoDir ?? ctx.projectDir, shots).replaceAll('\\', '/');
  const file = path.join(out, 'screens.json');
  writeJson(file, {
    out: relative,
    today: typeof layout.fixture?.today === 'string' ? layout.fixture.today : now().slice(0, 10),
    states: shotStates(layout),
    screens: layout.screens.map((s) => ({ id: s.id, route: s.route })),
  });
  return file;
}

/**
 * Draws the wireframes with a contact sheet per state and, with `compare`, puts each beside its screenshot.
 * Reports instead of failing, since drawing needs a browser on this machine.
 */
export async function drawPictures(ctx, { compare = false } = {}) {
  const layout = ctx.record.stage.layout;
  const { out, wires, shots, compare: compared } = folders(ctx);
  try {
    const sheets = await useSheets(ctx);
    // Drawn aside and swapped in when done, so the pictures that are there stay readable meanwhile.
    fs.mkdirSync(out, { recursive: true });
    const next = fs.mkdtempSync(path.join(out, '.wires-'));
    let drawn;
    try {
      drawn = await sheets.renderWires(layout, { outDir: next });
      for (const { target, state } of shotStates(layout)) {
        const files = drawn.filter((d) => d.ok && d.target === target && d.state === state).map((d) => d.file);
        if (files.length) await sheets.contactSheet(files, { out: path.join(next, `sheet-${target}-${state}.png`), title: `${target} ${state}`, columns: 4 });
      }
    } finally {
      replaceFolder(next, wires); // also when drawing broke off: older pictures would show an older layout
    }
    if (compare) {
      fs.rmSync(compared, { recursive: true, force: true });
      await sheets.compareAll({ wiresDir: wires, shotsDir: shots, outDir: compared });
    }
    const failed = drawn.filter((d) => !d.ok);
    if (failed.length) throw new Error(`${failed.length} of ${drawn.length} wireframes failed, first ${failed[0].screen}: ${failed[0].error}`);
    return { ok: true };
  } catch (error) {
    emit(ctx, 'note', 'wires', `pictures are incomplete: ${error.message}`);
    return { ok: false, error: error.message };
  }
}

// ---------- the project's check commands ----------

/** Runs a shell command and keeps its exit code, time and last lines. Kills the whole tree on timeout. */
export function runCommand(command, { cwd, timeoutMs, signal }) {
  const started = Date.now();
  return new Promise((resolve) => {
    const kept = [];
    let timedOut = false;
    const child = spawn(command, { cwd, shell: true, detached: process.platform !== 'win32', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const flushers = [child.stdout, child.stderr].map((stream) => {
      let rest = '';
      const keep = (line) => {
        kept.push(line.replace(/\r$/, '').slice(0, LINE_CHARS));
        if (kept.length > OUTPUT_LINES) kept.shift();
      };
      stream.setEncoding('utf8');
      stream.on('data', (chunk) => {
        const lines = (rest + chunk).split('\n');
        rest = lines.pop().slice(-LINE_CHARS);
        lines.forEach(keep);
      });
      return () => rest && keep(rest);
    });
    const stop = () => void killTree(child);
    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, timeoutMs);
    signal?.addEventListener('abort', stop, { once: true });
    const finish = (code) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      flushers.forEach((flush) => flush());
      if (timedOut) kept.push(`stopped after ${timeoutMs} ms`);
      resolve({ cmd: command, ok: code === 0 && !timedOut, code, ms: Date.now() - started, timed_out: timedOut, output: redact(kept.join('\n')) });
    };
    child.on('error', (error) => {
      kept.push(error.message);
      if (!child.pid) finish(null);
    });
    whenDone(child, finish);
  });
}

const CHECK_LABELS = { build: 'Build', test: 'Tests', screens: 'Screenshots' };
const BUILD_FAILED = 'the build failed';

/** One check's news, as a field of its own: a check is not a stage. `state` is running, passed, failed or not_run. */
const emitCheck = (ctx, check, said) => ctx.onEvent?.({ type: 'check', stage: 'review', text: `${CHECK_LABELS[check.name]}${said}`, check });

/** After a stop nothing further starts. The job, or the command line, reports the review as stopped. */
function stopIfAsked(ctx) {
  if (ctx.signal?.aborted) throw new Error('the review was stopped');
}

/**
 * The project's commands, one after the other. After a failed build the others are not started, since they
 * cannot pass without it: each is listed with `ok: null` and `not_run`, the reason.
 */
async function runProjectChecks(ctx) {
  const commands = ctx.project.settings.checks ?? {};
  const layout = ctx.record.stage.layout;
  const results = [];
  for (const name of ['build', 'test', 'screens']) {
    const configured = commands[name];
    if (!configured || (name === 'screens' && !layout)) continue;
    stopIfAsked(ctx);
    if (name === 'screens') fs.rmSync(folders(ctx).shots, { recursive: true, force: true }); // never count an earlier run's pictures
    if (results.some((r) => r.name === 'build' && !r.ok)) {
      results.push({ name, cmd: configured, ok: null, not_run: BUILD_FAILED, code: null, ms: 0, timed_out: false, output: '' });
      emitCheck(ctx, { name, state: 'not_run', command: configured, why: BUILD_FAILED }, ` not run: ${BUILD_FAILED}`);
      continue;
    }
    const command = name === 'screens' ? `${configured} "${writeScreensManifest(ctx)}"` : configured;
    emitCheck(ctx, { name, state: 'running', command: configured }, `: ${command}`);
    const result = { name, ...(await runCommand(command, { cwd: ctx.project.repoDir, timeoutMs: commands.timeout_ms ?? CHECK_TIMEOUT_MS, signal: ctx.signal })) };
    addMetric(ctx.projectDir, ctx.featureId, { stage: `check:${name}`, at: now(), ok: result.ok, ms: result.ms });
    const state = result.ok ? 'passed' : 'failed';
    emitCheck(ctx, { name, state, command: configured, ms: result.ms }, ` ${result.ok ? state : `failed (exit ${result.code})`} in ${Math.round(result.ms / 1000)} s`);
    results.push(result);
  }
  return results;
}

// ---------- parts and screenshots ----------

/** For every part id of the layout: is it in the source as a quoted string? */
export function partsReport(repoDir, parts) {
  const sources = [...repoFiles(repoDir)].filter(isSource).map((file) => ({ file, text: fs.readFileSync(path.join(repoDir, file), 'utf8') }));
  const list = parts.map(({ id }) => {
    const quoted = [`"${id}"`, `'${id}'`, `\`${id}\``];
    const files = sources.filter((s) => quoted.some((q) => s.text.includes(q))).map((s) => s.file);
    return { id, found: files.length > 0, files: files.slice(0, 3) };
  });
  return { found: list.filter((p) => p.found).length, total: list.length, list };
}

/** `notRun` is why the screenshot command was not started, if it was not. */
function shotsReport(shotsDir, layout, notRun) {
  const taken = readJson(path.join(shotsDir, 'shots.json'), []);
  const list = layout.screens.flatMap((screen) =>
    screen.states.map(({ target, state }) => {
      const shot = taken.find((s) => s.screen === screen.id && s.target === target && s.state === state);
      const file = shot?.file ? path.resolve(shotsDir, path.basename(shot.file)) : null;
      const ok = Boolean(shot?.ok && file && fs.existsSync(file));
      const missing = shot?.error ?? (shot ? 'the picture file is missing' : 'not in shots.json');
      const error = ok ? undefined : notRun ? `not taken: ${notRun}` : missing;
      return { screen: screen.id, target, state, ok, ...(file ? { file: path.basename(file) } : {}), ...(error ? { error } : {}) };
    }),
  );
  return { ok: list.filter((s) => s.ok).length, total: list.length, list, ...(notRun ? { not_run: notRun } : {}) };
}

/** One pass of everything a program can tell about the build. */
async function measure(ctx) {
  const layout = ctx.record.stage.layout;
  const checks = await runProjectChecks(ctx);
  stopIfAsked(ctx);
  if (layout) ctx.onEvent?.({ type: 'status', stage: 'review', text: 'comparing the parts and screens with the wireframes', step: 'compare' });
  return {
    checks,
    parts: layout ? partsReport(ctx.project.repoDir, layout.parts) : null,
    shots: layout ? shotsReport(folders(ctx).shots, layout, checks.find((c) => c.name === 'screens')?.not_run) : null,
    pictures: layout ? await drawPictures(ctx, { compare: true }) : null,
  };
}

// ---------- the reviewing agent ----------

async function reviewAgent(ctx, measured) {
  const started = Date.now();
  const core = await useCore(ctx);
  const route = routeFor(ctx, 'review');
  const { shots, compare } = folders(ctx);
  const reviewer = { ...ctx, about: { step: 'reviewer' } };
  emit(reviewer, 'stage-start', 'review', `${route.provider} ${route.model ?? ''} ${route.effort ?? ''}`.trim());
  const extra = {
    checks: measured.checks.map(({ name, ok, code, output, not_run }) => (not_run ? { name, not_run } : { name, ok, code, output: ok ? undefined : output })),
    parts: { found: measured.parts.found, total: measured.parts.total, missing: measured.parts.list.filter((p) => !p.found).map((p) => p.id) },
    shots: { folder: shots, taken: measured.shots.list },
  };
  const ask = await askForShape(reviewer, {
    label: 'review',
    route,
    ...(await buildPrompt('review', { project: ctx.project, record: ctx.record, core, extra })),
    shape: STAGES.review,
    check: (value) => core.checkStage('review', value),
    // The review guide works from the repository, so this agent reads it.
    tools: 'read',
    cwd: ctx.project.repoDir,
    addDirs: [shots, compare].filter((dir) => fs.existsSync(dir)),
  });
  const entry = recordRun(ctx, { stage: 'review', started, asks: [ask], ok: ask.ok });
  emit(reviewer, 'stage-end', 'review', summary(entry));
  return ask.ok ? ask.value : { error: entry.errors.at(-1) };
}

const serious = (review) => review?.findings?.filter((f) => f.sev !== 'minor') ?? [];

/**
 * Runs the checks and writes review.json. With `routing.review` a reviewing agent follows; with
 * `routing.fix` its blocker and major findings get one build call, and the checks run again.
 * When `ctx.signal` aborts it throws, starts nothing further and leaves review.json as it was.
 */
export async function runChecks(ctx) {
  if (!ctx.project.repoDir) throw new Error('this project has no repository: set "repo" in .playout/playout.json');
  let result = { at: now(), ...(await measure(ctx)) };
  if (ctx.routing.review && result.parts && ctx.record.stage.plan) {
    const review = await reviewAgent(ctx, result);
    stopIfAsked(ctx);
    result.review = review;
    const findings = serious(review);
    if (ctx.routing.fix && findings.length) {
      const route = { ...routeFor(ctx, 'build'), ...ctx.routing.fix };
      const ids = ctx.record.stage.plan.orders.map((o) => o.id);
      const call = await buildCall(ctx, ids, { route, stage: 'fix', findings });
      stopIfAsked(ctx);
      const { review: _, ...before } = result;
      result = { at: now(), ...(await measure(ctx)), review, fix: { findings, ok: call.ok, reply: call.reply ?? null }, before };
    }
  }
  stopIfAsked(ctx);
  writeJson(path.join(folders(ctx).feature, 'review.json'), result);
  return result;
}
