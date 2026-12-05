// Builds what each stage is told: steering and the stage guide as the system text, and as the prompt
// exactly the inputs that guide lists under "You are given", kept compact.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { featureDir, listTemplates, readJson, readText } from './store.js';
import { folderLines, folderRules, folderTree, workspace } from './folders.js';
import { folderChecks } from './checks.js';
import { deviceKitsFor, kitMetadata, resolveKit, resolvedCatalog } from './component-kits.js';
import { componentLine, components, libraryKit, screenComponents } from '../core/library.js';
import { WIRE_CATALOG_NODES } from '../core/shapes.js';
import { kitLabel } from '../core/kit-checks.js';
import { arrangedWire, servesTargets } from '../core/layout-studio.js';
import { builtBefore, targetStates } from '../core/record.js';
import { OPTION_SIZES, OPTION_WEIGHTS, isAgentTime } from '../core/sizing.js';
import { conceptOf, CONCEPT_DEPTHS } from '../core/concept.js';
import { deviceName, featureTargets, projectTargets } from '../core/targets.js';
import { resolveWire } from '../core/wire.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
// Stages that write or read wireframes get the format.
const DRAWING = ['decisions', 'layout', 'draft', 'build', 'review'];

/** The core modules as one object. They are loaded on first use. */
export async function loadCore() {
  const names = ['validate', 'describe', 'record', 'render', 'plan'];
  const modules = await Promise.all(names.map((name) => import(`../core/${name}.js`)));
  return Object.assign({}, ...modules);
}

export const wiresShape = { 'start?': ['ref', 'DecisionStart'], wires: [{ option: 'id', wire: ['ref', 'Screen'] }] };

// ---------- kits ----------

/** The targets a feature ships to: which kit and profile components can describe it. */
export const shipsTo = (project, record) => [...new Set(targetStates(record, project.settings).map(({ target }) => target))];

/** The project's kit when it builds for a target of the feature. A web-only feature in a SwiftUI project has none. */
export const featureKit = (project, record) => {
  const resolved = resolveKit(project, record);
  return servesTargets(resolved?.kit?.platform, shipsTo(project, record)) ? resolved : null;
};

/** The entries of the feature's component kit: what `ground` is given, and has to keep. */
export const kitCatalog = (project, record) => resolvedCatalog(featureKit(project, record));

/** The component library agents draw from, with each pattern's name in the project's kit when it has one. */
export function libraryBlock(project, record) {
  const selected = libraryKit(featureKit(project, record));
  return block('component library', components.map(({ id, title, node, description, names }) => ({
    id, title, description, ...(node ? { node } : {}), ...(selected && names[selected] ? { name: names[selected] } : {}),
  })));
}

/** The wireframe nodes this project can use: what `ground` found, else the kit's own list. */
export function catalogFor(project, record) {
  const resolved = resolveKit(project, record);
  const grounded = record.stage.ground?.catalog;
  const source = record.kitGround ?? record.kitWork;
  if (grounded && (!source || source.digest === resolved?.digest)) return grounded;
  return kitCatalog(project, record);
}

/** Size class and platform rules, from the device kit, of each state the feature ships to. */
async function deviceStates(project, record, core) {
  const { DV } = await import('../../kits/devices/devices.js');
  const kits = deviceKitsFor(project, record);
  return core.targetStates(record, project.settings).map(({ target, state: id }) => {
    const min_os = projectTargets(project.settings).find((t) => t.id === target)?.min_os;
    const kit = kits[target]?.kit;
    const device = kit ?? DV.targets.find((t) => t.id === target);
    const known = device?.states.some((s) => s.id === id);
    if (!known) return { target, state: id, min_os, rules: ['The device kit has no rules for this state.'] };
    const state = kit ? DV.stateForKit(kit, id) : DV.state(target, id);
    const main = state.regions[0];
    return {
      target,
      state: id,
      device: `${state.targetName}, ${state.label}`,
      min_os,
      size_class: `${main.cls.h} width${main.cls.v ? `, ${main.cls.v} height` : ''}`,
      points: `${main.pt.w}x${main.pt.h}`,
      rules: state.rules.map((r) => r.t),
    };
  });
}

// ---------- pieces of the record, trimmed ----------

const pick = (object, keys) => Object.fromEntries(keys.filter((k) => object?.[k] !== undefined).map((k) => [k, object[k]]));
const each = (list, keys) => (list ?? []).map((item) => pick(item, keys));

/** The layout with only the poses of the devices this feature ships to (see `shippedLayout`). */
const shipped = (record, project, core) => (need(record, 'layout'), core.shippedLayout(record, project.settings));

