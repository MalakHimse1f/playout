// Comments, versions, backing and settling (spec 7.11), in the form the record operations allow.
// Used by Decide (on a decision, an option, a fact or a line settled by convention) and by Scope (on a card).

import * as R from '/core/record.js';
import { api, jobId } from '../api.js';
import { holdReloadForSave, trackDraft } from '../live.js';
import { dialog, h, icon, relTime, seatName, toast } from '../ui.js';
import { COMMENT_KIND, COMMENT_KIND_TEXT, VERSION_KIND, long, versionLine } from './words.js';

/** Comments about a decision (on it, on one of its options, on its card, or carrying a version for it). */
export function threadsOfDecision(record, decisionId) {
  return record.comments.filter((c) => {
    try { return R.commentDecisions(record, c).includes(decisionId) || c.on.ref === decisionId; } catch { return c.on.ref === decisionId; }
  });
}

/** Comments pinned to exactly this ref: "frequency/weekdays", a fact id, a line settled by convention. */
export const threadsOn = (record, kind, ref) => record.comments.filter((c) => c.on.kind === kind && c.on.ref === ref);

export const openOnes = (list) => list.filter((c) => c.state === 'open');

const STATE_WORD = { open: 'Open', settled: 'Settled', withdrawn: 'Withdrawn', moot: 'No longer applies' };
export const stateWord = (comment) => STATE_WORD[comment.state] ?? comment.state;

/** A quiet badge with the number of open threads, or null. */
export function badge(list, { onclick, title } = {}) {
  const n = openOnes(list).length;
  if (!n) return null;
  return h(onclick ? 'button.dc-badge' : 'span.dc-badge', { type: onclick ? 'button' : undefined, title: title ?? `${n} open ${n === 1 ? 'comment' : 'comments'}`, onclick: onclick ? (e) => { e.stopPropagation(); onclick(); } : undefined }, icon('doc'), String(n));
}

/**
 * Asks for a comment and posts it. Resolves with the new comment's id, or null.
 * `on`: { kind, ref }. `about`: what the person is commenting on, in words. `pin`: the words it sits on, if any.
 */
