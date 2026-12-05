// Comments on one component of a team kit: a button on the component, then a short thread like the canvas
// comments. The agent answers in the thread, or drafts a revision that is checked like any other; the owner
// accepts it (it opens for review) or withdraws the thread. A few turns at most: this is not a chat.

import { api } from '../api.js';
import { getState } from '../state.js';
import { enter, h, icon, plural, relTime } from '../ui.js';
import { disclosure } from '../controls.js';
import { agentPicker, agentWords } from '../assist/agent.js';
import { pathWarning } from '../path-warn.js';
import { repaint } from './parts.js';

const drafts = new Map(); // `${project}/${kit}/${part}` → unsent text

/**
 * `kit` is the revision on screen, `part` its node and `partName` what people call it.
 * `open(id)` shows another revision for review; `canWrite` is false for a reader.
 */
export function kitThreads(ctx, { project, kit, part, partName, open, canWrite }) {
  const key = `${project}/${kit}/${part}`;
  const el = h('div.kt-threads');
  let threads = [], limits = { turns: 6, chars: 800 }, composing = false, sending = null, error = '', timer = null, dead = false, agent;

  const button = h('button.kt-btn', { type: 'button', data: { k: 'kt-comment' }, attrs: { 'aria-label': `Comment on ${partName}` }, onclick: () => { composing = true; paint(); el.querySelector('.kt-new textarea')?.focus(); } },
    icon('plus'), h('span', 'Comment'));

  const mine = () => getState().me?.agent ?? null;
  const ofPart = () => threads.filter((t) => t.part === part);
  const waiting = (t) => t.status === 'open' && t.comments.at(-1)?.from === 'owner';

  async function load() {
    try {
      const reply = await api.kitThreads(project, kit);
      threads = reply.threads;
      limits = { turns: reply.turns, chars: reply.chars };
    } catch (problem) { error = problem.message; }
    if (dead) return;
    paint();
    clearTimeout(timer);
    if (ofPart().some(waiting)) timer = setTimeout(load, 1200);
  }

  function composer({ thread, placeholder }) {
    const area = h('textarea.ta.kt-ta', { rows: 2, maxLength: limits.chars, value: drafts.get(thread?.id ?? key) ?? '', data: { k: thread ? `kt-reply-${thread.id}` : 'kt-text' },
      attrs: { 'aria-label': thread ? 'Reply' : `Comment on ${partName}`, placeholder } });
    const count = h('small.kt-count');
    const submit = h('button.btn.sm.pri', { type: 'button', data: { k: thread ? `kt-send-${thread.id}` : 'kt-send' } }, thread ? 'Reply' : 'Send');
    const update = () => {
      drafts.set(thread?.id ?? key, area.value);
      count.textContent = area.value.length > limits.chars * 0.8 ? `${limits.chars - area.value.length} left` : '';
      submit.disabled = !area.value.trim() || Boolean(sending);
    };
    const go = () => send(thread, area.value);
    area.addEventListener('input', update);
    area.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); go(); }
      if (e.key === 'Escape' && !thread) { e.stopPropagation(); composing = false; paint(); button.focus(); }
    });
    submit.addEventListener('click', go);
    update();
    const picker = agentPicker({ key: thread ? `kt-agent-${thread.id}` : 'kt-agent', label: 'Agent for this comment', providers: ctx.providers(), value: agent !== undefined ? agent : mine(),
      inherit: mine() ? null : { label: 'Component kit routing', hint: 'from Agents and models' }, onPick: (next) => { agent = next; }, cls: 'sm' });
    return h('div.kt-compose', area, pathWarning(area), h('div.kt-go', picker, count, thread ? null : h('button.btn.sm.quiet', { type: 'button', data: { k: 'kt-cancel' }, onclick: () => { composing = false; paint(); } }, 'Cancel'), submit));
  }

  async function send(thread, text) {
    if (!text.trim() || sending) return;
    sending = thread?.id ?? 'new';
    error = '';
    paint();
    try {
      const body = { text: text.trim(), ...(agent ? { agent } : {}) };
      if (thread) await api.kitThread(project, kit, thread.id, { action: 'reply', ...body });
      else await api.openKitThread(project, kit, { part, ...body });
      drafts.delete(thread?.id ?? key);
      composing = false;
    } catch (problem) { error = problem.message; }
    sending = null;
    await load();
  }

  async function close(thread, action) {
    if (sending) return;
    sending = thread.id;
    error = '';
    paint();
    try {
      const { thread: done } = await api.kitThread(project, kit, thread.id, { action });
      if (action === 'accept' && done.closed?.kit) open(done.closed.kit);
    } catch (problem) { error = problem.message; }
    sending = null;
    await load();
  }

  function comment(c) {
    const owner = c.from === 'owner';
    return h(`div.kt-c${owner ? '.me' : '.ag'}${c.failed ? '.failed' : ''}`,
      h('div.kt-who', owner ? h('b', c.by ?? 'You') : h('b', icon('agent'), c.agent ? agentWords(c.agent, ctx.providers()) : 'Agent'), h('time', { dateTime: c.at }, relTime(c.at))),
      h('p', c.text),
      c.proposal ? h('div.kt-prop',
        h('div', h('b', `Drafted ${c.proposal.kit}`), h('small', c.proposal.failing?.length ? `${plural(c.proposal.failing.length, 'check')} to look at: ${c.proposal.failing.join(', ')}` : 'Every check passes')),
        h('button.lk', { type: 'button', data: { k: `kt-see-${c.proposal.kit}` }, onclick: () => open(c.proposal.kit) }, 'Compare')) : null);
  }

  function threadCard(t) {
    const turnsLeft = limits.turns - t.comments.filter((c) => c.from === 'owner').length;
    const proposal = [...t.comments].reverse().find((c) => c.proposal)?.proposal;
    const body = [
      t.comments.map((c) => comment(c)),
      waiting(t) && !t.comments.at(-1).failed ? h('div.kt-c.ag.thinking', h('span.su-pulse', h('i'), h('i'), h('i')), h('span', 'Reading the component and your comment')) : null,
    ];
    if (t.status !== 'open') {
      return disclosure({ key: `kt-old-${t.id}`, cls: 'kt-closed',
        summary: [h('b', t.status === 'accepted' ? `Accepted · ${t.closed?.kit ?? ''}` : 'Withdrawn'), h('span', t.comments[0].text)],
        body: () => h('div.kt-box.flat', body) });
    }
    return h('div.kt-box', { data: { thread: t.id } },
      body,
      canWrite && !waiting(t) ? [
        turnsLeft > 0 ? composer({ thread: t, placeholder: 'Reply, or ask for one more change' }) : h('p.kt-note', 'This thread has had its turns. Accept or withdraw it, then start a new one.'),
        h('div.kt-end',
          h('small', turnsLeft > 0 ? `${plural(turnsLeft, 'reply', 'replies')} left` : ''),
          h('button.btn.sm.quiet', { type: 'button', data: { k: `kt-withdraw-${t.id}` }, disabled: Boolean(sending), onclick: () => close(t, 'withdraw') }, 'Withdraw'),
          proposal ? h('button.btn.sm.pri', { type: 'button', data: { k: `kt-accept-${t.id}` }, disabled: Boolean(sending), onclick: () => close(t, 'accept') }, icon('ok'), `Accept ${proposal.kit}`) : null)] : null);
  }

  function paint() {
    if (dead) return;
    const list = ofPart();
    const live = list.filter((t) => t.status === 'open');
    const old = list.filter((t) => t.status !== 'open');
    button.hidden = !canWrite;
    button.classList.toggle('on', composing);
    const badge = button.querySelector('.kt-n');
    if (live.length && !badge) button.append(h('i.kt-n', String(live.length)));
    else if (badge) { if (live.length) badge.textContent = String(live.length); else badge.remove(); }
    const before = el.childElementCount;
    repaint(el,
      list.length || composing ? h('div.kt-h', h('b', `Comments on ${partName}`), h('small', live.length ? `${live.length} open` : old.length ? 'All closed' : '')) : null,
      live.map(threadCard),
      composing && canWrite ? h('div.kt-box.kt-new', composer({ placeholder: `What should change about ${partName}, or what do you want to know?` })) : null,
      error ? h('p.kr-error', { attrs: { role: 'alert' } }, error) : null,
      old.map(threadCard));
    if (!before && el.firstElementChild) enter(el, { y: 6 });
  }

  load();
  return { el, button, refresh: load, destroy() { dead = true; clearTimeout(timer); } };
}
