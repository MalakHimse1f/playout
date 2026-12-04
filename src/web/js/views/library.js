import { DV } from '/kits/devices/devices.js';
import { components, docFor, groups, kits, libraryComponent, nameFor, placement, screenComponents, sheetSources } from '/core/library.js';
import { frameSize, renderFrame } from '/core/wire.js';
import { formPicker } from '../controls.js';
import { libraryReplay, playLibraryEntries } from '../library-entry.js';
import { clear, dialog, h } from '../ui.js';

const choice = { id: '', name: 'No kit' };

function sourceFor(id, kit, target, mode) {
  if (!kit) return null;
  if (kit === 'swiftui' && id === 'side-panel') return sheetSources.inspector;
  if (id !== 'bottom-sheet' && id !== 'side-panel') return docFor(id, kit);
  if (kit === 'swiftui' && target === 'duo') return sheetSources.duo;
  if (kit === 'swiftui' && mode === 'cover') return sheetSources.compact;
  return sheetSources[kit] ?? kits[kit].source;
}

const sample = { body: [{ t: 'text', s: 'headline', v: 'Your items' },
  { t: 'list', c: [{ t: 'row', title: 'First item' }, { t: 'row', title: 'Second item' }, { t: 'row', title: 'Third item' }] }] };

function specimen(id, target, pose, kit, deviceKit) {
  const opts = { library: { ids: [id], target, kit }, deviceKit };
  const { w, h: height } = frameSize(target, pose, sample, opts);
  const frame = h('div.lib-device', { attrs: { 'aria-hidden': 'true' } });
  frame.innerHTML = renderFrame(target, pose, sample, opts);
  // A single variable sizes the drawing with both height and width limits.
  frame.style.setProperty('--lib-fit', `min(calc((100cqw - 28px) / ${w}), calc(var(--lib-preview-height) / ${height}), 15px)`);
  return frame;
}

