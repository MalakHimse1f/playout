// What one Given in Decide holds: the scenarios that start from it, the words in it that a fact or an earlier
// choice wrote, and the earlier choices that put its scenarios on the path. No page code here, so it is tested
// on its own. A Given is named by its first scenario, as the spec tree names it.

import * as R from '../../../core/record.js';

const KIND = { audience: 'Audience', outcome: 'Outcome', data: 'Data', platforms: 'Platforms', constraint: 'Constraint', dependency: 'Dependency' };
const safe = (fn, fallback) => { try { return fn(); } catch { return fallback; } };
const lower = (t) => String(t ?? '').toLowerCase();

/** The runs of decisions on the path that share a Given, in path order: [{ id, ids }]. */
export function givenRuns(view) {
  const runs = [];
  let last = null;
  for (const d of view.path) {
    if (d.given !== last) { runs.push({ id: d.id, ids: [] }); last = d.given; }
    runs.at(-1).ids.push(d.id);
  }
  return runs;
}

/** What wrote a span of the words: the fact or the chosen option an effect came from. */
function sourceOf(view, source) {
  if (source?.kind === 'fact') {
    const fact = view.facts.find((f) => f.id === source.id);
    const entry = view.record.facts[source.id];
    const answer = fact?.answers.find((a) => a.id === (entry?.answer ?? source.answer));
    return {
      kind: 'fact', id: source.id, label: KIND[fact?.kind] ?? 'Fact', question: fact?.q ?? '', answer: answer?.label ?? '',
      state: entry?.state === 'confirmed' ? 'confirmed' : entry?.state === 'assumed' ? 'assumed' : entry?.state === 'asked' ? 'asked' : 'proposed',
    };
  }
  if (source?.kind === 'option') {
    const d = view.decisions.find((x) => x.id === source.id);
    return { kind: 'decision', id: source.id, label: 'Earlier choice', question: d?.title ?? '', answer: d?.options.find((o) => o.id === source.option)?.name ?? '', state: 'chosen' };
  }
  return null;
}

/** Splits `text` into plain runs and the spans an effect wrote: [{ text, source? }]. */
export function wordsOf(text, spans) {
  const marks = [];
  for (const span of spans) {
    const at = lower(text).indexOf(lower(span.to));
    if (at < 0 || !span.to) continue;
    const end = at + span.to.length;
    if (marks.some((m) => at < m.end && end > m.start)) continue;
    marks.push({ start: at, end, source: span.source, from: span.from });
  }
  marks.sort((a, b) => a.start - b.start);
  const out = [];
  let i = 0;
  for (const m of marks) {
    if (m.start > i) out.push({ text: text.slice(i, m.start) });
    out.push({ text: text.slice(m.start, m.end), source: m.source, from: m.from });
    i = m.end;
  }
  if (i < text.length) out.push({ text: text.slice(i) });
  return out;
}

/**
 * givenOf(view, id) → null | {
 *   id, ids, n, of, text, original, words: [{ text, source? }], sources: [...unique sources],
 *   scenarios: [{ id, title, when, then, chosen, open }], because: [{ id, title, option }]
 * }
 * `id` is the first scenario under the Given. `n` is its place among the Givens on the path, `of` how many there are.
 */
export function givenOf(view, id) {
  const runs = givenRuns(view);
  const at = runs.findIndex((r) => r.id === id || r.ids.includes(id));
  if (at < 0) return null;
  const run = runs[at];
  const record = view.record;
  const first = view.path.find((d) => d.id === run.id);
  const text = safe(() => R.given(record, first), first.given);
  const spans = safe(() => R.effects(record), [])
    .filter((e) => e.t === 'given' && e.to)
    .map((e) => ({ to: e.to, from: e.from, source: sourceOf(view, e.source) }))
    .filter((e) => e.source);
  const words = wordsOf(text, spans);
  const sources = [];
  for (const w of words) if (w.source && !sources.some((s) => s.kind === w.source.kind && s.id === w.source.id)) sources.push(w.source);

  const scenarios = run.ids.map((did) => {
    const d = view.path.find((x) => x.id === did);
    const option = d.options.find((o) => o.id === record.choices[did]?.option);
    return { id: did, title: d.title, when: d.when, then: option?.then ?? null, chosen: option?.name ?? null };
  });

  // the earlier choices that put these scenarios on the path
  const because = [];
  const add = (decisionId, optionId) => {
    if (run.ids.includes(decisionId) || because.some((b) => b.id === decisionId)) return;
    const d = view.decisions.find((x) => x.id === decisionId);
    if (!d) return;
    const pick = optionId ?? record.choices[decisionId]?.option;
    because.push({ id: decisionId, title: d.title, option: d.options.find((o) => o.id === pick)?.name ?? null });
  };
  for (const did of run.ids) {
    const d = view.path.find((x) => x.id === did);
    for (const need of d.needs ?? []) add(need.ref, need.is);
    for (const other of view.path) {
      const option = other.options.find((o) => o.id === record.choices[other.id]?.option);
      if ((option?.effects ?? []).some((e) => e.t === 'adds' && e.d === did)) add(other.id, option.id);
    }
  }

  return { id: run.id, ids: run.ids, n: at + 1, of: runs.length, text, original: first.given, words, sources, scenarios, because };
}
