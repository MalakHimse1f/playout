// Decide: facts first, then one decision at a time on the dot grid, played out as Given, When and every Then.
// Left: the path (facts, decisions, settled by convention) and the running total. Center: the canvas.
// Right: the inspector for what is selected: a fact, an option, a line settled by convention, or a thread.

import { holds } from '../../../core/seats.js';
import * as E from '/core/engineering-refs.js';
import * as H from '/core/history.js';
import * as R from '/core/record.js';
import { formatMinutes, formatMinutesRange, formatOptionSize, formatTokenRange, isAgentTime } from '/core/sizing.js';
import { api, jobId, newRequestId } from '../api.js';
import { engineerName, signoffButton } from '../bar/asks.js';
import { canvasZoom } from '../zoom.js';
import { stateBlock } from '../chrome.js';
import { bump, clear, dialog, enter, flip, footingTag, h, icon, keys, motion, plural, reducedMotion, relTime, seatName, toast } from '../ui.js';
import { agentsLine, flagName } from './common.js';
import { allowanceFrom } from '../settings/rules.js';
import { openDetail } from '../scope/words.js';
import { effectLine, long, range, short, STATE_NAME, HOW_NAME, todaySection } from '../decide/words.js';
import { askDraft, badge, compose, draftingOn, openOnes, stateWord, subjectLine, threadSections, threadsOfDecision, threadsOn } from '../decide/threads.js';
import { draftOptions, pickVersion, proposePick } from '../decide/versions.js';
import { changed, dropDraft, keepDraft, readDraft, settleDraft } from '../decide/own.js';
import { cardBadge, createPins } from '../comments/pins.js';
import { decideDrawings } from '../comments/steps.js';
import { currentFact, factAction, factInspector, factsCanvas, isConfirmed, isReadyToContinue, pickedAnswer } from '../decide/facts.js';
import { decisionEngineeringSection, onDecideJump, optionEngineeringSection, registerEngineeringWeb, takePendingDecideJump } from '../decide/engineering.js';
import { chooseMode, decisionCanvas } from '../decide/canvas.js';
import { lineInspector, settledCanvas, settledLines } from '../decide/settled.js';
import { createSpecTree } from '../decide/spectree.js';
import { askHere, setAskSubject } from '../ask.js';
import { givenOf, givenRuns } from '../decide/given-model.js';
import { givenCanvas, givenThreads } from '../decide/given.js';
import { createLinked, viewNote as linkedViewNote } from '../decide/linked.js';
import { linkChooser } from '../decide/link-chooser.js';
import { pathWarning } from '../path-warn.js';
import { keepWords } from '../live.js';

const STAGES = ['facts', 'decisions'];
const running = (state, stages = STAGES) => state?.job?.state === 'running' && stages.includes(state.job.stage);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
if (typeof window !== 'undefined') queueMicrotask(() => registerEngineeringWeb());

