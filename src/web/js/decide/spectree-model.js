// What the spec tree in Decide holds: the confirmed facts as Background, then one scenario per decision,
// grouped under its Given. An option that is selected but not confirmed is previewed: its Then shows as
// tentative, and the Givens it rewrites and the decisions it adds or drops show before anything is chosen.
// No page code here, so it is tested on its own.

import * as R from '../../../core/record.js';

const KIND = { audience: 'Audience', outcome: 'Outcome', data: 'Data', platforms: 'Platforms', constraint: 'Constraint', dependency: 'Dependency' };

const safe = (fn, fallback) => { try { return fn(); } catch { return fallback; } };

function background(view, { mode, factId, picks }) {
  const record = view.record;
  const lines = view.facts.map((fact) => {
    const entry = record.facts[fact.id];
    const state = entry?.state === 'confirmed' ? 'done' : entry?.state === 'asked' ? 'asked' : 'open';
    const shown = (state === 'done' ? null : picks?.[fact.id]) ?? entry?.answer ?? fact.proposed;
    const answer = fact.answers.find((a) => a.id === shown);
    return {
      key: `f:${fact.id}`, id: fact.id, label: KIND[fact.kind] ?? fact.kind, question: fact.q,
      // The Platforms fact reads as the devices this feature ships to, however they were chosen.
      text: (fact.kind === 'platforms' && view.devices?.length ? view.devices.join(', ') : answer?.label) ?? 'Not answered',
      state, assumed: entry?.state === 'assumed',
      cur: mode === 'facts' && factId === fact.id,
    };
  });
  return { lines, confirmed: lines.filter((l) => l.state === 'done').length, total: lines.length };
}

/** The record as it would be with the selected option chosen. */
function previewOf(record, decisionId, sel) {
  if (!decisionId || !sel || record.choices[decisionId]?.option === sel) return record;
  const thin = Object.fromEntries(Object.entries(record.thin ?? {}).filter(([id]) => id !== decisionId));
  return { ...record, choices: { ...record.choices, [decisionId]: { ...record.choices[decisionId], option: sel } }, thin };
}

/**
 * specTree({ view, mode, factId, decisionId, sel, picks })
 * → { title, background: { lines, confirmed, total }, drawn, items, dropped, decided, total }
 * `items` alternate { type: 'given', key, id, ids, text, cur } (`id`: its first scenario, `ids`: all under it) and { type: 'scenario', key, id, when, then, ... } in path order.
 * `dropped`: decisions off the path that something has been said about, so nothing said is lost from sight.
 */
export function specTree({ view, mode, factId = null, decisionId = null, givenId = null, sel = null, picks = {} }) {
  const record = view.record;
  const base = view.path;
  const current = mode === 'decision' ? decisionId : null;
  const preview = previewOf(record, current, sel);
  const path = preview === record ? base : safe(() => R.path(preview), base);
  const items = [];
  const seen = new Map();
  let last = null;

  for (const d of path) {
    if (d.given !== last) {
      last = d.given;
      const n = seen.get(d.given) ?? 0;
      seen.set(d.given, n + 1);
      // named by the first scenario under it: what a Given is, is where those scenarios start
      items.push({ type: 'given', key: `g:${n}:${d.given}`, id: d.id, ids: [], text: safe(() => R.given(preview, d), d.given), cur: mode === 'given' && givenId === d.id });
    }
    items.findLast((x) => x.type === 'given').ids.push(d.id);
    const chosen = record.choices[d.id]?.option ?? null;
    const cur = current === d.id;
    const pick = cur && sel ? sel : preview.choices[d.id]?.option ?? null;
    const tentative = cur && Boolean(sel) && sel !== chosen;
    const thin = Boolean(preview.thin?.[d.id]);
    const option = thin ? safe(() => R.thinOption(d), null) : d.options.find((o) => o.id === pick);
    const onPath = base.some((x) => x.id === d.id);
    const done = Boolean(chosen) && !cur;
    const tags = [
      d.kind === 'screen' ? null : 'diagram',
      onPath ? null : 'new',
      done && safe(() => R.sliceOf(record, d.id), 1) === 2 ? `slice ${R.sliceNumber(record) + 1}` : null,
      thin && option ? 'for now' : null,
    ].filter(Boolean);
    items.push({
      type: 'scenario', key: `d:${d.id}`, id: d.id, title: d.title, when: d.when,
      then: pick && option ? option.then : null, tentative, done, cur, open: onPath, tags,
    });
  }

  const dropped = view.decisions
    .filter((d) => !path.some((x) => x.id === d.id))
    .filter((d) => (record.comments ?? []).some((c) => c.on.ref === d.id || c.on.ref.startsWith(`${d.id}/`)))
    .map((d) => ({ key: `x:${d.id}`, id: d.id, title: d.title }));

  const drawn = Boolean(view.has.decisions);
  return {
    title: record.title,
    background: background(view, { mode, factId, picks }),
    drawn,
    items: drawn ? items : [],
    dropped: drawn ? dropped : [],
    decided: drawn ? path.filter((d) => record.choices[d.id]?.option).length : 0, // what is stored: trying on takes nothing back
    total: drawn ? path.length : 0,
  };
}

const scenarios = (tree) => new Map((tree?.items ?? []).filter((x) => x.type === 'scenario').map((x) => [x.key, x]));

/** The Given lines whose words changed between two drawings of the tree. */
export function rewritten(before, after) {
  const old = new Map((before?.items ?? []).filter((x) => x.type === 'given').map((x) => [x.key, x.text]));
  return after.items.filter((x) => x.type === 'given' && old.has(x.key) && old.get(x.key) !== x.text).map((x) => x.key);
}

/** The scenarios whose Then was just confirmed: new, or only tried on until now. */
export function landed(before, after) {
  if (!before) return [];
  const old = scenarios(before);
  return [...scenarios(after).values()]
    .filter((x) => x.then && !x.tentative)
    .filter((x) => { const was = old.get(x.key); return was && (!was.then || was.tentative || was.then !== x.then); })
    .map((x) => x.key);
}
