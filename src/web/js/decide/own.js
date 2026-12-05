// The answer in a person's own words: the last card of a decision, after the proposed options and their drafts.
// Empty, it offers to write one. Open, it is a field that grows with the words. Written, an agent prices it and it
// is chosen like an option. What is being written is kept in this browser until it is saved, so a repaint, a change
// from elsewhere or a reload never loses it. The words are only ever text nodes and a textarea's value.

import * as R from '/core/record.js';
import { formatMinutes, formatMinutesRange, formatOptionSize, isAgentTime } from '/core/sizing.js';
import { h, icon, relTime } from '../ui.js';
import { trackDraft } from '../live.js';
import { pathWarning } from '../path-warn.js';
import { flagName } from '../steps/common.js';
import { HOW_NAME, STATE_NAME, range, short } from './words.js';

// ---------- the words being written ----------

// Kept in memory for repaints, and in localStorage for a reload. Either can fail; the other still holds them.
const memory = new Map();
const storeKey = (frame, did) => `playout.own/${frame.projectId}/${frame.featureId}/${did}`;

/**
 * `{ text, was, seen? }`: `was` is the saved answer the writing started from ('' for none), `seen` the option chosen
 * then ('' for none). Null when nothing is being written.
 */
export function readDraft(frame, did) {
  const key = storeKey(frame, did);
  if (memory.has(key)) return memory.get(key);
  try {
    const kept = JSON.parse(localStorage.getItem(key) ?? 'null');
    return typeof kept?.text === 'string' && typeof kept.was === 'string' ? kept : null;
  } catch {
    return null;
  }
}

export function keepDraft(frame, did, draft) {
  const key = storeKey(frame, did);
  memory.set(key, draft);
  try { localStorage.setItem(key, JSON.stringify(draft)); } catch { /* memory still holds it */ }
}

export function dropDraft(frame, did) {
  const key = storeKey(frame, did);
  memory.delete(key);
  try { localStorage.removeItem(key); } catch { /* nothing was kept */ }
}

/** Whether these words differ from the saved answer, as the server would keep them. */
export const changed = (text, saved) => R.tidyWords(text) !== (saved ?? '');

/**
 * After `sent` was saved as `saved`: drops the draft at `key` when it still holds what was sent. Words typed while the
 * save was on its way stay, now going on from what was saved (and `seen`, the option chosen then). True when they did.
 */
export function settleDraft(frame, key, sent, saved, seen) {
  const now = readDraft(frame, key);
  if (!now || !changed(now.text, R.tidyWords(sent))) {
    dropDraft(frame, key);
    return false;
  }
  keepDraft(frame, key, { ...now, was: saved, ...(seen === undefined ? {} : { seen }) });
  return true;
}

// ---------- the card ----------

const FIELD_ID = (did) => `dc-own-${did}`;

/**
 * The own card for one decision. `n` is its number (1 to 9 picks it), `mode` how this seat answers (chooseMode),
 * `estimating` whether an agent is pricing it now.
 */
export function ownCard(env, decision, { n, width, mode, onPath, chosen, view: v = {}, estimating, isScreen }) {
  const record = env.view().record;
  const did = decision.id;
  const entry = R.ownEntry(record, did);
  const option = decision.options.find((o) => o.own) ?? null;
  const draft = readDraft(env.frame, did);
  const editing = Boolean(draft) || env.ui.ownEdit === did;
  const isChosen = chosen === R.OWN;
  const card = h('article.dc-opt.dc-own', {
    data: { o: R.OWN, i: n - 1 },
    tabIndex: 0,
    style: { width: `${Math.round(width)}px`, '--j': n - 1 },
    class: { blank: !entry && !editing, editing, picked: isChosen && !editing, aside: Boolean(chosen) && !isChosen && !editing, 'is-sel': env.ui.sel === R.OWN },
    attrs: { 'aria-label': entry ? `Option ${n}: your own answer, ${option?.name ?? ''}${isChosen ? ', chosen' : ''}` : `Option ${n}: write your own answer` },
    onclick: (e) => { if (!e.target.closest('button, a, textarea')) env.selectOption(R.OWN, { mouse: e.pointerType === 'mouse' }); },
  });
  const parts = editing ? editor(env, decision, { n, mode, onPath, entry, draft, isChosen, choice: record.choices[did] ?? null })
    : entry ? written(env, decision, { n, mode, onPath, entry, option, v, estimating, isChosen, isScreen })
      : invite(env, decision, { n, mode, onPath });
  card.append(...parts.filter(Boolean));
  return card;
}

