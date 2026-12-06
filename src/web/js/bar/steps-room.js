// The workspace bar puts its steps before Agent activity's words (PL-371): the control's title and time get only the
// room the step tabs leave, so whether the tabs stay tabs or fold into their picker (segmented.js) never turns on what
// the title says.
//
// That room is the words' width now plus the tabs' slack. As the bar's middle column takes what the sides leave, the
// sum is the same whatever the title says or whether it shows, so setting it settles at once. The title is cut to what
// is left after the time, after a whole word, so it never ends in a few letters of one ("Waiting…", not "Waiting f…");
// with no room for its first word (or under 40px) the title and time give way to the spinner (the words stay in the
// control's name and hover title). Where the tabs cannot fit even then, they are in their picker anyway, and the words
// keep the bar's own cap beside it, cut after a whole word too.

const FLOOR = 40;   // the least title worth showing
const CLOCK = 40;   // room kept for the time while none shows: "12m 05s" in the control's type
const CAP = 220;    // the title's cap when the bar sets none (activity.css)
const DOTS = '…';

/**
 * The widest the title may be, up to `room`, so that cut with an ellipsis it ends after a whole word: `room` when the
 * text fits whole, else its first words up to the last one that fits with the dots. 0 when not even the first does.
 * `measure(s)` is the width of `s` in the title's type.
 */
export function wordRoom(text, room, measure) {
  if (measure(text) <= room) return room;
  const dots = measure(DOTS);
  let best = 0;
  for (const word of text.matchAll(/\S+/g)) {
    const end = word.index + word[0].length;
    if (end >= text.length) break;
    const width = measure(text.slice(0, end)) + dots;
    if (width > room) break;
    best = width;
  }
  // A pixel over the words and dots, far short of the space after them, so the browser cuts there and only there.
  return best ? Math.min(room, Math.ceil(best) + 1) : 0;
}

/** Keeps the room of the activity control's words in `top` (a `.top` with `.steps`) up to date. Returns the cleanup. */
export function giveStepsRoom(top) {
  const middle = top.querySelector('.top-c');
  const steps = top.querySelector('.steps');
  if (!middle || !steps) return () => {};
  const width = (el) => el.getBoundingClientRect().width;
  const px = (css, prop) => parseFloat(css[prop]) || 0;
  const shown = (el) => el.getClientRects().length > 0;
  const pen = document.createElement('canvas').getContext('2d');
  const measurer = (el) => {
    const css = getComputedStyle(el);
    pen.font = `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
    if ('letterSpacing' in pen) pen.letterSpacing = css.letterSpacing === 'normal' ? '0px' : css.letterSpacing;
    return (s) => pen.measureText(s).width;
  };
  const set = (name, value) => {
    if (value == null) top.style.removeProperty(name);
    else if (top.style.getPropertyValue(name) !== value) top.style.setProperty(name, value);
  };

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
    const titleRoom = Math.floor(room - (shown(time) ? width(time) : CLOCK) - 2 * gap);
    const cap = parseFloat(getComputedStyle(title).getPropertyValue('--act-title')) || CAP;
    const text = title.textContent;
    if (room < 0) { // the tabs are in their picker anyway: the bar's cap, at a word's end
      const words = wordRoom(text, cap, measurer(title));
      top.classList.remove('act-tight');
      set('--act-room', words && words < cap ? `${words}px` : null);
      return;
    }
    const words = titleRoom >= FLOOR ? wordRoom(text, Math.min(cap, titleRoom), measurer(title)) : 0;
    top.classList.toggle('act-tight', !words);
    set('--act-room', words ? `${words}px` : null);
  }

  // A frame later, as segmented.js does: a change made in the observer's own callback would resize what it watches.
  let frame = 0;
  const refit = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; fit(); }); };
  const resize = new ResizeObserver(refit);
  resize.observe(middle);
  resize.observe(steps);
  // A new title cut in the same room leaves every width as it was: its words are heard here (not the ticking time).
  const words = new MutationObserver((records) => {
    if (records.some((r) => !(r.target.nodeType === Node.ELEMENT_NODE ? r.target : r.target.parentElement)?.closest('.act-bc'))) refit();
  });
  words.observe(top, { subtree: true, childList: true, characterData: true });
  document.fonts?.addEventListener('loadingdone', refit); // the title's type, measured above, has come
  return () => {
    resize.disconnect();
    words.disconnect();
    document.fonts?.removeEventListener('loadingdone', refit);
    cancelAnimationFrame(frame);
    top.classList.remove('act-tight');
    top.style.removeProperty('--act-room');
  };
}
