// Placement for the component library. Each rule places a shape inside the device regions from
// kits/devices/devices.js, so a sheet sits at the bottom of a phone and a side panel sits on the trailing side.
// A mock is only a shape in the right place; it does not run any animation or navigation.

import { LIBRARY, NODE_COMPONENT } from '../../kits/library/components.js';
import DV from '../../kits/devices/devices.js';

export { LIBRARY, NODE_COMPONENT };

const BODY_ROLES = ['main', 'cover', 'left'];

// The regions a rule works in. `body` is the screen the user sees; `top` and `bottom` prefer the regions a
// tabletop posture uses; `right` is the trailing panel when a state has one (Duo book, split view, fold book).
function anchors(regions) {
  const byRole = (role) => regions.find((r) => r.role === role);
  const body = BODY_ROLES.map(byRole).find(Boolean) || regions.find((r) => r.role !== 'strip') || regions[0];
  return {
    body,
    top: byRole('top') || body,
    bottom: byRole('bottom') || body,
    right: byRole('right') || null,
    strip: byRole('strip') || null,
  };
}

// Each rule returns boxes in percent of a region: { region, left, top, width, height }.
const RULES = {
  'bar-top': (a) => [{ region: a.top, left: 0, top: 0, width: 100, height: 12 }],
  'bar-bottom': (a) => [{ region: a.bottom, left: 0, top: 88, width: 100, height: 12 }],
  'bar-side': (a) => (a.strip
    ? [{ region: a.strip, left: 0, top: 0, width: 100, height: 100 }]
    : [{ region: a.body, left: 0, top: 0, width: 12, height: 100 }]),
  'column-leading': (a) => [{ region: a.body, left: 0, top: 0, width: 24, height: 100 }],
  'rail-leading': (a) => [{ region: a.body, left: 0, top: 0, width: 12, height: 100 }],
  'sheet-bottom': (a) => [{ region: a.bottom, left: 0, top: 50, width: 100, height: 50 }],
  'sheet-bottom-away-from-fold': (a) => (a.right
    ? [{ region: a.right, left: 0, top: 50, width: 100, height: 50 }]
    : [{ region: a.bottom, left: 0, top: 50, width: 100, height: 50 }]),
  'sheet-center': (a) => [{ region: a.body, left: 15, top: 20, width: 70, height: 60 }],
  'side-trailing': (a) => [{ region: a.body, left: 60, top: 0, width: 40, height: 100 }],
  'side-trailing-half': (a) => (a.right
    ? [{ region: a.right, left: 0, top: 0, width: 100, height: 100 }]
    : [{ region: a.body, left: 50, top: 0, width: 50, height: 100 }]),
  'dialog-center': (a) => [{ region: a.body, left: 20, top: 35, width: 60, height: 30 }],
  'dialog-trailing': (a) => [{ region: a.right || a.body, left: 20, top: 35, width: 60, height: 30 }],
  popover: (a) => [{ region: a.body, left: 55, top: 12, width: 38, height: 30 }],
  'toast-bottom': (a) => [{ region: a.bottom, left: 10, top: 88, width: 80, height: 6 }],
  'fab-corner': (a) => [{ region: a.body, left: 78, top: 80, width: 16, height: 9 }],
  inline: (a, size) => [{ region: a.body, left: 6, top: 30, width: 88, height: INLINE_HEIGHT[size] ?? 12 }],
};

export const RULE_NAMES = Object.keys(RULES);

const INLINE_HEIGHT ={ tiny: 4, small: 8, medium: 16, large: 40, dialog: 30, sheet: 50, fab: 9, bar: 12, column: 100, popover: 30, toast: 6 };

// The rule for a component on one device state, or null when it does not apply there.
export function ruleFor(component, target, state) {
  const where = component.where?.[target];
  if (where === undefined || where === null) return null;
  if (typeof where === 'string') return where;
  if (Object.prototype.hasOwnProperty.call(where, state)) return where[state];
  return where.default ?? null;
}

export function applicable(component, target, state) {
  return ruleFor(component, target, state) !== null;
}

// The shapes a rule draws on this device state. Returns [] when the rule is null.
export function placementsFor(rule, target, state, size) {
  if (!rule) return [];
  const regions = DV.viewport(target, state).regions;
  const place = RULES[rule];
  if (!place) throw new Error(`unknown placement rule: ${rule}`);
  return place(anchors(regions), size);
}

// The mock HTML for one component on one device state, or null when it does not apply.
// The fill callback draws the shape only inside the regions the rule chose.
export function mockHtml(component, target, state) {
  const rule = ruleFor(component, target, state);
  if (!rule) return null;
  const shapes = placementsFor(rule, target, state, component.size);
  const fill = (region) => shapes
    .filter((s) => s.region.id === region.id)
    .map((s) => `<div class="lib-shape lib-${component.size}" data-lib="${component.id}" data-rule="${rule}" style="left:${s.left}%;top:${s.top}%;width:${s.width}%;height:${s.height}%"></div>`)
    .join('');
  return DV.render(target, state, fill, { cls: 'lib-mock' });
}

// Every device target and state, from the device kit.
export function deviceStates() {
  const out = [];
  for (const t of DV.targets) for (const s of t.states) out.push({ target: t.id, state: s.id });
  return out;
}

// The real name of a component in a kit. A kit that is not in the library gets null, so a team kit or a
// project with no kit never gets a component name from here.
export function namesFor(kitId, componentId) {
  if (!Object.prototype.hasOwnProperty.call(LIBRARY.kits, kitId)) return null;
  const component = LIBRARY.components.find((c) => c.id === componentId);
  return component?.names?.[kitId] ?? null;
}

// The library component name for a wireframe node, in one kit. Returns null when the kit or the node has no mapping.
export function libraryPartName(kitId, node) {
  const id = NODE_COMPONENT[node];
  if (!id) return null;
  return namesFor(kitId, id);
}
