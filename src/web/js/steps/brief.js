// Brief: the brief as written, its size, the project's footing once ground has run,
// and the one action that starts the run (ground, research, facts). The stages draw themselves beside it.

import { holds } from '../../../core/seats.js';
import { conceptOf } from '/core/concept.js';
import { featureTargets } from '/core/targets.js';
import { discoveryBlock, discoveryControls, discoveryDescription, discoveryLabel } from '../discovery.js';
import { AUTOPILOT_HINT, CONCEPT_MODES, conceptControls, toolboxControls } from '../concept.js';
import { shipsToIos, visualRoute } from '/core/autopilot.js';
import { agentWords } from '../assist/agent.js';
import { stageRoute } from '/core/discovery.js';
import { autopilotPanel } from '../autopilot.js';
import { showInActivity } from '../activity.js';
import { refactorBoardUrl, refactorPanel } from '../refactor.js';
import { api, fileBase } from '../api.js';
import { segmented } from '../settings/parts.js';
import { factsRetry } from '../backlog/progress.js';
import { stagesBetween } from '../state.js';
import { briefTargetPicker } from '../targets/picker.js';
import { pathWarning } from '../path-warn.js';
import { clear, h, icon, keys, modKey, prose, relTime, seatName, dialog, toast } from '../ui.js';
import { agentsSection, howItWorks, projectPane, targetName } from './common.js';

const RUN = { from: 'ground', to: 'facts' };

/** What autopilot does, in order (PL-208), for the Brief's right pane in place of the guided steps. */
const AUTOPILOT_STEPS = [
  ['Research', 'Competitors, App Store reviews and forum posts at once, each complaint with its source.'],
  ['Concepts', 'Answers its own questions and picks one to three distinct concepts.'],
  ['Draw', 'The whole app of each concept, a few screens per worker, in one look.'],
  ['Try', 'Open the concepts, read each spec, and Make a demo to tap through.'],
];

/** What each stage card says before, during and after. */
const CARDS = {
  ground: {
    title: 'Read the project',
    idle: (p) => (p?.hasRepo === false || (p && !p.folders?.length) ? 'No folder: it says what it cannot know' : 'Stack, navigation, components, conventions'),
    done: (r) => {
      const g = r.stage.ground;
      return `${g.stack.length} stack lines, ${g.catalog.length} components, ${g.conventions.length} conventions`;
    },
  },
  research: {
    title: 'Research the feature',
    idle: () => 'What shipped products do, what convention settles',
    done: (r) => `${r.stage.research.findings.length} findings, ${r.stage.research.settled.length} settled by convention`,
  },
  facts: {
    title: 'Find the facts',
    idle: () => 'Who it is for, what should change, data, platforms',
    done: (r) => `${r.stage.facts.facts.length} facts for you to confirm`,
  },
};

/** What a stage card shows: idle, waiting, running, done, failed, or stale (ground the targets put out of date). */
export function stageState(stage, s) {
  const job = s.job;
  if (job && job.plan?.includes(stage) && (job.state === 'running' || job.state === 'failed' || job.state === 'stopped')) return job.stages?.[stage] ?? 'waiting';
  if (stage === 'facts' && factsRetry(job, s.view?.record)) return 'failed';
  // Ground the targets put out of date is not done: the next run reads the project again.
  if (stage === 'ground' && s.view?.has.ground && s.view.groundCurrent === false) return 'stale';
  if (s.view?.has[stage]) return 'done';
  // A finished job's stage is done only when the job ran it, not when it waited before it or never reached it (PL-373).
  if (job?.state === 'done' && job.stages?.[stage] === 'done') return 'done';
  return 'idle';
}

/**
 * Whether the Brief wires are drawn once and then kept: while a run goes, or once any card is not idle. Every card that
 * is not idle animates its wire in, so a stale or failed card alone would otherwise replay it on every repaint.
 */
export const wiresLive = (job, states) => job?.state === 'running' || states.some((st) => st !== 'idle');