function need(record, stage) {
  if (!record.stage[stage]) throw new Error(`this needs the output of "${stage}": run that stage first`);
  return record.stage[stage];
}

/**
 * What was found about the project, without the catalog: stages that draw get that separately. After a round,
 * also what the earlier slices built and a person signed off: the code has it now (core/record.js, startNextRound).
 */
const groundFacts = (record, keys = ['footing_line', 'stack', 'navigation', 'conventions', 'existing_screens', 'supports', 'fixed', 'risk_areas']) => ({
  ...pick(need(record, 'ground'), keys),
  ...(record.pastSlices?.length ? { built_in_earlier_slices: builtBefore(record) } : {}),
});

function researchFacts(record) {
  const research = record.stage.research;
  if (!research) return undefined;
  return {
    summary: research.summary,
    findings: each(research.findings, ['id', 'claim', 'detail', 'footing', 'sources']),
    settled: each(research.settled, ['id', 'text', 'source']),
  };
}

/** The plain rules convention answers. A settled line with a `then` is behavior and arrives with the scenarios. */
const settled = (record) =>
  each([...(record.stage.research?.settled ?? []), ...(record.stage.decisions?.settled ?? [])].filter((s) => !s.then), ['id', 'text', 'source']);

function confirmedFacts(record) {
  return (record.stage.facts?.facts ?? [])
    .filter((fact) => record.facts[fact.id])
    .map((fact) => {
      const given = record.facts[fact.id];
      const answer = fact.answers.find((a) => a.id === given.answer);
      return { id: fact.id, kind: fact.kind, q: fact.q, answer_id: given.answer, answer: answer?.label, detail: answer?.detail, state: given.state, effects: answer?.effects };
    });
}

const optionOf = (record, core, decisionId, optionId) => core.allDecisions(record).find((d) => d.id === decisionId)?.options.find((o) => o.id === optionId);

/**
 * The scenarios of slice 1, decided and by convention; `wires` adds the chosen option's drawing. `fresh` leaves out
 * those an earlier slice built (the plan writes no order for them; core/record.js, totals leaves them out too).
 */
function slice(record, core, { wires = false, fresh = false } = {}) {
  return core.scenarios(record, 1).filter((s) => !fresh || !core.builtEarlier(record, s)).map((s) => {
    const option = optionOf(record, core, s.id, s.option);
    return {
      ...pick(s, ['id', 'kind', 'title', 'given', 'when', 'then', 'source', 'states', 'screen', 'flags', 'cost', 'own', 'note']),
      ...(s.own && option?.statesChange ? { states_change: option.statesChange } : {}),
      ...(wires ? { wire: option?.wire } : {}),
    };
  });
}

/** What waits for a later slice: whole decisions, and the fuller option of one shipped thin. */
const leftOut = (record, core) => core.scenarios(record, 2).map((s) => `${s.title}: "${optionOf(record, core, s.id, s.option)?.name}" waits`);

/** What the feature has settled and what each option costs, with no drawings: what an answer to a question can refer to. */
function decided(record, core) {
  const facts = confirmedFacts(record).filter((f) => f.state === 'confirmed').map((f) => `${f.q}: ${f.answer}`);
  const decisions = core.path(record).map((d) => {
    const chosen = optionOf(record, core, d.id, record.choices[d.id]?.option)?.name;
    const later = core.sliceOf(record, d.id) === 2 ? ` (slice ${core.sliceNumber(record) + 1})` : record.thin[d.id] ? ` (slice ${core.sliceNumber(record)} ships "${core.thinOption(d).name}" first)` : '';
    // Without the prices an answer makes its own up.
    const options = d.options.map((o) => {
      const { cost, chosen: picked } = core.optionView(record, d, o);
      return [`${o.name} ${cost.n} (${cost.lo} to ${cost.hi})`, o.thin && 'thin', picked && 'chosen'].filter(Boolean).join(', ');
    });
    return `${d.title}: ${chosen ?? 'open'}${later}\n  options: ${options.join('; ')}`;
  });
  const screens = (record.stage.layout?.screens ?? []).map((s) => `${s.name}: ${s.route}`);
  const parts = [['Confirmed facts', facts], ['Decisions', decisions], ['Settled by convention', core.conventionLines(record).map((l) => l.text)], ['Screens', screens]]
    .filter(([, lines]) => lines.length)
    .map(([title, lines]) => [`${title}:`, ...lines.map((line) => `- ${line}`)].join('\n'));
  return parts.length ? parts.join('\n') : undefined;
}


