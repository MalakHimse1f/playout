// The stages in order, the stand-in product manager for unattended runs, and the rendered outputs.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { PREVIOUS_PROTOTYPE_FILE, PROTOTYPE_FILE, renderPrototype } from './prototype.js';
import { discoveryChoices, discoveryProblem } from '../core/discovery.js';
import { workspace } from './folders.js';
import { conceptOf } from '../core/concept.js';
import { writeFailureWords } from '../core/legible.js';
import { featureTargetStates } from '../core/targets.js';
import { STAND_IN, effectiveSteps, sliceNumber } from '../core/record.js';
import { modeFor, singleAutoStop } from '../core/single-slice.js';
import { kitMetadata, kitReference, projectKitPins, resolveKit } from './component-kits.js';
import { drawnKey, drawPictures, drawScreens, folders, wirePictures, writeScreensManifest } from './review.js';
import { featureKit, readSpecKit } from './prompt.js';
import { restoreSpecKit, runSpecKit } from './speckit.js';
import { RECORD_STAGES, actor, emit, openContext, routeFor, runStage, update, useCore } from './stage.js';
import { estimateOwnAnswers } from './estimate.js';
import { briefTitle, freeFeatureId, featureDir, listFeatures, localFeatureDir, readJson, readProject, readRecord, readText, saveRecord, writeFileAtomic, writeJson } from './store.js';

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

// Registration seam so Wave 2/3 packages emit extra export files without editing pipeline.js.
const EXPORT_HOOKS = new Map(); // id -> async ({ ctx, core, record, project, out }) => void

export function registerExportHook(id, fn) {
  if (typeof id !== 'string' || !id.trim()) throw new Error('Export hook id is required.');
  if (typeof fn !== 'function') throw new Error('Export hook must be a function.');
  EXPORT_HOOKS.set(id, fn);
}

export function unregisterExportHook(id) {
  EXPORT_HOOKS.delete(id);
}

// Which switch of `playbook.steps` turns a stage on. `ground` always runs: every later stage reads it.
const STEP_OF = { research: 'research', facts: 'decide', decisions: 'decide', layout: 'layout', plan: 'backlog' };
const standInActor = () => actor(STAND_IN, 'product');
const MAX_CHOICES = 200;
const MAX_CUT_ROUNDS = 20;

/**
 * `who` is `{ by, seat }`: the person who asked, when one did. `targets`, when given, are the project targets this
 * feature ships to, chosen before any agent works on it; left out, the feature starts with every one.
 */
export async function createFeature(projectDir, { brief, title, id, size = 'feature', mode, origin, targets, concept, discovery, profileRef, engineeringContext, who = { by: 'playout', seat: 'product' }, deps } = {}) {
  if (!brief?.trim()) throw new Error('a feature needs a brief');
  const core = await useCore({ deps });
  title ||= briefTitle(brief);
  if (id && fs.existsSync(featureDir(projectDir, id))) throw new Error(`feature "${id}" exists already: choose another --id`);
  const project = readProject(projectDir);
  // PL-206: a concept starts in a project with code folders too; Make a backlog writes to its folder's backlog.
  if (size === 'concept') {
    const states = featureTargetStates({ targets }, project.settings);
    concept = core.checkConcept(concept, states);
    targets ??= [...new Set(states.map(({ target }) => target))];
  }
  else if (concept !== undefined) throw new core.Refused('Concept options belong to a concept brief.');
  const discoveryError = discoveryProblem(discovery, size !== 'concept' && (!discovery?.ground || Boolean(workspace(project, { sources: true }))));
  if (discoveryError) throw new core.Refused(discoveryError);
  const made = core.newRecord({ id: id || freeFeatureId(projectDir, title), title, brief, size, mode: concept ? undefined : mode ?? (size === 'fix' ? modeFor(size) : undefined), origin, concept, discovery: discoveryChoices(discovery), ...actor(who.by, who.seat) });
  let record = made.record;
  const log = [made.log];
  if (targets !== undefined && project.settings.targets?.length) {
    const chosen = core.startTargets(record, targets, actor(who.by, who.seat), project.settings);
    record = chosen.record;
    log.push(chosen.log);
  }
  if (profileRef) record.profileRef = structuredClone(profileRef);
  if (engineeringContext) record.engineeringContext = structuredClone(engineeringContext);
  record.kitPin = kitReference(resolveKit(project, null, { forNew: true }));
  const pins = projectKitPins(project);
  if (Object.keys(pins).length) record.kitPins = pins;
  record.playbookPin = {
    v: 1,
    revision: project.revision ?? null,
    playbook: structuredClone(project.settings.playbook ?? {}),
    templateText: project.settings.templateText ?? null,
    scale: project.settings.playbook?.scale ?? project.settings.scale ?? null,
  };
  saveRecord(projectDir, record, log);
  return record;
}

