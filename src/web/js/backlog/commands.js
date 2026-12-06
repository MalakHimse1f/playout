// What a person starts from the Backlog: a build, a review, the plan, hand-off and acceptance,
// holding or finishing an order, the in-flight limit, an export. Dialogs say what is about to happen.

import { sliceNumber } from '/core/record.js';
import { reviewSettings, reviewWhy } from '/core/verdicts.js';
import { api, fileBase } from '../api.js';
import { agentPicker } from '../assist/agent.js';
import { routingFor } from '../state.js';
import { clear, dialog, h, icon, modKey, plural, toast } from '../ui.js';
import { agentsState, providerName } from '../steps/common.js';
import { confirmAccept, confirmHandOff } from '../layout/handoff.js';
import { amount, buildBatches, inflightOf } from './model.js';
import { checkCommands, commandText } from './progress.js';

export { checkCommands, commandText } from './progress.js';
export const isOwner = (me) => me?.owner !== false;

/** Why a build and a review cannot start now: each one sentence, or null. */
export function gates(s, live) {
  const settings = s.project?.settings;
  const commands = checkCommands(settings);
  const common = !isOwner(s.me) ? { text: 'Only the person running Playout can start agents.' }
    : live || s.job?.state === 'running' ? { text: 'A run is going on. Wait for it or stop it.' }
    : !s.project?.hasRepo ? { text: 'This project has no folder to build in.', settings: true }
    : null;
  // With a crew the build dialog picks the agents, so any agent that runs here will do; else the build routing's must.
  const agent = settings?.crew?.lead ? { ok: Boolean(s.providers?.some((p) => p.available)), route: {} } : agentsState(s.providers, settings, 'build');
  // A review holds the current slice's build against the spec: before there is one, there is nothing to review (PL-135).
  const unbuilt = s.view?.record ? reviewWhy(s.view.record) : null;
  return {
    build: common
      ?? (!commands.length ? { text: 'This project has no check commands, so nothing could say whether a build works.', settings: true } : null)
      ?? (s.providers && !agent.ok ? { text: settings?.crew?.lead ? 'No coding agent runs on this computer yet.' : `Builds run on ${agent.route.provider}, which is not ready on this machine.`, settings: true } : null),
    review: common ?? (unbuilt ? { text: unbuilt } : null) ?? (!commands.length && !s.view?.has.layout ? { text: 'There is nothing to check yet: no check commands and no layout.', settings: true } : null),
  };
}

const agentLine = (s, stage) => {
  const route = routingFor(s.project?.settings, stage);
  const provider = (s.providers ?? []).find((p) => p.id === route.provider);
  return [provider ? providerName(provider) : route.provider, route.model, route.effort].filter(Boolean).join(' · ');
};

const facts = (rows) => h('dl.bl-facts', rows.filter(Boolean).map(([k, v]) => [h('dt', k), h('dd', v)]));

// As the server allows (src/server/build.js MAX_AT_ONCE and MAX_BUILDERS).
const AT_ONCE = [1, 2, 3, 4, 5, 6, 7, 8];
const MAX_BUILDERS = 8;
const agentOnly = (a) => (a?.provider ? { provider: a.provider, ...(a.model ? { model: a.model } : {}), ...(a.effort ? { effort: a.effort } : {}) } : null);

/** The crew a build starts with: the one last sent from this project, else the build routing and the team rule. */
export function startingCrew(settings) {
  const saved = settings?.crew ?? {};
  return {
    lead: agentOnly(saved.lead) ?? agentOnly(routingFor(settings, 'build')),
    at_once: Math.max(1, Math.min(AT_ONCE.at(-1), Number(saved.at_once) || inflightOf(settings))),
    builders: (saved.builders ?? []).map((b) => ({ ...agentOnly(b), use: b.use ?? '' })).filter((b) => b.provider),
  };
}

