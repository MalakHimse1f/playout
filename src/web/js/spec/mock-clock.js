// Time in the compiled mock. Each step runs Given, then When, then Then. Playing moves on by itself and
// stops at the end. Stepping while paused plays that one step through to its Then and holds there.

const HOLD = 600; // how long a single step runs on after its Then arrives, ms

export function createClock({ count = 0, whenAt = 1100, thenAt = 2300, len = 5600 } = {}) {
  let n = count;
  let i = 0, t = 0, playing = false, once = false;
  const clamp = (x) => Math.max(0, Math.min(n - 1, x));
  const beat = () => (t >= thenAt ? 'then' : t >= whenAt ? 'when' : 'given');
  const at = () => ({ i, beat: beat(), playing, running: playing || once, progress: Math.min(t / len, 1) });

  function go(to, { still = false } = {}) {
    if (!n) return;
    i = clamp(to);
    t = still ? thenAt : 0;
    once = !still && !playing;
    if (still) playing = false;
  }
  function play() {
    if (!n) return;
    if (i === n - 1 && t >= len) { i = 0; t = 0; }
    playing = true;
    once = false;
  }
  function pause() { playing = false; once = false; }

  return {
    at, go, play, pause,
    toggle() { if (playing) pause(); else play(); },
    next(o) { go(i + 1, o); },
    prev(o) { go(i - 1, o); },
    resize(next) {
      n = next;
      if (i >= n) { i = Math.max(0, n - 1); t = 0; pause(); }
      if (!n) pause();
    },
    tick(dt) {
      if (!playing && !once) return;
      t += dt;
      if (once) {
        if (t >= thenAt + HOLD) { t = Math.min(t, thenAt + HOLD); once = false; }
        return;
      }
      if (t < len) return;
      if (i < n - 1) { i += 1; t = 0; }
      else { t = len; playing = false; }
    },
  };
}
