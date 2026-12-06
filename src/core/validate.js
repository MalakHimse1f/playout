// Checks agent output: first against the shape language (src/core/shapes.js), then for what the
// stage guides ask for beyond shape. Every message is written for an agent to act on.

import { BAR_KINDS, BEHAVIOR_BARS, BEHAVIOR_KINDS } from './behaviors.js';
import { libraryComponent } from './library.js';
import { webReference } from './discovery.js';
import { DEFS, STAGES, WIRE_CATALOG_NODES, WIRE_REGIONS } from './shapes.js';
import {
  allDecisions, allFacts, conventionLines, effects, mustStay, scenarios, sliceNumber, targetStates, totals,
  wireNavItems, wireNodes, wirePartIds, wireParts,
} from './record.js';
import { existingScreen, matchesShell, shellLabel } from './grounding.js';
import { conceptOf, CONCEPT_DEPTHS } from './concept.js';
import { featureTargetIds } from './targets.js';
import { composeOver, resolveWire } from './wire.js';
import { contrast } from './color.js';
import { fontFamilyProblem } from './legible.js';

export { BUILT_IN_TEMPLATES } from './record.js';

/** @typedef {{ path: string, msg: string }} Problem */

/** The form of the path of a spec template a team keeps under `.playout/templates/`. */
export const TEMPLATE_PATH = /^templates\/[A-Za-z0-9][A-Za-z0-9._-]*\.md$/;

// A set-up proposal may write one such template beside its changes to the three project files.
const SETUP_SHAPE = { ...STAGES.setup, 'template?': { path: 'string', why: 'string', text: 'string' } };

// Registration seams so Wave 2/3 packages add optional shape keys or semantic checks without editing validate.js.
const SHAPE_EXTENSIONS = new Map(); // stageName -> Map<id, Record<string, shape>>
const STAGE_CHECKS = new Map();     // stageName -> Map<id, (report, out, ctx) => void>

/** Registers optional (`key?`) fields on a stage output shape. */
export function registerShapeExtension(stageName, id, fields) {
  if (!Object.hasOwn(STAGES, stageName)) throw new Error(`Unknown stage "${stageName}".`);
  if (!isObject(fields) || Object.keys(fields).some((k) => !k.endsWith('?'))) {
    throw new Error('Shape extensions must add optional keys ending with "?".');
  }
  if (!SHAPE_EXTENSIONS.has(stageName)) SHAPE_EXTENSIONS.set(stageName, new Map());
  SHAPE_EXTENSIONS.get(stageName).set(id, { ...fields });
}

export function unregisterShapeExtension(stageName, id) {
  SHAPE_EXTENSIONS.get(stageName)?.delete(id);
}

/** Registers an extra semantic check for a stage. */
export function registerStageCheck(stageName, id, fn) {
  if (!Object.hasOwn(STAGES, stageName)) throw new Error(`Unknown stage "${stageName}".`);
  if (typeof fn !== 'function') throw new Error('Stage check must be a function.');
  if (!STAGE_CHECKS.has(stageName)) STAGE_CHECKS.set(stageName, new Map());
  STAGE_CHECKS.get(stageName).set(id, fn);
}

export function unregisterStageCheck(stageName, id) {
  STAGE_CHECKS.get(stageName)?.delete(id);
}

/** The shape a stage's reply has to have. */
export function stageShape(name) {
  const base = name === 'setup' ? SETUP_SHAPE : STAGES[name];
  if (!base) return undefined;
  const extra = SHAPE_EXTENSIONS.get(name);
  if (!extra?.size) return base;
  return Object.assign({}, base, ...extra.values());
}

const ID = /^[a-z0-9][a-z0-9-]*$/;

const typeName = (v) => (v === null ? 'null' : Array.isArray(v) ? 'an array' : typeof v === 'object' ? 'an object' : `a ${typeof v}`);
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const at = (path, key) => (typeof key === 'number' ? `${path}[${key}]` : path ? `${path}.${key}` : key);
const list = (items) => items.join(', ');

function walk(shape, value, path, errors) {
  const fail = (msg) => errors.push({ path, msg });
  if (shape === 'any') return;
  if (shape === 'id') {
    if (typeof value !== 'string' || !ID.test(value)) fail(`expected an id (lower-case letters, digits and hyphens), got ${JSON.stringify(value)}`);
    return;
  }
  if (typeof shape === 'string') {
    if (typeof value !== shape || (shape === 'number' && !Number.isFinite(value))) fail(`expected a ${shape}, got ${typeName(value)}`);
    return;
  }
  if (Array.isArray(shape)) {
    const [head, ...rest] = shape;
    if (head === 'enum') {
      if (!rest.includes(value)) fail(`expected one of: ${list(rest)}; got ${JSON.stringify(value)}`);
    } else if (head === 'ref') {
      walk(DEFS[rest[0]], value, path, errors);
    } else if (head === 'union') {
      const [tag, variants] = rest;
      if (!isObject(value)) fail(`expected an object with "${tag}", got ${typeName(value)}`);
      else if (!Object.hasOwn(variants, value[tag])) {
        errors.push({ path: at(path, tag), msg: `expected one of: ${list(Object.keys(variants))}; got ${JSON.stringify(value[tag])}` });
      } else walk({ [tag]: 'string', ...variants[value[tag]] }, value, path, errors);
    } else if (!Array.isArray(value)) fail(`expected an array, got ${typeName(value)}`);
    else value.forEach((item, i) => walk(head, item, at(path, i), errors));
    return;
  }
  if (!isObject(value)) {
    fail(`expected an object, got ${typeName(value)}`);
    return;
  }
  const keys = Object.keys(shape).map((k) => k.replace(/\?$/, ''));
  for (const [key, inner] of Object.entries(shape)) {
    const name = key.replace(/\?$/, '');
    if (value[name] !== undefined) walk(inner, value[name], at(path, name), errors);
    else if (!key.endsWith('?')) errors.push({ path: at(path, name), msg: 'missing required key' });
  }
  for (const name of Object.keys(value)) {
    if (!keys.includes(name)) errors.push({ path: at(path, name), msg: `unknown key; allowed here: ${list(keys)}` });
  }
}

/** @returns {{ ok: boolean, errors: Problem[] }} */
export function validate(shape, value) {
  const errors = [];
  walk(shape, value, '', errors);
  return { ok: errors.length === 0, errors };
}

// ---------- shared checks ----------

const duplicates = (values) => values.map((v, i) => [v, i]).filter(([v, i]) => values.indexOf(v) !== i);

function uniqueIds(report, items, path, key = 'id') {
  for (const [value, i] of duplicates(items.map((x) => x[key]))) {
    report(`${path}[${i}].${key}`, `"${value}" is used twice; give each one its own ${key}`);
  }
}

const words = (text) => text.trim().split(/\s+/).filter(Boolean).length;
const round = (n) => Math.round(n * 100) / 100;

// The guides give word limits. Half as much again is allowed before a whole stage is sent back.
function checkLength(report, text, limit, path) {
  if (words(text) > limit * 1.5) report(path, `is ${words(text)} words; keep it to ${limit} or fewer`);
}

/** The "<target>/<state>" keys this feature ships to, or null when the project is not given. */
function shippedStates({ record, project }) {
  if (!record || !project?.targets) return null;
  return targetStates(record, project).map(({ target, state }) => `${target}/${state}`);
}

// Strings quoted from elsewhere may hold anything.
const QUOTED = new Set(['ref', 'today_ref', 'sources', 'source', 'fixture', 'evidence']);
// Words in double quotes, straight or curly, are someone else's and keep their punctuation.
const QUOTE_SPANS = /"[^"]*"|“[^”]*”/g;

/** Every string in a value, such as the fixture a wireframe copies its text from. */
const stringsIn = (value, into = new Set()) => {
  if (typeof value === 'string') into.add(value);
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => stringsIn(v, into));
  return into;
};

function checkWriting(report, value, path = '', verbatim = new Set()) {
  if (typeof value === 'string') {
    if (verbatim.has(value)) return;
    const own = value.replace(QUOTE_SPANS, '');
    if (own.includes('—')) report(path, 'uses an em dash; rewrite it with a period, a comma or a colon');
    if (own.includes('–')) report(path, 'uses an en dash; write "to" for a range, or use a period, a comma or a colon');
  } else if (Array.isArray(value)) value.forEach((v, i) => checkWriting(report, v, at(path, i), verbatim));
  else if (isObject(value)) {
    for (const [key, v] of Object.entries(value)) if (!QUOTED.has(key)) checkWriting(report, v, at(path, key), verbatim);
  }
}

