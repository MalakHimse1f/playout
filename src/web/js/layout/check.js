// The layout check, in plain words: what measures the drawings, each issue it found, a way to see it on the drawing,
// and a way to send one or all of them to an agent. Nothing here edits the layout by hand.

import { requestsOf } from '/core/layout-notes.js';
import { h, icon, plural } from '../ui.js';
import { checkedDevices, howText, issueText, measuredText, undrawnText } from './check-words.js';
import { column } from './model.js';
import { flatThumb } from './studio.js';

// The ready check's layout line leads here: the Layout step opens with its check in view.
let wanted = false;
export const wantCheckFocus = (record) => { wanted = Boolean(record?.stage.layout?.studio?.check?.issues?.length); };
export const takeCheckFocus = () => { const was = wanted; wanted = false; return was; };

const nameOf = (layout, id) => layout.parts.find((p) => p.id === id)?.name ?? 'Part';
const screenName = (layout, id) => layout.screens.find((s) => s.id === id)?.name ?? id;

/** Whether an issue is with the agent now. */
const sent = (record, key) => requestsOf(record).find((r) => r.issue === key && (r.state === 'waiting' || r.state === 'working'));

/**
 * The check's section of the right pane.
 * `show(item, index)` opens it on the drawing; `send(keys)` sends issues to an agent; `measure()` measures again.
 */
export function layoutCheck(data, record, { busy, canSend, show, send, measure }) {
  const report = data.layout.studio?.check;
  const items = report?.issues ?? [];
  const open = items.filter((item) => !sent(record, item.key));
  const cards = items.map((item, i) => {
    const entry = data.layout.screens.find(({ id }) => id === item.screen);
    if (!entry) return null;
    const { title, body } = issueText(data.layout, item);
    const image = flatThumb(data.layout, entry, item.target, item.state, 92, 120);
    for (const node of image.querySelectorAll(`[data-part="${CSS.escape(item.part)}"]`)) node.classList.add('studio-marked');
    const withAgent = sent(record, item.key);
    return h('article.lc-card', { style: { '--d': i } },
      h('button.lc-thumb', { type: 'button', title: 'Show it on the drawing', onclick: () => show(item, i) }, image),
      h('div.lc-txt', h('b', title), h('p', body),
        h('div.lc-acts',
          withAgent ? h('span.lc-with', h('i.job-dot'), withAgent.state === 'working' ? 'The agent is on it' : 'Waiting for the agent') : null,
          h('button.btn.sm', { type: 'button', onclick: () => show(item, i) }, 'Show me'),
          withAgent ? null : h('button.btn.sm', { type: 'button', disabled: !canSend, onclick: () => send([item.key]) }, 'Send to agent'))));
  });
  const how = h('p.lc-how', howText(checkedDevices(report, data.all)));
  // What was measured: the screen sizes this feature ships, by name while that is short.
  const name = (key) => column({ target: key.split('/')[0], state: key.split('/')[1] }).name;
  const sizes = report?.sizes ?? [];
  const measured = sizes.length && sizes.length <= 3 ? h('p.lc-sizes', measuredText(sizes, name)) : null;
  // Poses not drawn yet are never measured, so they never read as fitting.
  const undrawn = undrawnText(report?.undrawn, name, items.length);
  const stale = undrawn ? h('p.lc-stale', undrawn.body) : null;
  return h('div.sec.lc', { attrs: { 'aria-label': 'Layout check' } },
    h('div.sec-k', h('span', 'Layout check'), report?.states ? h('span.tag', { title: sizes.map(name).join(', ') || null }, plural(report.states, 'screen size')) : null),
    busy ? h('p.lc-busy', { attrs: { role: 'status' } }, h('i.job-dot'), 'Measuring the drawings')
      : report?.error ? [h('p', 'Chrome could not finish measuring the drawings.'), h('div.lc-acts', h('button.btn.sm', { type: 'button', onclick: measure }, 'Measure again'))]
        : !report ? [how, h('div.lc-acts', h('button.btn.sm', { type: 'button', onclick: measure }, 'Measure the drawings'))]
          : [h('h3', items.length ? plural(items.length, 'issue') : undrawn?.title ?? 'Everything fits'), stale, measured, how],
    busy ? null : cards,
    !busy && open.length > 1 ? h('div.lc-acts.lc-all', h('button.btn.sm.pri', { type: 'button', disabled: !canSend, onclick: () => send(open.map((x) => x.key)) }, `Send all ${open.length} to agent`)) : null,
    !busy && report?.notes?.length ? h('div.lc-notes', h('h4', 'Spacing notes'), h('p', 'Not problems. Places where parts sit closer than the platform usually spaces them.'),
      h('ul.ly-notes', report.notes.slice(0, 6).map((item) => h('li', `${nameOf(data.layout, item.part)} on ${screenName(data.layout, item.screen)}: ${item.detail}`)))) : null);
}

/**
 * The bar over the drawing while an issue is on show: which one, the part outlined, the way to the next, and sending
 * it. `go(i)` shows another; `send(key)`; `done()` closes the bar.
 */
export function issueBar({ items, index, layout, record, canSend, go, send, done }) {
  const item = items[index];
  const { title } = issueText(layout, item);
  const withAgent = sent(record, item.key);
  return h('div.lc-bar', { attrs: { role: 'region', 'aria-label': 'Layout issue' } },
    h('span.lc-n', `Issue ${index + 1} of ${items.length}`),
    h('b', { title }, title),
    h('div.lc-bar-a',
      items.length > 1 ? h('button.icon-btn', { type: 'button', attrs: { 'aria-label': 'Previous issue' }, onclick: () => go((index - 1 + items.length) % items.length) }, icon('back')) : null,
      items.length > 1 ? h('button.icon-btn', { type: 'button', attrs: { 'aria-label': 'Next issue' }, onclick: () => go((index + 1) % items.length) }, icon('arrow')) : null,
      h('button.icon-btn', { type: 'button', attrs: { 'aria-label': 'Stop showing issues' }, title: 'Stop showing issues', onclick: done }, icon('x')),
      withAgent ? h('span.lc-with', h('i.job-dot'), 'With the agent')
        : h('button.btn.sm.pri', { type: 'button', disabled: !canSend, onclick: () => send(item.key) }, 'Send to agent')));
}
