// The agent picker: which harness, model and effort runs one ask. Its structure and keys follow T3 Code's
// ProviderModelPicker (MIT, see THIRD_PARTY_NOTICES.md): harnesses down the side, a model search and list with
// older models behind "Show more", and the effort levels docked on the right. Only harnesses that run here are
// offered; the rest are named at the foot, with why.
//   Keys: arrows move within a column, Left and Right move between columns, Enter picks, Escape closes.
//   Picking a model keeps the effort when the model offers it and moves the focus to the effort levels.

import { h, icon, popover } from '../ui.js';
import { providerName } from '../steps/common.js';

const MARKS = { claude: 'Cl', codex: 'Cx', antigravity: 'Ag', kiro: 'Ki', fx: 'fx', pi: 'Pi', muse: 'Mu', cursor: 'Gb', opencode: 'Oc', gemini: 'Gm' };
const LEVEL = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max', minimal: 'Minimal', none: 'None' };

/** The harness's two-letter mark: plain type, never a brand's logo. */
export const harnessMark = (id) => h('span.ag-mk', { attrs: { 'aria-hidden': 'true' } }, MARKS[id] ?? String(id ?? '?').slice(0, 2));

const harnessOf = (providers, id) => providers?.find((p) => p.id === id) ?? null;
const modelOf = (p, slug) => p?.modelInfo?.find((m) => m.slug === slug) ?? null;
/** A readable name for a model the harness lists by id alone: "gpt-6.2-sol" reads "GPT-6.2 Sol". */
const readable = (slug) => {
  const [first, ...rest] = String(slug).split(/[-_]/);
  const word = (w) => (/^\d/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1));
  if (/^gpt$/i.test(first) && rest.length) return [`GPT-${rest[0]}`, ...rest.slice(1).map(word)].join(' ');
  return [first, ...rest].map(word).join(' ').replace(/(\d) (?=\d)/g, '$1.');
};
const nameOf = (m) => (m.name && m.name !== m.slug ? m.name : readable(m.slug));
export const modelName = (p, slug) => { if (!slug) return 'Its own model'; const m = modelOf(p, slug); return m ? nameOf(m) : readable(slug); };
const effortsOf = (p, slug) => {
  const info = modelOf(p, slug);
  if (info?.efforts?.length) return info.efforts;
  return (p?.efforts ?? []).map((id) => ({ id, label: LEVEL[id] ?? id }));
};
const effortName = (p, slug, id) => effortsOf(p, slug).find((e) => e.id === id)?.label ?? LEVEL[id] ?? id;

/** "Claude · Opus 5.5 · High", for a line of text. */
export function agentWords(value, providers) {
  if (!value?.provider) return 'Not chosen';
  const p = harnessOf(providers, value.provider);
  return [providerName(p ?? { id: value.provider }), value.model ? modelName(p, value.model) : null, value.effort ? effortName(p, value.model, value.effort) : null].filter(Boolean).join(' · ');
}

/** The effort a model starts at: the one asked for when it offers it, else its own default. */
function keepEffort(p, slug, effort) {
  const levels = effortsOf(p, slug);
  if (!levels.length) return undefined;
  if (effort && levels.some((e) => e.id === effort)) return effort;
  return levels.find((e) => e.isDefault)?.id;
}

const chev = () => {
  const t = document.createElement('template');
  t.innerHTML = '<svg class="pk-ud" viewBox="0 0 12 16" aria-hidden="true"><path d="M3 6l3-3 3 3M3 10l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  return t.content.firstElementChild;
};

/**
 * A button that shows the chosen agent and opens the picker.
 *   providers: what /api/providers reported (null while it loads).
 *   value: { provider, model?, effort? } | null.
 *   inherit: { label, hint } offers "use what something else uses" (value null).
 *   off: { label, hint } offers "no agent" (value 'off').
 *   onPick(value): every change, as it is made.
 *   recommend(slug): true tags that model "Recommended".
 */