function invite(env, decision, { n, mode, onPath }) {
  const can = onPath && mode.kind !== 'locked';
  return [
    h('div.dc-opt-h', h('i.num', String(n)), h('b.dc-oname', 'Write your own'), null),
    h('div.dc-own-invite',
      h('span.dc-own-mark', icon('plus')),
      h('p', 'None of these? Say what should happen, in your own words.'),
      h('small', mode.kind === 'propose' ? 'It goes in as a comment, and an agent drafts it as a version for both seats to back.' : 'An agent prices it like the options beside it.')),
    h('div.dc-opt-f',
      h('button.btn.sm.dc-pick', { type: 'button', disabled: !can, onclick: (e) => { e.stopPropagation(); env.editOwn(decision.id); } },
        'Write your own', can ? h('kbd', String(n)) : null)),
  ];
}

function editor(env, decision, { n, mode, onPath, entry, draft, isChosen, choice }) {
  const did = decision.id;
  const saved = entry?.text ?? '';
  const chosenNow = choice?.option ?? '';
  const start = draft ?? { text: saved, was: saved, seen: chosenNow };
  // Someone saved other words, or chose another option, since this writing began: show theirs, and saving now
  // replaces them knowingly.
  const theirs = entry && start.was !== saved ? entry : null;
  const removed = !entry && Boolean(start.was);
  const newer = typeof start.seen === 'string' && choice && chosenNow !== start.seen && chosenNow !== R.OWN ? choice : null;
  const field = h('textarea.ta.dc-own-field', {
    id: FIELD_ID(did),
    value: start.text,
    attrs: { rows: 3, placeholder: 'What the user sees instead. One or two sentences, like the Thens beside it.', 'aria-describedby': `${FIELD_ID(did)}-hint` },
  });
  trackDraft(field);
  const hint = h('small.dc-own-hint', { id: `${FIELD_ID(did)}-hint`, attrs: { 'aria-live': 'polite' } });
  const count = h('small.dc-own-count');
  const clearBtn = h('button.lk.dc-own-clear', { type: 'button', onclick: (e) => { e.stopPropagation(); setText(''); field.focus(); } }, 'Clear');
  // Cancel drops what was written since the field opened; Esc only lets go of the field and keeps the words.
  const cancel = h('button.btn.sm.dc-own-cancel', { type: 'button', onclick: (e) => { e.stopPropagation(); env.closeOwn(did, { discard: true }); } }, 'Cancel');
  const me = env.me?.();
  const label = mode.kind === 'propose' ? `Propose ${n}` : theirs || removed ? 'Save mine' : newer ? 'Choose mine' : isChosen ? 'Save' : `Choose ${n}`;
  const confirm = h('button.btn.sm.pri.dc-pick', { type: 'button', onclick: (e) => { e.stopPropagation(); env.saveOwn(did, field.value, theirs || removed ? saved : start.was, newer ? chosenNow : start.seen); } },
    label, h('kbd', navigator.platform?.startsWith('Mac') ? '⌘↵' : 'Ctrl ↵'));

  function check() {
    const text = field.value;
    // Nothing typed yet is no mistake; spaces only, or symbols only, are, and say so.
    const why = text ? R.wordsProblem(text, R.OWN_MAX, 'Your answer') : null;
    const length = R.tidyWords(text).length;
    const empty = !R.tidyWords(text);
    confirm.disabled = empty || Boolean(why) || !onPath || mode.kind === 'locked';
    clearBtn.disabled = !text;
    hint.textContent = why ?? (empty ? (mode.kind === 'propose' ? 'Engineering’s words go in as a comment on this decision.' : 'An agent prices it once you choose it.')
      : changed(text, saved) ? (entry ? 'Not saved yet. Your words stay here until you save them.' : 'Not saved yet. Your words stay here, even after a reload.') : 'Saved.');
    hint.classList.toggle('bad', Boolean(why));
    field.setAttribute('aria-invalid', String(Boolean(why)));
    count.textContent = length > R.OWN_MAX * 0.8 ? `${length.toLocaleString()} / ${R.OWN_MAX.toLocaleString()}` : '';
    count.classList.toggle('bad', length > R.OWN_MAX);
  }
  function setText(text) {
    field.value = text;
    remember();
    check();
  }
  function remember() {
    // An empty field over no saved answer is nothing being written. Where the writing started comes from the draft as
    // it is now: a save that landed while typing went on moves it on to what was saved.
    if (!field.value && !saved) dropDraft(env.frame, did);
    else keepDraft(env.frame, did, { ...(readDraft(env.frame, did) ?? start), text: field.value });
  }
  field.addEventListener('input', () => { remember(); check(); });
  field.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      if (!confirm.disabled) confirm.click();
      else env.nudgeOwn(did, R.wordsProblem(field.value, R.OWN_MAX, 'Your answer') ?? hint.textContent);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      env.closeOwn(did);
    }
  });
  check();
  return [
    h('div.dc-opt-h', h('i.num', String(n)), h('b.dc-oname', entry ? 'Your own answer' : 'Write your own'), entry ? h('span.dc-cost.dc-own-cost', 'editing') : null),
    theirs ? h('div.dc-own-was', { attrs: { role: 'status' } },
      h('small', `${theirs.by === me ? 'You saved other words in another window' : `${theirs.by} saved other words while you wrote`}, ${relTime(theirs.at)}:`),
      h('p', theirs.text),
      h('button.lk', { type: 'button', onclick: (e) => { e.stopPropagation(); env.closeOwn(did, { discard: true }); } }, 'Use theirs')) : null,
    newer && !theirs ? h('div.dc-own-was', { attrs: { role: 'status' } },
      h('small', `${newer.by === me ? 'You chose this in another window' : `${newer.by} chose this while you wrote`}, ${relTime(newer.at)}:`),
      h('p', decision.options.find((o) => o.id === newer.option)?.name ?? newer.option),
      h('button.lk', { type: 'button', onclick: (e) => { e.stopPropagation(); env.closeOwn(did, { discard: true }); } }, 'Keep their choice')) : null,
    removed ? h('div.dc-own-was', { attrs: { role: 'status' } },
      h('small', 'The answer you were editing was removed meanwhile. Save to answer with your words again.'),
      h('button.lk', { type: 'button', onclick: (e) => { e.stopPropagation(); env.closeOwn(did, { discard: true }); } }, 'Leave it removed')) : null,
    h('div.dc-own-ed',
      h('label.dc-own-k', { htmlFor: FIELD_ID(did) }, 'Then'),
      field,
      pathWarning(field),
      h('div.dc-own-meta', hint, count, clearBtn)),
    h('div.dc-opt-f', cancel, confirm),
  ];
}

