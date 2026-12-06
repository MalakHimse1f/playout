// Backlog items (PL-528): every route (Feature, Improvement, Fix, Concept, Refactor UI/UX) ends on the feature's
// Backlog step, where its spec and wireframes are decomposed into scoped backlog items, shown first, edited or dropped,
// and written once on confirm (src/server/backlog-items.js). Pure: the server and the browser read items the same way.
//
// An item, as a proposal keeps it:
//   { title, behavior, ui, screens: [screen id], elements: [data-el id], scenarios: [{ id?, name, given, when, then }],
//     size, waits: [index of another item], assumptions: [assumption], notIn: [text], edited? }
// `waits` are indexes into the same proposal, so a retitle never breaks a dependency; on write they become IDs.
//
// PL-222: an assumption is { text, owner, disposition, by?, note?, question?, answer?, why? }: who owns it, and
// whether it stands as the default (`default`), was answered (`answered`) or holds the item until it is decided
// (`decision`). A plain string (a proposal made before PL-222) reads as a default with no owner named.
import { formatMinutes, isAgentTime, optionWeight } from './sizing.js';
import { contextOf } from './render.js';
import { assumptions as recordAssumptions, builtEarlier, planOrders, scenarios as sliceScenarios, specVersion, totals } from './record.js';
import { forbiddenHeadingWords } from './backlog.js';

export const MAX_TITLE = 100;
export const SCOPE_LINES = ['Assumptions', 'Not in this item', 'Size', 'Waits on'];
export const DISPOSITIONS = ['default', 'decision', 'answered'];

