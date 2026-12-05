export const WIDTHS = ['1/3', '1/2', '2/3', 'full'];
export const TEXT_FIXES = { truncate: 'Truncate', smaller: 'Smaller text', shorter: 'Shorter label' };
export const PLATFORMS = { ios: 'iOS and iPadOS', android: 'Android', web: 'Web', mac: 'macOS', windows: 'Windows' };
export const platformOf = (target) => ({ iphone: 'ios', duo: 'ios', ipad: 'ios', 'android-fold': 'android', web: 'web', mac: 'mac', windows: 'windows' })[target];

// The targets each component platform builds for. A kit or component of another platform says nothing about them.
const PLATFORM_TARGETS = { ios: ['iphone', 'ipad', 'duo'], ipados: ['ipad'], android: ['android-fold'], web: ['web'], mac: ['mac'], macos: ['mac'], windows: ['windows'], desktop: ['web', 'windows'] };

/** Whether a kit or component of `platform` serves any of these targets. An unnamed or unknown platform, no targets, or a custom target keeps it. */
export function servesTargets(platform, targets) {
  const serves = PLATFORM_TARGETS[String(platform ?? '').toLowerCase()];
  return !serves || !targets.length || targets.some((target) => !platformOf(target) || serves.includes(target));
}

export function componentFor(layout, part, platform) {
  const key = `${platform}/${part.id}`;
  return layout.studio?.components?.[key] ?? layout.appComponents?.[key] ?? null;
}

export function componentPaint(layout, target) {
  const platform = platformOf(target);
  const components = Object.fromEntries((layout.parts ?? []).flatMap((part) => {
    const option = componentFor(layout, part, platform);
    return option ? [[part.id, option]] : [];
  }));
  const kit = layout.componentKit;
  return { componentKit: kit?.platform && kit.platform !== platform ? undefined : kit, components };
}

export function componentChoicesFor(layout, preferences, platforms) {
  return Object.fromEntries([...new Set(platforms)].filter(Boolean).flatMap((platform) =>
    (layout.parts ?? []).flatMap(({ id }) => {
      const key = `${platform}/${id}`;
      const choice = layout.studio?.components?.[key] ?? preferences?.[key];
      return choice ? [[key, choice.id]] : [];
    })));
}

export const customLayout = (layout, screen, target, state) => Boolean(layout.studio?.edits?.some((edit) =>
  edit.screen === screen && edit.scope !== 'all' && edit.target === target && (!state || edit.scope === 'device' || edit.state === state)));

function applicable(edits, screen, target, state) {
  const own = edits.filter((edit) => edit.screen === screen);
  const pin = own.findLast((edit) => edit.kind === 'pin' && edit.target === target);
  return [
    ...own.filter((edit) => edit.scope === 'all').slice(0, pin?.sharedCount),
    ...own.filter((edit) => edit.scope === 'device' && edit.kind !== 'pin' && edit.target === target),
    ...own.filter((edit) => edit.scope === 'pose' && edit.target === target && edit.state === state),
  ];
}

export function siblingLists(wire) {
  const lists = [];
  function visit(nodes) {
    if (!nodes) return;
    lists.push(nodes);
    nodes.forEach((node) => visit(node.c));
  }
  visit(wire?.body);
  wire?.panes?.forEach((pane) => visit(pane.body));
  visit(wire?.sheet?.body);
  return lists;
}

/** Apply a pose's own arrangements to its source drawing, before laying an overlay over it. */
export function arrangedWire(wire, layout, screen, target, state) {
  if (!wire) return wire;
  const edits = applicable(layout?.studio?.edits ?? [], screen, target, state);
  if (!edits.length) return wire;
  const next = structuredClone(wire);
  const lists = siblingLists(next);
  for (const edit of edits) {
    if (edit.kind === 'tap') next.studioTaps = [...(next.studioTaps ?? []), edit.part];
    for (const list of lists) {
      const index = list.findIndex((part) => part.id === edit.part);
      if (index < 0) continue;
      const part = list[index];
      if (edit.kind === 'width') part.studioWidth = edit.value;
      if (edit.kind === 'text') part.studioText = edit.value;
      if (edit.kind === 'scroll') part.studioScroll = true;
      if (edit.kind === 'move' && list.some((item) => item.id === edit.value)) {
        list.splice(index, 1);
        const other = list.findIndex((item) => item.id === edit.value);
        list.splice(other + Number(edit.side === 'after'), 0, part);
      }
    }
  }
  return next;
}

export const scopeName = (edit) => edit.scope === 'all' ? 'every device' : edit.scope === 'pose' ? `${edit.target}/${edit.state}` : edit.target;

export function describeEdit(edit, parts = []) {
  const name = (id) => parts.find((part) => part.id === id)?.name ?? id;
  if (edit.kind === 'pin') return `Keep the previous shared arrangement on ${scopeName(edit)}`;
  const part = name(edit.part);
  if (edit.kind === 'move') return `Place ${part} ${edit.side} ${name(edit.value)} on ${scopeName(edit)}`;
  if (edit.kind === 'text') return `${TEXT_FIXES[edit.value]} for ${part} on ${scopeName(edit)}`;
  if (edit.kind === 'tap') return `Give ${part} the platform minimum tap area on ${scopeName(edit)}`;
  if (edit.kind === 'scroll') return `Let the pane containing ${part} scroll on ${scopeName(edit)}`;
  return `Set ${part} to ${edit.value} width on ${scopeName(edit)}`;
}
