// The refactor board (PL-197): a whiteboard of how other apps do a feature, beside the person's own screens. Groups
// of screen images (each app's name and source), stickies with what each does differently and where "Yours" breaks
// convention, and curved arrows from a finding to the screens it is about. Pan and zoom like the other canvases.
//
//   /p/:project/f/:feature/refactor      refactorPath(project, feature)
//
// The board is data the refactor research wrote (src/server/refactor.js); layout.js places it. Images are the files
// on disk, shown as <img>: nothing on the board runs a script of its own.

import { request } from '../api.js';
import { peopleList, seatControl, stateBlock, topBar } from '../chrome.js';
import { actions, getState } from '../state.js';
import { canvasZoom } from '../zoom.js';
import { clear, h } from '../ui.js';
import { CARD_W, estimate, layoutBoard, screenHeight, summaryLine } from './layout.js';

const enc = encodeURIComponent;
export const refactorPath = (projectId, featureId) => `/p/${enc(projectId)}/f/${enc(featureId)}/refactor`;
const apiBase = (p, f) => `/api/projects/${enc(p)}/features/${enc(f)}/refactor`;

const TILT = [-1.6, 1.1, -0.7, 1.5, -1.2, 0.8];
const READABLE = 0.45; // below this zoom a sticky's words are too small to read
const OPEN_AT = 0.6;   // where the board opens when fitting all of it would be smaller than that

/** A source as a link that opens outside Playout, or its name alone. */
function sourceLink(source, cls = 'rb-src') {
  if (!source) return null;
  return source.url
    ? h(`a.${cls}`, { href: source.url, target: '_blank', attrs: { rel: 'noopener noreferrer', referrerpolicy: 'no-referrer', title: source.url } }, source.name)
    : h(`span.${cls}`, source.name);
}