/** Whether a scope entry is a sentence rather than a name. */
export const sentence = (text) => /[.!?]["”]?$/.test(String(text ?? '').trim());
const one = (text) => String(text ?? '').replace(/—/g, '-').replace(/\s+/g, ' ').trim();
const lines = (list) => (Array.isArray(list) ? list : String(list ?? '').split('\n')).map(one).filter(Boolean);
const round = (n) => Math.round(n * 100) / 100;
/** A size in the team's unit (Settings): "about 12 min" for agent time, else "1 day", "2.5 days", "3 points". */
export const sizeText = (n, unit = 'days') => (isAgentTime(unit) ? formatMinutes(n, { about: true }) : `${round(n)} ${round(n) === 1 ? String(unit).replace(/s$/, '') : unit}`);

// Short and spoken forms of a unit an agent may write: "3 pts", "2d", "1.5 hrs".
const UNIT_FORMS = { d: 'day', pt: 'point', pts: 'point', h: 'hour', hr: 'hour', hrs: 'hour', wk: 'week', wks: 'week' };
const singular = (word) => String(word ?? '').toLowerCase().replace(/s$/, '');

/** The number in a size written in the team's unit ("2 points", "1.5 days", "about 3 pts"), or null when it is not. */
export function sizeIn(text, unit = 'days') {
  if (isAgentTime(unit)) return null;
  const m = /^(?:about\s+|~\s*)?(\d+(?:[.,]\d+)?)\s*([a-z]+)?\.?$/i.exec(one(text));
  if (!m) return null;
  const word = m[2]?.toLowerCase();
  if (word && singular(UNIT_FORMS[word] ?? word) !== singular(unit)) return null;
  return Number(m[1].replace(',', '.'));
}

/** An assumption as an item keeps it (a plain string from before PL-222 reads as a default with no owner). */
export function assumptionOf(a) {
  if (a && typeof a === 'object') {
    return { ...a, text: one(a.text), owner: one(a.owner) || null, disposition: DISPOSITIONS.includes(a.disposition) ? a.disposition : 'default' };
  }
  return { text: one(a), owner: null, disposition: 'default' };
}
const assumptionsOf = (item) => (item?.assumptions ?? []).map(assumptionOf).filter((a) => a.text);

/** Its disposition in words: "Accepted as the default by Lane", "Needs a decision", "Answered by Lane (product)". */
export function dispositionWords(a) {
  const x = assumptionOf(a);
  const by = x.by ? ` by ${one(x.by)}` : '';
  return x.disposition === 'decision' ? 'Needs a decision' : x.disposition === 'answered' ? `Answered${by}` : `Accepted as the default${by}`;
}

/** One assumption as a line of item.md: its words, its owner and its disposition. */
export function assumptionLine(a) {
  const x = assumptionOf(a);
  const end = /[.!?]["”]?$/.test(x.text) ? '' : '.';
  return `${x.text}${end}${x.owner ? ` Owner: ${x.owner}.` : ''} ${dispositionWords(x)}${x.note ? ` (${one(x.note)})` : ''}.`;
}

/** The assumptions that hold an item: those that need a decision. */
export const heldBy = (item) => assumptionsOf(item).filter((a) => a.disposition === 'decision');

/**
 * A feature's assumptions as its items carry them (PL-219, PL-222), each with an `id` (A1, A2, ...) the agent names
 * them by. Left out: the project-wide footing the spec only counts (conventions, settled lines and drawn components
 * that change nothing and no owner decided), which on every item ran to a score of lines. An owner's decision names
 * them; one that changes the build and has none needs a decision, owned by `by` (the person proposing), else product;
 * the rest stand as defaults for engineering to confirm.
 */
export function featureAssumptions(record, { by } = {}) {
  const drawn = Boolean(record.stage?.layout);
  // The project's footing: its stack, what the platform supports and what is fixed, and lines that only restate a
  // convention, a settled rule or a drawn component. The spec lists them for engineering; no one item builds them.
  const footing = (a) => !a.changesBuild && !a.call && (['convention', 'settled', 'stack', 'support', 'fixed'].includes(a.kind) || (drawn && a.kind === 'component'));
  return recordAssumptions(record).filter((a) => !footing(a)).map((a, i) => {
    const base = { id: `A${i + 1}`, key: a.key, text: one(a.text).replace(/^assumed(?: \(changes the build\))?[\s:,-]+/i, '').replace(/^\p{Ll}/u, (c) => c.toUpperCase()) };
    if (a.call?.action === 'answer') return { ...base, answer: one(a.call.answer), owner: one(a.call.by), disposition: 'answered', by: `${one(a.call.by)} (${a.call.seat})`, note: `answer: ${one(a.call.answer)}` };
    if (a.call) return { ...base, owner: one(a.call.by), disposition: 'default', by: `${one(a.call.by)} (${a.call.seat})`, note: 'on the Spec' };
    if (a.changesBuild) return { ...base, owner: one(by) || 'product', disposition: 'decision', note: 'it changes the build' };
    // A stage's open question is not a default: it waits for an answer.
    if (a.kind === 'note' && /^open question\b/i.test(a.text)) return { ...base, text: base.text.replace(/^open question[\s:.,-]*/i, '').replace(/^\p{Ll}/u, (c) => c.toUpperCase()), owner: one(by) || 'product', disposition: 'decision', note: 'an open question' };
    return { ...base, owner: 'engineering', disposition: 'default', note: 'for engineering to confirm' };
  });
}

/**
 * What autopilot answered on its own (run.json `assumptions`) as a concept's items carry them, each with an `id`. They
 * stand as defaults owned by `by` (the person proposing, who runs the concept) until someone says one needs a decision.
 */
export function runAssumptions(run, { by } = {}) {
  return (Array.isArray(run?.assumptions) ? run.assumptions : []).filter((a) => a?.question && a?.answer).map((a, i) => ({
    id: `A${i + 1}`, text: `${one(a.question)} ${one(a.answer)}`, question: one(a.question), answer: one(a.answer), ...(a.why ? { why: one(a.why) } : {}),
    owner: one(by) || 'the owner', disposition: 'default', note: "autopilot's answer",
  }));
}

/** The assumptions an agent named by id for an item, as the item carries them (an unknown id is left out). */
export const pickAssumptions = (ids, assumed) => [...new Set((ids ?? []).map(one))].map((id) => assumed.find((a) => a.id === id)).filter(Boolean).map((a) => ({ ...a }));

/**
 * The items each item waits on, from the plan's work orders (PL-222): an item waits on another only when one of its
 * orders waits on an order of the other. Each order belongs to the item that builds its scenario; an order with no
 * scenario (a foundation) belongs to the first item that needs it, so later items that need it wait on that one.
 * Null when the plan does not hold an order for every scenario of the items.
 */
export function orderWaits(items, orders) {
  const owner = orderOwners(items, orders);
  if (!owner) return null;
  return items.map((_, i) => [...new Set(orders.filter((o) => owner.get(o.id) === i)
    .flatMap((o) => (o.waits ?? []).map((w) => owner.get(w))).filter((j) => j !== undefined && j !== i))].sort((a, b) => a - b));
}

/** Which item each work order belongs to (orderWaits): Map(order id, item index), or null when the plan misses a scenario. */
function orderOwners(items, orders) {
  if (!orders?.length) return null;
  if (items.some((item) => (item.scenarios ?? []).some((s) => !s.id || !orders.some((o) => o.scenario === s.id)))) return null;
  const owner = new Map();
  items.forEach((item, i) => (item.scenarios ?? []).forEach((s) => orders.forEach((o) => { if (o.scenario === s.id && !owner.has(o.id)) owner.set(o.id, i); })));
  const byId = new Map(orders.map((o) => [o.id, o]));
  items.forEach((_, i) => {
    const walk = (id, seen) => {
      for (const w of byId.get(id)?.waits ?? []) {
        if (seen.has(w) || !byId.has(w)) continue;
        seen.add(w);
        if (!owner.has(w)) owner.set(w, i);
        if (owner.get(w) === i) walk(w, seen);
      }
    };
    orders.filter((o) => owner.get(o.id) === i).forEach((o) => walk(o.id, new Set()));
  });
  return owner;
}

/**
 * Each item's size in the team's unit (PL-222), as numbers: in a counted unit with a plan whose orders cover the
 * items, the sum of the orders it holds (orderWaits' ownership, foundations included); otherwise, and always in agent
 * time, its scenarios' share of Scope's size for their slice. `basis` says which, for the person: { sizes: [n], unit, basis: 'plan' | 'scope' }.
 */
export function featureSizes(record, project, items) {
  const t = totals(record, project);
  const orders = planOrders(record);
  // In agent time Scope's size is the calibrated model and a plan's minutes are the planning agent's guess (PL-533),
  // so the plan's orders count only in a unit the team estimates in itself.
  const owner = isAgentTime(t.unit) ? null : orderOwners(items, orders);
  if (owner && orders.every((o) => !owner.has(o.id) || Number.isFinite(o.est))) {
    return { sizes: items.map((_, i) => round(orders.filter((o) => owner.get(o.id) === i).reduce((n, o) => n + o.est, 0))), unit: t.unit, basis: 'plan' };
  }
  // A scenario's weight within its slice: its size in a counted unit, its option's weight in agent time.
  const agent = isAgentTime(t.unit);
  const pool = (list, total) => {
    const weights = new Map(list.map((s) => [s.id, builtEarlier(record, s) ? 0 : agent ? optionWeight(s.cost) : Number(s.cost?.n) || 0]));
    const sum = [...weights.values()].reduce((a, b) => a + b, 0);
    return { weights, sum, total };
  };
  const now = pool(sliceScenarios(record, 1), t.slice1);
  const later = pool(sliceScenarios(record, 2), t.slice2);
  const share = (id) => [now, later].map((p) => (p.weights.has(id) && p.sum ? (p.total * p.weights.get(id)) / p.sum : 0)).find((n) => n) ?? 0;
  return { sizes: items.map((item) => round((item.scenarios ?? []).reduce((n, s) => n + share(s.id), 0))), unit: t.unit, basis: 'scope' };
}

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
export function specItems(record, project = {}, { by } = {}) {
  const c = contextOf(record, project);
  const screens = (record.stage?.layout?.screens ?? []).map((s) => ({ id: s.id, title: one(s.name ?? s.id) }));
  // What the spec puts out of scope: decided against (never built), or waiting in the next slice (the second item's).
  const refused = specExclusions(record, project);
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
      waits: [],
      assumptions: featureAssumptions(record, { by }),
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
      waits: now.length ? [0] : [],
      assumptions: [],
      notIn: refused,
    });
  }
  return sized(record, project, items);
}

