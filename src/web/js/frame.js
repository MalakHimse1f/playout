// The feature workspace: top bar with the steps, left pane, canvas, right pane, drawer, and the job strip.
// It mounts one step module at a time. A step module is:
//
//   export default {
//     id: 'research', label: 'Research',
//     status(view, state) {},   // 'empty' | 'running' | 'ready' | 'needs you' | 'done'
//     mount(ctx) {},            // returns an unmount function (or nothing)
//   };
//
//   ctx = { left, center, right, drawer, state, actions, frame }
//     left, center, right       the three pane elements, empty when mount is called. Fill them.
//     drawer                    { open({ title, sub, body, foot }), close() }
//     state                     { get(), select(selector, fn), subscribe(fn) }; subscriptions end with the step
//     actions                   the store's actions (applyOp, run, stopJob, …)
//     frame                     { projectId, featureId, step, go(stepId), openLeft(), closeLeft(), onCleanup(fn),
//                                 provide({ openDecision, shownDecision }), asked(), preview({ decision, option }) }
//
// `provide` lets the flow map and the log open a decision on the step that shows it, `asked` is the one they
// asked for while another step was up, and `preview` is the option being looked at, for the running total.

import * as R from '/core/record.js';
import { kitLabel } from '/core/kit-checks.js';
import { mountTools } from './bar/tools.js';
import { mountFlow } from './flow/map.js';
import { api } from './api.js';
import { followed, startJob, watch } from './backlog/follow.js';
import { featureKey } from './backlog/model.js';
import { mountBranches } from './branches.js';
import { canRunAgain, sameBuild, stripWords } from './backlog/progress.js';
import { actions, getState, select, subscribe } from './state.js';
import { topBar, seatControl, peopleList, stateBlock, skeleton } from './chrome.js';
import { clear, clock, compact, enter, h, icon, keys, toast } from './ui.js';
import { stepModule } from './steps/index.js';

export const DEFAULT_STEPS = ['brief', 'research', 'decide', 'scope', 'layout', 'spec', 'backlog'];

// Registration seams so Wave 2/3 packages add frame extensions and ready-check jump handlers without editing frame.js.
const FRAME_EXTENSIONS = new Map(); // id -> (ctx) => (() => void) | void
const READY_JUMPS = new Map();      // checkId -> (ctx) => void

export function registerFrameExtension(id, fn) {
  if (typeof id !== 'string' || !id.trim()) throw new Error('Frame extension id must be a nonempty string.');
  if (typeof fn !== 'function') throw new Error('Frame extension must be a function.');
  FRAME_EXTENSIONS.set(id, fn);
}

export function unregisterFrameExtension(id) {
  FRAME_EXTENSIONS.delete(id);
}

export function registerReadyJump(checkId, fn) {
  if (typeof checkId !== 'string' || !checkId.trim()) throw new Error('Ready jump checkId must be a nonempty string.');
  if (typeof fn !== 'function') throw new Error('Ready jump must be a function.');
  READY_JUMPS.set(checkId, fn);
}

export function unregisterReadyJump(checkId) {
  READY_JUMPS.delete(checkId);
}

export function jumpForReadyCheck(checkId, ctx) {
  const fn = READY_JUMPS.get(checkId);
  if (!fn) return false;
  fn(ctx);
  return true;
}

/**
 * Mounts the workspace for one feature in `root`. `navigate(path, { replace })` comes from the router.
 * Returns { unmount, update(params) }: update switches steps without rebuilding the frame.
 */
