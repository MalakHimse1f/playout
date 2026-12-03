// The board: every screen of the slice (rows) in every target state (columns), each in its device frame,
// plus a live 3D Poses view showing one interactive frame per target device that folds and turns in place.
// All frames share one scale, so devices keep their true sizes against each other.
// Zoom with the buttons, ⌘/Ctrl and the wheel, or + - 0. Drag to pan. Arrows move, Enter opens.

import { clear, h, enter, flip, icon, keys, plural, reducedMotion, spring } from '../ui.js';
import { customLayout } from '/core/layout-studio.js';
import { libraryEntryKeys, libraryReplay, playLibraryEntries } from '../library-entry.js';
import { builtOf, frame, morphFrame, scenarioOf, sizeOf, wireOf } from './model.js';
import { createPoseBar, createPosePlayer } from './posebar.js';
import { maxDeviceSize, nextPose, posesFor, poseSummary, targetsOf } from './poses.js';
import { createOutside } from './surfaces.js';
import { wireNote } from './words.js';

const PAD = 24;      // around the sheet
const GAP = 28;      // between columns
const MIN_EM = 4.2;  // below this a frame is a grey smudge
const MAX_EM = 24;
const PT = 19.65;    // points in one em of a frame
const STEP = 1.3;    // one press of zoom

const arrive = spring(150, 17);

/**
 * createBoard({ onOpen(screenId, colKey, frameEl), tools: [nodes before the zoom control] })
 * → { el, update(data), focus(screenId, colKey, { scrollTo, take }), frameAt(screenId, colKey), enter(), destroy() }
 * data = { layout, cols, screens: [layout screen], files, index, view, filterKey }
 */
