// The refactor board (PL-197, a step matrix since PL-212): how other apps do a feature, lined up with the person's own
// screens. The board opens on the decision it helps make and its takeaway; under it the steps run across, "Yours" is
// the first row and each app a row below, one screen per cell, and the few findings sit under the screens they are
// about. It reads by position, so there is no key. An app's whole flow opens from its row, a screen opens full size,
// and the apps past the overview are a click away. Pan and zoom like the other canvases.
//
//   /p/:project/f/:feature/refactor      refactorPath(project, feature)
//
// The board is data the refactor research wrote (src/server/refactor.js); layout.js places it. Images are the files
// on disk, shown as <img>: nothing on the board runs a script of its own.

import { api, request } from '../api.js';
import { peopleList, seatControl, stateBlock, topBar } from '../chrome.js';
import { actions, getState } from '../state.js';
import { canvasZoom } from '../zoom.js';
import { clear, h } from '../ui.js';
import { COL_W, estimate, layoutBoard, openingView, summaryLine } from './layout.js';

const enc = encodeURIComponent;
export const refactorPath = (projectId, featureId) => `/p/${enc(projectId)}/f/${enc(featureId)}/refactor`;
const apiBase = (p, f) => `/api/projects/${enc(p)}/features/${enc(f)}/refactor`;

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
  const stage = h('div.rb-stage', canvas);
  const top = topBar({
    crumbs: [{ label: 'Projects', href: '/' }, { label: projectId, href: `/p/${enc(projectId)}` }, { label: featureId, href: featureHref }, { label: 'Refactor' }],
    right: [peopleList(cleanups), seatControl(cleanups)],
  });
  const view = h('div.view.rb-view', top, head, stage);
  root.append(view);

  const zoom = canvasZoom({ canvas, content: board });
  stage.append(zoom.el);
  cleanups.push(() => zoom.destroy(), zoom.keys());

  const imageUrl = (name) => `${apiBase(projectId, featureId)}/images/${enc(name)}`;
  const open = new Set();   // rows whose whole flow is shown
  let more = false;         // the apps past the overview
  let data = null;
  let placed = null;
  let closeViewer = () => {};

  function picture(screen, alt) {
    return h('div.rb-pic',
      screen?.image ? h('img', { src: imageUrl(screen.image), alt, draggable: false, attrs: { loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' }, onerror: (e) => e.target.closest('.rb-shot').classList.add('missing') }) : null,
      h('span.rb-gone', 'Image missing'));
  }

  function shot(row, screen, { key, n } = {}) {
    const name = [row.title, screen.title].filter(Boolean).join(': ');
    const own = screen.source && screen.source.url !== row.source?.url ? screen.source : null;
    return h(`figure.rb-shot${screen.image ? '' : '.missing'}`, { data: { id: key ?? '' } },
      h('button.rb-open', { type: 'button', attrs: { 'aria-label': `Open ${name}` }, onclick: () => viewer(row, screen) }, picture(screen, name)),
      h('figcaption', n ? h('b.rb-n', String(n)) : null, h('span', screen.title || 'Screen'), sourceLink(own)));
  }

  /** One screen full size, with the findings about it and where it came from. Escape or a click outside closes it. */
  function viewer(row, screen) {
    const cell = data.cells.find((c) => c.row === row.id && c.screen === screen.id);
    const about = cell ? data.findings.filter((f) => f.row === row.id && f.step === cell.step) : [];
    const step = cell && data.steps.find((s) => s.id === cell.step);
    closeViewer();
    const close = () => { dialog.remove(); document.removeEventListener('keydown', onKey); closeViewer = () => {}; };
    closeViewer = close;
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    const dialog = h('div.rb-viewer', { attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': `${row.title}: ${screen.title}` }, onclick: (e) => { if (e.target === dialog) close(); } },
      h('div.rb-viewer-box',
        h('header', h('div', h('h2', row.title), h('p', [...new Set([step?.title, screen.title].filter(Boolean))].join(' · '))), h('button.btn.sm', { type: 'button', onclick: close }, 'Close')),
        h(`figure.rb-shot.rb-full${screen.image ? '' : '.missing'}`, picture(screen, `${row.title}: ${screen.title}`)),
        about.map((f) => h('p.rb-viewer-finding', f.text)),
        row.note && row.kind !== 'yours' ? h('p.rb-viewer-note', row.note) : null,
        sourceLink(screen.source ?? row.source)));
    document.addEventListener('keydown', onKey);
    view.append(dialog);
    dialog.querySelector('button')?.focus();
  }

  function draw() {
    const rows = new Map(data.rows.map((r) => [r.id, r]));
    const number = new Map(data.findings.map((f, i) => [f.id, i + 1]));
    const notes = new Map(data.findings.map((f) => [f.id, h('div.rb-finding', { data: { id: f.id } }, h('b.rb-n', String(number.get(f.id))), h('p', f.text))]));
    // Findings are measured as drawn, at their column's width.
    const probe = h('div.rb-probe', [...notes.values()].map((el) => { el.style.width = `${COL_W}px`; return el; }));
    board.append(probe);
    const heights = new Map([...probe.children].map((el) => [el.dataset.id, el.offsetHeight]));
    probe.remove();
    placed = layoutBoard(data, { heightOf: (f) => heights.get(f.id) ?? estimate(f), open, more });

    const at = (el, box, height = true) => { Object.assign(el.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, ...(height ? { height: `${box.h}px` } : {}) }); return el; };
    const steps = placed.steps.map((box, i) => at(h('h3.rb-step', { style: { '--i': i } }, data.steps[i].title), box));
    const frames = placed.rows.map((box, i) => {
      const row = rows.get(box.id);
      const shown = open.has(row.id);
      return at(h(`section.rb-row${row.kind === 'yours' ? '.yours' : ''}`, { data: { id: row.id }, style: { '--i': i }, attrs: { 'aria-label': row.title } },
        h('header',
          h('h2', row.title),
          row.kind === 'yours' ? h('span.rb-tag', 'Current') : sourceLink(row.source),
          row.screens.length ? h('button.rb-flow', { type: 'button', attrs: { 'aria-expanded': String(shown) }, onclick: () => { shown ? open.delete(row.id) : open.add(row.id); redraw(); } },
            shown ? 'Hide the flow' : `Whole flow (${row.screens.length})`) : null),
        shown && box.flow ? h('p.rb-flow-note', { style: { top: `${box.flow.y - box.y}px` } }, row.note || `${row.title}, in order`) : null), box);
    });
    const cells = [...placed.cells].map(([key, box]) => {
      const [rowId] = key.split('/');
      const row = rows.get(rowId);
      return at(shot(row, row.screens.find((s) => s.id === box.screen), { key }), box);
    });
    const flows = [...placed.flows].flatMap(([rowId, boxes]) => {
      const row = rows.get(rowId);
      return boxes.map((box, i) => at(shot(row, row.screens.find((s) => s.id === box.id), { n: i + 1 }), box));
    });
    const findings = [...notes].map(([id, el]) => at(el, placed.findings.get(id), false));
    const wires = placed.arrows.length ? h('svg.rb-wires', { width: placed.w, height: placed.h, viewBox: `0 0 ${placed.w} ${placed.h}`, 'aria-hidden': 'true' },
      h('defs', h('marker', { id: 'rb-head', viewBox: '0 0 10 10', refX: 8.5, refY: 5, markerWidth: 9, markerHeight: 9, markerUnits: 'userSpaceOnUse', orient: 'auto-start-reverse' }, h('path', { d: 'M1 1.5 L9 5 L1 8.5' }))),
      placed.arrows.map((a, i) => h('g', { 'data-from': a.from, 'data-to': a.to, style: `--i:${i}` }, h('path', { d: a.d, 'marker-end': 'url(#rb-head)', pathLength: 1 })))) : null;
    const labels = placed.arrows.filter((a) => a.label).map((a) => h('span.rb-label', { style: { left: `${a.mid.x}px`, top: `${a.mid.y}px` } }, a.label));
    clear(board, frames, steps, wires, cells, flows, findings, labels);
    Object.assign(board.style, { width: `${placed.w}px`, height: `${placed.h}px` });

    // Hovering a finding lights the screen its arrow points at, when it has one.
    for (const a of placed.arrows) {
      const el = notes.get(a.from);
      const target = () => board.querySelector(`[data-id="${CSS.escape(a.to)}"]`);
      el.addEventListener('mouseenter', () => target()?.classList.add('lit'));
      el.addEventListener('mouseleave', () => target()?.classList.remove('lit'));
    }
  }

  function header() {
    const hidden = data.rows.filter((r) => r.more).length;
    clear(head,
      h('div.rb-decision',
        h('p.rb-title', data.question || data.title || (data.about ? `${data.about}: yours and how others do it` : 'Yours and how others do it')),
        data.takeaway ? h('p.rb-takeaway', data.takeaway) : null),
      h('div.rb-tools',
        h('p.rb-meta', summaryLine(data), data.legacy ? ' · screens lined up by order' : ''),
        hidden ? h('button.btn.sm', { type: 'button', attrs: { 'aria-pressed': String(more) }, onclick: () => { more = !more; header(); redraw(); } }, more ? 'Fewer apps' : `${hidden} more app${hidden === 1 ? '' : 's'}`) : null,
        h('a.lk', { href: api.fileUrl(projectId, featureId, 'refactor/research.md'), target: '_blank', attrs: { rel: 'noopener' } }, 'Read the research')));
  }

  /** Drawn again after a row opens or more apps show, keeping the zoom and the place in view. A board at Fit is not
   *  fitted again: the taller board brings a scroll bar, and refitting to it would shrink everything under the reader. */
  function redraw() {
    const keep = { left: canvas.scrollLeft, top: canvas.scrollTop };
    zoom.keep();
    draw();
    canvas.scrollTo({ ...keep, behavior: 'instant' });
  }

  function paint(reply) {
    document.title = `Refactor · ${featureId} · Playout`;
    if (!reply || !reply.rows?.length) {
      stage.replaceWith(h('div.fill', stateBlock({ glyph: 'doc', title: 'No refactor board yet', text: 'The refactor research has not written a board for this feature.', acts: [h('a.btn', { href: featureHref }, 'Back to the feature')] })));
      return;
    }
    data = reply;
    header();
    draw();
    // All of it when a finding can still be read at that size; otherwise as wide as reads, with Fit (0) a click away.
    requestAnimationFrame(() => {
      const fit = openingView(placed, data, { w: canvas.clientWidth, h: canvas.clientHeight });
      if (fit.fit) return zoom.fit({ animate: false });
      zoom.set(fit.zoom, { x: 0, y: 0 }, { animate: false });
      canvas.scrollTo({ left: fit.left, top: fit.top, behavior: 'instant' });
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
    closeViewer();
  };
}