/** Why a crew cannot start, in a sentence, or null. */
export function crewWhy(crew, providers) {
  if (!crew.lead?.provider) return 'Pick a lead agent.';
  const ready = (a) => !providers || providers.some((p) => p.id === a.provider && p.available);
  if (!ready(crew.lead)) return `The lead runs on ${crew.lead.provider}, which is not ready on this computer.`;
  const empty = crew.builders.findIndex((b) => !b.use.trim());
  if (empty >= 0) return `Say what builder ${empty + 1} is for, or remove it.`;
  const absent = crew.builders.findIndex((b) => !b.provider || !ready(b));
  if (absent >= 0) return `Builder ${absent + 1} needs an agent that runs on this computer.`;
  return null;
}

/** Remembers the crew in playout.json, so the next build starts from it. */
async function rememberCrew(actions, s, crew) {
  const project = s.project;
  const next = { lead: crew.lead, at_once: crew.at_once, builders: crew.builders.map((b) => ({ ...agentOnly(b), use: b.use.trim() })) };
  if (JSON.stringify(next) === JSON.stringify(project.settings.crew ?? null)) return;
  // The team's in-flight rule belongs to engineering and is left alone: this number is only for the builds sent from here.
  const settings = { ...project.settings, crew: next };
  try {
    await api.writeProjectFile(project.id, 'playout.json', `${JSON.stringify(settings, null, 2)}\n`, fileBase(project, 'playout.json', 'crew'));
    await actions.openProject(project.id, { quiet: true });
  } catch (error) {
    toast(`The build starts, but the crew was not remembered: ${error.message}`, { quiet: true });
    // Refused because the settings changed: they are read again, so the newer ones show.
    if (error.status === 409) await actions.openProject(project.id, { quiet: true });
  }
}

const warn = (bold, text) => h('p.bl-warn-box', h('i.bl-warn-m', '!'), h('span', h('b', bold), text));

/** Where the work goes in each of several folders: its branch and last commit, or why it cannot take a build. */
function foldersRows(list, tree) {
  const rows = [];
  const facts = [];
  for (const f of list) {
    if (f.same) facts.push(h('dt', f.label), h('dd', 'In the same repository as ', h('b', f.same), '.'));
    else if (!f.git) facts.push(h('dt', f.label), h('dd', 'Not under git: nothing is committed here, and a stop cannot put files back.'));
    else if (tree) facts.push(h('dt', f.label), h('dd', 'Commits in this feature’s own work tree on ', h('b', tree.branch), '.'));
    else facts.push(h('dt', f.label), h('dd', 'Commits on a new branch in its own work tree, started from ', h('b', f.branch ?? 'the current commit'), f.head ? [' at ', h('code', f.head.sha), ` ${f.head.subject}`] : null, '.'));
  }
  rows.push(h('dl.bl-facts', facts,
    h('dt', 'If you stop'), h('dd', 'Agents end. In each folder under git, their unfinished work is saved on a new branch and the files they changed go back to the last commit. Nothing is pushed.')));
  for (const f of list) {
    if (f.problem) rows.push(warn(`${f.label}: the build cannot start. `, f.problem));
    if (!f.git) rows.push(warn(`${f.label} is not under git. `, 'Agents still build there, but Playout cannot keep a copy of your own changes in it, so save one yourself before you start.'));
    if (f.dirty && !tree) rows.push(warn(`You have uncommitted changes in ${plural(f.dirty, 'file')} in ${f.label}. `, 'The build starts from your last commit in its own work tree, so they are not in it, and it never touches them.'));
  }
  return rows;
}

