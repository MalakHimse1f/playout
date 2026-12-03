// The captions under a layout screen's drawing. Nothing here touches the page.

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
    return sameAs ? `${overKind(raw)} as on ${sameAs.name}, over ${below} as drawn here` : `${overKind(raw)} over ${below}`;
  }
  if (!sameAs) return '';
  return `Same as ${sameAs.device}${long || sameAs.device === col.device ? `, ${sameAs.label.toLowerCase()}` : ''}`;
}
