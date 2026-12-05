// The canvas of Layout, the one way through a drawn slice: every page from the first to the last, top to bottom,
// on the devices a person picks, each device in the pose they pick. A page with more than one state has a picker on
// its own line under the page's name, so switching states never moves the name, and can show every state at once.
// Nothing on the canvas is faded or blurred to mean something. Every drawing on the canvas can be
// commented on, and a comment on a pose or a state that is not on show is counted where that pose or state is picked.
// A frame can be selected: the right pane then describes it. Nothing here changes a drawing: that is a comment, sent
// to an agent. All frames share one scale, so devices keep their true sizes against each other.
// Drag to pan; zoom with the buttons, ctrl or ⌘ and the wheel, a pinch, or + - 0. Arrows move, Enter selects.

import { DV } from '/kits/devices/devices.js';
import * as R from '/core/record.js';
import { customLayout, platformOf } from '/core/layout-studio.js';
import { behaviorsOf, scrollRange } from '/core/behaviors.js';
import { deviceName, featureTargetIds, projectTargets } from '/core/targets.js';
import { picker } from '../controls.js';
import { libraryEntryKeys, libraryReplay, playLibraryEntries } from '../library-entry.js';
import { toggleFeatureTarget } from '../targets/picker.js';
import { clear, h, enter, icon, keys, plural, popover, reducedMotion, spring } from '../ui.js';
import { builtOf, column, fileUrl, flatFrame, morphFrame } from './model.js';
import { markedPage, pageOf } from './pages.js';
import { createPosePlayer } from './player.js';
import { pointsPerPixel, scrollFrame } from './scroll.js';
import { flatGeo, nextPose, shortLabel, targetsOf, wireForPose } from './poses.js';
import { createOutside } from './surfaces.js';
import { wireNote } from './words.js';

const PAD = 28;      // around the sheet
const GAP = 36;      // between columns
const MIN_EM = 3.2;  // below this a frame is a gray smudge
const COL_MIN = 112; // a column is never narrower than its device name and pose
const MAX_EM = 24;
const PT = 19.65;    // points in one em of a frame
const STEP = 1.3;    // one press of zoom
const PAIR = 1.4;    // em between two pictures of one frame
const EVERY = '*';   // every target pose of a device side by side, or every state of a page one under another
const NARROW = 640;  // below this the canvas is on a phone: one row of controls, and a page fills the canvas height

const arrive = spring(150, 17);
// What each frame shows. The drawing takes comments; a screenshot of the built app does not.
const SHOWS = [
  { id: 'device', name: 'Device' },
  { id: 'flat', name: 'Flat screen' },
  { id: 'both', name: 'Device and flat screen' },
  { id: 'built', name: 'Device and built app' },
  { id: 'shot', name: 'Built app only' },
];

const keyOf = ({ screen, target, state }) => `${screen}|${target}/${state}`;
const countTag = (n, title) => (n ? h('span.dc-badge.ly-cnt', { title }, icon('doc'), String(n)) : null);

/**
 * tools: [{ label, on }]: more ways in from the bar, like the component library.
 * createCanvas({ ctx, prefs, tools, onSelect(sel | null), onPart(partId), onHover(partId | null), onEnd(), onUpdate() })
 * prefs (kept by the step for the feature): { shown: Set | null, pages: Set | null, pose: Map, show, state: Map, zoom }
 * data = { layout, all (the target poses), files, index, view, pages, threads (pinned comments) }
 * sel = { screen, target, state }
 */
