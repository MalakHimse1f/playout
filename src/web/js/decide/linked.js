// Decide's questions from a linked backlog item (docs/REPOSITORY-FORMAT.md sections 7 and 8). A question born in an
// item lives only in its work/<ID>/decisions/D-NN.md file: Decide shows it by the feature's link and answers it
// through the same Mac API as the phone, from the revision it was read at. Playout keeps no copy of it.
// The server says who answers each file (`authority`, `writable`, `conflict`); this file only draws and sends.

import { linkedItems } from '/core/record.js';
import { api } from '../api.js';
import { keepPlace, whenCalm } from '../live.js';
import { h, relTime } from '../ui.js';
import { pathWarning } from '../path-warn.js';

const withPathWarning = (field) => [field, pathWarning(field)];

const short = (revision) => String(revision ?? '').slice(0, 7);
const keyOf = (item, d) => `${item.repo}|${item.id}|${d.id}`;
const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1);
/** An unsaved answer in words: "option A, note: only coaches" or "your own words: ...". */
const draftWords = (draft) => (draft.choice === 'Other' ? `your own words: ${draft.own ?? ''}` : `option ${draft.choice}${draft.note ? `, note: ${draft.note}` : ''}`);

/**
 * Why a read-only view does not hold the feature's answer, as the server says it (`view`, PL-168): { head, why }, as
 * "SS-040 D-02 stays Open." and "The answer is ...". Null when it holds it. Decide shows it on the file's card and
 * on the decision.
 */
export const viewNote = (itemId, d) => (d?.view?.why
  ? { head: `${itemId} ${d.id} ${d.view.open ? 'stays Open' : 'could not be updated'}.`, why: `${sentence(d.view.why)}.` } : null);

/**
 * What a read of the linked items depends on: the items, and each answer the feature writes into a view (authority
 * "record"), since a new answer can leave its file Open and the read says why.
 */
const readKey = (record) => JSON.stringify([linkedItems(record), (record?.stage?.decisions?.decisions ?? [])
  .filter((d) => d?.link?.authority === 'record').map((d) => [d.id, record.choices?.[d.id] ?? null, record.own?.[d.id]?.text ?? null])]);

/**
 * createLinked({ projectId(), record(), paint(), openDecision(id), deps? }) → { refresh, list, get, itemOf, outline, card, inspector }
 * `deps`: { item(p, id, repo), answer(p, id, d, body, repo) }, the API by default.
 */
