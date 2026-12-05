// Home: every project Playout knows, and "New project".

import { markChanged } from '../live.js';
import { TEMPLATE_PATH } from '/core/validate.js';
import { api, fileBase, request } from '../api.js';
import { actions, getState, select } from '../state.js';
import { topBar, seatControl, stateBlock, skeleton } from '../chrome.js';
import { formPicker } from '../controls.js';
import { folderEditor } from '../folders.js';
import { folderProblems } from '/core/folders.js';
import { holdOn } from '../settings/blocking.js';
import { clear, dialog, h, icon, keys, plural, relTime, shortDir, toast } from '../ui.js';
import { targetName, templateName } from '../steps/common.js';
import { chips, outline, repaint } from '../settings/parts.js';
import { BUILTIN_TEMPLATES, fileText } from '../settings/model.js';

const FILTER_FROM = 7; // projects before a filter earns its place

export function mount(root, _params, { navigate }) {
  const cleanups = [];
  const list = h('section.card.soft.hm-list', { attrs: { 'aria-label': 'Projects' } });
  const count = h('p');
  const filter = h('input.in.hm-filter', { type: 'search', hidden: true, attrs: { 'aria-label': 'Filter projects', placeholder: 'Filter by name, folder or target' } });
  const create = () => { if (getState().me?.owner !== false) newProject(navigate); };
  const newConcept = h('button.btn', { type: 'button', onclick: () => newProject(navigate, { concept: true }) }, 'Design a concept');
  // PL-196: Refactor UI/UX starts in a project with code; with more than one, the person says which.
  const refactor = h('button.btn', { type: 'button', hidden: true, title: 'Research how other apps do a feature you have, and where yours breaks convention', onclick: () => refactorWhich(navigate) }, icon('search'), 'Refactor UI/UX');
  let openingExample = false;
  const newBtn = h('button.btn.pri', { type: 'button', onclick: create }, icon('plus'), 'New project', h('kbd', 'N'));
  const view = h('div.view',
    topBar({ crumbs: [{ label: 'Projects' }], right: [seatControl(cleanups)] }),
    h('div.page.dots', h('div.page-in',
      h('header.page-h.rise', h('div', h('h1', 'Projects'), count), h('div.acts', filter, h('a.btn', { href: '/library' }, 'Component library'), refactor, newConcept, newBtn)),
      list)));
  root.append(view);
  document.title = 'Projects · Playout';

  actions.closeProject();
  actions.loadProjects();
  cleanups.push(keys('n', create));
  cleanups.push(keys('f', () => { if (!filter.hidden) filter.focus(); }));
  cleanups.push(select((s) => [s.projects, s.loading.projects, s.errors.projects, s.kits, s.me], () => paint()));
  filter.addEventListener('input', () => paint());
  filter.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { filter.value = ''; paint(); filter.blur(); }
    if (e.key === 'Enter') list.querySelector('a.lst-r')?.click();
  });
  const look = () => { if (document.visibilityState === 'visible') actions.loadProjects(); };
  addEventListener('focus', look);
  cleanups.push(() => removeEventListener('focus', look));

  async function example(button) {
    if (openingExample) return;
    openingExample = true;
    button.disabled = true;
    button.classList.add('busy');
    try {
      const { projectId, featureId } = await api.openExample();
      navigate(`/p/${encodeURIComponent(projectId)}/f/${encodeURIComponent(featureId)}/layout`);
    } catch (error) {
      toast(error.message, { quiet: true });
    } finally {
      openingExample = false;
      button.disabled = false;
      button.classList.remove('busy');
    }
  }

  function paint() {
    const { projects, errors, kits, me } = getState();
    const visitor = me?.owner === false;
    newBtn.hidden = visitor;
    newConcept.hidden = visitor;
    refactor.hidden = visitor || !withCode(projects).length;
    list.classList.toggle('rise', !list.dataset.painted);
    list.dataset.painted = '1';
    if (errors.projects && !projects) {
      count.textContent = '';
      filter.hidden = true;
      return clear(list, stateBlock({ glyph: 'folder', title: 'The projects could not be loaded', text: errors.projects, acts: [h('button.btn', { type: 'button', onclick: () => actions.loadProjects() }, 'Try again')] }));
    }
    if (!projects) {
      count.textContent = 'Loading';
      return clear(list, skeleton(4));
    }
    count.textContent = visitor
      ? `${plural(projects.length, 'project')} shared with you.`
      : projects.length ? `${plural(projects.length, 'project')}. Each has its own brief, rules and agents.` : 'A project is one product: where it ships, how your team works, and its features.';
    filter.hidden = projects.length < FILTER_FROM && !filter.value;
    if (!projects.length) {
      return clear(list, stateBlock(visitor
        ? { glyph: 'folder', title: 'Nothing is shared yet', text: 'The owner has no project here yet. It will appear when they add one.' }
        : {
          glyph: 'folder', title: 'No projects yet',
          text: 'Start your own project or explore a finished phone prototype and its spec. The example opens without signing in to an agent.',
          acts: [h('button.btn.pri', { type: 'button', disabled: openingExample, onclick: (event) => example(event.currentTarget) }, icon('play'), 'Open Trail Notes example')],
        }));
    }
    const q = filter.value.trim().toLowerCase();
    const sorted = [...projects]
      .filter((p) => !q || `${p.name} ${p.dir ?? ''} ${targetsText(p.targets, kits)}`.toLowerCase().includes(q))
      .sort((a, b) => String(b.updated ?? '').localeCompare(String(a.updated ?? '')));
    if (!sorted.length) {
      return clear(list, stateBlock({ glyph: 'search', title: 'Nothing matches', text: `No project has “${filter.value.trim()}” in its name, folder or targets.`, acts: [h('button.btn', { type: 'button', onclick: () => { filter.value = ''; paint(); filter.focus(); } }, 'Show all')] }));
    }
    // Two projects with one name are told apart by their folder, which is always shown.
    repaint(list, h(`div.lst.hm-lst${list.dataset.rows ? '.still' : ''}`, { attrs: { role: 'table' } },
      h('div.lst-h', { attrs: { role: 'row' } }, ['Project', 'Ships to', 'Kit', 'Features', 'Last change'].map((t) => h('span', { attrs: { role: 'columnheader' } }, t))),
      sorted.map((p, i) => h(`a.lst-r${p.error ? '.broken' : ''}`, { href: `/p/${encodeURIComponent(p.id)}`, data: { k: `p-${p.id}`, v: `${p.updated ?? ''}|${p.name}|${Array.isArray(p.features) ? p.features.length : p.features ?? 0}|${p.error ?? ''}` }, style: { '--i': Math.min(i, 12) }, attrs: { role: 'row' } },
        h('span.lst-t', h('strong', { title: p.name }, p.name), h('span', { title: p.dir ?? '' }, p.dir ? tailDir(p.dir) : 'No folder')),
        p.error
          ? h('span.hm-err', { title: p.error }, h('i.tag.ink', 'cannot be read'), h('span', p.error))
          : [
            h('span.lst-c.hm-tg', { title: targetsText(p.targets, kits) }, targetsText(p.targets, kits)),
            h('span.lst-c.hm-kit', kitName(p.kit, kits)),
            h('span.lst-n.hm-n', String(Array.isArray(p.features) ? p.features.length : p.features ?? 0)),
          ],
        h('span.lst-n', p.updated ? relTime(p.updated) : 'Never')))));
    list.dataset.rows = '1';
    markChanged(list, '.lst-r');
  }

  return () => cleanups.forEach((fn) => fn());
}