export function createCanvas({ ctx, prefs, tools = [], onSelect, onPart, onHover, onEnd, onUpdate }) {
  let data = null;
  let em = 8;
  let sel = null;
  let issue = null;            // { screen, part }: an issue of the check outlined on the drawing
  let lit = null;              // the part ringed on the selected frame
  let current = null;          // the cell key that holds the roving tab stop
  let playing = null;          // the device whose poses play
  const rows = new Map();      // page id → { el, sig, page, subs: [{ screen, cells: Map col id → cell }] }
  const offs = [];

  // ---------- the bar: devices, pages, what to show, guides, zoom ----------
  const devBtn = h('button.btn.sm.ly-devpick', { type: 'button', attrs: { 'aria-haspopup': 'dialog' }, onclick: () => devicesMenu() });
  const pageBtn = h('button.btn.sm.ly-devpick.ly-pagepick', { type: 'button', attrs: { 'aria-haspopup': 'dialog' }, onclick: () => pagesMenu() });
  const showHold = h('span.ly-showw');
  const guideBtn = h('button.btn.sm.ly-guides', { type: 'button', title: 'Safe areas and reserved regions (G)', attrs: { 'aria-pressed': 'false' }, onclick: toggleGuides }, 'Guides');
  const pct = h('button.ly-pct', { type: 'button', title: 'Fit the devices to the canvas (0)', onclick: () => setZoom(1) });
  const out = h('button.ly-zb', { type: 'button', attrs: { 'aria-label': 'Zoom out' }, title: 'Zoom out (-)', onclick: () => setZoom(prefs.zoom / STEP) }, '−');
  const inn = h('button.ly-zb', { type: 'button', attrs: { 'aria-label': 'Zoom in' }, title: 'Zoom in (+)', onclick: () => setZoom(prefs.zoom * STEP) }, icon('plus'));
  const zoomGroup = h('div.ly-zoom', { attrs: { role: 'group', 'aria-label': 'Zoom' } }, out, pct, inn);
  const replay = libraryReplay(() => playLibraryEntries(body));
  const toolBtns = tools.map((t) => h('button.btn.sm.ly-tool', { type: 'button', onclick: t.on }, t.label));
  // On a phone, what each frame shows, the guides and the tools are one menu, so the controls stay one row.
  const viewBtn = h('button.btn.sm.ly-devpick.ly-viewpick', { type: 'button', attrs: { 'aria-haspopup': 'dialog' }, onclick: () => viewMenu() }, h('span.ly-devk', 'View'), icon('chev'));
  const bar = h('div.ly-bar', devBtn, pageBtn, viewBtn, showHold, guideBtn, ...toolBtns, replay, zoomGroup);
  const issueHold = h('div.lc-hold', { hidden: true });

  const heads = h('div.ly-cols');
  const body = h('div.ly-rows');
  const rings = h('div.ly-rings', { attrs: { 'aria-hidden': 'true' } });
  const end = h('div.ly-end', { hidden: true });
  const sheet = h('div.ly-sheet', heads, body, end, rings);
  // Additions from Ask: surfaces, permission outcomes and absent targets, below the app's own pages.
  const outside = createOutside({ onOpenScreen: (id) => { const page = data?.pages.find((p) => p.screens.some((s) => s.id === id)); if (page) select({ screen: id, target: columns()[0].target, state: columns()[0].state }); } });
  const scroll = h('div.ly-scroll.dots', sheet, outside.el);
  const el = h('div.ly-board', bar, issueHold, scroll);

  // ---------- what is on show ----------
  const devices = () => targetsOf(data?.all ?? []);
  const shownDevices = () => {
    const list = devices();
    const on = list.filter((t) => !prefs.shown || prefs.shown.has(t.id));
    return on.length ? on : list.slice(0, 1);
  };
  const shownPages = () => {
    const list = data?.pages ?? [];
    const on = list.filter((p) => !prefs.pages || prefs.pages.has(p.id));
    return on.length ? on : list;
  };
  const poseOf = (t) => {
    const want = prefs.pose.get(t.id);
    if (want === EVERY && t.shipped.length > 1) return EVERY;
    return t.poses.some((p) => p.id === want) ? want : t.defaultState;
  };
  const posesShown = (t) => (poseOf(t) === EVERY ? t.shipped : [poseOf(t)]);
  /** The columns: one per device shown, or one per target pose of a device shown in every target pose. */
  function columns() {
    return shownDevices().flatMap((t) => {
      const pose = poseOf(t);
      return posesShown(t).map((state, i) => ({
        id: pose === EVERY ? `${t.id}/${state}` : t.id, target: t.id, state, device: t.name, every: pose === EVERY, first: i === 0,
        label: shortLabel(t.id, state),
      }));
    });
  }
  const pageScreen = (page) => {
    const want = prefs.state.get(page.id);
    return page.screens.find((s) => s.id === want) ?? page.screens[0];
  };
  const everyState = (page) => page.states.length > 1 && prefs.state.get(page.id) === EVERY;
  /** The screens of a page on show: the state picked, or every state. */
  const screensOf = (page) => (everyState(page) ? page.screens : [pageScreen(page)]);
  const screensOnShow = () => new Set(shownPages().flatMap((p) => screensOf(p).map((s) => s.id)));
  // A web page has an address a person knows. An app's screens have none, so their routes (links a review opens to take
  // screenshots) stay in the pane that describes a frame.
  const addresses = () => devices().some((t) => platformOf(t.id) === 'web');

  // the comments, notes and requests pinned to a drawing, counted where what they are on is not on show
  const pinned = (fn) => (data?.threads ?? []).filter(fn);
  const words = (n) => `${n} ${n === 1 ? 'comment' : 'comments'}`;

  /** The size of one frame in em. */
  function sizeOf(col) {
    try {
      const d = DV.size(col.target, col.state);
      if (prefs.show === 'flat') { const g = flatGeo(col.target, col.state); return { w: g.W, h: g.H }; }
      if (prefs.show === 'both') { const g = flatGeo(col.target, col.state); return { w: d.w + g.W + PAIR, h: Math.max(d.h, g.H) }; }
      if (prefs.show === 'built') return { w: d.w * 2 + PAIR, h: d.h };
      return d;
    } catch { return { w: 23, h: 47 }; }
  }

  // ---------- the bar's controls ----------
  function paintBar() {
    const list = devices();
    const on = shownDevices();
    const all = projectTargets(ctx.state.get().project?.settings ?? {});
    clear(devBtn, h('span.ly-devk', 'Devices'), h('b.ell', on.length === list.length && list.length > 1 ? 'All' : on.map((t) => t.name).join(', ')), icon('chev'));
    devBtn.setAttribute('aria-label', `Devices: ${on.map((t) => t.name).join(', ')}`);
    devBtn.hidden = list.length < 2 && all.length < 2;
    const pages = data.pages, onPages = shownPages();
    clear(pageBtn, h('span.ly-devk', 'Pages'), h('b.ell', onPages.length === pages.length ? 'All' : `${onPages.length} of ${pages.length}`), icon('chev'));
    pageBtn.setAttribute('aria-label', `Pages on the canvas: ${onPages.length === pages.length ? 'all' : onPages.map((p) => p.name).join(', ')}`);
    pageBtn.hidden = pages.length < 2;
    clear(showHold, h('span.ly-devk', { attrs: { 'aria-hidden': 'true' } }, 'Show'),
      picker('ly-show', 'Show', SHOWS, prefs.show, setShow, { cls: 'ly-showpk' }));
    guideBtn.classList.toggle('on', Boolean(prefs.guides));
    guideBtn.setAttribute('aria-pressed', String(Boolean(prefs.guides)));
  }

  /** The devices: which are on the canvas, and which this feature ships to. One place for both. */
  function devicesMenu() {
    popover(devBtn, (close) => {
      const s = ctx.state.get();
      const record = s.view.record, settings = s.project?.settings ?? {};
      const inFeature = new Set(featureTargetIds(record, settings, R.effects));
      const locked = Boolean(record.handoff) || s.me?.seat === 'visitor';
      const shownIds = () => new Set(shownDevices().map((x) => x.id));
      const toggleShown = (t) => {
        const now = shownIds();
        if (now.has(t.id)) { if (now.size > 1) now.delete(t.id); } else now.add(t.id);
        prefs.shown = now.size === devices().length ? null : now;
        changed();
      };
      const feature = (id) => { close(); toggleFeatureTarget({ record, settings, actions: ctx.actions, id }); };
      const rowsEl = [];
      const paint = () => rowsEl.forEach(({ row, t }) => {
        const on = shownIds().has(t.id);
        row.classList.toggle('on', on);
        row.setAttribute('aria-checked', String(on));
        clear(row.querySelector('.pk-on'), on ? icon('ok') : null);
        const n = on ? 0 : pinned((c) => c.pin.target === t.id).length;
        clear(row.querySelector('.ly-rowcnt'), countTag(n, `${words(n)} on ${t.name}, not on the canvas`));
      });
      const shipped = devices();
      const others = projectTargets(settings).filter((t) => !inFeature.has(t.id) && !shipped.some((x) => x.id === t.id));
      const list = h('div.pk-list.ly-devmenu', { attrs: { role: 'group', 'aria-label': 'Devices' } },
        h('div.pk-g', 'On the canvas'),
        shipped.map((t) => {
          const row = h('button.pk-o', { type: 'button', attrs: { role: 'menuitemcheckbox' }, onclick: () => { toggleShown(t); paint(); } },
            h('span.pk-on'), h('span.pk-n', t.name, h('span.ly-rowcnt')), h('small', `${plural(t.shipped.length, 'pose')} it ships in`));
          rowsEl.push({ row, t });
          return h('div.ly-devrow', row,
            shipped.length > 1 && !locked ? h('button.btn.quiet.sm', { type: 'button', title: `Leave ${t.name} out of this feature`, onclick: () => feature(t.id) }, 'Leave out') : null);
        }),
        others.length ? [h('div.pk-g', 'Not in this feature'), others.map((t) => h('div.ly-devrow.off',
          h('span.ly-devoff', h('b', deviceName(t.id)), h('small', plural(t.states.length, 'pose'))),
          locked ? null : h('button.btn.sm', { type: 'button', title: `Add ${deviceName(t.id)} to this feature`, onclick: () => feature(t.id) }, 'Add')))] : null,
        h('p.ly-devnote', 'Leaving a device out also takes it out of the check and the spec. Its drawings are kept.'));
      paint();
      return list;
    }, { align: 'start', cls: 'pk-pop', minWidth: 280 });
  }

  /** On a phone: what each frame shows, the guides, and the tools of the bar, in one menu. */
  function viewMenu() {
    popover(viewBtn, (close) => {
      const check = (row, on) => { row.classList.toggle('on', on); row.setAttribute('aria-checked', String(on)); clear(row.querySelector('.pk-on'), on ? icon('ok') : null); };
      const showRows = SHOWS.map((x) => {
        const row = h('button.pk-o', { type: 'button', attrs: { role: 'menuitemradio' },
          onclick: () => { setShow(x.id); showRows.forEach((r, i) => check(r, SHOWS[i].id === prefs.show)); } },
        h('span.pk-on'), h('span.pk-n', x.name));
        check(row, prefs.show === x.id);
        return row;
      });
      const guides = h('button.pk-o', { type: 'button', title: 'Safe areas and reserved regions (G)', attrs: { role: 'menuitemcheckbox' },
        onclick: () => { toggleGuides(); check(guides, Boolean(prefs.guides)); } },
      h('span.pk-on'), h('span.pk-n', 'Guides'), h('small', 'Safe areas and reserved regions'));
      check(guides, Boolean(prefs.guides));
      const more = [...tools, ...(replay.hidden ? [] : [{ label: 'Replay entry', on: () => replay.click() }])];
      return h('div.pk-list.ly-viewmenu', { attrs: { role: 'group', 'aria-label': 'View' } },
        h('div.pk-g', 'Each frame shows'), showRows,
        h('div.pk-g', 'On the drawings'), guides,
        more.length ? [h('div.pk-g', 'More'), more.map((t) => h('button.pk-o', { type: 'button', onclick: () => { close(); t.on(); } }, h('span.pk-on'), h('span.pk-n', t.label)))] : null);
    }, { align: 'start', cls: 'pk-pop', minWidth: 240 });
  }

  /** The pages on the canvas: every page, or only the ones picked. */
  function pagesMenu() {
    popover(pageBtn, () => {
      const rowsEl = [];
      const shownIds = () => new Set(shownPages().map((p) => p.id));
      const paint = () => {
        const ids = shownIds();
        everyRow.classList.toggle('on', !prefs.pages);
        everyRow.setAttribute('aria-checked', String(!prefs.pages));
        clear(everyRow.querySelector('.pk-on'), !prefs.pages ? icon('ok') : null);
        rowsEl.forEach(({ row, p }) => {
          const on = ids.has(p.id);
          row.classList.toggle('on', on);
          row.setAttribute('aria-checked', String(on));
          clear(row.querySelector('.pk-on'), on ? icon('ok') : null);
          const n = on ? 0 : pinned((c) => p.screens.some((x) => x.id === c.on.ref)).length;
          clear(row.querySelector('.ly-rowcnt'), countTag(n, `${words(n)} on ${p.name}, not on the canvas`));
        });
      };
      const everyRow = h('button.pk-o', { type: 'button', attrs: { role: 'menuitemcheckbox' }, onclick: () => { prefs.pages = null; paint(); changed(); } },
        h('span.pk-on'), h('span.pk-n', 'Every page'));
      const list = h('div.pk-list', { attrs: { role: 'group', 'aria-label': 'Pages on the canvas' } },
        h('div.pk-g', 'On the canvas'),
        everyRow,
        data.pages.map((p, i) => {
          const row = h('button.pk-o', {
            type: 'button', attrs: { role: 'menuitemcheckbox' },
            onclick: () => {
              const now = prefs.pages ? new Set(prefs.pages) : new Set();
              if (!prefs.pages) now.add(p.id); // from every page, picking one shows only it
              else if (now.has(p.id)) { if (now.size > 1) now.delete(p.id); } else now.add(p.id);
              prefs.pages = now.size === data.pages.length ? null : now;
              paint();
              changed();
            },
          }, h('span.pk-on'), h('span.pk-n', h('i.ly-lnum', String(i + 1)), p.name, h('span.ly-rowcnt')), p.states.length > 1 ? h('small', plural(p.states.length, 'state')) : null);
          rowsEl.push({ row, p });
          return row;
        }));
      paint();
      return list;
    }, { align: 'start', cls: 'pk-pop', minWidth: 260 });
  }

  function setShow(id) {
    if (prefs.show === id) return;
    prefs.show = id;
    changed();
  }

  function toggleGuides() {
    prefs.guides = !prefs.guides;
    changed();
  }

  /** Something about what is on show changed: draw again, keep the selection where it still is. */
  function changed({ refit: again = true } = {}) {
    if (!data) return;
    if (sel && !columns().some((c) => c.target === sel.target && c.state === sel.state)) {
      const col = columns().find((c) => c.target === sel.target);
      setSel(col ? { ...sel, state: col.state } : null);
    }
    if (sel && !screensOnShow().has(sel.screen)) setSel(null);
    update(data, { refit: again });
  }

  // ---------- the column heads: each device, its pose, and playing every pose ----------
  const player = createPosePlayer({
    onStep() {
      const t = devices().find((x) => x.id === playing);
      if (!t || !el.isConnected) return false;
      const now = poseOf(t);
      setPose(t.id, nextPose(t.id, now === EVERY ? t.defaultState : now, 1), { fromPlay: true });
      return true;
    },
    onChange(on) { if (!on) playing = null; paintHeads(); },
  });

  function togglePlay(t) {
    if (player.playing && playing === t.id) { player.stop(); return; }
    player.stop();
    playing = t.id;
    player.start(t.poses.length);
  }

  /** Comments on a device in poses not on show, on the screens that are: each pose, with how many. */
  function elsewhere(t) {
    const onShow = screensOnShow();
    const poses = posesShown(t);
    const by = new Map();
    for (const c of pinned((x) => x.pin.target === t.id && onShow.has(x.on.ref) && !poses.includes(x.pin.state))) by.set(c.pin.state, (by.get(c.pin.state) ?? 0) + 1);
    return [...by].map(([pose, n]) => ({ pose, n }));
  }

  /** Shows a device in a pose, and the first page with a comment there. */
  function goToPose(t, pose) {
    setPose(t.id, pose);
    const onShow = screensOnShow();
    const hit = pinned((c) => c.pin.target === t.id && c.pin.state === pose && onShow.has(c.on.ref))[0];
    const page = hit && data.pages.find((p) => p.screens.some((s) => s.id === hit.on.ref));
    if (page) reveal(page.id);
  }

  function paintHeads() {
    const cols = columns();
    const list = devices();
    clear(heads, cols.map((col) => {
      const t = list.find((x) => x.id === col.target);
      const pose = poseOf(t);
      const onShow = screensOnShow();
      const hereCount = (p) => pinned((c) => c.pin.target === t.id && c.pin.state === p && onShow.has(c.on.ref)).length;
      const options = [
        ...(t.shipped.length > 1 ? [{ id: EVERY, name: 'Every pose it ships in', hint: plural(t.shipped.length, 'pose') }] : []),
        ...t.poses.map((p) => {
          const n = hereCount(p.id);
          return { id: p.id, name: shortLabel(t.id, p.id), hint: [t.shipped.includes(p.id) ? 'Ships in this feature' : null, n ? words(n) : null].filter(Boolean).join(' · ') || undefined };
        }),
      ];
      const on = playing === t.id && player.playing;
      const away = col.first ? elsewhere(t) : [];
      return h('div.ly-col', { data: { col: col.id } },
        h('b', { title: col.device }, col.device),
        col.first
          ? h('div.ly-colc',
            picker(`pose:${t.id}`, `Pose of ${t.name}`, options, pose, (id) => setPose(t.id, id), { cls: 'ly-posepk' }),
            t.poses.length > 1 ? h('button.icon-btn.ly-play', {
              type: 'button', class: { on }, attrs: { 'aria-pressed': String(on), 'aria-label': on ? `Stop playing the poses of ${t.name}` : `Play every pose of ${t.name}` },
              title: on ? 'Stop' : 'Play every pose', onclick: () => togglePlay(t),
            }, icon(on ? 'stop' : 'play')) : null)
          : null,
        col.every ? h('em.ly-colsub', col.label) : null,
        away.length ? h('div.ly-away', away.slice(0, 2).map(({ pose: p, n }) => h('button.lk.ly-awayb', {
          type: 'button', title: `Show ${t.name} in ${shortLabel(t.id, p)}`, onclick: () => goToPose(t, p),
        }, icon('doc'), `${words(n)} in ${shortLabel(t.id, p)}`)), away.length > 2 ? h('span', `and ${away.length - 2} more poses`) : null) : null);
    }));
  }

  /** A device takes another pose. In one pose, its frames fold and turn in place. */
  function setPose(targetId, pose, { fromPlay = false } = {}) {
    if (!fromPlay) player.stop();
    const t = devices().find((x) => x.id === targetId);
    if (!t) return;
    const was = poseOf(t);
    prefs.pose.set(targetId, pose);
    const now = poseOf(t);
    if (now === was) return;
    if (sel?.target === targetId && now !== EVERY) setSel({ ...sel, state: now });
    else if (sel?.target === targetId && !t.shipped.includes(sel.state)) setSel({ ...sel, state: t.defaultState });
    if (was !== EVERY && now !== EVERY && prefs.show === 'device' && shownDevices().some((x) => x.id === targetId)) {
      // in place: every frame of this device folds and turns to the new pose
      const col = columns().find((c) => c.id === targetId);
      for (const [, row] of rows) {
        for (const sub of row.subs) {
          const cell = sub.cells.get(targetId);
          if (!cell) continue;
          cell.dataset.state = now;
          const host = cell.querySelector('.ly-fw > .lx-frame');
          if (host) morphFrame(host, data.layout, sub.screen, targetId, now, { guides: prefs.guides, poseGuides: false });
          paintCaption(cell, sub.screen, col);
        }
        row.sig = signature(row.page, row.subs.map((s) => s.screen));
      }
      paintHeads();
      size();
      refit();
      markSelection();
      settleRings();
      return;
    }
    update(data);
  }

  /** A page shows another of its states, or every state. */
  function setState(pageId, screenId) {
    prefs.state.set(pageId, screenId);
    const page = data.pages.find((p) => p.id === pageId);
    if (screenId !== EVERY && sel && page?.screens.some((s) => s.id === sel.screen)) setSel({ ...sel, screen: screenId });
    update(data, { refit: false });
  }

  // ---------- one row, one cell ----------
  function paintCaption(cell, screen, col) {
    const res = wireForPose(data.layout, screen, col.target, col.state);
    const built = builtOf(data.files, screen.id, col);
    const same = res.sameAs ? column(res.sameAs) : null;
    const note = prefs.show === 'shot' ? ''
      : res.unused ? 'The outer display is off while open'
        : !res.wire ? 'Not drawn in this pose'
          : res.adapted && same ? `Adapted from ${same.name}`
            : wireNote({ raw: res.raw, sameAs: same, under: res.under }, column(col));
    cell.classList.toggle('undrawn', !res.wire && !res.unused);
    cell.setAttribute('aria-label', `${screen.name} on ${col.device} (${col.label}). Select it${built.shot ? ', with the built app' : ''}`);
    clear(cell.querySelector('.ly-cap'),
      prefs.show !== 'shot' && customLayout(data.layout, screen.id, col.target, col.state) ? h('span', 'Custom layout') : null,
      note ? h(`span${res.raw?.over ? '.ly-capover' : ''}`, { title: note }, note) : null);
  }

  const device = (screen, col) => {
    const host = h('div.lx-frame.ly-dev', { style: { fontSize: `${em}px` }, attrs: { 'aria-hidden': 'true' } });
    // Guides show only when Guides is on, also in a pose whose device kit would draw them by itself.
    morphFrame(host, data.layout, screen, col.target, col.state, { guides: prefs.guides, poseGuides: false });
    return h('div.ly-fw', host);
  };
  const flat = (screen, col) => h('div.ly-fw.ly-fwflat', flatFrame(data.layout, screen, col.target, col.state, em, { guides: prefs.guides, poseGuides: false }));

  /** What one frame shows: the drawing as a device, flat, or both; the built app beside it, or alone. */
  function figure(screen, col) {
    switch (prefs.show) {
      case 'flat': return flat(screen, col);
      case 'both': return h('div.ly-pair', device(screen, col), flat(screen, col));
      case 'built': return h('div.ly-pair', device(screen, col), shot(screen, col));
      case 'shot': return shot(screen, col);
      default: return device(screen, col);
    }
  }

  function shot(screen, col) {
    const { shot: path } = builtOf(data.files, screen.id, col);
    if (!path) return h('div.ly-noshot', h('span', 'Not built yet'), h('small', 'A review after a build takes this screenshot.'));
    const img = h('img.ly-shot', { src: fileUrl(ctx.state.get(), path), alt: `The built app: ${screen.name} on ${col.device} (${col.label})`, draggable: false });
    img.addEventListener('error', () => img.replaceWith(h('div.ly-noshot', h('span', 'The screenshot could not be read.'), h('small', path))));
    return img;
  }

  function cell(screen, col) {
    const fig = figure(screen, col);
    const c = h('div.ly-cell', {
      data: { screen: screen.id, target: col.target, state: col.state, col: col.id },
      attrs: { role: 'button', tabindex: '-1' },
    }, fig, h('p.ly-cap'), scrub(screen, col, fig));
    paintCaption(c, screen, col);
    return c;
  }

  // PL-195: a frame whose parts move as the content scrolls has a Scroll control under it. Dragging it, or the
  // wheel over the selected frame, scrolls the device and plays each behavior.
  function scrub(screen, col, fig) {
    if (prefs.show === 'shot') return null;
    const list = behaviorsOf(wireForPose(data.layout, screen, col.target, col.state).wire);
    if (!list.length) return null;
    const max = scrollRange(list);
    const input = h('input.ly-scrubr', {
      type: 'range', min: 0, max, step: 1, value: 0,
      attrs: { 'aria-label': `Scroll ${screen.name} on ${col.device} (${col.label})`, 'aria-valuetext': '0 points scrolled' },
      oninput: () => to(input.valueAsNumber),
    });
    const to = (y) => {
      const at = scrollFrame(fig, Math.min(max, y));
      input.value = String(at);
      input.setAttribute('aria-valuetext', `${at} points scrolled`);
    };
    fig.addEventListener('wheel', (e) => {
      if (e.ctrlKey || e.metaKey || !sel || keyOf(sel) !== keyOf({ screen: screen.id, target: col.target, state: col.state })) return;
      e.preventDefault();
      to(Number(input.value) + e.deltaY * pointsPerPixel(fig));
    }, { passive: false });
    const hold = (e) => e.stopPropagation();
    return h('label.ly-scrub', { onclick: hold, onkeydown: hold, title: 'Scroll the device to play how its parts move' },
      h('span', 'Scroll'), input);
  }

  function stateSeg(page, screens) {
    if (page.states.length < 2) return null;
    const all = everyState(page);
    const showing = new Set(screens.map((s) => s.id));
    return h('div.seg.ly-pstates', { attrs: { role: 'radiogroup', 'aria-label': `State of ${page.name}` } },
      page.states.map((s) => {
        const on = !all && s.id === screens[0].id;
        const n = showing.has(s.id) ? 0 : pinned((c) => c.on.ref === s.id).length;
        return h('button', {
          type: 'button', class: { on }, attrs: { role: 'radio', 'aria-checked': String(on) },
          title: s.screen.name, onclick: () => setState(page.id, s.id),
        }, s.label, countTag(n, `${words(n)} on this state`));
      }),
      h('button', { type: 'button', class: { on: all }, attrs: { role: 'radio', 'aria-checked': String(all) }, title: 'Every state of this page, one under another', onclick: () => setState(page.id, EVERY) }, 'Every state'));
  }

  function row(page, screens, n) {
    const all = everyState(page);
    const web = addresses();
    // the page's name on one line and its states on the next, so picking a state never moves the name
    const head = h('div.ly-rh',
      h('div.ly-rt',
        h('span.ly-pnum', String(n)),
        h('h3.ly-rn', { attrs: { tabindex: '-1' } }, page.name),
        web ? h('code', all ? page.path : screens[0].route) : null),
      stateSeg(page, screens));
    const subs = screens.map((screen) => ({ screen, cells: new Map(columns().map((col) => [col.id, cell(screen, col)])) }));
    const label = (screen) => page.states.find((s) => s.id === screen.id)?.label ?? screen.name;
    const r = h('section.ly-row.wait', { data: { page: page.id }, attrs: { 'aria-label': page.name } }, head,
      subs.map((sub) => [
        all ? h('p.ly-sub', h('b', label(sub.screen)), web ? h('code', sub.screen.route) : null) : null,
        h('div.ly-cells', [...sub.cells.values()])]));
    return { el: r, page, subs };
  }

  const signature = (page, screens) => JSON.stringify([
    screens, page.states.map((s) => [s.id, s.label, pinned((c) => c.on.ref === s.id).length]), everyState(page),
    columns().map((c) => [c.id, c.state, screens.map((s) => builtOf(data.files, s.id, c).shot)]),
    addresses(),
    screens.flatMap((screen) => screen.states.map((s) => s.screen?.over)).filter(Boolean).map((id) => data.layout.screens.find((x) => x.id === id)),
    data.layout.parts.length, data.layout.studio?.edits, data.layout.studio?.components, data.layout.studio?.library,
    data.layout.libraryKit, data.layout.appComponents, data.layout.componentKit, prefs.show, prefs.guides,
  ]);

  // ---------- arriving: frames float in as their row first comes into view ----------
  const seen = new IntersectionObserver((entries) => {
    let n = 0;
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      seen.unobserve(e.target);
      e.target.classList.remove('wait');
      if (reducedMotion()) continue;
      const parts = [e.target.querySelector('.ly-rh'), ...e.target.querySelectorAll('.ly-cell')];
      parts.forEach((p, i) => p.animate(
        [{ opacity: 0, transform: 'translateY(26px) scale(.94)', filter: 'blur(9px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }],
        { duration: arrive.T * 1000, easing: arrive.css, delay: Math.min(n * 70 + i * 45, 560), fill: 'backwards' }));
      n += 1;
    }
  }, { root: scroll, rootMargin: '0px 0px 80px 0px' });

  // ---------- keeping it current ----------
  function update(next, { refit: again = true } = {}) {
    const first = !data;
    data = next;
    if (sel && !data.layout.screens.some((s) => s.id === sel.screen)) setSel(null);
    if (prefs.pages) prefs.pages = new Set([...prefs.pages].filter((id) => data.pages.some((p) => p.id === id)));
    if (prefs.pages && !prefs.pages.size) prefs.pages = null;
    const pages = shownPages();
    const want = pages.map((page, i) => {
      const screens = screensOf(page);
      const sig = signature(page, screens) + (i + 1);
      let r = rows.get(page.id);
      if (!r || r.sig !== sig) {
        const previous = r ? libraryEntryKeys(r.el) : undefined;
        const made = row(page, screens, data.pages.indexOf(page) + 1);
        made.sig = sig;
        if (r?.el.isConnected) {
          r.el.replaceWith(made.el);
          made.el.classList.remove('wait');
          if (JSON.stringify(r.subs.map((s) => s.screen.id)) !== JSON.stringify(screens.map((s) => s.id)) && !reducedMotion()) {
            for (const sub of made.subs) for (const c of sub.cells.values()) c.animate([{ opacity: 0, filter: 'blur(8px)', transform: 'scale(.97)' }, { opacity: 1, filter: 'blur(0)', transform: 'none' }], { duration: 420, easing: arrive.css });
          }
          playLibraryEntries(made.el, previous);
        }
        rows.set(page.id, made);
        r = made;
      }
      return r;
    });
    for (const [id, r] of [...rows]) if (!pages.some((p) => p.id === id)) { r.el.remove(); rows.delete(id); }
    want.forEach((r, i) => { if (body.children[i] !== r.el) body.insertBefore(r.el, body.children[i] ?? null); });
    for (const r of want) if (r.el.classList.contains('wait')) { seen.unobserve(r.el); seen.observe(r.el); }
    paintBar();
    paintHeads();
    paintEnd();
    if (first || again) refit();
    size();
    rove();
    markSelection();
    outside.update(data);
    replay.hidden = !libraryEntryKeys(body).size;
    onUpdate?.();
  }

  function paintEnd() {
    const n = data.pages.length, states = data.layout.screens.length, on = shownPages().length;
    end.hidden = !n;
    clear(end,
      on < n
        ? [h('span', `${on} of ${plural(n, 'page')} are on the canvas.`), h('button.btn.sm.quiet', { type: 'button', onclick: () => { prefs.pages = null; changed(); } }, 'Show every page')]
        : h('span', `That is every page: ${plural(n, 'page')}${states > n ? `, ${plural(states, 'state')} in all` : ''}.`),
      onEnd ? h('button.btn.sm', { type: 'button', onclick: onEnd }, 'Read the spec') : null);
  }

  // ---------- scale ----------
  const narrow = () => el.clientWidth > 0 && el.clientWidth < NARROW;
  function fitted() {
    const width = scroll.clientWidth, height = scroll.clientHeight;
    const cols = columns();
    if (!width || !cols.length) return 8;
    const sizes = cols.map(sizeOf);
    const across = (width - PAD * 2 - GAP * (sizes.length - 1)) / sizes.reduce((a, s) => a + s.w, 0);
    const tallest = Math.max(...sizes.map((s) => s.h));
    let fit;
    if (narrow()) {
      // On a phone, fitting every device across leaves a strip too small to read. A page fills the height under the
      // device heads instead, and the canvas pans sideways to the rest; a device narrow enough fills the width.
      fit = Math.max(across, (height - heads.offsetHeight - 92) / tallest);
    } else {
      fit = Math.min(across, Math.max(MIN_EM, (height - 150) / tallest) * 1.25);
    }
    return Math.max(MIN_EM, Math.min(fit, 14));
  }

  function size() {
    if (!data) return;
    const cols = columns();
    const widths = cols.map((c) => Math.max(sizeOf(c).w * em, COL_MIN));
    const template = widths.map((w) => `${w.toFixed(1)}px`).join(' ');
    sheet.style.setProperty('--ly-cols', template);
    sheet.style.setProperty('--ly-gap', `${GAP}px`);
    sheet.style.setProperty('--ly-pad', `${PAD}px`);
    sheet.style.setProperty('--ly-em', `${em}px`);
    sheet.style.setProperty('--ly-width', `${(widths.reduce((a, w) => a + w, 0) + GAP * (cols.length - 1) + PAD * 2).toFixed(0)}px`);
    for (const f of body.querySelectorAll('.lx-frame, .lx-flat')) f.style.fontSize = `${em}px`;
    for (const c of body.querySelectorAll('.ly-cell')) {
      let d = { w: 23, h: 47 };
      try { d = DV.size(c.dataset.target, c.dataset.state); } catch { /* an unknown device keeps a phone's size */ }
      for (const img of c.querySelectorAll('.ly-shot, .ly-noshot')) { img.style.height = `${(d.h * em * 0.955).toFixed(1)}px`; img.style.maxWidth = `${(d.w * em).toFixed(1)}px`; }
    }
    pct.textContent = `${Math.round((em / PT) * 100)}%`;
    out.disabled = em <= MIN_EM + 0.01;
    inn.disabled = em >= MAX_EM - 0.01;
  }

  function refit() {
    if (!data) return;
    const next = Math.max(MIN_EM, Math.min(fitted() * prefs.zoom, MAX_EM));
    if (Math.abs(next - em) < 0.02) return;
    em = next;
    size();
    settleRings();
  }

  /** Zooms about a point of the view (the middle by default). */
  function setZoom(next, at = null, { animate = true } = {}) {
    if (!data) return;
    const fit = fitted();
    const to = Math.max(MIN_EM, Math.min(fit * next, MAX_EM));
    prefs.zoom = Math.abs(to / fit - 1) < 0.04 ? 1 : to / fit;
    const target = fit * prefs.zoom;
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
    settleRings();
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
      setZoom(prefs.zoom * Math.exp(-wheelBy * 0.0022), wheelAt, { animate: false });
      wheelBy = 0;
    });
  }, { passive: false });

  // ---------- pinch to zoom (two fingers on touch screens) ----------
  let pinch = null, pinchRaf = 0, pinchEndAt = 0;
  const touchSpan = (t) => {
    const r = scroll.getBoundingClientRect();
    const a = t[0], b = t[1];
    return { dist: Math.max(1, Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY)), x: (a.clientX + b.clientX) / 2 - r.left, y: (a.clientY + b.clientY) / 2 - r.top };
  };
  scroll.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 2) return;
    e.preventDefault();
    const s = touchSpan(e.touches);
    pinch = { dist: s.dist, zoom: prefs.zoom, lastX: s.x, lastY: s.y, cur: s };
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
    if (e.pointerType !== 'mouse' || e.button !== 0 || e.target.closest('button, a, input, .seg, .pk')) return;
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

  // ---------- selecting, and moving by keyboard ----------
  const selOf = (c) => ({ screen: c.dataset.screen, target: c.dataset.target, state: c.dataset.state });
  const cellOf = (s) => (s ? body.querySelector(`.ly-cell[data-screen="${CSS.escape(s.screen)}"][data-target="${CSS.escape(s.target)}"][data-state="${CSS.escape(s.state)}"]`) : null);

  function setSel(next, { notify = true } = {}) {
    const was = sel ? keyOf(sel) : null;
    sel = next;
    if (sel) current = keyOf(sel);
    if (notify && (sel ? keyOf(sel) : null) !== was) onSelect?.(sel);
  }

  function markSelection() {
    for (const c of body.querySelectorAll('.ly-cell.on')) c.classList.remove('on');
    const c = cellOf(sel);
    c?.classList.add('on');
    c?.setAttribute('aria-pressed', 'true');
    markIssue();
    placeRings();
  }

  /** Scrolls a frame into view below the device heads and its page's heading, which sticks under them; the heading sits
   * in its own place above the frame whenever the heading and the top half of the view are enough. */
  function bring(c) {
    const row = c.closest('.ly-row');
    const head = row?.querySelector('.ly-rh');
    const view = scroll.getBoundingClientRect();
    const box = c.getBoundingClientRect();
    const top = view.top + heads.offsetHeight + 8;
    const below = top + (head?.offsetHeight ?? 0); // a stuck heading covers this much of the view
    // where the heading sits unstuck: the top of its row, past the row's padding and the heading's own top margin
    const from = head ? Math.min(row.getBoundingClientRect().top + parseFloat(getComputedStyle(row).paddingTop) + parseFloat(getComputedStyle(head).marginTop), box.top) : box.top;
    let dy = 0;
    if (box.top < below || box.bottom > view.bottom - 8) dy = box.top - from <= (view.bottom - top) / 2 ? from - top : box.top - below;
    let dx = 0;
    if (box.left < view.left + 8) dx = box.left - view.left - 8;
    else if (box.right > view.right - 8) dx = Math.min(box.right - view.right + 8, box.left - view.left - 8);
    if (dx || dy) scroll.scrollBy({ left: dx, top: dy, behavior: reducedMotion() ? 'auto' : 'smooth' });
  }

  /** Selects a frame, bringing it on show first: its page, in that state, and its device, in that pose. */
  function select(next, { scrollTo = true, take = false, notify = true } = {}) {
    if (!next) { setSel(null, { notify }); markSelection(); return; }
    const page = data.pages.find((p) => p.screens.some((s) => s.id === next.screen));
    if (!page) return;
    let changedAny = false;
    if (prefs.pages && !prefs.pages.has(page.id)) { prefs.pages = new Set([...prefs.pages, page.id]); changedAny = true; }
    if (!screensOf(page).some((s) => s.id === next.screen)) { prefs.state.set(page.id, next.screen); changedAny = true; }
    const t = devices().find((x) => x.id === next.target);
    if (!t) return;
    if (!shownDevices().some((x) => x.id === t.id)) { prefs.shown = new Set([...shownDevices().map((x) => x.id), t.id]); changedAny = true; }
    if (!columns().some((c) => c.target === next.target && c.state === next.state)) {
      const known = t.poses.some((p) => p.id === next.state);
      prefs.pose.set(t.id, known ? next.state : t.defaultState);
      next = { ...next, state: known ? next.state : t.defaultState };
      changedAny = true;
    }
    setSel(next, { notify });
    if (changedAny) update(data); else markSelection();
    rove();
    const c = cellOf(sel);
    if (take) c?.focus({ preventScroll: true });
    if (scrollTo && c) bring(c);
    settleRings();
  }

  function rove() {
    const cells = [...body.querySelectorAll('.ly-cell')];
    const on = cells.find((c) => keyOf(selOf(c)) === current) ?? cells[0];
    for (const c of cells) c.tabIndex = c === on ? 0 : -1;
  }

  body.addEventListener('click', (e) => {
    if (performance.now() - pinchEndAt < 250 || dragged || el.closest('.cp-on')) return;
    if (e.target.closest('.seg, button, a')) return;
    const c = e.target.closest('.ly-cell');
    if (!c) return;
    const at = selOf(c);
    const part = e.target.closest('[data-part]')?.dataset.part;
    // the first click selects the frame; a click on a part of the selected frame keeps that part lit
    if (sel && keyOf(sel) === keyOf(at)) { if (part) onPart?.(part); return; }
    select(at, { scrollTo: false });
  });
  body.addEventListener('focusin', (e) => {
    const c = e.target.closest('.ly-cell');
    if (c) { current = keyOf(selOf(c)); rove(); }
  });
  body.addEventListener('keydown', (e) => {
    const c = e.target.closest('.ly-cell');
    if (!c) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!e.ctrlKey && !e.metaKey) select(selOf(c), { scrollTo: false });
      return;
    }
    const move = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
    if (!move) return;
    e.preventDefault();
    const lines = [...body.querySelectorAll('.ly-cells')];
    const r = lines.indexOf(c.closest('.ly-cells'));
    const x = [...c.closest('.ly-cells').children].indexOf(c);
    const there = [...lines[Math.max(0, Math.min(lines.length - 1, r + move[0]))].children];
    const to = there[Math.max(0, Math.min(there.length - 1, x + move[1]))];
    if (!to) return;
    current = keyOf(selOf(to));
    rove();
    to.focus({ preventScroll: true });
    bring(to);
  });

  // hovering a part of the selected frame lights its row in the right pane
  body.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch' || !sel) return;
    const c = e.target.closest('.ly-cell.on');
    onHover?.(c ? e.target.closest('[data-part]')?.dataset.part ?? null : null);
  });
  body.addEventListener('pointerleave', () => onHover?.(null));

  // ---------- a part, and an issue, on the selected frame ----------
  function placeRings() {
    const c = cellOf(sel);
    const base = sheet.getBoundingClientRect();
    const found = lit && c ? [...c.querySelectorAll(`.ly-fw [data-part="${CSS.escape(lit)}"]`)] : [];
    const boxes = [];
    for (const node of found) {
      let { left, top, right, bottom } = node.getBoundingClientRect();
      const clip = node.closest('.dv-region')?.getBoundingClientRect();
      if (clip) { left = Math.max(left, clip.left); top = Math.max(top, clip.top); right = Math.min(right, clip.right); bottom = Math.min(bottom, clip.bottom); }
      if (right - left < 1 || bottom - top < 1) continue;
      boxes.push({ x: left - base.left - 3, y: top - base.top - 3, w: right - left + 6, h: bottom - top + 6 });
    }
    while (rings.children.length < boxes.length) rings.append(h('i.ly-ring'));
    [...rings.children].forEach((ring, i) => {
      const b = boxes[i];
      if (!b) { ring.classList.remove('on'); return; }
      const fresh = !ring.classList.contains('on');
      if (fresh) ring.style.transition = 'none';
      Object.assign(ring.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px` });
      if (fresh) { void ring.offsetWidth; ring.style.transition = ''; }
      ring.classList.add('on');
    });
  }
  let settling = 0;
  function settleRings() {
    for (const r of rings.children) r.classList.remove('on');
    clearTimeout(settling);
    settling = setTimeout(placeRings, reducedMotion() ? 0 : 480);
  }

  function markIssue() {
    for (const node of body.querySelectorAll('.lc-marked')) node.classList.remove('lc-marked');
    if (!issue?.part || !sel || issue.screen !== sel.screen) return;
    for (const node of cellOf(sel)?.querySelectorAll(`.ly-fw [data-part="${CSS.escape(issue.part)}"]`) ?? []) node.classList.add('lc-marked');
  }

  /**
   * Scrolls a page into view at the top, putting it on the canvas first when it was left off. `focus` moves the focus
   * to the page's name, so the next Tab goes on into that page, and the list it was picked from keeps no ring.
   */
  function reveal(pageId, { focus = false } = {}) {
    if (prefs.pages && !prefs.pages.has(pageId) && data.pages.some((p) => p.id === pageId)) {
      prefs.pages = new Set([...prefs.pages, pageId]);
      changed();
    }
    const r = rows.get(pageId)?.el;
    if (!r) return;
    scroll.scrollTo({ top: Math.max(0, r.offsetTop - heads.offsetHeight - 8), behavior: reducedMotion() ? 'auto' : 'smooth' });
    if (focus) r.querySelector('.ly-rn')?.focus({ preventScroll: true });
  }

  // ---------- keys ----------
  const shown = () => el.isConnected && !el.closest('[hidden]');
  offs.push(
    keys('g', () => shown() && toggleGuides()),
    keys('+', () => shown() && setZoom(prefs.zoom * STEP)),
    keys('=', () => shown() && setZoom(prefs.zoom * STEP)),
    keys('-', () => shown() && setZoom(prefs.zoom / STEP)),
    keys('0', () => shown() && setZoom(1)));

  const ro = new ResizeObserver(() => { refit(); onUpdate?.(); }); // a refit moves the frames, so the step re-reads the page in view
  ro.observe(scroll);
  // a page's heading sticks just under the device heads, however tall they grow, and focus scrolls a frame clear of both
  const headsRo = new ResizeObserver(() => scroll.style.setProperty('--ly-heads', `${heads.offsetHeight}px`));
  headsRo.observe(heads);

  return {
    el,
    bar,
    update,
    select,
    setPose,
    setState,
    get selected() { return sel; },
    get scroll() { return scroll; },
    cellOf,
    /** Whether a page is on the canvas. */
    isShown: (pageId) => shownPages().some((p) => p.id === pageId),
    /** Lights a part of the selected frame with a ring, or none. */
    light(partId) { lit = partId; placeRings(); },
    /** Shows an issue of the check: its frame selected, its part outlined, and its bar over the canvas. Null stops. */
    showIssue(next) {
      issue = next ? { screen: next.screen, part: next.part } : null;
      issueHold.hidden = !next;
      issueHold.replaceChildren(...(next?.bar ? [next.bar] : []));
      if (next) select({ screen: next.screen, target: next.target, state: next.state });
      markIssue();
    },
    reveal,
    /** The page the list marks: the selected frame's while it is whole in view, else the page at the top of the view. */
    pageInView() {
      const r = scroll.getBoundingClientRect(), box = cellOf(sel)?.getBoundingClientRect();
      const picked = box && { id: pageOf(data.pages, sel.screen)?.id, top: box.top, bottom: box.bottom };
      const tops = [...rows].map(([id, row]) => ({ id, top: row.el.offsetTop }));
      const view = { top: r.top + heads.offsetHeight, bottom: r.bottom };
      return markedPage(tops, scroll.scrollTop + heads.offsetHeight + 40, picked, view) ?? shownPages()[0]?.id ?? null;
    },
    stop: () => player.stop(),
    destroy() {
      player.stop();
      ro.disconnect();
      headsRo.disconnect();
      seen.disconnect();
      clearTimeout(settling);
      offs.forEach((off) => off());
    },
    enter: () => enter(bar, { y: -8 }),
  };
}
