// What the Decide canvas, the Scope board and Layout have on screen to comment on, for the comment pins (pins.js),
// and the thread of a pin in Layout, which has no room for it in its right pane.

import * as R from '/core/record.js';
import { drawnIn } from '../decide/draw.js';
import { threadSections } from '../decide/threads.js';
import { wireOf } from '../layout/model.js';
import { clear, h, icon, keys, toast } from '../ui.js';
import { createPins } from './pins.js';
import { agentChip, askSections, isAsk, layoutModes, layoutThreads } from '../layout/asks.js';

// The words of a play-out: where each is written, what the pin is called and which line it is.
const WORDS = [
  ['.dc-given', 'given', 'The Given, as written'],
  ['.dc-when', 'when', 'The When, as written'],
  ['.dc-then', 'then', 'The Then, as written'],
  ['.dc-sys-then', 'then', 'The Then, as written', 1], // large, where no screen is drawn for the option
];

/**
 * The Decide canvas: each option's wireframe, the Given, When and Then in words, and the steps of the flow, in the
 * list on the left and in the summary once every decision is made. A pin on a wireframe or a Then belongs to its
 * option, one on a Given or a When to its decision.
 */
export function decideDrawings(ctx, host, list) {
  return () => {
    const { view, project } = ctx.state.get();
    if (!view) return [];
    const decisionOf = (id) => view.decisions.find((d) => d.id === id);

    const frames = [...host.querySelectorAll('.dc-opt-fr > .dc-frame:not(.dc-frame-x)')].flatMap((el) => {
      const decision = decisionOf(el.closest('.dc-stage')?.dataset.d);
      const option = decision?.options.find((o) => o.id === el.closest('.dc-opt').dataset.o);
      if (!option) return [];
      const ref = `${decision.id}/${option.id}`;
      const { target, state } = drawnIn(decision, project?.settings ?? {});
      return [{ el, on: { kind: 'option', ref }, target, state, wire: option.wire, about: `${decision.title}: ${option.name}`, holds: (c) => !c.pin.at && c.on.kind === 'option' && c.on.ref === ref }];
    });

    const words = WORDS.flatMap(([selector, at, label, n]) => [...host.querySelectorAll(`.dc-stage ${selector}`)].flatMap((el) => {
      const decision = decisionOf(el.closest('.dc-stage').dataset.d);
      const option = at === 'then' ? decision?.options.find((o) => o.id === el.closest('.dc-opt')?.dataset.o) : null;
      if (!decision || (at === 'then' && !option)) return [];
      const on = option ? { kind: 'option', ref: `${decision.id}/${option.id}` } : { kind: 'decision', ref: decision.id };
      return [{
        el, on, at, label, n, about: option ? `${decision.title}: ${option.name}` : decision.title,
        holds: (c) => c.pin.at === at && c.pin.n === n && c.on.kind === on.kind && c.on.ref === on.ref,
      }];
    }));

    const step = (el, pane) => {
      const decision = decisionOf(el.dataset.step);
      return decision ? [stepCard(el, { kind: 'decision', ref: decision.id }, 'step', 'Step', decision.title, pane)] : [];
    };
    return [
      ...frames, ...words,
      ...[...host.querySelectorAll('[data-step]')].flatMap((el) => step(el)),
      ...[...list.querySelectorAll('[data-step]')].flatMap((el) => step(el, list.closest('.left') ?? list)),
    ];
  };
}

/** A card or a step: it carries one badge for everything said about it, so a pin on it is only ever new. */
const stepCard = (el, on, at, label, about, pane) => ({
  el, on, at, label, about, pane, badge: true,
  holds: (c) => c.on.ref === on.ref || c.on.ref.startsWith(`${on.ref}/`),
});

/** The cards of the Scope board: a decision's, or a line's that is settled by convention. */
export function scopeDrawings(ctx, host) {
  return () => {
    const { view } = ctx.state.get();
    if (!view) return [];
    return [...host.querySelectorAll('.sco-card[data-d]')].flatMap((el) => {
      const key = el.dataset.d;
      const line = key.startsWith('conv:') ? key.slice(5) : null;
      const found = line ? view.record.stage.decisions?.settled?.find((l) => l.id === line) : view.decisions.find((d) => d.id === key);
      if (!found) return [];
      return [stepCard(el, { kind: line ? 'decision' : 'scope', ref: found.id }, 'card', 'Scope card', found.title ?? found.text)];
    });
  };
}

