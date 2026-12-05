// The running build or review as the Backlog shows it: what each work order is doing and how each check goes.
// Which job runs is the store's word; follow.js fetches its events. Only how the last one ended is kept here,
// for the banner that says so.

import { api } from '../api.js';
import { toast } from '../ui.js';
import { recall, remember } from './files.js';
import { followed, startJob, watch } from './follow.js';
import { progressOf } from './progress.js';

const NOTES = /^(left for a person|held \(|stopped:|the agent may not)/;

export function liveJobs({ projectId, featureId, state, actions, onChange, onEnd }) {
  const LAST = `playout.bl.last.${projectId}/${featureId}`;
  let tracked = null;                        // { id, kind, started } of the build or review that runs
  let last = recall(LAST);                   // the outcome of the one that ended last
  let alive = true;
  const seen = new Set();                    // job ids already finished with
  let stopAsked = null;                      // the job a person asked to stop, before the server says so

  /** The store's job changed, or more is known of the one followed. */
  function look() {
    if (!alive) return;
    const job = state.get().job;
    const ours = job && ['build', 'review'].includes(job.kind) && !seen.has(job.id) ? job : null;
    // One that ended while another step was open is picked up too, as long as the store still holds it.
    if (ours && ours.id !== tracked?.id && (ours.state === 'running' || !tracked)) {
      tracked = { id: ours.id, kind: ours.kind, started: ours.started };
      if (ours.state === 'running') { last = null; remember(LAST, null); }
      onChange();
    }
    if (!tracked) return;
    const reply = followed(tracked.id);
    if (reply?.state === 'gone') {
      if (job?.id === tracked.id && job.state === 'running') return;
      seen.add(tracked.id);
      tracked = null;
      onChange();
    } else if (reply && reply.state !== 'running') finish(reply);
    else if (reply) onChange();
  }

  function finish(reply) {
    const { id, kind } = tracked;
    seen.add(id);
    tracked = null;
    last = {
      id, kind, state: reply.state, started: reply.started, ended: reply.ended,
      error: reply.error ?? null,
      // Of a review only how the checks came out: review.json holds the rest.
      result: kind === 'build' ? reply.result ?? null : reply.result ? { checks: reply.result.checks.map(({ name, folder, ok, not_run }) => ({ name, folder, ok, not_run })), uncovered: reply.result.uncovered } : null,
      notes: reply.events.filter((e) => e.type === 'status' && NOTES.test(e.text ?? '')).map((e) => e.text),
    };
    remember(LAST, last);
    // The record's last save may land after the job's last event.
    actions.refreshFeature().then(() => { if (alive) { onEnd(last); onChange(); } });
  }

  const off = watch(look);

  return {
    /** The job that runs, with what each order is doing; null when none does. */
    get() {
      if (!tracked) return null;
      const s = state.get();
      const job = s.job?.id === tracked.id ? s.job : null;
      const p = progressOf(followed(tracked.id)?.events);
      const orders = new Map();      // order id → 'inflight' | 'queued' | 'failed' | 'done'
      if (tracked.kind === 'build') {
        p.steps.forEach((ids, i) => {
          for (const id of ids) {
            if (p.finished.has(id)) orders.set(id, p.finished.get(id) ? 'done' : 'failed');
            else if (!['done', 'question'].includes(s.feature?.record?.orders?.[id]?.state)) orders.set(id, i === p.step ? 'inflight' : 'queued');
          }
        });
      }
      return {
        id: tracked.id,
        kind: tracked.kind,
        started: job?.started ?? tracked.started,
        line: job?.line || 'Starting',
        orders,
        total: p.steps.flat().length,
        finished: p.finished.size,
        batch: Math.min(p.step + 1, p.steps.length),
        batches: p.steps.length,
        checks: p.checks.map((c) => ({
          name: c.name, folder: c.folder, cmd: c.command, state: c.state,
          text: c.state === 'running' ? '' : c.state === 'not_run' ? 'not run' : `${c.state} in ${Math.round(c.ms / 1000)} s`,
        })),
        doing: p.doing?.kind ?? null,
        // Which agent works on which order, how many may run at once, and how the repository is kept (docs/BUILD-RULES.md).
        agents: p.agents,
        calls: p.calls,
        atOnce: p.atOnce,
        stopping: Boolean(job?.stopping || p.stopping || stopAsked === tracked.id),
        // A review's fix round that runs now: a missed scenario gone back to a builder.
        round: tracked.kind === 'review' && p.doing?.kind === 'fix' ? p.round : null,
        save: p.save,
      };
    },
    last: () => last,
    dismiss() { last = null; remember(LAST, null); actions.clearJob(); onChange(); },
    /** The store's job changed. */
    adopt: look,

    /** Starts a build of `orders` (null: every open one) with a crew. Returns true when it started. */
    build: (orders, crew) => startJob(() => api.build(projectId, featureId, orders ?? undefined, crew ?? undefined)),
    review: () => startJob(() => api.review(projectId, featureId)),
    /** Sends missed scenarios back to a builder: one round on them, then the checks and the review. */
    send: (ids) => startJob(() => api.review(projectId, featureId, { send: ids })),
    async stop() {
      if (!tracked) return;
      stopAsked = tracked.id;
      onChange();
      if (state.get().job?.id === tracked.id) return actions.stopJob();
      try { await api.stopJob(tracked.id); } catch (error) { toast(error.message, { quiet: true }); }
    },
    dispose() { alive = false; off(); },
  };
}
