// Hands the work orders to coding agents, wave by wave, in the project's folders.
import path from 'node:path';

import { agentRoute as asRoute, validAgentChoice } from '../core/discovery.js';
import { raiseEngineeringStop } from '../core/engineering-refs.js';
import { behaviorCorrectionHold } from '../core/record.js';
import { BUILD_MODES, buildSteps } from '../core/build-steps.js';
import { STAGES } from '../core/shapes.js';
import { SIZING_METHOD, classifyOrderKind, measuredTokens } from '../core/sizing.js';
import { featureBuildSummary } from '../core/targets.js';
import { checkFailure, checkedFolders, folderChecks, folderPrints, noteChanged, otherChecked, runProjectChecks, stopIfAsked, uncoveredFolders } from './checks.js';
import { CHECK_TIMEOUT_MS, runCommand } from './command.js';
import { buildPrompt } from './prompt.js';
import { guardFolders } from './repo-guard.js';
import { folders, fromRepo, writeScreensManifest } from './shots.js';
import { actor, askForShape, emit, now, recordRun, routeFor, summary, update, useCore } from './stage.js';
import { foldersFound, historicalFile, localFeatureDir, readJson, writeJson } from './store.js';
import { trustedCommands } from './trust.js';
import { workspace } from './folders.js';

/** Why the project's folders cannot take a build, or null. */
export function folderProblem(project) {
  if (!project.folders?.length) return "This project has no folder to build in. Attach one in the project's settings.";
  if (!foldersFound(project).length) return `None of the project's folders is there: ${project.folders.map((f) => f.dir).join(', ')}.`;
  return null;
}

export { BUILD_MODES };

// What the runner accepts as a command prefix: plain words, no quotes, pipes or variables.
const PLAIN_COMMAND = /^[\w./-]+(?: [\w./-]+)*$/;

export const MAX_AT_ONCE = 8;
export const MAX_BUILDERS = 8;


/**
 * Why a crew sent with a build cannot be used, or null. A crew is who builds: `lead` (the agent that decides who
 * builds what, and builds whatever no builder fits), `at_once` (how many build calls run side by side) and
 * `builders` (agents with a line that says what each is for).
 */
export function crewProblem(crew) {
  if (crew === undefined || crew === null) return null;
  const plain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const agent = validAgentChoice;
  if (!plain(crew)) return '"crew" is an object.';
  if (crew.lead !== undefined && !agent(crew.lead)) return '"crew.lead" is an agent: { "provider", "model"?, "effort"? }.';
  if (crew.at_once !== undefined && !(Number.isInteger(crew.at_once) && crew.at_once >= 1 && crew.at_once <= MAX_AT_ONCE)) return `"crew.at_once" is a whole number from 1 to ${MAX_AT_ONCE}.`;
  if (crew.builders !== undefined) {
    if (!Array.isArray(crew.builders) || crew.builders.length > MAX_BUILDERS) return `"crew.builders" is a list of up to ${MAX_BUILDERS} agents.`;
    const bad = crew.builders.findIndex((b) => !agent(b) || typeof b.use !== 'string' || !b.use.trim() || b.use.length > 200);
    if (bad >= 0) return `"crew.builders" entry ${bad + 1} needs an agent and a "use" line of up to 200 characters.`;
  }
  return null;
}

/** The crew of this build: the one sent with it, else the project's, else the build routing alone. */
function crewFor(ctx, sent) {
  const crew = sent ?? ctx.project.settings.crew ?? {};
  const base = routeFor(ctx, 'build');
  const lead = asRoute(base, crew.lead);
  const atOnce = Math.min(MAX_AT_ONCE, Math.max(1, Math.floor(Number(crew.at_once ?? ctx.project.settings.playbook?.inflight ?? 2)) || 1));
  const builders = (crew.builders ?? []).filter((b) => b?.provider && String(b.use ?? '').trim())
    .map((b) => ({ route: asRoute(base, b), use: String(b.use).trim() }));
  return { lead, atOnce, builders };
}

const agentOf = (route, use) => ({ provider: route.provider, ...(route.model ? { model: route.model } : {}), ...(route.effort ? { effort: route.effort } : {}), ...(use ? { use } : {}) });

const LEAD_SHAPE = { assign: [{ order: 'string', builder: 'number' }] };

/**
 * The lead's one call: which builder takes each order. 0 is the lead itself. When the call fails, or there are no
 * builders, every order goes to the lead.
 * @returns {Promise<Map<string, number>>}
 */
