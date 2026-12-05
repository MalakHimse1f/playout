// Pieces more than one step shows: the project pane, the run explainer, the agents line.

import { DV } from '../../../../kits/devices/devices.js';
import { canBrowse } from '/core/discovery.js';
import { effects } from '/core/record.js';
import { featureTargetIds } from '/core/targets.js';
import { routingFor, STAGE_NAMES } from '../state.js';
import { h, icon, initials, plural, seatName } from '../ui.js';

/** "iPhone 17", from the device kit when it knows the id. */
export function targetName(id, kits) {
  return DV.targets.find((d) => d.id === id)?.name ?? kits?.devices?.find((d) => d.id === id)?.name ?? id;
}

/** A target in one pose as a person reads it: "iPhone Duo (Open, landscape)". */
export function poseText(target, state, kits) {
  const known = DV.targets.find((d) => d.id === target)?.states.find((s) => s.id === state);
  return `${targetName(target, kits)} (${known?.label ?? state})`;
}

/** The project's targets as [{ id, name, states: [id] }]. Accepts strings or { id, states }. */
export function targets(settings, kits) {
  return (settings?.targets ?? []).map((t) => {
    const id = typeof t === 'string' ? t : t.id;
    return { id, name: targetName(id, kits), states: typeof t === 'string' ? [] : t.states ?? [], min_os: t.min_os };
  });
}

const FLAG_NAMES = { 'new-infrastructure': 'New infrastructure', billing: 'Billing', 'data-model': 'Data model', navigation: 'Navigation', privacy: 'Privacy', release: 'Release' };

/**
 * How a run or a job looked things up, as it recorded it: `{ web, wanted, provider }`. Null for one written
 * before that was recorded.
 */
export function lookedAs(run) {
  if (!run?.lookup) return null;
  return { web: run.lookup === 'web', wanted: run.lookup === 'web' || Boolean(run.lookup_why), provider: run.provider };
}

/** How a stage that looks things up (research, ask) will do it: the server's rule (stage.js lookupFor). */
export function lookup(settings, stage) {
  const wanted = settings?.research === 'web';
  const { provider } = routingFor(settings, stage);
  return { wanted, provider, web: wanted && canBrowse(provider) };
}