const unit = (project) => {
  if (isAgentTime(project.settings)) {
    return {
      unit: 'agent-time',
      allowance_per_slice: project.settings.allowance?.n,
      allowance_minutes: project.settings.allowance?.n,
      option_sizes: OPTION_SIZES,
      option_weights: OPTION_WEIGHTS,
      basis: project.settings.allowance?.basis,
      note: 'This project sizes by one agent’s time. Rate each option with cost.size as "small" (0.7x), "normal" (1x), or "large" (1.6x) instead of estimating engineer days.',
    };
  }
  return { unit: project.settings.unit, allowance_per_slice: project.settings.allowance?.n, basis: project.settings.allowance?.basis };
};

/** Layout screens; `drawn` adds what a builder needs: the demo-mode setup and the drawings. */
function screensOf(layout, ids, { drawn }) {
  return layout.screens
    .filter((s) => !ids || ids.includes(s.id))
    .map((screen) => {
      const selected = pick(screen, ['id', 'name', 'route', 'scenarios', ...(drawn ? ['setup', 'states'] : [])]);
      if (drawn && layout.studio?.edits?.some((edit) => edit.screen === screen.id)) {
        selected.states = screen.states.map((pose) => {
          const raw = resolveWire(screen, pose.target, pose.state);
          const drawing = arrangedWire(raw, layout, screen.id, pose.target, pose.state);
          if (drawing === raw) return pose;
          const { same_as: _, ...rest } = pose;
          return { ...rest, screen: drawing };
        });
      }
      return selected;
    });
}

/** What Spec Kit wrote for this feature (see speckit.js), or null when it has not run. */
export function readSpecKit(projectDir, featureId) {
  const dir = path.join(featureDir(projectDir, featureId), 'speckit');
  const spec = readText(path.join(dir, 'spec.md'));
  const clarify = readJson(path.join(dir, 'clarify.json'), null);
  return spec && clarify ? { spec, questions: clarify.questions, deferred: clarify.deferred } : null;
}

function specKitBlock(project, record) {
  const kit = readSpecKit(project.dir, record.id);
  if (!kit) return null;
  return [
    '## From Spec Kit',
    "Spec Kit's `specify` and `clarify` commands ran on this brief before you. Use what they wrote:",
    '- A functional requirement or an acceptance scenario of its spec that the brief also asks for is behavior the brief requires. Each ends as a decision or as a settled line.',
    '- What its spec adds that the brief does not ask for is a suggestion written by a model, not a requirement. Treat it like anything else the brief does not ask for: asked last, with `must: false`, or left out.',
    '- Its spec is never the footing of a line. Name the brief, the project file or the convention that settles the line in `source`. If nothing but its spec says so, the footing is `assumed`.',
    '- Each clarifying question is a candidate decision. Keep it only if it passes the three tests of a decision; you still price and draw its options. A question that fails the tests is settled with the recommended answer, with "Spec Kit clarify" in its `source`.',
    '- Its edge cases are candidates for the edges a rule states in its Then.',
    '',
    '### Its spec',
    kit.spec.trim(),
    '',
    '### Its clarifying questions',
    JSON.stringify({ questions: kit.questions, deferred: kit.deferred }),
  ].join('\n');
}

// ---------- the prompt ----------

export const block = (title, value) => {
  if (value === undefined) return null;
  return `## ${title}\n${typeof value === 'string' ? value.trim() : JSON.stringify(value)}`;
};

// Registration seam so Wave 2/3 packages inject prompt context blocks without editing prompt.js.
const PROMPT_HOOKS = new Map(); // stageName ('*' or stage) -> Map<id, fn>

export function registerPromptHook(stageName, id, fn) {
  if (typeof stageName !== 'string' || !stageName.trim()) throw new Error('Stage name is required.');
  if (typeof id !== 'string' || !id.trim()) throw new Error('Prompt hook id is required.');
  if (typeof fn !== 'function') throw new Error('Prompt hook must be a function.');
  if (!PROMPT_HOOKS.has(stageName)) PROMPT_HOOKS.set(stageName, new Map());
  PROMPT_HOOKS.get(stageName).set(id, fn);
}

export function unregisterPromptHook(stageName, id) {
  PROMPT_HOOKS.get(stageName)?.delete(id);
}

const briefBlock = (record) => block(`Brief (size: ${record.brief.size})`, record.brief.text);

