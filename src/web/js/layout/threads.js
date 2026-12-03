// Comments in the Spec: the way one decision is sent back, and the thread under the scenario it is about.
// Every change goes through the record operations; a refused one shows the server's sentence.

import * as R from '/core/record.js';
import { formPicker } from '../controls.js';
import { stateWord } from '../decide/threads.js';
import { dialog, h, relTime, seatName, toast } from '../ui.js';

export const KINDS = [
  ['question', 'Question', 'Something is unclear and needs an answer.'],
  ['requirement', 'Requirement', 'Something the slice has to do and does not.'],
  ['scope', 'Scope', 'It is bigger or smaller than it should be.'],
  ['style', 'Style', 'How it looks or reads.'],
];
const kindName = (k) => KINDS.find((x) => x[0] === k)?.[1] ?? k;

/** The comments about one scenario: on its decision or line, or on anything that belongs to it. */
export function threadsAbout(record, ref) {
  return (record.comments ?? []).filter((c) => {
    if (c.on.ref === ref || String(c.on.ref).startsWith(`${ref}/`)) return true;
    try { return R.commentSubjects(record, c).includes(ref); } catch { return false; }
  });
}

/**
 * Asks for a comment on one scenario and posts it. `choices`: [{ ref, label }]. `sending`: engineering after hand-off.
 * Resolves with the new comment's ref, or null.
 */
export async function compose(actions, { choices, ref = choices[0]?.ref, sending = false }) {
  let kind = 'question';
  const which = formPicker('sp-which', 'Which decision', choices.map((c) => ({ id: c.ref, name: c.label })), ref);
  const hint = h('small', KINDS[0][2]);
  const kinds = h('div.seg', { attrs: { role: 'radiogroup', 'aria-label': 'Kind' } }, KINDS.map(([k, name, about]) => h(`button${k === kind ? '.on' : ''}`, {
    type: 'button', attrs: { role: 'radio', 'aria-checked': String(k === kind) },
    onclick: (e) => {
      kind = k;
      hint.textContent = about;
      for (const b of kinds.querySelectorAll('[role="radio"]')) { b.classList.toggle('on', b === e.currentTarget); b.setAttribute('aria-checked', String(b === e.currentTarget)); }
    },
  }, name)));
  const text = h('textarea.ta', { attrs: { rows: 4, 'aria-label': 'What you would change, or ask', placeholder: 'Say what you would change, or ask.' } });
  const posted = await dialog({
    title: sending ? 'Send one decision back' : 'Comment on a decision',
    sub: sending ? 'The rest of the slice stays as handed off. This one changes only through a version product and engineering both back.' : 'An open comment holds the hand-off until product and engineering settle it.',
    body: (box) => {
      text.addEventListener('input', () => box.error(''));
      return h('div.sp-compose', h('div.field', h('span.lbl', 'Decision'), which), h('div.field', h('span.lbl', 'Kind'), kinds, hint), h('div.field', h('span.lbl', 'Comment'), text));
    },
    actions: [
      { label: 'Cancel' },
      {
        label: sending ? 'Send it back' : 'Post comment', primary: true,
        on: async () => {
          if (!text.value.trim()) { text.focus(); throw new Error('Write the comment first.'); }
          const record = await actions.applyOp('comment', { on: { kind: 'decision', ref: which.value }, kind, text: text.value.trim() });
          if (!record) return undefined; // the refusal is already on screen: keep what was written
          return which.value;
        },
      },
    ],
  });
  return posted ?? null;
}

const REF_WORD = { open: 'Open comment', settled: 'Settled comment', withdrawn: 'Withdrawn comment', moot: 'Comment that no longer applies' };

/**
 * The short line under a scenario for a thread that is written out under an earlier one. `at`: that scenario's
 * number and name. `here`: this one's id, which keeps the line apart from the others when the page is redrawn.
 */
export function threadRef(comment, at, here, show) {
  return h(`p.sp-ref${comment.state === 'open' ? '.open' : ''}`,
    h('span', `${REF_WORD[comment.state] ?? 'Comment'} from ${comment.author}${comment.pin ? `, at “${comment.pin.label}”` : ''}. `),
    h('button.lk', { type: 'button', data: { k: `ref:${comment.id}:${here}` }, onclick: show }, at.n ? `In full under scenario ${at.n}` : `In full under “${at.name}”`));
}

