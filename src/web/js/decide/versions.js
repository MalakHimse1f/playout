/** Open new options belong to their version, even if two drafts propose the same option id. */
export function draftOptions(record, decision) {
  return record.comments.flatMap((thread) => thread.state !== 'open' ? [] : thread.versions.flatMap((version) => {
    if (version.kind !== 'new-option' || version.decision !== decision.id || !version.option?.id) return [];
    return [{ key: `draft:${thread.id}/${version.id}`, option: version.option, thread, version }];
  }));
}

export function settledDraft(record, decisionId, optionId) {
  for (const thread of record.comments) {
    if (thread.state !== 'settled') continue;
    const version = thread.versions.find((v) => v.id === thread.outcome);
    if (version?.kind === 'new-option' && version.decision === decisionId && version.option?.id === optionId) return version;
  }
  return null;
}

const BACKERS = ['product', 'engineering'];

/**
 * Picks a version on a comment from this seat. For product and engineering, picking is backing it: one press, no
 * reason asked. Once both seats back it, it is settled, so it is the choice. The Owner backs for both seats at once,
 * so their pick settles straight away (PL-612). Other seats only propose. Resolves to { record, backed, settled }, or
 * null when an operation was refused (applyOp has said why).
 */
export async function pickVersion(actions, { record, seat }, commentId, versionId) {
  let rec = record();
  if (!BACKERS.includes(seat) && seat !== 'owner') return { record: rec, backed: false, settled: false };
  const now = rec.comments.find((c) => c.id === commentId);
  if (seat === 'owner' ? !BACKERS.every((k) => now?.backing[k] === versionId) : now?.backing[seat] !== versionId) {
    rec = await actions.applyOp('back', commentId, versionId);
    if (!rec) return null;
  }
  const thread = rec.comments.find((c) => c.id === commentId);
  if (thread?.state !== 'open' || !BACKERS.every((k) => thread.backing[k] === versionId)) return { record: rec, backed: true, settled: false };
  const settled = await actions.applyOp('settle', commentId);
  return { record: settled ?? rec, backed: true, settled: Boolean(settled) };
}

/**
 * Picks an option of a decision that only a version can change: it goes in as a version on the decision's open
 * comment (`openId`; one is opened, naming the pick, when there is none) and is picked there. Nothing asks why.
 * Resolves to { commentId, record, backed, settled }, or null when an operation was refused.
 */
export async function proposePick(actions, { record, seat }, decision, option, openId) {
  let commentId = openId;
  if (!commentId) {
    const rec = await actions.applyOp('comment', { on: { kind: 'decision', ref: decision.id }, kind: 'requirement', text: `Choose “${option.name}” for “${decision.title}”.` });
    commentId = rec?.comments.at(-1)?.id;
    if (!commentId) return null;
  }
  const thread = record().comments.find((c) => c.id === commentId);
  let versionId = thread?.versions.find((v) => v.kind === 'other-option' && v.pick === option.id)?.id;
  if (!versionId) {
    const rec = await actions.applyOp('addVersion', commentId, { name: option.name, kind: 'other-option', pick: option.id, decision: decision.id, why: `Picked from the ${seat} seat.` });
    versionId = rec?.comments.find((c) => c.id === commentId)?.versions.at(-1)?.id;
    if (!versionId) return null;
  }
  const picked = await pickVersion(actions, { record, seat }, commentId, versionId);
  return picked && { commentId, ...picked };
}
