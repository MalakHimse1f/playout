// What the compiled mock plays (spec 7.5): slice 1, scenario by scenario, and for each the drawing it
// happens on, before and after. `draw` brings the browser-only helpers:
// { drawnIn(decision, settings), underFor(record, screenId), covering(scenarioId) → { target, state, screen, under } | null }.

import { allDecisions, scenarios } from '../../../core/record.js';

/** The screen as it stands before an option's Then: what the option draws is not there yet. */
function before(record, path, decision, after, draw) {
  const empty = (wire) => ({ nav: wire.nav, tabs: wire.tabs, body: [] });
  if (after.over) return { screen: draw.underFor(record, after.over) ?? empty(after), under: null };
  if (after.sheet || after.alert) return { screen: { ...after, sheet: undefined, alert: undefined }, under: null };
  for (const earlier of path.slice(0, Math.max(0, path.findIndex((d) => d.id === decision.id))).reverse()) {
    if (earlier.screen !== decision.screen) continue;
    const wire = earlier.options.find((o) => o.id === record.choices[earlier.id]?.option)?.wire;
    if (wire && !wire.over && !wire.sheet && !wire.alert) return { screen: wire, under: null };
  }
  return { screen: empty(after), under: null };
}

/** A drawing that is already there: the Then happens on it without changing what it is made of. */
const standing = ({ target, state, screen, under, library }) => {
  const same = { screen, under: under ?? null, ...(library?.ids.length ? { library } : {}) };
  return { type: 'screen', target, state, before: same, after: same };
};

function picture(view, settings, scenario, draw) {
  const record = view.record;
  const decision = scenario.kind === 'settled' ? null : allDecisions(record).find((d) => d.id === scenario.id);
  const wire = decision?.options.find((o) => o.id === scenario.option)?.wire;
  if (wire) {
    const laidOut = draw.covering(scenario.id);
    const library = laidOut?.library;
    const { target, state } = draw.drawnIn(decision, settings);
    return {
      type: 'screen', target, state,
      before: before(record, view.path, decision, wire, draw),
      after: { screen: wire, under: wire.over ? draw.underFor(record, wire.over) : null,
        ...(library?.ids.length ? { library: { ...library, target } } : {}) },
    };
  }
  const shown = draw.covering(scenario.id);
  if (shown) return standing(shown);
  const built = scenario.kind === 'settled' && scenario.screen ? draw.underFor(record, scenario.screen) : null;
  return built ? standing({ ...draw.drawnIn(null, settings), screen: built }) : { type: 'diagram' };
}

/** mockSteps({ view, settings, draw }) → [{ id, n, kind, title, given, when, then, standIn, rule, picture }] */
export function mockSteps({ view, settings, draw }) {
  if (!view?.has.decisions) return [];
  const decisions = allDecisions(view.record);
  const rule = (s) => (s.kind === 'settled' ? 'By convention' : decisions.find((d) => d.id === s.id)?.options.find((o) => o.id === s.option)?.name ?? '');
  return view.scenarios[1].map((s, i) => ({
    id: s.id, n: i + 1, kind: s.kind, title: s.title.replace(/\.$/, ''),
    given: s.given, when: s.when, then: s.then, standIn: Boolean(s.standIn), rule: rule(s),
    picture: picture(view, settings, s, draw),
  }));
}
