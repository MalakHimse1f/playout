// The concepts canvas (PL-182): what concept autopilot drew, one tab per concept. Each tab has the concept's
// pitch, wedge and visual direction, its screens in device frames left to right, and beside them the spec of the
// selected screen. Picking an element on a screen (any data-el) selects its spec entry; hovering an entry outlines
// the element. Screens are the files on disk, in sandboxed iframes (model.js, src/server/concepts.js).
//
//   /p/:project/f/:feature/concepts      conceptsPath(project, feature): the one way in (PL-181 opens it on finish)

import { DV } from '/kits/devices/devices.js';
import { request } from '../api.js';
import { peopleList, seatControl, skeleton, stateBlock, topBar } from '../chrome.js';
import { drawnIn } from '../decide/draw.js';
import { block, parse } from '../layout/markdown.js';
import { actions, getState } from '../state.js';
import { canvasZoom } from '../zoom.js';
import { clear, dialog, h, reducedMotion } from '../ui.js';
import { SCREEN_SANDBOX, showTabs, specFor, swatches, tabLabel } from './model.js';

const enc = encodeURIComponent;
export const conceptsPath = (projectId, featureId) => `/p/${enc(projectId)}/f/${enc(featureId)}/concepts`;
const apiBase = (p, f) => `/api/projects/${enc(p)}/features/${enc(f)}/concepts`;

const markdown = (text) => parse(text).map(block);

