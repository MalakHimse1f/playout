// Scroll and motion behavior of a wireframe screen (PL-195): a small set of named behaviors, each on one part,
// with its trigger and its start and end states. Pure: data in, words and attributes out.
//
// A screen lists them in `behaviors`, the way it lists `notes`:
//   { part, kind: 'collapse-on-scroll', from: 280, to: 64 }   the part's height goes from `from` to `to` points
//   { part, kind: 'hide-on-scroll' }                          hides on scroll down, shows again on scroll up
//   { part, kind: 'show-on-scroll', at: 120 }                 appears once the content has scrolled `at` points
//   { part, kind: 'sticky' }                                  pins to the top edge when it reaches it
//   { part, kind: 'parallax', rate: 0.5 }                     moves at `rate` of the scroll speed
// `part` is a part id on the screen, `nav` (the navigation bar), `tabs` (the tab bar) or a library pattern on the
// screen (`fab`). The wireframe draws each as a still with a quiet marker; Layout and the prototype play them as the
// device scrolls (src/web/js/layout/scroll.js, styles in src/web/css/wire.css).

export const BEHAVIOR_KINDS = ['collapse-on-scroll', 'hide-on-scroll', 'show-on-scroll', 'sticky', 'parallax'];
/** Parts that are not nodes but can carry a behavior. A library pattern on the screen can too, by its id. */
export const BEHAVIOR_BARS = ['nav', 'tabs'];
/** What a bar can do: it is pinned to its edge already, so it only hides or shows (PL-207). */
export const BAR_KINDS = ['hide-on-scroll', 'show-on-scroll'];

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const num = (v, fallback, lo, hi) => {
  const n = Number(v);
  return Number.isFinite(n) && v !== null && v !== '' ? Math.min(hi, Math.max(lo, Math.round(n))) : fallback;
};
const FADE = 24; // points of scroll over which a show-on-scroll part fades in

/** The behaviors of a screen, cleaned: a known kind on a named part, with every number it needs. One per part. */
export function behaviorsOf(screen) {
  const list = Array.isArray(screen?.behaviors) ? screen.behaviors : [];
  const seen = new Set();
  const out = [];
  for (const b of list) {
    if (!isObj(b) || !BEHAVIOR_KINDS.includes(b.kind) || typeof b.part !== 'string' || !b.part || seen.has(b.part)) continue;
    seen.add(b.part);
    const one = { part: b.part, kind: b.kind };
    if (b.kind === 'collapse-on-scroll') {
      one.from = num(b.from, 280, 1, 2000);
      one.to = num(b.to, 64, 1, 2000);
    }
    if (b.kind === 'show-on-scroll') one.at = num(b.at, 120, 0, 4000);
    if (b.kind === 'parallax') one.rate = Math.min(1, Math.max(0, Number.isFinite(Number(b.rate)) && b.rate !== null ? Number(b.rate) : 0.5));
    out.push(one);
  }
  return out;
}

const pct = (rate) => `${Math.round(rate * 100)}%`;

/**
 * A behavior in words, as Layout's inspector and the written spec say it:
 * { label (the marker), name, trigger, start, end, distance }.
 */
export function describeBehavior(b) {
  switch (b.kind) {
    case 'collapse-on-scroll': {
      // `drawn`: the height the drawing stands at when it is taller than `from` (measured, PL-207). It plays from there.
      const from = b.drawn > b.from ? b.drawn : b.from;
      const shrinks = b.to < from;
      return {
        label: shrinks ? 'shrinks on scroll' : 'grows on scroll',
        name: shrinks ? 'Collapse on scroll' : 'Grow on scroll',
        trigger: 'Scroll down; scrolling back up reverses it',
        start: from === b.from ? `${b.from} pt tall` : `${from} pt tall as drawn (stated ${b.from} pt)`,
        end: shrinks ? `${b.to} pt tall, pinned to the top as a compact bar` : `${b.to} pt tall`,
        distance: `Over the first ${Math.abs(from - b.to)} pt of scroll`,
      };
    }
    case 'hide-on-scroll':
      return {
        label: 'hides on scroll',
        name: 'Hide on scroll down, show on scroll up',
        trigger: 'Scroll down hides it; scroll up shows it again',
        start: 'Shown',
        end: 'Hidden, slid off the nearest edge',
        distance: 'As soon as the scroll direction changes',
      };
    case 'show-on-scroll':
      return {
        label: 'shows on scroll',
        name: 'Show on scroll',
        trigger: `Scroll down past ${b.at} pt; scrolling back above hides it`,
        start: 'Hidden',
        end: 'Shown',
        distance: `Fades in over ${FADE} pt after ${b.at} pt of scroll`,
      };
    case 'sticky':
      return {
        label: 'sticks on scroll',
        name: 'Sticky',
        trigger: 'Scroll down',
        start: 'In place in the content',
        end: 'Pinned to the top edge while the content scrolls under it',
        distance: 'From the moment it reaches the top edge',
      };
    case 'parallax':
      return {
        label: 'parallax',
        name: 'Parallax',
        trigger: 'Scroll',
        start: 'In place',
        end: `Moves at ${pct(b.rate)} of the scroll speed, behind the content`,
        distance: 'For as long as it is on screen',
      };
    default:
      return { label: b.kind, name: b.kind, trigger: '', start: '', end: '', distance: '' };
  }
}

/** One sentence for a builder: what the part does, its trigger, start and end states and distance. */
export function behaviorSentence(b, partName = b.part) {
  const d = describeBehavior(b);
  return `${partName}: ${d.name}. Trigger: ${d.trigger}. Start: ${d.start}. End: ${d.end}. ${d.distance}.`;
}

/** How far a player scrolls to show every behavior of a screen through to its end state, in points. */
export function scrollRange(list) {
  let far = 320;
  for (const b of list) {
    // A drawing may stand taller than `from`: room for that too.
    if (b.kind === 'collapse-on-scroll') far = Math.max(far, Math.abs(b.from - b.to) + 240);
    if (b.kind === 'show-on-scroll') far = Math.max(far, b.at + FADE + 160);
  }
  return far;
}

// A curved arrow: the quiet sign that a part moves.
const GLYPH = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11.5V7.5a4 4 0 0 1 8 0v4"/><path d="M8.5 9.5l2.5 2.5 2.5-2.5"/></svg>';

/**
 * What the drawing adds to the part that carries a behavior: attributes, CSS variables for its style, and the marker.
 * The CSS in wire.css draws the still from these and plays them from the player's --wf-y and data-wf-dir.
 */
export function behaviorMark(b, { edge = 'bottom' } = {}) {
  const vars = [];
  if (b.kind === 'collapse-on-scroll') vars.push(`--wf-from:${b.from}`, `--wf-to:${b.to}`);
  if (b.kind === 'show-on-scroll') vars.push(`--wf-at:${b.at}`);
  if (b.kind === 'parallax') vars.push(`--wf-lag:${Math.round((1 - b.rate) * 100) / 100}`);
  const { label } = describeBehavior(b);
  return {
    attr: ` data-wf-behavior="${b.kind}"${b.kind === 'hide-on-scroll' ? ` data-wf-edge="${edge === 'top' ? 'top' : 'bottom'}"` : ''}`,
    style: vars.join(';'),
    mark: `<span class="wf-behave" title="${label}">${GLYPH}<span>${label}</span></span>`,
  };
}
