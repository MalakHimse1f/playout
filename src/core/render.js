// The record rendered into everything that leaves the product. A spec is never typed.
// Every output opens with the footing line and lists assumptions under "For engineering to confirm".

import checklist from '../../kits/templates/checklist.js';
import ears from '../../kits/templates/ears.js';
import gwt from '../../kits/templates/gwt.js';
import story from '../../kits/templates/story.js';
import * as shared from '../../kits/templates/shared.js';
import { webReference } from './discovery.js';
import { evidenceForPose, shellLabel } from './grounding.js';
import { kitLabel } from './kit-checks.js';
import { componentLine, libraryComponent, partBinding, screenComponents } from './library.js';
import { behaviorSentence, behaviorsOf } from './behaviors.js';
import { noteLine, notesOf } from './layout-notes.js';
import { describeEdit } from './layout-studio.js';
import { blockers, schedule } from './plan.js';
import {
  aboutWords, actor, allDecisions, sliceNumber, allFacts, assumptions, assumptionWords, effectivePlaybook, commentSubjects, conceptLayoutCurrent, conventionLines, effects, exceptionFor, footingLine, sliceExceptions, layoutMatchesChoices,
  approvedVisual, measure, orderComments, planOrders, readyCheck, scenarios, settingsForSlice, shippedLayout, slicePath, sourceWords, specVersion, standsOn, targetStates, templateMissing, totals, wirePartIds,
} from './record.js';
import { deviceName, excludedTargets, featureTargets } from './targets.js';
import { formatMinutes, formatMinutesRange, formatOptionSize, formatTokenRange, isAgentTime } from './sizing.js';
import { OVER_BUDGET, STOP_AND_ASK } from './stop-rules.js';
import { resolveWire } from './wire.js';

const BUILT_IN = { gwt, ears, story, checklist };
const RENDER_EXTENSIONS = new Map(); // id -> { context?, specBlocks?, orderSections?, backlogFields?, briefSections? }

/** Registers a Wave 2/3 renderer extension without modifying render.js. */
export function registerRenderExtension(id, ext) {
  if (typeof id !== 'string' || !id.trim()) throw new Error('Render extension id must be a nonempty string.');
  if (!ext || typeof ext !== 'object') throw new Error('Render extension must be an object.');
  RENDER_EXTENSIONS.set(id, ext);
}

export function unregisterRenderExtension(id) {
  RENDER_EXTENSIONS.delete(id);
}
const kitLine = (record) => {
  const label = kitLabel(record.kitWork);
  return label ? `Component kit · ${label}\n\nRevision digest · \`${record.kitWork.digest}\`` : '';
};
// ---------- the template syntax ----------

