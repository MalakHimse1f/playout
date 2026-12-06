// The workspace bar puts its steps before Agent activity's words (PL-371): the control's title and time get only the
// room the step tabs leave, so whether the tabs stay tabs or fold into their picker (segmented.js) never turns on what
// the title says.
//
// That room is the words' width now plus the tabs' slack. As the bar's middle column takes what the sides leave, the
// sum is the same whatever the title says or whether it shows, so setting it settles at once. The title is cut to what
// is left after the time; under 40px the title and time give way to the spinner (the words stay in the control's name
// and hover title). Where the tabs cannot fit even then, they are in their picker anyway, and the words keep the bar's
// own cap beside it.

const FLOOR = 40;   // the least title worth showing
const CLOCK = 40;   // room kept for the time while none shows: "12m 05s" in the control's type

/** Keeps the room of the activity control's words in `top` (a `.top` with `.steps`) up to date. Returns the cleanup. */
export function giveStepsRoom(top) {
  const middle = top.querySelector('.top-c');
  const steps = top.querySelector('.steps');
  if (!middle || !steps) return () => {};
  const width = (el) => el.getBoundingClientRect().width;
  const px = (css, prop) => parseFloat(css[prop]) || 0;
  const shown = (el) => el.getClientRects().length > 0;

  function fit() {
    const title = top.querySelector('.act-bt');
    const time = top.querySelector('.act-bc');
    const tabs = [...steps.children].filter((el) => el.matches('.step') && el.offsetWidth);
    if (!title || !time || !tabs.length || !middle.offsetWidth) return;
    // What the tabs need, as segmented.js measures it.
    const css = getComputedStyle(steps);
    const need = tabs.reduce((sum, tab) => sum + width(tab), 0) + (tabs.length - 1) * px(css, 'columnGap')
      + px(css, 'paddingLeft') + px(css, 'paddingRight') + px(css, 'borderLeftWidth') + px(css, 'borderRightWidth');
    const gap = px(getComputedStyle(title.parentElement), 'columnGap');
    const used = [title, time].reduce((sum, el) => sum + (shown(el) ? width(el) + gap : 0), 0);
    const room = Math.floor(used + width(middle) - need);
    const titleRoom = room - (shown(time) ? width(time) : CLOCK) - 2 * gap;
    top.classList.toggle('act-tight', titleRoom < FLOOR && room >= 0);
    if (titleRoom >= FLOOR) top.style.setProperty('--act-room', `${Math.floor(titleRoom)}px`);
    else top.style.removeProperty('--act-room');
  }

  // A frame later, as segmented.js does: a change made in the observer's own callback would resize what it watches.
  let frame = 0;
  const resize = new ResizeObserver(() => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; fit(); }); });
  resize.observe(middle);
  resize.observe(steps);
  return () => {
    resize.disconnect();
    cancelAnimationFrame(frame);
    top.classList.remove('act-tight');
    top.style.removeProperty('--act-room');
  };
}
