// The compiled mock (spec 7.5): slice 1 played end to end on its drawings. Press play and watch each
// scenario happen: the screen as it stands (Given), the touch or event (When), then what the Then adds
// floating in. `mock-model.js` says what each step draws and `mock-clock.js` keeps its time.

import { frameEl } from '../decide/draw.js';
import { libraryEntryKeys, libraryReplay, playLibraryEntries } from '../library-entry.js';
import { clear, h, icon, motion, reducedMotion } from '../ui.js';
import { createClock } from './mock-clock.js';

const PAUSE = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="4" y="3" width="3" height="10" rx="1"/><rect x="9" y="3" width="3" height="10" rx="1"/></svg>';
const pauseIcon = () => {
  const t = document.createElement('template');
  t.innerHTML = PAUSE;
  return t.content.firstElementChild;
};

const run = (el, frames, name, more = {}) => {
  if (reducedMotion() || !el.animate) return null;
  const { easing, duration } = motion[name] ?? motion.glide;
  return el.animate(frames, { easing, duration, fill: 'backwards', ...more });
};

const words = (text) => ` ${String(text ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;

/** The parts of the new drawing that the old one did not have, each once: never a part inside a new part. */
function arrivals(from, to) {
  const had = new Map([...from.querySelectorAll('[data-part]')].map((e) => [e.dataset.part, e.textContent]));
  const fresh = [], changed = [];
  for (const el of to.querySelectorAll('[data-part]')) {
    if (el.classList.contains('wf-sheet') || el.classList.contains('wf-alert')) continue; // they arrive as a whole, below
    if (fresh.some((f) => f.contains(el))) continue;
    if (!had.has(el.dataset.part)) fresh.push(el);
    else if (had.get(el.dataset.part) !== el.textContent && !el.querySelector('[data-part]')) changed.push(el);
  }
  return { fresh, changed };
}

/**
 * createMock({ onStep(id) }) → { el, set(steps), go(id, { play }), toggle(), next(), prev(), show(), hide(), destroy() }
 * `onStep` hears which scenario is on the stage.
 */
export function createMock({ onStep } = {}) {
  const clock = createClock();
  let steps = [];
  let key = null;
  let shown = { i: -1, then: false, beat: '' };
  let live = false;      // the player is on screen
  let frame = 0, last = 0;
  let started = false;

  const count = h('span.pmk-n');
  const stage = h('div.pmk-stage');
  const caption = h('div.pmk-cap', ['Given', 'When', 'Then'].map((k) => h('p', { data: { b: k.toLowerCase() } }, h('b', k), h('span'))));
  const bar = h('div.pmk-bar');
  const button = (act, label, glyph, fn, cls = '') => h(`button.icon-btn.pmk-${act}${cls}`, { type: 'button', attrs: { 'aria-label': label }, title: label, onclick: fn }, glyph);
  const playButton = button('play', 'Play', icon('play'), () => toggle(), '.pri');
  const replay = libraryReplay(() => { if (stage.lastElementChild) playLibraryEntries(stage.lastElementChild); });
  const controls = h('div.pmk-ctl',
    button('prev', 'Previous scenario', icon('chev'), () => prev()),
    playButton,
    button('next', 'Next scenario', icon('chev'), () => next()), replay);
  const body = h('div.pmk-body', stage, caption, bar, controls);
  const empty = h('p.pmk-none', 'Nothing to play yet. The mock plays the scenarios of slice 1 once decisions are made.');
  const el = h('div.pmk', { attrs: { role: 'group', 'aria-label': 'Compiled mock of slice 1' } },
    h('div.pmk-h', h('h3', 'Compiled mock ', h('span.tag', 'slice 1')), count), body, empty);

  // ---------- the stage ----------
  const room = () => ({ height: Math.max(190, Math.min(520, (stage.clientHeight || 400) - 12)), maxWidth: Math.max(150, (stage.clientWidth || 300) - 8) });

  function diagram(step) {
    const node = (b, small, text) => h('div.pmk-node', { data: { b } }, h('small', small), h('b', text));
    const wire = () => h('i.pmk-wire', { attrs: { 'aria-hidden': 'true' } });
    return h('div.pmk-dia',
      h('p.pmk-dia-h', step.kind === 'screen' ? 'No wireframe drawn' : 'No screen changes'),
      node('given', 'Starts with', step.title), wire(),
      node('when', 'Happens', step.when), wire(),
      node('then', step.rule || 'Result', step.then));
  }

  const drawing = (step, side) => {
    if (step.picture.type === 'diagram') return diagram(step);
    const { target, state } = step.picture;
    const { screen, under, library } = step.picture[side];
    return frameEl(target, state, screen, { ...room(), under, library, cls: 'pmk-frame' });
  };

  /** Puts a new drawing on the stage; the old one leaves under it. `how`: 'step' slides, 'same' only fades. */
  function swap(next, how, dir = 1) {
    const old = [...stage.children];
    const slot = h('div.pmk-slot', next);
    stage.append(slot);
    replay.hidden = !libraryEntryKeys(slot).size;
    for (const o of old) {
      const a = run(o, how === 'step'
        ? [{ opacity: 1 }, { opacity: 0, transform: `translateX(${-30 * dir}px) scale(.96)`, filter: 'blur(7px)' }]
        : [{ opacity: 1 }, { opacity: 0 }], 'soft', { fill: 'forwards', duration: how === 'step' ? 280 : 200 });
      if (a) a.finished.then(() => o.remove(), () => o.remove());
      else o.remove();
    }
    if (how === 'step') run(slot, [{ opacity: 0, transform: `translateX(${34 * dir}px) scale(.95)`, filter: 'blur(9px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }], 'spring', { duration: 600 });
    return slot;
  }

  /** The Then happens: what is new on the drawing floats in. */
  function happen(step) {
    if (step.picture.type === 'diagram') return;
    const was = stage.lastElementChild;
    if (!was) return;
    const same = step.picture.before === step.picture.after;
    if (same) { // nothing is made of anything new: the screen answers with a small bounce
      run(was.firstElementChild, [{ transform: 'scale(1)' }, { transform: 'scale(1.025)', offset: .35 }, { transform: 'scale(1)' }], 'spring', { duration: 700 });
      return;
    }
    was.querySelector('.pmk-tap')?.remove();
    const now = swap(drawing(step, 'after'), 'same');
    playLibraryEntries(now, libraryEntryKeys(was));
    const { fresh, changed } = arrivals(was, now);
    const sheet = now.querySelector('.wf-sheet'), alert = now.querySelector('.wf-alert');
    if (sheet && !was.querySelector('.wf-sheet')) {
      // a tall sheet glides: a spring's overshoot over that distance would lift it off the foot of the screen
      run(sheet, [{ transform: 'translateY(96%)' }, { transform: 'none' }], 'glide', { duration: 700 });
      const dim = now.querySelector('.wf-dim');
      if (dim) run(dim, [{ opacity: 0 }, { opacity: 1 }], 'soft', { duration: 380 });
    }
    if (alert && !was.querySelector('.wf-alert')) run(alert, [{ opacity: 0, transform: 'scale(.82)', filter: 'blur(8px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }], 'spring', { duration: 640 });
    const delay = sheet ? 200 : 60;
    fresh.forEach((p, i) => run(p, [{ opacity: 0, transform: 'translateY(14px) scale(.94)', filter: 'blur(7px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }], 'spring', { duration: 640, delay: delay + Math.min(i, 9) * 75 }));
    changed.forEach((p) => run(p, [{ transform: 'scale(1)' }, { transform: 'scale(1.09)', offset: .35 }, { transform: 'scale(1)' }], 'spring', { duration: 700, delay: 220 }));
  }

  /** The When: a ring where the person touches, on the control the sentence names, else on the middle. */
  function touch(step) {
    const slot = stage.lastElementChild;
    if (step.picture.type === 'diagram' || !slot || reducedMotion()) return;
    slot.querySelector('.pmk-tap')?.remove();
    const said = words(step.when);
    const control = [...slot.querySelectorAll('.wf-btn, .wf-nb, .wf-segi, .wf-tbtn, .wf-tab, .wf-entry')]
      .map((c) => ({ c, label: words(c.getAttribute('aria-label') || c.textContent) }))
      .filter(({ label }) => label.trim().length > 2 && said.includes(label))
      .sort((a, b) => b.label.length - a.label.length)[0]?.c;
    const box = slot.getBoundingClientRect(), at = (control ?? slot.firstElementChild).getBoundingClientRect();
    if (!box.width) return;
    slot.append(h('i.pmk-tap', { style: { left: `${at.left + at.width / 2 - box.left}px`, top: `${at.top + at.height * (control ? .5 : .56) - box.top}px` }, attrs: { 'aria-hidden': 'true' } }));
  }

  // ---------- drawing the moment ----------
  function paintButton(playing) {
    const label = playing ? 'Pause' : 'Play';
    if (playButton.getAttribute('aria-label') === label) return;
    playButton.setAttribute('aria-label', label);
    playButton.title = label;
    clear(playButton, playing ? pauseIcon() : icon('play'));
    run(playButton.firstElementChild, [{ transform: 'scale(.4)', opacity: 0 }, { transform: 'none', opacity: 1 }], 'spring');
  }

  function draw(force = false) {
    if (!steps.length || !live) return;
    const s = clock.at();
    const step = steps[s.i];
    const moved = s.i !== shown.i;
    const back = !moved && shown.then && s.beat !== 'then';
    if (force || moved || back) {
      const dir = moved && s.i < shown.i ? -1 : 1;
      if (force && !moved) stage.replaceChildren();
      const slot = swap(drawing(step, 'before'), moved && shown.i >= 0 ? 'step' : 'same', dir);
      if (!force) playLibraryEntries(slot);
      caption.querySelectorAll('p > span').forEach((span, j) => { span.textContent = [step.given, step.when, step.then][j]; });
      if (moved) {
        run(caption, [{ opacity: 0, transform: 'translateY(8px)', filter: 'blur(5px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }], 'glide', { duration: 500 });
        count.textContent = `${s.i + 1} of ${steps.length}`;
        onStep?.(step.id);
      }
      shown = { i: s.i, then: false, beat: '' };
    }
    if (s.beat !== shown.beat) {
      shown.beat = s.beat;
      el.dataset.beat = s.beat;
      if (s.beat === 'when') touch(step);
      if (s.beat === 'then' && !shown.then) {
        shown.then = true;
        if (force) { // drawn already finished: no motion to watch
          if (step.picture.type !== 'diagram') {
            const slot = h('div.pmk-slot', drawing(step, 'after'));
            stage.replaceChildren(slot);
            replay.hidden = !libraryEntryKeys(slot).size;
          }
        } else happen(step);
      }
    }
    [...bar.children].forEach((seg, j) => {
      seg.firstElementChild.firstElementChild.style.transform = `scaleX(${j < s.i ? 1 : j > s.i ? 0 : s.progress})`;
      seg.classList.toggle('on', j === s.i);
      seg.setAttribute('aria-current', j === s.i ? 'step' : 'false');
    });
    paintButton(s.playing);
  }

  function tick(now) {
    frame = 0;
    clock.tick(Math.min(now - last, 100));
    last = now;
    draw();
    if (live && clock.at().running) frame = requestAnimationFrame(tick);
  }
  function wake() {
    draw();
    if (frame || !live || !clock.at().running) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }
  function sleep() { cancelAnimationFrame(frame); frame = 0; }

  // ---------- what a person does ----------
  const stepping = () => ({ still: reducedMotion() });
  function toggle() { clock.toggle(); wake(); }
  function next() { clock.next(stepping()); wake(); }
  function prev() { clock.prev(stepping()); wake(); }
  function go(id, { play = false } = {}) {
    const i = steps.findIndex((s) => s.id === id);
    if (i < 0) return false;
    started = true;
    clock.go(i, play ? {} : stepping());
    if (play) clock.play();
    if (shown.i === i) shown = { ...shown, i: -1 }; // the same scenario again: from its Given
    wake();
    return true;
  }

  /** The first sight of it plays from the start; with motion reduced it shows the first Then and waits. */
  function begin() {
    if (started || !steps.length || !live) return;
    started = true;
    if (reducedMotion()) clock.go(0, { still: true });
    else clock.play();
  }

  function set(list) {
    const next = JSON.stringify(list);
    if (next === key) return;
    key = next;
    const id = steps[clock.at().i]?.id;
    steps = list;
    clock.resize(steps.length);
    const same = steps.findIndex((s) => s.id === id);
    if (same >= 0 && same !== clock.at().i) clock.go(same, { still: true });
    body.hidden = !steps.length;
    empty.hidden = Boolean(steps.length);
    count.textContent = '';
    clear(bar, steps.map((s, i) => h('button.pmk-seg', { type: 'button', title: `${s.n}. ${s.title}`, attrs: { 'aria-label': `Go to scenario ${s.n}: ${s.title}` }, onclick: () => { clock.go(i, stepping()); wake(); } }, h('span', h('i')))));
    stage.replaceChildren();
    shown = { i: -1, then: false, beat: '' };
    begin();
    wake();
  }

  // the stage is measured when it is on screen, and drawn again when its room changes
  let size = '';
  const watch = new ResizeObserver(() => {
    const now = `${Math.round(stage.clientWidth / 12)}x${Math.round(stage.clientHeight / 12)}`;
    if (now === size || !stage.clientHeight) return;
    const first = size === '';
    size = now;
    if (!first && shown.i >= 0) {
      const beat = shown.beat;
      shown = { ...shown, then: false, beat: '' };
      draw(true);
      shown.beat ||= beat;
    }
  });
  watch.observe(stage);

  return {
    el, set, go, toggle, next, prev,
    show() { live = true; begin(); wake(); },
    hide() { live = false; clock.pause(); sleep(); },
    current: () => steps[clock.at().i]?.id ?? null,
    destroy() { live = false; sleep(); watch.disconnect(); },
  };
}
