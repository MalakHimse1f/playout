// Live by default, in the browser. A change made elsewhere is applied by itself, at a moment the person is not in the
// middle of something; it keeps scroll, focus, the caret and the focused field's words, and a short note says what
// happened.
// The standard is in docs/ARCHITECTURE.md, "Live by default".
//
//   whenCalm(key, fn, since) runs fn now, or as soon as the person is not typing, pressing, selecting or in a dialog.
//                            A later fn with the same key replaces a waiting one.
//   keepPlace(fn)            runs fn (a repaint) and puts scroll positions, focus, the caret and the typed words back
//   updatedNote(by)          the short note after a change from elsewhere
//   connection(state)        'lost' or 'back': says that Playout stopped, and that the page caught up
//   reloadWhenCalm()         takes up a newer Playout: reloads when nothing typed would be lost, keeping the place
//   restorePlace()           after such a reload, scrolls back to where the person was
//   markChanged(box, rows)   rows that are new or changed since the last paint land with the spring

import { dialog, dropBelow, h, modKey, toast } from './ui.js';

// ---------- is the person in the middle of something ----------

const EDITABLE = 'textarea, input:not([type=button]):not([type=submit]):not([type=reset]):not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]):not([type=file]), [contenteditable=""], [contenteditable="true"]';

let pressed = false;
let composing = false;
const typed = new Set(); // fields the person typed in, while they are on the page

export const trackDraft = (field) => { typed.add(field); };

const textOf = (el) => (el.matches?.('[contenteditable]') ? el.textContent : el.value) ?? '';

/**
 * Why a change should wait now, or null. A focused field does not hold a change back (two seconds, section 6): the
 * repaint puts its focus, caret and draft back (keepPlace). Only a word being composed (an input method) waits, as do
 * an open dialog or popover, a press, and a selection.
 */
export function busy() {
  if (typeof document === 'undefined') return null;
  if (document.querySelector('.dlg-scrim:not(.out), .pop:not(.out)')) return 'open'; // before typing: the note says close this
  const active = document.activeElement;
  if (active?.matches?.(EDITABLE) && !active.readOnly && !active.disabled && composing) return 'typing';
  if (pressed) return 'pressing';
  const selection = getSelection?.();
  if (selection && !selection.isCollapsed && selection.rangeCount && document.getElementById('app')?.contains(selection.anchorNode)) return 'selecting';
  return null;
}

/** Text the person typed that is still on the page: a reload would lose it. */
function unsaved() {
  for (const el of typed) {
    if (!el.isConnected) { typed.delete(el); continue; }
    if (textOf(el).trim()) return true;
  }
  return false;
}

// ---------- where the person is: scroll positions and focus ----------

const scrolled = new Set();

/** One step of an element's path: its tag, its first class and its data-k. State classes come later, so they are left out. */
const stepOf = (el) => `${el.tagName}${el.classList[0] ? `.${el.classList[0]}` : ''}${el.dataset?.k ? `[${el.dataset.k}]` : ''}`;

/** The element's place under #app, as [step, index among siblings with the same step]. */
function pathOf(el) {
  const app = document.getElementById('app');
  const path = [];
  for (let node = el; node && node !== app; node = node.parentElement) {
    const parent = node.parentElement;
    if (!parent) return null;
    const step = stepOf(node);
    const same = [...parent.children].filter((c) => stepOf(c) === step);
    path.unshift([step, same.indexOf(node)]);
  }
  return path;
}

function find(path) {
  let node = document.getElementById('app');
  for (const [step, i] of path ?? []) {
    node = [...(node?.children ?? [])].filter((c) => stepOf(c) === step)[i];
    if (!node) return null;
  }
  return node;
}

function placeNow() {
  const kept = [];
  for (const el of scrolled) {
    if (!el.isConnected) { scrolled.delete(el); continue; }
    if (el.scrollTop || el.scrollLeft) kept.push({ el, path: pathOf(el), top: el.scrollTop, left: el.scrollLeft });
  }
  return kept;
}

