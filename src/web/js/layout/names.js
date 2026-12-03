// The words behind the ids a record uses, for the places that show them to people. Nothing here touches the page.
// The core writes the same words into the documents it renders: both read them from the record module.

import * as R from '/core/record.js';

export const { sourceWords, subjectWords } = R;

/** A screen's name once it is laid out; before that, the words of its id. */
export const screenName = (record, id) => record.stage.layout?.screens.find((s) => s.id === id)?.name ?? String(id).replaceAll('-', ' ');

/** The spec's text as the page reads it out. A document rendered before the core wrote names still carries ids. */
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

/** A line an older document wrote about comments, "Ana on decision joining: …", with the names put in. */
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