export function mountFrame(root, { project: projectId, feature: featureId, step }, { navigate }) {
  const cleanups = [];
  let current = null;        // { id, module, unmount, cleanups }
  let wanted = step ?? null;
  let switching = Promise.resolve();
  let offered = {};          // what the step on screen offers the frame's tools
  let wantedDecision = null; // a decision asked for before Decide was up
  let preview = null;        // the option being looked at, not yet chosen
  let flow = null, tools = null;

  // ---------- the frame's elements ----------
  const leftBtn = h('button.icon-btn.left-btn', { type: 'button', attrs: { 'aria-label': 'Show the left pane' }, onclick: () => toggleLeft() }, icon('pane'));
  const steps = h('nav.steps', { attrs: { 'aria-label': 'Steps' } }, h('i.step-ind'));
  const strip = h('div.jobwrap', { style: { display: 'contents' } });
  const crumbs = () => [
    { label: getState().project?.name ?? 'Project', href: `/p/${encodeURIComponent(projectId)}` },
    { label: featureTitle() },
  ];
  const featureTitle = () => {
    const feature = getState().feature;
    const label = kitLabel(feature?.componentKit ?? feature?.record?.kitWork);
    return [feature?.record?.title ?? 'Feature', label].filter(Boolean).join(' · ');
  };
  let top = topBar({ crumbs: crumbs(), center: steps, right: [strip, peopleList(cleanups), seatControl(cleanups)], lead: leftBtn });
  const left = h('aside.left', { attrs: { 'aria-label': 'Left pane' } });
  const center = h('main.center');
  const right = h('aside.right', { attrs: { 'aria-label': 'Details' } });
  const leftScrim = h('div.scrim.for-left', { onclick: () => toggleLeft(false) });
  const drawerScrim = h('div.scrim', { onclick: () => drawer.close() });
  const drawerEl = h('aside.drawer', { attrs: { 'aria-label': 'Panel' } });
  const shell = h('div.shell', left, center, right, leftScrim, drawerScrim, drawerEl);
  const view = h('div.view.ws', top, shell);
  root.append(view);

  // ---------- the drawer and the left pane as a drawer ----------
  const drawer = {
    open({ title, sub, body, foot }) {
      clear(drawerEl,
        h('div.dr-h', h('div', h('h2', title), sub ? h('p', sub) : null), h('button.icon-btn', { type: 'button', attrs: { 'aria-label': 'Close' }, onclick: () => drawer.close() }, icon('x'))),
        h('div.dr-b', body),
        foot ? h('div.dr-f', foot) : null);
      drawerEl.classList.add('on');
      drawerScrim.classList.add('on');
      drawerEl.querySelector('.icon-btn')?.focus({ preventScroll: true });
      tools?.sync();
    },
    close() {
      drawerEl.classList.remove('on');
      drawerScrim.classList.remove('on');
      tools?.sync();
    },
    get isOpen() { return drawerEl.classList.contains('on'); },
  };
  const branches = mountBranches(shell, { state: { get: getState, select, subscribe }, actions,
    frame: { projectId, featureId, closeLeft: () => toggleLeft(false) }, closeDrawer: () => drawer.close() });
  top.querySelector('.top-r').prepend(branches.button);
  cleanups.push(branches.unmount);
  const openDecision = (id) => {
    if (current?.id === 'decide' && offered.openDecision) offered.openDecision(id);
    else { wantedDecision = id; go('decide'); }
  };
  const store = { get: getState, select, subscribe };
  const workspace = { projectId, featureId, drawer, go: (id) => go(id), current: () => current?.id, openDecision };
  flow = mountFlow(shell, { state: store, actions, frame: { ...workspace, steps: () => stepIds(),
    shownDecision: () => offered.shownDecision?.() ?? null, closeLeft: () => toggleLeft(false), closeBranches: () => branches.close() } });
  tools = mountTools({ state: store, actions, flow, frame: { ...workspace, preview: () => preview } });
  top.querySelector('.top-r').prepend(...tools.elements);
  branches.button.addEventListener('click', () => flow.close({ restore: false }), true);
  cleanups.push(tools.destroy, flow.destroy);
  function toggleLeft(open = !shell.classList.contains('left-open')) {
    shell.classList.toggle('left-open', open);
    leftBtn.setAttribute('aria-expanded', String(open));
    if (open) left.querySelector('button, a')?.focus({ preventScroll: true });
  }
  // In drawer mode, picking something in the left pane closes it.
  left.addEventListener('click', (e) => {
    if (flow?.isOpen && e.target.closest('a[href], button')) flow.close({ restore: false });
    if (shell.classList.contains('left-open') && e.target.closest('a[href], button:not([data-keep-open])')) setTimeout(() => toggleLeft(false), 120);
  });
  cleanups.push(keys('Escape', () => {
    if (drawer.isOpen) drawer.close();
    else if (shell.classList.contains('left-open')) toggleLeft(false);
  }, { inFields: true }));
  cleanups.push(keys('[', () => toggleLeft()));

  // ---------- steps in the top bar ----------
  const stepIds = () => {
    const s = getState();
    const list = s.feature?.record
      ? R.effectiveSteps(s.feature.record, s.project?.settings ?? {})
      : s.project?.settings?.playbook?.steps;
    return Array.isArray(list) && list.length ? list : DEFAULT_STEPS;
  };
  let builtFor = '';
  let stepKeys = [];
  cleanups.push(() => stepKeys.forEach((off) => off()));
  function buildSteps() {
    const ids = stepIds();
    if (ids.join() === builtFor) return;
    builtFor = ids.join();
    steps.replaceChildren(h('i.step-ind'), ...ids.map((id, i) => {
      const mod = stepModule(id);
      return h('button.step', { type: 'button', data: { step: id }, title: `${mod.label} (${i + 1})`, onclick: () => { flow.close({ restore: false }); go(id); } }, mod.label, h('i.mk', { data: { s: 'empty' } }));
    }));
    stepKeys.forEach((off) => off());
    stepKeys = ids.slice(0, 9).map((id, i) => keys(String(i + 1), () => go(id)));
    syncSteps(true);
  }
  function syncSteps(first = false) {
    const s = getState();
    for (const btn of steps.querySelectorAll('.step')) {
      const id = btn.dataset.step;
      btn.classList.toggle('on', id === current?.id);
      btn.setAttribute('aria-current', id === current?.id ? 'step' : 'false');
      const mark = btn.querySelector('.mk');
      const status = s.view ? safeStatus(stepModule(id), s) : 'empty';
      if (mark.dataset.s !== status) {
        const landed = status === 'done' && mark.dataset.s !== 'empty' && !first;
        mark.dataset.s = status;
        btn.title = `${stepModule(id).label}${status === 'empty' ? '' : `: ${status}`}`;
        if (landed) { mark.classList.remove('land'); void mark.offsetWidth; mark.classList.add('land'); }
      }
    }
    moveIndicator(first);
  }
  function moveIndicator(instant) {
    const ind = steps.querySelector('.step-ind');
    const on = steps.querySelector('.step.on');
    ind.style.opacity = on ? '1' : '0';
    if (!on) return;
    if (instant) ind.style.transition = 'none';
    ind.style.width = `${on.offsetWidth}px`;
    ind.style.transform = `translateX(${on.offsetLeft}px)`;
    if (instant) { void ind.offsetWidth; ind.style.transition = ''; }
  }
  const ro = new ResizeObserver(() => moveIndicator(true));
  ro.observe(steps);
  cleanups.push(() => ro.disconnect());

  // ---------- which step, and switching ----------
  function defaultStep() {
    const s = getState();
    const ids = stepIds();
    const statuses = ids.map((id) => safeStatus(stepModule(id), s));
    const i = statuses.findIndex((st) => st === 'running' || st === 'needs you');
    if (i >= 0) return ids[i];
    const lastDone = statuses.lastIndexOf('done');
    return ids[Math.min(lastDone + 1, ids.length - 1)] ?? ids[0];
  }
  function go(id, { replace = false } = {}) {
    if (!id || id === current?.id) return;
    navigate(`/p/${encodeURIComponent(projectId)}/f/${encodeURIComponent(featureId)}/${encodeURIComponent(id)}`, { replace });
  }

  function mountStep(id) {
    switching = switching.then(() => doMount(id));
    return switching;
  }
  async function doMount(id) {
    if (current?.id === id) return;
    const ids = stepIds();
    if (!ids.includes(id)) { go(defaultStep(), { replace: true }); return; }
    branches.step(id);
    const panes = [left, center, right];
    if (current) {
      // blur the old step out, quickly
      await Promise.all(panes.map((p) => p.firstElementChild ? p.animate?.([{ opacity: 1, filter: 'blur(0)' }, { opacity: 0, filter: 'blur(6px)' }], { duration: 140, easing: 'ease-out', fill: 'forwards' }).finished.catch(() => {}) : null));
      stopStep();
    }
    for (const p of panes) { p.replaceChildren(); p.getAnimations?.().forEach((a) => a.cancel()); p.classList.remove('quiet'); }
    const module = stepModule(id);
    const stepCleanups = [];
    const ctx = {
      left, center, right, drawer,
      state: {
        get: getState,
        select: (selector, fn, opts) => { const off = select(selector, fn, opts); stepCleanups.push(off); return off; },
        subscribe: (fn) => { const off = subscribe(fn); stepCleanups.push(off); return off; },
      },
      actions,
      frame: {
        projectId, featureId, step: id,
        go: (to) => go(to),
        openDecision,
        openLeft: () => toggleLeft(true),
        closeLeft: () => toggleLeft(false),
        onCleanup: (fn) => stepCleanups.push(fn),
        provide: (api) => { offered = api; },
        asked: () => { const asked = wantedDecision; wantedDecision = null; return asked; },
        preview: (pick) => { preview = pick; tools.sync(); },
      },
    };
    current = { id, module, cleanups: stepCleanups, unmount: null };
    flow.step();
    try {
      current.unmount = module.mount(ctx) ?? null;
    } catch (error) {
      console.error(error);
      clear(center, h('div.fill', stateBlock({ title: 'This step could not be shown', text: error.message, glyph: 'doc' })));
    }
    for (const p of panes) for (const [i, child] of [...p.children].entries()) if (i < 6) enter(child, { i, y: 8, blur: 6 });
    syncSteps();
    document.title = `${module.label} · ${getState().feature?.record?.title ?? featureId} · Playout`;
  }
  function stopStep() {
    if (!current) return;
    try { current.unmount?.(); } catch (error) { console.error(error); }
    for (const fn of current.cleanups) try { fn(); } catch (error) { console.error(error); }
    current = null;
    offered = {};
    preview = null;
    drawer.close();
  }

  // ---------- loading the feature ----------
  function showLoading() {
    clear(left, h('div.pane-h', h('span.skel.t')), skeleton(6));
    clear(center, h('div.canvas'));
    clear(right, skeleton(5));
  }
  function showError(text) {
    clear(left);
    clear(right);
    clear(center, h('div.canvas', h('div.fill', { style: { height: '100%' } }, stateBlock({
      glyph: 'doc', title: 'This feature could not be opened', text,
      acts: [h('button.btn.pri', { type: 'button', onclick: () => load() }, 'Try again'), h('a.btn', { href: `/p/${encodeURIComponent(projectId)}` }, 'Back to the project')],
    }))));
  }
  async function load() {
    showLoading();
    const record = await actions.openFeature(projectId, featureId);
    if (!record) { showError(getState().errors.feature ?? getState().errors.project ?? 'The server did not answer.'); return; }
    top.querySelector('.crumb')?.replaceWith(topBar({ crumbs: crumbs() }).querySelector('.crumb'));
    buildSteps();
    const id = wanted && stepIds().includes(wanted) ? wanted : defaultStep();
    if (id !== wanted) go(id, { replace: true });
    await mountStep(id);
  }

  cleanups.push(select((s) => s.view, () => { if (current) syncSteps(); }, { now: false }));
  cleanups.push(select((s) => s.job, () => { if (current) syncSteps(); }, { now: false }));
  cleanups.push(select((s) => [s.project?.settings?.playbook?.steps, s.view?.effectiveSteps?.join(',')], () => {
    if (!current) return;
    buildSteps();
    if (!stepIds().includes(current.id)) go(defaultStep(), { replace: true });
  }, { now: false }));
  cleanups.push(select(featureTitle, (title) => { const b = top.querySelector('.crumb b'); if (b && title) b.textContent = title; }, { now: false }));
  cleanups.push(jobStrip(strip));
  for (const ext of FRAME_EXTENSIONS.values()) {
    try {
      const off = ext({ projectId, featureId, top, shell, drawer, state: store, actions, go, openDecision, stepIds, jumpForReadyCheck });
      if (typeof off === 'function') cleanups.push(off);
    } catch (error) { console.error(error); }
  }
  load();

  return {
    update({ step: next }) {
      wanted = next ?? null;
      if (!getState().view) return;
      mountStep(next ?? defaultStep());
    },
    unmount() {
      stopStep();
      for (const fn of cleanups) try { fn(); } catch (error) { console.error(error); }
      actions.closeFeature();
    },
  };
}

