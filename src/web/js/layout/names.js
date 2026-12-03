// The words behind the ids a record uses, for the places that show them to people. Nothing here touches the page.

import * as R from '/core/record.js';

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const quote = (text) => `“${String(text).replace(/[.:]+$/, '')}”`;
const ended = (text) => (/[.!?]$/.test(text) ? text : `${text}.`);
const spaced = (id) => id.replaceAll('-', ' ');

const FROM = {
  ground: {
    label: 'Project convention',
    find: (stage, id) => stage.ground?.conventions?.find((c) => c.id === id)?.text ?? stage.ground?.catalog?.find((c) => c.node === id)?.name,
  },
  research: {
    label: 'Research',
    find: (stage, id) => stage.research?.settled?.find((l) => l.id === id)?.text ?? stage.research?.findings?.find((f) => f.id === id)?.claim,
  },
};

/**
 * The source of a line settled by convention, with what it points at written out: "ground: empty-list" reads
 * as the project's own sentence about empty lists. A source already written in words comes back as it is.
 */
export function sourceWords(record, source) {
  const parts = String(source ?? '').split(';').map((p) => p.trim()).filter(Boolean);
  let pointed = false;
  const said = parts.map((part) => {
    const m = /^(ground|research):\s*(.+)$/.exec(part);
    const ids = m?.[2].split(/\s*,\s*|\s+and\s+/);
    if (!ids?.every((id) => ID.test(id))) return part;
    pointed = true;
    const { label, find } = FROM[m[1]];
    return `${label}: ${ids.map((id) => ended(find(record.stage, id) ?? spaced(id))).join(' ')}`;
  });
  return pointed ? said.map(ended).join(' ') : String(source ?? '');
}

/** A screen's name once it is laid out; before that, the words of its id. */
export const screenName = (record, id) => record.stage.layout?.screens.find((s) => s.id === id)?.name ?? spaced(String(id));

const KIND = { decision: 'a decision', option: 'an option', scope: 'the scope', fact: 'a fact', part: 'a part', screen: 'a screen' };

/** What a comment is on, by name: a decision's title, a line's sentence, a fact's question. */
export function subjectWords(record, kind, ref) {
  const [id, option] = String(ref).split('/');
  if (kind === 'fact') {
    const fact = R.allFacts(record).find((f) => f.id === id);
    return fact ? quote(fact.q) : KIND.fact;
  }
  if (kind === 'part' || kind === 'screen') {
    const list = kind === 'part' ? record.stage.layout?.parts : record.stage.layout?.screens;
    const found = list?.find((x) => x.id === ref);
    return found ? `the ${kind} ${quote(found.name)}` : KIND[kind];
  }
  const decision = R.allDecisions(record).find((d) => d.id === id);
  if (decision) {
    const chosen = option && decision.options.find((o) => o.id === option);
    return chosen ? `${quote(chosen.name)} in ${quote(decision.title)}` : quote(decision.title);
  }
  const line = [...(record.stage.decisions?.settled ?? []), ...(record.stage.research?.settled ?? [])].find((l) => l.id === id);
  return line ? quote(line.text) : KIND[kind] ?? 'something no longer here';
}

/** The spec's text as the page reads it out: the same document, with names where it carries ids. */
export function specShown(record, text) {
  const sources = new Set((record.stage.decisions?.settled ?? []).map((l) => l.source).filter(Boolean));
  let out = String(text);
  // longest first: one source can begin another
  for (const source of [...sources].sort((a, b) => b.length - a.length)) {
    const words = sourceWords(record, source);
    if (words !== source) out = out.replaceAll(`${source},`, () => `${words.replace(/\.$/, '')},`).replaceAll(source, () => words);
  }
  return commentWords(record, out);
}

/** A line the record's own documents write about comments, "Ana on decision joining: …", with the names put in. */
export function commentWords(record, text) {
  let out = String(text);
  for (const c of record.comments ?? []) {
    const words = subjectWords(record, c.on.kind, c.on.ref);
    for (const written of [`${c.author} on ${c.on.kind} ${c.on.ref}:`, `${c.author} on ${c.on.ref}:`]) {
      out = out.replaceAll(written, () => `${c.author} on ${words}:`);
    }
  }
  return out;
}
