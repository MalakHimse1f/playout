// Layout: every screen of the slice in every target state the project ships to.
// Left: the target states and the screens, both as filters. Center: the board, or one screen up close.
// Right: what the drawing rests on, or the screen's route, set-up, scenarios and parts.
// Before there is a layout: what it needs, the run, and what went wrong.

import { DV } from '/kits/devices/devices.js';
import { libraryKit } from '/core/library.js';
import { kitLabel } from '/core/kit-checks.js';
import { layoutComments } from '../comments/steps.js';
import { badge, threadsOn } from '../decide/threads.js';
import { createBoard } from '../layout/board.js';
import { createCloseUp } from '../layout/closeup.js';
import { takeJump } from '../layout/jump.js';
import { blankFrame, builtOf, columns, scenarioIndex, scenarioOf, sizeOf } from '../layout/model.js';
import { isTargetPose } from '../layout/poses.js';
import { componentsPanel } from '../layout/studio.js';
import { issueBar, layoutCheck, takeCheckFocus } from '../layout/check.js';
import { asksPane, sendToAgent } from '../layout/asks.js';
import { infoCard, infoCardDisclosure } from '../layout/info-card.js';
import { layoutDeviceSwitches } from '../targets/picker.js';
import { byException, readyWords } from '../layout/words.js';
import { clear, dialog, enter, h, icon, keys, leave, menu, modKey, plural, reducedMotion, spring, swap } from '../ui.js';
import { openComponentLibrary } from '../views/library.js';
import { agentsLine } from './common.js';