async function assignBuilders(ctx, crew, ids, orders) {
  const all = new Map(ids.map((id) => [id, 0]));
  if (!crew.builders.length || !ids.length) return all;
  const started = Date.now();
  const label = 'build lead';
  const call = { ...ctx, about: { lead: true } };
  emit(call, 'stage-start', label, `${crew.lead.provider} ${crew.lead.model ?? ''} ${crew.lead.effort ?? ''}`.trim());
  const wanted = orders.filter((o) => ids.includes(o.id));
  const ask = await askForShape(call, {
    label,
    route: crew.lead,
    system: '# Stage: lead\n\nYou lead a build of software work orders. You write no code here: you choose which builder takes each work order, going by what each builder is for.',
    prompt: [
      '## builders',
      '0: you, the lead: any work order no other builder fits',
      ...crew.builders.map((b, i) => `${i + 1}: ${b.use}`),
      '',
      '## work orders',
      JSON.stringify(wanted.map(({ id, title, goal, kind, work_kind: workKind, screens, touches }) => ({ id, title, goal, kind, ...(workKind ? { work_kind: workKind } : {}), screens, touches }))),
      '',
      'Reply with JSON only: {"assign":[{"order":"<work order id>","builder":<number>}]}, one entry for every work order.',
    ].join('\n'),
    shape: LEAD_SHAPE,
    check: (value) => {
      const problems = [];
      for (const id of ids) if (value.assign.filter((a) => a.order === id).length !== 1) problems.push({ path: 'assign', msg: `name "${id}" exactly once` });
      value.assign.forEach((a, i) => {
        if (!ids.includes(a.order)) problems.push({ path: `assign[${i}].order`, msg: `"${a.order}" is not one of the work orders` });
        if (!Number.isInteger(a.builder) || a.builder < 0 || a.builder > crew.builders.length) problems.push({ path: `assign[${i}].builder`, msg: `use a builder number from 0 to ${crew.builders.length}` });
      });
      return problems;
    },
  });
  const entry = recordRun(ctx, { stage: 'lead', started, asks: [ask], ok: ask.ok, note: `who builds: ${ids.join(', ')}` });
  emit(call, 'stage-end', label, summary(entry));
  if (!ask.ok) {
    emit(ctx, 'note', 'build', 'the lead could not say who builds what: the lead builds every work order');
    return all;
  }
  for (const { order, builder } of ask.value.assign) all.set(order, builder);
  return all;
}

/** Orders an agent must leave alone (a person's, one with an open question, or a held one), and all that wait on them. */
function leftForPeople(orders, record, { standIn, held }) {
  const stored = (o) => record.orders[o.id]?.state;
  const stops = (o) => stored(o) === 'question' || (held && stored(o) === 'held') || (o.owner === 'person' && !standIn);
  const left = new Set(orders.filter(stops).map((o) => o.id));
  for (let grew = true; grew; ) {
    grew = false;
    for (const order of orders) {
      if (!left.has(order.id) && order.waits.some((id) => left.has(id))) {
        left.add(order.id);
        grew = true;
      }
    }
  }
  return left;
}

/**
 * Why a build of the named orders may not start, or null. An id that names no order is `unknown`;
 * else a named order waits for one that is neither done nor named.
 * @returns {null|{ unknown: boolean, why: string }}
 */
export function orderProblem(record, wanted) {
  const orders = record.stage.plan.orders;
  const unknown = wanted.find((id) => !orders.some((o) => o.id === id));
  if (unknown !== undefined) return { unknown: true, why: `There is no work order "${unknown}".` };
  const met = (id) => wanted.includes(id) || record.orders[id]?.state === 'done';
  for (const order of orders.filter((o) => wanted.includes(o.id))) {
    const first = order.waits.find((id) => !met(id));
    if (first) return { unknown: false, why: `"${order.id}" waits for "${first}": build that one first, or name both.` };
  }
  return null;
}

/** The other folders' build and test commands (PL-029), which the agent runs in their folders (PL-083). */
const otherCommands = (project) => folderChecks(project).slice(1).flatMap((f) => [f.commands.build, f.commands.test]);

/**
 * What a build agent may run besides its usual tools: every folder's check commands and `checks.allow`, those the
 * owner trusted on this computer only (PL-148; a build does not start before they are).
 */
