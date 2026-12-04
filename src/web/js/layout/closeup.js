// One screen up close: the flat screen with its true outline beside a live 3D device frame that folds
// and turns in place when the pose changes, with a pose bar, Guides toggle, and Play through every pose.
// When the feature folder has a screenshot of the built app, it can be viewed beside the wireframe too.

import { DV } from '/kits/devices/devices.js';
import { libraryComponent, placement, screenComponents } from '/core/library.js';
import { disclosure, disclosureMark } from '../controls.js';
import { libraryEntryKeys, libraryReplay, playLibraryEntries } from '../library-entry.js';
import { clear, enter, footingTag, h, icon, keys, plural, reducedMotion, spring } from '../ui.js';
import { platformOf } from '/core/layout-studio.js';
import { jump } from './jump.js';
import { builtOf, column, fileUrl, flatFrame, frame, gwt, morphFrame, partsOf, scenarioOf, sizeOf } from './model.js';
import { createPoseBar, createPosePlayer } from './posebar.js';
import { flatGeo, maxDeviceSize, nextPose, posesFor, poseSummary, targetsOf, wireForPose } from './poses.js';
import { overKind, wireNote } from './words.js';
import { adaptation } from './studio.js';

const travel = spring(190, 21);
const PICK = 'playout.layout.built'; // which of flat, both, built a person last chose when a screenshot exists
const FIG_GAP = 28;

const remembered = () => { try { return localStorage.getItem(PICK); } catch { return null; } };
const remember = (v) => { try { localStorage.setItem(PICK, v); } catch { /* a private window keeps nothing */ } };

const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };

/**
 * createCloseUp({ ctx, host, right, onBack, onPlace(screenId, colKey) })
 * host: the element in the center to fill.
 * → { show(data, screenId, colKey, from), update(data), el, screen, col, destroy() }
 */
