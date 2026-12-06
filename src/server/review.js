// Holds the built app against the slice: the project's own checks run by Playout, the part ids in the source,
// wireframes beside screenshots, a reviewing agent's verdict for every scenario, and a limited number of fix
// rounds for what it finds missed. After a build it starts on its own (http.js), unless the project turns it off.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { libraryKit } from '../core/library.js';
import { scenarios, setVerdicts, shippedLayout, totals } from '../core/record.js';
import { isAgentTime, measuredTokens, sliceRuns } from '../core/sizing.js';
import { reviewSettings, verdictItems } from '../core/verdicts.js';
import { STAGES } from '../core/shapes.js';
import { kitLabel } from '../core/kit-checks.js';
import { buildCall, folderProblem } from './build.js';
import { workspace } from './folders.js';
import { changedFolders, checkFailure, runProjectChecks, stopIfAsked, surfaceCheckResult, toldFolders, uncoveredFolders } from './checks.js';
import { surfaceProjection } from './capabilities.js';
import { runCommand } from './command.js';
import { deviceKitsFor } from './component-kits.js';
import { writeOrders } from './pipeline.js';
import { buildPrompt, featureKit } from './prompt.js';
import { folders, shotStates, writeScreensManifest } from './shots.js';
import { wireInput, wireName } from './sheets.js';
import { markReviewed } from './work-trees.js';
import { actor, askForShape, emit, now, recordRun, routeFor, summary, update, useCore, useSheets } from './stage.js';
import { foldersFound, isSource, readJson, readText, repoFiles, replaceFolder, writeFileAtomic, writeJson } from './store.js';

export { folders, runCommand, shotStates, writeScreensManifest };

/** What the wireframes are drawn from, as a short hash: when it is the same, the pictures there are current. */
export function wiresKey(ctx) {
  const kit = featureKit(ctx.project, ctx.record);
  const what = [shippedLayout(ctx.record, ctx.project.settings), kitLabel(kit), libraryKit(kit), ctx.project.settings.layoutComponents ?? null, deviceKitsFor(ctx.project, ctx.record)];
  return crypto.createHash('sha256').update(JSON.stringify(what)).digest('hex').slice(0, 16);
}

const sha = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

/** The layout as the wireframes take it, and the kit's options for drawing it. */
function drawing(ctx) {
  const layout = shippedLayout(ctx.record, ctx.project.settings);
  const kit = featureKit(ctx.project, ctx.record);
  const proof = kitLabel(kit);
  return {
    layout: layout && { ...layout, libraryKit: libraryKit(kit), appComponents: ctx.project.settings.layoutComponents, deviceKits: deviceKitsFor(ctx.project, ctx.record) },
    options: proof ? { componentKit: kit.status === 'legacy' ? undefined : kit.kit, kitLabel: proof } : {},
  };
}

/** Each picture the layout draws, by file name, with a short hash of what it is drawn from: the same hash, the same picture. */
export function pictureKeys(ctx) {
  const { layout, options } = drawing(ctx);
  const keys = new Map();
  for (const entry of layout?.screens ?? []) {
    for (const { target, state } of entry.states ?? []) {
      const input = wireInput(layout, entry, target, state, options.componentKit);
      keys.set(wireName(entry.id, target, state), { screen: entry.id, target, state, pick: sha(JSON.stringify([input, options.kitLabel ?? null])).slice(0, 16) });
    }
  }
  return keys;
}

// wires.key, on this Mac beside out/: its first line is wiresKey when every drawing was drawn from the layout as it is,
// and anything else when some may not be (a copy drew a few, or some failed), so a full export draws them all again.
// Then a line per file of the wires folder: its SHA-256, its name and, for a picture, what it was drawn from (pictureKeys).
const keyFile = (ctx) => path.join(folders(ctx).feature, 'wires.key');
export const SOME_DRAWN = 'some drawn';

