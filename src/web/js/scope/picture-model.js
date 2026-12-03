// Which small mock a Scope card carries: the option it ships, as it was drawn in Decide. `draw` brings the
// browser-only helpers of decide/draw.js: { drawnIn(decision, settings), underFor(record, screenId) }.

/** scopePicture({ record, settings, card, draw }) → null | { type: 'screen', key, target, state, screen, under } | { type: 'diagram', key } */
export function scopePicture({ record, settings, card, draw }) {
  if (card.conv || card.open) return null;
  const { d, s } = card;
  const option = d.options.find((o) => o.id === s.option);
  if (!option) return null;
  if (!option.wire) return d.kind === 'system' ? { type: 'diagram', key: `${d.id}/${option.id}` } : null;
  const { target, state } = draw.drawnIn(d, settings);
  const under = option.wire.over ? draw.underFor(record, option.wire.over) : null;
  return { type: 'screen', key: JSON.stringify([d.id, option.id, target, state, option.wire, under]), target, state, screen: option.wire, under };
}
