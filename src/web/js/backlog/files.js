// The files of a feature the Backlog step reads: review.json, metrics.json, out/builds.json and the
// exported work orders. Each is fetched when it can exist, kept until the record or the file list moves.

import { inSlice } from '/core/sizing.js';
import { sliceReview } from '/core/verdicts.js';
import { api } from '../api.js';

export const remember = (key, value) => {
  try { value == null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(value)); } catch { /* a private window */ }
};
export const recall = (key) => {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
};

const list = (value) => (Array.isArray(value) ? value : []);
const rows = (value) => list(value).filter((row) => row && typeof row === 'object');
const part = (value) => (value && typeof value === 'object' ? { ...value, list: rows(value.list).map((row) => ({ ...row, files: list(row.files) })) } : null);

/** review.json as the Review view relies on it. A file of another shape is refused, odd fields are tidied. */
export function tidyReview(value) {
  if (value == null) return null;
  if (typeof value !== 'object' || !Array.isArray(value.checks)) throw new Error('review.json is not in the shape a review writes. Run the review again.');
  const agent = value.review;
  return {
    ...value,
    checks: rows(value.checks).map((c) => ({ ...c, output: typeof c.output === 'string' ? c.output : '' })),
    parts: part(value.parts),
    shots: part(value.shots),
    review: !agent ? null : agent.error ? agent : { ...agent, findings: rows(agent.findings), notes: [].concat(agent.notes ?? []).filter(Boolean).map(String) },
    fix: value.fix ? { ...value.fix, findings: rows(value.fix.findings) } : null,
    before: value.before ? { ...value.before, checks: rows(value.before.checks) } : null,
  };
}

async function read(url, kind) {
  let res;
  try {
    res = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
  } catch {
    throw new Error('Playout is not answering. Check that it is still running.');
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`The server answered ${res.status} for a file of this feature.`);
  if (kind !== 'json') return res.text();
  try {
    return await res.json();
  } catch {
    throw new Error('A file of this feature is not valid JSON.');
  }
}

/**
 * A small cache over one feature's files. `get()` returns { review, earlier, builds, metrics, loading, errors };
 * `sync(state)` refreshes what the record or the file list changed, then calls onChange.
 * `review` is the current slice's review only (core/verdicts.js, sliceReview): an earlier slice's review.json stays on
 * disk when the next round starts, and is `earlier` then, kept as history (PL-258).
 */
export function featureFiles(projectId, featureId, onChange) {
  const data = { review: null, builds: [], metrics: [], loading: false, errors: {}, ready: false };
  const keys = {};
  let alive = true;
  let files = [];
  let record = null;

  const url = (path) => api.fileUrl(projectId, featureId, path);
  const has = (path) => files.includes(path);

  const PATHS = { review: 'review.json', metrics: 'metrics.json', builds: 'out/builds.json' };

  async function load(name, version) {
    keys[name] = version;
    try {
      const raw = await read(url(PATHS[name]), 'json');
      const value = name === 'review' ? tidyReview(raw) : raw;
      if (!alive || keys[name] !== version) return;
      data[name] = value ?? (name === 'review' ? null : []);
      delete data.errors[name];
    } catch (error) {
      if (!alive || keys[name] !== version) return;
      data[name] = name === 'review' ? null : [];
      data.errors[name] = error.message;
    }
  }

  return {
    get: () => {
      const review = sliceReview(record, data.review);
      return { ...data, review, earlier: review ? null : data.review };
    },
    url,
    has,
    list: () => files,
    sync(state, { force = false } = {}) {
      if (!state.feature?.record) return;
      record = state.feature.record;
      files = state.feature.files ?? [];
      const version = `${record.updated}|${files.length}|${(record.runs ?? []).length}`;
      // Only what the feature lists is asked for: a file that is not there would leave a 404 in the console.
      const wanted = Object.keys(PATHS).filter((name) => {
        if (!has(PATHS[name])) { data[name] = name === 'review' ? null : []; keys[name] = null; return false; }
        return force || keys[name] !== version;
      });
      if (!wanted.length) { if (!data.ready) { data.ready = true; onChange(); } return; }
      data.loading = true;
      Promise.all(wanted.map((name) => load(name, version))).then(() => {
        if (!alive) return;
        data.loading = false;
        data.ready = true;
        onChange();
      });
    },
    text: (path) => read(url(path), 'text'),
    dispose() { alive = false; },
  };
}

/**
 * The current slice's build reports that name an order, newest first: an earlier slice's order of the same id is not
 * this one (core/sizing.js, inSlice).
 */
export const buildsFor = (builds, orderId, record) => (Array.isArray(builds) ? builds : []).filter((b) => b.orders?.includes(orderId) && inSlice(record, b.at)).reverse();
