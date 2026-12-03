// One decision on the dot grid, played out left to right: Given, When, then one column per option.
// Each Then shows its wireframe in the real device frame, its cost, trade-off, evidence, flags, states and effects.

import * as R from '/core/record.js';
import { footingTag, h, icon } from '../ui.js';
import { flagName, targetName } from '../steps/common.js';
import { arrive, drawnIn, frameEl, frameWidth, markers, orth, underFor } from './draw.js';
import { HOW_NAME, STATE_NAME, effectChip, effectLine, range, short } from './words.js';
import { badge, threadsOfDecision, threadsOn } from './threads.js';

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

/**
 * The decision's play area. Returns { el, play(), wires() }.
 * `opts.play`: run the play-out (Given, When, the wires, then every Then).
 */
export function decisionCanvas(env, decision, { play = false, height = 360, avail = 0 } = {}) {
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
  const where = drawnIn(decision, settings);
  const mode = chooseMode(env, decision);
  const slice = safe(() => R.sliceOf(record, decision.id), 1);
  const thin = Boolean(record.thin[decision.id]);
  const threads = threadsOfDecision(record, decision.id);
  const isScreen = decision.kind === 'screen';
  const proposedIdx = decision.options.findIndex((o) => o.id === decision.proposed);
  const proposed = decision.options[proposedIdx];

  // ---------- the header: which decision, why it is the team's, what research proposes ----------
  const head = h('header.dc-dh',
    h('div.dc-k',
      h('span', onPath ? `Decision ${idx + 1} of ${info.length}` : 'Not on the path'),
      decision.must ? h('span.tag.ink', { title: 'The feature cannot work without an answer to this' }, 'must decide') : null,
      isScreen ? h('span.tag', decision.screen ? `on ${decision.screen}` : 'screen') : h('span.tag', 'no screen'),
      isScreen ? h('span.tag', `${targetName(where.target, env.kits())}, ${where.state.replace(/-/g, ' ')}`) : null,
      slice === 2 ? h('span.tag', 'slice 2') : null,
      thin ? h('span.tag', 'ships thin for now') : null,
      badge(threads, { onclick: () => env.openThread(threads.find((c) => c.state === 'open')?.id) })),
    h('h2', decision.title),
    h('p.dc-dwhy', decision.why),
    proposed ? h('p.dc-prop', h('i.num', String(proposedIdx + 1)), h('span', h('b', `The research proposes “${proposed.name}”. `), decision.reason)) : null,
    !onPath ? h('p.dc-prop', h('span', 'An earlier answer took this decision off the path. It comes back if that answer changes.')) : null,
    mode.kind === 'propose' && onPath ? h('p.dc-prop.dc-lock', icon('rules'), h('span', `${mode.why} A pick here goes in as a version on its comment, for both seats to back.`)) : null);

  // ---------- Given and When ----------
  const givenText = safe(() => R.given(record, decision), decision.given);
  const given = h('section.card.dc-gw.dc-given', { data: { beat: 'given' } }, h('div.dc-gw-k', 'Given'), h('p', givenText));
  const when = h('section.card.dc-gw.dc-when', { data: { beat: 'when' } }, h('div.dc-gw-k', 'When'), h('p', decision.when));
  const setup = h('div.dc-setup', given, when);

  // ---------- one column per Then ----------
  // Each Then gets an equal share of what the canvas has beside (or under) Given and When, so wide frames fit.
  // The numbers follow the layout in decide.css: padding, the setup column and the gaps at each container width.
  const n = decision.options.length;
  const thensW = !avail ? null : avail > 900 ? avail - 342 : avail > 760 ? avail - 264 : avail - 32;
  const per = thensW ? Math.floor((thensW - (avail > 760 ? 22 : 14) * (n - 1)) / n) : null;
  const baseMax = isScreen && where.target === 'duo' && /open/.test(where.state) ? 440 : 300;
  const maxW = per ? Math.max(190, Math.min(baseMax, per - 26)) : baseMax;
  const cards = decision.options.map((o, j) => {
    const v = opts[j] ?? {};
    const cost = v.cost ?? o.cost;
    const ruled = v.ruledOut;
    const fw = isScreen && o.wire ? frameWidth(where.target, where.state, o.wire, height, maxW) : 0;
    const width = Math.max(isScreen ? fw + 26 : 0, per ? Math.max(216, Math.min(262, per)) : 262);
    const optThreads = threadsOn(record, 'option', `${decision.id}/${o.id}`);
    const priced = record.prices[`${decision.id}/${o.id}`];
    const states = o.states ?? [];
    const fx = (o.effects ?? []);

    const top = h('div.dc-opt-h',
      h('i.num', String(j + 1)),
      h('b.dc-oname', o.name),
      h('span.dc-cost', { title: [range(cost, unit), cost.basis].filter(Boolean).join('. ') }, short(cost.n, unit)));

    const tags = h('div.dc-tags',
      v.proposed ? h('span.tag', 'proposed') : null,
      o.thin ? h('span.tag', { title: 'The thinnest option that still works' }, 'thinnest') : null,
      o.builds_on ? h('span.tag', { title: `Can be built on “${decision.options.find((x) => x.id === o.builds_on)?.name}” later` }, 'builds on ' + (decision.options.find((x) => x.id === o.builds_on)?.name ?? o.builds_on)) : null,
      o.needs_eng ? h('span.tag.ink', 'needs engineering') : null,
      ...(o.flags ?? []).map((f) => h(`span.tag${(v.needsSignoff ?? []).includes(f) ? '.ink' : ''}`, (v.needsSignoff ?? []).includes(f) ? `needs ${flagName(f).toLowerCase()} sign-off` : `${flagName(f).toLowerCase()} signed off`)),
      priced ? h('span.tag', { title: priced.why }, `priced by ${priced.by}`) : null,
      badge(optThreads, { onclick: () => env.openThread(optThreads.find((c) => c.state === 'open')?.id) }));

    let picture;
    if (isScreen && o.wire) {
      picture = frameEl(where.target, where.state, o.wire, { height, maxWidth: maxW, under: o.wire.over ? underFor(record, o.wire.over) : null });
    } else if (isScreen) {
      picture = h('div.dc-sys', h('small', 'No wireframe'), h('p', 'The agent drew nothing for this option.'));
    } else {
      picture = h('div.dc-sys', { style: { minHeight: `${Math.round(height * 0.55)}px` } },
        h('small', 'No screen changes'),
        h('p.dc-sys-then', o.then),
        fx.length ? h('ul.dc-sys-fx', fx.map((e) => h('li', icon('arrow'), h('span', effectChip(e, look))))) : h('p.dc-sys-none', 'Changes nothing else on the path.'));
    }

    const body = h('div.dc-opt-b',
      h('p.dc-then', h('b', 'Then '), o.then),
      h('dl.dc-dl',
        h('dt', 'Costs'), h('dd', h('b', short(cost.n, unit)), range(cost, unit) ? ` (${range(cost, unit)})` : '', cost.basis ? h('span.dc-basis', cost.basis) : null),
        h('dt', 'Trade-off'), h('dd', o.tradeoff),
        h('dt', 'Evidence'), h('dd', footingTag(o.footing), ' ', o.evidence),
        states.length ? [h('dt', 'States'), h('dd', h('ul.dc-states', states.map((st) => h('li', h('b', STATE_NAME[st.s] ?? st.s), ' ', st.how === 'then' ? st.text : `${st.text} (${HOW_NAME[st.how] ?? st.how})`))))] : null,
        fx.length ? [h('dt', 'Effects'), h('dd', h('ul.dc-fx', fx.map((e) => h('li', effectLine(e, look)))))] : null));

    const isChosen = chosen === o.id;
    const btnLabel = ruled ? 'Ruled out' : isChosen ? 'Chosen' : mode.kind === 'propose' ? `Propose ${j + 1}` : mode.kind === 'locked' ? 'Locked' : `Choose ${j + 1}`;
    const foot = h('div.dc-opt-f',
      h('button.btn.sm.dc-pick', {
        type: 'button',
        disabled: Boolean(ruled) || mode.kind === 'locked' || !onPath,
        class: { pri: !ruled && !isChosen && env.ui.sel === o.id, on: isChosen },
        onclick: (e) => { e.stopPropagation(); env.choose(decision.id, o.id); },
      }, isChosen ? icon('ok') : null, btnLabel, !ruled && !isChosen && mode.kind !== 'locked' ? h('kbd', String(j + 1)) : null),
      h('button.icon-btn.dc-cmt', { type: 'button', title: 'Comment on this option', attrs: { 'aria-label': `Comment on ${o.name}` }, onclick: (e) => { e.stopPropagation(); env.commentOn({ kind: 'option', ref: `${decision.id}/${o.id}` }, `${decision.title}: ${o.name}`); } }, icon('plus')));

    const card = h('article.dc-opt', {
      data: { o: o.id, i: j },
      tabIndex: 0,
      style: { width: `${Math.round(width)}px`, '--j': j },
      class: { proposed: v.proposed, picked: isChosen, aside: Boolean(chosen) && !isChosen, out: Boolean(ruled), 'is-sel': env.ui.sel === o.id },
      attrs: { 'aria-label': `Option ${j + 1}: ${o.name}, ${short(cost.n, unit)}${ruled ? ', ruled out' : ''}${isChosen ? ', chosen' : ''}` },
      onclick: () => env.selectOption(o.id),
      onkeydown: (e) => { if (e.key === 'Enter' && e.target === card) { e.preventDefault(); e.stopPropagation(); env.choose(decision.id, o.id); } },
    },
    isChosen ? h('i.dc-check', icon('ok')) : null,
    top, tags,
    h('div.dc-opt-fr', picture),
    ruled ? h('div.dc-out', h('b', 'Ruled out'), h('span', ruled)) : null,
    body, foot);
    return card;
  });

  const thens = h('div.dc-thens', cards);
  const svg = h('svg.wires.dc-wires', { attrs: { 'aria-hidden': 'true' } });
  const play_ = h('div.dc-play', svg, setup, thens);
  const el = h('div.dc-stage', { data: { d: decision.id } }, head, play_);

  // ---------- the wires: When to a bus above the Thens, then down into each ----------
  let drawn = false;
  function wires(animate = false) {
    if (!el.isConnected) return;
    if (!play_.offsetWidth) return;
    // layout boxes, not painted ones: the cards may still be arriving
    const box = (el) => {
      let x = 0, y = 0, n = el;
      while (n && n !== play_) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; }
      return { left: x, top: y, width: el.offsetWidth, height: el.offsetHeight, right: x + el.offsetWidth, bottom: y + el.offsetHeight };
    };
    const w = box(when);
    const rects = cards.map(box);
    const top = Math.min(...rects.map((r) => r.top));
    const busY = top - 16;
    const side = rects.length && rects[0].left > w.right - 4;
    const start = side ? [w.right, w.top + w.height / 2] : [w.left + w.width / 2, w.bottom];
    const paths = rects.map((r, j) => {
      const cx = r.left + r.width / 2;
      const pts = side
        ? [start, [start[0] + 22, start[1]], [start[0] + 22, busY], [cx, busY], [cx, top - 5]]
        : [start, [start[0], busY], [cx, busY], [cx, top - 5]];
      const st = cards[j].classList.contains('out') ? 'pend' : chosen && chosen !== decision.options[j].id ? 'dim' : '';
      return h('path', {
        d: orth(pts),
        class: `${st}${animate ? ' draw' : ''}`,
        pathLength: animate ? '1' : undefined,
        style: animate ? `--at:${260 + j * 110}ms` : undefined,
        'marker-end': `url(#dcw-${st ? 'g' : 'h'})`,
      });
    });
    svg.replaceChildren(markers('dcw'), ...paths);
    drawn = true;
  }

  function playOut() {
    const items = [...head.children];
    items.forEach((x, i) => arrive(x, i * 35, { y: 8, blur: 6 }));
    arrive(given, 80, { x: -16, y: 0, blur: 12 });
    arrive(when, 260, { x: -16, y: 0, blur: 12 });
    cards.forEach((c, j) => arrive(c, 420 + j * 120, { y: 26, blur: 14, scale: 0.94, name: 'spring' }));
    requestAnimationFrame(() => wires(true));
  }

  return { el, cards, play: playOut, wires: () => wires(false), get drawn() { return drawn; }, play_: play };
}

const safe = (fn, fallback) => { try { return fn(); } catch { return fallback; } };