function checkFooting(report, item, path, project) {
  if (item.footing !== 'assumed' && !item.ref?.trim()) {
    report(`${path}.ref`, `footing "${item.footing}" needs a ref naming the file or page; add it or use "assumed"`);
  }
  if (item.footing === 'read' && project?.repo === null) report(`${path}.footing`, 'there is no repository, so nothing was read; use "stated" or "assumed"');
}

function checkTargetsEffect(report, effect, path, project) {
  if (effect.t !== 'targets' || !project?.targets) return;
  const known = project.targets.map((t) => t.id);
  if (!effect.keep.length) report(`${path}.keep`, `keep at least one target: ${list(known)}`);
  effect.keep.forEach((id, i) => {
    if (!known.includes(id)) report(`${path}.keep[${i}]`, `"${id}" is not a target of this project; use: ${list(known)}`);
  });
}

// ---------- wireframes ----------

const ALWAYS_ALLOWED = ['h', 'v', 'grid', 'divider', 'spacer', 'custom'];
const NEEDS_ID = ['list', 'card', 'button', 'seg', 'field', 'toggle', 'stepper', 'picker', 'chips'];
const LEADS = /^(check|checked|ring|dot|none|icon:.+)$/;
const TRAILS = /^(chevron|check|none|badge:.+|button:.+)$/;
const WEEK_MARKS = ['done', 'missed', 'skipped', 'today', 'none', 'off'];
const SHARES = { '1/3': 1 / 3, '2/5': 0.4, '1/2': 0.5, '3/5': 0.6, '2/3': 2 / 3 };
const PLACEHOLDER = /lorem ipsum|\bitem \d+\b/i;
function checkNode(report, node, path, catalog) {
  const bad = (key, msg) => report(`${path}.${key}`, msg);
  if (catalog && !catalog.has(node.t) && !ALWAYS_ALLOWED.includes(node.t)) {
    bad('t', `"${node.t}" is not in the catalog; use one of: ${list([...catalog])}, or "custom"`);
  }
  if (NEEDS_ID.includes(node.t) && !node.id) bad('id', `every ${node.t} needs a part id that says what it is, such as "add-habit"`);
  const share = (key) => {
    if (node[key] < 0 || node[key] > 1) bad(key, 'is a share from 0 to 1');
  };
  const indexes = (key, values, items) => {
    if (values.some((i) => !Number.isInteger(i) || i < 0 || i >= items.length)) bad(key, `is an index into items, 0 to ${items.length - 1}`);
  };
  if (node.t === 'progress' || node.t === 'ring') share('v');
  if (node.t === 'seg') {
    if (node.items.length < 2 || node.items.length > 4) bad('items', 'a segmented control has two to four items');
    indexes('active', [node.active], node.items);
  }
  if (node.t === 'chips') indexes('on', node.on ?? [], node.items);
  if (node.t === 'grid' && !(Number.isInteger(node.cols) && node.cols > 0)) bad('cols', 'is a whole number of 1 or more');
  if (node.t === 'row') {
    if (node.lead !== undefined && !LEADS.test(node.lead)) bad('lead', 'use check, checked, ring, dot, icon:<name> or none');
    if (node.trail !== undefined && !TRAILS.test(node.trail)) bad('trail', 'use chevron, check, badge:<text>, button:<label> or none; a switch or a stepper is its own node');
    if (node.act && [node.lead, node.trail].every((control) => !control || control === 'none')) bad('act', 'names the lead or trail control; give the row one or remove "act"');
  }
  if (node.t === 'list' && node.c.filter((child) => child.t === 'row').length > 3) bad('c', 'show at most three sample rows in a list');
  if (node.t === 'week') {
    if (node.days.length !== 7) bad('days', 'a week has seven day letters');
    if (node.marks.length !== 7 || node.marks.some((m) => !WEEK_MARKS.includes(m))) bad('marks', `give seven marks, each one of: ${list(WEEK_MARKS)}`);
  }
  if (node.t === 'month' && node.marks?.some((m) => !/^!?([1-9]|[12]\d|3[01])$/.test(m))) bad('marks', 'each mark is a day number as a string, such as "3" or "!4"');
  if (node.t === 'button') checkButtonLabel(report, node.label, `${path}.label`);
  for (const [key, value] of Object.entries(node)) {
    if (key !== 'c' && [value].flat().some((v) => typeof v === 'string' && PLACEHOLDER.test(v))) bad(key, 'is placeholder text; write realistic content for this product');
  }
}

function checkButtonLabel(report, label, path) {
  if (words(label) < 1 || words(label) > 3) report(path, 'a button label is one to three words');
}

function checkNodes(report, nodes, path, catalog, depth = 1) {
  if (depth === 1 && nodes?.length > 8) report(path, 'at most eight nodes at the top level of a body; split this into two screens');
  nodes?.forEach((node, i) => {
    const here = `${path}[${i}]`;
    if (depth > 4) report(here, 'is nested deeper than four levels; flatten the screen');
    checkNode(report, node, here, catalog);
    checkNodes(report, node.c, `${here}.c`, catalog, depth + 1);
  });
}

// Every control outside the nodes needs a part id too.
function checkControls(report, screen, path) {
  const need = (part, name) => {
    if (!part.id) report(path, `${name} needs a part id that says what it is, such as "add-habit"`);
  };
  for (const item of wireNavItems(screen)) {
    if (!item.icon && !item.label) report(path, 'a navigation item needs an icon or a label');
    need(item, `the navigation item "${item.label ?? item.icon}"`);
  }
  screen.tabs?.items.forEach((tab) => need(tab, `the tab "${tab.label}"`));
  if (screen.sheet) need(screen.sheet, 'the sheet');
  screen.alert?.actions.forEach((action) => {
    need(action, `the alert action "${action.label}"`);
    checkButtonLabel(report, action.label, `${path}.alert.actions`);
  });
  const rows = wireNodes(screen).filter((node) => node.t === 'row');
  if (rows.length && !rows.some((row) => row.id)) report(path, 'give the first row of each kind a part id, such as "habit-row"');
}

// A part drawn more than once on a screen keeps its id: a row per item, the button in each row, a control in both
// panes. Two different things may not share one: a different kind of node, or a different label.
function checkRepeatedIds(report, screen, path) {
  const parts = wireParts(screen);
  for (const id of new Set(duplicates(parts.map((part) => part.id)).map(([value]) => value))) {
    const things = new Set(parts.filter((part) => part.id === id).map((part) => (part.label ? `${part.node} "${part.label}"` : part.node)));
    if (things.size > 1) report(path, `part id "${id}" is on two things on this screen that are not the same part (${[...things].join(', ')}); give each its own id`);
  }
}

// The parts a dialog can come from: everything drawn on the screen but the dialog itself.
const tappable = (screen) => wirePartIds({ ...screen, alert: undefined });

// The system draws a confirmation dialog beside the control that was tapped, so a dialog names that control.
// Under a moment with "over" the control is mostly beneath: the layout checks that one, state by state.
function checkFrom(report, screen, path) {
  if (screen.alert?.style !== 'dialog') return;
  const { from } = screen.alert;
  if (!from) report(`${path}.alert.from`, 'a dialog is drawn beside the control that was tapped; give "from" the id of that part, such as "delete-item"');
  else if (!screen.over && !tappable(screen).includes(from)) report(`${path}.alert.from`, `there is no part "${from}" on this screen; use one of: ${list(tappable(screen))}`);
}

// A dialog over another screen comes from a control drawn there, in every state that shows the moment.
function checkFromBeneath(report, layout, screen, path) {
  screen.states.forEach((state, j) => {
    const moment = resolveWire(screen, state.target, state.state);
    const from = moment?.alert?.style === 'dialog' && moment.over ? moment.alert.from : null;
    if (!from) return;
    const below = layout.screens.find((x) => x.id === moment.over && x !== screen);
    const under = below && resolveWire(below, state.target, state.state, layout);
    if (!under) return; // the missing screen or state is reported already
    const ids = tappable(composeOver(moment, under));
    if (ids.includes(from)) return;
    const there = `there is no part "${from}" on "${moment.over}" in ${state.target}/${state.state}`;
    if (state.screen) report(`${path}.states[${j}].screen.alert.from`, `${there}; use one of: ${list(ids)}`);
    else report(`${path}.states[${j}].same_as`, `${there}; name a part drawn there, or draw this state with its own "from"`);
  });
}

