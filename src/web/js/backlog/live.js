// Follows a build or a review job. The store folds job events into one job with a line and entries, but it
// has no per-order state, so this asks GET /api/jobs/:id for the whole event list while the job runs.
// What was asked for is remembered in localStorage, so a reload (or a second tab) picks the job up again.

import { api, ApiError, jobId } from '../api.js';
import { toast } from '../ui.js';
import { recall, remember, REVIEWED_KEY } from './files.js';
import { buildBatches } from './model.js';

const POLL_MS = 1500;
const CHECK_NAMES = new Set(['build', 'test', 'screens']);

const ordersIn = (note) => /^orders: (.+)$/.exec(note ?? '')?.[1].split(', ') ?? [];

export function liveJobs({ projectId, featureId, state, actions, onChange, onEnd }) {
  const base = `${projectId}/${featureId}`;
  const JOB = `playout.bl.job.${base}`;
  const LAST = `playout.bl.last.${base}`;
  let tracked = recall(JOB);                 // { id, kind, orders, batches, started }
  let reply = null;                          // the last GET /api/jobs/:id
  let last = recall(LAST);                   // the outcome of the job that ended last
  let alive = true;
  let timer = null;
  let busy = false;
  let again = false;
  const seen = new Set();                    // job ids already finished with

  function track(next) {
    tracked = next;
    reply = null;
    remember(JOB, next);
    poll();
    onChange();
  }

  function finish() {
    const done = tracked;
    seen.add(done.id);
    last = {
      id: done.id, kind: done.kind, state: reply.state, started: reply.started, ended: reply.ended,
      error: reply.error ?? null,
      result: done.kind === 'build' ? reply.result ?? null : null,
      notes: reply.events.filter((e) => e.type === 'status' && /^(left for a person|stopped:|the agent may not)/.test(e.text ?? '')).map((e) => e.text),
    };
    remember(LAST, last);
    if (done.kind === 'review' && reply.state === 'done') remember(REVIEWED_KEY(projectId, featureId), true);
    tracked = null;
    reply = null;
    remember(JOB, null);
    clearTimeout(timer);
    // The record's last save may land after the job's last event.
    actions.refreshFeature().then(() => { if (alive) { onEnd(last); onChange(); } });
  }

  async function poll() {
    clearTimeout(timer);
    if (!alive || !tracked) return;
    if (busy) { again = true; return; }
    busy = true;
    const id = tracked.id;
    try {
      const next = await api.job(id);
      if (!alive || tracked?.id !== id) return;
      reply = next;
      if (next.state !== 'running') finish();
      else onChange();
    } catch (error) {
      if (!alive || tracked?.id !== id) return;
      if (error instanceof ApiError && error.status === 404) { // the server was restarted: the job is gone
        seen.add(id);
        tracked = null;
        reply = null;
        remember(JOB, null);
        onChange();
      }
    } finally {
      busy = false;
      if (alive && tracked) { timer = setTimeout(poll, again ? 150 : POLL_MS); again = false; }
    }
  }

  /** A build or review job the store hears of, whoever started it. */
  function adopt(job) {
    if (!job?.id || !['build', 'review'].includes(job.kind) || seen.has(job.id)) return;
    if (tracked?.id === job.id) { if (job.state !== 'running') poll(); return; }
    if (job.state !== 'running') return;
    const stored = recall(JOB);
    if (stored?.id === job.id) return track(stored);
    const { feature, project } = state.get();
    const plan = job.kind === 'build' && feature?.record ? buildBatches(feature.record, project?.settings, null) : null;
    track({ id: job.id, kind: job.kind, orders: null, batches: plan?.batches ?? [], guessed: true, started: job.started });
  }

  /** What each order of the build is doing: 'inflight', 'queued', 'failed' or 'done'. */
  function orderStates(record) {
    const states = new Map();
    if (!tracked || tracked.kind !== 'build') return states;
    const finished = new Map();
    for (const e of reply?.events ?? []) {
      if (e.type === 'usage' && e.entry?.stage === 'build') for (const id of ordersIn(e.entry.note)) finished.set(id, e.entry.ok);
    }
    const settled = (id) => finished.has(id) || ['done', 'question'].includes(record?.orders?.[id]?.state);
    const current = tracked.batches.findIndex((batch) => batch.some((id) => !settled(id)));
    tracked.batches.forEach((batch, i) => {
      for (const id of batch) {
        if (finished.has(id)) states.set(id, finished.get(id) ? 'done' : 'failed');
        else if (!settled(id)) states.set(id, i === current ? 'inflight' : 'queued');
      }
    });
    return states;
  }

  function checksOf() {
    const checks = [];
    for (const e of reply?.events ?? []) {
      if (!CHECK_NAMES.has(e.stage) || e.type !== 'status' || !e.text) continue;
      const ended = /^(passed|failed)\b/.exec(e.text);
      const open = checks.findLast((c) => c.name === e.stage && c.state === 'running');
      if (ended && open) Object.assign(open, { state: ended[1], text: e.text });
      else if (!ended) checks.push({ name: e.stage, cmd: e.text, state: 'running', text: '' });
    }
    return checks;
  }

  return {
    /** The job being followed, with what each order is doing; null when none runs. */
    get() {
      if (!tracked) return null;
      const s = state.get();
      const job = s.job?.id === tracked.id ? s.job : null;
      const events = reply?.events ?? [];
      const spoken = events.findLast((e) => e.type === 'status' && e.text)?.text;
      const batches = tracked.batches ?? [];
      const total = batches.flat();
      const orders = orderStates(s.feature?.record);
      return {
        id: tracked.id,
        kind: tracked.kind,
        requested: tracked.orders,
        guessed: Boolean(tracked.guessed),
        started: reply?.started ?? tracked.started,
        line: job?.line || spoken || 'Starting',
        orders,
        total: total.length,
        finished: total.filter((id) => !orders.has(id) || ['done', 'failed'].includes(orders.get(id))).length,
        batch: Math.max(0, batches.findIndex((b) => b.some((id) => ['inflight', 'queued'].includes(orders.get(id))))) + 1,
        batches: batches.length,
        checks: checksOf(),
        agentReviewing: events.some((e) => e.stage === 'review' && e.type !== 'done' && /^[a-z][\w-]* /.test(e.text ?? '')),
        spent: events.filter((e) => e.type === 'usage' && e.entry).map((e) => e.entry),
      };
    },
    last: () => last,
    dismiss() { last = null; remember(LAST, null); onChange(); },
    adopt,
    resume() { if (tracked) poll(); },

    /** Starts a build of `orders` (null: every open one). Returns true when it started. */
    async build(orders) {
      const { feature, project } = state.get();
      const plan = buildBatches(feature.record, project.settings, orders);
      return start(() => api.build(projectId, featureId, orders ?? undefined), { kind: 'build', orders, batches: plan.batches });
    },
    async review() {
      return start(() => api.review(projectId, featureId), { kind: 'review', orders: null, batches: [] });
    },
    async stop() {
      if (!tracked) return;
      try { await api.stopJob(tracked.id); poll(); } catch (error) { toast(error.message, { quiet: true }); }
    },
    dispose() { alive = false; clearTimeout(timer); },
  };

  async function start(call, meta) {
    try {
      const id = jobId(await call());
      last = null;
      remember(LAST, null);
      track({ ...meta, id, started: new Date().toISOString() });
      return true;
    } catch (error) {
      toast(error.message, { quiet: error instanceof ApiError && error.refused });
      return false;
    }
  }
}
