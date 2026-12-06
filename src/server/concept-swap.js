// The one swap that writes a concept's parts into place (PL-203, PL-209, PL-211): a change, its Undo, and Make a demo
// all move their new parts in through it, all or nothing. Every caller first writes the new parts whole to .next/
// inside the concept's folder, then swap() renames them in. Before the first rename, .next/swap.json names every
// rename it will make; once all are made it says so. If Playout is killed partway, settleSwap puts the concept back
// together the next time Playout starts or writes the concept: wholly old or wholly new.
//
// Two steps never overlap on a concept (PL-397): a change and Make a demo are jobs, and one job runs per feature
// (jobs.js start); Undo is refused while one runs. So a demo is never built from screens a change then replaces.
//
// previous/ holds the revision before the latest change, which Undo puts back. A change makes it; Undo and Make a
// demo clear it (PL-211): a rebuilt demo is the latest step, so the change before it is no longer undone, and Undo can
// never bring back a demo older than the one on screen.
//
// `at(file)` resolves a path inside the concept's folder, refusing one through a link (writeTarget).
import fs from 'node:fs';

import { StoreError, readJson, renamePath, writeJson } from './store.js';

/** The concept's scratch folder for a write: local only (a dot folder, never tracked), never kept. */
export const NEXT = '.next';
/** The marker in .next/ a swap writes before its first rename (PL-209): which moves it makes, and whether all are made. */
const MARKER = 'swap.json';
/** Every part a swap may move. */
const PARTS = ['screens', 'spec.md', 'app', 'concept.json'];
export const RF = { recursive: true, force: true };

export const has = (file) => Boolean(fs.lstatSync(file, { throwIfNoEntry: false }));

// A change moves the new parts in from .next/ and the old ones to .next/previous/; Undo moves previous/'s back in and
// the changed ones to .next/; Make a demo (PL-211) moves the new app/ in from .next/ and the old one to .next/old/.
// Folders are named with forward slashes in the marker.
const KINDS = {
  change: { from: NEXT, aside: `${NEXT}/previous` },
  undo: { from: 'previous', aside: NEXT },
  demo: { from: NEXT, aside: `${NEXT}/old` },
};

/**
 * What the owner calls each kind of swap, for the start-up line and the refusals (PL-407); the kind is the marker's.
 * A swap of no kind Playout writes, or whose marker is not there to say, is named as any of them.
 */
const STEPS = { change: 'change', undo: 'Undo', demo: 'Make a demo' };
export const stepName = (kind) => (Object.hasOwn(STEPS, kind) ? STEPS[kind] : 'change, Undo or Make a demo');

/** The kind of swap a marker names, or null when it names none Playout writes or cannot be read. */
function markerKind(at) {
  try {
    const kind = readJson(at(`${NEXT}/${MARKER}`), null)?.kind;
    return Object.hasOwn(KINDS, kind) ? kind : null;
  } catch { return null; }
}

/** The renames a swap makes, in order: for each part, the one there goes aside, then the one in `from` comes in. */
function planSwap(at, kind, parts) {
  const { from, aside } = KINDS[kind];
  return parts.flatMap((part) => [
    ...(has(at(part)) ? [[part, `${aside}/${part}`]] : []),
    ...(has(at(`${from}/${part}`)) ? [[`${from}/${part}`, part]] : []),
  ]);
}

/** A marker as a swap wrote it, or null: only the renames a swap of its kind makes, between the concept's own parts. */
function readMarker(at) {
  let marker;
  try { marker = readJson(at(`${NEXT}/${MARKER}`), null); } catch { return null; } // cut short or not JSON
  const kind = Object.hasOwn(KINDS, marker?.kind) ? KINDS[marker.kind] : null; // not __proto__, constructor and the like
  if (!kind || !Array.isArray(marker.moves) || !['moving', 'swapped'].includes(marker.state)) return null;
  const allowed = (a, b) => PARTS.some((part) => (a === part && b === `${kind.aside}/${part}`) || (a === `${kind.from}/${part}` && b === part));
  return marker.moves.every((m) => Array.isArray(m) && m.length === 2 && allowed(...m)) ? marker : null;
}

/**
 * Whether a rename of the swap has been made: its source is gone, or its destination is there. Each `from` part and
 * each `aside` part is moved by one rename only, and the renames are made in order, so the first one that has not
 * been made is where the swap stopped.
 */
const made = (at, [a, b]) => !has(at(a)) || has(at(b));

