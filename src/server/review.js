// Holds the built app against the slice: the project's own checks, the part ids in the source,
// wireframes beside screenshots, and optionally a reviewing agent and one round of fixes.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { libraryKit } from '../core/library.js';
import { shippedLayout } from '../core/record.js';
import { STAGES } from '../core/shapes.js';
import { kitLabel } from '../core/kit-checks.js';
import { buildCall, folderProblem } from './build.js';
import { workspace } from './folders.js';
import { runProjectChecks, stopIfAsked, surfaceCheckResult } from './checks.js';
import { surfaceProjection } from './capabilities.js';
import { runCommand } from './command.js';
import { deviceKitsFor, resolveKit } from './component-kits.js';
import { buildPrompt } from './prompt.js';
import { folders, shotStates, writeScreensManifest } from './shots.js';
import { askForShape, emit, now, recordRun, routeFor, summary, useCore, useSheets } from './stage.js';
import { foldersFound, isSource, readJson, repoFiles, replaceFolder, writeJson } from './store.js';

export { folders, runCommand, shotStates, writeScreensManifest };

/** What the wireframes are drawn from, as a short hash: when it is the same, the pictures there are current. */
export function wiresKey(ctx) {
  const kit = resolveKit(ctx.project, ctx.record);
  const what = [shippedLayout(ctx.record, ctx.project.settings), kitLabel(kit), libraryKit(kit), ctx.project.settings.layoutComponents ?? null, deviceKitsFor(ctx.project, ctx.record)];
  return crypto.createHash('sha256').update(JSON.stringify(what)).digest('hex').slice(0, 16);
}

/**
 * Draws the wireframes with a contact sheet per state and, with `compare`, puts each beside its screenshot.
 * Reports instead of failing, since drawing needs a browser on this machine.
 */
export async function drawPictures(ctx, { compare = false } = {}) {
  const layout = shippedLayout(ctx.record, ctx.project.settings);
  const { out, wires, shots, compare: compared } = folders(ctx);
  try {
    const sheets = await useSheets(ctx);
    // Drawn aside and swapped in when done, so the pictures that are there stay readable meanwhile.
    fs.mkdirSync(out, { recursive: true });
    const next = fs.mkdtempSync(path.join(out, '.wires-'));
    let drawn;
    try {
      const kit = resolveKit(ctx.project, ctx.record);
      const proof = kitLabel(kit);
      const kitOptions = proof ? { componentKit: kit.status === 'legacy' ? undefined : kit.kit, kitLabel: proof } : {};
      drawn = await sheets.renderWires({ ...layout, libraryKit: libraryKit(kit), appComponents: ctx.project.settings.layoutComponents, deviceKits: deviceKitsFor(ctx.project, ctx.record) }, { outDir: next, ...kitOptions });
      for (const { target, state } of shotStates(layout)) {
        const files = drawn.filter((d) => d.ok && d.target === target && d.state === state).map((d) => d.file);
        if (files.length) await sheets.contactSheet(files, { out: path.join(next, `sheet-${target}-${state}.png`), title: [`${target} ${state}`, proof].filter(Boolean).join(' · '), columns: 4 });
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

// ---------- parts and screenshots ----------

/**
 * For every part id of the layout: is it in the source as a quoted string? An alert or a dialog is left out:
 * the system presents it and it takes no identifier. Its actions are parts of their own and are looked for.
 */
export function partsReport(where, parts) {
  // One folder, or the project's folders ([{ label, dir }]): with more than one, a file is "<label>/<path>".
  const roots = typeof where === 'string' ? [{ dir: where }] : where;
  const many = roots.length > 1;
  const sources = roots.flatMap(({ label, dir }) => [...repoFiles(dir)].filter(isSource)
    .map((file) => ({ file: many ? `${label}/${file}` : file, text: fs.readFileSync(path.join(dir, file), 'utf8') })));
  const list = parts.filter((p) => p.node !== 'alert').map(({ id }) => {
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
  const layout = shippedLayout(ctx.record, ctx.project.settings);
  const checks = await runProjectChecks(ctx);
  const surfaces = surfaceCheckResult(surfaceProjection(ctx.project, ctx.record));
  if (surfaces) checks.push(surfaces);
  stopIfAsked(ctx, 'review');
  if (layout) ctx.onEvent?.({ type: 'status', stage: 'review', text: 'comparing the parts and screens with the wireframes', step: 'compare' });
  return {
    checks,
    parts: layout ? partsReport(foldersFound(ctx.project), layout.parts) : null,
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
    cwd: workspace(ctx.project).cwd,
    addDirs: [...workspace(ctx.project).others, ...[shots, compare].filter((dir) => fs.existsSync(dir))],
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
  const noFolder = folderProblem(ctx.project);
  if (noFolder) throw new Error(noFolder);
  let result = { at: now(), ...(await measure(ctx)) };
  if (ctx.routing.review && result.parts && ctx.record.stage.plan) {
    const review = await reviewAgent(ctx, result);
    stopIfAsked(ctx, 'review');
    result.review = review;
    const findings = serious(review);
    if (ctx.routing.fix && findings.length) {
      const route = { ...routeFor(ctx, 'build'), ...ctx.routing.fix };
      const ids = ctx.record.stage.plan.orders.map((o) => o.id);
      let after;
      const call = await buildCall(ctx, ids, {
        route, stage: 'fix', findings,
        verify: async () => (after = await measure(ctx)).checks,
      });
      stopIfAsked(ctx, 'review');
      const { review: _, ...before } = result;
      result = { at: now(), ...(after ?? await measure(ctx)), review, fix: { findings, ok: call.ok, reply: call.reply ?? null, ...(call.verified ? { checks_run_by: 'Playout' } : {}) }, before };
    }
  }
  stopIfAsked(ctx, 'review');
  writeJson(path.join(folders(ctx).feature, 'review.json'), result);
  return result;
}