export function stagesBetween(settings, from = RECORD_STAGES[0], to = RECORD_STAGES.at(-1), record = null) {
  const [first, last] = [from, to].map((name) => {
    const index = RECORD_STAGES.indexOf(name);
    if (index === -1) throw new Error(`unknown stage "${name}": use one of ${RECORD_STAGES.join(', ')}`);
    return index;
  });
  if (first > last) throw new Error(`--from ${from} comes after --to ${to}`);
  const steps = record ? effectiveSteps(record, settings) : settings?.playbook?.steps;
  // A concept's Backlog step proposes backlog items (PL-528); it plans no work orders.
  return RECORD_STAGES.slice(first, last + 1).filter((stage) => (!steps || !STEP_OF[stage] || steps.includes(STEP_OF[stage])) && !(stage === 'plan' && conceptOf(record)));
}

// ---------- the stand-in product manager ----------

function confirmProposed(ctx, core) {
  for (const fact of ctx.record.stage.facts?.facts ?? []) {
    if (ctx.record.facts[fact.id]) continue;
    // Product cannot confirm an answer that waits on engineering, and the stand-in signs nothing.
    const answer = core.eligibleFactAnswer(fact);
    if (!answer) throw new Error(`every answer to "${fact.q}" needs engineering: have engineering confirm one, then run again`);
    update(ctx, (record) => core.confirmFact(record, fact.id, answer.id, standInActor()));
    const why = answer.id === fact.proposed ? '' : ` (the proposed "${fact.proposed}" needs engineering)`;
    emit(ctx, 'auto', 'facts', `${fact.id}: ${answer.id}${why}`);
  }
}

/** Decisions on the path that nobody has chosen yet, in order. */
const undecided = (core, record) => core.path(record).filter((decision) => !record.choices[decision.id]);

function chooseProposed(ctx, core) {
  for (let round = 0; round < MAX_CHOICES; round++) {
    // The path is read again after every choice: a choice can add or drop decisions.
    const [decision] = undecided(core, ctx.record);
    if (!decision) return;
    // The stand-in takes a proposed option and never writes an answer of its own.
    const proposed = decision.options.filter((o) => !o.own);
    const wanted = [proposed.find((o) => o.id === decision.proposed), proposed.find((o) => o.thin), ...proposed];
    const option = wanted.find((o) => o && !core.optionView(ctx.record, decision, o).ruledOut);
    if (!option) throw new Error(`every option of "${decision.title}" is ruled out: change the answers that rule them out`);
    update(ctx, (record) => core.choose(record, decision.id, option.id, standInActor()));
    const why = option.id === decision.proposed ? '' : ` (the proposed "${decision.proposed}" is ruled out)`;
    emit(ctx, 'auto', 'decisions', `${decision.id}: ${option.id}${why}`);
  }
  throw new Error('the decision path keeps changing: look for effects that add and drop each other');
}

/** Cuts until slice 1 fits the allowance. Grants no exception and signs nothing off. */
function cutToFit(ctx, core) {
  const totals = () => core.totals(ctx.record, ctx.project.settings);
  for (let round = 0; round < MAX_CUT_ROUNDS && totals().over; round++) {
    const cuts = core.fitCut(ctx.record, ctx.project.settings);
    if (cuts.stuck || !cuts.length) break;
    for (const cut of cuts) {
      update(ctx, (record) =>
        cut.action === 'thin' ? core.setThin(record, cut.decision, true, standInActor()) : core.setSlice(record, cut.decision, 2, standInActor()),
      );
      emit(ctx, 'auto', 'scope', `${cut.decision}: ${cut.action === 'thin' ? 'thin version' : 'later slice'} (saves ${cut.saves})`);
    }
  }
  const { slice1, allowance, over, unit } = totals();
  if (!over) return;
  throw new Error(
    `slice ${sliceNumber(ctx.record)} is ${slice1} ${unit} against an allowance of ${allowance} and no cut brings it within. Raise "allowance" in .playout/playout.json, grant an exception, or cut by hand.`,
  );
}