/** Items with their sizes in the team's unit (featureSizes). */
export function sized(record, project, items) {
  const { sizes, unit } = featureSizes(record, project, items);
  return items.map((item, i) => ({ ...item, size: sizeText(sizes[i], unit) }));
}

/** What the spec decided against: never built, so no item of the feature builds it. */
export const specExclusions = (record, project = {}) => contextOf(record, project).outOfScope.filter((o) => !/^waits in /.test(o.why)).map((o) => one(o.name));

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
 * What the Assumptions line says before it is opened: how many, how they stand, and whose they are.
 * "None", "1, accepted as default (owner: Lane)", "1 needs a decision (owner: Lane)", "3: 1 needs a decision, 2 accepted as default".
 */
export function assumptionSummary(list) {
  const all = (list ?? []).map(assumptionOf).filter((a) => a.text);
  if (!all.length) return 'None';
  const counts = DISPOSITIONS.map((d) => [d, all.filter((a) => a.disposition === d).length]).filter(([, n]) => n);
  const word = { default: 'accepted as default', decision: 'needs a decision', answered: 'answered' };
  const owners = [...new Set(all.map((a) => a.owner).filter(Boolean))];
  const whose = owners.length === 1 ? ` (owner: ${owners[0]})` : '';
  if (counts.length === 1) {
    const [d, n] = counts[0];
    return d === 'decision' ? `${n} ${n === 1 ? 'needs' : 'need'} a decision${whose}` : `${n}, ${word[d]}${whose}`;
  }
  return `${all.length}: ${counts.map(([d, n]) => `${n} ${d === 'decision' && n > 1 ? 'need a decision' : word[d]}`).join(', ')}`;
}

