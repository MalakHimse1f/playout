// Comment pins: comment mode, the outline under the pointer, the pins, the badges and the box a new comment is
// written in. One controller per step. The step says what can be commented on; what happens on it is here.
//
// A drawing is { el, on: { kind, ref }, target, state, wire, names, about, holds(comment), countOnly }:
// `el` wraps the framed wireframe, `holds` says which pinned comments belong on it, and a drawing too small for
// pins (`countOnly`) shows how many are open there instead. Two things that are not wireframes are given the same
// way, with `at` and `label` in place of the device: words (a Given, a When, a Then), which take pins, and cards
// (a scope card, a step of the flow), which carry one badge instead (`badge`, drawn by the step with cardBadge).
// `pane` names the side pane one is in, when it is not in the centre.

import * as R from '/core/record.js';
import { h, initials, keys, toast } from '../ui.js';
import { pathWarning } from '../path-warn.js';
import { COMMENT_KIND, COMMENT_KIND_TEXT } from '../decide/words.js';
import { fitBubble } from './bubble.js';

const NOUN = { 'nav-item': 'button', tab: 'tab', action: 'button', button: 'button', row: 'row', toggle: 'switch', field: 'field', sheet: 'sheet', alert: 'alert' };
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** What a part is called: the layout's name for it, else what the wireframe says it is. A row adds its own title. */
function partName(el, drawing) {
  const id = el.dataset.part;
  const found = drawing.wire ? R.wireParts(drawing.wire).find((p) => p.id === id) : null;
  const row = found?.node === 'row' ? el.querySelector('.wf-t')?.textContent.trim() : '';
  const name = drawing.names?.get(id);
  if (name) return row ? `${name}: ${row}` : name;
  if (row) return `${row} row`;
  if (found?.label) return [found.label, NOUN[found.node]].filter(Boolean).join(' ');
  return capital(id.replaceAll('-', ' '));
}

/** The picture inside a drawing's wrapper. Words and cards are their own. */
const pictureOf = (drawing) => (drawing.at ? drawing.el : drawing.el.firstElementChild ?? drawing.el);

const MARK = '.cp-pin[data-comment], .cp-badge[data-comment]';

/**
 * The badge a card or a step carries for the comments about it: whose the first open one is, or a tick once all
 * are settled. Pressing it opens that thread. Null when there is nothing to show.
 */
export function cardBadge(threads) {
  const kept = threads.filter((c) => c.state === 'open' || c.state === 'settled');
  if (!kept.length) return null;
  const open = kept.filter((c) => c.state === 'open');
  const first = open[0] ?? kept.at(-1);
  const title = open.length ? `${open.length} open ${open.length === 1 ? 'comment' : 'comments'}` : 'Settled';
  return h('button.cp-badge', { type: 'button', title, class: { done: !open.length }, data: { comment: first.id }, attrs: { 'aria-label': `${title}. Open the thread.` } },
    h('i', open.length ? initials(first.author) : '✓'),
    open.length > 1 ? h('b', String(open.length)) : null);
}

/** Where an element can be seen: its box, cut to the region of the screen it scrolls in. */
function seen(el) {
  const box = el.getBoundingClientRect();
  const clip = el.closest('.dv-region')?.getBoundingClientRect();
  if (!clip) return box;
  const left = Math.max(box.left, clip.left), top = Math.max(box.top, clip.top);
  const width = Math.min(box.right, clip.right) - left, height = Math.min(box.bottom, clip.bottom) - top;
  return width < 1 || height < 1 ? box : { left, top, width, height };
}

const partsNamed = (drawing, id) => drawing.el.querySelectorAll(`[data-part="${CSS.escape(id)}"]`);

function partUnder(drawing, target) {
  if (drawing.at) return null;
  const part = target.closest?.('[data-part]');
  return part && drawing.el.contains(part) ? part : null;
}

