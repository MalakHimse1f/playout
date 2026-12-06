// One project: its features with the step each has reached, "New feature", and the way into its settings.
// The settings page itself is js/settings/page.js.

import { discoveryControls } from '../discovery.js';
import { disclosure } from '../controls.js';
import { conceptControls, toolboxControls } from '../concept.js';
import { api, fileBase } from '../api.js';
import { shipsToIos, visualRoute } from '/core/autopilot.js';
import { markChanged } from '../live.js';
import { actions, getState, select } from '../state.js';
import { topBar, seatControl, peopleList, stateBlock, skeleton } from '../chrome.js';
import { clear, enter, h, icon, keys, modKey, plural, relTime, shortDir, toast } from '../ui.js';
import { fileInfo } from '../settings/files.js';
import { stepModule } from '../steps/index.js';
import { targets as targetList } from '../steps/common.js';
import { platformGroupOf } from '/core/targets.js';
import { defaultMode, modeFor, offersSingle } from '/core/single-slice.js';
import { ensureSmallChangesStyle } from '../single.js';
import { pathWarning } from '../path-warn.js';
import { backlogSection } from './project-backlog.js';
import { refactorDialog } from '../refactor.js';
import { gitignoreWords, offersGitignore, reviewGitignore } from '../tracking.js';

// Until app.js registers it at startup (wiring/small-changes.md), the project page does, before any frame mounts.

export { mountSettings } from '../settings/page.js';

const CONCEPT = { id: 'concept', label: 'Concept', hint: 'Design a product idea and try it in a clickable mock.' };
const SIZES = [
  { id: 'feature', label: 'Feature', hint: 'A path of decisions, sized against the allowance.' },
  { id: 'improvement', label: 'Improvement', hint: 'A change to something that exists. Fewer decisions.' },
  { id: 'fix', label: 'Fix', hint: 'Something that should already work.' },
];

// The route a fix or an improvement takes. Each label says what happens next.
const ROUTES = [
  { id: 'single', label: 'One scenario', hint: 'One decision, priced, then the ready check. No Scope.' },
  { id: 'standard', label: 'Full feature path', hint: 'Decisions, Scope and slices, as for a feature.' },
];

// What the project page's mark on a waiting feature means, in its tooltip.
const WAITS = 'Needs you: a linked backlog question is open';

// ---------- the project ----------

