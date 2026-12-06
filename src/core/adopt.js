// Adopting existing folders (PL-056): what their planning material holds, and the structure and import Playout
// proposes from it in the shared repository format (docs/REPOSITORY-FORMAT.md). Pure: no file system. The server
// reads the files without changing them and writes only what the owner accepted.
//
// A reader never guesses (section 1): an item is offered for import only when its source says plainly that it has
// not started. Everything else is listed as excluded with the reason, and the source stays as it is.
import { CATEGORIES, linesOf, nextId, parseBacklog } from './backlog.js';

/** What an item's source says about it. Only 'unstarted' is offered for import. */
export const STATES = ['unstarted', 'in-progress', 'decision', 'finished', 'unclear'];
export const STATE_WORDS = { unstarted: 'Not started', 'in-progress': 'In progress', decision: 'Waits on a decision', finished: 'Finished', unclear: 'Unclear status' };

const TYPES = ['Bug', 'Enhancement', 'UI refactor'];
const MAX_TEXT_BYTES = 512 * 1024;
const MAX_TITLE = 100;

// ---------- which files are planning material ----------

const PLANNING_NAME = /^(?:backlog|roadmap|todos?|tasks?|plans?|planning|changelog|readme|ideas|issues|now|next|notes|wishlist)(?:[._ -][^/]*)?$/i;
const PLANNING_DIRS = new Set(['docs', 'doc', 'backlog', 'planning', 'roadmap', 'notes']);
const TEST_DIRS = new Set(['test', 'tests', '__tests__', 'fixtures', '__fixtures__', 'examples', 'node_modules']);
const TEXT = /\.(?:md|markdown|txt)$/i;

/**
 * 'planning' | 'source' | null for a path relative to its folder. `isSource` tells a source file by its name.
 * Item folders of the repository's backlog (`work/`) belong to BACKLOG.md and are not read on their own; test
 * folders hold sample material, not the project's plans.
 */
export function planningKind(rel, isSource = () => false) {
  const parts = String(rel).split('/');
  const name = parts.at(-1);
  if (parts[0] === 'work' && parts.length > 1) return null;
  if (parts.slice(0, -1).some((p) => TEST_DIRS.has(p) || p.startsWith('.'))) return null;
  const stem = name.replace(TEXT, '');
  if ((TEXT.test(name) || !name.includes('.')) && (PLANNING_NAME.test(stem) || (PLANNING_DIRS.has(parts[0]) && parts.length > 1 && TEXT.test(name)))) return 'planning';
  return isSource(name) ? 'source' : null;
}

// ---------- words ----------

