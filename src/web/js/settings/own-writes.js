// playout.json revisions Playout's own saves moved the file between, per project, while this page is open (PL-157).
// A save names the revision it was read at and the server writes only over that revision (section 6), so a move
// from one to the next is Playout's own write and no outside edit. A settings draft left open with unsaved edits
// takes such a move as a new base for its edits, by value, instead of refusing them as an outside change.

const moves = new Map(); // project id → Map(revision written over → revision written)

const REVISION = /^[0-9a-f]{64}$/;

/** Notes that a save of playout.json in `project` wrote revision `to` over revision `from`. */
export function wroteSettings(project, from, to) {
  if (!REVISION.test(from ?? '') || !REVISION.test(to ?? '') || from === to) return;
  if (!moves.has(project)) moves.set(project, new Map());
  moves.get(project).set(from, to);
}

/** Whether playout.json in `project` went from revision `from` to `to` by Playout's own saves alone. */
export function ownSettingsMove(project, from, to) {
  const known = moves.get(project);
  const seen = new Set();
  for (let at = from; known && at !== undefined && !seen.has(at); at = known.get(at)) {
    if (at === to) return true;
    seen.add(at);
  }
  return false;
}
