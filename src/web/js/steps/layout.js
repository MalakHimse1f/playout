// Layout: every page of the slice on the devices the project ships to, on one canvas, from the first page to the last.
// Left: the pages, in order. Center: the canvas: the devices on show, each in its pose, and each page in the state
// picked for it. Right: the whole layout, or the frame that is selected. A step of pages and their states: the spec's
// scenarios are named in words in the right pane, and pressing one selects the frame that shows it.
// Before there is a layout: what it needs, the run, and what went wrong.

import { DV } from '/kits/devices/devices.js';
import { conceptDecisionsCurrent } from '/core/record.js';
import { libraryKit } from '/core/library.js';
import { kitLabel } from '/core/kit-checks.js';
import { layoutComments } from '../comments/steps.js';
import { createCanvas } from '../layout/canvas.js';
import { createInspector } from '../layout/inspect.js';
import { takeJump } from '../layout/jump.js';
import { blankFrame, builtOf, columns, scenarioIndex, sizeOf } from '../layout/model.js';
import { platformOf } from '/core/layout-studio.js';
import { pagesOf, scenarioPlaces } from '../layout/pages.js';
import { issueBar, layoutCheck, takeCheckFocus } from '../layout/check.js';
import { asksPane, layoutThreads, sendToAgent } from '../layout/asks.js';
import { infoCard, infoCardDisclosure } from '../layout/info-card.js';
import { layoutDeviceSwitches } from '../targets/picker.js';
import { byException, readyWords } from '../layout/words.js';
import { clear, dialog, enter, h, icon, keys, leave, modKey, plural, reducedMotion, swap } from '../ui.js';
import { openComponentLibrary } from '../views/library.js';
import { agentsLine } from './common.js';

// What is on show, per feature, for as long as the page lives: the devices, their poses, each page's state.
const memory = new Map();

const NEEDS = [
  { id: 'facts', label: 'The facts are confirmed', step: 'decide', fix: 'Confirm them in Decide' },
  { id: 'open', label: 'Every decision is chosen', step: 'decide', fix: 'Choose in Decide' },
  { id: 'allowance', label: 'The choices fit the allowance', step: 'scope', fix: 'Cut in Scope' },
];

const line = (view, id) => view?.ready.find((l) => l.id === id) ?? null;
const needsMet = (view) => Boolean(view?.has.decisions) && NEEDS.every((n) => line(view, n.id)?.pass !== false);
const running = (job) => job?.state === 'running' && job.stage === 'layout';
const broke = (job) => Boolean(job) && ['failed', 'stopped'].includes(job.state) && job.stage === 'layout';

