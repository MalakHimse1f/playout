// What a build or a review is doing, and how a review's checks came out, read from its job events
// (docs/ARCHITECTURE.md section 10) and from review.json. No imports: node tests it as it is.

export const CHECK_NAMES = { build: 'Build', test: 'Tests', screens: 'Screenshots' };

/**
 * The job so far:
 * { steps: [[orderId]], left: [orderId], finished: Map(orderId → ok), step, inflight: [orderId], queued: [orderId],
 *   checks: [{ name, folder?, state, command, ms?, why? }], doing: null | { kind: 'check', name } | { kind: 'compare' | 'reviewer' | 'lead' } | { kind: 'fix', orders },
 *   agents: Map(orderId → { provider, model?, effort?, use? }), atOnce: number|null, round: null | { n, by, scenarios } (a review's fix round),
 *   stopping: boolean, save: { start, commits: [], phase, branch?, files?, clean? }, calls: number }
 * `steps` is empty until the build has said them. `step` is the one running: steps.length when all have ended.
 * `save` follows docs/BUILD-RULES.md: how the build took the repository, what it committed, and how a stop cleaned up.
 */
export function progressOf(events = []) {
  let steps = [];
  let calls = [];
  let left = [];
  let doing = null;
  let fixing = false;
  const finished = new Map();
  const checks = new Map();
  const agents = new Map();
  let atOnce = null;
  let round = null;
  let stopping = false;
  const save = { start: null, commits: [], phase: null };
  for (const e of events) {
    const ended = e.type === 'usage';
    if (e.build) {
      ({ steps, left } = e.build);
      calls = e.build.calls ?? [];
      for (const [id, agent] of Object.entries(e.build.agents ?? {})) agents.set(id, agent);
      atOnce = e.build.at_once ?? atOnce;
    }
    if (e.agent && e.orders) for (const id of e.orders) agents.set(id, e.agent);
    if (e.stopping) stopping = true;
    if (e.round) round = e.round;
    if (e.lead) doing = ended ? null : { kind: 'lead' };
    if (e.save) {
      const { phase, ...about } = e.save;
      if (phase === 'start') save.start = about;
      else if (phase === 'commit') save.commits.push(about);
      else {
        save.phase = phase;
        Object.assign(save, about);
        if (phase === 'clean') save.clean = about;
      }
    }
    if (ended && e.stage === 'build') for (const id of e.orders ?? []) finished.set(id, e.entry?.ok !== false);
    if (e.check) {
      checks.set(`${e.check.folder ?? ''}/${e.check.name}`, e.check);
      doing = e.check.state === 'running' ? { kind: 'check', name: e.check.name, ...(e.check.folder ? { folder: e.check.folder } : {}) } : null;
    }
    if (e.step) doing = ended ? null : { kind: e.step };
    if (e.stage === 'fix' && e.orders) {
      if (!fixing) checks.clear(); // the checks run again after it
      fixing = !ended;
      doing = ended ? null : { kind: 'fix', orders: e.orders };
    }
  }
  const at = steps.findIndex((ids) => ids.some((id) => !finished.has(id)));
  const step = at < 0 ? steps.length : at;
  const inflight = (steps[step] ?? []).filter((id) => !finished.has(id));
  return {
    steps, left, finished, step, doing, checks: [...checks.values()], agents, atOnce, stopping, save, round,
    inflight,
    // agent calls at work now: one call may hold several work orders (waves, single, or orders grouped per call)
    calls: calls.length ? Math.min(calls[step] ?? 0, inflight.length) : inflight.length,
    queued: steps.slice(step + 1).flat(),
  };
}

/** How the checks of a review.json came out. One that was not run is neither passed nor failed. */
export function tally(checks = []) {
  const notRun = checks.filter((c) => c.not_run);
  const ran = checks.filter((c) => !c.not_run);
  const passed = ran.filter((c) => c.ok);
  return { passed: passed.length, failed: ran.length - passed.length, ran: ran.length, notRun: notRun.length, total: checks.length };
}

export const CHECKS = ['build', 'test', 'screens'];