export function commandsFor(ctx, label) {
  const { build, test, screens, allow = [] } = ctx.project.settings.checks ?? {};
  const trusted = trustedCommands(ctx.project.dir);
  const all = [...new Set([build, test, screens, ...otherCommands(ctx.project), ...(Array.isArray(allow) ? allow : [])].filter((c) => typeof c === 'string' && trusted.has(c.trim())))];
  const unfit = all.filter((command) => !PLAIN_COMMAND.test(command));
  if (unfit.length) emit(ctx, 'note', label, `the agent may not run ${unfit.map((c) => `"${c}"`).join(', ')}: put it in a script and name the script in "checks"`);
  return all.filter((command) => PLAIN_COMMAND.test(command));
}

/**
 * The screenshot command as a build call runs it: with a file that lists the screens of its orders in every
 * state. Without it each agent has to work out the file for itself, and one that runs the command as written fails.
 * Playout can use the same manifest even when the command is unavailable to the agent.
 */
function shotsFor(ctx, ids) {
  const command = ctx.project.settings.checks?.screens;
  const { layout, plan } = ctx.record.stage;
  const screens = [...new Set(plan.orders.filter((o) => ids.includes(o.id)).flatMap((o) => o.screens))];
  if (!command || !layout || !screens.length) return null;
  const name = (ids.length === 1 ? ids[0] : `${ids[0]}-and-${ids.length - 1}-more`).replace(/[^\w-]+/g, '-');
  const file = writeScreensManifest(ctx, { screens, name });
  const out = path.join(folders(ctx).buildShots, name);
  const relative = fromRepo(ctx, file);
  return {
    file, out,
    command: `${command} ${/\s/.test(relative) ? `"${relative}"` : relative}`,
    folder: fromRepo(ctx, out),
    // Pictures kept outside the folders are still the agent's to look at.
    addDirs: foldersFound(ctx.project).every((f) => path.relative(f.dir, out).startsWith('..')) ? [out] : undefined,
  };
}

/** One agent call that changes the repository for the given orders. */
async function askBuild(ctx, ids, options) {
  const { route, stage = 'build', findings, checkFailures } = options;
  stopIfAsked(ctx, stage);
  const started = Date.now();
  const core = await useCore(ctx);
  const label = `${stage} ${ids.join(', ')}`;
  // Calls run side by side, so each says its orders on its own events.
  const call = { ...ctx, about: { orders: ids, agent: agentOf(route, options.use) } };
  const { build, test, screens } = ctx.project.settings.checks ?? {};
  const shots = shotsFor(ctx, ids);
  const space = workspace(ctx.project);
  if (!space) throw new Error(folderProblem(ctx.project));
  const agentShots = screens && PLAIN_COMMAND.test(screens) ? shots : null;
  const projectChecks = [build, test, screens, agentShots?.command, ...otherCommands(ctx.project)].filter(Boolean);
  emit(call, 'stage-start', label, `${route.provider} ${route.model ?? ''} ${route.effort ?? ''}`.trim());
  // With several folders: which of them this call changed, whose checks then run (PL-029).
  const before = await folderPrints(ctx.project);
  const ask = await askForShape(call, {
    label,
    route,
    ...(await buildPrompt('build', { project: ctx.project, record: ctx.record, core, extra: { orders: ids, findings, checkFailures, shots: agentShots } })),
    shape: STAGES.build,
    check: (value) => core.checkStage('build', value, { commands: projectChecks }),
    tools: 'write',
    // The first folder, and the project's other folders to change as well: nothing else.
    cwd: space.cwd,
    writeDirs: space.others,
    addDirs: agentShots?.addDirs,
    commands: commandsFor(call, label),
    // The work is already on disk: a repair only has to restate the reply.
    repairTools: 'none',
    repairContext: false,
  });
  return { started, ids, stage, call, label, ask, projectChecks, changed: await noteChanged(ctx, before) };
}

// Product questions, then the questions for an engineering record's owner.
const asked = (reply) => [...reply.questions, ...(reply.engineering ?? []).map((e) => e.question)].filter((q) => q?.trim());
const closedLines = (reply) => reply && !asked(reply).length && reply.lines_met !== false;
const needsChecks = ({ ask, projectChecks }) => closedLines(ask.value) && ask.value.lines_met === true &&
  ask.value.checks.some((check) => check.blocked && projectChecks.includes(check.cmd.trim()));

function failedChecks(checks) {
  const failed = checks.filter((c) => c.ok === false);
  if (!failed.length && !checks.some((c) => c.ok)) return [{ reason: 'the project names no applicable checks', output: '' }];
  return failed.map((c) => ({ reason: checkFailure(c), output: c.output }));
}

