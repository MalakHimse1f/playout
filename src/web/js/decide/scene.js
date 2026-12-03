const titleOf = (wire) => wire?.sheet?.title ?? wire?.nav?.title;

/** Reuse a scene set by an earlier choice. Otherwise draw a neutral frame on the named screen. */
export function startingWire(record, path, decision) {
  const wires = decision.options.map((o) => o.wire).filter(Boolean);
  const screen = wires[0]?.over && wires.every((wire) => wire.over === wires[0].over)
    ? wires[0].over : decision.screen;
  for (const earlier of path.slice(0, Math.max(0, path.findIndex((d) => d.id === decision.id))).reverse()) {
    if (earlier.screen !== screen) continue;
    const wire = earlier.options.find((o) => o.id === record.choices[earlier.id]?.option)?.wire;
    if (wire && !wire.over && !wire.sheet && !wire.alert) return wire;
  }
  const title = titleOf(wires[0]);
  const sharedTitle = title && wires.every((wire) => titleOf(wire) === title);
  const name = sharedTitle ? title : String(decision.screen ?? '').replace(/[-_]/g, ' ');
  return {
    nav: name ? { title: name[0].toUpperCase() + name.slice(1) } : undefined,
    body: [{ t: 'custom', name: 'Starting view', lines: 3 }],
  };
}
