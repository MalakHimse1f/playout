import { PLATFORMS, TEXT_FIXES, WIDTHS, componentFor, customLayout, describeEdit, platformOf, siblingLists } from '/core/layout-studio.js';
import { h, keys, plural, reducedMotion } from '../ui.js';
import { disclosure } from '../controls.js';
import { flatFrame } from './model.js';
import { flatGeo, poseSummary, targetsOf, wireForPose } from './poses.js';

const widthWords = ['⅓', '½', '⅔', 'Full'];
const button = (text, onclick, opts = {}) => h('button.btn.sm', { type: 'button', onclick, ...opts }, text);
const nameOf = (layout, part) => layout.parts.find(({ id }) => id === part)?.name ?? (part || 'Screen content');
const pretty = (target, state) => {
  const pose = poseSummary(target, state);
  return `${pose.targetName}, ${pose.label.toLowerCase()}`;
};

export function flatThumb(layout, entry, target, state, width = 115, height = 82) {
  const dimensions = flatGeo(target, state);
  return flatFrame(layout, entry, target, state, Math.min(width / dimensions.W, height / dimensions.H));
}

export function adaptation(layout, entry, target, state) {
  const { wire, unused } = wireForPose(layout, entry, target, state);
  const pose = poseSummary(target, state);
  const flat = flatFrame(layout, entry, target, state, 2);
  const selectors = [['.wf-vtabs, .wf-stack', 'Vertical bar beside the display'], ['.wf-sidebar', 'Navigation sidebar'],
    ['.wf-tabs-top', 'Tabs across the top'], ['.wf-tabs-bottom', 'Tab bar at the bottom'], ['.wf-navbar', 'Navigation bar at the top']];
  const nav = selectors.find(([selector]) => flat.querySelector(selector))?.[1] ?? (wire?.nav ? 'Inline screen heading' : 'No navigation on this screen');
  const panes = flat.querySelectorAll('.wf-pane').length;
  const folding = flatGeo(target, state).fold;
  const layoutText = unused ? 'The outer display is off while the device is open.' : !wire ? 'There is no drawing for this state.'
    : folding?.axis === 'horizontal' ? 'Read on the upper half. Controls belong below the fold.'
      : folding ? 'Content uses the two halves with the fold kept clear.'
        : panes > 1 ? `${panes} panes sit side by side.` : 'Content reads in one column.';
  const source = (match) => {
    const link = pose.rules.find((rule) => match.test(rule.t) && rule.url) ?? pose.rules.find((rule) => rule.url);
    return link ? h('a.lk', { href: link.url, target: '_blank', rel: 'noopener', title: link.t }, 'Platform rule') : null;
  };
  return h('div.sec.ly-adapts', h('h4', 'How slice 1 adapts here'),
    h('p', h('b', 'Navigation'), ' ', unused ? 'Display off' : nav, ' ', source(/nav|tab|sidebar/i)),
    h('p', h('b', 'Panes'), ' ', layoutText, ' ', source(/pane|fold|size|width/i)));
}

/** Where a component comes from, naming its kind once. */
function sourceLine({ kind, builtWith }) {
  const label = { sdk: 'Platform SDK', 'design-system': 'Team kit', custom: 'Custom component' }[kind];
  return builtWith.startsWith(label) ? builtWith : `${label} · ${builtWith}`;
}