/** The pin a click makes: how far across and down the part it landed, and what is there. */
function spotAt(drawing, e) {
  const part = partUnder(drawing, e.target);
  const box = seen(part ?? pictureOf(drawing));
  const within = (v) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;
  const spot = {
    x: within((e.clientX - box.left) / box.width), y: within((e.clientY - box.top) / box.height),
    label: part ? partName(part, drawing) : drawing.label ?? 'Whole screen',
    ...(drawing.at ? { at: drawing.at, ...(drawing.n ? { n: drawing.n } : {}) } : { target: drawing.target, state: drawing.state }),
  };
  if (!part) return spot;
  return { ...spot, part: part.dataset.part, n: Math.max(0, [...partsNamed(drawing, part.dataset.part)].indexOf(part)) };
}

/** Where a pin sits on its drawing now, in percent of the wrapper, so it holds at any zoom. */
function placeOf(drawing, pin) {
  const base = drawing.el.getBoundingClientRect();
  const found = pin.part ? partsNamed(drawing, pin.part) : [];
  const box = seen(found[pin.n] ?? found[0] ?? pictureOf(drawing));
  return { x: ((box.left + pin.x * box.width - base.left) / base.width) * 100, y: ((box.top + pin.y * box.height - base.top) / base.height) * 100 };
}

const putAt = (el, { x, y }) => Object.assign(el.style, { left: `${x.toFixed(2)}%`, top: `${y.toFixed(2)}%` });

// What a pin says it is, for each kind of thing pinned: a comment for people, a change asked of an agent, a note.
const PIN_STATE = {
  waiting: 'Waiting for the agent', working: 'The agent is working on it', drawn: 'Changed by the agent',
  failed: 'The agent could not finish it', note: 'In the spec',
};

function pinEl(comment, drawing, { selected, fresh }) {
  const ask = comment.kind === 'request';
  const note = comment.kind === 'note';
  const done = comment.state === 'settled' || (ask && comment.state === 'drawn');
  const at = placeOf(drawing, comment.pin);
  const count = ask || note ? 1 : comment.replies.length + 1;
  const first = comment.author.trim().split(/\s+/)[0];
  const said = ask ? PIN_STATE[comment.state] : note ? PIN_STATE.note : done ? 'Settled' : 'Open';
  const el = h('button.cp-pin', {
    type: 'button', data: { comment: comment.id, cp: '' },
    class: { done, sel: selected, drop: fresh, ask, note, work: ask && comment.state === 'working', wait: ask && comment.state === 'waiting', warn: ask && comment.state === 'failed' },
    attrs: { 'aria-label': `${said}. ${note ? 'Note' : 'Comment'} by ${comment.author} on ${comment.pin.label}: ${comment.text}` },
  },
  h('i', note ? h('span.cp-lines', { attrs: { 'aria-hidden': 'true' } }, h('i'), h('i'), h('i')) : done ? '✓' : ask && comment.state === 'failed' ? '!' : initials(comment.author)),
  count > 1 ? h('b', String(count)) : null,
  h('span.cp-bubble', h('strong', `${first} · ${comment.pin.label}`), comment.text,
    ask || note ? h('em.cp-said', comment.reply ? `${said}. ${comment.reply}` : said) : null));
  putAt(el, at);
  return el;
}

// Something in the centre to put comment mode on for. What is in a side pane alone does not.
const entry = (drawing) => !drawing.countOnly && !drawing.pane;

/**
 * `host`: the step's centre pane. `also`: side panes that hold things to comment on. `drawings()`: what is on
 * screen now. `inside`: the cards that hold drawings, where a click beside a drawing does nothing but say so, and
 * `miss` is what it says. `onOpen(id)` shows a thread, `selected()` says which is shown, `onMode(on)` hears the
 * mode change, `onPaint(drawings)` follows every repaint.
 */