/** Projects that may have code: those with a folder. The project page checks for code before it offers the form. */
const withCode = (projects) => (projects ?? []).filter((p) => p.dir && !p.error);

/** Refactor UI/UX from home: straight to the one project with code, or a choice of them first. */
async function refactorWhich(navigate) {
  const list = withCode(getState().projects);
  const go = (id) => navigate(`/p/${encodeURIComponent(id)}?refactor`);
  if (list.length === 1) return go(list[0].id);
  let chosen = list[0]?.id;
  const pick = formPicker('refactor-project', 'Project', list.map((p) => ({ id: p.id, name: p.name })), chosen, (id) => { chosen = id; });
  const ok = await dialog({ title: 'Refactor UI/UX', sub: 'Which project has the feature?', body: h('div.field', h('span.lbl', 'Project'), pick), actions: [{ label: 'Cancel' }, { label: 'Continue', primary: true, on: () => chosen }] });
  if (ok) go(ok);
}

// Projects often share a long start of their path; the end is what tells them apart.
function tailDir(dir) {
  const short = shortDir(dir);
  const sep = short.includes('\\') ? '\\' : '/';
  const parts = short.split(sep);
  return parts.length > 4 ? [parts[0], '…', ...parts.slice(-2)].join(sep) : short;
}
const kitName = (id, kits) => (id ? kits?.components?.find((c) => c.id === id)?.name ?? id : 'None');
function targetsText(targets, kits) {
  const ids = (targets ?? []).map((t) => (typeof t === 'string' ? t.split('/')[0] : t.id));
  return ids.length ? ids.map((id) => targetName(id, kits)).join(', ') : 'None yet';
}