export function agentCheck(data, { busy, check, open, trial, apply, results }) {
  const report = data.layout.studio?.check;
  const findings = report?.issues ?? [];
  const cards = findings.map((item) => {
    const entry = data.layout.screens.find(({ id }) => id === item.screen);
    if (!entry) return null;
    const image = flatThumb(data.layout, entry, item.target, item.state);
    for (const node of image.querySelectorAll(`[data-part="${CSS.escape(item.part)}"]`)) node.classList.add('studio-marked');
    const title = `${nameOf(data.layout, item.part)} ${item.kind === 'tap' ? 'has a small tap target' : item.kind === 'text' ? 'does not fit' : 'is cut off'}`;
    const fixes = results?.get(item.key);
    const request = (kind, value) => ({ kind, screen: item.screen, part: item.part, value, scope: 'pose', target: item.target, state: item.state });
    return h('article.studio-finding', h('b', title), h('p', `${entry.name} · ${pretty(item.target, item.state)} · ${item.detail}`),
      item.affected.length > 1 ? h('p', `${plural(item.affected.length, 'state')} affected`) : null,
      h('button.studio-thumbnail', { type: 'button', onclick: () => open(item.screen, `${item.target}/${item.state}`), title: 'Open this state' }, image),
      item.kind === 'text' && item.part ? [fixes?.length ? fixes.map((fix) => button([
        h('b', TEXT_FIXES[fix.value]), h('small', fix.issue ? `Still overflows in ${plural(fix.issue.affected.length, 'state')}` : `Fits in all ${fix.states} states`),
      ], () => apply(request('text', fix.value)), { disabled: busy, class: 'studio-fix' }))
        : button('Try text fixes', () => trial(item.key, request('text')), { disabled: busy })] : null,
      item.kind === 'tap' && item.part ? button('Use the minimum tap area', () => apply(request('tap')), { disabled: busy }) : null,
      item.kind === 'cutoff' && item.part ? button('Let this pane scroll', () => apply(request('scroll')), { disabled: busy }) : null,
      data.layout.studio?.sharedReview?.screen === item.screen ? button('Keep the previous layout on this device', () => apply({ ...request('pin'), scope: 'device' }), { disabled: busy }) : null);
  });
  return h('div.sec.studio-check', h('h4', 'Agent check', report?.states ? h('span.tag', `${report.states} states measured`) : null),
    busy ? h('p.studio-measuring', { attrs: { role: 'status' } }, h('i.job-dot'), 'Measuring layouts')
      : report?.error ? [h('p', 'Chrome could not finish measuring the layouts.'), button('Measure again', check)]
        : report ? h('p', findings.length ? `${plural(findings.length, 'open issue')}` : 'Everything fits on every device.') : button('Measure layouts', check),
    cards.slice(0, 1), cards.length > 1 ? disclosure({ key: 'studio-more', cls: 'studio-more', summary: `Show ${plural(cards.length - 1, 'more issue')}`, body: cards.slice(1), open: opened.has('more'), onToggle: (on) => remember('more', on) }) : null,
    report?.notes?.length ? disclosure({ key: 'studio-notes', cls: 'studio-more', summary: plural(report.notes.length, 'spacing note'), body: () => h('ul', report.notes.map((item) => h('li', `${nameOf(data.layout, item.part)} · ${pretty(item.target, item.state)} · ${item.detail}`))), open: opened.has('notes'), onToggle: (on) => remember('notes', on) }) : null);
}

// Which of the check's disclosures are open, so a repaint keeps them as the owner left them.
const opened = new Set();
const remember = (name, on) => (on ? opened.add(name) : opened.delete(name));

