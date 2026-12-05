// One decision on the dot grid, played out left to right: Given, When, then one column per option.
// Each Then shows its wireframe in the real device frame, its cost, trade-off, evidence, flags, states and effects.

import * as R from '/core/record.js';
import { formatMinutes, formatMinutesRange, formatOptionSize, formatTokenRange, isAgentTime } from '/core/sizing.js';
import { footingTag, h, icon } from '../ui.js';
import { flagName, targetName } from '../steps/common.js';
import { drawnIn, frameEl, frameWidth, markers, orth, underFor } from './draw.js';
import { decisionPlayback } from './playback.js';
import { drawnAction, startingWire } from './scene.js';
import { draftOptions, settledDraft } from './versions.js';
import { HOW_NAME, NO_CODE_SOURCE, STATE_NAME, effectChip, effectLine, range, short, todayAndChange } from './words.js';
import { badge, threadsOfDecision, threadsOn } from './threads.js';
import { ownCard, readDraft } from './own.js';

/** The ids of the decisions on the path, in order, and whether each is chosen. */
export function pathInfo(view) {
  const record = view.record;
  return view.path.map((d, i) => ({ d, i, chosen: record.choices[d.id]?.option ?? null }));
}

/** What the option button does for this seat: choose it directly, or propose it as a version. */
export function chooseMode(env, decision) {
  const record = env.record();
  const seat = env.seat();
  if (record.handoff) return { kind: 'locked', why: 'The slice is handed off.' };
  const why = R.locked(record, decision.id);
  if (seat === 'engineering' || seat === 'agent') return { kind: 'propose', why: 'Only product changes a decision directly.' };
  if (why) return { kind: 'propose', why: `It cannot change directly: ${why}.` };
  return { kind: 'choose' };
}

