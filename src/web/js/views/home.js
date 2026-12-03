// Home: every project Playout knows, and "New project".

import { api } from '../api.js';
import { actions, getState, select } from '../state.js';
import { topBar, seatControl, stateBlock, skeleton } from '../chrome.js';
import { clear, dialog, h, icon, keys, plural, relTime, shortDir, toast } from '../ui.js';
import { targetName } from '../steps/common.js';
import { chips, outline, repaint } from '../settings/parts.js';
import { fileText } from '../settings/model.js';

const FILTER_FROM = 7; // projects before a filter earns its place

export function mount(root, _params, { navigate }) {
  const cleanups = [];
  const list = h('section.card.soft.hm-list', { attrs: { 'aria-label': 'Projects' } });
  const count = h('p');
  const filter = h('input.in.hm-filter', { type: 'search', hidden: true, attrs: { 'aria-label': 'Filter projects', placeholder: 'Filter by name, folder or target' } });
  const create = () => { if (getState().me?.owner !== false) newProject(navigate); };
  const newBtn = h('button.btn.pri', { type: 'button', onclick: create }, icon('plus'), 'New project', h('kbd', 'N'));
  const view = h('div.view',
    topBar({ crumbs: [{ label: 'Projects' }], right: [seatControl(cleanups)] }),
    h('div.page.dots', h('div.page-in',
      h('header.page-h.rise', h('div', h('h1', 'Projects'), count), h('div.acts', filter, newBtn)),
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

  function paint() {
    const { projects, errors, kits, me } = getState();
    const visitor = me?.owner === false;
    newBtn.hidden = visitor;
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
          text: 'Start one for the product you work on. A folder is optional: with one, research reads the code; without one, it says what it cannot know.',
          acts: [h('button.btn.pri', { type: 'button', onclick: create }, 'New project')],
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
      sorted.map((p, i) => h(`a.lst-r${p.error ? '.broken' : ''}`, { href: `/p/${encodeURIComponent(p.id)}`, data: { k: `p-${p.id}` }, style: { '--i': Math.min(i, 12) }, attrs: { role: 'row' } },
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
  }

  return () => cleanups.forEach((fn) => fn());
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

const APPLE_TOUCH = ['iphone', 'duo', 'ipad'];

/** The new project dialog: name, an optional folder, where it ships, the kit, and whose rules it starts from. */
export async function newProject(navigate) {
  if (document.querySelector('.dlg-scrim')) return;
  if (!getState().projects) await actions.loadProjects();
  const { kits, projects } = getState();
  const devices = kits?.devices ?? [];
  const components = kits?.components ?? [];
  const firstState = (d) => (d.id === 'duo' ? ['closed', 'open-landscape'] : [d.states?.[0]?.id ?? 'portrait']);
  const picked = new Map(devices.length ? [[devices[0].id, new Set(firstState(devices[0]))]] : []);
  let kitChosen = false;

  const name = h('input.in', { attrs: { autofocus: true, maxlength: 80, placeholder: 'Habit tracker', 'aria-label': 'Name' } });
  const dir = h('input.in.mono', { attrs: { placeholder: 'C:\\code\\habit-tracker', 'aria-label': 'Folder', spellcheck: 'false', autocapitalize: 'off' } });
  const kit = h('select.sel', { attrs: { 'aria-label': 'Component kit' } },
    components.map((c) => h('option', { value: c.id }, c.name)),
    h('option', { value: '' }, 'None for now'));
  kit.addEventListener('change', () => { kitChosen = true; });
  const others = (projects ?? []).filter((p) => !p.error);
  // Two projects of one name are told apart by their folder.
  const label = (p) => (others.filter((x) => x.name === p.name).length > 1 ? `${p.name} (${p.dir ? p.dir.split(/[\\/]/).filter(Boolean).at(-1) : p.id})` : p.name);
  const from = h('select.sel', { attrs: { 'aria-label': 'Start its rules from' } },
    h('option', { value: '' }, 'Playout’s defaults'),
    others.map((p) => h('option', { value: p.id }, label(p))));
  const devicesBox = h('div.np-devs');

  function suggestKit() {
    if (kitChosen) return;
    kit.value = [...picked.keys()].some((id) => APPLE_TOUCH.includes(id)) || !picked.size ? components[0]?.id ?? '' : '';
  }

  function paintDevices() {
    repaint(devicesBox,
      devices.length ? [
        h('div.np-grid', devices.map((d) => {
          const on = picked.has(d.id);
          return h(`button.np-dev${on ? '.on' : ''}`, {
            type: 'button', data: { k: `np-${d.id}` }, attrs: { 'aria-pressed': String(on) },
            onclick: () => { if (on) picked.delete(d.id); else picked.set(d.id, new Set(firstState(d))); suggestKit(); paintDevices(); },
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
  suggestKit();
  paintDevices();

  name.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    name.closest('.dlg')?.querySelector('.dlg-f .btn.pri')?.click();
  });

  const created = await dialog({
    title: 'New project',
    sub: 'One product: where it ships and how your team works. Every setting can change later.',
    wide: true,
    cls: 'np-dlg',
    body: h('div.np',
      h('div.field', h('label', 'Name'), name),
      h('div.field', h('label', 'Folder', h('em', 'optional')), dir,
        h('small', 'The full path of the product’s repository: research reads the code there. Leave it empty to keep the project in Playout’s own folder; research then works only from what you tell it.')),
      h('div.field', h('span.lbl', 'Ships to'), devicesBox),
      h('div.np-two',
        h('div.field', h('label', 'Component kit'), kit, h('small', 'What wireframes are drawn from.')),
        others.length ? h('div.field', h('label', 'Start its rules from'), from, h('small', 'Another project gives its AGENTS.md, playbook, allowance and agents.')) : null)),
    actions: [
      { label: 'Cancel' },
      {
        label: 'Create project', primary: true,
        on: async (dlg) => {
          const n = name.value.trim();
          if (!n) { name.setAttribute('aria-invalid', 'true'); name.focus(); throw new Error('Give the project a name.'); }
          name.removeAttribute('aria-invalid');
          if (devices.length && !picked.size) throw new Error('Pick at least one place it ships to.');
          const targets = [...picked].map(([id, states]) => ({ id, states: [...states] }));
          const folder = dir.value.trim().replace(/^"(.*)"$/, '$1');
          const twin = folder ? null : await twinOf(n);
          if (twin) { name.focus(); throw new Error(`“${twin}” already uses that name without a folder, and Playout would open it instead. Choose another name, or give this one a folder.`); }
          const project =await actions.createProject({ name: n, dir: folder || undefined, kit: kit.value || undefined, targets: targets.length ? targets : undefined });
          return { project, asked: { name: n, folder, kit: kit.value, targets, from: from.value } };
        },
      },
    ],
  });
  if (!created) return;
  const { project, asked } = created;
  const path = `/p/${encodeURIComponent(project.id)}`;
  // A folder that already had Playout files keeps them: what was typed here does not overwrite a person's files.
  const kept = asked.folder && (project.settings?.name !== asked.name
    || JSON.stringify((project.settings?.targets ?? []).map((t) => t.id ?? t).sort()) !== JSON.stringify(asked.targets.map((t) => t.id).sort()));
  if (kept) {
    toast('That folder already had Playout files. They were kept as they are.', { ms: 6000 });
    return navigate(path);
  }
  try {
    await startFrom(project, asked);
  } catch (error) {
    toast(`The project was made, but not everything was set: ${error.message}`, { quiet: true, ms: 8000 });
  }
  navigate(`${path}/settings/product?new=1`);
}

// A project without a folder is kept under its name (store.js addProject), so a second one of that
// name would silently be the first. The slug rule is the server's.
const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'project';

async function twinOf(name) {
  await actions.loadProjects();
  const tail = new RegExp(`[\\\\/]projects[\\\\/]${slug(name)}$`, 'i');
  for (const p of getState().projects ?? []) {
    if (!p.dir || !tail.test(p.dir)) continue;
    const settings = p.error ? null : (await api.project(p.id)).settings;
    if (!settings || !settings.repo) return p.name;
  }
  return null;
}

/** What creating alone cannot say: no kit at all, and the rules of another project. */
async function startFrom(project, asked) {
  const settings = { ...project.settings };
  let changed = false;
  if (!asked.kit && settings.kit) { settings.kit = null; changed = true; }
  if (asked.from) {
    const source = await api.project(asked.from);
    const theirs = source.settings;
    for (const key of ['unit', 'playbook', 'routing', 'research']) if (theirs[key] !== undefined) settings[key] = theirs[key];
    if (theirs.allowance) {
      const me = getState().me;
      settings.allowance = { ...theirs.allowance, by: me?.name ?? theirs.allowance.by, on: new Date().toLocaleDateString('en-CA'), basis: `Copied from ${source.name}. ${theirs.allowance.basis ?? ''}`.trim() };
    }
    changed = true;
    if (source.teamMd?.trim()) await api.writeProjectFile(project.id, 'AGENTS.md', source.teamMd);
  }
  if (changed) await api.writeProjectFile(project.id, 'playout.json', fileText(settings));
}
