// The allowance (spec 8.1 and 19): the most work one slice may hold, in one agent's time or the team's unit,
// how the estimate is arrived at, what is measured vs assumed, and estimate against actual with hit rate.

import {
  AGENT_TIME_UNIT,
  BASELINE_CONFIGS,
  SIZING_NOTES,
  buildsAndConfigurations,
  calibrate,
  formatMinutes,
  formatMinutesRange,
  formatTokenRange,
  formatTokens,
  isAgentTime,
} from '/core/sizing.js';
import { disclosure } from '../controls.js';
import { h, icon, plural } from '../ui.js';
import { api } from '../api.js';
import { evidenceView } from './history.js';
import { read } from './model.js';
import { basisProblem, canChangeAllowance, routeName, settleHand, stampOf } from './rules.js';
import { featureRecords, totalsOn } from './records.js';
import { note, reflect, repaint, row, sectionBox, segmented, stepper } from './parts.js';

const ROUTES = [
  { id: 'words', name: 'The team’s own words', what: 'Two questions. Nothing to connect.' },
  { id: 'preset', name: 'A preset', what: 'A starting number by how you work.' },
  { id: 'history', name: 'The team’s history', what: 'Use completed slices and their first reviews from the past 90 days.' },
];

const AGENT_PRESETS = [
  { id: 'short-agent', name: 'Short slice', n: 45, inflight: 2, what: 'About 45 minutes of one agent’s time, quick to review.' },
  { id: 'hour-agent', name: 'One-hour slice', n: 60, inflight: 2, what: 'About 1 hour of one agent’s time, around 12 scenarios on 3 layouts.' },
  { id: 'halfday-agent', name: 'Half-day run', n: 180, inflight: 2, what: 'About 3 hours of one agent’s time for larger or multi-build slices.' },
];

// Starting numbers, in engineer days. A preset is marked as one until a person puts it in their own words.
const DAY_PRESETS = [
  { id: 'sprint', name: 'Two-week sprint', n: 8, inflight: 2, what: 'About what one person finishes in a sprint with room for review.' },
  { id: 'flow', name: 'Continuous small batches', n: 3, inflight: 2, what: 'Slices small enough to review the same day.' },
  { id: 'appetite', name: 'Fixed appetite', n: 10, inflight: 1, what: 'Two weeks on one thing, cut to fit.' },
];

const UNITS = [
  { id: AGENT_TIME_UNIT, name: 'Agent time' },
  { id: 'days', name: 'Engineer days' },
  { id: 'points', name: 'Points' },
  { id: 'hours', name: 'Hours' },
];

const unitName = (u) => UNITS.find((x) => x.id === u)?.name ?? u;