export function libraryBrowser({ layout, screen, devices = DV.targets, initialTarget, initialPose, change } = {}) {
  let kit = layout?.libraryKit ?? '';
  let at = screen?.id ?? layout?.screens[0]?.id;
  let target = initialTarget ?? devices[0]?.id ?? DV.targets[0].id;
  let pose = initialPose ?? (devices.find(({ id }) => id === target) ?? DV.targets[0]).states[0]?.id;
  let id = 'bottom-sheet';
  let busy = false;
  const filters = h('div.lib-filters');
  const list = h('nav.lib-list', { attrs: { 'aria-label': 'Components' } });
  const preview = h('section.lib-preview');
  const result = h('p.lib-status', { attrs: { role: 'status' } });
  const root = h('div.lib-browser', filters, h('div.lib-workspace', list, preview));
  const label = (name, input) => h('div.lib-filter', h('span', name), input);
  const device = () => devices.find((item) => item.id === target) ?? DV.targets[0];
  const current = () => layout?.screens.find(({ id: key }) => key === at);

  function chooseTarget(next) {
    target = next;
    pose = device().states[0]?.id;
  }

  function paintFilters() {
    clear(filters,
      layout && !screen ? label('Screen', formPicker('lib-screen', 'Screen', layout.screens, at, (next) => {
        at = next; paintList(); paintPreview();
      })) : null,
      !layout ? label('Component kit', formPicker('lib-kit', 'Component kit', [choice, ...Object.entries(kits).map(([id, { name }]) => ({ id, name }))], kit, (next) => {
        kit = next;
        const match = kit && kits[kit].targets[0];
        if (match && !kits[kit].targets.includes(target)) chooseTarget(match);
        paintFilters(); paintPreview();
      })) : null,
      label('Device', formPicker('lib-device', 'Device', devices, target, (next) => {
        chooseTarget(next); paintFilters(); paintPreview();
        filters.querySelector('[data-k="lib-device"]')?.focus({ preventScroll: true });
      })),
      label('Pose', formPicker('lib-pose', 'Pose', device().states.map(({ id, label }) => ({ id, name: label })), pose, (next) => {
        pose = next; paintPreview();
      })));
  }

  function paintList(focus = false) {
    const added = current() ? screenComponents(layout, current()) : [];
    clear(list, groups.map((group) => h('div.lib-group',
      h('h3', group),
      components.filter((item) => item.group === group).map((item) =>
        h('button.lib-option', { type: 'button', data: { component: item.id }, attrs: { 'aria-pressed': String(id === item.id) },
          onclick() { id = item.id; paintList(true); paintPreview(); } },
        h('span', item.title), added.includes(item.id) ? h('small', 'Added') : item.web ? h('small.lib-web', 'Web') : null)))));
    if (focus) {
      const active = list.querySelector('[aria-pressed="true"]');
      active?.focus({ preventScroll: true });
      active?.scrollIntoView({ block: 'nearest' });
    }
  }

  function paintPreview({ play = true } = {}) {
    const item = libraryComponent(id);
    const localKit = device()?.kit;
    const { regions } = localKit ? DV.viewportForKit(localKit, pose) : DV.viewport(target, pose);
    const shown = placement(id, target, regions, kit);
    const name = nameFor(id, kit, target);
    const source = name && sourceFor(id, kit, target, shown.mode);
    const added = current() && screenComponents(layout, current()).includes(id);
    const drawing = specimen(id, target, pose, kit, localKit);
    const replay = libraryReplay(() => playLibraryEntries(drawing));
    replay.hidden = !shown.entry;
    const action = current() && change ? h('button.btn.sm.pri', { type: 'button', disabled: busy,
      onclick: async () => {
        const screenId = at, component = id;
        let addedNow = false;
        busy = true;
        paintPreview({ play: false });
        try {
          const updated = await change({ kind: 'library', screen: screenId, component, value: !added });
          if (updated?.record?.stage.layout) {
            layout = { ...layout, ...updated.record.stage.layout };
            result.textContent = added ? `${item.title} removed.` : `${item.title} added.`;
            addedNow = !added && at === screenId && id === component;
          }
        } finally {
          busy = false;
          paintList();
          paintPreview({ play: addedNow });
          preview.querySelector('.lib-actions button')?.focus({ preventScroll: true });
        }
      } }, added ? 'Remove from screen' : 'Add to screen') : null;
    clear(preview,
      h('div.lib-detail', h('h2', item.title, item.web ? h('small.lib-web', 'Web pattern') : null), h('p', item.description),
        name ? h('p.lib-api', h('span', kits[kit].name), h('code', name)) :
          kit && kits[kit].targets.includes(target) ? h('p.lib-no-match', `No direct match in ${kits[kit].name}.`) : null),
      h('figure.lib-figure', h('div.lib-stage.dots', drawing),
        h('figcaption', h('span', shown.caption, shown.coverBar ? ' · Controls on the side' : null), replay)),
      source ? h('a.lk.lib-source', { href: source, target: '_blank', rel: 'noopener noreferrer' }, 'Platform reference') : null,
      action ? h('div.lib-actions', action, result) : null);
    if (play && shown.entry) requestAnimationFrame(() => playLibraryEntries(drawing));
  }

  paintFilters();
  paintList();
  paintPreview();
  return root;
}

export function openComponentLibrary(options) {
  return dialog({ title: 'Component library', sub: options.screen?.name, wide: true, cls: 'lib-dialog',
    body: libraryBrowser(options), actions: [{ label: 'Done' }] });
}

export function mountLibrary(root) {
  document.title = 'Component library · Playout';
  clear(root, h('main.lib-page.dots', h('div.lib-shell',
    h('header.lib-header', h('a.lk', { href: '/' }, 'Projects'), h('h1', 'Component library'),
      h('p', 'Browse common patterns and see how they fit different devices. Add them to a screen in Layout.')),
    libraryBrowser())));
  return () => clear(root);
}