const TEMPLATE_NAMES = { gwt: 'Given, When, Then', ears: 'EARS', story: 'User stories', checklist: 'Checklist' };
export const flagName = (f) => FLAG_NAMES[f] ?? f;
/** Whether `playbook.template` names a file of the project rather than a built-in. */
export const isOwnTemplate = (t) => Boolean(t) && !Object.hasOwn(TEMPLATE_NAMES, t);
/** "Given, When, Then", or the name of the team's own file: "templates/ours.md" reads as "ours". */
export const templateName = (t) => (isOwnTemplate(t) ? String(t).replace(/^templates\//, '').replace(/\.md$/i, '') : TEMPLATE_NAMES[t ?? 'gwt']);

/**
 * The left pane on Brief: what the agents work from. The project, where it ships, the team's rules, who is here.
 * `ctx` is the step context; the pane keeps itself up to date.
 */
export function projectPane(ctx) {
  const body = h('div.pane-b');
  const foot = h('div.pane-f');
  ctx.left.append(h('div.pane-h', h('h2', 'Project'), h('p', 'What the agents work from')), body, foot);
  ctx.state.select((s) => [s.project, s.kits, s.people, s.me, s.view?.record], () => {
    const { project, kits, people, me, view } = ctx.state.get();
    if (!project) return;
    const st = project.settings ?? {};
    // The app's devices, with the ones this feature leaves out said so.
    const inFeature = view?.record && st.targets?.length ? new Set(featureTargetIds(view.record, st, effects)) : null;
    const pb = st.playbook ?? {};
    const all = [me, ...(people ?? [])].filter(Boolean);
    body.replaceChildren(
      h('h4', 'App'),
      h('dl.kvl',
        h('dt', 'Name'), h('dd', project.name),
        h('dt', 'Code'), h('dd', { title: (project.folders ?? []).map((f) => `${f.label}: ${f.dir}`).join('\n') }, project.hasRepo === false || !project.folders?.length ? 'None, kept in Playout' : project.folders.map((f) => f.label).join(', ')),
        h('dt', 'Kit'), h('dd', kits?.components?.find((c) => c.id === st.kit)?.name ?? st.kit ?? 'None')),
      h('h4', 'Ships to'),
      h('ul.lr', targets(st, kits).map((t) => (inFeature && !inFeature.has(t.id)
        ? h('li.off', h('b', t.name), h('span', 'Not in this feature'))
        : h('li', h('b', t.name), h('span', t.states.length ? plural(t.states.length, 'pose') : ''))))),
      h('h4', 'Team rules'),
      h('dl.kvl',
        h('dt', 'Allowance'), h('dd', st.allowance?.n != null ? `${st.allowance.n} ${st.unit ?? 'days'}` : 'Not set'),
        h('dt', 'Format'), h('dd', templateName(pb.template)),
        h('dt', 'Sign-off'), h('dd', (pb.signoff ?? []).map(flagName).join(', ') || 'None')),
      h('h4', 'People'),
      h('ul.lr', all.map((p, i) => h('li', h('b', p.name, i === 0 ? h('span.dimmer', { style: { fontWeight: 400 } }, ' (you)') : null), h('span', seatName(p.seat))))));
    foot.replaceChildren(h('a.lk', { href: `/p/${encodeURIComponent(project.id)}/settings` }, 'Project settings'));
  }, { now: true });
}

const STEP_TEXT = {
  brief: ['Brief', 'Say what you want built, the way you would to an agent.'],
  research: ['Research', 'Reads the project and the brief before asking anything. Every line says how it is known.'],
  decide: ['Decide', 'Facts first, then each decision plays out as Given, When and every Then, with what it costs.'],
  scope: ['Scope', 'Your choices add up against the allowance. What does not fit waits for the next slice, already decided.'],
  layout: ['Layout', 'The slice on every device and pose the feature ships to.'],
  spec: ['Spec', 'One slice, written in your template and checked against your rules.'],
  backlog: ['Backlog', 'Work orders, one per scenario, for a person or a coding agent.'],
  visual: ['Visual', 'A visual direction: the type, color and spacing every screen is drawn in.'],
};

/** The numbered list of steps, from the playbook, with the current one marked. */
export function howItWorks(steps, current) {
  return h('ol.how', steps.map((id, i) => {
    const [name, text] = STEP_TEXT[id] ?? [id.replace(/^./, (c) => c.toUpperCase()), ''];
    return h(`li${id === current ? '.on' : ''}`, h('i.num', String(i + 1)), h('b', name), text ? h('span', text) : null);
  }));
}

/** Providers that can run, and the one this stage is routed to. */
export function agentsState(providers, settings, stage) {
  const route = routingFor(settings, stage);
  const list = providers ?? [];
  const ready = list.filter((p) => p.available);
  const routed = list.find((p) => p.id === route.provider);
  return { route, ready, routed, list, ok: Boolean(routed?.available) };
}

/** One sentence: which agent tools are ready, or what to install or sign in to. */
export function agentsLine(providers, settings, stage) {
  const a = agentsState(providers, settings, stage);
  if (providers == null) return 'Checking which agent tools are installed.';
  if (!a.list.length || !a.ready.length) return 'No agent tool is ready. Install Claude Code or Codex and sign in, then restart Playout.';
  const names = a.ready.map(providerName);
  const lead = `${joinWords(names)} ${names.length === 1 ? 'is' : 'are'} ready.`;
  if (!a.ok) return `${lead} This project runs ${STAGE_NAMES[stage]?.toLowerCase() ?? stage} on ${a.route.provider}, which ${a.routed ? 'is not ready' : 'is not installed'}. Change it in project settings.`;
  return `${lead} ${STAGE_NAMES[stage] ?? stage} runs on ${[a.route.provider, a.route.model].filter(Boolean).join(' · ')}.`;
}

const PROVIDER_NAMES = { claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini', antigravity: 'Antigravity', acp: 'ACP agent' };
// A harness the server names (Kiro, Grok Build, Pi...) keeps its own name; an unknown ACP agent keeps its id.
export const providerName = (p) => PROVIDER_NAMES[p.id] ?? p.name ?? PROVIDER_NAMES[p.kind] ?? p.id;
export const joinWords = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

/** The agents section for a right pane: each provider, ready or not, and why. */
export function agentsSection(providers, settings, stage, d = 1) {
  const a = agentsState(providers, settings, stage);
  return h('div.sec', { style: { '--d': d } },
    h('h4', 'Agents on this machine'),
    a.list.length
      ? h('ul.agents', a.list.map((p) => h(`li${p.available ? '.ok' : ''}`,
        h('i.agent-dot'),
        h('b', providerName(p)),
        h('span.mono', p.available ? (p.version ?? 'ready') : 'not ready'),
        !p.available && p.note ? h('small', p.note) : null)))
      : h('p', 'None found. Playout runs agents through command line tools you are already signed in to: Claude Code, Codex, or any agent that speaks the Agent Client Protocol.'),
    stage ? h('p.agent-route', icon('agent'), h('span', `${STAGE_NAMES[stage] ?? stage} runs on `, h('b', [a.route.provider, a.route.model, a.route.effort].filter(Boolean).join(' · ')))) : null);
}

export const avatar = (p) => h(`i.av${p.seat === 'product' ? '.f' : ''}`, { title: `${p.name}, ${seatName(p.seat)}` }, initials(p.name));
