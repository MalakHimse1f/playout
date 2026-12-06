// What the Merge back and Discard dialogs say once some repositories merged and others did not (PL-095, PL-152).
// Words only, nothing here touches the page.

/** The work tree's parts split into the merged ones, `{ label, target, sha }`, and the labels of the rest. */
export function mergeState(parts) {
  return {
    merged: parts.filter((p) => p.merged).map((p) => ({ label: p.label, target: p.merged.target, sha: p.merged.sha })),
    rest: parts.filter((p) => !p.merged).map((p) => p.label),
  };
}

const isAre = (labels) => `${labels.join(' and ')} ${labels.length > 1 ? 'are' : 'is'}`;

/** Which parts are merged and stay merged, and which are not merged yet; null when none merged. */
export function mergedWords({ merged = [], rest = [] }) {
  if (!merged.length) return null;
  return [
    ...merged.map((m) => `${m.label} is merged into ${m.target} (${m.sha}) and stays merged.`),
    ...(rest.length ? [`${isAre(rest)} not merged yet.`] : []),
  ].join(' ');
}

/** The Discard dialog's subtitle: not merged, partly merged or merged. */
export function discardSub(branch, { merged = [], rest = [] }) {
  return `${branch}, ${!merged.length ? 'not merged' : rest.length ? 'partly merged' : 'merged'}`;
}

/** What discarding does to the merged parts: their commits stay on their target. */
export function discardMergedWords(state) {
  const said = mergedWords(state);
  return said && `${said} Discarding removes the work tree and the branch, not the commits ${state.merged.length > 1 ? 'they' : 'it'} brought to ${[...new Set(state.merged.map((m) => m.target))].join(' and ')}.`;
}
