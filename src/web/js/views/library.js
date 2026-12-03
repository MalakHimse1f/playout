// The component library: the most common UI components, each with its real name in each kit and a mock
// on each device it applies to. A mock shows the shape and the place on screen. It runs no animation.

import DV from '/kits/devices/devices.js';
import { LIBRARY, applicable, mockHtml } from '/core/library.js';
import { clear, h } from '../ui.js';

const FIGURE_WIDTH = 200; // px, for the width of a device mock in the library

// One mock on a device, scaled to FIGURE_WIDTH. The mock is in em units, so the font size sets its scale.
function figure(component, target, state, label) {
  const size = DV.size(target, state);
  const fig = h('figure.lib-fig', {
    style: `width:${FIGURE_WIDTH}px;height:${Math.round(size.h * FIGURE_WIDTH / size.w)}px;font-size:${FIGURE_WIDTH / size.w}px`,
  });
  fig.innerHTML = mockHtml(component, target, state);
  return h('div.lib-device', fig, h('figcaption', label));
}

// The first state of a device where the component applies. A device with several states shows that one.
function firstState(component, target) {
  return target.states.find((s) => applicable(component, target.id, s.id)) ?? null;
}

function componentCard(component) {
  const names = Object.entries(LIBRARY.kits).map(([kitId, kitName]) => {
    const name = component.names[kitId];
    return h('li', h('span.lib-kit', kitName), ' ', name ? h('code', name) : h('span.lib-none', 'No component'));
  });
  const devices = DV.targets.flatMap((target) => {
    const state = firstState(component, target);
    if (!state) return [];
    const stateCount = target.states.filter((s) => applicable(component, target.id, s.id)).length;
    const label = `${target.name} · ${state.label}${stateCount > 1 ? ` (${stateCount} states)` : ''}`;
    return [figure(component, target.id, state.id, label)];
  });
  return h('article.lib-card', { id: component.id },
    h('h3', component.title),
    h('p.lib-purpose', component.purpose),
    h('p.lib-shape-text', component.shape),
    h('ul.lib-names', ...names),
    ...(component.notes ?? []).map((note) => h('p.lib-note', note)),
    h('div.lib-devices', ...devices),
  );
}

export function mountLibrary(root) {
  const groups = [...new Set(LIBRARY.components.map((c) => c.group))];
  clear(root, h('section.lib',
    h('header.lib-head',
      h('h2', 'Component library'),
      h('p', 'The most common components, each named once. The names come from SwiftUI, Jetpack Compose Material 3, MUI and shadcn/ui. A mock shows where the component sits on each device.'),
    ),
    ...groups.map((group) => h('section.lib-group',
      h('h2.lib-group-title', group),
      ...LIBRARY.components.filter((c) => c.group === group).map(componentCard),
    )),
  ));
  return () => clear(root);
}
