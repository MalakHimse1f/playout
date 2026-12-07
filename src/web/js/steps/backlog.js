// Backlog: where every route ends (PL-528). Its center is one item list: the backlog items proposed from the spec
// and wireframes, edited, dropped and written once (backlog/items.js), then the written items with each one's work
// orders inside it, one per scenario, on a list like a tracker's with a plan strip over it. The selected order is on
// the right, and two pages of measurement: what the review found and what it all cost.
// Left: views. Center: the item list, Review, or Runs and cost. Right: the item being edited, the slice, one order,
// or the page's summary.

import { conceptOf } from '/core/concept.js';
import { layoutMatchesChoices } from '/core/record.js';
import { renderBacklog } from '/core/render.js';
import { verdictState } from '/core/verdicts.js';
import { skeleton, stateBlock } from '../chrome.js';
import { disclosure } from '../controls.js';
import { compose, threadSections } from '../decide/threads.js';
import { clear, clock, enter, h, icon, keys, plural, toast } from '../ui.js';
import { agentsState } from './common.js';
import { accept, confirmBuild, confirmReview, exportFiles, gates, handOff, isOwner, kbd, planAgain, setInflight, setOrder } from '../backlog/commands.js';
import { featureFiles, recall, remember } from '../backlog/files.js';
import { copyItem } from '../backlog/handoff.js';
import { tally } from '../backlog/progress.js';
import { itemList } from '../backlog/items.js';
import { backlogList, viewButton } from '../backlog/list.js';
import { liveJobs } from '../backlog/live.js';
import { GROUPINGS, VIEWS, backlogModel, buildSet, openOrders, viewById, viewCount, viewLabel, whyNotBuild } from '../backlog/model.js';
import { orderPane, scenarioPane, setupSection, summaryPane } from '../backlog/pane.js';
import { reviewPage, reviewPane } from '../backlog/review.js';
import { nextSlice, pastSlice, sliceNumber } from '../backlog/signoff.js';
import { verdictContext } from '../backlog/verdicts.js';
import { jump, takeJump } from '../layout/jump.js';
import { paintRuns, runsPage, runsPane, sliceMeasured } from '../backlog/runs.js';
import { planStrip } from '../backlog/strip.js';

const isBuildJob = (job) => job?.state === 'running' && ['build', 'review'].includes(job.kind);
const isPlanJob = (job) => job?.state === 'running' && (job.stage === 'plan' || (job.kind === 'run' && job.plan?.includes('plan')));