function putBack(kept) {
  for (const k of kept) {
    const el = k.el.isConnected ? k.el : find(k.path);
    if (!el) continue;
    if (Math.abs(el.scrollTop - k.top) > 1) el.scrollTop = k.top;
    if (Math.abs(el.scrollLeft - k.left) > 1) el.scrollLeft = k.left;
  }
}

// Who a field is, apart from its place.
const IDENTITY = ['id', 'name', 'placeholder', 'aria-label', 'data-k'];

/**
 * The same field after a repaint: the same id, name, placeholder, aria-label and data-k (a row added above could shift
 * the path). A field with none of them is never taken for another one.
 */
const sameField = (a, b) => Boolean(b?.matches?.(EDITABLE)) && IDENTITY.some((n) => a.getAttribute?.(n) != null)
  && IDENTITY.every((n) => a.getAttribute?.(n) === b.getAttribute?.(n));

/**
 * Words a repaint took off the page with the field they were typed in, unless the page still shows them (an answer
 * just saved, a reply just sent): said in a toast, with Copy, so they are not lost.
 */
function keptWords(text) {
  const app = document.getElementById('app');
  const words = text.trim();
  // ponytail: "still shown" is any text on the page that contains the words, so a one-word answer like "Yes" is
  // likely taken as shown; mark saved and sent words if that matters.
  if (app.textContent.includes(words) || [...app.querySelectorAll(EDITABLE)].some((f) => textOf(f).trim() === words)) return;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast('Copied what you typed.', { quiet: true });
    } catch {
      const area = h('textarea.ta', { value: text, readOnly: true, attrs: { rows: 6, 'aria-label': 'What you typed' } });
      setTimeout(() => { area.focus(); area.select(); }, 60);
      dialog({ title: 'What you typed', sub: `This browser would not write to the clipboard. Press ${modKey()} C to copy the selected text.`, body: area, actions: [{ label: 'Done' }] });
    }
  };
  toast(`The field you were typing in closed when the page changed. You wrote: “${words}”`, { ms: 12_000, action: { label: 'Copy', on: copy } });
}

/** Runs a repaint and puts scroll positions, focus, the caret and the focused field's words back where they were. */
export function keepPlace(fn) {
  if (typeof document === 'undefined') return fn();
  const kept = placeNow();
  const page = [scrollX, scrollY];
  const active = document.activeElement;
  const app = document.getElementById('app');
  const focus = active && active !== document.body && app?.contains(active)
    ? { el: active, path: pathOf(active), caret: 'selectionStart' in active ? [active.selectionStart, active.selectionEnd] : null, text: active.matches?.(EDITABLE) ? textOf(active) : null }
    : null;
  try {
    return fn();
  } finally {
    putBack(kept);
    requestAnimationFrame(() => putBack(kept)); // some panes paint their content a frame later
    if (scrollX !== page[0] || scrollY !== page[1]) scrollTo(page[0], page[1]);
    const field = focus?.text != null;
    const next = !focus || focus.el.isConnected ? focus?.el ?? null
      : !field ? find(focus.path)
      : [focus.el.id && document.getElementById(focus.el.id), find(focus.path)].find((el) => sameField(focus.el, el)) ?? null;
    // What the person typed stays: a field drawn again from the record, or replaced by the repaint, gets it back, and
    // the words of a field the repaint removed are shown (keptWords).
    if (field && !next && typed.has(focus.el) && focus.text.trim()) keptWords(focus.text);
    const draft = field && next && textOf(next) !== focus.text;
    if (draft) {
      if (next.matches('[contenteditable]')) next.textContent = focus.text;
      else next.value = focus.text;
      next.dispatchEvent(new Event('input', { bubbles: true })); // the view's own state (a draft, a Send button) follows
    }
    if (next && (next !== focus.el || draft) && next.tabIndex >= 0) {
      if (next !== document.activeElement) next.focus({ preventScroll: true });
      if (focus.caret && 'setSelectionRange' in next) { try { next.setSelectionRange(...focus.caret); } catch { /* not a text field */ } }
    }
  }
}

// ---------- the note ----------

let noteEl = null;
let noteTimer = null;
let noteKind = null;

