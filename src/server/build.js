// Hands the work orders to coding agents, wave by wave, in the project's repository.
import path from 'node:path';

import { STAGES } from '../core/shapes.js';
import { buildPrompt } from './prompt.js';
import { actor, askForShape, emit, now, recordRun, routeFor, summary, update, useCore } from './stage.js';
import { featureDir, readJson, writeJson } from './store.js';

export const BUILD_MODES = ['per-order', 'waves', 'single'];

// What the runner accepts as a command prefix: plain words, no quotes, pipes or variables.
const PLAIN_COMMAND = /^[\w./-]+(?: [\w./-]+)*$/;

const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/**
 * The calls to make: a list of batches run one after the other; a batch is a list of calls run side by side.
 * Orders of one wave share no file (plan.js sees to that), so only `inflight` limits them.
 */
function batchesFor(mode, waves, inflight) {
  if (mode === 'single') return [[waves.flat()]];
  if (mode === 'waves') return waves.map((wave) => [wave]);
  return waves.flatMap((wave) => chunks(wave, inflight).map((group) => group.map((id) => [id])));
}

/** Orders an agent must leave alone (a person's, or one with an open question), and all that wait on them. */
function leftForPeople(orders, record, standIn) {
  const asked = (o) => record.orders[o.id]?.state === 'question';
  const left = new Set(orders.filter((o) => asked(o) || (o.owner === 'person' && !standIn)).map((o) => o.id));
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

/** One agent call that changes the repository for the given orders. */
export async function buildCall(ctx, ids, { route, stage = 'build', findings } = {}) {
  const started = Date.now();
  const core = await useCore(ctx);
  const label = `${stage} ${ids.join(', ')}`;
  const { build, test, screens } = ctx.project.settings.checks ?? {};
  const projectChecks = [build, test, screens].filter(Boolean);
  emit(ctx, 'stage-start', label, `${route.provider} ${route.model ?? ''} ${route.effort ?? ''}`.trim());
  const ask = await askForShape(ctx, {
    label,
    route,
    ...(await buildPrompt('build', { project: ctx.project, record: ctx.record, core, extra: { orders: ids, findings } })),
    shape: STAGES.build,
    check: (value) => core.checkStage('build', value, { commands: projectChecks }),
    tools: 'write',
    cwd: ctx.project.repoDir,
    commands: commandsFor(ctx, label),
    // The work is already on disk: a repair only has to restate the reply.
    repairTools: 'none',
    repairContext: false,
  });
  const reply = ask.value;
  const ok = ask.ok && reply.done;
  const errors = reply && !reply.done ? [...ask.errors, `not done: ${reply.summary}`] : ask.errors;
  const entry = recordRun(ctx, { stage, started, asks: [ask], ok, errors, note: `orders: ${ids.join(', ')}` });

  const reports = path.join(featureDir(ctx.projectDir, ctx.featureId), 'out', 'builds.json');
  writeJson(reports, [...readJson(reports, []), { at: now(), stage, orders: ids, reply: reply ?? null }]);
  emit(ctx, 'stage-end', label, summary(entry));
  return { ids, ok, reply, entry };
}

/**
 * Builds the open work orders: every one, or only those `orders` names, in the order of the schedule.
 * `standIn` also builds the orders marked for a person (an unattended attempt); without it they, and
 * whatever waits on them, are left and listed in `skipped`.
 * @param {object} ctx
 * @param {{ orders?: string[], standIn?: boolean }} [options]
 * @returns {Promise<{ ok: boolean, mode: string, built: string[], skipped: string[], stopped: null|{ orders: string[], why: string }, entries: object[] }>}
 */
export async function runBuild(ctx, { orders: wanted, standIn = false } = {}) {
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
  const skipped = leftForPeople(open, ctx.record, standIn);
  const toBuild = new Set(open.filter((o) => !skipped.has(o.id)).map((o) => o.id));
  const inflight = Math.max(1, ctx.project.settings.playbook?.inflight ?? 2);
  const waves = core
    .schedule(orders, { inflight })
    .waves.map((wave) => wave.filter((id) => toBuild.has(id)))
    .filter((wave) => wave.length);

  const result = { ok: true, mode, built: [], skipped: [...skipped], stopped: null, entries: [] };
  if (skipped.size) emit(ctx, 'note', 'build', `left for a person (or waiting on one): ${result.skipped.join(', ')}. --all builds a person's orders too.`);
  if (!waves.length) return result;

  for (const batch of batchesFor(mode, waves, inflight)) {
    const calls = await Promise.all(batch.map((ids) => buildCall(ctx, ids, { route })));
    for (const call of calls) {
      result.entries.push(call.entry);
      if (call.reply) {
        const state = call.ok ? 'done' : call.reply.questions.length ? 'question' : 'held';
        const question = call.reply.questions.join(' ');
        for (const id of call.ids) update(ctx, (record) => core.setOrderState(record, id, state, actor('agent', 'agent'), question));
      }
      if (call.ok) result.built.push(...call.ids);
    }
    const failed = calls.filter((c) => !c.ok);
    if (failed.length) {
      const why = failed.map((c) => `${c.ids.join(', ')}: ${c.reply ? c.reply.summary : c.entry.errors.at(-1)}`).join('; ');
      emit(ctx, 'note', 'build', `stopped: ${why}`);
      return { ...result, ok: false, stopped: { orders: failed.flatMap((c) => c.ids), why } };
    }
  }
  return result;
}
