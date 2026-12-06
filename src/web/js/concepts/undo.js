// PL-202: Undo for a concept change, in one place. Whether a change can still be undone comes from the server's
// previous/ folder only: each concept in GET …/concepts says which change its Undo puts back ({ job, change, at },
// src/server/concepts.js lastChange), and the canvas hands every reply here. The toast and the change's entry in Ask
// both ask canUndo and both press undoChange, which names the change's job; the server refuses an Undo that is no
// longer the latest change. Undo stays offered until another change lands or it is pressed.
import { request } from '../api.js';
import { toast } from '../ui.js';

const enc = encodeURIComponent;
const latest = new Map();   // "project/feature/n" → the change Undo puts back, or null
const undone = new Set();   // jobs undone in this visit, so their entries say so
const watchers = new Set(); // called with { p, f, n? } whenever what can be undone changes
let inAsk = null;           // "project/feature/n" whose Undo Ask's panel shows now

const keyOf = (p, f, n) => `${p}/${f}/${n}`;
const tell = (what) => { for (const fn of watchers) fn(what); };

/** The concepts as the server read them: each concept's `undo` says which change its Undo puts back. */
export function noteConcepts(p, f, concepts) {
  for (const c of concepts ?? []) latest.set(keyOf(p, f, c.n), c.undo ?? null);
  tell({ p, f });
}

/** The change concept n's Undo puts back: { job, change, at }, or null when there is none. */
export const lastChange = (p, f, n) => latest.get(keyOf(p, f, n)) ?? null;

/** Whether the change run as `job` is still the latest on concept n, so Undo can put it back. */
export function canUndo(p, f, n, job) {
  const last = lastChange(p, f, n);
  return Boolean(last) && last.job === (job ?? null);
}

export const wasUndone = (job) => Boolean(job) && undone.has(job);

/** Ask says whose Undo its panel shows now (no n: none). The toast then leaves Undo to it: one Undo on screen. */
export function showingUndo(p, f, n) {
  inAsk = n == null ? null : keyOf(p, f, n);
}

/** Whether Ask's panel shows concept n's Undo now. */
export const undoShown = (p, f, n) => inAsk === keyOf(p, f, n);

/** Calls `fn({ p, f, n? })` when what can be undone changes; returns the way to stop. */
export function watchUndo(fn) {
  watchers.add(fn);
  return () => watchers.delete(fn);
}

/** Undoes the change run as `job` on concept n, named `name` in what it says. A refusal is said, and read again. */
export async function undoChange(p, f, n, job, name) {
  try {
    await request('POST', `/api/projects/${enc(p)}/features/${enc(f)}/concepts/${enc(n)}/undo`, { job: job ?? null });
    if (job) undone.add(job);
    latest.set(keyOf(p, f, n), null);
    toast(`${name} is back as it was.`);
  } catch (error) {
    toast(error.message);
  }
  tell({ p, f, n: Number(n) }); // the canvas reads the concepts again either way
}