// The screens of Layout: the board's frames, the large one up close, and the small ones beside it.
function layoutDrawings(host, read, close) {
  return () => {
    const data = read();
    if (!data) return [];
    const names = new Map((data.layout.parts ?? []).map((p) => [p.id, p.name]));
    const drawing = (el, screenId, key, more) => {
      const entry = data.layout.screens.find((x) => x.id === screenId);
      const col = data.all.find((c) => c.key === key);
      let wire = null;
      try { wire = entry && col ? wireOf(data.layout, entry, col).wire : null; } catch { /* the frame says it is not drawn */ }
      if (!wire || el.closest('[hidden]')) return []; // hidden: the board while the 3D poses are on show
      const { target, state } = col;
      return [{
        el, on: { kind: 'screen', ref: screenId }, target, state, wire, names, about: `${entry.name}, ${col.name}`,
        holds: (c) => c.on.kind === 'screen' && c.on.ref === screenId && c.pin.target === target && c.pin.state === state,
        ...more,
      }];
    };
    const found = [...host.querySelectorAll('.ly-cell[data-screen][data-col] .lx-frame')].flatMap((el) => {
      const { screen, col } = el.closest('.ly-cell').dataset;
      return drawing(el, screen, col);
    });
    const up = close();
    if (up) {
      for (const el of up.el.querySelectorAll('.lx-frame.big')) found.push(...drawing(el, up.screen, up.col));
      for (const el of up.el.querySelectorAll('.ly-other .lx-frame')) found.push(...drawing(el, up.screen, el.closest('.ly-other').dataset.col, { countOnly: true }));
    }
    return found;
  };
}

/** Comment mode, the pins and their threads for Layout. `read()`: what is on show; `close()`: the screen up close. */
export function layoutComments(ctx, host, { read, close }) {
  let thread = null; // { id, body } in the drawer
  const showing = () => (thread && ctx.drawer.isOpen && thread.body.isConnected ? thread.id : null);

  const button = h('button.btn.quiet.sm', { type: 'button', title: 'Comment on part of a screen: send it to an agent, or add it to the spec (C)', data: { cpToggle: '' }, onclick: () => comment() }, icon('plus'), 'Comment', h('kbd', 'C'));
  const chip = agentChip(ctx, (id) => open(id));
  const dock = h('div.dc-dock.cp-dock', { hidden: true, data: { cp: '' }, attrs: { role: 'toolbar', 'aria-label': 'Comments' } }, button, chip);
  host.append(dock);
  host.classList.add('cp-docked');

  const pins = createPins({
    ctx, host, drawings: layoutDrawings(host, read, close), inside: '.ly-cell, .ly-fig',
    onOpen: open, selected: showing,
    onMode: (on) => { if (on) ctx.drawer.close(); },
    onPaint: (list) => { dock.hidden = !list.length; },
    threads: layoutThreads, modes: layoutModes(ctx),
  });
  const comment = () => { if (!pins.toggle()) toast('Pins go on the flat wireframes, and none is on show.', { quiet: true }); };

  function paintThread() {
    if (isAsk(thread.id)) {
      const sections = askSections(ctx, thread.id, { close: () => ctx.drawer.close() });
      if (sections) clear(thread.body, sections);
      return;
    }
    const { view, project, kits } = ctx.state.get();
    const found = view.record.comments.find((c) => c.id === thread.id);
    if (!found) return;
    const look = {
      decision: (id) => view.decisions.find((d) => d.id === id) ?? null,
      fact: (id) => view.facts.find((f) => f.id === id) ?? null,
      settled: (id) => (view.record.stage.decisions?.settled ?? []).find((l) => l.id === id) ?? null,
      unit: project?.settings?.unit ?? 'days', kits,
    };
    clear(thread.body, threadSections({ ...ctx, repaint: paintThread }, found, look, { onWithdraw: () => ctx.drawer.close() }));
  }
  function open(id) {
    if (isAsk(id)) {
      const asks = askSections(ctx, id, { close: () => ctx.drawer.close() });
      if (!asks) return;
      thread = { id, body: h('div.cp-thread') };
      ctx.drawer.open({ title: id.startsWith('note:') ? 'Note in the spec' : 'Change asked of the agent', body: thread.body });
      clear(thread.body, asks);
      pins.refresh();
      return;
    }
    const found = ctx.state.get().view.record.comments.find((c) => c.id === id);
    if (!found) return;
    thread = { id, body: h('div.cp-thread') };
    ctx.drawer.open({ title: 'Comment', sub: R.aboutWords(ctx.state.get().view.record, found), body: thread.body });
    paintThread();
    pins.refresh();
  }

  // the ring round the shown pin goes when the drawer does
  const drawer = new MutationObserver(() => pins.refresh());
  const panel = host.closest('.shell')?.querySelector(':scope > .drawer');
  if (panel) drawer.observe(panel, { attributes: true, attributeFilter: ['class'] });

  ctx.state.select((s) => [s.view, s.job?.line, s.job?.state], () => { if (showing()) paintThread(); }, { now: false });
  ctx.frame.onCleanup(keys('c', comment));
  ctx.frame.onCleanup(() => { drawer.disconnect(); host.classList.remove('cp-docked'); });
}
