// The longer information card UI (SPEC.md 7.16, lines 598-604).
// Shown as one card with a footing on every line before the first layout is drawn,
// in the Research document, and inside a disclosure in the Layout board's right pane.

import { buildInfoCard } from '/core/info-card.js';
import { disclosure } from '../controls.js';
import { footingTag, h } from '../ui.js';

function lineRow(line) {
  return h('li.ic-row', { data: { key: line.key } },
    footingTag(line.footing),
    h('div.ic-body',
      h('span.ic-lab', line.label),
      h('span.ic-val', line.value),
      line.ref ? h('code.ic-ref', line.ref) : null));
}

/** One card with a footing on each line: targets, catalog, navigation, existing screens, text size, RTL, longest language, brand, design system, accessibility. */
export function infoCard(record, settings = {}, { compact = false } = {}) {
  const model = buildInfoCard(record, settings);
  return h(`section.card.soft.ic-card${compact ? '.compact' : ''}`, { attrs: { 'aria-label': 'What layout works from' } },
    h('div.card-h.ic-h',
      h('span', 'What layout works from'),
      h('span.ic-counts',
        h('span', `${model.counts.read} read`),
        h('span', `${model.counts.stated} stated`),
        h('span', `${model.counts.assumed} assumed`))),
    h('div.ic-footing', model.footingLine),
    h('div.ic-groups', model.groups.map((group) => h('div.ic-group', { data: { group: group.id } },
      h('h4', group.title),
      h('ul.ic-list', group.lines.map(lineRow))))));
}

/** Compact disclosure wrapper for the Layout right pane once a layout is drawn. */
export function infoCardDisclosure(record, settings = {}) {
  const model = buildInfoCard(record, settings);
  return h('div.sec.ic-sec', { style: { '--d': 1 } },
    disclosure({
      key: 'ly-info-card',
      cls: 'ic-dz',
      summary: h('span.ic-dz-s',
        h('b', 'Layout assumptions and limits'),
        h('small', `${model.counts.assumed} assumed of ${model.counts.total}`)),
      body: () => infoCard(record, settings, { compact: true }),
    }));
}