// ---------- new project ----------

/** The new project dialog: name, its code folders with their labels, where it ships, the kit, and whose rules it starts from. */
export async function newProject(navigate, { concept = false } = {}) {
  if (document.querySelector('.dlg-scrim')) return;
  if (!getState().projects) await actions.loadProjects();
  const { kits, projects } = getState();
  const devices = kits?.devices ?? [];
  const components = kits?.components ?? [];
  const firstState = (d) => (d.id === 'duo' ? ['closed', 'open-landscape'] : [d.states?.[0]?.id ?? 'portrait']);
  const picked = new Map(devices.length ? [[devices[0].id, new Set(firstState(devices[0]))]] : []);

  const name = h('input.in', { attrs: { autofocus: true, maxlength: 80, placeholder: 'Habit tracker', 'aria-label': 'Name' } });
  const folders = folderEditor({
    folders: [{ label: '', path: '' }],
    empty: 'No folder. The project is kept in Playout’s own folder, and research works only from what you tell it.',
    onChange: () => { forget(); paintPlacement(); },
  });
  // Folders that already hold code and plans (PL-056): where their backlog goes, asked before reading.
  let placement = 'primary';
  const placementBox = h('div.field.np-place');
  function paintPlacement() {
    const list = filled().filter((f) => f.label);
    placementBox.hidden = concept || list.length < 2;
    if (placementBox.hidden) return;
    placementBox.replaceChildren(h('span.lbl', 'Backlog placement', h('em', 'when adopting')),
      h('div.seg', { attrs: { role: 'radiogroup', 'aria-label': 'Backlog placement' } }, [['primary', `One backlog in ${list[0].label}`], ['each', 'One in each repository']].map(([value, words]) => h(`button${placement === value ? '.on' : ''}`, {
        type: 'button', attrs: { role: 'radio', 'aria-checked': String(placement === value) }, onclick: () => { placement = value; paintPlacement(); },
      }, words))));
  }
  const kit = formPicker('np-kit', 'Component kit',
    [...components.map((c) => ({ id: c.id, name: c.name })), { id: '', name: 'None for now' }],
    '');
  const others = (projects ?? []).filter((p) => !p.error);
  // Two projects of one name are told apart by their folder.
  const label = (p) => (others.filter((x) => x.name === p.name).length > 1 ? `${p.name} (${p.dir ? p.dir.split(/[\\/]/).filter(Boolean).at(-1) : p.id})` : p.name);
  const from = formPicker('np-from', 'Start its rules from',
    [{ id: '', name: 'Playout’s defaults' }, ...others.map((p) => ({ id: p.id, name: label(p) }))], '');
  const devicesBox = h('div.np-devs');
  const press = () => name.closest('.dlg')?.querySelector('.dlg-f .btn.pri')?.click();

  // A folder that is not there is made only when the person says so, and only the ones they were told about.
  const missing = h('small.np-missing', { attrs: { role: 'status', 'aria-live': 'polite' } });
  let toMake = new Set();
  let offered = null;
  const forget = () => { if (!offered) return; missing.replaceChildren(); offered = null; };
  function offer(folder, said) {
    offered = folder;
    const make = h('button.lk', { type: 'button', onclick: () => { toMake.add(folder); offered = null; press(); } }, 'Create this folder');
    missing.replaceChildren(h('span', said), ' ', make);
    requestAnimationFrame(() => make.focus());
  }
  // Rows left empty are skipped. A problem's index is among the rows that are filled in: `rows[i]` is its row.
  const filledRows = () => folders.value().map((folder, row) => ({ folder, row })).filter(({ folder }) => folder.label || folder.path);
  const filled = () => filledRows().map(({ folder }) => folder);
  const problemsNow = () => {
    const rows = filledRows();
    return folderProblems(rows.map((r) => r.folder), { full: true }).map((p) => ({ ...p, row: p.index === null ? null : rows[p.index]?.row }));
  };
  // The rows to mend, in yellow, until each is fixed.
  const markFolders = (problems) => {
    for (const p of problems) {
      const el = p.row === null || p.row === undefined ? folders.el : folders.field(p.row, p.field ?? 'path');
      holdOn(el, () => !problemsNow().some((q) => q.row === p.row && q.field === p.field));
    }
  };

  function paintDevices() {
    repaint(devicesBox,
      devices.length ? [
        h('div.np-grid', devices.map((d) => {
          const on = picked.has(d.id);
          return h(`button.np-dev${on ? '.on' : ''}`, {
            type: 'button', data: { k: `np-${d.id}` }, attrs: { 'aria-pressed': String(on) },
            onclick: () => { if (on) picked.delete(d.id); else picked.set(d.id, new Set(firstState(d))); paintDevices(); },
          }, outline(d.id, firstState(d)[0], { height: 46, width: 62 }), h('span.np-dev-n', h(`i.box${on ? '.on' : ''}`), h('span', d.name)));
        })),
        devices.filter((d) => picked.has(d.id) && d.states.length > 1).map((d) => h('div.np-states',
          h('span', d.name),
          chips(`np-${d.id}`, d.states.map((s) => ({ id: s.id, name: s.label, on: picked.get(d.id).has(s.id) })), (sid, on) => {
            const set = picked.get(d.id);
            if (on) set.add(sid); else if (set.size > 1) set.delete(sid); else toast(`${d.name} needs at least one state.`, { quiet: true });
            paintDevices();
          }))),
      ] : h('p.dimmer.np-none', 'The device kit did not load. The project starts with an iPhone; change it later in its settings.'));
  }
  paintDevices();

  name.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    press();
  });

  const created = await dialog({
    title: concept ? 'Design a concept' : 'New project',
    sub: concept ? 'Start with a product idea and the devices it should reach.' : 'One product: where it ships and how your team works. Every setting can change later.',
    wide: true,
    cls: 'np-dlg',
    body: h('div.np',
      h('div.field', h('label', 'Name'), name),
      concept ? null : h('div.field', h('span.lbl', 'Code folders', h('em', 'optional')), folders.el,
        h('small', 'Each folder the product’s code is in, such as the app and its API. The label tells people and agents which folder is which. Agents read and change these folders and nothing else. Playout keeps its own files in the first one.'),
        missing),
      concept ? null : placementBox,
      concept ? null : h('small.np-adopt', 'Folders with plans already? Read planning files proposes a structure and asks before changing anything. Reading changes nothing.'),
      h('div.field', h('span.lbl', 'Ships to'), devicesBox),
      h('div.np-two',
        h('div.field', h('label', 'Component kit'), kit, h('small', 'Optional. Use the kit your app uses.')),
        others.length ? h('div.field', h('label', 'Start its rules from'), from, h('small', 'Another project gives its AGENTS.md, playbook with its spec template, allowance and agents.')) : null)),
    actions: [
      { label: 'Cancel' },
      ...(concept ? [] : [{
        label: 'Read planning files',
        on: async () => {
          const n = name.value.trim();
          if (!n) { name.setAttribute('aria-invalid', 'true'); name.focus(); throw new Error('Give the project a name.'); }
          name.removeAttribute('aria-invalid');
          const list = filled();
          if (!list.length) throw new Error('Add the folders to adopt first.');
          const problems = problemsNow();
          if (problems.length) { markFolders(problems); throw new Error(problems[0].text); }
          const proposal = await request('POST', '/api/adoptions', { name: n, folders: list, primary: list[0].label, placement });
          return { adoption: proposal.id };
        },
      }]),
      {
        label: concept ? 'Continue to brief' : 'Create project', primary: true,
        on: async (dlg) => {
          const n = name.value.trim();
          if (!n) { name.setAttribute('aria-invalid', 'true'); name.focus(); throw new Error('Give the project a name.'); }
          name.removeAttribute('aria-invalid');
          if (devices.length && !picked.size) throw new Error('Pick at least one place it ships to.');
          const targets = [...picked].map(([id, states]) => ({ id, states: [...states] }));
          const list = filled();
          const rows = filledRows().map((r) => r.row);
          const problems = problemsNow();
          if (problems.length) { markFolders(problems); throw new Error(problems[0].text); }
          const create = list.map((f) => f.path).filter((p) => toMake.has(p));
          forget();
          try {
            const project = await actions.createProject({ name: n, folders: list, create, kit: kit.value || null, targets: targets.length ? targets : undefined });
            return { project, asked: { folder: list[0]?.path ?? '', from: from.value } };
          } catch (error) {
            const at = list.findIndex((f) => f.path === error.body?.folder);
            if (at >= 0) markFolders([{ row: rows[at], field: 'path' }]);
            else if (Number.isInteger(error.body?.index)) markFolders([{ row: rows[error.body.index], field: error.body.field }]);
            if (!error.body?.missing || toMake.has(error.body.folder)) throw error;
            offer(error.body.folder, error.message);
            dlg.shake();
            return undefined;
          }
        },
      },
    ],
  });
  if (!created) return;
  if (created.adoption) return navigate(`/adopt/${created.adoption}`);
  const { project, asked } = created;
  const path = `/p/${encodeURIComponent(project.id)}`;
  // A folder, or a folderless project of the same name, that Playout already had is opened, not made again:
  // what was typed here does not overwrite a person's files.
  if (project.outcome === 'opened an existing project') {
    toast(asked.folder ? 'That folder was already a Playout project. It was opened as it is.' : `There was already a project called ${project.name} without a folder. It was opened as it is.`, { quiet: true, ms: 7000 });
    return navigate(concept ? `${path}?concept` : path);
  }
  try {
    const left = asked.from ? await startFrom(project, asked.from) : null;
    if (left) toast(left, { quiet: true, ms: 8000 });
  } catch (error) {
    toast(`The project was made, but not everything was set: ${error.message}`, { quiet: true, ms: 8000 });
  }
  navigate(concept ? `${path}?concept` : `${path}/settings/product?new=1`);
}

