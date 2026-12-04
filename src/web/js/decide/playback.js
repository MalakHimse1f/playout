import { motion, reducedMotion } from '../ui.js';
import { arrive } from './draw.js';
import { beatsFor, cameraOffset } from './playback-plan.js';

/** Playback owns the camera only while it runs. The canvas keeps its regular scroll and zoom controls. */
export function decisionPlayback({ stage, canvas, given, when, cards, wires, onPlayback }) {
  const outcomes = new Map(cards.map((card) => [card.dataset.o, card]));
  const pieces = [given, when, ...cards];
  const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
  const animations = new Set();
  let run = null;
  let timer = 0;
  let cameraFrame = 0;
  let lastPreview = null;

  function keep(animation) {
    if (!animation) return;
    animations.add(animation);
    animation.finished.then(() => animations.delete(animation), () => animations.delete(animation));
  }

  function stop({ land = false } = {}) {
    clearTimeout(timer);
    cancelAnimationFrame(cameraFrame);
    const active = run;
    run = null;
    if (!active) return false;
    if (land && active.target) focus(outcomes.get(active.target), { instant: true });
    for (const animation of animations) animation.cancel();
    animations.clear();
    for (const el of pieces) {
      el.classList.remove('dc-beat-wait');
      delete el.dataset.live;
    }
    if (active.target && (land || stage.dataset.beat === 'then')) lastPreview = active.target;
    delete stage.dataset.beat;
    delete stage.dataset.playing;
    wires();
    onPlayback(false);
    active.resolve();
    return true;
  }

  // While a person writes their own answer, the camera stays with them; the options still arrive in place.
  const writing = () => Boolean(document.activeElement?.closest?.('.dc-own') && stage.contains(document.activeElement));

  function focus(el, { instant = false, center = true } = {}) {
    if (!el?.isConnected || writing()) return;
    cancelAnimationFrame(cameraFrame);
    const port = canvas.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const { scrollLeft: left, scrollTop: top, clientWidth: width, clientHeight: height } = canvas;
    const picture = el.querySelector('.dc-opt-fr');
    const tall = picture ? picture.getBoundingClientRect().bottom - box.top : box.height;
    const fit = (p, max) => Math.max(0, Math.min(p, max));
    const x = fit(left + cameraOffset(box.left - port.left, box.width, width, 16, center), canvas.scrollWidth - width);
    const y = fit(top + cameraOffset(box.top - port.top, tall, height - 20, 24), canvas.scrollHeight - height);
    if (instant || reducedMotion()) { canvas.scrollTo({ left: x, top: y, behavior: 'instant' }); return; }
    if (Math.abs(left - x) + Math.abs(top - y) < 2) return;
    const start = performance.now();
    function move(now) {
      const t = Math.min((now - start) / 540, 1);
      const p = t * t * (3 - 2 * t);
      canvas.scrollTo({ left: left + (x - left) * p, top: top + (y - top) * p, behavior: 'instant' });
      if (t < 1) cameraFrame = requestAnimationFrame(move);
    }
    cameraFrame = requestAnimationFrame(move);
  }

  function fire() {
    const ring = when.querySelector('.dc-trigger');
    const scene = ring?.parentElement;
    const target = scene?.querySelector('.dc-action-target');
    if (!target) return;
    const point = target.getBoundingClientRect(), box = scene.getBoundingClientRect();
    if (!point.width || !point.height) return;
    ring.style.left = `${100 * (point.left + point.width / 2 - box.left) / box.width}%`;
    ring.style.top = `${100 * (point.top + point.height / 2 - box.top) / box.height}%`;
    ring.style.translate = '-50% -50%';
    keep(ring.animate([
      { opacity: 0, transform: 'scale(.55)' },
      { opacity: 1, transform: 'scale(.85)', offset: .25 },
      { opacity: 0, transform: 'scale(2.2)' },
    ], { duration: 680, delay: 130, easing: motion.glide.easing, fill: 'backwards' }));
  }

  function outcome(el, delay) {
    const root = el.querySelector('.dc-opt-fr');
    if (!root) return;
    const surface = root.querySelector('.wf-alert, .wf-dialog, .wf-sheet');
    if (surface) {
      const left = surface.classList.contains('wf-sheet-left');
      const right = surface.classList.contains('wf-sheet-right');
      keep(arrive(surface, delay, { x: left ? -36 : right ? 36 : 0, y: left || right ? 0 : 16, blur: 5, scale: .97, name: 'spring' }));
    }
    const parts = root.querySelectorAll('.wf-body > *, .wf-shbody > *, .dc-sys-then, .dc-sys-fx li');
    [...parts].slice(0, 8).forEach((part, i) => keep(arrive(part, delay + i * 36, { y: 8, blur: 4, scale: .98 })));
    for (const mark of root.querySelectorAll('.wf-bars > i, .wf-line polyline, .wf-track > i')) {
      const line = mark.getTotalLength?.();
      const frames = line
        ? [{ strokeDasharray: `${line}`, strokeDashoffset: line }, { strokeDasharray: `${line}`, strokeDashoffset: 0 }]
        : [{ transform: 'scaleY(.05)', transformOrigin: 'bottom' }, { transform: 'scaleY(1)', transformOrigin: 'bottom' }];
      keep(mark.animate(frames, { duration: 590, delay, easing: motion.spring.easing, fill: 'backwards' }));
    }
  }

  function play(target = null, { delay = 0, again = false } = {}) {
    if (target !== null && !outcomes.has(target)) return Promise.resolve();
    if (!again && target && run?.target === target) return run.done;
    if (!again && target && !run && target === lastPreview) return Promise.resolve();
    stop();
    lastPreview = null;
    if (reducedMotion() || !stage.animate) {
      if (target) focus(outcomes.get(target), { instant: true, center: false });
      wires();
      return Promise.resolve();
    }

    const beats = beatsFor([...outcomes.keys()], target);
    let resolve;
    const done = new Promise((finish) => { resolve = finish; });
    run = { done, resolve, target };
    stage.dataset.playing = target ? 'preview' : 'all';
    if (!target) pieces.forEach((el) => el.classList.add('dc-beat-wait'));
    onPlayback(true);
    const next = () => {
      const step = beats.shift();
      if (!step || !stage.isConnected) { stop(); return; }
      const { beat, key, hold } = step;
      const el = key ? outcomes.get(key) : beat === 'given' ? given : when;
      focus(el, { center: beat === 'then' });
      for (const item of pieces) delete item.dataset.live;
      stage.dataset.beat = beat;
      el.dataset.live = '';
      el.classList.remove('dc-beat-wait');
      if (!target || beat === 'then') {
        keep(arrive(beat === 'then' && target ? el.querySelector('.dc-opt-fr') : el, 0, {
          x: beat === 'then' ? 15 : 0, y: beat === 'then' ? 18 : 10,
          blur: beat === 'then' ? 10 : 6, scale: beat === 'then' ? .95 : .98, name: 'spring',
        }));
      }
      if (beat === 'when') fire();
      if (beat === 'then') outcome(el, 100);
      wires(key ?? beat);
      timer = setTimeout(next, hold);
    };
    if (delay) timer = setTimeout(next, delay);
    else next();
    return done;
  }

  // Writing an answer in own words, or opening its field from the header, lets the options go on arriving.
  const interrupt = (e) => { if (!e?.target?.closest?.('.dc-own, .dc-own-go')) stop(); };
  canvas.addEventListener('wheel', interrupt, { passive: true });
  canvas.addEventListener('pointerdown', interrupt);
  motionPreference.addEventListener('change', interrupt);
  return {
    play,
    stop,
    focus,
    get playing() { return Boolean(run); },
    destroy() {
      stop();
      canvas.removeEventListener('wheel', interrupt);
      canvas.removeEventListener('pointerdown', interrupt);
      motionPreference.removeEventListener('change', interrupt);
    },
  };
}