const SECTION_LINE = /^[ \t]*(\{\{\s*[#^/]\s*[\w.]+\s*\}\})[ \t]*\r?\n/gm;
const TAG = /\{\{\s*([#^/]?)\s*([\w.]+)\s*\}\}/g;

function parse(template) {
  const text = template.replace(/\r\n/g, '\n').replace(SECTION_LINE, '$1');
  const stack = [{ children: [] }];
  let from = 0;
  for (const match of text.matchAll(TAG)) {
    const [tag, mark, name] = match;
    const top = stack.at(-1);
    top.children.push(text.slice(from, match.index));
    from = match.index + tag.length;
    if (mark === '/') {
      if (top.name !== name) throw new Error(`Template: {{/${name}}} closes nothing that is open.`);
      stack.pop();
    } else {
      const node = { mark, name, children: [] };
      top.children.push(node);
      if (mark) stack.push(node);
    }
  }
  if (stack.length > 1) throw new Error(`Template: {{#${stack.at(-1).name}}} is never closed.`);
  stack[0].children.push(text.slice(from));
  return stack[0].children;
}

// `.` is the item of the section being repeated.
function lookup(scopes, name) {
  if (name === '.') return scopes.at(-1);
  const [first, ...rest] = name.split('.');
  const scope = scopes.findLast((s) => Object.hasOwn(s, first));
  return rest.reduce((value, key) => value?.[key], scope?.[first]);
}

function print(nodes, scopes) {
  return nodes.map((node) => {
    if (typeof node === 'string') return node;
    const value = lookup(scopes, node.name);
    if (!node.mark) return String(value ?? '');
    const empty = !value || (Array.isArray(value) && !value.length);
    if (node.mark === '^') return empty ? print(node.children, scopes) : '';
    if (empty) return '';
    return [value].flat().map((item) => print(node.children, [...scopes, item])).join('');
  }).join('');
}

/** Fills a template: {{value}}, {{#section}} ... {{/section}}, {{^empty}} ... {{/empty}}. */
export const fill = (template, context) => print(parse(template), [context]);

// ---------- a template that prints raw records ----------

const SENTENCES = ['given', 'when', 'then', 'givenClause', 'whenClause', 'thenClause'];
const CHOSEN = ['choice', 'cost', 'range', 'reason', 'tradeoff', 'setAside', 'by', 'on', 'fullName', 'note'];
const COMMENT = ['author', 'on', 'text', 'outcome', 'backers'];

/**
 * The text fields of one item of every list a template can repeat, as contextOf passes them, the likeliest one to
 * name first. `states` is the list inside a scenario. guidance/stages/setup.md lists the same.
 */
export const LIST_FIELDS = {
  ready: ['label', 'detail', 'mark'],
  failing: ['label', 'detail', 'id'],
  background: ['question', 'answer', 'how'],
  scenarios: ['title', 'n', ...SENTENCES, ...CHOSEN, 'id'],
  byConvention: ['title', 'n', ...SENTENCES, 'source', 'cost', 'range', 'fullName', 'id'],
  slice2: ['title', 'n', ...SENTENCES, ...CHOSEN, 'why', 'id'],
  open: ['title', 'slice', 'choices'],
  outOfScope: ['name', 'why'],
  screens: ['name', 'route', 'states'],
  parts: ['name', 'id', 'builtWith', 'footing'],
  settled: ['text', 'source', 'footing'],
  comments: COMMENT,
  openComments: COMMENT,
  signoffs: ['option', 'flag', 'by'],
  exceptions: ['by', 'why'],
  assumptions: ['text'],
  states: ['state', 'text'],
};

const ROOT_VALUES = ['title', 'summary', 'size', 'sliceNumber', 'nextSlice', 'sliceCount', 'readyResult', 'handoff', 'measure', 'actor'];
const WITH_STATES = ['scenarios', 'byConvention', 'slice2'];

// The shape of contextOf, as far as it matters here: what is text, what is a record and what is a list of records.
const recordOf = (fields, more = {}) => ({ fields: { ...Object.fromEntries(fields.map((f) => [f, 'text'])), ...more } });
const listOf = (name, more) => ({ list: name, ...recordOf(LIST_FIELDS[name], more) });
const ROOT_LISTS = Object.keys(LIST_FIELDS).filter((name) => name !== 'states');
const flagOf = (name) => `has${name[0].toUpperCase()}${name.slice(1)}`;
const SHAPE = recordOf([...ROOT_VALUES, 'footing', ...ROOT_LISTS.map(flagOf)], {
  ...Object.fromEntries(ROOT_LISTS.map((name) => [name, listOf(name, WITH_STATES.includes(name) ? { states: listOf('states') } : {})])),
  words: recordOf(['slice', 'Slice', 'order', 'Order']),
});

// `lookup`, on shapes instead of values. `scopes` holds records and text, as print's holds items.
function shapeAt(scopes, name) {
  if (name === '.') return scopes.at(-1);
  const [first, ...rest] = name.split('.');
  const scope = scopes.findLast((s) => Object.hasOwn(s.fields ?? {}, first));
  return rest.reduce((shape, key) => shape?.fields?.[key], scope?.fields[first]);
}

const choiceOf = (fields) => {
  const all = fields.map((f) => `{{${f}}}`);
  return all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} or ${all.at(-1)}`;
};

/** Why the spec a template writes would hold "[object Object]", naming the lists and their fields, or null. */
export function printsObjects(template) {
  let tree;
  try {
    tree = parse(String(template));
  } catch {
    return null; // `fill` says what is wrong with the tags
  }
  const found = new Map(); // the tag and where it stands → the sentence about it
  const fault = (shape, tag, within) => {
    if (shape === SHAPE) return `{{.}} outside every list is the whole record. Name a value there instead: ${choiceOf(ROOT_VALUES)}.`;
    if (tag === '.' && shape.list) return `{{.}} inside ${within} is a whole item. Name a field there instead: ${choiceOf(LIST_FIELDS[shape.list])}.`;
    if (shape.list) return `{{${tag}}} is a list. Repeat it from {{#${tag}}} to {{/${tag}}} and name a field there: ${choiceOf(LIST_FIELDS[shape.list])}.`;
    const record = tag === '.' ? within : tag;
    return `{{${tag}}} is a record. Name a field of it instead: ${choiceOf(Object.keys(shape.fields).map((f) => `${record}.${f}`))}.`;
  };
  const walk = (nodes, scopes, within) => {
    for (const node of nodes) {
      if (typeof node === 'string') continue;
      const shape = shapeAt(scopes, node.name);
      if (node.mark === '^') walk(node.children, scopes, within);
      else if (node.mark === '#') {
        // A section of a name that does not exist is never printed.
        if (shape) walk(node.children, [...scopes, shape], node.name === '.' ? within : node.name);
      } else if (shape?.fields) found.set(`${node.name} ${within}`, fault(shape, node.name, within));
    }
  };
  walk(tree, [SHAPE], null);
  return found.size ? `The spec would print “[object Object]”. ${[...found.values()].join(' ')}` : null;
}

const tidy = (text) => `${text.replace(/\n{3,}/g, '\n\n').trim()}\n`;

// ---------- what the outputs say ----------

const oneLine = (text) => String(text).replace(/\s+/g, ' ').trim();

/**
 * Words a person wrote (an answer in own words, a note), on one line and printed literally in Markdown: no emphasis,
 * code, links, tables or HTML. Each such character is escaped with a backslash, which Markdown prints as the character.
 */
export const literal = (text) => oneLine(text)
  .replace(/[\\`*_[\]<>|~]/g, '\\$&')
  .replace(/&(?=#?[a-z0-9]+;)/gi, '\\&')
  .replace(/^[#>+=-]/, '\\$&')
  .replace(/^(\d+)([.)])/, '$1\\$2');
// While a Markdown output is filled, a person's words are marked (`marked`); `printWords` then prints them as they
// are inside a code fence, where Markdown is not read, and `literal` everywhere else. JSON outputs never mark them.
// `screen` is for the web Spec, which reads escapes, and inline marks too, in the Gherkin blocks it shows
// (web/js/layout/markdown.js, fenceBlock): there the words are escaped inside those fences as well.
const OPEN = '\uE000';
const CLOSE = '\uE001';
const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([\w-]*)/;
const marked = (text) => `${OPEN}${oneLine(text).replace(/[\uE000\uE001]/g, '')}${CLOSE}`;
function printWords(markdown, { screen = false } = {}) {
  const lines = markdown.split('\n');
  let fence = null;
  let raw = true;
  return lines.map((line, i) => {
    const inside = fence && raw;
    const open = FENCE.exec(line);
    if (open && !fence) {
      fence = open[1][0];
      raw = !screen || gherkinFence(open[2], lines, i + 1, fence);
    } else if (open && open[1][0] === fence) fence = null;
    return line.replace(/\uE000([^\uE001]*)\uE001/g, (_, text) => (inside ? text : literal(text)));
  }).join('\n');
}
// As the web Spec tells a Gherkin block (fenceBlock): its language says so, or it has none and a line starts "Given".
// True when the block is printed as written.
function gherkinFence(lang, lines, from, mark) {
  if (/gherkin|feature/i.test(lang)) return false;
  if (lang) return true;
  const end = lines.findIndex((l, i) => i >= from && l.trim().startsWith(mark));
  return !lines.slice(from, end < 0 ? undefined : end).some((l) => /^\s*Given\b/.test(l));
}
const STARTERS = /^(A|An|The|They|Their|There|It|No|Each|Every|One|Two|Some|Someone|All|Only|Nothing|Today)\b/;
// A sentence made ready to sit inside another one: no final period, and a small first letter
// when it opens with an ordinary word rather than a name.
const clause = (text) => {
  const bare = oneLine(text).replace(/\.$/, '');
  return STARTERS.test(bare) ? bare.charAt(0).toLowerCase() + bare.slice(1) : bare;
};
const day = (at) => /^\d{4}-\d\d-\d\d/.exec(at)?.[0] ?? at;
const amount = (n, unit) => (isAgentTime(unit) ? formatMinutes(n, { about: true }) : `${n} ${n === 1 ? unit.replace(/s$/, '') : unit}`);
const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const names = (list) => list.map((x) => x.name).join(', ') || 'nothing';

function wordsOf(project) {
  const own = project.playbook?.words ?? {};
  const slice = own.slice ?? 'slice';
  const order = own['work order'] ?? 'work order';
  return { slice, Slice: capitalize(slice), order, Order: capitalize(order) };
}

const summaryOf = (record) => oneLine(record.brief.text.split('\n').find((l) => l.trim() && !l.startsWith('#'))?.replace(/^[-*] /, '') ?? record.title);

const decisionOf = (record, id) => allDecisions(record).find((d) => d.id === id);
const optionOf = (record, decisionId, optionId) => decisionOf(record, decisionId).options.find((o) => o.id === optionId);

// An answer in own words is the person's: printed as written, never made into a clause. `mark` prints a person's words.
const sentences = (scenario, mark = oneLine) => ({
  given: oneLine(scenario.given),
  when: oneLine(scenario.when),
  then: scenario.own ? mark(scenario.then) : oneLine(scenario.then),
  givenClause: clause(scenario.given),
  whenClause: clause(scenario.when),
  thenClause: scenario.own ? mark(scenario.then) : clause(scenario.then),
});
/** An option's name: the name of an answer in own words is the person's words. */
const nameOf = (option, mark = oneLine) => (option.own ? mark(option.name) : option.name);

const priced = (project, { cost }) => {
  const unit = project.unit ?? 'days';
  if (isAgentTime(unit)) {
    const label = formatOptionSize(cost.size);
    return {
      cost: cost.size ? `${label} (${formatMinutes(cost.n)})` : formatMinutes(cost.n),
      range: cost.lo === cost.hi ? 'firm' : formatMinutesRange(cost),
    };
  }
  return {
    cost: amount(cost.n, unit),
    range: cost.lo === cost.hi ? 'firm' : `${cost.lo} to ${cost.hi}`,
  };
};

const isByConvention = (scenario) => scenario.kind === 'settled';

// A scenario by convention has a source where a decided one has a choice.
const conventionView = (project, scenario, n) => ({
  n,
  id: scenario.id,
  title: oneLine(scenario.title).replace(/\.$/, ''),
  system: false,
  standIn: false,
  fullName: '',
  ...sentences(scenario),
  ...priced(project, scenario),
  source: scenario.source,
  states: [],
});

function scenarioView(record, project, scenario, n, mark = oneLine) {
  if (isByConvention(scenario)) return conventionView(project, scenario, n);
  const decision = decisionOf(record, scenario.id);
  const option = optionOf(record, scenario.id, scenario.option);
  const choice = record.choices[scenario.id];
  const full = scenario.standIn ? optionOf(record, scenario.id, scenario.standIn) : null;
  return {
    n,
    id: scenario.id,
    title: decision.title,
    system: decision.kind === 'system',
    standIn: Boolean(full),
    fullName: full?.name ?? '',
    ...sentences(scenario, mark),
    choice: option.own ? 'an answer in their own words' : option.name,
    ...priced(project, scenario),
    ...(option.own && !scenario.cost.by ? { range: option.estimated ? `estimated by an agent${scenario.cost.lo === scenario.cost.hi ? '' : `, ${priced(project, scenario).range}`}` : 'not estimated yet' } : {}),
    reason: decision.proposed === option.id ? oneLine(decision.reason) : '',
    tradeoff: oneLine(option.own && !option.estimated ? 'Not estimated yet.' : option.tradeoff),
    note: scenario.note ? mark(scenario.note) : '',
    setAside: names(decision.options.filter((o) => o.id !== option.id && o.id !== scenario.standIn).map((o) => ({ name: nameOf(o, mark) }))),
    by: choice?.by ?? '',
    on: choice ? day(choice.at) : '',
    states: scenario.states.map((s) => ({ state: capitalize(s.s), text: oneLine(s.text), ...(s.how === 'na' ? { na: true } : {}) })),
  };
}

/** Why an option decided against is not built. One the chosen option builds on is in the chosen one: the reader is told, so "do not build" is not read as "leave its part out". */
function against(decision, chosenId, option) {
  const chosen = decision.options.find((o) => o.id === chosenId);
  return chosen && standsOn(decision, chosen, option) ? `the chosen “${chosen.name}” builds on it` : '';
}

function outOfScopeList(record, project, now, later, mark = oneLine) {
  const deferred = [];
  const refused = [];
  for (const s of now) {
    const decision = decisionOf(record, s.id);
    for (const o of decision.options.filter((x) => x.id !== s.option)) {
      const further = against(decision, s.option, o);
      if (o.id === s.standIn) deferred.push({ name: nameOf(o, mark), why: `waits in ${wordsOf(project).slice} ${sliceNumber(record) + 1}` });
      else refused.push({ name: nameOf(o, mark), why: `decided against, ${decision.title.toLowerCase()}${further ? ` (${further})` : ''}` });
    }
  }
  for (const s of later.filter((x) => !now.some((y) => y.id === x.id))) {
    deferred.push({ name: optionOf(record, s.id, s.option).name, why: `waits in ${wordsOf(project).slice} ${sliceNumber(record) + 1}` });
  }
  const inForce = effects(record);
  const dropped = inForce.filter((e) => e.t === 'drops' && decisionOf(record, e.d))
    .map((e) => ({ name: decisionOf(record, e.d).title, why: `not needed: ${e.why}` }));
  const targets = excludedTargets(record, project, effects).map((t) => ({ name: deviceName(t.id), why: 'not a target of this feature' }));
  return [...deferred, ...refused, ...dropped, ...targets];
}

const FACT_STATE = {
  confirmed: (e) => `confirmed by ${e.by}, ${day(e.at)}`,
  assumed: (e) => (e?.origin === 'deferred' && e.by ? `assumed (deferred by ${e.by}), not yet confirmed` : 'assumed, not yet confirmed'),
  asked: () => 'waiting for engineering to price it',
};

const background = (record, project) => allFacts(record).map((fact) => {
  const entry = record.facts[fact.id];
  // The devices the feature ships to, whether a person picked them or an answer narrowed them.
  const shipped = fact.kind === 'platforms' && project?.targets?.length
    ? featureTargets(record, project, effects).map((t) => deviceName(t.id)).join(', ')
    : null;
  return {
    question: fact.q,
    answer: shipped || (fact.answers.find((a) => a.id === entry?.answer)?.label ?? 'Not answered'),
    how: entry ? FACT_STATE[entry.state](entry) : `proposed: ${shipped || fact.answers.find((a) => a.id === fact.proposed).label}`,
  };
});

// The plain rules. A settled line with a `then` is behavior and is listed with the scenarios.
function settledList(record) {
  const { research, decisions, ground } = record.stage;
  const built = conventionLines(record);
  const lines = [
    ...(research?.settled ?? []).filter((l) => !built.some((b) => b.id === l.id)),
    ...(decisions?.settled ?? []).filter((l) => !l.then),
    ...(ground?.conventions ?? []).map((c) => ({ ...c, source: c.ref ?? 'the project' })),
  ].map((l) => ({ text: oneLine(l.text), source: sourceWords(record, l.source), footing: l.footing }));
  // Engineering's corrections to a rule, in the order they were made. A removed rule is gone.
  for (const c of (record.corrections ?? []).filter((x) => x.field === 'rule')) {
    const at = lines.findIndex((l) => l.text === oneLine(c.before));
    if (at >= 0 && c.after) lines[at] = { ...lines[at], text: oneLine(c.after) };
    else if (at >= 0) lines.splice(at, 1);
  }
  return lines.filter((l, i) => lines.findIndex((x) => x.text === l.text) === i);
}

const counted = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// What the spec asks engineering to confirm. Once the screens are drawn, each part stands in the parts table with
// its footing, and each rule where the conventions are listed with its own: those are counted here, not repeated.
function confirmList(record) {
  const all = assumptions(record);
  const drawn = Boolean(record.stage.layout);
  // One that changes the build, or that an owner decided, is always listed in full with its decision (PL-219).
  const repeated = (a) => !a.changesBuild && !a.call && (a.kind === 'convention' || a.kind === 'settled' || (drawn && a.kind === 'component'));
  const lines = all.filter((a) => !repeated(a)).map((a) => ({ text: oneLine(assumptionWords(a)) }));
  const parts = drawn ? record.stage.layout.parts.filter((p) => p.footing === 'assumed').length : 0;
  const rules = all.filter((a) => repeated(a) && (a.kind === 'convention' || a.kind === 'settled')).length;
  if (parts) lines.push({ text: `${counted(parts, 'part')} marked assumed in the parts table: the component is named from the platform's defaults, not read from this repository.` });
  if (rules) lines.push({ text: `${counted(rules, 'rule')} marked assumed where the conventions are listed: general practice, not stated by this project.` });
  return lines;
}

function commentList(record, state) {
  return record.comments.filter((c) => c.state === state).map((c) => ({
    author: c.author,
    on: aboutWords(record, c),
    text: oneLine(c.text),
    outcome: c.outcome === 'keep' ? 'kept as it is' : c.versions.find((v) => v.id === c.outcome)?.name ?? '',
    backers: [c.backedBy.product, c.backedBy.engineering].filter(Boolean).join(' and '),
  }));
}

function handoffLine(record) {
  const { handoff } = record;
  if (!handoff) return '';
  const accepted = handoff.accepted ? ` Accepted by ${handoff.accepted.by} on ${day(handoff.accepted.at)}.` : '';
  return `Handed off by ${handoff.by} on ${day(handoff.at)}, spec version ${handoff.version}.${accepted}`;
}

/** The exception slice 1 relies on: only when it is over the allowance, and one covers by how much. */
const allowedOver = (record, size) => (size.over ? exceptionFor(record, size.over) : undefined);

function sizeLine(record, size) {
  if (isAgentTime(size.unit)) {
    const tok = size.sizing?.tokens ? ` (${formatTokenRange(size.sizing.tokens)})` : '';
    if (size.allowance === null) return `${formatMinutes(size.slice1, { about: true })}${tok}`;
    const allowed = allowedOver(record, size);
    const why = allowed ? `, over the limit with an exception from ${allowed.by} (engineering): ${oneLine(allowed.why).replace(/\.$/, '')}` : '';
    return `${formatMinutes(size.slice1, { about: true })}${tok} of ${formatMinutes(size.allowance)}${why}`;
  }
  if (size.allowance === null) return amount(size.slice1, size.unit);
  const allowed = allowedOver(record, size);
  const why = allowed ? `, over the limit with an exception from ${allowed.by} (engineering): ${oneLine(allowed.why).replace(/\.$/, '')}` : '';
  return `${size.slice1} of ${amount(size.allowance, size.unit)}${why}`;
}

// A sheet, alert or dialog over another screen is the same in a wide state, but what is beneath it is not.
function stateList(screen, screens, allowed) {
  const states = allowed ? screen.states.filter((x) => allowed.has(`${x.target}/${x.state}`)) : screen.states;
  const listed = states.map((x) => {
    const here = `${x.target}/${x.state}`;
    if (!x.same_as) return here;
    const drawn = screen.states.find((s) => s.screen && `${s.target}/${s.state}` === x.same_as)?.screen;
    if (!drawn?.over) return `${here} as ${x.same_as}`;
    const moment = [drawn.sheet && 'sheet', drawn.alert && (drawn.alert.style === 'dialog' ? 'dialog' : 'alert')].filter(Boolean).join(' and ');
    const beneath = screens.find((s) => s.id === drawn.over)?.name ?? drawn.over;
    return `${here}: the same ${moment} as ${x.same_as}, over ${beneath} as drawn for ${here}`;
  });
  return listed.join(listed.some((text) => text.includes(',')) ? '; ' : ', ');
}

/** Everything a template can name. */
export function contextOf(record, project = {}, opts = {}) {
  project = settingsForSlice(record, project, opts);
  // A Markdown output marks a person's words (`marked`) and prints them with printWords; JSON gets them as written.
  const mark = opts.markdown ? marked : oneLine;
  const now = scenarios(record, 1);
  const decided = now.filter((s) => !isByConvention(s));
  const later = scenarios(record, 2);
  const size = totals(record, project, opts);
  const check = readyCheck(record, project, opts);
  const words = wordsOf(project);
  // The slice is numbered by round: slice 2 after one round, with what waits in slice 3 (`slice2` lists it).
  const n = sliceNumber(record);
  const layout = shippedLayout(record, project);
  const lists = {
    ready: check.map((l) => ({ mark: l.pass ? 'x' : ' ', label: l.label, detail: l.detail })),
    background: background(record, project),
    scenarios: decided.map((s, i) => scenarioView(record, project, s, i + 1, mark)),
    byConvention: now.filter(isByConvention).map((s, i) => conventionView(project, s, decided.length + i + 1)),
    slice2: later.map((s, i) => ({
      ...scenarioView(record, project, s, i + 1, mark),
      why: now.some((x) => x.id === s.id) ? 'the full version of a stand-in' : `moved out of ${words.slice} ${n}`,
    })),
    open: [1, 2].flatMap((slice) => slicePath(record, slice)
      .filter((d) => !record.choices[d.id])
      .map((d) => ({ title: d.title, slice: n + slice - 1, choices: names(d.options) })))
      .filter((o, i, all) => all.findIndex((x) => x.title === o.title) === i),
    outOfScope: outOfScopeList(record, project, decided, later, mark),
    screens: (layout?.screens ?? []).map((s) => {
      const enabled = project?.targets?.length ? new Set(targetStates(record, project).map((x) => `${x.target}/${x.state}`)) : null;
      return { name: s.name, route: s.route, states: stateList(s, layout.screens, enabled) };
    }),
    parts: (layout?.parts ?? []).map((p) => ({ name: p.name, id: p.id, builtWith: partBinding(record, p,
      layout.screens.flatMap((screen) => screen.states.flatMap(({ target, screen: wire, same_as }) => {
        const drawing = wire ?? screen.states.find((pose) => `${pose.target}/${pose.state}` === same_as)?.screen;
        return drawing && wirePartIds(drawing).includes(p.id) ? [target] : [];
      }))), footing: p.footing })),
    settled: settledList(record),
    comments: commentList(record, 'settled'),
    openComments: commentList(record, 'open'),
    signoffs: record.signoffs
      .filter((s) => now.some((x) => x.id === s.decision && x.option === s.option))
      .map((s) => ({ option: optionOf(record, s.decision, s.option).name, flag: s.flag, by: s.by })),
    exceptions: sliceExceptions(record).map((x) => ({ by: x.by, why: oneLine(x.why) })),
    assumptions: confirmList(record),
  };
  const flags = Object.fromEntries(Object.entries(lists).map(([name, list]) => [`has${capitalize(name)}`, list.length > 0]));
  const base = {
    ...lists,
    ...flags,
    words,
    title: record.title,
    summary: summaryOf(record),
    footing: footingLine(record),
    sliceNumber: n,
    nextSlice: n + 1,
    sliceCount: later.length ? n + 1 : n,
    size: sizeLine(record, size),
    readyResult: check.every((l) => l.pass) ? 'passed' : 'not passed',
    failing: check.filter((l) => !l.pass),
    handoff: handoffLine(record),
    measure: measure(record),
    actor: actor(record),
  };
  for (const ext of RENDER_EXTENSIONS.values()) {
    if (typeof ext.context === 'function') Object.assign(base, ext.context(record, project, base, opts) ?? {});
  }
  return base;
}

// ---------- spec ----------

// A team's own template arrives as `project.templateText`: the server reads it from `.playout/<template>`.
function templateOf(project) {
  const name = project.playbook?.template ?? 'gwt';
  if (Object.hasOwn(BUILT_IN, name)) return BUILT_IN[name];
  const missing = templateMissing(project);
  if (missing) throw new Error(missing);
  return project.templateText;
}

const uses = (template, name) => new RegExp(`\\{\\{\\s*[#^]?\\s*${name}\\b`).test(template);

// What the product guarantees, appended when a team's template has no place for it.
function guarantees(template, body, context) {
  const said = (s) => ['given', 'when', 'then'].every((k) => body.includes(s[k]) || body.includes(s[`${k}Clause`]));
  const unsaid = context.scenarios.filter((s) => !said(s));
  const blocks = [
    [unsaid.length, shared.asDecided, { ...context, scenarios: unsaid }],
    [!uses(template, 'byConvention'), shared.asByConvention],
    [!uses(template, 'size') || !uses(template, 'readyResult'), shared.status],
    [!uses(template, 'setAside') || !uses(template, 'by'), shared.decisionRecord],
    [!uses(template, 'outOfScope'), shared.outOfScope],
    [!uses(template, 'open'), shared.notDecided],
    [!uses(template, 'settled'), shared.settled],
    [!uses(template, 'builtWith') && context.parts.some((part) => part.builtWith),
      '## Component names\n{{#parts}}{{#builtWith}}- {{name}} ({{builtWith}})\n{{/builtWith}}{{/parts}}'],
    [!body.includes('For engineering to confirm'), shared.confirm],
  ];
  return blocks.filter(([missing]) => missing).map(([, block, own]) => fill(block, own ?? context));
}

function conceptSpec(record, context, project) {
  const first = targetStates(record, project)[0];
  const pose = first ? `${first.target}/${first.state}` : record.brief.concept.primary;
  const current = conceptLayoutCurrent(record, project);
  const scenario = (item) => [
    `### ${item.n}. ${item.title}`, '',
    `Given ${item.givenClause}`,
    `When ${item.whenClause}`,
    `Then ${item.thenClause}`,
    ...item.states.map(({ state, text }) => `- ${state}: ${text}`),
    '',
  ];
  const lines = [
    context.footing, '', `# ${record.title}`, '', `Concept revision ${specVersion(record, project)} · First pose ${pose}`, '', context.summary, '',
    ...section('Background', bullets(context.background.map(({ question, answer }) => `${question} ${answer}`))),
    '## Scenarios', '', ...[...context.scenarios, ...context.byConvention].flatMap(scenario),
    ...section('Screens', current ? bullets(context.screens.map(({ name, route, states }) => `${name} (${route}) · ${states}`))
      : record.stage.layout ? ['The saved layout is from an earlier revision.'] : []),
    ...(current ? section('Scroll and motion', bullets(behaviorLines(record.stage.layout))) : []),
    ...visualSection(record),
    ...section('Notes', bullets(notesOf(record).map((note) => noteLine(record, note)))),
    ...section('Open decisions', bullets(context.open.map(({ title, choices }) => `${title} · ${choices}`))),
    ...section('Assumptions to validate', bullets([...new Set(assumptions(record).map((a) => oneLine(assumptionWords(a))))])),
    ...researchSources(record),
  ];
  return tidy(lines.join('\n'));
}

/** The accepted visual direction's tokens, for every target, as the build agent follows them. Empty until one is accepted. */
export function visualLines(record) {
  const option = approvedVisual(record);
  if (!option) return [];
  const skills = record.visual.skills.filter((x) => option.skills.includes(x.id)).map((x) => x.name);
  const { type, spacing, radius, color, shadow } = option.tokens;
  const pairs = (list) => list.map((x) => `${x.name} ${x.value}`).join(', ');
  return [
    `Accepted direction: ${option.name}. ${oneLine(option.summary)} Drawn from ${skills.join(', ')}.`,
    'Sizes are in points: pt on Apple platforms, dp on Android, CSS px on the web. Build with these tokens. The wireframes stay plain.',
    '',
    ...bullets([
      ...type.map((t) => `Type ${t.role}: ${t.size} pt, weight ${t.weight}, line ${t.line}. ${t.font.map((f) => `${deviceName(f.target)}: ${f.family}`).join('. ')}.`),
      `Spacing: ${pairs(spacing)}`,
      `Radius: ${pairs(radius)}`,
      `Color: ${pairs(color)}`,
      ...shadow.map((x) => `Shadow ${x.name}: x ${x.x}, y ${x.y}, blur ${x.blur}, ${x.color} at ${x.opacity} opacity`),
    ]),
  ];
}

const visualSection = (record) => section('Visual direction', visualLines(record));

function existingScreenEvidence(record, screens, { showGaps = false } = {}) {
  const ground = record.stage.ground;
  const rows = (screens ?? []).flatMap((screen) => screen.states.flatMap((pose) => {
    const { source, available } = evidenceForPose(ground, pose);
    const where = `**${screen.name} · ${pose.target}/${pose.state}**`;
    if (!source) return available && showGaps ? [`${where}. No existing screen linked.`] : [];
    return [[
      where + '.',
      `Existing: ${source.name} (${source.footing}).`,
      source.shell ? shellLabel(source.shell) + '.' : '',
      oneLine(source.layout),
      source.ref ? `Source: ${oneLine(source.ref)}.` : '',
      pose.shell_change ? `Proposed: ${oneLine(pose.shell_change)}` : '',
    ].filter(Boolean).join(' ')];
  }));
  return section('Existing screen evidence', bullets(rows));
}

function researchSources(record) {
  const findings = (record.stage.research?.findings ?? []).filter(({ footing }) => footing === 'read');
  const lines = findings.flatMap(({ claim, sources }) => {
    const links = sources.flatMap(({ title, ref }) => {
      const url = webReference(ref);
      if (!url) return [];
      const href = /[()]/.test(url) ? `<${url}>` : url;
      return [`[${oneLine(title).replace(/[\[\]]/g, '')}](${href})`];
    });
    return links.length ? [`${oneLine(claim)} ${links.join(' · ')}`] : [];
  });
  return section('Research sources', bullets(lines));
}

/** Markdown, in the project's template: 'gwt', 'ears', 'story', 'checklist' or its own file. opts.screen: for the web Spec. */
export function renderSpec(record, project = {}, opts = {}) {
  project = settingsForSlice(record, project, opts);
  const context = contextOf(record, project, { ...opts, markdown: true });
  const print = (markdown) => printWords(markdown, { screen: opts.screen });
  if (record.brief?.concept) return print(conceptSpec(record, context, project));
  const extraBlocks = [...RENDER_EXTENSIONS.values()]
    .flatMap((ext) => (typeof ext.specBlocks === 'function' ? [ext.specBlocks(record, project, context, opts)].flat() : []))
    .filter(Boolean);
  const template = templateOf(project);
  const body = fill(template, context);
  return print(tidy([context.footing, kitLine(record), body, ...guarantees(template, body, context), visualSection(record).join('\n'), ...extraBlocks, existingScreenEvidence(record, shippedLayout(record, project)?.screens, { showGaps: true }).join('\n'), studioOutput(record, project).join('\n'), researchSources(record).join('\n'), changesBlock(record)].filter(Boolean).join('\n\n')));
}

// Every correction since the slice was planned, newest first: the two versions, what changed, why and who asked.
function changesBlock(record) {
  const list = record.corrections ?? [];
  if (!list.length) return '';
  const where = (c) => (c.field === 'rule' ? 'Project rule' : `Work order ${c.order}`);
  return ['## Changes', '', ...list.slice().reverse().map((c) => {
    const reporter = record.reports?.[c.report]?.report?.by;
    const asked = c.report ? ` Reported from a build${reporter ? ` by ${reporter}` : ''}.` : '';
    return `- Version ${c.to}, from ${c.from}, ${day(c.at)}. ${where(c)}: ${changeWords(c)} Corrected by ${c.by}.${asked}`;
  })].join('\n');
}

// ---------- .feature ----------

const commented = (heading, lines) => (lines.length ? ['', `# ${heading}`, ...lines.map((l) => `# - ${l}`)] : []);

export function renderFeature(record, project = {}, opts = {}) {
  project = settingsForSlice(record, project, opts);
  const c = contextOf(record, project, opts);
  const lines = [
    `# ${c.footing}`,
    ...(kitLabel(record.kitWork) ? [`# Component kit · ${kitLabel(record.kitWork)} · ${record.kitWork.digest}`] : []),
    record.brief?.concept ? `# Concept revision ${specVersion(record, project)}`
      : `# ${c.title}, ${c.words.slice} ${c.sliceNumber} of ${c.sliceCount}. ${c.size}. Ready check: ${c.readyResult}.`,
    ...c.background.map((b) => `# Background: ${b.question} ${b.answer} (${b.how})`),
    ...(c.measure ? [`# Works if: ${c.measure}`] : []),
    `Feature: ${c.title}`,
    `  ${c.summary}`,
  ];
  const scenario = (s, tags, notes = []) => lines.push('', ...(tags.length ? [`  ${tags.join(' ')}`] : []), `  Scenario: ${s.title}`,
    ...notes.map((note) => `    # ${note}`), `    Given ${s.givenClause}`, `    When ${s.whenClause}`, `    Then ${s.thenClause}`);
  // Under its title, a scenario says what is still open about it.
  const asked = record.comments.filter((x) => x.state === 'open').map((x) => ({
    about: commentSubjects(record, x),
    note: `Open comment from ${x.author}${x.pin ? `, at “${x.pin.label}”` : ''}: ${oneLine(x.text)}`,
  }));
  const open = (s) => asked.filter((x) => x.about.includes(s.id)).map((x) => x.note);
  for (const s of c.scenarios) scenario(s, [s.system && '@system', s.standIn && '@stand-in'].filter(Boolean), open(s));
  if (c.byConvention.length) lines.push('', '  # Scenarios by convention. Nobody has to decide these.');
  for (const s of c.byConvention) scenario(s, ['@convention'], [`By convention: ${s.source}`, ...open(s)]);
  lines.push(...commented('Out of scope. Do not build.', c.outOfScope.map((o) => `${o.name}: ${o.why}`)));
  lines.push(...commented('Not decided', c.open.map((o) => o.title)));
  lines.push(...commented('Notes', notesOf(record).map((note) => oneLine(noteLine(record, note)))));
  lines.push('', '# For engineering to confirm', ...(c.assumptions.length ? c.assumptions.map((a) => `# - ${a.text}`) : ['# Nothing is assumed.']));
  return `${lines.join('\n')}\n`;
}

// ---------- work orders ----------

const section = (heading, lines) => (lines.length ? [`## ${heading}`, '', ...lines, ''] : []);

function studioOutput(record, project, order, { lean = false } = {}) {
  const layout = record.stage.layout;
  if (!layout) return [];
  const { studio } = layout;
  const screens = layout.screens.filter((screen) => !order || order.screens.includes(screen.id));
  const parts = layout.parts.filter((part) => !order || order.parts.includes(part.id));
  const edits = (studio?.edits ?? []).filter((edit) => screens.some((screen) => screen.id === edit.screen));
  const lines = edits.map((edit) => `${screens.find((screen) => screen.id === edit.screen).name}: ${describeEdit(edit, layout.parts)}${lean ? '' : ` (${edit.by})`}`);
  const report = studio?.check;
  if (!order && report) {
    lines.unshift(report.error ? 'Browser layout check did not finish.' : `Browser layout check measured ${report.states} states. ${report.issues.length} open issues.${report.undrawn?.length ? ` Not measured because not drawn yet: ${report.undrawn.join(', ')}.` : ''}`);
    for (const item of report.issues) lines.push(`${screens.find((screen) => screen.id === item.screen)?.name ?? item.screen} · ${item.target}/${item.state} · ${layout.parts.find((part) => part.id === item.part)?.name ?? item.part}: ${item.detail}`);
  }
  // People no longer pick components: the library is the agents' tool, so old picks are not written into the spec.
  const library = screens.flatMap((screen) => screenComponents(layout, screen).map((id) => `${screen.name}: ${componentLine(record, screen, id)}`));
  // A lean order names the picked components on its screens line.
  return [...section('Layout adjustments', bullets(lines)), ...section('Scroll and motion', bullets(behaviorLines(layout, screens))),
    ...(lean ? [] : section('Screen components', bullets(library)))];
}
const bullets = (items) => items.map((item) => `- ${item}`);

// PL-195: how parts move as the person scrolls, once per screen and part, with its trigger and its start and end
// states. A behavior drawn in only some poses names them. A collapsing part drawn taller than its stated height
// collapses from the height the browser layout check measured (PL-207), and the spec says that distance.
export function behaviorLines(layout, screens = layout?.screens ?? []) {
  if (!layout) return [];
  const nameOf = (id) => layout.parts?.find((p) => p.id === id)?.name ?? ({ nav: 'Navigation bar', tabs: 'Tab bar' })[id] ?? libraryComponent(id)?.title ?? id;
  const measured = layout.studio?.check?.drawn ?? [];
  const drawnAt = (screen, pose, b) => measured.find((m) => m.screen === screen.id && m.target === pose.target && m.state === pose.state && m.part === b.part)?.height;
  return screens.flatMap((screen) => {
    const drawn = screen.states.filter((pose) => pose.screen);
    const said = new Map();
    for (const pose of drawn) {
      for (const stated of behaviorsOf(pose.screen)) {
        const tall = stated.kind === 'collapse-on-scroll' ? drawnAt(screen, pose, stated) : undefined;
        const b = tall > stated.from ? { ...stated, drawn: tall } : stated;
        const line = behaviorSentence(b, nameOf(b.part));
        if (!said.has(line)) said.set(line, []);
        said.get(line).push(`${pose.target}/${pose.state}`);
      }
    }
    return [...said].map(([line, poses]) => `${screen.name}. ${line}${poses.length < drawn.length ? ` Drawn in ${poses.join(', ')}.` : ''}`);
  });
}
const confirmSection = (c) => section('For engineering to confirm', c.assumptions.length ? bullets(c.assumptions.map((a) => a.text)) : ['Nothing is assumed.']);

/** Every work order with what the plan works out about it. */
function ordersOf(record, project) {
  const orders = planOrders(record);
  const plan = schedule(orders, { inflight: project.playbook?.inflight });
  const after = blockers(orders);
  const before = (id, seen = new Set()) => {
    for (const b of after.get(id)) {
      if (!seen.has(b.id)) {
        seen.add(b.id);
        before(b.id, seen);
      }
    }
    return seen;
  };
  const now = scenarios(record, 1);
  const version = specVersion(record);
  const list = orders.map((order) => {
    const scenario = now.find((s) => s.id === order.scenario) ?? null;
    const row = plan.rows.find((r) => r.id === order.id);
    const flags = (scenario?.flags ?? []).filter((f) => f === 'release' || !project.playbook?.signoff || project.playbook.signoff.includes(f));
    return {
      order,
      scenario,
      state: record.orders[order.id]?.state ?? 'draft',
      question: record.orders[order.id]?.question ?? null,
      personBecause: order.owner !== 'person' ? null : flags.length ? `it touches ${flags.join(', ')}` : 'the plan gives it to a person',
      blockedBy: after.get(order.id).map((b) => ({ id: b.id, why: b.file ? `both change ${b.file}` : 'it must be merged first' })),
      parallelWith: orders.filter((o) => o.id !== order.id && !before(order.id).has(o.id) && !before(o.id).has(order.id)).map((o) => o.id),
      doNotBuild: [...order.dont, ...(scenario?.option
        ? decisionOf(record, scenario.id).options.filter((o) => o.id !== scenario.option)
          .map((o) => {
            const further = against(decisionOf(record, scenario.id), scenario.option, o);
            return `${o.name} (${o.id === scenario.standIn ? `waits in ${wordsOf(project).slice} ${sliceNumber(record) + 1}` : `decided against${further ? `: ${further}` : ''}`})`;
          })
        : [])],
      start: row.start,
      end: row.end,
      lane: row.lane,
      version,
    };
  });
  return { list, plan };
}

// ---------- lean work orders ----------
// An order says what the person should be able to do or see, and the real limits an agent cannot find out for
// itself: the goal, Given, When, Then with its states, the drawn screens and their parts, what not to build, what is
// still open and what changed. Files, waiting order, estimates, who confirmed what and why options were set aside
// stay inside Playout. Platform defaults and rules the repository already holds are not repeated.

/** The project's own rules: what the team or the brief stated. Platform practice and lines read from the repository are left out, since the agent gets those right or reads them itself. */
export function projectRules(record) {
  return settledList(record).filter((l) => l.footing === 'stated').map((l) => l.text);
}

// "A test proves X" says how to prove a line, not what a person sees: the line keeps only X.
const PROOF = /^(?:an?|the)\s+(?:unit\s+|ui\s+)?tests?\s+(?:proves?|shows?|checks?|confirms?)(?:\s+that)?\s+/i;
export const observable = (line) => {
  const text = oneLine(line);
  return PROOF.test(text) ? capitalize(text.replace(PROOF, '')) : text;
};

// A part's component is named only when a person picked it, the repository has it, or the team's kit sets it.
function namedComponent(record, part, binding) {
  if (!binding) return '';
  const fromRepo = record.stage.ground?.catalog?.some((e) => e.node === part.node && e.footing === 'read' && e.ref && e.built_with === part.built_with);
  return fromRepo || part.library || record.kitWork?.status === 'approved' ? binding : '';
}

function pickedComponents(record, screen) {
  const layout = record.stage.layout;
  const picked = layout.studio?.library?.[screen.id] ?? {};
  return screenComponents(layout, screen).filter((id) => picked[id]).map((id) => componentLine(record, screen, id)).filter(Boolean);
}

export const REPORT_FOLDER = '.playout/reports';

function reportLines(order, version) {
  return [
    `Write a short file in \`${REPORT_FOLDER}/\` with these lines, then go on with the rest, or stop if the order cannot be built without it:`,
    '',
    '```',
    `order: ${order.id}`,
    `spec: ${version}`,
    'line: the line, copied as written',
    'happened: what you found',
    'fix: what it should say, if you know',
    '```',
  ];
}

/** Said of a drawing the layout has whose picture the export did not produce. */
export const NOT_RENDERED = 'it did not render';

/** Said of a drawing whose picture is there but older than the layout. */
export const OUT_OF_DATE = 'copy this order or export to redraw it';

// `drawn`: the picture files the export has that are current, by name. Without it every drawing the layout has is
// linked. `stale`: the picture files there that are older than the layout. A drawing in neither did not render.
// Returns null for a drawing to link, else the words for one that is out of date or missing.
const drawingGap = ({ drawn, stale }, screen, target, state) => {
  const name = `${screen.id}__${target}__${state}.png`;
  if (!drawn || drawn.has(name)) return null;
  return stale?.has(name) ? { what: 'drawing out of date', why: OUT_OF_DATE } : { what: 'drawing missing', why: NOT_RENDERED };
};

function scenarioDrawings(record, project, layout, scenario, { wires = '../wires', forAgent, drawn, stale } = {}) {
  const flows = layout?.flows?.filter((flow) => flow.scenario === scenario) ?? [];
  if (!flows.length) return [];
  if (!layoutMatchesChoices(record)) return ['Update Layout to see the current transition for this scenario.'];

  const show = (screen, target, state, moment) => {
    const exists = resolveWire(screen, target, state, layout);
    if (!exists) return screen ? `${moment} drawing missing for ${screen.name}` : `${moment} drawing missing`;
    if (forAgent) return `${moment} ${screen.name} (\`${screen.id}\`)`;
    const gap = drawingGap({ drawn, stale }, screen, target, state);
    if (gap) return `${moment} ${gap.what} for ${screen.name}, ${gap.why}`;
    return `${moment} ${screen.name} (\`${wires}/${screen.id}__${target}__${state}.png\`)`;
  };
  const selected = project.targets?.length ? targetStates(record, project) : [];
  return bullets(flows.flatMap(({ from, to, action, part }) => {
    const before = layout.screens.find((screen) => screen.id === from);
    const after = layout.screens.find((screen) => screen.id === to);
    const poses = new Map([...selected, ...(before?.states ?? []), ...(after?.states ?? [])].map((pose) => [`${pose.target}/${pose.state}`, pose]));
    return [...poses].map(([key, { target, state }]) =>
      `${key} · ${oneLine(action)}${part ? ` (\`${part}\`)` : ''}. ${show(before, target, state, 'Before')}. ${show(after, target, state, 'After')}.`);
  }));
}

export function renderOrder(record, project = {}, orderId, opts = {}) {
  const { forAgent = false } = opts;
  project = settingsForSlice(record, project, opts);
  const item = ordersOf(record, project).list.find((x) => x.order.id === orderId);
  if (!item) throw new Error(`There is no work order "${orderId}".`);
  const c = contextOf(record, project, opts);
  const { order, scenario } = item;
  const layout = shippedLayout(record, project);
  const front = ['---', `id: ${order.id}`, `feature: ${JSON.stringify(record.title)}`, `spec_version: ${item.version}`, '---'];
  const view = scenario && scenarioView(record, project, scenario, 1, marked);
  const criteria = view
    ? [`Given ${view.givenClause}`, `When ${view.whenClause}`, `Then ${view.thenClause}`]
    : ['Enabling work: the orders after it carry the scenarios.'];
  const screens = order.screens.map((id) => layout?.screens.find((s) => s.id === id)).filter(Boolean);
  const screenLines = screens.map((s) => {
    const poses = s.states.map((x) => {
      const gap = !forAgent && drawingGap(opts, s, x.target, x.state);
      return `${x.target}/${x.state}${gap ? ` (${gap.what}, ${gap.why})` : ''}`;
    }).join(', ');
    const picked = pickedComponents(record, s);
    return `${s.name}: route \`${s.route}\`, in ${poses}${picked.length ? `. Uses ${picked.join(', ')}` : ''}`;
  });
  const placed = order.parts.map((id) => layout?.parts.find((p) => p.id === id)).filter(Boolean);
  const partLines = placed.map((p) => {
    const named = namedComponent(record, p, c.parts.find(({ id }) => id === p.id)?.builtWith);
    return `\`${p.id}\` ${p.name}${named ? ` (${named})` : ''}`;
  });
  const later = (name) => `${name} (later)`;
  const dont = [...order.dont, ...(scenario?.option
    ? decisionOf(record, scenario.id).options.filter((o) => o.id !== scenario.option && !against(decisionOf(record, scenario.id), scenario.option, o))
      .map((o) => (o.id === scenario.standIn ? later(nameOf(o, marked)) : nameOf(o, marked)))
    : [])];
  const open = [
    ...(item.question ? [item.question] : []),
    // The question is itself a comment on the order, and is printed above.
    ...orderComments(record, order).filter((x) => !(x.on.kind === 'order' && x.text === item.question))
      .map((x) => `${x.author} on ${aboutWords(record, x)}: "${oneLine(x.text)}"`),
  ];
  const changed = orderChanges(record, order.id);
  // The built-in build prompt states these once for every order.
  const rules = forAgent ? [] : projectRules(record);
  const visual = forAgent ? [] : visualLines(record);
  const body = [
    ...(kitLabel(record.kitWork) ? [`Component kit: ${kitLabel(record.kitWork)}`, ''] : []),
    `# ${order.title}`,
    '',
    `Build this in ${project.name ?? record.title}, and nothing else.`,
    '',
    ...(view?.standIn ? [`Keep it simple: ${view.fullName} comes later.`, ''] : []),
    ...section('Changed since you last saw it', bullets(changed)),
    ...section('Still open', bullets(open)),
    ...section('Answered', bullets(orderAnswers(record, order.id))),
    ...section('Goal', [order.goal]),
    ...section('Given, When, Then', criteria),
    ...section('Note with the choice', view?.note ? [view.note] : []),
    // A state that does not apply is said once, in the spec, for people.
    ...section('States', bullets(view ? view.states.filter((s) => !s.na).map((s) => `${s.state}: ${s.text}`) : [])),
    ...section('Screens', [
      ...(screenLines.length && !forAgent ? [opts.wires ? `Each drawing is \`${opts.wires}/<screen>__<target>__<state>.png\`.` : `Each drawing is \`../wires/<screen>__<target>__<state>.png\`, beside this folder.`, ''] : []),
      ...bullets(screenLines),
    ]),
    ...section('Scenario drawings', scenario ? scenarioDrawings(record, project, layout, scenario.id, opts) : []),
    ...existingScreenEvidence(record, screens),
    ...section('Parts', partLines.length ? ['Use these part IDs to tie verification to the drawings. Identify each control by a stable identifier or by its accessible role and label.', '', ...bullets(partLines)] : []),
    ...studioOutput(record, project, order, { lean: true }),
    ...section('Do not build', dont.length ? [...bullets(dont), '', 'This list wins over the lines above.'] : []),
    ...section('Stop and ask a person when', bullets(order.stop)),
    ...section('Done when', bullets(order.done.map(observable))),
    ...[...RENDER_EXTENSIONS.values()].flatMap((ext) => (typeof ext.orderSections === 'function' ? ext.orderSections(record, project, item, c, { ...opts, lean: true }) ?? [] : [])),
    ...section('Visual direction', visual),
    ...section('Project rules', bullets(rules)),
    ...(forAgent ? [] : section('If a line here is wrong or cannot work', reportLines(order, item.version))),
  ];
  return printWords(tidy([...front, '', ...body].join('\n')));
}

/** What changed in an order since it was last built: accepted corrections that reopened it. */
export function orderChanges(record, orderId) {
  const ids = record.orders?.[orderId]?.changes ?? [];
  return (record.corrections ?? []).filter((x) => ids.includes(x.id)).map(changeWords);
}

/** The questions asked on this order that product and engineering settled, in plain words, oldest first. */
export function orderAnswers(record, orderId) {
  const said = (line) => `"${oneLine(line).replace(/([^.!?])$/, '$1.')}"`;
  return (record.comments ?? []).filter((c) => c.on.kind === 'order' && c.on.ref === orderId && c.kind === 'question' && c.state === 'settled')
    .map((c) => {
      const replies = (c.replies ?? []).map((r) => `${r.author} answered ${said(r.text)}`);
      const by = [...new Set(Object.values(c.backedBy ?? {}).filter(Boolean))].join(' and ') || 'Product and engineering';
      const version = (c.versions ?? []).find((v) => v.id === c.outcome);
      const outcome = version ? `settled it with "${oneLine(version.name)}".` : 'settled it and kept the choice as it is.';
      return [`Asked ${said(c.text)}`, ...replies, `${by} ${outcome}`].join(' ');
    });
}

/** One correction in plain words: what the line said, what it says now, and why. */
export function changeWords(x) {
  const why = x.why ? ` ${capitalize(oneLine(x.why)).replace(/([^.])$/, '$1.')}` : '';
  // The sentence ends inside the quote, the American way, and only once.
  const said = (line) => `"${oneLine(line).replace(/([^.!?])$/, '$1.')}"`;
  if (!x.after) return `Removed: ${said(x.before)}${why}`;
  if (!x.before) return `Added: ${said(x.after)}${why}`;
  return `"${oneLine(x.before).replace(/[.!?]$/, '')}" now reads ${said(x.after)}${why}`;
}

// ---------- backlog.json ----------

// "ready to hand off" only when the ready check passed and the team set whether engineering accepts a hand-off
// (playbook `acceptance`, PL-219). Until it is set the slice says so.
function sliceStatus(record, ready, project) {
  if (Object.values(record.orders).some((o) => o.state === 'question')) return 'question open';
  if (!record.handoff) {
    if (ready !== 'passed') return 'drafted';
    return typeof effectivePlaybook(record, project).acceptance === 'boolean' ? 'ready to hand off' : 'acceptance not set';
  }
  return record.handoff.accepted || record.handoff.released ? 'released' : 'waiting for engineering';
}

export function renderBacklog(record, project = {}, opts = {}) {
  project = settingsForSlice(record, project, opts);
  const c = contextOf(record, project, opts);
  const { list, plan } = ordersOf(record, project);
  const size = totals(record, project, opts);
  const playbook = project.playbook ?? {};
  const without = scenarios(record, 1).filter((s) => !list.some((x) => x.order.scenario === s.id));
  const backlog = {
    footing: c.footing,
    ...(kitLabel(record.kitWork) ? { component_kit: record.kitWork } : {}),
    feature: record.title,
    app: project.name ?? record.title,
    slice: {
      number: c.sliceNumber,
      of: c.sliceCount,
      size: size.slice1,
      allowance: size.allowance,
      unit: size.unit,
      ready_check: c.readyResult,
      status: sliceStatus(record, c.readyResult, project),
      handed_off: record.handoff ? { by: record.handoff.by, at: record.handoff.at } : null,
      accepted: record.handoff?.accepted ?? null,
      spec_version: specVersion(record),
    },
    rules: { in_flight: playbook.inflight ?? 2, engineer_accepts: playbook.acceptance !== false },
    plan: {
      length_end_to_end: plan.days,
      length_one_at_a_time: Math.round(list.reduce((sum, x) => sum + x.order.est, 0) * 100) / 100,
      waves: plan.waves,
    },
    // PL-528: the backlog items the feature wrote, each with its work orders (one per scenario it builds).
    ...(record.backlogItems?.length ? {
      items: record.backlogItems.map((w) => ({
        id: w.item, repo: w.repo, title: w.title, spec_revision: w.revision ?? null, waits_on: w.waits ?? [],
        work_orders: list.filter((x) => (w.scenarios ?? []).includes(x.order.scenario)).map((x) => x.order.id),
      })),
    } : {}),
    work_orders: list.map((x) => ({
      id: x.order.id,
      title: x.order.title,
      kind: x.order.kind,
      scenario: x.scenario?.id ?? null,
      choice: x.scenario?.option ? optionOf(record, x.scenario.id, x.scenario.option).name : null,
      by_convention: x.scenario?.source ?? null,
      status: x.state,
      question: x.question,
      estimate: x.order.est,
      can_take: x.order.owner,
      person_first_because: x.personBecause,
      stand_in: Boolean(x.scenario?.standIn),
      goal: x.order.goal,
      given: x.scenario?.given ?? null,
      when: x.scenario?.when ?? null,
      then: x.scenario?.then ?? null,
      note: x.scenario?.note ?? null,
      blocked_by: x.blockedBy,
      parallel_with: x.parallelWith,
      touches: x.order.touches,
      screens: x.order.screens,
      parts: x.order.parts,
      do_not_build: x.doNotBuild,
      stop_and_ask: x.order.stop,
      done: x.order.done,
      start: x.start,
      end: x.end,
      lane: x.lane,
      spec_version: x.version,
    })),
    no_build_work: without.map((s) => ({ scenario: s.id, title: s.title, then: s.then })),
    scenarios_by_convention: c.byConvention.map((s) => ({ scenario: s.id, title: s.title, given: s.given, when: s.when, then: s.then, source: s.source, cost: s.cost })),
    slice_2: c.slice2.map((s) => ({ scenario: s.id, title: s.title, choice: s.choice, cost: s.cost })),
    not_decided: c.open.map((o) => o.title),
    out_of_scope: c.outOfScope,
    conventions: c.settled.map((s) => s.text),
    plan_notes: record.stage.plan?.notes ?? [],
    for_engineering_to_confirm: c.assumptions.map((a) => a.text),
  };
  for (const ext of RENDER_EXTENSIONS.values()) {
    if (typeof ext.backlogFields === 'function') Object.assign(backlog, ext.backlogFields(record, project, backlog, c, opts) ?? {});
  }
  return backlog;
}

// ---------- agent brief ----------

export function renderBrief(record, project = {}, opts = {}) {
  project = settingsForSlice(record, project, opts);
  const c = contextOf(record, project, { ...opts, markdown: true });
  const unit = project.unit ?? 'days';
  const criteria = (list) => list.flatMap((s) => [
    `${s.n}. ${s.title}${s.system ? ' (system, no screen change)' : ''}${s.source ? ` (${s.source})` : ''}`,
    `   Given ${s.givenClause}`,
    `   When ${s.whenClause}`,
    `   Then ${s.thenClause}`,
    ...s.states.map((x) => `   ${x.state} state: ${x.text}`),
    ...(s.note ? [`   Note with the choice: ${s.note}`] : []),
    ...(s.standIn ? [`   Note: a stand-in. Keep it simple. ${s.fullName} is planned for ${c.words.slice} ${c.nextSlice}.`] : []),
    '',
  ]).slice(0, -1);
  const size = totals(record, project, opts);
  const { allowance } = size;
  // Past an excepted limit "the slice budget" would stop the work at once: it is the slice's own size that counts.
  const ours = allowedOver(record, size)
    ? STOP_AND_ASK.map((text) => (text === OVER_BUDGET ? `The work is on track to pass the ${amount(size.slice1, unit)} this ${c.words.slice} is sized at` : text))
    : STOP_AND_ASK;
  const stop = [...new Set([...ours, ...(project.playbook?.stop ?? []), ...planOrders(record).flatMap((o) => o.stop)])];
  const lines = [
    c.footing,
    '',
    ...(kitLine(record) ? [kitLine(record), ''] : []),
    `# Task: ${c.title}, ${c.words.slice} ${c.sliceNumber} of ${c.sliceCount}`,
    '',
    `Build the scenarios below in ${project.name ?? c.title}, and nothing else.`,
    `Size: ${c.size}.${allowance === null ? '' : ` The limit for one ${c.words.slice} is ${amount(allowance, unit)}.`}`,
    `Ready check: ${c.readyResult}.${c.failing.map((l) => ` ${l.label}: ${l.detail}.`).join('')}`,
    '',
    ...section('Background', bullets([...c.background.map((b) => `${b.question} ${b.answer} (${b.how})`), ...(c.measure ? [`Works if: ${c.measure}`] : [])])),
    ...section('Acceptance criteria', criteria(c.scenarios)),
    ...section('Scenarios by convention', criteria(c.byConvention)),
    ...section('Layouts and components', bullets([
      ...c.screens.map((s) => `Screen ${s.name} (\`${s.route}\`): ${s.states}`),
      ...c.parts.map((p) => `\`${p.id}\` ${p.name}${p.builtWith ? ` (${p.builtWith})` : ''} (${p.footing})`),
    ])),
    ...studioOutput(record, project),
    ...visualSection(record),
    ...section('Conventions to follow', bullets(c.settled.map((s) => s.text))),
    ...section('Out of scope. Do not build.', bullets(c.outOfScope.map((o) => `${o.name} (${o.why})`))),
    ...section('Not decided. Ask before building.', bullets(c.open.map((o) => o.title))),
    ...section('Signed off by engineering', bullets(c.signoffs.map((s) => `${s.option} (${s.flag}): ${s.by}`))),
    ...section('Stop and ask a person when', bullets(stop)),
    ...[...RENDER_EXTENSIONS.values()].flatMap((ext) => (typeof ext.briefSections === 'function' ? ext.briefSections(record, project, c, opts) ?? [] : [])),
    ...confirmSection(c),
  ];
  return printWords(tidy(lines.join('\n')));
}