export async function compose(actions, { on, about, kind = 'question', placeholder, pin }) {
  let picked = kind;
  const text = h('textarea.ta', { attrs: { 'aria-label': 'Comment', rows: 4, placeholder: placeholder ?? 'Say what you would change, or ask.' } });
  const kinds = h('div.seg', { attrs: { role: 'radiogroup', 'aria-label': 'Kind' } }, Object.keys(COMMENT_KIND).map((k) => {
    const b = h(`button${k === picked ? '.on' : ''}`, { type: 'button', attrs: { role: 'radio', 'aria-checked': String(k === picked) }, title: COMMENT_KIND_TEXT[k], onclick: () => {
      picked = k;
      for (const x of kinds.querySelectorAll('[role="radio"]')) { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', String(x === b)); }
      hint.textContent = COMMENT_KIND_TEXT[k];
    } }, COMMENT_KIND[k]);
    return b;
  }));
  const hint = h('small', COMMENT_KIND_TEXT[picked]);
  const value = await dialog({
    title: 'Comment',
    sub: about,
    body: h('div.dc-compose', h('div.field', h('span.lbl', 'Kind'), kinds, hint), h('div.field', h('label', 'Comment'), text)),
    actions: [
      { label: 'Cancel' },
      { label: 'Post comment', primary: true, on: () => { if (!text.value.trim()) throw new Error('Write the comment first.'); return { kind: picked, text: text.value.trim() }; } },
    ],
  });
  requestAnimationFrame(() => text.focus());
  if (!value) return null;
  const record = await actions.applyOp('comment', { on, kind: value.kind, text: value.text, ...(pin ? { pin } : {}) });
  if (!record) return null;
  return record.comments.at(-1)?.id ?? null;
}

// ---------- the thread in the inspector ----------

const drafts = new Map();
const replyDrafts = new Map();
const pendingReplies = new Set();

function readReply(key) {
  if (replyDrafts.has(key)) return replyDrafts.get(key);
  try { return sessionStorage.getItem(key) ?? ''; } catch { return ''; }
}

function writeReply(key, text) {
  if (text) replyDrafts.set(key, text);
  else replyDrafts.delete(key);
  try {
    if (text) sessionStorage.setItem(key, text);
    else sessionStorage.removeItem(key);
  } catch { /* the in-memory draft still survives a repaint */ }
}
const draftKey = (frame, id) => `${frame.projectId}/${frame.featureId}/${id}`;

export const draftingOn = (frame, record, decisionId) => threadsOfDecision(record, decisionId)
  .some((thread) => thread.state === 'open' && drafts.get(draftKey(frame, thread.id))?.state === 'running');

/** The record as it would be if this version won. Only for asking core what it would cost. */
function ifWon(record, v) {
  const next = structuredClone(record);
  const id = v.decision;
  if (v.kind === 'new-option' && v.option) {
    (next.extra.options[id] ??= []).push(v.option);
    next.choices[id] = { option: v.option.id };
    delete next.thin[id];
  } else if (v.kind === 'other-option') {
    next.choices[id] = { option: v.pick };
    delete next.thin[id];
  } else if (v.kind === 'cut') {
    if (v.pick) { next.thin[id] = true; delete next.slice[id]; } else { delete next.thin[id]; if (v.slice === 2) next.slice[id] = 2; else delete next.slice[id]; }
  }
  return next;
}

/**
 * The sections of one thread, for the right pane or the drawer. `ctx` is the step context; `ctx.repaint` redraws.
 * `look` = { decision(id), fact(id), settled(id), unit, kits }. `onClose` puts a Close link on it, and
 * `onWithdraw` (the same, unless named) runs once its author has withdrawn it.
 */
export function threadSections(ctx, comment, look, { onClose, onWithdraw = onClose } = {}) {
  const s = ctx.state.get();
  const record = s.view.record;
  const settings = s.project?.settings ?? {};
  const seat = s.me?.seat;
  const open = comment.state === 'open';
  const subjectDecision = (['decision', 'option', 'scope'].includes(comment.on.kind) ? look.decision(comment.on.ref.split('/')[0]) : null)
    ?? (R.commentDecisions(record, comment).map((id) => look.decision(id)).find(Boolean) ?? null);
  // a screen, a part and a work order have no decision of their own to be called by
  const bare = ['screen', 'part', 'order'].includes(comment.on.kind) ? R.subjectWords(record, comment.on.kind, comment.on.ref) : null;
  const about = bare ? capital(bare) : subjectLine(comment, look);
  const outcomeWords = comment.outcome ? `: ${comment.outcome === 'keep' ? 'kept as it is' : versionName(comment, comment.outcome)}` : '';
  const withdraw = async () => {
    if (!(await ctx.actions.applyOp('withdraw', comment.id))) return;
    toast('Withdrawn.');
    onWithdraw?.();
  };

  const head = h('div.sec',
    h('div.sec-k', h('span', h('span.tag', COMMENT_KIND[comment.kind] ?? comment.kind), ' ', `${stateWord(comment)}${outcomeWords}`),
      onClose ? h('button.lk', { type: 'button', onclick: onClose }, 'Close') : null),
    h('h3', comment.pin?.label ?? about),
    comment.pin ? h('p', `On ${bare ?? about}`) : null,
    h('div.dc-msg', h('p', comment.text), h('small', `${comment.author}, ${seatName(comment.seat).toLowerCase()}, ${relTime(comment.at)}`)),
    R.canWithdraw(comment, s.me?.name) ? h('button.lk.dc-withdraw', { type: 'button', onclick: withdraw }, 'Withdraw this comment') : null);

  const replies = h('div.sec', { style: { '--d': 1 } },
    h('h4', comment.replies.length ? `Replies (${comment.replies.length})` : 'Replies'),
    comment.replies.length ? h('div.dc-replies', comment.replies.map((r) => h('div.dc-msg', h('p', r.text), h('small', `${r.author}, ${seatName(r.seat).toLowerCase()}, ${relTime(r.at)}`)))) : h('p', 'No replies yet.'),
    open ? replyBox(ctx, comment) : null);

  // withdrawn, or its step left the path: there is nothing to settle
  if (comment.state === 'withdrawn' || comment.state === 'moot') {
    const why = comment.state === 'withdrawn' ? `${comment.author} withdrew it.` : `Its step left the path with a change by ${comment.closed?.by ?? 'someone'}.`;
    return [head, comment.replies.length ? replies : null, h('div.sec', { style: { '--d': 2 } }, h('h4', stateWord(comment)), h('p', `${why} It holds nothing any more.`))];
  }

  // the outcomes: keep it, or one of the versions
  const total = (r) => { try { return R.totals(r, settings); } catch { return null; } };
  const now = total(record);
  const backers = (outcome) => ['product', 'engineering'].filter((k) => comment.backing[k] === outcome).map((k) => `${comment.backedBy[k] ?? seatName(k)} (${seatName(k).toLowerCase()})`);
  const backBtn = (outcome, label) => open ? h('button.btn.sm', {
    type: 'button',
    onclick: () => ctx.actions.applyOp('back', comment.id, outcome),
    attrs: { 'aria-pressed': String(comment.backing[seat] === outcome) },
    class: { on: comment.backing[seat] === outcome },
  }, comment.backing[seat] === outcome ? 'You back this' : label) : null;
  const outcomeRow = (outcome, title, line, extra) => {
    const who = backers(outcome);
    return h(`div.dc-ver${comment.outcome === outcome ? '.won' : ''}`,
      h('div.dc-ver-h', h('b', title), extra),
      line ? h('p', line) : null,
      h('div.dc-ver-f', h('small', who.length ? `Backed by ${who.join(' and ')}` : 'Nobody backs this yet'), backBtn(outcome, 'Back this')));
  };
  const versions = comment.versions.map((v) => {
    let after = null;
    try { after = total(ifWon(record, v)); } catch { after = null; }
    const cons = after && now ? `Slice 1 becomes ${long(after.slice1, after.unit)}${after.allowance != null ? ` of ${after.allowance}` : ''}${after.over ? `, ${long(after.over, after.unit)} over` : ''}. Slice 2 is ${long(after.slice2, after.unit)}.` : '';
    return outcomeRowFull(v, cons);
  });
  function outcomeRowFull(v, cons) {
    const who = backers(v.id);
    return h(`div.dc-ver${comment.outcome === v.id ? '.won' : ''}`,
      h('div.dc-ver-h', h('b', v.name), h('span.tag', VERSION_KIND[v.kind] ?? v.kind)),
      h('p', versionLine(v, look)),
      v.why ? h('p.dc-why', v.why) : null,
      cons ? h('p.dc-cons', cons) : null,
      h('small.dc-by', v.author === 'agent' ? 'Drafted by an agent' : `Proposed by ${v.author}`),
      h('div.dc-ver-f', h('small', who.length ? `Backed by ${who.join(' and ')}` : 'Nobody backs this yet'), backBtn(v.id, 'Back this')));
  }
  const keepRow = outcomeRow('keep', 'Keep it as it is', 'Nothing changes. The comment closes once both seats back this.');

  const draft = drafts.get(draftKey(ctx.frame, comment.id));
  const canDraft = open && subjectDecision && seat !== 'agent';
  const draftLine = draft?.state === 'running' ? h('p.dc-live', h('i.job-dot'), h('span', 'The agent is drafting a version. It shows here when it is done.'))
    : draft?.state === 'failed' ? h('p.dc-live.x', h('span', draft.error || 'The draft did not finish.'))
    : null;
  const question = draft?.question ? questionBox(ctx, comment, draft) : null;
  const ways = h('div.sec', { style: { '--d': 2 } },
    h('h4', 'Ways to settle it'),
    keepRow, versions,
    question, draftLine,
    canDraft && draft?.state !== 'running' ? h('button.btn.sm.dc-draft', { type: 'button', onclick: () => askDraft(ctx, comment.id) }, icon('agent'), 'Ask the agent for another version') : null,
    open && !subjectDecision ? h('p.dc-note', 'An agent drafts versions only for comments on a decision. This one can be kept, or settled by talking it through.') : null);

  const both = comment.backing.product && comment.backing.product === comment.backing.engineering;
  const lane = (k) => h('li', h('b', seatName(k)), h('span', comment.backing[k] ? `${comment.backedBy[k] ?? ''} backs ${comment.backing[k] === 'keep' ? 'keeping it' : `“${versionName(comment, comment.backing[k])}”`}` : 'Has not backed an outcome'));
  const settle = open ? h('div.sec', { style: { '--d': 3 } },
    h('h4', 'Who backs what'),
    h('ul.lr.dc-lanes', lane('product'), lane('engineering')),
    seat === 'lead' ? h('p.dc-note', 'Backing counts for one seat. Switch your seat to product or engineering to back an outcome.') : null,
    both ? h('button.btn.pri.wide', { type: 'button', onclick: () => ctx.actions.applyOp('settle', comment.id), style: { marginTop: '10px' } }, 'Settle it')
      : h('p.dc-note', 'It settles once both seats back the same outcome.'))
    : h('div.sec', { style: { '--d': 3 } }, h('h4', 'Settled'), h('p', `Both seats backed ${comment.outcome === 'keep' ? 'keeping it as it is' : `“${versionName(comment, comment.outcome)}”`}.`));

  return [head, replies, ways, settle];
}

const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

function versionName(comment, id) {
  return comment.versions.find((v) => v.id === id)?.name ?? id;
}

/** "Frequency", "Frequency: Chosen weekdays", "Fact: Who is this for?". */
export function subjectLine(comment, look) {
  const [a, b] = String(comment.on.ref).split('/');
  const d = look.decision(a);
  if (comment.on.kind === 'option' && d) return `${d.title}: ${d.options.find((o) => o.id === b)?.name ?? b}`;
  if (d) return d.title;
  if (comment.on.kind === 'fact') return look.fact?.(a)?.q ?? `Fact ${a}`;
  const line = look.settled?.(a);
  if (line) return line.text;
  return comment.on.ref;
}

function replyBox(ctx, comment) {
  const key = `reply/${draftKey(ctx.frame, comment.id)}`;
  const ta = h('textarea.ta', { value: readReply(key), data: { k: key }, attrs: { rows: 2, 'aria-label': 'Reply', placeholder: 'Reply' } });
  if (ta.value) trackDraft(ta);
  ta.addEventListener('input', () => writeReply(key, ta.value));
  const fields = () => document.querySelectorAll(`textarea[data-k="${CSS.escape(key)}"]`);
  const setBusy = (button, busy) => {
    button.disabled = busy;
    button.classList.toggle('busy', busy);
  };
  const send = async () => {
    const typed = ta.value;
    const text = typed.trim();
    if (!text) { ta.focus(); return; }
    if (pendingReplies.has(key)) return;
    pendingReplies.add(key);
    const releaseReload = holdReloadForSave();
    setBusy(btn, true);
    try {
      const ok = await ctx.actions.applyOp('reply', comment.id, text);
      if (!ok || readReply(key) !== typed) return;
      writeReply(key, '');
      for (const field of fields()) if (field.value === typed) field.value = '';
    } finally {
      pendingReplies.delete(key);
      setBusy(btn, false);
      for (const field of fields()) setBusy(field.nextElementSibling, false);
      releaseReload();
    }
  };
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); } });
  const btn = h('button.btn.sm', { type: 'button', onclick: send }, 'Reply');
  setBusy(btn, pendingReplies.has(key));
  return h('div.dc-reply', ta, btn);
}