function conceptBlock(record, stage, market) {
  const concept = conceptOf(record);
  if (!concept) return null;
  const directions = {
    ground: 'There is no existing app. Use the product brief and the chosen platform kit. State clearly which parts and conventions are assumptions.',
    research: (market ?? concept.market)
      ? 'Explore adjacent products, positioning and the smallest plausible wedge. Mark unverified claims as assumptions and suggest what a person can validate.'
      : 'Focus on interaction conventions and design risks. Skip competitor and market analysis.',
    facts: 'Ask about the audience, their problem, the core journey and the outcome that would validate it. Leave technical choices for later.',
    decisions: 'Use the chosen depth in place of the default decision counts. Demonstrate the product journey with observable behavior. Leave visual style out: the visual direction step covers it.',
    layout: 'Draw a cohesive standalone prototype. Put the entry screen first. Link each user action with a flow and name the actionable part ID on its source screen. Include a light surface and a dark accent as six-digit hex colors in appearance.',
  };
  return block('New product concept', [
    'A clickable concept and a behavior spec are the deliverables. Keep technical implementation, staffing and delivery plans out.',
    CONCEPT_DEPTHS.find(({ id }) => id === concept.depth)?.focus,
    directions[stage],
  ].filter(Boolean).join('\n'));
}

const projectBlocks = (project) => [block('PROJECT.md', project.projectMd), block('Team rules (.playout/AGENTS.md)', project.teamMd)];

/** The targets this feature ships to, as `{ id, states, min_os }`: a person may have left some of the project's out. */
const targetsOf = (project, record, core) => featureTargets(record, project.settings, core.effects);

/**
 * When the feature leaves some of the project's devices out, every stage hears it once, plainly: the project files
 * still name every platform the app ships to.
 */
function devicesBlock(project, record, core) {
  if (!record) return null;
  const all = projectTargets(project.settings);
  const on = targetsOf(project, record, core);
  const off = all.filter((t) => !on.some((x) => x.id === t.id));
  if (!on.length || !off.length) return null;
  const names = (list) => list.map((t) => deviceName(t.id)).join(', ');
  return block('Devices this feature ships to', [
    `${names(on)}. A person chose these for this feature.`,
    `The app also ships to ${names(off)}, but this feature does not. Leave ${off.length > 1 ? 'them' : 'it'} out of everything you write for this feature.`,
  ].join('\n'));
}

const repoRules = (project) => folderRules(project).map(([title, text]) => block(title, text));

/** What a build agent is told of the folders it may change, by label. */
function folderIntro(project) {
  const space = workspace(project);
  if (!space || space.folders.length === 1) {
    return "The repository at your working directory is yours to change. Its AGENTS.md is the law for how code is written here: read it first. Leave your changes in the working tree, and leave commits, branches, pushes and pull requests alone: Playout commits each finished step for the project owner, and nothing is pushed.";
  }
  const lines = space.folders.map((f, i) => `- "${f.label}": ${f.dir}${i === 0 ? ' (your working directory)' : ''}`);
  return [
    `The product's code is in ${space.folders.length} folders, each known by its label. They are yours to change, and nothing outside them is. Put each change in the folder it belongs to. Each folder's AGENTS.md is the law for how code is written in that folder: read it before you change anything there. Leave your changes in the working tree, and leave commits, branches, pushes and pull requests alone: Playout commits each finished step for the project owner, and nothing is pushed.`,
    ...lines,
  ].join('\n');
}

const settingsText = (project, drop) => JSON.stringify(Object.fromEntries(Object.entries(project.settings).filter(([k]) => !drop.includes(k))));

// What `research` and `ask` run as unless the project turns the web on and the step's agent can browse
// (`extra.mode`, see stage.js). An agent told "web" without the tools would only invent its sources.
export const RESEARCH_MODE = 'recall';