function saveBuild(ctx, build, { fix, checks = [], failure } = {}) {
  const { started, ids, stage, call, label, ask } = build;
  const uncovered = uncoveredFolders(ctx.project, [...build.changed, ...(fix?.changed ?? [])]);
  if (uncovered.length) emit(call, 'note', label, `${uncovered.join(' and ')} changed, and no check covers ${uncovered.length === 1 ? 'it' : 'them'}: set one in the project's settings`);
  const last = fix?.ask ?? ask;
  const reply = last.value;
  const verified = checks.length > 0;
  const ok = Boolean(closedLines(reply) && (verified ? !failure && (reply.done || reply.lines_met === true) : reply.done));
  const asks = fix ? [ask, last] : [ask];
  const errors = asks.flatMap((a) => a.errors);
  if (!ok && reply) errors.push(`not done: ${asked(reply).join(' ') || reply.summary}`);
  if (failure) errors.push(failure);
  const note = verified ? '; Playout ran the project checks' : '';
  const entry = recordRun(ctx, { stage, started, asks, ok, errors, note: `orders: ${ids.join(', ')}${note}` });

  // History of build replies: kept on this Mac, carried on from a file an older Playout left in the repository.
  const reports = path.join(localFeatureDir(ctx.projectDir, ctx.featureId), 'out', 'builds.json');
  writeJson(reports, [...readJson(historicalFile(ctx.projectDir, ctx.featureId, 'out/builds.json'), []), {
    at: now(), stage, orders: ids, reply: ask.value ?? null,
    ...(fix ? { fix: reply ?? null } : {}),
    ...(verified ? { checks_run_by: 'Playout', checks } : {}),
    ...(uncovered.length ? { uncovered } : {}),
  }]);
  emit(call, 'stage-end', label, `${summary(entry)}${verified ? '. Playout ran the project checks.' : ''}`);
  return { ids, ok, valid: last.ok, reply, entry, failure, verified, changed: build.changed, uncovered };
}

function announceChecks(build, others = []) {
  emit(build.call, 'note', build.label, needsChecks(build)
    ? 'Playout is running the project checks after the agent reported a permission or sandbox restriction.'
    : `Playout is running the checks of ${others.join(' and ')}, which this build changed.`);
}

const failureText = (failures) => failures.map(({ reason, output }) => [reason, output.trim().split('\n').slice(-3).join('\n')].filter(Boolean).join('\n')).join('\n');

/** Review already has a fix round and its own verification pass. */
export async function buildCall(ctx, ids, { verify, ...options }) {
  const build = await askBuild(ctx, ids, options);
  if (!verify || !needsChecks(build)) return saveBuild(ctx, build);
  announceChecks(build);
  const checks = await verify();
  return saveBuild(ctx, build, { checks: [checks], failure: failureText(failedChecks(checks)) });
}

const ownChecksPassed = (build) => build.ask.value?.checks?.length > 0 && build.ask.value.checks.every((c) => c.ok);

async function verifyBuild(ctx, build, route) {
  // The agent ran the first folder's checks; Playout runs another changed folder's itself.
  const others = closedLines(build.ask.value) ? otherChecked(ctx.project, build.changed) : [];
  if (!needsChecks(build) && !others.length) return saveBuild(ctx, build);
  announceChecks(build, others);
  // The first folder's checks again only when the agent did not report them all passed.
  const run = (b, changed) => runProjectChecks(build.call, { stage: 'build', shots: shotsFor(ctx, build.ids), changed, first: needsChecks(b) || !ownChecksPassed(b) });
  const first = await run(build, build.changed);
  const failures = failedChecks(first);
  if (!failures.length) return saveBuild(ctx, build, { checks: [first] });
  if (!first.some((c) => c.ok === false)) return saveBuild(ctx, build, { checks: [first], failure: failureText(failures) });

  const fix = await askBuild(ctx, build.ids, { route: { ...route, ...ctx.routing.fix }, stage: 'fix', checkFailures: failures });
  stopIfAsked(ctx, 'build');
  emit(build.call, 'note', build.label, 'Playout is running the project checks again after one fix round.');
  const after = await run(fix, [...build.changed, ...fix.changed]);
  return saveBuild(ctx, build, { fix, checks: [first, after], failure: failureText(failedChecks(after)) });
}

// A call that built its orders and passed the project's checks, but says an order is not done: it has a
// question, or a line it could not meet. The work is on disk and sound, and a person has to answer.
const builtButOpen = (call) => !call.ok && call.valid && call.reply.checks.length > 0 && call.reply.checks.every((c) => c.ok);

/**
 * The project's build and test commands, run by the program itself. An agent that reports a check as failed or
 * not run may only have run it in a form its permission rules refuse. What counts is whether the checks pass.
 * @returns {Promise<null|string>} null when they pass, or what did not
 */
