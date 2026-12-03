// One screen up close: large in one state, small in the others, with the built app beside the wireframe
// when the feature folder has a screenshot. The right pane holds its route, what demo mode sets up, the
// scenarios it covers and its parts. A part and its drawing point at each other.

import { clear, enter, footingTag, h, icon, keys, plural, reducedMotion, spring } from '../ui.js';
import { jump } from './jump.js';
import { builtOf, fileUrl, frame, gwt, partsOf, scenarioOf, sizeOf, wireOf } from './model.js';

const travel = spring(190, 21);
const PICK = 'playout.layout.built'; // which of wireframe, built, both a person last chose (this browser only)

const remembered = () => { try { return localStorage.getItem(PICK); } catch { return null; } };
const remember = (v) => { try { localStorage.setItem(PICK, v); } catch { /* a private window keeps nothing */ } };

/**
 * createCloseUp({ ctx, host, right, onBack, onPlace(screenId, colKey) })
 * host: the element in the center to fill. → { show(data, screenId, colKey, from), update(data), el, screen, col, destroy() }
 */
export function createCloseUp({ ctx, host, right, onBack, onPlace }) {
  let data = null;
  let screenId = null, colKey = null;
  let view = remembered() ?? 'both';
  let pinned = null, hovered = null;
  const openScenarios = new Set();
  const offs = [];

  const title = h('h2');
  const route = h('code.ly-route');
  const count = h('span.ly-count');
  const prev = h('button.icon-btn', { type: 'button', attrs: { 'aria-label': 'Previous screen' }, title: 'Previous screen (←)', onclick: () => step(-1) }, icon('back'));
  const next = h('button.icon-btn', { type: 'button', attrs: { 'aria-label': 'Next screen' }, title: 'Next screen (→)', onclick: () => step(1) }, icon('arrow'));
  const states = h('div.seg.ly-states', { attrs: { role: 'tablist', 'aria-label': 'Target state' } });
  const views = h('div.seg.ly-views', { attrs: { role: 'group', 'aria-label': 'What to show' } });
  const main = h('div.ly-main');
  const others = h('div.ly-others', { attrs: { 'aria-label': 'The other states' } });
  const rings = h('div.ly-rings', { attrs: { 'aria-hidden': 'true' } });
  const stage = h('div.ly-stage.dots', main, others, rings);
  const el = h('div.ly-close',
    h('div.ly-ch',
      h('button.btn.quiet.sm.ly-backbtn', { type: 'button', onclick: () => onBack() }, icon('back'), h('span', 'Board'), h('kbd', 'Esc')),
      h('div.ly-chn', title, route),
      h('div.ly-pager', count, prev, next)),
    h('div.ly-cc', states, views),
    stage);
  host.append(el);

  const entry = () => data.layout.screens.find((s) => s.id === screenId) ?? null;
  const col = () => data.cols.find((c) => c.key === colKey) ?? data.cols[0];

  function step(by) {
    const list = data.screens.some((s) => s.id === screenId) ? data.screens : data.layout.screens;
    const i = list.findIndex((s) => s.id === screenId);
    const to = list[(i + by + list.length) % list.length];
    if (to && to.id !== screenId) go(to.id, colKey, { dir: by });
  }
  function stepState(by) {
    const i = data.cols.findIndex((c) => c.key === colKey);
    const to = data.cols[(i + by + data.cols.length) % data.cols.length];
    if (to && to.key !== colKey) go(screenId, to.key);
  }

  /** Moves to another screen or state, keeping the view. */
  function go(s, c, { dir = 0 } = {}) {
    const changedScreen = s !== screenId;
    const from = !changedScreen ? others.querySelector(`[data-col="${CSS.escape(c)}"] .lx-frame > *`)?.getBoundingClientRect() : null;
    screenId = s;
    colKey = c;
    if (changedScreen) { pinned = null; hovered = null; openScenarios.clear(); }
    onPlace(screenId, colKey);
    paintStage({ from, dir });
    paintRight(changedScreen);
  }

  // ---------- the stage ----------
  function paintHead() {
    const e = entry();
    const list = data.screens.some((s) => s.id === screenId) ? data.screens : data.layout.screens;
    title.textContent = e.name;
    route.textContent = e.route;
    count.textContent = `${list.findIndex((s) => s.id === screenId) + 1} of ${list.length}`;
    prev.disabled = next.disabled = list.length < 2;
    states.replaceChildren(...data.cols.map((c) => h('button', {
      type: 'button', class: { on: c.key === colKey }, attrs: { role: 'tab', 'aria-selected': String(c.key === colKey) },
      title: `${c.name}${c.points ? `, ${c.points} pt` : ''}. ↑ and ↓ switch states`,
      onclick: () => go(screenId, c.key),
    }, h('b', c.device), h('span', c.label))));
    const { shot } = builtOf(data.files, screenId, col());
    views.hidden = !shot;
    if (shot) {
      views.replaceChildren(...[['both', 'Side by side'], ['wire', 'Wireframe'], ['built', 'Built']].map(([id, label]) => h('button', {
        type: 'button', class: { on: view === id }, attrs: { 'aria-pressed': String(view === id) },
        onclick: () => { view = id; remember(id); paintStage({}); paintRight(false); },
      }, label)));
    }
  }

  function paintStage({ from = null, dir = 0 } = {}) {
    const e = entry();
    if (!e) return;
    paintHead();
    const c = col();
    const { raw, under, sameAs, wire } = wireOf(data.layout, e, c);
    const built = builtOf(data.files, e.id, c);
    const mode = built.shot ? view : 'wire';
    stage.dataset.view = mode;
    stage.dataset.solo = String(data.cols.length < 2);

    const wireFig = mode === 'built' ? null : h('figure.ly-fig.wire',
      h('div.ly-hold', frame(data.layout, e, c, 10, { cls: 'big' })),
      h('figcaption', h('b', 'Wireframe'),
        h('span', !wire ? 'Not drawn for this state' : sameAs ? `Same as ${sameAs.device}, ${sameAs.label.toLowerCase()}` : raw?.over ? `${raw.alert ? 'Alert' : 'Sheet'} over ${under?.name ?? raw.over}` : c.points ? `${c.points} pt` : '')));
    const shotFig = built.shot && mode !== 'wire' ? h('figure.ly-fig.built',
      h('div.ly-hold', shotImage(e, c, built.shot)),
      h('figcaption', h('b', 'Built'), h('span', built.shot),
        built.compare ? h('a.lk', { href: fileUrl(ctx.state.get(), built.compare), target: '_blank', rel: 'noopener' }, 'Comparison sheet') : null)) : null;
    const notYet = !built.shot ? h('p.ly-notbuilt', h('i'), 'Not built yet. After a build and a review, the app’s screenshot shows here beside the wireframe.') : null;

    clear(main, h('div.ly-figs', wireFig, shotFig), notYet);
    clear(others, data.cols.filter((x) => x.key !== c.key).map((x) => h('button.ly-other', {
      type: 'button', data: { col: x.key }, onclick: () => go(screenId, x.key), title: `Show ${x.name} large`,
    }, h('span.ly-ofw', frame(data.layout, e, x, 4)), h('span.ly-ocap', h('b', x.device), h('span', x.label), builtOf(data.files, e.id, x).shot ? h('em.ly-builtmark', 'Built') : null))));

    fit();
    const big = main.querySelector('.lx-frame.big > *');
    if (from && big) fly(big, from);
    else if (dir && !reducedMotion()) {
      for (const f of [...main.querySelectorAll('.ly-hold'), ...others.children]) {
        f.animate([{ opacity: 0, transform: `translateX(${dir * 34}px) scale(.97)`, filter: 'blur(7px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }],
          { duration: travel.T * 1000, easing: travel.css, fill: 'backwards' });
      }
    }
    settleRings();
  }

  function shotImage(e, c, path) {
    const img = h('img.ly-shot', { src: fileUrl(ctx.state.get(), path), alt: `The built app: ${e.name} on ${c.name}`, draggable: false });
    img.addEventListener('error', () => img.replaceWith(h('div.ly-shotfail', h('p', 'The screenshot could not be read.'), h('code', path))));
    img.addEventListener('load', () => fit());
    return img;
  }

  /** Sizes the large frame, the screenshot beside it and the small ones to the room there is. */
  function fit() {
    if (!data || !main.clientWidth) return;
    const e = entry();
    if (!e) return;
    const c = col();
    const s = sizeOf(c);
    const mode = stage.dataset.view;
    const style = getComputedStyle(main);
    const w = main.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const note = main.querySelector('.ly-notbuilt')?.offsetHeight ?? 0;
    const hgt = main.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) - 34 - (note ? note + 6 : 0);
    const img = main.querySelector('.ly-shot');
    let ratio = s.w / s.h; // of the screenshot, until it says otherwise
    if (img?.naturalWidth) ratio = img.naturalWidth / img.naturalHeight;
    const across = mode === 'both' ? s.w + s.h * ratio * 0.95 : mode === 'built' ? s.h * ratio : s.w;
    const size = Math.max(3, Math.min((w - (mode === 'both' ? 24 : 0)) / across, hgt / s.h, 22));
    const big = main.querySelector('.lx-frame.big');
    if (big) big.style.fontSize = `${size}px`;
    if (img) { img.style.height = `${size * s.h * 0.955}px`; img.style.maxWidth = `${mode === 'both' ? w - s.w * size - 24 : w}px`; }
    for (const b of others.querySelectorAll('.ly-other')) {
      const x = data.cols.find((k) => k.key === b.dataset.col);
      const row = getComputedStyle(others).flexDirection === 'row';
      const n = data.cols.length - 1;
      const boxW = row ? Math.min(170, (others.clientWidth - 24 - 10 * n) / n - 12) : others.clientWidth - 36;
      const boxH = row ? others.clientHeight - 56 : Math.min(210, (others.clientHeight - 24) / n - 52);
      const os = sizeOf(x);
      b.querySelector('.lx-frame').style.fontSize = `${Math.max(1.6, Math.min(boxW / os.w, boxH / os.h))}px`;
    }
    placeRings();
  }

  /** The large frame travels from where it was clicked. */
  function fly(node, from) {
    if (reducedMotion() || !from?.width) return;
    const to = node.getBoundingClientRect();
    if (!to.width) return;
    const sx = from.width / to.width;
    const dx = from.left + from.width / 2 - (to.left + to.width / 2), dy = from.top + from.height / 2 - (to.top + to.height / 2);
    node.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${sx})`, filter: 'blur(2px)' }, { transform: 'none', filter: 'blur(0)' }],
      { duration: travel.T * 1000, easing: travel.css });
  }

  // ---------- a part and its drawing ----------
  const lit = () => hovered ?? pinned;

  function placeRings() {
    const id = lit();
    const base = stage.getBoundingClientRect();
    const found = id ? [...stage.querySelectorAll(`[data-part="${CSS.escape(id)}"]`)] : [];
    const boxes = [];
    for (const node of found) {
      let { left, top, right: r, bottom } = node.getBoundingClientRect();
      const clip = node.closest('.dv-region')?.getBoundingClientRect();
      if (clip) { left = Math.max(left, clip.left); top = Math.max(top, clip.top); r = Math.min(r, clip.right); bottom = Math.min(bottom, clip.bottom); }
      if (r - left < 1 || bottom - top < 1) continue;
      const small = Boolean(node.closest('.ly-other'));
      const pad = small ? 1 : 3;
      boxes.push({ x: left - base.left - pad, y: top - base.top - pad, w: r - left + pad * 2, h: bottom - top + pad * 2, small });
    }
    while (rings.children.length < boxes.length) rings.append(h('i.ly-ring'));
    [...rings.children].forEach((ring, i) => {
      const b = boxes[i];
      if (!b) { ring.classList.remove('on'); return; }
      const fresh = !ring.classList.contains('on');
      if (fresh) ring.style.transition = 'none';
      Object.assign(ring.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px` });
      ring.classList.toggle('small', b.small);
      if (fresh) { void ring.offsetWidth; ring.style.transition = ''; }
      ring.classList.add('on');
    });
    // the name travels with the first large outline
    const first = boxes.find((b) => !b.small);
    let tag = stage.querySelector('.ly-ringtag');
    const name = id ? right.querySelector(`[data-id="${CSS.escape(id)}"]`)?.dataset.name : null;
    if (first && name) {
      if (!tag) stage.append(tag = h('span.ly-ringtag'));
      tag.textContent = name;
      const x = Math.max(8, Math.min(first.x, base.width - tag.offsetWidth - 8));
      const y = first.y - tag.offsetHeight - 5 > 4 ? first.y - tag.offsetHeight - 5 : first.y + first.h + 5;
      Object.assign(tag.style, { left: `${x}px`, top: `${y}px` });
      tag.classList.add('on');
    } else tag?.classList.remove('on');
  }

  let settling = 0;
  function settleRings() {
    // frames are still moving for a moment: follow them
    for (const r of rings.children) r.classList.remove('on');
    stage.querySelector('.ly-ringtag')?.classList.remove('on');
    clearTimeout(settling);
    settling = setTimeout(placeRings, reducedMotion() ? 0 : 430);
  }

  function mark() {
    for (const row of right.querySelectorAll('.ly-part')) {
      row.classList.toggle('lit', row.dataset.id === lit());
      row.classList.toggle('pinned', row.dataset.id === pinned);
      row.setAttribute('aria-pressed', String(row.dataset.id === pinned));
    }
    placeRings();
  }

  const partAt = (target) => target.closest?.('[data-part]')?.dataset.part ?? null;
  stage.addEventListener('pointerover', (e) => {
    const id = partAt(e.target);
    if (id === hovered) return;
    hovered = id;
    mark();
    if (id) right.querySelector(`.ly-part[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
  stage.addEventListener('pointerleave', () => { hovered = null; mark(); });
  stage.addEventListener('click', (e) => {
    const id = partAt(e.target);
    if (!id || e.target.closest('.ly-other')) return;
    pinned = pinned === id ? null : id;
    mark();
    right.querySelector(`.ly-part[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });

  // ---------- the right pane ----------
  function partRow(p, drawnHere) {
    return h('button.ly-part', {
      type: 'button', data: { id: p.id, name: p.name },
      class: { lit: lit() === p.id, pinned: pinned === p.id, away: !drawnHere },
      attrs: { 'aria-pressed': String(pinned === p.id) },
      onpointerenter: () => { hovered = p.id; mark(); },
      onpointerleave: () => { hovered = null; mark(); },
      onfocus: () => { hovered = p.id; mark(); },
      onblur: () => { hovered = null; mark(); },
      onclick: () => { pinned = pinned === p.id ? null : p.id; mark(); },
    },
    h('span.ly-pn', h('b', p.name), p.count > 1 ? h('em', `×${p.count}`) : null, footingTag(p.footing)),
    h('span.ly-pi', h('code', p.id), h('span.tag', p.node)),
    h('span.ly-pb', p.builtWith ?? 'Nothing says what builds this.'),
    drawnHere ? null : h('span.ly-pa', 'Not on screen in this state'));
  }

  function scenarioRow(id) {
    const c = scenarioOf(data.view, data.index, id);
    const isOpen = openScenarios.has(id);
    const body = h('div.ly-scbody', { hidden: !isOpen });
    const fill = () => clear(body, gwt(c.s, 'sm'),
      h('div.ly-sclinks',
        h('button.lk', { type: 'button', onclick: () => jump(ctx.frame, 'spec', { scenario: id }) }, 'Read it in the spec'),
        c.slice === 2 ? h('span.tag', 'waits in slice 2') : c.slice === null ? h('span.tag', 'not in this slice') : null));
    if (isOpen) fill();
    const head = h('button.ly-sch', {
      type: 'button', attrs: { 'aria-expanded': String(isOpen) },
      onclick: () => {
        const to = body.hidden;
        if (to) { openScenarios.add(id); fill(); } else openScenarios.delete(id);
        body.hidden = !to;
        head.setAttribute('aria-expanded', String(to));
        if (to) enter(body, { y: -6, blur: 5 });
      },
    }, h('i.num', { class: { later: !c.n } }, c.n ?? '·'), h('span', c.s.title), icon('chev'));
    return h('li.ly-sc', head, body);
  }

  function flows(e) {
    const name = (id) => data.layout.screens.find((s) => s.id === id)?.name ?? id;
    const to = (data.layout.flows ?? []).filter((f) => f.from === e.id);
    const from = (data.layout.flows ?? []).filter((f) => f.to === e.id);
    if (!to.length && !from.length) return null;
    const row = (f, other, lead) => h('li', h('button.ly-flow', { type: 'button', onclick: () => go(other, colKey, { dir: lead === 'to' ? 1 : -1 }) },
      h('span', f.action), h('b', lead === 'to' ? `to ${name(other)}` : `from ${name(other)}`)));
    return h('div.sec', { style: { '--d': 3 } },
      to.length ? [h('h4', 'From here'), h('ul.ly-flows', to.map((f) => row(f, f.to, 'to')))] : null,
      from.length ? [h('h4', { class: { second: to.length > 0 } }, 'How you get here'), h('ul.ly-flows', from.map((f) => row(f, f.from, 'from')))] : null);
  }

  function paintRight(fresh) {
    const e = entry();
    if (!e) return;
    const c = col();
    const { raw, under, wire } = wireOf(data.layout, e, c);
    const own = partsOf(data.layout, raw);
    const beneath = under ? partsOf(data.layout, wireOf(data.layout, under, c).wire).filter((p) => !own.some((o) => o.id === p.id)) : [];
    const built = data.cols.map((x) => ({ x, ...builtOf(data.files, e.id, x) }));
    const nBuilt = built.filter((b) => b.shot).length;
    if (fresh && e.scenarios.length === 1) openScenarios.add(e.scenarios[0]);
    const scroll = right.scrollTop;
    right.classList.toggle('quiet', !fresh);
    // a part is "not on screen" when no element of this state's drawing carries its id
    const drawn = new Set([...main.querySelectorAll('[data-part]')].map((n) => n.dataset.part));
    const wired = Boolean(main.querySelector('.lx-frame.big'));
    const here = (id) => !wired || drawn.has(id) || !wire;
    clear(right,
      h('div.sec',
        h('div.sec-k', h('span', 'Screen'), h('code.ly-route', e.route)),
        h('h3', e.name),
        h('p', e.setup ? e.setup : 'Shown with the sample data as it is.'),
        raw?.over ? h('p', `${raw.alert ? 'An alert' : 'A sheet'} over `, under ? h('button.lk', { type: 'button', onclick: () => go(under.id, colKey, { dir: -1 }) }, under.name) : h('b', raw.over), '.') : null),
      h('div.sec', { style: { '--d': 1 } },
        h('h4', `Covers ${plural(e.scenarios.length, 'scenario')}`),
        h('ul.ly-scs', [...e.scenarios].sort((a, b) => (data.index.get(a)?.n ?? 999) - (data.index.get(b)?.n ?? 999)).map(scenarioRow))),
      h('div.sec', { style: { '--d': 2 } },
        h('h4', own.length ? `${plural(own.length, 'part')} ${raw?.over ? (raw.alert ? 'in the alert' : 'in the sheet') : 'on this screen'}` : 'Parts'),
        own.length ? h('div.ly-parts', own.map((p) => partRow(p, here(p.id)))) : h('p', wire ? 'No part on this screen has a name.' : 'Nothing is drawn for this state.'),
        beneath.length ? h('details.ly-beneath', h('summary', `${plural(beneath.length, 'part')} underneath, from ${under.name}`), h('div.ly-parts', beneath.map((p) => partRow(p, here(p.id))))) : null),
      flows(e),
      h('div.sec', { style: { '--d': 4 } },
        h('h4', 'Built app'),
        nBuilt
          ? h('p', `${nBuilt} of ${plural(data.cols.length, 'state')} of this screen ${nBuilt === 1 ? 'has' : 'have'} a screenshot.`)
          : h('p', 'No screenshot of this screen yet. A build writes the code, and a review runs the app and captures each route in each state.'),
        nBuilt ? null : h('button.lk.ly-golink', { type: 'button', onclick: () => ctx.frame.go('backlog') }, 'Go to the backlog')),
      h('div.sec-act', h('button.btn.wide', { type: 'button', onclick: () => onBack() }, 'Back to the board')));
    if (!fresh) right.scrollTop = scroll;
    else right.scrollTop = 0;
  }

  const ro = new ResizeObserver(() => fit());
  ro.observe(stage);
  const on = () => el.isConnected && !el.hidden;
  offs.push(
    keys('ArrowLeft', () => on() && step(-1)),
    keys('ArrowRight', () => on() && step(1)),
    keys('ArrowUp', () => on() && stepState(-1)),
    keys('ArrowDown', () => on() && stepState(1)));

  return {
    el,
    get screen() { return screenId; },
    get col() { return colKey; },
    show(next, s, c, from = null) {
      data = next;
      screenId = s;
      colKey = c;
      pinned = hovered = null;
      openScenarios.clear();
      paintStage({ from });
      paintRight(true);
    },
    /** The record changed under us. */
    update(next) {
      const before = JSON.stringify([data?.layout, data?.files, data?.cols.map((c) => c.key)]);
      data = next;
      if (JSON.stringify([data.layout, data.files, data.cols.map((c) => c.key)]) !== before) paintStage({});
      else paintHead();
      paintRight(false);
    },
    unpin() {
      if (!pinned) return false;
      pinned = null;
      mark();
      return true;
    },
    destroy() {
      ro.disconnect();
      clearTimeout(settling);
      offs.forEach((off) => off());
      el.remove();
    },
  };
}
