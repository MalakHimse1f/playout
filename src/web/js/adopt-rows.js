// Rows and words for the adopt page (PL-056), pure so tests read them as the page does. One row per file: a change
// that writes several files (Playout's own .playout/ files) shows each as its own row, and they share one answer.

import { blockedBy } from '../../core/adopt.js';

/** [{ change, rel, to, kind: 'create'|'move'|'rewrite'|'kept', text, diff, why, lead, together }]: one per file. */
export function proposalRows(changes) {
  return changes.flatMap((c) => {
    const parts = c.parts?.length ? c.parts : [{ rel: c.rel, kind: c.kind, text: c.text, diff: c.diff, why: c.why }];
    return parts.map((p, i) => ({ change: c, rel: p.rel, to: c.parts ? undefined : c.to, kind: p.kind, text: p.text, diff: p.diff, why: p.why ?? c.why, lead: i === 0, together: parts.length }));
  });
}

/**
 * What Make these changes will do, from the structure changes and the import's rewrites: counts per kind of file,
 * each moved or rewritten file by name with where it goes, and a promise about the planning files that is true.
 */
export function summaryWords(structure, rewrites, items = []) {
  // Only what will be made counts: an accepted change whose need is not accepted is named apart, with why.
  const blocked = blockedBy([...structure, ...rewrites, ...items]);
  const out = new Set(blocked.map((b) => b.id));
  const accepted = proposalRows(structure.filter((c) => c.decision === 'accept' && !out.has(c.id))).filter((r) => r.kind !== 'kept');
  const extra = rewrites.filter((c) => c.decision === 'accept' && !out.has(c.id)).map((c) => ({ change: c, rel: c.rel, kind: 'rewrite', why: c.why }));
  const all = [...accepted, ...extra];
  const n = (kind) => all.filter((r) => r.kind === kind).length;
  const changed = all.filter((r) => r.kind === 'move' || r.kind === 'rewrite').map((r) => (r.kind === 'move'
    ? `${r.rel} in "${r.change.label}" moves to ${r.to}. Its bytes do not change.`
    : `${r.rel} in "${r.change.label}" is rewritten: ${r.why}`));
  return {
    counts: `${n('create')} created, ${n('move')} moved, ${n('rewrite')} rewritten.`,
    changed,
    notMade: blocked.map((b) => `${b.title ?? `${b.rel} in "${b.label}"`}: ${b.why}`),
    blocked,
    promise: changed.length
      ? 'Nothing is deleted. Only the files named here change, and each original is kept. Undo stays available afterwards.'
      : 'Nothing is deleted. Your planning files are not changed. Originals are kept, and Undo stays available afterwards.',
  };
}
