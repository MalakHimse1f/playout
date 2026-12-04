// Which small mock a Scope card carries: the option it ships, as it was drawn in Decide. `draw` brings the
// browser-only helpers of decide/draw.js: { drawnIn(decision, settings), underFor(record, screenId, on, settings) }.

import { given } from '../../../core/record.js';

const safeGiven = (record, decision) => {
  try { return given(record, decision); } catch { return decision.given ?? ''; }
};

const words = (id) => String(id ?? '').replaceAll('-', ' ');

function effectLabel(effect) {
  if (effect.t === 'given') return effect.to;
  if (effect.t === 'adds') return `Adds ${words(effect.d)}`;
  if (effect.t === 'drops') return `Drops ${words(effect.d)}`;
  if (effect.t === 'rules_out') return `Rules out ${words(effect.o)}`;
  if (effect.t === 'cost') return `${effect.add >= 0 ? '+' : ''}${effect.add} ${words(effect.d)}`;
  if (effect.t === 'measure') return effect.text;
  if (effect.t === 'targets') return (effect.keep ?? []).join(', ');
  return words(effect.t);
}

/** The chosen option's own diagram data for a system decision: Given, When, chosen rule/Then, and its branches. */
function diagramOf(record, decision, scenario, option) {
  return {
    given: scenario?.given ?? safeGiven(record, decision),
    when: scenario?.when ?? decision.when ?? '',
    rule: option.name ?? option.id,
    then: option.then ?? '',
    states: (option.states ?? []).filter((st) => st.how === 'then').map((st) => ({ s: st.s, text: st.text })),
    effects: (option.effects ?? []).map((e) => ({ t: e.t, text: effectLabel(e) })),
    flags: [...(option.flags ?? [])],
  };
}

/** scopePicture({ record, settings, card, draw }) → null | { type: 'screen', key, target, state, screen, under } | { type: 'diagram', key, diagram } */
export function scopePicture({ record, settings, card, draw }) {
  if (card.conv || card.open) return null;
  const { d, s } = card;
  const option = d.options.find((o) => o.id === s.option);
  if (!option) return null;
  if (!option.wire) {
    if (d.kind !== 'system') return null;
    const diagram = diagramOf(record, d, s, option);
    return { type: 'diagram', key: JSON.stringify([d.id, option.id, diagram]), diagram };
  }
  const { target, state } = draw.drawnIn(d, settings, record);
  const under = option.wire.over ? draw.underFor(record, option.wire.over, { target, state }, settings) : null;
  return { type: 'screen', key: JSON.stringify([d.id, option.id, target, state, option.wire, under]), target, state, screen: option.wire, under };
}
