import { AUTOPILOT_TOOLS, CUSTOM_KINDS, VISUAL_NOTE, customId, customToolProblem, recommendedForVisual, toolOn, visualRoute, weakAtVisual } from '/core/autopilot.js';
import { CONCEPT_DEPTHS, primaryPose } from '/core/concept.js';
import { DV } from '../../../kits/devices/devices.js';
import { disclosure, formPicker } from './controls.js';
import { agentPicker } from './assist/agent.js';
import { h } from './ui.js';

export const CONCEPT_MODES = [{ id: 'guide', name: 'Guide each step' }, { id: 'autopilot', name: 'Let the agent run it' }];
export const AUTOPILOT_HINT = 'The agent researches, answers its own questions, and designs 1–3 concepts.';

const TOOL_GROUPS = [{ name: 'Research', steps: ['research'] }, { name: 'Design', steps: ['draw', 'prototype'] }];
const NEEDS = { key: 'needs key', account: 'needs account' };

/**
 * Advanced (PL-183): the autopilot's tools with a switch each, and Add your own. `choices` is playout.json's
 * `autopilot`; `ios` whether this concept ships to iOS. read() gives the new `autopilot`, keeping only what differs
 * from the defaults. Nothing the person adds is run or fetched here.
 */
export function toolboxControls({ choices, ios }) {
  const tools = { ...(choices?.tools ?? {}) };
  let custom = [...(choices?.custom ?? [])];
  const list = h('div.ap-tools');
  const sw = (tool, label) => h('input', {
    type: 'checkbox', checked: toolOn({ tools }, tool), attrs: { role: 'switch', 'aria-label': label },
    onchange: (e) => { tools[tool.id] = e.target.checked; },
  });
  const paint = () => list.replaceChildren(
    ...TOOL_GROUPS.flatMap((group) => [h('h5.ap-tg', group.name), ...AUTOPILOT_TOOLS.filter((t) => group.steps.includes(t.step)).map((tool) => {
      const off = tool.ios && !ios;
      return h(`label.ap-tool${off ? '.na' : ''}`, { data: { tool: tool.id } },
        h('span.ap-tn', h('b', tool.name), h('small', tool.what)),
        h('small.ap-tk', off ? 'iOS only' : NEEDS[tool.needs] ?? 'free'),
        sw(tool, tool.name));
    })]),
    ...(custom.length ? [h('h5.ap-tg', 'Your own')] : []),
    ...custom.map((tool) => h('div.ap-tool', { data: { tool: tool.id } },
      h('span.ap-tn', h('b', tool.name), h('small', `${CUSTOM_KINDS.find((k) => k.id === tool.kind)?.name}: ${tool.source}`)),
      h('button.lk', { type: 'button', attrs: { 'aria-label': `Remove ${tool.name}` }, onclick: () => { custom = custom.filter((t) => t !== tool); delete tools[tool.id]; paint(); } }, 'Remove'),
      sw(tool, tool.name))));
  paint();

  const name = h('input.in', { type: 'text', placeholder: 'Name', maxLength: 60, attrs: { 'aria-label': 'Name' } });
  const source = h('input.in', { type: 'text', placeholder: CUSTOM_KINDS[0].source, attrs: { 'aria-label': 'Source' } });
  const why = h('small.ap-why', { attrs: { role: 'status' } });
  const kind = formPicker('concept-tool-kind', 'Kind', CUSTOM_KINDS, CUSTOM_KINDS[0].id, (id) => { source.placeholder = CUSTOM_KINDS.find((k) => k.id === id).source; });
  const add = () => {
    const tool = { id: customId(name.value.trim(), [...AUTOPILOT_TOOLS, ...custom].map((t) => t.id)), kind: kind.value, name: name.value.trim(), source: source.value.trim() };
    const problem = customToolProblem(tool);
    why.textContent = problem ?? '';
    if (problem) return;
    custom = [...custom, tool];
    name.value = '';
    source.value = '';
    paint();
  };
  const el = disclosure({
    key: 'concept-advanced', cls: 'ap-adv', summary: 'Advanced',
    body: [h('p.ap-lead', 'Tools and skills the autopilot may use. Saved for the whole project.'), list,
      h('div.ap-add', h('h5.ap-tg', 'Add your own'),
        h('div.ap-add-row', kind, name, source, h('button.btn.sm', { type: 'button', onclick: add }, 'Add')), why)],
  });
  return {
    el,
    read: () => {
      const own = Object.fromEntries(Object.entries(tools).filter(([id, on]) => on !== (AUTOPILOT_TOOLS.find((t) => t.id === id)?.default ?? true)));
      const next = { ...(Object.keys(own).length ? { tools: own } : {}), ...(custom.length ? { custom } : {}) };
      return Object.keys(next).length ? next : undefined;
    },
  };
}

/** Whether the concept form's market research box starts ticked (PL-208): on for autopilot, which has no one to ask. */
export const marketDefault = (initial, autopilot) => initial?.market ?? autopilot;

/**
 * The concept form. `toolbox` is toolboxControls' result, shown as Advanced (PL-183, on the new-concept form too since
 * PL-208). `visual` ({ providers, routing }) shows the visual design agent, the recommended one unless the project
 * chose another; read() then gives `visual`, the route picked.
 */
export function conceptControls({ targets, initial, edit = false, toolbox, visual }) {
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
  let piloted = Boolean(initial?.autopilot);
  let marketTouched = initial?.market !== undefined;
  const modeHint = h('small', { hidden: !piloted }, AUTOPILOT_HINT);
  const market = h('input', { type: 'checkbox', checked: marketDefault(initial, piloted), onchange: () => { marketTouched = true; } });
  const mode = formPicker('concept-mode', 'How should this run?', CONCEPT_MODES, piloted ? 'autopilot' : 'guide', (id) => {
    piloted = id === 'autopilot';
    modeHint.hidden = !piloted; // the autopilot's words only when it runs (PL-208)
    if (!marketTouched) market.checked = piloted;
  });
  const expanded = h('input', { type: 'checkbox', checked: initial?.expanded ?? false });
  const row = (label, field) => h('label.pj-concept-check', field, h('span', label));

  // PL-208: the agent that draws the concept, shown and settable here; Claude Opus at high effort when available.
  let route = visual ? initial?.visual ?? visualRoute(visual.routing, visual.providers) : null;
  const visualNote = h('small');
  const paintNote = () => { visualNote.textContent = weakAtVisual(route) ? VISUAL_NOTE : recommendedForVisual(route?.model) ? 'Recommended for visual design.' : ''; };
  const visualField = visual ? h('div.field', h('span.lbl', 'Visual design agent'),
    agentPicker({ key: 'concept-visual', label: 'Visual design agent', providers: visual.providers, value: route, recommend: recommendedForVisual,
      onPick: (next) => { route = next; paintNote(); } }), visualNote) : null;
  if (visual) paintNote();

  const el = h('div.pj-concept',
    h('div.pj-concept-fields',
      h('div.field', h('span.lbl', 'Design depth'), depth, hint),
      h('div.field', h('span.lbl', 'First device and pose'), primary, h('small', 'Start with one layout. Add the other poses after you’ve tried the concept.')),
      h('div.field', h('span.lbl', 'How should this run?'), mode, modeHint),
      visualField),
    row('Research the market and competitors', market),
    edit ? row('Draw all selected devices and poses next', expanded) : null,
    toolbox?.el);
  return {
    el,
    read: () => ({ depth: depth.value, market: market.checked, primary: primary.value, expanded: expanded.checked, autopilot: mode.value === 'autopilot', ...(route ? { visual: route } : {}) }),
  };
}
