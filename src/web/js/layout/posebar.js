// Floating pose bar and play-through controller for 3D device frames.
// Styled to match the prototype's .lybar: monochrome glass pill, pose chips, Guides, and Play/Stop.

import { picker } from '../controls.js';
import { h, icon } from '../ui.js';
import { posesFor } from './poses.js';

const PLAY_MS = 1850;

/**
 * createPoseBar({ onPose(stateId), onGuides(), onPlay(), extraAction? })
 * → { el, update({ target, name, state, shipped, guides, playing, visible }), destroy() }
 */
export function createPoseBar({ onPose, onGuides, onPlay, extraAction = null }) {
  let lastTarget = null;
  let lastShipped = '';

  const nameEl = h('span.lybar-n');
  const strip = h('div.lybar-s', { attrs: { role: 'group', 'aria-label': 'Device poses' } });
  const guidesBtn = h('button.lych', {
    type: 'button',
    data: { act: 'guides' },
    title: 'Safe areas and reserved regions (G)',
    onclick: () => onGuides?.(),
  }, 'Guides');
  const playBtn = h('button.lych.lybar-play', {
    type: 'button',
    data: { act: 'play' },
    title: 'Play every pose in turn',
    onclick: () => onPlay?.(),
  });
  const extraBtn = extraAction
    ? h('button.lych.lybar-extra', {
      type: 'button',
      title: extraAction.title || extraAction.label,
      onclick: () => extraAction.onClick?.(),
    }, extraAction.label)
    : null;
  const actions = h('div.lybar-x', guidesBtn, playBtn, extraBtn);
  const pickHold = h('span.lybar-pk');
  const el = h('div.lybar', { attrs: { role: 'toolbar', 'aria-label': 'Device pose controls' } }, nameEl, strip, pickHold, actions);
  let watched = null;
  const sizes = new ResizeObserver(() => fold());
  /** The poses fold into a picker when the strip would be cut. */
  function fold() {
    el.classList.remove('fold');
    el.classList.toggle('fold', strip.scrollWidth > strip.clientWidth + 1);
  }

  function update({ target, name, state, shipped = [], guides = false, playing = false, visible = true }) {
    el.classList.toggle('on', Boolean(visible && target));
    el.setAttribute('aria-hidden', String(!(visible && target)));
    if (!visible || !target) return;

    const poses = posesFor(target);
    const shippedKey = shipped.join(',');
    if (target !== lastTarget || shippedKey !== lastShipped) {
      lastTarget = target;
      lastShipped = shippedKey;
      nameEl.textContent = name || target;
      strip.replaceChildren(...poses.map((p) => {
        const isShipped = shipped.includes(p.id);
        const title = `${p.label}${p.alias ? ` (${p.alias})` : ''}${isShipped ? ' · Target state' : ''}`;
        return h('button.lych', {
          type: 'button',
          class: { shipped: isShipped },
          data: { pose: p.id },
          title,
          onclick: () => onPose?.(p.id),
        }, p.short);
      }));
    }

    for (const btn of strip.querySelectorAll('[data-pose]')) {
      const on = btn.dataset.pose === state;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
    }

    pickHold.replaceChildren(picker(null, 'Pose', poses.map((p) => ({ id: p.id, name: p.short, hint: shipped.includes(p.id) ? 'Target state' : undefined })),
      state, (id) => onPose?.(id), { cls: 'lych' }));
    if (el.parentElement && watched !== el.parentElement) {
      if (watched) sizes.unobserve(watched);
      watched = el.parentElement;
      sizes.observe(watched);
    }

    guidesBtn.classList.toggle('on', Boolean(guides));
    guidesBtn.setAttribute('aria-pressed', String(Boolean(guides)));

    playBtn.hidden = poses.length < 2;
    playBtn.classList.toggle('on', Boolean(playing));
    playBtn.setAttribute('aria-pressed', String(Boolean(playing)));
    playBtn.replaceChildren(icon(playing ? 'stop' : 'play'), h('span', playing ? 'Stop' : 'Play'));
    playBtn.title = playing ? 'Stop playing poses' : 'Play every pose in turn';

    // Keep the active pose chip scrolled into view.
    fold();
    const active = strip.querySelector('.lych.on');
    if (active) {
      const a = active.offsetLeft - strip.offsetLeft;
      const z = a + active.offsetWidth;
      if (a < strip.scrollLeft) strip.scrollLeft = Math.max(0, a - 8);
      else if (z > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = z - strip.clientWidth + 8;
    }
  }

  return {
    el,
    update,
    destroy() { sizes.disconnect(); el.remove(); },
  };
}

/**
 * Steps through every pose of a device in turn, returning to the starting pose after one full loop.
 * Mirrors the prototype's lyTour(): immediately advances on start, then steps every PLAY_MS.
 */
export function createPosePlayer({ onStep, onChange }) {
  let timer = null;
  let remaining = 0;

  const isPlaying = () => timer !== null;

  function stop() {
    if (!timer) return;
    clearInterval(timer);
    timer = null;
    remaining = 0;
    onChange?.(false);
  }

  function start(count) {
    stop();
    if (!(count > 1)) return;
    remaining = count;
    const tick = () => {
      if (remaining-- <= 0) { stop(); return; }
      const keepGoing = onStep();
      if (keepGoing === false) stop();
    };
    timer = setInterval(tick, PLAY_MS);
    onChange?.(true);
    tick();
  }

  function toggle(count) {
    if (isPlaying()) stop();
    else start(count);
  }

  return { get playing() { return isPlaying(); }, start, stop, toggle };
}
