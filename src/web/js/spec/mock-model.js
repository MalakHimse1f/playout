// What the compiled mock shows (spec 7.5): slice 1, scenario by scenario, as plain slides on the device and
// pose the reader picked. For each scenario, the drawing its Given and When stand on and the drawing its Then
// leaves. A wireframe is only drawn on a device it was made for: a two-pane drawing for an open Duo is never
// put on an iPhone. When there is a current Layout drawing in the selected pose, use its screen and base.
// `draw` brings the browser-only helpers:
// { drawnIn(decision, settings, record) → { target, state }, covering(scenarioId, on) → { target, state, screen, under, library } | null }.

import { DV } from '../../../../kits/devices/devices.js';
import { allDecisions } from '../../../core/record.js';

const keyOf = (c) => (c ? `${c.target}/${c.state}` : '');

/** The main screens of a pose (side strips left out), or null when the device kit does not know it. */
function screensOf({ target, state }) {
  try {
    const regions = DV.viewport(target, state).regions.filter((r) => r.role !== 'strip' && r.id !== 'sidebar' && r.id !== 'nav');
    return regions.length ? regions : null;
  } catch { return null; }
}

/**
 * Can a wireframe drawn in pose `from` be drawn in pose `to`? In its own pose, always. Elsewhere only when it is
 * one plain screen (no panes) and `to` is one screen of the same size class: a phone drawing fits a closed Duo,
 * never an open one, and a drawing for an open Duo fits nothing smaller.
 */
export function fits(wire, from, to) {
  if (!wire || !from || !to) return false;
  if (keyOf(from) === keyOf(to)) return true;
  if (wire.panes?.length) return false;
  const a = screensOf(from), b = screensOf(to);
  if (!a || !b || a.length !== 1 || b.length !== 1) return false;
  return Boolean(a[0].cls?.h) && a[0].cls.h === b[0].cls?.h;
}

/** The chosen (else proposed) option of a decision. */
const picked = (record, d) => {
  const pick = record.choices[d.id]?.option ?? d.proposed;
  return d.options.find((o) => o.id === pick) ?? d.options[0];
};

/** The screen a sheet or alert is presented over, as a decision drew it, when that drawing fits `on`. */
export function underIn(record, screenId, on, settings, draw) {
  if (!screenId) return null;
  for (const d of allDecisions(record)) {
    if (d.screen !== screenId) continue;
    const wire = picked(record, d)?.wire;
    if (wire && !wire.over && fits(wire, draw.drawnIn(d, settings, record), on)) return wire;
  }
  return null;
}

/** The screen as it stands before an option's Then: what the option draws is not there yet. */
function before(record, path, decision, after, on, settings, draw) {
  const empty = (wire) => ({ nav: wire.nav, tabs: wire.tabs, body: [] });
  if (after.over) return { screen: underIn(record, after.over, on, settings, draw) ?? empty(after), under: null };
  if (after.sheet || after.alert) return { screen: { ...after, sheet: undefined, alert: undefined }, under: null };
  for (const earlier of path.slice(0, Math.max(0, path.findIndex((d) => d.id === decision.id))).reverse()) {
    if (earlier.screen !== decision.screen) continue;
    const wire = earlier.options.find((o) => o.id === record.choices[earlier.id]?.option)?.wire;
    if (!wire || wire.over || wire.sheet || wire.alert) continue;
    if (fits(wire, draw.drawnIn(earlier, settings, record), on)) return { screen: wire, under: null };
  }
  return { screen: empty(after), under: null };
}

/** A drawing that is already there: the Then happens on it without changing what it is made of. */
const standing = ({ target, state, screen, under, library }) => {
  const same = { screen, under: under ?? null, ...(library?.ids.length ? { library } : {}) };
  return { type: 'screen', target, state, before: same, after: same };
};

function picture(view, settings, scenario, on, draw) {
  const record = view.record;
  const decision = scenario.kind === 'settled' ? null : allDecisions(record).find((d) => d.id === scenario.id);
  const wire = decision?.options.find((o) => o.id === scenario.option)?.wire;
  const drawn = decision ? draw.drawnIn(decision, settings, record) : null;
  const shown = draw.covering(scenario.id, on);
  if (shown) {
    const picture = standing(shown);
    if (shown.before) picture.before = shown.before;
    else if (wire && (shown.screen.sheet || shown.screen.alert || shown.screen.dialog)) {
      picture.before = { ...picture.before, screen: { ...shown.screen, sheet: undefined, alert: undefined, dialog: undefined } };
    }
    return { ...picture, ...(wire ? { laidOut: true } : {}) };
  }
  if (wire && fits(wire, drawn, on)) {
    return {
      type: 'screen', target: on.target, state: on.state,
      before: before(record, view.path, decision, wire, on, settings, draw),
      after: { screen: wire, under: wire.over ? underIn(record, wire.over, on, settings, draw) : null },
    };
  }
  if (wire) return { type: 'elsewhere', target: drawn.target, state: drawn.state };
  const built = scenario.kind === 'settled' && scenario.screen ? underIn(record, scenario.screen, on, settings, draw) : null;
  return built ? standing({ ...on, screen: built }) : { type: 'diagram' };
}

/**
 * mockSteps({ view, settings, draw, on }) → [{ id, n, kind, title, given, when, then, standIn, rule, drawn, picture }]
 * `on`: the device and pose the mock is shown on, { target, state }; by default where the first decision draws.
 * `drawn`: the pose the scenario's decision was drawn in. `picture.laidOut`: the mock uses the Layout screen.
 */
export function mockSteps({ view, settings, draw, on }) {
  if (!view?.has.decisions) return [];
  const decisions = allDecisions(view.record);
  const where = on ?? draw.drawnIn(null, settings, view.record);
  const rule = (s) => (s.kind === 'settled' ? 'By convention' : decisions.find((d) => d.id === s.id)?.options.find((o) => o.id === s.option)?.name ?? '');
  return view.scenarios[1].map((s, i) => {
    const decision = s.kind === 'settled' ? null : decisions.find((d) => d.id === s.id);
    return {
      id: s.id, n: i + 1, kind: s.kind, title: s.title.replace(/\.$/, ''),
      given: s.given, when: s.when, then: s.then, standIn: Boolean(s.standIn), rule: rule(s),
      drawn: decision?.options.some((o) => o.wire) ? draw.drawnIn(decision, settings, view.record) : null,
      picture: picture(view, settings, s, where, draw),
    };
  });
}