export function createStudio({ flat, current, repaint, apply, components }) {
  let selected = '', scope = 'all', drag = null, beforePaint = null;
  const same = new Set();
  const context = () => {
    const { data, entry, target, state } = current();
    const raw = wireForPose(data.layout, entry, target, state).raw;
    return { data, entry, target, state, nodes: siblingLists(raw) };
  };
  const movable = (nodes, id) => nodes.some((list) => list.some((node) => node.id === id));
  const partNode = (id) => flat.querySelector(`[data-part="${CSS.escape(id)}"]`);

  function mark() {
    if (!current()) return;
    const { nodes } = context();
    for (const item of flat.querySelectorAll('[data-part]')) {
      const on = selected === item.dataset.part;
      item.classList.toggle('studio-part', movable(nodes, item.dataset.part));
      item.classList.toggle('studio-marked', on);
      if (on && item.classList.contains('studio-part') && !item.querySelector(':scope > .studio-grip')) item.append(h('i.studio-grip', { title: 'Drag to resize' }));
      if (!on) item.querySelector(':scope > .studio-grip')?.remove();
    }
    if (beforePaint && !reducedMotion()) for (const [id, rect] of beforePaint) {
      const next = partNode(id);
      if (!next) continue;
      const now = next.getBoundingClientRect();
      if (Math.abs(rect.left - now.left) + Math.abs(rect.top - now.top) > 1) next.animate([
        { transform: `translate(${rect.left - now.left}px, ${rect.top - now.top}px)` }, { transform: 'none' },
      ], { duration: 260, easing: 'cubic-bezier(.2,.75,.32,1)' });
    }
    beforePaint = null;
  }

  function pick(id) {
    selected = id;
    mark();
    repaint();
  }

  function edit(kind, value, side) {
    const { data, entry, target, state, nodes } = context();
    if (data.busy || !movable(nodes, selected)) return;
    beforePaint = new Map([...flat.querySelectorAll('.studio-part')].map((node) => [node.dataset.part, node.getBoundingClientRect()]));
    apply({ kind, part: selected, value, side, screen: entry.id, target, state, scope });
  }

  function move(offset) {
    const list = context().nodes.find((row) => row.some((part) => part.id === selected));
    const named = list?.filter((part) => part.id) ?? [];
    const current = named.findIndex((part) => part.id === selected);
    if (current >= 0 && named[current + offset]) edit('move', named[current + offset].id, offset < 0 ? 'before' : 'after');
  }

  const possible = (nodes, id) => new Set(nodes.find((list) => list.some((node) => node.id === id))?.map((node) => node.id).filter((other) => other && other !== id));
  const down = (event) => {
    if (!current() || current().data.busy || event.button !== 0) return;
    const node = event.target.closest('[data-part]');
    if (!node || !node.classList.contains('studio-part')) return;
    const id = node.dataset.part;
    const box = node.getBoundingClientRect();
    const width = node.closest('.wf-studio-row, .wf-h, .wf-gridbox, .wf-body, .wf-card, .wf-v')?.getBoundingClientRect().width || box.width;
    const peers = possible(context().nodes, id);
    const resize = Boolean(event.target.closest('.studio-grip') || box.right - event.clientX < (event.pointerType === 'touch' ? 15 : 6));
    drag = { id, node, peers, width, box, resize, x: event.clientX, y: event.clientY, pointer: event.pointerId };
    flat.setPointerCapture(event.pointerId);
    pick(id);
    event.preventDefault();
  };
  const moving = (event) => {
    if (drag?.pointer !== event.pointerId) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    if (!drag.ghost) flat.append(drag.ghost = h('i.studio-ghost'));
    const origin = flat.getBoundingClientRect();
    const width = drag.resize ? Math.min(drag.width, Math.max(drag.width / 3, drag.box.width + dx)) : drag.box.width;
    Object.assign(drag.ghost.style, { width: `${width}px`, height: `${drag.box.height}px`, left: `${drag.box.left - origin.left + (drag.resize ? 0 : dx)}px`,
      top: `${drag.box.top - origin.top + (drag.resize ? 0 : dy)}px` });
    drag.fraction = width / drag.width;
    if (drag.resize) return;
    drag.over?.classList.remove('studio-drop');
    let over = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-part]');
    while (over && !drag.peers.has(over.dataset.part)) over = over.parentElement.closest('[data-part]');
    drag.over = flat.contains(over) ? over : null;
    drag.over?.classList.add('studio-drop');
    if (drag.over) {
      const box = drag.over.getBoundingClientRect();
      drag.side = Math.abs(box.top - drag.box.top) < 4 ? (event.clientX < box.left + box.width / 2 ? 'before' : 'after')
        : event.clientY < box.top + box.height / 2 ? 'before' : 'after';
    }
  };
  const end = (event) => {
    if (drag?.pointer !== event.pointerId) return;
    const { resize, moved, fraction, over, side, ghost } = drag;
    drag = null;
    ghost?.remove();
    over?.classList.remove('studio-drop');
    if (!moved || event.type !== 'pointerup') return;
    if (resize) {
      const choices = [1 / 3, 1 / 2, 2 / 3, 1];
      const index = choices.reduce((best, width, i) => Math.abs(width - fraction) < Math.abs(choices[best] - fraction) ? i : best, 0);
      edit('width', WIDTHS[index]);
    } else if (over) edit('move', over.dataset.part, side);
  };
  flat.addEventListener('pointerdown', down);
  flat.addEventListener('pointermove', moving);
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) flat.addEventListener(event, end);
  const offs = [];

  function inspector(check) {
    const { data, entry, target, state, nodes } = context();
    const studio = data.layout.studio;
    const part = data.layout.parts.find(({ id }) => id === selected);
    const node = nodes.flat().find(({ id }) => id === selected);
    const platform = platformOf(target);
    const built = part && componentFor(data.layout, part, platform);
    const review = studio?.sharedReview;
    const other = review?.screen === entry.id && targetsOf(data.cols).find((device) => device.id !== review.target && !customLayout(data.layout, entry.id, device.id));
    const responseKey = `${studio?.edits?.length}/${entry.id}/${review?.part}/${other?.id}`;
    const reviewed = same.has(responseKey);
    return [h('div.sec', h('div.sec-k', h('span', 'Studio'), h('span.tag', poseSummary(target, state).short)),
      h('h3', selected ? nameOf(data.layout, selected) : `${entry.name} on ${poseSummary(target, state).targetName}`),
      selected ? null : h('p', 'Drag a part on the flat sheet to move it, or drag its right edge to resize it.'),
      h('div.studio-parts', [...new Set(nodes.flat().map(({ id }) => id).filter(Boolean))].map((id) => button(nameOf(data.layout, id), () => pick(id), {
        class: { on: id === selected }, attrs: { 'aria-pressed': String(id === selected) },
      }))),
      node ? [h('div.studio-control', h('span', 'Width'), h('div.seg', WIDTHS.map((width, i) => button(widthWords[i], () => edit('width', width), {
        class: { on: (node.studioWidth ?? node.w ?? 'full') === width }, title: `${width} width (${i + 1})`, disabled: data.busy,
      })))), h('div.studio-control', h('span', 'Order'), h('div.seg', button('Earlier', () => move(-1), { disabled: data.busy }), button('Later', () => move(1), { disabled: data.busy })))] : null,
      h('div.studio-control.studio-scopes', h('span', 'Applies to'), h('div.seg', [['all', 'Every device'], ['device', 'This device'], ['pose', 'This pose']].map(([id, label]) => button(label, () => { scope = id; repaint(); }, {
        class: { on: scope === id }, attrs: { 'aria-pressed': String(scope === id) },
      })))),
      h('div.studio-actions', button('Undo', () => apply({ kind: 'undo' }), { title: 'Undo (Ctrl/⌘+Z)', disabled: data.busy || !studio?.undo?.length }),
        button('Reset', () => apply({ kind: 'reset' }), { disabled: data.busy || !studio?.edits?.length }))),
    check,
    other ? h('div.sec.studio-other-review', h('h4', 'On other devices'), h('p', other.name), flatThumb(data.layout, entry, other.id, other.defaultState, 145, 100),
      reviewed ? h('p', `${other.name} uses the same layout.`) : h('div.studio-actions', button('Same layout', () => { same.add(responseKey); repaint(); }),
        button(`Custom for ${other.name}`, () => apply({ kind: 'pin', screen: entry.id, target: other.id, state: other.defaultState, scope: 'device' }), { disabled: data.busy }))) : null,
    part ? h('div.sec', h('h4', 'Built with'), h('p', built ? `${built.name} · ${built.builtWith}` : part.built_with), button('Components and preferences', () => components(platform))) : null,
    studio?.edits?.length ? h('div.sec', h('h4', 'Changes to the layout'), h('ul.studio-history', studio.edits.toReversed().map((change) => h('li', h('b', describeEdit(change, data.layout.parts)),
      h('span', `${data.layout.screens.find(({ id }) => id === change.screen)?.name ?? change.screen} · ${change.by}`, change.at ? ` · ${new Date(change.at).toLocaleString()}` : ''))))) : null];
  }

  return { mark, pick, inspector, attachKeys() {
    if (offs.length) return;
    for (const [i, width] of WIDTHS.entries()) offs.push(keys(String(i + 1), () => current() && edit('width', width)));
    offs.push(keys('ArrowUp', () => current() && move(-1)), keys('ArrowDown', () => current() && move(1)), keys('mod+z', () => {
      if (current()?.data.layout.studio?.undo?.length && !current().data.busy) apply({ kind: 'undo' });
    }));
  }, destroy() { offs.splice(0).forEach((off) => off()); } };
}

