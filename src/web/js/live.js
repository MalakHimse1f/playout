// Live by default, in the browser. A change made elsewhere is applied by itself, at a moment the person is not in the
// middle of something; it keeps scroll, focus, the caret and the words typed in any field, and a short note says what
// happened.
// The standard is in docs/ARCHITECTURE.md, "Live by default".
//
//   whenCalm(key, fn, since) runs fn now, or as soon as the person is not typing, pressing, selecting or in a dialog.
//                            A later fn with the same key replaces a waiting one.
//   keepPlace(fn)            runs fn (a repaint) and puts scroll positions, focus, the caret and the typed words back;
//                            while a word is being composed (an input method) it runs once the word is finished
//   keepWords(fn)            the same for focus, the caret and the typed words only, for a view that keeps its own scroll
//   updatedNote(by)          the short note after a change from elsewhere
//   connection(state)        'lost' or 'back': says that Playout stopped, and that the page caught up
//   reloadWhenCalm()         takes up a newer Playout: reloads when nothing typed would be lost, keeping the place
//   restorePlace()           after such a reload, scrolls back to where the person was
//   markChanged(box, rows)   rows that are new or changed since the last paint land with the spring

import { dialog, h, modKey, stack, toast } from './ui.js';

// ---------- is the person in the middle of something ----------

const EDITABLE = 'textarea, input:not([type=button]):not([type=submit]):not([type=reset]):not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]):not([type=file]), [contenteditable=""], [contenteditable="true"]';

let pressed = false;
let composing = false;
const typed = new Set(); // fields the person typed in, while they are on the page
// Fields with words the person typed that no paint has drawn yet: typed in, or given their words back by a repaint.
const edited = new WeakSet();
const settled = new WeakSet(); // fields gone whose words a repaint inside another one already gave back or showed
let restoring = false; // the input event a repaint sends when it puts words back is not the person typing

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

/** The page's words outside the fields, a space between texts and spaces folded: what a person can read on it. */
function pageText() {
  const app = document.getElementById('app');
  if (!app) return '';
  let text = '';
  if (typeof document.createTreeWalker === 'function') {
    const walk = document.createTreeWalker(app, 4); // NodeFilter.SHOW_TEXT
    for (let node = walk.nextNode(); node; node = walk.nextNode()) if (!node.parentElement?.closest?.('textarea, script, style')) text += ` ${node.data}`;
  } else text = app.textContent ?? '';
  return text.replace(/\s+/g, ' ');
}

/** How many times the page shows the words as words of their own: "Yes" is not in "Yesterday", nor "Mon" in "Monday". */
function timesShown(text, words) {
  const needle = words.replace(/\s+/g, ' ').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.match(new RegExp(`(?<![\\p{L}\\p{N}_])${needle}(?![\\p{L}\\p{N}_])`, 'gu'))?.length ?? 0;
}

let keptList = []; // the words of fields gone, shown until the person dismisses them
let keptToast = null;

/**
 * Words a repaint took off the page with the field they were typed in, unless the repaint itself put them on the page
 * (an answer just saved, a reply just sent): said in a toast that stays until it is dismissed, with Copy, so they are
 * not lost. A later toast shows beside it, and the words of several fields gather in the one toast.
 */
function keptWords(list) {
  if (!keptToast?.isConnected) keptList = [];
  const fresh = list.map((t) => t.trim()).filter((t) => t && !keptList.includes(t));
  if (!fresh.length) return;
  keptList = [...keptList, ...fresh];
  const text = keptList.join('\n\n');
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
  const quoted = keptList.map((t) => `“${t}”`).join(' ');
  keptToast?.remove();
  keptToast = toast(`${keptList.length === 1 ? 'The field you were typing in' : 'The fields you were typing in'} closed when the page changed. You wrote: ${quoted}`,
    { keep: true, action: { label: 'Copy', on: copy }, onDismiss: () => { keptList = []; keptToast = null; } });
}

// A word being composed (an input method) in a field on the page: drawing the field again would lose it.
const wordInProgress = () => composing && Boolean(document.activeElement?.matches?.(EDITABLE))
  && Boolean(document.getElementById('app')?.contains?.(document.activeElement));
const afterWord = []; // repaints waiting for that word

/**
 * Runs a repaint and puts scroll positions, focus, the caret and the typed words back where they were. Every live
 * change, save and job update repaints through here, so while a word is being composed in a field on the page the
 * repaint waits until the word is finished.
 */
export function keepPlace(fn) {
  if (typeof document === 'undefined') return fn();
  if (wordInProgress()) { afterWord.push(fn); return undefined; }
  const kept = placeNow();
  const page = [scrollX, scrollY];
  try {
    return keepWords(fn);
  } finally {
    putBack(kept);
    requestAnimationFrame(() => putBack(kept)); // some panes paint their content a frame later
    if (scrollX !== page[0] || scrollY !== page[1]) scrollTo(page[0], page[1]);
  }
}

