// Notes for the spec, and changes to the drawing asked of an agent. Pure ESM: the server and the browser share it.
//
// A request is a person's words about a screen or a part, sent to an agent:
//   { id, on: { kind: 'screen', ref }, pin, text, by, seat, at, state, reply?, answered?, note?, issue? }
//   state: 'waiting' (not picked up yet) · 'working' · 'drawn' (the drawing changed) · 'noted' (it cannot be drawn,
//   so it went into the spec as a note) · 'failed' (the agent could not finish; it can be sent again)
// A note is something the drawing cannot show, in the person's words. It needs no backing and blocks nothing:
//   { id, on: { kind: 'screen', ref }, pin?, text, by, seat, at, request? }
// `pin` is the comment pin's: { x, y, label, target, state, part?, n? }. A pin with a part is about that part.

import { Refused } from './refused.js';

export const NOTE_CHARS = 1000;
export const REQUEST_STATES = ['waiting', 'working', 'drawn', 'noted', 'failed'];

export class NoteRefused extends Refused {}
const refuse = (message) => { throw new NoteRefused(message); };
// A note is kept as written (PL-114); spaces only are no note.
const text = (value, what) => {
  const clean = typeof value === 'string' ? value : '';
  if (!clean.trim()) refuse(`${what} cannot be empty.`);
  if (clean.length > NOTE_CHARS) refuse(`${what} is longer than ${NOTE_CHARS} characters. Say it in fewer words.`);
  return clean;
};

export const notesOf = (record) => record.notes ?? [];
export const requestsOf = (record) => record.requests ?? [];

const nextId = (list, prefix) => {
  let n = list.length + 1;
  while (list.some((x) => x.id === `${prefix}${n}`)) n++;
  return `${prefix}${n}`;
};

function change(record, who, op, args, mutate) {
  const next = structuredClone(record);
  next.notes ??= [];
  next.requests ??= [];
  mutate(next);
  next.updated = who.at;
  return { record: next, log: { at: who.at, by: who.by, seat: who.seat, op, args } };
}

/** The screen and part a note or a request is about, checked against the drawing. */
function placeOf(record, on, pin) {
  const layout = record.stage.layout;
  if (!layout) refuse('Lay out the slice before adding to it.');
  if (on?.kind !== 'screen' || !layout.screens.some((s) => s.id === on.ref)) refuse('Choose a screen of this layout.');
  if (pin !== undefined && (typeof pin !== 'object' || pin === null || Array.isArray(pin))) refuse('A pin is an object.');
  if (pin?.part !== undefined && !layout.parts.some((p) => p.id === pin.part)) refuse('Choose a part of this layout.');
  return { on: { kind: 'screen', ref: on.ref }, ...(pin ? { pin: tidyPin(pin) } : {}) };
}

const unit = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.5);
function tidyPin(pin) {
  const out = { x: unit(pin.x), y: unit(pin.y), label: typeof pin.label === 'string' ? pin.label.slice(0, 120) : 'Whole screen' };
  for (const key of ['target', 'state', 'part']) if (typeof pin[key] === 'string') out[key] = pin[key];
  if (Number.isInteger(pin.n) && pin.n >= 0) out.n = pin.n;
  return out;
}

const notHandedOff = (record) => {
  if (record.handoff) refuse('The slice is handed off. Take it back before changing what it says.');
};

// ---------- notes ----------

/** "Add this to the spec": the person's words, kept as they wrote them. */
export function addNote(record, { on, pin, text: words }, who) {
  notHandedOff(record);
  const place = placeOf(record, on, pin);
  const clean = text(words, 'A note');
  const id = nextId(notesOf(record), 'n');
  return change(record, who, 'addNote', { id, on: place.on }, (next) => {
    next.notes.push({ id, ...place, text: clean, by: who.by, seat: who.seat, at: who.at });
  });
}

export function editNote(record, id, words, who) {
  notHandedOff(record);
  if (!notesOf(record).some((n) => n.id === id)) refuse('That note is gone.');
  const clean = text(words, 'A note');
  return change(record, who, 'editNote', { id }, (next) => {
    const note = next.notes.find((n) => n.id === id);
    note.text = clean;
    note.edited = { by: who.by, at: who.at };
  });
}