const travel = spring(170, 20);
const memory = new Map(); // filters per feature, for as long as the page lives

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
    const saved = memory.get(frame.featureId) ?? { off: new Set(), only: new Set(), scenario: null };
    memory.set(frame.featureId, saved);
    let board = null, close = null, data = null, mode = null;
    let leftKey = '', rightKey = '', bannerKey = '';
    let busy = false, checked = '', disposed = false;

    const sub = h('p', 'Every screen on every device');
    const list = h('div.pane-b');
    const foot = h('div.pane-f', { hidden: true });
    left.append(h('div.pane-h', h('h2', 'Layout'), sub), list, foot);
    const banners = h('div.ly-banners');
    const kitStatus = h('p.ly-kit', { hidden: true });
    const body = h('div.ly-body');
    center.append(h('div.ly', kitStatus, banners, body));
    const comments = layoutComments(ctx, center, { read: () => data, close: () => close });

    // ---------- what is on show ----------
    const countChip = h('div.ly-showing', { hidden: true });
    const scenarioBtn = h('button.btn.sm.ly-filter', { type: 'button', attrs: { 'aria-haspopup': 'menu' }, onclick: () => scenarioMenu() });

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
      for (const k of saved.off) if (!all.some((c) => c.key === k)) saved.off.delete(k);
      if (saved.off.size >= all.length) saved.off.clear();
      for (const id of saved.only) if (!layout.screens.some((x) => x.id === id)) saved.only.delete(id);
      if (saved.scenario && !layout.screens.some((x) => x.scenarios.includes(saved.scenario))) saved.scenario = null;
      const cols = all.filter((c) => !saved.off.has(c.key));
      const screens = layout.screens.filter((x) => (!saved.only.size || saved.only.has(x.id)) && (!saved.scenario || x.scenarios.includes(saved.scenario)));
      return { layout, all, cols, screens, files: s.feature?.files ?? [], index, view, filterKey: JSON.stringify([cols.map((c) => c.key), [...saved.only], saved.scenario]) };
    }

    const forBoard = () => ({ ...data });
    const forClose = () => ({ ...data, busy, cols: data.all, screens: data.screens.length ? data.screens : data.layout.screens });

    /** Measures the drawings again. The layout itself changes only by comment, through an agent. */
    async function measure() {
      if (busy) return;
      busy = true;
      paintStudioRight();
      const reply = await actions.layoutStudio({ kind: 'check' }, { trial: false });
      busy = false;
      if (!disposed) paintStudioRight();
      return reply;
    }

    function paintStudioRight() {
      if (disposed || !data) return;
      rightKey = '';
      if (close) close.update(forClose());
      else paintRight();
    }

    // An issue on show: the close-up outlines its part, with a bar to step through them and send one to an agent.
    let issueAt = null;
    const canSend = () => { const { me, job } = state.get(); return me?.seat !== 'visitor' && !(job?.state === 'running' && job.stage !== 'redraw'); };
    const issuesNow = () => data?.layout.studio?.check?.issues ?? [];
    const sendIssues = (keys) => sendToAgent(ctx, { issues: keys });
    function showIssue(index) {
      const items = issuesNow();
      const item = items[index];
      if (!item) { issueAt = null; close?.setIssue(null); return; }
      issueAt = index;
      const col = `${item.target}/${item.state}`;
      if (!close || close.screen !== item.screen || close.col !== col) open(item.screen, col, { how: close ? 'replace' : 'push' });
      paintIssue();
    }
    function paintIssue() {
      if (!close) return;
      const items = issuesNow();
      if (issueAt === null || !items.length) { issueAt = null; close.setIssue(null); return; }
      issueAt = Math.min(issueAt, items.length - 1);
      const item = items[issueAt];
      close.setIssue({ screen: item.screen, part: item.part, bar: issueBar({ items, index: issueAt, layout: data.layout, record: state.get().view.record, canSend: canSend(),
        go: showIssue, send: (key) => sendIssues([key]), done: () => { issueAt = null; close?.setIssue(null); } }) });
    }
    const check = () => layoutCheck(data, state.get().view.record, { busy, canSend: canSend(), measure, send: sendIssues, show: (item, i) => showIssue(i) });
    const components = (platform) => componentsPanel(ctx, platform);
    function library(screen, target, pose) {
      const { feature, me, job } = state.get();
      const chosen = new Set(data.all.map((column) => column.target));
      const devices = DV.targets.filter(({ id }) => chosen.has(id)).map((device) => {
        const kit = feature?.deviceKits?.[device.id]?.kit;
        return kit ? { ...DV.buildTarget(kit), kit } : device;
      });
      return openComponentLibrary({ layout: data.layout, screen, devices, initialTarget: target, initialPose: pose,
        change: undefined });
    }

    const builtCount = (screen = null) => {
      const screens = screen ? [screen] : data.layout.screens;
      return screens.reduce((n, x) => n + data.all.filter((c) => builtOf(data.files, x.id, c).shot).length, 0);
    };

    function filtersChanged() {
      data = read();
      board.update(forBoard());
      paintTools();
      paintLeft();
      if (close) close.update(forClose());
      else paintRight();
    }

    const showAll = () => { saved.only.clear(); saved.scenario = null; filtersChanged(); };

    function pickScreen(id, add) {
      if (close) { close.show(forClose(), id, close.col); place(id, close.col); paintLeft(); return; }
      saved.scenario = null;
      if (add) saved.only.has(id) ? saved.only.delete(id) : saved.only.add(id);
      else if (saved.only.size === 1 && saved.only.has(id)) saved.only.clear();
      else { saved.only.clear(); saved.only.add(id); }
      filtersChanged();
    }

    function pickState(key) {
      if (close) { close.show(forClose(), close.screen, key); place(close.screen, key); paintLeft(); return; }
      if (saved.off.has(key)) saved.off.delete(key);
      else if (data.cols.length > 1) saved.off.add(key);
      else return;
      filtersChanged();
    }

    function pickScenario(id) {
      saved.only.clear();
      saved.scenario = saved.scenario === id ? null : id;
      filtersChanged();
    }

    // ---------- left ----------
    function paintLeft() {
      if (!data) { leftKey = ''; return paintLeftEmpty(); }
      const asked = data.layout.screens.map((x) => threadsOn(data.view.record, 'screen', x.id));
      const key = JSON.stringify([data.layout.screens.map((x) => [x.id, x.name, x.route, x.scenarios]), data.filterKey, data.view.record.targets ?? null, data.view.record.handoff?.at ?? null, close?.screen, close?.col, builtCount(), data.layout.screens.map((x) => x.scenarios.map((id) => data.index.get(id)?.n)), asked.map((list) => list.map((c) => c.state))]);
      if (key === leftKey) return;
      leftKey = key;
      const shownScreens = data.screens.length, total = data.layout.screens.length;
      const screensText = !close && shownScreens < total ? `${shownScreens} of ${plural(total, 'screen')}` : plural(total, 'screen');
      const statesText = !close && data.cols.length < data.all.length ? `${data.cols.length} of ${plural(data.all.length, 'state')}` : plural(data.all.length, 'state');
      sub.textContent = `${screensText} in ${statesText}`;
      const scroll = list.scrollTop;
      // the list is rebuilt: keep the keyboard's place (a mouse click has none to keep)
      const active = document.activeElement;
      const focused = list.contains(active) && active.matches(':focus-visible') ? active.dataset.k : null;
      clear(list,
        layoutDeviceSwitches({
          record: data.view.record, settings: state.get().project?.settings ?? {}, actions,
          closeTarget: close ? close.col?.split('/')[0] : null,
          onSelectDevice: (targetId) => {
            const match = data.all.find((c) => c.target === targetId);
            if (!match) return;
            if (close) { close.show(forClose(), close.screen, match.key); place(close.screen, match.key); paintLeft(); }
            else { saved.off.delete(match.key); filtersChanged(); }
          },
        }),
        h('h4', 'Target states'),
        h('div.ot', data.all.map((c) => {
          const on = close ? close.col === c.key : !saved.off.has(c.key);
          return h(`button.oti.ly-tg${close ? (on ? '.on' : '') : on ? '.checked' : '.unchecked'}`, {
            type: 'button', data: { k: `c:${c.key}`, keepOpen: '' }, attrs: { 'aria-pressed': String(on) },
            title: close ? `Show ${c.name} large` : on ? `Hide ${c.name} on the board` : `Show ${c.name} on the board`,
            onclick: () => pickState(c.key),
          }, close ? null : h(`i.box${on ? '.on' : ''}`), h('strong', c.device), h('span', c.label), c.points ? h('em', c.points) : null);
        })),
        h('h4.ly-h4', 'Screens', !close && (saved.only.size || saved.scenario) ? h('button.lk', { type: 'button', data: { keepOpen: '', k: 'all' }, onclick: showAll }, 'Show all') : null),
        h('div.ot', data.layout.screens.map((x) => {
          const on = close ? close.screen === x.id : saved.only.has(x.id);
          const dim = !close && !data.screens.includes(x);
          const nums = x.scenarios.map((id) => data.index.get(id)?.n).filter(Boolean).sort((a, b) => a - b);
          const built = builtCount(x);
          return h(`button.oti.ly-scr${on ? '.on' : ''}${dim ? '.dimmed' : ''}`, {
            type: 'button', data: { k: `s:${x.id}`, screen: x.id }, attrs: { 'aria-pressed': String(on) },
            title: close ? `Open ${x.name}` : `Show only ${x.name}. ${modKey()} or Shift adds more`,
            onclick: (e) => pickScreen(x.id, e.ctrlKey || e.metaKey || e.shiftKey),
          },
          h('strong', h('span.ell', x.name), badge(asked[data.layout.screens.indexOf(x)]), built ? h('i.ly-builtdot', { title: `${built} of ${data.all.length} states built` }) : null,
            h('em', { title: nums.length ? `Scenario ${nums.join(', ')}` : 'No numbered scenario' }, nums.length ? nums.join(' ') : '·')),
          h('span', x.route));
        })));
      list.scrollTop = scroll;
      if (focused) list.querySelector(`[data-k="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
      const n = builtCount();
      foot.hidden = false;
      clear(foot, h('span', n ? `Built: ${n} of ${plural(total * data.all.length, 'frame')} have a screenshot.` : 'Numbers are scenarios in the spec.'));
      if (close) list.querySelector(`[data-screen="${CSS.escape(close.screen)}"]`)?.scrollIntoView({ block: 'nearest' });
    }

    function paintLeftEmpty() {
      const s = state.get();
      const all = s.view ? columns(s.view.record, s.project?.settings) : [];
      sub.textContent = 'Every screen on every device';
      foot.hidden = true;
      clear(list,
        s.view ? layoutDeviceSwitches({ record: s.view.record, settings: s.project?.settings ?? {}, actions }) : null,
        h('h4', 'Ships to'),
        all.length
          ? h('ul.lr', all.map((c) => h('li', h('b', c.device), h('span', c.label))))
          : h('p.pane-note', 'No target is set for this project.'),
        h('p.pane-note', 'The screens list fills in once the slice is laid out.'),
        h('p.pane-note', h('a.lk', { href: `/p/${encodeURIComponent(frame.projectId)}/settings` }, 'Change targets in project settings')));
    }

    // ---------- board toolbar ----------
    function paintTools() {
      const filtered = saved.only.size || saved.scenario;
      countChip.hidden = false;
      const c = saved.scenario ? scenarioOf(data.view, data.index, saved.scenario) : null;
      clear(countChip,
        h('span', filtered ? `${data.screens.length} of ${plural(data.layout.screens.length, 'screen')}` : plural(data.layout.screens.length, 'screen')),
        filtered ? h('button.lk', { type: 'button', onclick: showAll }, 'Show all') : null);
      clear(scenarioBtn, h('span.ell', c ? `${c.n ? `${c.n}. ` : ''}${c.s.title}` : 'Every scenario'), icon('chev'));
      scenarioBtn.classList.toggle('on', Boolean(c));
    }

    function scenarioMenu() {
      const ids = [...new Set(data.layout.screens.flatMap((x) => x.scenarios))];
      const items = ids.map((id) => ({ id, ...scenarioOf(data.view, data.index, id) })).sort((a, b) => (a.n ?? 999) - (b.n ?? 999));
      menu(scenarioBtn, [
        { label: 'Every scenario', checked: !saved.scenario, on: () => { saved.scenario = null; filtersChanged(); } },
        'sep',
        ...items.map((c) => ({
          label: `${c.n ? `${c.n}. ` : ''}${c.s.title}`,
          hint: plural(data.layout.screens.filter((x) => x.scenarios.includes(c.id)).length, 'screen'),
          checked: saved.scenario === c.id,
          on: () => { saved.only.clear(); saved.scenario = c.id; filtersChanged(); },
        })),
      ], { align: 'start' });
    }

    // ---------- right, on the board ----------
    function paintRight() {
      const s = state.get();
      const { layout, view, index } = data;
      const n = builtCount();
      // Behind the choices, the thing to do is draw it again. Someone who cannot start that run now keeps the spec.
      const redraw = layoutBehind(view) && s.me?.owner !== false && !running(s.job);
      const key = JSON.stringify([layout, view.ready, view.record.targets ?? null, saved.scenario, n, view.scenarios[1].map((x) => x.id), s.job?.state, redraw, s.me?.owner, busy, view.record.requests ?? null, view.record.notes ?? null]);
      if (key === rightKey) return;
      const first = rightKey === '';
      rightKey = key;
      right.classList.toggle('quiet', !first);
      const scroll = right.scrollTop;
      const covered = view.scenarios[1].map((x, i) => ({ id: x.id, n: i + 1, title: x.title, screens: layout.screens.filter((y) => y.scenarios.includes(x.id)).length }));
      const parts = layout.parts?.length ?? 0;
      const fixture = Object.entries(layout.fixture ?? {});
      const notes = (layout.notes ?? []).map((x) => (typeof x === 'string' ? x : x?.text)).filter(Boolean);
      clear(right,
        h('div.sec',
          h('div.sec-k', h('span', 'The drawing')),
          h('h3', `${plural(layout.screens.length, 'screen')}, ${plural(parts, 'named part')}`),
          h('p', layout.footing_line || view.footing),
          h('p', 'Open a frame to see its route, its scenarios and what each part is built with. To change a drawing, comment on it and send it to an agent.'),
          h('button.lk', { type: 'button', onclick: () => components() }, 'Components and preferences')),
        check(),
        asksPane(view.record, (id) => comments.open(id)),
        h('div.sec', { style: { '--d': 1 } },
          h('h4', 'Scenarios in this slice'),
          covered.length
            ? h('div.ly-cov', covered.map((c) => h(`button.ly-covrow${saved.scenario === c.id ? '.on' : ''}`, {
              type: 'button', disabled: !c.screens, attrs: { 'aria-pressed': String(saved.scenario === c.id) }, onclick: () => pickScenario(c.id),
              title: c.screens ? 'Show only the screens of this scenario' : 'No screen shows this scenario',
            }, h('i.num', String(c.n)), h('span', c.title), h('em', c.screens ? plural(c.screens, 'screen') : 'no screen'))))
            : h('p', 'No scenario yet.')),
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
            ? `${n} of ${plural(layout.screens.length * data.all.length, 'frame')} have a screenshot of the built app. Open one to compare.`
            : 'No screenshot yet. After a build, a review runs the app and captures each route in each state.'),
          sheets().length ? h('ul.ly-sheets', sheets().map((p) => h('li', h('a.lk', { href: `/files/${encodeURIComponent(s.project.id)}/${encodeURIComponent(s.feature.id)}/${p.split('/').map(encodeURIComponent).join('/')}`, target: '_blank', rel: 'noopener' }, p.replace(/^compare\//, ''))))) : null),
        h('div.sec-act.ly-acts', actsOf(redraw, s.job?.state === 'running' || s.me?.owner === false)));
      right.scrollTop = scroll;
      if (takeCheckFocus()) {
        const sec = right.querySelector('.lc');
        if (sec) { sec.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' }); sec.classList.add('lc-lit'); }
      }
    }

    /** The two ways on from a drawn board. The first is the main one, and mod+Enter presses it. */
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
      let kind = null;
      if (data) kind = running(s.job) ? 'running' : broke(s.job) ? 'failed' : layoutBehind(s.view) ? 'stale' : null;
      const key = `${kind}|${kind === 'failed' ? s.job.error : kind === 'stale' ? stale.detail : kind === 'running' ? s.job.line : ''}`;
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
          h('button.btn.sm', { type: 'button', disabled: s.job?.state === 'running' || s.me?.owner === false, onclick: () => startRun() }, 'Lay it out again')] : null);
      banners.replaceChildren(b);
    }

    // ---------- the run ----------
    const startRun = () => actions.run({ stage: 'layout' });

    // ---------- before there is a layout ----------
    let emptyKey = '';
    function paintEmpty() {
      const s = state.get();
      const view = s.view;
      const job = s.job;
      const phase = running(job) ? 'running' : broke(job) ? 'failed' : 'idle';
      const met = needsMet(view);
      const key = JSON.stringify([phase, view.ready.filter((l) => NEEDS.some((n) => n.id === l.id)), view.has.decisions, view.record.targets ?? null, view.record.stage.ground ?? null, phase === 'failed' ? job.error : '', job?.state, job?.stage, s.me?.owner, s.providers?.map((p) => p.available)]);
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
        text = `Each screen of the slice, in ${all.length === 1 ? 'the state' : `all ${all.length} states`} the project ships to. This takes a few minutes. You can leave the page.`;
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
          : 'Layout draws every screen of the slice on every device and state. It needs a slice that fits first.';
        extra = h('ul.ly-needs', NEEDS.map((n) => {
          const l = line(view, n.id);
          const ok = n.id === 'allowance' ? view.has.decisions && l?.pass !== false && line(view, 'open')?.pass !== false : l?.pass !== false && view.has.decisions;
          const waiting = !view.has.decisions || (n.id === 'allowance' && line(view, 'open')?.pass === false && l?.pass !== false);
          return h(`li${ok ? '.ok' : ''}`,
            h('i.ly-mark', ok ? icon('ok') : null),
            h('div', h('b', n.id === 'allowance' && ok && byException(view) ? 'Over the allowance, by an exception' : n.label), h('span', { title: l?.detail ?? '' }, !view.has.decisions ? 'No decision is drawn yet.' : waiting && !ok ? 'Counted once every decision is chosen.' : l?.detail || '')),
            ok || waiting ? null : h('button.lk', { type: 'button', onclick: () => frame.go(n.step) }, n.fix));
        }));
        if (met) acts = [runBtn('Lay it out on every device'), goBtn('Check the scope', 'scope', 'quiet')];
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
          h('p', 'One wireframe for each screen in each target state, drawn from the choices you made.')),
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

    // ---------- one screen up close ----------
    const query = () => {
      const q = new URLSearchParams(location.search);
      return q.get('screen') ? { screen: q.get('screen'), state: q.get('state') } : null;
    };
    const urlFor = (s, c) => `${location.pathname}?${new URLSearchParams({ screen: s, state: c }).toString().replace(/%2F/g, '/')}`;

    function place(s, c) {
      history.replaceState(history.state, '', urlFor(s, c));
      leftKey = '';
      queueMicrotask(() => { if (close) paintLeft(); });
    }

    /** Opens a screen. `from`: the frame that was clicked. `history`: 'push', 'replace' or 'keep'. */
    function open(screenId, colKey, { from = null, how = 'push' } = {}) {
      if (!data?.layout.screens.some((x) => x.id === screenId)) return;
      const key = isTargetPose(data.all, colKey) ? colKey : data.cols[0].key;
      const rect = from?.getBoundingClientRect() ?? null;
      if (how === 'push') history.pushState({ ...history.state, lyOpen: true }, '', urlFor(screenId, key));
      else if (how === 'replace') history.replaceState(history.state, '', urlFor(screenId, key));
      if (!close) {
        board.el.classList.add('behind');
        board.el.inert = true;
        banners.hidden = true;
        close = createCloseUp({ ctx, host: body, right, onBack: () => back(), onPlace: place });
        if (!reducedMotion()) close.el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
      }
      close.show(forClose(), screenId, key, rect);
      leftKey = '';
      paintLeft();
      close.el.querySelector('.ly-backbtn')?.focus({ preventScroll: true });
    }

    function shut() {
      if (!close) return;
      issueAt = null;
      const s = close.screen, c = close.col;
      const big = close.el.querySelector('.lx-frame.big > *')?.getBoundingClientRect();
      const old = close;
      close = null;
      old.el.style.pointerEvents = 'none';
      const el = old.el;
      old.destroy();
      body.append(el); // the old view blurs out over the board
      leave(el);
      board.el.classList.remove('behind');
      board.el.inert = false;
      banners.hidden = false;
      rightKey = leftKey = '';
      right.classList.remove('quiet');
      paintLeft();
      paintRight();
      const colKey = data.cols.some((x) => x.key === c) ? c : data.cols[0].key;
      board.focus(s, colKey, { take: true });
      const target = board.frameAt(s, colKey);
      if (target && big && !reducedMotion()) {
        const to = target.getBoundingClientRect();
        if (to.width) {
          target.animate([{ transform: `translate(${big.left + big.width / 2 - (to.left + to.width / 2)}px, ${big.top + big.height / 2 - (to.top + to.height / 2)}px) scale(${big.width / to.width})`, zIndex: 3 }, { transform: 'none', zIndex: 3 }],
            { duration: travel.T * 1000, easing: travel.css });
        }
      }
    }

    function back() {
      if (history.state?.lyOpen) { history.back(); return; } // popstate does the rest
      history.replaceState(history.state, '', location.pathname);
      shut();
    }

    const onPop = () => {
      if (!/\/layout\/?$/.test(location.pathname) || !data) return;
      const q = query();
      if (q) open(q.screen, q.state, { how: 'keep' });
      else shut();
    };
    window.addEventListener('popstate', onPop);

    // ---------- keeping it current ----------
    function paint() {
      const s = state.get();
      if (!s.view) return;
      data = read();
      if (!data) {
        if (mode !== 'empty') {
          close?.destroy();
          close = null;
          board?.destroy();
          board = null;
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
        const unfold = !saved.opened && !query() && data.all.some(({ target }) => ['duo', 'android-fold'].includes(target));
        saved.opened = true;
        board = createBoard({ unfold, onOpen: (id, c, el) => open(id, c, { from: el }),
          tools: [countChip, scenarioBtn, h('button.btn.sm', { type: 'button', onclick: () => library() }, 'Component library')] });
        body.replaceChildren(board.el);
        paintTools();
        board.update(forBoard());
        if (unfold) board.setMode('poses');
        board.enter();
        rightKey = leftKey = '';
        right.classList.remove('quiet');
        paintBanners();
        paintLeft();
        paintRight();
        const asked = takeJump('layout');
        if (asked && !arrived) open(asked.screen, asked.state, { how: 'replace' });
        else if (query()) open(query().screen, query().state, { how: 'keep' });
        return;
      }
      board.update(forBoard());
      paintTools();
      paintBanners();
      paintLeft();
      if (close) {
        if (data.layout.screens.some((x) => x.id === close.screen)) { close.update(forClose()); paintIssue(); } else back();
      } else paintRight();
    }

    state.select((s) => [s.view, s.feature?.files, s.feature?.layoutComponents, s.feature?.componentKit, s.job, s.project?.settings, s.me, s.providers], paint, { now: true });

    frame.onCleanup(keys('mod+Enter', () => {
      if (!close) (mode === 'empty' ? body : right).querySelector('[data-primary]:not([disabled])')?.click();
    }));
    frame.onCleanup(keys('Escape', () => {
      if (ctx.drawer.isOpen) ctx.drawer.close();
      else if (document.querySelector('.shell.left-open')) frame.closeLeft();
      else if (close) { if (!close.unpin()) back(); }
      else if (data && (saved.only.size || saved.scenario)) showAll();
    }, { inFields: true }));

    return () => {
      disposed = true;
      window.removeEventListener('popstate', onPop);
      close?.destroy();
      board?.destroy();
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
