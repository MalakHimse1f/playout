// Plays the scroll and motion behavior of drawn frames (PL-195). The drawing says what each part does
// (src/core/behaviors.js) and wire.css draws it from three things this sets on the frame's root: --wf-y and
// data-wf-y (points scrolled), data-wf-dir (down or up, the last direction) and data-wf-moving (scrolled at all).
// The content itself scrolls for real, so sticky parts stick.
// Self-contained, no imports: the Spec prototype inlines this file as it is (src/server/prototype.js).

/** The points one CSS pixel is worth inside the frame under root. */
export function pointsPerPixel(root) {
  const body = root.querySelector('.wf-screen .wf-body') ?? root.querySelector('.wf');
  const wp = body ? parseFloat(getComputedStyle(body).getPropertyValue('--wp')) : NaN;
  return wp > 0 ? 1 / wp : 1;
}

/** Scrolls every screen under root to y points from the top, and plays each behavior there. Returns y. */
export function scrollFrame(root, to) {
  const y = Math.max(0, Math.round(Number(to) || 0));
  const was = Number(root.dataset.wfY) || 0;
  // Starting from the still: a collapsing part shrinks from the height it was drawn at.
  if (!root.hasAttribute('data-wf-y')) {
    for (const part of root.querySelectorAll('[data-wf-behavior="collapse-on-scroll"]')) {
      const wp = parseFloat(getComputedStyle(part).getPropertyValue('--wp')) || 1;
      part.style.setProperty('--wf-start', String(Math.round(part.offsetHeight / wp)));
    }
  }
  if (y > was) root.dataset.wfDir = 'down';
  else if (y < was) root.dataset.wfDir = 'up';
  if (y === 0) delete root.dataset.wfDir;
  root.dataset.wfY = String(y);
  root.style.setProperty('--wf-y', String(y));
  root.toggleAttribute('data-wf-moving', y > 0);
  // A part that shows on scroll is there to click only once it shows (wire.css hides it until then).
  for (const part of root.querySelectorAll('[data-wf-behavior="show-on-scroll"]')) {
    part.toggleAttribute('data-wf-shown', y > (parseFloat(part.style.getPropertyValue('--wf-at')) || 0));
  }
  for (const body of root.querySelectorAll('.wf-screen .wf-body')) {
    const wp = parseFloat(getComputedStyle(body).getPropertyValue('--wp')) || 1;
    // A drawing holds a few rows: room below them lets the content travel as far as the scroll goes.
    let room = body.querySelector(':scope > .wf-room');
    if (y > 0 && !room) {
      room = document.createElement('div');
      room.className = 'wf-room';
      room.setAttribute('aria-hidden', 'true');
      body.append(room);
    }
    if (room) {
      if (y > 0) room.style.height = `${Math.ceil(y * wp + body.clientHeight)}px`;
      else room.remove();
    }
    body.scrollTop = y * wp;
  }
  return y;
}

/** Back to the still: nothing scrolled, nothing playing. */
export function stillFrame(root) {
  scrollFrame(root, 0);
  delete root.dataset.wfY;
  root.style.removeProperty('--wf-y');
}
