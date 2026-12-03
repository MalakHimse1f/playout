// What research ends on: a count of what it found and what is left to decide (spec 7.2).
// A number is given only once it is known: how many decisions are the team's waits for them to be drawn.

const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const listed = (words) => words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words.join('');

/** What convention answers, from both stages, each line counted once. */
function settledCount(record) {
  const lines = [...(record.stage.research?.settled ?? []), ...(record.stage.decisions?.settled ?? [])];
  return new Set(lines.map((l) => l.text.trim().toLowerCase())).size;
}

/**
 * researchCount(view) → null before research has run, else
 * { found: { findings, components, conventions }, settled, yours, total, open, facts: { total, unconfirmed, line },
 *   decisions: [{ id, title, kind, chosen }], headline, left }
 * `yours`, `total` and `open` are null until the decisions are drawn.
 */
export function researchCount(view) {
  const record = view?.record;
  const research = record?.stage.research;
  if (!research) return null;
  const ground = record.stage.ground;
  const found = { findings: research.findings.length, components: ground?.catalog.length ?? 0, conventions: ground?.conventions.length ?? 0 };
  const settled = settledCount(record);
  const waiting = view.facts.filter((f) => record.facts[f.id]?.state !== 'confirmed');
  const names = listed(waiting.map((f) => f.kind));
  const facts = { total: view.facts.length, unconfirmed: waiting.length, line: waiting.length ? `First, ${many(waiting.length, 'fact')} to confirm: ${names}.` : null };
  const base = { found, settled, facts };

  if (!view.has.decisions) {
    const left = !view.has.facts ? 'the facts come next, then the decisions only your team can make.'
      : facts.unconfirmed ? `${many(facts.unconfirmed, 'fact')} to confirm, then the decisions only your team can make.`
        : 'the decisions only your team can make. They are drawn next.';
    return {
      ...base, yours: null, total: null, open: null, decisions: [],
      headline: `Research found ${many(found.findings, 'finding')}. Convention already answers ${many(settled, 'question')}.`,
      left: `Left to decide: ${left}`,
    };
  }

  const decisions = view.path.map((d) => ({ id: d.id, title: d.title, kind: d.kind, chosen: Boolean(record.choices[d.id]) }));
  const yours = decisions.length;
  const total = settled + yours;
  const open = decisions.filter((d) => !d.chosen).length;
  return {
    ...base, yours, total, open, decisions,
    headline: `${many(total, 'decision')} in this feature. ${yours} ${yours === 1 ? 'is' : 'are'} yours.`,
    left: open ? `Left to decide: ${open} of your ${yours}.` : 'Nothing is left to decide. Every one of yours has an answer.',
  };
}