export function allowanceSection(ctx) {
  const { el, body } = sectionBox({ id: 'allowance', title: 'Allowance and sizing', file: 'playout.json', lead: 'The biggest slice taken in one hand-off. Scope cuts to fit it; the ready check holds to it.' });
  const draft = () => ctx.drafts().settings;
  const answers = { biggest: '', open: '' };
  let typed = null; // what the person last typed as the basis: theirs, so a change by hand leaves it alone
  let asked = null; // the route whose helper is open
  let history, fetching = false, historyError, loadedRevision;

  const banner = h('div');
  const big = h('div.al-big');
  const unitBox = h('div.sx-inline', { data: { block: 'unit' } });
  const other = h('input.in.al-other', { data: { k: 'al-unit-other' }, attrs: { 'aria-label': 'Custom unit name', placeholder: 'Another unit' } });
  other.addEventListener('change', () => { if (other.value.trim()) byHand((write) => write(['unit'], other.value.trim())); });
  const basis = h('textarea.ta.al-basis', { rows: 2, data: { k: 'al-basis', block: 'allowance-basis' }, attrs: { 'aria-label': 'Basis', placeholder: 'What the number is based on, in a sentence.' } });
  const basisError = h('small.hs-error', { attrs: { 'aria-live': 'polite' } });
  basis.addEventListener('input', () => { typed = basis.value; set(['allowance', 'basis'], basis.value); });
  const routes = h('div.al-routes', { attrs: { role: 'group', 'aria-label': 'How the allowance is chosen' } });
  const helper = h('div');
  const sizingBox = h('div.al-sizing-wrap');
  const actualsBox = h('div.al-actuals-wrap');
  const tried = h('div');

  body.append(
    banner,
    big,
    row('Sizing mode', 'New projects default to one agent’s time. Engineer days and points remain a choice.', unitBox),
    row('Basis', 'Playout writes what you chose. Add the reason if you like: it is saved beside your name.', h('div', basis, basisError,
      h('a.lk.al-history-link', { href: ctx.href('allowance-history') }, 'Allowance history'))),
    sizingBox,
    actualsBox,
    h('div.sx-sub', 'Set the allowance'),
    routes, helper, tried);

  /** Every change of the allowance carries who and when. */
  function stamp(edit) {
    const mark = stampOf(draft().base, draft().now, ctx.me()?.name, new Date().toLocaleDateString('en-CA'));
    for (const [key, value] of Object.entries(mark)) edit(['allowance', key], value);
  }
  const apply = (fn) => draft().edit((write) => { fn(write); stamp(write); });
  const set = (path, value) => apply((write) => write(path, value));
  /** A sizing mode or number picked here: that alone is enough to save. The basis says so, unless the person wrote their own. */
  const byHand = (fn) => apply((write) => {
    fn(write);
    const now = draft().now;
    const said = String(now.allowance?.basis ?? '').trim();
    const theirs = typed !== null && now.allowance?.basis === typed && said !== '' && said !== String(draft().base.allowance?.basis ?? '').trim();
    settleHand(draft().base, now, { keepBasis: theirs });
  });

  function useWords() {
    const n = Number(answers.biggest), open = Number(answers.open);
    // The unit is the sizing mode picked above: it is not asked again.
    const storedUnit = draft().now.unit ?? 'days';
    const isAgent = isAgentTime(storedUnit);
    if (!(n > 0)) { helper.querySelector('[data-k="q-biggest"]')?.focus(); return; }
    if (!Number.isInteger(open) || open < 1 || open > 9) { helper.querySelector('[data-k="q-open"]')?.focus(); return; }
    asked = null;
    draft().review = null;
    draft().evidence = { answers: [unitName(storedUnit), isAgent ? formatMinutes(n) : `${answers.biggest} ${storedUnit}`, plural(open, 'piece')] };
    apply((write) => {
      write(['unit'], storedUnit);
      write(['allowance', 'n'], n);
      write(['allowance', 'route'], 'words');
      write(['allowance', 'basis'], `The biggest piece we take in one go without splitting it: ${isAgent ? formatMinutes(n) : `${n} ${storedUnit}`}.${open > 0 ? ` Up to ${plural(open, 'piece')} open at once.` : ''}`);
      if (open > 0) write(['playbook', 'inflight'], Math.min(9, Math.round(open)));
    });
  }

  function usePreset(p, unit) {
    asked = null;
    draft().review = null;
    draft().evidence = { preset: p.name, proposed: p.n };
    apply((write) => {
      write(['unit'], unit);
      write(['allowance', 'n'], p.n);
      write(['allowance', 'route'], 'preset');
      write(['allowance', 'basis'], `A preset for ${p.name.toLowerCase()}, not yet our own.`);
      write(['playbook', 'inflight'], p.inflight);
    });
  }

  async function loadEvidence() {
    if (fetching) return;
    fetching = true;
    historyError = null;
    loadedRevision = ctx.project().revision;
    sync();
    try { history = (await api.history(ctx.project().id, { filter: 'allowance' })).evidence; }
    catch (error) { historyError = error.message; }
    finally { fetching = false; sync(); }
  }

  function useHistory() {
    asked = null;
    draft().review = null;
    draft().evidence = history;
    apply((write) => {
      write(['allowance', 'n'], history.proposed);
      write(['allowance', 'route'], 'history');
      write(['allowance', 'basis'], `From the team’s completed slices of the past 90 days.${history.why ? ` ${history.why}` : ''}`);
    });
  }

  function question(key, label, props) {
    const input = h('input.in', { value: answers[key], data: { k: `q-${key}` }, ...props });
    input.addEventListener('input', () => { answers[key] = input.value; });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); useWords(); } });
    return h('label.al-q', h('span', label), input);
  }

  function paintSizingBreakdown(now) {
    const projectSizing = ctx.project()?.sizing ?? null;
    const samples = projectSizing?.samples ?? [];
    const targetSummary = buildsAndConfigurations(now.targets ?? []);
    const primaryBuild = targetSummary.byBuild[0]?.id ?? null;
    const buildModel = now.routing?.build?.model ?? now.routing?.default?.model ?? 'default';
    const beh = calibrate(samples, { model: buildModel, build: primaryBuild, kind: 'behavior' });
    const lay = calibrate(samples, { model: buildModel, build: primaryBuild, kind: 'layout' });
    const extraConfigs = Math.max(0, targetSummary.configurations - BASELINE_CONFIGS);
    const buildNames = targetSummary.byBuild.map((b) => b.name).join(', ') || 'None selected';
    const modelLabel = buildModel === 'default' ? 'default model' : buildModel;

    const calLine = beh.source === 'measured'
      ? `Calibrated from the last ${beh.sampleCount} comparable ${modelLabel} behavior orders (${beh.minutes.n} min median, middle 60% ${beh.minutes.lo} to ${beh.minutes.hi} min).`
      : `Using seed numbers (${beh.sampleCount} of ${beh.needed} comparable ${modelLabel} behavior orders finished). Switches to the median of your last ${beh.window} orders at ${beh.needed}.`;

    const tokLine = beh.tokensSource === 'measured'
      ? `Measured median ${formatTokens(beh.tokens.n)} (${formatTokenRange(beh.tokens)}) per order.`
      : `Seed estimate ${formatTokens(beh.tokens.n)} (${formatTokenRange(beh.tokens)}) per order.${beh.unknownTokensCount ? ` ${plural(beh.unknownTokensCount, 'finished order')} reported unknown tokens.` : ''}`;

    const layLine = lay.source === 'measured'
      ? `Calibrated from ${lay.sampleCount} layout orders (${lay.minutes.n} min each beyond ${BASELINE_CONFIGS} configurations).`
      : `Assumed ${lay.minutes.n} min (range ${lay.minutes.lo} to ${lay.minutes.hi} min) and ${formatTokens(lay.tokens.n)} tokens (range 0 to ${formatTokens(lay.tokens.hi)}) per extra layout beyond ${BASELINE_CONFIGS} configurations. Not yet measured.`;

    const more = disclosure({
      key: 'sizing-details',
      summary: 'What is measured and what is not counted',
      body: h('div.al-sz-more',
        h('div.al-sz-grp', h('b', 'Measured seed baseline'), h('ul', SIZING_NOTES.measured.map((line) => h('li', line)))),
        h('div.al-sz-grp', h('b', 'Not counted in the estimate'), h('ul', SIZING_NOTES.notCounted.map((line) => h('li', line))))),
    });

    repaint(sizingBox,
      h('div.sx-sub', 'How the estimate is arrived at'),
      h('div.al-sz-card',
        h('p.al-sz-formula', 'One agent’s time = 8 min planning + builds times ((scenarios + 1) times ', `${beh.minutes.n} min`, ' + extra layouts times ', `${lay.minutes.n} min`, ') + screenshots times 5 s.'),
        h('ul.al-sz-lines',
          h('li', h('b', 'Targets: '), `${plural(targetSummary.builds, 'build')} (${buildNames}), ${plural(targetSummary.configurations, 'layout configuration')}${extraConfigs ? ` (${extraConfigs} beyond the ${BASELINE_CONFIGS} measured)` : ''}.`),
          h('li', h('b', 'Calibration: '), calLine),
          h('li', h('b', 'Tokens: '), tokLine),
          h('li', h('b', 'Extra layouts: '), layLine)),
        h('div.al-sz-assumed',
          h('b', 'Assumed and not yet measured'),
          h('ul', SIZING_NOTES.assumed.map((line) => h('li', line)))),
        more));
  }

  function paintActuals() {
    const data = ctx.project()?.sizing ?? null;
    const features = data?.features ?? [];
    const samples = data?.samples ?? [];
    const estimates = data?.estimates ?? [];
    const minHit = data?.hitRate?.minutes ?? { total: 0, hits: 0, rate: null };
    const tokHit = data?.hitRate?.tokens ?? { total: 0, hits: 0, rate: null };
    const ordHit = data?.hitRate?.orders ?? { total: 0, hits: 0, rate: null };

    if (!features.length && !samples.length && !estimates.length) {
      repaint(actualsBox,
        h('div.sx-sub', 'Estimate against actual'),
        h('p.al-sz-empty', 'No handed-off slices or finished work orders yet. Once a build runs, elapsed time, tokens, and range hit rate are recorded automatically here.'));
      return;
    }

    const hitText = (hr, unitWord) => (hr.total
      ? `${hr.rate}% (${hr.hits} of ${plural(hr.total, unitWord)} inside the range)`
      : 'Waiting for completed runs');

    const tile = (label, value, sub) => h('div.al-hit-tile', h('span', label), h('b', value), h('small', sub));

    const tiles = h('div.al-hit-tiles',
      tile('Time range hit rate', minHit.total ? `${minHit.rate}%` : ordHit.total ? `${ordHit.rate}%` : 'No finished slices yet',
        minHit.total ? hitText(minHit, 'slice') : ordHit.total ? `${ordHit.hits} of ${plural(ordHit.total, 'work order')} inside the order range` : 'Complete a handed-off slice to score'),
      tile('Token range hit rate', tokHit.total ? `${tokHit.rate}%` : 'Unknown',
        tokHit.total ? hitText(tokHit, 'slice') : 'Requires known token counts on completed slices'),
      tile('Finished work orders', String(samples.length),
        `${samples.filter((s) => s.kind === 'behavior').length} behavior, ${samples.filter((s) => s.kind === 'layout').length} layout`));

    const rows = features.map((f) => {
      const estTime = f.estimatedMinutes
        ? `${formatMinutes(f.estimatedMinutes.n, { about: true })} (${formatMinutesRange(f.estimatedMinutes)})`
        : 'Not frozen';
      const actTime = f.actualMinutes !== null
        ? formatMinutes(f.actualMinutes, { exact: f.actualMinutes < 10 })
        : 'Not built yet';
      const tokCell = f.actualTokens !== null
        ? formatTokens(f.actualTokens)
        : f.tokensUnknown ? 'Unknown' : (f.estimatedTokens ? formatTokenRange(f.estimatedTokens) : 'Unknown');
      const status = f.inMinutesRange === true ? 'Inside range'
        : f.inMinutesRange === false ? 'Outside range'
          : f.completedOrders ? `${f.completedOrders} of ${f.totalOrders} orders done` : 'Handed off';
      return h('tr',
        h('td', h('a.lk', { href: `/p/${encodeURIComponent(ctx.project().id)}/f/${encodeURIComponent(f.featureId)}` }, f.title)),
        h('td.mono', estTime),
        h('td.mono', actTime),
        h('td.mono', tokCell),
        h('td', h(`span.tag${f.inMinutesRange === false ? '.ink' : ''}`, status)));
    });

    // Deeper estimates, each beside what its slice took once it took anything: agent time against agent time, tokens,
    // and dollars beside known tokens when reported. Wall-clock with N agents is estimated only: nothing measures it.
    const spent = (e) => (e.actualTokens === null ? 'tokens unknown'
      : [`${formatTokens(e.actualTokens)} tokens`, e.costUsd !== null ? `$${e.costUsd.toFixed(2)}` : null].filter(Boolean).join(' · '));
    const deeperRows = estimates.map((e) => h('tr', { data: { k: 'deeper-row' } },
      h('td', h('a.lk', { href: `/p/${encodeURIComponent(ctx.project().id)}/f/${encodeURIComponent(e.featureId)}` }, e.title)),
      h('td.mono', String(e.agents)),
      h('td.mono', `${formatMinutes(e.minutes.n, { about: true })} (${formatMinutesRange(e.minutes)})`, h('br'), formatTokenRange(e.tokens),
        e.wall ? [h('br'), h('small', `with ${plural(e.agents, 'agent')} ≈ ${formatMinutes(e.wall.n)}`)] : null),
      e.actualMinutes === null
        ? h('td', h('span.tag', 'Not built yet'))
        : h('td.mono', `${formatMinutes(e.actualMinutes, { exact: e.actualMinutes < 10 })}${e.complete ? '' : ' so far'}`, h('br'), spent(e))));

    repaint(actualsBox,
      h('div.sx-sub', 'Estimate against actual'),
      tiles,
      deeperRows.length ? h('div.al-tbl-w',
        h('table.al-tbl',
          h('caption', 'Deeper estimates'),
          h('thead', h('tr',
            h('th', 'Feature'),
            h('th', 'Agents'),
            h('th', 'Estimated agent time'),
            h('th', 'Actual agent time'))),
          h('tbody', deeperRows))) : null,
      rows.length ? h('div.al-tbl-w',
        h('table.al-tbl',
          h('thead', h('tr',
            h('th', 'Feature'),
            h('th', 'Frozen estimate'),
            h('th', 'Actual time'),
            h('th', 'Actual tokens'),
            h('th', 'Result'))),
          h('tbody', rows))) : null);
  }

  function sync() {
    const now = draft().now;
    const a = now.allowance ?? {};
    const unit = now.unit ?? 'days';
    const agent = isAgentTime(unit);
    const me = ctx.me();
    const dis = !canChangeAllowance(me);
    repaint(banner,
      me?.owner === false
        ? note(me.seat === 'engineering' ? 'Engineering owns this number, and it is saved on the owner’s machine. A shared link cannot change it yet: ask them.' : 'Engineering owns the allowance. You are in the product seat, so you can read it and ask for another.', 'seat')
        : me?.seat === 'product' ? note('Switch to engineering or lead to change the allowance on this machine.', 'seat') : null);
    const pending = ['n', 'basis', 'route'].some((k) => (a[k] ?? null) !== (draft().base.allowance?.[k] ?? null)) || unit !== (draft().base.unit ?? 'days');
    const savedUnit = draft().base.unit ?? 'days';
    const savedLabel = isAgentTime(savedUnit)
      ? (draft().base.allowance?.n != null ? formatMinutes(draft().base.allowance.n) : 'none')
      : `${draft().base.allowance?.n ?? 'none'} ${savedUnit}`;
    repaint(big,
      h('div.al-n', { data: { block: 'allowance-n' } },
        stepper('al', agent ? 'Allowance in agent minutes' : `Allowance in ${unit}`, a.n, { min: 1, max: 9999, disabled: dis }, (n) => byHand((write) => write(['allowance', 'n'], n))),
        h('span', agent ? `min (${a.n != null ? formatMinutes(a.n) : 'no limit'}) of one agent’s time in one hand-off` : `${unit} in one hand-off`)),
      h('div.al-who',
        a.n === undefined ? h('b', 'No allowance is set. Every slice fits until one is.')
          : h('b', pending ? `Not saved. It will be recorded as set by ${a.by ?? 'you'}${a.on ? ` on ${a.on}` : ''}.`
            : a.default ? 'The default. Nobody on your team has set it yet.' : `Set by ${a.by ?? 'someone'}${a.on ? ` on ${a.on}` : ''}.`),
        pending ? h('span', `Saved value: ${savedLabel}.`)
          : a.default ? null : h('span', ({ words: 'From the team’s own words.', preset: 'A preset, until a person puts it in their own words.', history: 'From the team’s history.', hand: 'Set by hand here.' })[a.route] ?? 'No route is recorded.')));
    const custom = !UNITS.some((u) => u.id === unit);
    const unitOptions = [...UNITS, ...(custom ? [{ id: unit, name: unit }] : [])].map((u) => ({ ...u, disabled: dis }));
    repaint(unitBox,
      segmented('al-unit', 'Sizing mode', unitOptions, unit, (u) => {
        byHand((write) => {
          write(['unit'], u);
          if (isAgentTime(u) && !isAgentTime(unit) && (a.n == null || a.n <= 20)) write(['allowance', 'n'], 60);
          else if (!isAgentTime(u) && isAgentTime(unit) && a.n >= 30) write(['allowance', 'n'], 10);
        });
      }),
      other);
    if (document.activeElement !== other) other.value = '';
    reflect(basis, a.basis ?? '');
    basis.readOnly = dis;
    basisError.textContent = basisProblem(draft().base, now) ?? '';
    paintSizingBreakdown(now);
    paintActuals();
    const used = a.default ? null : a.route; // the default was arrived at by nobody
    repaint(routes, ROUTES.map((r) => h(`button.al-route${used === r.id ? '.on' : ''}`, {
      type: 'button', disabled: dis, data: { k: `route-${r.id}` }, attrs: { 'aria-expanded': String(asked === r.id) },
      onclick: () => {
        asked = asked === r.id ? null : r.id;
        // What is already chosen above is filled in, so the questions only ask what is new.
        if (asked === 'words') { answers.biggest ||= a.n != null ? String(a.n) : ''; answers.open ||= String(now.playbook?.inflight ?? 2); }
        if (asked === 'history' && (!history || loadedRevision !== ctx.project().revision)) loadEvidence();
        sync();
        helper.querySelector('input, button')?.focus({ preventScroll: true });
      },
    }, h('b', r.name, used === r.id ? h('i.tag', 'in use') : null), h('span', r.what))));
    const activePresets = agent ? AGENT_PRESETS : DAY_PRESETS;
    repaint(helper, dis ? null
      : asked === 'words' ? h('div.al-help',
        question('biggest', agent ? 'How many minutes of one agent’s time is the biggest slice you want in one go?' : 'What is the biggest piece of work you would take in one go without splitting it?', { type: 'number', min: 1, step: 'any', attrs: { placeholder: String(a.n ?? (agent ? 60 : 10)) } }),
        question('open', 'How many pieces do you keep open at once?', { type: 'number', min: 1, attrs: { placeholder: String(now.playbook?.inflight ?? 2) } }),
        h('div.al-help-a', h('button.btn.sm', { type: 'button', data: { k: 'q-use' }, onclick: useWords }, 'Use these answers'), h('small', 'It changes the draft only. Save when it reads right.')))
        : asked === 'preset' ? h('div.al-presets', activePresets.map((p) => h('button.al-preset', { type: 'button', data: { k: `preset-${p.id}` }, onclick: () => usePreset(p, agent ? AGENT_TIME_UNIT : 'days') }, h('i', agent ? formatMinutes(p.n) : `${p.n}`), h('b', p.name), h('span', p.what))))
          : asked === 'history' ? h('div.al-help',
            fetching ? h('p', { role: 'status' }, 'Reading completed slices…')
              : historyError ? h('button.btn.sm', { type: 'button', onclick: loadEvidence }, 'Retry reading team history')
                : history ? [evidenceView(history, (id) => `/p/${encodeURIComponent(ctx.project().id)}/f/${encodeURIComponent(id)}/spec`),
                  h('button.btn.sm', { type: 'button', onclick: useHistory }, 'Use this proposal')]
                  : h('p', 'Team history needs completed slices with a recorded size and first-review decision. Were these recorded in Playout? The team’s words and presets are available now.'))
            : null);
    paintTried();
  }

  /** The number tried on the project's own features, before it is saved. */
  function paintTried() {
    const now = draft().now;
    const withSamples = { ...now, calibrationSamples: ctx.project()?.sizing?.samples ?? [] };
    const rows = totalsOn(featureRecords(ctx.project(), () => paintTried()), withSamples);
    if (!rows.length) return repaint(tried);
    const unit = now.unit ?? 'days';
    const agent = isAgentTime(unit);
    const max = Math.max(...rows.map((r) => Math.max(r.totals.slice1, r.totals.allowance ?? 0)), 1);
    repaint(tried,
      h('div.sx-sub', 'On your features'),
      h('ul.al-tried', rows.map((r) => {
        const t = r.totals;
        const amt = agent
          ? (t.allowance === null
            ? `${formatMinutes(t.slice1, { about: true })}${t.sizing?.tokens ? ` · ${formatTokenRange(t.sizing.tokens)}` : ''}`
            : t.over
              ? `${formatMinutes(t.slice1, { about: true })} of ${formatMinutes(t.allowance)}, ${formatMinutes(t.over)} over`
              : `${formatMinutes(t.slice1, { about: true })} of ${formatMinutes(t.allowance)}`)
          : (t.allowance === null ? `${t.slice1} ${unit}` : t.over ? `${t.slice1} of ${t.allowance}, ${t.over} over` : `${t.slice1} of ${t.allowance} ${unit}`);
        return h(`li${t.over ? '.over' : ''}`,
          h('a', { href: `/p/${encodeURIComponent(ctx.project().id)}/f/${encodeURIComponent(r.id)}`, data: { k: `tried-${r.id}` } }, r.title),
          h('span.al-bar', h('i', { style: { width: `${Math.min(100, (t.slice1 / max) * 100)}%` } }), t.allowance !== null ? h('em', { style: { left: `${Math.min(100, (t.allowance / max) * 100)}%` } }) : null),
          h('span.al-amt', amt),
          t.over ? icon('gauge') : null);
      })),
      read(now, ['unit']) !== read(draft().base, ['unit']) ? note('Changing the sizing mode leaves past frozen hand-offs as they were recorded.', 'gauge') : null);
  }

  return { id: 'allowance', el, body, sync };
}