const INPUTS = {
  ground({ project, record, core }) {
    const lines = conceptOf(record) ? null : folderLines(project, { sources: true });
    return [
      ...projectBlocks(project),
      // The kit's id is left out: the kit block names it when it builds for the feature (PL-118).
      block('playout.json', settingsText(project, ['routing', 'templateText', 'kit'])),
      briefBlock(record),
      block('kit', kitCatalog(project, record)),
      block('wire catalog node names', WIRE_CATALOG_NODES),
      project.settings.targets ? block('Existing screen pose keys (copy the full key)', core.targetStates(record, project.settings).map(({ target, state }) => `${target}/${state}`)) : null,
      block('repo', lines ?? 'null'),
      block('today', new Date().toISOString().slice(0, 10)),
    ];
  },

  research: ({ project, record, extra }) => [
    ...projectBlocks(project),
    briefBlock(record),
    block('ground', groundFacts(record)),
    block('mode', extra.mode ?? RESEARCH_MODE),
  ],

  facts: ({ project, record, core }) => [
    ...projectBlocks(project),
    briefBlock(record),
    block('ground', groundFacts(record)),
    block('research', researchFacts(record)),
    block('kinds', project.settings.playbook?.facts ?? []),
    block('targets', targetsOf(project, record, core)),
  ],

  async decisions({ project, record, core, extra }) {
    const states = await deviceStates(project, record, core);
    const wide = states.slice(1).filter((s) => s.size_class?.startsWith('regular'));
    const common = [
      block('confirmed facts', confirmedFacts(record)),
      block('primary (draw in this target and state)', states[0]),
      block('wide', wide),
      block('catalog', catalogFor(project, record)),
    ];
    if (extra.wiresFor) return wireInputs({ record, extra, common, states });
    return [
      ...projectBlocks(project),
      briefBlock(record),
      block('ground', groundFacts(record)),
      block('research', researchFacts(record)),
      ...common,
      block('unit', unit(project)),
      block('required_states', project.settings.playbook?.required_states ?? []),
      block('signoff', project.settings.playbook?.signoff ?? []),
      specKitBlock(project, record),
      extra.noWires ? block('this reply', 'Leave out every `wire` and `start`. The wireframes are asked for separately, one decision at a time.') : null,
    ];
  },

  estimate({ project, record, core, extra }) {
    const decision = core.allDecisions(record).find((d) => d.id === extra.decisionId);
    const answer = core.ownEntry(record, extra.decisionId);
    if (!decision || !answer) throw new Error(`no answer in own words to "${extra.decisionId}"`);
    const options = decision.options.filter((o) => !o.own).map((o) => pick(o, ['id', 'name', 'then', 'cost', 'thin', 'tradeoff', 'needs_eng', 'flags', 'states']));
    return [
      ...projectBlocks(project),
      briefBlock(record),
      block('ground', groundFacts(record, ['footing_line', 'stack', 'navigation', 'conventions', 'risk_areas'])),
      block('decision', { ...pick(decision, ['id', 'kind', 'title', 'when', 'why', 'screen', 'proposed']), given: core.given(record, decision), options }),
      block('their answer', answer.text),
      block('decided', decided(record, core)),
      block('unit', unit(project)),
      block('required_states', project.settings.playbook?.required_states ?? []),
      block('signoff', project.settings.playbook?.signoff ?? []),
    ];
  },

  deeper({ project, record, core, extra }) {
    const first = core.totals(record, project.settings);
    return [
      ...projectBlocks(project),
      ...repoRules(project),
      briefBlock(record),
      record.stage.ground ? block('ground', groundFacts(record, ['footing_line', 'stack', 'navigation', 'conventions', 'existing_screens', 'risk_areas'])) : null,
      block('scenarios', slice(record, core)),
      block('screens', (record.stage.layout?.screens ?? []).map((s) => pick(s, ['id', 'name', 'route']))),
      block('first estimate', first.sizing ? pick(first.sizing, ['minutes', 'tokens', 'counts', 'assumptions']) : { slice1: first.slice1, unit: first.unit }),
      block('slice', core.sliceNumber(record)),
      block('agents', extra.agents),
      block('repo', folderLines(project, { sources: true })),
    ];
  },

  visual: ({ project, record, core }) => [
    ...projectBlocks(project),
    briefBlock(record),
    record.stage.ground ? block('ground', groundFacts(record, ['footing_line', 'stack', 'supports', 'fixed'])) : null,
    block('research', researchFacts(record)),
    block('targets', targetsOf(project, record, core).map((t) => ({ id: t.id, name: deviceName(t.id) }))),
  ],

  async layout({ project, record, core }) {
    return [
      ...projectBlocks(project),
      briefBlock(record),
      block('scenarios', slice(record, core, { wires: true })),
      block('settled', settled(record)),
      block('states', await deviceStates(project, record, core)),
      block('catalog', catalogFor(project, record)),
      libraryBlock(project, record),
      block('ground', groundFacts(record, ['footing_line', 'navigation', 'conventions', 'existing_screens', 'supports', 'fixed'])),
    ];
  },

  plan({ project, record, core }) {
    const layout = shipped(record, project, core);
    record = { ...record, kitWork: kitMetadata(featureKit(project, record)) };
    // The planner gets no drawings, only which parts each screen draws and their labels: enough to keep a
    // `done` line from naming something a screen leaves out.
    const shows = (screen) => {
      const parts = screen.states.flatMap((state) => (state.screen ? core.wireParts(state.screen) : []));
      return [...new Map(parts.map((p) => [p.id, p.label ? `${p.id} "${p.label}"` : p.id])).values()];
    };
    return [
      ...projectBlocks(project),
      ...repoRules(project),
      briefBlock(record),
      block('scenarios', slice(record, core, { fresh: true })),
      block('layout', {
        // Without these a `done` line asks for a state nobody drew and no screenshot shows.
        states: [...new Set(layout.screens.flatMap((s) => s.states.map((x) => `${x.target}/${x.state}`)))],
        screens: screensOf(layout, null, { drawn: false }).map((s, i) => {
          const screen = layout.screens[i];
          return { ...s, shows: shows(screen), components: screenComponents(layout, screen).map((id) => componentLine(record, screen, id)) };
        }),
        parts: each(layout.parts, ['id', 'name', 'node']),
        flows: layout.flows,
        fixture: layout.fixture,
      }),
      block('settled', settled(record)),
      block('assumed', core.assumedNotes(record, ['decisions', 'layout'])),
      block('ground', groundFacts(record)),
      block('tree', folderTree(project) ?? 'null: there are no source files yet'),
      block('unit', unit(project)),
      block('out', leftOut(record, core)),
    ];
  },

  build({ project, record, core, extra }) {
    const layout = shipped(record, project, core);
    const plan = need(record, 'plan');
    record = { ...record, kitWork: kitMetadata(featureKit(project, record)) };
    const orders = plan.orders.filter((o) => extra.orders.includes(o.id));
    const parts = new Set(orders.flatMap((o) => o.parts));
    const screens = [...new Set(orders.flatMap((o) => o.screens))];
    const scenarios = new Set(orders.map(({ scenario }) => scenario).filter(Boolean));
    const linked = core.layoutMatchesChoices(record) ? layout.flows.filter(({ scenario }) => scenarios.has(scenario)) : [];
    const referenceScreens = [...new Set(linked.flatMap(({ from, to }) => [from, to]))].filter((id) => !screens.includes(id));
    // Parts drawn on these screens that another order places: the builder leaves them out and does not ask.
    const drawn = new Set(layout.screens.filter((s) => screens.includes(s.id)).flatMap((s) => s.states.flatMap((state) => (state.screen ? core.wirePartIds(state.screen) : []))));
    const elsewhere = [...drawn].filter((id) => !parts.has(id)).flatMap((id) => {
      const owner = plan.orders.find((o) => o.parts.includes(id));
      return owner ? [`${id}: order ${owner.id}`] : [];
    });
    const { build, test, screens: shots } = project.settings.checks ?? {};
    // The screenshot command comes complete, with the file that lists these orders' screens (build.js).
    const commands = [build, test, extra.shots?.command ?? shots].filter(Boolean);
    const others = folderChecks(project).slice(1).filter((f) => f.commands.build || f.commands.test);
    return [
      folderIntro(project),
      block('work orders', orders.map((o) => core.renderOrder(record, project.settings, o.id, { forAgent: true })).join('\n\n')),
      commands.length ? block('check commands (the only commands that go in `checks`)', commands.join('\n')) : null,
      others.length ? block('checks of the other folders (when you change a folder, run them in that folder before you reply, and list them in `checks` too; Playout runs them again after you reply)', others.map((f) => `"${f.label}": ${[f.commands.build, f.commands.test].filter(Boolean).join(', ')}`).join('\n')) : null,
      extra.shots ? block('screenshots', `The screenshot command above is complete: its file lists the routes of your orders' screens in every state. Run it as written. It saves one picture for each screen and state in ${extra.shots.folder}/, named <screen>__<target>__<state>.png. Look at each one.`) : null,
      elsewhere.length ? block('parts on these screens that other orders build (leave them out)', elsewhere.join('\n')) : null,
      block('wireframes', screensOf(layout, screens, { drawn: true })),
      referenceScreens.length ? block('transition reference drawings (work orders define scope)', screensOf(layout, referenceScreens, { drawn: true })) : null,
      block('parts', each(layout.parts.filter((p) => parts.has(p.id)), ['id', 'name', 'node'])),
      block('routes (every one must work in demo mode)', layout.screens.map((s) => `${s.id} ${s.route}`).join('\n')),
      block('flows (the taps that lead to and from these screens)', layout.flows.filter((f) => screens.includes(f.from) || screens.includes(f.to))),
      block('fixture', layout.fixture),
      // Stated once for every order. Platform practice and the repository's own rules are not repeated.
      core.visualLines(record).length ? block('visual direction (accepted tokens: style what you build with these)', core.visualLines(record).join('\n')) : null,
      core.projectRules(record).length ? block('project rules (for every order)', core.projectRules(record).map((r) => `- ${r}`).join('\n')) : null,
      block('a line that is wrong or cannot work', `Write a short file in \`${core.REPORT_FOLDER}/\` with the lines "order:", "spec:" (the order's spec_version), "line:" (copied as written), "happened:" and "fix:". Then go on with the rest, or stop if the order cannot be built without it. A person corrects the line.`),
      extra.findings ? block('review findings to fix now', extra.findings) : null,
      extra.checkFailures ? block('Playout check failures to fix now', extra.checkFailures) : null,
    ];
  },

  review({ project, record, core, extra }) {
    const layout = shipped(record, project, core);
    return [
      ...projectBlocks(project),
      block('scenarios', slice(record, core)),
      block('screens', screensOf(layout, null, { drawn: true })),
      block('parts', each(layout.parts, ['id', 'name', 'node'])),
      block('fixture', layout.fixture),
      block('work orders', each((need(record, 'plan'), core.planOrders(record)), ['id', 'title', 'goal', 'screens', 'parts', 'done'])),
      block('repo', folderLines(project)),
      block('checks', extra.checks),
      block('parts_report', extra.parts),
      block('shots', extra.shots),
    ];
  },

  ask: ({ project, record, core, extra }) => [
    ...projectBlocks(project),
    briefBlock(record),
    block('question', extra.question),
    extra.about ? block('on screen', extra.about) : null,
    block('ground', groundFacts(record)),
    block('decided', decided(record, core)),
    block('unit', unit(project)),
    block('targets', targetsOf(project, record, core)),
    block('mode', extra.mode ?? RESEARCH_MODE),
  ],

  draft({ project, record, core, extra }) {
    const thread = record.comments.find((c) => c.id === extra.commentId);
    if (!thread) throw new Error(`no comment "${extra.commentId}" on this feature`);
    const { kind, ref } = thread.on;
    const decisionId = extra.decisionId ?? (['decision', 'option', 'scope'].includes(kind) ? ref.split('/')[0] : undefined);
    const layoutComment = kind === 'part' || kind === 'screen';
    const screens = (record.stage.layout ? core.shippedLayout(record, project.settings) : null)?.screens.filter((s) => s.id === ref || JSON.stringify(s.states).includes(`"id":"${ref}"`));
    const decision = core.allDecisions(record).find((d) => d.id === decisionId);
    return [
      ...projectBlocks(project),
      block('comment thread', pick(thread, ['on', 'pin', 'kind', 'author', 'seat', 'text', 'replies', 'versions'])),
      decision
        ? block('decision', { ...decision, choice: record.choices[decisionId]?.option ?? null, slice: record.slice[decisionId] ?? 1, thin: Boolean(record.thin[decisionId]) })
        : null,
      block('allowance', core.totals(record, project.settings)),
      layoutComment ? block('wireframes', screens) : null,
      layoutComment || decisionId ? block('catalog', catalogFor(project, record)) : null,
      block('answer', extra.answer),
    ];
  },

  setup: ({ project, core, extra }) => [
    block('what they said', extra.said),
    ...projectBlocks(project),
    block('playout.json', readText(path.join(project.dir, '.playout', 'playout.json'))),
    block('spec templates', `Built in: ${core.BUILT_IN_TEMPLATES.join(', ')}.\nThe project's own files: ${listTemplates(project.dir).join(', ') || 'none'}.`),
    project.settings.templateText === undefined ? null : block(`the template in use (${project.settings.playbook.template})`, project.settings.templateText),
    block('examples', extra.examples),
    block('repo_rules', folderRules(project).map(([title, text]) => `## ${title}\n\n${text}`).join('\n\n') || undefined),
  ],
};