export default {
  id: 'layout',
  label: 'Layout',

  status(view, state) {
    if (running(state?.job)) return 'running';
    if (!view) return 'empty';
    if (view.record.stage.layout) return line(view, 'layout')?.pass === false ? 'needs you' : 'done';
    return needsMet(view) ? 'ready' : 'empty';
  },

  mount(ctx) {
    const { left, center, right, state, actions, frame } = ctx;
    const prefs = memory.get(frame.featureId) ?? { shown: null, pages: null, pose: new Map(), show: 'device', guides: false, state: new Map(), zoom: 1 };
    memory.set(frame.featureId, prefs);
    let canvas = null, inspector = null, data = null, mode = null;
    let leftKey = '', rightKey = '', bannerKey = '';
    let busy = false, checked = '', disposed = false;

    const sub = h('p', 'Every page on every device');
    const list = h('div.pane-b');
    const foot = h('div.pane-f', { hidden: true });
    left.append(h('div.pane-h', h('h2', 'Layout'), sub), list, foot);
    const banners = h('div.ly-banners');
    const kitStatus = h('p.ly-kit', { hidden: true });
    const body = h('div.ly-body');
    center.append(h('div.ly', kitStatus, banners, body));
    const comments = layoutComments(ctx, center, { read: () => data });
    // Where the canvas is narrow, the Comment button sits in its bar rather than over the frames.
    function placeDock() {
      const at = canvas && center.clientWidth < 640 ? canvas.bar : center;
      if (comments.dock.parentElement !== at) at.append(comments.dock);
      comments.dock.classList.toggle('in-bar', at !== center);
      center.classList.toggle('cp-docked', at === center);
    }
    const sizes = new ResizeObserver(() => placeDock());
    sizes.observe(center);

    function read() {
      const s = state.get();
      const view = s.view;
      const savedLayout = view?.record.stage.layout;
      if (!savedLayout) return null;
      const kit = s.feature?.componentKit;
      const layout = { ...savedLayout, libraryKit: libraryKit(kit), appComponents: s.feature?.layoutComponents,
        ...(kit?.kit && kit.status !== 'legacy' ? { componentKit: kit.kit, kitStatus: kitLabel(kit) } : {}) };
      const all = columns(view.record, s.project?.settings);
      const index = scenarioIndex(view);
      // what is pinned to a drawing and still asks for attention: open comments, notes added to the spec, requests an agent has not drawn
      const threads = layoutThreads(view.record).filter((c) => c.on?.kind === 'screen' && c.pin?.target && c.pin?.state && (c.state === 'open' || c.kind === 'note' || (c.kind === 'request' && c.state !== 'drawn')));
      return { layout, all, files: s.feature?.files ?? [], index, view, pages: pagesOf(layout), threads };
    }

    /** Measures the drawings again. The layout itself changes only by comment, through an agent. */
    async function measure() {
      if (busy) return;
      busy = true;
      paintRightNow();
      const reply = await actions.measureLayout();
      busy = false;
      if (!disposed) paintRightNow();
      return reply;
    }

    function paintRightNow() {
      if (disposed || !data) return;
      rightKey = '';
      paintRight();
    }

    // An issue on show: its frame is selected, its part outlined, with a bar to step through them and send one.
    let issueAt = null;
    const canSend = () => { const { me, job } = state.get(); return me?.seat !== 'visitor' && !(job?.state === 'running' && job.stage !== 'redraw'); };
    const issuesNow = () => data?.layout.studio?.check?.issues ?? [];
    const sendIssues = (keys) => sendToAgent(ctx, { issues: keys });
    function showIssue(index) {
      const items = issuesNow();
      if (!items[index]) { stopIssue(); return; }
      issueAt = index;
      paintIssue();
    }
    function stopIssue() {
      issueAt = null;
      canvas?.showIssue(null);
    }
    function paintIssue() {
      if (!canvas) return;
      const items = issuesNow();
      if (issueAt === null || !items.length) { stopIssue(); return; }
      issueAt = Math.min(issueAt, items.length - 1);
      const item = items[issueAt];
      canvas.showIssue({ screen: item.screen, target: item.target, state: item.state, part: item.part,
        bar: issueBar({ items, index: issueAt, layout: data.layout, record: state.get().view.record, canSend: canSend(), go: showIssue, send: (key) => sendIssues([key]), done: stopIssue }) });
    }
    const check = () => layoutCheck(data, state.get().view.record, { busy, canSend: canSend(), measure, send: sendIssues, show: (item, i) => showIssue(i) });
    function library() {
      const { feature } = state.get();
      const chosen = new Set(data.all.map((column) => column.target));
      const devices = DV.targets.filter(({ id }) => chosen.has(id)).map((device) => {
        const kit = feature?.deviceKits?.[device.id]?.kit;
        return kit ? { ...DV.buildTarget(kit), kit } : device;
      });
      const sel = canvas?.selected;
      return openComponentLibrary({ layout: data.layout, screen: sel ? data.layout.screens.find((s) => s.id === sel.screen) : undefined, devices, initialTarget: sel?.target, initialPose: sel?.state });
    }

    const builtCount = (screens = data.layout.screens) => screens.reduce((n, x) => n + data.all.filter((c) => builtOf(data.files, x.id, c).shot).length, 0);

    // A web page has an address a person knows; an app's screens are named by their states instead.
    const addresses = () => data.all.some((c) => platformOf(c.target) === 'web');

    // ---------- left: the pages, in order ----------
    let inView = null;
    function paintLeft() {
      if (!data) { leftKey = ''; return paintLeftEmpty(); }
      const asked = data.pages.map((p) => data.threads.filter((c) => p.screens.some((x) => x.id === c.on.ref)).length);
      const off = data.pages.map((p) => !canvas.isShown(p.id));
      const key = JSON.stringify([data.pages.map((p) => [p.id, p.name, p.path, p.states.map((s) => [s.id, s.label])]), inView, data.view.record.targets ?? null, builtCount(), asked, off, addresses()]);
      if (key === leftKey) return;
      leftKey = key;
      const total = data.layout.screens.length;
      sub.textContent = total > data.pages.length ? `${plural(data.pages.length, 'page')}, ${plural(total, 'state')} in all` : plural(data.pages.length, 'page');
      const scroll = list.scrollTop;
      const active = document.activeElement;
      const focused = list.contains(active) && active.matches(':focus-visible') ? active.dataset.k : null;
      clear(list,
        h('h4', 'Pages, first to last'),
        h('div.ot', data.pages.map((p, i) => {
          const built = builtCount(p.screens);
          // in words, not marks: its address on the web, its states, whether the built app was captured, whether it is on the canvas
          const about = [addresses() ? p.path : null, plural(p.states.length, 'state'), built ? 'built app captured' : null, off[i] ? 'not on the canvas' : null].filter(Boolean).join(' · ');
          return h(`button.oti.ly-scr${inView === p.id && !off[i] ? '.on' : ''}`, {
            type: 'button', data: { k: `p:${p.id}`, page: p.id }, attrs: { 'aria-current': inView === p.id ? 'true' : null },
            title: [off[i] ? `Put ${p.name} back on the canvas and go to it.` : `Go to ${p.name}.`, built ? `${built} of ${p.screens.length * data.all.length} frames have a screenshot of the built app.` : null].filter(Boolean).join(' '),
            // the focus goes on to the page, so the list keeps no ring after a click
            onclick: () => { canvas.reveal(p.id, { focus: true }); frame.closeLeft?.(); },
          },
          h('strong', h('i.ly-lnum', String(i + 1)), h('span.ell', p.name), asked[i] ? h('span.dc-badge', { title: `${asked[i]} ${asked[i] === 1 ? 'comment' : 'comments'} on this page` }, icon('doc'), String(asked[i])) : null),
          h('span', about));
        })));
      list.scrollTop = scroll;
      if (focused) list.querySelector(`[data-k="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
      foot.hidden = true;
    }

    function paintLeftEmpty() {
      const s = state.get();
      const all = s.view ? columns(s.view.record, s.project?.settings) : [];
      sub.textContent = 'Every page on every device';
      foot.hidden = true;
      clear(list,
        s.view ? layoutDeviceSwitches({ record: s.view.record, settings: s.project?.settings ?? {}, actions }) : null,
        h('h4', 'Ships to'),
        all.length
          ? h('ul.lr', all.map((c) => h('li', h('b', c.device), h('span', c.label))))
          : h('p.pane-note', 'No target is set for this project.'),
        h('p.pane-note', 'The pages list fills in once the slice is laid out.'),
        h('p.pane-note', h('a.lk', { href: `/p/${encodeURIComponent(frame.projectId)}/settings` }, 'Change targets in project settings')));
    }

    // ---------- right: the whole layout, or the selected frame ----------
    function paintRight() {
      const sel = canvas?.selected;
      if (sel && inspector) {
        const { job, me } = state.get();
        const key = JSON.stringify(['sel', sel, data.layout, data.files, data.all.map((c) => c.key), data.view.scenarios[1].map((x) => x.id), data.view.record.stage.ground?.existing_screens,
          data.view.record.arrangements ?? null, data.view.record.handoff?.at ?? null, job?.state, job?.stage, job?.stage === 'arrange' ? job.line : null, me?.seat]);
        if (key === rightKey) return;
        const fresh = !rightKey.startsWith('["sel"');
        rightKey = key;
        inspector.paint(data, sel, { fresh });
        return;
      }
      paintWhole();
    }

    function paintWhole() {
      const s = state.get();
      const { layout, view } = data;
      const n = builtCount();
      // Behind the choices, the thing to do is draw it again. Someone who cannot start that run now keeps the spec.
      const redraw = layoutBehind(view) && s.me?.owner !== false && !running(s.job);
      const key = JSON.stringify([layout, view.ready, view.record.targets ?? null, n, view.scenarios[1].map((x) => x.id), s.job?.state, redraw, s.me?.owner, busy, view.record.requests ?? null, view.record.notes ?? null, view.record.handoff?.at ?? null]);
      if (key === rightKey) return;
      const first = rightKey === '' || rightKey.startsWith('["sel"');
      rightKey = key;
      right.classList.toggle('quiet', !first);
      const scroll = right.scrollTop;
      // each scenario, and each place it is drawn: the page, and its state when it has more than one. A press on a place
      // selects that frame, on the device and pose it is drawn for. A device that is not the first column is named: once
      // under the title when every place is on it, else on each place.
      const where = (id) => {
        const places = scenarioPlaces(data.pages, data.all, id, view.decisions.find((d) => d.id === id)?.drawn_in);
        const one = places.every((p) => p.col?.key === places[0].col?.key) ? places[0]?.col : null;
        const other = (col) => col && col.key !== data.all[0]?.key;
        return { on: other(one) ? `On ${one.name}` : null, places: places.map((p) => {
          const name = `${p.page.name}${p.label ? `: ${p.label}` : ''}`;
          return { ...p, text: `${p.label ?? p.page.name}${!one && other(p.col) ? ` on ${p.col.name}` : ''}`, title: `Select ${name}${p.col ? ` on ${p.col.name}` : ''}` };
        }) };
      };
      // titles are written by agents, some as sentences: the list shows them all as titles
      const covered = view.scenarios[1].map((x) => ({ id: x.id, title: x.title.replace(/\.$/, ''), ...where(x.id) }));
      const parts = layout.parts?.length ?? 0;
      const fixture = Object.entries(layout.fixture ?? {});
      const notes = (layout.notes ?? []).map((x) => (typeof x === 'string' ? x : x?.text)).filter(Boolean);
      clear(right,
        h('div.sec',
          h('div.sec-k', h('span', 'The drawing')),
          h('h3', `${plural(data.pages.length, 'page')}, ${plural(parts, 'named part')}`),
          h('p', layout.footing_line || view.footing),
          h('p', 'The canvas shows every page, first to last. Each device has a pose, picked above its column. A page with more than one state lists its states under its name. Select a frame to see what it shows and what each part is built with. To change a drawing, comment on it and send it to an agent. The agent picks the components from the component library and the app’s own.')),
        check(),
        asksPane(view.record, (id) => comments.open(id)),
        covered.length ? h('div.sec', { style: { '--d': 1 } },
          h('h4', 'Where each scenario is drawn'),
          h('div.ly-cov', covered.map((c) => h('div.ly-covrow', h('span', c.title), c.on ? h('small', c.on) : null, c.places.length
            // the states of one page follow its name once: "Saved report: Share, Copied"
            ? h('div.ly-covats', Object.values(Object.groupBy(c.places, (p) => p.page.id)).map((group) => h('span', group[0].label ? `${group[0].page.name}: ` : null,
              group.map((p, i) => [i ? ', ' : null, h('button.lk.ly-covat', { type: 'button', title: p.title,
                onclick: () => selectAsked({ screen: p.screen, state: p.col ? `${p.col.target}/${p.col.state}` : null }) }, p.text)]))))
            : h('small', 'Not drawn on any page'))))) : null,
        infoCardDisclosure(view.record, s.project?.settings),
        fixture.length ? h('div.sec', { style: { '--d': 2 } },
          h('h4', 'Sample data in the frames'),
          h('dl.kvl.ly-fix', fixture.map(([k, v]) => [h('dt', k), h('dd', fixtureText(v))]))) : null,
        notes.length ? h('div.sec', { style: { '--d': 3 } },
          h('h4', 'Assumed while drawing'),
          h('ul.ly-notes', notes.map((t) => h('li', t)))) : null,
        h('div.sec', { style: { '--d': 4 } },
          h('h4', 'Built app'),
          h('p', n
            ? `${n} of ${plural(layout.screens.length * data.all.length, 'frame')} have a screenshot of the built app. In Show above the canvas, choose Device and built app to see them beside the drawings, or Built app only.`
            : 'No screenshot yet. After a build, a review runs the app and captures each route in each pose the feature ships in.'),
          sheets().length ? h('ul.ly-sheets', sheets().map((p) => h('li', h('a.lk', { href: `/files/${encodeURIComponent(s.project.id)}/${encodeURIComponent(s.feature.id)}/${p.split('/').map(encodeURIComponent).join('/')}`, target: '_blank', rel: 'noopener' }, p.replace(/^compare\//, ''))))) : null),
        h('div.sec-act.ly-acts', actsOf(redraw, s.job?.state === 'running' || s.me?.owner === false)));
      right.scrollTop = scroll;
      if (takeCheckFocus()) {
        const sec = right.querySelector('.lc');
        if (sec) { sec.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' }); sec.classList.add('lc-lit'); }
      }
    }

    /** The two ways on from a drawn layout. The first is the main one, and mod+Enter presses it. */
    function actsOf(redraw, cannotRun) {
      const acts = [
        { label: 'Read the spec', on: () => frame.go('spec') },
        { label: 'Lay it out again', on: () => again(), disabled: cannotRun },
      ];
      if (redraw) acts.reverse();
      // In a row, the main one furthest right.
      return acts.map(({ label, on, disabled }, i) => h(`button.btn.${i ? 'quiet' : 'pri'}`, { type: 'button', disabled, onclick: on, data: i ? {} : { primary: '' } },
        label, i ? null : h('kbd', `${modKey()} ⏎`))).reverse();
    }

    /** The comparison pages a review wrote (the per-frame ones are offered on the frame). */
    const sheets = () => data.files.filter((p) => /^compare\/(?!.*__).+\.(png|html|md)$/.test(p)).slice(0, 8);
    const layoutBehind = (view) => /earlier choices|is on no screen|is not drawn for/.test(line(view, 'layout')?.detail ?? '');

    async function again() {
      const ok = await dialog({
        title: 'Lay it out again',
        sub: 'An agent draws every screen from the choices as they are now. The drawing you see is replaced when it finishes.',
        body: h('p.dim', agentsLine(state.get().providers, state.get().project?.settings, 'layout')),
        actions: [{ label: 'Cancel' }, { label: 'Lay it out', primary: true, on: () => true }],
      });
      if (ok) startRun();
    }

    // ---------- banners over a drawn board ----------
    function paintBanners() {
      const s = state.get();
      const kit = s.feature?.kitProblem || kitLabel(s.feature?.componentKit ?? s.feature?.record?.kitWork);
      kitStatus.hidden = !kit;
      kitStatus.textContent = kit || '';
      const stale = line(s.view, 'layout');
      const redraw = !conceptDecisionsCurrent(s.view?.record);
      let kind = null;
      if (data) kind = running(s.job) ? 'running' : broke(s.job) ? 'failed' : layoutBehind(s.view) ? 'stale' : null;
      const key = `${kind}|${kind === 'failed' ? s.job.error : kind === 'stale' ? `${stale.detail}|${redraw}` : kind === 'running' ? s.job.line : ''}`;
      if (key === bannerKey) return;
      const was = bannerKey.split('|')[0];
      bannerKey = key;
      if (!kind) { for (const b of [...banners.children]) leave(b); return; }
      if (kind === 'running' && was === 'running') { const t = banners.querySelector('.ly-bline'); if (t) { t.textContent = s.job.line || 'Working'; return; } }
      const b = h(`div.banner.ly-banner.${kind}`, { attrs: { role: 'status' } },
        kind === 'running' ? [h('i.job-dot'), h('span', h('b', 'Laying it out again. '), 'This is the last drawing. ', h('em.ly-bline.mono', s.job.line || 'Working'))] : null,
        kind === 'failed' ? [h('span', h('b', s.job.state === 'failed' ? 'The layout run failed. ' : 'The layout run was stopped. '), s.job.state === 'failed' ? s.job.error : 'This is the last drawing.'),
          h('button.btn.sm', { type: 'button', onclick: () => startRun() }, 'Run again'),
          h('button.btn.sm.quiet', { type: 'button', onclick: () => actions.clearJob() }, 'Dismiss')] : null,
        kind === 'stale' ? [h('span.ly-clamp', { title: stale.detail.split('; ').join('\n') }, h('b', 'The drawing is behind the choices. '), stale.detail),
          h('button.btn.sm', { type: 'button', disabled: s.job?.state === 'running' || s.me?.owner === false, onclick: () => startRun() }, redraw ? 'Redraw decisions from Brief' : 'Lay it out again')] : null);
      banners.replaceChildren(b);
    }

    // ---------- the run ----------
    const startRun = () => conceptDecisionsCurrent(state.get().view?.record) ? actions.run({ stage: 'layout' }) : frame.go('brief');

    // ---------- before there is a layout ----------
    let emptyKey = '';
    function paintEmpty() {
      const s = state.get();
      const view = s.view;
      const job = s.job;
      const phase = running(job) ? 'running' : broke(job) ? 'failed' : 'idle';
      const met = needsMet(view);
      const key = JSON.stringify([phase, view.ready.filter((l) => NEEDS.some((n) => n.id === l.id)), view.has.decisions, view.record.targets ?? null, view.record.stage.ground ?? null, view.record.conceptDecisionsFor, view.record.brief.concept, phase === 'failed' ? job.error : '', job?.state, job?.stage, s.me?.owner, s.providers?.map((p) => p.available)]);
      if (key === emptyKey) {
        const t = body.querySelector('.ly-eline');
        if (t && phase === 'running') t.textContent = job.line || 'Working';
        return;
      }
      const changed = emptyKey !== '';
      emptyKey = key;
      const all = columns(view.record, s.project?.settings);
      const busy = job?.state === 'running';
      const owner = s.me?.owner !== false;
      const over = line(view, 'allowance')?.pass === false;
      const concept = view.record.brief?.concept;
      const onlyOver = over && view.has.decisions && line(view, 'facts')?.pass !== false && line(view, 'open')?.pass !== false;

      const devices = h(`div.ly-blanks${phase === 'running' ? '.working' : ''}`, all.map((c, i) => h('figure', { style: { '--i': i } },
        h('div.ly-blank', blankFrame(c, 232 / Math.max(...all.map((x) => sizeOf(x).h)))),
        h('figcaption', h('b', c.device), h('span', c.label)))));

      let title, text, extra = null, acts = [];
      const runBtn = (label, cls = 'pri') => h(`button.btn${cls ? `.${cls}` : ''}`, { type: 'button', disabled: busy || !owner, onclick: () => startRun(), data: cls === 'pri' ? { primary: '' } : {} },
        label, cls === 'pri' ? h('kbd', `${modKey()} ⏎`) : null);
      const goBtn = (label, step, cls = 'pri') => h(`button.btn${cls ? `.${cls}` : ''}`, { type: 'button', onclick: () => frame.go(step), data: cls === 'pri' ? { primary: '' } : {} }, label, cls === 'pri' ? h('kbd', `${modKey()} ⏎`) : null);

      if (phase === 'running') {
        title = 'Drawing every screen';
        text = `Each screen of the slice, in ${all.length === 1 ? 'the pose' : `all ${all.length} poses`} the project ships to. This takes a few minutes. You can leave the page.`;
        extra = h('div.ly-live', h('i.job-dot'), h('span.ly-eline.mono', job.line || 'Starting'));
        acts = [h('button.btn', { type: 'button', onclick: () => actions.stopJob() }, 'Stop the run')];
      } else if (phase === 'failed') {
        title = job.state === 'failed' ? 'The layout run failed' : 'The layout run was stopped';
        text = job.state === 'failed' ? 'Nothing was drawn. This is what the run said.' : 'It stopped before it finished, so nothing was drawn.';
        extra = job.state === 'failed' ? h('p.ly-error.mono', job.error || 'The agent stopped without saying why.') : null;
        acts = [runBtn('Run it again'), h('button.btn.quiet', { type: 'button', onclick: () => actions.clearJob() }, 'Dismiss')];
      } else {
        title = 'Nothing is laid out yet';
        text = met
          ? readyWords(view)
          : concept ? 'Choose the experience in Decide, then draw the concept.' : 'Layout draws every screen of the slice on every device and pose. It needs a slice that fits first.';
        extra = h('ul.ly-needs', NEEDS.filter((n) => !concept || n.id !== 'allowance').map((n) => {
          const l = line(view, n.id);
          const ok = n.id === 'allowance' ? view.has.decisions && l?.pass !== false && line(view, 'open')?.pass !== false : l?.pass !== false && view.has.decisions;
          const waiting = !view.has.decisions || (n.id === 'allowance' && line(view, 'open')?.pass === false && l?.pass !== false);
          return h(`li${ok ? '.ok' : ''}`,
            h('i.ly-mark', ok ? icon('ok') : null),
            h('div', h('b', n.id === 'allowance' && ok && byException(view) ? 'Over the allowance, by an exception' : n.label), h('span', { title: l?.detail ?? '' }, !view.has.decisions ? 'No decision is drawn yet.' : waiting && !ok ? 'Counted once every decision is chosen.' : l?.detail || '')),
            ok || waiting ? null : h('button.lk', { type: 'button', onclick: () => frame.go(n.step) }, n.fix));
        }));
        if (!conceptDecisionsCurrent(view.record)) acts = [goBtn('Redraw decisions from Brief', 'brief')];
        else if (met) acts = concept ? [runBtn(concept.expanded ? 'Draw all poses' : 'Draw the first pose')] : [runBtn('Lay it out on every device'), goBtn('Check the scope', 'scope', 'quiet')];
        else if (onlyOver) acts = [goBtn('Cut it in Scope', 'scope'), runBtn('Lay it out anyway', 'quiet')];
        else acts = [goBtn('Go to Decide', 'decide')];
      }

      const note = phase !== 'running' && (met || onlyOver || phase === 'failed')
        ? h('p.ly-agents', !owner ? 'Only the owner of this Playout can start a run. Ask them to lay it out.' : busy ? 'Another run is going. This one can start when it ends.' : agentsLine(s.providers, s.project?.settings, 'layout'))
        : null;
      const card = h('div.ly-empty-in', devices, h('div.ly-etext', h('h2', title), h('p', text)), extra, h('div.ly-acts', acts), note, infoCard(view.record, s.project?.settings));
      const box = h('div.ly-empty.dots', card);
      if (changed) swap(body, box);
      else body.replaceChildren(box);
      if (!changed) [...devices.children].forEach((f, i) => enter(f, { i: i + 1, y: 22, blur: 9, name: 'spring' }));

      rightKey = '';
      right.classList.toggle('quiet', changed);
      clear(right,
        h('div.sec',
          h('div.sec-k', h('span', 'What you get')),
          h('h3', 'The slice, on every device'),
          h('p', 'One wireframe for each screen in each pose the feature ships in, drawn from the choices you made.')),
        h('div.sec', { style: { '--d': 1 } },
          h('h4', 'With it'),
          h('ul.ly-notes',
            h('li', 'A route and the sample data for each screen, so the built app can be put in the same state.'),
            h('li', 'The named parts of each screen, what each is built with, and how that is known.'),
            h('li', 'The scenarios each screen covers, so the spec and the work orders point at pictures.'))),
        h('div.sec', { style: { '--d': 2 } },
          h('h4', 'Later'),
          h('p', 'After a build and a review, the app’s own screenshots sit beside these wireframes.')));
    }

    // ---------- the selected frame, in the address ----------
    const query = () => {
      const q = new URLSearchParams(location.search);
      return q.get('screen') ? { screen: q.get('screen'), state: q.get('state') } : null;
    };
    const urlFor = (sel) => (sel ? `${location.pathname}?${new URLSearchParams({ screen: sel.screen, state: `${sel.target}/${sel.state}` }).toString().replace(/%2F/g, '/')}` : location.pathname);
    /** A frame asked for by the address or a jump from another step: `{ screen, state: 'target/state' }`. */
    function selectAsked(asked) {
      if (!asked || !data.layout.screens.some((x) => x.id === asked.screen)) return;
      const [target, pose] = String(asked.state ?? '').split('/');
      const col = data.all.find((c) => c.target === target) ?? data.all[0];
      canvas.select({ screen: asked.screen, target: col.target, state: target === col.target && pose ? pose : col.state }, { take: true });
    }

    /** Marks the page in view in the list. A selection marks its page too, even when the canvas does not scroll. */
    function markInView() {
      const now = canvas?.pageInView();
      if (now && now !== inView) { inView = now; paintLeft(); list.querySelector(`[data-page="${CSS.escape(now)}"]`)?.scrollIntoView({ block: 'nearest' }); }
    }

    function selected(sel) {
      requestAnimationFrame(markInView); // after the canvas has laid out and placed the frame
      history.replaceState(history.state, '', urlFor(sel));
      if (!sel) inspector.reset();
      rightKey = '';
      right.classList.remove('quiet');
      paintRight();
    }

    function clearSelection() {
      if (issueAt !== null) stopIssue();
      canvas.select(null);
    }

    // ---------- keeping it current ----------
    function paint() {
      const s = state.get();
      if (!s.view) return;
      data = read();
      if (!data) {
        if (mode !== 'empty') {
          canvas?.destroy();
          canvas = null;
          placeDock();
          mode = 'empty';
          emptyKey = '';
          body.replaceChildren();
        }
        paintBanners();
        paintEmpty();
        paintLeft();
        return;
      }
      const drawing = JSON.stringify([data.layout.screens, data.all.map(({ key }) => key), data.layout.componentKit]);
      if (checked !== drawing && !busy) {
        checked = drawing;
        queueMicrotask(() => { if (!disposed && !busy) measure(); });
      }
      if (mode !== 'board') {
        const arrived = mode === 'empty';
        mode = 'board';
        canvas = createCanvas({
          ctx, prefs,
          tools: [{ label: 'Component library', on: () => library() }],
          onSelect: selected,
          onPart: (id) => inspector.pin(id),
          onHover: (id) => inspector.hover(id),
          onEnd: () => frame.go('spec'),
          onUpdate: () => { if (canvas) { paintLeft(); markInView(); } },
        });
        inspector = createInspector({
          ctx, right, cellOf: (sel) => canvas.cellOf(sel),
          onGo: (screenId) => { const sel = canvas.selected; canvas.select({ screen: screenId, target: sel.target, state: sel.state }); },
          onClear: clearSelection,
          onLight: (id) => canvas.light(id),
        });
        body.replaceChildren(canvas.el);
        canvas.update(data);
        placeDock();
        canvas.scroll.addEventListener('scroll', markInView, { passive: true });
        inView = data.pages[0]?.id ?? null;
        canvas.enter();
        rightKey = leftKey = '';
        right.classList.remove('quiet');
        paintBanners();
        paintLeft();
        paintRight();
        const asked = takeJump('layout');
        if (asked && !arrived) selectAsked(asked);
        else if (query()) selectAsked(query());
        return;
      }
      canvas.update(data, { refit: false });
      paintBanners();
      paintLeft();
      paintRight();
      if (issueAt !== null) paintIssue();
    }

    state.select((s) => [s.view, s.feature?.files, s.feature?.layoutComponents, s.feature?.componentKit, s.job, s.project?.settings, s.me, s.providers], paint, { now: true });

    frame.onCleanup(keys('mod+Enter', () => {
      (mode === 'empty' ? body : right).querySelector('[data-primary]:not([disabled])')?.click();
    }));
    frame.onCleanup(keys('Escape', () => {
      if (ctx.drawer.isOpen) ctx.drawer.close();
      else if (document.querySelector('.shell.left-open')) frame.closeLeft();
      else if (!canvas) return;
      else if (inspector?.unpin()) return;
      else if (issueAt !== null) stopIssue();
      else if (canvas.selected) clearSelection();
    }, { inFields: true }));

    return () => {
      disposed = true;
      sizes.disconnect();
      canvas?.destroy();
    };
  },
};

/** One line of sample data: a list by its size and names, anything else as written. */
function fixtureText(v) {
  if (Array.isArray(v)) {
    const names = v.map((x) => (typeof x === 'string' ? x : x?.name ?? x?.title)).filter((x) => typeof x === 'string');
    return names.length ? `${v.length}: ${names.slice(0, 6).join(', ')}${names.length > 6 ? '…' : ''}` : plural(v.length, 'item');
  }
  if (v && typeof v === 'object') return Object.entries(v).map(([k, x]) => `${k} ${typeof x === 'object' ? '…' : x}`).join(', ');
  return String(v);
}