/**
 * Runs a repaint and puts focus, the caret and the words typed in any field back: the focused field's, and those of
 * every field typed in and left. A field drawn again with other words (from the record, or empty) gets the person's
 * words back, unless the repaint put those words on the page (sent or saved); a field drawn again with exactly their
 * words holds them by itself. The words of a field the repaint removed are shown until dismissed (keptWords).
 */
export function keepWords(fn) {
  if (typeof document === 'undefined') return fn();
  const active = document.activeElement;
  const app = document.getElementById('app');
  const focus = active && active !== document.body && app?.contains(active)
    ? { el: active, path: pathOf(active), caret: 'selectionStart' in active ? [active.selectionStart, active.selectionEnd] : null, text: active.matches?.(EDITABLE) ? textOf(active) : null }
    : null;
  const drafts = focus?.text != null ? [{ ...focus, focused: true }] : [];
  for (const el of typed) {
    if (!el.isConnected) { typed.delete(el); continue; }
    if (el !== focus?.el && edited.has(el) && app?.contains(el) && textOf(el).trim()) drafts.push({ el, path: pathOf(el), text: textOf(el) });
  }
  const before = drafts.some((d) => d.text.trim()) ? pageText() : '';
  try {
    return fn();
  } finally {
    let after = null;
    const refilled = new Set();
    // The repaint put the words on the page, or into another field: they were sent or saved.
    const shown = (d, now) => {
      const words = d.text.trim();
      after ??= pageText();
      return timesShown(after, words) > timesShown(before, words)
        || [...(app?.querySelectorAll?.(EDITABLE) ?? [])].some((f) => f !== now && f !== d.el && !refilled.has(f) && textOf(f).trim() === words);
    };
    const lost = [];
    let next = focus && !focus.el.isConnected && focus.text == null ? find(focus.path) : focus?.el ?? null;
    let draft = false;
    for (const d of drafts) {
      const now = d.el.isConnected ? d.el
        : [d.el.id && document.getElementById(d.el.id), find(d.path)].find((el) => sameField(d.el, el)) ?? null;
      if (d.focused) next = now;
      if (settled.has(d.el)) continue; // a repaint inside this one dealt with it
      if (!now) {
        settled.add(d.el);
        // A focused field counts when it was typed in at all, one typed in and left when typed since it was drawn.
        if (d.text.trim() && (!d.focused || typed.has(d.el)) && !shown(d, null)) lost.push(d.text);
        continue;
      }
      if (textOf(now) === d.text) continue; // left as it was, or drawn with the person's words
      // A field left, that the view kept and set itself (from the record, as settings do), shows what the view set: the
      // person's words were saved, and putting them back would cover a change made elsewhere since.
      if (!d.focused && now === d.el) { edited.delete(now); continue; }
      if (d.text.trim() && shown(d, now)) { edited.delete(now); continue; } // sent with Enter: drawn empty, it stays empty
      if (now.matches('[contenteditable]')) now.textContent = d.text;
      else now.value = d.text;
      refilled.add(now);
      if (typed.has(d.el)) { typed.add(now); edited.add(now); }
      if (now !== d.el) settled.add(d.el);
      restoring = true;
      try { now.dispatchEvent(new Event('input', { bubbles: true })); } finally { restoring = false; } // the view's own state (a draft, a Send button) follows
      if (d.focused) draft = true;
    }
    if (lost.length) keptWords(lost);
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
  if (!noteEl) stack().append(noteEl = h('div.live-note', { attrs: { role: 'status', 'aria-live': 'polite' } }));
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
  // The repaints that waited for a word, in order and as one repaint, once its last input has landed or its field was
  // left.
  const afterTheWord = () => setTimeout(() => {
    if (wordInProgress() || !afterWord.length) return;
    const all = afterWord.splice(0);
    keepPlace(() => { for (const fn of all) { try { fn(); } catch (error) { console.error(error); } } });
  }, 0);
  addEventListener('compositionend', () => { composing = false; afterTheWord(); }, true);
  addEventListener('focusout', afterTheWord, true);
  // A field just focused is composing nothing yet: a word whose field was removed mid-way never sent its end.
  addEventListener('focusin', () => { composing = false; afterTheWord(); }, true);
  addEventListener('input', (e) => { if (!restoring && e.target instanceof Element && e.target.matches(EDITABLE)) { typed.add(e.target); edited.add(e.target); } }, true);
  addEventListener('scroll', (e) => { if (e.target instanceof Element) scrolled.add(e.target); }, { capture: true, passive: true });
  document.addEventListener('selectionchange', () => { if (waiting.size) attempt(); });
  document.addEventListener('visibilitychange', soon);
}