/** The second call of a split decisions stage: draw the options of one decision. */
function wireInputs({ record, extra, common, states }) {
  const bare = ({ options, ...decision }) => ({ ...decision, options: options.map(({ wire, ...o }) => pick(o, ['id', 'name', 'then', 'thin', 'tradeoff', 'states'])) });
  const decision = extra.drafted.decisions.find((d) => d.id === extra.wiresFor);
  const neighbours = extra.drafted.decisions.filter((d) => d.id !== decision.id && d.screen && d.screen === decision.screen);
  return [
    briefBlock(record),
    block('ground', groundFacts(record, ['navigation', 'conventions'])),
    ...common,
    block('draw this decision', bare(decision)),
    decision.drawn_in ? block('draw in this state instead of the primary', states.find((s) => `${s.target}/${s.state}` === decision.drawn_in)) : null,
    neighbours.length ? block('other decisions on the same screen (draw their proposed answer)', neighbours.map((d) => ({ title: d.title, then: d.options.find((o) => o.id === d.proposed)?.then }))) : null,
    block('this reply', 'Only the wireframes: the optional `start` and one `wire` for each option of this decision.'),
  ];
}

export const guide = (name) => {
  const file = path.join(ROOT, 'guidance', name);
  const text = readText(file);
  if (text === null) throw new Error(`${file} is missing`);
  return text.trim();
};

