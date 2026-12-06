// Backlog items (PL-528): every route (Feature, Improvement, Fix, Concept, Refactor UI/UX) ends on the feature's
// Backlog step, where its spec and wireframes are decomposed into scoped backlog items, shown first, edited or dropped,
// and written once on confirm (src/server/backlog-items.js). Pure: the server and the browser read items the same way.
//
// An item, as a proposal keeps it:
//   { title, behavior, ui, screens: [screen id], elements: [data-el id], scenarios: [{ id?, name, given, when, then }],
//     size, waits: [index of another item], assumptions: [text], notIn: [text], edited? }
// `waits` are indexes into the same proposal, so a retitle never breaks a dependency; on write they become IDs.
import { formatMinutes, isAgentTime } from './sizing.js';
import { contextOf } from './render.js';
import { specVersion, totals } from './record.js';
import { forbiddenHeadingWords } from './backlog.js';

export const MAX_TITLE = 100;
export const SCOPE_LINES = ['Size', 'Waits on', 'Assumptions', 'Not in this item'];

/** Whether a scope entry is a sentence rather than a name. */
export const sentence = (text) => /[.!?]["”]?$/.test(String(text ?? '').trim());
const one = (text) => String(text ?? '').replace(/—/g, '-').replace(/\s+/g, ' ').trim();
const lines = (list) => (Array.isArray(list) ? list : String(list ?? '').split('\n')).map(one).filter(Boolean);
const sizeText = (n, unit) => (isAgentTime(unit) ? formatMinutes(n, { about: true }) : `${Math.round(n * 100) / 100} ${n === 1 ? unit.replace(/s$/, '') : unit}`);

/** A spec scenario (render.js scenarioView or conventionView) as an item keeps it: one step per keyword. */
const fromSpec = (s) => ({ id: s.id, name: one(s.title), given: [one(s.givenClause ?? s.given)], when: [one(s.whenClause ?? s.when)], then: [one(s.thenClause ?? s.then)] });

/** The spec revision a proposal is made from: the record's spec version, short. */
export const specRevision = (record, project) => String(specVersion(record, project) ?? '').slice(0, 7);

/** The spec's scenarios as an item keeps them: the slice being built (`now`) and what waits for the next (`later`). */
export function specScenarios(record, project = {}) {
  const c = contextOf(record, project);
  return { now: [...c.scenarios, ...c.byConvention].map(fromSpec), later: c.slice2.map(fromSpec) };
}

/**
 * The items a feature's spec proposes with no agent (Feature, Improvement or Fix on either path, an accepted refactor):
 * one per slice, as Scope cut them. The slice being built now is the first item, with the screens Layout drew; what
 * waits for the next slice is the second, waiting on the first. One scenario (the One scenario route) is one item. Each
 * item's scenarios are the spec's own, word for word, so its work orders (one per scenario) come from the item. The
 * Backlog step has an agent split the slice being built (src/server/backlog-items.js); these are its fallback.
 */
export function specItems(record, project = {}) {
  const c = contextOf(record, project);
  const size = totals(record, project);
  const screens = (record.stage?.layout?.screens ?? []).map((s) => ({ id: s.id, title: one(s.name ?? s.id) }));
  // What the spec puts out of scope: decided against (never built), or waiting in the next slice (the second item's).
  const refused = c.outOfScope.filter((o) => !/^waits in /.test(o.why)).map((o) => one(o.name));
  const deferred = c.outOfScope.filter((o) => /^waits in /.test(o.why)).map((o) => one(o.name));
  const now = [...c.scenarios, ...c.byConvention].map(fromSpec);
  const later = c.slice2.map(fromSpec);
  const items = [];
  if (now.length) {
    items.push({
      title: one(record.title),
      behavior: one(c.summary) || one(record.brief?.text),
      ui: screens.length ? `The screens as Layout drew them: ${screens.map((s) => s.title).join(', ')}.` : 'No screen is drawn for it.',
      screens: screens.map((s) => s.id),
      elements: [],
      scenarios: now,
      size: sizeText(size.slice1, size.unit),
      waits: [],
      assumptions: c.assumptions.map((a) => one(a.text)),
      notIn: [...new Set([...later.map((s) => s.name), ...deferred, ...refused])],
    });
  }
  if (later.length) {
    items.push({
      title: `${one(record.title)}, slice ${c.sliceNumber + 1}`,
      behavior: `What waits for slice ${c.sliceNumber + 1}: ${later.map((s) => s.name).join('; ')}.`,
      ui: 'Not drawn yet: Layout draws it when it becomes the slice being built.',
      screens: [],
      elements: [],
      scenarios: later,
      size: sizeText(size.slice2, size.unit),
      waits: now.length ? [0] : [],
      assumptions: [],
      notIn: refused,
    });
  }
  return items;
}

/** The category a route's items go in (docs/REPOSITORY-FORMAT.md section 2). */
export function itemCategory(record, route) {
  if (route === 'refactor') return 'UI/UX';
  const size = record?.brief?.size;
  if (size === 'fix') return 'Moderate bugs';
  if (size === 'improvement') return 'Enhancements';
  return 'New features';
}

// ---------- scenarios as text: what the edit pane shows and reads back ----------

/** Scenarios as Gherkin, two-space indented steps, a blank line between scenarios. */
export function scenariosText(list) {
  return (list ?? []).map((s) => [
    `Scenario: ${one(s.name)}`,
    ...[['Given', s.given], ['When', s.when], ['Then', s.then]].flatMap(([word, steps]) => (steps ?? []).map((text, i) => `  ${i ? 'And' : word} ${one(text)}`)),
  ].join('\n')).join('\n\n');
}

/**
 * Gherkin text read back: { scenarios } or { problem }. A scenario starts at "Scenario:", And and But add to the step
 * before. An earlier scenario's id is kept when the name is the same, so its work order still finds it.
 */
export function parseScenarios(text, before = []) {
  const scenarios = [];
  let current = null, last = null;
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const head = /^Scenario(?: Outline)?:\s*(.*)$/i.exec(line);
    if (head) {
      current = { name: one(head[1]), given: [], when: [], then: [] };
      scenarios.push(current);
      last = null;
      continue;
    }
    const step = /^(Given|When|Then|And|But)\s+(.+)$/i.exec(line);
    if (!current) return { problem: `Start with "Scenario: <name>", not "${one(line).slice(0, 40)}".` };
    if (!step) return { problem: `"${one(line).slice(0, 40)}" is not a Given, When, Then or And step.` };
    const word = step[1].toLowerCase();
    if (word === 'and' || word === 'but') {
      if (!last) return { problem: `"${current.name || 'A scenario'}" starts with ${step[1]}; start with Given.` };
    } else last = word;
    current[last].push(one(step[2]));
  }
  if (!scenarios.length) return { problem: 'Give at least one scenario.' };
  for (const s of scenarios) {
    if (!s.name) return { problem: 'Every scenario needs a name after "Scenario:".' };
    const missing = ['given', 'when', 'then'].filter((k) => !s[k].length);
    if (missing.length) return { problem: `"${s.name}" has no ${missing.map((k) => k[0].toUpperCase() + k.slice(1)).join(', ')} step.` };
    const was = before.find((b) => one(b.name) === s.name);
    if (was?.id) s.id = was.id;
  }
  return { scenarios };
}

