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
