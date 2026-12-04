// Checks BACKLOG.md against work/PL-###/. Run: node work/check.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
const statuses = ['Open', 'In progress', 'Needs decision'];
const idPattern = /^PL-\d{3}$/;
const imagePattern = /^[\w.-]+\.(?:avif|gif|jpe?g|png|webp)$/i;
const forbiddenHeading = /\b(?:Plan|Steps)\b/i;
const fence = String.fromCharCode(96).repeat(3);
const emDash = /\u2014|&mdash;|&#8212;|&#x2014;/i;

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
    errors.push(label + ': contains a Plan or Steps heading');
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

function checkItem(id, title, type, status) {
  const directory = path.join(work, id);
  if (!fs.statSync(directory, { throwIfNoEntry: false })?.isDirectory()) {
    errors.push(id + ': missing folder');
    return;
  }
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  const files = new Set(entries.filter((entry) => entry.isFile()).map((entry) => entry.name));
  const item = files.has('item.md') ? readText(directory, 'item.md') : '';
  const sections = sectionsIn(item);
  const spec = types.get(type);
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
  const goal = sections.get(type === 'UI refactor' ? 'Intent' : 'Desired behavior') ?? '';
  const decision = /^Decision needed: .+\?(?:\n|$)/.test(goal);
  if (decision !== (status === 'Needs decision')) {
    errors.push(id + ': a Needs decision item must start its desired behavior or intent with a decision question');
  }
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

checkText(backlog, 'BACKLOG.md');
const table = backlog.split(/\r?\n/).filter((line) => line.trimStart().startsWith('|'));
if (table[0] !== '| ID | Title | Type | Status |' || !/^\|(?:\s*:?-{3,}:?\s*\|){4}$/.test(table[1] ?? '')) {
  errors.push('BACKLOG.md: expected a single ID | Title | Type | Status table');
}
const ids = new Set();
for (const row of table.slice(2)) {
  const cells = row.trim().split('|').map((cell) => cell.trim());
  const [, link, title, type, status] = cells;
  const match = link?.match(/^\[(PL-\d{3})\]\(work\/(PL-\d{3})\/\)$/);
  if (cells.length !== 6 || cells.at(-1) || !match || match[1] !== match[2]) {
    errors.push('BACKLOG.md: invalid item row: ' + row);
    continue;
  }
  const id = match[1];
  if (ids.has(id)) errors.push(id + ': listed twice');
  ids.add(id);
  if (!title) errors.push(id + ': missing title');
  if (!statuses.includes(status)) errors.push(id + ': invalid status ' + status);
  if (types.has(type)) checkItem(id, title, type, status);
  else errors.push(id + ': invalid type ' + type);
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