export function createPins({ ctx, host, also = [], drawings, inside, miss = 'Click a part of a wireframe.', onOpen, selected = () => null, onMode, onPaint, threads = (record) => record.comments, modes = null }) {
  const panes = [host, ...also];
  let on = false, box = null, fresh = null, frame = 0, offEscape = null;
  let shown = new Map(); // wrapper element → drawing
  const watched = new Set();

  const outline = h('div.cp-hover', { hidden: true, data: { cp: '' } }, h('span'));
  const hint = h('div.cp-hint', { data: { cp: '' } }, 'Click any part to comment on it', h('kbd', 'Esc'));

  // ---------- the pins ----------
  function paint() {
    cancelAnimationFrame(frame);
    frame = 0;
    const record = ctx.state.get().view?.record;
    if (!record) return;
    const list = drawings();
    shown = new Map(list.filter((d) => !d.countOnly).map((d) => [d.el, d]));
    const chosen = selected();
    for (const d of list) {
      if (!watched.has(d.el)) { watched.add(d.el); sizes.observe(d.el); }
      if (!d.countOnly) d.el.classList.add('cp-frame');
      if (d.badge) { // the step draws the badge: a new comment only makes it drop in
        const newest = fresh && threads(record).find((c) => c.id === fresh);
        const badge = newest && d.holds(newest) ? d.el.querySelector('.cp-badge') : null;
        if (badge) { badge.classList.add('drop'); fresh = null; }
        continue;
      }
      const held = threads(record).filter((c) => c.pin && (c.state === 'open' || c.state === 'settled' || c.kind) && d.holds(c));
      const base = d.el.getBoundingClientRect();
      if (!base.width) continue; // not laid out yet: the size observer comes back to it
      const mark = JSON.stringify([held.map((c) => [c.id, c.state, c.replies.length, c.reply ?? '', c.text, c.id === chosen]), Math.round(base.width), Math.round(base.height)]);
      if (d.el.dataset.pins === mark) continue;
      d.el.dataset.pins = mark;
      d.el.querySelectorAll(':scope > .cp-pin[data-comment], :scope > .cp-count').forEach((el) => el.remove());
      if (d.countOnly) {
        const n = held.filter((c) => c.state === 'open' || c.state === 'working' || c.state === 'waiting').length;
        if (n) d.el.append(h('span.dc-badge.cp-count', { data: { cp: '' }, title: `${n} open ${n === 1 ? 'comment' : 'comments'} pinned here` }, String(n)));
        continue;
      }
      if (held.length && !d.at) { // the drawing is hidden from readers, its pins are not
        d.el.removeAttribute('aria-hidden');
        pictureOf(d).setAttribute('aria-hidden', 'true');
      }
      for (const c of held) {
        d.el.append(pinEl(c, d, { selected: c.id === chosen, fresh: c.id === fresh }));
        if (c.id === fresh) fresh = null;
      }
    }
    // a drawing that is only hidden stays watched: its size tells when it is back
    for (const el of watched) if (!el.isConnected) { watched.delete(el); sizes.unobserve(el); }
    keepBox(list);
    for (const b of host.querySelectorAll('[data-cp-toggle]')) b.setAttribute('aria-pressed', String(on));
    onPaint?.(list);
    changes.takeRecords();
    if (on && ![...shown.values()].some(entry)) set(false); // the step moved on to something with nothing to pin on
  }
  const refresh = () => { frame ||= requestAnimationFrame(paint); };

  const sizes = new ResizeObserver(refresh);
  // This module's own boxes moving and filling in is not the step redrawing.
  const own = (node) => node.dataset?.cp !== undefined;
  const changes = new MutationObserver((records) => {
    if (records.some((r) => !r.target.closest?.('[data-cp]') && ![...r.addedNodes, ...r.removedNodes].every(own))) refresh();
  });

  // ---------- comment mode ----------
  function set(next) {
    if (next === on) return;
    on = next;
    for (const pane of panes) pane.classList.toggle('cp-on', on);
    if (on) {
      host.append(hint, outline);
      // registered now, so it is asked before the step's own Escape
      offEscape = keys('Escape', () => (box ? closeBox() : set(false)), { inFields: true });
    } else {
      closeBox();
      hint.remove();
      outline.remove();
      unlight();
      offEscape?.();
    }
    onMode?.(on);
    paint();
  }

  /** Turns comment mode on or off. False when there is nothing here to turn it on for. */
  function toggle() {
    if (!on && !drawings().some(entry)) return false;
    set(!on);
    return true;
  }

  // ---------- the box a comment is written in ----------
  function closeBox() {
    box?.el.remove();
    box?.temp.remove();
    box = null;
  }

  // The step may redraw while someone writes: the box follows its drawing, and goes when the drawing does.
  function keepBox(list) {
    if (!box || (box.drawing.el.isConnected && box.temp.isConnected)) return;
    const was = box.drawing;
    const same = (d) => !d.countOnly && d.on.kind === was.on.kind && d.on.ref === was.on.ref && d.at === was.at && d.n === was.n && d.target === was.target && d.state === was.state;
    const again = list.find((d) => d.el === was.el && same(d)) ?? list.find(same);
    if (!again) { closeBox(); return; }
    box.drawing = again;
    putAt(box.temp, placeOf(again, box.spot));
    again.el.append(box.temp);
  }

  function write(drawing, spot, point) {
    const kept = box?.text.value ?? '';
    closeBox();
    unlight();
    let kind = 'question';
    const me = ctx.state.get().me?.name ?? '';
    const text = h('textarea.ta', { value: kept, attrs: { rows: 3, 'aria-label': 'Comment', placeholder: modes ? 'What should change here?' : 'What should change, or what is unclear?' } });
    const kinds = modes ? null : h('div.seg.cp-kinds', { attrs: { role: 'radiogroup', 'aria-label': 'Kind' } }, Object.entries(COMMENT_KIND).map(([id, label]) => h(`button${id === kind ? '.on' : ''}`, {
      type: 'button', title: COMMENT_KIND_TEXT[id], attrs: { role: 'radio', 'aria-checked': String(id === kind) },
      onclick: (e) => {
        kind = id;
        for (const b of kinds.querySelectorAll('[role="radio"]')) { b.classList.toggle('on', b === e.currentTarget); b.setAttribute('aria-checked', String(b === e.currentTarget)); }
        text.focus();
      },
    }, label)));
    const cancel = h('button.btn.quiet.sm', { type: 'button', onclick: () => closeBox() }, 'Cancel');
    // With modes, each is a way to send what was written; the last is the main one, and Enter presses it.
    const sends = modes ? modes.map((m, i) => h(`button.btn.sm${i === modes.length - 1 ? '.pri' : ''}`, { type: 'button', title: m.title, onclick: () => post(m) }, m.label))
      : [h('button.btn.pri.sm', { type: 'button', onclick: () => post() }, 'Post')];
    const send = sends.at(-1);
    const el = h('div.cp-box', { data: { cp: '' }, class: { modes: Boolean(modes) }, attrs: { role: 'dialog', 'aria-label': `New comment on ${spot.label}` } },
      h('div.cp-box-h', h('i.av', initials(me)), h('div', h('b', spot.label), h('small', drawing.about))),
      text, pathWarning(text), kinds,
      modes?.hint ? h('p.cp-box-n', modes.hint) : null,
      h('div.cp-box-f', h('small', modes ? `↵ ${modes.at(-1).enter}. Esc cancels` : '↵ posts it. Esc cancels'), h('div.cp-box-a', cancel, ...sends)));
    const temp = h('i.cp-pin.cp-temp', { data: { cp: '' } }, h('i'));
    const mine = { el, temp, text, drawing, spot };
    box = mine;

    async function post(mode) {
      if (!text.value.trim()) {
        el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake');
        text.focus();
        return;
      }
      if (sends.some((b) => b.disabled)) return;
      for (const b of sends) b.disabled = true;
      let id = null;
      if (mode) id = await mode.run({ on: drawing.on, text: text.value, pin: spot, drawing });
      else {
        const record = await ctx.actions.applyOp('comment', { on: drawing.on, kind, text: text.value, pin: spot });
        id = record?.comments.at(-1).id ?? null;
      }
      for (const b of sends) b.disabled = false;
      if (!id) return; // the refusal is on screen: keep what was written
      fresh = id;
      if (box === mine) closeBox();
      set(false);
      if (!mode) onOpen(id); // sent on: stay on the drawing, where the pin shows the agent working
    }
    text.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      post(modes?.at(-1));
    });

    putAt(temp, placeOf(drawing, spot));
    drawing.el.append(temp);
    host.append(el);
    const base = host.getBoundingClientRect();
    const clamp = (v, max) => Math.max(8, Math.min(v, max - 8));
    const right = point.clientX - base.left + 20;
    const left = right + el.offsetWidth + 8 > base.width ? point.clientX - base.left - el.offsetWidth - 20 : right;
    Object.assign(el.style, { left: `${clamp(left, base.width - el.offsetWidth)}px`, top: `${clamp(point.clientY - base.top - 14, base.height - el.offsetHeight)}px` });
    text.focus({ preventScroll: true });
  }

  // ---------- the pointer ----------
  function drawingAt(target) {
    for (let el = target; el; el = el.parentElement) if (shown.has(el)) return shown.get(el);
    return null;
  }

  // In a side pane the thing under the pointer is lit itself: the pane would cut off a box drawn round it.
  let lit = null;
  function unlight() {
    outline.hidden = true;
    lit?.classList.remove('cp-lit');
    lit = null;
  }

  function move(e) {
    if (!on || e.pointerType === 'touch') return;
    const d = box || e.target.closest('.cp-pin, .cp-badge') ? null : drawingAt(e.target);
    unlight();
    if (!d) return;
    if (d.pane) {
      lit = d.el;
      lit.classList.add('cp-lit');
      return;
    }
    outline.hidden = false;
    const part = partUnder(d, e.target);
    const at = seen(part ?? pictureOf(d));
    const base = host.getBoundingClientRect();
    Object.assign(outline.style, { left: `${at.left - base.left - 2}px`, top: `${at.top - base.top - 2}px`, width: `${at.width + 4}px`, height: `${at.height + 4}px` });
    outline.classList.toggle('under', at.top - base.top < 34);
    outline.firstChild.textContent = part ? partName(part, d) : d.label ?? 'Whole screen';
  }

  // Heard on the way down, so a click on a pin or in comment mode does nothing else to the card it is on.
  function click(e) {
    const pin = e.target.closest?.(MARK);
    if (!pin && (!on || e.target.closest('[data-cp]'))) return;
    const d = pin ? null : drawingAt(e.target);
    if (!pin && !d && !e.target.closest(inside)) return;
    e.preventDefault();
    e.stopPropagation();
    // a left pane that is open as a drawer would cover what comes next
    if (also.some((pane) => pane.contains(e.target))) ctx.frame.closeLeft?.();
    if (pin) { set(false); onOpen(pin.dataset.comment); }
    else if (d) write(d, spotAt(d, e), e);
    else toast(miss, { quiet: true });
  }
  // Enter and Space on a pin press the pin, not the card or the step around it.
  const press = (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('.cp-pin, .cp-badge')) e.stopPropagation(); };
  // A press on a card in comment mode is the start of a comment, not of a drag.
  const hold = (e) => { if (on && drawingAt(e.target)?.badge) e.stopPropagation(); };
  // A pin's bubble opens where it shows in full, by pointer or by keyboard.
  const fit = (e) => { const pin = e.target.closest?.('.cp-pin'); if (pin) fitBubble(pin); };
  const away = (e) => {
    unlight();
    if (e.type === 'wheel' && box && !box.el.contains(e.target)) closeBox();
  };

  const listeners = [['click', click, true], ['keydown', press, true], ['pointerdown', hold, true], ['pointermove', move], ['pointerover', fit], ['focusin', fit], ['pointerleave', away], ['scroll', away, true], ['wheel', away, { capture: true, passive: true }]];
  for (const pane of panes) {
    for (const [type, fn, options] of listeners) pane.addEventListener(type, fn, options);
    changes.observe(pane, { childList: true, subtree: true });
  }
  ctx.state.select((s) => s.view, refresh, { now: false });
  ctx.frame.onCleanup(() => {
    set(false);
    cancelAnimationFrame(frame);
    changes.disconnect();
    sizes.disconnect();
    for (const pane of panes) for (const [type, fn, options] of listeners) pane.removeEventListener(type, fn, options);
  });
  refresh();

  return { toggle, refresh, get on() { return on; } };
}
