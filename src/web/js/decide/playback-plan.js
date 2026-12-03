/** A whole decision visits every Then. A preview visits the same setup and one outcome. */
export function beatsFor(keys, target = null) {
  const outcomes = target === null ? keys : keys.filter((key) => key === target);
  return [
    { beat: 'given', hold: 780 },
    { beat: 'when', hold: 850 },
    ...outcomes.map((key, i) => ({ beat: 'then', key, hold: i === outcomes.length - 1 ? 760 : 660 })),
  ];
}

export function cameraOffset(start, size, viewport, margin, center = false) {
  if (size + 2 * margin >= viewport) return start - margin;
  if (center) return start + (size - viewport) / 2;
  if (start < margin) return start - margin;
  return Math.max(0, start + size + margin - viewport);
}
