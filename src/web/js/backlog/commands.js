// What a person starts from the Backlog: a build, a review, the plan, hand-off and acceptance,
// holding or finishing an order, the in-flight limit, an export. Dialogs say what is about to happen.

import { api } from '../api.js';
import { routingFor } from '../state.js';
import { dialog, h, modKey, plural, toast } from '../ui.js';
import { agentsState, providerName } from '../steps/common.js';
import { amount, buildBatches } from './model.js';

export const CHECKS = ['build', 'test', 'screens'];
export const checkCommands = (settings) => CHECKS.filter((n) => settings?.checks?.[n]).map((n) => ({ name: n, cmd: settings.checks[n] }));
export const isOwner = (me) => me?.owner !== false;

/** Why a build and a review cannot start now: each one sentence, or null. */
export function gates(s, live) {
  const settings = s.project?.settings;
  const commands = checkCommands(settings);
  const common = !isOwner(s.me) ? { text: 'Only the person running Playout can start agents.' }
    : live || s.job?.state === 'running' ? { text: 'A run is going on. Wait for it or stop it.' }
    : !s.project?.hasRepo ? { text: 'This project has no repository, so there is nowhere to build.', settings: true }
    : null;
  const agent = agentsState(s.providers, settings, 'build');
  return {
    build: common
      ?? (!commands.length ? { text: 'This project has no check commands, so nothing could say whether a build works.', settings: true } : null)
      ?? (s.providers && !agent.ok ? { text: `Builds run on ${agent.route.provider}, which is not ready on this machine.`, settings: true } : null),
    review: common ?? (!commands.length && !s.view?.has.layout ? { text: 'There is nothing to check yet: no check commands and no layout.', settings: true } : null),
  };
}

const agentLine = (s, stage) => {
  const route = routingFor(s.project?.settings, stage);
  const provider = (s.providers ?? []).find((p) => p.id === route.provider);
  return [provider ? providerName(provider) : route.provider, route.model, route.effort].filter(Boolean).join(' · ');
};

const facts = (rows) => h('dl.bl-facts', rows.filter(Boolean).map(([k, v]) => [h('dt', k), h('dd', v)]));

/** Asks before agents start: what they will build, in what order, what is left, and what checks it. */
export async function confirmBuild(s, model, set, orderIds, start) {
  const settings = s.project.settings;
  const record = s.view.record;
  if (!set.orders.length) { toast('No work order here can be built by an agent now.', { quiet: true }); return false; }
  const plan = buildBatches(record, settings, orderIds);
  const name = (id) => model.byId.get(id).key;
  const days = set.orders.reduce((n, x) => n + x.order.est, 0);
  const commands = checkCommands(settings);
  const result = await dialog({
    title: `Build ${plural(set.orders.length, 'work order')}`,
    sub: 'Coding agents change files in the repository. They use your subscription and cannot be undone from here.',
    wide: true,
    body: h('div.bl-confirm',
      !model.slice.released ? h('p.bl-warn', h('b', model.slice.handoff ? 'Engineering has not accepted this slice.' : 'This slice is not handed off.'), ' You can still build it.') : null,
      h('div', h('h4', `${plural(plan.batches.length, 'step')}, one after the other`),
        h('ol.bl-steps', plan.batches.map((batch) => h('li', batch.map((id) => h('span', { title: model.byId.get(id).order.title }, h('b', name(id)), ` ${model.byId.get(id).order.title}`)))))),
      set.added.length ? h('p', `${set.added.map((x) => x.key).join(', ')} ${set.added.length === 1 ? 'is' : 'are'} included because the selection waits for ${set.added.length === 1 ? 'it' : 'them'}.`) : null,
      set.left.length ? h('p', `Left out: ${set.left.map((x) => `${x.key} (${x.person ? 'a person first' : x.stored === 'question' ? 'question open' : x.stored === 'held' ? 'held' : 'waits on one of these'})`).join(', ')}.`) : null,
      facts([
        ['Estimated', `${amount(settings, days)} of work`],
        ['Agent', agentLine(s, 'build')],
        ['Mode', { 'per-order': 'One call per work order', waves: 'One call per wave', single: 'One call for everything' }[plan.mode] ?? plan.mode],
        ['In flight', `${model.inflight} at a time`],
        ['Repository', h('code', s.project.settings.repo === '.' ? s.project.dir : s.project.settings.repo)],
        ['Checks', commands.length ? h('span', commands.map((c) => h('code', c.cmd))) : 'None'],
      ]),
      h('p.dimmer', 'The first work order that asks a question or fails stops the build. The ones after it stay as they are.')),
    actions: [{ label: 'Cancel' }, { label: 'Start build', primary: true, on: () => true }],
  });
  if (!result) return false;
  return start();
}

export async function confirmReview(s, start) {
  const settings = s.project.settings;
  const commands = checkCommands(settings);
  const agent = settings.routing?.review;
  const result = await dialog({
    title: 'Review the build',
    sub: 'Runs the project’s checks in the repository and holds the app against the wireframes.',
    body: h('div.bl-confirm', facts([
      ['Checks', commands.length ? h('span', commands.map((c) => h('code', c.cmd))) : 'None set'],
      ['Compared', s.view.has.layout ? 'Part ids in the source, and each screenshot beside its wireframe' : 'Nothing to compare: there is no layout'],
      ['Reviewing agent', agent ? agentLine(s, 'review') : 'None. Set routing.review in project settings to add one'],
      settings.routing?.fix ? ['Fix round', 'Blocker and major findings get one build call'] : null,
    ])),
    actions: [{ label: 'Cancel' }, { label: 'Run review', primary: true, on: () => true }],
  });
  if (!result) return false;
  return start();
}

export async function planAgain(s, actions) {
  const ok = await dialog({
    title: 'Plan the work orders again',
    sub: 'An agent splits slice 1 anew. Every work order goes back to draft, and the hand-off is undone.',
    actions: [{ label: 'Cancel' }, { label: 'Run plan', primary: true, on: () => true }],
  });
  if (ok) await actions.run({ stage: 'plan' });
}

export async function handOff(actions) {
  if (await actions.applyOp('handOff')) toast('Handed off. It waits for engineering to accept it.');
}
export async function accept(actions) {
  if (await actions.applyOp('accept')) toast('Accepted. The work orders are released.');
}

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
    await api.writeProjectFile(project.id, 'playout.json', `${JSON.stringify(settings, null, 2)}\n`);
    await actions.openProject(project.id, { quiet: true });
    toast(`The team rule is now ${n} in flight.`);
  } catch (error) {
    toast(error.message, { quiet: true });
  }
}

let exporting = false;

/** Writes the spec, the backlog and the work order files. Drawing every screen takes a while, so it says so. */
export async function exportFiles(actions, s) {
  if (exporting) { toast('Still exporting.', { quiet: true }); return; }
  exporting = true;
  toast('Exporting. Drawing every screen takes a moment.', { ms: 90000 });
  try {
    await api.exportFeature(s.project.id, s.feature.id);
    await actions.refreshFeature();
    toast('Exported the spec, the backlog and one file per work order.');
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