function note(text, { kind = 'info', ms = 2600 } = {}) {
  if (typeof document === 'undefined') return;
  clearTimeout(noteTimer);
  if (!text) {
    if (noteEl && !noteEl.classList.contains('out')) {
      const el = noteEl;
      el.classList.add('out');
      setTimeout(() => { if (el.classList.contains('out')) el.hidden = true; }, 300);
    }
    noteKind = null;
    return;
  }
  noteEl ??= document.body.appendChild(h('div.live-note', { attrs: { role: 'status', 'aria-live': 'polite' } }));
  const fresh = noteEl.hidden || noteEl.classList.contains('out') || noteEl.textContent !== text;
  noteEl.hidden = false;
  noteEl.classList.remove('out');
  noteEl.classList.toggle('warn', kind === 'warn');
  if (fresh) {
    noteEl.textContent = text;
    noteEl.style.animation = 'none';
    void noteEl.offsetWidth;
    noteEl.style.animation = '';
  }
  dropBelow(noteEl, document.querySelector('.toasts:has(.toast:not(.out))'));
  noteKind = kind;
  if (ms) noteTimer = setTimeout(() => note(null), ms);
}

const byWords = (by) => (by ? `Updated by ${String(by).replace(/^(An?|The) /, (m) => m.toLowerCase())}` : 'Updated');

/** After a change from elsewhere is applied. */
/**
 * A file on screen could not be read (conflict markers, invalid JSON): said until it reads again (section 6). What is
 * on screen, drafts included, stays as it was.
 */
export function problemNote(text) {
  if (text) note(`${String(text).replace(/[.\s]+$/, '')}. What is on screen stays as it was until the file reads again.`, { kind: 'problem', ms: 0 });
  else if (noteKind === 'problem') note(null);
}

export function updatedNote(by) {
  if (noteKind === 'lost' || noteKind === 'back') return; // "Playout is back" already says the page caught up
  note(byWords(by));
}

// No words for an open dialog or popover: a note would sit over it, and the change lands with its own note on close.
const WAIT_WORDS = {
  typing: 'New changes show when you finish the word.', // 'typing' holds only while an input method is composing (PL-060)
  selecting: 'New changes show when you clear the selection.',
};

let lostAt = 0;
/** 'lost': Playout stopped answering. 'back': it answers again and the page caught up. */
export function connection(state) {
  if (state === 'lost') {
    lostAt = Date.now();
    note('Playout is not running. This page catches up when it starts.', { kind: 'lost', ms: 0 });
  } else if (state === 'back' && noteKind === 'lost') {
    note(Date.now() - lostAt > 1000 ? 'Playout is back. This page is up to date.' : null, { kind: 'back', ms: 3200 });
  }
}

// ---------- applying when calm ----------

const waiting = new Map(); // key → fn
let reloadWanted = false;
let pendingSaves = 0;

export function holdReloadForSave() {
  pendingSaves++;
  return () => { pendingSaves--; attempt(); };
}
let retry = null;
let waitingSince = 0;

function attempt() {
  if (!waiting.size && !reloadWanted) { clearInterval(retry); retry = null; return; }
  const busyNow = busy();
  // An open dialog holds a change back two seconds at most (section 6): it lands behind the dialog, which stays.
  const why = busyNow === 'open' && waitingSince && Date.now() - waitingSince > 1500 ? null : busyNow;
  if (!why && waiting.size) {
    const all = [...waiting.values()];
    waiting.clear();
    waitingSince = 0;
    if (noteKind === 'wait') note(null);
    for (const fn of all) { try { fn(); } catch (error) { console.error(error); } }
  }
  if (reloadWanted && !busyNow && !waiting.size && !pendingSaves && !unsaved()) return reload();
  if (why || waiting.size || reloadWanted) {
    retry ??= setInterval(attempt, 250);
    // Say so only when it has waited a moment: a short press or a quick blur needs no note.
    if (why && WAIT_WORDS[why] && waitingSince && Date.now() - waitingSince > 1000 && noteKind !== 'lost') note(WAIT_WORDS[why], { kind: 'wait', ms: 0 });
    if (reloadWanted && !waiting.size && busyNow !== 'open' && (why === 'typing' || unsaved()) && noteKind !== 'lost' && noteKind !== 'wait') {
      note('A newer Playout opens when what you typed is sent or cleared.', { kind: 'wait', ms: 0 });
    }
  }
}