/** Where the build puts its work, filled in when the server has looked at the repository. */
function repoSection(s, host) {
  const found = (s.project.folders ?? []).filter((f) => f.found);
  const folder = h('code', { title: found[0]?.dir ?? '' }, found[0]?.dir ?? s.project.dir);
  const paint = (info) => {
    const rows = [];
    if (!info) rows.push(h('p.bl-cf-wait', h('i.skel'), h('i.skel')));
    else if (info.folders) rows.push(...foldersRows(info.folders, info.tree));
    else if (!info.git) {
      // Without git nothing can keep a copy of the person's own changes, so the dialog says so whatever the folder holds.
      rows.push(h('p.bl-warn-box', h('i.bl-warn-m', '!'), h('span', h('b', 'This folder is not under git. '), 'Agents still build, but nothing is committed, and a stop cannot put files back. Playout cannot keep a copy of your own changes either, so save one yourself before you start.')));
    } else {
      if (info.problem) rows.push(h('p.bl-warn-box', h('i.bl-warn-m', '!'), h('span', h('b', 'The build cannot start. '), info.problem)));
      rows.push(h('dl.bl-facts',
        // Every build works in its own work tree and branch (PL-047): the feature's, or a new one from the folder's last commit.
        h('dt', 'Commits'), info.tree
          ? h('dd', 'One per finished step, in this feature’s own work tree on ', h('b', info.tree.branch), '. Your branch and files are not touched. Nothing is pushed.')
          : h('dd', 'One per finished step, on a new branch in its own work tree, started from ', h('b', info.branch ?? 'the current commit'), info.head ? [' at ', h('code', info.head.sha), ` ${info.head.subject}`] : null, '. Your branch and files are not touched. Nothing is pushed.'),
        h('dt', 'If you stop'), h('dd', 'Agents end, their unfinished work is saved on a new branch, and the work tree goes back to the last commit.')));
      if (info.dirty && !info.tree) rows.push(h('p.bl-warn-box', h('i.bl-warn-m', '!'), h('span', h('b', `You have uncommitted changes in ${plural(info.dirty, 'file')}. `), 'The build starts from your last commit in its own work tree, so they are not in it, and it never touches them.')));
    }
    clear(host, h('h4', 'Where the work goes'), ...rows, info?.folders ? null : h('p.dimmer.bl-cf-folder', 'Repository ', folder));
    return info;
  };
  paint(null);
  return api.buildRepo(s.project.id, s.feature.id).then(paint, (error) => paint({ git: true, problem: error.message }));
}

/** How this project hands work orders to calls: { mode, group }, as playout.json says. */
function callsOf(settings) {
  const route = routingFor(settings, 'build');
  return { mode: route.mode ?? 'per-order', group: Math.max(1, Math.floor(Number(route.group) || 1)) };
}

/** What adding builders changes, in this project's way of handing work orders to calls. */
function builderNote({ mode, group }) {
  const first = 'Before the first step, the lead picks who builds each work order.';
  if (mode === 'single') return `${first} Each builder then gets one call for all of its work orders, and builders whose work does not overlap work side by side.`;
  if (mode === 'waves') return `${first} Each step then gives every builder one call for its share of the step.`;
  if (group > 1) return `${first} Each builder still takes up to ${group} work orders in a call, and builders whose work does not overlap work side by side.`;
  return `${first} Each work order then gets its own call with its builder.`;
}

/** The "at once" row: how many calls may run side by side, said for how this project hands out its work orders. */
function atOnceRow(crew, { mode, group }, onPick) {
  const oneAgent = (mode === 'single' || mode === 'waves') && !crew.builders.length;
  const what = oneAgent ? (mode === 'single' ? 'This project builds every work order in one call, so one agent works. Add a builder to have more side by side.' : 'This project builds each step in one call, so one agent works at a time. Add a builder to have more side by side.')
    : crew.builders.length ? 'How many agents, the lead and its builders, may build side by side.'
    : group > 1 ? `How many agents may build side by side. Each takes up to ${group} work orders in a row.`
    : 'How many agents may build side by side.';
  return h('div.bl-crew-lead.bl-crew-once',
    h('div.bl-crew-k', h('b', 'At once'), h('small', what)),
    oneAgent ? null : h('div.seg.bl-atonce', { attrs: { role: 'radiogroup', 'aria-label': 'Agents at once' } }, AT_ONCE.map((n) => h(`button${crew.at_once === n ? '.on' : ''}`, {
      type: 'button', attrs: { role: 'radio', 'aria-checked': String(crew.at_once === n) },
      onclick: () => { crew.at_once = n; onPick(); },
    }, String(n)))));
}

