// A pin's bubble opens where it shows in full: to the side of the pin that has room inside the canvas, slid along
// when neither side has, and downward when opening upward would put it under a stuck heading. Measured each time it
// opens, so it holds at any scroll, zoom and width.

const HEADS = '.ly-cols, .ly-rh';
const EDGE = 4;

/** The nearest box that clips `el`, inside its scrollbars, or the window. */
function clipOf(el) {
  for (let a = el.parentElement; a; a = a.parentElement) {
    const s = getComputedStyle(a);
    if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
    const r = a.getBoundingClientRect();
    const left = r.left + a.clientLeft, top = r.top + a.clientTop;
    return { el: a, left, top, right: left + a.clientWidth, bottom: top + a.clientHeight };
  }
  return { el: document, left: 0, top: 0, right: innerWidth, bottom: innerHeight };
}

/** Sets `fl` (opens left, above the pin), `--cp-dx` (slid right by) and `dn` (opens downward) on a `.cp-pin`. */
export function fitBubble(pin) {
  const bubble = pin.querySelector(':scope > .cp-bubble');
  if (!bubble) return;
  const clip = clipOf(pin);
  const p = pin.getBoundingClientRect();
  const w = bubble.offsetWidth, h = bubble.offsetHeight; // laid-out size, before the opening transform
  const fl = p.left + 34 + w > clip.right - EDGE;
  const dx = fl ? Math.max(0, clip.left + EDGE - (p.left - 8 - w)) : 0;
  const left = fl ? p.left - 8 - w + dx : p.left + 34;
  let limit = clip.top;
  for (const head of clip.el.querySelectorAll(HEADS)) {
    const r = head.getBoundingClientRect();
    if (r.top < p.top && r.right > left && r.left < left + w) limit = Math.max(limit, r.bottom);
  }
  pin.classList.toggle('fl', fl);
  pin.classList.toggle('dn', p.top - (fl ? 34 : 0) - h < limit + EDGE);
  pin.style.setProperty('--cp-dx', `${dx}px`);
}