async function checksFail(ctx, changed = []) {
  const { timeout_ms: timeoutMs = CHECK_TIMEOUT_MS } = ctx.project.settings.checks ?? {};
  const runs = checkedFolders(ctx.project, changed).flatMap((f) => [f.commands.build, f.commands.test].filter(Boolean).map((command) => ({ command, cwd: f.dir })));
  if (!runs.length) return 'the project names no build or test command';
  for (const { command, cwd } of runs) {
    stopIfAsked(ctx, 'build');
    const result = await runCommand(command, { projectDir: ctx.projectDir, cwd, timeoutMs, signal: ctx.signal });
    stopIfAsked(ctx, 'build');
    if (!result.ok) return checkFailure(result);
  }
  return null;
}

/**
 * Builds the open work orders: every one, or only those `orders` names, in the order of the schedule.
 * `standIn` also builds the orders marked for a person (an unattended attempt); without it they, and
 * whatever waits on them, are left and listed in `skipped`. A build of every open order also leaves the
 * held ones and whatever waits on them: those are in `skipped` and in `held`. A named order is built
 * though it is held.
 * A call that does not report its orders done stops the build, with one exception: with `standIn`, a call
 * whose work is sound is gone past. Sound means the checks it lists all passed, or else the project's build
 * and test commands pass when the program runs them itself. Nobody is there to answer, and one open question
 * or one refused command must not cost every order after it. Its orders keep their state, are not in
 * `built`, and are listed in `open`.
 * Before the first call one event says the plan of the run: `build: { steps: [[order ids]], left: [order ids] }`.
 * @param {object} ctx
 * @param {{ orders?: string[], standIn?: boolean }} [options]
 * @returns {Promise<{ ok: boolean, mode: string, built: string[], skipped: string[], held: string[],
 *   open: { orders: string[], why: string }[], stopped: null|{ orders: string[], why: string }, entries: object[] }>}
 */