/**
 * Every check command, with the `folder` it runs in when the project has several: the first folder has those of
 * "checks", another folder those under "checks.folders" by its label (PL-029).
 */
export function checkCommands(settings) {
  const checks = settings?.checks ?? {};
  const [first, ...others] = (settings?.folders ?? []).map((f) => f.label);
  const where = others.length ? { folder: first } : {};
  return [
    ...CHECKS.filter((n) => checks[n]).map((n) => ({ name: n, cmd: checks[n], ...where })),
    ...others.flatMap((label) => ['build', 'test'].filter((n) => checks.folders?.[label]?.[n]).map((n) => ({ name: n, cmd: checks.folders[label][n], folder: label }))),
  ];
}
/** A command as it reads beside others: "API: npm test" when the project has several folders. */
export const commandText = (c) => (c.folder ? `${c.folder}: ${c.cmd}` : c.cmd);

/** " API changed, and no check covers it.": folders a build changed that have no check, or nothing (PL-029). */
export const uncoveredWords = (labels) => (labels?.length ? ` ${labels.join(' and ')} changed, and no check covers ${labels.length === 1 ? 'it' : 'them'}.` : '');

/** "Tests in API": a check's name, with its folder when the project has several. */
export const checkName = (c) => `${CHECK_NAMES[c.name] ?? c.name}${c.folder ? ` in ${c.folder}` : ''}`;

/** "3 of 3 passed", "1 failed, 2 not run". */
export function checkWords(checks) {
  const t = tally(checks);
  if (!t.total) return 'no checks ran';
  if (!t.failed && !t.notRun) return `${t.passed} of ${t.ran} passed`;
  return [t.passed ? `${t.passed} passed` : null, t.failed ? `${t.failed} failed` : null, t.notRun ? `${t.notRun} not run` : null].filter(Boolean).join(', ');
}

// ---------- a stop and its clean-up (docs/BUILD-RULES.md) ----------

/** The steps of a clean-up after a stop, and which one is at hand: 'done', 'now' or 'next' for each. */
export const CLEANUP_STEPS = [
  { id: 'end', name: 'End the agents', hint: 'Each one is told to stop. Playout waits until it has exited.' },
  { id: 'save', name: 'Save unfinished work', hint: 'The working tree as it is goes on a new branch.' },
  { id: 'revert', name: 'Put files back', hint: 'Files the agents changed go back to the last commit.' },
  { id: 'clean', name: 'Clean', hint: 'Your own changes are as you left them.' },
];

export function cleanupSteps(save, { git = save?.start?.git !== false, ended = false } = {}) {
  const phase = ended ? 'clean' : save?.phase;
  const at = phase === 'clean' ? 4 : phase === 'reverting' ? 2 : phase === 'saved' ? 2 : phase === 'saving' || phase === 'cleaning' ? 1 : 0;
  return CLEANUP_STEPS.filter((s) => git || s.id === 'end' || s.id === 'clean')
    .map((s) => {
      const i = CLEANUP_STEPS.indexOf(s);
      return { ...s, state: i < at ? 'done' : i === at ? 'now' : 'next' };
    });
}

/**
 * How a stopped build left the repository, in a sentence or two. `result` is the build's result (its `cleanup`
 * and `git`); `keyOf` writes an order id as the Backlog does.
 */
export function cleanupWords(result, keyOf = (id) => id) {
  const c = result?.cleanup;
  const commits = result?.git?.commits ?? [];
  if (c?.folders) return foldersCleanupWords(c, commits);
  const kept = commits.length ? `${commits.length === 1 ? 'One finished step stays' : `${commits.length} finished steps stay`} committed on ${result.git.branch ?? 'the branch'}. ` : '';
  if (!c) return 'Stopped before it finished. What an agent had already changed in the repository stays.';
  if (c.git === false) return 'Stopped. The folder is not under git, so what the agents changed stays as it is.';
  if (c.failed) return `${kept}The clean-up did not finish: ${c.failed} Nothing was deleted that is not saved.`;
  if (!c.branch) return `${kept}The agents had changed nothing since the last commit, so there was nothing to save or put back.`;
  if (c.moved) return `${kept}The unfinished work is saved on the branch ${c.branch}. The branch moved during the build, so no file was put back.`;
  const files = c.restored.length + c.removed.length;
  const left = c.left?.length ? ` ${c.left.length} file(s) could not be put back: ${c.left.slice(0, 3).join(', ')}.` : '';
  return `${kept}The unfinished work is saved on the branch ${c.branch}, and ${files === 1 ? 'the one file the agents changed is back as it was' : `the ${files} files the agents changed are back as they were`} at the last commit. Your own changes were not touched.${left}`;
}

