// Report a gap: the part of a released work order's inspector that says what to do when the build finds
// something the spec did not expect. Three routes, and only "No scenario covers this state" opens anything.

import { GAP_CAUSES, gapBugReport, gapRelease, gapRequest, registerSingleSliceCore, singleSliceRegistered } from '/core/single-slice.js';
import { api, registerApi } from '../api.js';
import { h, icon, toast } from '../ui.js';
import { isOwner } from './commands.js';

export const GAP_STYLE = '/web/css/small-changes.css';

/** Links small-changes.css until index.html carries it. */
export function ensureGapStyle() {
  if (typeof document === 'undefined') return;
  if (document.querySelector(`link[href="${GAP_STYLE}"]`)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = GAP_STYLE;
  document.head.append(link);
}

/** api.gaps.list(p, f) and api.gaps.open(p, f, body). */
export function registerGapApi() {
  if (api.gaps) return api.gaps;
  return registerApi('gaps', ({ get, post, F }) => ({
    list: (p, f) => get(`${F(p, f)}/gaps`),
    open: (p, f, body) => post(`${F(p, f)}/gaps`, body),
  }));
}

// What the inspector remembers between repaints: the children of each feature, and the route picked per order.
const children = new Map(); // `${p}/${f}` -> { at, list, error, loading }
const picked = new Map();   // project, feature and order -> cause id

function childrenOf(ctx) {
  const p = ctx.s.project.id, f = ctx.s.view.record.id;
  const key = `${p}/${f}`;
  const known = children.get(key);
  if (known && (known.loading || Date.now() - known.at < 15000)) return known;
  const entry = { at: Date.now(), list: known?.list ?? [], error: null, loading: true };
  children.set(key, entry);
  registerGapApi();
  api.gaps.list(p, f)
    .then((reply) => { entry.list = reply.children ?? []; })
    .catch((error) => { entry.error = error.status === 404 ? null : error.message; })
    .finally(() => { entry.loading = false; entry.at = Date.now(); ctx.repaint?.(); });
  return entry;
}

const forget = (ctx) => children.delete(`${ctx.s.project.id}/${ctx.s.view.record.id}`);

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Bug report copied. Paste it into your tracker.');
  } catch {
    toast('Copying was blocked. Select the text and copy it.', { quiet: true });
  }
}

function causePicker(key, cause, ctx) {
  return h('div.gp-causes', { attrs: { role: 'radiogroup', 'aria-label': 'What happened?' } },
    GAP_CAUSES.map((c) => h(`button.gp-cause${c.id === cause ? '.on' : ''}`, {
      type: 'button',
      attrs: { role: 'radio', 'aria-checked': String(c.id === cause) },
      onclick: () => { picked.set(key, c.id); ctx.repaint(); },
    }, h('i.gp-dot', { attrs: { 'aria-hidden': 'true' } }), h('span', c.label))));
}

function bugRoute(item, ctx) {
  const record = ctx.s.view.record;
  const text = gapBugReport(record, item.id, { key: item.key });
  return [
    h('pre.gp-bug', text),
    h('div.bl-act', h('button.btn.sm', { type: 'button', onclick: () => copy(text) }, 'Copy bug report')),
    h('p.bl-after', 'The build is checked against the released scenario. Nothing new is opened here.'),
  ];
}

function choiceRoute(item, ctx) {
  const decided = item.decision;
  return [
    h('p.gp-text', decided
      ? h('span', 'The scenario chose ', h('b', item.choice ?? 'an option'), '. Open the decision to propose a change.')
      : 'This scenario is by convention, so there is no choice to reopen. Comment on the work order to ask for a change.'),
    h('div.bl-act', decided
      ? h('button.btn.sm', { type: 'button', onclick: () => ctx.openDecision(decided) }, 'Open this decision', icon('arrow'))
      : h('button.btn.sm', { type: 'button', onclick: () => ctx.comment(item) }, 'Comment on this order')),
  ];
}