export function agentPicker({ key, label = 'Agent', providers, value, inherit, off, disabled = false, onPick, cls = '', recommend }) {
  let chosen = value;
  const trigger = h(`button.ag-t${cls ? `.${cls}` : ''}`, { type: 'button', disabled, data: { k: key }, attrs: { 'aria-haspopup': 'dialog', 'aria-expanded': 'false' } });
  const paint = () => {
    const p = chosen && chosen !== 'off' ? harnessOf(providers, chosen.provider) : null;
    const face = chosen === 'off' ? [h('span.ag-mk.none', '–'), h('span.ag-tv', off?.label ?? 'Off')]
      : !chosen ? [h('span.ag-mk.none', icon('agent')), h('span.ag-tv', inherit?.label ?? 'Pick an agent'), inherit?.hint ? h('small.ag-te', inherit.hint) : null]
        : [harnessMark(chosen.provider), h('span.ag-tv', chosen.model ? modelName(p, chosen.model) : providerName(p ?? { id: chosen.provider })),
          chosen.effort ? h('small.ag-te', effortName(p, chosen.model, chosen.effort)) : !chosen.model ? h('small.ag-te', 'its defaults') : null];
    trigger.replaceChildren(...face.filter(Boolean), chev());
    trigger.setAttribute('aria-label', `${label}: ${chosen === 'off' ? off?.label ?? 'Off' : chosen ? agentWords(chosen, providers) : inherit?.label ?? 'none'}`);
    trigger.classList.toggle('missing', Boolean(chosen && chosen !== 'off' && providers && !harnessOf(providers, chosen.provider)?.available));
  };
  paint();
  const commit = (next) => { chosen = next; paint(); onPick?.(next); };
  trigger.addEventListener('click', () => {
    const shown = popover(trigger, (close) => pickerPanel({ providers, value: chosen, inherit, off, label, recommend, commit, close: () => { close(); trigger.focus({ preventScroll: true }); } }), { align: 'start', cls: 'agp-pop' });
    if (!shown) return;
    trigger.setAttribute('aria-expanded', 'true');
    const done = new MutationObserver(() => { if (!shown.el.isConnected || shown.el.classList.contains('out')) { trigger.setAttribute('aria-expanded', 'false'); done.disconnect(); } });
    done.observe(shown.el, { attributes: true, attributeFilter: ['class'] });
  });
  trigger.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown') { e.preventDefault(); trigger.click(); } });
  return Object.assign(trigger, { setValue: (next) => { chosen = next; paint(); } });
}

