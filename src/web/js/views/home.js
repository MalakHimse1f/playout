// Home: every project Playout knows, and "New project".

import { actions, getState, select } from '../state.js';
import { topBar, seatControl, stateBlock, skeleton } from '../chrome.js';
import { clear, dialog, h, icon, keys, plural, relTime, shortDir } from '../ui.js';
import { targetName } from '../steps/common.js';

export function mount(root, _params, { navigate }) {
  const cleanups = [];
  const list = h('section.card.soft.hm-list', { attrs: { 'aria-label': 'Projects' } });
  const count = h('p');
  const newBtn = h('button.btn.pri', { type: 'button', onclick: () => newProject(navigate) }, icon('plus'), 'New project', h('kbd', 'N'));
  const view = h('div.view',
    topBar({ crumbs: [{ label: 'Projects' }], right: [seatControl(cleanups)] }),
    h('div.page.dots', h('div.page-in',
      h('header.page-h.rise', h('div', h('h1', 'Projects'), count), h('div.acts', newBtn)),
      list)));
  root.append(view);
  document.title = 'Projects · Playout';

  actions.closeProject();
  actions.loadProjects();
  cleanups.push(keys('n', () => newProject(navigate)));
  cleanups.push(select((s) => [s.projects, s.loading.projects, s.errors.projects, s.kits], () => paint()));

  function paint() {
    const { projects, loading, errors, kits } = getState();
    list.classList.toggle('rise', !list.dataset.painted);
    list.dataset.painted = '1';
    if (errors.projects && !projects) {
      count.textContent = '';
      return clear(list, stateBlock({ glyph: 'folder', title: 'The projects could not be loaded', text: errors.projects, acts: [h('button.btn', { type: 'button', onclick: () => actions.loadProjects() }, 'Try again')] }));
    }
    if (!projects) {
      count.textContent = 'Loading';
      return clear(list, skeleton(4));
    }
    count.textContent = projects.length ? `${plural(projects.length, 'project')}. Each has its own brief, rules and agents.` : 'A project is one product: where it ships, how your team works, and its features.';
    if (!projects.length) {
      return clear(list, stateBlock({
        glyph: 'folder', title: 'No projects yet',
        text: 'Start one for the product you work on. A folder is optional: with one, research reads the code; without one, it says what it cannot know.',
        acts: [h('button.btn.pri', { type: 'button', onclick: () => newProject(navigate) }, 'New project')],
      }));
    }
    const sorted = [...projects].sort((a, b) => String(b.updated ?? '').localeCompare(String(a.updated ?? '')));
    clear(list, h('div.lst.hm-lst', { attrs: { role: 'table' } },
      h('div.lst-h', { attrs: { role: 'row' } }, ['Project', 'Ships to', 'Kit', 'Features', 'Last change'].map((t) => h('span', { attrs: { role: 'columnheader' } }, t))),
      sorted.map((p, i) => h('a.lst-r', { href: `/p/${encodeURIComponent(p.id)}`, style: { '--i': i }, attrs: { role: 'row' } },
        h('span.lst-t', h('strong', p.name), h('span', { title: p.dir ?? '' }, p.dir ? shortDir(p.dir) : 'No folder')),
        h('span.lst-c.hm-tg', targetsText(p.targets, kits)),
        h('span.lst-c.hm-kit', kitName(p.kit, kits)),
        h('span.lst-n', String(Array.isArray(p.features) ? p.features.length : p.features ?? 0)),
        h('span.lst-n', p.updated ? relTime(p.updated) : 'Never')))),
    loading.projects ? null : null);
  }

  return () => cleanups.forEach((fn) => fn());
}

const kitName = (id, kits) => kits?.components?.find((c) => c.id === id)?.name ?? id ?? 'None';
function targetsText(targets, kits) {
  const ids = (targets ?? []).map((t) => (typeof t === 'string' ? t : t.id));
  return ids.length ? ids.map((id) => targetName(id, kits)).join(', ') : 'None yet';
}

