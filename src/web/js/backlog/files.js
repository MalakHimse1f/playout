// The files of a feature the Backlog step reads: review.json, metrics.json, out/builds.json and the
// exported work orders. Each is fetched when it can exist, kept until the record or the file list moves.

import { api } from '../api.js';

export const REVIEWED_KEY = (p, f) => `playout.bl.reviewed.${p}/${f}`;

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
 * A small cache over one feature's files. `get()` returns { review, builds, metrics, loading, errors };
 * `sync(state)` refreshes what the record or the file list changed, then calls onChange.
 */
export function featureFiles(projectId, featureId, onChange) {
  const data = { review: null, builds: [], metrics: [], loading: false, errors: {}, ready: false };
  const keys = {};
  let alive = true;
  let files = [];

  const url = (path) => api.fileUrl(projectId, featureId, path);
  const has = (path) => files.includes(path);

  // Asking for a file that cannot be there would only leave a 404 in the console.
  const expects = {
    review: (record) => files.some((f) => f.startsWith('compare/') || f.startsWith('shots/'))
      || (record.runs ?? []).some((r) => r.stage === 'review' || r.stage === 'fix')
      || Boolean(recall(REVIEWED_KEY(projectId, featureId))),
    metrics: (record) => (record.runs ?? []).length > 0,
    builds: () => has('out/builds.json'),
  };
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
    get: () => data,
    url,
    has,
    list: () => files,
    sync(state, { force = false } = {}) {
      const record = state.feature?.record;
      if (!record) return;
      files = state.feature.files ?? [];
      const version = `${record.updated}|${files.length}|${(record.runs ?? []).length}`;
      const wanted = Object.keys(PATHS).filter((name) => {
        if (!expects[name](record)) { data[name] = name === 'review' ? null : []; keys[name] = null; return false; }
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

/** The last build report that names an order, newest first. */
export const buildsFor = (builds, orderId) => (Array.isArray(builds) ? builds : []).filter((b) => b.orders?.includes(orderId)).reverse();
