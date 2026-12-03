import { api, jobId } from '../api.js';
import { actions } from '../state.js';
import { clear, h } from '../ui.js';
import { isDirty, lineDiff } from './draft.js';
import { diffView } from './files.js';
import { canChangeAllowance } from './rules.js';

const allowance = (event) => event.changes.find((change) => change.path === '/allowance');
const amount = (value) => value?.n == null ? 'Unset' : `${value.n} ${value.unit}`;
const date = (at, opts = { month: 'short', day: 'numeric', year: 'numeric' }) => new Date(at).toLocaleDateString(undefined, opts);
const time = (at) => new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone.split('/').at(-1).replaceAll('_', ' ');
const button = (label, onclick, primary = false) => h(`button.btn.sm${primary ? '.pri' : ''}`, { type: 'button', onclick }, label);
const link = (label, href) => h('a.lk', { href }, label);
const card = (...parts) => h('div.hs-card', parts);
const caption = (text) => h('p.hs-cap', text);
const title = (text, lead) => h('header.hs-head', h('h1', text), h('p', lead));
const fieldName = (change) => change.path ? change.path.slice(1).replaceAll('/', '.').replaceAll('~1', '/').replaceAll('~0', '~') : change.file;
const label = (change) => ({
  '/allowance': 'allowance', '/playbook/signoff': 'required sign-offs', '/playbook/required_states': 'required states',
  '/playbook/inflight': 'work in flight', '/playbook/template': 'spec template', '/name': 'project name',
})[change.path] ?? fieldName(change);
const sourceName = (route) => ({ words: 'The team’s own words', preset: 'A preset', history: 'The team’s history' })[route] ?? 'No route recorded';
const who = (event) => {
  if (event.via === 'default') return 'Playout · Default';
  if (event.via === 'external') return 'External edit · Author unknown';
  if (event.via === 'observed') return 'Earlier saves are unknown';
  return [event.by, event.seat && event.seat[0].toUpperCase() + event.seat.slice(1), event.proposedBy && `Proposed by ${event.proposedBy}`].filter(Boolean).join(' · ');
};

function summary(event) {
  if (event.op === 'kit-approve') return `Approved ${event.kit}`;
  if (event.op === 'kit-changes') return `Requested changes to ${event.kit}`;
  const delta = allowance(event);
  if (event.via === 'default') return 'Started with the default allowance';
  if (event.via === 'external') return 'Detected an external edit';
  if (event.via === 'review' && delta?.before?.n === delta?.after?.n) return `Reviewed and kept ${amount(delta.after)}`;
  if (event.changes.length === 1 && delta) {
    if (delta.before?.n === delta.after?.n && delta.before?.unit === delta.after?.unit) return `Updated the basis for ${amount(delta.after)}`;
    if (delta.before?.unit === delta.after?.unit && Number.isFinite(delta.before?.n) && Number.isFinite(delta.after?.n)) {
      return `${delta.before.n < delta.after.n ? 'Raised' : 'Lowered'} the allowance to ${amount(delta.after)}`;
    }
    return `Changed the allowance to ${amount(delta.after)}`;
  }
  const files = [...new Set(event.changes.map((change) => change.file))];
  if (files.length > 1) return `Changed ${files.join(' and ')}`;
  if (event.changes.length === 1) return `Changed ${label(event.changes[0])}`;
  return `Changed ${event.changes.map(label).join(', ')}`;
}

function valueText(value) {
  if (value === undefined) return 'Unset';
  if (Array.isArray(value) && value.every((item) => ['string', 'number'].includes(typeof item))) return value.join(', ') || 'None';
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2);
}

