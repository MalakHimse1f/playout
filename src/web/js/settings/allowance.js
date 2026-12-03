// The allowance (spec 8.1): the most work one slice may hold, in the team's unit, who set it, when and from what.
// Engineering owns it. Today only the person running Playout can write project files, so a visitor reads it.

import { h, icon, plural } from '../ui.js';
import { api } from '../api.js';
import { evidenceView } from './history.js';
import { read } from './model.js';
import { basisProblem, canChangeAllowance, stampOf } from './rules.js';
import { featureRecords, totalsOn } from './records.js';
import { note, reflect, repaint, row, sectionBox, segmented, stepper } from './parts.js';

const ROUTES = [
  { id: 'words', name: 'The team’s own words', what: 'Three questions. Nothing to connect.' },
  { id: 'preset', name: 'A preset', what: 'A starting number by how the team works.' },
  { id: 'history', name: 'The team’s history', what: 'Use completed slices and their first reviews from the past 90 days.' },
];

// Starting numbers, in days. A preset is marked as one until a person puts it in their own words.
const PRESETS = [
  { id: 'sprint', name: 'Two-week sprint', n: 8, inflight: 2, what: 'About what one person finishes in a sprint with room for review.' },
  { id: 'flow', name: 'Continuous small batches', n: 3, inflight: 2, what: 'Slices small enough to review the same day.' },
  { id: 'appetite', name: 'Fixed appetite', n: 10, inflight: 1, what: 'Two weeks on one thing, cut to fit.' },
];

const UNITS = ['days', 'points', 'hours'];

