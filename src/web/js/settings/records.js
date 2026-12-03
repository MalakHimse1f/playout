// The project's features as records, fetched once, so a rule change can be tried on real work before it is saved.
// Totals and the ready check come from record.js: nothing is computed here.

import * as R from '/core/record.js';
import { api } from '../api.js';

const LIMIT = 8;
const caches = new Map(); // project id → { key, list, loading }

/** The newest features with their records: [{ id, title, record }], or null while they load. */
export function featureRecords(project, onLoad) {
  const wanted = [...(project.features ?? [])].sort((a, b) => String(b.updated ?? '').localeCompare(String(a.updated ?? ''))).slice(0, LIMIT);
  const key = wanted.map((f) => `${f.id}@${f.updated}`).join();
  let cache = caches.get(project.id);
  if (cache?.key === key) return cache.list;
  const stale = cache?.list ?? null;
  cache = { key, list: stale };
  caches.set(project.id, cache);
  if (!wanted.length) { cache.list = []; return cache.list; }
  Promise.allSettled(wanted.map((f) => api.feature(project.id, f.id).then((r) => ({ id: f.id, title: f.title, record: r.record }))))
    .then((results) => {
      if (caches.get(project.id) !== cache) return;
      cache.list = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
      onLoad();
    });
  return stale;
}

const safe = (fn) => { try { return fn(); } catch { return null; } };

/** For each feature with decisions: slice 1 against the allowance, as these settings would count it. */
export function totalsOn(records, settings) {
  return (records ?? []).filter((f) => f.record.stage?.decisions && !f.record.handoff)
    .map((f) => ({ ...f, totals: safe(() => R.totals(f.record, settings)) }))
    .filter((f) => f.totals);
}

/** Ready-check lines that would start or stop passing under `next`: [{ title, label, pass, detail }]. */
export function readyChanges(records, base, next) {
  const out = [];
  for (const f of records ?? []) {
    if (!f.record.stage?.decisions || f.record.handoff) continue;
    const a = safe(() => R.readyCheck(f.record, base)), b = safe(() => R.readyCheck(f.record, next));
    if (!a || !b) continue;
    for (const line of b) {
      const was = a.find((x) => x.id === line.id);
      if (was && (was.pass !== line.pass || (!line.pass && was.detail !== line.detail))) out.push({ id: f.id, title: f.title, label: line.label, pass: line.pass, detail: line.detail });
    }
  }
  return out;
}
