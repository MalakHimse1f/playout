// Prices the answers people wrote in their own words, as the decisions stage prices an option, so Scope can weigh them.
import fs from 'node:fs';
import path from 'node:path';

import { buildPrompt } from './prompt.js';
import { stageShape } from '../core/validate.js';
import { canReadCode } from '../core/discovery.js';
import { workspace } from './folders.js';
import { actor, askForShape, emit, recordRun, routeFor, summary, update, useCore } from './stage.js';

const MAX_ROUNDS = 12;

/** The decisions route prices options, so it prices own answers too; `routing.estimate` overrides it field by field. */
function route(ctx) {
  const { split, speckit, ...decisions } = routeFor(ctx, 'decisions');
  return { ...decisions, ...ctx.routing?.estimate };
}

/**
 * Estimates every answer in own words on the path that has no estimate for its current words. Words changed while
 * the agent worked are estimated again; an answer the agent could not price stays unestimated and is reported.
 * @returns {Promise<{ ok: boolean, ran: object[], error?: string }>}
 */
export async function estimateOwnAnswers(ctx) {
  const core = await useCore(ctx);
  const ran = [];
  const failed = new Set();
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const decisionId = core.unestimated(ctx.record).find((id) => !failed.has(`${id}\n${core.ownEntry(ctx.record, id).text}`));
    if (!decisionId) break;
    const words = core.ownEntry(ctx.record, decisionId).text;
    const started = Date.now();
    const label = `estimate/${decisionId}`;
    emit(ctx, 'stage-start', 'estimate', `${decisionId}: their own answer`);
    const built = await buildPrompt('estimate', { project: ctx.project, record: ctx.record, core, extra: { decisionId } });
    const check = (value) => core.checkStage('estimate', value, { record: ctx.record, project: ctx.project.settings });
    const ask = await askForShape(ctx, { label, route: route(ctx), ...built, shape: stageShape('estimate'), check });
    const problems = [];
    if (ask.ok) {
      try {
        update(ctx, (record) => core.estimateOwn(record, decisionId, { ...ask.value, for: words }, actor('agent', 'agent')));
      } catch (error) {
        // The words changed meanwhile: the next round prices the new ones.
        if (core.ownEntry(ctx.record, decisionId)?.text === words) problems.push(error.message);
      }
    }
    const entry = recordRun(ctx, { stage: 'estimate', started, asks: [ask], ok: ask.ok && !problems.length, errors: [...ask.errors, ...problems] });
    emit(ctx, 'stage-end', 'estimate', summary(entry));
    ran.push(entry);
    if (!entry.ok) failed.add(`${decisionId}\n${words}`);
  }
  const bad = ran.filter((e) => !e.ok);
  return bad.length ? { ok: false, ran, error: bad.flatMap((e) => e.errors).slice(-5).join('; ') } : { ok: true, ran };
}

/** True when `file` names a file inside one of the code folders `roots`, never a path out of them. */
export function inFolders(file, roots) {
  return roots.some((root) => {
    const full = path.resolve(root, String(file));
    const rel = path.relative(root, full);
    if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return false;
    try {
      return fs.statSync(full).isFile();
    } catch {
      return false;
    }
  });
}

/**
 * A deeper estimate of the slice for `agents` agents: an agent reads the code folders and estimates time and tokens from
 * what it finds. It plans as the plan stage does, so it takes the plan route; `routing.deeper` overrides it.
 * @returns {Promise<{ ok: boolean, ran: object[], error?: string }>}
 */
export async function estimateDeeper(ctx, agents) {
  const core = await useCore(ctx);
  const { split, speckit, ...plan } = routeFor(ctx, 'plan');
  const route = { ...plan, ...ctx.routing?.deeper };
  const space = workspace(ctx.project, { sources: true });
  const started = Date.now();
  emit(ctx, 'stage-start', 'deeper', `${agents} agent${agents === 1 ? '' : 's'}`);
  const why = !space ? 'This project has no code folder to read.'
    : !canReadCode(route.provider) ? `"${route.provider}" cannot read code here. Choose another agent for planning.` : null;
  const ask = why ? { ...route, ok: false, errors: [why], tries: 0 } : await askForShape(ctx, {
    label: 'deeper', route, ...(await buildPrompt('deeper', { project: ctx.project, record: ctx.record, core, extra: { agents } })),
    shape: stageShape('deeper'),
    // The files it rests on are files of the code folders: a repair fixes or drops any other.
    check: (value) => [
      ...core.checkStage('deeper', value),
      ...(value.evidence ?? []).flatMap((e, i) => (inFolders(e?.file, [space.cwd, ...space.others]) ? []
        : [{ path: `evidence[${i}].file`, msg: `"${e?.file}" is not a file in the code folders; name a file you read, relative to its folder, or drop this line` }])),
    ],
    tools: 'read', cwd: space.cwd, addDirs: space.others, repairTools: 'none',
  });
  const problems = [];
  if (ask.ok) {
    try {
      update(ctx, (record) => core.addDeeperEstimate(record, { agents, ...ask.value }, actor('agent', 'agent')));
    } catch (error) {
      problems.push(error.message);
    }
  }
  const entry = recordRun(ctx, { stage: 'deeper', started, asks: [ask], ok: ask.ok && !problems.length, errors: [...ask.errors, ...problems] });
  emit(ctx, 'stage-end', 'deeper', summary(entry));
  return entry.ok ? { ok: true, ran: [entry] } : { ok: false, ran: [entry], error: entry.errors.slice(-3).join('; ') };
}
