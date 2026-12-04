// The layout check, in plain words: what measures the drawings, each issue it found, a way to see it on the drawing,
// and a way to send one or all of them to an agent. Nothing here edits the layout by hand.

import { requestsOf } from '/core/layout-notes.js';
import { h, icon, plural } from '../ui.js';
import { flatThumb } from './studio.js';

// The ready check's layout line leads here: the Layout step opens with its check in view.
let wanted = false;
export const wantCheckFocus = (record) => { wanted = Boolean(record?.stage.layout?.studio?.check?.issues?.length); };
export const takeCheckFocus = () => { const was = wanted; wanted = false; return was; };

const nameOf = (layout, id) => layout.parts.find((p) => p.id === id)?.name ?? 'Part';
const screenName = (layout, id) => layout.screens.find((s) => s.id === id)?.name ?? id;

/** The issue in a short title and a sentence: what is wrong, where, by how much. */
export function issueText(layout, item) {
  const part = nameOf(layout, item.part);
  const screens = (item.screens ?? [item.screen]).map((id) => screenName(layout, id));
  const where = screens.length > 2 ? `${screens.slice(0, 2).join(', ')} and ${plural(screens.length - 2, 'other screen')}` : screens.join(' and ');
  const size = `${item.tap ?? 44} × ${item.tap ?? 44} ${item.unit ?? 'pt'}`;
  if (item.kind === 'tap') {
    return { title: `${part} is too small to tap`, body: `It measures ${item.detail.split(',')[0].replace(/ tap target$/, '')}. A finger needs ${size}. On ${where}.` };
  }
  if (item.kind === 'text') return { title: `${part}: the text does not fit`, body: `${item.detail}. On ${where}.` };
  return { title: `${part} is cut off`, body: `${item.detail}. On ${where}.` };
}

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
  const how = h('p.lc-how', 'Playout draws every screen at its real size in Chrome and checks three things: anything you tap is big enough for a finger (44 × 44 pt on iPhone), text fits, and nothing is cut off below the screen. The platform’s own controls, like segmented pickers, keep the size the platform gives them.');
  return h('div.sec.lc', { attrs: { 'aria-label': 'Layout check' } },
    h('div.sec-k', h('span', 'Layout check'), report?.states ? h('span.tag', `${report.states} ${report.states === 1 ? 'frame' : 'frames'} measured`) : null),
    busy ? h('p.lc-busy', { attrs: { role: 'status' } }, h('i.job-dot'), 'Measuring the drawings')
      : report?.error ? [h('p', 'Chrome could not finish measuring the drawings.'), h('div.lc-acts', h('button.btn.sm', { type: 'button', onclick: measure }, 'Measure again'))]
        : !report ? [how, h('div.lc-acts', h('button.btn.sm', { type: 'button', onclick: measure }, 'Measure the drawings'))]
          : [h('h3', items.length ? plural(items.length, 'issue') : 'Everything fits on every device'), how],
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
