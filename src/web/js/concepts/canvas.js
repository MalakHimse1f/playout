// The concepts canvas (PL-182): what concept autopilot drew, one tab per concept. Each tab has the concept's
// pitch, wedge and visual direction, its screens in device frames left to right, and beside them the spec of the
// selected screen. Picking an element on a screen (any data-el) selects its spec entry; hovering an entry outlines
// the element. Screens are the files on disk, in sandboxed iframes (model.js, src/server/concepts.js).
// Make a demo (PL-185, PL-208) has an agent turn the concept into a clickable demo of its happy paths; a Screens | Prototype switch then shows the
// drawn screens or the app running in one device frame, sandboxed, with taps on its data-el ids tied to the spec.
//
// PL-184: Ask on this canvas can change the concept shown (src/server/concept-change.js). While that job runs, the
// elements it names carry a dashed outline and a "working…" tag and their spec entries dim; when it lands, the
// screens reload in place and a toast offers Undo. The job is the feature's job in the store, so this holds after a
// reload and while the person browses the other concepts.
// PL-186: a change to a concept with a demo changes the app too. With the prototype shown, it is covered
// by a calm "Working on this change" layer that takes no taps (the elements it names outlined beneath); when the change
// lands the app reloads, the layer fades and a toast offers Undo; a failed change uncovers the old app.
// PL-202: the toast's Undo and the change's entry in Ask are one Undo (undo.js): each reply of GET …/concepts says
// which change Undo puts back, and the canvas hands it there, so Undo stays in Ask after the toast has gone.
//
//   /p/:project/f/:feature/concepts      conceptsPath(project, feature): the one way in (PL-181 opens it on finish)
//   …/concepts?c=<n>                      the same, on concept n's tab (PL-208: each tab is a link)