export function removeNote(record, id, who) {
  notHandedOff(record);
  if (!notesOf(record).some((n) => n.id === id)) refuse('That note is gone.');
  return change(record, who, 'removeNote', { id }, (next) => {
    next.notes = next.notes.filter((n) => n.id !== id);
    for (const r of next.requests) if (r.note === id) delete r.note;
  });
}

// ---------- requests to an agent ----------

/** A change to the drawing, in the person's words, waiting for an agent. `issue`: the measured issue it is about. */
export function askAgent(record, { on, pin, text: words, issue }, who) {
  notHandedOff(record);
  const place = placeOf(record, on, pin);
  const clean = text(words, 'A comment');
  const id = nextId(requestsOf(record), 'r');
  return change(record, who, 'askAgent', { id, on: place.on }, (next) => {
    next.requests.push({ id, ...place, text: clean, by: who.by, seat: who.seat, at: who.at, state: 'waiting', ...(typeof issue === 'string' ? { issue } : {}) });
  });
}

/** A failed request goes back in line. */
export function askAgain(record, id, who) {
  notHandedOff(record);
  const found = requestsOf(record).find((r) => r.id === id);
  if (!found) refuse('That comment is gone.');
  if (found.state !== 'failed') refuse('Only a comment the agent could not finish can be sent again.');
  return change(record, who, 'askAgain', { id }, (next) => {
    const r = next.requests.find((x) => x.id === id);
    r.state = 'waiting';
    delete r.reply;
    delete r.answered;
  });
}

/** Takes back a request that is not being worked on, or clears one that is answered. */
export function dropRequest(record, id, who) {
  const found = requestsOf(record).find((r) => r.id === id);
  if (!found) refuse('That comment is gone.');
  if (found.state === 'working') refuse('The agent is working on it. Wait for its answer.');
  return change(record, who, 'dropRequest', { id }, (next) => {
    next.requests = next.requests.filter((r) => r.id !== id);
  });
}

export const waiting = (record) => requestsOf(record).filter((r) => r.state === 'waiting');
export const working = (record) => requestsOf(record).filter((r) => r.state === 'working');

/** The agent picks up every waiting request. */
export function startRequests(record, ids, who) {
  return change(record, who, 'startRedraw', { requests: ids }, (next) => {
    for (const r of next.requests) if (ids.includes(r.id) && r.state === 'waiting') r.state = 'working';
  });
}

export function failRequests(record, ids, why, who) {
  return change(record, who, 'redrawFailed', { requests: ids }, (next) => {
    for (const r of next.requests) {
      if (!ids.includes(r.id) || r.state !== 'working') continue;
      r.state = 'failed';
      r.reply = why;
      r.answered = who.at;
    }
  });
}

/**
 * The layout with an agent's changed screens and parts in place. Screens are replaced whole; parts are added or
 * replaced by id. No part leaves the list: a wireframe names parts in more ways than `id` (a row's `act`, for one).
 */
export function mergeLayout(layout, { screens = [], parts = [] }) {
  const byId = new Map(screens.map((s) => [s.id, s]));
  const merged = { ...layout, screens: layout.screens.map((s) => byId.get(s.id) ?? s) };
  const partById = new Map(layout.parts.map((p) => [p.id, p]));
  for (const p of parts) partById.set(p.id, p);
  merged.parts = [...partById.values()];
  return merged;
}

/**
 * Applies an agent's answer: the changed screens, a reply to each request, and a note for each one it could not draw.
 * `answers`: [{ request, outcome: 'drawn' | 'spec', reply }].
 */
export function answerRequests(record, { screens = [], parts = [], answers }, who) {
  const layout = record.stage.layout;
  if (!layout) refuse('There is no layout to change.');
  const ids = answers.map((a) => a.request);
  return change(record, who, 'redraw', { requests: ids, screens: screens.map((s) => s.id) }, (next) => {
    if (screens.length || parts.length) {
      const merged = mergeLayout(next.stage.layout, { screens, parts });
      next.stage.layout = { ...merged, ...(merged.studio ? { studio: { ...merged.studio } } : {}) };
      if (next.stage.layout.studio) delete next.stage.layout.studio.check;
    }
    for (const answer of answers) {
      const r = next.requests.find((x) => x.id === answer.request);
      if (!r || r.state !== 'working') continue;
      r.reply = answer.reply.trim();
      r.answered = who.at;
      if (answer.outcome === 'spec') {
        const id = nextId(next.notes, 'n');
        next.notes.push({ id, on: r.on, ...(r.pin ? { pin: r.pin } : {}), text: r.text, by: r.by, seat: r.seat, at: who.at, request: r.id });
        r.state = 'noted';
        r.note = id;
      } else r.state = 'drawn';
    }
  });
}