/** Where a copied spec template goes: its own name when it is a file of templates/, else a name made from it. */
const templateCopy = (template) => (TEMPLATE_PATH.test(template) ? template
  : `templates/${template.split('/').at(-1).replace(/\.md$/i, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[._-]+/, '') || 'ours'}.md`);

/** Gives a new project another project's rules. Resolves to a sentence about what could not come along, or null. */
async function startFrom(project, from) {
  const source = await api.project(from);
  const theirs = source.settings;
  const settings = { ...project.settings };
  let left = null;
  for (const key of ['unit', 'playbook', 'routing']) if (theirs[key] !== undefined) settings[key] = theirs[key];
  if (theirs.allowance && !theirs.allowance.default) {
    const me = getState().me;
    settings.allowance = { ...theirs.allowance, by: me?.name ?? theirs.allowance.by, on: new Date().toLocaleDateString('en-CA'), basis: `Copied from ${source.name}. ${theirs.allowance.basis ?? ''}`.trim() };
  }
  // A team's own spec template is a file. It has to be here before playout.json may name it.
  const template = theirs.playbook?.template;
  if (template && !Object.hasOwn(BUILTIN_TEMPLATES, template)) {
    const name = typeof theirs.templateText === 'string' ? templateCopy(template) : null;
    if (name) await api.writeTemplate(project.id, name, theirs.templateText, fileBase(await api.project(project.id), name, 'from'));
    else left = `${source.name} names a spec template, ${templateName(template)}, that it has no file for. The new project writes with ${templateName('gwt')}.`;
    settings.playbook = { ...theirs.playbook, template: name ?? 'gwt' };
  }
  // Each write names its own file's revision as the new project was read: a write of one file does not change another's.
  if (source.teamMd?.trim()) await api.writeProjectFile(project.id, 'AGENTS.md', source.teamMd, fileBase(project, 'AGENTS.md', 'from'));
  await api.writeProjectFile(project.id, 'playout.json', fileText(settings), fileBase(project, 'playout.json', 'from'));
  return left;
}