/** How a stopped build left each of several folders, one sentence per folder by its label. */
function foldersCleanupWords(c, commits) {
  // A finished step is one commit in each folder it changed: steps are counted by their titles.
  const steps = new Set(commits.map((commit) => commit.title)).size;
  const kept = steps ? `${steps === 1 ? 'One finished step stays' : `${steps} finished steps stay`} committed. ` : '';
  const each = c.folders.map((f) => {
    if (f.failed) return `${f.label}: the clean-up did not finish (${f.failed}). Nothing was deleted that is not saved.`;
    if (!f.branch) return `${f.label}: the agents had changed nothing since the last commit.`;
    if (f.moved) return `${f.label}: the unfinished work is on the branch ${f.branch}. The branch moved during the build, so no file was put back.`;
    const files = f.restored.length + f.removed.length;
    const left = f.left?.length ? ` ${f.left.length} file(s) could not be put back: ${f.left.slice(0, 3).join(', ')}.` : '';
    return `${f.label}: the unfinished work is on the branch ${f.branch}, and ${files === 1 ? 'the one file the agents changed is back' : `the ${files} files the agents changed are back`} as at the last commit.${left}`;
  });
  const plain = (c.plain ?? []).map((label) => `${label}: not under git, so what the agents changed there stays as it is.`);
  return `${kept}${[...each, ...plain].join(' ')} Your own changes were not touched.`;
}

// ---------- the words for the open feature's job (the job strip's, now Agent activity's, PL-229) ----------

const STAGES = { ground: 'Ground', research: 'Research', facts: 'Facts', decisions: 'Decisions', layout: 'Layout', plan: 'Plan', export: 'Export', speckit: 'Spec Kit' };
const KINDS = { build: 'Build', review: 'Review', ask: 'Ask', draft: 'Draft', setup: 'Set-up', redraw: 'Changing the drawing', arrange: 'Drawing alternatives',
  autopilot: 'Autopilot', 'concept-app': 'Make a demo', change: 'Changing the concept' };
// how a kind reads once it has ended, where '<kind> done' would not
const ENDED = { redraw: { done: 'Drawing changed', stopped: 'Drawing change stopped', failed: 'Drawing change failed' },
  arrange: { done: 'Alternatives drawn', stopped: 'Alternatives stopped', failed: 'Alternatives failed' },
  autopilot: { done: 'Autopilot finished', stopped: 'Autopilot stopped', failed: 'Autopilot could not finish' },
  'concept-app': { done: 'Demo ready', stopped: 'Demo stopped', failed: 'Demo failed' },
  change: { done: 'Concept changed', stopped: 'Change stopped', failed: 'Change failed' } };
const DOING = { compare: 'Comparing', reviewer: 'Reviewing agent', fix: 'Fix round' };

const stageName = (stage) => STAGES[stage] ?? stage ?? 'Agent';
const sentence = (text) => String(text).replace(/^[a-z]/, (c) => c.toUpperCase());
const some = (list) => (list.length > 2 ? `${list.slice(0, 2).join(', ')} +${list.length - 2}` : list.join(', '));

/** "form, history: no reply" with each work order id as the Backlog writes it. */
const keyed = (text, keyOf) => String(text).replace(/(^|; )([\w-]+(?:, [\w-]+)*): /g, (all, before, ids) => `${before}${ids.split(', ').map(keyOf).join(', ')}: `);

