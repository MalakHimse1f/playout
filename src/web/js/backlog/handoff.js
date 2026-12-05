// Handing a backlog item to any coding agent: the Copy button on every row and on the open item, and what an
// outside agent reported back. The text itself comes from the server (src/server/handoff.js), which writes the
// files it points at first.

import { cannotUndo, orderUpdates } from '/core/updates.js';
import { api, registerApi } from '../api.js';
import { dialog, h, modKey, relTime, toast } from '../ui.js';
import { isOwner } from './commands.js';

function handoffApi() {
  if (api.handoff) return api.handoff;
  return registerApi('handoff', ({ post, F }) => ({
    text: (p, f, body) => post(`${F(p, f)}/handoff`, body),
  }));
}

let copying = false;

/**
 * Copies one item for an agent. `what` is { order } or { scenario, later }; `building` the orders a running build
 * holds now. Where the browser will not write to the clipboard, the text is shown to be copied by hand.
 */
export async function copyItem(s, what, { label, building } = {}) {
  if (copying) { toast('Still getting the last copy ready.', { quiet: true }); return; }
  copying = true;
  const slow = isOwner(s.me) ? setTimeout(() => toast('Writing the files it points to. Drawing the screens takes a moment.', { ms: 60000, quiet: true }), 700) : null;
  let reply;
  try {
    reply = await handoffApi().text(s.project.id, s.feature.id, { ...what, ...(building?.length ? { building } : {}) });
  } catch (error) {
    clearTimeout(slow);
    copying = false;
    toast(error.message, { quiet: true });
    return;
  }
  clearTimeout(slow);
  copying = false;
  try {
    await navigator.clipboard.writeText(reply.text);
    toast(reply.problem ?? `Copied ${label}. Paste it into any coding agent.`, reply.problem ? { quiet: true, ms: 8000 } : {});
  } catch {
    const area = h('textarea.ta.mono.sp-copyarea', { value: reply.text, readOnly: true, attrs: { rows: 16, 'aria-label': `The text for ${label}` } });
    setTimeout(() => { area.focus(); area.select(); area.scrollTop = 0; }, 60);
    dialog({ title: `Copy ${label}`, sub: `This browser would not write to the clipboard. Press ${modKey()} C to copy the selected text.`, body: area, wide: true, actions: [{ label: 'Done' }] });
  }
}

/** The small Copy button on a row. It copies without opening the row. */
export const rowCopy = (label, onCopy) => h('button.btn.sm.bl-copy', {
  type: 'button', tabIndex: -1,
  title: `Copy ${label} for any coding agent: what it is, where to read, where it stands`,
  attrs: { 'aria-label': `Copy ${label} for a coding agent` },
  onclick: (e) => { e.stopPropagation(); onCopy(); },
}, 'Copy');

const STATUS = { done: 'Done', question: 'Asked a question', blocked: 'Stopped' };

/** The update an outside agent sent that set where the order stands now, or null. */
export const outsideNow = (record, orderId) => orderUpdates(record, orderId).find((u) => u.applied && !u.undone) ?? null;

/** A line under the row's title when an outside agent set the state. */
export function outsideWords(record, item) {
  const u = outsideNow(record, item.id);
  if (!u || item.state === 'question') return null;
  if (u.status === 'done' && item.stored === 'done') return `Done outside Playout, says ${u.by}`;
  if (u.status === 'blocked' && item.stored === 'held') return `${u.by} stopped outside Playout: ${u.why}`;
  return null;
}

/** What outside agents reported on this order, newest first, with Undo while the order is as one left it. */
export function outsideSection(item, ctx, d = 1) {
  const record = ctx.s.view.record;
  const list = orderUpdates(record, item.id).slice(0, 3);
  if (!list.length) return null;
  const owner = isOwner(ctx.s.me);
  const undo = async (u) => {
    if (await ctx.actions.applyOp('undoUpdate', u.id)) toast('Undone. The work order is back as it was.');
  };
  return h('div.sec', { style: { '--d': d } },
    h('h4', 'From an outside agent'),
    list.map((u) => h(`div.bl-out${u.applied && !u.undone ? '' : '.past'}`,
      h('p.bl-out-k', h('b', STATUS[u.status] ?? 'Could not be read'), ` · ${u.by} · ${relTime(u.taken)}`),
      u.did ? h('p', u.did) : null,
      u.status !== 'done' && u.why ? h('p', u.why) : null,
      u.checks ? h('p.bl-after', `Checks: ${u.checks}`) : null,
      !u.applied ? h('p.bl-after', `Changed nothing. ${u.reason}`) : null,
      u.undone ? h('p.bl-after', `Undone by ${u.undone.by} ${relTime(u.undone.at)}.`) : null,
      owner && !cannotUndo(record, u) ? h('div.bl-act', h('button.btn.sm', { type: 'button', onclick: () => undo(u) }, 'Undo')) : null)),
    h('p.bl-after', 'An agent outside Playout reports only how its work order ended. Decisions and the spec stay with people.'));
}
