// Agent activity (PL-216, PL-229), what the top bar's one activity control and its panel show, from the rows the
// server sends (src/server/activity.js). It imports only what node loads as it is, so node tests it as it is.

import { waitingLine } from './backlog/progress.js';

const RECENT = 10;
const RECENT_MS = 60 * 60 * 1000;

/** Running first, oldest first; then the ones that ended in the last hour, newest first, at most RECENT. */
export function ordered(rows, now = Date.now()) {
  const running = rows.filter((r) => r.state === 'running').sort((a, b) => a.started.localeCompare(b.started));
  const ended = rows
    .filter((r) => r.state !== 'running' && r.ended && now - Date.parse(r.ended) <= RECENT_MS)
    .sort((a, b) => b.ended.localeCompare(a.ended))
    .slice(0, RECENT);
  return [...running, ...ended];
}

/**
 * Folds what the event stream said into the list: `{ jobs }` is the whole list (when a page connects), `{ job }` one
 * job that started, moved on or ended.
 */
export function merge(rows, data, now = Date.now()) {
  if (Array.isArray(data?.jobs)) return ordered(data.jobs, now);
  const job = data?.job;
  if (!job?.id) return rows ?? [];
  return ordered([...(rows ?? []).filter((r) => r.id !== job.id), job], now);
}

/**
 * Jobs that ended after `seen` (an ISO time): the control's dot until the panel is opened. `watched` are the ids of
 * jobs whose ending was watched on their own page: those are not news (PL-229).
 */
export const unseen = (rows, seen, watched = []) => (rows ?? []).filter((r) => r.state !== 'running' && r.ended && (!seen || r.ended > seen) && !watched.includes(r.id));

/**
 * The job the top bar's control names (PL-229): the open feature's own job (`here.job`, its id) first, even when it
 * failed or stopped (a job done gives way to one that runs), then a running one of the open feature, of the open project, then the oldest running anywhere. `count`: how many
 * run. `row` is null when none does and the feature has no job of its own: the control is a quiet icon then.
 */
export function headline(rows, here = {}) {
  const list = rows ?? [];
  const running = list.filter((r) => r.state === 'running');
  const mine = here.job ? list.find((r) => r.id === here.job) : null;
  const row = (mine && !(mine.state === 'done' && running.length) ? mine : null)
    ?? running.find((r) => here.feature && r.project === here.project && r.feature === here.feature)
    ?? running.find((r) => here.project && r.project === here.project)
    ?? running[0]
    ?? null;
  return { row, count: running.length };
}

/**
 * Where Stop goes for a row: a build of a backlog item from the phone to its own stop, confirmed (the owner may call it
 * without the key); any other job to its job.
 */
export function stopRoute(row) {
  if (row.kind === 'backlog-build') return { url: `/api/builds/${encodeURIComponent(String(row.id).replace(/^backlog-build-/, ''))}/stop`, body: { confirm: true } };
  return { url: `/api/jobs/${encodeURIComponent(row.id)}/stop`, body: {} };
}

/** "40s", "3m 05s", "1h 12m". */
export function elapsed(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

/** "just now", "4 min ago", "1 h ago". */
export function ago(ms) {
  const m = Math.floor(Math.max(0, ms) / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  return `${Math.floor(m / 60)} h ago`;
}

const OUTCOME = { done: 'Done', failed: 'Failed', stopped: 'Stopped' };

/** What a row's second line says: project / feature, then what it is doing and for how long, or how it ended. */
export function rowWords(row, now = Date.now()) {
  const where = [row.projectName || row.project, row.feature].filter(Boolean).join(' / ');
  if (row.state === 'running') {
    // never "Starting" all through: the agent it runs on, else that it works (PL-229)
    const doing = row.stopping ? 'Stopping' : row.step || (row.agent ? `Working with ${row.agent}` : 'Working');
    return { where, doing, time: elapsed(now - Date.parse(row.started)) };
  }
  const outcome = OUTCOME[row.state] ?? row.state;
  // A run that waits for people says what for, and what to do about it here (PL-370).
  const doing = row.state === 'failed' && row.error ? `${outcome}: ${row.error}` : row.state === 'done' && row.waiting ? waitingLine(row.waiting) : outcome;
  return { where, doing, time: ago(now - Date.parse(row.ended)) };
}

/**
 * What to say aloud when the list changes from `before` to `rows`: each job that was running and has ended, by name
 * and outcome ("Drawing concepts: Done."). A list a page opens with (no `before`) is not news.
 */
export function announcement(before, rows) {
  if (!before) return '';
  const wasRunning = new Set(before.filter((r) => r.state === 'running').map((r) => r.id));
  return (rows ?? [])
    .filter((r) => r.state !== 'running' && wasRunning.has(r.id))
    .map((r) => `${r.label}: ${rowWords(r).doing}.`)
    .join(' ');
}

/** A route the panel may go to: a page of this Playout, never another site. */
export const insidePlayout = (route) => typeof route === 'string' && /^\/(?![/\\])[^\\\s:]*$/.test(route) && !route.split('/').includes('..');
