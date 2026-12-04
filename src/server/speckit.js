// Spec Kit in the decide round. Off unless `routing.decisions.speckit` is true.
// Spec Kit's own specify and clarify prompts run first, unchanged (vendor/spec-kit), on the same brief.
// They work in a folder of this Mac's ($PLAYOUT_HOME/state/...), never in the repository: what they write is
// published into the feature folder (speckit/spec.md, speckit/clarify.json) under the project's write lock, and
// handed to the decisions stage as one more input.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { askForShape, emit, recordRun, routeFor, useCore } from './stage.js';
import { STALE_MESSAGE, featureDir, fileRevision, localFeatureDir, readText, withProjectLock, writeCanonical, writeFileAtomic } from './store.js';
import { sanitizer } from './migrate.js';

const VENDOR = fileURLToPath(new URL('../../vendor/spec-kit/', import.meta.url));

export const SPECKIT_SHAPE = {
  questions: [{
    id: 'id',
    question: 'string',
    why: 'string',
    category: 'string',
    options: [{ id: 'id', text: 'string' }],
    recommended: 'id',
    reason: 'string',
  }],
  deferred: ['string'],
};

const SYSTEM = `You are running two Spec Kit commands, unattended, in the current folder.

Nobody is present to answer you. There is no git repository, no branch, no script and no extension hook here: skip every step about scripts, branches, feature numbers, checklists and hooks. The folder already holds what you need:
- commands/specify.md and commands/clarify.md: the two commands, exactly as Spec Kit ships them.
- .specify/templates/spec-template.md: the spec template.
- brief.md: the feature description. It is the user input ($ARGUMENTS) of the specify command.
- context.md: what is known about the project.

Do this, in order:
1. Read commands/specify.md and follow its outline to write the feature specification to spec.md in this folder, from the template. Leave its [NEEDS CLARIFICATION] markers in place (at most 3). Do not ask anything.
2. Read commands/clarify.md and follow its steps 3 and 4 on spec.md: the ambiguity and coverage scan, then the prioritized queue of at most 5 clarification questions. Because nobody is present, do not ask them one at a time and do not change spec.md for them. Return the whole queue instead.

Your final reply is one JSON value and nothing else, in the output shape you are given, with its key names and not the ones of Spec Kit's tables: the queue of questions, each with two to five mutually exclusive options, the option you recommend and why, and the taxonomy category it came from. Ids are lower-case: q1, q2 for the questions and a, b, c for the options. \`deferred\` lists what you left out because of the limit of five.`;

/** Where Spec Kit's published files are kept: canonical, in the repository. */
export const specKitDir = (ctx) => path.join(featureDir(ctx.projectDir, ctx.featureId), 'speckit');
/** Where Spec Kit's agent works: this Mac's only. */
export const specKitWorkDir = (ctx) => path.join(localFeatureDir(ctx.projectDir, ctx.featureId), 'speckit');

/**
 * A fresh checkout has Spec Kit's canonical spec.md and clarify.json and none of its working files: the commands and
 * the context are written again (docs/REPOSITORY-FORMAT.md section 5, regenerable). Nothing when it never ran.
 */
export function restoreSpecKit(ctx) {
  const canonical = specKitDir(ctx);
  if (!['spec.md', 'clarify.json'].some((name) => fs.existsSync(path.join(canonical, name)))) return;
  const dir = specKitWorkDir(ctx);
  if (['commands/specify.md', 'commands/clarify.md', 'context.md'].every((rel) => fs.existsSync(path.join(dir, rel)))) return;
  workFiles(ctx, dir);
}

function workFiles(ctx, dir) {
  fs.mkdirSync(path.join(dir, 'commands'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.specify', 'templates'), { recursive: true });
  for (const name of ['specify.md', 'clarify.md']) fs.copyFileSync(path.join(VENDOR, 'commands', name), path.join(dir, 'commands', name));
  fs.copyFileSync(path.join(VENDOR, 'spec-template.md'), path.join(dir, '.specify', 'templates', 'spec-template.md'));
  writeFileAtomic(path.join(dir, 'brief.md'), `${ctx.record.brief.text.trim()}\n`);
  const { project } = ctx;
  writeFileAtomic(path.join(dir, 'context.md'), [`# ${project.settings.name}`, project.projectMd, '# How this team wants specs made', project.teamMd].filter(Boolean).join('\n\n'));
}

function prepare(ctx) {
  const dir = specKitWorkDir(ctx);
  workFiles(ctx, dir);
  fs.rmSync(path.join(dir, 'spec.md'), { force: true });
  return dir;
}

/** Runs Spec Kit's specify and clarify for the feature. Returns the stored RunEntry (stage `speckit`). */
export async function runSpecKit(ctx) {
  const started = Date.now();
  const route = { ...routeFor(ctx, 'decisions'), ...ctx.routing?.speckit };
  emit(ctx, 'stage-start', 'speckit', `${route.provider} ${route.model ?? ''} ${route.effort ?? ''}`.trim());
  const dir = prepare(ctx);
  const into = specKitDir(ctx);
  // The canonical files as they are before the agent starts: what it writes is published only over these bytes.
  const bases = { spec: fileRevision(path.join(into, 'spec.md')), clarify: fileRevision(path.join(into, 'clarify.json')) };
  const core = await useCore(ctx);
  const check = () => (readText(path.join(dir, 'spec.md'))?.trim() ? [] : [{ path: 'spec.md', msg: 'the specification was not written to spec.md in the working folder' }]);
  const ask = await askForShape(ctx, {
    label: 'speckit',
    route,
    system: SYSTEM,
    prompt: ['Run the two commands as described, then reply with the queue of questions.', '## output shape', core.describe(SPECKIT_SHAPE)].join('\n\n'),
    shape: SPECKIT_SHAPE,
    check,
    tools: 'write',
    cwd: dir,
    repairTools: 'none',
    repairContext: false,
  });
  // Published together, inside the project's lock: the spec as the agent wrote it, and the questions with the
  // paths and tokens Playout cleans out of generated fields.
  // If either was saved by someone else while the agent worked, nothing is published and the newer file stays.
  let stale = false;
  if (ask.ok) {
    const spec = readText(path.join(dir, 'spec.md'));
    withProjectLock(ctx.projectDir, () => {
      stale = fileRevision(path.join(into, 'spec.md')) !== bases.spec || fileRevision(path.join(into, 'clarify.json')) !== bases.clarify;
      if (stale) return;
      writeCanonical(ctx.projectDir, path.join(into, 'spec.md'), spec, { base: bases.spec });
      writeCanonical(ctx.projectDir, path.join(into, 'clarify.json'), `${JSON.stringify(sanitizer(ctx.projectDir)(ask.value), null, 2)}\n`, { base: bases.clarify });
    });
  }
  const entry = recordRun(ctx, { stage: 'speckit', started, asks: [ask], ok: ask.ok && !stale, ...(stale ? { errors: [STALE_MESSAGE] } : {}) });
  emit(ctx, 'stage-end', 'speckit', `${entry.ok ? 'done' : 'failed'} in ${Math.round(entry.ms / 1000)} s, ${entry.usage.total} tokens`);
  return entry;
}
