// Which wireframes the Decide canvas and Layout have on screen, for the comment pins (pins.js), and the thread
// of a pin in Layout, which has no room for it in its right pane.

import * as R from '/core/record.js';
import { drawnIn } from '../decide/draw.js';
import { threadSections } from '../decide/threads.js';
import { wireOf } from '../layout/model.js';
import { clear, h, icon, keys, toast } from '../ui.js';
import { createPins } from './pins.js';

/** The option wireframes on the Decide canvas. A pin on one belongs to its option. */
export function decideDrawings(ctx, host) {
  return () => {
    const { view, project } = ctx.state.get();
    return [...host.querySelectorAll('.dc-opt-fr > .dc-frame:not(.dc-frame-x)')].flatMap((el) => {
      const decision = view?.decisions.find((d) => d.id === el.closest('.dc-stage')?.dataset.d);
      const option = decision?.options.find((o) => o.id === el.closest('.dc-opt').dataset.o);
      if (!option) return [];
      const ref = `${decision.id}/${option.id}`;
      const { target, state } = drawnIn(decision, project?.settings ?? {});
      return [{ el, on: { kind: 'option', ref }, target, state, wire: option.wire, about: `${decision.title}: ${option.name}`, holds: (c) => c.on.kind === 'option' && c.on.ref === ref }];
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

  const button = h('button.btn.quiet.sm', { type: 'button', title: 'Comment on part of a screen (C)', data: { cpToggle: '' }, onclick: () => comment() }, icon('plus'), 'Comment', h('kbd', 'C'));
  const dock = h('div.dc-dock.cp-dock', { hidden: true, data: { cp: '' }, attrs: { role: 'toolbar', 'aria-label': 'Comments' } }, button);
  host.append(dock);
  host.classList.add('cp-docked');

  const pins = createPins({
    ctx, host, drawings: layoutDrawings(host, read, close), inside: '.ly-cell, .ly-fig',
    onOpen: open, selected: showing,
    onMode: (on) => { if (on) ctx.drawer.close(); },
    onPaint: (list) => { dock.hidden = !list.length; },
  });
  const comment = () => { if (!pins.toggle()) toast('Pins go on the flat wireframes, and none is on show.', { quiet: true }); };

  function paintThread() {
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

  ctx.state.select((s) => s.view, () => { if (showing()) paintThread(); }, { now: false });
  ctx.frame.onCleanup(keys('c', comment));
  ctx.frame.onCleanup(() => { drawer.disconnect(); host.classList.remove('cp-docked'); });
}
