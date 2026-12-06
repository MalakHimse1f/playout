// Checks BACKLOG.md against work/PL-###/ in the agreed repository format (docs/REPOSITORY-FORMAT.md).
// Run: node work/check.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CATEGORIES, HEADER_KEYS, LEGACY_STATUSES, SHARED_STATUSES, formatRules, headerLinesOf, inlineQuestions, parseBacklog, parseDecision } from '../src/core/backlog.js';

const work = path.dirname(fileURLToPath(import.meta.url));
const backlog = fs.readFileSync(path.join(work, '..', 'BACKLOG.md'), 'utf8');
const errors = [];

const types = new Map([
  ['Bug', {
    files: ['item.md'],
    headings: ['Current behavior', 'Desired behavior', 'Definition of done'],
  }],
  ['Enhancement', {
    files: ['item.md', 'wireframe.html'],
    headings: ['Desired behavior', 'Desired user experience and UI', 'Definition of done'],
  }],
  ['UI refactor', {
    files: ['item.md', 'current.html', 'wireframe.html'],
    headings: ['Intent', 'Definition of done'],
  }],
]);
// Read from the "How this works" declaration; with none, the two known sets (section 4).
let statuses = [...new Set([...LEGACY_STATUSES, ...SHARED_STATUSES])];
let finished = ['Done', 'Installed', 'Deployed'];
let customAnswers = false;
// With a Category column, every item.md carries the header lines (section 2) and rows run in category order.
let categorized = false;
const blocksOf = new Map();
// The ID prefix belongs to the repository (section 2): Playout's own, or the one its first row uses.
let idPattern = /^PL-\d{3}$/;
const imagePattern = /^[\w.-]+\.(?:avif|gif|jpe?g|png|webp)$/i;
// The words no heading uses, as "How this works" declares them (PL-206), so Playout's writers keep to the same rule.
const declaredWords = formatRules(backlog).forbiddenHeadings;
const forbiddenWords = declaredWords.length ? declaredWords : ['Plan', 'Steps'];
const escapeWord = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const forbiddenHeading = new RegExp('\\b(?:' + forbiddenWords.map(escapeWord).join('|') + ')\\b', 'i');
const fence = String.fromCharCode(96).repeat(3);
const emDash = /\u2014|&mdash;|&#8212;|&#x2014;/i;

// The person's own words (Choice:, Note: and the Own answer: body) are stored exactly, so an em dash there is allowed.
const ownWords = (text) => text.replace(/^(?:Choice|Note): .*$/gm, '').replace(/^Own answer:[ \t]*\n(?:(?: {4}.*|[ \t]*)(?:\n|$))*/gm, '');

function readText(directory, filename) {
  return fs.readFileSync(path.join(directory, filename), 'utf8').replace(/\r\n/g, '\n');
}

function imagesIn(html) {
  return [...html.matchAll(/<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)].map((match) => match[1]);
}

function checkText(content, label, html = false) {
  if (emDash.test(content)) errors.push(label + ': contains an em dash');
  const headings = html ? /<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/gi : /^#{1,6}\s+(.+)$/gm;
  if ([...content.matchAll(headings)].some(([, heading]) => forbiddenHeading.test(heading))) {
    errors.push(label + ': contains a ' + forbiddenWords.join(' or ') + ' heading');
  }
}