export function mountConcepts(root, { project: projectId, feature: featureId }) {
  const cleanups = [];
  let alive = true;
  const featureHref = `/p/${enc(projectId)}/f/${enc(featureId)}`;

  const tabs = h('div.cx-tabs', { attrs: { role: 'tablist', 'aria-label': 'Concepts' } });
  const links = h('div.cx-links');
  const head = h('div.cx-head');
  const row = h('div.cx-row');
  const canvas = h('main.cx-canvas.dots', { attrs: { 'aria-label': 'Screens' } }, row);
  const spec = h('aside.cx-spec', { attrs: { 'aria-label': 'Spec' } });
  const body = h('div.cx-body', h('div.cx-stage', canvas), spec);
  const top = topBar({
    crumbs: [{ label: 'Projects', href: '/' }, { label: projectId, href: `/p/${enc(projectId)}` }, { label: featureId, href: featureHref }, { label: 'Concepts' }],
    right: [peopleList(cleanups), seatControl(cleanups)],
  });
  const view = h('div.view.cx-view', top, h('div.cx-bar', tabs, links), head, body);
  root.append(view);

  const zoom = canvasZoom({ canvas, content: row });
  canvas.parentElement.append(zoom.el);
  cleanups.push(() => zoom.destroy(), zoom.keys());

  let data = null;
  let device = { target: 'iphone', state: 'portrait' };
  let on = 0;              // the concept tab shown
  let picked = { screen: null, el: null };
  const frames = new Map(); // screen id → iframe

  const post = (screenId, message) => frames.get(screenId)?.contentWindow?.postMessage({ playout: 'mark', ...message }, '*');

  function onMessage(e) {
    const d = e.data;
    if (!d || d.playout !== 'pick' || !(d.el === null || typeof d.el === 'string')) return;
    const screen = [...frames].find(([, frame]) => frame.contentWindow === e.source)?.[0];
    if (screen) pick(screen, d.el);
  }
  addEventListener('message', onMessage);
  cleanups.push(() => removeEventListener('message', onMessage));

  /** Selects a screen and one of its elements (or none): on the screen, in the spec, and on the canvas. */
  function pick(screenId, el) {
    if (picked.screen && picked.screen !== screenId) post(picked.screen, { el: null });
    const changed = picked.screen !== screenId;
    picked = { screen: screenId, el };
    post(screenId, { el });
    for (const [id, frame] of frames) frame.closest('.cx-frame').classList.toggle('on', id === screenId);
    if (changed) paintSpec();
    for (const entry of spec.querySelectorAll('.cx-entry')) entry.classList.toggle('on', entry.dataset.el === el);
    spec.querySelector('.cx-gap')?.remove();
    const entry = [...spec.querySelectorAll('.cx-entry')].find((x) => x.dataset.el === el);
    if (entry) entry.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
    else if (el) spec.querySelector('.cx-entries')?.before(h('p.cx-gap', `The spec has no entry for “${el}”.`));
  }

  function paintSpec() {
    const concept = data.concepts[on];
    const screen = concept.screens.find((s) => s.id === picked.screen) ?? concept.screens[0];
    if (!screen) return clear(spec, h('p.cx-quiet', 'This concept has no screens yet.'));
    const { intro, entries } = specFor(concept.spec, screen, concept.screens);
    clear(spec,
      h('h2', h('span', 'Spec'), ' · ', screen.title),
      intro ? h('div.cx-intro', markdown(intro)) : null,
      entries.length ? h('div.cx-entries', entries.map((entry) => h('article.cx-entry', {
        data: { el: entry.id },
        attrs: { tabindex: '0' },
        onmouseenter: () => post(screen.id, { hover: true, el: entry.id }),
        onmouseleave: () => post(screen.id, { hover: true, el: null }),
        onclick: () => pick(screen.id, entry.id),
        onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(screen.id, entry.id); } },
      }, h('h3', h('code', entry.id)), markdown(entry.text)))) : h('p.cx-quiet', 'spec.md has no entries for this screen.'));
  }

  function frame(concept, screen, i) {
    const size = DV.size(device.target, device.state);
    let html;
    let first = true;
    try {
      html = DV.render(device.target, device.state, () => (first ? ((first = false), '<div class="cx-slot"></div>') : ''));
    } catch {
      html = DV.render('iphone', 'portrait', () => '<div class="cx-slot"></div>');
    }
    const box = h('div.cx-device', { style: { width: `${size.w}em`, height: `${size.h}em` } });
    box.innerHTML = html; // the device kit's own markup; the screen goes in the iframe below
    const iframe = h('iframe.cx-screen', {
      title: `${concept.name}: ${screen.title}`,
      src: `${apiBase(projectId, featureId)}/${concept.n}/screens/${enc(screen.id)}`,
      attrs: { sandbox: SCREEN_SANDBOX, referrerpolicy: 'no-referrer', loading: 'lazy' },
    });
    box.querySelector('.cx-slot')?.append(iframe);
    frames.set(screen.id, iframe);
    return h('figure.cx-frame', { style: { '--i': i }, onclick: (e) => { if (!e.target.closest('iframe') && picked.screen !== screen.id) pick(screen.id, null); } },
      h('figcaption', h('b', String(i + 1)), screen.title), box);
  }

  function show(index) {
    on = index;
    const concept = data.concepts[on];
    for (const [i, tab] of [...tabs.children].entries()) { tab.setAttribute('aria-selected', String(i === on)); tab.tabIndex = i === on ? 0 : -1; }
    const swatchList = swatches(concept.direction.tokens);
    clear(head,
      h('p.cx-pitch', concept.pitch || concept.name),
      h('p.cx-meta',
        concept.wedge ? h('span', h('b', 'Wedge'), ' ', concept.wedge) : null,
        concept.direction.name ? h('span.cx-dir', h('b', 'Direction'), ' ', concept.direction.name,
          swatchList.length ? h('span.cx-sw', swatchList.map((s) => h('i', { title: `${s.name} ${s.value}`, style: { background: s.value } }))) : null) : null));
    frames.clear();
    picked = { screen: concept.screens[0]?.id ?? null, el: null };
    clear(row, concept.screens.length ? concept.screens.map((s, i) => frame(concept, s, i)) : h('div.fill', stateBlock({ glyph: 'doc', title: 'No screens yet', text: 'This concept has no screens on disk.' })));
    frames.get(picked.screen)?.closest('.cx-frame').classList.add('on');
    paintSpec();
    requestAnimationFrame(() => zoom.fit({ animate: false }));
  }

  function paint() {
    const { concepts } = data;
    document.title = `Concepts · ${featureId} · Playout`;
    if (!concepts.length) {
      body.replaceWith(h('div.fill', stateBlock({ glyph: 'doc', title: 'No concepts yet', text: data.state === 'running' ? 'Autopilot is still working on them.' : 'Autopilot has not drawn any concepts for this feature.', acts: [h('a.btn', { href: featureHref }, 'Back to the feature')] })));
      return;
    }
    tabs.hidden = !showTabs(concepts);
    clear(tabs, showTabs(concepts) ? concepts.map((c, i) => h('button.cx-tab', {
      type: 'button',
      attrs: { role: 'tab' },
      onclick: () => show(i),
      onkeydown: (e) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (!step) return;
        const next = (i + step + concepts.length) % concepts.length;
        show(next);
        tabs.children[next].focus();
      },
    }, tabLabel(c))) : null);
    clear(links,
      data.research ? h('button.lk', { type: 'button', onclick: () => dialog({ title: 'Research', wide: true, cls: 'cx-doc', body: h('div.cx-md', markdown(data.research)) }) }, 'Research') : null,
      data.assumptions.length ? h('button.lk', { type: 'button', onclick: () => dialog({ title: 'Answered for you', sub: 'What autopilot decided on its own, and why.', cls: 'cx-doc', body: h('ol.cx-answers', data.assumptions.map((a) => h('li', h('b', a.question), h('p', a.answer), a.why ? h('small', a.why) : null))) }) }, 'Answered for you') : null);
    show(0);
  }

  clear(spec, skeleton(4));
  // The feature's record names its first device; without it the screens stand in an iPhone.
  const feature = getState().feature?.id === featureId && getState().project?.id === projectId ? null : actions.openFeature(projectId, featureId);
  Promise.all([request('GET', apiBase(projectId, featureId)), feature]).then(([reply]) => {
    if (!alive) return;
    const s = getState();
    device = drawnIn(null, s.project?.settings ?? {}, s.feature?.record ?? null);
    const crumb = top.querySelectorAll('.crumb a')[1];
    if (crumb && s.project?.name) crumb.textContent = s.project.name;
    data = reply;
    paint();
  }).catch((error) => {
    if (alive) body.replaceWith(h('div.fill', stateBlock({ glyph: 'doc', title: 'The concepts could not be loaded', text: error.message, acts: [h('a.btn', { href: featureHref }, 'Back to the feature')] })));
  });

  return () => {
    alive = false;
    for (const fn of cleanups) fn();
  };
}