// ---------- an item, checked and shown ----------

/** What keeps an item from being written as it is, in words a person can act on. `rules`: the backlog's formatRules. */
export function itemProblems(item, rules = { forbiddenHeadings: [] }) {
  const out = [];
  const title = one(item?.title);
  if (!title) out.push('Give it a title.');
  else if (title.length > MAX_TITLE) out.push(`Keep the title to ${MAX_TITLE} characters.`);
  if (/\|/.test(item?.title ?? '')) out.push('A title cannot have "|".');
  const banned = forbiddenHeadingWords(`# ${title}`, rules);
  if (banned.length) out.push(`This backlog allows no heading with ${banned.join(' or ')}; retitle it without ${banned.length > 1 ? 'them' : 'it'}.`);
  if (!item?.scenarios?.length) out.push('Give it at least one scenario.');
  return out;
}

/**
 * The four scope lines a card shows: [[label, text]]. `titleOf(i)` names another item (its ID once written).
 * Nothing in a line is said plainly, so an empty line never reads as forgotten.
 */
export function scopeRows(item, titleOf = (i) => `item ${i + 1}`) {
  const waits = (item.waits ?? []).map(titleOf).filter(Boolean);
  return [
    ['Size', one(item.size) || 'Not sized'],
    ['Waits on', waits.length ? waits.join(', ') : 'Nothing. Works on its own.'],
    // More than one assumption reads as a list, one a line.
    ['Assumptions', item.assumptions?.length > 1 ? item.assumptions.map(one) : item.assumptions?.length ? one(item.assumptions[0]) : 'None'],
    // Names read as one line; sentences (an agent's "X is in <item>.") read one a line.
    ['Not in this item', !item.notIn?.length ? 'Nothing named' : item.notIn.length > 1 && item.notIn.some(sentence) ? item.notIn.map(one) : item.notIn.map(one).join(', ')],
  ];
}

/**
 * An edit of one item, as the pane sends it: { title?, scenarios? (text), size?, waits? ([index]), assumptions?
 * (text, a line each), notIn? (text) }. Returns { item } or { problem }. `count`: how many items the proposal has.
 */
export function editItem(item, patch, count) {
  const next = { ...item };
  if (patch.title !== undefined) next.title = one(patch.title);
  if (patch.scenarios !== undefined) {
    const read = parseScenarios(patch.scenarios, item.scenarios);
    if (read.problem) return { problem: read.problem };
    next.scenarios = read.scenarios;
  }
  if (patch.size !== undefined) next.size = one(patch.size).slice(0, 60);
  if (patch.waits !== undefined) {
    if (!Array.isArray(patch.waits) || patch.waits.some((i) => !Number.isInteger(i) || i < 0 || i >= count)) return { problem: 'Waits on names items of this proposal.' };
    next.waits = [...new Set(patch.waits)].sort((a, b) => a - b);
  }
  if (patch.assumptions !== undefined) next.assumptions = lines(patch.assumptions);
  if (patch.notIn !== undefined) next.notIn = lines(patch.notIn);
  const changed = ['title', 'scenarios', 'size', 'waits', 'assumptions', 'notIn'].some((k) => JSON.stringify(next[k] ?? null) !== JSON.stringify(item[k] ?? null));
  if (changed) next.edited = true;
  return { item: next };
}

/** An item that waits on itself, or in a circle, cannot be built first: the indexes in such a circle, or none. */
export function waitCircle(items, dropped = []) {
  const kept = (i) => !dropped.includes(i);
  const seen = new Map(); // 1 visiting, 2 done
  const circle = new Set();
  const visit = (i, trail) => {
    if (seen.get(i) === 2) return;
    if (seen.get(i) === 1) { trail.slice(trail.indexOf(i)).forEach((x) => circle.add(x)); return; }
    seen.set(i, 1);
    for (const w of items[i]?.waits ?? []) if (kept(w)) visit(w, [...trail, i]);
    seen.set(i, 2);
  };
  items.forEach((_, i) => { if (kept(i)) visit(i, []); });
  return [...circle].sort((a, b) => a - b);
}