export function createCloseUp({ ctx, host, right, onBack, onPlace }) {
  let data = null;
  let screenId = null;
  let targetId = null;
  let poseId = null;
  let guides = false;
  let view = remembered() ?? 'flat';
  let pinned = null;
  let hovered = null;
  let renderedTarget = null;
  let flatKey = null;
  let zoom = 1;
  const lastPoseByTarget = new Map();
  const openScenarios = new Set();
  const openFolds = new Set(); // folds of the right pane a person has open, kept through repaints
  const offs = [];

  const title = h('h2');
  const route = h('code.ly-route');
  const count = h('span.ly-count');
  const prev = h('button.icon-btn', { type: 'button', attrs: { 'aria-label': 'Previous screen' }, title: 'Previous screen (←)', onclick: () => step(-1) }, icon('back'));
  const next = h('button.icon-btn', { type: 'button', attrs: { 'aria-label': 'Next screen' }, title: 'Next screen (→)', onclick: () => step(1) }, icon('arrow'));
  const devicesBar = h('div.seg.ly-states', { attrs: { role: 'tablist', 'aria-label': 'Target device' } });
  const views = h('div.seg.ly-views', { attrs: { role: 'group', 'aria-label': 'What to show' } });

  // Persistent figure elements so the 3D .dv frame stays mounted and folds/turns in place via DV.setState.
  const flatHold = h('div.ly-hold.ly-flat-hold');
  const flatCap = h('figcaption');
  const flatGallery = h('div.studio-flat-gallery', flatHold);
  const flatFig = h('figure.ly-fig.flat', flatGallery, flatCap);

  const posedFrame = h('div.lx-frame.big', { attrs: { 'aria-hidden': 'true' } });
  const posedHold = h('div.ly-hold.ly-posed-hold', posedFrame);
  const posedCap = h('figcaption');
  const posedFig = h('figure.ly-fig.posed', posedHold, posedCap);

  const shotHold = h('div.ly-hold.ly-shot-hold');
  const shotCap = h('figcaption');
  const shotFig = h('figure.ly-fig.built', { hidden: true }, shotHold, shotCap);

  const figs = h('div.ly-figs', flatFig, posedFig, shotFig);
  const replay = libraryReplay(() => playLibraryEntries(figs));
  const notYet = h('p.ly-notbuilt', { hidden: true }, h('i'), 'Not built yet. After a build and a review, the app’s screenshot shows here beside the wireframe.');
  const main = h('div.ly-main', figs, notYet);

  // A drawing bigger than the stage pans: drag the empty space, or turn the wheel when only the width overflows.
  const overflows = () => main.scrollWidth > main.clientWidth + 1 || main.scrollHeight > main.clientHeight + 1;
  main.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.pointerType !== 'mouse' || !overflows() || main.closest('.cp-on') || e.target.closest('button, a, input, textarea, [data-cp], [data-part]')) return;
    const from = { x: e.clientX, y: e.clientY, left: main.scrollLeft, top: main.scrollTop };
    main.setPointerCapture(e.pointerId);
    main.classList.add('panning');
    const move = (m) => { main.scrollLeft = from.left - (m.clientX - from.x); main.scrollTop = from.top - (m.clientY - from.y); };
    const up = () => { main.classList.remove('panning'); main.removeEventListener('pointermove', move); main.removeEventListener('pointerup', up); main.removeEventListener('pointercancel', up); };
    main.addEventListener('pointermove', move);
    main.addEventListener('pointerup', up);
    main.addEventListener('pointercancel', up);
  });
  main.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || main.scrollHeight > main.clientHeight + 1 || main.scrollWidth <= main.clientWidth + 1) return;
    main.scrollLeft += e.deltaY;
    e.preventDefault();
  }, { passive: false });

  const others = h('div.ly-others', { attrs: { 'aria-label': 'Other target states' } });
  const rings = h('div.ly-rings', { attrs: { 'aria-hidden': 'true' } });

  const player = createPosePlayer({
    onStep() {
      if (!data || !targetId || !el.isConnected) return false;
      const nextId = nextPose(targetId, poseId, 1);
      if (nextId === poseId) return false;
      setPose(nextId, { fromPlay: true });
      return true;
    },
    onChange() {
      syncPoseBar();
      paintCaptions();
    },
  });

  const poseBar = createPoseBar({
    onPose: (id) => setPose(id),
    onGuides: () => toggleGuides(),
    onPlay: () => togglePlay(),
  });

  const mainWrap = h('div.ly-mainwrap', poseBar.el, main);
  const stage = h('div.ly-stage.dots', mainWrap, others, rings);
  const issueHold = h('div.lc-hold', { hidden: true });
  let issue = null; // { screen, part }: a measured issue outlined on the drawing
  const el = h('div.ly-close',
    h('div.ly-ch',
      h('button.btn.quiet.sm.ly-backbtn', { type: 'button', onclick: () => { player.stop(); onBack(); } }, icon('back'), h('span', 'Board'), h('kbd', 'Esc')),
      h('div.ly-chn', title, route),
      h('div.ly-pager', count, prev, next)),
    h('div.ly-cc', devicesBar, views, replay),
    issueHold,
    stage);
  host.append(el);

  const entry = () => data?.layout.screens.find((s) => s.id === screenId) ?? null;
  const targets = () => targetsOf(data?.cols ?? []);
  const targetMeta = () => targets().find((t) => t.id === targetId) ?? targets()[0] ?? null;
  const activeCol = () => column({ target: targetId, state: poseId });

  function parseCol(colKey) {
    if (colKey && colKey.includes('/')) {
      const [t, s] = colKey.split('/');
      const list = targets();
      const hit = list.find((x) => x.id === t);
      if (hit && hit.poses.some((p) => p.id === s)) return { target: t, state: s };
    }
    const first = data.cols[0];
    return { target: first.target, state: first.state };
  }

  function step(by) {
    player.stop();
    const list = data.screens.some((s) => s.id === screenId) ? data.screens : data.layout.screens;
    const i = list.findIndex((s) => s.id === screenId);
    const to = list[(i + by + list.length) % list.length];
    if (to && to.id !== screenId) go(to.id, targetId, poseId, { dir: by });
  }

  function stepPose(by) {
    player.stop();
    const nextId = nextPose(targetId, poseId, by);
    if (nextId !== poseId) setPose(nextId);
  }

  function toggleGuides() {
    guides = !guides;
    syncPoseBar();
    paintFrames({ swFlat: false });
    fit();
  }

  function togglePlay() {
    const poses = posesFor(targetId);
    player.toggle(poses.length);
  }

  /** Changes the pose of the current device in place so the 3D hardware folds/turns smoothly. */
  function setPose(nextStateId, { fromPlay = false } = {}) {
    if (!fromPlay) player.stop();
    if (nextStateId === poseId) return;
    poseId = nextStateId;
    lastPoseByTarget.set(targetId, poseId);
    onPlace(screenId, `${targetId}/${poseId}`);
    syncPoseBar();
    paintViews();
    paintFrames({ swFlat: true });
    paintOthers();
    fit();
    settleRings();
    paintRight(false);
  }

  /** Moves to another screen, device, or pose. */
  function go(s, t, p, { dir = 0, from = null } = {}) {
    const changedScreen = s !== screenId;
    const changedTarget = t !== targetId;
    if (changedScreen || changedTarget) { player.stop(); zoom = 1; }
    screenId = s;
    targetId = t;
    poseId = p;
    lastPoseByTarget.set(targetId, poseId);
    if (changedScreen) { pinned = null; hovered = null; openScenarios.clear(); }
    onPlace(screenId, `${targetId}/${poseId}`);
    paintStage({ from, dir, swFlat: !changedScreen });
    paintRight(changedScreen);
  }

  function switchDevice(nextTarget) {
    if (nextTarget === targetId) return;
    const meta = targets().find((t) => t.id === nextTarget);
    if (!meta) return;
    const nextState = lastPoseByTarget.get(nextTarget) ?? meta.defaultState;
    go(screenId, nextTarget, nextState);
  }

  // ---------- header, pose bar, and views ----------
  function syncPoseBar() {
    const meta = targetMeta();
    poseBar.update({
      target: targetId,
      name: meta?.name ?? targetId,
      state: poseId,
      shipped: meta?.shipped ?? [],
      guides,
      playing: player.playing,
      visible: Boolean(data && targetId),
    });
  }

  function paintViews() {
    const c = activeCol();
    const { shot } = builtOf(data.files, screenId, c);
    views.hidden = !shot;
    const mode = shot ? view : 'flat';
    stage.dataset.view = mode;
    if (shot) {
      views.replaceChildren(...[['flat', 'Flat + 3D'], ['both', 'With built'], ['built', 'Built']].map(([id, label]) => h('button', {
        type: 'button', class: { on: view === id }, attrs: { 'aria-pressed': String(view === id) },
        onclick: () => {
          view = id;
          remember(id);
          paintViews();
          paintFrames({ swFlat: false });
          fit();
          settleRings();
        },
      }, label)));
    }
  }

  function paintHead() {
    const e = entry();
    const list = data.screens.some((s) => s.id === screenId) ? data.screens : data.layout.screens;
    title.textContent = e.name;
    route.textContent = e.route;
    count.textContent = `${list.findIndex((s) => s.id === screenId) + 1} of ${list.length}`;
    prev.disabled = next.disabled = list.length < 2;

    const devs = targets();
    devicesBar.replaceChildren(...devs.map((d) => h('button', {
      type: 'button',
      class: { on: d.id === targetId },
      attrs: { role: 'tab', 'aria-selected': String(d.id === targetId) },
      title: `${d.name} (${plural(d.poses.length, 'pose')})`,
      onclick: () => switchDevice(d.id),
    }, h('b', d.name), h('span', `${d.poses.length} ${d.poses.length === 1 ? 'pose' : 'poses'}`))));

    syncPoseBar();
    paintViews();
  }

  function paintCaptions() {
    const e = entry();
    if (!e || !targetId || !poseId) return;
    const c = activeCol();
    const res = wireForPose(data.layout, e, targetId, poseId);
    const sum = poseSummary(targetId, poseId);
    const sameCol = res.sameAs ? column(res.sameAs) : null;
    const wNote = res.unused
      ? 'Outer display is off while open'
      : !res.wire
        ? 'Not drawn for this state'
        : res.adapted && sameCol
          ? `Adapted from ${sameCol.name}`
          : wireNote({ raw: res.raw, sameAs: sameCol, under: res.under }, c, { long: true });

    clear(flatCap,
      h('b', 'Flat screen'),
      h('span', `${sum.dim}${sum.cls ? ` · ${sum.cls}` : ''}`),
      wNote ? h('em.ly-capnote', wNote) : null);

    const poses = posesFor(targetId);
    const hingeNote = sum.hinge && sum.hinge.status === 'partially open' ? ` · ${sum.hinge.angle.v}°` : '';
    clear(posedCap,
      h('b', 'As posed'),
      h('span', `${sum.label}${sum.alias ? ` · ${sum.alias}` : ''}${hingeNote}`),
      poses.length > 1
        ? h('button.ly-capplay', {
          type: 'button',
          class: { on: player.playing },
          onclick: () => togglePlay(),
        }, player.playing ? 'Stop' : 'Play every pose')
        : null);
  }

  function paintFrames({ swFlat = false } = {}) {
    const e = entry();
    if (!e) return;
    const c = activeCol();
    const built = builtOf(data.files, e.id, c);
    const mode = built.shot ? view : 'flat';
    stage.dataset.view = mode;

    // 1. Flat screen (shown in 'flat' mode)
    flatFig.hidden = mode !== 'flat';
    if (mode === 'flat') {
      const key = `${e.id}/${targetId}/${poseId}`;
      const previous = key === flatKey ? libraryEntryKeys(flatHold) : undefined;
      flatKey = key;
      const f = flatFrame(data.layout, e, targetId, poseId, 8, { guides });
      flatHold.replaceChildren(f);
      playLibraryEntries(f, previous);
      if (swFlat && !reducedMotion()) {
        flatHold.classList.remove('sw');
        void flatHold.offsetWidth;
        flatHold.classList.add('sw');
      }
    } else flatKey = null;

    // 2. Live 3D posed device frame (shown in 'flat' and 'both' modes; updated IN PLACE via DV.setState!)
    posedFig.hidden = mode === 'built';
    if (mode !== 'built') {
      if (renderedTarget !== targetId) {
        renderedTarget = targetId;
        posedFrame.replaceChildren();
      }
      morphFrame(posedFrame, data.layout, e, targetId, poseId, { guides });
    }
    replay.hidden = !libraryEntryKeys(figs).size;

    // 3. Built app screenshot (when available and selected)
    const showShot = Boolean(built.shot) && mode !== 'flat';
    shotFig.hidden = !showShot;
    if (showShot) {
      shotHold.replaceChildren(shotImage(e, c, built.shot));
      clear(shotCap,
        h('b', 'Built'),
        h('span', built.shot),
        built.compare ? h('a.lk', { href: fileUrl(ctx.state.get(), built.compare), target: '_blank', rel: 'noopener' }, 'Comparison sheet') : null);
    }

    notYet.hidden = Boolean(built.shot);
    paintCaptions();
    markIssue();
  }

  function paintOthers() {
    const e = entry();
    if (!e) return;
    const curKey = `${targetId}/${poseId}`;
    const list = data.cols.filter((x) => x.key !== curKey);
    stage.dataset.solo = String(list.length === 0);
    clear(others, list.map((x) => h('button.ly-other', {
      type: 'button',
      data: { col: x.key },
      onclick: () => {
        if (x.target === targetId) setPose(x.state);
        else go(screenId, x.target, x.state);
      },
      title: `Show ${x.name}`,
    },
    h('span.ly-ofw', frame(data.layout, e, x, 4)),
    h('span.ly-ocap', h('b', x.device), h('span', x.label),
      builtOf(data.files, e.id, x).shot ? h('em.ly-builtmark', 'Built') : null))));
  }

  /** Outlines the part of the issue on show, where this screen draws it. */
  function markIssue() {
    for (const node of el.querySelectorAll('.lc-marked')) node.classList.remove('lc-marked');
    if (!issue?.part || issue.screen !== screenId) return;
    for (const node of figs.querySelectorAll(`[data-part="${CSS.escape(issue.part)}"]`)) node.classList.add('lc-marked');
  }

  function paintStage({ from = null, dir = 0, swFlat = false } = {}) {
    const e = entry();
    if (!e) return;
    paintHead();
    paintFrames({ swFlat });
    paintOthers();
    fit();
    const big = posedFrame.firstElementChild;
    if (from && big) fly(big, from);
    else if (dir && !reducedMotion()) {
      for (const node of [flatHold, posedHold, ...others.children]) {
        if (node.closest('[hidden]')) continue;
        node.animate([{ opacity: 0, transform: `translateX(${dir * 34}px) scale(.97)`, filter: 'blur(7px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }],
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

  /**
   * Sizes the flat screen and the 3D posed device frame cleanly side-by-side.
   * The 3D device frame's em scale is derived from maxDeviceSize(targetId) across ALL poses
   * of that device so the physical hardware never jumps in scale while folding or turning.
   */
  function fit() {
    if (!data || !main.clientWidth || !targetId || !poseId) return;
    const e = entry();
    if (!e) return;
    const mode = stage.dataset.view || 'flat';
    const style = getComputedStyle(main);
    const w = main.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const note = notYet.hidden ? 0 : notYet.offsetHeight;
    const hgt = Math.max(160, main.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) - 42 - (note ? note + 8 : 0));

    const maxSz = maxDeviceSize(targetId);
    const curSz = sizeOf({ target: targetId, state: poseId });
    const z = zoom;
    main.classList.toggle('zoomed', z > 1.01);
    figs.dataset.zoom = z > 1.01 ? z.toFixed(2) : '';

    if (mode === 'flat') {
      const geo = flatGeo(targetId, poseId);
      const flatScreens = 1;
      const sheetW = geo.W * flatScreens;
      const sheetGaps = (flatScreens - 1) * 12;
      const resizeFlat = (em) => flatGallery.querySelectorAll('.lx-flat').forEach((frame) => { frame.style.fontSize = `${em.toFixed(3)}px`; });
      const stacked = w < 520;
      // Too short to stack both: the flat screen has the stage, and the other states sit below it.
      const tight = stacked && hgt < 380;
      figs.classList.toggle('stacked', stacked);
      figs.classList.toggle('tight', tight);
      if (stacked) {
        const eachH = tight ? hgt : Math.max(120, (hgt - 54) / 2);
        const posedEm = Math.max(2.6, Math.min(w / maxSz.w, eachH / maxSz.h, 12)) * z;
        const flatEm = Math.max(2, Math.min((w - sheetGaps) / sheetW, eachH / geo.H, 12)) * z;
        posedFrame.style.fontSize = `${posedEm.toFixed(3)}px`;
        posedHold.style.minWidth = '';
        posedHold.style.minHeight = `${(curSz.h * posedEm).toFixed(1)}px`;
        flatHold.style.minHeight = '';
        resizeFlat(flatEm);
      } else {
        // Stable em scale across all poses of this device (prototype's renderStudio rule).
        const posedBoxMaxW = (w - FIG_GAP) * 0.52;
        const posedEm = Math.max(2.6, Math.min(posedBoxMaxW / maxSz.w, hgt / maxSz.h, 12.5)) * z;
        posedFrame.style.fontSize = `${posedEm.toFixed(3)}px`;
        const curPosedW = curSz.w * posedEm;
        const reservePosedW = Math.max(curPosedW, Math.min(posedBoxMaxW * z, maxSz.w * posedEm * 0.82));
        posedHold.style.minWidth = `${Math.round(Math.min(posedBoxMaxW * z, maxSz.w * posedEm * 0.62))}px`;

        const flatAvailW = Math.max(120, w * z - FIG_GAP - reservePosedW);
        const flatEm = Math.max(2, Math.min((flatAvailW - sheetGaps) / sheetW, (hgt * z) / geo.H, 13.5 * z));
        resizeFlat(flatEm);

        // Share one vertical band so both figures center cleanly and captions share a baseline.
        const bandH = `${Math.round(Math.min(hgt * z, Math.max(curSz.h * posedEm, geo.H * flatEm)))}px`;
        posedHold.style.minHeight = bandH;
        flatHold.style.minHeight = bandH;
      }
    } else {
      figs.classList.remove('stacked');
      posedHold.style.minWidth = '';
      posedHold.style.minHeight = '';
      flatHold.style.minHeight = '';
      const img = shotHold.querySelector('.ly-shot');
      let ratio = curSz.w / curSz.h;
      if (img?.naturalWidth) ratio = img.naturalWidth / img.naturalHeight;
      const across = mode === 'both' ? maxSz.w + maxSz.h * ratio * 0.95 : maxSz.h * ratio;
      const em = Math.max(3, Math.min((w - (mode === 'both' ? 24 : 0)) / across, hgt / maxSz.h, 16)) * z;
      posedFrame.style.fontSize = `${em.toFixed(3)}px`;
      if (img) {
        img.style.height = `${(em * curSz.h * 0.955).toFixed(1)}px`;
        img.style.maxWidth = `${(mode === 'both' ? w * z - curSz.w * em - 24 : w * z).toFixed(1)}px`;
      }
    }

    for (const b of others.querySelectorAll('.ly-other')) {
      const x = data.cols.find((k) => k.key === b.dataset.col);
      if (!x) continue;
      const row = getComputedStyle(others).flexDirection === 'row';
      const n = Math.max(1, others.children.length);
      const boxW = row ? Math.min(160, (others.clientWidth - 24 - 10 * n) / n - 12) : others.clientWidth - 36;
      const boxH = row ? others.clientHeight - 56 : Math.min(190, (others.clientHeight - 24) / n - 52);
      const os = sizeOf(x);
      b.querySelector('.lx-frame').style.fontSize = `${Math.max(1.6, Math.min(boxW / os.w, boxH / os.h)).toFixed(3)}px`;
    }
    placeRings();
    requestAnimationFrame(() => main.classList.toggle('pannable', overflows()));
  }

  /** The large frame travels from where it was clicked on the board. */
  function fly(node, from) {
    if (reducedMotion() || !from?.width) return;
    const to = node.getBoundingClientRect();
    if (!to.width) return;
    const sx = from.width / to.width;
    const dx = from.left + from.width / 2 - (to.left + to.width / 2);
    const dy = from.top + from.height / 2 - (to.top + to.height / 2);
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
      if (node.closest('[hidden]')) continue;
      let { left, top, right: r, bottom } = node.getBoundingClientRect();
      const clip = node.closest('.dv-region')?.getBoundingClientRect();
      if (clip) {
        left = Math.max(left, clip.left);
        top = Math.max(top, clip.top);
        r = Math.min(r, clip.right);
        bottom = Math.min(bottom, clip.bottom);
      }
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
    for (const r of rings.children) r.classList.remove('on');
    stage.querySelector('.ly-ringtag')?.classList.remove('on');
    clearTimeout(settling);
    settling = setTimeout(placeRings, reducedMotion() ? 0 : 480);
  }

  function mark() {
    for (const row of right.querySelectorAll('.ly-part')) {
      row.classList.toggle('lit', row.dataset.id === lit());
      row.classList.toggle('pinned', row.dataset.id === pinned);
      row.setAttribute('aria-pressed', String(row.dataset.id === pinned));
    }
    placeRings();
  }

  function setZoom(next, at = null) {
    const clamped = Math.max(1, Math.min(3, next));
    const to = clamped < 1.04 ? 1 : clamped;
    const ratio = to / zoom;
    if (Math.abs(ratio - 1) < 0.002) return;
    const cx = at?.x ?? main.clientWidth / 2, cy = at?.y ?? main.clientHeight / 2;
    const x = (main.scrollLeft + cx) * ratio - cx, y = (main.scrollTop + cy) * ratio - cy;
    zoom = to;
    fit();
    main.scrollTo({ left: Math.max(0, x), top: Math.max(0, y), behavior: 'instant' });
    placeRings();
  }

  let cuPinch = null, cuPinchRaf = 0, cuPinchEndAt = 0;
  const cuSpan = (t) => {
    const r = main.getBoundingClientRect();
    const a = t[0], b = t[1];
    return {
      dist: Math.max(1, Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY)),
      x: (a.clientX + b.clientX) / 2 - r.left,
      y: (a.clientY + b.clientY) / 2 - r.top,
    };
  };
  main.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 2) return;
    e.preventDefault();
    const s = cuSpan(e.touches);
    cuPinch = { dist: s.dist, zoom, lastX: s.x, lastY: s.y, cur: s };
  }, { passive: false });
  main.addEventListener('touchmove', (e) => {
    if (!cuPinch || e.touches.length !== 2) return;
    e.preventDefault();
    cuPinch.cur = cuSpan(e.touches);
    cuPinchRaf ||= requestAnimationFrame(() => {
      cuPinchRaf = 0;
      if (!cuPinch) return;
      const { cur, dist, zoom: z0, lastX, lastY } = cuPinch;
      setZoom(z0 * (cur.dist / dist), { x: cur.x, y: cur.y });
      main.scrollLeft -= cur.x - lastX;
      main.scrollTop -= cur.y - lastY;
      cuPinch.lastX = cur.x;
      cuPinch.lastY = cur.y;
    });
  }, { passive: false });
  const endCuPinch = (e) => {
    if (!cuPinch || e.touches.length >= 2) return;
    cuPinch = null;
    if (cuPinchRaf) { cancelAnimationFrame(cuPinchRaf); cuPinchRaf = 0; }
    cuPinchEndAt = performance.now();
  };
  main.addEventListener('touchend', endCuPinch);
  main.addEventListener('touchcancel', endCuPinch);
  main.addEventListener('wheel', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const r = main.getBoundingClientRect();
    setZoom(zoom * Math.exp(-e.deltaY * 0.0022), { x: e.clientX - r.left, y: e.clientY - r.top });
  }, { passive: false });
  main.addEventListener('scroll', placeRings, { passive: true });

  const partAt = (target) => target.closest?.('[data-part]')?.dataset.part ?? null;
  stage.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const id = partAt(e.target);
    if (id === hovered) return;
    hovered = id;
    mark();
    if (id) right.querySelector(`.ly-part[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
  stage.addEventListener('pointerleave', () => { hovered = null; mark(); });
  stage.addEventListener('click', (e) => {
    if (performance.now() - cuPinchEndAt < 250) return;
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
      onpointerenter: (e) => { if (e.pointerType === 'touch') return; hovered = p.id; mark(); },
      onpointerleave: () => { hovered = null; mark(); },
      onfocus: (e) => { if (!e.target.matches?.(':focus-visible')) return; hovered = p.id; mark(); },
      onblur: () => { hovered = null; mark(); },
      onclick: () => { pinned = pinned === p.id ? null : p.id; mark(); },
    },
    h('span.ly-pn', h('b', p.name), p.count > 1 ? h('em', `×${p.count}`) : null, footingTag(p.footing)),
    h('span.ly-pi', h('code', p.id), h('span.tag', p.node)),
    h('span.ly-pb', p.platform ? h('small', `Built with · ${p.platform.toUpperCase()} · `) : null, p.builtWith ?? 'Nothing says what builds this.'),
    data.layout.kitStatus ? h('small.ly-pb', data.layout.kitStatus) : null,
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
    }, h('i.num', { class: { later: !c.n } }, c.n ?? '·'), h('span', c.s.title), disclosureMark());
    return h('li.ly-sc', head, body);
  }

  /** A fold of the right pane. It stays as the person left it however often the pane is redrawn. */
  function fold(key, cls, summary, body) {
    return disclosure({ key, cls, summary, body, open: openFolds.has(key), onToggle: (on) => (on ? openFolds.add(key) : openFolds.delete(key)) });
  }

  function flows(e) {
    const name = (id) => data.layout.screens.find((s) => s.id === id)?.name ?? id;
    const to = (data.layout.flows ?? []).filter((f) => f.from === e.id);
    const from = (data.layout.flows ?? []).filter((f) => f.to === e.id);
    if (!to.length && !from.length) return null;
    const row = (f, other, lead) => h('li', h('button.ly-flow', { type: 'button', onclick: () => go(other, targetId, poseId, { dir: lead === 'to' ? 1 : -1 }) },
      h('span', f.action), h('b', lead === 'to' ? `to ${name(other)}` : `from ${name(other)}`)));
    return h('div.sec', { style: { '--d': 3 } },
      to.length ? [h('h4', 'From here'), h('ul.ly-flows', to.map((f) => row(f, f.to, 'to')))] : null,
      from.length ? [h('h4', { class: { second: to.length > 0 } }, 'How you get here'), h('ul.ly-flows', from.map((f) => row(f, f.from, 'from')))] : null);
  }

  function poseSection() {
    const sum = poseSummary(targetId, poseId);
    const sp = sum.safePt;
    const hasSafe = sp && (sp.t || sp.r || sp.b || sp.l);
    return h('div.sec.ly-pose-sec', { style: { '--d': 1 } },
      h('div.sec-k', h('span', sum.targetName), sum.alias ? h('span.tag', sum.alias) : null),
      h('h4', sum.label),
      h('p',
        `${sum.dim}${sum.cls ? `, ${sum.cls}` : ''}.`,
        sum.hinge && sum.hinge.status === 'partially open'
          ? [' Hinge at ', `${sum.hinge.angle.v}°`, h(`i.ly-srcg.${sum.hinge.angle.src}`, sum.hinge.angle.src)]
          : null),
      h('dl.kvl.ly-hw',
        sum.displays.map((d) => [
          h('dt', d.id[0].toUpperCase() + d.id.slice(1)),
          h('dd.mono', `${d.pt.w} × ${d.pt.h} ${d.unit || sum.unit}`, h(`i.ly-srcg.${d.src}`, d.src)),
        ]),
        hasSafe ? [h('dt', 'Safe area'), h('dd.mono', `t ${sp.t}, r ${sp.r}, b ${sp.b}, l ${sp.l} ${sum.unit}`, sum.safeSrc ? h(`i.ly-srcg.${sum.safeSrc}`, sum.safeSrc) : null)] : null,
        sum.fold?.width?.v ? [h('dt', 'Folding region'), h('dd.mono', `${sum.fold.width.v} ${sum.fold.width.unit} wide`, h(`i.ly-srcg.${sum.fold.width.src}`, sum.fold.width.src))] : null,
        sum.posture ? [h('dt', 'Posture'), h('dd.mono', sum.posture)] : null),
      sum.rules.length
        ? fold(`rules:${targetId}`, 'ly-rules', `Platform rules (${sum.rules.length})`,
          h('ul.ly-ru', sum.rules.map((x) => h(`li.${x.src}`,
            x.t,
            x.src !== 'published' ? h(`i.ly-srcg.${x.src}`, x.src) : null,
            x.url ? h('a', { href: x.url, target: '_blank', rel: 'noopener' }, hostOf(x.url)) : null))))
        : null);
  }

  function paintRight(fresh) {
    const e = entry();
    if (!e) return;
    const { raw, under, wire } = wireForPose(data.layout, e, targetId, poseId);
    const own = partsOf(data.layout, raw, platformOf(targetId));
    const beneath = under ? partsOf(data.layout, wireForPose(data.layout, under, targetId, poseId).wire, platformOf(targetId)).filter((p) => !own.some((o) => o.id === p.id)) : [];
    const built = data.cols.map((x) => ({ x, ...builtOf(data.files, e.id, x) }));
    const nBuilt = built.filter((b) => b.shot).length;
    if (fresh && e.scenarios.length === 1) openScenarios.add(e.scenarios[0]);
    const scroll = right.scrollTop;
    right.classList.toggle('quiet', !fresh);
    const held = right.contains(document.activeElement) ? document.activeElement.dataset.k : null;
    const selected = screenComponents(data.layout, e);
    const viewport = selected.length ? DV.viewport(targetId, poseId) : null;
    const drawn = new Set([...main.querySelectorAll('[data-part]')].map((n) => n.dataset.part));
    const wired = Boolean(main.querySelector('.lx-frame.big, .lx-flat'));
    const here = (id) => !wired || drawn.has(id) || !wire;
    clear(right,
      h('div.sec',
        h('div.sec-k', h('span', 'Screen'), h('code.ly-route', e.route)),
        h('h3', e.name),
        h('p', e.setup ? e.setup : 'Shown with the sample data as it is.'),
        raw?.over ? h('p', `${overKind(raw) === 'Alert' ? 'An' : 'A'} ${overKind(raw).toLowerCase()} over `, under ? h('button.lk', { type: 'button', onclick: () => go(under.id, targetId, poseId, { dir: -1 }) }, under.name) : h('b', raw.over), '.') : null),
      selected.length ? h('div.sec', h('h4', 'Screen components'), h('ul.ly-notes', selected.map((id) => {
        const place = placement(id, targetId, viewport.regions, data.layout.libraryKit);
        return h('li', h('span', h('b', libraryComponent(id).title), ` · ${place.caption}`));
      }))) : null,
      poseSection(),
      adaptation(data.layout, e, targetId, poseId),
      h('div.sec', { style: { '--d': 2 } },
        h('h4', `Covers ${plural(e.scenarios.length, 'scenario')}`),
        h('ul.ly-scs', [...e.scenarios].sort((a, b) => (data.index.get(a)?.n ?? 999) - (data.index.get(b)?.n ?? 999)).map(scenarioRow))),
      h('div.sec', { style: { '--d': 3 } },
        h('h4', own.length ? `${plural(own.length, 'part')} ${raw?.over ? `in the ${overKind(raw).toLowerCase()}` : 'on this screen'}` : 'Parts'),
        own.length ? h('div.ly-parts', own.map((p) => partRow(p, here(p.id)))) : h('p', wire ? 'No part on this screen has a name.' : 'Nothing is drawn for this state.'),
        beneath.length ? fold(`beneath:${e.id}`, 'ly-beneath', `${plural(beneath.length, 'part')} underneath, from ${under.name}`, h('div.ly-parts', beneath.map((p) => partRow(p, here(p.id))))) : null),
      flows(e),
      h('div.sec', { style: { '--d': 4 } },
        h('h4', 'Built app'),
        nBuilt
          ? h('p', `${nBuilt} of ${plural(data.cols.length, 'state')} of this screen ${nBuilt === 1 ? 'has' : 'have'} a screenshot.`)
          : h('p', 'No screenshot of this screen yet. A build writes the code, and a review runs the app and captures each route in each state.'),
        nBuilt ? null : h('button.lk.ly-golink', { type: 'button', onclick: () => ctx.frame.go('backlog') }, 'Go to the backlog')),
      h('div.sec-act', h('button.btn.wide', { type: 'button', onclick: () => { player.stop(); onBack(); } }, 'Back to the board')));
    if (!fresh) right.scrollTop = scroll;
    else right.scrollTop = 0;
    if (held) right.querySelector(`[data-k="${CSS.escape(held)}"]`)?.focus({ preventScroll: true });
  }

  const ro = new ResizeObserver(() => fit());
  ro.observe(stage);
  const on = () => el.isConnected && !el.hidden;
  offs.push(
    keys('ArrowLeft', () => on() && step(-1)),
    keys('ArrowRight', () => on() && step(1)),
    keys('ArrowUp', () => on() && stepPose(-1)),
    keys('ArrowDown', () => on() && stepPose(1)),
    keys('g', () => on() && toggleGuides()));

  return {
    el,
    get screen() { return screenId; },
    get col() { return targetId && poseId ? `${targetId}/${poseId}` : null; },
    show(next, s, c, from = null) {
      data = next;
      const parsed = parseCol(c);
      const sameScreen = screenId === s;
      const sameTarget = targetId === parsed.target;
      if (sameScreen && sameTarget && poseId && poseId !== parsed.state) {
        setPose(parsed.state);
        return;
      }
      player.stop();
      screenId = s;
      targetId = parsed.target;
      poseId = parsed.state;
      lastPoseByTarget.set(targetId, poseId);
      pinned = hovered = null;
      openScenarios.clear();
      paintStage({ from });
      paintRight(true);
    },
    /** The record changed under us. A screen an agent redrew lights up as it changes. */
    update(next) {
      const before = JSON.stringify([data?.layout, data?.files, data?.cols.map((c) => c.key)]);
      const was = JSON.stringify(entry());
      data = next;
      if (JSON.stringify([data.layout, data.files, data.cols.map((c) => c.key)]) !== before) {
        paintStage({});
        if (was !== JSON.stringify(entry()) && !reducedMotion()) {
          for (const node of [flatHold, posedHold]) {
            if (node.closest('[hidden]')) continue;
            node.classList.remove('ly-changed');
            void node.offsetWidth;
            node.classList.add('ly-changed');
          }
        }
      } else paintHead();
      paintRight(false);
    },
    /** Shows a measured issue: `{ screen, part, bar }`, or null to stop. */
    setIssue(next) {
      issue = next ? { screen: next.screen, part: next.part } : null;
      issueHold.hidden = !next;
      issueHold.replaceChildren(...(next?.bar ? [next.bar] : []));
      markIssue();
      fit();
    },
    unpin() {
      if (!pinned) return false;
      pinned = null;
      mark();
      return true;
    },
    destroy() {
      player.stop();
      ro.disconnect();
      clearTimeout(settling);
      offs.forEach((off) => off());
      poseBar.destroy();
      el.remove();
    },
  };
}