function questionBox(ctx, comment, draft) {
  const ta = h('textarea.ta', { attrs: { rows: 2, 'aria-label': 'Your answer', placeholder: 'Your answer' } });
  return h('div.dc-q',
    h('small', 'The agent asks first'),
    h('p', draft.question),
    ta,
    h('button.btn.sm', { type: 'button', onclick: () => { if (ta.value.trim()) askDraft(ctx, comment.id, ta.value.trim()); else ta.focus(); } }, 'Answer and draft'));
}

async function askDraft(ctx, commentId, answer) {
  const { projectId, featureId } = ctx.frame;
  const key = draftKey(ctx.frame, commentId);
  try {
    const reply = await api.draft(projectId, featureId, { comment: commentId, answer });
    const id = jobId(reply);
    drafts.set(key, { job: id, state: 'running' });
    ctx.repaint?.();
    const finish = async (job) => {
      if (!job || job.id !== id || job.state === 'running') return;
      off();
      let data = null;
      try { data = await api.job(id); } catch { data = null; }
      const result = data?.result?.result ?? data?.result ?? {};
      drafts.set(key, {
        job: id,
        state: job.state === 'done' ? 'done' : 'failed',
        question: job.state === 'done' && result.question && !(result.versions ?? []).length ? result.question : null,
        error: job.error || data?.error,
      });
      ctx.repaint?.();
    };
    const off = ctx.state.select((s) => s.job, finish, { now: false });
    await finish(ctx.state.get().job);
  } catch (error) {
    toast(error.message, { quiet: error.refused });
  }
}
