// One project: its features with the step each has reached, "New feature", and the way into its settings.
// The settings page is here too: one function per section (settingsProduct … settingsKits), each a seam
// for the builder who fills it.

import { actions, getState, select } from '../state.js';
import { topBar, seatControl, peopleList, stateBlock, skeleton } from '../chrome.js';
import { clear, enter, h, icon, keys, modKey, plural, relTime, shortDir, toast } from '../ui.js';
import { DEFAULT_STEPS } from '../frame.js';
import { stepModule } from '../steps/index.js';
import { flagName, targets as targetList, templateName, providerName } from '../steps/common.js';

const SIZES = [
  { id: 'feature', label: 'Feature', hint: 'A path of decisions, sized against the allowance.' },
  { id: 'improvement', label: 'Improvement', hint: 'A change to something that exists. Fewer decisions.' },
  { id: 'fix', label: 'Fix', hint: 'One scenario. No ceremony.' },
];

// ---------- the project ----------

export function mount(root, { project: projectId }, { navigate }) {
  const cleanups = [];
  const head = h('header.page-h.rise');
  const briefBox = newFeatureBox(projectId, navigate, cleanups);
  const features = h('section.card.soft.pj-list', { attrs: { 'aria-label': 'Features' } });
  const top = topBar({ crumbs: [{ label: 'Projects', href: '/' }, { label: '…' }], right: [peopleList(cleanups), seatControl(cleanups)] });
  root.append(h('div.view', top, h('div.page.dots', h('div.page-in', head, briefBox.el, h('div.pj-lh', h('h2', 'Features'), h('span.dimmer')), features))));

  actions.closeFeature();
  actions.openProject(projectId);
  cleanups.push(keys('n', () => briefBox.focus()));
  cleanups.push(select((s) => [s.project, s.loading.project, s.errors.project, s.kits], paint));

  function paint() {
    const { project, errors, kits } = getState();
    if (project?.id !== projectId) {
      if (errors.project) {
        clear(head);
        briefBox.el.hidden = true;
        features.previousElementSibling.hidden = true;
        return clear(features, stateBlock({ glyph: 'folder', title: 'This project could not be opened', text: errors.project, acts: [h('button.btn.pri', { type: 'button', onclick: () => actions.openProject(projectId) }, 'Try again'), h('a.btn', { href: '/' }, 'All projects')] }));
      }
      clear(head, h('div', h('span.skel.t', { style: { width: '260px', height: '28px' } }), h('span.skel', { style: { width: '380px', marginTop: '12px' } })));
      return clear(features, skeleton(3));
    }
    briefBox.el.hidden = false;
    features.previousElementSibling.hidden = false;
    document.title = `${project.name} · Playout`;
    const b = top.querySelector('.crumb b');
    if (b) { b.textContent = project.name; b.title = project.name; }
    const st = project.settings ?? {};
    const noFolder = project.hasRepo === false || st.repo === null;
    clear(head,
      h('div',
        h('h1', project.name),
        h('p', noFolder ? 'No folder. Kept in Playout’s own folder; research works from what you tell it.' : h('span.mono.pj-dir', { title: project.dir }, shortDir(project.dir))),
        h('div.pj-meta',
          targetList(st, kits).map((t) => h('span.pill', icon('device'), h('span', t.name))),
          st.kit ? h('span.pill', icon('kit'), h('span', kits?.components?.find((c) => c.id === st.kit)?.name ?? st.kit)) : null,
          st.allowance?.n != null ? h('span.pill', icon('gauge'), h('span', `${st.allowance.n} ${st.unit ?? 'days'} a slice`)) : null)),
      h('div.acts',
        h('a.btn', { href: `/p/${encodeURIComponent(projectId)}/settings` }, icon('rules'), 'Settings'),
        h('button.btn.pri', { type: 'button', onclick: () => briefBox.focus() }, icon('plus'), 'New feature', h('kbd', 'N'))));
    paintFeatures(project);
  }

  function paintFeatures(project) {
    const list = project.features ?? [];
    const steps = project.settings?.playbook?.steps ?? DEFAULT_STEPS;
    features.previousElementSibling.lastChild.textContent = list.length ? plural(list.length, 'feature') : '';
    if (!list.length) {
      return clear(features, stateBlock({ glyph: 'doc', title: 'No features yet', text: 'Write a brief above, a sentence or a page. Research runs before you are asked anything.' }));
    }
    const sorted = [...list].sort((a, b) => String(b.updated ?? '').localeCompare(String(a.updated ?? '')));
    clear(features, h('div.lst.pj-lst', { attrs: { role: 'table' } },
      h('div.lst-h', { attrs: { role: 'row' } }, ['Feature', 'Size', 'Reached', 'Last change'].map((t) => h('span', t))),
      sorted.map((f, i) => {
        const past = { 'handed-off': 'Handed off', accepted: 'Accepted' }[f.step];
        const at = past ? steps.length : Math.max(0, steps.indexOf(f.step));
        const label = past ?? stepModule(steps[at] ?? 'brief').label;
        return h('a.lst-r', { href: `/p/${encodeURIComponent(projectId)}/f/${encodeURIComponent(f.id)}`, style: { '--i': i }, attrs: { role: 'row' } },
          h('span.lst-t', h('strong', f.title), h('span', f.id)),
          h('span', h('span.tag', f.size ?? 'feature')),
          h('span.pj-reach', { title: `Reached ${label}` },
            h('span.pj-dots', steps.map((id, k) => h(`i${k < at ? '.done' : k === at ? '.at' : ''}`))),
            h('span', label)),
          h('span.lst-n', f.updated ? relTime(f.updated) : ''));
      })));
  }

  return () => cleanups.forEach((fn) => fn());
}