/** Lane's humanizer rules, copied by hand into docs/HUMANIZER.md, without the line that says where they came from. */
export const humanizer = () => {
  const file = path.join(ROOT, 'docs', 'HUMANIZER.md');
  const text = readText(file);
  if (text === null) throw new Error(`${file} is missing`);
  return text.replace(/^<!--.*?-->\s*/s, '').trim();
};

/** The start of every stage's system text: steering, then the humanizer rules its Writing section points to. */
export const steering = () => `${guide('STEERING.md')}\n\n${humanizer()}`;

/**
 * @param {string} stageName
 * @param {{ project: object, record: object, extra?: object, core?: object }} input
 * @returns {Promise<{ system: string, prompt: string }>}
 */
export async function buildPrompt(stageName, { project, record, extra = {}, core }) {
  const inputs = INPUTS[stageName];
  if (!inputs) throw new Error(`no prompt for stage "${stageName}"`);
  core ??= await loadCore();
  const draws = DRAWING.includes(stageName) && !extra.noWires;
  // A per-screen drawing call returns only wireframes, so it skips the writing rules.
  const system = [extra.wiresFor ? guide('STEERING.md') : steering(), guide(`stages/${stageName}.md`), draws ? guide('wire.md') : null];
  const shape = core.describe(extra.wiresFor ? wiresShape : core.stageShape(stageName));
  const resolved = record ? featureKit(project, record) : null;
  const kit = resolved ? block('Component kit revision', {
    ...kitMetadata(resolved), label: kitLabel(resolved),
    ...(resolved.status === 'built-in' ? {} : { catalog: resolvedCatalog(resolved), facts: resolved.kit.facts, minimum: resolved.kit.minimum }),
  }) : null;
  const hookBlocks = [];
  for (const key of [stageName, '*']) {
    for (const hook of PROMPT_HOOKS.get(key)?.values() ?? []) {
      const added = await hook({ stageName, project, record, extra, core, block });
      for (const item of [added].flat().filter(Boolean)) {
        hookBlocks.push(typeof item === 'string' ? item : block(item.title, item.value));
      }
    }
  }
  const discovery = extra.focus ? block('Your discovery assignment', extra.focus)
    : extra.evidence ? block('Discovery reports', extra.evidence) : null;
  const prompt = [conceptBlock(record, stageName, extra.market), discovery, devicesBlock(project, record, core), ...(await inputs({ project, record, extra, core })), ...hookBlocks, kit, block('output shape', shape)];
  return { system: system.filter(Boolean).join('\n\n'), prompt: prompt.filter(Boolean).join('\n\n') };
}