/** Plain words from a line of markdown: links, emphasis, code marks and table bars go; an em dash becomes a comma. */
export function plainWords(text) {
  return String(text ?? '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/[*_`~]{1,3}/g, '')
    .replace(/\s*\u2014\s*/g, ', ')
    .replace(/\|/g, '/')
    .replace(/^#+\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** A title as a backlog row and item.md take it: one line, no "|", at most MAX_TITLE characters, no closing period. */
export function titleOf(text) {
  let title = plainWords(text).replace(/[.:;,]+$/, '');
  if (title.length > MAX_TITLE) title = `${title.slice(0, MAX_TITLE - 3).replace(/\s+\S*$/, '')}...`;
  return title ? title[0].toUpperCase() + title.slice(1) : '';
}

/** The key two sources share when they name the same item: the title's words, lower case, without punctuation. */
export const itemKey = (title) => plainWords(title).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const NOT_YET = /\bnot (?:yet )?(?:started|built|done|begun)\b/i;
const STATUS_CLASSES = [
  ['unstarted', /\b(?:queued|open|to ?do|todo|planned|idea|ideas|new|backlog|proposed|pending)\b/i],
  ['in-progress', /\b(?:in progress|in-progress|running|building|doing|started|wip|active|underway)\b/i],
  ['decision', /\b(?:needs? (?:a )?decision|waiting on|to decide)\b/i],
  ['finished', /\b(?:done|finished|shipped|merged|complete|completed|released|built|installed|deployed|closed|fixed|resolved)\b/i],
  ['waiting', /\b(?:blocked|waiting|paused|on hold|parked|dropped|cancell?ed|superseded)\b/i],
  ['hedge', /\b(?:not yet|partly|partially|almost)\b/i], // "built, not yet proved" is not plainly finished
];

/**
 * What a status written in words says: { state, why }. Exactly one kind of word decides it; none, or words of two
 * kinds ("built, waiting on review"), leave it unclear, said as written.
 */
export function statusState(words) {
  const text = plainWords(words);
  if (!text) return { state: 'unclear', why: 'No status is written.' };
  const found = new Set();
  let rest = text;
  if (NOT_YET.test(rest)) { found.add('unstarted'); rest = rest.replace(NOT_YET, ''); }
  for (const [kind, pattern] of STATUS_CLASSES) if (pattern.test(rest)) found.add(kind);
  if (found.has('decision')) found.delete('waiting');
  if (found.size === 1) {
    const [kind] = found;
    if (kind === 'waiting') return { state: 'unclear', why: `Its status says "${text}": paused or waiting, not clearly unstarted.` };
    if (kind !== 'hedge') return { state: kind, why: null };
  }
  return { state: 'unclear', why: found.size ? `Its status "${text}" does not say plainly where it stands.` : `Its status "${text}" is not one Playout can read.` };
}

const HEADING_CLASSES = [
  ['unstarted', /\b(?:to ?do|to-do|todos?|planned|open work|ideas?|backlog|wanted|next|later|up next|future|queued?|not (?:yet )?(?:started|built|done))\b/i],
  ['in-progress', /\b(?:in progress|doing|running|now|currently|working on|wip)\b/i],
  ['finished', /\b(?:done|finished|shipped|completed?|released|changelog|history|archived?)\b/i],
  ['waiting', /\b(?:blocked|waiting|paused|on hold|parked)\b/i],
];

// A heading says a state only when its state words start or end it ("Next", "What's next", "Changes (not done)"),
// not when they sit inside a name ("The backlog file", "Running the server").
const edge = (pattern) => new RegExp(`^(?:${pattern.source})|(?:${pattern.source})$`, 'i');
const HEADING_EDGES = HEADING_CLASSES.map(([kind, pattern]) => [kind, edge(pattern)]);
const NOT_YET_EDGE = edge(NOT_YET);

/** What a heading says about the plain list under it, or null when it says nothing ("Known limits", "Notes"). */
function headingState(heading) {
  // The heading's words without numbering or end punctuation, and each part in brackets on its own.
  const words = plainWords(heading).replace(/^(?:\d+(?:\.\d+)*[.)]?|[A-Z][.)])\s+/, '');
  const parts = [words.replace(/\([^)]*\)/g, ' '), ...[...words.matchAll(/\(([^)]*)\)/g)].map((m) => m[1])]
    .map((p) => p.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').trim()).filter(Boolean);
  const found = new Set();
  for (const part of parts) {
    let text = part;
    if (NOT_YET_EDGE.test(text)) { found.add('unstarted'); text = text.replace(NOT_YET, '').trim(); }
    for (const [kind, pattern] of HEADING_EDGES) if (text && pattern.test(text)) found.add(kind);
  }
  if (found.size !== 1) return found.size ? { state: 'unclear', why: `Listed under "${plainWords(heading)}", which says more than one thing.` } : null;
  const [kind] = found;
  if (kind === 'waiting') return { state: 'unclear', why: `Listed under "${plainWords(heading)}": paused or waiting, not clearly unstarted.` };
  return { state: kind, why: null };
}

const BUG = /\b(?:bug|fix|fixme|broken|crash(?:es)?|error|fails?|wrong)\b/i;
const typeFor = (title, hint) => (TYPES.includes(hint) ? hint : BUG.test(`${hint ?? ''} ${title}`) ? 'Bug' : 'Enhancement');

// ---------- reading one file ----------

const HISTORY = /\b(?:superseded|this file is history|archived|no longer (?:used|maintained))\b/i;
const CHECKBOX = /^(\s*)(?:[-*+]|\d+[.)])\s+\[([^\]])\]\s+(.+?)\s*$/; // any one mark; an unknown one reads as unclear
const BULLET = /^ ?(?:[-*+]|\d+[.)])\s+(.+?)\s*$/;
const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const STATUS_LINE = /^\**\s*(?:status|state)\b[^:]{0,40}:\**\s*(.+)$/i;
const COMMENT_TODO = /(?:^|\s)(?:\/\/+|#+|\/\*+|\*|<!--|--)\s*(TODO|FIXME)\b\s*(?:\([^)]*\))?\s*[:-]?\s*(.*?)\s*(?:\*\/|-->)?\s*$/;
const cellsOf = (line) => (/^\s*\|/.test(line) ? line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()) : null);

const item = (title, state, why, line, extra = {}) => ({ title: titleOf(title), state, why, line, ...extra });