/** The brief box: a sentence or a page, its size, and Start. */
function newFeatureBox(projectId, navigate, cleanups) {
  let size = 'feature';
  const ta = h('textarea.pj-ta', { rows: 2, attrs: { placeholder: 'What should it do, and for whom? A few sentences is enough.', 'aria-label': 'Brief' } });
  const hint = h('span.card-m.pj-hint');
  const seg = h('div.seg', { attrs: { role: 'radiogroup', 'aria-label': 'Size' } });
  const start = h('button.btn.pri', { type: 'button' }, 'Start', h('kbd', `${modKey()} ⏎`));
  const el = h('section.card.pj-new', { attrs: { 'aria-label': 'New feature' } },
    h('div.card-h', h('span', 'New feature'), h('span.card-m', 'Say it the way you would to an agent')),
    ta,
    h('div.card-f', h('div.pj-size', seg, hint), start));
  const paintSeg = () => {
    clear(seg, SIZES.map((s) => h(`button${s.id === size ? '.on' : ''}`, { type: 'button', attrs: { role: 'radio', 'aria-checked': String(s.id === size) }, onclick: () => { size = s.id; paintSeg(); } }, s.label)));
    hint.textContent = SIZES.find((s) => s.id === size).hint;
  };
  paintSeg();
  const grow = () => { ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight + 2, innerHeight * 0.5)}px`; };
  ta.addEventListener('input', () => { grow(); el.classList.toggle('typed', Boolean(ta.value.trim())); });
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(); } });
  start.addEventListener('click', submit);
  async function submit() {
    const brief = ta.value.trim();
    if (!brief) { ta.focus(); el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); return; }
    start.classList.add('busy');
    start.disabled = true;
    try {
      const record = await actions.createFeature(projectId, { brief, size });
      navigate(`/p/${encodeURIComponent(projectId)}/f/${encodeURIComponent(record.id)}/brief`);
    } catch (error) {
      toast(error.message, { quiet: true });
    } finally {
      start.classList.remove('busy');
      start.disabled = false;
    }
  }
  return {
    el,
    focus() { el.scrollIntoView({ block: 'nearest' }); ta.focus(); enter(el, { y: 4, name: 'spring', blur: 0 }); },
  };
}

// ---------- settings ----------

/** The sections, in order. Each `render(project, kits)` returns the section's body; replace one to build it. */
export const SETTINGS = [
  { id: 'product', title: 'Product', file: 'PROJECT.md', lead: 'What the product is: who uses it, where it runs, what it is built with. Every agent reads it.', render: settingsProduct },
  { id: 'team', title: 'How we work', file: 'AGENTS.md', lead: 'How this team wants specs made: format, standards, words, what is never in scope. Every agent reads it.', render: settingsTeam },
  { id: 'platforms', title: 'Platforms', lead: 'The devices and windows the product ships to, and the states each is drawn in.', render: settingsPlatforms },
  { id: 'allowance', title: 'Allowance', lead: 'The biggest slice engineering takes in one hand-off, its unit, and who set it.', render: settingsAllowance },
  { id: 'agents', title: 'Agents and models', lead: 'Which provider, model and effort run each stage.', render: settingsAgents },
  { id: 'kits', title: 'Kits', lead: 'What the wireframes are drawn with, and the spec template.', render: settingsKits },
];

export function mountSettings(root, { project: projectId, section }, { navigate }) {
  const cleanups = [];
  const nav = h('nav.st-nav', { attrs: { 'aria-label': 'Settings' } });
  const body = h('div.st-body');
  const top = topBar({ crumbs: [{ label: 'Projects', href: '/' }, { label: '…', href: `/p/${encodeURIComponent(projectId)}` }, { label: 'Settings' }], right: [seatControl(cleanups)] });
  root.append(h('div.view', top, h('div.page.st', h('div.st-in', nav, body))));

  actions.openProject(projectId);
  cleanups.push(select((s) => [s.project, s.errors.project, s.kits, s.providers], paint));

  function paint() {
    const { project, errors, kits, providers } = getState();
    if (project?.id !== projectId) {
      clear(nav);
      return clear(body, errors.project
        ? stateBlock({ glyph: 'folder', title: 'Settings could not be opened', text: errors.project, acts: [h('button.btn', { type: 'button', onclick: () => actions.openProject(projectId) }, 'Try again')] })
        : skeleton(6));
    }
    const link = top.querySelectorAll('.crumb a')[1];
    if (link) { link.textContent = project.name; link.title = project.name; }
    document.title = `Settings · ${project.name} · Playout`;
    clear(nav,
      h('a.st-back', { href: `/p/${encodeURIComponent(projectId)}` }, icon('back'), project.name),
      h('div.ot', SETTINGS.map((s) => h(`a.oti${(section ?? 'product') === s.id ? '.on' : ''}`, { href: `#st-${s.id}`, data: { sec: s.id }, onclick: (e) => { e.preventDefault(); body.querySelector(`#st-${s.id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }); } },
        h('strong', s.title, s.file ? h('em', s.file) : null)))));
    clear(body,
      h('header.st-h.rise', h('h1', 'Settings'), h('p', 'What every agent reads before it works on this project. Set it up by asking, or edit the files by hand.')),
      SETTINGS.map((s, i) => h('section.st-sec.rise', { id: `st-${s.id}`, style: { '--i': i + 1 } },
        h('div.st-sec-h', h('h2', s.title, s.file ? h('em', s.file) : null), h('p', s.lead)),
        h('div.st-sec-b', s.render(project, { kits, providers })))));
    if (section) requestAnimationFrame(() => body.querySelector(`#st-${section}`)?.scrollIntoView({ block: 'start' }));
    const page = root.querySelector('.page');
    page.onscroll = () => {
      const secs = [...body.querySelectorAll('.st-sec')];
      const cur = secs.filter((x) => x.getBoundingClientRect().top < 140).at(-1)?.id.slice(3) ?? 'product';
      for (const a of nav.querySelectorAll('[data-sec]')) a.classList.toggle('on', a.dataset.sec === cur);
    };
  }

  return () => cleanups.forEach((fn) => fn());
}