function checkScreen(report, screen, path, catalog) {
  if (screen.over) {
    for (const key of ['nav', 'tabs', 'body', 'panes']) {
      if (screen[key]) report(`${path}.${key}`, `a moment with "over" draws only its sheet or alert; remove "${key}"`);
    }
    if (!screen.sheet && !screen.alert) report(`${path}.over`, '"over" goes with a "sheet" or an "alert"; add one or remove "over"');
  } else if (Boolean(screen.body) === Boolean(screen.panes)) {
    report(path, 'use either "body" (one column) or "panes" (a wide state), and exactly one of them; a moment that is only a sheet or an alert uses "over"');
  }
  checkNodes(report, screen.body, `${path}.body`, catalog);
  checkNodes(report, screen.sheet?.body, `${path}.sheet.body`, catalog);
  if (screen.panes) {
    if (screen.nav) report(`${path}.nav`, 'with panes, each pane has its own nav; remove the screen nav');
    if (screen.panes.length < 2 || screen.panes.length > 3) report(`${path}.panes`, 'a wide state has two or three panes');
    const width = screen.panes.reduce((sum, p) => sum + SHARES[p.w], 0);
    if (Math.abs(width - 1) > 0.01) report(`${path}.panes`, `pane widths add up to ${round(width)}, not 1; change the "w" of a pane`);
    screen.panes.forEach((p, i) => checkNodes(report, p.body, `${path}.panes[${i}].body`, catalog));
  }
  if (screen.tabs) {
    const { items, active } = screen.tabs;
    if (items.length < 2 || items.length > 5) report(`${path}.tabs.items`, 'a tab bar has two to five items');
    if (!Number.isInteger(active) || active < 0 || active >= items.length) report(`${path}.tabs.active`, `is an index into items, 0 to ${items.length - 1}`);
    items.forEach((tab, i) => {
      if (words(tab.label) !== 1) report(`${path}.tabs.items[${i}].label`, 'a tab label is one word');
    });
  }
  if (screen.alert && !screen.alert.actions.length) report(`${path}.alert.actions`, 'an alert needs at least one action');
  checkFrom(report, screen, path);
  checkControls(report, screen, path);
  checkRepeatedIds(report, screen, path);
  if (screen.notes?.length > 3) report(`${path}.notes`, 'at most three notes');
  const ids = wirePartIds(screen);
  screen.notes?.forEach((note, i) => {
    if (note.part && !ids.includes(note.part)) report(`${path}.notes[${i}].part`, `there is no part "${note.part}" on this screen`);
  });
  checkBehaviors(report, screen, path, ids);
}

// PL-195: each behavior moves one part the screen draws, with the numbers its kind needs.
function checkBehaviors(report, screen, path, ids) {
  const seen = new Set();
  screen.behaviors?.forEach((b, i) => {
    const here = `${path}.behaviors[${i}]`;
    // A wide state draws a nav on each pane, and the first of them carries the screen's nav behavior.
    const bar = (b.part === 'nav' && (screen.nav || screen.panes?.some((p) => p.nav))) || (b.part === 'tabs' && screen.tabs);
    if (!bar && !ids.includes(b.part) && !libraryComponent(b.part)) report(`${here}.part`, `there is no part "${b.part}" on this screen; use a part id, "nav", "tabs" or a library pattern such as "fab"`);
    // A bar is already pinned to its edge: it can only hide or show as the content scrolls.
    if (BEHAVIOR_BARS.includes(b.part) && BEHAVIOR_KINDS.includes(b.kind) && !BAR_KINDS.includes(b.kind)) report(`${here}.kind`, `the ${b.part === 'nav' ? 'navigation bar' : 'tab bar'} can only "hide-on-scroll" or "show-on-scroll"; "${b.kind}" moves a part in the content`);
    if (seen.has(b.part)) report(`${here}.part`, `"${b.part}" has a behavior already; give a part one behavior`);
    seen.add(b.part);
    if (b.kind === 'collapse-on-scroll') {
      if (!(b.from > 0) || !(b.to > 0)) report(here, 'give "from" and "to", the heights in points before and after, such as 280 and 64');
      else if (b.from === b.to) report(here, '"from" and "to" are the same height; nothing would move');
    }
    if (b.kind === 'parallax' && b.rate !== undefined && !(b.rate >= 0 && b.rate <= 1)) report(`${here}.rate`, 'is the share of the scroll speed, 0 to 1');
    if (b.kind === 'show-on-scroll' && b.at !== undefined && !(b.at >= 0)) report(`${here}.at`, 'is the points scrolled before it shows, 0 or more');
  });
  if ((screen.behaviors?.length ?? 0) > 4) report(`${path}.behaviors`, 'at most four behaviors on a screen');
}

// One part id means one kind of thing everywhere.
function checkSameThing(report, screens) {
  const kinds = new Map();
  const said = new Set();
  for (const { screen, path } of screens) {
    for (const { id, node } of wireParts(screen)) {
      if (!kinds.has(id)) kinds.set(id, node);
      else if (kinds.get(id) !== node && !said.has(`${path} ${id} ${node}`)) {
        said.add(`${path} ${id} ${node}`);
        report(path, `part id "${id}" is a ${node} here and a ${kinds.get(id)} elsewhere; use a different id`);
      }
    }
  }
}

const catalogNodes = (ctx, { own = false } = {}) => {
  const pin = ctx.record?.kitTrial ?? ctx.record?.kitPin;
  const kit = pin ? pin.id : ctx.project?.kit;
  // A ground made while the kit built for none of the feature's targets (`kitGround.fits: false`, which only stage.js
  // writes), as for a web-only feature in a SwiftUI project, limits no later drawing. Ground's own check (`own`)
  // is always held against the kit it is given.
  const unfit = !own && ctx.record?.kitGround?.fits === false;
  const entries = kit === null || unfit ? null : (ctx.catalog ?? ctx.record?.stage.ground?.catalog);
  return entries?.length ? new Set(entries.map((e) => (typeof e === 'string' ? e : e.node))) : null;
};

// ---------- stages ----------

function ground(report, out, ctx) {
  const { project } = ctx;
  uniqueIds(report, out.conventions, 'conventions');
  uniqueIds(report, out.catalog, 'catalog', 'node');
  const kit = catalogNodes(ctx, { own: true }) ?? new Set();
  const nodes = new Set([...WIRE_CATALOG_NODES, ...kit]);
  out.catalog.forEach((entry, i) => {
    if (!nodes.has(entry.node)) report(`catalog[${i}].node`, `"${entry.node}" is not a wireframe node; spell it as the kit does`);
    checkFooting(report, entry, `catalog[${i}]`, project);
  });
  const missing = [...kit].filter((node) => !out.catalog.some((entry) => entry.node === node));
  if (missing.length) report('catalog', `keep every kit entry and never rename one; missing: ${list(missing)}`);
  out.stack.forEach((line, i) => checkFooting(report, line, `stack[${i}]`, project));
  out.conventions.forEach((line, i) => checkFooting(report, line, `conventions[${i}]`, project));
  const observedIds = new Set();
  const wanted = shippedStates(ctx);
  (out.existing_screens ?? []).forEach((line, i) => {
    const here = `existing_screens[${i}]`;
    checkFooting(report, line, here, project);
    if (line.id && observedIds.has(line.id)) report(`${here}.id`, 'use a unique name for the existing screen');
    if (line.id) observedIds.add(line.id);
    if (line.shell && !(line.id && line.poses?.length)) report(here, 'give a shell an id and the poses where it was observed');
    for (const key of line.poses ?? []) if (wanted && !wanted.includes(key)) report(`${here}.poses`, `"${key}" is outside the selected device poses`);
  });
  for (const [k, line] of Object.entries(out.supports ?? {})) checkFooting(report, line, `supports.${k}`, project);
  for (const [k, line] of Object.entries(out.fixed ?? {})) checkFooting(report, line, `fixed.${k}`, project);
  checkFooting(report, out.navigation, 'navigation', project);
  if (!out.footing_line.trim()) report('footing_line', 'write the one sentence that says what was read and what is assumed');
}

