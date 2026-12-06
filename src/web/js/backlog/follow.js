// Follows the build or review job the store holds. The store learns of a running job from the feature reply and
// the event stream, so a reload loses nothing, but it keeps no events: they are asked for here, while the job
// runs and once more when it ends. The job strip and the Backlog both read them.

import { api, ApiError, jobId } from '../api.js';
import { actions, getState, select } from '../state.js';
import { toast } from '../ui.js';
import { askTrust } from '../trust.js';

const GAP_MS = 600;      // between two questions, however fast the news comes
const IDLE_MS = 2500;    // and when none comes
const FOLLOWED = new Set(['build', 'review']);

const listeners = new Set();
let id = null;
let reply = null;        // the last GET /api/jobs/:id, or { state: 'gone' } when the server no longer knows the job
let timer = null;
let asked = 0;
let busy = false;
let again = false;
let off = null;

const over = () => reply !== null && reply.state !== 'running';

function schedule(ms) {
  clearTimeout(timer);
  if (listeners.size && id && !over()) timer = setTimeout(ask, ms);
}

async function ask() {
  if (!listeners.size || !id || over()) return;
  if (busy) { again = true; return; }
  const wait = asked + GAP_MS - Date.now();
  if (wait > 0) { schedule(wait); return; }
  busy = true;
  asked = Date.now();
  const mine = id;
  let next = null;
  try {
    next = await api.job(mine);
  } catch (error) {
    if (error.status === 404) next = { id: mine, state: 'gone', events: [] }; // the server was restarted
  }
  busy = false;
  schedule(again || mine !== id ? GAP_MS : IDLE_MS);
  again = false;
  if (next && mine === id) {
    reply = next;
    if (over()) clearTimeout(timer);
    for (const fn of [...listeners]) {
      try { fn(); } catch (error) { console.error(error); }
    }
  }
}

function look(job) {
  if (job && FOLLOWED.has(job.kind) && job.id !== id) {
    id = job.id;
    reply = null;
    asked = 0;
  }
  ask();
}

/** Calls `fn` whenever more is known of the followed job. Returns a function that stops listening. */
export function watch(fn) {
  listeners.add(fn);
  if (!off) off = select((s) => s.job, look);
  else ask();
  return () => {
    listeners.delete(fn);
    if (listeners.size) return;
    off?.();
    off = null;
    clearTimeout(timer);
    id = null;
    reply = null;
  };
}

/** What is known of a job beyond the store: the GET /api/jobs/:id reply, or null. */
export const followed = (wanted) => (wanted && reply?.id === wanted ? reply : null);

/**
 * Starts a job and hands it to the store at once, so the strip and the steps show it without waiting for the
 * stream. A refusal is said in a toast. Returns true when it started. A build or review refused because the
 * project's commands are not trusted on this computer shows them first (PL-148), and starts once they are trusted.
 */
export async function startJob(call, asked = false) {
  const feature = getState().feature?.id;
  try {
    const started = jobId(await call());
    const job = started ? await api.job(started) : null;
    if (job && getState().feature?.id === feature) actions._event('job', job);
    return true;
  } catch (error) {
    // Asked once per start: commands that change again while the dialog is open are said in the toast.
    if (!asked && error instanceof ApiError && error.body?.reason === 'untrusted-commands') {
      if (await askTrust(error.body)) return startJob(call, true);
      return false;
    }
    toast(error.message, { quiet: error instanceof ApiError && error.refused });
    return false;
  }
}