import { DV } from '/kits/devices/devices.js';
import { darkBackground } from '/core/autopilot.js';
import { request } from '../api.js';
import { setAskSubject } from '../ask.js';
import { peopleList, seatControl, skeleton, stateBlock, topBar } from '../chrome.js';
import { drawnIn } from '../decide/draw.js';
import { block, parse } from '../layout/markdown.js';
import { segmented } from '../settings/parts.js';
import { actions, getState, select, subscribe } from '../state.js';
import { canvasZoom } from '../zoom.js';
import { clear, dialog, h, icon, markWorking, reducedMotion, spinner, toast } from '../ui.js';
import { APP_SANDBOX, SCREEN_SANDBOX, appRun, conceptIndex, landedText, prototypeLocked, rowColumns, screenOf, showTabs, specFor, swatches, tabLabel } from './model.js';
import { backlogButton } from './backlog.js'; // PL-187
import { canUndo, noteConcepts, undoChange, undoShown, watchUndo } from './undo.js'; // PL-202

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
  let picked = { screen: null, el: null, shown: null }; // screen: a screen id, or 'app' for the demo; shown: the demo's screen a tap was on
  let specScreen = null;   // the screen whose spec is shown
  const frames = new Map(); // screen id (or 'app') → iframe
  const views = new Map();  // concept n → 'screens' | 'prototype'
  const built = new Set();  // concept n whose Make a demo run was seen running
  let buildKey = '';
  const acts = h('div.cx-acts');
  const build = h('div.cx-build');
  const viewOf = (concept) => (concept.app ? views.get(concept.n) ?? 'prototype' : 'screens');
  let working = null;      // { id, n, els } of the change job running on a concept (PL-184)

  const post = (screenId, message) => frames.get(screenId)?.contentWindow?.postMessage({ playout: 'mark', ...message }, '*');
  const concept = () => data?.concepts[on];

  /** Ask is about the concept on screen, and the element picked on it, which a change starts from. */
  const tellAsk = () => {
    const c = concept();
    setAskSubject(c ? { kind: 'concept', ref: String(c.n), label: c.name, el: picked.el, detail: picked.el ? `Selected: ${picked.el}` : '' } : null);
  };
  cleanups.push(() => setAskSubject(null));

  /** Marks what the running change touches on the concept shown: its elements, their spec entries, or its screens. */
  function paintWorking() {
    const here = Boolean(working && concept()?.n === working.n);
    const els = here ? working.els : [];
    const locked = prototypeLocked(working, concept(), concept() && viewOf(concept()));
    for (const [id, frame] of frames) {
      frame.contentWindow?.postMessage({ playout: 'work', els }, '*');
      const whole = here && !els.length && id !== 'app';
      frame.closest('.cx-frame')?.classList.toggle('working', whole);
      markWorking(frame.closest('.cx-frame')?.querySelector('figcaption'), whole);
      if (id !== 'app') continue;
      frame.inert = locked; // no taps or keys reach the app while it is being replaced
      frame.closest('.cx-device')?.classList.toggle('locked', locked);
    }
    for (const entry of spec.querySelectorAll('.cx-entry')) entry.classList.toggle('working', els.includes(entry.dataset.el));
    for (const [i, tab] of [...tabs.children].entries()) {
      const n = data.concepts[i]?.n;
      const on = (Boolean(working) && n === working.n) || appRun(getState().job, n)?.state === 'running'; // a change, or Make a demo
      tab.classList.toggle('working', on);
      markWorking(tab, on);
    }
  }

  /** The concepts as they are on disk now; the concept shown keeps its tab, and its screens reload in place. */
  async function reload(n) {
    const reply = await request('GET', apiBase(projectId, featureId));
    if (!alive) return;
    data = reply;
    noteConcepts(projectId, featureId, reply.concepts);
    const c = concept();
    if (c?.n !== n) return;
    for (const [id, frame] of frames) {
      frame.src = id === 'app' ? `${apiBase(projectId, featureId)}/${c.n}/app?v=${enc(c.app ?? '')}` // the change rewrote the app too
        : `${apiBase(projectId, featureId)}/${c.n}/screens/${enc(id)}?r=${c.revision ?? ''}`;
      const fig = frame.closest('.cx-frame');
      fig.classList.remove('settle');
      void fig.offsetWidth; // restart the settle
      fig.classList.add('settle');
    }
    paintSpec();
    pick(picked.screen, picked.el, picked.shown);
  }

  // An Undo pressed here or in Ask, or refused: the concept is read again, and with it what can be undone.
  cleanups.push(watchUndo(({ p, f, n }) => {
    if (p === projectId && f === featureId && n && data) reload(n).catch((error) => toast(error.message));
  }));

  // The tab of a concept Make a demo is building shows the working sign too (PL-216).
  cleanups.push(select((s) => (s.job?.kind === 'concept-app' ? `${s.job.id} ${s.job.state}` : null), () => { if (data) paintWorking(); }));

  /** Follows the feature's job: a change to a concept marks it while it runs, and lands or fails once. */
  cleanups.push(select((s) => s.job, (job) => {
    const change = job?.kind === 'change' && job.request?.n ? job : null;
    if (change?.state === 'running') {
      if (working?.id !== change.id) { working = { id: change.id, n: Number(change.request.n), els: change.request.els ?? [] }; if (data) paintWorking(); }
      return;
    }
    if (!working || (change && change.id !== working.id)) return;
    const { n } = working;
    working = null;
    if (!data) return;
    const name = data.concepts.find((c) => c.n === n)?.name ?? `Concept ${n}`;
    if (change?.state === 'done') {
      const c = concept();
      const said = landedText(c?.n === n ? c : null, c && viewOf(c));
      // The layer stays until the new app is loading, then fades. Undo is offered once the server says it can be,
      // and not when Ask's open panel already shows it: one Undo on screen.
      reload(n).then(() => {
        if (alive) toast(said, canUndo(projectId, featureId, n, change.id) && !undoShown(projectId, featureId, n) ? { action: { label: 'Undo', on: () => undoChange(projectId, featureId, n, change.id, name) }, ms: 8000 } : {});
      }, (error) => toast(error.message)).finally(paintWorking);
      return;
    }
    paintWorking();
    if (change?.state === 'failed') toast(change.error || `The change did not apply. ${name} is as it was.`, { ms: 8000 });
    else if (change?.state === 'stopped') toast(`Stopped. ${name} is as it was.`);
  }));

  function onMessage(e) {
    const d = e.data;
    if (!d || d.playout !== 'pick' || !(d.el === null || typeof d.el === 'string')) return;
    const screen = [...frames].find(([, frame]) => frame.contentWindow === e.source)?.[0];
    if (screen) pick(screen, d.el, typeof d.screen === 'string' ? d.screen : null); // PL-234: the demo names the screen shown
  }
  addEventListener('message', onMessage);
  cleanups.push(() => removeEventListener('message', onMessage));

  /**
   * Selects a screen and one of its elements (or none): on the screen, in the spec, and on the canvas. In the demo,
   * `view` is the screen the tap was made on (PL-234); with none (an entry clicked in the spec, or a demo built before
   * PL-234), the spec shown stays when it describes the element.
   */
  function pick(screenId, el, view = null) {
    if (picked.screen && picked.screen !== screenId) post(picked.screen, { el: null });
    const concept = data.concepts[on];
    const shown = screenId === 'app' ? screenOf(concept.spec, concept.screens, el, view ?? specScreen)?.id ?? null : screenId;
    const changed = specScreen !== shown;
    picked = { screen: screenId, el, shown: screenId === 'app' ? shown : null };
    post(screenId, { el });
    for (const [id, frame] of frames) frame.closest('.cx-frame').classList.toggle('on', id === screenId);
    if (changed) paintSpec(shown);
    for (const entry of spec.querySelectorAll('.cx-entry')) entry.classList.toggle('on', entry.dataset.el === el);
    spec.querySelector('.cx-gap')?.remove();
    const entry = [...spec.querySelectorAll('.cx-entry')].find((x) => x.dataset.el === el);
    if (entry) entry.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
    else if (el) spec.querySelector('.cx-entries')?.before(h('p.cx-gap', `The spec has no entry for “${el}”.`));
    tellAsk();
  }

  function paintSpec(screenId = specScreen) {
    const concept = data.concepts[on];
    const screen = concept.screens.find((s) => s.id === screenId) ?? concept.screens[0];
    specScreen = screen?.id ?? null;
    if (!screen) return clear(spec, h('p.cx-quiet', 'This concept has no screens yet.'));
    const target = viewOf(concept) === 'prototype' ? 'app' : screen.id; // where an entry's element is outlined
    const { intro, entries } = specFor(concept.spec, screen, concept.screens);
    clear(spec,
      h('h2', h('span', 'Spec'), ' · ', screen.title),
      intro ? h('div.cx-intro', markdown(intro)) : null,
      entries.length ? h('div.cx-entries', entries.map((entry) => h('article.cx-entry', {
        data: { el: entry.id },
        attrs: { tabindex: '0' },
        onmouseenter: () => post(target, { hover: true, el: entry.id }),
        onmouseleave: () => post(target, { hover: true, el: null }),
        onclick: () => pick(target, entry.id),
        onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(target, entry.id); } },
      }, h('h3', h('code', entry.id)), markdown(entry.text)))) : h('p.cx-quiet', 'spec.md has no entries for this screen.'));
    if (working) paintWorking();
  }

  /** A device of the feature's first device and pose with a sandboxed iframe in its screen: frame `id` of concept `n`. */
  function deviceBox(id, n, title, src, sandbox) {
    const size = DV.size(device.target, device.state);
    let html;
    let first = true;
    try {
      html = DV.render(device.target, device.state, () => (first ? ((first = false), '<div class="cx-slot"></div>') : ''));
    } catch {
      html = DV.render('iphone', 'portrait', () => '<div class="cx-slot"></div>');
    }
    // PL-208: the status bar reads on the screen under it: light on a dark direction.
    const box = h(`div.cx-device${darkBackground(data?.concepts.find((c) => c.n === n)?.direction?.tokens) ? '.dark' : ''}`, { style: { width: `${size.w}em`, height: `${size.h}em` } });
    box.innerHTML = html; // the device kit's own markup; the screen goes in the iframe below
    const iframe = h('iframe.cx-screen', {
      title, src,
      attrs: { sandbox, referrerpolicy: 'no-referrer', loading: 'lazy' },
      // A frame that loads (first, or again after a change or a Reload) is told what is picked and what is being worked on.
      onload: () => {
        if (picked.screen === id && picked.el) post(id, { el: picked.el });
        if (working?.n === n) iframe.contentWindow?.postMessage({ playout: 'work', els: working.els }, '*');
      },
    });
    box.querySelector('.cx-slot')?.append(iframe);
    return { box, iframe };
  }

  function frame(concept, screen, i) {
    const { box, iframe } = deviceBox(screen.id, concept.n, `${concept.name}: ${screen.title}`, `${apiBase(projectId, featureId)}/${concept.n}/screens/${enc(screen.id)}`, SCREEN_SANDBOX);
    frames.set(screen.id, iframe);
    return h('figure.cx-frame', { style: { '--i': i }, onclick: (e) => { if (!e.target.closest('iframe') && picked.screen !== screen.id) pick(screen.id, null); } },
      h('figcaption', h('b', String(i + 1)), screen.title), box);
  }

  /** The demo in one device frame: the app's own scripts run, in an opaque origin with no network. */
  function prototypeFrame(concept) {
    const { box, iframe } = deviceBox('app', concept.n, `${concept.name}: demo`, `${apiBase(projectId, featureId)}/${concept.n}/app?v=${enc(concept.app)}`, APP_SANDBOX);
    frames.set('app', iframe);
    box.append(h('div.cx-lock', { attrs: { role: 'status' } }, h('span', spinner(), 'Working on this change')));
    return h('figure.cx-frame.on', { style: { '--i': 0 } }, h('figcaption', 'Prototype'), box);
  }

  function reloadApp() {
    const iframe = frames.get('app');
    if (iframe) iframe.src = iframe.src; // runs the app again from its first screen, with its sample data
  }

  function makeItWork(concept) {
    actions.run({ stage: 'app', concept: concept.n }, () => request('POST', `${apiBase(projectId, featureId)}/${concept.n}/app`, {}));
  }

  /** The concept's actions and, while Make a demo runs or after it failed, its live list (as autopilot shows it). */
  function paintActs(s = getState()) {
    const concept = data?.concepts[on];
    if (!concept) return;
    const run = appRun(s.job, concept.n);
    const owner = s.me?.owner === true; // Make a demo starts an agent run: the owner's to start
    const key = JSON.stringify([concept.n, concept.app, viewOf(concept), run, s.job?.state === 'running', owner]);
    if (key === buildKey) return;
    buildKey = key;
    if (run?.state === 'running') built.add(concept.n);
    else if (built.delete(concept.n) && run?.state === 'done') { views.set(concept.n, 'prototype'); refresh(); }
    const busy = s.job?.state === 'running';
    const view = viewOf(concept);
    clear(acts,
      concept.app ? segmented('cx-view', 'Show', [{ id: 'screens', name: 'Screens' }, { id: 'prototype', name: 'Prototype' }], view, (id) => { views.set(concept.n, id); show(on); }) : null,
      concept.app && view === 'prototype' ? h('button.btn.sm.cx-reload', { type: 'button', title: 'Run the prototype again from its start', onclick: reloadApp }, icon('replay'), 'Reload') : null,
      // PL-397: held, not dead, while a step runs on the feature: pressing it shows the server's refusal, which says
      // what is running (a change to this concept, say) and to wait for it or stop it.
      owner && concept.screens.length ? h(`button.btn.sm${concept.app ? '' : '.pri'}${busy ? '.held' : ''}`, {
        type: 'button', attrs: { 'aria-disabled': busy ? 'true' : null },
        title: busy ? 'Wait for the step running on this feature to finish, or stop it'
          : concept.app ? 'Make the demo again from the screens and spec' : 'Have an agent turn the screens and spec into a clickable demo of the happy paths',
        onclick: () => makeItWork(concept),
      }, concept.app ? 'Rebuild' : 'Make a demo') : null);
    const done = run?.steps.filter((x) => x.state !== 'running') ?? [];
    clear(build, run && run.state !== 'done' ? h('div.ap', { data: { s: run.state }, attrs: { 'aria-live': 'polite' } },
      done.length ? h('ul.ap-done', done.map((x) => h('li', { data: { s: x.state } }, x.state === 'done' ? icon('ok') : h('span.ap-x', '–'), x.label))) : null,
      run.state === 'running' && run.now.length ? h('ul.ap-now', run.now.map((x) => h('li', spinner(), h('span', x.label)))) : null,
      run.state === 'running' ? h('button.btn.sm', { type: 'button', disabled: Boolean(s.job?.line?.startsWith('Stopping')), onclick: () => actions.stopJob() }, 'Stop') : null,
      run.state === 'failed' && run.error ? h('p.ap-note', run.error) : null) : null);
  }

  /** Reads the concepts again (after Make a demo) and shows the same tab. */
  function refresh() {
    request('GET', apiBase(projectId, featureId)).then((reply) => {
      if (!alive) return;
      data = reply;
      noteConcepts(projectId, featureId, reply.concepts);
      buildKey = '';
      show(Math.min(on, data.concepts.length - 1));
    }).catch(() => {});
  }

  function show(index) {
    on = index;
    const concept = data.concepts[on];
    // PL-208: the tab shown is in the address, so a link opens it; the spec starts at its top.
    const url = new URL(location.href);
    url.searchParams.set('c', String(concept.n));
    if (url.href !== location.href) history.replaceState(history.state, '', url);
    spec.scrollTop = 0;
    for (const [i, tab] of [...tabs.children].entries()) { tab.setAttribute('aria-selected', String(i === on)); tab.tabIndex = i === on ? 0 : -1; }
    const swatchList = swatches(concept.direction.tokens);
    clear(head,
      h('div.cx-headline', h('p.cx-pitch', concept.pitch || concept.name), acts),
      h('p.cx-meta',
        concept.wedge ? h('span', h('b', 'Wedge'), ' ', concept.wedge) : null,
        concept.direction.name ? h('span.cx-dir', h('b', 'Direction'), ' ', concept.direction.name,
          swatchList.length ? h('span.cx-sw', swatchList.map((s) => h('i', { title: `${s.name} ${s.value}`, style: { background: s.value } }))) : null) : null),
      build);
    frames.clear();
    const prototype = viewOf(concept) === 'prototype';
    picked = { screen: prototype ? 'app' : concept.screens[0]?.id ?? null, el: null, shown: null };
    canvas.setAttribute('aria-label', prototype ? 'Prototype' : 'Screens');
    row.style.setProperty('--cols', String(prototype ? 1 : rowColumns(concept.screens.length)));
    clear(row, prototype ? prototypeFrame(concept)
      : concept.screens.length ? concept.screens.map((s, i) => frame(concept, s, i)) : h('div.fill', stateBlock({ glyph: 'doc', title: 'No screens yet', text: 'This concept has no screens on disk.' })));
    frames.get(picked.screen)?.closest('.cx-frame').classList.add('on');
    buildKey = '';
    paintActs();
    paintSpec(concept.screens[0]?.id ?? null);
    paintWorking();
    tellAsk();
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
    if (getState().me?.owner !== false) links.append(backlogButton({ projectId, featureId, concept })); // PL-187: owner only, like every agent run
    show(conceptIndex(concepts, new URLSearchParams(location.search).get('c')));
  }

  cleanups.push(subscribe((s) => paintActs(s)));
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
    noteConcepts(projectId, featureId, reply.concepts);
    paint();
  }).catch((error) => {
    if (alive) body.replaceWith(h('div.fill', stateBlock({ glyph: 'doc', title: 'The concepts could not be loaded', text: error.message, acts: [h('a.btn', { href: featureHref }, 'Back to the feature')] })));
  });

  return () => {
    alive = false;
    for (const fn of cleanups) fn();
  };
}