export function evidenceView(evidence, href) {
  if (!evidence || typeof evidence !== 'object') return null;
  if (Array.isArray(evidence.answers)) return h('dl.hs-evidence',
    ['Unit', 'Largest piece', 'Open per engineer'].map((name, i) => [h('dt', name), h('dd', evidence.answers[i] ?? 'Unknown')]));
  if (evidence.preset) return h('p', `${evidence.preset} · Starting value ${evidence.proposed ?? 'unknown'}`);
  if (!Array.isArray(evidence.groups)) return null;
  return h('div.hs-evidence',
    evidence.window?.from ? h('p', `${date(evidence.window.from)} – ${date(evidence.window.to)}`) : null,
    h('p', `Proposed limit ${evidence.proposed ?? 'unknown'}. ${evidence.why ?? ''}`),
    evidence.groups.length ? evidence.groups.map((group) => h('details.hs-group',
      h('summary', `Size ${group.size} · ${group.firstPass}/${group.reviewed} accepted first time`),
      h('p', `Average review wait ${group.waitDays ?? 'unknown'} days · ${group.spill ?? 'Unknown'} deferred · ${group.reworked ?? 'Unknown'} returned`),
      h('ul', (group.refs ?? []).map((ref) => h('li', link(ref.title ?? ref.id, href(ref.id)))))))
      : h('p', 'No completed slices with comparable sizes were found.'));
}

function evidenceDisclosure(change, href) {
  return change.evidence ? h('details.hs-proof', h('summary', 'View saved evidence'), evidenceView(change.evidence, href)) : null;
}

function difference(change, href) {
  const limit = change.path === '/allowance';
  return h('div.hs-delta',
    h('p.hs-cap', change.file, change.path ? ` · ${fieldName(change)}` : null),
    change.private ? h('p', 'Private value changed')
      : change.unavailable ? h('p', 'The earlier lines are unavailable for this external edit.')
        : change.file === 'playout.json'
          ? h('div.hs-values',
            h('div', h('small', 'Before'), h('span', limit ? amount(change.before) : valueText(change.before))),
            h('div', h('small', 'After'), h('strong', limit ? amount(change.after) : valueText(change.after))))
          : diffView(lineDiff(change.before ?? '', change.after ?? ''), `Changes to ${change.file}`),
    limit && change.after?.basis ? h('p', change.after.basis) : null,
    limit && change.after?.route ? h('small', sourceName(change.after.route)) : null,
    change.why || !limit || !change.after?.basis ? h('p.hs-muted', change.why || 'No reason recorded') : null,
    evidenceDisclosure(change, href));
}

function plot(periods, selected, choose, periodDetails) {
  const unit = periods[0].value.unit;
  const width = 1000, height = 108, count = periods.length;
  const highest = Math.max(1, ...periods.map((event) => event.value.n ?? 0));
  const low = Math.min(...periods.map((event) => event.value.n ?? highest));
  const floor = low === highest ? Math.max(0, highest / 2) : low;
  const y = (n) => 74 - (n - floor) * 56 / (highest - floor || 1);
  const x = (i) => (i + 0.17) * width / count;
  const segments = periods.flatMap((period, i) => {
    const n = period.value.n;
    if (!Number.isFinite(n)) return [];
    const connected = i > 0 && Number.isFinite(periods[i - 1].value.n) && period.via !== 'external';
    const end = i === count - 1 ? width : periods[i + 1].via === 'external' || !Number.isFinite(periods[i + 1].value.n) ? x(i) : x(i + 1);
    const line = `${connected ? 'V' + y(n) : 'M' + x(i) + ' ' + y(n)}H${end}`;
    return [{ line, start: x(i), end, y: y(n) }];
  });
  const labelAt = (v) => h('text', { x: 0, y: y(v) - 6 }, String(Number(v.toFixed(1))));
  const ticks = [...new Set([highest, (highest + floor) / 2, floor])];
  return h('div.hs-axis',
    caption(`Saved limits · ${unit}`),
    h('div.hs-scroll', h('div.hs-track', { style: { minWidth: `${count * 82}px`, '--period-count': count } },
      h('div.hs-plot',
        h('svg', { viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'none', attrs: { 'aria-hidden': 'true' } },
          count > 1 ? segments.map((item) => h('rect', { x: item.start, y: item.y, width: item.end - item.start, height: 98 - item.y })) : null,
          ticks.map((v) => h('line', { x1: 0, x2: width, y1: y(v), y2: y(v) })),
          count > 1 ? h('path', { d: segments.map((item) => item.line).join(''), fill: 'none', 'vector-effect': 'non-scaling-stroke' }) : null),
        h('svg.hs-ticks', { viewBox: `0 0 38 ${height}`, attrs: { 'aria-hidden': 'true' } }, ticks.map(labelAt)),
        periods.map((period, i) => period.value.n == null ? null : h('button.hs-mark', {
          type: 'button', data: { marker: period.id }, style: { left: `${x(i) / 10}%`, top: `${y(period.value.n)}px` },
          attrs: { 'aria-pressed': String(selected === period.id), 'aria-label': `${date(period.at)} · ${amount(period.value)}` },
          onclick: () => choose(period.id, 'marker'),
        }, h('i')))),
      h('div.hs-periods', periods.map((period) => h('button.hs-period', {
        type: 'button', data: { date: period.id }, attrs: { 'aria-pressed': String(selected === period.id) },
        onclick: () => choose(period.id, 'date'),
      }, h('small', date(period.at, { month: 'short', day: 'numeric' })), h('strong', amount(period.value))))),
      h('div.hs-outcomes', periods.map((period) => h('button.hs-period', {
        type: 'button', onclick: () => periodDetails(period.id),
        attrs: { 'aria-label': `Outcomes from ${date(period.at)}` },
      }, period.reviews.length ? [
        h('strong', `${period.reviews.filter((item) => item.accepted).length}/${period.reviews.length}`), h('small', 'accepted first time'),
      ] : h('small', 'No first reviews recorded'), h('small', `${period.grants.length} exception ${period.grants.length === 1 ? 'grant' : 'grants'}`)))))));
}