function newRoute(item, ctx) {
  const owner = isOwner(ctx.s.me);
  const record = ctx.s.view.record;
  const stateKey = `gap:${item.id}`;
  const holdKey = `gap-hold:${item.id}`;
  const field = h('input.in.bl-reply.gp-state', {
    value: ctx.drafts.get(stateKey) ?? '',
    maxLength: 120,
    attrs: { placeholder: 'Access is revoked while the summary is open', 'aria-label': 'Name the state no scenario covers' },
  });
  field.addEventListener('input', () => ctx.drafts.set(stateKey, field.value));
  const holds = ctx.drafts.get(holdKey) === '1';
  const hold = h(`button.gp-hold${holds ? '.on' : ''}`, {
    type: 'button',
    attrs: { 'aria-pressed': String(holds) },
    onclick: () => { ctx.drafts.set(holdKey, holds ? '0' : '1'); ctx.repaint(); },
  }, h('i.gp-box', { attrs: { 'aria-hidden': 'true' } }), h('span', `Hold ${item.key} until this is settled`));

  const open = async (button) => {
    const state = field.value.trim();
    if (!state) { field.focus(); return; }
    let body;
    try {
      body = gapRequest(record, item.id, { state, blocks: holds });
    } catch (error) {
      toast(error.message, { quiet: true });
      return;
    }
    button.disabled = true;
    button.classList.add('busy');
    try {
      registerGapApi();
      const reply = await api.gaps.open(ctx.s.project.id, record.id, { ...body, base: ctx.s.feature?.revision });
      ctx.drafts.delete(stateKey);
      ctx.drafts.delete(holdKey);
      forget(ctx);
      toast(reply.replayed || reply.existed ? 'This gap was already open. Showing it.' : 'One decision opened, linked to this order.');
      ctx.repaint();
    } catch (error) {
      toast(error.message, { quiet: error.status === 409 || error.status === 400 });
      button.disabled = false;
      button.classList.remove('busy');
    }
  };

  const propose = async () => {
    const state = field.value.trim();
    if (!state) { field.focus(); return; }
    const done = await ctx.actions.applyOp('comment', { on: { kind: 'order', ref: item.id }, kind: 'requirement', text: `No scenario covers this state: ${state}` });
    if (done) { ctx.drafts.delete(stateKey); toast('Proposed on this order. The owner opens the decision.'); }
  };

  return [
    h('label.gp-label', 'Name the state', field),
    owner ? hold : null,
    h('div.bl-act',
      owner
        ? h('button.btn.sm', { type: 'button', onclick: (e) => open(e.currentTarget) }, 'Open one decision')
        : h('button.btn.sm', { type: 'button', onclick: propose }, 'Propose on this order')),
    h('p.bl-after', owner
      ? `Opens a one-scenario fix linked to ${item.key}. The released spec stays as it is${holds ? `; ${item.key} waits until it is settled` : ', and this order keeps its state'}.`
      : 'Only the person running Playout opens a new decision. Your proposal goes on the work order and starts nothing.'),
  ];
}

function childRows(item, ctx, entry) {
  const mine = entry.list.filter((c) => c.order === item.id);
  if (!mine.length) return entry.error ? h('p.bl-after', entry.error) : null;
  // Only the gaps that hold the order settle it, all of them; another gap's release leaves the hold alone.
  const { holders, offered } = gapRelease(ctx.s.view.record, item.id, mine);
  const p = encodeURIComponent(ctx.s.project.id);
  return [
    h('h5', mine.length === 1 ? 'Opened from this order' : `${mine.length} opened from this order`),
    h('ul.gp-kids', mine.map((c) => h('li',
      h('a.gp-kid', { href: `/p/${p}/f/${encodeURIComponent(c.id)}` },
        h('b', c.title),
        h('span.gp-st', c.released ? `Released · ${c.workOrders === 1 ? 'one work order' : `${c.workOrders} work orders`}` : c.handedOff ? 'Handed off' : 'Deciding',
          holders.includes(c) ? ` · holds ${item.key}` : ''),
        icon('arrow'))))),
    offered && isOwner(ctx.s.me)
      ? h('div.bl-act', h('button.btn.sm', { type: 'button', onclick: () => ctx.setOrder(item, 'release') }, `Release ${item.key}`), h('small', 'The gap is settled.'))
      : null,
  ];
}

/** The "Report a gap" section of a released work order. Null before release or once the order is done. */
export function gapSection(item, model, ctx, d = 4) {
  if (!model.slice.released || !ctx.s.view?.record?.handoff) return null;
  ensureGapStyle();
  if (!singleSliceRegistered()) registerSingleSliceCore();
  const entry = childrenOf(ctx);
  const key = `${ctx.s.project.id}/${ctx.s.view.record.id}/${item.id}`;
  const cause = picked.get(key) ?? GAP_CAUSES[0].id;
  const body = cause === 'differs' ? bugRoute(item, ctx) : cause === 'choice' ? choiceRoute(item, ctx) : newRoute(item, ctx);
  return h('div.sec.gp', { style: { '--d': d } },
    h('h4', 'Report a gap'),
    h('p.gp-lead', 'Found something the scenario does not say? Pick what happened. A plain question about this scenario still goes to the thread on this order.'),
    causePicker(key, cause, ctx),
    h('div.gp-route', { data: { cause } }, body),
    childRows(item, ctx, entry));
}