/** Everything the stand-in has to have done before `stage` can run. */
function standIn(ctx, core, stage) {
  const reached = (name) => RECORD_STAGES.indexOf(stage) > RECORD_STAGES.indexOf(name);
  if (reached('facts')) confirmProposed(ctx, core);
  if (reached('decisions') && ctx.record.stage.decisions) {
    chooseProposed(ctx, core);
    const stop = singleAutoStop(ctx.record, ctx.project.settings);
    if (stop) throw new Error(stop);
    if (core.briefMode(ctx.record) !== 'single' && !conceptOf(ctx.record)) cutToFit(ctx, core);
  }
}

/**
 * Every reason a run waits for people (PL-370), by the `reason` it carries in `result.waiting` and on its note event.
 * Each says only what it waits for: the command line (cli.js) and the app (backlog/progress.js) each say what to do there.
 */
export const WAITING = {
  facts: 'the facts need a confirmed answer',
  concept: 'the decisions are from earlier concept settings',
  decisions: 'decisions are still open',
};

/**
 * What a run has to wait for people for before `stage`, or null: the key of WAITING. A run with `auto` waits only
 * where the stand-in cannot answer, and a stage the slice skips waits for nothing.
 */
function waitingFor(ctx, core, stage, auto) {
  const { record } = ctx;
  if (STEP_OF[stage] && !effectiveSteps(record, ctx.project.settings).includes(STEP_OF[stage])) return null;
  if (auto && !(stage === 'layout' && !core.conceptDecisionsCurrent(record))) return null;
  if (stage === 'decisions' && record.stage.facts?.facts.some((f) => !core.isFactReadyToContinue(record.facts[f.id]))) return 'facts';
  if (stage === 'layout' && !core.conceptDecisionsCurrent(record)) return 'concept';
  // Slice 1 only, as the app asks before it lets Layout or the plan run: a decision moved to the next slice waits there.
  if ((stage === 'layout' || stage === 'plan') && record.stage.decisions && core.slicePath(record, 1).some((d) => !record.choices[d.id])) return 'decisions';
  return null;
}

/**
 * Answers people wrote in their own words are priced before anything weighs the slice: the cut to the allowance,
 * the layout, the plan. False when one could not be priced; `result` says why.
 */
async function priceOwnAnswers(ctx, core, result) {
  if (!core.unestimated(ctx.record).length) return true;
  const priced = await estimateOwnAnswers(ctx);
  result.ran.push(...priced.ran);
  if (priced.ok) return true;
  result.ok = false;
  result.stopped = { stage: 'estimate', why: priced.error };
  return false;
}

const afterDecisions = (stage) => RECORD_STAGES.indexOf(stage) > RECORD_STAGES.indexOf('decisions');

/** Ground that the targets put out of date (core groundCurrent) runs again before any later stage. False when it failed. */
async function groundAgain(ctx, core, stage, result) {
  if (stage === 'ground' || core.groundCurrent(ctx.record, ctx.project.settings)) return true;
  emit(ctx, 'note', 'ground', 'the targets changed which kit builds this feature: reading the project again');
  const entry = await runStage(ctx, 'ground');
  result.ran.push(entry);
  if (entry.ok) return true;
  result.ok = false;
  result.stopped = { stage: 'ground', why: entry.errors.slice(-5).join('; ') };
  return false;
}

/**
 * Before any stage of any run, single or range, with or without auto: the one place a run waits for people
 * (`result.waiting`), before anything is paid for. Only then out-of-date ground runs again and answers in own words
 * are priced. False when the run goes no further.
 */
async function groundThenPrice(ctx, core, stage, result, auto = false) {
  const reason = waitingFor(ctx, core, stage, auto);
  if (reason) {
    result.waiting = { stage, reason, why: WAITING[reason] };
    // The note says what it waits for, and carries the reason itself for the app to word: what to do differs there.
    emit(ctx, 'note', stage, `stopping before ${stage}: ${WAITING[reason]}`, { waiting: result.waiting });
    return false;
  }
  return await groundAgain(ctx, core, stage, result) && (!afterDecisions(stage) || await priceOwnAnswers(ctx, core, result));
}

/**
 * Before one stage run on its own, as runPipeline does: waits for people, else out-of-date ground runs again and
 * answers in own words are priced. { ok, ran, waiting, error? }: go on to the stage only when ok and not waiting.
 */