/** wires.key, read: its first line and, by file name, each file's SHA-256 and source hash. Null when there is none. */
export function readWiresKey(ctx) {
  const text = readText(keyFile(ctx));
  if (!text) return null;
  const [first, ...rest] = text.split('\n');
  const files = new Map(rest.map((line) => line.match(/^(\S+) (\S+)(?: (\S+))?$/)).filter(Boolean).map(([, digest, name, pick]) => [name, { digest, pick }]));
  return { first, files };
}

/** wires.key as it would be written now. `pick(name, sha)` gives a file's source hash, or none. */
export function drawnKey(ctx, first = wiresKey(ctx), pick = null) {
  const keys = pictureKeys(ctx);
  pick ??= (name) => keys.get(name)?.pick;
  const { wires } = folders(ctx);
  let names = [];
  try { names = fs.readdirSync(wires, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name).sort((a, b) => a.localeCompare(b)); } catch { /* none */ }
  const lines = names.map((name) => {
    const digest = sha(fs.readFileSync(path.join(wires, name)));
    return [digest, name, pick(name, digest)].filter(Boolean).join(' ');
  });
  return `${[first, ...lines].join('\n')}\n`;
}

/**
 * The pictures in the wires folder that wires.key says are current: drawn from what the layout is now and not changed
 * since. An older wires.key has no source hashes: its pictures count when its first line says the layout is the same.
 */
export function currentFiles(ctx, key = readWiresKey(ctx)) {
  const keys = pictureKeys(ctx);
  const files = [...key?.files ?? []];
  const older = key?.first === wiresKey(ctx) && !files.some(([, f]) => f.pick);
  const { wires } = folders(ctx);
  return new Set(files.filter(([name, { digest, pick }]) => {
    if (!keys.has(name) || (pick ? keys.get(name).pick !== pick : !older)) return false;
    try { return sha(fs.readFileSync(path.join(wires, name))) === digest; } catch { return false; }
  }).map(([name]) => name));
}

/**
 * The pictures in the wires folder, by file name: `drawn`, those an order can link (the current ones), and `stale`,
 * those there that are older than the layout. With no wires.key (a clone where nothing could draw) all are linked.
 */
export function wirePictures(ctx) {
  let names = [];
  try { names = fs.readdirSync(folders(ctx).wires).filter((name) => name.includes('__') && name.endsWith('.png')); } catch { /* none */ }
  const key = readWiresKey(ctx);
  if (!key) return { drawn: new Set(names), stale: new Set() };
  const drawn = currentFiles(ctx, key);
  return { drawn, stale: new Set(names.filter((name) => !drawn.has(name))) };
}

/**
 * Draws the given screens' pictures that are not current, in place, and leaves every other picture as it is. A contact
 * sheet of a state drawn again is removed, as is a picture that failed. wires.key then keeps every other picture's
 * source hash, and its first line says some were drawn alone, so the next full export draws all and the sheets again.
 */
export async function drawScreens(ctx, screens) {
  const { layout, options } = drawing(ctx);
  const keys = pictureKeys(ctx);
  const key = readWiresKey(ctx);
  const current = currentFiles(ctx, key);
  const only = [...keys].filter(([name, k]) => screens.includes(k.screen) && !current.has(name)).map(([name]) => name);
  if (!layout || !only.length) return;
  const { out, wires } = folders(ctx);
  fs.mkdirSync(wires, { recursive: true });
  const next = fs.mkdtempSync(path.join(out, '.wires-'));
  let drawn = [];
  try {
    drawn = await (await useSheets(ctx)).renderWires(layout, { outDir: next, only, ...options });
    for (const d of drawn) {
      const name = path.basename(d.file);
      if (d.ok) fs.renameSync(d.file, path.join(wires, name));
      else fs.rmSync(path.join(wires, name), { force: true });
      fs.rmSync(path.join(wires, `sheet-${d.target}-${d.state}.png`), { force: true });
    }
    const failed = drawn.filter((d) => !d.ok);
    if (failed.length) emit(ctx, 'note', 'wires', `pictures are incomplete: ${failed.length} of ${drawn.length} wireframes failed, first ${failed[0].screen}: ${failed[0].error}`);
  } catch (error) {
    emit(ctx, 'note', 'wires', `pictures are incomplete: ${error.message}`);
  } finally {
    fs.rmSync(next, { recursive: true, force: true });
  }
  if (!drawn.length) return;
  const fresh = new Set([...current, ...drawn.filter((d) => d.ok).map((d) => path.basename(d.file))]);
  const kept = (name, digest) => (key?.files.get(name)?.digest === digest ? key.files.get(name).pick : null);
  writeFileAtomic(keyFile(ctx), drawnKey(ctx, SOME_DRAWN, (name, digest) => (fresh.has(name) ? keys.get(name).pick : kept(name, digest))));
}

