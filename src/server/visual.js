// Visual directions for a new or early app: an agent draws on one to three named design approaches and proposes a few
// directions, each with tokens for every target. A person accepts or rejects them in the Visual step.
import { buildPrompt } from './prompt.js';
import { stageShape } from '../core/validate.js';
import { actor, askForShape, emit, recordRun, routeFor, summary, update, useCore } from './stage.js';

/** `routing.visual` overrides the default route field by field. Never a code tool: it reads nothing. */
export async function proposeVisual(ctx) {
  const core = await useCore(ctx);
  const started = Date.now();
  emit(ctx, 'stage-start', 'visual', 'visual directions');
  const ask = await askForShape(ctx, {
    label: 'visual', route: routeFor(ctx, 'visual'),
    ...(await buildPrompt('visual', { project: ctx.project, record: ctx.record, core })),
    shape: stageShape('visual'),
    check: (value) => core.checkStage('visual', value, { record: ctx.record, project: ctx.project.settings }),
  });
  const problems = [];
  if (ask.ok) {
    try {
      update(ctx, (record) => core.setVisual(record, ask.value, actor('agent', 'agent')));
    } catch (error) {
      problems.push(error.message);
    }
  }
  const entry = recordRun(ctx, { stage: 'visual', started, asks: [ask], ok: ask.ok && !problems.length, errors: [...ask.errors, ...problems] });
  emit(ctx, 'stage-end', 'visual', summary(entry));
  return entry.ok ? { ok: true, ran: [entry] } : { ok: false, ran: [entry], error: entry.errors.slice(-3).join('; ') };
}