export function allowanceSection(ctx) {
  const { el, body } = sectionBox({ id: 'allowance', title: 'Allowance', file: 'playout.json', lead: 'The biggest slice engineering takes in one hand-off. Scope cuts to fit it; the ready check holds to it.' });
  const draft = () => ctx.drafts().settings;
  const answers = { unit: '', biggest: '', open: '' };
  let asked = null; // the route whose helper is open
  let history, fetching = false, historyError, loadedRevision;

  const banner = h('div');
  const big = h('div.al-big');
  const unitBox = h('div.sx-inline');
  const other = h('input.in.al-other', { data: { k: 'al-unit-other' }, attrs: { 'aria-label': 'Your unit', placeholder: 'Another unit' } });
  other.addEventListener('change', () => { if (other.value.trim()) set(['unit'], other.value.trim()); });
  const basis = h('textarea.ta.al-basis', { rows: 2, attrs: { 'aria-label': 'Basis', placeholder: 'What the number is based on, in a sentence.' } });
  const basisError = h('small.hs-error', { attrs: { 'aria-live': 'polite' } });
  basis.addEventListener('input', () => set(['allowance', 'basis'], basis.value));
  const routes = h('div.al-routes', { attrs: { role: 'group', 'aria-label': 'How the number is arrived at' } });
  const helper = h('div');
  const tried = h('div');

  body.append(
    banner,
    big,
    row('Unit', 'What the team estimates in. Option prices are read in it.', unitBox),
    row('Basis', 'The reason is saved beside your name.', h('div', basis, basisError,
      h('a.lk.al-history-link', { href: ctx.href('allowance-history') }, 'Allowance history'))),
    h('div.sx-sub', 'Arrive at the number'),
    routes, helper, tried);

  /** Every change of the allowance carries who and when. */
  function stamp(edit) {
    const mark = stampOf(draft().base, draft().now, ctx.me()?.name, new Date().toLocaleDateString('en-CA'));
    for (const [key, value] of Object.entries(mark)) edit(['allowance', key], value);
  }
  const apply = (fn) => draft().edit((write) => { fn(write); stamp(write); });
  const set = (path, value) => apply((write) => write(path, value));

  function useWords() {
    const n = Number(answers.biggest), open = Number(answers.open);
    const unit = answers.unit.trim();
    if (!unit) { helper.querySelector('[data-k="q-unit"]')?.focus(); return; }
    if (!(n > 0)) { helper.querySelector('[data-k="q-biggest"]')?.focus(); return; }
    if (!Number.isInteger(open) || open < 1 || open > 9) { helper.querySelector('[data-k="q-open"]')?.focus(); return; }
    asked = null;
    draft().review = null;
    draft().evidence = { answers: [unit, `${answers.biggest} ${unit}`, plural(open, 'piece')] };
    apply((write) => {
      write(['unit'], unit);
      write(['allowance', 'n'], n);
      write(['allowance', 'route'], 'words');
      write(['allowance', 'basis'], `The biggest piece we take in one go without splitting it: ${n} ${unit}.${open > 0 ? ` One engineer has ${plural(open, 'piece')} open at once.` : ''}`);
      if (open > 0) write(['playbook', 'inflight'], Math.min(9, Math.round(open)));
    });
  }

  function usePreset(p) {
    asked = null;
    draft().review = null;
    draft().evidence = { preset: p.name, proposed: p.n };
    apply((write) => {
      write(['unit'], 'days');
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
      write(['allowance', 'basis'], '');
    });
    basis.focus();
  }

  function question(key, label, props) {
    const input = h('input.in', { value: answers[key], data: { k: `q-${key}` }, ...props });
    input.addEventListener('input', () => { answers[key] = input.value; });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); useWords(); } });
    return h('label.al-q', h('span', label), input);
  }

  function sync() {
    const now = draft().now;
    const a = now.allowance ?? {};
    const unit = now.unit ?? 'days';
    const me = ctx.me();
    const dis = !canChangeAllowance(me);
    repaint(banner,
      me?.owner === false
        ? note(me.seat === 'engineering' ? 'Engineering owns this number, and it is saved on the owner’s machine. A shared link cannot change it yet: ask them.' : 'Engineering owns the allowance. You are in the product seat, so you can read it and ask for another.', 'seat')
        : me?.seat === 'product' ? note('Switch to engineering or lead to change the allowance on this machine.', 'seat') : null);
    const pending = ['n', 'basis', 'route'].some((k) => (a[k] ?? null) !== (draft().base.allowance?.[k] ?? null)) || unit !== (draft().base.unit ?? 'days');
    repaint(big,
      h('div.al-n', stepper('al', `Allowance in ${unit}`, a.n, { min: 1, max: 999, disabled: dis }, (n) => set(['allowance', 'n'], n)), h('span', `${unit} in one hand-off`)),
      h('div.al-who',
        a.n === undefined ? h('b', 'No allowance is set. Every slice fits until one is.')
          : h('b', pending ? `Not saved. It will be recorded as set by ${a.by ?? 'you'}${a.on ? ` on ${a.on}` : ''}.`
            : a.default ? 'The default. Nobody on your team has set it yet.' : `Set by ${a.by ?? 'someone'}${a.on ? ` on ${a.on}` : ''}.`),
        pending ? h('span', `Saved value: ${draft().base.allowance?.n ?? 'none'} ${draft().base.unit ?? 'days'}.`)
          : a.default ? null : h('span', ({ words: 'From the team’s own words.', preset: 'A preset, until a person puts it in their own words.', history: 'From the team’s history.' })[a.route] ?? 'No route is recorded.')));
    const custom = !UNITS.includes(unit);
    repaint(unitBox,
      segmented('al-unit', 'Unit', [...UNITS, ...(custom ? [unit] : [])].map((u) => ({ id: u, name: u, disabled: dis })), unit, (u) => set(['unit'], u)),
      other);
    if (document.activeElement !== other) other.value = '';
    reflect(basis, a.basis ?? '');
    basis.readOnly = dis;
    basisError.textContent = basisProblem(draft().base, now) ?? '';
    const used = a.default ? null : a.route; // the default was arrived at by nobody
    repaint(routes, ROUTES.map((r) => h(`button.al-route${used === r.id ? '.on' : ''}`, {
      type: 'button', disabled: dis, data: { k: `route-${r.id}` }, attrs: { 'aria-expanded': String(asked === r.id) },
      onclick: () => {
        asked = asked === r.id ? null : r.id;
        if (asked === 'history' && (!history || loadedRevision !== ctx.project().revision)) loadEvidence();
        sync();
        helper.querySelector('input, button')?.focus({ preventScroll: true });
      },
    }, h('b', r.name, used === r.id ? h('i.tag', 'in use') : null), h('span', r.what))));
    repaint(helper, dis ? null
      : asked === 'words' ? h('div.al-help',
        question('unit', 'What unit do you estimate in?', { attrs: { placeholder: unit } }),
        question('biggest', 'What is the biggest piece of work you would take in one go without splitting it?', { type: 'number', min: 1, step: 'any', attrs: { placeholder: String(a.n ?? 10) } }),
        question('open', 'How many pieces does one engineer have open at once?', { type: 'number', min: 1, attrs: { placeholder: String(now.playbook?.inflight ?? 2) } }),
        h('div.al-help-a', h('button.btn.sm', { type: 'button', data: { k: 'q-use' }, onclick: useWords }, 'Use these answers'), h('small', 'It changes the draft only. Save when it reads right.')))
        : asked === 'preset' ? h('div.al-presets', PRESETS.map((p) => h('button.al-preset', { type: 'button', data: { k: `preset-${p.id}` }, onclick: () => usePreset(p) }, h('i', `${p.n}`), h('b', p.name), h('span', p.what))))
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
    const rows = totalsOn(featureRecords(ctx.project(), () => paintTried()), now);
    if (!rows.length) return repaint(tried);
    const unit = now.unit ?? 'days';
    const max = Math.max(...rows.map((r) => Math.max(r.totals.slice1, r.totals.allowance ?? 0)), 1);
    repaint(tried,
      h('div.sx-sub', 'On your features'),
      h('ul.al-tried', rows.map((r) => {
        const t = r.totals;
        return h(`li${t.over ? '.over' : ''}`,
          h('a', { href: `/p/${encodeURIComponent(ctx.project().id)}/f/${encodeURIComponent(r.id)}`, data: { k: `tried-${r.id}` } }, r.title),
          h('span.al-bar', h('i', { style: { width: `${Math.min(100, (t.slice1 / max) * 100)}%` } }), t.allowance !== null ? h('em', { style: { left: `${Math.min(100, (t.allowance / max) * 100)}%` } }) : null),
          h('span.al-amt', t.allowance === null ? `${t.slice1} ${unit}` : t.over ? `${t.slice1} of ${t.allowance}, ${t.over} over` : `${t.slice1} of ${t.allowance} ${unit}`),
          t.over ? icon('gauge') : null);
      })),
      read(now, ['unit']) !== read(draft().base, ['unit']) ? note('Changing the unit does not reprice anything: prices already made keep their numbers.', 'gauge') : null);
  }

  return { id: 'allowance', el, body, sync };
}