function research(report, out, { project }) {
  uniqueIds(report, out.findings, 'findings');
  uniqueIds(report, out.settled, 'settled');
  if (out.findings.length > 8) report('findings', 'at most 8; keep only findings that could change a decision');
  if (out.settled.length > 10) report('settled', 'at most 10 lines');
  out.findings.forEach((f, i) => {
    if (project?.research === 'recall' && f.sources.length) report(`findings[${i}].sources`, 'use an empty source list in recall mode');
    if (project?.research === 'recall' && f.footing !== 'assumed') report(`findings[${i}].footing`, 'nothing was read in recall mode; use "assumed"');
    if (f.footing === 'read' && !f.sources.length) report(`findings[${i}].sources`, 'a finding you read names its sources');
    f.sources.forEach((source, j) => {
      if (!source.title.trim() || (f.footing === 'read' && !webReference(source.ref))) {
        report(`findings[${i}].sources[${j}]`, 'give the page a title and an HTTP or HTTPS URL');
      }
    });
  });
  out.settled.forEach((line, i) => {
    if (line.footing !== 'assumed' && !line.source.trim()) report(`settled[${i}].source`, 'give the source of the convention');
    if (project?.research === 'recall' && line.footing !== 'assumed') report(`settled[${i}].footing`, 'nothing was read in recall mode; use "assumed"');
  });
}

const FACT_EFFECTS = ['given', 'measure', 'targets'];

function facts(report, out, { project }) {
  uniqueIds(report, out.facts, 'facts');
  if (out.facts.length > 5) report('facts', 'at most 5 facts; keep the ones that matter for this brief');
  if (!out.facts.some((f) => f.kind === 'platforms')) report('facts', 'add the platforms fact; its answers come from the project targets');
  const asked = project?.playbook?.facts;
  out.facts.forEach((fact, i) => {
    const path = `facts[${i}]`;
    if (asked && fact.kind !== 'platforms' && !asked.includes(fact.kind)) report(`${path}.kind`, `this project does not ask "${fact.kind}" facts; it asks: ${list(asked)}`);
    checkFooting(report, fact, path, project);
    uniqueIds(report, fact.answers, `${path}.answers`);
    if (!fact.answers.length || fact.answers.length > 3) report(`${path}.answers`, 'give one answer when it is already stated, else two or three real ones');
    if (!fact.answers.some((a) => a.id === fact.proposed)) report(`${path}.proposed`, `"${fact.proposed}" is not one of the answer ids: ${list(fact.answers.map((a) => a.id))}`);
    fact.answers.forEach((answer, j) => answer.effects.forEach((effect, k) => {
      const here = `${path}.answers[${j}].effects[${k}]`;
      if (!FACT_EFFECTS.includes(effect.t)) report(`${here}.t`, `a fact can only set ${list(FACT_EFFECTS)}; the decisions do not exist yet`);
      if (effect.t === 'given' && !effect.from.trim()) report(`${here}.from`, 'name the phrase to rewrite, such as "the user"');
      checkTargetsEffect(report, effect, here, project);
    }));
  });
}

const VAGUE = /works (correctly|properly|as expected)|as expected|intuitive|user[- ]friendly|seamless/i;

function checkEffect(report, effect, path, decisions, own, project) {
  checkTargetsEffect(report, effect, path, project);
  if (!effect.d) return;
  const target = decisions.find((d) => d.id === effect.d);
  if (!target) report(`${path}.d`, `there is no decision "${effect.d}"; use one of: ${list(decisions.map((d) => d.id))}`);
  else if (effect.d === own) report(`${path}.d`, 'an effect points at another decision, not its own');
  else if (effect.o && !target.options.some((o) => o.id === effect.o)) {
    report(`${path}.o`, `decision "${effect.d}" has no option "${effect.o}"; use one of: ${list(target.options.map((o) => o.id))}`);
  }
}

function checkNeeds(report, decision, path, index, decisions, factList) {
  decision.needs?.forEach((need, j) => {
    const here = `${path}.needs[${j}]`;
    const fact = factList.find((f) => f.id === need.ref);
    const earlier = decisions.slice(0, index).find((d) => d.id === need.ref);
    const choices = fact?.answers ?? earlier?.options;
    if (!choices) report(`${here}.ref`, `"${need.ref}" is not a fact or an earlier decision`);
    else if (!choices.some((c) => c.id === need.is)) report(`${here}.is`, `"${need.ref}" has no answer "${need.is}"; use one of: ${list(choices.map((c) => c.id))}`);
  });
}

function checkCost(report, cost, path) {
  const { n, lo, hi, basis } = cost;
  if (!(lo >= 0 && lo <= n && n <= hi)) report(path, `needs 0 <= lo <= n <= hi, got lo ${lo}, n ${n}, hi ${hi}`);
  if (!basis.trim()) report(`${path}.basis`, 'say what the cost is made of');
  checkLength(report, basis, 15, `${path}.basis`);
}

function checkThen(report, then, path) {
  if (!then.trim() || VAGUE.test(then)) report(path, 'name something a user can see or a test can check');
  if (words(then) > 30) report(path, `is ${words(then)} words; keep a Then to 30 or fewer`);
}

/** Every `ref` ground read, profile evidence included (it is merged into ground). */
function groundRefs(record) {
  const g = record.stage?.ground ?? {};
  const rows = [...(g.stack ?? []), g.navigation, ...(g.catalog ?? []), ...(g.conventions ?? []), ...(g.existing_screens ?? []),
    ...Object.values(g.supports ?? {}), ...Object.values(g.fixed ?? {})];
  return new Set(rows.map((row) => row?.ref).filter(Boolean));
}

// `decision` is null for a drafted option whose decision is not known.
function checkOption(report, option, path, decision, ctx, catalog) {
  checkCost(report, option.cost, `${path}.cost`);
  if (option.needs_eng && option.cost.hi <= option.cost.lo) report(`${path}.cost.hi`, 'needs_eng is true, so give a range: hi above lo');
  checkThen(report, option.then, `${path}.then`);
  if (words(option.name) > 4) report(`${path}.name`, 'name an option in two to four words');
  checkLength(report, option.tradeoff, 15, `${path}.tradeoff`);
  checkLength(report, option.evidence, 15, `${path}.evidence`);
  checkLength(report, option.today ?? '', 15, `${path}.today`);
  checkLength(report, option.change ?? '', 15, `${path}.change`);
  if (option.today_ref && !option.today?.trim()) report(`${path}.today`, 'say what the file shows exists today');
  if (option.today_ref && ctx.record && !groundRefs(ctx.record).has(option.today_ref)) report(`${path}.today_ref`, 'name a file ground read, or leave today_ref out');
  const signoff = ctx.project?.playbook?.signoff;
  option.flags.forEach((flag, i) => {
    if (signoff && !signoff.includes(flag)) report(`${path}.flags[${i}]`, `"${flag}" is not a sign-off area of this project; remove it`);
  });
  uniqueIds(report, option.states, `${path}.states`, 's');
  for (const state of ctx.project?.playbook?.required_states ?? []) {
    if (!option.states.some((fill) => fill.s === state)) report(`${path}.states`, `add the "${state}" state: how "then", "convention" or "na", with the reason in text`);
  }
  option.states.forEach((fill, i) => {
    if (!fill.text.trim()) report(`${path}.states[${i}].text`, 'say what the user sees, which convention covers it, or why it does not apply');
    checkLength(report, fill.text, fill.how === 'na' ? 6 : 12, `${path}.states[${i}].text`);
  });
  if (decision?.kind === 'screen' && !option.wire) report(`${path}.wire`, 'every option of a screen decision needs a wireframe');
  if (decision?.kind === 'system' && option.wire) report(`${path}.wire`, 'a system decision is a rule and has no wireframe; remove it or make the decision kind "screen"');
  if (option.wire) checkScreen(report, option.wire, `${path}.wire`, catalog);
}

const MOST_DECISIONS = { feature: 6, improvement: 5, fix: 2 };
const SCENARIO_KEYS = ['given', 'when', 'cost', 'screen'];

// A settled line with a `then` is a scenario by convention; without one it is a plain rule.
function checkSettled(report, line, path) {
  if (!line.then) {
    const stray = SCENARIO_KEYS.filter((key) => key !== 'screen' && line[key]);
    if (stray.length) report(`${path}.then`, `has ${list(stray)} but no then; add the then, or keep only text, source and footing`);
    return;
  }
  for (const key of SCENARIO_KEYS) if (!line[key]) report(`${path}.${key}`, `a settled line with a then is built, so it needs ${key}`);
  checkThen(report, line.then, `${path}.then`);
  if (line.cost) checkCost(report, line.cost, `${path}.cost`);
}