export async function priceOwnFirst(ctx, stage) {
  const result = { ok: true, ran: [], stopped: null, waiting: null };
  await groundThenPrice(ctx, await useCore(ctx), stage, result);
  return { ok: result.ok, ran: result.ran, waiting: result.waiting, ...(result.stopped ? { error: result.stopped.why } : {}) };
}

// ---------- the run ----------

/**
 * @param {object} ctx
 * @param {{ from?: string, to?: string, auto?: boolean }} [options] `auto` takes the proposed answers and cuts to the allowance
 * @returns {Promise<{ ok: boolean, ran: object[], stopped: null|{ stage: string, why: string }, waiting: null|{ stage: string, reason: string, why: string } }>}
 */
export async function runPipeline(ctx, { from, to, auto = false } = {}) {
  const core = await useCore(ctx);
  const stages = stagesBetween(ctx.project.settings, from, to, ctx.record);
  const result = { ok: true, ran: [], stopped: null, waiting: null };
  let current = stages[0];
  try {
    for (const stage of stages) {
      current = stage;
      // The stand-in's choices can change which steps the slice takes, so this is asked again after it.
      const skipped = () => STEP_OF[stage] && !effectiveSteps(ctx.record, ctx.project.settings).includes(STEP_OF[stage]);
      // Waits for people, else priced before the stand-in cuts to the allowance, as a stage on its own is (priceOwnFirst).
      if (!(await groundThenPrice(ctx, core, stage, result, auto))) break;
      if (auto) standIn(ctx, core, stage);
      if (skipped()) continue;
      // An option of the decide round: Spec Kit's specify and clarify run first, and decisions is given what they wrote.
      if (stage === 'decisions' && routeFor(ctx, 'decisions').speckit && !readSpecKit(ctx.projectDir, ctx.featureId)) {
        const before = await runSpecKit(ctx);
        result.ran.push(before);
        if (!before.ok) {
          result.ok = false;
          result.stopped = { stage: 'speckit', why: before.errors.slice(-5).join('; ') };
          break;
        }
      }
      const entry = await runStage(ctx, stage);
      result.ran.push(entry);
      if (!entry.ok) {
        result.ok = false;
        result.stopped = { stage, why: entry.errors.slice(-5).join('; ') };
        break;
      }
    }
    // The last stage may be one the stand-in still has to answer, unless the run waits for people.
    const done = result.ran.findLast((entry) => RECORD_STAGES.includes(entry.stage));
    const next = done && (RECORD_STAGES[RECORD_STAGES.indexOf(done.stage) + 1] ?? done.stage);
    if (auto && result.ok && !result.waiting && done && await groundThenPrice(ctx, core, next, result, auto)) standIn(ctx, core, next);
  } catch (error) {
    result.ok = false;
    result.stopped = { stage: current, why: error.message };
  }
  if (result.stopped) emit(ctx, 'note', result.stopped.stage, `stopped: ${result.stopped.why}`);
  // Drawing every screen takes a while. A stopped run keeps the name of the stage it stopped in.
  else emit(ctx, 'status', 'export', 'writing the files and drawing the screens');
  try {
    await exportOutputs(ctx);
  } catch (error) {
    if (result.ok) {
      result.ok = false;
      result.stopped = { stage: 'export', why: error.message };
    }
    emit(ctx, 'note', 'export', `outputs were not written: ${error.message}`);
  }
  return result;
}

/** Every file under a folder with its bytes, by relative path: what an export may change. */
function filesUnder(root) {
  const found = new Map();
  const walk = (rel) => {
    let entries = [];
    try { entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const next = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(next);
      else if (entry.isFile()) found.set(next, fs.readFileSync(path.join(root, next)));
    }
  };
  walk('');
  return found;
}

/**
 * A fresh checkout, or outputs edited or deleted by hand (docs/REPOSITORY-FORMAT.md section 10): every generated
 * output is rendered again from its record. One that is missing or not what the record gives is written; one that
 * is already right is left byte for byte (an export writes nothing where the bytes are the same). The drawings
 * (out/wires/ and wires.key) are drawn again when they are missing or were drawn from something else. Returns the
 * ids of features where something was written.
 */