/** A step of the dialog's list: its calls, each one agent, side by side. */
const stepItem = (model, step, i) => h('li', { style: { '--i': i } }, step.length > 1 ? h('em.bl-side', `${step.length} side by side`) : null,
  step.map((call) => h(`span.bl-call${call.length > 1 ? '.many' : ''}`, call.map((id) => h('span', { title: model.byId.get(id).order.title }, h('b', model.byId.get(id).key), ` ${model.byId.get(id).order.title}`)))));

/** The crew editor: the lead, how many at once, and builders with a line each saying what they are for. */
function crewSection(s, crew, { onChange, how }) {
  const providers = s.providers;
  const host = h('div.bl-crew');
  const paint = () => {
    const focus = host.contains(document.activeElement) ? document.activeElement.dataset.k : null;
    const builders = crew.builders.map((b, i) => h('div.bl-crew-row', { style: { '--i': i } },
      agentPicker({ key: `bl-b${i}`, label: `Builder ${i + 1}`, providers, value: agentOnly(b), onPick: (v) => { Object.assign(b, { provider: v?.provider, model: v?.model, effort: v?.effort }); onChange(); } }),
      h('input.in.bl-use', {
        type: 'text', value: b.use, maxLength: 200, placeholder: 'Use for, like UI and animation work', data: { k: `bl-use${i}` },
        attrs: { 'aria-label': `Builder ${i + 1}: what it is for`, autocomplete: 'off' },
        oninput: (e) => { b.use = e.target.value; onChange({ quiet: true }); },
      }),
      h('button.icon-btn', { type: 'button', data: { k: `bl-x${i}` }, attrs: { 'aria-label': `Remove builder ${i + 1}` }, onclick: () => { crew.builders.splice(i, 1); paint(); onChange(); } }, icon('x'))));
    clear(host,
      h('h4', 'Who builds'),
      h('div.bl-crew-lead',
        h('div.bl-crew-k', h('b', 'Lead'), h('small', crew.builders.length ? 'Decides who builds each work order, and builds whatever no builder fits.' : 'Builds every work order.')),
        agentPicker({ key: 'bl-lead', label: 'Lead agent', providers, value: crew.lead, onPick: (v) => { crew.lead = agentOnly(v); onChange(); } })),
      atOnceRow(crew, how, () => { paint(); onChange(); }),
      h('div.bl-crew-sub', h('b', 'Builders'), h('small', 'Each takes the work its line describes.')),
      h('div.bl-crew-bs', builders.length ? builders : h('p.bl-crew-none', 'None yet: the lead builds everything. Add one for a kind of work, like tests or UI and animation.')),
      crew.builders.length ? h('p.bl-crew-note', builderNote(how)) : null,
      h('button.btn.sm.bl-crew-add', { type: 'button', disabled: crew.builders.length >= MAX_BUILDERS, data: { k: 'bl-add' },
        onclick: () => { crew.builders.push({ ...(crew.lead ?? {}), use: '' }); paint(); onChange(); host.querySelector(`[data-k="bl-use${crew.builders.length - 1}"]`)?.focus(); } }, icon('plus'), 'Add a builder'));
    if (focus) host.querySelector(`[data-k="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
  };
  paint();
  return host;
}

/** Asks before agents start: what they will build, in what order, who builds it, and where the work goes. */
export async function confirmBuild(s, model, set, orderIds, actions, start) {
  const settings = s.project.settings;
  const record = s.view.record;
  if (!set.orders.length) { toast('No work order here can be built by an agent now.', { quiet: true }); return false; }
  const days = set.orders.reduce((n, x) => n + x.order.est, 0);
  const commands = checkCommands(settings);
  const crew = startingCrew(settings);
  const how = callsOf(settings);

  const stepsHost = h('div.bl-cf-steps');
  const paintSteps = () => {
    const plan = buildBatches(record, { ...settings, playbook: { ...settings.playbook, inflight: crew.at_once } }, orderIds);
    const most = Math.max(...plan.steps.map((step) => step.length));
    const together = plan.steps.some((step) => step.some((call) => call.length > 1));
    const capped = !crew.builders.length && crew.at_once > most && plan.batches.flat().length > most && !(how.mode === 'single' || how.mode === 'waves');
    clear(stepsHost,
      h('h4', `${plural(plan.steps.length, 'step')}, one after the other`),
      together ? h('p.dimmer', 'Work orders in one box are built by one agent in one call.') : null,
      h('ol.bl-steps', plan.steps.map((step, i) => stepItem(model, step, i))),
      crew.builders.length && plan.oneCall ? h('p.dimmer', 'The lead picks builders when the build starts, so a step can split into one call per builder.') : null,
      capped ? h('p.dimmer', `No more than ${plural(most, 'agent')} can build side by side here: the rest wait on each other or change the same files.`) : null,
      set.added.length ? h('p.bl-warn-box', h('i.bl-warn-m', '!'), h('span', h('b', `${set.added.map((x) => x.key).join(', ')} ${set.added.length === 1 ? 'is' : 'are'} included `), `because what you picked waits for ${set.added.length === 1 ? 'it' : 'them'}.`)) : null,
      set.left.length ? h('p', `Left out: ${set.left.map((x) => `${x.key} (${x.person ? 'a person first' : x.stored === 'question' ? 'question open' : x.stored === 'held' ? 'held' : 'waits on one of these'})`).join(', ')}.`) : null,
      h('dl.bl-facts',
        h('dt', 'Estimated'), h('dd', `${amount(settings, days)} of work`),
        h('dt', 'Checks'), h('dd', commands.length ? h('span', commands.map((c) => h('code', commandText(c)))) : 'None')),
      h('p.dimmer', 'The first work order that asks a question or fails stops the build. The ones after it stay as they are.'));
  };
  paintSteps();
  const repoHost = h('div.bl-cf-repo');
  let repoInfo = null;
  const looked = repoSection(s, repoHost).then((info) => (repoInfo = info));
  const crewHost = crewSection(s, crew, { how, onChange: ({ quiet } = {}) => { if (!quiet) paintSteps(); } });

  const result = await dialog({
    title: `Build ${plural(set.orders.length, 'work order')}`,
    sub: (s.project?.folders ?? []).filter((f) => f.found).length > 1
      ? 'Coding agents change files in the project’s code folders on your subscriptions.'
      : 'Coding agents change files in the repository on your subscriptions.',
    wide: true,
    cls: 'bl-dlg',
    body: h('div.bl-confirm',
      !model.slice.released ? h('p.bl-warn-box', h('i.bl-warn-m', '!'), h('span', h('b', model.slice.handoff ? 'Engineering has not accepted this slice. ' : 'This slice is not handed off. '), 'You can still build it.')) : null,
      h('div.bl-cf-cols', stepsHost, crewHost),
      repoHost),
    actions: [{ label: 'Cancel' }, {
      label: 'Start build', primary: true,
      on: async (box) => {
        const why = crewWhy(crew, s.providers);
        if (why) { box.error(why); return undefined; }
        await looked;
        if (repoInfo?.problem) { box.error(repoInfo.problem); return undefined; }
        return true;
      },
    }],
  });
  if (!result) return false;
  const sent = { lead: crew.lead, at_once: crew.at_once, builders: crew.builders.map((b) => ({ ...agentOnly(b), use: b.use.trim() })) };
  await rememberCrew(actions, s, crew);
  return start(sent);
}

export async function confirmReview(s, start) {
  const settings = s.project.settings;
  const commands = checkCommands(settings);
  const after = reviewSettings(settings);
  const result = await dialog({
    title: 'Review the build',
    sub: 'Runs the project’s checks, holds the app against the wireframes, and gives every scenario a verdict.',
    body: h('div.bl-confirm', facts([
      ['Checks', commands.length ? h('span', commands.map((c) => h('code', commandText(c)))) : 'None set'],
      ['Compared', s.view.has.layout ? 'Part ids in the source, and each screenshot beside its wireframe' : 'Nothing to compare: there is no layout'],
      ['Reviewing agent', after.agent ? agentLine(s, 'review') : 'Off in project settings. Every scenario waits for a person to look'],
      ['Fix rounds', after.rounds ? `Up to ${after.rounds} for missed scenarios or failed checks, within the allowance, on ${agentLine(s, 'build')}` : 'None. Misses wait for a person'],
    ])),
    actions: [{ label: 'Cancel' }, { label: 'Run review', primary: true, on: () => true }],
  });
  if (!result) return false;
  return start();
}

export async function planAgain(s, actions) {
  const ok = await dialog({
    title: 'Plan the work orders again',
    sub: `An agent splits slice ${sliceNumber(s.view.record)} anew. Every work order goes back to draft, and the hand-off is undone.`,
    actions: [{ label: 'Cancel' }, { label: 'Run plan', primary: true, on: () => true }],
  });
  if (ok) await actions.run({ stage: 'plan' });
}

export const handOff = (actions, view) => confirmHandOff(actions, view);
export const accept = (actions, view) => confirmAccept(actions, view);

/** The state a held or finished order returns to, as record.js would queue it. */
function releasedState(record, order) {
  const released = record.handoff && (record.handoff.accepted || record.handoff.released);
  if (released) return order.waits.every((id) => record.orders[id]?.state === 'done') ? 'ready' : 'waiting';
  return record.handoff ? 'waiting' : 'draft';
}

export async function setOrder(actions, s, item, what) {
  const state = what === 'release' || what === 'reopen' ? releasedState(s.view.record, item.order) : what === 'hold' ? 'held' : 'done';
  if (!(await actions.applyOp('setOrderState', item.id, state))) return;
  toast({ release: `${item.key} is released.`, reopen: `${item.key} is open again.`, hold: `${item.key} is held. A build leaves it.`, done: `${item.key} is marked done.` }[what]);
}

/** Writes the team's in-flight limit into playout.json, and reloads the project so the plan flows again. */
export async function setInflight(actions, s, n) {
  const project = s.project;
  const settings = { ...project.settings, playbook: { ...project.settings.playbook, inflight: n } };
  try {
    await api.writeProjectFile(project.id, 'playout.json', `${JSON.stringify(settings, null, 2)}\n`, fileBase(project, 'playout.json', 'inflight'));
    await actions.openProject(project.id, { quiet: true });
    toast(`The team rule is now ${n} in flight.`);
  } catch (error) {
    toast(`${error.message} Not saved: ${n} in flight.`, { quiet: true });
    if (error.status === 409) await actions.openProject(project.id, { quiet: true });
  }
}

let exporting = false;

/** Writes the spec, the backlog and the work order files. Drawing every screen takes a while, so it says so. */
export async function exportFiles(actions, s) {
  if (exporting) { toast('Still exporting.', { quiet: true }); return; }
  exporting = true;
  toast('Exporting. Drawing every screen takes a moment.', { ms: 90000 });
  try {
    const reply = await api.exportFeature(s.project.id, s.feature.id);
    await actions.refreshFeature();
    const stale = reply?.ordersOutOfDate?.length ?? 0;
    toast(stale ? `Exported, but ${plural(stale, 'work order file')} could not be written again and ${stale === 1 ? 'is' : 'are'} out of date.` : 'Exported the spec, the backlog and one file per work order.');
  } catch (error) {
    toast(error.message, { quiet: true });
  } finally {
    exporting = false;
  }
}

export async function copyText(text, said) {
  try {
    await navigator.clipboard.writeText(text);
    toast(said);
  } catch {
    toast('The browser would not copy. Open the file and copy it there.', { quiet: true });
  }
}

export const kbd = () => h('kbd', `${modKey()} ⏎`);