export function createBoard({ onOpen, onAdjust, tools = [], unfold = false }) {
  let data = null;
  let zoom = 1;                   // times the fitted size
  let em = 8;                     // px of one frame em
  let current = null;             // 'screen|col' that holds the roving tab stop
  let boardMode = 'grid';         // 'grid' | 'poses'
  let poseScreenId = null;        // active screen in 3D poses mode
  let selTarget = null;           // selected device in 3D poses mode
  let poseGuides = false;
  const poseStateByTarget = new Map();
  const poseCards = new Map();    // target id → { el, head, frame, cap }
  const rows = new Map();         // screen id → { el, sig, cells: Map col key → cell }
  const offs = [];
  const foldTimers = [];

  const gridBtn = h('button', { type: 'button', class: 'on', attrs: { 'aria-pressed': 'true' }, onclick: () => setBoardMode('grid') }, 'All states');
  const posesBtn = h('button', { type: 'button', attrs: { 'aria-pressed': 'false' }, onclick: () => setBoardMode('poses') }, '3D poses');
  const modeSeg = h('div.seg.ly-mode', { attrs: { role: 'group', 'aria-label': 'Board view' } }, gridBtn, posesBtn);

  const pct = h('button.ly-pct', { type: 'button', title: 'Fit every state to the width (0)', onclick: () => setZoom(1) });
  const out = h('button.ly-zb', { type: 'button', attrs: { 'aria-label': 'Zoom out' }, title: 'Zoom out (-)', onclick: () => setZoom(zoom / STEP) }, '−');
  const inn = h('button.ly-zb', { type: 'button', attrs: { 'aria-label': 'Zoom in' }, title: 'Zoom in (+)', onclick: () => setZoom(zoom * STEP) }, icon('plus'));
  const zoomGroup = h('div.ly-zoom', { attrs: { role: 'group', 'aria-label': 'Zoom' } }, out, pct, inn);
  const guideBtn = h('button.btn.sm', { type: 'button', title: 'Guides (G)', attrs: { 'aria-pressed': 'false' }, onclick: toggleGuides }, 'Guides');
  const replay = libraryReplay(() => playLibraryEntries(boardMode === 'grid' ? body : poseDevs));
  const bar = h('div.ly-bar', ...tools, modeSeg, guideBtn, zoomGroup, replay);

  const heads = h('div.ly-cols');
  const body = h('div.ly-rows');
  const none = h('p.ly-nomatch', { hidden: true }, 'No screen matches these filters.');
  const sheet = h('div.ly-sheet', heads, body, none);
  // Additions from Ask: surfaces, permission outcomes and absent targets, below the app's own screens.
  const outside = createOutside({ onOpenScreen: (id) => data?.cols?.[0] && open(id, data.cols[0].key) });
  const scroll = h('div.ly-scroll.dots', sheet, outside.el);

  // ---------- 3D poses stage on the board ----------
  const posePlayer = createPosePlayer({
    onStep() {
      if (boardMode !== 'poses' || !selTarget || !el.isConnected || el.classList.contains('behind')) return false;
      const cur = poseStateByTarget.get(selTarget);
      const next = nextPose(selTarget, cur, 1);
      if (next === cur) return false;
      setDevicePose(selTarget, next, { fromPlay: true });
      return true;
    },
    onChange() { syncPoseBar(); },
  });

  const poseBar = createPoseBar({
    onPose: (stateId) => selTarget && setDevicePose(selTarget, stateId),
    onGuides: toggleGuides,
    onPlay: () => selTarget && posePlayer.toggle(posesFor(selTarget).length),
    extraAction: {
      label: 'Adjust layout',
      title: 'Adjust this layout in the studio (E)',
      onClick: () => openPoseStudio(selTarget, true),
    },
  });

  const poseScreensBar = h('div.ly-pscr', { attrs: { role: 'tablist', 'aria-label': 'Screen' } });
  const poseDevs = h('div.ly-pdevs');
  const poseStage = h('div.ly-pboard.dots', { hidden: true }, poseBar.el, poseScreensBar, h('div.ly-pstage', poseDevs));

  const el = h('div.ly-board', bar, scroll, poseStage);

  function toggleGuides() {
    poseGuides = !poseGuides;
    guideBtn.setAttribute('aria-pressed', String(poseGuides));
    guideBtn.classList.toggle('on', poseGuides);
    if (data) update(data);
  }

  function setBoardMode(next) {
    if (next === boardMode) return;
    posePlayer.stop();
    boardMode = next;
    gridBtn.classList.toggle('on', boardMode === 'grid');
    gridBtn.setAttribute('aria-pressed', String(boardMode === 'grid'));
    posesBtn.classList.toggle('on', boardMode === 'poses');
    posesBtn.setAttribute('aria-pressed', String(boardMode === 'poses'));
    scroll.hidden = boardMode !== 'grid';
    poseStage.hidden = boardMode !== 'poses';
    zoomGroup.hidden = boardMode !== 'grid';
    guideBtn.hidden = boardMode !== 'grid';
    if (boardMode === 'poses') {
      paintPoseStage();
      fitPoseStage();
    } else {
      refit();
      syncReplay();
    }
  }

  function syncReplay() {
    replay.hidden = !libraryEntryKeys(boardMode === 'grid' ? body : poseDevs).size;
  }

  function activePoseTargets() {
    return targetsOf(data?.cols ?? []);
  }

  function activePoseEntry() {
    const list = data?.screens?.length ? data.screens : data?.layout?.screens ?? [];
    return list.find((s) => s.id === poseScreenId) ?? list[0] ?? null;
  }

  function syncPoseBar() {
    const list = activePoseTargets();
    const meta = list.find((t) => t.id === selTarget) ?? null;
    poseBar.update({
      target: meta?.id ?? null,
      name: meta?.name ?? '',
      state: meta ? (poseStateByTarget.get(meta.id) ?? meta.defaultState) : '',
      shipped: meta?.shipped ?? [],
      guides: poseGuides,
      playing: posePlayer.playing,
      visible: boardMode === 'poses' && Boolean(meta),
    });
  }

  function selectDevice(targetId) {
    if (selTarget === targetId) return;
    posePlayer.stop();
    selTarget = targetId;
    for (const [id, card] of poseCards) {
      card.el.classList.toggle('on', id === selTarget);
      card.el.classList.toggle('dim', Boolean(selTarget && id !== selTarget));
    }
    syncPoseBar();
  }

  function setDevicePose(targetId, stateId, { fromPlay = false } = {}) {
    if (!fromPlay) posePlayer.stop();
    if (poseStateByTarget.get(targetId) === stateId) return;
    poseStateByTarget.set(targetId, stateId);
    const card = poseCards.get(targetId);
    const entry = activePoseEntry();
    if (card && entry) {
      morphFrame(card.frame, data.layout, entry, targetId, stateId, { guides: poseGuides });
      paintPoseCardMeta(card, targetId, stateId);
    }
    syncPoseBar();
    syncReplay();
  }

  function openPoseStudio(targetId = selTarget, adjust = false) {
    const entry = activePoseEntry();
    if (!entry) return;
    const list = activePoseTargets();
    const t = targetId ?? list[0]?.id;
    if (!t) return;
    const st = poseStateByTarget.get(t) ?? list.find((x) => x.id === t)?.defaultState;
    posePlayer.stop();
    const frameEl = poseCards.get(t)?.frame.querySelector(':scope > .dv') ?? null;
    (adjust ? onAdjust ?? onOpen : onOpen)(entry.id, `${t}/${st}`, frameEl);
  }

  function paintPoseCardMeta(card, targetId, stateId) {
    const sum = poseSummary(targetId, stateId);
    const hinge = sum.hinge && sum.hinge.status === 'partially open' ? ` · ${sum.hinge.angle.v}°` : '';
    clear(card.head, h('b', sum.targetName), h('span', sum.label), sum.alias ? h('em', sum.alias) : null);
    clear(card.cap, h('span', `${sum.dim}${hinge}`), sum.cls ? h('em', sum.cls) : null);
  }

  function paintPoseDevices({ morph = false } = {}) {
    const entry = activePoseEntry();
    const list = activePoseTargets();
    if (!entry || !list.length) return;
    const keep = new Set(list.map((t) => t.id));
    for (const [id, card] of [...poseCards]) {
      if (!keep.has(id)) { card.el.remove(); poseCards.delete(id); }
    }
    if (!selTarget || !keep.has(selTarget)) {
      selTarget = list.find((t) => t.kind === 'fold')?.id ?? list[0].id;
    }
    list.forEach((t, i) => {
      if (!poseStateByTarget.has(t.id)) {
        const firstFold = unfold && t.kind === 'fold' && t.poses.some((pose) => pose.id === 'closed');
        poseStateByTarget.set(t.id, firstFold ? 'closed' : t.defaultState);
        if (firstFold) foldTimers.push(setTimeout(() => {
          if (shown() && boardMode === 'poses' && poseStateByTarget.get(t.id) === 'closed') {
            const open = t.id === 'duo' ? 'open-landscape' : 'open';
            setDevicePose(t.id, t.poses.some((pose) => pose.id === open) ? open : t.defaultState, { fromPlay: true });
          }
        }, (reducedMotion() ? 0 : 1100 + foldTimers.length * 400)));
      }
      const stateId = poseStateByTarget.get(t.id);
      let card = poseCards.get(t.id);
      if (!card) {
        const head = h('div.ly-pdev-h');
        const frameHost = h('div.lx-frame.ly-pdev-frame', { attrs: { 'aria-hidden': 'true' } });
        const cap = h('div.ly-pdev-c');
        const item = h('div.ly-pdev', {
          data: { target: t.id },
          attrs: { role: 'button', tabindex: '0', 'aria-label': `${t.name}. Select to pose in 3D, or double-click to inspect flat and 3D` },
          onclick: () => selectDevice(t.id),
          ondblclick: () => openPoseStudio(t.id),
          onkeydown: (e) => {
            if (e.key === 'Enter') { e.preventDefault(); openPoseStudio(t.id); }
            else if (e.key === ' ') { e.preventDefault(); selectDevice(t.id); }
          },
        }, head, h('div.ly-pdev-slot', frameHost), cap);
        card = { el: item, head, frame: frameHost, cap };
        poseCards.set(t.id, card);
      }
      if (poseDevs.children[i] !== card.el) poseDevs.insertBefore(card.el, poseDevs.children[i] ?? null);
      if (morph || !card.frame.querySelector(':scope > .dv')) {
        morphFrame(card.frame, data.layout, entry, t.id, stateId, { guides: poseGuides });
      }
      paintPoseCardMeta(card, t.id, stateId);
      card.el.classList.toggle('on', t.id === selTarget);
      card.el.classList.toggle('dim', Boolean(selTarget && t.id !== selTarget));
    });
    syncPoseBar();
    syncReplay();
  }

  function paintPoseStage() {
    if (!data) return;
    const screens = data.screens.length ? data.screens : data.layout.screens;
    if (!screens.some((s) => s.id === poseScreenId)) poseScreenId = screens[0]?.id ?? null;
    poseScreensBar.hidden = screens.length < 2;
    if (screens.length > 1) {
      poseScreensBar.replaceChildren(...screens.map((s) => h('button.lych', {
        type: 'button',
        class: { on: s.id === poseScreenId },
        attrs: { role: 'tab', 'aria-selected': String(s.id === poseScreenId) },
        onclick: () => {
          if (poseScreenId === s.id) return;
          poseScreenId = s.id;
          paintPoseStage();
          fitPoseStage();
        },
      }, s.name)));
    }
    paintPoseDevices({ morph: true });
  }

  /** Scales all devices on the 3D pose stage with one shared em size so relative hardware sizes stay true. */
  function fitPoseStage() {
    if (boardMode !== 'poses' || !data || !poseStage.clientWidth) return;
    const list = activePoseTargets();
    if (!list.length) return;
    const sizes = list.map((t) => maxDeviceSize(t.id));
    const totalW = sizes.reduce((a, s) => a + s.w, 0);
    const maxH = Math.max(...sizes.map((s) => s.h));
    const availW = Math.max(240, poseStage.clientWidth - 64 - 40 * Math.max(0, list.length - 1));
    const availH = Math.max(180, poseStage.clientHeight - 168);
    const sharedEm = Math.max(3, Math.min(availW / totalW, availH / maxH, 10.5));
    list.forEach((t, i) => {
      const card = poseCards.get(t.id);
      if (!card) return;
      card.frame.style.fontSize = `${sharedEm.toFixed(3)}px`;
      const slot = card.el.querySelector('.ly-pdev-slot');
      if (slot) {
        slot.style.minWidth = `${Math.round(sizes[i].w * sharedEm * 0.72)}px`;
        slot.style.minHeight = `${Math.round(sizes[i].h * sharedEm)}px`;
      }
    });
  }

  // ---------- arriving: frames float in as their row first comes into view ----------
  const seen = new IntersectionObserver((entries) => {
    let n = 0;
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      seen.unobserve(e.target);
      const row = e.target;
      row.classList.remove('wait');
      if (reducedMotion()) continue;
      const parts = [row.querySelector('.ly-rh'), ...row.querySelectorAll('.ly-cell')];
      parts.forEach((p, i) => p.animate(
        [{ opacity: 0, transform: 'translateY(26px) scale(.94)', filter: 'blur(9px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }],
        { duration: arrive.T * 1000, easing: arrive.css, delay: Math.min(n * 70 + i * 45, 560), fill: 'backwards' }));
      n += 1;
    }
  }, { root: scroll, rootMargin: '0px 0px 80px 0px' });

  const pending = new WeakMap();
  const entrySeen = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting || !pending.has(target)) continue;
      playLibraryEntries(target, pending.get(target));
      pending.delete(target);
      entrySeen.unobserve(target);
    }
  }, { root: scroll });

  function watchEntries(row, old) {
    for (const [key, cell] of row.cells) {
      const prior = old?.cells.get(key);
      const previous = prior && !pending.has(prior) ? libraryEntryKeys(prior) : undefined;
      if ([...libraryEntryKeys(cell)].some((key) => !previous?.has(key))) pending.set(cell, previous);
    }
    if (old) for (const cell of old.cells.values()) entrySeen.unobserve(cell);
  }

  // ---------- one row, one cell ----------
  function cell(entry, col) {
    const { layout, files } = data;
    const { wire, raw, sameAs, under } = wireOf(layout, entry, col);
    const built = builtOf(files, entry.id, col);
    const note = wireNote({ raw, sameAs, under }, col);
    const key = `${entry.id}|${col.key}`;
    return h('div.ly-cell', {
      data: { key, screen: entry.id, col: col.key },
      attrs: { role: 'button', tabindex: '-1', 'aria-label': `${entry.name} on ${col.name}. Open it${built.shot ? ', with the built app' : ''}` },
      class: { undrawn: !wire },
    },
    h('div.ly-fw', frame(layout, entry, col, em, { guides: poseGuides })),
    h('p.ly-cap', built.shot ? h('span.ly-builtmark', 'Built') : null,
      customLayout(layout, entry.id, col.target, col.state) ? h('span', 'Custom layout') : null,
      note ? h(`span${raw?.over ? '.ly-capover' : ''}`, { title: sameAs && !raw?.over ? `The same wireframe as ${sameAs.name}` : note }, note) : null));
  }

  function row(entry) {
    const { cols, index, view } = data;
    const covers = entry.scenarios.map((id) => scenarioOf(view, index, id)).sort((a, b) => (a.n ?? 999) - (b.n ?? 999));
    const head = h('div.ly-rh',
      h('button.ly-rn', { type: 'button', tabIndex: -1, onclick: () => open(entry.id, cols[0].key), title: `Open ${entry.name}` }, entry.name),
      h('code', entry.route),
      h('span.ly-covers', covers.map((c) => h('i', { title: c.s.title, class: { later: !c.n } }, c.n ?? '·')),
        h('span.ly-covers-t', covers.length === 1 ? covers[0].s.title : plural(covers.length, 'scenario'))));
    const cells = new Map(cols.map((col) => [col.key, cell(entry, col)]));
    const line = h('div.ly-cells', [...cells.values()]);
    const r = h('section.ly-row.wait', { data: { screen: entry.id }, attrs: { 'aria-label': entry.name } }, head, line);
    return { el: r, cells };
  }

  const signature = (entry) => JSON.stringify([
    entry,
    data.cols.map((c) => [c.key, builtOf(data.files, entry.id, c).shot]),
    entry.scenarios.map((id) => data.index.get(id)?.n ?? null),
    data.layout.parts.length,
    data.layout.studio?.edits, data.layout.studio?.components, data.layout.studio?.library, data.layout.libraryKit, data.layout.appComponents, data.layout.componentKit, poseGuides,
  ]);

  function update(next) {
    const first = !data;
    const columnsChanged = data?.cols.map((c) => c.key).join() !== next.cols.map((c) => c.key).join();
    const filterChanged = data && data.filterKey !== next.filterKey;
    data = next;
    heads.replaceChildren(...data.cols.map((c) => h('div.ly-col', h('b', c.device), h('span', c.label), c.points ? h('em', `${c.points} pt`) : null)));
    if (columnsChanged || filterChanged || first) refit();

    const want = data.screens.map((entry) => {
      const sig = signature(entry);
      let r = rows.get(entry.id);
      // a layout screen drawn over another changes when the one beneath does
      const underSig = JSON.stringify(entry.states.map((s) => s.screen?.over).filter(Boolean).map((id) => data.layout.screens.find((x) => x.id === id)));
      if (!r || r.sig !== sig + underSig) {
        const made = row(entry);
        made.sig = sig + underSig;
        watchEntries(made, r);
        if (r?.el.isConnected) { r.el.replaceWith(made.el); made.el.classList.remove('wait'); }
        rows.set(entry.id, made);
        r = made;
      }
      return r;
    });

    const keep = new Set(want.map((r) => r.el));
    const staying = [...body.children].filter((c) => keep.has(c));
    const place = () => {
      for (const child of [...body.children]) if (!keep.has(child)) {
        for (const cell of child.querySelectorAll('.ly-cell')) entrySeen.unobserve(cell);
        child.remove();
      }
      want.forEach((r, i) => { if (body.children[i] !== r.el) body.insertBefore(r.el, body.children[i] ?? null); });
      size();
    };
    if (filterChanged) {
      scroll.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      flip(staying, place);
    } else place();
    none.hidden = want.length > 0;
    for (const r of want) if (r.el.classList.contains('wait')) { seen.unobserve(r.el); seen.observe(r.el); }
    for (const r of want) for (const cell of r.cells.values()) if (pending.has(cell)) entrySeen.observe(cell);
    rove();
    outside.update(data);
    if (boardMode === 'poses') {
      paintPoseStage();
      fitPoseStage();
    } else syncReplay();
  }

  // ---------- scale ----------
  function fitted() {
    const width = scroll.clientWidth, height = scroll.clientHeight;
    if (!width || !data?.cols.length) return 8;
    const sizes = data.cols.map(sizeOf);
    let fit = (width - PAD * 2 - GAP * (sizes.length - 1)) / sizes.reduce((a, s) => a + s.w, 0);
    // one screen on the board: make the whole row fit the height as well
    if (data.screens.length === 1) fit = Math.min(fit, (height - 150) / Math.max(...sizes.map((s) => s.h)));
    else fit = Math.min(fit, Math.max(MIN_EM, (height - 120) / Math.max(...sizes.map((s) => s.h))) * 1.4);
    return Math.max(MIN_EM, Math.min(fit, 15));
  }

  function size() {
    if (!data) return;
    const template = data.cols.map((c) => `${(sizeOf(c).w * em).toFixed(1)}px`).join(' ');
    sheet.style.setProperty('--ly-cols', template);
    sheet.style.setProperty('--ly-gap', `${GAP}px`);
    sheet.style.setProperty('--ly-pad', `${PAD}px`);
    sheet.style.setProperty('--ly-width', `${(data.cols.reduce((a, c) => a + sizeOf(c).w * em, 0) + GAP * (data.cols.length - 1) + PAD * 2).toFixed(0)}px`);
    for (const f of body.querySelectorAll('.lx-frame')) f.style.fontSize = `${em}px`;
    pct.textContent = `${Math.round((em / PT) * 100)}%`;
    out.disabled = em <= MIN_EM + 0.01;
    inn.disabled = em >= MAX_EM - 0.01;
    el.dataset.fit = String(Math.abs(zoom - 1) < 0.001);
  }

  function refit() {
    if (!data) return;
    const next = Math.max(MIN_EM, Math.min(fitted() * zoom, MAX_EM));
    if (Math.abs(next - em) < 0.02) return;
    em = next;
    size();
  }

  /** Zooms about a point of the view (the middle by default). */
  function setZoom(next, at = null, { animate = true } = {}) {
    if (!data || boardMode !== 'grid') return;
    const fit = fitted();
    const to = Math.max(MIN_EM, Math.min(fit * next, MAX_EM));
    zoom = to / fit;
    if (Math.abs(zoom - 1) < 0.04) zoom = 1;
    const target = fit * zoom;
    const ratio = target / em;
    if (Math.abs(ratio - 1) < 0.001) { size(); return; }
    const cx = at?.x ?? scroll.clientWidth / 2, cy = at?.y ?? scroll.clientHeight / 2;
    const x = (scroll.scrollLeft + cx) * ratio - cx, y = (scroll.scrollTop + cy) * ratio - cy;
    em = target;
    size();
    scroll.scrollTo({ left: x, top: y, behavior: 'instant' });
    if (animate && !reducedMotion()) {
      body.animate([{ transformOrigin: `${scroll.scrollLeft + cx}px ${scroll.scrollTop + cy}px`, transform: `scale(${1 / ratio})` }, { transformOrigin: `${scroll.scrollLeft + cx}px ${scroll.scrollTop + cy}px`, transform: 'none' }],
        { duration: 420, easing: 'cubic-bezier(.22,1,.36,1)' });
    }
  }

  let wheelBy = 0, wheelAt = null, wheeling = 0;
  scroll.addEventListener('wheel', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const r = scroll.getBoundingClientRect();
    wheelBy += e.deltaY;
    wheelAt = { x: e.clientX - r.left, y: e.clientY - r.top };
    wheeling ||= requestAnimationFrame(() => {
      wheeling = 0;
      setZoom(zoom * Math.exp(-wheelBy * 0.0022), wheelAt, { animate: false });
      wheelBy = 0;
    });
  }, { passive: false });

  // ---------- pinch to zoom (two fingers on touch screens) ----------
  let pinch = null, pinchRaf = 0, pinchEndAt = 0;
  const touchSpan = (t) => {
    const r = scroll.getBoundingClientRect();
    const a = t[0], b = t[1];
    return {
      dist: Math.max(1, Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY)),
      x: (a.clientX + b.clientX) / 2 - r.left,
      y: (a.clientY + b.clientY) / 2 - r.top,
    };
  };
  scroll.addEventListener('touchstart', (e) => {
    if (boardMode !== 'grid' || e.touches.length !== 2) return;
    e.preventDefault();
    const s = touchSpan(e.touches);
    pinch = { dist: s.dist, zoom, lastX: s.x, lastY: s.y, cur: s };
    dragged = true;
  }, { passive: false });
  scroll.addEventListener('touchmove', (e) => {
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();
    pinch.cur = touchSpan(e.touches);
    pinchRaf ||= requestAnimationFrame(() => {
      pinchRaf = 0;
      if (!pinch) return;
      const { cur, dist, zoom: z0, lastX, lastY } = pinch;
      setZoom(z0 * (cur.dist / dist), { x: cur.x, y: cur.y }, { animate: false });
      scroll.scrollLeft -= cur.x - lastX;
      scroll.scrollTop -= cur.y - lastY;
      pinch.lastX = cur.x;
      pinch.lastY = cur.y;
    });
  }, { passive: false });
  const endPinch = (e) => {
    if (!pinch || e.touches.length >= 2) return;
    pinch = null;
    if (pinchRaf) { cancelAnimationFrame(pinchRaf); pinchRaf = 0; }
    pinchEndAt = performance.now();
  };
  scroll.addEventListener('touchend', endPinch);
  scroll.addEventListener('touchcancel', endPinch);

  // ---------- drag to pan (the mouse; touch scrolls by itself) ----------
  let drag = null, dragged = false;
  scroll.addEventListener('pointerdown', (e) => {
    dragged = false;
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    if (e.offsetX > scroll.clientWidth && e.target === scroll) return; // the scrollbar
    drag = { x: e.clientX, y: e.clientY, left: scroll.scrollLeft, top: scroll.scrollTop, id: e.pointerId };
  });
  scroll.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!dragged && Math.hypot(dx, dy) < 6) return;
    if (!dragged) { dragged = true; scroll.classList.add('panning'); scroll.setPointerCapture(drag.id); }
    scroll.scrollTo({ left: drag.left - dx, top: drag.top - dy, behavior: 'instant' });
  });
  const drop = () => { drag = null; scroll.classList.remove('panning'); };
  scroll.addEventListener('pointerup', drop);
  scroll.addEventListener('pointercancel', drop);

  // ---------- opening, and moving by keyboard ----------
  const cellOf = (screenId, colKey) => rows.get(screenId)?.cells.get(colKey) ?? null;
  const frameAt = (screenId, colKey) => cellOf(screenId, colKey)?.querySelector('.lx-frame > *') ?? null;

  function open(screenId, colKey) {
    posePlayer.stop();
    current = `${screenId}|${colKey}`;
    rove();
    onOpen(screenId, colKey, frameAt(screenId, colKey));
  }

  function rove() {
    const cells = [...body.querySelectorAll('.ly-cell')];
    const on = cells.find((c) => c.dataset.key === current) ?? cells[0];
    for (const c of cells) c.tabIndex = c === on ? 0 : -1;
  }

  body.addEventListener('click', (e) => {
    if (performance.now() - pinchEndAt < 250) return;
    const c = e.target.closest('.ly-cell');
    if (c && !dragged) open(c.dataset.screen, c.dataset.col);
  });
  body.addEventListener('focusin', (e) => {
    const c = e.target.closest('.ly-cell');
    if (c) { current = c.dataset.key; rove(); }
  });
  body.addEventListener('keydown', (e) => {
    const c = e.target.closest('.ly-cell');
    if (!c) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!e.ctrlKey && !e.metaKey) open(c.dataset.screen, c.dataset.col);
      return;
    }
    const move = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
    if (!move) return;
    e.preventDefault();
    const list = data.screens.map((s) => s.id), keysOf = data.cols.map((x) => x.key);
    const y = Math.max(0, Math.min(list.length - 1, list.indexOf(c.dataset.screen) + move[0]));
    const x = Math.max(0, Math.min(keysOf.length - 1, keysOf.indexOf(c.dataset.col) + move[1]));
    focus(list[y], keysOf[x]);
  });

  function focus(screenId, colKey, { scrollTo = true, take = true } = {}) {
    const c = cellOf(screenId, colKey ?? data.cols[0].key);
    if (!c) return;
    current = c.dataset.key;
    rove();
    if (take) c.focus({ preventScroll: true });
    if (scrollTo) c.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  const shown = () => el.isConnected && !el.classList.contains('behind');
  offs.push(
    keys('g', () => shown() && toggleGuides()),
    keys('e', () => {
      if (!shown()) return;
      if (boardMode === 'poses') openPoseStudio(selTarget, true);
      else if (data?.screens.length) {
        const [screen, col] = (current ?? '').split('|');
        onAdjust(screen || data.screens[0].id, col || data.cols[0].key, screen && col ? frameAt(screen, col) : null);
      }
    }),
    keys('+', () => shown() && boardMode === 'grid' && setZoom(zoom * STEP)),
    keys('=', () => shown() && boardMode === 'grid' && setZoom(zoom * STEP)),
    keys('-', () => shown() && boardMode === 'grid' && setZoom(zoom / STEP)),
    keys('0', () => shown() && boardMode === 'grid' && setZoom(1)),
    keys('ArrowRight', () => {
      if (!shown() || boardMode !== 'poses' || !selTarget) return;
      setDevicePose(selTarget, nextPose(selTarget, poseStateByTarget.get(selTarget), 1));
    }),
    keys('ArrowLeft', () => {
      if (!shown() || boardMode !== 'poses' || !selTarget) return;
      setDevicePose(selTarget, nextPose(selTarget, poseStateByTarget.get(selTarget), -1));
    }));

  const ro = new ResizeObserver(() => {
    if (boardMode === 'poses') fitPoseStage();
    else refit();
  });
  ro.observe(scroll);
  ro.observe(poseStage);

  return {
    el,
    update,
    focus,
    frameAt,
    setMode: setBoardMode,
    adjust() { if (boardMode === 'poses') openPoseStudio(selTarget, true); else if (data?.screens.length) onAdjust(data.screens[0].id, data.cols[0].key); },
    destroy() {
      foldTimers.forEach((timer) => clearTimeout(timer));
      posePlayer.stop();
      poseBar.destroy();
      ro.disconnect();
      seen.disconnect();
      entrySeen.disconnect();
      offs.forEach((off) => off());
    },
    enter: () => enter(bar, { y: -8 }),
  };
}
