import { componentById, components, kits, sheetSources } from '../../kits/library/components.js';

export { componentById, components, kits, sheetSources };

export const libraryComponent = (id) => Object.hasOwn(componentById, id) ? componentById[id] : null;

export function libraryKit(kit) {
  return kit?.status === 'built-in' && Object.hasOwn(kits, kit.id) ? kit.id : null;
}

export function nameFor(id, kit, target) {
  return kit && Object.hasOwn(kits, kit) && (!target || kits[kit].targets.includes(target))
    ? libraryComponent(id)?.names[kit] ?? null : null;
}

export function screenComponents(layout, screen) {
  const choices = layout.studio?.library?.[screen.id];
  return [...new Set([...(screen.library ?? []), ...Object.keys(choices ?? {})])]
    .filter((id) => libraryComponent(id) && (choices?.[id] ?? screen.library?.includes(id)));
}

export function screenLibrary(layout, screen, target) {
  return { ids: screenComponents(layout, screen), kit: layout.libraryKit, target };
}

const modes = {
  bottom: ['From the bottom', 'bottom'],
  cover: ['Full-screen cover', 'bottom'],
  centered: ['Centered sheet', 'center'],
  book: ['Shifts away from the fold', 'away'],
  seated: ['Fits below the fold', 'bottom'],
  inspector: ['Appears in the trailing column', 'side'],
  right: ['From the right', 'side'],
  left: ['From the left', 'left'],
  dialog: ['Appears in the center', 'center'],
  popover: ['Appears next to its control', 'anchor'],
  top: ['At the top', ''],
  tabs: ['At the bottom', ''],
  vertical: ['Controls along the side', ''],
  rail: ['Along the leading edge', ''],
  inline: ['In the screen content', ''],
  stack: ['Collapses into a single column', ''],
};

function bottomSheet(target, host, by) {
  const apple = ['iphone', 'ipad', 'duo', 'mac'].includes(target);
  if (apple && by.right && !by['strip-left'] && target === 'duo') return { mode: 'book', host: by.right };
  if (apple && by.bottom && target === 'duo') return { mode: 'seated', host: by.bottom };
  if (apple && host.cls.v === 'compact') return { mode: 'cover', host };
  if (apple && host.cls.h === 'regular') return { mode: 'centered', host };
  return { mode: by.top && by.bottom ? 'seated' : 'bottom', host };
}

/** Placement and entry in the current viewport. Measurements are wireframe proportions. */
export function placement(id, target, regions, kit) {
  const item = libraryComponent(id);
  if (!item || !regions.length) return null;
  const by = Object.fromEntries(regions.map((region) => [region.id, region]));
  const main = by['strip-left'] ? by.right : by.main || by.cover || by.left || regions[0];
  const host = by.bottom || by.right || main;
  let chosen = { mode: 'inline', host: by.left && !by['strip-left'] ? by.left : by.top || main };
  const apple = ['iphone', 'ipad', 'duo', 'mac'].includes(target);
  switch (id) {
    case 'bottom-sheet':
      chosen = bottomSheet(target, host, by);
      break;
    case 'side-panel':
      chosen = apple && host.cls.h === 'compact'
        ? bottomSheet(target, host, by)
        : { mode: apple ? 'inspector' : 'right', host };
      break;
    case 'dialog':
      chosen = { mode: 'dialog', host };
      break;
    case 'popover':
      chosen = apple && target !== 'mac' && host.cls.h === 'compact'
        ? bottomSheet(target, host, by)
        : { mode: 'popover', host };
      break;
    case 'navigation-bar':
      chosen = by.strip ? { mode: 'vertical', host: by.strip } : { mode: 'top', host: by.top || main };
      break;
    case 'tab-bar':
      chosen = by.strip ? { mode: 'vertical', host: by.strip }
        : target === 'ipad' ? { mode: 'top', host: main }
        : target === 'android-fold' && host.cls.h !== 'compact' && host.cls.v !== 'compact' && !by.bottom ? { mode: 'rail', host: by.left || main }
        : { mode: 'tabs', host };
      break;
    case 'sidebar':
      chosen = { mode: host.cls.h === 'compact' ? (apple ? 'stack' : 'left') : 'rail',
        host: by.sidebar || by.nav || (by['strip-left'] ? main : by.left) || main };
      if (by.sidebar || by.nav) chosen.hostedSidebar = true;
      break;
  }
  const { mode } = chosen;
  const [caption, entry] = modes[mode];
  const coverBar = target === 'duo' && by.strip && host.id === 'cover' && item.group === 'Overlays'
    && ['bottom', 'cover'].includes(mode) && ['bottom-sheet', 'side-panel', 'popover'].includes(id);
  return { ...chosen, caption, entry, coverBar, strip: by.strip,
    narrowSheet: kit === 'compose-material3' || target === 'android-fold',
    webEdge: ['web', 'windows'].includes(target) };
}