function pickerPanel({ providers, value, inherit, off, label, recommend, commit, close }) {
  const ready = (providers ?? []).filter((p) => p.available);
  const absent = (providers ?? []).filter((p) => !p.available);
  let chosen = value;
  let shownHarness = (value && value !== 'off' && ready.find((p) => p.id === value.provider)?.id) ?? ready[0]?.id ?? null;
  let query = '';
  let older = false;

  const side = h('div.agp-side', { attrs: { role: 'listbox', 'aria-label': 'Harness' } });
  const search = h('input.in.agp-q', { type: 'search', placeholder: 'Search models', attrs: { 'aria-label': 'Search models', autocomplete: 'off', spellcheck: 'false' } });
  const list = h('div.agp-list', { attrs: { role: 'listbox', 'aria-label': 'Model' } });
  const levels = h('div.agp-eff', { attrs: { role: 'radiogroup', 'aria-label': 'Effort' } });
  const panel = h('div.agp', { attrs: { 'aria-label': label } },
    side,
    h('div.agp-mid', h('div.agp-qbox', icon('search'), search), list),
    levels);

  const harness = () => harnessOf(providers, shownHarness);
  const isChosen = (slug) => chosen && chosen !== 'off' && chosen.provider === shownHarness && (chosen.model ?? '') === slug;

  function paintSide() {
    const rows = [];
    if (inherit) rows.push(h(`button.agp-h.alt${!chosen ? '.on' : ''}`, { type: 'button', data: { h: '' }, attrs: { role: 'option', 'aria-selected': String(!chosen) }, onclick: () => { commit(null); close(); } },
      h('span.ag-mk.none', icon('agent')), h('span', h('b', inherit.label), inherit.hint ? h('small', inherit.hint) : null)));
    if (off) rows.push(h(`button.agp-h.alt${chosen === 'off' ? '.on' : ''}`, { type: 'button', data: { h: 'off' }, attrs: { role: 'option', 'aria-selected': String(chosen === 'off') }, onclick: () => { commit('off'); close(); } },
      h('span.ag-mk.none', '–'), h('span', h('b', off.label), off.hint ? h('small', off.hint) : null)));
    if (rows.length && ready.length) rows.push(h('i.agp-sep'));
    for (const p of ready) {
      const on = p.id === shownHarness;
      rows.push(h(`button.agp-h${on ? '.on' : ''}`, {
        type: 'button', data: { h: p.id }, attrs: { role: 'option', 'aria-selected': String(on) },
        onclick: () => { shownHarness = p.id; query = ''; search.value = ''; older = false; paintSide(); paintList(); paintLevels(); side.querySelector(`[data-h="${p.id}"]`)?.focus({ preventScroll: true }); },
      }, harnessMark(p.id), h('span', h('b', providerName(p)), h('small', p.version ? `v${p.version}` : 'installed')),
        p.compatibility && p.compatibility.status !== 'supported' && p.compatibility.status !== 'unknown' ? h('i.agp-warn', { title: p.compatibility.message ?? '' }, '!') : null));
    }
    if (!providers) rows.push(h('div.agp-wait', h('i.skel'), h('i.skel')));
    else if (!ready.length) rows.push(h('p.agp-none', 'No agent runs on this computer yet. Install Claude Code or Codex and sign in, then restart Playout. This page catches up by itself.'));
    if (absent.length) rows.push(h('p.agp-foot', h('b', 'Not set up here'), absent.map((p) => providerName(p)).join(', ')));
    side.replaceChildren(...rows);
  }

  function paintList() {
    const p = harness();
    const q = query.trim().toLowerCase();
    const all = (p?.modelInfo ?? []).map((m) => ({ ...m, name: nameOf(m) })).filter((m) => !q || `${m.name} ${m.slug}`.toLowerCase().includes(q));
    const row = (m) => h(`button.agp-m${isChosen(m.slug) ? '.on' : ''}`, {
      type: 'button', data: { m: m.slug }, attrs: { role: 'option', 'aria-selected': String(isChosen(m.slug)) },
      onclick: () => pickModel(m.slug),
    }, h('span.agp-ck', isChosen(m.slug) ? icon('ok') : null), h('span.agp-mn', h('b', m.name), m.slug !== m.name ? h('small', m.slug) : null),
      m.badge === 'new' ? h('em.agp-tag', 'New') : null, m.isDefault ? h('em.agp-tag.q', 'Default') : null,
      recommend?.(m.slug) ? h('em.agp-tag', 'Recommended') : null);
    const current = all.filter((m) => m.status === 'current');
    const aliases = all.filter((m) => m.status === 'alias');
    const legacy = all.filter((m) => m.status === 'legacy');
    const out = [];
    if (p && !q) out.push(h(`button.agp-m.own${isChosen('') ? '.on' : ''}`, { type: 'button', data: { m: '' }, attrs: { role: 'option', 'aria-selected': String(isChosen('')) }, onclick: () => pickModel('') },
      h('span.agp-ck', isChosen('') ? icon('ok') : null), h('span.agp-mn', h('b', 'Its own default'), h('small', p.defaultModel ? `${modelName(p, p.defaultModel)} today` : 'whatever the harness picks'))));
    out.push(...current.map(row));
    if (aliases.length) out.push(h('div.agp-g', 'Newest of each family'), ...aliases.map(row));
    if (legacy.length && (older || q)) out.push(h('div.agp-g', 'Older'), ...legacy.map(row));
    else if (legacy.length) out.push(h('button.agp-more', { type: 'button', data: { m: 'more' }, onclick: () => { const n = list.querySelectorAll('.agp-m').length; older = true; paintList(); list.querySelectorAll('.agp-m')[n]?.focus({ preventScroll: true }); } }, `Show ${legacy.length} older model${legacy.length === 1 ? '' : 's'}`));
    if (p && !out.some((el) => el.classList.contains('agp-m'))) out.push(h('p.agp-none', q ? `Nothing matches "${query}".` : 'This harness lists no models. It runs with its own.'));
    list.replaceChildren(...out);
  }

  function paintLevels() {
    const p = harness();
    const slug = chosen && chosen !== 'off' && chosen.provider === shownHarness ? chosen.model ?? '' : null;
    const options = slug === null ? [] : effortsOf(p, slug);
    const current = chosen && chosen !== 'off' && chosen.provider === shownHarness ? chosen.effort ?? '' : null;
    const row = (id, name, hint) => h(`button.agp-e${current === id ? '.on' : ''}`, {
      type: 'button', data: { e: id }, attrs: { role: 'radio', 'aria-checked': String(current === id), 'data-effort-level': id || 'default' },
      onclick: () => { commit({ ...chosen, effort: id || undefined }); close(); },
    }, h('i.agp-dot'), h('span', name), hint ? h('small', hint) : null);
    levels.replaceChildren(h('div.agp-g', 'Effort'),
      ...(slug === null ? [h('p.agp-none', 'Pick a model first.')]
        : !options.length ? [h('p.agp-none', 'This model has one effort.')]
          : [row('', 'Its own default'), ...options.map((e) => row(e.id, e.label, e.isDefault ? 'default' : ''))]));
  }

  function pickModel(slug) {
    const p = harness();
    const effort = keepEffort(p, slug, chosen && chosen !== 'off' ? chosen.effort : undefined);
    chosen = { provider: shownHarness, ...(slug ? { model: slug } : {}), ...(effort ? { effort } : {}) };
    commit(chosen);
    paintList();
    paintLevels();
    (levels.querySelector('.agp-e.on') ?? levels.querySelector('.agp-e'))?.focus({ preventScroll: true });
  }

  search.addEventListener('input', () => { query = search.value; paintList(); });
  const column = (el) => [...el.querySelectorAll('button:not([disabled])')];
  const focusIn = (el) => (el.querySelector('button.on') ?? column(el)[0])?.focus({ preventScroll: true });
  panel.addEventListener('keydown', (e) => {
    const box = [side, list, levels].find((c) => c.contains(e.target));
    if (e.target === search) {
      if (e.key === 'ArrowDown') { e.preventDefault(); column(list)[0]?.focus(); }
      if (e.key === 'Enter') { e.preventDefault(); column(list).find((b) => b.classList.contains('agp-m'))?.click(); }
      return;
    }
    if (!box) return;
    const items = column(box);
    const at = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (box === list && e.key === 'ArrowUp' && at === 0) return search.focus();
      const next = items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length];
      next?.focus();
      next?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      focusIn(box === levels ? list : side);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (box === side) focusIn(list); else focusIn(levels);
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      (e.key === 'Home' ? items[0] : items.at(-1))?.focus();
    }
  });

  paintSide();
  paintList();
  paintLevels();
  return panel;
}
