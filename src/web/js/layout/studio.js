// What Layout shows about a drawing: a small flat screen, how the slice adapts to a device, and the component
// preferences. The layout itself changes only by comment, through an agent.
import { PLATFORMS, componentFor } from '/core/layout-studio.js';
import { h } from '../ui.js';
import { flatFrame } from './model.js';
import { flatGeo, poseSummary, wireForPose } from './poses.js';

const button = (text, onclick, opts = {}) => h('button.btn.sm', { type: 'button', onclick, ...opts }, text);
const nameOf = (layout, part) => layout.parts.find(({ id }) => id === part)?.name ?? (part || 'Screen content');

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
