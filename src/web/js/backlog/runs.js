// What it cost: every run in the record, totals per stage and for the feature, build and review time.
// Plain tables, numbers on the right in tabular figures, nothing rounded away.

import { measuredTokens, sliceRuns } from '/core/sizing.js';
import { STAGE_NAMES, STAGES } from '../state.js';
import { disclosureMark } from '../controls.js';
import { clear, clock, compact, h, plural } from '../ui.js';
import { copyText, kbd } from './commands.js';
import { viewButton } from './list.js';

const ORDER = [...STAGES, 'ask', 'draft', 'setup', 'lead', 'build', 'fix', 'review'];
const stageName = (s) => STAGE_NAMES[s] ?? ({ fix: 'Fix', lead: 'Lead' }[s] ?? s);

/** 12806 → "12,806". */
export const exact = (n) => Math.round(n || 0).toLocaleString('en-US');
export const money = (n) => (n == null ? '' : `$${n.toFixed(n < 100 ? 4 : 2)}`);

/** Elapsed time to a tenth of a second: "0:31.6", "2:33.1", "1:02:05.0". */
export function took(ms) {
  const tenths = Math.round((ms || 0) / 100);
  const s = Math.floor(tenths / 10);
  return `${clock(s * 1000)}.${tenths % 10}`;
}

/** Errors in the first reply of a call: what repairs and later steps added is left out. */
export const firstTryErrors = (run) => (run.errors ?? []).filter((e) => !/^(after |not done:|could not apply)/.test(e));

const tokensIn = (u) => (u?.input ?? 0) + (u?.cache_read ?? 0) + (u?.cache_write ?? 0);

export function runTotals(runs) {
  const t = { runs: 0, failed: 0, calls: 0, ms: 0, in: 0, cached: 0, out: 0, total: 0, knownTokens: 0, cost: 0, priced: 0, errors: 0 };
  for (const r of runs) {
    t.runs += 1;
    t.failed += r.ok ? 0 : 1;
    t.calls += r.tries ?? 0;
    t.ms += r.ms ?? 0;
    const tok = measuredTokens(r.usage);
    if (tok !== null) {
      t.in += tokensIn(r.usage);
      t.cached += r.usage?.cache_read ?? 0;
      t.out += r.usage?.output ?? 0;
      t.total += tok;
      t.knownTokens += 1;
    }
    if (typeof r.cost_usd === 'number') { t.cost += r.cost_usd; t.priced += 1; }
    t.errors += firstTryErrors(r).length;
  }
  return t;
}

/**
 * Measured so far, for the current slice only (core/sizing.js, sliceRuns): its tokens, agent time, runs and cost, with
 * the way to Runs and cost, which keeps every run of the feature. Slice 2 starts at zero.
 */
export function sliceMeasured(record, openRuns) {
  const t = runTotals(sliceRuns(record));
  return h('li', { data: { k: 'measured' } }, h('b', `${compact(t.total)} tokens`), `, ${clock(t.ms)} of agent time over ${plural(t.runs, 'run')}${t.priced ? `, ${money(t.cost)}` : ''}. `,
    h('button.lk', { type: 'button', onclick: openRuns }, 'Runs and cost'));
}

/** The time at least one of these was working: calls made side by side count once. */
export function wallClock(spans) {
  const sorted = spans.map(([from, ms]) => [Date.parse(from), Date.parse(from) + (ms ?? 0)]).filter(([a]) => !Number.isNaN(a)).sort((a, b) => a[0] - b[0]);
  let total = 0, end = -Infinity;
  for (const [a, b] of sorted) {
    if (b <= end) continue;
    total += b - Math.max(a, end);
    end = b;
  }
  return total;
}

const costCell = (t) => (t.priced ? [money(t.cost), t.priced < t.runs ? h('sup', { title: `${t.runs - t.priced} of ${t.runs} runs reported no cost` }, '+') : null] : h('span.dimmer', 'none'));