/** What a person can do in the app about each reason a run waits for them (pipeline.js WAITING), by the stage it waits before. */
const WAITING_HINTS = {
  facts: () => 'Confirm them in Decide, then draw the decisions.',
  concept: () => 'Redraw them from Brief, then lay it out again.',
  decisions: (stage) => `Choose them in Decide, then ${stage === 'plan' ? 'run the plan' : 'lay it out'} again.`,
};

/**
 * What a run that waits for people says (PL-370), from the `waiting` its note carries ({ stage, reason, why }): what it
 * waits for, and what to do about it in the app. "Waiting before Decisions: the facts need a confirmed answer. …"
 */
export function waitingLine({ stage, reason, why }) {
  const hint = Object.hasOwn(WAITING_HINTS, reason) ? WAITING_HINTS[reason](stage) : '';
  return [`Waiting before ${stageName(stage)}${why ? `: ${why}` : ''}.`, hint].filter(Boolean).join(' ');
}

/**
 * What a run that has ended did (PL-236), by the first and last stages it ran: "Ground to Research", "Facts". One that
 * stopped or failed in a stage worked on it; one that waits for people did not run the stage it waits before, and is
 * named by it only when it ran nothing. `entries` are the stages' run entries, in order. Agent activity names an ended
 * run by this, here and on the server (src/server/activity.js), whose job has the same entries, stage and waiting.
 */
export function runName({ entries = [], waiting = null, stage } = {}) {
  const ran = [...new Set([...entries.map((e) => e?.stage), ...(waiting ? [] : [stage])])].filter((s) => Object.hasOwn(STAGES, s) && s !== 'export');
  const [first, last] = ran.length ? [ran[0], ran.at(-1)] : [waiting?.stage, waiting?.stage];
  if (!first) return 'Run';
  return first === last ? stageName(first) : `${stageName(first)} to ${stageName(last)}`;
}

/** Whether stripWords names this kind of job in its own words: a run's stages, and the kinds in KINDS. */
export const stripNames = (job) => job?.kind === 'run' || Object.hasOwn(KINDS, job?.kind ?? '');

/**
 * What the job strip says of a store job: { title, what, agent, line }. `title` names the job and how it stands,
 * `what` the part of it at hand, `agent` whether a model is at work (or was), and `line` is null when only the
 * tokens are left to say. `reply` is the followed GET /api/jobs/:id of a build or review, when known.
 */
