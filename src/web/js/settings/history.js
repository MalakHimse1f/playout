import { formatSize } from '/core/record.js';
import { formatScaleMapping } from '/core/pricing.js';
import { api, jobId } from '../api.js';
import { actions } from '../state.js';
import { clear, h } from '../ui.js';
import { disclosure } from '../controls.js';
import { isDirty, lineDiff } from './draft.js';
import { diffView } from './files.js';
import { changeLabel, eventSummary } from './history-words.js';
import { canChangeAllowance } from './rules.js';

export function ensurePricingCss() {
  if (typeof document === 'undefined') return;
  if (document.querySelector('link[href="/web/css/pricing.css"]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/web/css/pricing.css';
  document.head.append(link);
}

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
const sourceName = (route) => ({ words: 'The team’s own words', preset: 'A preset', history: 'The team’s history' })[route] ?? 'No route recorded';
const who = (event) => {
  if (event.via === 'default') return 'Playout · Default';
  if (event.via === 'external') return 'External edit · Author unknown';
  if (event.via === 'observed') return 'Earlier saves are unknown';
  return [event.by, event.seat && event.seat[0].toUpperCase() + event.seat.slice(1), event.proposedBy && `Proposed by ${event.proposedBy}`].filter(Boolean).join(' · ');
};

function valueText(value) {
  if (value === undefined) return 'Unset';
  if (Array.isArray(value) && value.every((item) => ['string', 'number'].includes(typeof item))) return value.join(', ') || 'None';
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2);
}

function alignedBarChart({ title: heading, subtitle, groups, proposed, valueOf, formatValue, maxValue, unitLabel, ariaSummary }) {
  const max = Math.max(1, maxValue);
  return h('div.pr-chart',
    h('div.pr-chart-h', h('h3', heading), subtitle ? h('small', subtitle) : null),
    h('div.pr-bars', { attrs: { role: 'img', 'aria-label': ariaSummary } },
      groups.map((group) => {
        const val = valueOf(group);
        const isProposed = group.size === proposed;
        const pct = val === null ? 0 : Math.max(6, Math.round((val / max) * 100));
        return h(`div.pr-col${isProposed ? '.is-proposed' : ''}`,
          h('span.pr-val', val === null ? 'Unknown' : formatValue(val)),
          h(`span.pr-bar${val === null ? '.unk' : ''}`, { style: { height: val === null ? '8px' : `${Math.min(100, pct)}%` } }));
      })),
    h('div.pr-labels', groups.map((group) => h('div.pr-lab',
      h('b', group.sizeLabel ? `${group.sizeLabel}` : `${group.size}`),
      h('small', group.sizeLabel ? `${group.size} ${unitLabel} · n=${group.total ?? group.reviewed}` : `n=${group.total ?? group.reviewed}`)))));
}

export function evidenceView(evidence, href) {
  ensurePricingCss();
  if (!evidence || typeof evidence !== 'object') return null;
  if (Array.isArray(evidence.answers)) return h('dl.hs-evidence',
    ['Unit', 'Largest piece', 'Open per engineer'].map((name, i) => [h('dt', name), h('dd', evidence.answers[i] ?? 'Unknown')]));
  if (evidence.preset) return h('p', `${evidence.preset} · Starting value ${evidence.proposed ?? 'unknown'}`);
  if (!Array.isArray(evidence.groups)) return null;
  const groups = evidence.groups;
  const unit = evidence.unit ?? 'days';
  const proposedText = evidence.proposedLabel
    ? `${evidence.proposedLabel} (${evidence.proposed} ${unit})`
    : evidence.proposed != null ? `${evidence.proposed} ${unit}` : 'unknown';
  const maxWait = Math.max(1, ...groups.map((g) => (Number.isFinite(g.waitDays) ? g.waitDays : 0)));
  const passSummary = groups.map((g) => `${g.sizeLabel ?? g.size}: ${g.firstPassRate ?? 'unknown'}%`).join(', ');
  const waitSummary = groups.map((g) => `${g.sizeLabel ?? g.size}: ${Number.isFinite(g.waitDays) ? `${g.waitDays} days` : 'unknown'}`).join(', ');
  const metaParts = [
    evidence.window?.from ? `${date(evidence.window.from)} to ${date(evidence.window.to)}` : null,
    Number.isFinite(evidence.sampleCount) ? `${evidence.sampleCount} comparable ${evidence.sampleCount === 1 ? 'slice' : 'slices'}` : null,
    evidence.importedCount ? `${evidence.importedCount} imported` : null,
    evidence.excludedIncompatible ? `${evidence.excludedIncompatible} excluded on another scale or unit` : null,
  ].filter(Boolean);

  return h('div.hs-evidence',
    h('div.pr-summary',
      metaParts.length ? h('div.pr-meta-row', metaParts.map((part) => h('span', part))) : null,
      h('p', h('strong', `Proposed line: ${proposedText}. `), evidence.why ?? '')),
    groups.length ? h('div.pr-charts',
      alignedBarChart({
        title: 'First-pass acceptance',
        subtitle: evidence.usualRate != null ? `Usual ${evidence.usualRate}%` : 'By size',
        groups,
        proposed: evidence.proposed,
        valueOf: (g) => (g.reviewed ? Math.round((g.firstPass / g.reviewed) * 100) : null),
        formatValue: (v) => `${v}%`,
        maxValue: 100,
        unitLabel: unit,
        ariaSummary: `First-pass acceptance by size: ${passSummary}`,
      }),
      alignedBarChart({
        title: 'Mean review wait',
        subtitle: 'Days to first review',
        groups,
        proposed: evidence.proposed,
        valueOf: (g) => (Number.isFinite(g.waitDays) ? g.waitDays : null),
        formatValue: (v) => `${v}d`,
        maxValue: maxWait,
        unitLabel: unit,
        ariaSummary: `Mean review wait by size: ${waitSummary}`,
      })) : null,
    groups.length ? groups.map((group) => {
      const sizeText = group.sizeLabel ? `${group.sizeLabel} (${group.size} ${unit})` : `Size ${group.size} ${unit}`;
      const waitText = Number.isFinite(group.waitDays) ? `${group.waitDays}d wait` : 'Wait unknown';
      const passText = group.reviewed ? `${group.firstPass}/${group.reviewed} accepted first time` : 'First-pass rate unknown';
      const isProposed = group.size === evidence.proposed;
      return disclosure({
        cls: 'hs-group pr-group',
        summary: [
          h('strong', sizeText),
          h('small', `${passText} · ${waitText}`),
          isProposed ? h('span.pr-tag.on', 'Proposed line') : null,
        ],
        body: () => h('div.pr-group-body',
          h('p', `Average review wait: ${Number.isFinite(group.waitDays) ? `${group.waitDays} days` : 'Unknown'} · Deferred: ${group.spill ?? 'Unknown'} · Returned: ${group.reworked ?? 'Unknown'}`),
          h('ul', (group.refs ?? []).map((ref) => h('li',
            ref.imported
              ? (ref.link ? h('a.lk', { href: ref.link, target: '_blank', rel: 'noopener noreferrer' }, ref.title ?? ref.id) : h('span', ref.title ?? ref.id))
              : link(ref.title ?? ref.id, href(ref.id)),
            ref.imported ? h('span.pr-tag', ref.source || 'Imported') : null)))),
      });
    }) : h('p.hs-muted', 'No completed slices with comparable sizes on the current unit and scale were found in the last 90 days.'));
}

function evidenceDisclosure(change, href) {
  return change.evidence ? disclosure({ cls: 'hs-proof', summary: 'View saved evidence', body: () => evidenceView(change.evidence, href) }) : null;
}

function difference(change, href) {
  const limit = change.path === '/allowance';
  return h('div.hs-delta',
    h('p.hs-cap', change.file, change.path ? ` · ${changeLabel(change)}` : null),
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
  ensurePricingCss();
  const project = ctx.project().id;
  const featureHref = (id) => `/p/${encodeURIComponent(project)}/f/${encodeURIComponent(id)}/spec`;
  const journal = h('section.hs', { id: 'st-history', hidden: true });
  const chart = h('section.hs', { id: 'st-allowance-history', hidden: true });
  let active, data, revision, failure, busy = false, earlier = false, filter = 'all', dead = false;
  let selected, showOutcomes, restore, proposal, inspectReview = false, run, reviewError, restoreRequest;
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
        return disclosure({ cls: 'hs-entry', open: opened.has(event.id), onToggle: (open) => (open ? opened.add(event.id) : opened.delete(event.id)),
          summary: [h('time', { dateTime: event.at }, time(event.at)), h('span', h('strong', eventSummary(event)), h('small', who(event)))],
          body: () => h('div.hs-detail',
            event.changes.map((change) => difference(change, featureHref)),
            event.kit ? h('p.hs-muted', 'Revision digest ', h('code', event.digest)) : null,
            event.note ? h('p', event.note) : null,
            event.via === 'external' ? h('p.hs-muted', 'Detected at this time. Earlier changes between observations are unknown.') : null,
            h('div.hs-actions',
              allowance(event) ? link('See allowance history', ctx.href('allowance-history', event.id)) : null,
              canRestore(event) ? button('Use previous value', () => preview(event)) : null)) });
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
    const scale = ctx.project().settings.playbook?.scale ?? null;
    if (showOutcomes) return outcomeDetails(periods.find((entry) => entry.id === showOutcomes) ?? current);
    if (proposal) return reviewDraft();
    const axes = [];
    for (const period of periods) {
      if (axes.at(-1)?.[0].value.unit === period.value.unit) axes.at(-1).push(period);
      else axes.push([period]);
    }
    const incomplete = data.incomplete ? h('small', 'Some feature logs are missing or incomplete.') : null;
    const scaleLabel = scale && current.value.n != null ? formatSize(current.value.n, { unit: current.value.unit, scale }) : null;
    const scaleLegend = scale ? formatScaleMapping(scale, current.value.unit) : null;
    const rs = data.reviewStatus;
    const statusLine = rs
      ? rs.due
        ? `Allowance review due: ${rs.completionsSince} ${rs.completionsSince === 1 ? 'slice' : 'slices'} and ${rs.daysSince} ${rs.daysSince === 1 ? 'day' : 'days'} since the last review.`
        : `${rs.completionsSince} of ${rs.thresholdCompletions} slices · ${rs.daysSince} of ${rs.thresholdDays} days since the last review.`
      : null;

    function openManualReview(n) {
      const draft = ctx.drafts().settings;
      draft.review = null;
      draft.evidence = data.review?.evidence ?? data.evidence;
      draft.edit((write) => {
        write(['allowance', 'n'], n);
        write(['allowance', 'basis'], '');
        write(['allowance', 'default'], undefined);
        write(['allowance', 'route'], 'history');
      });
      inspectReview = false;
      ctx.go('allowance');
      document.querySelector('.al-basis')?.focus();
    }

    return [
      card(h('div.hs-pad',
        h('div.hs-current', h('div', caption(single && current.via === 'observed' ? `First observed · ${date(current.at)}` : 'Current limit'),
          h('p.hs-number',
            h('strong', scaleLabel ?? String(current.value.n ?? 'Unset')),
            current.value.n == null ? null : h('span', scaleLabel ? `${current.value.n} ${current.value.unit} / slice` : `${current.value.unit} / slice`)),
          scaleLegend ? h('small.pr-scale-legend', scaleLegend) : null),
        h('small', current.via === 'external' ? `Detected ${date(current.at)}${current.value.by ? ` · attributed to ${current.value.by}` : ''}`
          : current.value.default ? 'Starting default' : current.value.by
          ? `Set by ${current.value.by}${current.value.on ? ` · ${current.value.on}` : ''}${current.value.route === 'preset' ? ' · Unconfirmed preset' : ''}`
          : 'Set by an unknown author')),
        single ? h('p.hs-muted', current.via === 'observed' ? 'Earlier saves are unknown. Your next allowance save will add a point here.' : 'Your next allowance save will add a point here.') : null,
        ...axes.map((axis) => single && !current.reviews.length && !current.grants.length ? null
          : plot(axis, event.id, choose, (id) => { selected = showOutcomes = id; paint(); chart.querySelector('.hs-pad button')?.focus(); }))),
      h('footer.hs-foot', h('small', `Tracking began ${date(data.coverage)}.`, incomplete ? [' ', incomplete] : null),
        h('div.hs-actions',
          data.review ? button(inspectReview ? 'Hide review evidence' : 'Review evidence', () => { inspectReview = !inspectReview; paint(); }) : null,
          data.review && canChangeAllowance(ctx.me()) ? button(run ? 'Reviewing…' : 'Review with agent', beginReview) : null))),
      reviewError ? card(h('div.hs-pad.hs-error', { role: 'alert' }, reviewError)) : null,
      inspectReview && data.review ? card(h('div.hs-pad',
        caption('Allowance review · Unsaved'),
        h('h2', data.review.evidence.proposed === current.value.n
          ? `Keep the limit at ${scaleLabel ? `${scaleLabel} (${amount(current.value)})` : amount(current.value)}`
          : `Proposed limit: ${data.review.evidence.proposedLabel ? `${data.review.evidence.proposedLabel} (${data.review.evidence.proposed} ${current.value.unit})` : `${data.review.evidence.proposed} ${current.value.unit}`}`),
        h('p.hs-muted', 'Opening a review never changes the saved limit. Engineering keeps or changes it with a named reason.'),
        evidenceView(data.review.evidence, featureHref),
        h('div.hs-actions',
          canChangeAllowance(ctx.me()) ? button(data.review.evidence.proposed === current.value.n ? 'Record review' : 'Use proposed limit', () => openManualReview(data.review.evidence.proposed), true) : null,
          canChangeAllowance(ctx.me()) && data.review.evidence.proposed !== current.value.n ? button('Keep current limit', () => openManualReview(current.value.n)) : null,
          button('Close review', () => { inspectReview = false; paint(); })))) : null,
      data.evidence ? card(h('div.hs-pad',
        caption('Team history · 90-day outcomes'),
        h('h2', 'Size against first-pass acceptance and review wait'),
        statusLine ? h('p.hs-muted', statusLine) : null,
        evidenceView(data.evidence, featureHref))) : null,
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
      disclosure({ cls: 'hs-proof', summary: 'Inspect size groups', body: () => evidenceView(evidence, featureHref) }),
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
      inspectReview = false;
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