export function mount(root, { project: projectId }, { navigate }) {
  const cleanups = [];
  ensureSmallChangesStyle();
  const head = h('header.page-h.rise');
  const query = new URLSearchParams(location.search);
  const briefBox = newFeatureBox(projectId, navigate, { concept: query.has('concept') });
  const aside = h('div.pj-aside');
  let wantsBrief = query.has('brief') || query.has('concept');
  let wantsRefactor = query.has('refactor');
  const features = h('section.card.soft.pj-list', { attrs: { 'aria-label': 'Features' } });
  const backlogs = h('div.pj-bls');
  const top = topBar({ crumbs: [{ label: 'Projects', href: '/' }, { label: '…' }], right: [peopleList(cleanups), seatControl(cleanups)] });
  root.append(h('div.view', top, h('div.page.dots', h('div.page-in', head, aside, briefBox.el, h('div.pj-lh', h('h2', 'Features'), h('span.dimmer')), features, backlogs))));

  actions.closeFeature();
  actions.openProject(projectId).then((p) => p && actions.loadBacklogs());
  // Builds of backlog items from the phone, for the owner to merge or discard here (PL-154). Visitors get none.
  let phone = [];
  const loadPhone = () => {
    if (getState().me?.owner === false) return;
    api.phoneBuilds().then((r) => { phone = (r?.builds ?? []).filter((b) => b.project === projectId); paintBacklogs(); }, () => {});
  };
  loadPhone();
  cleanups.push(keys('n', () => { if (getState().me?.owner !== false) briefBox.focus(); }));
  cleanups.push(select((s) => [s.project, s.loading.project, s.errors.project, s.kits, s.me, s.providers], paint));
  cleanups.push(select((s) => [s.project?.id, s.backlogs], paintBacklogs));
  // Features made in another tab, or files changed on disk, show when the person comes back.
  const look = () => { if (document.visibilityState === 'visible') { actions.openProject(projectId, { quiet: true }); loadPhone(); } };
  addEventListener('focus', look);
  cleanups.push(() => removeEventListener('focus', look));

  function paint() {
    const { project, errors, kits } = getState();
    if (project?.id !== projectId) {
      if (errors.project) {
        clear(head);
        briefBox.el.hidden = true;
        aside.hidden = true;
        features.previousElementSibling.hidden = true;
        return clear(features, stateBlock({ glyph: 'folder', title: 'This project could not be opened', text: errors.project, acts: [h('button.btn.pri', { type: 'button', onclick: () => actions.openProject(projectId) }, 'Try again'), h('a.btn', { href: '/' }, 'All projects')] }));
      }
      clear(head, h('div', h('span.skel.t', { style: { width: '260px', height: '28px' } }), h('span.skel', { style: { width: '380px', marginTop: '12px' } })));
      return clear(features, skeleton(3));
    }
    const visitor = getState().me?.owner === false;
    briefBox.el.hidden = visitor;
    aside.hidden = false;
    features.previousElementSibling.hidden = false;
    document.title = `${project.name} · Playout`;
    const b = top.querySelector('.crumb b');
    if (b) { b.textContent = project.name; b.title = project.name; }
    const st = project.settings ?? {};
    const noFolder = project.hasRepo === false || !project.folders?.length;
    clear(head,
      h('div',
        h('h1', project.name),
        h('p', noFolder ? 'No folder. Kept in Playout’s own folder; research works from what you tell it.' : h('span.mono.pj-dir', { title: project.dir }, shortDir(project.dir))),
        h('div.pj-meta',
          targetList(st, kits).map((t) => h('span.pill', icon('device'), h('span', t.name))),
          st.kit ? h('span.pill', icon('kit'), h('span', kits?.components?.find((c) => c.id === st.kit)?.name ?? st.kit)) : null,
          st.allowance?.n != null ? h('span.pill', icon('gauge'), h('span', `${st.allowance.n} ${st.unit ?? 'days'} a slice`)) : null)),
      h('div.acts',
        h('a.btn', { href: `/p/${encodeURIComponent(projectId)}/outcomes` }, icon('gauge'), 'Outcomes'),
        h('a.btn', { href: `/p/${encodeURIComponent(projectId)}/settings` }, icon('rules'), visitor ? 'Rules and settings' : 'Settings'),
        // PL-196: research how others do a feature this project already has, beside starting a new one.
        visitor || !project.canExplore ? null : h('button.btn', { type: 'button', title: 'Research how other apps do a feature you have, and where yours breaks convention', onclick: () => refactorDialog(projectId, navigate) }, icon('search'), 'Refactor UI/UX'),
        visitor ? null : h('button.btn.pri', { type: 'button', onclick: () => briefBox.focus() }, icon('plus'), 'New feature', h('kbd', 'N'))));
    briefBox.configure(targetList(st, kits), { folderless: !project.folders?.length, code: Boolean(project.canExplore), settings: st, providers: getState().providers });
    paintAside(project, visitor);
    paintFeatures(project);
    if (wantsBrief && !visitor) { wantsBrief = false; requestAnimationFrame(() => briefBox.focus()); }
    if (wantsRefactor && !visitor && project.canExplore) { wantsRefactor = false; requestAnimationFrame(() => refactorDialog(projectId, navigate)); }
  }

  /** What stands between the person and a good first brief: for a visitor, what they may do here. */
  function paintAside(project, visitor) {
    if (visitor) {
      const me = getState().me;
      return clear(aside, h('div.pj-note.card.soft', icon('seat'), h('p', h('b', `You are here through a shared link, in the ${me.seat ?? 'product'} seat. `), 'Open a feature to read it, decide what your seat may decide, comment, and ask questions. Starting features, running stages and changing settings happen on the owner’s machine.')));
    }
    // The project's files could not be moved over, or a folder was attached on another Mac: said first, plainly.
    const problems = [
      project.moveProblem ? `${project.moveProblem}. Every file is as it was; Playout tries again the next time the project opens.` : null,
      ...(project.absent ?? []).map((a) => a.why),
    ].filter(Boolean);
    // An older Playout's .gitignore leaves files the project shares out of Git (PL-143): offered under any other note.
    const [lead, words] = gitignoreWords(project.olderGitignore?.movedOut);
    const gitignore = offersGitignore(project, getState().me) ? h('div.pj-note.card.soft.pj-gitignore', { attrs: { role: 'status' } }, icon('folder'),
      h('p', h('b', lead), words),
      h('div.pj-note-a', h('button.btn.sm', { type: 'button', onclick: () => reviewGitignore(project.id, () => actions.openProject(project.id, { quiet: true })) }, 'Review the update'))) : null;
    if (problems.length) {
      return clear(aside, h('div.pj-note.card.soft', { attrs: { role: 'status' } }, icon('doc'),
        ...problems.map((text) => h('p', text)),
        project.absent?.some((a) => !a.tool) ? h('div.pj-note-a', h('a.btn.sm', { href: `/p/${encodeURIComponent(project.id)}/settings/about` }, 'Attach the folder')) : null), gitignore);
    }
    const blank = (name, text) => !String(text ?? '').trim() || fileInfo(name).placeholder.test(text);
    const empty = [blank('PROJECT.md', project.projectMd) ? ['product', 'PROJECT.md', 'what the product is'] : null, blank('AGENTS.md', project.teamMd) ? ['team', 'AGENTS.md', 'how your team writes specs'] : null].filter(Boolean);
    // The default AGENTS.md is usable as it is; only an unwritten product description is worth raising.
    if (!empty.some(([id]) => id === 'product')) return clear(aside, gitignore);
    clear(aside, h('div.pj-note.card.soft', icon('doc'),
      h('p', h('b', 'Agents know nothing about this product yet. '), 'Two short files make every answer better. You can also start a feature now.'),
      h('div.pj-note-a', empty.map(([id, name]) => h('a.btn.sm', { href: `/p/${encodeURIComponent(project.id)}/settings/${id}` }, `Write ${name}`)))), gitignore);
  }

  function paintFeatures(project) {
    const list = project.features ?? [];
    features.previousElementSibling.lastChild.textContent = list.length ? plural(list.length, 'feature') : '';
    if (!list.length) {
      const visitor = getState().me?.owner === false;
      return clear(features, stateBlock({ glyph: 'doc', title: 'No features yet', text: visitor ? 'The owner has not started one. It will appear here when they do.' : 'Write a brief above, a sentence or a page. Research runs before you are asked anything.' }));
    }
    const sorted = [...list].sort((a, b) => String(b.updated ?? '').localeCompare(String(a.updated ?? '')));
    clear(features, h(`div.lst.pj-lst${features.dataset.rows ? '.still' : ''}`, { attrs: { role: 'table' } },
      h('div.lst-h', { attrs: { role: 'row' } }, ['Feature', 'Kind', 'Reached', 'Last change'].map((t) => h('span', t))),
      sorted.map((f, i) => {
        const past = { 'handed-off': 'Handed off', accepted: 'Accepted' }[f.step];
        const own = f.steps;
        const mine = past ? own.length : Math.max(0, own.indexOf(f.step));
        const label = past ?? stepModule(own[mine] ?? 'brief').label;
        const from = f.origin?.feature ? list.find((x) => x.id === f.origin.feature) : null;
        // Waiting on the person whatever step it reached: an Open question of a linked backlog item (PL-162).
        const waits = f.waits ? WAITS : '';
        return h('a.lst-r', { href: `/p/${encodeURIComponent(projectId)}/f/${encodeURIComponent(f.id)}`, data: { k: `f-${f.id}`, v: `${f.updated ?? ''}|${f.title}|${f.step}|${waits}` }, style: { '--i': i }, attrs: { role: 'row' } },
          h('span.lst-t', h('strong', f.title), from ? h('span', `Gap in ${from.title}`) : null),
          h('span', h('span.tag', f.size ?? 'feature'), f.mode === 'single' ? h('span.tag.pj-one', 'one scenario') : null),
          h('span.pj-reach', { title: `Reached ${label}${waits ? `. ${waits}` : ''}` },
            h('span.pj-dots', own.map((id, k) => h(`i${k < mine ? '.done' : k === mine ? '.at' : ''}`))),
            h('span', label),
            waits ? h('span.tag.ink.pj-wait', 'Needs you') : null),
          h('span.lst-n', f.updated ? relTime(f.updated) : ''));
      })));
    features.dataset.rows = '1';
    markChanged(features, '.lst-r');
  }

  /** Each code folder's backlog under the features (PL-102), read only rows said with their reason. */
  function paintBacklogs() {
    const { project, backlogs: all } = getState();
    const shown = project?.id === projectId ? Object.values(all ?? {}).filter((b) => b && !b.missing) : [];
    const own = getState().me?.owner === false ? [] : phone;
    clear(backlogs, shown.map((b) => backlogSection(b, { named: shown.length > 1, builds: own.filter((x) => x.repo === b.repo), onBuildsChange: loadPhone })));
  }

  return () => cleanups.forEach((fn) => fn());
}