/** Moves back the first `count` renames, last first. Throws when the disk refuses one: the marker stays for later. */
function moveBack(at, moves, count) {
  for (const [a, b] of moves.slice(0, count).reverse()) renamePath(at(b), at(a));
}

/**
 * After every rename is made: the revision before becomes previous/ (a change), or previous/ goes (Undo, and Make a
 * demo: PL-211), and .next/ goes.
 */
function finish(at, kind) {
  if (kind === 'change') {
    // If the revision before cannot become previous/, there is no Undo rather than a stale one.
    if (has(at(`${NEXT}/previous`))) {
      fs.rmSync(at('previous'), RF);
      try { renamePath(at(`${NEXT}/previous`), at('previous')); } catch { fs.rmSync(at('previous'), RF); }
    }
  } else fs.rmSync(at('previous'), RF);
  fs.rmSync(at(NEXT), RF); // the marker goes last, with .next/
}

/**
 * The one swap (PL-203, PL-209): all of `parts` move in from where `kind` keeps them, by rename, all or nothing. A
 * rename that fails moves back what was moved, last first, and throws. If Playout is killed, or a move back fails too,
 * the marker stays (the error says `unsettled`), and settleSwap puts the concept back together later.
 */
export function swap(at, kind, parts) {
  const moves = planSwap(at, kind, parts);
  const marker = at(`${NEXT}/${MARKER}`);
  writeJson(marker, { kind, moves, state: 'moving' });
  let count = 0;
  try {
    for (const [a, b] of moves) { renamePath(at(a), at(b)); count += 1; }
  } catch (error) {
    try {
      moveBack(at, moves, count);
      fs.rmSync(at(NEXT), RF);
    } catch { error.unsettled = true; }
    throw error;
  }
  // Every rename is made, so the write is in from here on and is never reported as failed. A marker that cannot say
  // so stays "moving" with .next/: settleSwap reads every rename as made on disk and finishes the swap.
  try { writeJson(marker, { kind, moves, state: 'swapped' }); } catch { return; }
  try { finish(at, kind); } catch { /* the swap is made: settleSwap finishes it */ }
}

/**
 * Puts back together a concept whose swap was interrupted (PL-209), from the marker it wrote: when every rename was
 * made, the swap is finished (the new revision stays); otherwise the renames made are moved back (the revision before
 * stays). A .next/ with no marker never reached its first rename and is removed. Returns { outcome, step }: outcome
 * 'finished', 'rolled back' or 'cleared', and step the marker's kind (change, undo or demo; null when no marker says,
 * PL-407); or null when there was nothing to do. Throws, carrying the same `step`: a StoreError, touching nothing,
 * when the marker is not one a swap writes, or the disk's error when it refuses a rename, keeping the marker.
 */
export function settleSwap(at) {
  if (!has(at(NEXT))) return null;
  if (!has(at(`${NEXT}/${MARKER}`))) { fs.rmSync(at(NEXT), RF); return { outcome: 'cleared', step: null }; }
  const marker = readMarker(at);
  if (!marker) {
    const step = markerKind(at);
    throw Object.assign(new StoreError(409, `An interrupted ${stepName(step)} left ${NEXT}/${MARKER} in a form Playout does not write, so it was left as it is.`), { step });
  }
  const step = marker.kind;
  try {
    const stopped = marker.moves.findIndex((m) => !made(at, m));
    if (marker.state === 'swapped' || stopped < 0) { finish(at, step); return { outcome: 'finished', step }; }
    moveBack(at, marker.moves, stopped);
    fs.rmSync(at(NEXT), RF);
    return { outcome: 'rolled back', step };
  } catch (error) {
    throw Object.assign(error, { step }); // the disk refused: the marker stays, and still names the step
  }
}

/**
 * Starts a write, once settleSwap has settled a swap interrupted earlier: makes .next/ and copies the `parts` that are
 * there into it, so the caller rewrites only what it changes there and swap() moves whole parts in.
 */
export function stageParts(at, parts) {
  fs.mkdirSync(at(NEXT));
  // An exclusive copy: a link put into .next/ meanwhile is not written through. COPYFILE_EXCL alone is not enough:
  // with force (cpSync's default) a folder's copy opens a file already there and writes through a hard link.
  const exclusive = { recursive: true, force: false, errorOnExist: true, mode: fs.constants.COPYFILE_EXCL };
  for (const part of parts) if (has(at(part))) fs.cpSync(at(part), at(`${NEXT}/${part}`), exclusive);
}