export function historyViews(ctx) {
  const project = ctx.project().id;
  const featureHref = (id) => `/p/${encodeURIComponent(project)}/f/${encodeURIComponent(id)}/spec`;
  const journal = h('section.hs', { id: 'st-history', hidden: true });
  const chart = h('section.hs', { id: 'st-allowance-history', hidden: true });
  let active, data, revision, failure, busy = false, earlier = false, filter = 'all', dead = false;
  let selected, showOutcomes, restore, proposal, run, reviewError, restoreRequest;
  let opened = new Set();

  function paint() {
    if (dead || !active) return;
    const reading = active === 'allowance-history';
    const root = reading ? chart : journal;
    const head = reading ? title('Allowance history', 'Follow the limit for one slice and the evidence behind each change.')
      : title('Settings history', 'Read the changes people saved to this project.');
    const current = ctx.project().settings;
    if (failure) {
      return clear(root, head, card(h('div.hs-pad', h('h2', reading ? `The current limit is ${amount({ ...current.allowance, unit: current.unit ?? 'days' })}` : 'History could not be opened'),
        h('p', { role: 'alert' }, 'The project journal is unavailable.'), button('Retry history', () => load()))));
    }
    if (!data) return clear(root, head, card(h('div.hs-loading', { role: 'status' }, 'Loading history…')));
    clear(root, head, reading ? paintAllowance() : paintJournal());
  }

  async function load({ append = false } = {}) {
    if (append && (earlier || !data?.next)) return;
    if (append) earlier = true;
    else {
      busy = true;
      failure = null;
      data = null;
      revision = ctx.project().revision;
    }
    const readingFilter = filter;
    paint();
    try {
      const next = await api.history(project, { filter: readingFilter, before: append ? data.next : undefined, entry: ctx.receipt() });
      if (readingFilter !== filter || dead) return;
      data = append ? { ...next, events: [...data.events, ...next.events] } : next;
      const receipt = ctx.receipt();
      if (!append && next.events.length) {
        opened = new Set([receipt || next.events[0].id]);
      }
      if (!data.periods.some((event) => event.id === selected)) selected = data.periods.at(-1)?.id;
    } catch (error) {
      if (readingFilter === filter) failure = error.message;
    } finally {
      if (readingFilter === filter) {
        busy = earlier = false;
        paint();
      }
    }
  }

  function paintJournal() {
    if (restore) return restoreDraft();
    const list = data.receipt && !data.events.some((event) => event.id === data.receipt.id) ? [...data.events, data.receipt] : data.events;
    const groups = Map.groupBy(list, (event) => date(event.at, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }));
    return card(
      h('div.hs-bar', h('h2', 'Saved changes'), h('div.seg', { role: 'group', attrs: { 'aria-label': 'Filter settings history' } },
        [['all', 'All'], ['allowance', 'Allowance']].map(([id, name]) => h(`button${id === filter ? '.on' : ''}`, {
          type: 'button', attrs: { 'aria-pressed': String(id === filter) }, onclick: async () => {
            if (filter === id) return;
            filter = id;
            await load();
            journal.querySelector('[aria-pressed="true"]')?.focus();
          },
        }, name)))),
      groups.size ? [...groups].map(([day, events]) => h('div.hs-day', h('h3', day), events.map((event) => {
        const details = h('details.hs-entry', { open: opened.has(event.id) },
          h('summary', h('time', { dateTime: event.at }, time(event.at)), h('span', h('strong', summary(event)), h('small', who(event))), h('i', { attrs: { 'aria-hidden': 'true' } }, '›')),
          h('div.hs-detail',
            event.changes.map((change) => difference(change, featureHref)),
            event.kit ? h('p.hs-muted', 'Revision digest ', h('code', event.digest)) : null,
            event.note ? h('p', event.note) : null,
            event.via === 'external' ? h('p.hs-muted', 'Detected at this time. Earlier changes between observations are unknown.') : null,
            h('div.hs-actions',
              allowance(event) ? link('See allowance history', ctx.href('allowance-history', event.id)) : null,
              canRestore(event) ? button('Use previous value', () => preview(event)) : null)));
        details.addEventListener('toggle', () => details.open ? opened.add(event.id) : opened.delete(event.id));
        return details;
      }))) : h('div.hs-pad', h('h3', 'No saved changes yet'), h('p', 'The first settings save will appear here with its author and difference.'), h('small', `Tracking began ${date(data.coverage)}.`)),
      h('footer.hs-foot', h('small', `Times shown in ${zone()}`),
        data.next ? button(earlier ? 'Loading earlier saves…' : 'Earlier saves', () => load({ append: true })) : h('small', 'Beginning of history')));
  }

  function canRestore(event) {
    return !ctx.readOnly() && !['observed', 'external', 'default', 'kit'].includes(event.via)
      && event.changes.every((change) => !change.private && !change.unavailable)
      && (!allowance(event) || canChangeAllowance(ctx.me()) && allowance(event).before?.n != null);
  }

  async function preview(event) {
    restore = { event, working: true, basis: '' };
    restoreRequest = crypto.randomUUID();
    paint();
    try {
      if (isDirty(ctx.drafts())) throw new Error('Save or discard your open settings drafts first.');
      const next = await api.applySetup(project, undefined, { restore: event.id, preview: true });
      Object.assign(restore, next);
    } catch (error) {
      restore.error = error.message;
    } finally {
      restore.working = false;
      paint();
      journal.querySelector('textarea, .hs-actions button')?.focus();
    }
  }

  function restoreDraft() {
    const { event, changes, working, error } = restore;
    const limit = allowance(event);
    const singleAllowance = event.changes.length === 1 && limit;
    const basis = limit && h('textarea.ta', { rows: 3, value: restore.basis, oninput: (e) => { restore.basis = e.target.value; } });
    async function save() {
      if (limit && !restore.basis.trim()) {
        restore.error = 'Say what the new limit rests on.';
        paint();
        journal.querySelector('textarea')?.focus();
        return;
      }
      restore.working = true;
      restore.error = null;
      paint();
      try {
        let id;
        if (singleAllowance) {
          const draft = ctx.drafts().settings;
          draft.restore = { id: event.id, base: restore.revision };
          draft.edit((write) => {
            write(['unit'], limit.before.unit);
            write(['allowance', 'n'], limit.before.n);
            write(['allowance', 'route'], limit.before.route);
            write(['allowance', 'basis'], restore.basis.trim());
            write(['allowance', 'default'], undefined);
          });
          if (!(await draft.save())) {
            const error = draft.error;
            draft.discard();
            throw new Error(error || 'The earlier value could not be saved.');
          }
          id = draft.saved?.receipt;
          draft.dismiss();
        } else {
          const options = { restore: event.id, basis: restore.basis.trim(), base: restore.revision, requestId: restoreRequest };
          id = (await api.applySetup(project, undefined, options)).receipt?.id;
        }
        restore = null;
        await actions.openProject(project, { quiet: true });
        ctx.go('history', id);
      } catch (error) {
        restore.error = error.message;
      } finally {
        if (restore) restore.working = false;
        paint();
      }
    }
    return card(h('div.hs-pad', caption(`${singleAllowance ? 'Allowance' : 'Settings'} · Unsaved draft`),
      h('h2', singleAllowance ? 'Use the earlier allowance' : 'Review previous values'),
      changes?.map((change) => difference(change.path === '/allowance' ? { ...change, after: { ...change.after, basis: undefined } } : change, featureHref)),
      basis && h('label.hs-basis', `Basis for returning to ${amount(limit.before)}`, basis),
      error ? h('p.hs-error', { role: 'alert' }, error) : null,
      h('div.hs-actions', changes && !working ? button('Save change', save, true) : null, working ? h('small', 'Working…') : button('Discard', () => { restore = null; paint(); }))));
  }

  function choose(id, focus) {
    selected = id;
    paint();
    chart.querySelector(`[data-${focus}="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  }

  function outcomeDetails(period) {
    const accepted = period.reviews.filter((item) => item.accepted).length;
    const list = (items, description) => h('ul', items.map((item) => h('li', link(item.title, featureHref(item.id)), ` · ${description(item)}`, item.why ? h('small', item.why) : null)));
    return card(h('div.hs-pad', caption(`Outcomes · Since ${date(period.at)}`),
      h('h2', period.reviews.length ? `${accepted}/${period.reviews.length} accepted first time` : 'No first reviews recorded'),
      h('p', 'First decision on each slice handed off in this period.'),
      list(period.reviews, (item) => item.accepted ? 'accepted' : 'returned'),
      h('h3', `${period.grants.length} exception ${period.grants.length === 1 ? 'grant' : 'grants'}`), list(period.grants, (item) => `granted by ${item.by}`),
      data.incomplete ? h('p.hs-muted', 'Some feature logs are missing or incomplete.') : null,
      button('Back to the chart', () => { showOutcomes = null; paint(); chart.querySelector('[aria-pressed="true"]')?.focus(); })));
  }

  function paintAllowance() {
    const periods = data.periods;
    const current = periods.at(-1);
    const event = periods.find((entry) => entry.id === selected) ?? current;
    const single = periods.length === 1;
    if (showOutcomes) return outcomeDetails(periods.find((entry) => entry.id === showOutcomes) ?? current);
    if (proposal) return reviewDraft();
    const axes = [];
    for (const period of periods) {
      if (axes.at(-1)?.[0].value.unit === period.value.unit) axes.at(-1).push(period);
      else axes.push([period]);
    }
    const incomplete = data.incomplete ? h('small', 'Some feature logs are missing or incomplete.') : null;
    return [
      card(h('div.hs-pad',
        h('div.hs-current', h('div', caption(single && current.via === 'observed' ? `First observed · ${date(current.at)}` : 'Current limit'),
          h('p.hs-number', h('strong', String(current.value.n ?? 'Unset')), current.value.n == null ? null : h('span', `${current.value.unit} / slice`))),
        h('small', current.via === 'external' ? `Detected ${date(current.at)}${current.value.by ? ` · attributed to ${current.value.by}` : ''}`
          : current.value.default ? 'Starting default' : current.value.by
          ? `Set by ${current.value.by}${current.value.on ? ` · ${current.value.on}` : ''}${current.value.route === 'preset' ? ' · Unconfirmed preset' : ''}`
          : 'Set by an unknown author')),
        single ? h('p.hs-muted', current.via === 'observed' ? 'Earlier saves are unknown. Your next allowance save will add a point here.' : 'Your next allowance save will add a point here.') : null,
        ...axes.map((axis) => single && !current.reviews.length && !current.grants.length ? null
          : plot(axis, event.id, choose, (id) => { selected = showOutcomes = id; paint(); chart.querySelector('.hs-pad button')?.focus(); }))),
      h('footer.hs-foot', h('small', `Tracking began ${date(data.coverage)}.`, incomplete ? [' ', incomplete] : null),
        data.review && canChangeAllowance(ctx.me()) ? button(run ? 'Reviewing…' : 'Review with agent', beginReview) : null)),
      reviewError ? card(h('div.hs-pad.hs-error', { role: 'alert' }, reviewError)) : null,
      single && event.via === 'observed' ? null : card(h('div.hs-receipt',
        h('div', caption(`${event.via === 'observed' ? 'First observed' : 'Selected save'} · ${date(event.at)}`), h('h2', allowance(event).before?.n == null ? amount(event.value) : `${amount(allowance(event).before)} → ${amount(event.value)}`), h('small', who(event))),
        h('div', h('h3', sourceName(event.value.route)), h('p', event.value.basis ?? 'No reason recorded'),
          evidenceDisclosure(allowance(event), featureHref), event.via === 'observed' ? null : link('See this save in history', ctx.href('history', event.id))))),
    ];
  }

  async function beginReview() {
    if (run) return;
    run = true;
    reviewError = null;
    paint();
    try {
      const id = jobId(await api.setup(project, { review: true }));
      while (!dead) {
        const result = await api.job(id);
        if (result.state === 'done') {
          proposal = { id, ...result.result };
          break;
        }
        if (result.state !== 'running') throw new Error(result.error || 'The review did not finish.');
        await new Promise((done) => setTimeout(done, 1200));
      }
    } catch (error) { reviewError = error.message; }
    finally { run = false; paint(); }
  }

  function reviewDraft() {
    const { id, reply, proposedBy, review } = proposal;
    const { evidence } = review;
    const current = data.periods.at(-1).value;
    function useReview(n) {
      const draft = ctx.drafts().settings;
      draft.review = id;
      draft.evidence = evidence;
      draft.edit((write) => {
        write(['allowance', 'n'], n);
        write(['allowance', 'basis'], '');
        write(['allowance', 'default'], undefined);
        write(['allowance', 'route'], 'history');
      });
      proposal = null;
      ctx.go('allowance');
      document.querySelector('.al-basis')?.focus();
    }
    return card(h('div.hs-pad', caption('Allowance review · Agent proposal'),
      h('h2', evidence.proposed === current.n ? `Keep the limit at ${amount(current)}` : `Review a limit of ${evidence.proposed} ${current.unit}`),
      h('p', reply), h('small', `Prepared by ${proposedBy}.`),
      h('details.hs-proof', h('summary', 'Inspect size groups'), evidenceView(evidence, featureHref)),
      h('div.hs-actions', button(evidence.proposed === current.n ? 'Record review' : 'Use proposed limit', () => useReview(evidence.proposed), true),
        evidence.proposed !== current.n ? button('Keep current limit', () => useReview(current.n)) : null,
        button('Leave for later', () => { proposal = null; paint(); }))));
  }

  return {
    journal, chart,
    show(id, receipt) {
      active = ['history', 'allowance-history'].includes(id) ? id : null;
      journal.hidden = active !== 'history';
      chart.hidden = active !== 'allowance-history';
      if (!active) return;
      restore = showOutcomes = proposal = null;
      if (receipt) { selected = receipt; opened.add(receipt); }
      if (!busy && (!data || revision !== ctx.project().revision || (id === 'history' && receipt && data.receipt?.id !== receipt && !data.events.some((event) => event.id === receipt)))) load();
      else paint();
    },
    sync() {
      if (active && !busy && !restore && revision !== ctx.project().revision) load();
    },
    destroy() { dead = true; },
  };
}
