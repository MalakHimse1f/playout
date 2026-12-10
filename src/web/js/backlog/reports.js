// Reports from the repository, in the Backlog: a line of a work order that an agent or a person outside Playout
// says is wrong or cannot work. Each report sits on its line. People correct the line, take it to its decision or
// drawing, or say why it stays. The agent never edits the spec. Below it, every change to the order, with both
// versions readable.

import { holds } from '../../../core/seats.js';
import { sameLine } from '/core/record.js';
import { changeWords, renderOrder } from '/core/render.js';
import { asOf } from '/core/reports.js';
import { api, registerApi } from '../api.js';
import { dialog, h, icon, plural, relTime, toast } from '../ui.js';
import { isOwner } from './commands.js';
import { actions } from '../state.js';
import { leavesMovedOut, reviewGitignore } from '../tracking.js';

export const REPORTS_STYLE = '/web/css/reports.css';

function ensureStyle() {
  if (typeof document === 'undefined' || document.querySelector(`link[href="${REPORTS_STYLE}"]`)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = REPORTS_STYLE;
  document.head.append(link);
}

/** api.reports.list(p, f), api.reports.act(p, f, id, body), api.reports.correct(p, f, body). */
export function registerReportsApi() {
  if (api.reports) return api.reports;
  return registerApi('reports', ({ get, post, F, enc }) => ({
    list: (p, f) => get(`${F(p, f)}/reports`),
    act: (p, f, id, body) => post(`${F(p, f)}/reports/${enc(id)}`, body),
    correct: (p, f, body) => post(`${F(p, f)}/corrections`, body),
  }));
}

// The reports of each feature, read again when the record changes, when a report file changes (the server tells,
// see "Live by default" in docs/ARCHITECTURE.md), or after a few seconds.
const known = new Map(); // `${p}/${f}` -> { at, updated, list, versions, unread, loading, error }
const repaints = new Map(); // `${p}/${f}` -> the repaint of the pane that shows them

if (typeof window !== 'undefined') {
  addEventListener('playout:reports', () => {
    for (const [key, repaint] of repaints) { known.delete(key); repaint?.(); }
  });
}

// A server without the reports package has no reports route: nothing is asked (PL-097). An older server that names
// no packages is asked as before.
const NONE = Object.freeze({ list: [], versions: [], unread: null, loading: false, error: null });

function entryOf(ctx) {
  const loaded = ctx.s.me?.packages;
  if (Array.isArray(loaded) && !loaded.includes('reports')) return NONE;
  const p = ctx.s.project.id;
  const record = ctx.s.view.record;
  const key = `${p}/${record.id}`;
  repaints.set(key, ctx.repaint);
  const was = known.get(key);
  if (was && (was.loading || (was.updated === record.updated && Date.now() - was.at < 10000))) return was;
  const entry = { at: Date.now(), updated: record.updated, list: was?.list ?? [], versions: was?.versions ?? [], unread: was?.unread ?? null, loading: true, error: null };
  known.set(key, entry);
  registerReportsApi();
  api.reports.list(p, record.id)
    .then((reply) => { entry.list = reply.reports ?? []; entry.versions = reply.versions ?? []; entry.unread = reply.unread ?? null; })
    .catch((error) => { entry.error = error.status === 404 ? null : error.message; })
    .finally(() => { entry.loading = false; entry.at = Date.now(); ctx.repaint?.(); });
  return entry;
}

const forget = (ctx) => known.delete(`${ctx.s.project.id}/${ctx.s.view.record.id}`);

/** Reports nobody has answered yet, about one order (or about every order). */
export function openReports(ctx, orderId) {
  if (!ctx.s.view?.record) return [];
  ensureStyle();
  return entryOf(ctx).list.filter((r) => !r.outcome && (!orderId || r.order === orderId));
}

const WHERE = { title: 'Title', goal: 'Goal', done: 'Done when', dont: 'Do not build', stop: 'Stop and ask', rule: 'Project rule', given: 'Given', when: 'When', then: 'Then', state: 'State', screen: 'Screen', part: 'Part', visual: 'Visual direction', note: 'Note with the choice', option: 'Do not build' };
// A line the order file prints from elsewhere is named by its section (PL-138).
const whereOf = (at) => WHERE[at.field] ?? at.label ?? 'Work order';
const engineer = (ctx) => holds(ctx.s.me?.seat, ['engineering', 'lead']);
// What a person can do about a token line. A handed-off slice's direction is frozen (PL-086): no card offers to
// accept another one before the next slice.
const visualWords = (ctx, inVisual) => (ctx.s.view?.record?.handoff
  ? `This slice is handed off, so its visual direction is frozen. Keep the line with a reason, or accept another direction in the next slice${inVisual ? '' : ', in the Visual step'}.`
  : inVisual ? 'Accept another direction here, or keep the line with a reason.' : 'Product changes the visual direction in the Visual step.');

async function act(ctx, report, body, done) {
  registerReportsApi();
  const reply = await api.reports.act(ctx.s.project.id, ctx.s.view.record.id, report.id, { ...body, base: ctx.s.feature?.revision });
  forget(ctx);
  toast(done(reply));
  ctx.repaint?.();
  return reply;
}

function toggle(label, on) {
  const button = h(`button.rp-tog${on ? '.on' : ''}`, { type: 'button', attrs: { 'aria-pressed': String(on) } },
    h('i.rp-box', { attrs: { 'aria-hidden': 'true' } }), h('span', label));
  button.addEventListener('click', () => {
    const next = button.getAttribute('aria-pressed') !== 'true';
    button.setAttribute('aria-pressed', String(next));
    button.classList.toggle('on', next);
  });
  return button;
}

/** Engineering changes the words of the line. Empty removes it, where an order can do without it. */
function correct(ctx, item, report) {
  const at = report.at;
  const keeps = at.field === 'title' || at.field === 'goal';
  const text = h('textarea.ta.rp-ta', { rows: 3, maxLength: 600, value: report.fix ?? at.text, attrs: { 'aria-label': 'What the line should say' } });
  const why = h('textarea.ta.rp-ta', { rows: 2, maxLength: 600, value: report.happened ?? '', attrs: { 'aria-label': 'Why it changes' } });
  const remember = isOwner(ctx.s.me) ? toggle('True of the whole project. Remember it for the next spec.', false) : null;
  dialog({
    title: 'Correct the line',
    sub: `${WHERE[at.field]} · ${at.field === 'rule' ? 'every work order' : item.order.title}`,
    body: h('div.rp-dlg',
      h('div.rp-was', h('span.lbl', 'It says now'), h('q', at.text)),
      h('label.field', h('span.lbl', 'It should say'), text, keeps ? null : h('small.rp-hint', 'Leave it empty to remove the line.')),
      h('label.field', h('span.lbl', 'Why'), why, h('small.rp-hint', 'The next agent reads this.')),
      remember,
      h('p.rp-note', at.field === 'rule' ? 'No built work order reopens. Every one not built yet is told what changed.' : `Only ${item.key} changes${item.stored === 'done' ? ' and opens again' : ''}. Its next agent is told what changed.`)),
    actions: [{ label: 'Cancel' }, {
      label: 'Correct the line', primary: true,
      on: async () => {
        if (!why.value.trim()) { why.focus(); throw new Error('Say why the line changes.'); }
        if (keeps && !text.value.trim()) { text.focus(); throw new Error('Write what it should say.'); }
        await act(ctx, report, {
          action: 'correct', field: at.field, before: at.text, after: text.value.trim(), why: why.value.trim(),
          remember: remember?.getAttribute('aria-pressed') === 'true',
        }, (reply) => (reply.remembered ? 'Line corrected. The project will remember it.' : 'Line corrected. A new spec version.'));
        return true;
      },
    }],
  });
}

/**
 * A report whose line is in no line of its order, or that cannot be read: it cannot be moved to another line, only
 * kept as a record or dismissed, each with a reason. Either way it stays at the top of the order.
 */
function answer(ctx, report, keep) {
  const word = keep ? 'kept' : 'dismissed';
  const why = h('textarea.ta.rp-ta', { rows: 3, maxLength: 600, attrs: { 'aria-label': `Why it is ${word}` } });
  dialog({
    title: keep ? 'Keep the report as a record' : 'Dismiss the report',
    sub: report.error ? `It cannot be read: ${report.error}` : 'Its line is not in this work order any more.',
    body: h('div.rp-dlg',
      report.line ? h('div.rp-was', h('span.lbl', 'It reported'), h('q', report.line)) : null,
      h('label.field', h('span.lbl', `Why it is ${word}`), why),
      h('p.rp-note', 'The report stays at the top of this work order, with your reason.')),
    actions: [{ label: 'Cancel' }, {
      label: keep ? 'Keep as a record' : 'Dismiss the report', primary: true,
      on: async () => {
        if (!why.value.trim()) { why.focus(); throw new Error(`Say why the report is ${word}.`); }
        await act(ctx, report, { action: 'reject', why: why.value.trim(), ...(keep ? { keep: true } : {}) }, () => `Report ${word}. The reason is kept with it.`);
        return true;
      },
    }],
  });
}

function reject(ctx, report) {
  const why = h('textarea.ta.rp-ta', { rows: 3, maxLength: 600, attrs: { 'aria-label': 'Why the line stays' } });
  dialog({
    title: 'Keep the line as it is',
    sub: 'The reason is kept with the report.',
    body: h('label.field', h('span.lbl', 'Why it stays'), why),
    actions: [{ label: 'Cancel' }, {
      label: 'Keep the line', primary: true,
      on: async () => {
        if (!why.value.trim()) { why.focus(); throw new Error('Say why the line stays.'); }
        await act(ctx, report, { action: 'reject', why: why.value.trim() }, () => 'The line stays. The reason is kept.');
        return true;
      },
    }],
  });
}

async function take(ctx, report, button) {
  button.disabled = true;
  button.classList.add('busy');
  try {
    const reply = await act(ctx, report, { action: 'open' }, () => (report.at.how === 'decision' ? 'Added to the decision as a comment.' : 'Added to the drawing as a comment.'));
    const id = reply.record?.reports?.[report.id]?.comment;
    if (id) ctx.openThread?.(id);
  } catch (error) {
    toast(error.message, { quiet: error.status === 409 });
    button.disabled = false;
    button.classList.remove('busy');
  }
}

/** One report as a card: who said what about the line, and the one or two things a person can do with it. */
function card(ctx, item, report, { quote = true, inVisual = false } = {}) {
  const at = report.at;
  const how = at?.how;
  const primary = !at || how === 'none' ? null
    : how === 'visual' ? (inVisual ? null : h('button.btn.sm.pri', { type: 'button', onclick: () => ctx.go?.('visual') }, 'Open the Visual step'))
    : how === 'correct'
      ? (engineer(ctx) ? h('button.btn.sm.pri', { type: 'button', onclick: () => correct(ctx, item, report) }, 'Correct the line') : null)
      : h('button.btn.sm.pri', { type: 'button', onclick: (e) => take(ctx, report, e.currentTarget) }, how === 'decision' ? 'Take it to the decision' : 'Comment on the drawing');
  return h(`div.rp-card${report.outcome ? '.rp-done' : ''}`, { data: { report: report.id } },
    h('div.rp-k', h('i.rp-m', { attrs: { 'aria-hidden': 'true' } }, '!'),
      h('span', h('b', report.by || 'Someone in the repository'), ' reported this line'), h('time', relTime(report.written))),
    quote && at ? h('p.rp-line', h('span', whereOf(at)), h('q', at.text)) : null,
    !at && report.line ? h('p.rp-line', h('span', 'Not found'), h('q', report.line)) : null,
    report.error ? h('p.rp-line', h('span', 'Cannot be read'), report.error) : null,
    h('p.rp-said', report.happened),
    report.fix ? h('p.rp-fix', h('span', 'Suggested'), report.fix) : null,
    report.stale ? h('p.rp-old', 'Written against an earlier version of the spec. The line may have changed since.') : null,
    !at && !report.error && !report.outcome ? h('p.rp-old', 'No line of this work order reads like it now. It may have been changed already. It cannot be moved to another line: keep it as a record or dismiss it, with a reason.') : null,
    !report.outcome && how === 'correct' && !engineer(ctx) ? h('p.rp-old', 'Engineering corrects this line.') : null,
    !report.outcome && how === 'visual' ? h('p.rp-old', visualWords(ctx, inVisual)) : null,
    !report.outcome && how === 'none' ? h('p.rp-old', 'Playout writes this line from the rest of the spec. Change it where it comes from, or keep the line with a reason.') : null,
    report.outcome
      ? h('p.rp-fix.rp-out', h('span', `${report.outcome.kept ? 'Kept' : 'Dismissed'} by ${report.outcome.by} · ${relTime(report.outcome.at)}`), report.outcome.why)
      : h('div.rp-act',
        !at
          ? [h('button.btn.sm', { type: 'button', onclick: () => answer(ctx, report, false) }, 'Dismiss'),
            h('button.btn.sm', { type: 'button', onclick: () => answer(ctx, report, true) }, 'Keep as a record')]
          : h('button.btn.sm', { type: 'button', onclick: () => reject(ctx, report) }, 'Keep the line'),
        primary));
}

/** The cards for the reports on one line of the order, placed under that line. */
export function lineReports(ctx, item, field, text) {
  const mine = openReports(ctx, item.id).filter((r) => r.at && r.at.field === field && sameLine(r.at.text, text));
  return mine.length ? h('div.rp-on', mine.map((r) => card(ctx, item, r, { quote: false }))) : null;
}

const SHOWN = new Set(['done', 'dont', 'stop', 'given', 'when', 'then']);

/**
 * At the top of the order: how many lines are reported, and the cards for lines the pane does not list
 * (a project rule, a part, a screen, a line no longer found).
 */
export function reportSection(item, ctx, d = 1) {
  const open = openReports(ctx, item.id);
  // ponytail: an answered report whose line was not found stays here for good; fold them away if they pile up.
  const answered = ctx.s.view?.record ? entryOf(ctx).list.filter((r) => r.order === item.id && r.outcome?.unmatched) : [];
  if (!open.length && !answered.length) return null;
  const elsewhere = open.filter((r) => !r.at || !SHOWN.has(r.at.field));
  const below = open.length - elsewhere.length;
  return h('div.sec.rp', { style: { '--d': d } },
    h('h4', open.length === 1 ? 'A line is reported' : open.length ? `${open.length} lines are reported`
      : answered.length === 1 ? 'A report was answered' : `${answered.length} reports were answered`),
    h('p.rp-lead', `From the repository, by an agent or a person working outside Playout.${below ? ` ${below === 1 ? 'It is marked' : `${below} are marked`} on ${below === 1 ? 'its line' : 'their lines'} below.` : ''}`),
    elsewhere.map((r) => card(ctx, item, r)),
    answered.map((r) => card(ctx, item, r)));
}

/**
 * In the Visual step: the open reports about a line of the accepted direction, from any order (PL-138). People accept
 * another direction there, or keep the line with a reason.
 */
export function visualReports(ctx) {
  const open = openReports(ctx).filter((r) => r.at?.how === 'visual');
  if (!open.length) return null;
  return h('div.sec.rp', { data: { k: 'reports' } },
    h('div.sec-k', 'From the repository'),
    h('h3', open.length === 1 ? 'A token line is reported' : `${open.length} token lines are reported`),
    h('p.rp-lead', 'An agent or a person building a work order says a line of this direction is wrong or cannot work.'),
    open.map((r) => card(ctx, { id: r.order }, r, { inVisual: true })));
}

// Why a report is on no order of this slice: what the summary says beside it.
const unplacedWhy = (r) => r.error ?? (r.order ? `It names ${r.order}, which is not a work order of this feature.` : 'It names no work order.');

/** In the slice summary: which orders have reported lines, and every report that could not be placed on one, with why. */
export function reportSummary(model, ctx, d = 1) {
  const open = openReports(ctx);
  // A waiting folder holding more than Playout reads says so, in one line, instead of dropping the rest (PL-085).
  const unread = Object.entries(ctx.s.view?.record ? entryOf(ctx).unread ?? {} : {}).filter(([, n]) => n > 0)
    .map(([folder, n]) => h('p.rp-lead', `${plural(n, 'more file')} in .playout/${folder}/ ${n === 1 ? 'was' : 'were'} not read. Playout reads 500 at a time: answer or remove some to read the rest.`));
  // Once a report is answered or an update taken, its file has moved where an older Playout's .gitignore leaves it out
  // of Git: the update is offered here too (PL-143).
  const record = ctx.s.view?.record;
  const moved = Object.keys(record?.reports ?? {}).length + Object.keys(record?.updates ?? {}).length > 0;
  const gitignore = moved && leavesMovedOut(ctx.s.project, ctx.s.me)
    ? h('p.rp-lead.rp-gitignore', 'Answered reports and taken updates are left out of Git: an older Playout wrote this project’s .playout/.gitignore. ',
      h('button.lk', { type: 'button', onclick: () => reviewGitignore(ctx.s.project.id, () => actions.openProject(ctx.s.project.id, { quiet: true })) }, 'Review the update'))
    : null;
  if (!open.length && !unread.length && !gitignore) return null;
  const placed = open.filter((r) => model.byId.has(r.order));
  const unplaced = open.filter((r) => !model.byId.has(r.order));
  const by = new Map();
  for (const r of placed) by.set(r.order, (by.get(r.order) ?? 0) + 1);
  return h('div.sec.rp', { style: { '--d': d } },
    placed.length ? [h('h4', `${plural(placed.length, 'line')} reported from the repository`),
      h('ul.rp-orders', [...by].map(([id, n]) => { const item = model.byId.get(id); return h('li', h('button', { type: 'button', onclick: () => ctx.open(item.id) },
        h('i.rp-m', { attrs: { 'aria-hidden': 'true' } }, '!'), h('code', item.key), h('b', item.order.title), h('em', plural(n, 'line')), icon('arrow'))); }))] : null,
    unplaced.length ? [h('h4', unplaced.length === 1 ? 'A report could not be placed' : `${unplaced.length} reports could not be placed`),
      h('p.rp-lead', 'Fix or remove the file in .playout/reports/ to clear it.'),
      h('ul.rp-unplaced', unplaced.map((r) => h('li', { data: { report: r.id } }, h('code', r.id), h('span', unplacedWhy(r)), r.happened ? h('q', r.happened) : null)))] : null,
    unread, gitignore);
}

function readVersion(ctx, item, record, label) {
  const text = renderOrder(record, ctx.s.project.settings, item.id);
  dialog({ title: label, sub: item.order.title, wide: true, body: h('pre.rp-doc', text), actions: [{ label: 'Close', primary: true, on: () => true }] });
}

/** Every change to this order's lines, newest first, with each version readable as the agent would read it. */
export function historySection(item, ctx, d = 8) {
  const record = ctx.s.view.record;
  const list = (record.corrections ?? []).filter((c) => c.order === item.id || c.field === 'rule').slice().reverse();
  if (!list.length) return null;
  ensureStyle();
  return h('div.sec.rp-hist', { style: { '--d': d } },
    h('h4', list.length === 1 ? 'One change since it was planned' : `${list.length} changes since it was planned`),
    h('ol.rp-vs', list.map((c) => {
      const asked = c.report ? record.reports?.[c.report]?.report : null;
      return h('li',
        h('div.rp-v-k', h('code', c.to), h('span', `${WHERE[c.field]} · ${c.by} · ${relTime(c.at)}`)),
        h('p', changeWords(c)),
        asked ? h('p.rp-v-from', `Reported by ${asked.by || 'someone in the repository'}: ${asked.happened}`) : null,
        h('div.rp-v-act', h('button.lk', { type: 'button', onclick: () => readVersion(ctx, item, asOf(record, c.id), `The version before, ${c.from}`) }, 'Read the version before')));
    })),
    h('div.rp-v-act', h('button.btn.sm', { type: 'button', onclick: () => readVersion(ctx, item, record, 'The version in force') }, 'Read the version in force')));
}