export async function rebuildOutputs(dir, deps) {
  const rebuilt = [];
  for (const { id } of listFeatures(dir)) {
    const out = path.join(featureDir(dir, id), 'out');
    const before = filesUnder(out);
    const ctx = openContext(dir, id, { deps });
    // A fresh checkout has the tracked pictures and not this Mac's wires.key: they are drawn again and checked against
    // the record (an edited one is put back, a missing one drawn). Where nothing can draw, they stay as tracked.
    await exportOutputs(ctx, { pictures: 'stale' });
    const wires = folders(ctx).wires;
    const tracked = [...before].filter(([rel]) => rel.startsWith('wires/'));
    if (tracked.length && !fs.existsSync(path.join(folders(ctx).feature, 'wires.key'))) {
      fs.rmSync(wires, { recursive: true, force: true });
      for (const [rel, bytes] of tracked) writeFileAtomic(path.join(out, rel), bytes);
      writeOrders(ctx, await useCore(ctx)); // they link the pictures that are back
    }
    restoreSpecKit(ctx);
    const after = filesUnder(out);
    if (after.size !== before.size || [...after].some(([rel, bytes]) => !before.get(rel)?.equals(bytes))) rebuilt.push(id);
  }
  return rebuilt;
}

// The order files Playout could not write as the record now gives them, by name, with the system's error code: kept on
// this Mac beside its manifest, never in the repository (PL-169).
const OUT_OF_DATE_FILE = 'orders-out-of-date.json';

/** The marks kept in orders-out-of-date.json, by relative path: none when it is missing or not a map. */
function readMarks(file) {
  let marks;
  try { marks = readJson(file, {}); } catch { return {}; }
  return marks && typeof marks === 'object' && !Array.isArray(marks) ? marks : {};
}

/** The code to put in plain words: a folder where the file should be is said as such on every system. */
function failureCode(error, target) {
  try { if (fs.statSync(target, { throwIfNoEntry: false })?.isDirectory()) return 'EISDIR'; } catch { /* as the error says */ }
  return error.code ?? null;
}

/**
 * Writes the work orders into out/orders/, each linking only the drawings the wires folder has. With `existing`
 * (pictures redrawn outside an export, as the review does), only orders already on disk are written again.
 * The one writer of order files (an export, a rebuild, a review): a file that cannot be written or removed is left as
 * it is and the others are still written (PL-169). The manifest is saved whatever happened, so a file Playout did
 * write is never later taken for a hand edit. Returns the files left out of date, [{ file, order, code }], and keeps
 * them on this Mac (ordersOutOfDate) until a write succeeds. Only a failed file system call is caught: a bug
 * rendering an order still throws.
 */
export function writeOrders(ctx, core, { existing = false } = {}) {
  const { project } = ctx;
  const record = { ...ctx.record, kitWork: kitMetadata(featureKit(project, ctx.record)) };
  if (!record.stage.plan) return [];
  const file = (name) => path.join(folders(ctx).out, name);
  // Playout owns only the order files it wrote, by name and bytes, as its manifest on this Mac says. One that
  // left the plan is removed if it is still as written; anything else in orders/ (a saved snapshot, a note, an
  // order edited by hand, a file a clone brought) is kept.
  const local = path.join(localFeatureDir(ctx.projectDir, ctx.featureId), 'out');
  const manifest = path.join(local, 'generated.json');
  const owned = readJson(manifest, {}) ?? {};
  const outOfDate = path.join(local, OUT_OF_DATE_FILE);
  const marked = readMarks(outOfDate);
  const ids = new Set(record.stage.plan.orders.map((order) => `orders/${order.id}.md`));
  const failed = new Map(); // rel -> the system's error code
  const reached = new Set();
  const attempt = (rel, change) => {
    reached.add(rel);
    try {
      change();
    } catch (error) {
      if (!error.syscall) throw error;
      failed.set(rel, failureCode(error, file(rel)));
    }
  };
  try {
    for (const [rel, sha] of Object.entries(owned)) {
      if (ids.has(rel)) continue;
      attempt(rel, () => {
        const bytes = fs.statSync(file(rel), { throwIfNoEntry: false })?.isFile() ? fs.readFileSync(file(rel)) : null;
        if (bytes && digest(bytes) === sha) fs.rmSync(file(rel));
        delete owned[rel]; // kept when it could not be removed: removed by the next write
      });
    }
    const { drawn, stale } = wirePictures(ctx);
    for (const order of record.stage.plan.orders) {
      const rel = `orders/${order.id}.md`;
      if (existing && !fs.existsSync(file(rel))) continue;
      const text = core.renderOrder(record, project.settings, order.id, { drawn, stale });
      attempt(rel, () => {
        writeFileAtomic(file(rel), text);
        owned[rel] = digest(text);
      });
    }
  } finally {
    writeJson(manifest, owned);
    // A file this write did not reach (a bug rendering an earlier order stopped it) is as out of date as it was: its
    // mark goes only when a write of it succeeds. One no longer planned or owned, or no longer there, has nothing to mark.
    const kept = Object.entries(marked).filter(([rel]) => !reached.has(rel) && (ids.has(rel) || Object.hasOwn(owned, rel)) && fs.existsSync(file(rel)));
    const marks = { ...Object.fromEntries(kept), ...Object.fromEntries(failed) };
    if (Object.keys(marks).length) writeJson(outOfDate, marks);
    else fs.rmSync(outOfDate, { force: true });
  }
  const left = [...failed].map(([rel, code]) => ({ file: path.basename(rel), order: path.basename(rel, '.md'), code }));
  for (const { file: name, code } of left) emit(ctx, 'note', 'export', `the work order ${name} was not written again: ${writeFailureWords(code)}`);
  return left;
}

