// What Layout says: the intro before there is a layout, and the captions under a screen's drawing.
// Nothing here touches the page.

import * as R from '/core/record.js';

/** The exception slice 1 is over the allowance by, with how far over it is; null when it fits or none covers it. */
export function byException(view) {
  const { over = 0, unit } = view.totals;
  const granted = over > 0 ? R.exceptionFor(view.record, over) : null;
  return granted ? { by: granted.by, over: `${over} ${over === 1 ? unit.replace(/s$/, '') : unit}` } : null;
}

/** The intro once the choices are made and layout can run. */
export function readyWords(view) {
  const x = byException(view);
  const start = x ? `The choices are made. Slice ${R.sliceNumber(view.record)} is ${x.over} over the allowance, by an exception from ${x.by}.` : 'The choices are made and they fit.';
  return `${start} An agent now draws every screen of the slice on every device and pose, and names each part.`;
}

/** What a moment drawn over another screen is. */
export const overKind = (screen) => (!screen.alert ? 'Sheet' : screen.alert.style === 'dialog' ? 'Dialog' : 'Alert');

/**
 * The caption of one screen in one state, from what wireOf says of it ({ raw, sameAs, under }) and the
 * column it is shown in; '' when there is nothing to say. `long` names the borrowed state in full.
 * A moment that is only a sheet, alert or dialog borrows just that: the screen beneath is the one drawn here.
 */
export function wireNote({ raw, sameAs, under }, col, { long = false } = {}) {
  if (raw?.over) {
    const below = under?.name ?? raw.over;
    return sameAs ? `${overKind(raw)} copied from ${sameAs.name}, over this device's ${below}` : `${overKind(raw)} over ${below}`;
  }
  if (!sameAs) return '';
  return `Same as ${sameAs.device}${long || sameAs.device === col.device ? ` (${sameAs.label})` : ''}`;
}
