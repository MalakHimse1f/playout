// Hands the work orders to coding agents, wave by wave, in the project's repository.
import path from 'node:path';

import { behaviorCorrectionHold } from '../core/record.js';
import { STAGES } from '../core/shapes.js';
import { SIZING_METHOD, classifyOrderKind, measuredTokens } from '../core/sizing.js';
import { featureBuildSummary } from '../core/targets.js';
import { checkFailure, runProjectChecks, stopIfAsked } from './checks.js';
import { CHECK_TIMEOUT_MS, runCommand } from './command.js';
import { buildPrompt } from './prompt.js';
import { folders, fromRepo, writeScreensManifest } from './shots.js';
import { actor, askForShape, emit, now, recordRun, routeFor, summary, update, useCore } from './stage.js';
import { featureDir, readJson, writeJson } from './store.js';

export const BUILD_MODES = ['per-order', 'waves', 'single'];

// What the runner accepts as a command prefix: plain words, no quotes, pipes or variables.
const PLAIN_COMMAND = /^[\w./-]+(?: [\w./-]+)*$/;

const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/**
 * The calls to make: a list of batches run one after the other; a batch is a list of calls run side by side.
 * Orders of one wave share no file (plan.js sees to that), so only `inflight` limits them.
 * With `routing.build.group` above 1, per-order mode takes that many orders of the schedule in a row per call.
 */
function batchesFor(mode, waves, inflight, group = 1) {
  if (mode === 'single') return [[waves.flat()]];
  if (mode === 'waves') return waves.map((wave) => [wave]);
  // `group` orders in a row share one call, one after the other: fewer cold starts and fewer rounds of checks.
  if (group > 1) return chunks(waves.flat(), group).map((ids) => [ids]);
  return waves.flatMap((wave) => chunks(wave, inflight).map((group) => group.map((id) => [id])));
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

/** What a build agent may run besides its usual tools: the project's check commands and `checks.allow`. */
function commandsFor(ctx, label) {
  const { build, test, screens, allow = [] } = ctx.project.settings.checks ?? {};
  const all = [build, test, screens, ...allow].filter(Boolean);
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
    // Pictures kept outside the repository are still the agent's to look at.
    addDirs: path.relative(ctx.project.repoDir, out).startsWith('..') ? [out] : undefined,
  };
}

/** One agent call that changes the repository for the given orders. */
async function askBuild(ctx, ids, { route, stage = 'build', findings, checkFailures }) {
  stopIfAsked(ctx, stage);
  const started = Date.now();
  const core = await useCore(ctx);
  const label = `${stage} ${ids.join(', ')}`;
  // Calls run side by side, so each says its orders on its own events.
  const call = { ...ctx, about: { orders: ids } };
  const { build, test, screens } = ctx.project.settings.checks ?? {};
  const shots = shotsFor(ctx, ids);
  const agentShots = screens && PLAIN_COMMAND.test(screens) ? shots : null;
  const projectChecks = [build, test, screens, agentShots?.command].filter(Boolean);
  emit(call, 'stage-start', label, `${route.provider} ${route.model ?? ''} ${route.effort ?? ''}`.trim());
  const ask = await askForShape(call, {
    label,
    route,
    ...(await buildPrompt('build', { project: ctx.project, record: ctx.record, core, extra: { orders: ids, findings, checkFailures, shots: agentShots } })),
    shape: STAGES.build,
    check: (value) => core.checkStage('build', value, { commands: projectChecks }),
    tools: 'write',
    cwd: ctx.project.repoDir,
    addDirs: agentShots?.addDirs,
    commands: commandsFor(call, label),
    // The work is already on disk: a repair only has to restate the reply.
    repairTools: 'none',
    repairContext: false,
  });
  return { started, ids, stage, call, label, ask, projectChecks };
}