const safeStatus = (module, s) => {
  try { return module.status?.(s.view, s) ?? 'empty'; } catch { return 'empty'; }
};

// ---------- the job strip ----------

/**
 * What the agent is doing right now: the job and the part of it at hand, provider and model, a live line,
 * elapsed time, Stop. When the run ends: tokens and time, then it leaves by itself. A failed run says why and,
 * where the same run can be started again, offers it. When nothing runs it shows nothing.
 */
export function jobStrip(host) {
  let el = null, timer = null, hideTimer = null, hiding = null, shownId = null;

  const keyOf = (record) => (id) => {
    const n = record?.stage?.plan?.orders?.findIndex((o) => o.id === id) ?? -1;
    return n < 0 ? id : `${featureKey(record.title)}-${n + 1}`;
  };

  async function runAgain(job) {
    const { project, feature } = getState();
    if (job.kind === 'run') {
      const saved = feature?.record?.stage;
      const retryFacts = job.stage === 'facts' && job.request?.from === 'ground' && job.request.to === 'facts'
        && saved?.ground && (!job.plan.includes('research') || saved.research);
      await actions.run(retryFacts ? { from: 'facts', to: 'facts' } : job.request);
    }
    else if (job.kind === 'review') await startJob(() => api.review(project.id, feature.id));
    else await startJob(() => api.build(project.id, feature.id, sameBuild(job.request, followed(job.id)?.events, feature.record) ?? undefined));
  }

  const render = () => {
    const { job, me, feature } = getState();
    clearInterval(timer);
    if (job?.state !== 'done' || job.id !== hiding) { clearTimeout(hideTimer); hiding = null; }
    if (!job) { if (el) { const old = el; el = null; old.classList.add('out'); setTimeout(() => old.remove(), 300); } shownId = null; return; }
    const words = stripWords(job, followed(job.id), keyOf(feature?.record));
    const model = [job.provider, job.model].filter(Boolean).join(' · ');
    const elapsed = h('span.job-n', clock((job.ended ? Date.parse(job.ended) : Date.now()) - Date.parse(job.started)));
    const text = words.line ?? (job.tokens ? `${compact(job.tokens)} tokens` : 'Finished');
    const line = h('span.job-l', { title: text }, text);
    const lead = h('span.job-t', { title: [words.title, words.what, words.agent ? model : ''].filter(Boolean).join(' · ') },
      h('b', words.title), words.what ? h('em.job-w', words.what) : null, words.agent && model ? h('span', model) : null);
    const dismiss = () => h('button.btn', { type: 'button', attrs: { 'aria-label': 'Dismiss' }, onclick: () => actions.clearJob() }, icon('x'));
    let tail;
    if (job.state === 'running') {
      tail = [elapsed, h('button.btn', { type: 'button', onclick: () => actions.stopJob(), title: 'Stop this run' }, 'Stop')];
      timer = setInterval(() => { elapsed.textContent = clock(Date.now() - Date.parse(job.started)); }, 1000);
    } else if (job.state === 'done') {
      tail = [elapsed, dismiss()];
      if (hiding !== job.id) { hiding = job.id; hideTimer = setTimeout(() => actions.clearJob(), 7000); }
    } else {
      const again = me?.owner !== false && canRunAgain(job);
      tail = [again ? h('button.btn', { type: 'button', onclick: (e) => { const button = e.currentTarget; button.disabled = true; runAgain(job).finally(() => { button.disabled = false; }); } }, 'Run again') : null, dismiss()];
    }
    const next = h(`div.job.${job.state}`, { attrs: { role: 'status', 'aria-live': 'polite' } }, h('i.job-dot'), lead, line, tail, h('span.job-bar', h('i')));
    if (el && shownId === job.id) {
      const prevLine = el.querySelector('.job-l')?.textContent;
      const focused = el.contains(document.activeElement) ? document.activeElement.textContent : null;
      next.style.animation = 'none';
      el.replaceWith(next);
      if (focused !== null) [...next.querySelectorAll('button')].find((b) => b.textContent === focused)?.focus({ preventScroll: true });
      if (prevLine !== line.textContent) line.classList.add('tick');
    } else {
      el?.remove();
      host.append(next);
    }
    el = next;
    shownId = job.id;
  };
  const off = select((s) => [s.job, s.me, s.feature?.record], render);
  const unfollow = watch(render);
  return () => { off(); unfollow(); clearInterval(timer); clearTimeout(hideTimer); };
}