/**
 * The four scope lines a card shows, in the order the card reads them: [[label, text, assumptions?]]. The Assumptions
 * line carries its list (each { text, owner, disposition, ... }) to open. `titleOf(i)` names another item (its ID
 * once written). Nothing in a line is said plainly, so an empty line never reads as forgotten.
 */
export function scopeRows(item, titleOf = (i) => `item ${i + 1}`) {
  const waits = (item.waits ?? []).map(titleOf).filter(Boolean);
  return [
    ['Assumptions', assumptionSummary(item.assumptions), assumptionsOf(item)],
    // Names read as one line; sentences (an agent's "X is in <item>.") read one a line.
    ['Not in this item', !item.notIn?.length ? 'Nothing named' : item.notIn.length > 1 && item.notIn.some(sentence) ? item.notIn.map(one) : item.notIn.map(one).join(', ')],
    ['Size', one(item.size) || 'Not sized'],
    ['Waits on', waits.length ? waits.join(', ') : 'Nothing. Works on its own.'],
  ];
}

/**
 * An edit of one item, as the pane sends it: { title?, scenarios? (text), size?, waits? ([index]), assumptions?
 * (text, a line each), notIn? (text), disposition? ({ at, to }) }. Returns { item } or { problem }. `count`: how many
 * items the proposal has; `by`: who edits (PL-222: a new assumption is theirs, and so is a disposition they set).
 */
export function editItem(item, patch, count, { by } = {}) {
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
  if (patch.assumptions !== undefined) {
    // A line kept word for word keeps its owner and disposition; a new line is an assumption of the person editing.
    const before = assumptionsOf(item);
    next.assumptions = lines(patch.assumptions).map((text) => before.find((a) => a.text === text) ?? { text, owner: one(by) || null, disposition: 'default', ...(by ? { by: one(by) } : {}), note: 'added on the Backlog step' });
  }
  if (patch.disposition !== undefined) {
    const { at, to } = patch.disposition ?? {};
    const list = assumptionsOf(next);
    if (!Number.isInteger(at) || !list[at]) return { problem: 'Name the assumption as "at", its place in the item.' };
    if (!['default', 'decision'].includes(to)) return { problem: 'An assumption is accepted as the default or needs a decision.' };
    if (list[at].disposition === 'answered') return { problem: 'That assumption is answered already.' };
    list[at] = { ...list[at], disposition: to, ...(to === 'default' && by ? { by: one(by), note: 'on the Backlog step' } : {}), ...(to === 'decision' ? { by: undefined, note: by ? `held by ${one(by)} on the Backlog step` : 'held on the Backlog step' } : {}) };
    next.assumptions = list.map((a) => Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined)));
  }
  if (patch.notIn !== undefined) next.notIn = lines(patch.notIn);
  // A disposition set is a decision on the item, not an edit of it: assumptions compare by their words.
  const said = (x, k) => (k === 'assumptions' ? assumptionsOf(x).map((a) => a.text) : x[k] ?? null);
  const changed = ['title', 'scenarios', 'size', 'waits', 'assumptions', 'notIn'].some((k) => JSON.stringify(said(next, k)) !== JSON.stringify(said(item, k)));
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