/** The frames, wires and player for one decision. */
export function decisionCanvas(env, decision, { canvas, height = 360, avail = 0, onPlayback } = {}) {
  const view = env.view();
  const record = view.record;
  const settings = env.settings();
  const look = env.look();
  const unit = settings.unit ?? 'days';
  const info = pathInfo(view);
  const idx = info.findIndex((x) => x.d.id === decision.id);
  const onPath = idx >= 0;
  const chosen = record.choices[decision.id]?.option ?? null;
  const opts = view.options.get(decision.id) ?? [];
  const where = drawnIn(decision, settings, record);
  const mode = chooseMode(env, decision);
  const slice = safe(() => R.sliceOf(record, decision.id), 1);
  const thin = Boolean(record.thin[decision.id]);
  const threads = threadsOfDecision(record, decision.id);
  const isScreen = decision.kind === 'screen';
  const proposedIdx = decision.options.findIndex((o) => o.id === decision.proposed);
  const proposed = decision.options[proposedIdx];
  const drafts = draftOptions(record, decision);

  // ---------- the header: which decision, why it is the team's, what research proposes ----------
  const head = h('header.dc-dh',
    h('div.dc-k',
      h('span', onPath ? `Decision ${idx + 1} of ${info.length}` : 'Not on the path'),
      decision.must ? h('span.tag.ink', { title: 'The feature cannot work without an answer to this' }, 'must decide') : null,
      isScreen ? h('span.tag', decision.screen ? `on ${decision.screen}` : 'screen') : h('span.tag', 'no screen'),
      isScreen ? h('span.tag', `${targetName(where.target, env.kits())}, ${where.state.replace(/-/g, ' ')}`) : null,
      slice === 2 ? h('span.tag', `slice ${R.sliceNumber(record) + 1}`) : null,
      thin ? h('span.tag', 'ships thin for now') : null,
      badge(threads, { onclick: () => env.openThread(threads.find((c) => c.state === 'open')?.id) })),
    h('div.dc-dt', h('h2', decision.title),
      // The way to answer in own words, beside the decision from its first beat: it opens the card and its field.
      h('button.btn.sm.dc-own-go', { type: 'button', disabled: !onPath || mode.kind === 'locked', onclick: () => env.editOwn(decision.id) },
        icon('plus'), R.ownEntry(record, decision.id) ? 'Edit your own answer' : 'Write your own')),
    h('p.dc-dwhy', decision.why),
    env.linkNote?.(decision),
    proposed ? h('p.dc-prop', h('i.num', String(proposedIdx + 1)), h('span', h('b', `The research proposes “${proposed.name}”. `), decision.reason)) : null,
    !onPath ? h('p.dc-prop', h('span', 'An earlier answer took this decision off the path. It comes back if that answer changes.')) : null,
    mode.kind === 'propose' && onPath ? h('p.dc-prop.dc-lock', icon('rules'), h('span', `${mode.why} A pick here goes in as a version on its comment, for both seats to back.`)) : null);

  // ---------- Given and When ----------
  const givenText = safe(() => R.given(record, decision), decision.given);
  const before = isScreen ? startingWire(record, view.path, decision) : null;
  const setupWidth = Math.min(166, avail ? Math.max(70, (avail - 96) / 2) : 166);
  const setupPicture = (action) => {
    const drawing = before ? frameEl(where.target, where.state, before, { height, maxWidth: setupWidth }) : icon(action ? 'arrow' : 'kit');
    const target = action && before ? drawnAction(drawing, decision) : null;
    target?.classList.add('dc-action-target');
    const trigger = target ? h('i.dc-trigger', { attrs: { 'aria-hidden': 'true' } }) : null;
    return h(`div.dc-scene${before ? '' : '.dc-scene-system'}`, { attrs: { 'aria-hidden': 'true' } }, drawing, trigger);
  };
  const given = h('section.card.dc-gw.dc-given', { data: { beat: 'given' } }, h('div.dc-gw-k', 'Given'), h('p', givenText), setupPicture(false));
  const when = h('section.card.dc-gw.dc-when', { data: { beat: 'when' } }, h('div.dc-gw-k', 'When'), h('p', decision.when), setupPicture(true));
  const setup = h('div.dc-setup', given, when);

  // ---------- one column per Then ----------
  // Each Then gets an equal share of what the canvas has beside (or under) Given and When, so wide frames fit.
  // The numbers follow the layout in decide.css: padding, the setup column and the gaps at each container width.
  // The answer in own words is always the last card: proposed options first, then drafted versions.
  const own = { key: R.OWN, option: decision.options.find((o) => o.own) ?? null, own: true };
  const entries = [...decision.options.filter((o) => !o.own).map((option) => ({ key: option.id, option })), ...drafts, own];
  const n = entries.length;
  const thensW = !avail ? null : avail > 900 ? avail - 504 : avail > 760 ? avail - 462 : avail - 32;
  // On a phone the Thens stack, one under another, each as wide as the canvas: nothing has to be panned to.
  const stack = Boolean(thensW) && avail < 560 && n > 1;
  const per = !thensW ? null : stack ? thensW : Math.floor((thensW - (avail > 760 ? 22 : 14) * (n - 1)) / n);
  const baseMax = isScreen && where.target === 'duo' && /open/.test(where.state) ? 440 : 300;
  const maxW = per ? Math.max(190, Math.min(baseMax, per - 26)) : baseMax;
  const widths = []; // the cards before the own card, which takes the widest of them
  const noteDraft = (key) => Boolean(readDraft(env.frame, `${decision.id}/note/${key}`));
  const cards = entries.map(({ key, option: o, thread, version, own: isOwn }, j) => {
    if (isOwn) return buildOwn();
    const draft = thread && version;
    const authored = version ?? settledDraft(record, decision.id, o.id);
    const v = draft ? safe(() => R.optionView(record, decision, o), {}) : opts[j] ?? {};
    const cost = v.cost ?? o.cost;
    const agentSized = isAgentTime(unit);
    const optEst = agentSized ? safe(() => R.optionSizing(record, decision, o, settings), null) : null;
    const shownCost = optEst ? { ...cost, n: optEst.minutes.n, lo: optEst.minutes.lo, hi: optEst.minutes.hi, size: optEst.size } : cost;
    const ruled = v.ruledOut;
    const fw = isScreen && o.wire ? frameWidth(where.target, where.state, o.wire, height, maxW) : 0;
    const width = stack ? per : Math.max(isScreen ? fw + 26 : 0, per ? Math.max(216, Math.min(262, per)) : 262);
    widths.push(width);
    const optThreads = draft ? [] : threadsOn(record, 'option', `${decision.id}/${o.id}`);
    const priced = draft ? null : record.prices[`${decision.id}/${o.id}`];
    const states = o.states ?? [];
    const fx = (o.effects ?? []);

    const costText = agentSized
      ? `${formatOptionSize(optEst?.size)} · ${formatMinutes(shownCost.n, { exact: true })}`
      : short(shownCost.n, unit);
    const costRangeText = agentSized ? formatMinutesRange(shownCost) : range(shownCost, unit);
    const tokText = optEst?.tokens ? formatTokenRange(optEst.tokens) : '';

    const top = h('div.dc-opt-h',
      h('i.num', String(j + 1)),
      h('b.dc-oname', o.name),
      h('span.dc-cost', { title: [costRangeText, tokText, cost.basis].filter(Boolean).join('. ') }, costText));

    const tags = h('div.dc-tags',
      authored ? h('span.tag', `Drafted by ${authored.author === 'agent' ? 'an agent' : authored.author}`) : null,
      v.proposed ? h('span.tag', 'proposed') : null,
      o.thin ? h('span.tag', { title: 'The thinnest option that still works' }, 'thinnest') : null,
      o.builds_on ? h('span.tag', { title: `Can be built on “${decision.options.find((x) => x.id === o.builds_on)?.name}” later` }, 'builds on ' + (decision.options.find((x) => x.id === o.builds_on)?.name ?? o.builds_on)) : null,
      o.needs_eng ? h('span.tag.ink', 'needs engineering') : null,
      ...(o.flags ?? []).map((f) => h(`span.tag${(v.needsSignoff ?? []).includes(f) ? '.ink' : ''}`, (v.needsSignoff ?? []).includes(f) ? `needs ${flagName(f).toLowerCase()} sign-off` : `${flagName(f).toLowerCase()} signed off`)),
      priced ? h('span.tag', { title: priced.why }, `priced by ${priced.by}`) : null,
      badge(optThreads, { onclick: () => env.openThread(optThreads.find((c) => c.state === 'open')?.id) }));

    let picture;
    if (isScreen && o.wire) {
      picture = frameEl(where.target, where.state, o.wire, { height, maxWidth: maxW, under: o.wire.over ? underFor(record, o.wire.over, where, settings) : null });
    } else if (isScreen) {
      picture = h('div.dc-sys', h('small', 'No wireframe'), h('p', 'The agent drew nothing for this option.'));
    } else {
      picture = h('div.dc-sys', { style: { minHeight: `${Math.round(height * 0.55)}px` } },
        h('small', 'No screen changes'),
        h('p.dc-sys-then', o.then),
        fx.length ? h('ul.dc-sys-fx', fx.map((e) => h('li', icon('arrow'), h('span', effectChip(e, look))))) : h('p.dc-sys-none', 'Changes nothing else on the path.'));
    }

    const now = todayAndChange(o);
    const body = h('div.dc-opt-b',
      h('p.dc-then', h('b', 'Then '), o.then),
      h('dl.dc-dl',
        h('dt', 'Costs'), h('dd', h('b', costText), costRangeText ? ` (${costRangeText})` : '', tokText ? h('span.dc-basis', tokText) : null, cost.basis ? h('span.dc-basis', cost.basis) : null),
        h('dt', 'Trade-off'), h('dd', o.tradeoff),
        h('dt', 'Evidence'), h('dd', footingTag(o.footing), ' ', o.evidence),
        now ? [h('dt', 'Today'), h('dd', now.today, h('span.dc-basis', now.source ?? NO_CODE_SOURCE))] : null,
        now?.change ? [h('dt', 'Changes'), h('dd', now.change)] : null,
        states.length ? [h('dt', 'States'), h('dd', h('ul.dc-states', states.map((st) => h('li', h('b', STATE_NAME[st.s] ?? st.s), ' ', st.how === 'then' ? st.text : `${st.text} (${HOW_NAME[st.how] ?? st.how})`))))] : null,
        fx.length ? [h('dt', 'Effects'), h('dd', h('ul.dc-fx', fx.map((e) => h('li', effectLine(e, look)))))] : null,
        !draft && chosen === o.id && record.choices[decision.id].note ? [h('dt', 'Note'), h('dd.dc-note', record.choices[decision.id].note)] : null));

    const isChosen = !draft && chosen === o.id;
    const btnLabel = ruled ? 'Ruled out' : isChosen ? 'Chosen' : mode.kind === 'propose' ? `Propose ${j + 1}` : mode.kind === 'locked' ? 'Locked' : `Choose ${j + 1}`;
    const foot = h('div.dc-opt-f',
      draft ? h('button.btn.sm.dc-pick', { type: 'button', onclick: (e) => { e.stopPropagation(); env.openThread(thread.id); } }, 'Open version') : h('button.btn.sm.dc-pick', {
        type: 'button',
        disabled: Boolean(ruled) || mode.kind === 'locked' || !onPath,
        class: { pri: !ruled && !isChosen && env.ui.sel === key, on: isChosen },
        onclick: (e) => { e.stopPropagation(); env.choose(decision.id, o.id); },
      }, isChosen ? icon('ok') : null, btnLabel, !ruled && !isChosen && mode.kind !== 'locked' ? h('kbd', 'Enter') : null),
      // A note goes with a choice: offered on the card, it opens the option's note field, in view and focused. A note
      // begun and not sent yet (kept over a reload too) says so here.
      !draft && !ruled && onPath && mode.kind === 'choose' ? h('button.btn.sm.dc-note-go', { type: 'button', title: 'Add a note that goes with this choice', attrs: { 'aria-label': `${noteDraft(key) ? 'Your unsent note on' : 'Add a note to'} ${o.name}` }, onclick: (e) => { e.stopPropagation(); env.openNote(key); } },
        noteDraft(key) ? 'Note draft' : 'Note') : null,
      draft ? null : h('button.icon-btn.dc-cmt', { type: 'button', title: 'Comment on this option', attrs: { 'aria-label': `Comment on ${o.name}` }, onclick: (e) => { e.stopPropagation(); env.commentOn({ kind: 'option', ref: `${decision.id}/${o.id}` }, `${decision.title}: ${o.name}`); } }, icon('plus')));

    const card = h('article.dc-opt', {
      data: { o: key, i: j, draft: draft ? '' : null },
      tabIndex: 0,
      style: { width: `${Math.round(width)}px`, '--j': j },
      class: { proposed: v.proposed, picked: isChosen, aside: Boolean(chosen) && !isChosen && !draft, out: Boolean(ruled), 'is-sel': env.ui.sel === key },
      attrs: { 'aria-label': `Option ${j + 1}: ${o.name}, ${costText}${ruled ? ', ruled out' : ''}${isChosen ? ', chosen' : ''}` },
      onclick: (e) => { if (!e.target.closest('button, a')) env.selectOption(key, { mouse: e.pointerType === 'mouse' }); },
      ondblclick: (e) => { if (!e.target.closest('button, a') && env.ui.sel === key && !env.pinning()) env.commitOption(key); },
    },
    isChosen ? h('i.dc-check', icon('ok')) : null,
    top, tags,
    h('div.dc-opt-fr', picture),
    ruled ? h('div.dc-out', h('b', 'Ruled out'), h('span', ruled)) : null,
    body, foot);
    return card;
  });

  /** The own card as the record is now: built with the others, and again in place when only it changes. */
  function buildOwn() {
    const now = env.view();
    const fresh = now.decisions.find((d) => d.id === decision.id) ?? decision;
    own.option = fresh.options.find((o) => o.own) ?? null;
    return ownCard(env, fresh, {
      n: entries.length,
      // As wide as the widest card beside it: the same column, so the row ends where it would without it.
      width: stack ? per : widths.length ? Math.max(...widths) : 262,
      mode: chooseMode(env, fresh), onPath, chosen: now.record.choices[decision.id]?.option ?? null,
      view: now.options.get(decision.id)?.find((x) => x.option.id === R.OWN), estimating: env.estimating?.() ?? false, isScreen,
    });
  }
  function refreshOwn() {
    const next = buildOwn();
    cards.at(-1).replaceWith(next);
    cards[cards.length - 1] = next;
    wires();
    return next;
  }

  const ghost = env.drafting(decision.id) ? h('div.dc-draft-ghost', h('i.job-dot'), 'Drafting a version') : null;
  const thens = h('div.dc-thens', { class: { stack } }, cards.slice(0, -1), ghost, cards.at(-1));
  const svg = h('svg.wires.dc-wires', { attrs: { 'aria-hidden': 'true' } });
  const play_ = h('div.dc-play', svg, setup, thens);
  const el = h('div.dc-stage', { data: { d: decision.id } }, head, play_);

  // ---------- the wires: When to a bus above the Thens, then down into each ----------
  function wires(animate) {
    if (!el.isConnected) return;
    if (!play_.offsetWidth) return;
    // layout boxes, not painted ones: the cards may still be arriving
    const box = (el) => {
      let x = 0, y = 0, n = el;
      while (n && n !== play_) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; }
      return { left: x, top: y, width: el.offsetWidth, height: el.offsetHeight, right: x + el.offsetWidth, bottom: y + el.offsetHeight };
    };
    const g = box(given), w = box(when);
    const rects = cards.map(box);
    const top = Math.min(...rects.map((r) => r.top));
    const busY = top - 16;
    const side = rects.length && rects[0].left > w.right - 4;
    const start = side ? [w.right, w.top + w.height / 2] : [w.left + w.width / 2, w.bottom];
    const path = (points, style, key) => {
      const draw = animate === key;
      return h('path', { d: orth(points), class: `${style}${draw ? ' draw' : ''}`, pathLength: draw ? '1' : undefined, 'marker-end': `url(#dcw-${style === 'dim' || style === 'pend' ? 'g' : 'h'})` });
    };
    const visible = (el) => !el.classList.contains('dc-beat-wait');
    const lead = path([[g.right, g.top + 30], [w.left - 4, w.top + 30]], visible(when) ? '' : 'pend', 'when');
    const paths = rects.flatMap((r, j) => {
      if (!visible(cards[j])) return [];
      const cx = r.left + r.width / 2;
      // stacked: a trunk down the left of the cards, and a branch into the side of each
      const tx = Math.min(...rects.map((x) => x.left)) - 9;
      const pts = stack
        ? [start, [start[0], busY], [tx, busY], [tx, r.top + 22], [r.left - 5, r.top + 22]]
        : side
          ? [start, [start[0] + 22, start[1]], [start[0] + 22, busY], [cx, busY], [cx, top - 5]]
          : [start, [start[0], busY], [cx, busY], [cx, top - 5]];
      const card = cards[j];
      const st = card.classList.contains('out') || card.classList.contains('blank') ? 'pend' : card.classList.contains('aside') ? 'dim' : '';
      return path(pts, st, card.dataset.o);
    });
    svg.replaceChildren(markers('dcw'), lead, ...paths);
  }

  // The own card is not played: it is there from the first beat, so a person can write while the options arrive.
  const played = cards.filter((card) => card.dataset.o !== R.OWN);
  return { el, cards, entries, ghost, wires, refreshOwn, player: decisionPlayback({ stage: el, canvas, given, when, cards: played, wires, onPlayback }) };
}

const safe = (fn, fallback) => { try { return fn(); } catch { return fallback; } };
