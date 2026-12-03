// What a build or a review is doing, and how a review's checks came out, read from its job events
// (docs/ARCHITECTURE.md section 10) and from review.json. No imports: node tests it as it is.

export const CHECK_NAMES = { build: 'Build', test: 'Tests', screens: 'Screenshots' };

/**
 * The job so far:
 * { steps: [[orderId]], left: [orderId], finished: Map(orderId → ok), step, inflight: [orderId], queued: [orderId],
 *   checks: [{ name, state, command, ms?, why? }], doing: null | { kind: 'check', name } | { kind: 'compare' | 'reviewer' } | { kind: 'fix', orders } }
 * `steps` is empty until the build has said them. `step` is the one running: steps.length when all have ended.
 */
export function progressOf(events = []) {
  let steps = [];
  let left = [];
  let doing = null;
  let fixing = false;
  const finished = new Map();
  const checks = new Map();
  for (const e of events) {
    const ended = e.type === 'usage';
    if (e.build) ({ steps, left } = e.build);
    if (ended && e.stage === 'build') for (const id of e.orders ?? []) finished.set(id, e.entry?.ok !== false);
    if (e.check) {
      checks.set(e.check.name, e.check);
      doing = e.check.state === 'running' ? { kind: 'check', name: e.check.name } : null;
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
  return {
    steps, left, finished, step, doing, checks: [...checks.values()],
    inflight: (steps[step] ?? []).filter((id) => !finished.has(id)),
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

/** "3 of 3 passed", "1 failed, 2 not run". */
export function checkWords(checks) {
  const t = tally(checks);
  if (!t.total) return 'no checks ran';
  if (!t.failed && !t.notRun) return `${t.passed} of ${t.ran} passed`;
  return [t.passed ? `${t.passed} passed` : null, t.failed ? `${t.failed} failed` : null, t.notRun ? `${t.notRun} not run` : null].filter(Boolean).join(', ');
}

// ---------- the job strip's words ----------

const STAGES = { ground: 'Ground', research: 'Research', facts: 'Facts', decisions: 'Decisions', layout: 'Layout', plan: 'Plan', export: 'Export', speckit: 'Spec Kit' };
const KINDS = { build: 'Build', review: 'Review', ask: 'Ask', draft: 'Draft', setup: 'Set-up' };
const DOING = { compare: 'Comparing', reviewer: 'Reviewing agent', fix: 'Fix round' };

const stageName = (stage) => STAGES[stage] ?? stage ?? 'Agent';
const sentence = (text) => String(text).replace(/^[a-z]/, (c) => c.toUpperCase());
const some = (list) => (list.length > 2 ? `${list.slice(0, 2).join(', ')} +${list.length - 2}` : list.join(', '));

/** "form, history: no reply" with each work order id as the Backlog writes it. */
const keyed = (text, keyOf) => String(text).replace(/(^|; )([\w-]+(?:, [\w-]+)*): /g, (all, before, ids) => `${before}${ids.split(', ').map(keyOf).join(', ')}: `);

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
    if (job.kind === 'build') {
      const at = p.steps.length ? p.inflight : job.request?.orders ?? [];
      return { title: kind, what: keys(at), agent: true, line };
    }
    if (job.kind === 'review') {
      const what = !p.doing ? '' : p.doing.kind === 'check' ? CHECK_NAMES[p.doing.name] : DOING[p.doing.kind];
      return { title: kind, what, agent: ['reviewer', 'fix'].includes(p.doing?.kind), line };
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
    if (kind) return { title: `${kind} done`, what: '', agent: false, line: null };
    const ran = [...new Set((job.entries ?? []).map((e) => e.stage))].filter((s) => planned.includes(s));
    const names = ran.length > 1 ? `${stageName(ran[0])} to ${stageName(ran.at(-1))}` : ran.length || planned.length < 2 ? stageName(ran[0] ?? planned[0] ?? job.stage) : 'Run';
    const waiting = /^stopping before (\w+)/.exec((job.lines ?? []).findLast((l) => l.startsWith('stopping before ')) ?? '');
    return { title: `${names} done`, what: '', agent: false, line: waiting ? `Waiting before ${stageName(waiting[1])}.` : null };
  }

  const failed = job.state === 'failed';
  const name = kind ?? stageName(Object.keys(job.stages ?? {}).find((s) => job.stages[s] === 'failed') ?? job.stage);
  const stopped = {
    build: 'Stopped. What an agent had already changed in the repository stays.',
    review: 'Stopped. The last result is unchanged.',
  }[job.kind] ?? 'Stopped before it finished. Nothing it had not finished was kept.';
  const error = job.error || 'The agent stopped without saying why.';
  return {
    title: `${name} ${failed ? 'failed' : 'stopped'}`,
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
