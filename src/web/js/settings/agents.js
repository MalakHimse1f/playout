// Agents and models: which command line on this machine runs each stage, with which model and effort.
// Only what /api/providers reports as installed can be picked. Fields this page does not show are kept.

import { h, icon, toast } from '../ui.js';
import { routingFor } from '../state.js';
import { providerName } from '../steps/common.js';
import { BUILD_MODES, ROUTED } from './model.js';
import { note, repaint, row, sectionBox, segmented, select, toggle } from './parts.js';

// "research" in playout.json: how the research stage and the ask box look things up.
const LOOKS = [
  { id: 'recall', name: 'From memory', what: 'Findings come from your project files, your repository and what the model already knows. Each is marked assumed.' },
  { id: 'web', name: 'Search the web', what: 'Research and the ask box may search and read web pages. The agent writes search queries from your brief and project files, and those leave this machine.' },
];

const GROUPS = [
  { id: 'default', name: null },
  { id: 'feature', name: 'Working out a feature' },
  { id: 'build', name: 'Building it' },
  { id: 'anytime', name: 'Any time' },
];

export function agentsSection(ctx) {
  const { el, body } = sectionBox({ id: 'agents', title: 'Agents and models', file: 'playout.json', lead: 'Which agent runs each stage. Only what is installed on this machine is offered.' });
  const draft = () => ctx.drafts().settings;
  const plain = h('div.ag-plain', icon('agent'), h('p', h('b', 'Agents run on your own subscriptions, on this machine. '), 'Playout holds no key. Each run spends from the account that command line is signed in to, including asks and drafts started by people you share with.'));
  const machine = h('div.ag-machine');
  const table = h('div.ag-table');
  const buildBox = h('div');
  const researchBox = h('div.ag-looks', { attrs: { role: 'radiogroup', 'aria-label': 'Where findings may come from' } });
  body.append(
    plain,
    h('div.sx-sub', 'On this machine'),
    machine,
    h('div.sx-sub', 'Stage by stage'),
    table,
    row('How build runs', 'How work orders are handed to agents.', buildBox),
    row('Research', 'Where findings may come from and whether component kit requests can read public URLs.', researchBox));

  const providers = () => ctx.providers() ?? [];
  const found = (id) => providers().find((p) => p.id === id);
  const named = (id) => providerName(found(id) ?? { id });
  const routing = () => draft().now.routing ?? {};
  const goodModel = (p, model) => (p?.models?.includes(model) ? model : p?.models?.includes('sonnet') ? 'sonnet' : p?.models?.[0]);
  const goodEffort = (p, effort) => (p?.efforts?.includes(effort) ? effort : p?.efforts?.includes('medium') ? 'medium' : p?.efforts?.[0]);

  /** One stage, or the default, moves to another provider: its model and effort have to be that provider's. */
  function setProvider(stage, value) {
    draft().edit((write, now) => {
      const r = now.routing?.[stage] ?? {};
      const base = now.routing?.default ?? {};
      if (stage === 'default') {
        const p = found(value);
        // A stage that names only a model borrowed the old provider's model: it cannot carry over.
        const dropped = [];
        for (const [id, own] of Object.entries(now.routing ?? {})) {
          if (id === 'default' || own.provider || !own.model || p?.models?.includes(own.model)) continue;
          write(['routing', id, 'model'], undefined);
          dropped.push(ROUTED.find((x) => x.id === id)?.name ?? id);
        }
        write(['routing', 'default', 'provider'], value);
        write(['routing', 'default', 'model'], goodModel(p, base.model));
        write(['routing', 'default', 'effort'], goodEffort(p, base.effort));
        if (dropped.length) toast(`${dropped.join(', ')}: the model of their own was dropped, since ${named(value)} does not have it.`, { quiet: true, ms: 6000 });
        return;
      }
      if (!value) {
        for (const key of ['provider', 'model', 'effort']) write(['routing', stage, key], undefined);
        return;
      }
      const p = found(value);
      write(['routing', stage, 'provider'], value);
      write(['routing', stage, 'model'], value === base.provider && !r.provider ? r.model : goodModel(p, r.model ?? base.model));
      write(['routing', stage, 'effort'], goodEffort(p, r.effort ?? base.effort));
    });
  }

  function stageRow(stage) {
    const own = routing()[stage.id];
    const base = routing().default ?? {};
    const dis = ctx.readOnly();
    const isDefault = stage.id === 'default';
    const isReview = stage.id === 'review';
    const providerId = own?.provider ?? base.provider;
    const p = found(providerId);
    const off = isReview && !own;

    const providerOptions = [
      ...(isReview ? [{ id: 'off', name: 'Off' }] : []),
      ...(isDefault || isReview ? [] : [{ id: '', name: `Same: ${base.provider ? named(base.provider) : 'none set'}` }]),
      ...providers().map((x) => ({ id: x.id, name: x.available ? providerName(x) : `${providerName(x)} (not installed)`, disabled: !x.available })),
      ...[own?.provider, isDefault ? base.provider : null].filter((id) => id && !found(id)).map((id) => ({ id, name: `${id} (unknown here)`, disabled: true })),
    ];
    const current = isDefault ? base.provider : isReview ? (own ? providerId : 'off') : own?.provider ?? '';
    const pickProvider = (value) => {
      if (isReview && value === 'off') return draft().edit((write) => { write(['routing', 'review'], undefined); write(['routing', 'fix'], undefined); });
      setProvider(stage.id, value);
    };

    const choice = (key, list, label) => {
      const inherits = !isDefault && !own?.provider;
      const options = [
        ...(inherits && !isReview ? [{ id: '', name: base[key] ? `Same: ${base[key]}` : 'The command’s own' }] : []),
        ...(isDefault && !base[key] ? [{ id: '', name: 'The command’s own' }] : []),
        ...(list ?? []).map((v) => ({ id: v, name: v })),
      ];
      const value = isDefault ? base[key] ?? '' : own?.[key] ?? (inherits ? '' : base[key] ?? '');
      if (value && !options.some((o) => o.id === value)) options.push({ id: value, name: value });
      return select(`ag-${stage.id}-${key}`, `${label} for ${stage.name}`, options, value,
        (v) => draft().set(['routing', stage.id, key], v || undefined), { disabled: dis || off });
    };

    const missing = !off && providerId && providers().length && !p?.available;
    const extra = [];
    if (stage.id === 'decisions') {
      extra.push(h('label.ag-opt', toggle('ag-split', 'Draw wireframes in a second pass', Boolean(own?.split), (v) => draft().set(['routing', 'decisions', 'split'], v || undefined)),
        h('span', 'Draw wireframes in a second pass: one call for the decisions, then one per decision.')));
    }
    if (isReview && own) {
      const fix = routing().fix;
      extra.push(h('label.ag-opt', toggle('ag-fix', 'Fix blocker and major findings once', Boolean(fix), (v) => draft().edit((write, now) => {
        const route = { ...now.routing?.default, ...now.routing?.build };
        write(['routing', 'fix'], v ? { provider: route.provider, model: route.model, effort: route.effort } : undefined);
      })), h('span', fix ? `Blocker and major findings go back for one fix, on ${named(fix.provider ?? base.provider)}.` : 'Send blocker and major findings back for one fix.')));
    }

    return h(`div.ag-row${isDefault ? '.base' : ''}${off ? '.off' : ''}${own && !isDefault ? '.own' : ''}`, { data: { stage: stage.id } },
      h('div.ag-name', h('b', stage.name), h('span', stage.what)),
      h('div.ag-picks',
        select(`ag-${stage.id}-provider`, `Agent for ${stage.name}`, providerOptions, current, pickProvider, { disabled: dis }),
        off ? h('span.ag-none', 'No reviewing agent. The build, test and screenshot checks still run.') : [choice('model', p?.models, 'Model'), choice('effort', p?.efforts, 'Effort')]),
      missing ? h('p.ag-warn', icon('x'), `${named(providerId)} is not installed here, so this stage will fail. Pick another.`) : null,
      extra.length ? h('div.ag-extra', extra) : null);
  }

  function sync() {
    const list = providers();
    repaint(machine, !ctx.providers() ? [h('div.skel.ag-skel'), h('div.skel.ag-skel')]
      : !list.length ? note('Nothing was found. Install Claude Code or Codex, sign in, then reload.', 'agent')
        : list.map((p) => h(`div.ag-prov${p.available ? '' : '.no'}`,
          h('b', providerName(p)),
          h('span', p.available ? `Installed${p.version ? `, ${p.version}` : ''}` : 'Not installed'),
          p.note ? h('small', p.note) : null)));
    if (ctx.providersError()) repaint(machine, h('p.ag-warn', icon('x'), ctx.providersError(), h('button.lk', { type: 'button', data: { k: 'ag-retry' }, onclick: () => ctx.loadProviders() }, 'Try again')));

    repaint(table, GROUPS.map((g) => {
      const rows = ROUTED.filter((r) => r.group === g.id && !r.hidden);
      return h('div.ag-group', g.name ? h('h3', g.name) : null, rows.map(stageRow));
    }));

    const mode = routing().build?.mode ?? 'per-order';
    const had = draft().base.routing?.build?.mode;
    repaint(buildBox,
      segmented('ag-mode', 'How build runs', BUILD_MODES.map((m) => ({ id: m.id, name: m.name, disabled: ctx.readOnly() })), mode,
        (id) => draft().set(['routing', 'build', 'mode'], id === 'per-order' && !had ? undefined : id)),
      h('small.sx-under', BUILD_MODES.find((m) => m.id === mode)?.what ?? `"${mode}" is not a build mode this app knows. A build will refuse to start.`));

    paintResearch();
  }

  function paintResearch() {
    const current = draft().now.research ?? 'recall';
    const pick = (id) => draft().set(['research'], id === 'recall' && draft().base.research === undefined ? undefined : id);
    // Only Claude Code can browse here; any other agent runs from memory, whatever the setting says.
    const without = current === 'web' ? [['research', 'Research'], ['ask', 'The ask box']]
      .map(([stage, name]) => ({ name, provider: routingFor(draft().now, stage).provider }))
      .filter((x) => x.provider !== 'claude') : [];
    repaint(researchBox,
      LOOKS.map((look) => h(`button.pb-flag.ag-look${look.id === current ? '.on' : ''}`, {
        type: 'button', data: { k: `ag-look-${look.id}` }, disabled: ctx.readOnly(), attrs: { role: 'radio', 'aria-checked': String(look.id === current) },
        onclick: () => { if (look.id !== current) pick(look.id); },
      }, h('i.box'), h('b', look.name), h('span', look.what))),
      without.length ? h('p.ag-memory', { attrs: { role: 'status' } }, icon('agent'),
        h('span', without.map((x) => `${x.name} runs on ${named(x.provider)}, so it will run from memory. `).join(''), 'Only Claude Code can search the web.')) : null,
      current !== 'recall' && current !== 'web' ? h('small.sx-under', `"${current}" is not a research mode this app knows. Research runs from memory.`) : null);
  }

  return { id: 'agents', el, body, sync };
}
