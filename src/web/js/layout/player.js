// Play every pose of a device in turn: it steps at once, then every PLAY_MS, and stops after one full loop.

const PLAY_MS = 1850;

/** createPosePlayer({ onStep() → false to stop, onChange(playing) }) → { playing, start(count), stop(), toggle(count) } */
export function createPosePlayer({ onStep, onChange }) {
  let timer = null;
  let remaining = 0;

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
      if (onStep() === false) stop();
    };
    timer = setInterval(tick, PLAY_MS);
    onChange?.(true);
    tick();
  }

  return { get playing() { return timer !== null; }, start, stop, toggle: (count) => (timer ? stop() : start(count)) };
}