export function createLinked({ projectId, record, paint, openDecision, deps = { item: api.backlogItem, answer: api.answerItemDecision } }) {
  let items = [];             // [{ ...item, error? }]
  const seen = new Map();     // key → the revision last shown
  const drafts = new Map();   // key → { choice, note, own, base }
  const outside = new Map();  // key → when the file changed outside Playout
  const refused = new Map();  // key → the server's sentence for a refused answer
  const saving = new Set();
  let loaded = '';
  let asked = 0;   // reads started
  let applied = 0; // the newest read shown; a read started before it is older and dropped

  async function refresh() {
    const n = ++asked;
    const targets = linkedItems(record());
    loaded = readKey(record());
    const next = await Promise.all(targets.map(async (t) => {
      try { return await deps.item(projectId(), t.item, t.repo); } catch (error) { return { repo: t.repo, id: t.item, decisions: [], error: error.message }; }
    }));
    if (n <= applied) return;
    applied = n;
    for (const item of next) {
      for (const d of item.decisions ?? []) {
        const key = keyOf(item, d);
        // A new revision Playout did not write: an agent, an editor or Git changed the file.
        if (seen.has(key) && seen.get(key) !== d.revision && !saving.has(key) && !d.own) outside.set(key, new Date().toISOString());
        seen.set(key, d.revision);
      }
    }
    const shown = items.length || next.length;
    items = next;
    // A backlog event can land mid-typing: the repaint waits out a word being composed, a press or a selection, and
    // the note or own answer keeps its focus, caret and words.
    if (shown) whenCalm('linked', () => keepPlace(paint));
  }
  /** Read again when the record's links, or an answer it writes into a view, changed since the last read. */
  const follow = () => { if (readKey(record()) !== loaded) refresh(); };

  const list = () => items.flatMap((item) => (item.decisions ?? []).map((d) => ({ key: keyOf(item, d), item, d })));
  const get = (key) => list().find((x) => x.key === key) ?? null;
  /** A linked item as last read ({ ...item, error? }), or undefined until it is. */
  const itemOf = (repo, id) => items.find((item) => item.repo === repo && item.id === id);

  const stateOf = (d) => (d.conflict || d.outcome === 'invalid' ? 'conflict' : d.authority === 'record' ? 'record' : d.open ? 'open' : 'decided');
  const STATE_WORD = { conflict: 'Conflict', record: 'Answered in Playout', open: 'Open', decided: 'Decided' };

  /** The left pane's list: each linked item and its D-NN files. Null when the feature links none. */
  function outline(current, open) {
    if (!items.length) return null;
    return h('section.dc-linked', { attrs: { 'aria-label': 'Backlog questions' } },
      h('h4', 'Backlog questions'),
      items.map((item) => h('div.dc-linked-i',
        h('p', h('b', item.id), ' ', item.title ?? ''),
        item.error ? h('p.dc-linked-err', item.error) : null,
        !item.error && !(item.decisions ?? []).length ? h('p.pane-note', 'No decision files.') : null,
        (item.decisions ?? []).map((d) => {
          const key = keyOf(item, d);
          return h(`button.dc-linked-r${key === current ? '.on' : ''}`, { type: 'button', data: { k: key, s: stateOf(d) }, onclick: () => open(key) },
            h('i.dc-ldot', { data: { s: stateOf(d) } }), h('span', h('b', d.id), ' ', d.title),
            // A view that does not hold the feature's answer says so here too (PL-168): the card says why.
            h('em', viewNote(item.id, d) ? (d.view.open ? 'Stays Open' : 'Not updated') : STATE_WORD[stateOf(d)]));
        }))));
  }

  async function save(key) {
    const x = get(key);
    const draft = drafts.get(key);
    if (!x || !draft?.choice) return;
    saving.add(key);
    refused.delete(key);
    paint();
    try {
      const body = { base: draft.base, choice: draft.choice, ...(draft.choice === 'Other' ? { own: draft.own } : draft.note ? { note: draft.note } : {}) };
      const reply = await deps.answer(projectId(), x.item.id, x.d.id, body, x.item.repo);
      seen.set(key, reply.decision.revision);
      applied = asked; // a read asked before this write is older than it
      drafts.delete(key);
      outside.delete(key);
    } catch (error) {
      // Refused: the file changed, was answered first, or is in conflict. The draft stays, with the newer file.
      refused.set(key, error.message);
    } finally {
      saving.delete(key);
    }
    await refresh();
  }

  /** The canvas card of one D-NN file. */
  function card(key) {
    const x = get(key);
    if (!x) return h('p.dc-none', 'This decision file is no longer there.');
    const { item, d } = x;
    const draft = drafts.get(key);
    const writable = d.writable && !saving.has(key);
    const edit = (patch) => {
      drafts.set(key, { base: d.revision, ...drafts.get(key), ...patch });
      paint();
    };
    const linkedHere = d.links?.find((l) => l.authority === 'record');
    const stale = draft && draft.base !== d.revision;
    const answered = d.answer?.choice;
    // A file Playout may not write shows its saved answer; the unsaved one is kept as words in the note above.
    const shown = d.writable ? (draft?.choice ?? answered) : answered;
    const option = (o) => h(`button.dc-lopt${shown === o.letter ? '.on' : ''}`, {
      type: 'button', disabled: !writable, attrs: { 'aria-pressed': String(shown === o.letter) },
      onclick: () => edit({ choice: o.letter }),
    }, h('b', o.letter), h('span', o.text), d.recommendation === o.letter ? h('span.tag', 'recommended') : null);

    return h('article.card.soft.dc-lcard', { data: { k: key } },
      h('header.dc-lhead',
        h('div.doc-k', h('span', `${item.id} · ${d.id}`), h('span', '·'), h('b', STATE_WORD[stateOf(d)])),
        h('h2', d.title || d.id)),
      d.conflict || d.problems?.length ? h('div.dc-lnote.bad', { attrs: { role: 'alert' } },
        h('b', 'Conflict. '), [d.conflict, ...(d.problems ?? [])].filter(Boolean).map(sentence).join('. '), '. Playout does not answer it until the file or the link is fixed.') : null,
      d.authority === 'record' && !d.conflict ? h('div.dc-lnote',
        'This file is a read-only view. ', linkedHere ? `The answer is written in Playout, in “${linkedHere.title}”.` : 'The answer is written in Playout.',
        linkedHere && openDecision ? h('button.btn.sm', { type: 'button', onclick: () => openDecision(linkedHere.decision, linkedHere.feature) }, 'Open it') : null) : null,
      viewNote(item.id, d) ? h('div.dc-lnote.bad.dc-lview', { attrs: { role: 'alert' } }, h('span', h('b', viewNote(item.id, d).head), ' ', viewNote(item.id, d).why)) : null,
      outside.has(key) ? h('div.dc-lnote', { attrs: { role: 'status' } }, `Changed outside Playout ${relTime(outside.get(key))}. This is the file as it is now.`) : null,
      refused.has(key) ? h('div.dc-lnote.bad', { attrs: { role: 'alert' } }, refused.get(key)) : null,
      draft?.choice && (stale || !d.writable) ? h('div.dc-lnote',
        stale ? 'Your answer was started on an older version of this file and is kept' : 'Your answer is kept, not saved',
        d.writable ? '. ' : [': ', h('span.dc-lkept', draftWords(draft)), '. '],
        d.writable ? h('button.btn.sm', { type: 'button', onclick: () => edit({ base: d.revision }) }, 'Answer from this version') : null,
        h('button.btn.sm.quiet', { type: 'button', onclick: () => { drafts.delete(key); paint(); } }, 'Drop my answer')) : null,
      h('p.dc-lq', d.question),
      h('div.dc-lopts', d.options.map(option),
        item.customAnswers && (writable || answered === 'Other') ? h(`button.dc-lopt${shown === 'Other' ? '.on' : ''}`, { type: 'button', disabled: !writable, onclick: () => edit({ choice: 'Other' }) }, h('b', '…'), h('span', 'Your own answer')) : null),
      answered ? h('p.dc-lans', `Decided ${d.answer.decided ?? ''}: `, answered === 'Other' ? h('span.dc-lown', d.answer.own ?? '') : `option ${answered}`, d.answer.note ? `. Note: ${d.answer.note}` : '') : null,
      d.outcome === 'unrecognized' ? h('p.dc-lans', `Unrecognized answer, shown as written: ${d.answer.choice}`) : null,
      writable && draft?.choice ? h('div.dc-lform',
        withPathWarning(draft.choice === 'Other'
          ? h('textarea.ta.dc-lown-field', { value: draft.own ?? '', data: { k: key }, attrs: { 'aria-label': 'Your own answer' }, oninput: (e) => { drafts.get(key).own = e.target.value; } })
          : h('input.in.dc-lnote-field', { value: draft.note ?? '', data: { k: key }, placeholder: 'Note (optional)', attrs: { 'aria-label': 'Note', maxlength: 4000 }, oninput: (e) => { drafts.get(key).note = e.target.value; } })),
        h('div.dc-lact',
          h('button.btn.pri', { type: 'button', disabled: stale, onclick: () => save(key) }, 'Save answer'),
          h('small', `Writes work/${item.id}/decisions/${d.id}.md from revision ${short(draft.base)}.`))) : null);
  }

  /** The right pane for one D-NN file: where it is, who answers it, what saving does. */
  function inspector(key) {
    const x = get(key);
    if (!x) return [];
    const { item, d } = x;
    return [
      h('div.sec', h('div.sec-k', h('span', 'Backlog decision')), h('h3', `${item.id} ${d.id}`),
        h('p', 'This question lives in the item’s decision file only. Playout shows it by the feature’s link and answers it through the same API as the phone. It keeps no copy.')),
      h('div.sec', h('h4', 'File'), h('p.mono', `${item.repo}/work/${item.id}/decisions/${d.id}.md`), h('p', `Revision ${short(d.revision)}`)),
      h('div.sec', h('h4', 'Who answers it'),
        h('p', {
          conflict: 'No one until the conflict is fixed.',
          record: 'Playout, in the feature’s own decision. The file is a read-only view.',
          decided: 'Decided in this file.',
          open: 'This file. Saving here writes only its Status line and its Answer.',
        }[stateOf(d)]),
        (d.links ?? []).map((l) => h('p', `Linked from “${l.title}” in ${l.feature}, authority ${l.authority ?? 'not given'}.`))),
    ];
  }

  return { refresh, follow, list, get, itemOf, outline, card, inspector };
}