const stateId = (s) => (typeof s === 'string' ? s : s.id);
const stateLabel = (s) => (typeof s === 'string' ? s.replace(/-/g, ' ') : s.label ?? s.id);

/** The new project dialog: name, an optional folder, kit, and the devices it ships to with their states. */
export async function newProject(navigate) {
  const { kits } = getState();
  const devices = kits?.devices ?? [];
  const components = kits?.components ?? [];
  const picked = new Map(devices.length ? [[devices[0].id, new Set([stateId(devices[0].states?.[0] ?? 'portrait')])]] : []);

  const name = h('input.in', { attrs: { autofocus: true, maxlength: 80, placeholder: 'Habit tracker', 'aria-label': 'Name' } });
  const dir = h('input.in.mono', { attrs: { placeholder: 'C:\\code\\habit-tracker', 'aria-label': 'Folder', spellcheck: 'false' } });
  const kit = h('select.sel', { attrs: { 'aria-label': 'Component kit' } },
    components.map((c) => h('option', { value: c.id }, c.name)),
    h('option', { value: '' }, 'None for now'));
  const devicesBox = h('div.np-devs');

  function paintDevices() {
    clear(devicesBox, devices.length ? devices.map((d) => {
      const on = picked.has(d.id);
      const states = d.states ?? [];
      return h(`div.np-dev${on ? '.on' : ''}`,
        h(`button.ck-r${on ? '.on' : ''}`, { type: 'button', attrs: { 'aria-pressed': String(on) }, onclick: () => {
          if (on) picked.delete(d.id); else picked.set(d.id, new Set([stateId(states[0] ?? 'portrait')]));
          paintDevices();
        } }, h('i.box'), h('strong', d.name), h('span.dimmer', on ? plural(picked.get(d.id).size, 'state') : `${plural(states.length, 'state')} to choose from`)),
        on && states.length > 1 ? h('div.chips.np-states', states.map((st) => {
          const sid = stateId(st);
          const has = picked.get(d.id).has(sid);
          return h(`button.chip${has ? '.on' : ''}`, { type: 'button', attrs: { 'aria-pressed': String(has) }, onclick: () => {
            const set = picked.get(d.id);
            if (has && set.size > 1) set.delete(sid); else set.add(sid);
            paintDevices();
          } }, stateLabel(st));
        })) : null);
    }) : h('p.dimmer', { style: { fontSize: '12px' } }, 'The device kit did not load. The project starts with an iPhone; change it later in its settings.'));
  }
  paintDevices();

  const project = await dialog({
    title: 'New project',
    sub: 'One product: where it ships and how your team works. Every setting can change later.',
    wide: true,
    body: h('div.np',
      h('div.field', h('label', 'Name'), name),
      h('div.field', h('label', 'Folder', h('em', 'optional')), dir,
        h('small', 'The product’s repository. Research reads the code there. Leave it empty to keep the project in Playout’s own folder; research then says what it cannot know.')),
      h('div.field', h('label', 'Component kit'), kit, h('small', 'What the wireframes are drawn with and what research checks parts against.')),
      h('div.field', h('span.lbl', 'Ships to'), devicesBox)),
    actions: [
      { label: 'Cancel' },
      {
        label: 'Create project', primary: true,
        on: async (api) => {
          const n = name.value.trim();
          if (!n) { name.setAttribute('aria-invalid', 'true'); name.focus(); throw new Error('Give the project a name.'); }
          if (devices.length && !picked.size) throw new Error('Pick at least one device it ships to.');
          const targets = [...picked].map(([id, states]) => ({ id, states: [...states] }));
          return actions.createProject({ name: n, dir: dir.value.trim() || undefined, kit: kit.value || undefined, targets: targets.length ? targets : undefined });
        },
      },
    ],
  });
  if (project) navigate(`/p/${encodeURIComponent(project.id ?? project.slug ?? project.name)}`);
}