function decisions(report, out, ctx) {
  const { record, project } = ctx;
  const all = out.decisions;
  const factList = record ? allFacts(record) : [];
  const catalog = catalogNodes(ctx);
  const shipped = shippedStates(ctx);
  uniqueIds(report, all, 'decisions');
  uniqueIds(report, out.settled, 'settled');
  out.settled.forEach((line, i) => {
    if (all.some((d) => d.id === line.id)) report(`settled[${i}].id`, `"${line.id}" is also a decision id; decisions and settled lines share one list of ids`);
    checkSettled(report, line, `settled[${i}]`);
  });
  const size = record?.brief.size ?? 'feature';
  const concept = conceptOf(record);
  const most = CONCEPT_DEPTHS.find(({ id }) => id === concept?.depth)?.limit ?? MOST_DECISIONS[size];
  if (all.length > most) report('decisions', `at most ${most} for this ${size}; move convention to "settled"`);

  all.forEach((d, i) => {
    const path = `decisions[${i}]`;
    if (words(d.title) > 8) report(`${path}.title`, 'keep the title to 8 words or fewer');
    if (d.kind === 'screen' && !d.screen) report(`${path}.screen`, 'name the screen this decision lives on, such as "today"');
    checkNeeds(report, d, path, i, all, factList);
    if (d.drawn_in && d.kind !== 'screen') report(`${path}.drawn_in`, 'only a screen decision is drawn; remove drawn_in');
    else if (d.drawn_in && shipped && !shipped.includes(d.drawn_in)) report(`${path}.drawn_in`, `"${d.drawn_in}" is not a state this feature ships to; use one of: ${list(shipped)}`);
    if (d.start) {
      const { wire, action } = d.start;
      if (d.kind !== 'screen') report(`${path}.start`, 'only a screen decision has a starting screen');
      if (wire.over) report(`${path}.start.wire.over`, 'give the whole starting screen, including any sheet or alert already open');
      checkScreen(report, wire, `${path}.start.wire`, catalog);
      if (action && !wirePartIds(wire).includes(action)) report(`${path}.start.action`, `there is no part "${action}" on the starting screen`);
    }
    checkLength(report, d.reason, 15, `${path}.reason`);
    uniqueIds(report, d.options, `${path}.options`);
    if (d.options.length < 2 || d.options.length > 3) report(`${path}.options`, 'give two or three options that really differ');
    if (d.options.length === 3 && new Set(d.options.map((o) => o.cost.n)).size < 3) report(`${path}.options`, 'add a third option only when it differs in cost from both; cut one');
    if (!d.options.some((o) => o.id === d.proposed)) report(`${path}.proposed`, `"${d.proposed}" is not one of the option ids: ${list(d.options.map((o) => o.id))}`);
    const thin = d.options.filter((o) => o.thin);
    if (thin.length !== 1) report(`${path}.options`, `exactly one option is thin, found ${thin.length}; mark the least work that still meets the brief`);
    const proposed = d.options.find((o) => o.id === d.proposed);
    if (!d.must && proposed && !proposed.thin) report(`${path}.proposed`, 'must is false, so the brief does not ask for more than the thin option: propose that one');

    for (const key of ['then', 'wire']) {
      const seen = d.options.map((o) => JSON.stringify(o[key]));
      d.options.forEach((o, j) => {
        if (o[key] && seen.indexOf(seen[j]) !== j) report(`${path}.options[${j}].${key}`, `is the same as option "${d.options[seen.indexOf(seen[j])].id}"; show what differs or cut one`);
      });
    }
    d.options.forEach((o, j) => {
      const here = `${path}.options[${j}]`;
      checkOption(report, o, here, d, ctx, catalog);
      if (o.builds_on) {
        if (o.thin) report(`${here}.builds_on`, 'the thin option is the base; remove builds_on from it');
        if (o.builds_on === o.id || !d.options.some((x) => x.id === o.builds_on)) report(`${here}.builds_on`, `"${o.builds_on}" is not another option of this decision`);
      }
      o.effects.forEach((effect, k) => checkEffect(report, effect, `${here}.effects[${k}]`, all, d.id, project));
    });
  });

  checkSameThing(report, all.flatMap((d, i) => [
    { screen: d.start?.wire, path: `decisions[${i}].start.wire` },
    ...d.options.map((o, j) => ({ screen: o.wire, path: `decisions[${i}].options[${j}].wire` })),
  ]).filter((x) => x.screen));

  const allowance = concept ? undefined : project?.allowance?.n;
  const least = round([...all.map((d) => d.options.find((o) => o.thin)), ...out.settled]
    .reduce((sum, x) => sum + (x?.cost?.n ?? 0), 0));
  if (allowance !== undefined && least > allowance && !out.notes.length) {
    report('notes', `the thin options and the scenarios by convention cost ${least}, over the allowance of ${allowance}; say so in notes`);
  }
}

