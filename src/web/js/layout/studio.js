// What Layout shows about a drawing: a small flat screen and how the slice adapts to a device. A drawing changes
// only by comment, through an agent, and the agent picks its components.
import { h } from '../ui.js';
import { flatFrame } from './model.js';
import { flatGeo, poseSummary, wireForPose } from './poses.js';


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
  return h('div.sec.ly-adapts', h('h4', 'How this screen fits here'),
    h('p', h('b', 'Navigation'), ' ', unused ? 'Display off' : nav, ' ', source(/nav|tab|sidebar/i)),
    h('p', h('b', 'Panes'), ' ', layoutText, ' ', source(/pane|fold|size|width/i)));
}