export default {
  id: 'brief',
  label: 'Brief',

  status(view, state) {
    const job = state?.job;
    if (job?.state === 'running' && ['ground', 'research', 'facts', 'autopilot'].includes(job.stage)) return 'running';
    if (!view) return 'empty';
    if (!view.has.ground) return 'needs you';
    // Ground the targets put out of date is not done (stageState): the next run reads the project again.
    return view.groundCurrent === false ? 'ready' : 'done';
  },

  /** The words the tab says for its status (frame.js): the grey mark of an out-of-date Ground is not a plain "ready". */
  statusSay(view, state) {
    return this.status(view, state) === 'ready' ? 'out of date' : null;
  },

  mount(ctx) {
    const { center, right, state, actions, frame } = ctx;
    projectPane(ctx);

    // ---------- center: the brief card and the run beside it ----------
    const text = h('div.bf-text');
    const size = h('span.tag');
    const by = h('span.card-m');
    const footing = h('div.bf-ft', { hidden: true });
    const targetsSlot = h('div.bf-targets');
    const crewSlot = h('div.bf-discovery');
    const agents = h('span.card-m.bf-agents');
    const modeSlot = h('div.bf-mode', { hidden: true });
    const primary = h('button.btn.pri', { type: 'button' });
    const card = h('section.card.bf-card', { attrs: { 'aria-label': 'Brief' } },
      h('div.card-h', h('span.bf-h', 'Brief', size), by),
      text,
      targetsSlot,
      crewSlot,
      footing,
      modeSlot,
      h('div.card-f', agents, primary));
    const wires = h('svg.wires', { attrs: { 'aria-hidden': 'true' } });
    const runs = h('div.bf-runs', { attrs: { 'aria-label': 'What the run does' } });
    const pilot = h('div.bf-pilot', { hidden: true });
    const board = h('div.bf-in', wires, card, runs, pilot);
    center.append(h('div.canvas', h('div.bf-board', board)));

    const cards = new Map();
    // PL-181: a concept the agent runs shows the autopilot card beside the brief instead of the stage cards.
    const piloting = (s) => (s.job?.kind === 'autopilot' && s.job.state === 'running') || Boolean(conceptOf(s.view?.record)?.autopilot) || refactoring(s);
    // PL-196: a Refactor UI/UX feature shows its access check and research's live list in the same place.
    const refactoring = (s) => (s.job?.kind === 'refactor' && s.job.state === 'running') || Boolean(s.feature?.refactor);
    let checking = false;
    const choose = async (choice) => { checking = true; paintRuns(); try { await actions.refactor(choice); } finally { checking = false; paintRuns(); } };
    const STARTING = { state: 'running', now: [{ worker: 'orchestrator', label: 'Starting' }], steps: [], assumptions: [], concepts: [] };
    let wasRunning = false;
    function paintPilot(s) {
      if (refactoring(s)) {
        const live = s.job?.kind === 'refactor' && s.job.state === 'running';
        let run = (s.job?.kind === 'refactor' && s.job.refactor) || s.feature.refactor || { about: '', state: 'running', now: [{ worker: 'capture', label: 'Starting' }], steps: [] };
        // Painted again only when what it shows changed: every agent event would otherwise restart its entrance.
        const stopping = Boolean(s.job?.line?.startsWith('Stopping'));
        const key = JSON.stringify([run, live, checking, stopping, s.job?.kind === 'refactor' ? s.job.error : null]);
        if (pilot.dataset.rf === key && pilot.firstChild) return;
        pilot.dataset.rf = key;
        if (live) run = { ...run, state: 'running' };
        return clear(pilot, refactorPanel(run, {
          running: live, checking, stopping,
          onStop: () => actions.stopJob(),
          onChoose: choose,
          fileUrl: (file) => api.fileUrl(frame.projectId, s.feature.id, file),
          boardUrl: refactorBoardUrl(frame.projectId, s.feature.id),
          error: s.job?.kind === 'refactor' ? s.job.error : null,
        }));
      }
      const running = s.job?.kind === 'autopilot' && s.job.state === 'running';
      // A job that has just ended knows its run before the feature is read again: the newer of the two is shown.
      const ended = s.job?.kind === 'autopilot' ? s.job.autopilot : null;
      const saved = s.feature?.autopilot ?? null;
      const run = running ? (s.job.autopilot ?? STARTING) : ended && (!saved || ended.started > saved.started) ? { ...ended, concepts: saved?.concepts ?? [] } : saved;
      // PL-208: a run that starts brings its card into view.
      // Instant: the card can be put in again while it scrolls, which would cut a smooth scroll short.
      if (running && !wasRunning) setTimeout(() => pilot.isConnected && pilot.scrollIntoView({ block: 'nearest' }), 60);
      wasRunning = running;
      // PL-237: Agent activity lists the job and stops it; the card points there.
      const next = autopilotPanel(run, {
        running,
        stopping: Boolean(s.job?.stopping || s.job?.line?.startsWith('Stopping')),
        onShow: () => showInActivity(state.get().job?.id),
        fileUrl: (file) => api.fileUrl(frame.projectId, s.feature.id, file),
        // conceptsPath() of concepts/canvas.js, spelled out: importing it here loops back to this step through the canvas.
        conceptsUrl: `/p/${encodeURIComponent(frame.projectId)}/f/${encodeURIComponent(s.feature.id)}/concepts`,
        error: s.job?.kind === 'autopilot' ? s.job.error : null,
      });
      // Put in only when what it shows changed: a new card on every agent event would restart its entrance and take
      // the focus off its button.
      if (pilot.firstElementChild?.outerHTML !== next.outerHTML) clear(pilot, next);
    }
    const stages = () => {
      const { project, view } = state.get();
      return stagesBetween(project?.settings, RUN.from, RUN.to, view?.record);
    };
    const saved = (s, ids) => ids.every((id) => id === 'facts' || s.view?.has[id]);
    // The latest Facts run failed: it runs again alone. A job that stopped in Facts saved what came before it, also
    // when the record on screen has not caught up yet.
    const retryingFacts = (s, ids = stages()) => ids.includes('facts') && factsRetry(s.job, s.view?.record)
      && (s.job?.stage === 'facts' || saved(s, ids));
    const nextStages = (s, ids = stages()) => (
      ids.includes('facts') && (retryingFacts(s, ids) || (!s.view?.has.facts && saved(s, ids)))
        ? ['facts']
        : ids
    );

    function paintRuns() {
      const s = state.get();
      const pilotOn = piloting(s);
      runs.hidden = pilotOn;
      pilot.hidden = !pilotOn;
      if (pilotOn) {
        paintPilot(s);
        wires.replaceChildren();
        return;
      }
      const ids = stages();
      if ([...cards.keys()].join() !== ids.join()) {
        cards.clear();
        runs.replaceChildren(...ids.map((id, i) => {
          const el = h('div.card.rn', { data: { stage: id }, style: { '--i': i } },
            h('span.rn-t', CARDS[id]?.title ?? id), h('i.rn-ok', icon('ok')), h('span.rn-tick'), h('div.rn-bar', h('i')));
          cards.set(id, el);
          return el;
        }));
      }
      for (const id of ids) {
        const el = cards.get(id);
        const st = stageState(id, s);
        const was = el.dataset.s;
        el.dataset.s = st;
        const tick = el.querySelector('.rn-tick');
        if (id === 'ground') el.querySelector('.rn-t').textContent = s.project?.canExplore && !conceptOf(s.view?.record) ? 'Read the project' : 'Prepare from the brief';
        const line =
          st === 'running' ? (s.job?.line || 'Starting') :
          st === 'stale' ? 'Out of date: the targets changed which kit builds this feature' :
          st === 'done' ? (s.view?.has[id] ? CARDS[id]?.done?.(s.view.record) : 'Done') :
          st === 'failed' ? ((s.job?.plan?.includes(id) ? s.job.error : s.view?.record?.runs?.findLast((run) => run.stage === id)?.errors?.at(-1)) || 'Stopped without saying why') :
          st === 'waiting' ? (s.job?.state === 'running' ? 'Waiting for the stage before' : 'Not run') :
          CARDS[id]?.idle?.(s.project) ?? '';
        if (tick.textContent !== line) {
          tick.textContent = line;
          tick.title = line;
          if (was === st && st === 'running') { tick.classList.remove('tick'); void tick.offsetWidth; tick.classList.add('tick'); }
        }
      }
      requestAnimationFrame(drawWires);
    }

    // orthogonal wires from the brief to each stage, drawn when a run starts
    let drawnFor = '';
    function drawWires() {
      if (!board.isConnected || runs.hidden) return;
      const s = state.get();
      const o = board.getBoundingClientRect();
      const b = card.getBoundingClientRect();
      const live = wiresLive(s.job, [...cards.values()].map((c) => c.dataset.s));
      const key = `${live}|${Math.round(o.width)}|${Math.round(o.height)}|${cards.size}`;
      const paths = [...cards.values()].map((c, i) => {
        const r = c.getBoundingClientRect();
        const cy = r.top + r.height / 2 - o.top;
        let pts;
        if (r.left > b.right) {
          const by = b.top + b.height / 2 - o.top, mx = (b.right + r.left) / 2 - o.left;
          pts = [[b.right - o.left, by], [mx, by], [mx, cy], [r.left - o.left - 4, cy]];
        } else {
          const x0 = b.left - o.left + 22;
          pts = [[x0, b.bottom - o.top], [x0, cy], [r.left - o.left - 4, cy]];
        }
        const d = orth(pts);
        const state = c.dataset.s;
        const cls = state === 'idle' ? 'pend' : key !== drawnFor && state !== 'idle' ? 'draw' : '';
        return h('path', { d, class: cls, pathLength: '1', 'marker-end': `url(#bf-head${state === 'idle' ? '-g' : ''})`, style: `--at:${i * 160}ms` });
      });
      wires.replaceChildren(
        h('defs',
          h('marker', { id: 'bf-head', viewBox: '0 0 8 8', refX: '7', refY: '4', markerWidth: '9', markerHeight: '9', markerUnits: 'userSpaceOnUse', orient: 'auto' }, h('path', { d: 'M0 0l8 4-8 4z', style: 'fill:#000;stroke:none' })),
          h('marker', { id: 'bf-head-g', viewBox: '0 0 8 8', refX: '7', refY: '4', markerWidth: '9', markerHeight: '9', markerUnits: 'userSpaceOnUse', orient: 'auto' }, h('path', { d: 'M0 0l8 4-8 4z', style: 'fill:#b4b4b4;stroke:none' }))),
        ...paths);
      if (live) drawnFor = key;
    }
    const ro = new ResizeObserver(() => drawWires());
    ro.observe(board);
    frame.onCleanup(() => ro.disconnect());

    // ---------- the brief, its size, who wrote it, the footing ----------
    function paintBrief() {
      const s = state.get();
      const record = s.view?.record;
      if (!record) return;
      clear(text, record.brief?.text?.trim() ? prose(record.brief.text, 'bf-prose') : h('span.dimmer', 'This feature has no brief.'));
      size.textContent = record.brief?.size ?? 'feature';
      size.title = { feature: 'A feature: a path of decisions', improvement: 'An improvement to something that exists', fix: 'A fix: one scenario, no ceremony' }[record.brief?.size] ?? '';
      const first = (s.feature?.log ?? []).find((e) => e.op === 'new') ?? null;
      by.textContent = [first?.by, first?.by ? seatName(first.seat).toLowerCase() : '', record.created ? relTime(record.created) : ''].filter(Boolean).join(', ');
      const picker = briefTargetPicker({ record, settings: s.project?.settings ?? {}, actions, seat: s.me?.seat });
      const concept = conceptOf(record);
      clear(targetsSlot, picker, concept && s.me?.owner !== false && (!s.me?.seat || holds(s.me.seat, ['lead', 'product'])) ? h('div.acts.bf-concept-btn',
        h('button.btn.sm', { type: 'button', onclick: editConcept }, 'Concept settings'),
        h('button.btn.sm', { type: 'button', onclick: startVariant }, 'Start a variant'),
        record.stage.decisions ? h('button.btn.sm', { type: 'button', disabled: s.job?.state === 'running', onclick: redrawDecisions }, 'Redraw decisions') : null) : null);
      const canEdit = s.me?.owner !== false && s.me?.seat !== 'leadership';
      const product = concept && s.me?.owner !== false && (!s.me?.seat || holds(s.me.seat, ['lead', 'product']));
      modeSlot.hidden = !product;
      if (product) {
        clear(modeSlot, h('span.lbl', 'How should this run?'),
          segmented('bf-mode', 'How should this run?', CONCEPT_MODES.map((m) => ({ ...m, disabled: s.job?.state === 'running' })), concept.autopilot ? 'autopilot' : 'guide',
            (id) => actions.applyOp('changeConcept', concept.depth, concept.market, concept.primary, concept.expanded, id === 'autopilot')),
          concept.autopilot ? h('small', AUTOPILOT_HINT) : null);
      }
      // PL-208: autopilot names its own agents, not the guided stages'.
      if (concept?.autopilot) clear(crewSlot, autopilotAgents(record, s), canEdit && s.me?.owner !== false ? h('a.lk', { href: `/p/${encodeURIComponent(frame.projectId)}/settings/agents` }, 'Change agents') : null);
      else clear(crewSlot, discoveryDescription(record, s.project?.settings, s.providers, Boolean(s.project?.canExplore) && !concept, nextStages(s)),
        canEdit ? h('button.lk', { type: 'button', disabled: s.job?.state === 'running', onclick: editDiscovery }, 'Change discovery agents') : null);
      footing.hidden = !s.view.has.ground;
      if (s.view.has.ground) clear(footing, h('span.bf-ft-k', 'How the project is known'), h('p', s.view.footing));
    }

    /** Who runs the autopilot: research on the research route (or the brief's own worker), drawing on visual design's. */
    function autopilotAgents(record, s) {
      const routing = s.project?.settings?.routing;
      const research = record.brief.discovery?.research?.[0] ?? stageRoute(routing, 'research');
      const visual = visualRoute(routing, s.providers);
      return h('div.bf-ap-agents', h('span.lbl', 'Autopilot runs on'),
        h('ul', h('li', h('b', 'Research: '), agentWords(research, s.providers)),
          h('li', h('b', 'Choosing and drawing concepts: '), agentWords(visual, s.providers))));
    }

    async function editDiscovery() {
      const s = state.get();
      const record = s.view.record;
      const form = discoveryControls({
        providers: s.providers,
        settings: s.project?.settings,
        canExplore: Boolean(s.project?.canExplore) && !conceptOf(record),
        initial: record.brief.discovery,
      });
      await dialog({
        title: 'Discovery agents',
        sub: 'These choices apply when you next run research and code exploration.',
        body: form.el,
        actions: [
          { label: 'Cancel' },
          { label: 'Save agents', primary: true, on: async () => {
            if (!(await actions.applyOp('changeDiscovery', form.read()))) throw new Error('The choices could not be saved.');
            return true;
          } },
        ],
      });
    }

    async function editConcept() {
      const s = state.get();
      const record = s.view.record;
      const targets = featureTargets(record, s.project.settings);
      const toolbox = toolboxControls({ choices: s.project.settings.autopilot, ios: shipsToIos(targets.map((t) => t.id)) });
      const controls = conceptControls({
        targets: targets.map((target) => ({ ...target, name: targetName(target.id, s.kits) })),
        initial: conceptOf(record),
        edit: true,
        toolbox,
      });
      const updated = await dialog({
        title: 'Concept settings',
        sub: 'Run research again after changing its settings. Run Decide again to explore at a different depth.',
        body: controls.el,
        actions: [
          { label: 'Cancel' },
          { label: 'Save settings', primary: true, on: async () => {
            const { depth, market, primary, expanded, autopilot } = controls.read();
            // The toolbox is the project's (playout.json `autopilot`): written only when it changed.
            const tools = toolbox.read();
            if (JSON.stringify(tools) !== JSON.stringify(s.project.settings.autopilot)) {
              const { autopilot: _, ...rest } = s.project.settings;
              await api.writeProjectFile(s.project.id, 'playout.json', `${JSON.stringify(tools ? { ...rest, autopilot: tools } : rest, null, 2)}\n`, fileBase(s.project, 'playout.json', 'toolbox'));
              await actions.openProject(s.project.id, { quiet: true });
            }
            if (!(await actions.applyOp('changeConcept', depth, market, primary, expanded, autopilot))) throw new Error('The settings could not be saved.');
            return true;
          } },
        ],
      });
      if (updated) toast('Concept settings saved', { quiet: true });
    }

    async function redrawDecisions() {
      const ok = await dialog({
        title: 'Redraw concept decisions',
        sub: 'Use the current depth and confirmed facts. Choices that still fit will carry over. Review the result before updating the prototype.',
        actions: [{ label: 'Cancel' }, { label: 'Redraw decisions', primary: true, on: () => true }],
      });
      if (ok && await actions.run({ stage: 'decisions' })) frame.go('decide');
    }

    async function startVariant() {
      const s = state.get();
      const original = s.view.record;
      const brief = h('textarea.ta', { value: original.brief.text, rows: 5, attrs: { 'aria-label': 'Variant brief' } });
      const variant = await dialog({
        title: 'Start a concept variant',
        sub: 'Bring the original idea and its settings. Describe the direction you want to explore.',
        body: h('label.field', h('span.lbl', 'Brief'), brief, pathWarning(brief)),
        actions: [
          { label: 'Cancel' },
          { label: 'Start variant', primary: true, on: () => actions.createFeature(s.project.id, {
            brief: brief.value,
            size: 'concept',
            targets: original.targets,
            discovery: original.brief.discovery,
            concept: { ...conceptOf(original), expanded: false },
          }) },
        ],
      });
      if (variant) location.assign(`/p/${encodeURIComponent(s.project.id)}/f/${encodeURIComponent(variant.id)}/brief`);
    }

    // ---------- the one primary action ----------
    function paintAction() {
      const s = state.get();
      const st = s.project?.settings;
      const running = s.job?.state === 'running';
      const code = Boolean(s.project?.canExplore) && !conceptOf(s.view?.record);
      const ids = stages();
      const next = nextStages(s, ids);
      const factsOnly = next[0] === 'facts';
      const blocked = discoveryBlock(s.view?.record, st, s.providers, next, code);
      const label = blocked === 'ground' && !code ? 'Brief preparation' : discoveryLabel(blocked);
      clear(agents, blocked ? `${label} needs an available agent. ` : '', blocked && s.me?.owner !== false
        ? h('a.lk', { href: `/p/${encodeURIComponent(frame.projectId)}/settings/agents` }, 'Agent settings') : null);
      const ready = ids.every((id) => s.view?.has[id]);
      const review = ids.includes('research') ? 'research' : ids.includes('facts') ? 'decide' : null;
      const retrying = retryingFacts(s, ids);
      const done = ready && Boolean(review) && !retrying;
      primary.classList.toggle('busy', running);
      primary.disabled = running || (Boolean(blocked) && !done);
      if (running) clear(primary, 'Running');
      else if (done) clear(primary, review === 'research' ? 'See what research found' : 'Review the facts', icon('arrow'));
      else {
        const retry = retrying || s.job?.state === 'failed' || s.job?.state === 'stopped';
        const action = factsOnly ? (retry ? 'Retry facts' : 'Find the facts')
          : ids.includes('research') ? (retry ? 'Run research again' : 'Run research')
          : (retry ? 'Run again' : 'Prepare the brief');
        clear(primary, action, h('kbd', `${modKey()} ⏎`));
      }
      primary.onclick = () => (done && !running ? frame.go(review) : start(factsOnly ? { from: 'facts', to: 'facts' } : RUN));
      if (refactoring(s) && !conceptOf(s.view?.record)) {
        // PL-196: the brief's one action is the refactor research; while access waits, the choice is in its card.
        const run = s.feature?.refactor;
        primary.hidden = run?.state === 'waiting';
        primary.disabled = running || checking;
        if (!running) clear(primary, run?.state === 'done' ? 'Research again' : 'Start research', h('kbd', `${modKey()} ⏎`));
        primary.onclick = () => { if (state.get().job?.state !== 'running') choose(); };
        again.hidden = readResearch.hidden = readFacts.hidden = true;
        return;
      }
      primary.hidden = false;
      if (piloting(s)) {
        primary.disabled = running || Boolean(blocked);
        if (!running) clear(primary, s.feature?.autopilot ? 'Run autopilot again' : 'Start autopilot', h('kbd', `${modKey()} ⏎`));
        primary.onclick = () => { if (state.get().job?.state !== 'running') actions.autopilot(); };
        again.hidden = readResearch.hidden = readFacts.hidden = true;
        return;
      }
      again.textContent = ids.includes('research') ? 'Run research again' : 'Prepare the brief again';
      again.hidden = !done || running;
      again.disabled = Boolean(blocked);
      readResearch.hidden = done || !s.view?.has.research || !ids.includes('research');
      readFacts.hidden = running || !retrying || !s.view?.has.facts;
    }
    const again = h('button.lk.bf-again', { type: 'button', onclick: () => start(), hidden: true }, 'Run research again');
    const readResearch = h('button.lk', { type: 'button', onclick: () => frame.go('research'), hidden: true }, 'See what research found');
    const readFacts = h('button.lk', { type: 'button', onclick: () => frame.go('decide'), hidden: true }, 'Review the earlier facts');
    footing.after(h('div.bf-again-row', again, readResearch, readFacts));

    async function start(request = RUN) {
      if (state.get().job?.state === 'running') return;
      await actions.run(request);
    }
    frame.onCleanup(keys('mod+Enter', () => { if (!primary.disabled) primary.click(); }, { inFields: true }));

    // ---------- right pane: how a run works, and the agents ----------
    function paintRight() {
      const s = state.get();
      const steps = s.view?.effectiveSteps ?? ['brief', 'research', 'decide', 'scope', 'layout', 'spec', 'backlog'];
      clear(right,
        conceptOf(s.view?.record)?.autopilot
          // PL-208: autopilot's own steps, not the guided ones it skips.
          ? h('div.sec', h('div.sec-k', 'How autopilot works'), h('h3', 'The agent runs it, you try the result'), h('ol.how', AUTOPILOT_STEPS.map(([name, text], i) => h('li', h('i.num', String(i + 1)), h('b', name), h('span', text)))))
          : h('div.sec', h('div.sec-k', 'How a run works'), h('h3', conceptOf(s.view?.record) ? 'Decide by trying the concept' : 'Decide by watching, hand off what fits'), howItWorks(steps, 'brief')),
        agentsSection(s.providers, s.project?.settings, null, 1),
        conceptOf(s.view?.record)?.autopilot
          ? h('div.sec', { style: { '--d': 2 } }, h('h4', 'The agent decides, you choose after'),
            h('p', 'Autopilot answers its own questions and says what it assumed. You pick a concept, or change one, once it has drawn them.'))
          : h('div.sec', { style: { '--d': 2 } }, h('h4', 'Nothing is decided for you'),
            h('p', 'Agents research and draft. Every fact is confirmed and every option is chosen by a person, and the record keeps who it was.')));
    }

    state.select((s) => [s.view, s.feature?.log, s.project?.settings, s.me?.seat, s.me?.owner, s.providers, s.job?.state], paintBrief);
    state.select((s) => [s.view, s.job, s.providers, s.project, s.feature?.autopilot], () => { paintAction(); paintRuns(); });
    state.select((s) => [s.providers, s.project, s.view?.effectiveSteps?.join(','), conceptOf(s.view?.record)?.autopilot], paintRight);
  },
};

/** An orthogonal path with rounded corners through the points. */
function orth(pts, r = 8) {
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
    const k1 = Math.min(r, Math.hypot(x1 - x0, y1 - y0) / 2), k2 = Math.min(r, Math.hypot(x2 - x1, y2 - y1) / 2);
    const ax = x1 - Math.sign(x1 - x0) * k1, ay = y1 - Math.sign(y1 - y0) * k1;
    const bx = x1 + Math.sign(x2 - x1) * k2, by = y1 + Math.sign(y2 - y1) * k2;
    d += ` L${ax},${ay} Q${x1},${y1} ${bx},${by}`;
  }
  const [xl, yl] = pts.at(-1);
  return `${d} L${xl},${yl}`;
}
