// The Spec's right pane: the compiled mock and, one switch away, the ready check with the hand-off and the
// files. The one next step for the seat stays at the foot of the pane in both.

import { drawnIn, underFor } from '../decide/draw.js';
import { h, keys } from '../ui.js';
import { createMock } from './mock.js';
import { mockSteps } from './mock-model.js';

/**
 * createSpecPane({ host, covering(view, scenarioId), onStep(id) })
 * → { side (where the ready check is drawn), paint(view, settings), play(id), pick(id), showing(), current(), destroy() }
 */
export function createSpecPane({ host, covering, onStep }) {
  let view = 'mock';
  let drawn = false;     // there is something the pane can switch between
  let unbind = [];
  const tab = (id, label) => h('button', { type: 'button', data: { view: id }, onclick: () => show(id) }, label);
  const readyTab = tab('ready', 'Ready check');
  const tabs = h('div.pmk-tabs', h('div.seg', { attrs: { role: 'group', 'aria-label': 'Show on the right' } }, tab('mock', 'Mock'), readyTab));
  const side = h('div.pmk-side');
  const mock = createMock({ onStep: (id) => onStep?.(view === 'mock' ? id : null) });
  host.classList.add('pmk-right');
  host.append(tabs, mock.el, side);

  function bind(on) {
    for (const off of unbind) off();
    unbind = [];
    if (!on) return;
    unbind = [
      keys(' ', (e) => {
        const control = e.target.closest?.('button, a[href], [role="option"]');
        if (control) { if (!e.repeat) control.click(); return; }
        mock.toggle();
      }),
      keys('ArrowRight', () => mock.next()),
      keys('ArrowLeft', () => mock.prev()),
    ];
  }

  function apply() {
    const showing = drawn ? view : 'ready';
    host.dataset.view = showing;
    tabs.hidden = !drawn;
    for (const b of tabs.querySelectorAll('[data-view]')) {
      b.classList.toggle('on', b.dataset.view === showing);
      b.setAttribute('aria-pressed', String(b.dataset.view === showing));
    }
    bind(showing === 'mock');
    if (showing === 'mock') mock.show();
    else mock.hide();
    onStep?.(showing === 'mock' ? mock.current() : null);
  }

  function show(next) {
    if (next === view) return;
    view = next;
    apply();
  }

  let was = null;
  return {
    side,
    paint(v, settings) {
      const pass = v.ready.filter((l) => l.pass).length;
      readyTab.textContent = v.record.handoff ? 'Hand-off' : `Ready check ${pass}/${v.ready.length}`;
      const steps = mockSteps({ view: v, settings, draw: { drawnIn, underFor, covering: (id) => covering(v, id) } });
      drawn = v.has.decisions;
      mock.set(steps);
      if (was !== drawn) { was = drawn; apply(); }
    },
    /** Plays one scenario from its Given, switching to the mock if the ready check is up. */
    play(id) {
      if (!drawn) return;
      if (view !== 'mock') { view = 'mock'; apply(); }
      mock.go(id, { play: true });
    },
    /** The reader went to a scenario in the outline: the mock steps there, when it is up. */
    pick(id) { if (drawn && view === 'mock') mock.go(id, { play: true }); },
    showing: () => (drawn ? view : 'ready'),
    destroy() { bind(false); mock.destroy(); },
  };
}