function written(env, decision, { n, mode, onPath, entry, option, v, estimating, isChosen, isScreen }) {
  const record = env.view().record;
  const settings = env.settings();
  const unit = settings.unit ?? 'days';
  const agent = isAgentTime(unit);
  const did = decision.id;
  const estimate = R.ownEstimate(entry);
  const priced = record.prices[`${did}/${R.OWN}`];
  const cost = v.cost ?? option.cost;
  const known = Boolean(estimate || priced);
  const sized = agent && known ? safe(() => R.optionSizing(record, decision, option, settings), null) : null;
  const shown = sized ? { ...cost, n: sized.minutes.n, lo: sized.minutes.lo, hi: sized.minutes.hi } : cost;
  const costText = !known ? (estimating ? 'estimating' : 'not priced') : sized ? `${formatOptionSize(sized.size)} · ${formatMinutes(shown.n, { exact: true })}` : short(shown.n, unit);
  const rangeText = known ? (agent ? formatMinutesRange(shown) : range(shown, unit)) : '';
  const ruled = v.ruledOut;
  const btnLabel = ruled ? 'Ruled out' : isChosen ? 'Chosen' : mode.kind === 'propose' ? `Propose ${n}` : mode.kind === 'locked' ? 'Locked' : `Choose ${n}`;
  const states = option.states ?? [];
  return [
    isChosen ? h('i.dc-check', icon('ok')) : null,
    // Unpriced, the header carries no number: the tag below says why, so the name keeps its width.
    h('div.dc-opt-h', h('i.num', String(n)), h('b.dc-oname', { title: option.name }, option.name),
      known ? h('span.dc-cost', { title: [rangeText, cost.basis].filter(Boolean).join('. ') }, costText)
        : estimating ? h('span.dc-cost.dc-own-cost', { title: 'An agent is estimating it' }, h('i.job-dot')) : null),
    h('div.dc-tags',
      h('span.tag', { title: `Written by ${entry.by}, ${relTime(entry.at)}` }, 'own words'),
      priced ? h('span.tag', { title: priced.why }, `priced by ${priced.by}`)
        : estimate ? h('span.tag', { title: 'An agent estimated it as it prices an option. Engineering corrects it if it is off.' }, 'agent estimate')
          : estimating ? h('span.tag.dc-own-busy', 'estimating') : h('span.tag.ink', 'not estimated yet'),
      option.needs_eng ? h('span.tag.ink', 'needs engineering') : null,
      ...(option.flags ?? []).map((f) => h('span.tag', `${flagName(f).toLowerCase()} flag`))),
    h('div.dc-opt-fr', h('div.dc-sys.dc-own-sys',
      h('small', isScreen ? 'In own words · drawn at Layout' : 'In own words'),
      h('p.dc-sys-then.dc-own-text', entry.text),
      option.statesChange ? h('p.dc-own-change', icon('arrow'), h('span', option.statesChange)) : null)),
    ruled ? h('div.dc-out', h('b', 'Ruled out'), h('span', ruled)) : null,
    h('div.dc-opt-b',
      h('dl.dc-dl',
        h('dt', 'Costs'), h('dd', known ? [h('b', costText), rangeText ? ` (${rangeText})` : '', cost.basis ? h('span.dc-basis', cost.basis) : null]
          : estimating ? 'An agent is estimating it now.' : 'Not estimated yet. Scope estimates it before the slice is weighed.'),
        option.tradeoff ? [h('dt', 'Trade-off'), h('dd', option.tradeoff)] : null,
        h('dt', 'Written'), h('dd', `${entry.by}, ${relTime(entry.at)}`),
        states.length ? [h('dt', 'States'), h('dd', h('ul.dc-states', states.map((st) => h('li', h('b', STATE_NAME[st.s] ?? st.s), ' ', st.how === 'then' ? st.text : `${st.text} (${HOW_NAME[st.how] ?? st.how})`))))] : null)),
    h('div.dc-opt-f',
      h('button.btn.sm.dc-pick', {
        type: 'button',
        disabled: Boolean(ruled) || mode.kind === 'locked' || !onPath,
        class: { pri: !ruled && !isChosen && env.ui.sel === R.OWN, on: isChosen },
        onclick: (e) => { e.stopPropagation(); env.choose(did, R.OWN); },
      }, isChosen ? icon('ok') : null, btnLabel, !ruled && !isChosen && mode.kind !== 'locked' ? h('kbd', 'Enter') : null),
      h('button.btn.sm.dc-own-edit', { type: 'button', disabled: !onPath || mode.kind !== 'choose', title: 'Change the words', onclick: (e) => { e.stopPropagation(); env.editOwn(did); } }, 'Edit'),
      h('button.icon-btn.dc-cmt', { type: 'button', title: 'Comment on this answer', attrs: { 'aria-label': `Comment on ${option.name}` }, onclick: (e) => { e.stopPropagation(); env.commentOn({ kind: 'option', ref: `${did}/${R.OWN}` }, `${decision.title}: ${option.name}`); } }, icon('plus'))),
  ];
}

const safe = (fn, fallback) => { try { return fn(); } catch { return fallback; } };
