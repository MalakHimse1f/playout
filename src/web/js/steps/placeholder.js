// A calm stand-in for a step that has no module yet. It says what will be here and where to go meanwhile.

import { h } from '../ui.js';

/**
 * placeholder({ id, label, lead, items, status? }) → a step module.
 * `status(view, state)` is optional; without it the step shows no mark.
 */
export function placeholder({ id, label, lead, items = [], status }) {
  return {
    id,
    label,
    placeholder: true,
    status: status ?? (() => 'empty'),
    mount({ left, center, right, frame }) {
      left.append(
        h('div.pane-h', h('h2', label), h('p', 'Not built yet')),
        h('div.pane-b', h('p.pane-note', `This pane will follow the ${label.toLowerCase()} step once it is built.`)));
      center.append(h('div.canvas', h('div.ph',
        h('div.ph-c',
          h('div.sec-k', h('span.tag', 'Coming next')),
          h('h2', label),
          h('p', lead),
          items.length ? h('ul', items.map((t) => h('li', t))) : null))));
      right.append(
        h('div.sec', h('div.sec-k', 'Meanwhile'), h('h3', 'Nothing to do here yet'),
          h('p', 'The record keeps everything the agents found, so this step will pick up where the last one ended.')),
        h('div.sec-act', h('button.btn.wide', { type: 'button', onclick: () => frame.go('research') }, 'Back to what research found')));
    },
  };
}
