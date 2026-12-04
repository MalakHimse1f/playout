// Time in the compiled mock. The mock is plain slides: each scenario is three of them, its Given, its When
// and its Then. Play walks the slides in order and stops on the last. Stepping or picking a slide pauses.

export const BEATS = ['given', 'when', 'then'];

/** How long each beat stays up while playing, ms. The Then stays longest: it is the answer. */
const DWELL = { given: 1800, when: 1800, then: 2800 };

export function createClock({ count = 0, dwell = DWELL } = {}) {
  let n = count;
  let i = 0, b = 0, t = 0, playing = false;
  const last = () => n * BEATS.length - 1;
  const index = () => i * BEATS.length + b;
  const at = () => ({ i, beat: BEATS[b], playing, slide: index(), slides: n * BEATS.length });

  function to(slide) {
    if (!n) return;
    const s = Math.max(0, Math.min(last(), slide));
    i = Math.floor(s / BEATS.length);
    b = s % BEATS.length;
    t = 0;
  }
  function pause() { playing = false; }

  return {
    at, pause,
    /** Shows one scenario at one beat (its Given by default) and stops playing. */
    go(scenario, beat = 'given') {
      if (!n) return;
      pause();
      to(Math.max(0, Math.min(n - 1, scenario)) * BEATS.length + Math.max(0, BEATS.indexOf(beat)));
    },
    play() {
      if (!n) return;
      if (index() === last()) to(0);
      playing = true;
      t = 0;
    },
    toggle() { if (playing) pause(); else this.play(); },
    next() { pause(); to(index() + 1); },
    prev() { pause(); to(index() - 1); },
    resize(next) {
      n = next;
      if (!n) { i = 0; b = 0; t = 0; pause(); return; }
      if (i >= n) { i = n - 1; b = 0; t = 0; pause(); }
    },
    /** Moves time on while playing. Returns true when the slide changed. */
    tick(dt) {
      if (!playing) return false;
      t += dt;
      if (t < dwell[BEATS[b]]) return false;
      if (index() >= last()) { pause(); return false; }
      to(index() + 1);
      return true;
    },
  };
}
