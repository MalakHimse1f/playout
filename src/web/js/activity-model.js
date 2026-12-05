// Agent activity (PL-216), what the top bar's activity button and panel show, from the rows the server sends
// (src/server/activity.js). No imports: node tests it as it is.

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

/** Jobs that ended after `seen` (an ISO time): the button's dot until the panel is opened. */
export const unseen = (rows, seen) => (rows ?? []).filter((r) => r.state !== 'running' && r.ended && (!seen || r.ended > seen));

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
    const doing = row.stopping ? 'Stopping' : row.step || 'Starting';
    return { where, doing, time: elapsed(now - Date.parse(row.started)) };
  }
  const outcome = OUTCOME[row.state] ?? row.state;
  return { where, doing: row.state === 'failed' && row.error ? `${outcome}: ${row.error}` : outcome, time: ago(now - Date.parse(row.ended)) };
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