export function componentsPanel(ctx, initial = 'ios') {
  let platform = initial, scope = 'feature', busy = false;
  const body = h('div.studio-components');
  const paint = () => {
    const { feature, me } = ctx.state.get();
    const layout = feature?.record.stage.layout;
    if (!layout) return;
    const preferences = [['The whole app', 'app', feature.layoutComponents], ['This feature', 'feature', layout.studio?.components]];
    const appLayout = { ...layout, appComponents: feature.layoutComponents };
    const change = async (part, family, save, value) => {
      if (busy) return;
      busy = true;
      paint();
      await ctx.actions.layoutStudio({ kind: 'component', part, platform: family, save, value });
      busy = false;
      paint();
    };
    body.replaceChildren(h('div.studio-component-platforms', Object.entries(PLATFORMS).map(([id, label]) => button(label, () => { platform = id; paint(); }, {
      class: { on: platform === id }, attrs: { 'aria-pressed': String(platform === id) },
    }))), h('div.studio-control', h('span', 'Save my changes for'), h('div.seg', preferences.map(([label, id]) => button(label, () => { scope = id; paint(); }, {
      disabled: id === 'app' && me?.owner === false, class: { on: scope === id }, attrs: { 'aria-pressed': String(scope === id) },
    })))),
    h('div.studio-component-list', layout.parts.map((part) => {
      const proposal = feature.studioOptions?.[platform]?.[part.id];
      const featureChoice = layout.studio?.components?.[`${platform}/${part.id}`];
      const chosen = componentFor(appLayout, part, platform);
      return h('div.studio-component-row', h('div', h('b', part.name), h('p', chosen ? `${featureChoice ? 'This feature' : 'Whole app'}, set by ${chosen.by}` : `Drawn with ${part.built_with}`)),
        h('div.studio-component-options', (proposal?.options ?? []).map((option) => button([
          h(`i.studio-swatch.${option.kind}`, { attrs: { 'aria-hidden': 'true' } }),
          h('span', h('b', option.name), h('small', sourceLine(option))),
        ],
          () => change(part.id, platform, scope, option.id), { disabled: busy, class: { on: (chosen?.id ?? proposal.proposed) === option.id }, attrs: { 'aria-pressed': String((chosen?.id ?? proposal.proposed) === option.id) } }))));
    })),
    h('div.studio-saved', h('h3', 'Saved preferences'), ...preferences.flatMap(([label, save, entries]) => Object.entries(entries ?? {}).map(([key, choice]) => {
      const [family, part] = key.split('/');
      return h('div.studio-saved-row', h('div', h('b', `${nameOf(layout, part)} · ${PLATFORMS[family]}`), h('p', `${choice.name} · ${label} · Set by ${choice.by}`)),
        button('Remove', () => change(part, family, save, null), { disabled: busy || (save === 'app' && me?.owner === false) }));
    })), preferences.every(([, , entries]) => !Object.keys(entries ?? {}).length) ? h('p', 'No preferences saved.') : null));
  };
  paint();
  ctx.drawer.open({ title: 'Components', sub: 'Choose what builds each part on each platform.', body });
}