/**
 * Reads one file: { items: [{ title, state, why, line, type?, detail? }], leftAlone: why|null }. Never throws.
 * `kind` is planningKind's answer. Nothing is guessed: a file with no item it can read is left alone with the reason.
 */
export function readPlanning(rel, text, kind = planningKind(rel)) {
  if (typeof text !== 'string') return { items: [], leftAlone: 'It is not text Playout can read.' };
  if (text.length > MAX_TEXT_BYTES) return { items: [], leftAlone: 'It is too large to read as planning material.' };
  const lines = linesOf(text.replace(/^﻿/, '')).map((l) => l.text);
  if (kind === 'source') {
    const items = [];
    lines.forEach((l, i) => {
      const m = COMMENT_TODO.exec(l);
      if (m && plainWords(m[2])) items.push(item(m[2], 'unstarted', null, i + 1, { type: m[1] === 'FIXME' ? 'Bug' : undefined, comment: true }));
    });
    return { items, leftAlone: items.length ? null : 'No TODO comment.' };
  }
  if (lines.slice(0, 5).some((l) => HISTORY.test(l))) return { items: [], leftAlone: 'It says it is history. Kept as it is.' };
  const parts = rel.split('/');
  if (parts.some((p) => /^(?:archive|archived|history)$/i.test(p))) return { items: [], leftAlone: 'It is in an archive folder. Kept as it is.' };

  // One item per file: "# Title" and a "Status:" line near the top (an older backlog's item files). Not a roadmap,
  // and not a Status line under a ## heading: that line is its section's, and each section is an item.
  const roadmap = /^roadmap/i.test(parts.at(-1));
  const firstHeading = lines.findIndex((l) => /^# /.test(l));
  const statusAt = lines.slice(0, 12).findIndex((l) => /^Status:\s*\S/.test(l));
  const inSection = statusAt >= 0 && lines.slice(0, statusAt).some((l) => /^#{2,6}\s/.test(l));
  if (firstHeading >= 0 && statusAt >= 0 && !roadmap && !inSection && !/^readme/i.test(parts.at(-1))) {
    const status = lines[statusAt].replace(/^Status:\s*/, '');
    const inDone = parts.slice(0, -1).some((p) => /^(?:done|finished|closed)$/i.test(p));
    const read = inDone ? { state: 'finished', why: null } : statusState(status);
    const detail = lines.slice(Math.max(firstHeading, statusAt) + 1).map(plainWords).filter((l) => l && !/^(?:area|status|lane's words)\b/i.test(l)).slice(0, 2).join(' ');
    return { items: [item(lines[firstHeading].slice(2), read.state, read.why, firstHeading + 1, { detail })], leftAlone: null };
  }

  const todoFile = /^todos?(?:[._ -]|$)/i.test(parts.at(-1));
  const items = [];
  let heading = null; // { text, state, line, items: count, status }
  const sections = [];
  let table = null; // { title, status, header }
  let last = null;
  const sectionOf = new Map(); // an open box → its section, to read the section's Status line once it is known
  lines.forEach((line, i) => {
    const h = HEADING.exec(line);
    if (h) {
      heading = { level: h[1].length, text: h[2], read: headingState(h[2]), line: i + 1, items: 0, status: null };
      sections.push(heading);
      table = null;
      last = null;
      return;
    }
    const cells = cellsOf(line);
    if (cells) {
      if (!table) {
        const status = cells.findIndex((c) => /^(?:status|state)$/i.test(plainWords(c)));
        const title = cells.findIndex((c) => /^(?:title|feature|item|task|name|what|summary)$/i.test(plainWords(c)));
        table = { status, title: title >= 0 ? title : cells.findIndex((_, k) => k !== status), type: cells.findIndex((c) => /^type$/i.test(plainWords(c))), header: true };
        return;
      }
      if (table.header) { table.header = false; if (cells.every((c) => /^:?-{2,}:?$/.test(c))) return; }
      if (table.status < 0 || !plainWords(cells[table.title])) return;
      const read = statusState(cells[table.status] ?? '');
      items.push(item(cells[table.title], read.state, read.why, i + 1, { type: cells[table.type] }));
      if (heading) heading.items += 1;
      return;
    }
    table = null;
    const box = CHECKBOX.exec(line);
    if (box && box[1].length < 2) {
      const mark = box[2];
      let state = mark === ' ' ? 'unstarted' : /[xX]/.test(mark) ? 'finished' : mark === '~' || mark === '/' ? 'in-progress' : 'unclear';
      let why = state === 'unclear' ? `It is marked [${mark}], which is not a state Playout reads.` : null;
      // An open box under a section that says it started, finished or waits: the section outweighs the box.
      if (state === 'unstarted' && heading?.read && heading.read.state !== 'unstarted') { state = 'unclear'; why = `Its box is open, but it is listed under "${plainWords(heading.text)}".`; }
      last = item(box[3], state, why, i + 1, { type: heading && BUG.test(heading.text) ? 'Bug' : undefined, detail: '' });
      if (heading) sectionOf.set(last, heading);
      items.push(last);
      if (heading) heading.items += 1;
      return;
    }
    const bullet = BULLET.exec(line);
    const said = heading?.read ?? (todoFile ? { state: 'unstarted', why: null } : null);
    if (bullet && said && !(roadmap && !heading?.read)) {
      last = item(bullet[1], said.state, said.why, i + 1, { type: heading && BUG.test(heading.text) ? 'Bug' : undefined, detail: '' });
      items.push(last);
      if (heading) heading.items += 1;
      return;
    }
    // A line indented under an item says more about it.
    if (last && /^\s{2,}\S/.test(line) && last.detail.length < 300) { last.detail = `${last.detail} ${plainWords(line.replace(CHECKBOX, '$3'))}`.trim(); return; }
    if (!line.trim()) return;
    last = null;
    const status = STATUS_LINE.exec(line);
    if (heading && status && !heading.status) heading.status = status[1];
  });
  // An open box under a section whose Status line says it started, finished or waits: the section outweighs the box.
  for (const [it, section] of sectionOf) {
    if (it.state !== 'unstarted' || !section.status) continue;
    if (statusState(section.status).state === 'unstarted') continue;
    it.state = 'unclear';
    it.why = `Its box is open, but its section says "Status: ${plainWords(section.status)}".`;
  }
  // A roadmap's sections are its items when they hold no list of their own: the state is what its Status line says.
  if (roadmap) {
    for (const s of sections.filter((x) => x.level === 2 && !x.items)) {
      const read = s.status ? statusState(s.status) : { state: 'unclear', why: 'No state found in its section.' };
      items.push(item(s.text, read.state, read.why, s.line));
    }
    items.sort((a, b) => a.line - b.line);
  }
  for (const it of items) if (it.type === undefined) delete it.type;
  const kept = items.filter((x) => x.title);
  return { items: kept, leftAlone: kept.length ? null : 'No open work found: no checkbox, status, or list under a heading that says its state.' };
}

// ---------- the proposal ----------

/** Why an item stays where it is, naming its files; `moved` names a BACKLOG.md by where its move put it. */
export function stayWords(state, sources, moved = false) {
  const where = [...new Set(sources.map((s) => (moved && s.to ? s.to : s.rel)))].join(', ');
  return { 'in-progress': `In progress in ${where}. Stays there.`, decision: `Waits on a decision in ${where}. Stays there.`, finished: `Finished in ${where}. Stays where it is.` }[state] ?? `No state found in ${where}. Stays where it is.`;
}

/** Letters for a backlog's IDs, from a name: the first letters of its words, else its first two letters. */
export function prefixFor(name) {
  const words = String(name ?? '').normalize('NFKD').replace(/[^A-Za-z0-9 ]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? words.map((w) => w[0]).join('') : (words[0] ?? 'IT').replace(/[0-9]/g, '').slice(0, 2);
  const prefix = letters.toUpperCase().replace(/^[0-9]+/, '').slice(0, 4);
  return prefix.length >= 2 ? prefix : `${prefix}X`.slice(0, 2).padEnd(2, 'X');
}

/** A new backlog in the shared format: the six statuses, finished rows kept until archived (section 14, decision 1). */
export function backlogSkeleton(name) {
  return [
    `# ${plainWords(name)} backlog`,
    '',
    'Open work, in priority order.',
    '',
    '## How this works',
    '',
    '- Each row links to an item folder, work/<ID>/. Give the folder path to the agent as its brief.',
    '- Status is one of Queued, In progress, Needs decision, Done, Installed, Deployed.',
    '- Done, Installed and Deployed are finished.',
    '- An imported item starts light: its title, where it came from and its desired behavior in plain words. Starting it fills it out.',
    '',
    '## Items',
    '',
    '| ID | Title | Type | Status |',
    '| --- | --- | --- | --- |',
    '',
  ].join('\n');
}

const sourceWords = (s) => `${s.to ?? s.rel}${s.to ? ` (moved there from ${s.rel})` : ''}${s.line ? `, line ${s.line}` : ''} in the folder "${s.label}"`;

/** The light shape of an imported item that has not started (section 14, decision 6): no scenario, no wireframe. */
export function lightItem(id, offer) {
  const [first, ...more] = offer.sources;
  const behavior = [offer.title, offer.detail].map((x) => plainWords(x)).filter(Boolean).join('. ').replace(/\.\./g, '.');
  return [
    `# ${id}: ${offer.title}`,
    '',
    offer.type,
    '',
    '## Source',
    '',
    `Copied from ${sourceWords(first)}. The source stays as it is.`,
    ...more.map((s) => `Also in ${sourceWords(s)}.`),
    '',
    '## Desired behavior',
    '',
    /[.!?]$/.test(behavior) ? behavior : `${behavior}.`,
    '',
  ].join('\n');
}

/**
 * Adds rows at the end of a backlog's table and changes no other byte: each new line takes the line ending the
 * table's last line has. Refused (null) when the file cannot be read with certainty.
 */
export function appendRows(text, rows) {
  const parsed = parseBacklog(text);
  if (parsed.readOnly || parsed.header < 0) return null;
  const lines = linesOf(text);
  const lastIndex = parsed.rows.length ? parsed.rows.at(-1).line : parsed.header + 1;
  const last = lines[lastIndex];
  const eol = last.eol || lines[parsed.header].eol || '\n';
  const columns = parsed.columns;
  const add = rows.map((r) => `| ${columns.map((c) => ({ ID: `[${r.id}](work/${r.id}/)`, Title: r.title, Type: r.type, Status: r.status, Category: r.category ?? '' })[c] ?? '').join(' | ')} |`);
  const at = last.end;
  // The last line has no ending: the new rows start on a line of their own, and the file still ends without one.
  return last.eol ? text.slice(0, at + last.eol.length) + add.map((r) => r + eol).join('') + text.slice(at + last.eol.length)
    : text.slice(0, at) + add.map((r) => eol + r).join('') + text.slice(at);
}

/**
 * Adds rows each at its place and changes no other byte (PL-528, docs/REPOSITORY-FORMAT.md section 2): above the
 * finished rows, which stay at the bottom, and in a backlog with a Category column after the last unfinished row of
 * its category or an earlier one, so rows keep running in category order. A row is { id, title, type, status,
 * category }. Each new line takes the line ending of the line it goes after. Refused (null) like appendRows.
 */
export function insertRows(text, rows) {
  let out = text;
  for (const row of rows) {
    const parsed = parseBacklog(out);
    if (parsed.readOnly || parsed.header < 0) return null;
    const categorized = parsed.columns.includes('Category');
    const rank = (category) => { const at = CATEGORIES.indexOf(category); return at < 0 ? CATEGORIES.length : at; };
    const before = parsed.rows.find((r) => r.role === 'finished' || (categorized && rank(r.category) > rank(row.category)));
    if (!before) { out = appendRows(out, [row]); if (out === null) return null; continue; }
    const lines = linesOf(out);
    const above = lines[before.line - 1];
    const eol = above?.eol || lines[before.line].eol || '\n';
    const cells = parsed.columns.map((c) => ({ ID: `[${row.id}](work/${row.id}/)`, Title: row.title, Type: row.type, Status: row.status, Category: row.category ?? '' })[c] ?? '');
    const at = lines[before.line].start;
    out = `${out.slice(0, at)}| ${cells.join(' | ')} |${eol}${out.slice(at)}`;
  }
  return out;
}

/** IDs written anywhere in a text, with this prefix. */
export const idsIn = (text, prefix) => [...String(text ?? '').matchAll(new RegExp(`\\b${prefix}-\\d+\\b`, 'g'))].map((m) => m[0]);

/** The prefix and width a backlog's rows use: the most common prefix, the widest number. */
export function idShape(rows, fallback) {
  const counts = new Map();
  let width = 3;
  for (const r of rows) {
    const m = /^([A-Z][A-Z0-9]*)-(\d+)$/.exec(r.id ?? '');
    if (!m) continue;
    counts.set(m[1], (counts.get(m[1]) ?? 0) + 1);
    width = Math.max(width, m[2].length);
  }
  const prefix = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? fallback;
  return { prefix, width };
}

/**
 * The proposal for a set of folders, read and never changed. Input:
 *   name, primary (label), placement 'primary' | 'each',
 *   folders: [{ label, project (has .playout/playout.json), git, files: [{ rel, kind, revision, text }],
 *              backlog: { text, revision } | null, workIds: [...], historyIds: [...] }],
 *   projectFiles: { 'playout.json': text, ... } what setting up would write (preview),
 *   selected: [item keys] to import, declined: [item keys] the owner declined before.
 * Returns { backlogs, changes, files, offered, excluded }. Changes: { id, kind: 'create'|'move'|'rewrite', label,
 * rel, to?, base, text, before?, why, needs?, files? }. Every other file read is in `files` with why it is left alone.
 */
export function proposeAdoption({ name, primary, placement = 'primary', folders, projectFiles = {}, selected = [], declined = [], prefix: wantedPrefix }) {
  const changes = [];
  const files = [];
  const main = folders.find((f) => f.label === primary) ?? folders[0];
  // Setting up: Playout's own files in the primary folder, one consent for the three of them.
  if (main.project) files.push({ label: main.label, rel: '.playout/', why: 'It is a Playout project already. Its settings stand.' });
  else {
    changes.push({ id: 'project', kind: 'create', label: main.label, rel: '.playout/', base: null, text: projectFiles['playout.json'] ?? '', files: Object.keys(projectFiles).map((f) => `.playout/${f}`), why: 'Playout keeps the project\'s settings and records here.' });
  }

  // Where each folder's items go, and what each target backlog needs.
  const targets = new Map(); // label → backlog target
  const targetOf = (label) => (placement === 'each' ? label : main.label);
  for (const folder of placement === 'each' ? folders : [main]) {
    const existing = folder.backlog && parseBacklog(folder.backlog.text);
    const usable = existing && !existing.readOnly && existing.header >= 0;
    const fallback = wantedPrefix && folder === main ? wantedPrefix : prefixFor(placement === 'each' && folders.length > 1 ? folder.label : name);
    const shape = usable ? idShape(existing.rows, fallback) : { prefix: fallback, width: 3 };
    const used = [...(usable ? existing.rows.map((r) => r.id).filter(Boolean) : []), ...(folder.workIds ?? []), ...(folder.historyIds ?? [])];
    const target = {
      label: folder.label, prefix: shape.prefix, width: shape.width, used, existing: usable ? existing : null,
      status: usable ? existing.vocabulary.waiting : 'Queued', titles: new Map(usable ? existing.rows.map((r) => [itemKey(r.title), r.id]) : []),
    };
    targets.set(folder.label, target);
    if (usable) {
      files.push({ label: folder.label, rel: 'BACKLOG.md', why: `It is a backlog in the shared format already. ${existing.rows.length ? `Its ${existing.rows.length} items stay as they are.` : ''}`.trim(), backlog: true });
      continue;
    }
    if (folder.backlog) {
      // A BACKLOG.md of another shape is in the way: moved aside, bytes unchanged, only if the owner accepts.
      changes.push({ id: `move:${folder.label}`, kind: 'move', label: folder.label, rel: 'BACKLOG.md', to: 'BACKLOG.before-playout.md', base: folder.backlog.revision, text: folder.backlog.text, why: `It is not a backlog in the shared format${existing?.problems?.length ? ` (${existing.problems[0]})` : ''}. Moving it aside makes room for one. Its bytes do not change, and Undo moves it back.` });
      target.after = `move:${folder.label}`;
    }
    changes.push({ id: `backlog:${folder.label}`, kind: 'create', label: folder.label, rel: 'BACKLOG.md', base: null, text: backlogSkeleton(placement === 'each' && folders.length > 1 ? `${name} ${folder.label}` : name), why: `${folders.length > 1 && placement === 'primary' ? `One backlog for every folder, in "${folder.label}".` : 'The backlog in the shared format, empty until you import items.'}${target.after ? ' It is made in place of the one moved aside to BACKLOG.before-playout.md, only if that move is accepted.' : ''}`, ...(target.after ? { needs: [target.after] } : {}) });
    target.create = `backlog:${folder.label}`;
  }

  // Items from every file, merged by title. The target backlog's own rows are there already.
  const byKey = new Map();
  for (const folder of folders) {
    const target = targets.get(targetOf(folder.label));
    for (const file of folder.files) {
      if (file.rel === 'BACKLOG.md' && target.label === folder.label && target.existing) continue;
      let read;
      if (file.rel === 'BACKLOG.md' && folder.backlog) {
        const parsed = parseBacklog(file.text);
        read = parsed.readOnly || parsed.header < 0 ? readPlanning(file.rel, file.text, file.kind) : {
          leftAlone: parsed.rows.length ? null : 'Its table has no items.',
          items: parsed.rows.map((r) => {
            const role = r.role;
            const state = role === 'waiting' ? 'unstarted' : role === 'in-progress' ? 'in-progress' : role === 'needs-decision' ? 'decision' : role === 'finished' ? 'finished' : 'unclear';
            return item(r.title, state, state === 'unclear' ? `Its status "${r.status}" is not one this backlog declares.` : null, r.line + 1, { type: r.type, sourceId: r.id });
          }),
        };
      } else read = readPlanning(file.rel, file.text, file.kind);
      if (read.leftAlone) { files.push({ label: folder.label, rel: file.rel, why: read.leftAlone }); continue; }
      files.push({ label: folder.label, rel: file.rel, why: `Read only: ${read.items.length} ${read.items.length === 1 ? 'item' : 'items'} found. Your file stays as it is.`, items: read.items.length });
      for (const it of read.items) {
        const key = itemKey(it.title);
        if (!key) continue;
        // A BACKLOG.md the plan moves aside: an imported item needs that move, so its source will be the moved file.
        const moved = file.rel === 'BACKLOG.md' && targets.get(folder.label)?.after ? { to: 'BACKLOG.before-playout.md' } : {};
        const source = { label: folder.label, rel: file.rel, line: it.line, state: it.state, ...moved, ...(it.sourceId ? { id: it.sourceId } : {}) };
        const seen = byKey.get(key);
        if (seen) {
          seen.sources.push(source);
          // One source that says it started or finished outweighs another that says it did not: never offered.
          if (seen.state !== it.state) {
            const states = new Set(seen.sources.map((s) => s.state));
            if (states.size > 1) { seen.state = 'unclear'; seen.why = `Its sources disagree: ${[...states].map((s) => STATE_WORDS[s].toLowerCase()).join(' and ')}.`; }
          }
          if (!seen.detail && it.detail) seen.detail = it.detail;
          continue;
        }
        byKey.set(key, { key, title: it.title, state: it.state, why: it.why, type: typeFor(it.title, it.type), detail: it.detail ?? '', sources: [source], target: target.label });
      }
    }
  }

  const offered = [];
  const excluded = [];
  for (const entry of byKey.values()) {
    const target = targets.get(entry.target);
    const there = target.titles.get(entry.key);
    if (there) excluded.push({ ...entry, reason: 'already', why: `Already in the backlog as ${there}.` });
    else if (entry.state !== 'unstarted') excluded.push({ ...entry, reason: entry.state, why: entry.why ?? stayWords(entry.state, entry.sources) }); else if (declined.includes(entry.key)) excluded.push({ ...entry, reason: 'declined', why: 'You declined it. Offered again only if you ask.' });
    else offered.push(entry);
  }

  // The import, for the items selected: a light item folder each, and its row in the target backlog.
  const picked = offered.filter((o) => selected.includes(o.key));
  const rowsFor = new Map();
  const itemChanges = [];
  for (const offer of picked) {
    const target = targets.get(offer.target);
    const id = nextId(target.prefix, target.width, target.used);
    target.used.push(id);
    offer.id = id;
    rowsFor.set(target.label, [...(rowsFor.get(target.label) ?? []), { id, title: offer.title, type: offer.type, status: target.status }]);
    itemChanges.push({ id: `item:${offer.key}`, kind: 'create', label: target.label, rel: `work/${id}/item.md`, base: null, text: lightItem(id, offer), why: `${offer.title}, imported as ${target.status}.`, import: true, key: offer.key, title: offer.title, needs: [target.create ?? `rows:${target.label}`] });
  }
  for (const [label, rows] of rowsFor) {
    const target = targets.get(label);
    if (target.create) {
      const change = changes.find((c) => c.id === target.create);
      // The structure was asked as the empty backlog; the rows are the import, chosen in its own preview.
      change.asked = change.text;
      change.text = appendRows(change.text, rows);
    } else {
      const folder = folders.find((f) => f.label === label);
      changes.push({ id: `rows:${label}`, kind: 'rewrite', label, rel: 'BACKLOG.md', base: folder.backlog.revision, before: folder.backlog.text, text: appendRows(folder.backlog.text, rows), why: `Adds ${rows.length} ${rows.length === 1 ? 'row' : 'rows'} at the end of the table for the items you import. No other byte changes. The original is kept, and Undo puts it back.`, import: true });
    }
  }
  changes.push(...itemChanges);
  // One row per file: a file the plan moves or rewrites is that change's row, not also a file left alone.
  const touched = new Set(changes.filter((c) => c.kind === 'move' || c.kind === 'rewrite').map((c) => `${c.label}\n${c.rel}`));
  for (let i = files.length - 1; i >= 0; i--) if (touched.has(`${files[i].label}\n${files[i].rel}`)) files.splice(i, 1);
  return {
    backlogs: [...targets.values()].map((t) => ({ label: t.label, prefix: t.prefix, status: t.status, existing: Boolean(t.existing), next: nextId(t.prefix, t.width, t.used) })),
    changes, files, offered, excluded,
  };
}

/** A diff of two texts as lines: [{ op: ' ' | '-' | '+', text }], the common start and end shown once. */
export function lineDiff(before, after) {
  const a = linesOf(before ?? '').map((l) => l.text);
  const b = linesOf(after ?? '').map((l) => l.text);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  return [
    ...a.slice(Math.max(0, start - 3), start).map((text) => ({ op: ' ', text })),
    ...a.slice(start, a.length - end).map((text) => ({ op: '-', text })),
    ...b.slice(start, b.length - end).map((text) => ({ op: '+', text })),
    ...a.slice(a.length - end, a.length - end + 3).map((text) => ({ op: ' ', text })),
  ];
}

// ---------- after Undo ----------

const shellWord = (p) => (/^[\w./@+-]+$/.test(p) ? p : `'${p.replace(/'/g, `'\\''`)}'`);

/**
 * After Undo, what to say about each recovery commit: it stays in Git, and the commands that drop it. `latest` works
 * while it is still the folder's latest commit and keeps every file as it is now (it unstages, it changes no file);
 * `later` records the Undo as a new commit of only those files. `git revert` refuses here, because Undo already put
 * the files back. Playout runs none of these.
 */
export function recoveryCommitNote(commits = []) {
  return commits.filter((c) => c.sha).map((c) => ({
    label: c.label,
    sha: c.sha,
    words: `The recovery commit ${c.sha.slice(0, 7)} in "${c.label}" is still in Git. Git shows the adopted files as deleted or changed compared with it.`,
    latest: 'git reset HEAD~1',
    later: `git commit -m "Undo adopting into Playout" -- ${(c.files ?? []).map(shellWord).join(' ')}`,
  }));
}

/** The recovery commits left by the rounds the latest Undo reversed (Undo all goes over every round at once). */
export function undoneCommits(rounds = []) {
  const last = rounds.at(-1);
  if (!last?.undone) return [];
  return rounds.filter((r) => r.undone === last.undone).flatMap((r) => r.commits ?? []).filter((c) => c.sha);
}

// ---------- what will not be made ----------

const actionOf = (c) => (c.kind === 'move' ? `moving ${c.rel} aside` : c.id === 'project' ? 'setting up .playout/' : c.id.startsWith('rows:') ? `adding its row to ${c.rel}` : `creating ${c.rel}`);
const answered = (d) => ({ decline: 'declined', postpone: 'postponed' })[d] ?? 'have not answered';

/**
 * Accepted changes that cannot be made because a change they need is not accepted: [{ id, rel, label, title?,
 * why }], in the order given. The reason names the action that is missing and the answer that stopped it, once.
 */
export function blockedBy(changes, decisionOf = (c) => c.decision) {
  const byId = new Map(changes.map((c) => [c.id, c]));
  const root = (c, seen = new Set()) => {
    for (const n of c.needs ?? []) {
      const need = byId.get(n);
      if (!need || decisionOf(need) !== 'accept') return need ?? { id: n, rel: n, kind: 'create' };
      if (seen.has(n)) continue;
      seen.add(n);
      const deeper = root(need, seen);
      if (deeper) return deeper;
    }
    return null;
  };
  return changes.filter((c) => decisionOf(c) === 'accept').map((c) => {
    const missing = root(c);
    if (!missing) return null;
    const who = c.import && c.kind === 'create' ? 'Not imported' : 'Not made';
    return { id: c.id, rel: c.rel, label: c.label, ...(c.title ? { title: c.title } : {}), why: `${who}: it needs ${actionOf(missing)}, which you ${answered(decisionOf(missing))}.` };
  }).filter(Boolean);
}

/** The files the latest Undo kept because they changed since, each named once: [{ label, rel, why }]. */
export function undoneKept(rounds = []) {
  const last = rounds.at(-1);
  if (!last?.undone) return [];
  const seen = new Map();
  for (const r of rounds.filter((x) => x.undone === last.undone)) for (const k of r.kept ?? []) seen.set(`${k.label}\n${k.rel}`, k);
  return [...seen.values()];
}