const EDIT_RULES = `Do not write the reply again. Reply with edits to it and nothing else, each in this form:

<<<<<<< SEARCH
text copied exactly from your previous reply
=======
the text that replaces it
>>>>>>> REPLACE

- Every place where the SEARCH text occurs is replaced, so one edit fixes a mistake that is repeated. To change one place only, copy enough of the text around it to make it unique.
- Copy the SEARCH text character for character from the reply above. It has no spaces or line breaks between its parts.
- Keep each edit small: the object or the value that is wrong, not the screen around it.
- Fix everything in the list and change nothing else. The result must still be valid JSON of the same shape.
If more than half of the reply has to change, reply with the corrected full JSON value instead.`;

/** Asks for SEARCH and REPLACE edits to a reply that is JSON but fails the checks. `problems` are ready lines. */
export function editsPrompt({ prompt, reply, problems, core, shape }) {
  return [
    prompt ?? block('output shape', core.describe(shape)),
    block('your previous reply', reply),
    block('what is wrong with it', problems.join('\n')),
    EDIT_RULES,
  ].join('\n\n');
}

export function repairPrompt({ prompt, reply, errors, core, shape }) {
  return [
    prompt ?? block('output shape', core.describe(shape)),
    block('your previous reply', reply || '(empty)'),
    block('what is wrong with it', errors.map((e) => `- ${e}`).join('\n')),
    'Reply with the corrected full JSON value and nothing else. Fix what is named and keep the rest.',
  ].join('\n\n');
}