const closedLines = (reply) => reply && !reply.questions.length && reply.lines_met !== false;
const needsChecks = ({ ask, projectChecks }) => closedLines(ask.value) && ask.value.lines_met === true &&
  ask.value.checks.some((check) => check.blocked && projectChecks.includes(check.cmd.trim()));

function failedChecks(checks) {
  const failed = checks.filter((c) => c.ok === false);
  if (!failed.length && !checks.some((c) => c.ok)) return [{ reason: 'the project names no applicable checks', output: '' }];
  return failed.map((c) => ({ reason: checkFailure(c), output: c.output }));
}

function saveBuild(ctx, build, { fix, checks = [], failure } = {}) {
  const { started, ids, stage, call, label, ask } = build;
  const last = fix?.ask ?? ask;
  const reply = last.value;
  const verified = checks.length > 0;
  const ok = Boolean(closedLines(reply) && (verified ? !failure && (reply.done || reply.lines_met === true) : reply.done));
  const asks = fix ? [ask, last] : [ask];
  const errors = asks.flatMap((a) => a.errors);
  if (!ok && reply) errors.push(`not done: ${reply.questions.join(' ') || reply.summary}`);
  if (failure) errors.push(failure);
  const note = verified ? '; Playout ran the project checks' : '';
  const entry = recordRun(ctx, { stage, started, asks, ok, errors, note: `orders: ${ids.join(', ')}${note}` });

  const reports = path.join(featureDir(ctx.projectDir, ctx.featureId), 'out', 'builds.json');
  writeJson(reports, [...readJson(reports, []), {
    at: now(), stage, orders: ids, reply: ask.value ?? null,
    ...(fix ? { fix: reply ?? null } : {}),
    ...(verified ? { checks_run_by: 'Playout', checks } : {}),
  }]);
  emit(call, 'stage-end', label, `${summary(entry)}${verified ? '. Playout ran the project checks.' : ''}`);
  return { ids, ok, valid: last.ok, reply, entry, failure, verified };
}