export async function runBuild(ctx, { orders: wanted, standIn = false, crew: sent } = {}) {
  const correctionHold = behaviorCorrectionHold(ctx.record);
  if (correctionHold) throw new Error(correctionHold);
  const core = await useCore(ctx);
  ctx.project = { ...ctx.project }; // a fresh object per run: kitPlatforms is read once for it
  const orders = ctx.record.stage.plan?.orders;
  if (!orders) throw new Error('there are no work orders yet: run the pipeline up to "plan" first');
  const noFolder = folderProblem(ctx.project);
  if (noFolder) throw new Error(noFolder);
  const crew = crewFor(ctx, sent);
  const route = crew.lead;
  const mode = route.mode ?? 'per-order';
  if (!BUILD_MODES.includes(mode)) throw new Error(`routing.build.mode "${mode}" is unknown: use ${BUILD_MODES.join(', ')}`);

  const problem = wanted && orderProblem(ctx.record, wanted);
  if (problem) throw new Error(problem.why);

  const open = orders.filter((o) => ctx.record.orders[o.id]?.state !== 'done' && (!wanted || wanted.includes(o.id)));
  const skipped = leftForPeople(open, ctx.record, { standIn, held: !wanted });
  const people = leftForPeople(open, ctx.record, { standIn });
  const held = [...skipped].filter((id) => !people.has(id));
  const toBuild = new Set(open.filter((o) => !skipped.has(o.id)).map((o) => o.id));
  const inflight = crew.atOnce;
  const waves = core
    .schedule(orders, { inflight })
    .waves.map((wave) => wave.filter((id) => toBuild.has(id)))
    .filter((wave) => wave.length);

  const result = { ok: true, mode, built: [], skipped: [...skipped], held, open: [], stopped: null, entries: [] };
  if (people.size) emit(ctx, 'note', 'build', `left for a person (or waiting on one): ${[...people].join(', ')}. --all builds a person's orders too.`);
  if (held.length) emit(ctx, 'note', 'build', `held (or waiting on a held order): ${held.join(', ')}. A build that names an order builds it.`);
  if (!waves.length) return result;

  const group = Math.max(1, Math.floor(Number(route.group) || 1));

  // docs/BUILD-RULES.md, in every folder: its repository is taken for this build, a person's uncommitted changes
  // are saved first. A folder that is not under git still gets built in.
  const found = foldersFound(ctx.project);
  const one = found.length === 1;
  const all = await guardFolders({ folders: found, projectDir: ctx.projectDir, name: ctx.record.title });
  const guard = all.parts.length ? all : null;
  const said = (save, text) => ctx.onEvent?.({ type: 'status', stage: 'build', text, save });
  const startWords = (p) => `Playout builds on ${p.branch ?? 'a detached HEAD'} from ${p.head}${p.theirs.length ? `. Your ${p.theirs.length} changed file(s) are saved and left alone` : ''}`;
  if (one && guard) {
    const [p] = all.parts;
    said({ phase: 'start', git: true, branch: p.branch, head: p.head, theirs: p.theirs.length, before: Boolean(p.before) }, startWords(p));
  } else if (one) said({ phase: 'start', git: false }, 'The repository folder is not under git: nothing is committed, and a stop cannot put files back');
  else {
    const lines = [
      ...all.parts.map((p) => `In ${p.label}: ${startWords(p)}`),
      ...all.plain.map((label) => `${label} is not under git: nothing is committed there, and a stop cannot put its files back`),
    ];
    said({ phase: 'start', git: Boolean(guard), ...(guard ? { branch: sameBranch(all.parts), theirs: all.parts.reduce((n, p) => n + p.theirs.length, 0), before: all.parts.some((p) => p.before) } : {}),
      folders: [...all.parts.map((p) => ({ label: p.label, git: true, branch: p.branch, head: p.head, theirs: p.theirs.length })), ...all.plain.map((label) => ({ label, git: false }))] },
    lines.join('. '));
  }
  const gitResult = () => {
    if (!guard) return null;
    if (one) {
      const [p] = all.parts;
      return { branch: p.branch, commits: all.commits().map(({ label, ...c }) => c), before: p.before ? { ref: p.before.ref, files: p.before.files } : null };
    }
    return {
      branch: sameBranch(all.parts),
      commits: all.commits(),
      before: null,
      folders: all.parts.map((p) => ({ label: p.label, branch: p.branch, before: p.before ? { ref: p.before.ref, files: p.before.files } : null })),
      plain: all.plain,
    };
  };
  let current = [];

  try {
    // With builders the lead first says who builds each order. One call is always one agent, so orders of
    // different agents go in different calls, side by side when they do not wait on each other (core/build-steps.js).
    const assigned = await assignBuilders(ctx, crew, waves.flat(), orders);
    stopIfAsked(ctx, 'build');
    const batches = buildSteps({ orders, waves, mode, group, atOnce: inflight, agentOf: (id) => assigned.get(id) ?? 0 });
    const steps = batches.map((batch) => batch.flat());
    const builderOf = (ids) => assigned.get(ids[0]) ?? 0;
    const routeOf = (ids) => (builderOf(ids) ? crew.builders[builderOf(ids) - 1].route : route);
    const useOf = (ids) => (builderOf(ids) ? crew.builders[builderOf(ids) - 1].use : null);
    const agents = crew.builders.length
      ? Object.fromEntries(steps.flat().map((id) => [id, agentOf(routeOf([id]), useOf([id]))])) : null;
    ctx.onEvent?.({ type: 'status', stage: 'build', text: `${steps.flat().length} work order(s) in ${steps.length} step(s)`,
      build: { steps, calls: batches.map((batch) => batch.length), left: result.skipped, at_once: inflight, ...(agents ? { agents } : {}) } });

    for (const batch of batches) {
      current = batch.flat();
      // Every agent of the step has ended before anything else happens, also when one of them was stopped.
      const settled = await Promise.allSettled(batch.map((ids) => askBuild(ctx, ids, { route: routeOf(ids), use: useOf(ids) })));
      const thrown = settled.find((s) => s.status === 'rejected');
      if (thrown) throw thrown.reason;
      const pending = settled.map((s) => s.value);
      const calls = [];
      for (const build of pending) {
        // Checks share the repository, build output, and possibly a simulator.
        stopIfAsked(ctx, 'build');
        const callRoute = routeOf(build.ids);
        const call = await verifyBuild(ctx, build, callRoute);
        calls.push(call);
        if (call.uncovered.length) result.uncovered = [...new Set([...(result.uncovered ?? []), ...call.uncovered])];
        result.entries.push(call.entry);
        if (call.reply) {
          const state = call.ok ? 'done' : asked(call.reply).length ? 'question' : 'held';
          const question = call.reply.questions.join(' ');
          // An engineering question goes to the owner of the order's engineering record, not to product.
          const stops = call.ok ? [] : (call.reply.engineering ?? []).filter((e) => e.question?.trim());
          const engineering = stops.length
            ? { question: stops.map((e) => e.question).join(' '), refId: stops.find((e) => e.ref)?.ref }
            : null;
          const who = actor(call.ok && call.verified ? 'playout' : 'agent', 'agent');
          const buildSummary = featureBuildSummary(ctx.record, ctx.project.settings, core.effects);
          const primaryBuild = buildSummary.byBuild[0]?.id ?? null;
          const count = Math.max(1, call.ids.length);
          const rawTokens = measuredTokens(call.entry?.usage);
          const tokensPerOrder = rawTokens === null ? 'unknown' : Math.round(rawTokens / count);
          const msPerOrder = Number.isFinite(call.entry?.ms) ? Math.round(call.entry.ms / count) : null;
          const costPerOrder = typeof call.entry?.cost_usd === 'number'
            ? Math.round((call.entry.cost_usd / count) * 1_000_000) / 1_000_000
            : null;
          for (const id of call.ids) {
            const order = orders.find((o) => o.id === id);
            const measurement = state === 'done' ? {
              at: call.entry?.at ?? who.at,
              method: SIZING_METHOD,
              kind: classifyOrderKind(order),
              build: primaryBuild,
              model: call.entry?.model ?? callRoute.model ?? null,
              provider: call.entry?.provider ?? callRoute.provider ?? null,
              ms: msPerOrder,
              tokens: tokensPerOrder,
              ...(costPerOrder !== null ? { cost_usd: costPerOrder } : {}),
              ...(count > 1 ? { grouped: count } : {}),
            } : null;
            if (!engineering) {
              update(ctx, (record) => core.setOrderState(record, id, state, who, question, measurement));
              continue;
            }
            update(ctx, (record) => raiseEngineeringStop(record, id, engineering, who));
            // Product questions of the same reply still open the product discussion; the order stays with engineering.
            for (const text of call.reply.questions.filter((q) => q.trim())) {
              update(ctx, (record) => core.comment(record, { on: { kind: 'order', ref: id }, kind: 'question', text }, who));
            }
          }
        } else if (call.verified) {
          for (const id of call.ids) update(ctx, (record) => core.setOrderState(record, id, 'held', actor('agent', 'agent')));
        }
        if (call.ok) result.built.push(...call.ids);
      }
      // Unattended, a call that does not report its orders done is gone past when the work is sound: by its own
      // report, or else by the program running the build and the tests.
      const goneBy = new Set();
      for (const call of standIn ? calls.filter((c) => !c.ok && c.valid && !c.verified) : []) {
        const ids = call.ids.join(', ');
        let sound = builtButOpen(call) ? 'its checks passed' : null;
        if (!sound) {
          emit(ctx, 'note', 'build', `${ids} reports a check as failed or not run: the program runs the build and the tests itself`);
          call.failure = await checksFail(ctx, call.changed);
          if (!call.failure) sound = 'the build and the tests pass when the program runs them';
        }
        if (!sound) continue;
        goneBy.add(call);
        const why = asked(call.reply).join(' ') || call.reply.summary;
        result.open.push({ orders: call.ids, why });
        emit(ctx, 'note', 'build', `${ids} is not reported done, ${sound}, nobody is here to answer: going on. ${why}`);
      }
      const failed = calls.filter((c) => !c.ok && !goneBy.has(c));
      if (failed.length) {
        const why = failed.map((c) => `${c.ids.join(', ')}: ${c.failure ? c.failure + (c.verified ? '\n' : '. ') : ''}${c.reply?.summary ?? c.entry.errors.at(-1)}`).join('; ');
        emit(ctx, 'note', 'build', `stopped: ${why}`);
        // The step's changes stay in the working tree, uncommitted, for a person to look at (docs/BUILD-RULES.md).
        return { ...result, ok: false, stopped: { orders: failed.flatMap((c) => c.ids), why }, git: gitResult() };
      }
      if (guard) {
        const done = calls.filter((c) => c.ok || goneBy.has(c)).flatMap((c) => c.ids);
        const named = done.map((id) => orders.find((o) => o.id === id));
        const title = named.length === 1 ? named[0].title : `${named.length} work orders: ${named.map((o) => o.title).join('; ')}`;
        const commits = await guard.commit({ title: title.length > 72 ? `${title.slice(0, 69)}...` : title, lines: named.map((o) => `- ${o.id}: ${o.title}`) });
        // Kept on the record so Outcomes can find the pull request that merged this slice (PL-028).
        const branchOf = (label) => all.parts.find((p) => p.label === label)?.branch ?? null;
        const shas = commits.filter((made) => made.sha).map((made) => ({ sha: made.sha, branch: branchOf(made.label), at: now() }));
        if (shas.length) update(ctx, (record) => ({ ...record, buildCommits: [...(record.buildCommits ?? []), ...shas] }));
        for (const made of commits) {
          const where = one ? '' : ` in ${made.label}`;
          const label = one ? {} : { label: made.label };
          if (made.sha) said({ phase: 'commit', sha: made.sha, orders: done, files: made.files.length, kept: made.kept.length, ...label },
            `Playout committed ${made.files.length} file(s)${where} for ${done.join(', ')} as ${made.sha}`);
          else if (made.moved) said({ phase: 'moved', orders: done, ...label }, `The branch${where} moved during the build, so Playout did not commit${one ? '' : ' there'}. The work is in the working tree`);
          if (made.kept.length) emit(ctx, 'note', 'build', `${made.kept.length} file(s)${where} you had changed before the build were changed again: left uncommitted beside your changes`);
        }
      }
    }
    return { ...result, git: gitResult() };
  } catch (error) {
    if (!ctx.signal?.aborted) throw error;
    // Stopped by a person. Every agent has ended; now the work is saved and the files put back (docs/BUILD-RULES.md).
    const stopped = { orders: current.filter((id) => !result.built.includes(id)), why: 'stopped' };
    if (!guard) {
      said({ phase: 'clean', git: false }, one ? 'Stopped. The folder is not under git, so what the agents changed stays as it is'
        : 'Stopped. None of the folders is under git, so what the agents changed stays as it is');
      return { ...result, ok: false, stopped, git: null, cleanup: { git: false } };
    }
    said({ phase: 'cleaning' }, 'Stopped. Playout is saving the unfinished work and putting files back');
    const each = await guard.stop((phase, about = {}) => {
      const { label, ...rest } = about;
      const where = one ? '' : ` in ${label}`;
      said({ phase, ...(one ? rest : about) },
        phase === 'saved' ? `Saved ${about.files} changed file(s)${where} on the branch ${about.branch}` : phase === 'reverting' ? `Putting the changed files${where} back as they were at the last commit` : `Saving the unfinished work${where}`);
    });
    if (one) {
      const { label, failed, ...cleanup } = each[0];
      if (failed) {
        said({ phase: 'clean', failed }, `The clean-up did not finish: ${failed}. Nothing was deleted that is not saved`);
        return { ...result, ok: false, stopped, git: gitResult(), cleanup: { git: true, failed } };
      }
      said({ phase: 'clean', branch: cleanup.branch, files: cleanup.files, restored: cleanup.restored.length, removed: cleanup.removed.length, left: cleanup.left.length, moved: Boolean(cleanup.moved) },
        cleanup.branch ? `Clean: the unfinished work is on ${cleanup.branch}, and the files are back as they were at the last commit` : 'Clean: the agents had changed nothing since the last commit');
      return { ...result, ok: false, stopped, git: gitResult(), cleanup: { git: true, ...cleanup } };
    }
    const cleanup = cleanupOf(each, all.plain);
    said({ phase: 'clean', branch: cleanup.branch, files: cleanup.files, restored: cleanup.restored.length, removed: cleanup.removed.length, left: cleanup.left.length, moved: cleanup.moved, ...(cleanup.failed ? { failed: cleanup.failed } : {}) },
      each.map((c) => `${c.label}: ${c.failed ? `the clean-up did not finish (${c.failed}). Nothing was deleted that is not saved` : c.branch ? `the unfinished work is on ${c.branch}, and the files are back as they were at the last commit` : 'the agents had changed nothing since the last commit'}`).join('. '));
    return { ...result, ok: false, stopped, git: gitResult(), cleanup };
  } finally {
    guard?.release();
  }
}

/** The branch every repository of a build is on, or null when they differ. */
function sameBranch(parts) {
  const names = new Set(parts.map((p) => p.branch));
  return names.size === 1 ? [...names][0] : null;
}

/**
 * How a stop left several folders, in the shape one folder's clean-up has, with `folders` for each.
 * A file is written as "<label>/<path>".
 */
function cleanupOf(each, plain) {
  const files = (key) => each.flatMap((c) => (c[key] ?? []).map((p) => `${c.label}/${p}`));
  const failed = each.filter((c) => c.failed).map((c) => `${c.label}: ${c.failed}`).join(' ');
  return {
    git: true,
    branch: each.find((c) => c.branch)?.branch ?? null,
    files: each.reduce((n, c) => n + (c.files ?? 0), 0),
    restored: files('restored'),
    removed: files('removed'),
    left: files('left'),
    moved: each.some((c) => c.moved),
    ...(failed ? { failed } : {}),
    folders: each,
    plain,
  };
}