/**
 * One thread as a card in the document. `drafts` (Map comment id → text) keeps a reply being written
 * through repaints.
 */
export function threadCard(ctx, comment, drafts) {
  const seat = ctx.state.get().me?.seat;
  const open = comment.state === 'open';
  const correction = comment.on.kind === 'slice';
  const keep = correction ? 'The correction is resolved' : 'Keep it as it is';
  const outcomeName = (id) => (id === 'keep' ? keep : comment.versions.find((v) => v.id === id)?.name ?? id);
  const said = (m, text) => h('div.sp-msg', h('p', text), h('small', `${m.author}, ${seatName(m.seat).toLowerCase()}, ${relTime(m.at)}`));
  const canBack = seat === 'product' || seat === 'engineering';
  const both = comment.backing.product && comment.backing.product === comment.backing.engineering;

  const outcome = (id, why) => {
    const who = ['product', 'engineering'].filter((k) => comment.backing[k] === id).map((k) => `${comment.backedBy[k] ?? seatName(k)} (${seatName(k).toLowerCase()})`);
    return h('li',
      h('div', h('b', outcomeName(id)), why ? h('span', why) : null, h('small', who.length ? `Backed by ${who.join(' and ')}` : 'Nobody backs this yet')),
      h('button.btn.sm', {
        type: 'button', disabled: !canBack, class: { on: comment.backing[seat] === id }, attrs: { 'aria-pressed': String(comment.backing[seat] === id) },
        data: { k: `back:${comment.id}:${id}` },
        onclick: () => ctx.actions.applyOp('back', comment.id, id),
      }, comment.backing[seat] === id ? 'You back this' : 'Back this'));
  };

  let reply = null;
  if (open) {
    const ta = h('textarea.ta', { value: drafts.get(comment.id) ?? '', data: { k: `reply:${comment.id}` }, attrs: { rows: 1, 'aria-label': 'Reply', placeholder: 'Reply' } });
    const send = async () => {
      const text = ta.value.trim();
      if (!text) { ta.focus(); return; }
      drafts.delete(comment.id);
      if (!(await ctx.actions.applyOp('reply', comment.id, text))) drafts.set(comment.id, text);
    };
    ta.addEventListener('input', () => drafts.set(comment.id, ta.value));
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.stopPropagation(); send(); } });
    reply = h('div.sp-reply', ta, h('button.btn.sm', { type: 'button', onclick: send }, 'Reply'));
  }

  return h(`div.sp-thread${open ? '.open' : ''}`, { data: { comment: comment.id }, attrs: { tabindex: '-1' } },
    h('div.sp-th', h('span.tag', kindName(comment.kind)), h('b', open ? (correction ? 'Product review needed' : 'Open comment')
      : comment.state === 'settled' ? `Settled: ${outcomeName(comment.outcome)}` : stateWord(comment))),
    comment.pin ? h('p.sp-at', `Pinned at “${comment.pin.label}”`) : null,
    said(comment, comment.text),
    R.canWithdraw(comment, ctx.state.get().me?.name) ? h('button.lk.sp-withdraw', {
      type: 'button', data: { k: `withdraw:${comment.id}` },
      onclick: async () => { if (await ctx.actions.applyOp('withdraw', comment.id)) toast('Withdrawn.'); },
    }, 'Withdraw this comment') : null,
    comment.replies.length ? h('div.sp-replies', comment.replies.map((r) => said(r, r.text))) : null,
    reply,
    open ? [
      h('ul.sp-outcomes', outcome('keep', correction ? 'Review the correction and update the spec as needed before backing this.' : 'Nothing changes.'),
        comment.versions.map((v) => outcome(v.id, v.why))),
      h('div.sp-thf',
        h('p', !canBack ? 'Backing counts for one seat. Switch your seat to product or engineering to back an outcome.'
          : both ? 'Both seats back the same outcome.' : 'It settles when product and engineering back the same outcome.'),
        h('button.lk', { type: 'button', onclick: () => ctx.frame.go('decide') }, correction ? 'Go to Decide' : 'Draft another version in Decide'),
        h('button.btn.sm', { type: 'button', disabled: !both || !canBack, class: { pri: Boolean(both) && canBack }, onclick: () => ctx.actions.applyOp('settle', comment.id) }, 'Settle it')),
    ] : null);
}
