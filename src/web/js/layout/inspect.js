// The right pane while a frame on the canvas is selected: its page and state, the device and pose it is in and how
// the slice adapts there, the scenarios of the spec it shows (in words), its named parts (lit on the drawing as the pointer passes),
// where it leads and how you get there, and the built app. Reading only: a drawing changes by comment.

import { DV } from '/kits/devices/devices.js';
import { behaviorsOf, describeBehavior } from '/core/behaviors.js';
import { libraryComponent, placement, screenComponents } from '/core/library.js';
import { sliceNumber } from '/core/record.js';
import { evidenceForPose, shellLabel } from '/core/grounding.js';
import { platformOf } from '/core/layout-studio.js';
import { arrangementFor, arrangementStale, mergeLayout } from '/core/layout-notes.js';
import { ApiError, request } from '../api.js';
import { disclosure, disclosureMark } from '../controls.js';
import { clear, dialog, enter, footingTag, h, icon, plural, toast } from '../ui.js';
import { jump } from './jump.js';
import { builtOf, fileUrl, gwt, partsOf, scenarioOf } from './model.js';
import { pageOf } from './pages.js';
import { poseSummary, shortLabel, wireForPose } from './poses.js';
import { adaptation, flatThumb } from './studio.js';
import { overKind } from './words.js';

const copySource = async (ref) => {
  try { await navigator.clipboard.writeText(ref); toast('Source location copied'); }
  catch { toast('Select the source location to copy it.', { quiet: true }); }
};

const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };

/**
 * createInspector({ ctx, right, cellOf(sel), onGo(screenId), onClear(), onLight(partId | null) })
 * → { paint(data, sel, { fresh }), hover(partId), pin(partId), unpin() → bool }
 */