/** A section's resting state until it is built: what is set now, and how to change it today. */
function later(text) {
  return h('div.st-later', icon('doc'), h('p', text));
}

export function settingsProduct(project) {
  const text = project.projectMd?.trim();
  return [
    text ? h('div.st-file', h('pre.prose', text)) : h('p.st-empty', 'PROJECT.md is empty.'),
    later('Editing here, and changes proposed by the agent, come next. Until then, edit .playout/PROJECT.md in the project folder.'),
  ];
}

export function settingsTeam(project) {
  const text = project.teamMd?.trim();
  return [
    text ? h('div.st-file', h('pre.prose', text)) : h('p.st-empty', 'AGENTS.md is empty.'),
    project.repoAgentsMd ? h('p.st-note', 'The repository has its own AGENTS.md for coding agents. Playout reads it and never writes it.') : null,
    later('Editing here comes next. Until then, edit .playout/AGENTS.md in the project folder.'),
  ];
}

export function settingsPlatforms(project, { kits }) {
  const list = targetList(project.settings, kits);
  return [
    list.length ? h('ul.st-rows', list.map((t) => h('li', h('b', t.name), h('span', t.states.join(', ') || 'No state chosen'), h('em.mono', t.min_os ?? '')))) : h('p.st-empty', 'No targets yet.'),
    later('Adding a device or a state here comes next. Until then, edit targets in .playout/playout.json.'),
  ];
}

export function settingsAllowance(project) {
  const a = project.settings?.allowance;
  return [
    a ? h('div.st-big', h('b', String(a.n)), h('span', `${project.settings.unit ?? 'days'} in one hand-off. Set by ${a.by ?? 'someone'}${a.on ? ` on ${a.on}` : ''}.`, a.basis ? h('small', a.basis) : null)) : h('p.st-empty', 'No allowance is set. Every slice fits until one is.'),
    later('Changing the allowance belongs to the engineering seat. It comes next.'),
  ];
}

export function settingsAgents(project, { providers }) {
  const routing = project.settings?.routing ?? {};
  const rows = Object.entries(routing);
  return [
    rows.length ? h('ul.st-rows', rows.map(([stage, r]) => h('li', h('b', stage === 'default' ? 'Every stage' : stage), h('span.mono', [r.provider, r.model, r.effort].filter(Boolean).join(' · ')), h('em', r.mode ?? '')))) : h('p.st-empty', 'Every stage runs on Claude Code with its default model.'),
    providers?.length ? h('p.st-note', `On this machine: ${providers.map((p) => `${providerName(p)} ${p.available ? 'ready' : 'not ready'}`).join(', ')}.`) : null,
    later('Choosing a provider per stage comes next. Until then, edit routing in .playout/playout.json.'),
  ];
}

export function settingsKits(project, { kits }) {
  const st = project.settings ?? {};
  return [
    h('ul.st-rows',
      h('li', h('b', 'Components'), h('span', kits?.components?.find((c) => c.id === st.kit)?.name ?? st.kit ?? 'None'), h('em')),
      h('li', h('b', 'Spec template'), h('span', templateName(st.playbook?.template)), h('em')),
      h('li', h('b', 'Sign-off areas'), h('span', (st.playbook?.signoff ?? []).map(flagName).join(', ') || 'None'), h('em'))),
    later('A team’s own kits go in .playout/kits/. Choosing them here comes next.'),
  ];
}
