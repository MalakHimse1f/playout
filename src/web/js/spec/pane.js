// The Spec's right pane: the compiled mock and, one switch away, the ready check with the hand-off and the
// files. The one next step for the seat stays at the foot of the pane in both. The mock is shown on the device
// and pose the reader picks, from the states the feature ships to; the pick is kept per feature while the app is open.

import { sliceNumber } from '/core/record.js';
import { drawnIn } from '../decide/draw.js';
import { columns } from '../layout/model.js';
import { shortLabel } from '../layout/poses.js';
import { h, keys } from '../ui.js';
import { createMock } from './mock.js';
import { mockSteps } from './mock-model.js';

const chosen = new Map();   // feature id → the pose ("target/state") the mock is shown on

/** The devices the feature ships to, each with its poses, in the order of the project's targets. */
function devicesOf(cols) {
  const out = [];
  for (const c of cols) {
    let d = out.find((x) => x.id === c.target);
    if (!d) out.push(d = { id: c.target, name: c.device, poses: [] });
    d.poses.push({ key: c.key, label: shortLabel(c.target, c.state), default: !d.poses.length });
  }
  return out;
}

/**
 * createSpecPane({ host, covering(view, scenarioId, on), onStep(id) })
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
  let last = null;           // { v, settings } of the last paint, to paint again on a new pose
  let viewsKey = '';
  const mock = createMock({
    onStep: (id) => onStep?.(view === 'mock' ? id : null),
    onView: (key) => { if (last) { chosen.set(last.v.record.id, key); paintMock(last.v, last.settings); } },
  });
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

  function paintMock(v, settings) {
    last = { v, settings };
    const cols = columns(v.record, settings).filter((c) => c.ok);
    const first = drawnIn(null, settings, v.record);
    const want = chosen.get(v.record.id);
    const col = cols.find((c) => c.key === want) ?? cols.find((c) => c.key === `${first.target}/${first.state}`) ?? cols[0];
    const on = col ? { target: col.target, state: col.state } : first;
    const devices = devicesOf(cols);
    const key = JSON.stringify([devices, col?.key]);
    if (key !== viewsKey) { viewsKey = key; mock.views({ devices, key: col?.key ?? '' }); }
    mock.set(mockSteps({ view: v, settings, on, draw: { drawnIn, covering: (id, where) => covering(v, id, where) } }), sliceNumber(v.record));
  }

  let was = null;
  return {
    side,
    paint(v, settings) {
      const pass = v.ready.filter((l) => l.pass).length;
      readyTab.textContent = v.record.handoff ? 'Hand-off' : `Ready check ${pass}/${v.ready.length}`;
      drawn = v.has.decisions;
      paintMock(v, settings);
      if (was !== drawn) { was = drawn; apply(); }
    },
    /** Plays the slides from one scenario's Given, switching to the mock if the ready check is up. */
    play(id) {
      if (!drawn) return;
      if (view !== 'mock') { view = 'mock'; apply(); }
      mock.go(id, { play: true });
    },
    /** The reader went to a scenario in the outline or the document: the mock shows its Given, when it is up. */
    pick(id) { if (drawn && view === 'mock') mock.go(id); },
    showing: () => (drawn ? view : 'ready'),
    destroy() { bind(false); mock.destroy(); },
  };
}