function announceChecks(build) {
  emit(build.call, 'note', build.label, 'Playout is running the project checks after the agent reported a permission or sandbox restriction.');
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

async function verifyBuild(ctx, build, route) {
  if (!needsChecks(build)) return saveBuild(ctx, build);
  announceChecks(build);
  const run = () => runProjectChecks(build.call, { stage: 'build', shots: shotsFor(ctx, build.ids) });
  const first = await run();
  const failures = failedChecks(first);
  if (!failures.length) return saveBuild(ctx, build, { checks: [first] });
  if (!first.some((c) => c.ok === false)) return saveBuild(ctx, build, { checks: [first], failure: failureText(failures) });

  const fix = await askBuild(ctx, build.ids, { route: { ...route, ...ctx.routing.fix }, stage: 'fix', checkFailures: failures });
  stopIfAsked(ctx, 'build');
  emit(build.call, 'note', build.label, 'Playout is running the project checks again after one fix round.');
  const after = await run();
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
async function checksFail(ctx) {
  const { build, test, timeout_ms: timeoutMs = CHECK_TIMEOUT_MS } = ctx.project.settings.checks ?? {};
  const commands = [build, test].filter(Boolean);
  if (!commands.length) return 'the project names no build or test command';
  for (const command of commands) {
    stopIfAsked(ctx, 'build');
    const result = await runCommand(command, { cwd: ctx.project.repoDir, timeoutMs, signal: ctx.signal });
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
export async function runBuild(ctx, { orders: wanted, standIn = false } = {}) {
  const correctionHold = behaviorCorrectionHold(ctx.record);
  if (correctionHold) throw new Error(correctionHold);
  const core = await useCore(ctx);
  const orders = ctx.record.stage.plan?.orders;
  if (!orders) throw new Error('there are no work orders yet: run the pipeline up to "plan" first');
  if (!ctx.project.repoDir) throw new Error('this project has no repository: set "repo" in .playout/playout.json');
  const route = routeFor(ctx, 'build');
  const mode = route.mode ?? 'per-order';
  if (!BUILD_MODES.includes(mode)) throw new Error(`routing.build.mode "${mode}" is unknown: use ${BUILD_MODES.join(', ')}`);

  const problem = wanted && orderProblem(ctx.record, wanted);
  if (problem) throw new Error(problem.why);

  const open = orders.filter((o) => ctx.record.orders[o.id]?.state !== 'done' && (!wanted || wanted.includes(o.id)));
  const skipped = leftForPeople(open, ctx.record, { standIn, held: !wanted });
  const people = leftForPeople(open, ctx.record, { standIn });
  const held = [...skipped].filter((id) => !people.has(id));
  const toBuild = new Set(open.filter((o) => !skipped.has(o.id)).map((o) => o.id));
  const inflight = Math.max(1, ctx.project.settings.playbook?.inflight ?? 2);
  const waves = core
    .schedule(orders, { inflight })
    .waves.map((wave) => wave.filter((id) => toBuild.has(id)))
    .filter((wave) => wave.length);

  const result = { ok: true, mode, built: [], skipped: [...skipped], held, open: [], stopped: null, entries: [] };
  if (people.size) emit(ctx, 'note', 'build', `left for a person (or waiting on one): ${[...people].join(', ')}. --all builds a person's orders too.`);
  if (held.length) emit(ctx, 'note', 'build', `held (or waiting on a held order): ${held.join(', ')}. A build that names an order builds it.`);
  if (!waves.length) return result;

  const group = Math.max(1, Math.floor(Number(route.group) || 1));
  const batches = batchesFor(mode, waves, inflight, group);
  const steps = batches.map((batch) => batch.flat());
  ctx.onEvent?.({ type: 'status', stage: 'build', text: `${steps.flat().length} work order(s) in ${steps.length} step(s)`, build: { steps, left: result.skipped } });

  for (const batch of batches) {
    const pending = await Promise.all(batch.map((ids) => askBuild(ctx, ids, { route })));
    const calls = [];
    for (const build of pending) {
      // Checks share the repository, build output, and possibly a simulator.
      stopIfAsked(ctx, 'build');
      const call = await verifyBuild(ctx, build, route);
      calls.push(call);
      result.entries.push(call.entry);
      if (call.reply) {
        const state = call.ok ? 'done' : call.reply.questions.length ? 'question' : 'held';
        const question = call.reply.questions.join(' ');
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
            model: call.entry?.model ?? route.model ?? null,
            provider: call.entry?.provider ?? route.provider ?? null,
            ms: msPerOrder,
            tokens: tokensPerOrder,
            ...(costPerOrder !== null ? { cost_usd: costPerOrder } : {}),
            ...(count > 1 ? { grouped: count } : {}),
          } : null;
          update(ctx, (record) => core.setOrderState(record, id, state, who, question, measurement));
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
        call.failure = await checksFail(ctx);
        if (!call.failure) sound = 'the build and the tests pass when the program runs them';
      }
      if (!sound) continue;
      goneBy.add(call);
      const why = call.reply.questions.join(' ') || call.reply.summary;
      result.open.push({ orders: call.ids, why });
      emit(ctx, 'note', 'build', `${ids} is not reported done, ${sound}, nobody is here to answer: going on. ${why}`);
    }
    const failed = calls.filter((c) => !c.ok && !goneBy.has(c));
    if (failed.length) {
      const why = failed.map((c) => `${c.ids.join(', ')}: ${c.failure ? c.failure + (c.verified ? '\n' : '. ') : ''}${c.reply?.summary ?? c.entry.errors.at(-1)}`).join('; ');
      emit(ctx, 'note', 'build', `stopped: ${why}`);
      return { ...result, ok: false, stopped: { orders: failed.flatMap((c) => c.ids), why } };
    }
  }
  return result;
}