/** "iOS 27", or "Web · Evergreen browsers": the platform, unless the oldest version already names it. */
function platformLine(t) {
  const platform = platformGroupOf(t.id).name;
  if (!t.min_os) return platform;
  return t.min_os.toLowerCase().startsWith(platform.toLowerCase()) ? t.min_os : `${platform} · ${t.min_os}`;
}

/**
 * The brief box: a sentence or a page, its size, the route a fix or an improvement takes, the devices it ships to,
 * and Start.
 */
function newFeatureBox(projectId, navigate, { concept = false } = {}) {
  let size = concept ? 'concept' : 'feature';
  let allowConcept = concept;
  let settings = null;
  let toolbox = null;
  let projectSettings = null; // the project's playout.json and agents, from configure()
  let agents = null;
  let crew = null;
  let crewInputs = null;
  let route = null; // null until the person picks: then the size's default applies
  // The project's devices, and the ones this feature leaves out. Every device is on until the person says otherwise.
  let shipped = [];
  const off = new Set();
  const ta = h('textarea.pj-ta', { rows: 2, attrs: { placeholder: 'What should it do, and for whom? A few sentences is enough.', 'aria-label': 'Brief' } });
  const pathWarn = pathWarning(ta);
  pathWarn.classList.add('pj-path-warn');
  const hint = h('span.card-m.pj-hint');
  const seg = h('div.seg', { attrs: { role: 'radiogroup', 'aria-label': 'Kind' } });
  const routeSeg = h('div.seg.pj-route', { attrs: { role: 'radiogroup', 'aria-label': 'Route' } });
  const routeHint = h('span.card-m.pj-hint');
  const routeRow = h('div.pj-size.pj-route-row', routeSeg, routeHint);
  const start = h('button.btn.pri', { type: 'button' }, 'Start', h('kbd', `${modKey()} ⏎`));
  const devs = h('div.pj-devs', { attrs: { role: 'group', 'aria-label': 'Devices this feature ships to' } });
  const devsHint = h('span.pj-ships-m');
  const ships = h('div.pj-ships', { hidden: true }, h('div.pj-ships-h', h('span.pj-ships-k', 'Ships to'), devsHint), devs);
  const heading = h('span', 'New feature');
  const setup = h('div.pj-concept-slot', { hidden: true });
  const crewSlot = h('div.pj-discovery-slot');
  const crewSection = disclosure({ key: 'feature-discovery', cls: 'pj-discovery', summary: 'Research and code exploration', body: crewSlot });
  const el = h('section.card.pj-new', { attrs: { 'aria-label': 'New feature' } },
    h('div.card-h', heading, h('span.card-m', 'Say it the way you would to an agent')),
    ta,
    pathWarn,
    ships,
    setup,
    crewSection,
    h('div.card-f', h('div.pj-kind', h('div.pj-size', seg, hint), routeRow), start));
  const chosen = () => shipped.filter((t) => !off.has(t.id));
  const paintDevices = () => {
    // One device leaves nothing to choose.
    ships.hidden = shipped.length < 2;
    const left = shipped.filter((t) => off.has(t.id));
    devsHint.textContent = left.length
      ? `Left out of this feature: ${left.map((t) => t.name).join(', ')}.`
      : 'Agents draw, ask and plan for these only.';
    clear(devs, shipped.map((t) => {
      const on = !off.has(t.id);
      return h(`button.tp-dev${on ? '.on' : ''}`, {
        type: 'button',
        data: { target: t.id },
        attrs: { 'aria-pressed': String(on) },
        title: on ? `Leave ${t.name} out of this feature` : `Include ${t.name} in this feature`,
        onclick: () => {
          if (on && chosen().length < 2) { toast('A feature needs at least one device.', { quiet: true }); return; }
          if (on) off.add(t.id); else off.delete(t.id);
          paintDevices();
          paintConcept();
        },
      }, h(`i.box${on ? '.on' : ''}`), h('span.tp-dn', h('b', t.name), h('small', platformLine(t))));
    }));
  };
  function paintConcept() {
    setup.hidden = size !== 'concept';
    if (setup.hidden) return;
    // PL-208: Advanced (the autopilot's tools) and the visual design agent are on the new-concept form too.
    toolbox = toolboxControls({ choices: toolbox ? toolbox.read() : projectSettings?.autopilot, ios: shipsToIos(chosen().map((t) => t.id)) });
    settings = conceptControls({ targets: chosen(), initial: settings?.read(), toolbox, visual: agents ? { providers: agents, routing: projectSettings?.routing } : undefined });
    setup.replaceChildren(settings.el);
  }
  const paintSeg = () => {
    const kinds = allowConcept ? [...SIZES, CONCEPT] : SIZES;
    heading.textContent = size === 'concept' ? 'New concept' : 'New feature';
    el.setAttribute('aria-label', heading.textContent);
    ta.placeholder = size === 'concept' ? 'Who is it for, and what should they be able to do?' : 'What should it do, and for whom? A few sentences is enough.';
    clear(seg, kinds.map((s) => h(`button${s.id === size ? '.on' : ''}`, { type: 'button', attrs: { role: 'radio', 'aria-checked': String(s.id === size) }, onclick: () => { size = s.id; route = null; paintSeg(); } }, s.label)));
    hint.textContent = kinds.find((s) => s.id === size).hint;
    paintConcept();
    const mode = modeFor(size, route ?? defaultMode(size));
    routeRow.hidden = !offersSingle(size);
    clear(routeSeg, ROUTES.map((r) => h(`button${r.id === mode ? '.on' : ''}`, { type: 'button', attrs: { role: 'radio', 'aria-checked': String(r.id === mode) }, onclick: () => { route = r.id; paintSeg(); } }, r.label)));
    routeHint.textContent = ROUTES.find((r) => r.id === mode).hint;
  };
  paintSeg();
  const grow = () => { ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight + 2, innerHeight * 0.5)}px`; };
  ta.addEventListener('input', () => { grow(); el.classList.toggle('typed', Boolean(ta.value.trim())); });
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(); } });
  start.addEventListener('click', submit);
  async function submit() {
    // The brief is saved as written; spaces only are no brief.
    const brief = ta.value;
    if (!brief.trim()) { ta.focus(); el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); return; }
    start.classList.add('busy');
    start.disabled = true;
    try {
      const mode = modeFor(size, route ?? defaultMode(size));
      // The devices go with the brief when there was a choice, so no agent works on this feature for one it leaves out.
      const targets = shipped.length > 1 ? chosen().map((t) => t.id) : undefined;
      const { visual, ...concept } = size === 'concept' ? settings.read() : {};
      if (size === 'concept') await saveConceptChoices({ tools: toolbox?.read(), visual });
      const record = await actions.createFeature(projectId, { brief, size, ...(offersSingle(size) ? { mode } : {}), ...(targets ? { targets } : {}), ...(size === 'concept' ? { concept } : {}), ...(crew ? { discovery: crew.read() } : {}) });
      // "Let the agent run it": Start starts the autopilot too (PL-208); the Brief opens on its live list.
      if (concept.autopilot) await api.autopilot(projectId, record.id).catch((error) => toast(error.message, { quiet: true }));
      navigate(`/p/${encodeURIComponent(projectId)}/f/${encodeURIComponent(record.id)}/brief`);
    } catch (error) {
      toast(error.message, { quiet: true });
    } finally {
      start.classList.remove('busy');
      start.disabled = false;
    }
  }
  /**
   * The project's side of the concept form: the autopilot's tools and, when another than the one in effect was picked,
   * the visual design agent (routing.visual), written to playout.json only when something changed.
   */
  async function saveConceptChoices({ tools, visual }) {
    const project = getState().project;
    if (!project || project.id !== projectId) return;
    const now = project.settings ?? {};
    const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
    const effective = visualRoute(now.routing, getState().providers);
    const visualChanged = visual && !['provider', 'model', 'effort'].every((k) => (visual[k] ?? null) === (effective[k] ?? null));
    if (same(tools, now.autopilot) && !visualChanged) return;
    const { autopilot: _, ...rest } = now;
    const next = { ...rest, ...(tools ? { autopilot: tools } : {}) };
    if (visualChanged) next.routing = { ...now.routing, visual: Object.fromEntries(['provider', 'model', 'effort'].filter((k) => visual[k]).map((k) => [k, visual[k]])) };
    try {
      await api.writeProjectFile(project.id, 'playout.json', `${JSON.stringify(next, null, 2)}\n`, fileBase(project, 'playout.json', 'concept-form'));
      await actions.openProject(project.id, { quiet: true });
    } catch (error) {
      toast(`The project's tools and agent were not saved: ${error.message}`, { quiet: true });
    }
  }

  return {
    el,
    /** The project's devices as `targetList` gives them. A device that is no longer the project's drops out. */
    configure(list, { folderless, code, settings: nextSettings, providers }) {
      const conceptInputs = JSON.stringify([nextSettings?.autopilot, nextSettings?.routing, providers?.map((p) => [p.id, p.available])]);
      if (conceptInputs !== JSON.stringify([projectSettings?.autopilot, projectSettings?.routing, agents?.map((p) => [p.id, p.available])])) {
        projectSettings = nextSettings;
        agents = providers ?? null;
        toolbox = null;
        if (settings) { const { visual: _, ...kept } = settings.read(); settings = { read: () => kept }; }
        paintConcept();
      }
      const discoveryInputs = JSON.stringify([code, nextSettings.routing, providers]);
      if (crewInputs !== discoveryInputs) {
        crewInputs = discoveryInputs;
        crew = discoveryControls({ settings: nextSettings, providers, canExplore: code, initial: crew?.read() });
        crewSlot.replaceChildren(crew.el);
      }
      if (allowConcept !== folderless) {
        allowConcept = folderless;
        if (!allowConcept && size === 'concept') size = 'feature';
        paintSeg();
      }
      const key = (l) => JSON.stringify(l.map((t) => [t.id, t.name, t.min_os]));
      if (key(list) === key(shipped)) return;
      shipped = list;
      for (const id of [...off]) if (!list.some((t) => t.id === id)) off.delete(id);
      if (!chosen().length) off.clear();
      paintDevices();
      paintConcept();
    },
    focus() { el.scrollIntoView({ block: 'nearest' }); ta.focus(); enter(el, { y: 4, name: 'spring', blur: 0 }); },
  };
}
