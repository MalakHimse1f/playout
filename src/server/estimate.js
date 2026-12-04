// Prices the answers people wrote in their own words, as the decisions stage prices an option, so Scope can weigh them.
import { buildPrompt } from './prompt.js';
import { stageShape } from '../core/validate.js';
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