export function createInspector({ ctx, right, cellOf, onGo, onClear, onLight }) {
  let data = null, sel = null;
  let hovered = null, pinned = null;
  const openScenarios = new Set();
  const openFolds = new Set();

  const lit = () => hovered ?? pinned;
  function mark() {
    for (const row of right.querySelectorAll('.ly-part')) {
      row.classList.toggle('lit', row.dataset.id === lit());
      row.classList.toggle('pinned', row.dataset.id === pinned);
      row.setAttribute('aria-pressed', String(row.dataset.id === pinned));
    }
    onLight(lit());
  }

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
    h('span.ly-pb', p.platform ? h('small', `Built with · ${p.platform.toUpperCase()} · `) : null, p.builtWith ?? 'Nothing says what builds this.'),
    data.layout.kitStatus ? h('small.ly-pb', data.layout.kitStatus) : null,
    drawnHere ? null : h('span.ly-pa', 'Not on screen in this pose'));
  }

  function scenarioRow(id) {
    const c = scenarioOf(data.view, data.index, id);
    const isOpen = openScenarios.has(id);
    const body = h('div.ly-scbody', { hidden: !isOpen });
    const fill = () => clear(body, gwt(c.s, 'sm'),
      h('div.ly-sclinks',
        h('button.lk', { type: 'button', onclick: () => jump(ctx.frame, 'spec', { scenario: id }) }, 'Read it in the spec'),
        c.slice === 2 ? h('span.tag', `waits in slice ${sliceNumber(data.view.record) + 1}`) : c.slice === null ? h('span.tag', 'not in this slice') : null));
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
    }, h('span', c.s.title), disclosureMark());
    return h('li.ly-sc', head, body);
  }

  /** A fold of the pane. It stays as the person left it however often the pane is drawn again. */
  const fold = (key, cls, summary, body) => disclosure({ key, cls, summary, body, open: openFolds.has(key), onToggle: (on) => (on ? openFolds.add(key) : openFolds.delete(key)) });

  function flows(e) {
    const name = (id) => data.layout.screens.find((s) => s.id === id)?.name ?? id;
    const to = (data.layout.flows ?? []).filter((f) => f.from === e.id);
    const from = (data.layout.flows ?? []).filter((f) => f.to === e.id);
    if (!to.length && !from.length) return null;
    const row = (f, other, lead) => h('li', h('button.ly-flow', { type: 'button', onclick: () => onGo(other) },
      h('span', f.action), h('b', lead === 'to' ? `to ${name(other)}` : `from ${name(other)}`)));
    return h('div.sec', { style: { '--d': 3 } },
      to.length ? [h('h4', 'From here'), h('ul.ly-flows', to.map((f) => row(f, f.to, 'to')))] : null,
      from.length ? [h('h4', { class: { second: to.length > 0 } }, 'How you get here'), h('ul.ly-flows', from.map((f) => row(f, f.from, 'from')))] : null);
  }

  function poseSection() {
    const sum = poseSummary(sel.target, sel.state);
    const sp = sum.safePt;
    const hasSafe = sp && (sp.t || sp.r || sp.b || sp.l);
    return h('div.sec.ly-pose-sec', { style: { '--d': 1 } },
      h('div.sec-k', h('span', sum.targetName)),
      h('h4', shortLabel(sel.target, sel.state)),
      h('p', `${sum.dim}${sum.cls ? `, ${sum.cls}` : ''}.`,
        sum.hinge && sum.hinge.status === 'partially open' ? [' Hinge at ', `${sum.hinge.angle.v}°`, h(`i.ly-srcg.${sum.hinge.angle.src}`, sum.hinge.angle.src)] : null),
      h('dl.kvl.ly-hw',
        sum.displays.map((d) => [h('dt', d.id[0].toUpperCase() + d.id.slice(1)), h('dd.mono', `${d.pt.w} × ${d.pt.h} ${d.unit || sum.unit}`, h(`i.ly-srcg.${d.src}`, d.src))]),
        hasSafe ? [h('dt', 'Safe area'), h('dd.mono', `t ${sp.t}, r ${sp.r}, b ${sp.b}, l ${sp.l} ${sum.unit}`, sum.safeSrc ? h(`i.ly-srcg.${sum.safeSrc}`, sum.safeSrc) : null)] : null,
        sum.fold?.width?.v ? [h('dt', 'Folding region'), h('dd.mono', `${sum.fold.width.v} ${sum.fold.width.unit} wide`, h(`i.ly-srcg.${sum.fold.width.src}`, sum.fold.width.src))] : null,
        sum.posture ? [h('dt', 'Posture'), h('dd.mono', sum.posture)] : null),
      sum.rules.length
        ? fold(`rules:${sel.target}`, 'ly-rules', `Platform rules (${sum.rules.length})`,
          h('ul.ly-ru', sum.rules.map((x) => h(`li.${x.src}`, x.t,
            x.src !== 'published' ? h(`i.ly-srcg.${x.src}`, x.src) : null,
            x.url ? h('a', { href: x.url, target: '_blank', rel: 'noopener' }, hostOf(x.url)) : null))))
        : null);
  }

  /** The screen and pose every version is shown in: "Profile / Web, laptop". */
  const poseWords = (e) => `${pageOf(data.pages, e.id)?.name ?? e.name} / ${poseSummary(sel.target, sel.state).targetName}, ${shortLabel(sel.target, sel.state)}`;

  /** The current drawing and each alternative side by side, in the pose that is selected. */
  const EARLIER = 'Drawn for an earlier drawing';

  /** An alternative as the agent drew it: the person's own arrangement edits are for the current drawing, not this one. */
  const alternative = (v) => {
    const merged = mergeLayout(data.layout, { screens: [v.screen], parts: v.parts });
    return merged.studio ? { ...merged, studio: { ...merged.studio, edits: [] } } : merged;
  };

  function compare(e, found, stale) {
    const figure = (label, layout, entry, name, why) => h('figure.ly-alt',
      h('h4', label), h('div.ly-altf', flatThumb(layout, entry, sel.target, sel.state, 260, 420)),
      h('figcaption', name ? h('b', name) : null, h('span', why)));
    dialog({
      title: 'Compare versions', sub: poseWords(e), wide: true, cls: 'ly-cmp',
      body: [stale ? h('p', h('span.tag', EARLIER), ' The screen changed after these were drawn. Ask again for alternatives of the drawing as it is now.') : null,
        h('div.ly-alts',
          figure('Current drawing', data.layout, e, null, 'As drawn now.'),
          found.versions.map((v, i) => figure(`Alternative ${String.fromCharCode(65 + i)}`, alternative(v), v.screen, v.name, v.why)))],
      actions: [{ label: 'Close', primary: true }],
    });
  }

  /** Asking an agent for other arrangements of this screen, and the versions it drew. The drawing stays as it is. */
  function arrangements(e) {
    const s = ctx.state.get();
    const found = arrangementFor(data.view.record, e.id);
    const runningHere = s.job?.state === 'running' && s.job.stage === 'arrange';
    const working = found?.state === 'working' && runningHere;
    const cannot = s.me?.seat === 'visitor' || s.job?.state === 'running' || Boolean(data.view.record.handoff);
    const url = `/api/projects/${encodeURIComponent(s.project.id)}/features/${encodeURIComponent(s.feature.id)}/arrange`;
    const ask = async () => {
      try {
        await request('POST', url, { screen: e.id, target: sel.target, state: sel.state });
        await ctx.actions.refreshFeature();
      } catch (error) { toast(error.message, { quiet: error instanceof ApiError && error.refused }); }
    };
    const stale = found?.state === 'ready' && arrangementStale(data.view.record, found);
    const words = working ? `An agent is drawing other arrangements of this screen. ${s.job.line && s.job.line !== 'Starting' ? s.job.line : ''}`.trim()
      : found?.state === 'ready' ? `${plural(found.versions.length, 'alternative')} to compare with the current drawing, on the same screen and pose.`
        : found?.state === 'failed' ? found.reply
          : found ? 'Stopped before it finished. Ask again when you are ready.'
            : 'Ask an agent for a few other ways to arrange this screen, and compare them with the current drawing. The drawing stays as it is.';
    return h('div.sec.ly-arr', { style: { '--d': 2 } },
      h('h4', 'Other arrangements'),
      stale ? h('p', h('span.tag', EARLIER)) : null,
      h('p', words),
      working ? null : h('div.ly-arract',
        found?.state === 'ready' ? h('button.btn.sm.pri', { type: 'button', onclick: () => compare(e, found, stale) }, 'Compare versions') : null,
        h('button.btn.sm', { type: 'button', disabled: cannot, onclick: ask }, found ? 'Ask again' : 'Ask for alternatives'),
        found ? h('button.btn.sm.quiet', { type: 'button', disabled: cannot, onclick: () => ctx.actions.applyOp('dropArrangements', e.id) }, 'Clear') : null));
  }

  // PL-195: what moves on this screen as it scrolls, as a builder needs it. The Scroll control under the frame plays it.
  function behaviors(wire) {
    const list = behaviorsOf(wire);
    if (!list.length) return null;
    const nameOf = (id) => data.layout.parts.find((p) => p.id === id)?.name
      ?? ({ nav: 'Navigation bar', tabs: 'Tab bar' })[id] ?? libraryComponent(id)?.title ?? id;
    return h('div.sec', { style: { '--d': 2 } },
      h('h4', 'Scroll and motion'),
      list.map((b) => {
        const d = describeBehavior(b);
        return h('dl.ly-bhv', { data: { part: b.part } },
          h('dt', `${nameOf(b.part)} · ${d.name}`),
          h('dd', h('b', 'Trigger '), d.trigger),
          h('dd', h('b', 'From '), d.start),
          h('dd', h('b', 'To '), d.end),
          h('dd', h('b', 'Distance '), d.distance));
      }),
      h('p', 'Drag Scroll under the frame, or scroll over the selected frame, to play it.'));
  }

  function paint(next, nextSel, { fresh = false } = {}) {
    data = next;
    const changedScreen = sel?.screen !== nextSel?.screen;
    sel = nextSel;
    const e = data.layout.screens.find((s) => s.id === sel.screen);
    if (!e) return;
    if (changedScreen) { pinned = hovered = null; openScenarios.clear(); if (e.scenarios.length === 1) openScenarios.add(e.scenarios[0]); }
    const page = pageOf(data.pages, e.id);
    const state = page?.states.find((s) => s.id === e.id);
    const { raw, under, wire } = wireForPose(data.layout, e, sel.target, sel.state);
    const pose = e.states.find(({ target, state }) => target === sel.target && state === sel.state);
    const { source: observed, available } = evidenceForPose(data.view.record.stage.ground, pose);
    const own = partsOf(data.layout, raw, platformOf(sel.target));
    const beneath = under ? partsOf(data.layout, wireForPose(data.layout, under, sel.target, sel.state).wire, platformOf(sel.target)).filter((p) => !own.some((o) => o.id === p.id)) : [];
    const built = builtOf(data.files, e.id, sel);
    const nBuilt = data.all.filter((c) => builtOf(data.files, e.id, c).shot).length;
    const scroll = right.scrollTop;
    right.classList.toggle('quiet', !fresh && !changedScreen);
    const selected = screenComponents(data.layout, e);
    const viewport = selected.length ? DV.viewport(sel.target, sel.state) : null;
    const frameEl = cellOf?.(sel);
    const drawn = new Set([...(frameEl?.querySelectorAll('.ly-fw [data-part]') ?? [])].map((n) => n.dataset.part));
    const here = (id) => !frameEl || !wire || drawn.has(id);
    clear(right,
      h('div.sec',
        h('div.ly-insh', h('div.sec-k', h('span', 'Page')),
          h('button.btn.quiet.sm.ly-whole', { type: 'button', title: 'Back to the whole layout (Esc)', onclick: onClear }, icon('back'), 'Whole layout')),
        h('h3', page?.name ?? e.name),
        platformOf(sel.target) === 'web'
          ? h('p.ly-path', h('code', e.route))
          : h('p.ly-path', { title: 'A review opens the built app at this link to take its screenshot.' }, h('span', 'Screenshot link '), h('code', e.route)),
        page && page.states.length > 1 ? h('p.ly-instate', h('b', 'State '), state?.label ?? e.name) : null,
        h('p', e.setup ? e.setup : 'Shown with the sample data as it is.'),
        raw?.over ? h('p', `${overKind(raw) === 'Alert' ? 'An' : 'A'} ${overKind(raw).toLowerCase()} over `, under ? h('button.lk', { type: 'button', onclick: () => onGo(under.id) }, under.name) : h('b', raw.over), '.') : null),
      selected.length ? h('div.sec', h('h4', 'Screen components'), h('ul.ly-notes', selected.map((id) => {
        const place = placement(id, sel.target, viewport.regions, data.layout.libraryKit);
        return h('li', h('span', h('b', libraryComponent(id).title), ` · ${place.caption}`));
      }))) : null,
      observed ? h('div.sec',
        h('h4', 'Existing screen evidence'),
        h('p', h('b', observed.name), ' ', footingTag(observed.footing)),
        observed.shell ? h('p', shellLabel(observed.shell)) : null,
        h('p', observed.layout),
        observed.ref ? [
          h('p.ly-path', h('code', observed.ref)),
          h('button.lk', { type: 'button', onclick: () => copySource(observed.ref) }, 'Copy source location'),
        ] : null,
        pose.shell_change ? h('p', h('b', 'Proposed change '), pose.shell_change) : null)
        : available ? h('div.sec', h('h4', 'Existing screen evidence'), h('p', 'No existing screen linked to this mock.')) : null,
      arrangements(e),
      poseSection(),
      adaptation(data.layout, e, sel.target, sel.state),
      behaviors(wire),
      h('div.sec', { style: { '--d': 2 } },
        h('h4', 'Scenarios drawn here'),
        e.scenarios.length
          ? h('ul.ly-scs', [...e.scenarios].sort((a, b) => (data.index.get(a)?.n ?? 999) - (data.index.get(b)?.n ?? 999)).map(scenarioRow))
          : h('p', 'No scenario of the spec is drawn on this screen.')),
      h('div.sec', { style: { '--d': 3 } },
        h('h4', own.length ? `${plural(own.length, 'part')} ${raw?.over ? `in the ${overKind(raw).toLowerCase()}` : 'on this screen'}` : 'Parts'),
        own.length ? h('div.ly-parts', own.map((p) => partRow(p, here(p.id)))) : h('p', wire ? 'No part on this screen has a name.' : 'Nothing is drawn in this pose.'),
        beneath.length ? fold(`beneath:${e.id}`, 'ly-beneath', `${plural(beneath.length, 'part')} underneath, from ${under.name}`, h('div.ly-parts', beneath.map((p) => partRow(p, here(p.id))))) : null),
      flows(e),
      h('div.sec', { style: { '--d': 4 } },
        h('h4', 'Built app'),
        built.shot
          ? [h('p', 'This frame has a screenshot of the built app. In Show above the canvas, choose Device and built app to see it beside the drawing.'),
            h('p.ly-path', h('code', built.shot)),
            built.compare ? h('a.lk', { href: fileUrl(ctx.state.get(), built.compare), target: '_blank', rel: 'noopener' }, 'Comparison sheet') : null]
          : nBuilt ? h('p', `${nBuilt} of ${plural(data.all.length, 'pose')} of this screen ${nBuilt === 1 ? 'has' : 'have'} a screenshot. A review takes them only in the poses the feature ships in.`)
            : [h('p', 'No screenshot of this screen yet. A build writes the code, and a review runs the app and captures each route in each pose the feature ships in.'),
              h('button.lk.ly-golink', { type: 'button', onclick: () => ctx.frame.go('backlog') }, 'Go to the backlog')]));
    right.scrollTop = fresh || changedScreen ? 0 : scroll;
    onLight(lit());
  }

  /** Brings a part's row into view inside the pane. Where the pane does not scroll by itself (narrow screens), the page stays put. */
  function showRow(id) {
    const row = right.querySelector(`.ly-part[data-id="${CSS.escape(id)}"]`);
    if (!row || right.scrollHeight <= right.clientHeight + 1) return;
    const pane = right.getBoundingClientRect(), box = row.getBoundingClientRect();
    const act = right.querySelector('.sec-act')?.offsetHeight ?? 0;
    if (box.top < pane.top) right.scrollBy({ top: box.top - pane.top - 8, behavior: 'smooth' });
    else if (box.bottom > pane.bottom - act) right.scrollBy({ top: box.bottom - pane.bottom + act + 8, behavior: 'smooth' });
  }

  return {
    paint,
    /** The pointer is over a part on the drawing: light its row. The pane keeps its place. */
    hover(id) {
      if (id === hovered) return;
      hovered = id;
      mark();
    },
    pin(id) {
      pinned = pinned === id ? null : id;
      mark();
      if (pinned) showRow(id);
    },
    unpin() {
      if (!pinned) return false;
      pinned = null;
      mark();
      return true;
    },
    reset() { pinned = hovered = null; sel = null; },
  };
}
