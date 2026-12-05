// Agents and models: the owner's own agent for help, the harnesses on this machine, and which one runs each stage
// of a feature, with which model and effort. Only harnesses that run here can be picked. Fields this page does not
// show are kept.

import { h, icon, toast } from '../ui.js';
import { disclosure } from '../controls.js';
import { actions, getState, routingFor } from '../state.js';
import { providerName } from '../steps/common.js';
import { agentPicker, agentWords, harnessMark } from '../assist/agent.js';
import { BUILD_MODES, ROUTED } from './model.js';
import { canBrowse } from '/core/discovery.js';
import { recommendedForVisual, VISUAL_NOTE, weakAtVisual } from '/core/autopilot.js';
import { MAX_ROUNDS, reviewSettings } from '/core/verdicts.js';
import { note, repaint, row, sectionBox, segmented, toggle } from './parts.js';

const RATING = { supported: 'Ready', graceful: 'Works with limits', unsupported: 'Version not supported', broken: 'Known not to work', unknown: 'Ready' };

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
  const helpBox = h('div.ag-help');
  const table = h('div.ag-table');
  const buildBox = h('div');
  const researchBox = h('div.ag-looks', { attrs: { role: 'radiogroup', 'aria-label': 'Where findings may come from' } });
  body.append(
    plain,
    helpBox,
    h('div.sx-sub', 'On this computer'),
    machine,
    h('div.sx-sub', 'Stage by stage'),
    h('p.ag-lead', 'Each stage of a feature runs on the agent set here. It is saved with the project, so every run matches whoever starts it.'),
    table,
    row('How build runs', 'How work orders are handed to agents.', buildBox),
    row('Research', 'Where findings may come from and whether component kit requests can read public URLs.', researchBox));

  const providers = () => ctx.providers() ?? [];
  let absentOpen = false;
  const found = (id) => providers().find((p) => p.id === id);
  const named = (id) => providerName(found(id) ?? { id });
  const routing = () => draft().now.routing ?? {};

  /** A stage, or the default, now runs on `next` ({ provider, model?, effort? }), on the default (null), or not at all ('off'). */
  function setRoute(stage, next) {
    draft().edit((write, now) => {
      // The reviewing agent is on unless turned off here; the checks run either way.
      if (next === 'off') { write(['routing', 'review'], undefined); write(['review', 'agent'], false); return; }
      if (stage === 'review') write(['review', 'agent'], undefined);
      if (stage === 'default' && next) {
        const p = found(next.provider);
        // A stage that names only a model borrowed the old provider's model: it cannot carry over.
        const dropped = [];
        for (const [id, own] of Object.entries(now.routing ?? {})) {
          if (id === 'default' || own.provider || !own.model || p?.models?.includes(own.model)) continue;
          write(['routing', id, 'model'], undefined);
          dropped.push(ROUTED.find((x) => x.id === id)?.name ?? id);
        }
        if (dropped.length) toast(`${dropped.join(', ')}: the model of their own was dropped, since ${named(next.provider)} does not have it.`, { quiet: true, ms: 6000 });
      }
      for (const key of ['provider', 'model', 'effort']) write(['routing', stage, key], next?.[key] || undefined);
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
    const after = reviewSettings(draft().now);
    const off = isReview && !after.agent;
    const ownsSome = own && (own.provider || own.model || own.effort);
    const value = off ? 'off'
      : isDefault ? (base.provider ? { provider: base.provider, model: base.model, effort: base.effort } : null)
        : ownsSome ? { provider: providerId, model: own.model ?? (own.provider ? undefined : base.model), effort: own.effort ?? (own.provider ? undefined : base.effort) } : null;
    const pick = agentPicker({
      key: `ag-${stage.id}`, label: `Agent for ${stage.name}`, providers: ctx.providers(), value, disabled: dis,
      inherit: isDefault ? null : { label: 'Same as every stage', hint: base.provider ? agentWords(base, ctx.providers()) : 'none set' },
      off: isReview ? { label: 'Off', hint: 'The checks still run; every scenario waits for a person to look' } : null,
      onPick: (next) => setRoute(stage.id, next),
      recommend: stage.id === 'visual' ? recommendedForVisual : null,
    });

    const missing = !off && providerId && providers().length && !p?.available;
    const extra = [];
    // PL-183: a recommendation only; any agent can still be saved.
    if (stage.id === 'visual' && weakAtVisual(value ?? base)) extra.push(h('p.ag-note', VISUAL_NOTE));
    if (stage.id === 'decisions') {
      extra.push(h('label.ag-opt', toggle('ag-split', 'Draw wireframes in a second pass', Boolean(own?.split), (v) => draft().set(['routing', 'decisions', 'split'], v || undefined)),
        h('span', 'Draw wireframes in a second pass: one call for the decisions, then one per decision.')));
    }
    if (isReview) {
      // After a build: the checks and the review start on their own, and misses go back for a few fix rounds at most.
      extra.push(h('label.ag-opt', toggle('ag-after', 'Review after every build', after.afterBuild, (v) => draft().set(['review', 'after_build'], v ? undefined : false)),
        h('span', after.afterBuild ? 'After every build, Playout runs the checks and the review on its own, also when an agent outside Playout reports work done.' : 'Off: the checks and the review run only when a person starts them.')));
      const fixOn = routing().fix ?? routing().build ?? base;
      extra.push(h('div.ag-opt.ag-rounds',
        segmented('ag-rounds', 'Fix rounds', Array.from({ length: MAX_ROUNDS + 1 }, (_, n) => ({ id: String(n), name: String(n), disabled: dis })), String(after.rounds),
          (id) => draft().set(['review', 'rounds'], Number(id))),
        h('span', after.rounds
          ? `Fix rounds: a missed scenario or a failed check goes back to a builder${fixOn?.provider ? ` on ${named(fixOn.provider)}` : ''} up to ${after.rounds === 1 ? 'once' : `${after.rounds} times`}, while agent time stays within the allowance. Then Playout stops and asks.`
          : 'No fix rounds: every miss waits for a person.')));
    }

    return h(`div.ag-row${isDefault ? '.base' : ''}${off ? '.off' : ''}${own && !isDefault ? '.own' : ''}`, { data: { stage: stage.id } },
      h('div.ag-name', h('b', stage.name), h('span', stage.what)),
      h('div.ag-picks', pick, off ? h('span.ag-none', 'No reviewing agent. The build, test and screenshot checks still run.') : null),
      missing ? h('p.ag-warn', icon('x'), `${named(providerId)} is not installed here, so this stage will fail. Pick another.`) : null,
      extra.length ? h('div.ag-extra', extra) : null);
  }

  /** The owner's own agent for help: saved for them on this computer, not in the project. */
  function paintHelp() {
    const me = getState().me;
    if (!me?.owner) return repaint(helpBox);
    const pick = agentPicker({
      key: 'ag-help', label: 'Your agent for help', providers: ctx.providers(), value: me.agent ?? null,
      inherit: { label: 'Use the routing below', hint: 'Help with a setting and Component kit' },
      onPick: async (next) => {
        try {
          await actions.setHelpAgent(next);
          toast(next ? `${agentWords(next, ctx.providers())} will help you. Saved on this computer, for you.` : 'Help runs on the routing below again.', { quiet: true });
        } catch (error) { toast(error.message, { quiet: true, ms: 6000 }); paintHelp(); }
      },
    });
    repaint(helpBox,
      h('div.ag-help-t', h('b', 'Your agent for help'),
        h('p', 'Starts every time you ask for help: creating a kit, a comment on a kit, help with a setting. You can switch it each time you ask. It is yours, saved on this computer, and not part of the project.')),
      pick);
  }

  function sync() {
    const list = providers();
    const ready = list.filter((p) => p.available);
    const absent = list.filter((p) => !p.available);
    const card = (p) => h(`div.ag-prov${p.available ? '' : '.no'}`, { data: { harness: p.id } },
      harnessMark(p.id),
      h('div', h('b', providerName(p)),
        h('span', p.available ? `${RATING[p.compatibility?.status ?? 'unknown']}${p.version ? ` · v${p.version}` : ''}` : p.runs === false ? 'Not ported to Playout yet' : 'Not installed'),
        p.compatibility?.message ? h('small', p.compatibility.message) : !p.available && p.note ? h('small', p.note) : null));
    repaint(machine, !ctx.providers() ? [h('div.skel.ag-skel'), h('div.skel.ag-skel')]
      : !list.length ? note('Nothing was found. Install Claude Code or Codex, sign in, then restart Playout. This page catches up by itself.', 'agent')
        : [h('div.ag-ready', ready.length ? ready.map(card) : note('No agent runs here yet. Install Claude Code or Codex and sign in, then restart Playout. This page catches up by itself.', 'agent')),
          absent.length ? disclosure({ key: 'ag-absent', cls: 'ag-absent', open: absentOpen, onToggle: (open) => { absentOpen = open; },
            summary: `${absent.length} more harness${absent.length === 1 ? ' is' : 'es are'} not set up on this computer: ${absent.map((p) => providerName(p)).join(', ')}`,
            body: h('div.ag-ready.dim', absent.map(card)) }) : null]);
    paintHelp();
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
    const without = current === 'web' ? [['research', 'Research'], ['ask', 'The ask box']]
      .map(([stage, name]) => ({ name, provider: routingFor(draft().now, stage).provider }))
      .filter((x) => !canBrowse(x.provider)) : [];
    repaint(researchBox,
      LOOKS.map((look) => h(`button.pb-flag.ag-look${look.id === current ? '.on' : ''}`, {
        type: 'button', data: { k: `ag-look-${look.id}` }, disabled: ctx.readOnly(), attrs: { role: 'radio', 'aria-checked': String(look.id === current) },
        onclick: () => { if (look.id !== current) pick(look.id); },
      }, h('i.box'), h('b', look.name), h('span', look.what))),
      without.length ? h('p.ag-memory', { attrs: { role: 'status' } }, icon('agent'),
        h('span', without.map((x) => `${x.name} runs on ${named(x.provider)}, so it will run from memory. `).join(''), 'Claude Code and Codex support web research.')) : null,
      current !== 'recall' && current !== 'web' ? h('small.sx-under', `"${current}" is not a research mode this app knows. Research runs from memory.`) : null);
  }

  return { id: 'agents', el, body, sync };
}