export function stripWords(job, reply, keyOf = (id) => id) {
  const p = progressOf(reply?.events);
  const kind = KINDS[job.kind];
  const planned = (job.plan ?? []).filter((s) => s !== 'export');
  const keys = (ids) => some(ids.map(keyOf));

  if (job.state === 'running') {
    const line = sentence(job.line || 'Working');
    if (job.kind === 'build' && (job.stopping || p.stopping)) {
      const now = cleanupSteps(p.save).find((s) => s.state === 'now');
      return { title: 'Cleaning up', what: now?.name ?? '', agent: false, line: now?.hint ?? line };
    }
    if (job.kind === 'build') {
      const at = p.steps.length ? p.inflight : job.request?.orders ?? [];
      return { title: kind, what: keys(at), agent: true, line };
    }
    if (job.kind === 'review') {
      const what = !p.doing ? '' : p.doing.kind === 'check' ? `${CHECK_NAMES[p.doing.name]}${p.doing.folder ? ` in ${p.doing.folder}` : ''}` : DOING[p.doing.kind];
      return { title: kind, what, agent: ['reviewer', 'fix'].includes(p.doing?.kind), line };
    }
    // PL-208: autopilot says what its workers do, in its own words, not its agents' tool calls or stage labels.
    if (job.kind === 'autopilot') {
      const now = job.autopilot?.now ?? [];
      return { title: kind, what: now.length > 1 ? `${now.length} agents at work` : '', agent: true, line: job.stopping || job.line === 'Stopping' ? 'Stopping' : sentence(now.at(-1)?.label ?? 'Starting') };
    }
    if (kind) return { title: kind, what: '', agent: true, line };
    if (job.stage === 'export') return { title: stageName(job.stage), what: '', agent: false, line };
    const at = planned.indexOf(job.stage);
    return { title: stageName(job.stage ?? planned[0]), what: planned.length > 1 && at >= 0 ? `${at + 1} of ${planned.length}` : '', agent: true, line };
  }

  if (job.state === 'done') {
    const result = reply?.result;
    if (job.kind === 'build') {
      return { title: 'Build done', what: !result?.built ? '' : result.built.length ? keys(result.built) : 'nothing to build', agent: false, line: null };
    }
    if (job.kind === 'review') return { title: 'Review done', what: result?.checks ? checkWords(result.checks) : '', agent: false, line: null };
    if (kind) return { title: ENDED[job.kind]?.done ?? `${kind} done`, what: '', agent: false, line: null };
    const ran = (job.entries ?? []).some((e) => planned.includes(e?.stage));
    // A run that waited before its first stage ran nothing: it says so, not that a stage is done (PL-170).
    const title = job.waiting && !ran ? 'Waiting for people' : `${runName(job)} done`;
    return { title, what: '', agent: false, line: job.waiting ? waitingLine(job.waiting) : null };
  }

  const failed = job.state === 'failed';
  const name = kind ?? stageName(Object.keys(job.stages ?? {}).find((s) => job.stages[s] === 'failed') ?? job.stage);
  const stopped = {
    build: cleanupWords(reply?.result, keyOf),
    review: 'Stopped. The last result is unchanged.',
    autopilot: 'Earlier concepts kept.',
    'concept-app': 'Stopped. The prototype is as it was.',
    change: 'Stopped. The concept is as it was.',
  }[job.kind] ?? 'Stopped before it finished. Nothing it had not finished was kept.';
  const error = job.error || 'The agent stopped without saying why.';
  return {
    title: ENDED[job.kind]?.[failed ? 'failed' : 'stopped'] ?? `${name} ${failed ? 'failed' : 'stopped'}`,
    what: job.kind === 'build' && failed ? keys(reply?.result?.stopped?.orders ?? []) : '',
    agent: false,
    line: !failed ? stopped : job.kind === 'build' ? keyed(error, keyOf) : sentence(error),
  };
}

/** Whether "Run again" can start this job again: an ask, a draft and a set-up need what a person typed. */
export function canRunAgain(job) {
  const request = job.request ?? {};
  if (job.kind === 'run') return Boolean(request.stage || request.from || request.to || request.auto);
  return ['build', 'review'].includes(job.kind) && Boolean(request.stage);
}

/** The request that runs a job again. A run that stopped in Facts saved everything before it, so it starts at Facts. */
export function runAgainRequest(job) {
  const request = job.request ?? {};
  return factsStopped(job) && !request.stage ? { ...request, from: 'facts' } : request;
}

const factsStopped = (job) => job?.kind === 'run' && (job.state === 'failed' || job.state === 'stopped') && job.stage === 'facts';

/**
 * The latest Facts run failed or was stopped: the run job on screen stopped in Facts, or, with no such job, the
 * record's last Facts run did not succeed. Earlier Facts stay saved either way.
 */
export function factsRetry(job, record) {
  if (job?.kind === 'run' && job.plan?.includes('facts')) return factsStopped(job);
  return record?.runs?.findLast((run) => run.stage === 'facts')?.ok === false;
}

/**
 * The orders that start the same build again: the ones it named, else the ones it set out to build, so that one
 * its agent left held is tried again. What a person has put on hold since stays out. Null: every open order.
 */
export function sameBuild(request, events, record) {
  if (request.orders) return request.orders;
  const planned = progressOf(events).steps.flat();
  const orders = record?.stage?.plan?.orders ?? [];
  const out = new Set(planned.filter((id) => {
    const entry = record?.orders?.[id];
    return entry?.state === 'held' && entry.by && entry.by !== 'agent';
  }));
  for (const id of planned) if (orders.find((o) => o.id === id)?.waits.some((w) => out.has(w))) out.add(id);
  const ids = planned.filter((id) => !out.has(id));
  return ids.length ? ids : null;
}
