// The compiled mock (spec 7.5): the current slice as plain slides on the device and pose the reader picks. Each scenario
// is three slides: its Given and its When on the screen as it stands, its Then on the screen it leaves. Any of
// the three can be picked, and Play walks the slides in order. Nothing moves on the slides themselves.
// `mock-model.js` says what each scenario draws and `mock-clock.js` keeps the slide.

import { sliceWords } from '/core/record.js';
import { frameEl } from '../decide/draw.js';
import { clear, h, icon } from '../ui.js';
import { BEATS, createClock } from './mock-clock.js';

const PAUSE = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="4" y="3" width="3" height="10" rx="1"/><rect x="9" y="3" width="3" height="10" rx="1"/></svg>';
const pauseIcon = () => {
  const t = document.createElement('template');
  t.innerHTML = PAUSE;
  return t.content.firstElementChild;
};
const keyOf = (c) => (c ? `${c.target}/${c.state}` : '');
const WORD = { given: 'Given', when: 'When', then: 'Then' };

/**
 * createMock({ onStep(id), onView(key) })
 * → { el, set(steps), views({ devices, key }), go(id, { play }), toggle(), next(), prev(), show(), hide(), current(), destroy() }
 * `onStep` hears which scenario is on the stage; `onView` hears the pose ("target/state") the reader picks.
 * `devices`: [{ id, name, poses: [{ key, label }] }]; `key`: the pose shown.
 */