export default {
  id: 'decide',
  label: 'Decide',

  status(view, state) {
    if (running(state)) return 'running';
    // An Open D-NN of a linked backlog item waits on the person, whatever the feature's own state (PL-105). The project
    // page marks the feature by the same rule (PL-162).
    if (view?.record && R.waitsOnPerson(view.record, state?.backlogs)) return 'needs you';
    if (!view?.has.facts) return 'empty';
    const record = view.record;
    const ready = view.factsReady?.ok ?? view.facts.every((f) => isReadyToContinue(record, f));
    if (!ready) return 'needs you';
    if (!view.has.decisions) return 'ready';
    if (view.path.some((d) => !record.choices[d.id])) return 'needs you';
    const confirmed = view.factsConfirmed?.ok ?? view.facts.every((f) => isConfirmed(record, f));
    if (!confirmed) return 'needs you';
    if (R.openEngineeringHolds(record, state?.project?.settings ?? {}).length > 0) return 'needs you';
    return 'done';
  },

  mount(ctx) {
    registerEngineeringWeb();
    const { left, center, right, state, actions, frame } = ctx;

    // ---------- what the person is looking at ----------
    const ui = { view: 'auto', factId: null, picks: {}, decisionId: null, givenId: null, sel: null, thread: null, line: null, ownEdit: null, linked: null };
    let settling = null;      // { skip() } while a choice settles in
    let refusedPick = null;   // { did, oid, text }: a choice the server refused, shown with its decision until chosen again or dismissed
    let canvasKey = '';
    let factFrom = null;      // where the confirmed fact card sat: the next open fact takes its place
    let current = null;
    let disposed = false;

    const S = () => state.get();
    const view = () => S().view;
    const concept = () => Boolean(view()?.record?.brief?.concept);
    const nextStep = () => concept() ? 'layout' : 'scope';
    const nextLabel = () => concept() ? 'Layout' : 'Scope';
    const record = () => S().view?.record;
    const settings = () => S().project?.settings ?? {};
    const seat = () => S().me?.seat ?? 'lead';
    const decisionById = (id) => view()?.decisions.find((d) => d.id === id) ?? null;
    const look = () => ({
      decision: decisionById,
      fact: (id) => view()?.facts.find((f) => f.id === id) ?? null,
      settled: (id) => (record()?.stage.decisions?.settled ?? []).find((l) => l.id === id) ?? null,
      unit: settings().unit ?? 'days',
      kits: S().kits,
    });

    const env = {
      ui, frame, actions, state,
      view, record, settings, seat, look, kits: () => S().kits,
      repaint: () => paint(true),
      openFact, openDecision, openGiven, pickAnswer, factPrimary, askFact, deferFact, confirmAssumedFact, continueFromFacts, openThread, openLine, selectOption, choose, commitOption, commentOn,
      editOwn, saveOwn, closeOwn, nudgeOwn, estimating,
      me: () => S().me?.name ?? null,
      openNote, linkNote,
      pinning: () => pins.on,
      drafting: (id) => draftingOn(frame, record(), id),
      repriceLine: (line, cost) => repriceDialog(actions, { id: line.id, title: line.text }, null, cost, settings().unit ?? 'days'),
    };
    const tctx = { ...ctx, repaint: () => paint(true) };

    // ---------- panes ----------
    const outline = h('div.pane-b.dc-outline');
    const foot = h('div.pane-f.dc-lfoot');
    const tree = createSpecTree({ host: outline, openFact, openDecision, openGiven, openSettled });
    // A linked backlog item's questions (docs/REPOSITORY-FORMAT.md section 8): shown by link, answered in their files.
    const linkedHost = h('div.dc-linked-host');
    const linked = createLinked({
      projectId: () => S().project?.id, record, paint: () => paint(true),
      openDecision: (id, feature) => (feature === S().feature?.id && decisionById(id) ? openDecision(id) : toast(`That answer is in the feature ${feature}.`, { quiet: true })),
    });
    left.append(h('div.pane-h', h('h2', 'Spec'), h('p', 'Builds as you choose')), outline, tree.count, linkedHost, foot);
    const onBacklog = () => linked.refresh();
    addEventListener('playout:backlog', onBacklog);
    frame.onCleanup(() => removeEventListener('playout:backlog', onBacklog));

    const wrap = h('div.dc-wrap');
    const canvas = h('div.canvas.dc-cv', wrap);
    const dock = h('div.dc-dock', { attrs: { role: 'toolbar', 'aria-label': 'Decide' } });
    const skipButton = h('button.btn.quiet.sm.dc-skip', { type: 'button', hidden: true, title: 'Skip playback (Space or Enter)', onclick: () => skipPlayback() }, 'Skip');
    center.append(canvas, dock);
    frame.onCleanup(() => { disposed = true; current?.player.destroy(); });
    // the facts, the decisions and what is settled zoom as the Layout board does
    const zoom = canvasZoom({ canvas, content: wrap });
    const zooms = (m) => ['facts', 'decision', 'given', 'settled', 'done'].includes(m);
    frame.onCleanup(() => zoom.destroy());
    frame.onCleanup(zoom.keys(() => {
      if (!zooms(mode())) return false;
      current?.player.stop();
      return true;
    }));
    dock.addEventListener('pointerdown', (e) => { if (e.target.closest('.zm')) current?.player.stop(); });
    const pins = createPins({
      ctx, host: center, also: [left], drawings: decideDrawings(ctx, center, outline), inside: '.dc-opt',
      miss: 'Click a part of a wireframe, or the words of a Given, When or Then.',
      onOpen: openThread, selected: () => ui.thread, onMode: (on) => { if (on) current?.player.stop(); },
    });

    // ---------- which view ----------
    const factsDone = () => view().factsReady?.ok ?? view().facts.every((f) => isReadyToContinue(record(), f));
    const firstOpen = (after = null) => {
      const path = view().path;
      const start = after ? path.findIndex((d) => d.id === after) + 1 : 0;
      return [...path.slice(start), ...path.slice(0, start)].find((d) => !record().choices[d.id]) ?? null;
    };
    function mode() {
      const v = view();
      if (!v) return 'loading';
      if (ui.view === 'linked' && linked.get(ui.linked)) return 'linked';
      if (!v.has.facts) return running(S(), ['facts']) ? 'running' : 'nofacts';
      if (ui.view === 'facts' || !factsDone()) return 'facts';
      if (!v.has.decisions) return running(S(), ['decisions']) ? 'running' : 'nodecisions';
      if (ui.view === 'settled') return 'settled';
      if (ui.view === 'decision' && decisionById(ui.decisionId)) return 'decision';
      if (ui.view === 'given' && givenOf(v, ui.givenId)) return 'given';
      const open = firstOpen(null);
      if (open) { ui.decisionId = open.id; ui.view = 'decision'; return 'decision'; }
      return 'done';
    }

    // ---------- painting ----------
    function paint(force = false) {
      if (disposed) return;
      const m = mode();
      if (m === 'loading') return;
      linked.follow();
      paintOutline(m);
      paintFoot();
      paintDock(m);
      paintCanvas(m, force);
      zoom.refresh();
      paintRight(m);
    }

    function paintCanvas(m, force) {
      if (settling) return;
      const s = S();
      const job = ['running', 'nofacts', 'nodecisions'].includes(m) ? s.job : null;
      const key = [m, ui.factId, ui.decisionId, m === 'facts' ? JSON.stringify(ui.picks) : '', s.feature?.record?.updated, seat(), job?.state, job?.stage, ui.line, ui.givenId, estimating()].join('|');
      if (key === canvasKey && !force) return;
      const prev = canvasKey.split('|');
      const moved = prev[0] !== m || (m === 'decision' && prev[2] !== ui.decisionId) || (m === 'facts' && prev[1] !== String(ui.factId ?? '')) || (m === 'given' && prev[9] !== String(ui.givenId));
      canvasKey = key;
      const keep = { top: canvas.scrollTop, left: canvas.scrollLeft };
      const shown = !moved ? current?.entries : null;
      const hadGhost = Boolean(current?.ghost);
      current?.player.destroy();
      current = null;
      if (moved || !zooms(m)) zoom.reset();
      if (m === 'facts') {
        clear(wrap, factsCanvas(env));
        wrap.dataset.m = 'facts';
        const card = wrap.querySelector('.dc-fc');
        // After a confirm the next open fact takes the confirmed card's place; nextFact glides everything there.
        if (moved && factFrom != null && card) canvas.scrollTop += card.getBoundingClientRect().top - factFrom;
        else if (moved) {
          if (!reducedMotion()) wrap.querySelectorAll('.dc-fhead, .dc-frow, .dc-fc').forEach((el, i) => el.animate?.([{ opacity: 0, transform: 'translateY(10px)', filter: 'blur(6px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }], { duration: 520, delay: i * 40, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'backwards' }));
          requestAnimationFrame(() => card?.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'instant' : 'smooth' }));
        } else Object.assign(canvas, { scrollTop: keep.top });
        return;
      }
      wrap.dataset.m = m;
      if (m === 'linked') { clear(wrap, linked.card(ui.linked)); return; }
      if (m === 'decision') {
        const d = decisionById(ui.decisionId);
        const build = () => {
          current = decisionCanvas(env, d, { canvas, height: frameHeight(), avail: canvas.clientWidth, onPlayback: (on) => { skipButton.hidden = !on; } });
          clear(wrap, current.el);
        };
        // The same decision drawn again: the words being written, focus and caret come back as on every repaint
        // (keepWords); the canvas keeps its own scroll.
        if (moved) build();
        else keepWords(build);
        const freshDraft = shown && current.entries.find((entry) => entry.thread && !shown.some((item) => item.key === entry.key));
        if (moved) {
          canvas.scrollTop = 0; canvas.scrollLeft = 0;
          current.player.play();
        } else {
          canvas.scrollTop = keep.top; canvas.scrollLeft = keep.left;
          requestAnimationFrame(() => current?.wires());
          if (freshDraft) {
            ui.sel = freshDraft.key;
            current.player.play(freshDraft.key);
          } else {
            if (!current.entries.some((entry) => entry.key === ui.sel)) ui.sel = null;
            if (current.ghost && !hadGhost && !reducedMotion()) current.player.focus(current.ghost);
          }
        }
        applySel();
        return;
      }
      if (m === 'given') {
        clear(wrap, givenCanvas(env, givenOf(view(), ui.givenId)).el);
        if (moved) {
          canvas.scrollTop = 0; canvas.scrollLeft = 0;
          if (!reducedMotion()) wrap.querySelectorAll('.dc-dh, .dc-gv-card, .dc-gv-rest, .dc-gv-list > li').forEach((el, i) => el.animate?.([{ opacity: 0, transform: 'translateY(10px)', filter: 'blur(6px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }], { duration: 520, delay: i * 45, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'backwards' }));
        } else Object.assign(canvas, { scrollTop: keep.top });
        return;
      }
      if (m === 'settled') { clear(wrap, settledCanvas(env)); if (!moved) canvas.scrollTop = keep.top; return; }
      if (m === 'done') { clear(wrap, doneBlock()); return; }
      if (m === 'running') { clear(wrap, runningBlock()); return; }
      if (m === 'nofacts') { clear(wrap, noFactsBlock()); return; }
      if (m === 'nodecisions') { clear(wrap, noDecisionsBlock()); return; }
    }

    const frameHeight = () => {
      const ch = canvas.clientHeight || 700;
      return Math.round(Math.max(220, Math.min(400, ch * 0.46)));
    };

    // the wires follow the layout
    const ro = new ResizeObserver(() => current?.wires());
    ro.observe(canvas);
    frame.onCleanup(() => ro.disconnect());
    let lastH = 0;
    const roH = new ResizeObserver(() => {
      const hh = `${Math.round(canvas.offsetHeight / 40)}x${Math.round(canvas.offsetWidth / 40)}`; // the scrollbars zooming brings are not a new size
      if (lastH && hh !== lastH && mode() === 'decision' && !settling) paintCanvas('decision', true);
      lastH = hh;
    });
    roH.observe(canvas);
    frame.onCleanup(() => roH.disconnect());

    // ---------- empty, loading and running states ----------
    function runningBlock() {
      const job = S().job;
      const facts = job?.stage === 'facts';
      return h('div.dc-run',
        h('div.doc-k', h('span', facts ? 'Facts' : 'Decisions'), h('span', '·'), h('b', 'running')),
        h('h2', facts ? 'Finding the facts' : 'Drawing every decision'),
        h('p', facts ? 'The agent reads the brief and the research and proposes the facts every decision depends on, each with how it is known.'
          : 'The agent lays out each decision as Given, When and every Then, draws a wireframe for each option and prices it.'),
        h('div.rs-live', h('i.job-dot'), h('span.mono.dc-runline', job?.line || 'Starting')),
        h('div.dc-run-skel', [0, 1, 2].map((i) => h('div.dc-skel-card', { style: { '--i': i } }, h('span.skel', { style: { width: '60%' } }), h('span.skel', { style: { width: '90%' } }), h('span.skel', { style: { width: '40%' } })))));
    }
    function failedLine() {
      const job = S().job;
      return job && job.state === 'failed' && STAGES.includes(job.stage) ? h('p.dc-failed', `The last run stopped: ${String(job.error || 'without saying why').replace(/[.\s]+$/, '')}.`) : null;
    }
    function noFactsBlock() {
      const v = view();
      const ready = v.has.research;
      return h('div.fill.dc-fillh', stateBlock({
        glyph: 'doc', title: 'No facts yet',
        text: ready ? 'The facts come first: who it is for, what should change, what data it can use and where it ships. The agent proposes each from the research, and you confirm it.'
          : 'The facts are found from the research, and nothing has been researched yet. Start from the brief.',
        acts: ready
          ? [h('button.btn.pri', { type: 'button', onclick: () => actions.run({ stage: 'facts' }) }, 'Find the facts'), h('button.btn', { type: 'button', onclick: () => frame.go('research') }, 'Read the research')]
          : [h('button.btn.pri', { type: 'button', onclick: () => frame.go('brief') }, 'Go to the brief')],
      }), failedLine(), h('p.dc-agents', agentsLine(S().providers, settings(), 'facts')));
    }
    function noDecisionsBlock() {
      const assumed = view().facts.filter((f) => record().facts[f.id]?.state === 'assumed').length;
      return h('div.fill.dc-fillh', stateBlock({
        glyph: 'kit',
        title: assumed ? 'Enough facts to continue' : 'The facts are confirmed',
        text: assumed
          ? `Next the agent lays out each decision with a wireframe and a price for each option. ${plural(assumed, 'fact')} ${assumed === 1 ? 'is' : 'are'} assumed and must be confirmed before hand-off.`
          : 'Next the agent lays out each decision only your team can make, as Given, When and every Then, with a wireframe and a price for each option.',
        acts: [h('button.btn.pri', { type: 'button', onclick: () => actions.run({ stage: 'decisions' }) }, 'Draw the decisions'), h('button.btn', { type: 'button', onclick: () => { ui.view = 'facts'; ui.factId = view().facts[0]?.id; paint(); } }, 'Review the facts')],
      }), failedLine(), h('p.dc-agents', agentsLine(S().providers, settings(), 'decisions')));
    }
    function doneBlock() {
      const v = view();
      const t = v.totals;
      const unit = t?.unit ?? 'days';
      const agent = isAgentTime(unit);
      const tok = agent && t?.sizing?.tokens ? ` (${formatTokenRange(t.sizing.tokens)})` : '';
      const limWords = t?.allowance != null ? (agent ? formatMinutes(t.allowance) : String(t.allowance)) : '';
      const over = t?.over > 0;
      const granted = over ? R.exceptionFor(v.record, t.over) : null;
      return h('div.dc-done',
        h('div.doc-k', h('span', 'Decide'), h('span', '·'), h('b', 'every decision made')),
        h('h2', 'Every decision is made'),
        h('p', granted
          ? `Your choices add up to ${long(t.slice1, unit)}${tok}, ${long(t.over, unit, { about: false })} over the allowance of ${limWords}. ${granted.by} granted an exception for that, so nothing has to be cut.`
          : over
          ? `Your choices add up to ${long(t.slice1, unit)}${tok}, ${long(t.over, unit, { about: false })} over the allowance of ${limWords}. Scope proposes the smallest cut that fits. Nothing you chose is thrown away: what does not fit waits in slice ${R.sliceNumber(v.record) + 1}, already decided.`
          : t?.allowance != null ? `Your choices add up to ${long(t.slice1, unit)}${tok} of the ${limWords} allowed. Scope checks the slice before it is laid out on every device.` : `Your choices add up to ${long(t?.slice1 ?? 0, unit)}${tok}. No allowance is set.`),
        h('ol.dc-done-l', v.path.map((d, i) => {
          const o = d.options.find((x) => x.id === v.record.choices[d.id]?.option);
          const c = v.options.get(d.id)?.find((x) => x.option.id === o?.id)?.cost;
          // An answer in own words with no estimate yet costs nothing yet: it says so, as Scope does, not "0 d".
          const unpriced = o?.own && !o.estimated && !v.record.prices[`${d.id}/${o.id}`];
          const optEst = agent && o && !unpriced ? safe(() => R.optionSizing(v.record, d, o, settings()), null) : null;
          return h('li', { style: { '--i': i }, data: { step: d.id } }, h('button', { type: 'button', onclick: () => openDecision(d.id) }, h('i.dc-ok', icon('ok')), h('span', h('small', d.title), h('b', o?.name ?? '')), unpriced ? h('em', estimating() ? 'estimating' : 'not priced') : optEst ? h('em', `${formatOptionSize(optEst.size)} · ${formatMinutes(optEst.minutes.n, { exact: true })}`) : c ? h('em', short(c.n, unit)) : null),
            cardBadge(threadsOfDecision(v.record, d.id)));
        })),
        v.path.map(viewAlert),
        h('div.dc-done-a', h('button.btn.pri', { type: 'button', onclick: () => frame.go(nextStep()) }, `Go to ${nextLabel()}`, icon('arrow')), h('button.btn', { type: 'button', onclick: () => { ui.view = 'settled'; paint(); } }, 'See what is settled by convention')));
    }

    // ---------- left: the spec as it builds ----------
    function paintOutline(m) {
      const v = view();
      tree.paint({
        view: v, mode: m, picks: ui.picks, factsDone: factsDone(), settled: settledLines(v.record),
        factId: m === 'facts' ? currentFact(env)?.id : null,
        decisionId: ui.decisionId, givenId: m === 'given' ? ui.givenId : null, sel: settling ? settling.pick : ui.sel, // while a choice settles, the pick stays tried on until it is stored
      });
      clear(linkedHost, linked.outline(m === 'linked' ? ui.linked : null, openLinked));
    }
    // A feature decision linked to a D-NN file the file answers (authority "backlog"): it says so, and choosing here
    // too is allowed (later steps need an option) only after a warning, since it writes a second copy: a conflict.
    const backlogLink = (d) => (d?.link?.authority === 'backlog' && typeof d.link.item === 'string' && typeof d.link.decision === 'string' ? d.link : null);
    const linkKey = (l) => `${l.repo}|${l.item}|${l.decision}`;
    // A decision Playout answers into a D-NN view (authority "record"): an alert only when the file cannot hold the
    // answer or could not be written, and why (PL-168), so the item never waits on it unexplained. Shown on the
    // decision and, since a choice moves Decide on, where Decide lands once every decision is made (doneBlock).
    function viewAlert(d) {
      if (d?.link?.authority !== 'record' || typeof d.link.item !== 'string' || typeof d.link.decision !== 'string') return null;
      const note = linkedViewNote(d.link.item, linked.get(linkKey(d.link))?.d);
      return note ? h('p.dc-prop.dc-linkp.dc-viewp', { attrs: { role: 'alert' } }, icon('rules'),
        h('span', h('b', `${note.head} `), note.why),
        h('button.btn.sm', { type: 'button', onclick: () => openLinked(linkKey(d.link)) }, `Open ${d.link.item} ${d.link.decision}`)) : null;
    }
    // A decision Playout answers into a D-NN view says so and can be unlinked (PL-172): the file is then the item's again, Open.
    function recordNote(d, alert) {
      const l = d.link;
      if (typeof l.item !== 'string' || typeof l.decision !== 'string') return alert;
      return [alert, h('p.dc-prop.dc-linkp', icon('rules'),
        h('span', h('b', `Linked to ${l.item} ${l.decision}. `), 'Playout writes this answer there, and the file is a read-only view of it.'),
        alert ? null : h('button.btn.sm', { type: 'button', onclick: () => openLinked(linkKey(l)) }, `Open ${l.item} ${l.decision}`),
        h('button.btn.sm.quiet', { type: 'button', onclick: () => unlink(d) }, 'Unlink'))];
    }
    function linkNote(d) {
      if (d?.link?.authority === 'record') return recordNote(d, viewAlert(d));
      const l = backlogLink(d);
      // A backlog link naming no item ID or D-NN, or a file its item lacks, is never read: the decision stays open, and says why (PL-166).
      const problem = d?.link?.authority === 'backlog' ? R.backlogLinkProblem(d.link, linked.itemOf(d.link.repo, d.link.item)) : null;
      if (problem) {
        const named = [d.link.item, d.link.decision].filter((x) => typeof x === 'string' && x).join(' ') || 'a backlog question';
        return h('p.dc-prop.dc-linkp', { attrs: { role: 'alert' } }, icon('rules'),
          h('span', h('b', `Linked to ${named}. `), `Problem: ${problem}. This decision stays open until the link is fixed or removed.`),
          h('button.btn.sm.quiet', { type: 'button', onclick: () => unlink(d) }, 'Unlink'));
      }
      if (!l) {
        if (d?.link || !linkable().length) return null;
        return h('p.dc-prop.dc-linkp', h('button.btn.sm.quiet', { type: 'button', onclick: () => linkTo(d) }, icon('rules'), 'Link to a backlog question'));
      }
      const file = linked.get(linkKey(l))?.d;
      // Letters the link maps to no option: an answer with one leaves this decision open (the file's conflict says so).
      const unmapped = (file?.options ?? []).filter((o) => !l.options?.[o.letter]).map((o) => o.letter);
      return h('p.dc-prop.dc-linkp', icon('rules'),
        h('span', h('b', `Linked to ${l.item} ${l.decision}. `), file?.conflict ? `Conflict: ${file.conflict}.` : 'It is answered there, in its decision file. Choosing here too creates a conflict.',
          unmapped.length && !file?.conflict ? ` ${unmapped.length > 1 ? 'Letters' : 'Letter'} ${unmapped.join(', ')} ${unmapped.length > 1 ? 'map' : 'maps'} no option here.` : ''),
        h('button.btn.sm', { type: 'button', onclick: () => openLinked(linkKey(l)) }, `Open ${l.item} ${l.decision}`),
        h('button.btn.sm.quiet', { type: 'button', onclick: () => unlink(d) }, 'Unlink'));
    }
    // By hand (PL-109): the Open D-NN files of the feature's own item that no decision links yet.
    const linkable = () => {
      const t = record().link;
      return t ? linked.list().filter(({ item, d }) => item.repo === t.repo && item.id === t.item && d.outcome === 'open' && d.authority === 'backlog' && !d.conflict && !d.links?.length) : [];
    };
    async function linkTo(d) {
      // One radio group (link-chooser.js); a file with a close title is suggested first, never linked unasked (PL-172).
      const pick = linkChooser(d, linkable());
      const now = record().choices?.[d.id];
      await dialog({
        title: 'Link to a backlog question',
        // A decision answered here already (a capability arrives chosen) keeps its answer, and the file shows it (PL-172).
        sub: now && !now.from
          ? `“${d.title}” is answered in Playout already, so that question’s file becomes a read-only view of this answer. Playout writes it there, by the letter of the option with the same name.`
          : `“${d.title}” is then answered in that question’s decision file, and Playout keeps no second copy. Its letters map to this decision’s options by name.`,
        body: [pick.suggested ? h('p.pane-note', `${record().link.item} ${pick.suggested} has a title close to this decision’s. Check it is the same question before you link it.`) : null, pick.el],
        actions: [{ label: 'Cancel' }, { label: 'Link', primary: true, on: async () => { await actions.linkDecision(d.id, pick.picked()); linked.refresh(); return true; } }],
      });
    }
    async function unlink(d) {
      try {
        await actions.linkDecision(d.id, null);
        linked.refresh();
      } catch (error) {
        toast(error.message, { quiet: true });
      }
    }
    async function confirmLinked(d) {
      const l = backlogLink(d);
      if (!l || (record().choices[d.id] && !record().choices[d.id].from)) return true;
      return Boolean(await dialog({
        title: 'Answer it in the decision file?',
        sub: `“${d.title}” is linked to ${l.item} ${l.decision}, which is answered in its file. Choosing here too writes a second copy, and Playout shows both as a conflict until one is removed.`,
        actions: [{ label: `Open ${l.item} ${l.decision}`, on: () => { openLinked(linkKey(l)); return false; } }, { label: 'Cancel' }, { label: 'Choose here anyway', primary: true, on: () => true }],
      }));
    }
    function openLinked(key) { current?.player.stop(); ui.view = 'linked'; ui.linked = key; ui.thread = null; paint(true); }
    function openSettled() { ui.view = 'settled'; ui.line = null; ui.thread = null; paint(); }

    let lastTotal = null;
    function totalChip(cls = '') {
      const t = view()?.totals;
      if (!t) return h('span');
      const unit = t.unit;
      const agent = isAgentTime(unit);
      const tok = agent && t.sizing?.tokens ? formatTokenRange(t.sizing.tokens) : '';
      const over = t.over > 0;
      const v = t.allowance ? Math.min(1, t.slice1 / t.allowance) : 0;
      return h(`div.dc-total${over ? '.over' : ''}${cls ? `.${cls}` : ''}`, { title: t.allowance != null ? `Slice ${R.sliceNumber(record())} is ${long(t.slice1, unit)}${tok ? ` (${tok})` : ''} of ${agent ? formatMinutes(t.allowance) : `the ${long(t.allowance, unit)} allowed`}${over ? `, ${long(t.over, unit, { about: false })} over` : ''}. ${long(t.settled, unit, { about: false })} of it is settled by convention.` : 'No allowance is set for this project.' },
        agent
          ? h('span.dc-total-n', h('b', formatMinutes(t.slice1, { about: true })), t.allowance != null ? ` / ${formatMinutes(t.allowance)}` : '')
          : h('span.dc-total-n', h('b', short(t.slice1, unit).split(' ')[0]), t.allowance != null ? ` / ${short(t.allowance, unit)}` : ` ${unit}`),
        t.allowance != null ? h('span.dc-meter', h('i', { style: { '--v': v } })) : null,
        h('span.dc-total-k', over ? `${short(t.over, unit)} over` : `slice ${R.sliceNumber(record())}`));
    }
    function paintFoot() {
      if (concept()) return clear(foot);
      const t = view()?.totals;
      const agent = t && isAgentTime(t.unit);
      const tok = agent && t.sizing?.tokens ? `${formatTokenRange(t.sizing.tokens)}. ` : '';
      clear(foot,
        h('div.dc-lf-h', h('span', 'Running total'), h('a.lk', { href: '#', onclick: (e) => { e.preventDefault(); frame.go('scope'); } }, 'Scope')),
        totalChip('wide'),
        t ? h('small', t.allowance != null ? `${tok}${long(t.settled, t.unit, { about: false })} settled by convention. ${theAllowance(settings().allowance)}` : `${tok}No allowance is set. Engineering sets it in the project settings.`) : null);
    }

    function paintDock(m) {
      const t = view()?.totals;
      const sig = t ? `${t.slice1}|${t.over}` : '';
      const chip = totalChip();
      clear(dock,
        m === 'decision' ? h('button.btn.quiet.sm', { type: 'button', title: 'Play this decision out again (R)', onclick: replay }, icon('replay'), h('span.dc-dock-l', 'Replay')) : null,
        m === 'decision' ? skipButton : null,
        ['decision', 'given', 'facts', 'settled', 'done'].includes(m) ? h('button.btn.quiet.sm', { type: 'button', title: ['decision', 'given', 'done'].includes(m) ? 'Comment on part of what is here (C)' : 'Comment on what is selected (C)', data: { cpToggle: '' }, onclick: commentKey }, icon('plus'), h('span.dc-dock-l', 'Comment')) : null,
        ['decision', 'given', 'facts', 'settled', 'done'].includes(m) ? h('i.dc-dsep') : null,
        zooms(m) ? zoom.el : null,
        zooms(m) ? h('i.dc-dsep') : null,
        concept() ? null : chip,
        h('button.btn.sm', { type: 'button', onclick: () => frame.go(nextStep()), title: `Go to ${nextLabel()}` }, nextLabel(), icon('arrow')));
      if (lastTotal !== null && sig !== lastTotal) bump(chip);
      lastTotal = sig;
    }

    // ---------- right: the inspector ----------
    let rightKey = '';
    function paintRight(m) {
      paintOutline(m); // a selected option is tried on in the spec tree
      const selected = m === 'decision' ? current?.entries.find((entry) => entry.key === ui.sel) : null;
      frame.preview?.(selected && !selected.thread ? { decision: ui.decisionId, option: ui.sel } : null);
      const s = S();
      const key = [m, ui.factId, ui.decisionId, ui.sel, ui.thread, ui.line, ui.givenId, ui.linked].join('|');
      const same = key === rightKey;
      right.classList.toggle('quiet', same);
      rightKey = key;
      const keep = right.scrollTop;
      const rec = record();
      if (ui.thread) {
        const c = rec.comments.find((x) => x.id === ui.thread);
        if (c) {
          clear(right, threadSections(tctx, c, look(), { onClose: () => { ui.thread = null; paint(); } }));
          right.scrollTop = keep;
          pins.refresh();
          return;
        }
        ui.thread = null;
      }
      if (m === 'facts') {
        const f = currentFact(env) ?? view().facts[0];
        clear(right, f ? [...factInspector(env, f), commentsSection(threadsOn(rec, 'fact', f.id), { kind: 'fact', ref: f.id }, f.q, 4)] : explainer());
      } else if (m === 'decision') {
        const d = decisionById(ui.decisionId);
        const o = d?.options.find((x) => x.id === ui.sel);
        clear(right, refusedNote(d), selected?.thread ? draftInspector(d, selected) : o ? optionInspector(d, o) : ui.sel === R.OWN && d ? ownInvite(d) : decisionInspector(d));
      } else if (m === 'linked') {
        clear(right, linked.inspector(ui.linked));
      } else if (m === 'given') {
        clear(right, givenInspector(givenOf(view(), ui.givenId)));
      } else if (m === 'settled') {
        const line = ui.line && look().settled(ui.line);
        clear(right, line ? [...lineInspector(env, line), h('div.sec-act', h('button.btn.wide', { type: 'button', onclick: () => { ui.line = null; paint(); } }, 'Close'))] : settledOverview());
      } else if (m === 'done') {
        clear(right, h('div.sec', h('div.sec-k', 'Decide'), h('h3', 'What happens next'), h('p', 'Scope adds your choices up against the allowance. Then the slice is laid out on every device, written up as a spec and split into work orders.')), readyLines(['facts', 'open', 'allowance', 'signoff', 'engineering-refs']),
          h('div.sec-act', h('button.btn.pri.wide', { type: 'button', onclick: () => frame.go(nextStep()) }, `Go to ${nextLabel()}`, icon('arrow'))));
      } else {
        clear(right, explainer());
      }
      offerAsk(m, selected);
      if (same) right.scrollTop = keep;
      pins.refresh();
    }

    // ---------- what Ask is about: the thing in the inspector ----------
    function subjectOf(m, selected) {
      const rec = record();
      if (m === 'facts') {
        const f = currentFact(env);
        return f ? { kind: 'fact', ref: f.id, label: f.q, detail: pickedAnswer(env, f)?.label ?? '' } : null;
      }
      if (m === 'decision') {
        const d = decisionById(ui.decisionId);
        const o = d && !selected?.thread ? d.options.find((x) => x.id === ui.sel) : null;
        if (o) return { kind: 'option', ref: `${d.id}/${o.id}`, label: o.name, detail: `${d.title}. Then ${o.then}` };
        return d ? { kind: 'decision', ref: d.id, label: d.title, detail: `Given ${safe(() => R.given(rec, d), d.given)} When ${d.when}` } : null;
      }
      if (m === 'given') {
        const g = givenOf(view(), ui.givenId);
        return g ? { kind: 'given', ref: g.id, label: `Where “${g.scenarios[0].title}” starts`, detail: `Given ${g.text}` } : null;
      }
      if (m === 'settled' && ui.line) {
        const line = look().settled(ui.line);
        return line ? { kind: 'line', ref: line.id, label: line.text, detail: [line.given && `Given ${line.given}`, line.when && `When ${line.when}`, line.then && `Then ${line.then}`].filter(Boolean).join(' ') } : null;
      }
      return null;
    }
    const ASK_WORD = { fact: 'Ask about this fact', decision: 'Ask about this decision', option: 'Ask about this option', given: 'Ask about this Given', line: 'Ask about this line' };
    function offerAsk(m, selected) {
      const subject = ui.thread ? null : subjectOf(m, selected);
      setAskSubject(subject);
      if (subject) right.querySelector('.sec')?.append(askHere(subject, ASK_WORD[subject.kind]));
    }
    frame.onCleanup(() => setAskSubject(null));

    function explainer() {
      return [
        h('div.sec', h('div.sec-k', 'Decide'), h('h3', 'Facts first, then every Then'),
          h('p', 'The facts are about the situation: who it is for, what should change, what data it can use, where it ships. Nothing is drawn for them.'),
          h('p', 'Then each decision plays out on the canvas as its Given, its When and every Then, each drawn as a wireframe with what it costs. You choose. What you choose adds up against the allowance.')),
        h('div.sec', { style: { '--d': 1 } }, h('h4', 'Keys'), h('ul.kv', h('li', h('b', '1 to 9'), ' picks an answer or previews an option'), h('li', h('b', 'Enter'), ' confirms'), h('li', h('b', 'Space'), ' skips playback'), h('li', h('b', 'R'), ' replays the decision'), h('li', h('b', '↑ ↓'), ' moves between the Givens and decisions'), h('li', h('b', 'C'), ' comments on a part of the canvas, or on what is selected'))),
      ];
    }

    function readyLines(ids) {
      const lines = view().ready.filter((l) => ids.includes(l.id));
      return h('div.sec', { style: { '--d': 1 } }, h('h4', 'Checked so far'),
        h('ul.dc-ready', lines.map((l) => h(`li${l.pass ? '.ok' : ''}`, h('i.dc-st', { data: { s: l.pass ? 'done' : 'open' } }), h('span', h('b', l.label), h('small', openDetail(view(), l)))))));
    }

    function commentsSection(list, on, about, d = 3, key = true, pin = undefined) {
      return h('div.sec', { style: { '--d': d } },
        h('h4', list.length ? `Comments (${openOnes(list).length} open)` : 'Comments'),
        list.length ? h('div.dc-tl', list.map((c) => h('button.dc-tli', { type: 'button', onclick: () => openThread(c.id) },
          h('b', c.text), h('span', `${c.author}, ${seatName(c.seat).toLowerCase()} · ${stateWord(c).toLowerCase()}${c.pin ? ` · at “${c.pin.label}”` : ''}${c.versions.length ? ` · ${plural(c.versions.length, 'version')}` : ''}`)))) : h('p', 'None yet. Comments sit on the part they are about, and settle when product and engineering back the same outcome.'),
        h('button.btn.sm', { type: 'button', style: { marginTop: '10px' }, onclick: () => commentOn(on, about, 'question', pin) }, icon('plus'), 'Comment', key ? h('kbd', 'C') : null));
    }

    /** The choice the server refused (section 6): it stays with its decision until chosen again or dismissed. */
    function refusedNote(d) {
      if (!d || refusedPick?.did !== d.id) return null;
      const { did, oid, text } = refusedPick;
      const name = d.options.find((x) => x.id === oid)?.name ?? oid;
      return h('div.sec.dc-own-was.dc-note-was.dc-refused', { attrs: { role: 'status' } }, h('p', text),
        h('span.dc-was-acts',
          h('button.lk', { type: 'button', onclick: () => { refusedPick = null; paintRight(mode()); } }, 'Dismiss'),
          h('button.lk', { type: 'button', onclick: () => { refusedPick = null; choose(did, oid); } }, `Choose “${name}” again`)));
    }

    function decisionInspector(d) {
      if (!d) return explainer();
      const v = view();
      const rec = v.record;
      const unit = settings().unit ?? 'days';
      const idx = v.path.findIndex((x) => x.id === d.id);
      const chosen = d.options.find((o) => o.id === rec.choices[d.id]?.option);
      const opts = v.options.get(d.id) ?? [];
      const how = chooseMode(env, d);
      const by = rec.choices[d.id];
      // Every way it can go, the answer in own words too, written or not: the count is what the canvas shows.
      const listed = current?.entries ?? d.options.map((option) => ({ key: option.id, option, own: option.own }));
      const ways = [...listed.filter((entry) => entry.option || entry.own), ...(listed.some((entry) => entry.own) ? [] : [{ key: R.OWN, option: null, own: true }])];
      const canOwn = idx >= 0 && how.kind !== 'locked';
      return [
        h('div.sec', h('div.sec-k', h('span', idx >= 0 ? `Decision ${idx + 1} of ${v.path.length}` : 'Not on the path'), h('span.tag', d.kind === 'screen' ? 'screen' : 'no screen')),
          h('h3', d.title),
          h('pre.gkb.dc-gwt', h('b', 'Given '), safe(() => R.given(rec, d), d.given), '\n', h('b', 'When  '), d.when, '\n', h('b', 'Then  '), chosen ? chosen.then : h('em.dimmer', 'pick one')),
          by ? h('p', `Chosen by ${by.by}, ${relTime(by.at)}.`) : null),
        h('div.sec', { style: { '--d': 1 } }, h('h4', `${['', 'One way', 'Two ways', 'Three ways', 'Four ways'][ways.length] ?? `${ways.length} ways`} this plays out`),
          h('div.dc-ways', ways.map(({ key, option: o, thread }, j) => {
            if (!o) {
              return h('button.dc-way.dc-way-own', { type: 'button', disabled: !canOwn, onclick: () => editOwn(d.id) },
                h('i.num', String(j + 1)), h('span', h('b', 'Write your own'), h('small', 'None of these? Say what should happen, in your own words.')), h('em', ''));
            }
            const ov = thread ? safe(() => R.optionView(rec, d, o), {}) : opts.find((x) => x.option.id === o.id) ?? {};
            const unpriced = o.own && !o.estimated && !rec.prices[`${d.id}/${o.id}`];
            const optEst = isAgentTime(unit) && !unpriced ? safe(() => R.optionSizing(rec, d, o, settings()), null) : null;
            return h(`button.dc-way${chosen?.id === key ? '.on' : ''}${ov.ruledOut ? '.out' : ''}`, { type: 'button', onclick: () => selectOption(key) },
              h('i.num', String(j + 1)), h('span', h('b', o.name, thread ? h('span.tag', 'draft') : o.own ? h('span.tag', 'own words') : ov.proposed ? h('span.tag', 'proposed') : null), h('small', ov.ruledOut ? `Ruled out: ${ov.ruledOut}` : o.own ? o.then : o.tradeoff)), h('em', unpriced ? (estimating() ? 'estimating' : 'not priced') : optEst ? `${formatOptionSize(optEst.size)} · ${formatMinutes(optEst.minutes.n, { exact: true })}` : short((ov.cost ?? o.cost).n, unit)));
          }))),
        decisionEngineeringSection(env, d, 2),
        commentsSection(threadsOfDecision(rec, d.id), { kind: 'decision', ref: d.id }, d.title, 3, false),
        h('div.sec-act', how.kind === 'propose' ? h('small', `${how.why} Picks go in as versions.`) : h('small.dc-kbd-hint', `Press 1 to ${Math.min(ways.length, 9)} to preview. Press Enter to choose, or double-click an option.`)),
      ];
    }

    // A comment from the inspector sits on the Given's words, as a pin on them would.
    const GIVEN_PIN = { x: 0.5, y: 0.5, label: 'The Given, as written', at: 'given' };

    function givenInspector(g) {
      if (!g) return explainer();
      const rec = record();
      const rests = [...g.sources, ...g.because.map((b) => ({ kind: 'decision', id: b.id, label: 'Earlier choice', question: b.title, answer: b.option, state: 'chosen' }))];
      const first = g.scenarios[0];
      return [
        h('div.sec', h('div.sec-k', h('span', `Given ${g.n} of ${g.of}`), h('span.tag', plural(g.scenarios.length, 'scenario'))),
          h('h3', g.scenarios.length === 1 ? 'Where this scenario starts' : 'Where these scenarios start'),
          h('pre.gkb.dc-gwt', h('b', 'Given '), g.text),
          g.original !== g.text ? h('p', h('b', 'First written: '), g.original) : null,
          h('p', 'Nobody chooses a Given. It follows from the facts and from what was chosen before. To change it, change what it rests on, or comment on its words.')),
        h('div.sec', { style: { '--d': 1 } }, h('h4', 'What it rests on'),
          rests.length
            ? h('div.dc-ways', rests.map((x) => h('button.dc-way', { type: 'button', onclick: () => (x.kind === 'fact' ? openFact(x.id) : openDecision(x.id)) },
              h('i.num', x.kind === 'fact' ? 'F' : 'D'), h('span', h('b', x.answer || 'Not answered'), h('small', `${x.label}: ${x.question}`)), h('em', x.state === 'proposed' ? 'not confirmed' : x.state))))
            : h('p', 'No fact or earlier choice wrote these words. The agent wrote them with the decision.')),
        h('div.sec', { style: { '--d': 2 } }, h('h4', `${plural(g.scenarios.length, 'scenario')} from here`),
          h('div.dc-ways', g.scenarios.map((x, j) => h('button.dc-way', { type: 'button', onclick: () => openDecision(x.id) },
            h('i.num', String(view().path.findIndex((d) => d.id === x.id) + 1)), h('span', h('b', x.title), h('small', x.chosen ? `Chosen: ${x.chosen}` : `When ${x.when}`)), h('em', x.chosen ? 'decided' : 'open'))))),
        commentsSection(givenThreads(rec, g), { kind: 'decision', ref: g.id }, `The Given: ${g.text}`, 3, true, GIVEN_PIN),
        h('div.sec-act.dc-gv-act', h('small', 'Press Enter to open the first scenario.'),
          first ? h('button.btn.pri', { type: 'button', onclick: () => openDecision(first.id) }, 'Open the first scenario', h('kbd', 'Enter')) : null),
      ];
    }

    function draftInspector(d, { key, option, thread, version }) {
      const cost = safe(() => R.optionView(record(), d, option).cost, option.cost);
      const how = chooseMode(env, d);
      const j = current?.entries.findIndex((entry) => entry.key === key) ?? -1;
      return [h('div.sec',
        h('div.sec-k', h('span', `Drafted by ${version.author === 'agent' ? 'an agent' : version.author}`), h('button.lk', { type: 'button', onclick: clearSelection }, 'Back')),
        h('h3', option.name), h('pre.gkb.dc-gwt', h('b', 'Then '), option.then), h('p', option.tradeoff),
        h('p', h('b', long(cost.n, settings().unit ?? 'days')), ' for this option.'), version.why ? h('p', version.why) : null),
      h('div.sec-act',
        h('button.btn.pri.wide', { type: 'button', disabled: how.kind === 'locked', onclick: () => choose(d.id, key) }, `${how.kind === 'propose' ? 'Propose' : 'Choose'} option ${j + 1}`, h('kbd', 'Enter')),
        h('button.lk', { type: 'button', onclick: () => openThread(thread.id) }, 'Open version'))];
    }

    function optionInspector(d, o) {
      const v = view();
      const rec = v.record;
      const st = settings();
      const unit = st.unit ?? 'days';
      const at = current?.entries.findIndex((entry) => entry.key === o.id) ?? -1;
      const j = at >= 0 ? at : d.options.indexOf(o);
      const ov = v.options.get(d.id)?.find((x) => x.option.id === o.id) ?? {};
      const unpriced = o.own && !o.estimated && !rec.prices[`${d.id}/${o.id}`];
      const cost = ov.cost ?? o.cost;
      const priced = rec.prices[`${d.id}/${o.id}`];
      const agent = isAgentTime(unit);
      const optEst = agent ? safe(() => R.optionSizing(rec, d, o, st), null) : null;
      const engRange = !priced ? E.pendingEngineeringRange(rec, d.id, o.id) : null;
      const baseShown = optEst ? { ...cost, n: optEst.minutes.n, lo: optEst.minutes.lo, hi: optEst.minutes.hi, size: optEst.size } : cost;
      const shownCost = engRange ? { ...baseShown, lo: engRange.lo, hi: engRange.hi } : baseShown;
      const engExclusion = E.optionExcludedByEngineering(rec, d.id, o.id);
      const ruledOut = ov.ruledOut || (engExclusion ? `Excluded by engineering decision (${engExclusion.ref.link}): ${engExclusion.why}` : null);
      const how = chooseMode(env, d);
      const isEng = holds(seat(), ['engineering', 'lead']);
      const chosen = rec.choices[d.id]?.option === o.id;
      const lk = look();
      // what choosing it would do to slice 1, asked of core on the record as it would be
      let after = null;
      if (!chosen && !ruledOut && !unpriced) {
        try { after = R.totals({ ...rec, choices: { ...rec.choices, [d.id]: { option: o.id } }, thin: Object.fromEntries(Object.entries(rec.thin).filter(([k]) => k !== d.id)) }, st); } catch { after = null; }
      }
      const fx = (o.effects ?? []).map((e) => effectLine(e, lk)).filter(Boolean);
      const signoffs = rec.signoffs.filter((x) => x.decision === d.id && x.option === o.id);
      const writingOwn = o.own && ownOpen(d.id);
      const btn = ruledOut || writingOwn ? null : h('button.btn.pri.wide', { type: 'button', disabled: how.kind === 'locked', onclick: () => choose(d.id, o.id) },
        chosen ? `Keep option ${j + 1}` : how.kind === 'propose' ? `Propose option ${j + 1}` : `Choose option ${j + 1}`, h('kbd', 'Enter'));
      // While the words are being written, their one row of buttons is on the card.
      const ownActs = writingOwn ? h('p.dc-by', 'Save or cancel on the card, where you write.') : o.own && how.kind === 'choose' ? h('div.dc-own-acts',
        h('button.btn.sm', { type: 'button', onclick: () => editOwn(d.id) }, 'Edit the words'),
        h('button.btn.sm.quiet', { type: 'button', onclick: () => removeOwn(d) }, 'Remove')) : null;
      return [
        h('div.sec', h('div.sec-k', h('span', `${d.title}, option ${j + 1} of ${current?.entries.length ?? d.options.length}`), h('button.lk', { type: 'button', onclick: clearSelection }, 'Back')),
          h('h3', o.name, o.own ? h('span.tag.dc-h3tag', 'own words') : ov.proposed ? h('span.tag.dc-h3tag', 'proposed') : null, chosen ? h('span.tag.ink.dc-h3tag', 'chosen') : null),
          h('pre.gkb.dc-gwt', h('b', 'Then '), o.then),
          o.own ? h('p.dc-by', `Written by ${o.by}, ${relTime(o.at)}. Layout draws it from these words, and the spec keeps them as written.`) : null,
          o.own && o.statesChange ? h('p.dc-own-change', icon('arrow'), h('span', o.statesChange)) : null,
          ownActs,
          ruledOut ? h('p.dc-ruled', h('b', 'Ruled out. '), ruledOut) : null,
          ov.proposed ? h('p', h('b', 'Why the research proposes it. '), d.reason) : null),
        todaySection(o),
        unpriced ? h('div.sec', { style: { '--d': 1 } }, h('h4', 'What it costs'),
          h('p', estimating() ? 'An agent is estimating it now, as it prices an option.' : 'Not estimated yet. An agent prices it as it prices an option, before Scope weighs the slice.'),
          estimating() ? h('div.rs-live', h('i.job-dot'), h('span', 'Estimating')) : how.kind === 'choose' ? h('button.btn.sm', { type: 'button', onclick: estimateNow }, 'Estimate now') : null,
          isEng ? h('button.btn.sm', { type: 'button', style: { marginTop: '8px' }, onclick: () => repriceDialog(actions, d, o, shownCost, unit) }, 'Price it yourself') : null) :
        h('div.sec', { style: { '--d': 1 } }, h('h4', 'What it costs'),
          agent
            ? h('div.dc-bigcost',
              h('b', formatMinutes(shownCost.n, { about: true, exact: shownCost.n < 10 })),
              h('span', `${formatOptionSize(optEst?.size)} order`),
              formatMinutesRange(shownCost) ? h('small', `${formatMinutesRange(shownCost)} · ${formatTokenRange(optEst?.tokens)}`) : h('small', formatTokenRange(optEst?.tokens)))
            : h('div.dc-bigcost', h('b', num(shownCost.n)), h('span', unit), range(shownCost, unit) ? h('small', range(shownCost, unit)) : null),
          h('p', cost.basis),
          h('p.dc-by', priced ? `Corrected by ${priced.by}, ${relTime(priced.at)}: ${priced.why}` : o.own ? 'An estimate: an agent priced these words as it prices an option. Engineering corrects it if it is off.' : 'Estimated by the agent. Engineering corrects it if it is off.'),
          isEng ? h('button.btn.sm', { type: 'button', style: { marginTop: '8px' }, onclick: () => repriceDialog(actions, d, o, shownCost, unit) }, 'Correct the price') : null),
        o.own ? null : noteSection(d, o, chosen, how),
        o.own && !o.tradeoff ? null : h('div.sec', { style: { '--d': 2 } }, h('h4', 'Trade-off'), h('p', o.tradeoff),
          o.own ? null : [h('h4', { style: { marginTop: '12px' } }, 'Evidence'), h('div.rs-how', footingTag(o.footing), h('span', o.evidence))]),
        o.states?.length ? h('div.sec', { style: { '--d': 3 } }, h('h4', 'States'),
          h('ul.dc-istates', o.states.map((x) => h('li', h('b', STATE_NAME[x.s] ?? x.s), h('span', x.text, x.how !== 'then' ? h('em', ` (${HOW_NAME[x.how] ?? x.how})`) : null))))) : null,
        h('div.sec', { style: { '--d': 4 } }, h('h4', 'What choosing it sets in motion'),
          h('ul.dc-motion',
            fx.length ? fx.map((t) => h('li', icon('arrow'), h('span', t))) : h('li', icon('arrow'), h('span', 'No other decision changes.')),
            after ? h(`li${after.over ? '.b' : ''}`, icon('gauge'), h('span', `Slice ${R.sliceNumber(record())} comes to ${long(after.slice1, unit)}${agent && after.sizing?.tokens ? ` (${formatTokenRange(after.sizing.tokens)})` : ''}${after.allowance != null ? ` of ${agent ? formatMinutes(after.allowance) : after.allowance}` : ''}${after.over ? `, ${long(after.over, unit, { about: false })} over. Scope will propose a cut` : ''}.`)) : null,
            (ov.needsSignoff ?? []).map((f) => h('li.b', icon('rules'), h('span', `Touches ${flagName(f).toLowerCase()}: needs an engineer’s sign-off before hand-off.`))),
            o.needs_eng ? h('li', icon('agent'), h('span', 'Needs engineering work. Engineering decides how it is built.')) : null)),
        o.flags?.length ? h('div.sec', { style: { '--d': 5 } }, h('h4', 'Sign-off'),
          h('ul.dc-signs', o.flags.map((f) => {
            const done = signoffs.find((x) => x.flag === f);
            const asked = H.pendingSignoff(rec, d.id, o.id, f);
            const wanted = !st.playbook?.signoff || st.playbook.signoff.includes(f);
            const waits = !asked ? 'Waiting on engineering' : isEng ? `${asked.by} asked for it, ${relTime(asked.at)}` : `Needs ${engineerName(S())}. Requested`;
            return h('li', h('i.dc-st', { data: { s: done ? 'done' : 'open' } }), h('span', h('b', flagName(f)), h('small', done ? `Signed off by ${done.by}, ${relTime(done.at)}` : waits)),
              done ? null : isEng ? h('button.btn.sm', { type: 'button', onclick: () => actions.applyOp('signOff', d.id, o.id, f) }, 'Sign off')
                : seat() === 'product' && wanted && !asked ? signoffButton(actions, S, d.id, o.id, f) : null);
          }))) : null,
        optionEngineeringSection(env, d, o, 6),
        commentsSection(threadsOn(rec, 'option', `${d.id}/${o.id}`), { kind: 'option', ref: `${d.id}/${o.id}` }, `${d.title}: ${o.name}`, 7, false),
        h('div.sec-act', btn, how.kind === 'propose' && !ruledOut ? h('small', how.why) : null),
      ];
    }

    /** The own card selected while it has no words yet: what writing one does. */
    function ownInvite(d) {
      const n = current?.entries.length ?? d.options.length + 1;
      const how = chooseMode(env, d);
      return [
        h('div.sec', h('div.sec-k', h('span', `${d.title}, option ${n} of ${n}`), h('button.lk', { type: 'button', onclick: clearSelection }, 'Back')),
          h('h3', 'Write your own'),
          h('pre.gkb.dc-gwt', h('b', 'Given '), safe(() => R.given(record(), d), d.given), '\n', h('b', 'When  '), d.when, '\n', h('b', 'Then  '), h('em.dimmer', 'in your words')),
          h('p', 'Say what the user sees, as the Thens of the options do. One or two sentences are enough.'),
          h('p', how.kind === 'propose'
            ? `${how.why} Your words go in as a comment on this decision, and an agent drafts them as a version for both seats to back.`
            : 'It is chosen like an option. An agent estimates its cost, Scope weighs it, Layout draws it from your words, and the spec and the work orders keep them as you wrote them.')),
        h('div.sec-act', ownOpen(d.id) ? h('small', 'Save or cancel on the card, where you write.') : null,
          h('small.dc-kbd-hint', 'Cmd or Ctrl and Enter saves it. Esc stops writing; your words stay until you save, cancel or clear them.')),
      ];
    }

    /** "Add a note" on an option card: the option opens in the panel, its note field in view and focused. */
    function openNote(oid) {
      selectOption(oid);
      requestAnimationFrame(() => {
        const field = right.querySelector('.dc-note-field');
        if (!field) return;
        field.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        field.focus({ preventScroll: true });
      });
    }

    /** A few words that travel with a proposed option's choice into the log and the spec. */
    function noteSection(d, o, chosen, how) {
      if (how.kind !== 'choose') return null;
      const now = record().choices[d.id] ?? null;
      // A choice its linked D-NN answers keeps its note in that file (PL-166): shown here, changed only there.
      if (chosen && now?.from) {
        return now.note ? h('div.sec', { style: { '--d': 2 } }, h('h4', 'Note'), h('p', now.note),
          h('div.dc-note-f', h('small', `Written in ${now.from.item} ${now.from.decision}. Change it there; it travels with the choice into the spec.`))) : null;
      }
      const saved = chosen ? now?.note ?? '' : '';
      const key = `${d.id}/note/${o.id}`;
      const kept = readDraft(frame, key);
      // Where the note was begun: the choice then, and this option's note then. Another option chosen since, or this
      // note changed since, shows above the note, and then the note goes in knowingly; sent before this page knew of
      // it, the server refuses it and the note stays here.
      const seen = typeof kept?.seen === 'string' ? kept.seen : now?.option ?? '';
      const was = typeof kept?.was === 'string' ? kept.was : saved;
      const newer = kept && now && now.option !== seen && now.option !== o.id ? now : null;
      const theirs = kept && !newer && was !== saved;
      const knowing = newer ? now.option : seen;
      const from = theirs ? saved : was;
      const picked = newer ? d.options.find((x) => x.id === newer.option) : null;
      const field = h('textarea.ta.dc-note-field', { value: kept?.text ?? saved, attrs: { rows: 2, 'aria-label': 'Note for this choice', placeholder: 'Why this one, or what to keep in mind. Optional.' } });
      const send = () => (chosen ? saveNote(d, o, field.value, from) : choose(d.id, o.id, { seen: knowing, noteWas: from }));
      const save = chosen ? h('button.btn.sm', { type: 'button', onclick: send }, theirs ? 'Save mine' : saved ? 'Save note' : 'Add note') : null;
      const sync = () => {
        if (save) save.disabled = !changed(field.value, saved);
        if (changed(field.value, saved)) keepDraft(frame, key, { text: field.value, was, seen });
        else dropDraft(frame, key);
      };
      field.addEventListener('input', sync);
      field.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return;
        e.preventDefault();
        // With a newer choice shown above, the keyboard does not replace it: that takes the button that says so.
        if (newer) toast(`“${picked?.name ?? newer.option}” is chosen now. Keep it, or choose “${o.name}” with your note.`, { quiet: true });
        else send();
      });
      sync();
      const drop = (label) => h('button.lk', { type: 'button', onclick: () => { dropDraft(frame, key); paintRight(mode()); } }, label);
      return h('div.sec', { style: { '--d': 2 } }, h('h4', 'Note'),
        newer ? h('div.dc-own-was.dc-note-was', { attrs: { role: 'status' } },
          h('small', `${newer.by === env.me() ? 'You chose this in another window' : `${newer.by} chose this while you wrote this note`}, ${relTime(newer.at)}:`),
          h('p', picked?.name ?? newer.option),
          h('span.dc-was-acts', drop('Keep their choice'),
            h('button.lk', { type: 'button', onclick: () => choose(d.id, o.id, { seen: knowing, noteWas: from }) }, `Choose “${o.name}” with my note`))) : null,
        theirs ? h('div.dc-own-was.dc-note-was', { attrs: { role: 'status' } },
          h('small', !saved ? 'The note was removed while you wrote yours.' : was ? 'The note was changed while you wrote yours. It says now:' : 'A note was added while you wrote yours:'),
          saved ? h('p', saved) : null,
          h('span.dc-was-acts', drop(saved ? 'Use theirs' : 'Leave it removed'),
            h('button.lk', { type: 'button', onclick: send }, chosen ? 'Save mine' : `Choose “${o.name}” with my note`))) : null,
        field,
        pathWarning(field),
        h('div.dc-note-f', h('small', chosen ? 'Travels with the choice into the log and the spec.' : 'Goes in with the choice, into the log and the spec.'), save));
    }

    async function saveNote(d, o, text, from) {
      const why = R.wordsProblem(text, R.NOTE_MAX, 'A note', { empty: true });
      if (why) { toast(why, { quiet: true }); return; }
      const key = `${d.id}/note/${o.id}`;
      // The note is for this option and the note it began from: if either changed meanwhile it is refused, the draft
      // stays, and the change shows above it (no toast over it).
      const sent = await actions.applyOpHere('noteChoice', d.id, text, o.id, from);
      if (disposed) return;
      if (!sent.record) {
        await actions.refreshFeature();
        if (disposed) return;
        paintRight(mode());
        if (sent.refused && !right.querySelector('.dc-note-was')) toast(sent.refused, { quiet: true });
        return;
      }
      const typing = document.activeElement?.matches?.('.dc-note-field');
      // Words typed while it was saving stay in the field, going on from the note just saved.
      const more = settleDraft(frame, key, text, sent.record.choices[d.id]?.note ?? '');
      toast(more ? 'Note saved. What you typed since is still here: save again to keep it.' : sent.record.choices[d.id]?.note ? 'Note saved. It travels with the choice.' : 'Note removed.');
      paintRight(mode());
      const field = typing && right.querySelector('.dc-note-field');
      if (field) { field.focus({ preventScroll: true }); field.setSelectionRange(field.value.length, field.value.length); }
    }

    function settledOverview() {
      const sl = settledLines(record());
      return [
        h('div.sec', h('div.sec-k', 'Settled by convention'), h('h3', 'Listed, not asked'),
          h('p', 'You are asked only what is yours to decide. Everything convention answers is written down here instead, with its source.'),
          h('p', `${plural(sl.scenarios.length, 'scenario')} by convention ${sl.scenarios.length === 1 ? 'is' : 'are'} built in slice ${R.sliceNumber(record())} and never move.${sl.rules.length ? ` ${plural(sl.rules.length, 'plain rule')} ${sl.rules.length === 1 ? 'costs nothing on its own' : 'cost nothing on their own'}.` : ''}`)),
        h('div.sec', { style: { '--d': 1 } }, h('h4', 'Disagree with one'), h('p', 'Press Disagree on any line. It opens a comment on that line for product and engineering to settle.')),
      ];
    }

    // ---------- actions ----------
    function openFact(id) {
      ui.view = 'facts'; ui.factId = id; ui.thread = null;
      paint();
    }
    function openDecision(id) {
      if (!factsDone()) { toast('Answer or defer the facts first. No decision opens while a fact is pending.', { quiet: true }); return; }
      ui.view = 'decision'; ui.decisionId = id; ui.sel = null; ui.thread = null; ui.ownEdit = null;
      paint();
    }
    function openGiven(id) {
      if (!factsDone()) { toast('Answer or defer the facts first. No decision opens while a fact is pending.', { quiet: true }); return; }
      const g = givenOf(view(), id);
      if (!g) return;
      current?.player.stop();
      ui.view = 'given'; ui.givenId = g.id; ui.sel = null; ui.thread = null;
      paint();
    }
    function openLine(id) { ui.view = 'settled'; ui.line = ui.line === id ? null : id; ui.thread = null; paint(true); }
    function openThread(id) { if (!id) return; ui.thread = id; paintRight(mode()); }
    function pickAnswer(fid, aid) { ui.picks[fid] = aid; ui.factId = fid; paint(); }

    async function factPrimary(fid) {
      const f = view().facts.find((x) => x.id === fid);
      if (!f) return;
      const a = pickedAnswer(env, f);
      const act = factAction(env, f);
      if (act.kind === 'ask') return askFact(fid, a.id);
      if (act.kind === 'keep') { nextFact(fid); return; }
      if (act.kind !== 'confirm') { if (act.kind === 'waiting') toast('Engineering answers this one by confirming it.', { quiet: true }); return; }
      // Pinned: the repaint the confirm brings keeps this card in place, and nextFact glides on from it.
      ui.factId = fid;
      const card = wrap.querySelector(`.dc-fc[data-fact="${CSS.escape(fid)}"] .dc-fcard`);
      card?.classList.add('dc-confirming');
      const before = record();
      const rec = await actions.applyOp('confirmFact', fid, a.id);
      if (!rec) { card?.classList.remove('dc-confirming'); return; }
      undoneToast(before, rec, null);
      delete ui.picks[fid];
      nextFact(fid);
    }
    function nextFact(fid) {
      const facts = view().facts;
      const rec = record();
      const i = facts.findIndex((x) => x.id === fid);
      const next = [...facts.slice(i + 1), ...facts.slice(0, i)].find((x) => !isReadyToContinue(rec, x));
      if (!next) { ui.factId = null; ui.view = 'auto'; ui.decisionId = null; paint(); return; }
      // One slide, as a decision leaves: every fact glides from where it was, and the next sits where the confirmed one was.
      // A frame later, once the confirm's repaint has had its scroll put back (keepPlace), so the glide starts from what is seen.
      requestAnimationFrame(() => {
        if (disposed) return;
        ui.factId = next.id; ui.view = 'facts';
        const parts = () => wrap.querySelectorAll('.dc-fhead, .dc-flist > li');
        // Where the confirmed card starts, but never above the canvas: the next one's question is always in view.
        const top = wrap.querySelector('.dc-fc')?.getBoundingClientRect().top;
        const from = top == null ? null : Math.max(top, canvas.getBoundingClientRect().top + 16);
        flip(parts(), () => { factFrom = from; paint(); factFrom = null; }, { key: (el) => el.dataset.fact ?? 'head', now: parts });
      });
    }
    async function askFact(fid, aid) {
      const rec = await actions.applyOp('askFact', fid, aid);
      if (rec) toast('Asked engineering to price it. The fact keeps its place until engineering confirms it.');
    }
    async function confirmAssumedFact(fid, aid) {
      ui.factId = fid;
      const before = record();
      const rec = await actions.applyOp('confirmFact', fid, aid);
      if (!rec) return;
      undoneToast(before, rec, null);
      delete ui.picks[fid];
      toast('Fact confirmed. The hand-off hold for this fact is clear.');
      nextFact(fid);
    }
    function continueFromFacts() {
      ui.factId = null;
      ui.view = 'auto';
      paint();
    }
    async function deferFact(fid) {
      const f = view().facts.find((x) => x.id === fid);
      if (!f) return;
      const fallback = R.eligibleFactAnswer(f);
      if (!fallback) {
        toast('Every answer needs engineering work nobody has priced. Ask engineering to price it.', { quiet: true });
        return;
      }
      const fx = (fallback.effects ?? []).map((e) => effectLine(e, look())).filter(Boolean);
      const ok = await dialog({
        title: "Continue without confirming yet?",
        sub: `${f.q} Design will use the working answer below, and hand-off will stay held until a person confirms or changes it.`,
        body: h('div.eng-dlg',
          h('div.eng-summary',
            h('span', h('b', 'Working answer: '), fallback.label, fallback.id === f.proposed ? ' (proposed by research)' : ' (first eligible answer)'),
            fx.length ? h('span', h('b', 'What it sets: '), fx.join(' ')) : h('span', 'Nothing further down changes with this answer.'))),
        actions: [
          { label: 'Cancel' },
          { label: 'Continue with this assumption', primary: true, on: () => true },
        ],
      });
      if (!ok) return;
      ui.factId = fid;
      const before = record();
      const reply = await actions.applyOpChecked('deferFact', [fid], { requestId: newRequestId('defer-fact') });
      if (!reply) return;
      undoneToast(before, reply.record, null);
      delete ui.picks[fid];
      toast(`Continuing with “${fallback.label}”. Hand-off requires confirmation.`);
      nextFact(fid);
    }

    function selectOption(oid, { mouse = false } = {}) {
      if (mode() !== 'decision' || settling || !current?.entries.some((entry) => entry.key === oid)) return;
      // An own card with no words yet opens its field: there is nothing to preview.
      if (oid === R.OWN && !R.ownEntry(record(), ui.decisionId)) { editOwn(ui.decisionId); return; }
      if (ui.sel === oid && !ui.thread) return;
      ui.sel = oid;
      ui.thread = null;
      applySel();
      paintRight('decision');
      current.player.play(oid, { delay: mouse ? 460 : 0, again: true });
    }
    function clearSelection() {
      current?.player.stop();
      ui.sel = null;
      applySel(); paintRight(mode());
    }
    function commitOption(key) {
      const entry = current?.entries.find((item) => item.key === key);
      if (entry?.own && (ownOpen(ui.decisionId) || !entry.option)) editOwn(ui.decisionId);
      else if (entry) choose(ui.decisionId, entry.key);
    }
    function applySel() {
      if (!current) return;
      for (const c of current.cards) {
        const on = c.dataset.o === ui.sel;
        c.classList.toggle('is-sel', on);
        const b = c.querySelector('.dc-pick');
        if (b && !b.disabled && !c.classList.contains('picked') && !c.classList.contains('out')) b.classList.toggle('pri', on);
      }
    }

    function undoneToast(before, after, except) {
      const undone = Object.keys(before.choices).filter((id) => id !== except && !after.choices[id]);
      if (undone.length) toast(`${undone.map((id) => `“${decisionById(id)?.title ?? id}”`).join(', ')} ${undone.length === 1 ? 'needs' : 'need'} a new pick: an earlier choice ruled it out.`, { ms: 5200 });
    }

    async function choose(did, oid, { seen: knowing, noteWas: knowingNote } = {}) {
      if (settling) { skipPlayback(); return; }
      const d = decisionById(did);
      const drafted = d ? draftOptions(record(), d).find((x) => x.key === oid) : null;
      const o = drafted?.option ?? d?.options.find((x) => x.id === oid);
      if (!d || !o || !view().path.some((item) => item.id === did)) return;
      const ov = drafted ? safe(() => R.optionView(record(), d, o), {}) : view().options.get(did)?.find((x) => x.option.id === oid);
      const engExclusion = E.optionExcludedByEngineering(record(), did, o.id);
      const ruledOut = ov?.ruledOut || (engExclusion ? `Excluded by engineering decision (${engExclusion.ref.link}): ${engExclusion.why}` : null);
      const card = current?.cards.find((c) => c.dataset.o === oid);
      if (ruledOut) {
        card?.classList.remove('shake'); void card?.offsetWidth; card?.classList.add('shake');
        toast(`“${o.name}” is ruled out: ${ruledOut}`, { quiet: true });
        return;
      }
      const m = chooseMode(env, d);
      if (m.kind === 'locked') { toast(m.why, { quiet: true }); return; }
      if (drafted) { current?.player.play(oid); await pickDraft(drafted); return; }
      if (m.kind === 'propose') { current?.player.play(oid); await propose(d, o); return; }
      if (!(await confirmLinked(d))) return;
      const before = record();
      let skip;
      const skipped = new Promise((r) => { skip = r; });
      settling = { skip, pick: oid };
      const playback = current?.player.play(oid);
      const noteDraft = o.own ? null : readDraft(frame, `${did}/note/${oid}`);
      const note = noteDraft?.text;
      // A note says which choice it was begun under: another chosen since, unseen here, is not replaced (the server checks).
      const seen = knowing ?? (typeof noteDraft?.seen === 'string' ? noteDraft.seen : undefined);
      // ...and the note this option had then: a note someone added or changed since is not replaced unseen either.
      const noteWas = knowingNote ?? (typeof noteDraft?.was === 'string' ? noteDraft.was : undefined);
      const differs = before.choices[did]?.option !== oid || (note != null && changed(note, before.choices[did]?.note));
      const args = note == null ? [] : [note, ...(typeof seen === 'string' ? [seen, ...(typeof noteWas === 'string' ? [noteWas] : [])] : [])];
      // With a note, a refusal shows above the note in the panel, not as a toast over it.
      const sent = !differs ? { record: before } : await actions.applyOpHere('choose', did, oid, ...args);
      const rec = sent.record;
      if (disposed) return;
      if (!rec) {
        settling = null;
        // Refused: read what changed, so the note shows the change above it, with the note kept. The decision stays
        // as it is on screen: repainted, not played again. Without a note, the refused choice stays with the decision.
        if (note == null && sent.refused) refusedPick = { did, oid, text: sent.refused };
        if (sent.refused) await actions.refreshFeature();
        if (disposed) return;
        paint(true);
        if (note != null && sent.refused && !right.querySelector('.dc-note-was')) { refusedPick = { did, oid, text: sent.refused }; paintRight(mode()); }
        return;
      }
      if (refusedPick?.did === did) refusedPick = null;
      if (note != null) settleDraft(frame, `${did}/note/${oid}`, note, rec.choices[did]?.note ?? '', oid);
      // Words being written here go on from this choice: it was made in this window, so it is no conflict.
      const writing = readDraft(frame, did);
      if (writing && typeof writing.seen === 'string') keepDraft(frame, did, { ...writing, seen: oid });
      undoneToast(before, rec, did);
      paintOutline('decision'); paintDock('decision'); // its Then lands in the spec tree
      await playback;
      if (disposed) return;
      if (current) {
        for (const c of current.cards) {
          c.classList.toggle('picked', c === card);
          c.classList.toggle('aside', c !== card && !c.hasAttribute('data-draft'));
          c.classList.remove('is-sel');
        }
        card?.classList.add('settle');
        current.wires();
      }
      if (!reducedMotion()) await Promise.race([wait(420), skipped]);
      if (disposed) return;
      settling = null;
      advance(did);
    }

    function advance(did) {
      const next = firstOpen(did);
      ui.sel = null; ui.thread = null; ui.ownEdit = null;
      if (next) { ui.view = 'decision'; ui.decisionId = next.id; }
      else { ui.view = 'auto'; ui.decisionId = did; }
      const leaving = current?.el;
      if (leaving && next && !reducedMotion()) {
        leaving.animate?.([{ opacity: 1, filter: 'blur(0)', transform: 'none' }, { opacity: 0, filter: 'blur(8px)', transform: 'translateX(-28px)' }], { duration: 200, easing: 'ease-in', fill: 'forwards' });
        setTimeout(() => { if (!disposed) paint(); }, 150);
      } else paint();
    }

    /** A pick that only a version can make: it goes in as a version and this seat backs it. Nothing asks why. */
    async function propose(d, o) {
      const open = threadsOfDecision(record(), d.id).find((c) => c.state === 'open');
      const picked = await proposePick(actions, { record, seat: seat() }, d, o, open?.id);
      if (picked) pickedToast(picked, o.name, o.id);
    }

    /** An agent's draft, the answer in own words built out among them, is picked like any option. */
    async function pickDraft(drafted) {
      const picked = await pickVersion(actions, { record, seat: seat() }, drafted.thread.id, drafted.version.id);
      // Settled, the draft is an option of the decision: its card is keyed by the option's id from then on.
      if (picked) pickedToast({ ...picked, commentId: drafted.thread.id }, drafted.option.name, picked.settled ? drafted.option.id : drafted.key);
    }

    function pickedToast({ commentId, settled, backed }, name, key) {
      if (disposed) return;
      if (!settled) openThread(commentId);
      // The repaint the pick brings replaces the button that was pressed: focus goes back to the picked card.
      requestAnimationFrame(() => {
        const lost = !document.activeElement || document.activeElement === document.body;
        if (!disposed && lost) current?.cards.find((c) => c.dataset.o === key)?.focus({ preventScroll: true });
      });
      const other = seat() === 'product' ? 'engineering' : 'product';
      toast(settled ? `“${name}” is the choice.${seat() === 'owner' ? '' : ' Both seats back it.'}`
        : backed ? `You back “${name}”. It becomes the choice when ${other} backs it too.`
        // The lead seat backs nothing (a backing counts for one seat): say so, rather than claim a pick it did not make.
        : `“${name}” is proposed as a version. A backing counts for one seat: switch to product or engineering to back it.`);
    }

    // ---------- the answer in own words ----------
    function estimating() { return S().job?.state === 'running' && S().job.stage === 'estimate'; }
    const ownOpen = (did) => ui.ownEdit === did || Boolean(readDraft(frame, did));
    const ownCardEl = () => current?.cards.find((c) => c.dataset.o === R.OWN) ?? null;

    /** Swaps the own card for its new state in place: the playback, the other cards and the camera carry on. */
    function refreshOwn({ opening = false } = {}) {
      if (!current) return null;
      const before = ownCardEl()?.getBoundingClientRect();
      const card = current.refreshOwn();
      if (opening && before && !reducedMotion()) {
        const after = card.getBoundingClientRect();
        const grow = Math.max(0, after.height - before.height);
        card.animate([{ clipPath: `inset(0 0 ${grow}px 0 round 12px)` }, { clipPath: 'inset(0 0 0 0 round 12px)' }], { duration: motion.spring.duration, easing: motion.spring.easing });
        card.querySelectorAll('.dc-own-ed > *, .dc-own-was, .dc-opt-f > *').forEach((el, i) => enter(el, { i, y: 6, blur: 5, name: 'spring' }));
      }
      return card;
    }

    function focusOwn() {
      const card = ownCardEl();
      const field = card?.querySelector('.dc-own-field');
      if (!field) return;
      // The camera glides to the card first: once the field has focus it stays where the person writes.
      // At once, not gliding: the camera stops where the card is, and its buttons stay clear of the dock and the keyboard.
      current?.player.focus(card, { instant: true, center: false });
      card.querySelector('.dc-opt-f')?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      field.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      field.focus({ preventScroll: true });
      field.setSelectionRange(field.value.length, field.value.length);
    }

    function editOwn(did) {
      if (mode() !== 'decision' || did !== ui.decisionId || settling) return;
      const d = decisionById(did);
      const how = chooseMode(env, d);
      if (how.kind === 'locked') { toast(how.why, { quiet: true }); return; }
      if (!view().path.some((item) => item.id === did)) return;
      const entry = R.ownEntry(record(), did);
      const opening = !ownOpen(did);
      // Editing saved words starts from them: the draft remembers which, so a change made meanwhile is not overwritten.
      if (opening && entry) keepDraft(frame, did, { text: entry.text, was: entry.text, seen: record().choices[did]?.option ?? '' });
      ui.ownEdit = did;
      ui.sel = R.OWN;
      ui.thread = null;
      if (opening) refreshOwn({ opening: true });
      applySel();
      paintRight('decision');
      // In the same handler, so the first key typed after the click lands in the field.
      focusOwn();
    }

    /** Esc: unchanged words close the field; changed ones stay, with the field let go. */
    function closeOwn(did, { discard = false } = {}) {
      const draft = readDraft(frame, did);
      const saved = R.ownEntry(record(), did)?.text ?? '';
      if (discard || !draft || !changed(draft.text, saved)) {
        dropDraft(frame, did);
        ui.ownEdit = null;
        refreshOwn();
        ownCardEl()?.focus({ preventScroll: true });
      } else {
        document.activeElement?.blur();
        ownCardEl()?.focus({ preventScroll: true });
        toast('Your words stay here until you save or clear them.', { quiet: true });
      }
      paintRight('decision');
    }

    function nudgeOwn(did, why) {
      const card = ownCardEl();
      card?.classList.remove('shake'); void card?.offsetWidth; card?.classList.add('shake');
      if (why) toast(why, { quiet: true });
    }

    async function saveOwn(did, text, was, seen) {
      if (settling) return;
      const d = decisionById(did);
      if (!d) return;
      const why = R.wordsProblem(text, R.OWN_MAX, 'Your answer');
      if (why) { nudgeOwn(did, why); return; }
      const how = chooseMode(env, d);
      if (how.kind === 'locked') { toast(how.why, { quiet: true }); return; }
      if (how.kind === 'propose') { await proposeOwn(d, text); return; }
      if (!(await confirmLinked(d))) return;
      const before = record();
      const entry = R.ownEntry(before, did);
      let skip;
      const skipped = new Promise((r) => { skip = r; });
      settling = { skip, pick: R.OWN };
      current?.player.stop(); // the choice is made: the options still playing in land where they are
      const same = entry && !changed(text, entry.text) && before.choices[did]?.option === R.OWN;
      const sent = same ? { record: before } : await actions.applyOpHere('writeOwn', did, text, was, ...(typeof seen === 'string' ? [seen] : []));
      const rec = sent.record;
      if (disposed) return;
      if (!rec) {
        // Refused or failed: the words stay in the field. A change made meanwhile shows above them, alone: no toast
        // over it. The decision is repainted where it is, not played again.
        settling = null;
        await actions.refreshFeature();
        if (disposed) return;
        paint(true);
        if (sent.refused && !ownCardEl()?.querySelector('.dc-own-was')) toast(sent.refused, { quiet: true });
        focusOwn();
        return;
      }
      // Words typed while the save was on its way stay in the field, going on from what was saved.
      if (settleDraft(frame, did, text, R.ownEntry(rec, did)?.text ?? '', R.OWN)) {
        settling = null;
        undoneToast(before, rec, did);
        paint(true);
        toast('Saved. What you typed since is still here: save again to keep it.', { quiet: true });
        return;
      }
      ui.ownEdit = null;
      undoneToast(before, rec, did);
      paintOutline('decision'); paintDock('decision');
      const card = refreshOwn();
      for (const c of current?.cards ?? []) {
        c.classList.toggle('aside', c !== card && !c.hasAttribute('data-draft'));
        c.classList.remove('is-sel');
      }
      card?.classList.add('settle');
      current?.wires();
      if (!same) toast(estimating() || R.ownEstimate(R.ownEntry(rec, did)) ? 'Saved in your words.' : 'Saved in your words. An agent is estimating what it costs.');
      if (!reducedMotion()) await Promise.race([wait(700), skipped]);
      if (disposed) return;
      settling = null;
      advance(did);
    }

    /** Engineering, or a decision held by a comment: the words go in as a comment, drafted into a version by an agent. */
    async function proposeOwn(d, text) {
      const rec = await actions.applyOp('comment', { on: { kind: 'decision', ref: d.id }, kind: 'requirement', text: `In my own words: ${R.tidyWords(text)}` });
      const cid = rec?.comments.at(-1)?.id;
      if (!cid) return;
      dropDraft(frame, d.id);
      ui.ownEdit = null;
      refreshOwn();
      openThread(cid);
      toast('Proposed as a comment. An agent drafts it as a version for both seats to back.');
      askDraft(tctx, cid);
    }

    async function removeOwn(d) {
      const entry = R.ownEntry(record(), d.id);
      if (!entry) return;
      const chosen = record().choices[d.id]?.option === R.OWN;
      const ok = await dialog({
        title: 'Remove your answer?',
        sub: `“${R.ownName(entry.text)}” for “${d.title}”.${chosen ? ' It is the choice now, so the decision is open again.' : ''} The log keeps it, and restoring an earlier point brings it back.`,
        actions: [{ label: 'Cancel' }, { label: 'Remove', primary: true, on: () => true }],
      });
      if (!ok) return;
      // The words the person saw: others saved since are not removed unseen.
      const rec = await actions.applyOp('clearOwn', d.id, entry.text);
      if (!rec) return;
      dropDraft(frame, d.id);
      ui.ownEdit = null;
      ui.sel = null;
      toast(chosen ? 'Answer removed. The decision is open again.' : 'Answer removed.');
    }

    async function estimateNow() {
      const { projectId, featureId } = frame;
      try {
        const reply = await api.estimate(projectId, featureId);
        if (jobId(reply)) toast('Estimating. The price lands on the card.');
      } catch (error) {
        toast(error.message, { quiet: error.refused });
      }
    }

    async function commentOn(on, about, kind = 'question', pin = undefined) {
      const id = await compose(actions, { on, about, kind, pin });
      if (id) openThread(id);
    }
    function commentSelected() {
      const m = mode();
      if (m === 'facts') { const f = currentFact(env); if (f) commentOn({ kind: 'fact', ref: f.id }, f.q); return; }
      if (m === 'settled') { const l = ui.line && look().settled(ui.line); if (l) commentOn({ kind: 'decision', ref: l.id }, l.text, 'requirement'); else toast('Pick a line first, or press Disagree on it.', { quiet: true }); return; }
      if (m === 'given') { const g = givenOf(view(), ui.givenId); if (g) commentOn({ kind: 'decision', ref: g.id }, `The Given: ${g.text}`, 'question', GIVEN_PIN); return; }
      if (m === 'decision') {
        const d = decisionById(ui.decisionId);
        const o = d?.options.find((x) => x.id === ui.sel);
        if (o) commentOn({ kind: 'option', ref: `${d.id}/${o.id}` }, `${d.title}: ${o.name}`);
        else if (d) commentOn({ kind: 'decision', ref: d.id }, d.title);
      }
    }
    // C, and the dock's Comment: pin mode where there is something to pin on, else a comment on what is selected.
    function commentKey() {
      if (!pins.toggle()) commentSelected();
    }
    function replay() {
      if (mode() !== 'decision' || settling) return;
      clearSelection();
      canvas.scrollTo({ left: 0, top: 0, behavior: 'instant' });
      current?.player.play(null, { again: true });
    }

    function skipPlayback() {
      const playing = current?.player.playing;
      if (playing) current.player.stop({ land: true });
      settling?.skip();
      return Boolean(playing || settling);
    }

    // ---------- keys ----------
    const steps = () => settings().playbook?.steps ?? ['brief', 'research', 'decide', 'scope', 'layout', 'spec', 'backlog'];
    for (let n = 1; n <= 9; n++) {
      frame.onCleanup(keys(String(n), (e) => {
        if (e.repeat) return;
        const m = mode();
        if (m === 'facts') {
          const f = currentFact(env);
          if (f && f.answers[n - 1] && !record().handoff) { pickAnswer(f.id, f.answers[n - 1].id); return; }
        } else if (m === 'decision') {
          const entry = current?.entries[n - 1];
          if (entry) selectOption(entry.key);
          return;
        }
        if (steps()[n - 1]) frame.go(steps()[n - 1]);
      }));
    }
    frame.onCleanup(keys('Enter', (e) => {
      const t = e.target;
      const m = mode();
      if (m === 'decision' && (e.repeat || skipPlayback())) return;
      const control = t?.closest?.('button, a[href], [role="radio"]');
      if (control) { if (!e.repeat) control.click(); return; }
      if (m === 'facts') { const f = currentFact(env); if (f) factPrimary(f.id); }
      else if (m === 'decision') {
        const focused = t?.closest?.('.dc-opt')?.dataset.o;
        if (focused && !ui.sel) selectOption(focused);
        else if (ui.sel) commitOption(ui.sel);
      } else if (m === 'given') { const g = givenOf(view(), ui.givenId); if (g) openDecision(g.id); }
      else if (m === 'done') frame.go(nextStep());
    }));
    const skipSpace = (e) => {
      if (e.key !== ' ' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey ||
          e.target.closest?.('input, textarea, select, [contenteditable]') || document.querySelector('.dlg-scrim')) return;
      if (skipPlayback()) e.preventDefault();
    };
    document.addEventListener('keydown', skipSpace);
    frame.onCleanup(() => document.removeEventListener('keydown', skipSpace));
    const moveSel = (dir) => {
      if (mode() !== 'decision') return;
      const entries = current?.entries ?? [];
      const i = entries.findIndex((entry) => entry.key === ui.sel);
      const j = i < 0 ? (dir > 0 ? 0 : entries.length - 1) : Math.max(0, Math.min(entries.length - 1, i + dir));
      if (entries[j]) selectOption(entries[j].key);
    };
    // the lines of the spec in order: each Given, then the decisions that start from it
    const moveDecision = (dir) => {
      const lines = givenRuns(view()).flatMap((r) => [{ given: r.id }, ...r.ids.map((id) => ({ id }))]);
      const m = mode();
      const i = lines.findIndex((l) => (m === 'given' ? l.given === ui.givenId : l.id === ui.decisionId));
      const next = lines[i < 0 ? 0 : i + dir];
      if (next?.given) openGiven(next.given);
      else if (next) openDecision(next.id);
    };
    const moveFact = (dir) => {
      const f = currentFact(env);
      if (!f || record().handoff) return;
      const a = pickedAnswer(env, f);
      const i = f.answers.indexOf(a);
      const b = f.answers[Math.max(0, Math.min(f.answers.length - 1, i + dir))];
      pickAnswer(f.id, b.id);
    };
    frame.onCleanup(keys('ArrowRight', () => moveSel(1)));
    frame.onCleanup(keys('ArrowLeft', () => moveSel(-1)));
    frame.onCleanup(keys('ArrowDown', () => (mode() === 'facts' ? moveFact(1) : moveDecision(1))));
    frame.onCleanup(keys('ArrowUp', () => (mode() === 'facts' ? moveFact(-1) : moveDecision(-1))));
    frame.onCleanup(keys('c', commentKey));
    frame.onCleanup(keys('r', replay));
    frame.onCleanup(keys('Escape', () => {
      if (ctx.drawer.isOpen) { ctx.drawer.close(); return; }
      if (document.querySelector('.shell.left-open')) { frame.closeLeft(); return; }
      if (ui.thread) { ui.thread = null; paintRight(mode()); return; }
      if (ui.sel) { clearSelection(); return; }
      if (ui.line) { ui.line = null; paint(true); }
    }, { inFields: true }));

    // ---------- follow the store ----------
    function applyJump(jump) {
      if (!jump) return;
      if (jump.kind === 'fact') {
        ui.view = 'facts';
        ui.factId = jump.factId ?? view()?.facts?.find((f) => !isConfirmed(record(), f))?.id ?? null;
        ui.thread = null;
        paint(true);
      } else if (jump.kind === 'engineering' && jump.decisionId) {
        if (!factsDone()) return;
        ui.view = 'decision';
        ui.decisionId = jump.decisionId;
        ui.sel = jump.optionId ?? null;
        ui.thread = null;
        paint(true);
      }
    }
    frame.provide?.({ openDecision, openFact, shownDecision: () => (mode() === 'decision' ? ui.decisionId : null) });
    const asked = frame.asked?.();
    if (asked) Object.assign(ui, { view: 'decision', decisionId: asked });
    const jump = takePendingDecideJump();
    if (jump) {
      if (jump.kind === 'fact') Object.assign(ui, { view: 'facts', factId: jump.factId ?? null });
      else if (jump.kind === 'engineering' && jump.decisionId) Object.assign(ui, { view: 'decision', decisionId: jump.decisionId, sel: jump.optionId ?? null });
    }
    frame.onCleanup(onDecideJump(applyJump));
    state.select((s) => [s.view, s.me, s.job?.state, s.job?.stage, s.project, s.kits], () => paint());
    state.select((s) => s.job?.line, () => {
      const el = wrap.querySelector('.dc-runline');
      if (el) el.textContent = S().job?.line || 'Working';
    }, { now: false });
  },
};

const num = (n) => String(Math.round(Number(n) * 100) / 100);
/** "The allowance is the default.", "The allowance was set by Lane.", or nothing when nobody is recorded. */
const theAllowance = (a) => (a?.default ? 'The allowance is the default.' : a?.by ? `The allowance was ${allowanceFrom(a)}.` : '');
const safe = (fn, fallback) => { try { return fn(); } catch { return fallback; } };

/** Engineering corrects a price, with a reason. With `o` null, `d` is a scenario settled by convention: { id, title }. */
export async function repriceDialog(actions, d, o, cost, unit) {
  const agent = isAgentTime(unit);
  const unitLabel = agent ? 'agent minutes' : unit;
  const n = h('input.in', { type: 'number', min: '0', step: agent ? '0.5' : '0.25', value: String(cost.n), attrs: { 'aria-label': `New price in ${unitLabel}` } });
  const why = h('textarea.ta', { attrs: { rows: 3, 'aria-label': 'Why', placeholder: 'What the estimate missed' } });
  const value = await dialog({
    title: 'Correct the price',
    sub: `${o ? `${d.title}: ${o.name}.` : `${d.title.replace(/\.$/, '')}.`} Now ${long(cost.n, unit)}${cost.basis ? `, from: ${cost.basis}` : ''}.`,
    body: h('div.dc-compose', h('div.field', h('label', `New price, in ${unitLabel}`), n), h('div.field', h('label', 'Why'), why, h('small', `The correction carries your name. Product sees it on the ${o ? 'option' : 'line'}.`))),
    actions: [{ label: 'Cancel' }, { label: 'Save the price', primary: true, on: () => {
      const v = Number(n.value);
      if (!Number.isFinite(v) || v < 0) throw new Error('A price is a number of zero or more.');
      if (!why.value.trim()) throw new Error('Say why the price changes.');
      return { n: v, why: why.value.trim() };
    } }],
  });
  if (!value) return null;
  return actions.applyOp('reprice', d.id, o?.id ?? null, value.n, value.why);
}