export default {
  id: 'backlog',
  label: 'Backlog',

  status(view, state) {
    const job = state?.job;
    if (isBuildJob(job) || (job?.state === 'running' && job.stage === 'plan')) return 'running';
    const orders = view?.record?.stage?.plan?.orders;
    // PL-528: items written and no work orders yet: a concept is done here, a feature plans them next.
    if (!orders?.length) return view?.record?.backlogItems?.length ? (conceptOf(view.record) ? 'done' : 'ready') : 'empty';
    const stateOf = (o) => view.record.orders[o.id]?.state;
    if (orders.some((o) => stateOf(o) === 'question')) return 'needs you';
    // Built is not finished: every scenario needs a verdict, met or accepted (core/verdicts.js).
    const after = verdictState(view.record);
    if (after.built && (after.needs.length || after.checksFailed)) return 'needs you';
    return after.finished ? 'done' : 'ready';
  },

  mount(ctx) {
    const { left, center, right, drawer, state, actions, frame } = ctx;
    const p = frame.projectId, f = frame.featureId;
    const VIEW_KEY = `playout.bl.view.${p}/${f}`;
    const SEL_KEY = `playout.bl.sel.${p}/${f}`;
    const GROUP_KEY = 'playout.bl.group';

    let alive = true;
    // Another step can open a view here: the Spec opens Review after it sends a miss back to a builder.
    // A concept's Make a backlog opens this step with the concept to propose from (PL-528).
    const jumped = takeJump('backlog');
    let viewId = viewById(jumped?.view ?? recall(VIEW_KEY)).id;
    let group = GROUPINGS.some((g) => g.id === recall(GROUP_KEY)) ? recall(GROUP_KEY) : 'state';
    let selected = recall(SEL_KEY);
    let thread = null; // the comment open in the right pane
    let model = null;
    let preview = null;
    let walk = null;              // the sign-off walk-through on the Review page (backlog/signoff.js)
    let screen = '';
    let paneKey = '';
    let queued = false;
    let liveSig = 'none';
    let jobSig = '';
    const picked = new Set();
    const drafts = new Map();     // unsent questions for work orders
    const openRuns = new Set();   // run rows unfolded on Runs and cost
    const folds = new Map();      // fold key → open or shut, as a person last left it

    // ---------- the panes ----------
    const views = h('div.pane-b.bl-views');
    const foot = h('div.pane-f');
    const leftSub = h('p', 'The slice as work orders');
    left.append(h('div.pane-h', h('h2', 'Backlog'), leftSub), views, foot);
    const inner = h('div.bl-in');
    const doc = h('div.doc.bl', inner);
    center.append(doc);

    /** Renders soon, once, however many things changed at the same moment. */
    const paint = () => {
      if (queued) return;
      queued = true;
      queueMicrotask(() => { queued = false; if (alive) render(); });
    };

    const files = featureFiles(p, f, paint);
    // After Write the written list is read from its top: scrolled up, its heading holding the focus Write had.
    const onWritten = () => {
      for (let el = inner; el; el = el.parentElement) if (el.scrollTop) el.scrollTop = 0;
      const heading = inner.querySelector('h1, h2');
      if (!heading) return;
      if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
      heading.focus({ preventScroll: true });
    };
    const items = itemList({ projectId: p, featureId: f, frame, onChange: paint, onWritten });
    // Under the order list, while its orders belong to no backlog item yet: one way to propose them (PL-528).
    const itemsNote = h('p.bl-warn.bl-it-note', { hidden: true });
    const live = liveJobs({
      projectId: p, featureId: f, state, actions,
      onChange: () => {
        const now = live.get();
        const sig = now ? JSON.stringify([now.id, [...now.orders], now.checks.map((c) => [c.name, c.state]), now.doing,
          [...(now.agents ?? [])], now.stopping, now.save?.phase, now.save?.branch, now.save?.commits?.length]) : 'none';
        if (sig !== liveSig) { liveSig = sig; paint(); } else if (now) list.tick(now);
      },
      onEnd: () => { files.sync(state.get(), { force: true }); paint(); },
    });
    const list = backlogList({
      onOpen: (key) => open(key),
      onPick: (id) => pick(id),
      onGroup: (id) => { group = id; remember(GROUP_KEY, id); render(); },
      onView: (id) => showView(id),
      onClearPick: () => { picked.clear(); render(); },
      onBuildPicked: () => { const set = buildSet(model, [...picked]); build(set.orders.map((x) => x.id), set); },
      onCopy: (what, label) => copy(what, label),
    });
    const strip = planStrip({
      onSelect: (id) => open(id, { reveal: true }),
      onPreview: (states) => { preview = states; paint(); },
      onLimit: (n) => setInflight(actions, state.get(), n),
      zoomKey: `playout.bl.zoom.${p}/${f}`,
    });

    // ---------- doing things ----------
    function open(key, { reveal = true, focus = false } = {}) {
      if (viewById(viewId).page) viewId = 'all';
      if (model?.byId.has(key) && !model.items.filter(viewById(viewId).test).some((x) => x.id === key)) viewId = 'all';
      if (!model?.byId.has(key) && key.startsWith('none:') && viewId !== 'all') viewId = 'all';
      remember(VIEW_KEY, viewId);
      if (key !== selected) thread = null;
      selected = key;
      remember(SEL_KEY, key);
      frame.closeLeft();
      render();
      const row = list.row(key);
      if (focus) row?.focus({ preventScroll: true });
      if (reveal) row?.scrollIntoView({ block: 'nearest' });
    }
    function close() {
      const was = selected;
      selected = null;
      thread = null;
      remember(SEL_KEY, null);
      render();
      if (was && right.contains(document.activeElement) === false) list.row(was)?.focus({ preventScroll: true });
    }
    function showView(id) {
      const changed = id !== viewId;
      walk = null;
      viewId = viewById(id).id;
      remember(VIEW_KEY, viewId);
      frame.closeLeft();
      render();
      if (changed) doc.scrollTo({ top: 0, behavior: 'instant' });
    }
    function pick(id) {
      const item = model?.byId.get(id);
      if (!item) return;
      const added = !picked.has(id) && buildSet(model, [...picked]).added.some((x) => x.id === id);
      if (added) {
        // An order that comes first is unselected with whatever picked order waits for it.
        const needing = [...picked].filter((p) => model.byId.get(p)?.unbuiltBefore.includes(id));
        for (const p of needing) picked.delete(p);
        toast(`${needing.map((p) => model.byId.get(p).key).join(', ')} ${needing.length === 1 ? 'waits' : 'wait'} for ${item.key}, so ${needing.length === 1 ? 'it is' : 'they are'} unselected too.`, { quiet: true });
      } else if (picked.has(id)) picked.delete(id);
      else {
        const why = live.get() ? 'A build is running.' : gates(state.get(), null).build?.text ?? whyNotBuild(model, item);
        if (why) { toast(why, { quiet: true }); return; }
        picked.add(id);
      }
      render();
    }

    async function build(ids, set) {
      const s = state.get();
      const why = gates(s, live.get()).build;
      if (why) { toast(why.text, { quiet: true }); return; }
      if (!model) return;
      const what = set ?? openOrders(model);
      await confirmBuild(s, model, what, ids, actions, async (crew) => {
        const started = await live.build(ids, crew);
        if (started) {
          picked.clear();
          strip.reset();
          if (viewById(viewId).page) showView('all');
          else { render(); doc.scrollTo({ top: 0 }); }
        }
        return started;
      });
    }
    async function review() {
      const s = state.get();
      const why = gates(s, live.get()).review;
      if (why) { toast(why.text, { quiet: true }); return; }
      await confirmReview(s, async () => {
        const started = await live.review();
        if (started) showView('review');
        return started;
      });
    }

    async function readOrder(item, path) {
      const title = `${item.key} ${item.order.title}`;
      drawer.open({ title, sub: path, body: skeleton(9) });
      try {
        const text = await files.text(path);
        if (text == null) throw new Error('The file is gone. Export the files again.');
        drawer.open({
          title, sub: path, body: h('pre.bl-md', text),
          foot: [
            h('a.btn', { href: files.url(path), target: '_blank', rel: 'noopener' }, 'Open in a tab'),
            h('button.btn.pri', { type: 'button', onclick: () => copy({ order: item.id }, item.key) }, 'Copy'),
          ],
        });
      } catch (error) {
        drawer.open({ title, sub: path, body: stateBlock({ title: 'The file could not be read', text: error.message, acts: [h('button.btn.sm', { type: 'button', onclick: () => readOrder(item, path) }, 'Try again')] }) });
      }
    }

    const reload = () => files.sync(state.get(), { force: true });

    // ---------- one work order: copied for an agent, downloaded with the rest, asked about ----------
    // The download is written here from the record. A copy asks the server, which writes the files it points to first.
    const forFiles = () => {
      const s = state.get();
      return { record: s.view.record, settings: { ...s.project.settings, layoutComponents: s.feature.layoutComponents ?? s.project.settings.layoutComponents } };
    };
    /** One item for any coding agent: what it is, where its files are, where it stands, how to report back. */
    function copy(what, label) {
      const now = live.get();
      const building = now?.kind === 'build' ? [...now.orders].filter(([, st]) => st === 'inflight' || st === 'queued').map(([id]) => id) : [];
      return copyItem(state.get(), what, { label, building });
    }
    function downloadBacklog() {
      try {
        const { record, settings } = forFiles();
        const href = URL.createObjectURL(new Blob([`${JSON.stringify(renderBacklog(record, settings), null, 2)}\n`], { type: 'application/json' }));
        h('a', { href, download: 'backlog.json' }).click();
        setTimeout(() => URL.revokeObjectURL(href), 10000);
      } catch (error) {
        toast(error.message, { quiet: true });
      }
    }
    async function commentOnOrder(item) {
      const id = await compose(actions, { on: { kind: 'order', ref: item.id }, about: `Work order ${item.key}: ${item.order.title}` });
      if (id) openThread(id);
    }
    function openThread(id) { thread = id; render(); }
    async function ask(item, text, holds, draft) {
      const ok = holds ? await actions.applyOp('setOrderState', item.id, 'question', text)
        : await actions.applyOp('comment', { on: { kind: 'order', ref: item.id }, kind: 'question', text });
      if (!ok) return;
      drafts.delete(draft);
      toast(holds ? `Question sent to product. ${item.key} is held until it is answered` : 'Question sent to product');
      render();
    }
    function threadPane(comment) {
      const s = state.get();
      const record = s.view.record;
      const look = {
        decision: (id) => s.view.decisions.find((d) => d.id === id) ?? null,
        fact: (id) => s.view.facts.find((f) => f.id === id) ?? null,
        settled: (id) => (record.stage.decisions?.settled ?? []).find((l) => l.id === id) ?? null,
        unit: s.project.settings.unit ?? 'days',
        kits: s.kits,
      };
      return threadSections({ ...ctx, repaint: () => render() }, comment, look, { onClose: () => { thread = null; render(); } });
    }

    function paneContext(s, now) {
      const gate = gates(s, now);
      return {
        s, live: now, gate, actions, drafts, frame,
        stop: () => live.stop(),
        // The verdict of every scenario after a build, and what a person does about each (backlog/verdicts.js).
        verdicts: verdictContext({
          s, actions, live: now?.kind === 'review' ? now : null, why: gate.review?.text ?? null,
          files: { has: files.has, url: files.url },
          send: async (ids) => { if (await live.send(ids)) showView('review'); },
          change: (id) => jump(frame, 'spec', { scenario: id, change: true }),
        }),
        // How many orders are selected in the list: the bar under the list builds those, so the pane's build steps back.
        picking: now ? 0 : picked.size,
        files: { ...files.get(), url: files.url, has: files.has },
        open: (id) => open(id),
        view: showView,
        go: (to) => frame.go(to),
        openDecision: frame.openDecision,
        close,
        build, review, reload, readOrder,
        copy, downloadBacklog, openThread, ask, comment: commentOnOrder,
        handOff: () => handOff(actions, state.get().view),
        accept: () => accept(actions, state.get().view),
        export: async () => { await exportFiles(actions, state.get()); reload(); },
        planAgain: () => planAgain(state.get(), actions),
        setOrder: (item, what) => setOrder(actions, state.get(), item, what),
        repaint: () => render(),
        walk,
        walkTo: (next) => { walk = next; render(); doc.scrollTo({ top: 0, behavior: 'instant' }); },
        // A fold stays as the person left it, however often its page or pane is redrawn.
        fold: (props) => disclosure({ ...props, open: folds.get(props.key) ?? props.open, onToggle: (on) => folds.set(props.key, on) }),
      };
    }

    // ---------- left: the views ----------
    function paintViews(s) {
      const record = s.view?.record;
      // A concept plans no work orders here (PL-528): its items are its backlog, so there are no order views to pick.
      leftSub.textContent = record && conceptOf(record) ? 'The concept as backlog items' : 'The slice as work orders';
      if (record && conceptOf(record)) {
        clear(views, h('p.bl-it-side', 'A concept\'s items are built from their folders in the backlog. It has no work orders here.'));
        clear(foot, h('a.lk', { href: `/p/${encodeURIComponent(p)}/settings` }, 'Project settings'));
        return;
      }
      const rv = files.get().review;
      const count = (v) => {
        if (v.id === 'runs') return record?.runs?.length ?? 0;
        if (v.id === 'review') return rv ? `${tally(rv.checks).passed}/${tally(rv.checks).ran}` : '';
        return viewCount(model, v.id) ?? 0;
      };
      const focused = views.contains(document.activeElement) ? document.activeElement.dataset.view : null;
      clear(views, ['Work', 'Later', 'Build'].map((name) => [
        h('h4', name === 'Work' ? 'Views' : name),
        VIEWS.filter((v) => v.group === name).map((v) => h(`button.bl-view${viewId === v.id ? '.on' : ''}`, {
          type: 'button', data: { view: v.id }, attrs: { 'aria-current': viewId === v.id ? 'page' : 'false' }, onclick: () => showView(v.id),
        }, h('span', viewLabel(v, record && sliceNumber(record))), h('em', String(count(v))))),
      ]));
      if (model && !model.broken) {
        const h0 = model.slice.handoff;
        views.append(h('h4', 'Parent item'), h('dl.kvl',
          h('dt', `Slice ${sliceNumber(record)}`), h('dd', model.slice.label),
          h('dt', 'Spec'), h('dd.mono', model.specVersion || 'none'),
          h('dt', 'Handed off'), h('dd', h0 ? h0.by : 'not yet'),
          h('dt', 'Accepted'), h('dd', h0?.accepted ? h0.accepted.by : h0?.released ? 'not asked for' : 'not yet'),
          h('dt', 'Done'), h('dd.mono', `${model.done} of ${model.items.length}`)),
        h('div.meter.bl-done-meter', h('i', { style: { '--v': model.done / model.items.length } })));
      }
      if (focused) views.querySelector(`[data-view="${focused}"]`)?.focus({ preventScroll: true });
      clear(foot,
        h('span', h('kbd', '↑'), ' ', h('kbd', '↓'), ' rows · ', h('kbd', '⏎'), ' open · ', h('kbd', 'X'), ' select · ', h('kbd', 'P'), ' preview'),
        h('a.lk', { href: `/p/${encodeURIComponent(p)}/settings` }, 'Project settings'));
    }

    // ---------- center ----------
    function setScreen(name) {
      if (screen === name) return false;
      screen = name;
      inner.className = `bl-in bl-on-${name}`;
      inner.replaceChildren();
      return true;
    }
    const arrive = () => [...inner.children].forEach((el, i) => { if (!el.hidden && i < 7) enter(el, { i, y: 10, blur: 6 }); });

    /** Redraws a page without losing what a person has unfolded or where they were. */
    function repaintPage(nodes, fresh) {
      inner.classList.toggle('quiet', !fresh);
      const held = !fresh && inner.contains(document.activeElement) ? document.activeElement.dataset.k : null;
      clear(inner, nodes);
      if (held) inner.querySelector(`[data-k="${CSS.escape(held)}"]`)?.focus({ preventScroll: true });
      if (fresh) arrive();
    }

    function needs(s) {
      const { view } = s;
      const record = view.record;
      const factsOpen = view.facts.filter((x) => record.facts[x.id]?.state !== 'confirmed');
      const undecided = view.path.filter((d) => !record.choices[d.id]);
      return [
        { ok: view.has.facts && !factsOpen.length, name: 'Facts confirmed', text: !view.has.facts ? 'Research has not listed them yet.' : factsOpen.length ? `${plural(factsOpen.length, 'fact')} to confirm.` : `All ${view.facts.length} confirmed.`, step: view.has.facts ? 'decide' : 'research' },
        { ok: view.has.decisions && !undecided.length, must: true, name: 'Decisions chosen', text: !view.has.decisions ? 'There are no decisions yet.' : undecided.length ? `${plural(undecided.length, 'decision')} still open.` : 'Every decision on the path is chosen.', step: 'decide' },
        { ok: view.has.layout && layoutMatchesChoices(record), must: true, name: 'Layout drawn', text: !view.has.layout ? 'The screens have not been drawn.' : layoutMatchesChoices(record) ? `${plural(record.stage.layout.screens.length, 'screen')} drawn.` : 'Drawn for other choices. Draw the screens again.', step: 'layout' },
      ];
    }

    function planGate(s) {
      if (!isOwner(s.me)) return { text: 'Only the person running Playout can start agents.' };
      if (s.job?.state === 'running') return { text: 'A run is going on. Wait for it or stop it.' };
      const missing = needs(s).find((x) => x.must && !x.ok);
      if (missing) return { text: `First: ${missing.name.toLowerCase()}.`, step: missing.step };
      const agent = agentsState(s.providers, s.project.settings, 'plan');
      if (s.providers && !agent.ok) return { text: `The plan runs on ${agent.route.provider}, which is not ready on this machine.`, settings: true };
      return null;
    }

    const runPlan = () => {
      const why = planGate(state.get());
      if (why) { toast(why.text, { quiet: true }); return; }
      actions.run({ stage: 'plan' });
    };

    const ghost = (running) => h(`div.bl-ghost${running ? '.run' : ''}`, { attrs: { 'aria-hidden': 'true' } },
      [[0, 22], [22, 30], [52, 18], [30, 26], [70, 24]].map(([from, width], i) => h('div', h('i', { style: { left: `${from}%`, width: `${width}%`, '--i': i } }))));

    function paintNoPlan(s) {
      const running = isPlanJob(s.job);
      const fresh = setScreen(running ? 'planning' : 'noplan');
      const head = h('header.bl-page-h',
        h('div.bl-page-t', viewButton(null, viewId, showView, 'Views'), h('h1', running ? 'Planning the work orders' : 'No work orders yet')),
        h('p', `The plan splits slice ${sliceNumber(s.view.record)} into work orders, one per scenario, and works out what waits for what and what can run side by side.`));
      if (running) {
        const mine = s.job.stage === 'plan';
        repaintPage([head, ghost(true),
          h('div.bl-planning', { attrs: { role: 'status' } }, h('i.job-dot'),
            h('div', h('b', mine ? 'An agent is writing the plan' : 'A run is on its way to the plan'), h('code.bl-jobline', s.job.line || 'Working')),
            h('span.bl-elapsed', clock(Date.now() - Date.parse(s.job.started))),
            isOwner(s.me) ? h('button.btn.sm', { type: 'button', onclick: () => actions.stopJob() }, icon('stop'), 'Stop') : null)], fresh);
        return;
      }
      const why = planGate(s);
      const failed = s.job?.state === 'failed' && s.job.stage === 'plan';
      repaintPage([head, nextSlice(s.view.record), ghost(false),
        failed ? h('p.bl-warn', h('b', 'The last plan run failed. '), (s.job.error ?? '').replace(/^[a-z]/, (c) => c.toUpperCase())) : null,
        h('ol.bl-needs', needs(s).map((x) => h(`li${x.ok ? '.ok' : ''}`,
          h('i.bl-need-m', { attrs: { 'aria-label': x.ok ? 'done' : 'not yet', role: 'img' } }, x.ok ? icon('ok') : null),
          h('div', h('b', x.name), h('span', x.text)),
          h('button.btn.sm', { type: 'button', onclick: () => frame.go(x.step) }, x.ok ? 'Look' : x.step === 'research' ? 'Open Research' : x.step === 'layout' ? 'Open Layout' : 'Open Decide')))),
        h('div.bl-need-go',
          h('button.btn.pri', { type: 'button', disabled: Boolean(why), onclick: runPlan }, 'Run the plan', why ? null : kbd()),
          why ? h('span', why.text) : h('span', 'One agent run. It changes nothing in your app.'))], fresh);
    }

    function noPlanPane(s) {
      const running = isPlanJob(s.job);
      const why = planGate(s);
      return [
        h('div.sec', h('div.sec-k', h('span', `Slice ${sliceNumber(s.view.record)}`), h('span.tag', running ? 'planning' : 'not planned')),
          h('h3', running ? 'Being planned' : why?.step ? 'Not ready to plan' : 'Ready to plan'),
          h('p', running ? 'The work orders appear here when the run ends.' : 'Each order says what to build, what it waits for, what done means and how it is checked.')),
        pastSlice(s.view.record, paneContext(s, null)),
        setupSection(paneContext(s, null), 1),
        // The current slice's runs only; shown once the feature has any, so an earlier slice's stay a click away.
        s.view.record.runs?.length ? h('div.sec', { style: { '--d': 2 } }, h('h4', 'Measured so far'), h('ul.kv', sliceMeasured(s.view.record, () => showView('runs')))) : null,
        h('div.sec-act',
          running
            ? h('button.btn.wide', { type: 'button', disabled: !isOwner(s.me), onclick: () => actions.stopJob() }, 'Stop the run')
            : h('button.btn.pri.wide', { type: 'button', data: { primary: '1' }, disabled: Boolean(why), onclick: runPlan }, 'Run the plan', why ? null : kbd()),
          !running && why ? h('small.bl-why', why.text, why.step ? [' ', h('button.lk', { type: 'button', onclick: () => frame.go(why.step) }, 'Go there')] : null) : null),
      ];
    }

    // ---------- the item list (PL-528) ----------
    let itemsPane = '';
    function paintItems(s) {
      const fresh = setScreen('items');
      repaintPage(items.center(), fresh);
      // Written items with no work orders yet: the pane plans them. Otherwise it edits an item or says where they go.
      const planNext = items.editing() === null && items.written().length > 0 && items.data.route !== 'concept' && !items.wants(true);
      const key = planNext ? 'noplan' : `items:${items.key()}`;
      // An item open for editing keeps what is typed: the pane is drawn again only when it changes.
      if (key === itemsPane && items.editing() !== null) return;
      itemsPane = key;
      paintRight(key, planNext ? noPlanPane(s) : items.pane());
    }
    function paintItemsNote(s) {
      const show = items.unwritten() && items.data.ready && isOwner(s.me);
      itemsNote.hidden = !show;
      if (show) {
        clear(itemsNote, h('b', 'These work orders belong to no backlog item yet. '), 'Propose the items they come from, check them, and write them to the backlog. ',
          h('button.lk', { type: 'button', onclick: () => items.propose() }, 'Propose items'));
      }
    }

    function listContext(s, now) {
      return {
        written: items.written(),
        record: s.view.record, settings: s.project.settings, viewId, group, selected, picked,
        pickedSet: buildSet(model, [...picked]),
        live: now, last: live.last(), preview, providers: s.providers,
        canBuild: now ? isOwner(s.me) : !gates(s, null).build,
        onStop: () => live.stop(),
        onDismiss: () => { live.dismiss(); render(); },
      };
    }

    // ---------- right ----------
    function paintRight(key, nodes) {
      const same = key === paneKey;
      const top = right.scrollTop;
      const active = right.contains(document.activeElement) ? document.activeElement : null;
      const typing = active?.classList.contains('bl-reply') ? [active.selectionStart, active.selectionEnd] : null;
      const label = active && !typing ? active.textContent : null;
      right.classList.toggle('quiet', same);
      clear(right, nodes);
      paneKey = key;
      if (!same) { right.scrollTop = 0; return; }
      right.scrollTop = top;
      if (typing) {
        const field = right.querySelector('.bl-reply');
        field?.focus({ preventScroll: true });
        field?.setSelectionRange(...typing);
      } else if (label) {
        [...right.querySelectorAll('button, a')].find((b) => b.textContent === label)?.focus({ preventScroll: true });
      }
    }

    // ---------- everything ----------
    function render() {
      const s = state.get();
      if (!s.view || !s.project) {
        setScreen('loading');
        clear(inner, skeleton(8));
        return;
      }
      const now = live.get();
      model = s.view.has.plan ? backlogModel(s.view, s.project.settings, now) : null;
      const usable = model && !model.broken;
      if (usable) {
        if (selected && !model.byId.has(selected) && !scenarioPane(model, selected, paneContext(s, now))) { selected = null; remember(SEL_KEY, null); }
        if (!now) for (const id of [...picked]) { const item = model.byId.get(id); if (!item || whyNotBuild(model, item)) picked.delete(id); }
      }
      paintViews(s);
      const pane = paneContext(s, now);
      const page = viewById(viewId).page;

      if (page) {
        const fresh = setScreen(viewId === 'review' && walk ? 'signoff' : viewId);
        if (viewId === 'runs') {
          inner.classList.toggle('quiet', !fresh);
          paintRuns(inner, runsPage(usable ? model : null, pane, openRuns));
          if (fresh) arrive();
          paintRight('runs', runsPane(model, pane));
        } else {
          repaintPage(reviewPage(usable ? model : null, pane), fresh);
          paintRight('review', reviewPane(model, pane));
        }
        return;
      }
      // PL-528: the item list takes the center while a proposal waits for confirm, or before there are work orders.
      // A feature with nothing proposed or written proposes its items when the step opens, whether or not its plan ran.
      if (!(isPlanJob(s.job) && !model)) items.proposeIfDue();
      if (items.wants(Boolean(model)) && !(isPlanJob(s.job) && !model)) {
        paintItems(s);
        return;
      }
      if (!model) {
        paintNoPlan(s);
        paintRight(isPlanJob(s.job) ? 'planning' : 'noplan', noPlanPane(s));
        return;
      }
      if (model.broken) {
        setScreen('broken');
        clear(inner, stateBlock({
          glyph: 'doc', title: 'The plan cannot be laid out', text: model.broken,
          acts: [h('button.btn.pri', { type: 'button', disabled: !isOwner(s.me), onclick: () => planAgain(s, actions) }, 'Plan again'), h('button.btn', { type: 'button', onclick: () => showView('runs') }, 'Runs and cost')],
        }));
        paintRight('broken', [setupSection(pane, 0)]);
        return;
      }

      const fresh = setScreen('list');
      if (fresh) inner.append(list.top, list.banner, itemsNote, strip.el, list.list, list.picks);
      list.render(model, listContext(s, now));
      paintItemsNote(s);
      const seat = s.me?.seat;
      strip.update(model, { settings: s.project.settings, live: now?.kind === 'build' ? now : null, selected, canLimit: isOwner(s.me) && seat !== 'product' && !now });
      if (fresh) arrive();

      const item = selected ? model.byId.get(selected) : null;
      const shown = thread && s.view.record.comments.find((c) => c.id === thread);
      if (shown) paintRight(`thread:${thread}`, threadPane(shown));
      else if (item) paintRight(`order:${item.id}`, orderPane(item, model, pane));
      else if (selected) paintRight(selected, scenarioPane(model, selected, pane));
      else paintRight('summary', summaryPane(model, pane));
    }

    // ---------- keys ----------
    function move(step) {
      const rows = list.rows();
      if (!rows.length) return;
      const here = document.activeElement?.closest?.('.bl-r') ?? (selected ? list.row(selected) : null);
      const at = rows.indexOf(here);
      const next = rows[at < 0 ? (step > 0 ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, at + step))];
      next.focus({ preventScroll: true });
      next.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      // with a row already open, the pane follows the keyboard
      if (selected) open(next.dataset.row, { reveal: false, focus: true });
    }

    const onKey = (e) => {
      if (e.defaultPrevented || document.querySelector('.dlg-scrim, .pop:not(.out)')) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key === 'Enter') {
        // With orders selected, the shortcut builds them from the bar under the list, as its button shows.
        const button = (list.picks.hidden ? null : list.picks.querySelector('[data-primary]:not(:disabled)')) ?? right.querySelector('[data-primary]:not(:disabled)');
        if (button) { e.preventDefault(); button.click(); }
        return;
      }
      if (mod || e.altKey || e.target.closest?.('input, textarea, select, [contenteditable="true"], .seg, .drawer, .top')) return;
      if (screen !== 'list') return;
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !right.contains(e.target)) { e.preventDefault(); move(e.key === 'ArrowDown' ? 1 : -1); }
      else if (e.key === 'x' || e.key === 'X' || (e.key === ' ' && e.target.classList?.contains('bl-r'))) {
        const row = e.target.closest?.('.bl-r');
        const id = row?.dataset.id ?? selected;
        if (id && model?.byId.has(id)) { e.preventDefault(); pick(id); }
      } else if (e.key === 'p' || e.key === 'P') { e.preventDefault(); strip.toggle(); }
      else if (e.key === 'c' || e.key === 'C') {
        const id = e.target.closest?.('.bl-r')?.dataset.row ?? selected;
        const item = model?.byId.get(id);
        if (!item) return;
        e.preventDefault();
        if (id !== selected) open(id, { reveal: false });
        commentOnOrder(item);
      } else if (e.key === 'Enter' && !e.target.closest?.('button, a, summary, .bl-r')) copySelected(e);
    };
    function copySelected(e) {
      const button = right.querySelector('[data-copy]');
      if (button) { e.preventDefault(); button.click(); }
    }
    // Enter opens a row, or a bar of the plan. On the one that is open already, it copies it for an agent.
    const again = (e) => {
      if (e.key !== 'Enter' || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const at = e.target.closest?.('.bl-r, .bl-bar');
      if (!at || (at.dataset.row ?? at.dataset.id) !== selected) return;
      e.stopPropagation();
      copySelected(e);
    };
    center.addEventListener('keydown', again, true);
    frame.onCleanup(() => center.removeEventListener('keydown', again, true));
    document.addEventListener('keydown', onKey);
    frame.onCleanup(() => document.removeEventListener('keydown', onKey));

    // Registered after the frame's own Escape, so it has to close what the frame would have closed.
    frame.onCleanup(keys('Escape', (e) => {
      const shell = left.closest('.shell');
      if (drawer.isOpen) drawer.close();
      else if (shell?.classList.contains('left-open')) frame.closeLeft();
      else if (e.target.closest?.('textarea, input')) e.target.blur();
      else if (thread) { thread = null; render(); }
      else if (picked.size) { picked.clear(); render(); }
      else if (selected) close();
      else if (viewById(viewId).page) showView('all');
    }, { inFields: true }));

    // ---------- following the store ----------
    state.select((s) => [s.feature?.record, s.feature?.files], () => files.sync(state.get()));
    // The item list follows the record: a spec change marks a proposal out of date, a write lists the items.
    state.select((s) => s.feature?.record?.updated, () => items.load());
    state.select((s) => [s.view, s.project?.settings, s.providers, s.me, s.kits], paint);
    state.select((s) => s.job, (job) => {
      live.adopt();
      const sig = `${job?.id}|${job?.state}|${job?.stage}`;
      if (sig !== jobSig) { jobSig = sig; paint(); return; }
      const now = live.get();
      if (now) list.tick(now);
      const line = inner.querySelector('.bl-jobline');
      if (line && job) line.textContent = job.line || 'Working';
    });

    const timer = setInterval(() => {
      const now = live.get();
      if (now) list.tick(now);
      const elapsed = inner.querySelector('.bl-elapsed');
      const job = state.get().job;
      if (elapsed && job?.started) elapsed.textContent = clock(Date.now() - Date.parse(job.started));
    }, 1000);

    items.load().then(() => { if (alive && jumped?.concept) items.propose(jumped.concept); });
    render();

    return () => {
      alive = false;
      clearInterval(timer);
      live.dispose();
      files.dispose();
      strip.dispose();
    };
  },
};
