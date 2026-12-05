import { CONCEPT_DEPTHS, primaryPose } from '/core/concept.js';
import { DV } from '../../../kits/devices/devices.js';
import { formPicker } from './controls.js';
import { h } from './ui.js';

export const CONCEPT_MODES = [{ id: 'guide', name: 'Guide each step' }, { id: 'autopilot', name: 'Let the agent run it' }];
export const AUTOPILOT_HINT = 'The agent researches, answers its own questions, and designs 1–3 concepts.';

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

  // PL-181: who runs the concept. The Brief offers the same choice above its run button.
  const mode = formPicker('concept-mode', 'How should this run?', CONCEPT_MODES, initial?.autopilot ? 'autopilot' : 'guide');
  const market = h('input', { type: 'checkbox', checked: initial?.market ?? false });
  const expanded = h('input', { type: 'checkbox', checked: initial?.expanded ?? false });
  const row = (label, field) => h('label.pj-concept-check', field, h('span', label));
  const el = h('div.pj-concept',
    h('div.pj-concept-fields',
      h('div.field', h('span.lbl', 'Design depth'), depth, hint),
      h('div.field', h('span.lbl', 'First device and pose'), primary, h('small', 'Start with one layout. Add the other poses after you’ve tried the concept.')),
      h('div.field', h('span.lbl', 'How should this run?'), mode, h('small', AUTOPILOT_HINT))),
    row('Research the market and competitors', market),
    edit ? row('Draw all selected devices and poses next', expanded) : null);
  return { el, read: () => ({ depth: depth.value, market: market.checked, primary: primary.value, expanded: expanded.checked, autopilot: mode.value === 'autopilot' }) };
}