const line = '<i class="lbc-line"></i>';
const short = '<i class="lbc-line lbc-short"></i>';
const dot = '<i class="lbc-dot"></i>';
const pill = '<i class="lbc-pill"></i>';

function detail(id, mode, title) {
  if (['bottom', 'centered', 'cover', 'book', 'seated', 'inspector', 'right'].includes(mode)) {
    const grabber = ['bottom', 'book', 'seated'].includes(mode) ? '<i class="lbc-grabber"></i>' : '';
    return `${grabber}<div class="lbc-title">${title}</div>${line}${short}<div class="lbc-actions">${pill}${pill}</div>`;
  }
  switch (id) {
    case 'navigation-bar': return mode === 'vertical' ? `${dot}${dot}${dot}` : `${dot}<b>${title}</b>${dot}`;
    case 'tab-bar':
    case 'tabs': return [1, 2, 3].map(() => `<span>${dot}${short}</span>`).join('');
    case 'sidebar': return `<b>${title}</b>${short}${line}${line}${short}`;
    case 'dialog': return `<b>${title}</b>${line}<div class="lbc-actions">${pill}${pill}</div>`;
    case 'popover': return `<b>${title}</b>${line}${short}`;
    case 'button': return '<span>Continue</span>';
    case 'text-field': return '<span>Enter text</span>';
    case 'search-field': return `${dot}<span>Search</span>`;
    case 'switch': return '<i class="lbc-toggle"></i><span>On</span>';
    case 'checkbox': return '<i class="lbc-check">✓</i><span>Selected</span>';
    case 'picker': return '<span>Choose an option</span><b>⌄</b>';
    case 'segmented-control': return '<span>First</span><span>Second</span>';
    case 'list': return [1, 2, 3].map(() => `<span>${dot}${line}</span>`).join('');
    case 'card': return `<b>${title}</b>${line}${short}`;
    case 'progress': return '<i class="lbc-progress"></i>';
  }
  return '';
}

/** Draw settled components and mark entries that an interactive preview can play. */
export function libraryDrawing(library, regions) {
  const inline = new Map();
  const layers = new Map();
  const append = (map, id, html) => map.set(id, (map.get(id) ?? '') + html);
  for (const id of library?.ids ?? []) {
    const p = placement(id, library.target, regions, library.kit);
    if (!p) continue;
    const { title } = libraryComponent(id);
    const safe = p.host.safe ?? {};
    const style = `--lbc-top:${(safe.t ?? 0) / 19.65}em;--lbc-right:${(safe.r ?? 0) / 19.65}em;--lbc-bottom:${(safe.b ?? 0) / 19.65}em;--lbc-left:${(safe.l ?? 0) / 19.65}em`;
    const html = `<div class="lbc lbc-${p.mode} lbc-kind-${id}${p.narrowSheet ? ' lbc-width-limit' : ''}${p.webEdge ? ' lbc-web-edge' : ''}${p.hostedSidebar ? ' lbc-host-sidebar' : ''}" data-library-component="${id}" data-entry="${p.entry}" style="${style}">${detail(id, p.mode, title)}</div>`;
    append(p.mode === 'inline' ? inline : layers, p.host.id, html);
    if (p.coverBar) append(layers, p.strip.id, `<div class="lbc lbc-vertical lbc-sheet-controls" data-entry="center">${dot}${dot}</div>`);
  }
  return { inline, layers };
}

function approvedBinding(kit, node, targets) {
  if (kit?.status !== 'approved' || !node || !Object.hasOwn(kit.bindings ?? {}, node)) return null;
  const platform = { iphone: 'ios', ipad: 'ios', duo: 'ios', mac: 'mac', 'android-fold': 'android', web: 'web', windows: 'windows' };
  const matches = targets.some((target) => platform[target] === kit.platform || (kit.platform === 'desktop' && ['web', 'windows'].includes(target)));
  return !kit.platform || !targets.length || matches ? kit.bindings[node] : null;
}

export function partBinding(record, part, targets) {
  const fromRepo = record.stage.ground?.catalog?.find((entry) => entry.node === part.node
    && entry.footing === 'read' && entry.ref && entry.built_with === part.built_with);
  if (fromRepo) return fromRepo.built_with;

  const kit = record.kitWork;
  if (kit?.status === 'approved') return approvedBinding(kit, part.node, targets) ?? '';
  const id = part.library ?? components.find((item) => item.node === part.node)?.id;
  const selected = libraryKit(kit);
  return (targets.length ? targets.map((target) => nameFor(id, selected, target)).find(Boolean)
    : nameFor(id, selected)) ?? '';
}

export function componentLine(record, screen, id, targets = screen.states.map(({ target }) => target)) {
  const item = libraryComponent(id);
  const kit = libraryKit(record.kitWork);
  if (!item) return '';
  const team = approvedBinding(record.kitWork, item.node, targets);
  const name = team || targets.map((target) => nameFor(id, kit, target)).find(Boolean);
  return name ? `${item.title} (${name})` : item.title;
}