export function mountRefactorBoard(root, { project: projectId, feature: featureId }) {
  const cleanups = [];
  let alive = true;
  const featureHref = `/p/${enc(projectId)}/f/${enc(featureId)}`;

  const head = h('div.rb-head');
  const board = h('div.rb-board');
  const canvas = h('main.rb-canvas.dots', { attrs: { 'aria-label': 'Refactor board' } }, board);
  const legend = h('div.rb-legend', { attrs: { 'aria-label': 'Legend' } },
    h('span', h('i.rb-legend-sticky'), 'Sticky = a finding'),
    h('span', h('svg.rb-legend-arrow', { viewBox: '0 0 34 12', width: 34, height: 12, 'aria-hidden': 'true' }, h('path', { d: 'M1 10 C 10 0, 22 0, 31 6' }), h('path', { d: 'M26 2 L32 6.5 L25.5 9.5' })), 'Arrow = this example shows it'));
  const stage = h('div.rb-stage', canvas, legend);
  const top = topBar({
    crumbs: [{ label: 'Projects', href: '/' }, { label: projectId, href: `/p/${enc(projectId)}` }, { label: featureId, href: featureHref }, { label: 'Refactor' }],
    right: [peopleList(cleanups), seatControl(cleanups)],
  });
  const view = h('div.view.rb-view', top, head, stage);
  root.append(view);

  const zoom = canvasZoom({ canvas, content: board });
  stage.append(zoom.el);
  cleanups.push(() => zoom.destroy(), zoom.keys());

  function card(c, group, i) {
    const tilt = { '--tilt': `${TILT[i % TILT.length]}deg`, '--i': i };
    if (c.kind === 'sticky') return h('div.rb-card.rb-sticky', { data: { id: c.id }, style: tilt }, c.label ? h('b', c.label) : null, h('p', c.text));
    if (c.kind === 'text') return h('div.rb-card.rb-text', { data: { id: c.id }, style: { '--i': i } }, c.title ? h('h3', c.title) : null, c.text ? h('p', c.text) : null);
    const app = c.app || group?.title || '';
    const ownSource = c.source && c.source.name !== group?.source?.name ? c.source : null;
    const picture = c.image
      ? h('img', { src: `${apiBase(projectId, featureId)}/images/${enc(c.image)}`, alt: [app, c.title].filter(Boolean).join(': '), draggable: false, attrs: { loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' }, onerror: (e) => e.target.closest('.rb-shot').classList.add('missing') })
      : null;
    return h(`figure.rb-card.rb-shot${c.image ? '' : '.missing'}`, { data: { id: c.id }, style: { '--i': i } },
      h('div.rb-pic', picture, h('span.rb-gone', 'Image missing')),
      h('figcaption', h('span', c.title || 'Screen'), sourceLink(ownSource, 'rb-src')));
  }

  function draw(data) {
    const groups = new Map(data.groups.map((g) => [g.id, g]));
    const nodes = new Map();
    data.cards.forEach((c, i) => nodes.set(c.id, card(c, groups.get(c.group), i)));
    // Stickies and text cards are measured as drawn, at their set width; screens take their image's shape.
    const probe = h('div.rb-probe', [...nodes].filter(([id]) => data.cards.find((c) => c.id === id).kind !== 'image').map(([id, el]) => {
      el.style.width = `${CARD_W[data.cards.find((c) => c.id === id).kind]}px`;
      return el;
    }));
    board.append(probe);
    const heights = new Map([...probe.children].map((el) => [el.dataset.id, el.offsetHeight]));
    probe.remove();
    const placed = layoutBoard(data, (c) => (c.kind === 'image' ? screenHeight(c) : heights.get(c.id) ?? estimate(c)));

    const frames = placed.groups.map((box, i) => {
      const g = groups.get(box.id);
      return h(`section.rb-group${g.kind === 'yours' ? '.yours' : ''}`, { data: { id: g.id }, style: { left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: `${box.h}px`, '--i': i }, attrs: { 'aria-label': g.title } },
        h('header', h('h2', g.title, g.kind === 'yours' ? h('span.rb-tag', 'Current') : null), g.note ? h('p', g.note) : null, sourceLink(g.source)));
    });
    for (const [id, el] of nodes) {
      const box = placed.cards.get(id);
      Object.assign(el.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px` });
      if (data.cards.find((c) => c.id === id).kind === 'image') el.style.height = `${box.h}px`;
    }
    const wires = h('svg.rb-wires', { width: placed.w, height: placed.h, viewBox: `0 0 ${placed.w} ${placed.h}`, 'aria-hidden': 'true' },
      h('defs', h('marker', { id: 'rb-head', viewBox: '0 0 10 10', refX: 8.5, refY: 5, markerWidth: 9, markerHeight: 9, markerUnits: 'userSpaceOnUse', orient: 'auto-start-reverse' }, h('path', { d: 'M1 1.5 L9 5 L1 8.5' }))),
      placed.arrows.map((a, i) => h('g', { 'data-from': a.from, 'data-to': a.to, style: `--i:${i}` }, h('path', { d: a.d, 'marker-end': 'url(#rb-head)', pathLength: 1 }))));
    const labels = placed.arrows.filter((a) => a.label).map((a) => h('span.rb-label', { style: { left: `${a.mid.x}px`, top: `${a.mid.y}px` } }, a.label));
    clear(board, frames, wires, [...nodes.values()], labels);
    Object.assign(board.style, { width: `${placed.w}px`, height: `${placed.h}px` });

    // Hovering a card or group lights its arrows and what they join.
    const lit = (id, on) => {
      for (const g of wires.querySelectorAll('g')) {
        if (g.dataset.from !== id && g.dataset.to !== id) continue;
        g.classList.toggle('on', on);
        for (const end of [g.dataset.from, g.dataset.to]) board.querySelector(`[data-id="${CSS.escape(end)}"]`)?.classList.toggle('lit', on);
      }
    };
    for (const el of [...frames, ...nodes.values()]) {
      el.addEventListener('mouseenter', (e) => { if (e.target === el) lit(el.dataset.id, true); });
      el.addEventListener('mouseleave', (e) => { if (e.target === el) lit(el.dataset.id, false); });
    }
  }

  function paint(data) {
    document.title = `Refactor · ${featureId} · Playout`;
    if (!data || !data.groups.length && !data.cards.length) {
      stage.replaceWith(h('div.fill', stateBlock({ glyph: 'doc', title: 'No refactor board yet', text: 'The refactor research has not written a board for this feature.', acts: [h('a.btn', { href: featureHref }, 'Back to the feature')] })));
      return;
    }
    clear(head, h('p.rb-title', data.title || (data.about ? `${data.about}: yours and how others do it` : 'Yours and how others do it')), h('p.rb-meta', summaryLine(data)));
    draw(data);
    // All of it when that can still be read; on a small screen, a readable size from "Yours", to pan from.
    requestAnimationFrame(() => {
      zoom.fit({ animate: false });
      if (zoom.level >= READABLE) return;
      zoom.set(OPEN_AT, { x: 0, y: 0 }, { animate: false });
      canvas.scrollTo({ left: 0, top: 0, behavior: 'instant' });
    });
  }

  const feature = getState().feature?.id === featureId && getState().project?.id === projectId ? null : actions.openFeature(projectId, featureId).catch(() => null);
  Promise.all([request('GET', apiBase(projectId, featureId)), feature, document.fonts?.ready]).then(([reply]) => {
    if (!alive) return;
    const crumb = top.querySelectorAll('.crumb a')[1];
    if (crumb && getState().project?.name) crumb.textContent = getState().project.name;
    paint(reply.board);
  }).catch((error) => {
    if (alive) stage.replaceWith(h('div.fill', stateBlock({ glyph: 'doc', title: 'The board could not be loaded', text: error.message, acts: [h('a.btn', { href: featureHref }, 'Back to the feature')] })));
  });

  return () => {
    alive = false;
    for (const fn of cleanups) fn();
  };
}