const when = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString('en-GB')}`;
};

const orderIds = (run) => (/^orders: /.test(run.note ?? '') ? run.note.slice(8) : null);

export function csvOf(runs, checks) {
  const cell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : String(v));
  const head = ['started', 'stage', 'ok', 'provider', 'model', 'effort', 'ms', 'tokens_input', 'tokens_cache_write', 'tokens_cache_read', 'tokens_output', 'tokens_reasoning', 'tokens_total', 'cost_usd', 'calls', 'first_try_errors', 'note'];
  const rows = runs.map((r) => [r.at, r.stage, r.ok, r.provider ?? '', r.model ?? '', r.effort ?? '', r.ms, r.usage?.input ?? 0, r.usage?.cache_write ?? 0, r.usage?.cache_read ?? 0, r.usage?.output ?? 0, r.usage?.reasoning ?? 0, r.usage?.total ?? 0, r.cost_usd ?? '', r.tries ?? '', firstTryErrors(r).length, r.note ?? '']);
  const extra = checks.map((c) => [c.at, c.stage, c.ok, '', '', '', c.ms, '', '', '', '', '', '', '', '', '', '']);
  return [head, ...rows, ...extra].map((row) => row.map(cell).join(',')).join('\n');
}

// A run is stamped when it starts, a check when it ends: checks are turned to start times so the two compare.
const startOf = (m) => {
  const end = Date.parse(m.at);
  return Number.isNaN(end) ? m.at : new Date(end - (m.ms ?? 0)).toISOString();
};
const checkRuns = (metrics) => (Array.isArray(metrics) ? metrics.filter((m) => /^check:/.test(m.stage ?? '')).map((m) => ({ ...m, at: startOf(m) })) : []);

function measures(ctx) {
  const runs = ctx.s.view.record.runs ?? [];
  const checks = checkRuns(ctx.files.metrics);
  // The lead's call that says who builds what is part of the build.
  const build = runs.filter((r) => ['build', 'fix', 'lead'].includes(r.stage));
  const review = runs.filter((r) => r.stage === 'review');
  return {
    runs, checks, all: runTotals(runs), build: runTotals(build), review: runTotals(review),
    buildWall: wallClock(build.map((r) => [r.at, r.ms])),
    reviewMs: review.reduce((n, r) => n + r.ms, 0) + checks.reduce((n, c) => n + (c.ms ?? 0), 0),
    checkMs: checks.reduce((n, c) => n + (c.ms ?? 0), 0),
    runWall: wallClock(runs.map((r) => [r.at, r.ms])),
  };
}

const th = (label, num, title) => h(`th${num ? '.n' : ''}`, title ? { title, attrs: { scope: 'col' } } : { attrs: { scope: 'col' } }, label);
const td = (value, cls = '') => h(`td${cls}`, value);
const n = (value) => td(value, '.n');

function table(label, head, body, foot) {
  return h('div.bl-tbl-w', { tabIndex: 0, attrs: { role: 'region', 'aria-label': label } },
    h('table.bl-tbl', h('thead', h('tr', head)), h('tbody', body), foot ? h('tfoot', foot) : null));
}

export function runsPage(model, ctx, open) {
  const m = measures(ctx);
  const top = h('header.bl-page-h',
    h('div.bl-page-t', viewButton(model, 'runs', ctx.view), h('h1', 'Runs and cost')),
    h('p', 'Every agent run on this feature as the record keeps it, and every run of the project’s checks.'));
  if (!m.runs.length && !m.checks.length) {
    return [top, h('div.bl-empty', h('h3', 'No runs yet'), h('p', 'Each stage, build and review adds a line here with its time and tokens.'), h('button.btn.sm', { type: 'button', onclick: () => ctx.view('all') }, 'Back to the work orders'))];
  }
  const tile = (label, value, sub) => h('div.bl-tile', h('span', label), h('b', value), h('small', sub));
  const tiles = h('div.bl-tiles',
    tile('Tokens, whole feature', m.all.knownTokens ? exact(m.all.total) : 'Unknown', m.all.knownTokens ? `${exact(m.all.in)} in, ${exact(m.all.out)} out${m.all.knownTokens < m.all.runs ? ` (${m.all.runs - m.all.knownTokens} unknown)` : ''}` : 'No run reported tokens'),
    tile('Cost reported', m.all.priced ? money(m.all.cost) : 'None', m.all.priced === m.all.runs ? (m.all.runs === 1 ? 'For the one run' : `All ${plural(m.all.runs, 'run')}`) : `${m.all.priced} of ${plural(m.all.runs, 'run')} report one`),
    tile('Agent time', took(m.all.ms), m.runWall < m.all.ms - 500 ? `${took(m.runWall)} elapsed, side by side counted once` : 'No two runs were side by side'),
    tile('Build', m.build.runs ? took(m.buildWall) : 'Not built', m.build.runs ? `${exact(m.build.total)} tokens${m.buildWall < m.build.ms - 500 ? `, ${took(m.build.ms)} of agent time` : ''}` : 'No build run yet'),
    tile('Review', m.review.runs || m.checks.length ? took(m.reviewMs) : 'Not run', m.review.runs || m.checks.length ? `${took(m.checkMs)} checks${m.review.runs ? `, ${exact(m.review.total)} tokens` : ', no reviewing agent'}` : 'No review yet'));

  const stages = [...new Set(m.runs.map((r) => r.stage))].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  const stageRow = (label, t) => [
    h('th', { attrs: { scope: 'row' } }, label), n(String(t.runs)), n(String(t.calls)), n(took(t.ms)), n(exact(t.in)), n(exact(t.out)), n(exact(t.total)), n(costCell(t)), n(String(t.errors)),
  ];
  const share = (t) => h('i.bl-share', { style: { '--v': m.all.total ? t.total / m.all.total : 0 } });
  const byStage = table('Totals by stage',
    [th('Stage'), th('Runs', 1), th('Calls', 1, 'Agent calls, repairs included'), th('Time', 1), th('Tokens in', 1, 'Fresh input, cache writes and cache reads'), th('Out', 1, 'Reasoning included'), th('Total', 1), th('Cost', 1), th('Errors', 1, 'Errors in first replies')],
    stages.map((s) => {
      const t = runTotals(m.runs.filter((r) => r.stage === s));
      const cells = stageRow(stageName(s), t);
      cells[0].append(share(t));
      return h('tr', cells);
    }),
    h('tr', stageRow('Whole feature', m.all)));

  const every = table('Every run',
    [th('Started'), th('Stage'), th('Model · effort'), th('Time', 1), th('Tokens in', 1), th('Out', 1), th('Total', 1), th('Cost', 1), th('Calls', 1), th('Errors', 1, 'Errors in the first reply')],
    m.runs.map((r, i) => {
      const id = `${i}`;
      const isOpen = open.has(id);
      const u = r.usage ?? {};
      const errs = firstTryErrors(r);
      const orders = orderIds(r);
      const toggle = () => { open.has(id) ? open.delete(id) : open.add(id); ctx.repaint(); };
      const tok = measuredTokens(u);
      const row = h(`tr.bl-run${r.ok ? '' : '.bad'}${isOpen ? '.open' : ''}`, { onclick: toggle },
        td(h('button.bl-exp', { type: 'button', data: { run: id }, attrs: { 'aria-expanded': String(isOpen) }, onclick: (e) => { e.stopPropagation(); toggle(); } }, disclosureMark(), when(r.at)), '.mono'),
        td(h('span.bl-stg', h('b', stageName(r.stage)), r.ok ? null : h('span.tag.ink', 'failed'), orders ? h('small', { title: orders }, orders) : null)),
        td(h('span.bl-mdl', h('span', r.model ?? r.provider ?? ''), h('small', [r.provider, r.effort].filter(Boolean).join(' · ')))),
        n(took(r.ms)),
        n(tok === null ? h('span.dimmer', 'unknown') : exact(tokensIn(u))),
        n(tok === null ? h('span.dimmer', 'unknown') : exact(u.output)),
        n(tok === null ? h('span.dimmer', 'unknown') : exact(tok)),
        n(typeof r.cost_usd === 'number' ? money(r.cost_usd) : h('span.dimmer', 'none')),
        n(String(r.tries ?? '')), n(errs.length ? String(errs.length) : h('span.dimmer', '0')));
      if (!isOpen) return row;
      return [row, h('tr.bl-more-r', h('td', { colSpan: 10 },
        h('dl.bl-usage',
          [['Fresh input', u.input], ['Cache write', u.cache_write], ['Cache read', u.cache_read], ['Output', u.output], ['of which reasoning', u.reasoning]].map(([k, v]) => h('div', h('dt', k), h('dd', exact(v))))),
        r.note ? h('p', r.note) : null,
        r.errors?.length ? h('ul.bl-errs', r.errors.map((e) => h('li', e))) : h('p.dimmer', 'No errors.')))];
    }));

  const checks = m.checks.length ? [
    h('h2', 'Project checks', h('em', String(m.checks.length))),
    table('Project checks', [th('Started'), th('Check'), th('Time', 1), th('Result')],
      m.checks.map((c) => h(`tr${c.ok ? '' : '.bad'}`, td(when(c.at), '.mono'), td(c.stage.slice(6)), n(took(c.ms)), td(c.ok ? 'passed' : h('span.tag.ink', 'failed'))))),
  ] : null;

  return [
    top, tiles,
    ctx.files.errors.metrics ? h('p.bl-warn', 'The check times could not be read. ', h('button.lk', { type: 'button', onclick: ctx.reload }, 'Try again')) : null,
    m.runs.length ? [h('h2', 'By stage'), byStage, h('h2', 'Every run', h('em', String(m.runs.length))), every] : null,
    checks,
    h('p.bl-foot', 'Tokens in counts fresh input, cache writes and cache reads. Out includes reasoning. Cost is what the provider reported; a run without one adds nothing to it. Select a run to see its breakdown and errors.'),
  ];
}

export function runsPane(model, ctx) {
  const m = measures(ctx);
  const models = [...new Set(m.runs.map((r) => r.model ?? r.provider))];
  const copy = () => copyText(csvOf(m.runs, m.checks), `Copied ${plural(m.runs.length + m.checks.length, 'line')} as CSV.`);
  return [
    h('div.sec', h('div.sec-k', h('span', 'Measured')), h('h3', m.runs.length ? `${compact(m.all.total)} tokens, ${clock(m.all.ms)}` : 'Nothing measured yet'),
      h('p', m.runs.length ? `${plural(m.all.runs, 'run')} and ${plural(m.all.calls, 'agent call')}${m.all.failed ? `. ${m.all.failed} did not succeed` : ''}.` : 'Run a stage, a build or a review.')),
    models.length ? h('div.sec', { style: { '--d': 1 } }, h('h4', 'By model'),
      h('dl.bl-facts', models.map((name) => {
        const t = runTotals(m.runs.filter((r) => (r.model ?? r.provider) === name));
        return [h('dt.mono', name), h('dd.mono', `${exact(t.total)}${t.priced ? ` · ${money(t.cost)}` : ''}`)];
      }))) : null,
    h('div.sec', { style: { '--d': 2 } }, h('h4', 'Build and review'),
      h('dl.bl-facts',
        h('dt', 'Build, elapsed'), h('dd.mono', m.build.runs ? took(m.buildWall) : 'not built'),
        h('dt', 'Build calls'), h('dd.mono', m.build.runs ? `${plural(m.build.runs, 'run')}, ${m.build.failed} failed` : '0'),
        h('dt', 'Checks'), h('dd.mono', m.checks.length ? took(m.checkMs) : 'not run'),
        h('dt', 'Reviewing agent'), h('dd.mono', m.review.runs ? took(m.review.ms) : 'none')),
      h('p.bl-after', 'Elapsed counts calls made side by side once.')),
    h('div.sec-act',
      h('button.btn.pri.wide', { type: 'button', data: { primary: '1' }, disabled: !m.runs.length && !m.checks.length, onclick: copy }, 'Copy as CSV', kbd()),
      h('button.btn.wide', { type: 'button', onclick: () => ctx.view('all') }, 'Back to the work orders')),
  ];
}

export function paintRuns(host, nodes) {
  const scrolls = [...host.querySelectorAll('.bl-tbl-w')].map((el) => el.scrollLeft);
  const focused = document.activeElement?.dataset?.run;
  clear(host, nodes);
  [...host.querySelectorAll('.bl-tbl-w')].forEach((el, i) => { el.scrollLeft = scrolls[i] ?? 0; });
  if (focused != null) host.querySelector(`[data-run="${focused}"]`)?.focus({ preventScroll: true });
}