/**
 * The feature's order files that are out of date because Playout could not write them again, as the last write of
 * its orders left them: [{ file, order, why }], why in plain words (never a path or the system's message).
 */
export function ordersOutOfDate(dir, featureId) {
  const marks = readMarks(path.join(localFeatureDir(dir, featureId), 'out', OUT_OF_DATE_FILE));
  return Object.entries(marks).map(([rel, code]) => ({ file: path.basename(rel), order: path.basename(rel, '.md'), why: writeFailureWords(code) }));
}

/** Renders everything the record allows so far into the feature's out/ folder. Returns that folder. */
export async function exportOutputs(ctx, { pictures = true, screens = null } = {}) {
  const core = await useCore(ctx);
  const { project } = ctx;
  const record = { ...ctx.record, kitWork: kitMetadata(featureKit(project, ctx.record)) };
  const { out } = folders(ctx);
  const file = (name) => path.join(out, name);
  // Earlier copies are history: they stay on this Mac (docs/REPOSITORY-FORMAT.md section 5).
  const kept = (name) => path.join(localFeatureDir(ctx.projectDir, ctx.featureId), 'out', name);
  const concept = conceptOf(record);
  const prototypeFile = file(path.basename(PROTOTYPE_FILE));
  const prototype = core.conceptLayoutCurrent(record, project.settings) ? renderPrototype(record, project) : null;
  const previous = concept ? readText(prototypeFile) : null;
  if (previous && previous !== prototype) {
    writeFileAtomic(kept(path.basename(PREVIOUS_PROTOTYPE_FILE)), previous);
    if (!prototype) fs.rmSync(prototypeFile, { force: true });
  }
  // A trial change clears the stages. Keep the already-exported record alongside its spec and sheets.
  if (record.stage.decisions || record.stage.layout || !fs.existsSync(file('spec.md'))) writeJson(kept('record.json'), record);
  if (record.stage.decisions) {
    writeFileAtomic(file('spec.md'), core.renderSpec(record, project.settings));
    writeFileAtomic(file('slice.feature'), core.renderFeature(record, project.settings));
    if (!conceptOf(record)) writeFileAtomic(file('brief.md'), core.renderBrief(record, project.settings));
  }
  if (record.stage.plan) writeJson(file('backlog.json'), core.renderBacklog(record, project.settings));
  if (prototype) writeFileAtomic(prototypeFile, prototype);
  if (concept && !prototype) fs.rmSync(file('screens.json'), { force: true });
  // screens.json comes from the record alone: written also when pictures are not drawn (a rebuild, no browser).
  if (record.stage.layout && (!concept || prototype)) writeScreensManifest(ctx);
  if (record.stage.layout && pictures && (!concept || prototype)) {
    // 'stale' draws only when what the pictures are drawn from changed since they were last drawn.
    // The key names what they were drawn from and every picture's bytes: a picture edited or deleted since is drawn again.
    // With `screens` (a copy), only their pictures that are not current are drawn: other screens do not hold it up.
    const drawn = path.join(folders(ctx).feature, 'wires.key');
    if (screens) await drawScreens(ctx, screens);
    else if (pictures !== 'stale' || !fs.existsSync(file('wires')) || readText(drawn) !== drawnKey(ctx)) await drawPictures(ctx);
  }
  // After the pictures: an order links only the drawings this export has.
  writeOrders(ctx, core);
  for (const hook of EXPORT_HOOKS.values()) {
    await hook({ ctx, core, record, project, out, writeFileAtomic, writeJson });
  }
  return out;
}