// ---------- where a note reaches ----------

const screenName = (record, id) => record.stage.layout?.screens.find((s) => s.id === id)?.name ?? id;
const partName = (record, id) => record.stage.layout?.parts.find((p) => p.id === id)?.name ?? id;

/** Where a note or request is, in words: "Today, Add habit button". */
export function placeWords(record, item) {
  const screen = screenName(record, item.on.ref);
  return item.pin?.part ? `${screen}, ${partName(record, item.pin.part)}` : screen;
}

/**
 * The notes a work order carries: a note on a part goes to the orders that build that part; a note on a whole
 * screen to the orders that build that screen. No other order carries it.
 */
export function orderNotes(record, order) {
  const parts = new Set(order?.parts ?? []);
  const screens = new Set(order?.screens ?? []);
  return notesOf(record).filter((n) => (n.pin?.part ? parts.has(n.pin.part) : screens.has(n.on.ref)));
}

/** One line of the spec for a note. */
export const noteLine = (record, note) => `${placeWords(record, note)}: ${note.text} (${note.by})`;

// ---------- other arrangements of a screen ----------
// A person asks an agent for a few other arrangements of one screen, to compare beside the current drawing. None
// replaces the drawing. One per screen; asking again replaces it:
//   { screen, from, pin: { target, state }, by, seat, at, state: 'working' | 'ready' | 'failed', versions?, reply? }
//   from: screenKey of the screen as drawn when asked. versions: [{ name, why, screen, parts? }]: the screen drawn
//   whole, its id kept; parts it adds.

export const ARRANGEMENTS = { min: 2, max: 3 };
export const arrangementsOf = (record) => record.arrangements ?? [];
export const arrangementFor = (record, screen) => arrangementsOf(record).find((a) => a.screen === screen) ?? null;

/** A short hash of a screen as drawn (FNV-1a over its JSON), so alternatives can tell they were drawn for an earlier one. */
export function screenKey(screen) {
  let hash = 0x811c9dc5;
  for (const ch of JSON.stringify(screen ?? null)) hash = Math.imul(hash ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  return hash.toString(16);
}

/** Whether a screen's alternatives were drawn for an earlier drawing of it. */
export const arrangementStale = (record, found) =>
  screenKey(record.stage.layout?.screens.find((s) => s.id === found.screen)) !== found.from;

/** The record's alternatives without those of screens the layout no longer has. */
const kept = (next) => arrangementsOf(next).filter((a) => next.stage.layout?.screens.some((s) => s.id === a.screen));

export function askArrangements(record, { screen, target, state }, who) {
  notHandedOff(record);
  placeOf(record, { kind: 'screen', ref: screen });
  const pin = typeof target === 'string' && typeof state === 'string' ? { target, state } : {};
  const from = screenKey(record.stage.layout.screens.find((s) => s.id === screen));
  return change(record, who, 'askArrangements', { screen }, (next) => {
    next.arrangements = [...kept(next).filter((a) => a.screen !== screen),
      { screen, from, pin, by: who.by, seat: who.seat, at: who.at, state: 'working' }];
  });
}

function endArrangements(record, screen, who, op, done) {
  return change(record, who, op, { screen }, (next) => {
    next.arrangements = kept(next);
    const found = arrangementFor(next, screen);
    if (found?.state === 'working') done(found);
  });
}

export const answerArrangements = (record, screen, versions, who) =>
  endArrangements(record, screen, who, 'arranged', (a) => { a.state = 'ready'; a.versions = versions; a.answered = who.at; });

export const failArrangements = (record, screen, why, who) =>
  endArrangements(record, screen, who, 'arrangeFailed', (a) => { a.state = 'failed'; a.reply = why; a.answered = who.at; });

/** Clears the alternatives of a screen. The drawing stays as it is. */
export function dropArrangements(record, screen, who) {
  notHandedOff(record);
  if (!arrangementFor(record, screen)) refuse('Those alternatives are gone.');
  return change(record, who, 'dropArrangements', { screen }, (next) => {
    next.arrangements = kept(next).filter((a) => a.screen !== screen);
  });
}