/**
 * Draws the wireframes with a contact sheet per state and, with `compare`, puts each beside its screenshot, and writes
 * wires.key for what was drawn. Reports instead of failing, since drawing needs a browser on this machine.
 */
export async function drawPictures(ctx, { compare = false } = {}) {
  const { layout, options } = drawing(ctx);
  const { out, wires, shots, compare: compared } = folders(ctx);
  try {
    fs.rmSync(keyFile(ctx), { force: true });
    const sheets = await useSheets(ctx);
    // Drawn aside and swapped in when done, so the pictures that are there stay readable meanwhile.
    fs.mkdirSync(out, { recursive: true });
    const next = fs.mkdtempSync(path.join(out, '.wires-'));
    let drawn;
    try {
      drawn = await sheets.renderWires(layout, { outDir: next, ...options });
      for (const { target, state } of shotStates(layout)) {
        const files = drawn.filter((d) => d.ok && d.target === target && d.state === state).map((d) => d.file);
        if (files.length) await sheets.contactSheet(files, { out: path.join(next, `sheet-${target}-${state}.png`), title: [`${target} ${state}`, options.kitLabel].filter(Boolean).join(' · '), columns: 4 });
      }
    } finally {
      replaceFolder(next, wires); // also when drawing broke off: older pictures would show an older layout
    }
    const failed = drawn.filter((d) => !d.ok);
    // Each picture that rendered is current. With none, no key: a clone's tracked pictures can still be put back.
    const ok = new Set(drawn.filter((d) => d.ok).map((d) => path.basename(d.file)));
    const keys = pictureKeys(ctx);
    if (ok.size) writeFileAtomic(keyFile(ctx), drawnKey(ctx, failed.length ? SOME_DRAWN : wiresKey(ctx), (name) => (ok.has(name) ? keys.get(name)?.pick : null)));
    if (compare) {
      fs.rmSync(compared, { recursive: true, force: true });
      await sheets.compareAll({ wiresDir: wires, shotsDir: shots, outDir: compared });
    }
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
  // Folders the feature's builds changed that no check covers (PL-029).
  const uncovered = uncoveredFolders(ctx.project, changedFolders(ctx));
  // Names an outside update gave that no folder has: every folder's checks ran instead (PL-083).
  const { unknown } = toldFolders(ctx);
  const surfaces = surfaceCheckResult(surfaceProjection(ctx.project, ctx.record));
  if (surfaces) checks.push(surfaces);
  stopIfAsked(ctx, 'review');
  if (layout) ctx.onEvent?.({ type: 'status', stage: 'review', text: 'comparing the parts and screens with the wireframes', step: 'compare' });
  const pictures = layout ? await drawPictures(ctx, { compare: true }) : null;
  // The exported orders link only the drawings there are: written again for what this redraw changed. A file that
  // cannot be written is a note and a warning on the review, and the review goes on (PL-115).
  let orders = null;
  if (layout) {
    const core = await useCore(ctx);
    try {
      writeOrders(ctx, core, { existing: true });
    } catch (error) {
      if (!error.syscall) throw error; // ponytail: only a failed file system call; a bug rendering an order fails the review
      orders = { ok: false, error: error.message };
      emit(ctx, 'note', 'export', `orders were not written again: ${error.message}`);
    }
  }
  return {
    checks,
    ...(uncovered.length ? { uncovered } : {}),
    ...(unknown.length ? { unknown_folders: unknown } : {}),
    parts: layout ? partsReport(foldersFound(ctx.project), layout.parts) : null,
    shots: layout ? shotsReport(folders(ctx).shots, layout, checks.find((c) => c.name === 'screens')?.not_run) : null,
    pictures,
    ...(orders ? { orders } : {}),
  };
}

// ---------- the reviewing agent ----------

async function reviewAgent(ctx, measured) {
  const started = Date.now();
  const core = await useCore(ctx);
  const route = routeFor(ctx, 'review');
  const { shots, compare } = folders(ctx);
  const reviewer = { ...ctx, about: { step: 'reviewer' } };
  const ids = scenarios(ctx.record, 1).map((s) => s.id);
  emit(reviewer, 'stage-start', 'review', `${route.provider} ${route.model ?? ''} ${route.effort ?? ''}`.trim());
  const extra = {
    checks: measured.checks.map(({ name, folder, ok, code, output, not_run }) => (not_run ? { name, folder, not_run } : { name, folder, ok, code, output: ok ? undefined : output })),
    parts: { found: measured.parts.found, total: measured.parts.total, missing: measured.parts.list.filter((p) => !p.found).map((p) => p.id) },
    shots: { folder: shots, taken: measured.shots.list },
  };
  const ask = await askForShape(reviewer, {
    label: 'review',
    route,
    ...(await buildPrompt('review', { project: ctx.project, record: ctx.record, core, extra })),
    shape: STAGES.review,
    check: (value) => core.checkStage('review', value, { scenarios: ids }),
    // The review guide works from the repository, so this agent reads it.
    tools: 'read',
    cwd: workspace(ctx.project).cwd,
    addDirs: [...workspace(ctx.project).others, ...[shots, compare].filter((dir) => fs.existsSync(dir))],
  });
  const entry = recordRun(ctx, { stage: 'review', started, asks: [ask], ok: ask.ok });
  emit(reviewer, 'stage-end', 'review', summary(entry));
  return ask.ok ? ask.value : { error: entry.errors.at(-1) };
}

// ---------- a verdict for every scenario ----------

/** Passed, failed and run of the project's checks, as Playout ran them. One that was not run is neither. */
const checkCount = (checks) => {
  const ran = checks.filter((c) => !c.not_run);
  return { passed: ran.filter((c) => c.ok).length, failed: ran.filter((c) => c.ok === false).length, ran: ran.length };
};

/** The screens and states that show each scenario, and whether the app's screenshot of each was taken. */
function screenEvidence(record, settings, shots) {
  const layout = shippedLayout(record, settings);
  const out = new Map();
  for (const screen of layout?.screens ?? []) {
    for (const id of screen.scenarios ?? []) {
      const list = out.get(id) ?? [];
      for (const { target, state } of screen.states) {
        const shot = shots?.list.find((x) => x.screen === screen.id && x.target === target && x.state === state);
        list.push({ kind: 'screen', where: `${screen.name}, ${target} ${state}`, screen: screen.id, target, state, shot: Boolean(shot?.ok), ...(shot?.ok && shot.file ? { file: shot.file } : {}), ...(shot?.ok ? {} : { note: shot?.error ? `No screenshot: ${shot.error}` : 'No screenshot' }) });
      }
      out.set(id, list);
    }
  }
  return out;
}

/**
 * One verdict per scenario of slice 1: the reviewing agent's, with the screens Playout knows show it. Without an
 * agent's word every scenario could not be checked, and says why, so a person looks.
 */
function verdictsOf(ctx, measured, review, agentOn) {
  const screens = screenEvidence(ctx.record, ctx.project.settings, measured.shots);
  const said = new Map((review && !review.error ? review.scenarios ?? [] : []).map((s) => [s.id, s]));
  const none = !agentOn ? 'No reviewing agent ran. Look at the evidence and say whether it is met.'
    : review?.error ? `The reviewing agent did not finish: ${review.error}`
      : 'The reviewing agent gave no verdict for it.';
  return scenarios(ctx.record, 1).map((s) => {
    const own = said.get(s.id);
    return {
      id: s.id,
      v: own?.verdict ?? 'unknown',
      why: own?.why ?? none,
      evidence: [...(own?.evidence ?? []).filter((e) => e.kind !== 'screen' || !screens.has(s.id)), ...(screens.get(s.id) ?? [])],
    };
  });
}

// ---------- fix rounds ----------

/** The agent time the current slice has used so far against its allowance, when the allowance is in agent time. */
function spend(ctx) {
  if (!isAgentTime(ctx.project.settings)) return null;
  const minutes = totals(ctx.record, ctx.project.settings).allowance;
  if (!Number.isFinite(minutes)) return null;
  const ms = sliceRuns(ctx.record).filter((r) => ['lead', 'build', 'fix', 'review'].includes(r.stage)).reduce((n, r) => n + (r.ms ?? 0), 0);
  return { allowance: minutes, spent: ms / 60000 };
}

/**
 * What a fix round would send back, or null: the missed scenarios nobody accepted that a work order builds,
 * with the failed build or test command and the serious findings as context. Only misses and failed checks start one.
 */
function fixWork(ctx, result) {
  const items = verdictItems(ctx.record);
  const misses = items.filter((x) => x.shown === 'missed' && x.orders.length);
  const failed = result.checks.filter((c) => ['build', 'test'].includes(c.name) && c.ok === false);
  if (!misses.length && !failed.length) return null;
  const done = ctx.record.stage.plan.orders.filter((o) => ctx.record.orders[o.id]?.state === 'done').map((o) => o.id);
  const orders = misses.length ? [...new Set(misses.flatMap((m) => m.orders))] : done;
  if (!orders.length) return null;
  const serious = (result.review?.findings ?? []).filter((f) => f.sev !== 'minor' && (!f.scenario || !misses.length || misses.some((m) => m.id === f.scenario)));
  return {
    scenarios: misses.map((m) => m.id),
    orders,
    findings: [
      ...misses.map((m) => ({ scenario: m.id, then: m.then, missed: m.why, evidence: m.evidence.filter((e) => e.kind !== 'screen').map((e) => e.where) })),
      ...serious,
    ],
    checkFailures: failed.map((c) => ({ reason: checkFailure(c), output: c.output ?? '' })),
  };
}

/** One build call with what the review found missed. Playout runs the checks and the review again after it. */
async function fixRound(ctx, work, n, by) {
  const route = { ...routeFor(ctx, 'build'), ...ctx.routing.fix };
  ctx.onEvent?.({ type: 'status', stage: 'review', text: `Round ${n}: ${work.scenarios.length ? `${work.scenarios.length} missed ${work.scenarios.length === 1 ? 'scenario goes' : 'scenarios go'}` : 'the failed checks go'} back to a builder`, round: { n, by, scenarios: work.scenarios } });
  const call = await buildCall(ctx, work.orders, {
    route, stage: 'fix', findings: work.findings,
    ...(work.checkFailures.length ? { checkFailures: work.checkFailures } : {}),
  });
  stopIfAsked(ctx, 'review');
  const tokens = measuredTokens(call.entry?.usage);
  return {
    n, at: now(), by,
    scenarios: work.scenarios,
    orders: work.orders,
    ok: call.ok,
    summary: call.reply?.summary ?? call.entry?.errors?.at(-1) ?? '',
    ...(call.reply?.questions?.length ? { questions: call.reply.questions } : {}),
    ms: call.entry?.ms ?? null,
    ...(tokens !== null ? { tokens } : {}),
    ...(typeof call.entry?.cost_usd === 'number' ? { cost_usd: call.entry.cost_usd } : {}),
  };
}

/** The checks, the reviewing agent and the verdicts, once. Writes review.json and the record's verdicts. */
async function reviewPass(ctx, { trigger, rounds, limits, agentOn }) {
  let result = { at: now(), trigger, ...(await measure(ctx)) };
  if (agentOn && result.parts && ctx.record.stage.plan) {
    result.review = await reviewAgent(ctx, result);
    stopIfAsked(ctx, 'review');
  }
  result.scenarios = verdictsOf(ctx, result, result.review, agentOn);
  result.rounds = rounds;
  result.limits = limits;
  const saved = save(ctx, result);
  markReviewed(ctx.projectDir, ctx.featureId); // what this pass saw: merge back names anything changed after it (PL-094)
  return saved;
}

function save(ctx, result) {
  stopIfAsked(ctx, 'review');
  writeJson(path.join(folders(ctx).local, 'review.json'), result);
  update(ctx, (record) => setVerdicts(record, {
    at: result.at, trigger: result.trigger,
    agent: !result.limits.agent ? 'off' : result.review?.error ? 'failed' : result.review ? 'ran' : 'off',
    checks: checkCount(result.checks),
    list: result.scenarios.map(({ id, v, why, evidence }) => ({ id, v, why, evidence })),
    rounds: result.rounds.map(({ n, at, by, scenarios: ids, ok }) => ({ n, at, by, scenarios: ids, ok })),
    stopped: result.stopped,
  }, actor('playout', 'agent')));
  return result;
}

/**
 * Holds the built app against the slice and writes review.json and the record's verdicts.
 * `trigger` says who started it: `build` (on its own after a build), `outside` (an agent outside Playout said it
 * was done) or `person`. `send` names missed scenarios a person (`by`) sends back to a builder: one round on those
 * first, and no automatic round after it.
 * After the review, misses nobody accepted go back to a builder for at most `review.rounds` rounds, while the agent
 * time spent stays within the allowance; then it stops and a person decides.
 * When `ctx.signal` aborts it throws and starts nothing further; review.json keeps the last finished pass.
 */
export async function runChecks(ctx, { trigger = 'person', send = null, by = null } = {}) {
  const noFolder = folderProblem(ctx.project);
  if (noFolder) throw new Error(noFolder);
  const opts = reviewSettings(ctx.project.settings);
  // An agent outside Playout built it and may still be at work there: what it missed goes to a person, not to
  // Playout's builder.
  const outside = trigger === 'outside';
  const limits = { rounds: outside ? 0 : opts.rounds, agent: opts.agent, ...(spend(ctx) ?? {}) };
  const rounds = [];
  if (send?.length) {
    const items = verdictItems(ctx.record).filter((x) => send.includes(x.id) && x.orders.length);
    if (!items.length) throw new Error('No work order builds those scenarios, so there is nothing to send to a builder.');
    const work = { scenarios: items.map((x) => x.id), orders: [...new Set(items.flatMap((x) => x.orders))], checkFailures: [],
      findings: items.map((m) => ({ scenario: m.id, then: m.then, missed: m.why ?? 'A person says it is not met.', evidence: m.evidence.filter((e) => e.kind !== 'screen').map((e) => e.where) })) };
    rounds.push(await fixRound(ctx, work, 1, by ?? 'a person'));
  }
  let result = await reviewPass(ctx, { trigger, rounds, limits, agentOn: opts.agent });
  if (send?.length) return result;
  for (;;) {
    const work = fixWork(ctx, result);
    if (!work) break;
    const spent = spend(ctx);
    const why = outside ? 'outside' : rounds.length >= opts.rounds ? (opts.rounds ? 'rounds' : 'off') : spent && spent.spent >= spent.allowance ? 'allowance' : null;
    if (why) {
      result = save(ctx, { ...result, stopped: why, limits: { ...limits, ...(spent ?? {}) } });
      break;
    }
    rounds.push(await fixRound(ctx, work, rounds.length + 1, 'playout'));
    result = await reviewPass(ctx, { trigger, rounds, limits: { ...limits, ...(spend(ctx) ?? {}) }, agentOn: opts.agent });
  }
  return result;
}