function layout(report, out, ctx) {
  const { record, project } = ctx;
  const catalog = catalogNodes(ctx);
  uniqueIds(report, out.parts, 'parts');
  uniqueIds(report, out.screens, 'screens');
  uniqueIds(report, out.screens, 'screens', 'route');
  if (!isObject(out.fixture)) report('fixture', 'write the sample data as an object that starts with "today" and "weekday"');
  else {
    if (!/^\d{4}-\d\d-\d\d$/.test(out.fixture.today)) report('fixture.today', 'fix the date the sample data is from, as "YYYY-MM-DD"');
    if (typeof out.fixture.weekday !== 'string') report('fixture.weekday', 'name the weekday of "today"');
  }
  const footing = record?.stage.ground?.footing_line;
  if (footing && out.footing_line !== footing) report('footing_line', `copy it from ground: ${JSON.stringify(footing)}`);

  if (record?.stage.decisions) {
    const known = [...allDecisions(record), ...conventionLines(record)].map((x) => x.id);
    out.screens.forEach((screen, i) => screen.scenarios.forEach((id, j) => {
      if (!known.includes(id)) report(`screens[${i}].scenarios[${j}]`, `there is no scenario "${id}"`);
    }));
    for (const s of scenarios(record, 1)) {
      if (!out.screens.some((screen) => screen.scenarios.includes(s.id))) report('screens', `scenario "${s.id}" is on no screen; list it in the scenarios of the screen that shows it`);
    }
  }

  const wanted = shippedStates(ctx);
  const screens = out.screens.map((s) => s.id);
  const drawn = [];
  const used = new Set();
  out.screens.forEach((screen, i) => {
    const path = `screens[${i}]`;
    for (const [j, id] of (screen.library ?? []).entries()) {
      if (!libraryComponent(id)) report(`${path}.library[${j}]`, 'choose a component from the library');
      else if (screen.library.indexOf(id) !== j) report(`${path}.library[${j}]`, 'list a component only once per screen');
    }
    if (!screen.route.startsWith('/')) report(`${path}.route`, 'a route starts with "/"');
    const keys = screen.states.map((s) => `${s.target}/${s.state}`);
    for (const key of wanted ?? []) if (!keys.includes(key)) report(`${path}.states`, `add the state ${key}, drawn or as same_as a drawn one`);
    screen.states.forEach((s, j) => {
      const here = `${path}.states[${j}]`;
      if (keys.indexOf(keys[j]) !== j) report(here, `${keys[j]} is listed twice`);
      if (wanted && !wanted.includes(keys[j])) report(here, `${keys[j]} is not a state this feature ships to; use: ${list(wanted)}`);
      if (Boolean(s.screen) === Boolean(s.same_as)) report(here, 'give either "screen" or "same_as", and exactly one of them');
      if (s.same_as && !screen.states.some((x) => x.screen && `${x.target}/${x.state}` === s.same_as)) {
        report(`${here}.same_as`, `"${s.same_as}" is not a drawn state of this screen`);
      }
      const source = existingScreen(record?.stage.ground, s.based_on);
      if (s.based_on && !source) report(`${here}.based_on`, 'choose an existing screen id from Ground');
      else if (source?.poses?.length && !source.poses.includes(keys[j])) report(`${here}.based_on`, `"${source.id}" was not observed in ${keys[j]}`);
      else if (source?.shell && !s.shell_change?.trim()) {
        const wire = resolveWire(screen, s.target, s.state, out);
        if (wire && !matchesShell(wire, source.shell)) report(here, `keep the existing ${shellLabel(source.shell).toLowerCase()} or explain the change in shell_change`);
      }
      if (!s.screen) return;
      const { over } = s.screen;
      if (over && (over === screen.id || !screens.includes(over))) report(`${here}.screen.over`, `"${over}" is not another screen of this layout; use one of: ${list(screens.filter((id) => id !== screen.id))}`);
      checkScreen(report, s.screen, `${here}.screen`, catalog);
      // A floating button and other library patterns move only where the library draws them on this screen.
      s.screen.behaviors?.forEach((b, k) => {
        if (['nav', 'tabs'].includes(b.part) || wirePartIds(s.screen).includes(b.part) || !libraryComponent(b.part)) return;
        if (!screen.library?.includes(b.part)) report(`${here}.screen.behaviors[${k}].part`, `"${b.part}" is a library pattern; list it in this screen's "library" so it is drawn`);
      });
      drawn.push({ screen: s.screen, path: `${here}.screen` });
      for (const id of wirePartIds(s.screen)) {
        used.add(id);
        if (!out.parts.some((p) => p.id === id)) report(`${here}.screen`, `part "${id}" is not listed in parts; add it once`);
      }
    });
    checkFromBeneath(report, out, screen, path);
  });

  checkSameThing(report, drawn);
  const kinds = new Map(drawn.flatMap((d) => wireParts(d.screen)).map((p) => [p.id, p.node]));
  out.parts.forEach((part, i) => {
    const kind = kinds.get(part.id);
    if (part.library && libraryComponent(part.library)?.node !== part.node) report(`parts[${i}].library`, 'choose a library component that matches the drawn node');
    if (!used.has(part.id)) report(`parts[${i}]`, `part "${part.id}" is on no screen; remove it or draw it`);
    // The layout guide has no word for an alert or a pane, so either may be named freely.
    if (kind && kind !== 'alert' && kind !== 'panes' && kind !== part.node) report(`parts[${i}].node`, `"${part.id}" is drawn as a ${kind}; set node to that`);
    if (catalog && !catalog.has(part.node) && ![...ALWAYS_ALLOWED, ...WIRE_REGIONS].includes(part.node)) report(`parts[${i}].node`, `"${part.node}" is not in the catalog`);
  });
  const concept = conceptOf(record);
  if (concept && !screens.length) report('screens', 'draw at least the entry screen for the concept');
  if (concept && screens.length > 1 && !out.flows.some(({ from, to }) => from === screens[0] && to !== from)) {
    report('flows', 'link the entry screen to the next screen in the main journey');
  }
  if (out.appearance) {
    for (const field of ['accent', 'surface']) {
      if (!/^#[\da-f]{6}$/i.test(out.appearance[field])) report(`appearance.${field}`, 'use a six-digit hex color');
    }
  }
  const mapped = new Set();
  out.flows.forEach((flow, i) => {
    for (const end of ['from', 'to']) if (!screens.includes(flow[end])) report(`flows[${i}].${end}`, `there is no screen "${flow[end]}"; use one of: ${list(screens)}`);
    const destination = out.screens.find(({ id }) => id === flow.to);
    if (flow.scenario && destination && !destination.scenarios.includes(flow.scenario)) {
      report(`flows[${i}].scenario`, 'choose a scenario that the destination screen draws');
    }
    if (!flow.part) return;
    const source = out.screens.find(({ id }) => id === flow.from);
    // A library pattern the screen lists, such as its floating button, is drawn on it and can lead somewhere too.
    const listed = source?.library?.includes(flow.part) && libraryComponent(flow.part);
    if (source && !listed && !source.states.some(({ screen }) => screen && wirePartIds(screen).includes(flow.part))) {
      report(`flows[${i}].part`, `"${flow.part}" is not drawn on "${flow.from}"`);
    }
    const key = `${flow.from}/${flow.part}`;
    if (concept && mapped.has(key)) report(`flows[${i}].part`, 'a control on a screen can lead to one destination');
    mapped.add(key);
  });
}

function inCycle(orders, start) {
  const seen = new Set();
  const reaches = (id) => (orders.find((o) => o.id === id)?.waits ?? []).some((next) => {
    if (next === start) return true;
    if (seen.has(next)) return false;
    seen.add(next);
    return reaches(next);
  });
  return reaches(start);
}

// A done line says what a person can observe. A source file, a call, code or a storage API is how to build it: that is
// the builder's choice, and a project rule reaches the builder on its own, under "Project rules". A data file the
// user sees (habits.json in Files) is product; only a path, a source file or a file a builder edits counts.
// ponytail: a word list, kept narrow so a product word never fails a plan; widen it when a real order slips through.
const MECHANISM = [
  /\b[\w-]+(?:\/[\w.-]+)+\.[A-Za-z]{1,10}\b/,
  /\b[\w-]+\.(?:swift|kt|kts|java|mm|cpp|cs|go|rs|rb|py|php|[cm]?js|jsx|tsx?|vue|svelte|s?css|plist|xcconfig|gradle|xib|storyboard|sql|sh)\b/i,
  /\b(?:fixtures?|package|tsconfig|manifest|Info)\.(?:json|ya?ml|plist)\b/i,
  /\b[A-Za-z_][\w.]*\((?!e?s\))[^()]*\)/,
  /\bin code\b/i,
  /(?:^|[\s(`])@(?:AppStorage|SceneStorage|State|StateObject|ObservedObject|EnvironmentObject|Environment|Binding|Published|Observable|Query|Model|MainActor|Composable|Component|Injectable|Input|Output)\b/,
  /\b(?:localStorage|sessionStorage|IndexedDB|UserDefaults|AsyncStorage|SQLite|Core ?Data|SwiftData|Realm|Redux|useState|useEffect|Room (?:database|DB|DAO|entity))\b/,
  /\blocal ?storage\b/i,
  /\b[A-Z][a-z0-9]+(?:[A-Z][a-z0-9]+)*(?:View|ViewModel|Controller|Store|Manager)\b/,
];
const mechanismIn = (line) => MECHANISM.map((re) => re.exec(line)?.[0].trim()).find(Boolean);

const mentions = (notes, ...names) => notes.some((note) => names.some((name) => new RegExp(`(^|[^a-z0-9-])${name}($|[^a-z0-9-])`, 'i').test(note)));

/** Whether a line of text names this route as a whole: "/items" is not named by "/items/new" or "/items?state=empty". */
function namesRoute(line, route) {
  if (typeof route !== 'string' || route.length < 2) return false;
  let at = line.indexOf(route);
  while (at !== -1) {
    const before = at === 0 ? ' ' : line[at - 1];
    const after = line[at + route.length] ?? ' ';
    const last = line[at + route.length + 1] ?? ' ';
    const ends = /[\s"'`),;:]/.test(after) || (after === '.' && /\s/.test(last));
    if (/[\s"'`(]/.test(before) && ends) return true;
    at = line.indexOf(route, at + 1);
  }
  return false;
}

function plan(report, out, ctx) {
  const { record, project } = ctx;
  const { orders } = out;
  const ids = orders.map((o) => o.id);
  const decided = record ? scenarios(record, 1) : null;
  const layoutOut = record?.stage.layout;
  uniqueIds(report, orders, 'orders');

  orders.forEach((order, i) => {
    const path = `orders[${i}]`;
    if (words(order.title) > 8) report(`${path}.title`, 'keep the title to 8 words or fewer');
    if (order.kind === 'scenario' && !order.scenario) report(`${path}.scenario`, 'a scenario order names its scenario');
    if (order.kind === 'enabling' && order.scenario) report(`${path}.scenario`, 'an enabling order has no scenario; remove it or make the kind "scenario"');
    if (!(order.est > 0)) report(`${path}.est`, 'estimate it above zero');
    for (const key of ['touches', 'done']) if (!order[key].length) report(`${path}.${key}`, 'list at least one');
    order.waits.forEach((id, j) => {
      if (!ids.includes(id)) report(`${path}.waits[${j}]`, `there is no order "${id}"`);
    });
    if (inCycle(orders, order.id)) report(`${path}.waits`, `"${order.id}" waits for itself through its waits; break the cycle`);
    for (const [key, known] of [['screens', layoutOut?.screens], ['parts', layoutOut?.parts]]) {
      order[key].forEach((id, j) => {
        if (known && !known.some((x) => x.id === id)) report(`${path}.${key}[${j}]`, `the layout has no ${key.slice(0, -1)} "${id}"`);
      });
    }
    // Only the order's own screens are captured for it, so a line about another screen's route cannot be proven.
    order.done.forEach((line, j) => {
      const how = mechanismIn(line);
      if (how) report(`${path}.done[${j}]`, `says how to build it ("${how}"); say what a person can see or do when it works, and leave a project rule out, since the builder is given the rules`);
      for (const screen of layoutOut?.screens ?? []) {
        if (order.screens.includes(screen.id) || !namesRoute(line, screen.route)) continue;
        report(`${path}.done[${j}]`, `names ${screen.route}, the route of screen "${screen.id}", which is not in this order's screens; add the screen or drop the line`);
      }
    });
    const scenario = decided?.find((s) => s.id === order.scenario);
    if (order.scenario && decided && !scenario) report(`${path}.scenario`, `"${order.scenario}" is not a scenario of slice ${sliceNumber(record)}; use one of: ${list(decided.map((s) => s.id))}`);
    if (scenario) {
      if (order.est > scenario.cost.hi) report(`${path}.est`, `is larger than the option it implements (at most ${scenario.cost.hi}); move shared work to an enabling order or lower it`);
      const signoff = project?.playbook?.signoff;
      const flags = scenario.flags.filter((f) => f === 'release' || !signoff || signoff.includes(f));
      if (flags.length && order.owner !== 'person') report(`${path}.owner`, `touches ${list(flags)}, so a person starts it: set owner to "person"`);
    }
  });

  if (decided) {
    for (const s of decided) {
      const covering = orders.filter((o) => o.scenario === s.id).length;
      if (covering > 1) report('orders', `scenario "${s.id}" has ${covering} orders; keep exactly one`);
      if (!covering && !mentions(out.notes, s.id, s.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))) {
        report('orders', `scenario "${s.id}" has no order; add one, or say in notes why "${s.id}" needs none`);
      }
    }
    const planned = orders.reduce((sum, o) => sum + o.est, 0);
    const { slice1 } = totals(record, project ?? {});
    if (planned > slice1 + 0.01 && !out.notes.length) report('notes', `the orders add up to ${Number(planned.toFixed(2))}, over the slice's ${slice1}; say why in notes`);
  }
  for (const [key, known] of [['screens', layoutOut?.screens], ['parts', layoutOut?.parts]]) {
    for (const item of known ?? []) {
      if (!orders.some((o) => o[key].includes(item.id))) report('orders', `no order builds ${key.slice(0, -1)} "${item.id}"; add it to the ${key} of one`);
    }
  }
}

// `commands` are the project's own check commands. With them, only those lines of `checks` count: a file
// read that exited 1 or a command the runner refused says nothing about the work. A command run twice
// counts by its last run.
function build(report, out, { commands = [] } = {}) {
  if (!out.summary.trim()) report('summary', 'say what was built, or why it stopped');
  out.checks.forEach((check, i) => {
    if (!check.blocked) return;
    const at = `checks[${i}]`;
    if (commands.length && !commands.includes(check.cmd.trim())) report(`${at}.cmd`, 'use the exact project check command');
    if (check.ok || !check.note?.trim()) report(at, 'a blocked check has ok: false and a note naming the restriction');
  });
  if (!out.done) return;
  const counts = (cmd) => !commands.length || commands.some((known) => cmd.includes(known));
  const last = new Map(out.checks.map((c) => [c.cmd.trim(), c.ok]).filter(([cmd]) => counts(cmd)));
  const failed = [...last].filter(([, ok]) => !ok).map(([cmd]) => `"${cmd}"`);
  if (failed.length) report('done', `${list(failed)} failed on its last run, so done is false`);
  if (!last.size) report('checks', `list the build and test commands you ran${commands.length ? `: ${list(commands)}` : ''}`);
  if (!out.files.length) report('files', 'list every file you created or changed');
}

/** `scenarios`: the ids of slice 1, when the review owes a verdict for each. */
function review(report, out, { scenarios: ids } = {}) {
  if (out.findings.length > 12) report('findings', 'at most 12; keep what a reviewer would care most about');
  const missed = (out.scenarios ?? []).some((s) => s.verdict === 'missed');
  const serious = out.findings.some((f) => f.sev !== 'minor') || missed;
  const because = missed ? 'a scenario is missed' : 'there is a blocker or major finding';
  if (serious && out.verdict !== 'fix') report('verdict', `${because}, so the verdict is "fix"`);
  if (!serious && out.verdict !== 'pass') report('verdict', 'there is no blocker or major finding and no missed scenario, so the verdict is "pass"');
  if (!ids) return;
  const given = out.scenarios ?? [];
  for (const id of ids) if (given.filter((s) => s.id === id).length !== 1) report('scenarios', `give "${id}" exactly one verdict`);
  given.forEach((s, i) => {
    if (!ids.includes(s.id)) report(`scenarios[${i}].id`, `"${s.id}" is not a scenario of the slice`);
    if (!s.why.trim()) report(`scenarios[${i}].why`, 'say in a sentence why');
    if (s.verdict === 'met' && !s.evidence.length) report(`scenarios[${i}].evidence`, 'a met scenario names the code or test that makes it true');
  });
  out.findings.forEach((f, i) => {
    if (f.scenario && !ids.includes(f.scenario)) report(`findings[${i}].scenario`, `"${f.scenario}" is not a scenario of the slice`);
  });
}

function checkAskSources(report, answer, at, research) {
  const key = (name) => at ? `${at}.${name}` : name;
  if (research === 'recall' && answer.sources?.length) report(key('sources'), 'use an empty source list in recall mode');
  if (research === 'recall' && answer.footing && answer.footing !== 'assumed') report(key('footing'), 'nothing was read in recall mode; use "assumed"');
  if (answer.footing === 'read') {
    if (!answer.sources?.length) report(key('sources'), 'an answer you read names its sources');
    answer.sources?.forEach((source, i) => {
      if (!source.title.trim() || !webReference(source.ref)) report(`${key('sources')}[${i}]`, 'give the page a title and an HTTP or HTTPS URL');
    });
  }
}

function ask(report, out, { project, record }) {
  // One entry per device this feature ships to; one a person left out of it is not asked about.
  const targets = project?.targets ? (record ? featureTargetIds(record, project, effects) : project.targets.map((t) => t.id ?? t)) : null;
  if (targets && out.per_target.map((line) => line.target).join() !== targets.join()) {
    report('per_target', `give one entry per target, in this order: ${list(targets)}`);
  }
  out.per_target.forEach((line, i) => {
    if (!line.shows.trim()) report(`per_target[${i}].shows`, 'say what it shows, or the nearest thing when there is no equivalent');
  });
  out.adds.forEach((add, i) => checkCost(report, add.cost, `adds[${i}].cost`));
  if (out.proposal) {
    out.proposal.additions.forEach((add, i) => checkCost(report, add.cost, `proposal.additions[${i}].cost`));
  }
  checkAskSources(report, out, '', project?.research);
  out.proposal?.targets.forEach((target, i) => checkAskSources(report, target, `proposal.targets[${i}]`, project?.research));
}

// ctx.decision is the id of the decision the comment is about.
function draft(report, out, ctx) {
  const decision = (ctx.record && allDecisions(ctx.record).find((d) => d.id === ctx.decision)) ?? null;
  uniqueIds(report, out.versions, 'versions');
  const asked = Boolean(out.question.trim());
  if (!asked && !out.versions.length) report('versions', 'draft at least one version, or ask your one question');
  if (asked && out.versions.length) report('versions', 'ask your question or draft versions, not both');
  if (out.versions.length > 3) report('versions', 'draft at most three versions');
  out.versions.forEach((v, i) => {
    const path = `versions[${i}]`;
    if (v.id === 'keep') report(`${path}.id`, '"keep" means no change; choose another id');
    if (v.kind === 'new-option') {
      if (!v.option) report(`${path}.option`, 'a new-option version carries the whole option');
      else {
        if (decision?.options.some((o) => o.id === v.option.id)) report(`${path}.option.id`, `"${v.option.id}" is taken by an option of this decision`);
        checkOption(report, v.option, `${path}.option`, decision, ctx, catalogNodes(ctx));
      }
    }
    if (v.kind === 'other-option' && !v.pick) report(`${path}.pick`, 'name the option to pick instead');
    if (v.kind === 'cut' && !v.pick && v.slice !== 1 && v.slice !== 2) report(`${path}.slice`, 'a cut sets slice 1 or 2, or picks the thin option to ship first');
    if (v.pick && decision && !decision.options.some((o) => o.id === v.pick)) report(`${path}.pick`, `use an option of "${decision.id}": ${list(decision.options.map((o) => o.id))}`);
    const stays = v.kind === 'cut' && !v.pick && v.slice === 2 && decision ? mustStay(ctx.record, decision.id) : null;
    if (stays) report(`${path}.slice`, `${stays} Draft another way to make it smaller.`);
  });
}

function setup(report, out) {
  if (!out.reply.trim()) report('reply', 'answer in words');
  if (out.template) {
    if (!TEMPLATE_PATH.test(out.template.path)) report('template.path', 'name a file under .playout/templates/ that ends in .md, as "templates/ours.md"');
    if (!out.template.text.trim()) report('template.text', 'the template is empty');
  }
  out.refused.forEach((r, i) => {
    if (!Number.isInteger(r.guarantee) || r.guarantee < 1 || r.guarantee > 8) report(`refused[${i}].guarantee`, 'name the guarantee by its number, 1 to 8');
  });
}

// An estimate of an answer in own words: an option's price, trade-off, states and flags, without its words.
function estimate(report, out, ctx) {
  checkCost(report, out.cost, 'cost');
  if (out.needs_eng && out.cost.hi <= out.cost.lo) report('cost.hi', 'needs_eng is true, so give a range: hi above lo');
  checkLength(report, out.tradeoff, 15, 'tradeoff');
  const signoff = ctx.project?.playbook?.signoff;
  out.flags.forEach((flag, i) => {
    if (signoff && !signoff.includes(flag)) report(`flags[${i}]`, `"${flag}" is not a sign-off area of this project; remove it`);
  });
  uniqueIds(report, out.states, 'states', 's');
  for (const state of ctx.project?.playbook?.required_states ?? []) {
    if (!out.states.some((fill) => fill.s === state)) report('states', `add the "${state}" state: how "then", "convention" or "na", with the reason in text`);
  }
  out.states.forEach((fill, i) => {
    if (!fill.text.trim()) report(`states[${i}].text`, 'say what the user sees, which convention covers it, or why it does not apply');
    checkLength(report, fill.text, fill.how === 'na' ? 6 : 12, `states[${i}].text`);
  });
}

// A deeper estimate: ranges in order, wall-clock no longer than the agent time it shares out, and the files it rests on.
function deeper(report, out) {
  for (const key of ['minutes', 'wall', 'tokens']) {
    const { n, lo, hi } = out[key];
    if (!(lo > 0 && lo <= n && n <= hi)) report(key, `needs 0 < lo <= n <= hi, got lo ${lo}, n ${n}, hi ${hi}`);
  }
  if (out.wall.n > out.minutes.n) report('wall.n', 'agents working at once finish no later than one agent doing all of it: keep wall.n at or below minutes.n');
  checkLength(report, out.basis, 25, 'basis');
  if (!out.evidence.length) report('evidence', 'name at least one file you read and what it showed about the work');
  out.evidence.forEach((e, i) => {
    if (!e.file.trim()) report(`evidence[${i}].file`, 'name the file, relative to its folder');
    checkLength(report, e.why, 20, `evidence[${i}].why`);
  });
}

/** The color and type names every direction has, so its samples and the build agent can rely on them. */
export const VISUAL_COLORS = ['background', 'surface', 'text', 'accent'];
export const VISUAL_ROLES = ['title', 'body'];
/** The colors `text` is drawn on, each held to contrast 4.5:1 or more. */
const VISUAL_TEXT_ON = ['background', 'surface'];

// Visual directions: one to three named approaches, two to four options, tokens complete for every target it ships to.
function visual(report, out, { project, record }) {
  if (out.skills.length < 1 || out.skills.length > 3) report('skills', 'name one to three design approaches you drew on');
  if (out.options.length < 2 || out.options.length > 4) report('options', 'offer two to four directions');
  uniqueIds(report, out.skills, 'skills');
  uniqueIds(report, out.options, 'options');
  const skills = new Set(out.skills.map((s) => s.id));
  const targets = project?.targets ? featureTargetIds(record, project, effects) : null;
  out.options.forEach((o, i) => {
    const at = (key) => `options[${i}].${key}`;
    // ponytail: held to the guide's 30 words exactly, without the half-again slack checkLength gives.
    if (words(o.summary) > 30) report(at('summary'), `is ${words(o.summary)} words; keep it to 30 or fewer`);
    if (!o.skills.length || o.skills.some((id) => !skills.has(id))) report(at('skills'), `name the approaches it draws on, from: ${list([...skills])}`);
    if (!o.sample.items.length) report(at('sample.items'), 'give one to four sample lines from the brief');
    const { type, spacing, radius, color, shadow } = o.tokens;
    for (const role of VISUAL_ROLES) if (!type.some((t) => t.role === role)) report(at('tokens.type'), `add the "${role}" role`);
    for (const name of VISUAL_COLORS) if (!color.some((c) => c.name === name)) report(at('tokens.color'), `add the "${name}" color`);
    if (!spacing.length) report(at('tokens.spacing'), 'add at least one spacing step');
    if (!radius.length) report(at('tokens.radius'), 'add at least one corner radius');
    if (!shadow.length) report(at('tokens.shadow'), 'add at least one shadow');
    type.forEach((t, k) => {
      if (!(t.weight >= 100 && t.weight <= 900 && t.weight % 100 === 0)) report(at(`tokens.type[${k}].weight`), 'use a weight from 100 to 900 in steps of 100');
      if (!(t.size > 0) || !(t.line >= t.size)) report(at(`tokens.type[${k}]`), 'give a size above 0 and a line height no smaller than it');
      if (targets && t.font.map((f) => f.target).join() !== targets.join()) report(at(`tokens.type[${k}].font`), `give one font family per target, in this order: ${list(targets)}`);
      t.font.forEach((f, j) => {
        const problem = fontFamilyProblem(f.family);
        if (problem) report(at(`tokens.type[${k}].font[${j}].family`), problem);
      });
    });
    [...color, ...shadow].forEach((c) => {
      const value = c.value ?? c.color;
      if (!/^#[\da-f]{6}$/i.test(value)) report(at(`tokens.${c.value === undefined ? 'shadow' : 'color'}`), `"${c.name}": use a six-digit hex color`);
    });
    // Text sits on the background and on surfaces (cards). A color that is not six-digit hex is refused above, so it is not measured.
    const hex = (name) => color.find((c) => c.name === name && /^#[\da-f]{6}$/i.test(c.value))?.value;
    for (const on of VISUAL_TEXT_ON) {
      if (!hex('text') || !hex(on)) continue;
      const ratio = contrast(hex('text'), hex(on));
      if (ratio < 4.5) report(at('tokens.color'), `"text" on "${on}" has contrast ${Math.floor(ratio * 100) / 100}:1; make it 4.5:1 or more`);
    }
    shadow.forEach((s, k) => { if (!(s.opacity >= 0 && s.opacity <= 1)) report(at(`tokens.shadow[${k}].opacity`), 'use an opacity from 0 to 1'); });
    [...spacing, ...radius].forEach((x) => { if (!(x.value >= 0)) report(at('tokens'), `"${x.name}": use a value of 0 or more`); });
  });
}

const CHECKS = { ground, research, facts, decisions, layout, plan, build, review, ask, draft, setup, estimate, deeper, visual };
const WRITTEN = ['ground', 'research', 'facts', 'decisions', 'layout', 'plan', 'ask', 'draft', 'estimate', 'deeper', 'visual'];

/**
 * Everything wrong with a stage output beyond its shape. An output of the wrong shape returns the
 * shape errors alone.
 * @param {string} stageName
 * @param {{ record?: object, project?: object, catalog?: Array<string|{node: string}>, decision?: string }} ctx
 * @returns {Problem[]}
 */
export function checkStage(stageName, output, ctx = {}) {
  const shape = validate(stageShape(stageName), output);
  if (!shape.ok) return shape.errors;
  const problems = [];
  const report = (path, msg) => problems.push({ path, msg });
  CHECKS[stageName](report, output, ctx);
  for (const check of STAGE_CHECKS.get(stageName)?.values() ?? []) check(report, output, ctx);
  if (WRITTEN.includes(stageName)) checkWriting(report, output, '', stringsIn([output.fixture, ctx.record?.stage?.layout?.fixture]));
  return problems;
}
