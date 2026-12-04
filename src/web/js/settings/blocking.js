// What holds up a save or a next step, shown where it is. Each item that has to change before a person can
// go on wears the warning yellow (a full border and fill, the Backlog's blocker warning), a person can be
// taken to it, and the mark leaves as soon as the item is fixed.
//
// An item is marked on the page with data-block="<key>". Nothing here knows what the keys mean.

import { reducedMotion } from '../ui.js';

const MARK = 'sx-block';

/**
 * Marks exactly the items named by `keys` inside `root`, and unmarks the rest of those `owns` says are its
 * own (all by default), so two savers on one page never clear each other's marks. Returns the keys found.
 */
export function markBlocking(root, keys, owns = () => true) {
  const wanted = new Set(keys);
  const found = new Set();
  for (const el of root.querySelectorAll('[data-block]')) {
    if (!owns(el.dataset.block)) continue;
    const on = wanted.has(el.dataset.block);
    if (on) found.add(el.dataset.block);
    if (el.classList.contains(MARK) === on) continue;
    el.classList.toggle(MARK, on);
    if (on) el.setAttribute('data-blocking', ''); else el.removeAttribute('data-blocking');
  }
  return found;
}

/** Marks one item until `fixed()` says it is fixed: checked whenever the person types or picks inside it. */
export function holdOn(el, fixed) {
  if (!el) return;
  el.classList.add(MARK);
  el.setAttribute('data-blocking', '');
  const check = () => {
    if (!fixed()) return;
    el.classList.remove(MARK);
    el.removeAttribute('data-blocking');
    el.removeEventListener('input', check);
    el.removeEventListener('click', check);
  };
  el.addEventListener('input', check);
  el.addEventListener('click', check);
}

/** Takes the person to a marked item: scrolled into view, the first thing in it focused, and a short spring. */
export function showBlocking(el) {
  if (!el) return false;
  el.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
  const field = el.matches('input, textarea, button, [tabindex]') ? el : el.querySelector('input:not([type="hidden"]):not([readonly]), textarea:not([readonly]), button:not([disabled]), [tabindex]');
  field?.focus({ preventScroll: true });
  el.classList.remove('sx-block-pulse');
  void el.offsetWidth; // restart the animation
  el.classList.add('sx-block-pulse');
  setTimeout(() => el.classList.remove('sx-block-pulse'), 900);
  return true;
}

/**
 * A button that waits on something the person has to fill in. It looks and reads as unavailable, and
 * pressing it anyway marks every item still missing and goes to the first, instead of doing nothing.
 *   held(button, { ready: () => bool, missing: () => [{ el, fixed: () => bool }] })
 */
export function held(button, { ready, missing }) {
  const wait = !ready();
  button.disabled = false;
  button.classList.toggle('held', wait);
  if (wait) button.setAttribute('aria-disabled', 'true'); else button.removeAttribute('aria-disabled');
  button.addEventListener('click', (e) => {
    if (ready()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    pointAt(missing());
  }, true);
  return button;
}

/** Marks every item of `items` ([{ el, fixed }]) not yet fixed, and goes to the first. */
export function pointAt(items) {
  const open = items.filter((item) => item?.el && !item.fixed());
  for (const item of open) holdOn(item.el, item.fixed);
  return showBlocking(open[0]?.el);
}