/**
 * Runs `fn` now, or as soon as the person is not in the middle of something. `since`: when the change was heard, so
 * a read in between does not lengthen a dialog's two seconds.
 */
export function whenCalm(key, fn, since = Date.now()) {
  waitingSince = waiting.size ? Math.min(waitingSince, since) : since;
  waiting.set(key, fn);
  attempt();
}

// ---------- a newer Playout ----------

const PLACE = 'playout.place';

/** Takes up a newer build of the app: reloads when nothing would be lost, and comes back to the same place. */
export function reloadWhenCalm() {
  reloadWanted = true;
  attempt();
}

function reload() {
  try {
    sessionStorage.setItem(PLACE, JSON.stringify({ at: Date.now(), where: location.pathname + location.search, page: [scrollX, scrollY], kept: placeNow().map(({ path, top, left }) => ({ path, top, left })) }));
  } catch { /* the place is a convenience: without storage the page still loads */ }
  location.reload();
}

/** After a reload for a newer Playout: scrolls back as the panes fill, for a few seconds at most. */
export function restorePlace() {
  let place = null;
  try { place = JSON.parse(sessionStorage.getItem(PLACE) ?? 'null'); sessionStorage.removeItem(PLACE); } catch { place = null; }
  if (!place || place.where !== location.pathname + location.search || Date.now() - place.at > 30_000) return;
  note('Playout was updated. You are where you were.');
  const left = new Set(place.kept);
  const until = Date.now() + 4000;
  const tick = () => {
    for (const k of [...left]) {
      const el = find(k.path);
      if (el && el.scrollHeight - el.clientHeight >= k.top - 1 && el.scrollWidth - el.clientWidth >= k.left - 1) {
        el.scrollTop = k.top;
        el.scrollLeft = k.left;
        left.delete(k);
      }
    }
    if (place.page && (scrollX !== place.page[0] || scrollY !== place.page[1])) scrollTo(...place.page);
    if (left.size && Date.now() < until) setTimeout(tick, 120);
  };
  tick();
}

// ---------- what changed in a list ----------

const painted = new WeakMap(); // list box → Map(row key → row version)

/**
 * Call after repainting a list: rows (matched by `rows`, keyed by data-k, versioned by data-v) that are new or
 * changed since the last paint get the class `landed`, which springs them in. The first paint marks nothing.
 */
export function markChanged(box, rows) {
  const before = painted.get(box);
  const now = new Map();
  for (const row of box.querySelectorAll(rows)) {
    const key = row.dataset.k;
    if (!key) continue;
    now.set(key, row.dataset.v ?? '');
    if (before && before.get(key) !== (row.dataset.v ?? '')) row.classList.add('landed');
  }
  painted.set(box, now);
}

// ---------- watching the person ----------

if (typeof window !== 'undefined') {
  const soon = () => setTimeout(attempt, 0);
  addEventListener('pointerdown', () => { pressed = true; }, true);
  addEventListener('pointerup', () => { pressed = false; soon(); }, true);
  addEventListener('pointercancel', () => { pressed = false; soon(); }, true);
  addEventListener('blur', () => { pressed = false; });
  addEventListener('focusout', soon, true);
  addEventListener('compositionstart', () => { composing = true; }, true);
  addEventListener('compositionend', () => { composing = false; }, true);
  addEventListener('input', (e) => { if (e.target instanceof Element && e.target.matches(EDITABLE)) typed.add(e.target); }, true);
  addEventListener('scroll', (e) => { if (e.target instanceof Element) scrolled.add(e.target); }, { capture: true, passive: true });
  document.addEventListener('selectionchange', () => { if (waiting.size) attempt(); });
  document.addEventListener('visibilitychange', soon);
}
