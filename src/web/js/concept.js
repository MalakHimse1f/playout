import { CONCEPT_DEPTHS, primaryPose } from '/core/concept.js';
import { DV } from '../../../kits/devices/devices.js';
import { formPicker } from './controls.js';
import { h } from './ui.js';

export function conceptControls({ targets, initial, edit = false }) {
  const hint = h('small');
  const updateHint = (value) => {
    hint.textContent = CONCEPT_DEPTHS.find(({ id }) => id === value)?.focus ?? '';
  };
  const depth = formPicker('concept-depth', 'Design depth', CONCEPT_DEPTHS.map(({ id, label }) => ({ id, name: label })),
    initial?.depth ?? 'moderate', updateHint);
  updateHint(depth.value);

  const poses = targets.flatMap((target) => {
    const states = [primaryPose(target), ...target.states].filter((state, i, all) => state && all.indexOf(state) === i);
    return states.map((state) => {
      const pose = DV.targets.find(({ id }) => id === target.id)?.states.find(({ id }) => id === state);
      return { id: `${target.id}/${state}`, name: `${target.name} · ${pose?.label ?? state}` };
    });
  });
  const first = poses.find(({ id }) => id === initial?.primary) ?? poses[0];
  const primary = formPicker('concept-primary', 'First device and pose', poses, first?.id);

  const market = h('input', { type: 'checkbox', checked: initial?.market ?? false });
  const expanded = h('input', { type: 'checkbox', checked: initial?.expanded ?? false });
  const row = (label, field) => h('label.pj-concept-check', field, h('span', label));
  const el = h('div.pj-concept',
    h('div.pj-concept-fields',
      h('div.field', h('span.lbl', 'Design depth'), depth, hint),
      h('div.field', h('span.lbl', 'First device and pose'), primary, h('small', 'Start with one layout. Add the other poses after you’ve tried the concept.'))),
    row('Research the market and competitors', market),
    edit ? row('Draw all selected devices and poses next', expanded) : null);
  return { el, read: () => ({ depth: depth.value, market: market.checked, primary: primary.value, expanded: expanded.checked }) };
}