export function createMock({ onStep, onView } = {}) {
  const clock = createClock();
  let steps = [];
  let stepsKey = null;
  let devices = [], viewKey = '';
  let live = false;
  let frame = 0, last = 0;
  let drawnKey = '';
  let heard = null;

  const count = h('span.pmk-n');
  const view = h('div.pmk-view');
  const stage = h('div.pmk-stage');
  const lines = BEATS.map((b) => h('button.pmk-line', { type: 'button', data: { b }, attrs: { 'aria-pressed': 'false' }, onclick: () => pickBeat(b) }, h('b', WORD[b]), h('span')));
  // where there is little room, the three are a switch over the one statement shown
  const beatSeg = h('div.seg.pmk-beats', { attrs: { role: 'group', 'aria-label': 'Given, When and Then' } },
    BEATS.map((b) => h('button', { type: 'button', data: { b }, attrs: { 'aria-pressed': 'false' }, onclick: () => pickBeat(b) }, WORD[b])));
  const said = h('p.pmk-said');
  const caption = h('div.pmk-cap', h('div.pmk-lines', { attrs: { role: 'group', 'aria-label': 'Given, When and Then' } }, lines), beatSeg, said);
  const bar = h('div.pmk-bar');
  const button = (act, label, glyph, fn, cls = '') => h(`button.icon-btn.pmk-${act}${cls}`, { type: 'button', attrs: { 'aria-label': label }, title: label, onclick: fn }, glyph);
  const playButton = button('play', 'Play', icon('play'), () => toggle(), '.pri');
  const controls = h('div.pmk-ctl',
    button('prev', 'Previous slide', icon('chev'), () => prev()),
    playButton,
    button('next', 'Next slide', icon('chev'), () => next()));
  const body = h('div.pmk-body', stage, caption, bar, controls);
  const empty = h('p.pmk-none');
  const sliceTag = h('span.tag');
  const el = h('div.pmk', { attrs: { role: 'group' } },
    h('div.pmk-h', h('h3', 'Compiled mock ', sliceTag), count), view, body, empty);
  name();

  /** Names the current slice `n` in the tag and the words; before it is known, no number and no tag. */
  function name(n) {
    const words = sliceWords(n);
    sliceTag.textContent = n ? words : '';
    sliceTag.hidden = !n;
    el.setAttribute('aria-label', `Compiled mock of ${words}`);
    empty.textContent = `Nothing to show yet. The mock shows the scenarios of ${words} once decisions are made.`;
  }

  // ---------- the device and pose ----------
  const poseName = (key) => {
    for (const d of devices) {
      const p = d.poses.find((x) => x.key === key);
      if (p) return d.poses.length > 1 ? `${d.name}, ${p.label.toLowerCase()}` : d.name;
    }
    return '';
  };

  function paintViews() {
    const device = devices.find((d) => d.poses.some((p) => p.key === viewKey)) ?? devices[0];
    if (!device) { clear(view); view.hidden = true; return; }
    view.hidden = false;
    const seg = (label, items, on, pick) => h('div.seg', { attrs: { role: 'group', 'aria-label': label } }, items.map((x) => h(`button${x.id === on ? '.on' : ''}`, {
      type: 'button', data: { k: x.id }, attrs: { 'aria-pressed': String(x.id === on) }, onclick: () => { if (x.id !== on) pick(x.id); },
    }, x.name)));
    clear(view,
      seg('Device', devices.map((d) => ({ id: d.id, name: d.name })), device.id, (id) => {
        const d = devices.find((x) => x.id === id);
        onView?.((d.poses.find((p) => p.default) ?? d.poses[0]).key);
      }),
      device.poses.length > 1 ? seg('Pose', device.poses.map((p) => ({ id: p.key, name: p.label })), viewKey, (key) => onView?.(key)) : null);
  }

  // ---------- the slide ----------
  const room = () => ({ height: Math.max(150, (stage.clientHeight || 400) - 24), maxWidth: Math.max(120, (stage.clientWidth || 300) - 24) });

  function diagram(step) {
    const node = (b, small, text) => h('div.pmk-node', { data: { b } }, h('small', small), h('b', text));
    const wire = () => h('i.pmk-wire', { attrs: { 'aria-hidden': 'true' } });
    return h('div.pmk-dia',
      h('p.pmk-dia-h', step.kind === 'screen' ? 'No wireframe drawn' : 'No screen changes'),
      node('given', 'Starts with', step.given), wire(),
      node('when', 'Happens', step.when), wire(),
      node('then', step.rule || 'Result', step.then));
  }

  function away(step) {
    const there = keyOf(step.picture);
    const name = poseName(there);
    return h('div.pmk-away',
      h('b', name ? `Drawn for ${name}` : 'Drawn for another device'),
      h('p', `There is no screen for it on ${poseName(viewKey) || 'this device'}.`),
      name ? h('button.btn.sm', { type: 'button', onclick: () => onView?.(there) }, `Show on ${name}`) : null);
  }

  function slide(step, beat) {
    const p = step.picture;
    if (p.type === 'diagram') return diagram(step);
    if (p.type === 'elsewhere') return away(step);
    const { screen, under, library } = p[beat === 'then' ? 'after' : 'before'];
    return frameEl(p.target, p.state, screen, { ...room(), under, library, cls: 'pmk-frame' });
  }

  /** A line under the slide when the scenario was decided on another device than the one shown. */
  function note(step) {
    if (!step.drawn || !step.picture.laidOut || keyOf(step.drawn) === viewKey) return null;
    const name = poseName(keyOf(step.drawn));
    if (!name) return null;
    return h('p.pmk-note', `Decided on ${name}.`, h('button.lk', { type: 'button', onclick: () => onView?.(keyOf(step.drawn)) }, 'Show there'));
  }

  function draw(force = false) {
    if (!steps.length || !live) return;
    const s = clock.at();
    const step = steps[s.i];
    el.dataset.beat = s.beat;
    const side = s.beat === 'then' ? 'after' : 'before';
    const key = JSON.stringify([step.id, step.picture.type === 'diagram' ? s.beat : side, viewKey, step.picture]);
    if (force || key !== drawnKey) {
      drawnKey = key;
      stage.replaceChildren(h('div.pmk-slot', slide(step, s.beat)), note(step) ?? '');
    }
    lines.forEach((line, j) => {
      line.lastElementChild.textContent = [step.given, step.when, step.then][j];
      const on = BEATS[j] === s.beat;
      line.classList.toggle('on', on);
      line.setAttribute('aria-pressed', String(on));
      line.title = `Show the ${WORD[BEATS[j]]} of scenario ${step.n}`;
    });
    for (const b of beatSeg.children) {
      const on = b.dataset.b === s.beat;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    }
    said.textContent = step[s.beat];
    count.textContent = `${s.i + 1} of ${steps.length}`;
    [...bar.children].forEach((seg, j) => {
      const fill = j < s.i ? 1 : j > s.i ? 0 : (BEATS.indexOf(s.beat) + 1) / BEATS.length;
      seg.firstElementChild.firstElementChild.style.width = `${fill * 100}%`;
      seg.classList.toggle('on', j === s.i);
      seg.setAttribute('aria-current', j === s.i ? 'step' : 'false');
    });
    paintButton(s.playing);
    if (heard !== step.id) { heard = step.id; onStep?.(step.id); }
  }

  function paintButton(playing) {
    const label = playing ? 'Pause' : 'Play';
    if (playButton.getAttribute('aria-label') === label) return;
    playButton.setAttribute('aria-label', label);
    playButton.title = label;
    clear(playButton, playing ? pauseIcon() : icon('play'));
  }

  // ---------- time ----------
  function tick(now) {
    frame = 0;
    clock.tick(Math.min(now - last, 100));
    last = now;
    draw();
    if (live && clock.at().playing) frame = requestAnimationFrame(tick);
  }
  function wake() {
    draw();
    if (frame || !live || !clock.at().playing) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }
  function sleep() { cancelAnimationFrame(frame); frame = 0; }

  // ---------- what a person does ----------
  function toggle() { clock.toggle(); wake(); }
  function next() { clock.next(); wake(); }
  function prev() { clock.prev(); wake(); }
  function pickBeat(beat) { clock.go(clock.at().i, beat); wake(); }
  function go(id, { play = false } = {}) {
    const i = steps.findIndex((s) => s.id === id);
    if (i < 0) return false;
    clock.go(i, 'given');
    if (play) clock.play();
    wake();
    return true;
  }

  /** `n` is the current slice (core/record.js, sliceNumber), named in the tag and the words. */
  function set(list, n) {
    name(n);
    const nextKey = JSON.stringify(list);
    if (nextKey === stepsKey) return;
    stepsKey = nextKey;
    const at = clock.at();
    const id = steps[at.i]?.id;
    steps = list;
    clock.resize(steps.length);
    const same = steps.findIndex((s) => s.id === id);
    if (same >= 0 && same !== clock.at().i) clock.go(same, at.beat);
    body.hidden = !steps.length;
    empty.hidden = Boolean(steps.length);
    count.textContent = '';
    clear(bar, steps.map((s, i) => h('button.pmk-seg', { type: 'button', title: `${s.n}. ${s.title}`, attrs: { 'aria-label': `Go to scenario ${s.n}: ${s.title}` }, onclick: () => { clock.go(i, 'given'); wake(); } }, h('span', h('i')))));
    drawnKey = '';
    if (!steps.length) stage.replaceChildren();
    wake();
  }

  // the slide is drawn again when the room for it changes
  let size = '';
  const watch = new ResizeObserver(() => {
    const now = `${Math.round(stage.clientWidth / 8)}x${Math.round(stage.clientHeight / 8)}`;
    if (now === size || !stage.clientHeight) return;
    size = now;
    draw(true);
  });
  watch.observe(stage);

  return {
    el, set, go, toggle, next, prev,
    views(next) {
      devices = next.devices;
      viewKey = next.key;
      paintViews();
      drawnKey = '';
      draw();
    },
    show() { live = true; wake(); },
    hide() { live = false; clock.pause(); sleep(); },
    current: () => steps[clock.at().i]?.id ?? null,
    destroy() { live = false; sleep(); watch.disconnect(); },
  };
}