function sectionsIn(item) {
  const matches = [...item.matchAll(/^## ([^\n]+)\n/gm)];
  return new Map(matches.map((match, index) => [
    match[1],
    item.slice(match.index + match[0].length, matches[index + 1]?.index).trim(),
  ]));
}

function hasScenario(section) {
  const blocks = section.split(fence + 'gherkin\n').slice(1);
  return blocks.some((block) => {
    const end = block.indexOf('\n' + fence);
    if (end === -1) return false;
    const scenario = block.slice(0, end);
    const placeholder = /^[ \t]+(?:Given|When|Then|And|But)\s+undefined\s*$/m;
    return !placeholder.test(scenario) && /^Scenario: .+\n[ \t]+Given .+\n(?:[ \t]+And .+\n)*[ \t]+When .+\n(?:[ \t]+And .+\n)*[ \t]+Then .+/m.test(scenario);
  });
}

/** work/<ID>/decisions/D-NN.md: one file per question. Returns the number of Open decisions. */
function checkDecisions(id, directory) {
  const folder = path.join(directory, 'decisions');
  if (!fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory()) return 0;
  let open = 0;
  const seen = new Set();
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    const where = id + '/decisions/' + entry.name;
    if (!entry.isFile()) {
      errors.push(where + ': not a file');
      // Named like a decision: the item still waits on it.
      if (/^D-\d{2,}\.md$/.test(entry.name)) open++;
      continue;
    }
    if (!/^D-\d{2,}\.md$/.test(entry.name)) {
      errors.push(where + ': not named D-NN.md');
      continue;
    }
    const text = readText(folder, entry.name);
    if (emDash.test(ownWords(text))) errors.push(where + ': contains an em dash');
    const decision = parseDecision(text, entry.name, { customAnswers });
    if (seen.has(decision.id)) errors.push(where + ': ' + decision.id + ' is used twice');
    seen.add(decision.id);
    for (const problem of decision.problems) errors.push(where + ': ' + problem);
    if (decision.options.length < 2) errors.push(where + ': fewer than two "- A: ..." options');
    if (!/^Recommendation: (?:[A-Z]|none)\b/m.test(text)) errors.push(where + ': no "Recommendation: <letter or none>" line under Options');
    else if (decision.recommendation !== 'none' && !decision.options.some((o) => o.letter === decision.recommendation)) {
      errors.push(where + ': Recommendation ' + decision.recommendation + ' is not an option');
    }
    if (decision.outcome === 'unrecognized') errors.push(where + ': Choice ' + decision.answer.choice + ' is not an option, and not Other with Own answer');
    // Open in any spelling, also when malformed: the item still waits on that question.
    if (decision.open) open++;
  }
  return open;
}

/** A Queued item imported from elsewhere may be light: title, source and desired behavior in plain words (Lane's decision 6). */
function isLight(item, id, title, type) {
  const headings = [...item.matchAll(/^## ([^\n]+)$/gm)].map((match) => match[1]);
  const sections = sectionsIn(item);
  return item.startsWith('# ' + id + ': ' + title + '\n\n' + type + '\n')
    && headings.join('\n') === 'Source\nDesired behavior'
    && Boolean(sections.get('Source')) && Boolean(sections.get('Desired behavior'))
    && !item.includes(fence + 'gherkin');
}

/** The lines after the type line: Category as in the table, Serves, Changes as <screen>/<region> or flow <name>, optional Parent and Blocks. */
function checkHeader(id, item, category) {
  if (!categorized) return;
  const head = headerLinesOf(item);
  const order = Object.keys(head).map((key) => HEADER_KEYS.indexOf(key));
  if (order.some((at, i) => i && at < order[i - 1])) errors.push(id + ': item.md header lines must run in this order: ' + HEADER_KEYS.join(', '));
  if (head.Category !== category) errors.push(id + ': item.md needs "Category: ' + category + '" right after the type line');
  if (!head.Serves) errors.push(id + ': item.md needs a "Serves: <goal>" line');
  if (!head.Changes) errors.push(id + ': item.md needs a "Changes: <screen>/<region>" or "Changes: flow <name>" line');
  else if (!/^flow \S/.test(head.Changes) && !/^[^/]+\/[^/]+$/.test(head.Changes)) errors.push(id + ': Changes is not <screen>/<region> or flow <name>: ' + head.Changes);
  if (head.Parent && !/^[A-Z][A-Z0-9]*-\d{3,}$/.test(head.Parent)) errors.push(id + ': Parent is not an ID: ' + head.Parent);
  if (head.Blocks) blocksOf.set(id, head.Blocks.split(',').map((s) => s.trim()));
}

function checkItem(id, title, type, status, category) {
  const directory = path.join(work, id);
  if (!fs.statSync(directory, { throwIfNoEntry: false })?.isDirectory()) {
    errors.push(id + ': missing folder');
    return;
  }
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  const files = new Set(entries.filter((entry) => entry.isFile()).map((entry) => entry.name));
  const item = files.has('item.md') ? readText(directory, 'item.md') : '';
  checkHeader(id, item, category);
  const sections = sectionsIn(item);
  const spec = types.get(type);
  const open = checkDecisions(id, directory);
  // Light only while it waits: Queued, or Open in a backlog that uses Open (Lane's decision 6).
  if ((status === 'Queued' || status === 'Open') && isLight(item, id, title, type)) {
    checkLight(id, directory, entries, item, open);
    return;
  }
  const noUI = type === 'Enhancement' && /^No UI change\.?$/.test(sections.get('Desired user experience and UI') ?? '');
  const required = spec.files.filter((name) => name !== 'wireframe.html' || !noUI);

  for (const name of required) {
    if (!files.has(name)) errors.push(id + ': missing ' + name);
  }
  if (!item.startsWith('# ' + id + ': ' + title + '\n\n' + type + '\n')) {
    errors.push(id + ': item.md title or type does not match the table');
  }
  const headings = [...item.matchAll(/^## ([^\n]+)$/gm)].map((match) => match[1]);
  if (headings.join('\n') !== spec.headings.join('\n') || spec.headings.some((heading) => !sections.get(heading))) {
    errors.push(id + ': item.md must have these sections in order: ' + spec.headings.join(', '));
  }
  // Every "Decision needed:" line is an open question, as the server reads it; ending in "?" is this repository's own rule.
  const inline = inlineQuestions(item);
  for (const question of inline) if (!question.endsWith('?')) errors.push(id + ': "Decision needed: ' + question + '" does not end in "?"');
  checkNeedsDecision(id, status, inline.length > 0, open);
  for (const heading of type === 'Enhancement' ? ['Desired behavior', 'Definition of done'] : ['Definition of done']) {
    if (!hasScenario(sections.get(heading) ?? '')) errors.push(id + ': no Gherkin scenario under ' + heading);
  }

  const current = files.has('current.html') ? readText(directory, 'current.html') : '';
  const images = new Set(imagesIn(current));
  if (type === 'UI refactor' && current && !images.size && !/<main\b[^>]*>\s*<p>\s*(?:<strong>)?Screenshots needed\b/i.test(current)) {
    errors.push(id + ': current.html must show screenshots or start with "Screenshots needed"');
  }
  for (const entry of entries) {
    const name = entry.name;
    if (name === 'decisions' && entry.isDirectory()) continue;
    const allowedImage = type === 'UI refactor' && imagePattern.test(name) && images.has(name);
    if (!entry.isFile() || (!required.includes(name) && !allowedImage)) {
      errors.push(id + ': unexpected entry ' + name);
      continue;
    }
    if (!/\.(?:html|md)$/.test(name)) continue;
    const content = readText(directory, name);
    checkText(content, id + '/' + name, name.endsWith('.html'));
    for (const image of imagesIn(content)) {
      if (!imagePattern.test(image) || !files.has(image)) errors.push(id + '/' + name + ': missing or nonlocal image ' + image);
    }
  }
}

/**
 * Needs decision holds exactly while a question is open: an Open D-NN, or an older inline "Decision needed:" line.
 * Answering is two writes (decision, then status); a missing second write is reported as one to finish.
 */
function checkNeedsDecision(id, status, inline, open) {
  if (status === 'Needs decision' && !inline && !open) {
    errors.push(id + ': Needs decision but every decision is answered; set its status back (the answer was saved, the status was not)');
  }
  if (status !== 'Needs decision' && !finished.includes(status) && (inline || open)) {
    errors.push(id + ': has an open question but its status is ' + status + ', not Needs decision');
  }
}

function checkLight(id, directory, entries, item, open) {
  checkNeedsDecision(id, 'Queued', inlineQuestions(item).length > 0, open);
  for (const entry of entries) {
    if (entry.name === 'decisions' && entry.isDirectory()) continue;
    if (entry.name !== 'item.md') errors.push(id + ': unexpected entry ' + entry.name + ' (a light item has only item.md until it starts)');
  }
  checkText(item, id + '/item.md');
}

checkText(backlog, 'BACKLOG.md');
const parsed = parseBacklog(backlog);
if (parsed.declarations.statuses) {
  statuses = parsed.declarations.statuses;
  finished = parsed.declarations.finished ?? [];
}
customAnswers = parsed.declarations.customAnswers;
categorized = parsed.columns.includes('Category');
const firstId = parsed.rows.find((row) => row.id)?.id;
if (firstId && !firstId.startsWith('PL-')) idPattern = new RegExp('^' + firstId.split('-')[0] + '-\\d{3,}$');
for (const problem of parsed.problems) errors.push(problem);
// Columns beyond ID, Title, Category, Type, Area and Status are kept as written: another tool's column is not an error.
const rowLines = parsed.rows.length;
const tableLines = backlog.split(/\r?\n/).filter((line) => line.trimStart().startsWith('|')).length;
if (parsed.header >= 0 && tableLines !== rowLines + 2) errors.push('BACKLOG.md: expected a single table');
const ids = new Set();
let rank = 0, finishedSeen = null;
for (const row of parsed.rows) {
  const { id, title, type, status, category } = row;
  if (!id || !idPattern.test(id) || row.problems.some((p) => p.startsWith('row has'))) {
    errors.push('BACKLOG.md: invalid item row: ' + Object.values(row.cells).join(' | '));
    continue;
  }
  if (ids.has(id)) errors.push(id + ': listed twice');
  ids.add(id);
  if (!title) errors.push(id + ': missing title');
  if (!statuses.includes(status)) errors.push(id + ': invalid status ' + status);
  // Finished rows stay at the bottom (section 4); above them, rows run in category order (section 2).
  if (finished.includes(status)) finishedSeen ??= id;
  else if (finishedSeen) errors.push(id + ': listed below the finished row ' + finishedSeen + '; finished rows stay at the bottom');
  if (categorized && !finished.includes(status)) {
    const at = CATEGORIES.indexOf(category);
    if (at < 0) errors.push(id + ': invalid category ' + category + ' (one of ' + CATEGORIES.join(', ') + ')');
    else if (at < rank) errors.push(id + ': ' + category + ' is listed below ' + CATEGORIES[rank] + '; rows run in category order');
    else rank = at;
  }
  if (types.has(type)) checkItem(id, title, type, status, category);
  else errors.push(id + ': invalid type ' + type);
}

for (const [id, list] of blocksOf) {
  for (const other of list) if (other === id || !ids.has(other)) errors.push(id + ': Blocks names ' + other + ', which is not another row in BACKLOG.md');
}

for (const entry of fs.readdirSync(work, { withFileTypes: true })) {
  if (entry.isFile() && entry.name === 'check.mjs') continue;
  if (!entry.isDirectory() || !idPattern.test(entry.name)) errors.push('work/' + entry.name + ': unexpected entry');
  else if (!ids.has(entry.name)) errors.push('work/' + entry.name + '/: not listed in BACKLOG.md');
}

if (errors.length) {
  console.error(errors.join('\n'));
  console.error('\n' + errors.length + ' problem(s)');
  process.exitCode = 1;
} else {
  console.log('OK: ' + ids.size + ' items, every row has a folder and every folder is listed.');
}
