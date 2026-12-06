// A repository's backlog as docs/REPOSITORY-FORMAT.md agrees it: BACKLOG.md with one table read by header,
// "How this works" declarations, and one file per question in work/<ID>/decisions/D-NN.md.
// Pure: no file system. The server, the checker (work/check.mjs) and the browser read and patch the same way.
//
// A patch changes only the cells or lines it means to change and keeps every other byte: prose, unknown columns,
// alignment spaces, blank lines, the BOM and each line's own ending. An edit that cannot be made that way is refused.

export class BacklogRefused extends Error {
  constructor(message, fields = {}) {
    super(message);
    this.name = 'BacklogRefused';
    this.fields = fields;
  }
}

const refuse = (message, fields) => { throw new BacklogRefused(message, fields); };

export const REQUIRED_COLUMNS = ['ID', 'Title', 'Type', 'Status'];
// The two sets known before any declaration (section 4): ShapeShiftr2's six and Playout's Open-era three.
export const SHARED_STATUSES = ['Queued', 'In progress', 'Needs decision', 'Done', 'Installed', 'Deployed'];
export const SHARED_FINISHED = ['Done', 'Installed', 'Deployed'];
export const LEGACY_STATUSES = ['Open', 'In progress', 'Needs decision'];
// The optional Category column (section 2), in priority order: rows run in this order, smallest first within one.
export const CATEGORIES = ['Serious bugs', 'UI/UX', 'Moderate bugs', 'Enhancements', 'New features', 'Minor bugs'];
// item.md header lines after the type line (section 2): Category, Parent, Blocks, Serves, Changes.
export const HEADER_KEYS = ['Category', 'Parent', 'Blocks', 'Serves', 'Changes'];
const ID_CELL = /^\[([A-Z][A-Z0-9]*-\d+)\]\(work\/([A-Z][A-Z0-9]*-\d+)\/\)$/;

/** Lines with their offsets and their own endings: { text, start, end (after the text), eol }. */
export function linesOf(text) {
  const out = [];
  const pattern = /([^\r\n]*)(\r\n|\n|\r|$)/g;
  let match;
  while ((match = pattern.exec(text)) && match.index < text.length) {
    out.push({ text: match[1], start: match.index, end: match.index + match[1].length, eol: match[2] });
    if (!match[2]) break;
  }
  return out;
}

/**
 * Whether the text holds a Git conflict: a `<<<<<<<` line outside a code fence (or inside a `gherkin` fence, where an
 * item's Definition of done lives) and any later `>>>>>>>` line, fenced or not, since a conflict can split a fence.
 * A lone `=======` is a setext heading's underline, and markers quoted in another fence are an example.
 */
export function hasConflictMarkers(text) {
  let fence = null;
  let counted = false;
  let open = false;
  for (const line of String(text ?? '').split(/\r\n|\n|\r/)) {
    const marker = /^(?:<{7}|>{7})(?: |$)/.test(line) ? line[0] : null;
    if (marker === '>' && open) return true;
    const f = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !f[2].trim()) fence = null;
      else if (marker === '<' && counted) open = true;
    } else if (f && !(f[1][0] === '`' && f[2].includes('`'))) {
      // A backtick fence's info string has no backtick (CommonMark): ```x``` text is inline code, not a fence.
      fence = f[1];
      counted = /^gherkin\b/i.test(f[2].trim());
    } else if (marker === '<') open = true;
  }
  return false;
}

/** The cells of a table line with their offsets in the line, or null when it is not a table line. */
function cellsOf(line) {
  const first = line.indexOf('|');
  if (first < 0 || line.slice(0, first).trim()) return null;
  const bars = [];
  for (let i = first; i < line.length; i++) if (line[i] === '|') bars.push(i);
  const closed = !line.slice(bars.at(-1) + 1).trim();
  const ends = closed ? bars : [...bars, line.length];
  const cells = [];
  for (let i = 0; i + 1 < ends.length; i++) {
    const raw = line.slice(ends[i] + 1, ends[i + 1]);
    const lead = raw.length - raw.trimStart().length;
    cells.push({ value: raw.trim(), start: ends[i] + 1 + lead, end: ends[i] + 1 + lead + raw.trim().length });
  }
  return cells;
}

/** A list in words: "A, B and C" or "A, B or C" → ['A', 'B', 'C']. */
const listed = (words) => words.split(/,\s*(?:and\s+|or\s+)?|\s+(?:and|or)\s+/).map((w) => w.trim()).filter(Boolean);

/**
 * What "How this works" declares (section 4), or nulls: { statuses: string[]|null, finished: string[]|null,
 * customAnswers: boolean }. Only these lines are read; the rest of the prose is for people.
 */
export function declarationsOf(text) {
  const section = howThisWorks(text);
  let statuses = null, finished = null, customAnswers = false;
  // Each declaration is the first sentence of its line; more prose may follow it on the same line.
  for (const line of section) {
    const status = /^\s*[-*]\s+Status is one of ([^.]+?)(?:\.(?:\s|$)|\s*$)/.exec(line);
    if (status) statuses = listed(status[1]);
    const done = /^\s*[-*]\s+([^.]+?) (?:are|is) finished(?:\.|\s*$)/.exec(line);
    if (done) finished = listed(done[1]);
    if (/^\s*[-*]\s+Custom answers: Choice Other with Own answer(?:\.|\s*$)/.test(line)) customAnswers = true;
  }
  return { statuses, finished, customAnswers };
}

/** The list lines of "How this works", up to the next heading or the table. */
function howThisWorks(text) {
  const lines = linesOf(text).map((l) => l.text);
  const head = lines.findIndex((l) => /^#{1,6}\s+How this works\s*$/i.test(l));
  const section = [];
  if (head >= 0) {
    for (const line of lines.slice(head + 1)) {
      if (/^#{1,6}\s/.test(line) || line.trimStart().startsWith('|')) break;
      section.push(line);
    }
  }
  return section;
}

/**
 * The format rules a writer keeps to, as this backlog's "How this works" declares them (section 4): today only the
 * words no heading may use. `{ forbiddenHeadings: string[] }`, empty when the backlog declares none.
 */
export function formatRules(text) {
  let forbiddenHeadings = [];
  for (const line of howThisWorks(text ?? '')) {
    // PL-206: "- No heading uses the words Plan or Steps." One sentence, its words listed as statuses are.
    const words = /^\s*[-*]\s+No heading uses the words? ([^.]+?)(?:\.(?:\s|$)|\s*$)/.exec(line);
    if (words) forbiddenHeadings = listed(words[1].replace(/["“”`]/g, ''));
  }
  return { forbiddenHeadings };
}

/** The forbidden words markdown `text` uses in a heading (whole words, any case), each once, in the rules' order. */
export function forbiddenHeadingWords(text, rules) {
  const headings = [...String(text ?? '').matchAll(/^#{1,6}\s+(.+)$/gm)].map((m) => m[1]);
  const word = (w) => new RegExp(`(?:^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu');
  return (rules?.forbiddenHeadings ?? []).filter((w) => headings.some((h) => word(w).test(h)));
}

/**
 * The statuses a client may read and write here, and what each means: { known, writable, finished, waiting, declared }.
 * With no declaration, both known sets are read, and a client writes only labels of the set the file already uses
 * (section 4): the Open-era set when a row says Open, the shared six otherwise, never a mix. A file that uses both
 * sets' own labels already takes only the labels they share, and its waiting status. The waiting status is Open when
 * a row says Open and none says Queued, Queued otherwise.
 */
export function statusVocabulary(declarations, rows = []) {
  const declared = Boolean(declarations?.statuses?.length);
  if (declared) {
    return { declared, known: declarations.statuses, writable: declarations.statuses, finished: declarations.finished ?? [], waiting: declarations.statuses[0] };
  }
  const both = LEGACY_STATUSES.filter((x) => SHARED_STATUSES.includes(x)); // In progress, Needs decision
  const own = (set) => rows.some((r) => set.includes(r.status) && !both.includes(r.status));
  const legacy = own(LEGACY_STATUSES);
  const shared = own(SHARED_STATUSES);
  const waiting = legacy && !rows.some((r) => r.status === 'Queued') ? 'Open' : 'Queued';
  const writable = legacy && shared ? [waiting, ...both] : legacy ? LEGACY_STATUSES : SHARED_STATUSES;
  return { declared, known: [...new Set([...SHARED_STATUSES, ...LEGACY_STATUSES])], writable, finished: SHARED_FINISHED, waiting };
}

/** 'waiting' | 'in-progress' | 'needs-decision' | 'finished' | null (shown as written, never written by a client). */
export function statusRole(vocabulary, status) {
  if (!vocabulary.known.includes(status)) return null;
  if (status === 'In progress') return 'in-progress';
  if (status === 'Needs decision') return 'needs-decision';
  if (vocabulary.finished.includes(status)) return 'finished';
  if (status === vocabulary.waiting || (!vocabulary.declared && (status === 'Open' || status === 'Queued'))) return 'waiting';
  return null;
}

/**
 * Reads BACKLOG.md. Never throws: what cannot be read is a problem in `problems`, and a row that cannot be read is
 * shown as written. Returns { bom, declarations, vocabulary, columns, header, rows, problems, conflict }.
 * Each row: { id, title, type, status, area, cells: { [column]: value }, line, extra: { [unknown column]: value } }.
 */
export function parseBacklog(text) {
  const problems = [];
  const bom = text.startsWith('﻿');
  const conflict = hasConflictMarkers(text);
  if (conflict) problems.push('BACKLOG.md has Git conflict markers');
  const lines = linesOf(text);
  const declarations = declarationsOf(text);
  let header = -1;
  let columns = [];
  let broken = false; // a table Playout cannot be sure it reads as its author meant
  for (const [index, line] of lines.entries()) {
    const cells = cellsOf(line.text);
    if (!cells) continue;
    const labels = cells.map((c) => c.value);
    if (REQUIRED_COLUMNS.every((c) => labels.includes(c))) {
      header = index;
      columns = labels;
      break;
    }
  }
  const rows = [];
  if (header < 0) {
    problems.push(`BACKLOG.md has no table with the columns ${REQUIRED_COLUMNS.join(', ')}`);
  } else {
    const separator = cellsOf(lines[header + 1]?.text ?? '');
    if (!separator || separator.length !== columns.length || !separator.every((c) => /^:?-{3,}:?$/.test(c.value))) {
      problems.push('BACKLOG.md: the table header is not followed by a separator row');
      broken = true;
    }
    const seen = new Set();
    for (let index = header + 2; index < lines.length; index++) {
      const cells = cellsOf(lines[index].text);
      if (!cells) break;
      const row = { line: index, cells: {}, extra: {}, problems: [] };
      // A row of another shape (a "|" in a title, a cell left out): which cell is which is not known, so the whole
      // file is read only (section 6).
      if (cells.length !== columns.length) {
        row.problems.push(`row has ${cells.length} cells, the header has ${columns.length}`);
        broken = true;
      }
      columns.forEach((column, i) => {
        const value = cells[i]?.value ?? '';
        row.cells[column] = value;
        if (![...REQUIRED_COLUMNS, 'Area'].includes(column)) row.extra[column] = value;
      });
      const match = ID_CELL.exec(row.cells.ID);
      // A row Playout cannot name for certain (an ID cell that does not link its folder, no title) makes the file read
      // only too. A status this backlog does not declare is shown as written instead (section 4), and never written.
      if (!match || match[1] !== match[2]) row.problems.push(`the ID cell does not link its own work folder: ${row.cells.ID}`);
      if (!match) {
        problems.push(`BACKLOG.md: the ID cell "${row.cells.ID}" does not link its own work folder`);
        broken = true;
      }
      // A link whose text names one item and whose folder another: which one the row means is not known.
      if (match && match[1] !== match[2]) {
        problems.push(`BACKLOG.md: ${match[1]} links the folder work/${match[2]}/`);
        broken = true;
      }
      row.id = match?.[1] ?? null;
      row.title = row.cells.Title;
      row.type = row.cells.Type;
      row.status = row.cells.Status;
      row.area = columns.includes('Area') ? row.cells.Area : undefined;
      row.category = columns.includes('Category') ? row.cells.Category : undefined;
      // One ID on two rows: which row is the item is not known, so the whole file is read only (section 6).
      if (row.id && seen.has(row.id)) {
        row.problems.push(`${row.id} is listed twice`);
        problems.push(`BACKLOG.md: ${row.id} is listed twice`);
        broken = true;
      }
      if (row.id) seen.add(row.id);
      if (cells.length !== columns.length) problems.push(`BACKLOG.md: the row of ${row.id ?? `line ${index + 1}`} has ${cells.length} cells, the header has ${columns.length}`);
      if (!row.title) {
        row.problems.push('no title');
        problems.push(`BACKLOG.md: ${row.id ?? `line ${index + 1}`} has no title`);
        broken = true;
      }
      rows.push(row);
    }
  }
  const twice = columns.filter((c, i) => columns.indexOf(c) !== i);
  if (twice.length) problems.push(`BACKLOG.md: the column ${[...new Set(twice)].join(', ')} is named twice`);
  const vocabulary = statusVocabulary(declarations, rows);
  for (const row of rows) {
    row.role = statusRole(vocabulary, row.status);
    if (!row.role) row.problems.push(`status "${row.status}" is not one this backlog declares`);
  }
  // A file Playout cannot read with certainty is shown as written and never patched.
  const readOnly = conflict || twice.length > 0 || broken;
  return { bom, conflict, readOnly, declarations, vocabulary, columns, header, rows, problems };
}

/**
 * Whether an item.md is in the light shape of an imported item that has not started (Lane's decision 6): only the
 * sections Source and Desired behavior, and no scenario. Valid only while the item waits.
 */
export function isLightItem(text) {
  const item = String(text ?? '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  return [...item.matchAll(/^## ([^\n]+)$/gm)].map((m) => m[1]).join('\n') === 'Source\nDesired behavior' && !item.includes('```gherkin');
}

/** Files and `item.md` headings by type (section 2). */
export const ITEM_FORMS = {
  Bug: { files: ['item.md'], headings: ['Current behavior', 'Desired behavior', 'Definition of done'] },
  Enhancement: { files: ['item.md', 'wireframe.html'], headings: ['Desired behavior', 'Desired user experience and UI', 'Definition of done'] },
  'UI refactor': { files: ['item.md', 'current.html', 'wireframe.html'], headings: ['Intent', 'Definition of done'] },
};

/**
 * What an item still lacks of its full form (section 2), in words: each required file not in `files`, and each
 * required heading that is not there in order with text under it. Extra sections are kept and allowed. An
 * Enhancement that says "No UI change" needs no wireframe. An unknown type lacks nothing this can name. A UI
 * refactor's `current` (the text of current.html) also lacks each image it shows from the item's folder for which
 * `has(path)` is false (decoded paths inside the folder, such as shots/my home.png; by default, those in `files`).
 */
export function missingForm(type, text, files, current = '', has = (name) => files.includes(name)) {
  const form = ITEM_FORMS[type];
  if (!form) return [];
  const item = String(text ?? '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const found = [...item.matchAll(/^## ([^\n]+)\n/gm)];
  const sections = found.map((m, i) => ({ heading: m[1].trim(), body: item.slice(m.index + m[0].length, found[i + 1]?.index).trim() }));
  const noUI = type === 'Enhancement' && /^No UI change\b/.test(sections.find((x) => x.heading === 'Desired user experience and UI')?.body ?? '');
  const missing = form.files.filter((name) => !files.includes(name) && !(noUI && name === 'wireframe.html'));
  if (type === 'UI refactor') {
    // As work/check.mjs reads them. A link to another site or a data: image is not the folder's to hold.
    for (const [, src] of String(current ?? '').matchAll(/<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)) {
      if (/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(src)) continue;
      let name = src.replace(/[?#].*$/, '').replace(/^(?:\.\/)+/, '');
      try { name = decodeURIComponent(name); } catch { /* a stray % is a literal one */ }
      if (!has(name) && !missing.includes(`current.html image ${name}`)) missing.push(`current.html image ${name}`);
    }
  }
  let at = 0;
  for (const heading of form.headings) {
    const index = sections.findIndex((x, i) => i >= at && x.heading === heading);
    if (index < 0 || !sections[index].body) missing.push(`## ${heading}`);
    else at = index + 1;
  }
  return missing;
}

/** The next unused ID: one more than the highest ever used, `used` including deleted ones (folders, Git). */
export function nextId(prefix, width, used) {
  const highest = Math.max(0, ...used.map((id) => Number(new RegExp(`^${prefix}-(\\d+)$`).exec(id)?.[1] ?? 0)));
  return `${prefix}-${String(highest + 1).padStart(width, '0')}`;
}

/**
 * Changes one cell of one row, and nothing else. `expected` is the value the writer read: if the cell holds
 * anything else now, the write is refused, so a change made since is never overwritten.
 */
export function patchCell(text, id, column, expected, next) {
  if (hasConflictMarkers(text)) refuse('BACKLOG.md has Git conflict markers. Resolve them first.', { reason: 'conflict-markers' });
  if (/[|\r\n]/.test(next)) refuse(`A ${column} cell cannot hold a line break or "|".`);
  const parsed = parseBacklog(text);
  if (parsed.readOnly) refuse(`BACKLOG.md cannot be changed until it is fixed: ${parsed.problems.join('; ')}.`, { reason: 'invalid' });
  const index = parsed.columns.indexOf(column);
  if (index < 0) refuse(`BACKLOG.md has no ${column} column.`);
  const found = parsed.rows.filter((r) => r.id === id);
  if (!found.length) refuse(`${id} is not in BACKLOG.md.`, { reason: 'missing' });
  if (found.length > 1) refuse(`${id} is listed twice in BACKLOG.md. Fix the file first.`, { reason: 'duplicate' });
  const row = found[0];
  // A row whose cells do not line up with the header (a "|" in a title, a cell left out) cannot be patched by position.
  const cells = cellsOf(linesOf(text)[row.line].text);
  if (cells.length !== parsed.columns.length || !cells[index]) {
    refuse(`${id}'s row in BACKLOG.md has ${cells.length} cells and the header has ${parsed.columns.length}. Fix the row first.`, { reason: 'invalid' });
  }
  if (row.cells[column] !== expected) {
    refuse(`${id}'s ${column} is "${row.cells[column]}" now, not "${expected}".`, { reason: 'stale', current: row.cells[column] });
  }
  const line = linesOf(text)[row.line];
  const cell = cells[index];
  return text.slice(0, line.start + cell.start) + next + text.slice(line.start + cell.end);
}

/**
 * Sets one item's status, checking the old value and that a client may write the new one (section 4). `open`: the
 * item has an open question (an Open decision, or an older inline one). Needs decision holds exactly while it does.
 */
export function patchStatus(text, id, from, to, { open = false } = {}) {
  const { vocabulary } = parseBacklog(text);
  if (!vocabulary.writable.includes(to) || !statusRole(vocabulary, to)) refuse(`"${to}" is not a status this backlog uses (${vocabulary.writable.join(', ')}).`, { reason: 'unknown-status' });
  if (to === 'Needs decision' && !open) refuse(`${id} has no open question, so it cannot be Needs decision: file a decision first.`, { reason: 'no-question' });
  if (to !== 'Needs decision' && open) refuse(`${id} has an open question, so it stays Needs decision until the question is answered.`, { reason: 'open-question' });
  return patchCell(text, id, 'Status', from, to);
}

// ---------- decisions ----------

const DECISION_FILE = /^D-(\d{2,})\.md$/;
/** An item.md's `## ` sections in file order, each with its text as written (trimmed): [{ heading, text }]. */
export function itemSections(text) {
  const item = String(text ?? '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const found = [...item.matchAll(/^## ([^\n]+)\n?/gm)];
  return found.map((m, i) => ({ heading: m[1].trim(), text: item.slice(m.index + m[0].length, found[i + 1]?.index).trim() }));
}

// The item's description section (section 2): Desired behavior (Bug, Enhancement and the light shape) or Intent (UI refactor).
const SUMMARY_FROM = ['Desired behavior', 'Intent'];
const SUMMARY_MAX = 200;
const cut = (line) => (line.length <= SUMMARY_MAX ? line : `${line.slice(0, SUMMARY_MAX).replace(/\s+\S*$/, '')}...`);

/**
 * One line that says what an item is about, taken only from its description section (Desired behavior or Intent):
 * its first line of prose, skipping headings, code and "Depends on:", "Runs in parallel" and "Decision needed:"
 * lines; else the name of its first Scenario. Never from another section. Null when there is none. Cut at a word
 * with "..." past 200 characters.
 */
export function itemSummary(text) {
  const sections = itemSections(text);
  const body = SUMMARY_FROM.map((h) => sections.find((s) => s.heading === h)?.text).find((t) => t !== undefined) ?? '';
  let fenced = false;
  let scenario = null;
  for (const raw of body.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('```')) { fenced = !fenced; continue; }
    if (fenced) {
      scenario ??= /^Scenario(?: Outline)?:\s*(.+)$/.exec(line)?.[1] ?? null;
      continue;
    }
    if (!line || /^(#|\||<|Depends on:|Runs in parallel|Decision needed:)/i.test(line)) continue;
    return cut(line.replace(/^[-*]\s+|^\d+\.\s+/, ''));
  }
  return scenario && cut(scenario);
}

export const decisionNumber = (name) => DECISION_FILE.exec(name)?.[1] ?? null;

/** The next D-NN for an item whose decisions folder holds `names`. Numbers are never reused. */
export function nextDecision(names) {
  const highest = Math.max(0, ...names.map((n) => Number(decisionNumber(n) ?? 0)));
  return `D-${String(highest + 1).padStart(2, '0')}`;
}

/** Sections of a markdown file by its `## ` headings: [{ heading, line (of the heading), from, to (line indexes of the body) }]. */
function sectionsOf(lines) {
  const heads = [];
  lines.forEach((l, i) => { const m = /^## (.+?)\s*$/.exec(l.text); if (m) heads.push({ heading: m[1], line: i }); });
  return heads.map((h, i) => ({ ...h, from: h.line + 1, to: heads[i + 1]?.line ?? lines.length }));
}

const BLANK_EDGE = /^[ \t]*(?:\r\n|\n|\r)|(?:\r\n|\n|\r)[ \t]*$/;

/**
 * Reads the `## Answer` body: { choice, own, decided, note, unknown: string[] }. `own` is the Own answer text
 * exactly as stored: its lines without their four-space indent, blank lines kept, never trimmed or wrapped.
 */
export function parseAnswer(bodyLines, breaks = []) {
  const answer = { choice: null, own: null, decided: null, note: null, unknown: [] };
  for (let i = 0; i < bodyLines.length; i++) {
    const line = bodyLines[i];
    let m;
    if ((m = /^Choice: (.*)$/.exec(line)) && answer.choice === null) answer.choice = m[1];
    else if (/^Own answer:[ \t]*$/.test(line) && answer.own === null) {
      const body = [];
      const indented = [];
      let j = i + 1;
      for (; j < bodyLines.length; j++) {
        const next = bodyLines[j];
        if (next.startsWith('    ')) body.push(next.slice(4));
        else if (/^[ \t]*$/.test(next)) body.push('');
        else break;
        indented.push(next.startsWith('    '));
      }
      // Blank lines after the text that are not indented separate it from the next field: they are layout, not
      // words. An indented blank line is part of the words and is kept (parseDecision shows it as a problem).
      while (body.length && !indented.at(-1)) { body.pop(); indented.pop(); }
      // Each line break inside the words is the one written (section 3.1: read back byte for byte).
      answer.own = body.map((line, k) => (k ? (breaks[i + k] || '\n') : '') + line).join('');
      i = j - 1;
    } else if ((m = /^Decided: (.*)$/.exec(line)) && answer.decided === null) answer.decided = m[1];
    else if ((m = /^Note: (.*)$/.exec(line)) && answer.note === null) answer.note = m[1];
    else if (line.trim()) answer.unknown.push(line);
  }
  return answer;
}

/**
 * Reads one D-NN file. Never throws. Returns { id, title, status, question, options: [{ letter, text }],
 * recommendation, recommendationWhy, answer, outcome, problems } where outcome is 'open' | 'option' | 'own' | 'unrecognized' | 'invalid'.
 * `customAnswers`: the backlog declares Choice Other with Own answer. Without it, "Choice: Other" with no Own answer
 * is an older free-text answer: unrecognized, shown with its exact text, never an option.
 */
export function parseDecision(text, name = '', { customAnswers = false } = {}) {
  const problems = [];
  if (hasConflictMarkers(text)) problems.push('has Git conflict markers');
  const lines = linesOf(text);
  const title = /^# (D-\d{2,}): (.*)$/.exec(lines[0]?.text.replace(/^﻿/, '') ?? '');
  if (!title) problems.push('first line is not "# D-NN: <title>"');
  const wanted = decisionNumber(name);
  if (title && wanted && title[1] !== `D-${wanted}`) problems.push(`the title says ${title[1]}`);
  const sections = sectionsOf(lines);
  // A Status line however it is spelled ("status:open" too) is read, so a question that says open is never missed.
  const statusLines = lines.filter((l, i) => /^status:/i.test(l.text) && (!sections.length || i < sections[0].line));
  const status = statusLines.length ? statusLines[0].text.replace(/^status:/i, '').trim() : null;
  const open = /^open$/i.test(status ?? '');
  const exact = statusLines.length === 1 && /^Status: (?:Open|Decided)$/.test(statusLines[0].text.trimEnd());
  if (statusLines.length > 1) problems.push('has two "Status:" lines');
  if (!['Open', 'Decided'].includes(status)) problems.push('Status is not Open or Decided');
  else if (!exact && statusLines.length === 1) problems.push('the Status line is not written "Status: Open" or "Status: Decided"');
  const body = (heading) => {
    const s = sections.find((x) => x.heading === heading);
    return s ? lines.slice(s.from, s.to).map((l) => l.text) : null;
  };
  const questionLines = body('Question');
  const optionLines = body('Options') ?? [];
  const answerLines = body('Answer');
  const answerSection = sections.find((x) => x.heading === 'Answer');
  const answerBreaks = answerSection ? lines.slice(answerSection.from, answerSection.to).map((l) => l.eol) : [];
  const order = sections.map((s) => s.heading).filter((h) => ['Question', 'Options', 'Answer'].includes(h));
  const shaped = order.join() === 'Question,Options,Answer';
  if (!shaped) problems.push('needs the sections ## Question, ## Options, ## Answer, each once and in that order');
  const question = (questionLines ?? []).join('\n').trim();
  if (questionLines && !question) problems.push('empty Question');
  const emptyQuestion = Boolean(questionLines) && !question;
  // An option is a whole line: "label. text", "label text" and "label" are all the option's text (section 3).
  const options = optionLines.map((l) => /^- ([A-Z]): (.*)$/.exec(l)).filter(Boolean).map((m) => ({ letter: m[1], text: m[2] }));
  const letters = options.map((o) => o.letter);
  const twice = new Set(letters).size !== letters.length;
  if (twice) problems.push('an option letter is used twice');
  const recommendationLine = optionLines.find((l) => /^Recommendation: /.test(l));
  const recommended = recommendationLine ? /^Recommendation: ([A-Z]|none)\b[.,:;]?\s*(.*)$/.exec(recommendationLine.trimEnd()) : null;
  const recommendation = recommended?.[1] ?? null;
  // The reason after the letter ("A. why", "A, why"), as written; null when there is none.
  const recommendationWhy = recommended?.[2] || null;
  const answer = parseAnswer(answerLines ?? [], answerBreaks);
  let outcome = 'invalid';
  if (status === 'Open') {
    // Lines the format does not name may stand in an Open answer (section 3); a field there means it was answered.
    if ([answer.choice, answer.own, answer.decided, answer.note].some((v) => v !== null)) problems.push('Open but the Answer has a Choice, Own answer, Decided or Note line');
    else outcome = 'open';
  } else if (status === 'Decided') {
    if (!answer.choice) problems.push('Decided but no "Choice:" line');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(answer.decided ?? '')) problems.push('Decided but no "Decided: YYYY-MM-DD" line');
    if (answer.choice && answer.decided) {
      if (answer.choice === 'Other') {
        if (answer.note !== null) problems.push('a custom answer has no "Note:" line: the words say it all');
        // Own words never start or end with an empty line (the writer refuses them, section 3.1): such a file is
        // read as written and shown, never trimmed.
        if (answer.own !== null && answer.own.trim() && BLANK_EDGE.test(answer.own)) problems.push('the Own answer starts or ends with an empty line');
        else if (answer.own !== null && answer.own.trim()) outcome = 'own';
        else if (customAnswers) problems.push('Choice Other needs "Own answer:" then a body indented four spaces');
        else outcome = 'unrecognized';
      } else if (letters.includes(answer.choice)) outcome = 'option';
      // A letter that is not listed, or free text: shown with its exact text, never mapped to an option.
      else outcome = 'unrecognized';
    }
  }
  // Conflict markers, a title naming another D-NN, missing or misordered sections, or one letter for two options:
  // shown read only, never answered.
  if (hasConflictMarkers(text) || !title || (wanted && title[1] !== `D-${wanted}`) || !shaped || twice || statusLines.length > 1 || (statusLines.length === 1 && !exact) || emptyQuestion) outcome = 'invalid';
  return { id: title?.[1] ?? (wanted ? `D-${wanted}` : null), title: title?.[2] ?? '', status, open, question, options, recommendation, recommendationWhy, answer, outcome, problems };
}

/**
 * Text of an answer in the person's own words that the format can hold exactly, or a refusal. Line breaks are
 * kept; a first or last blank line would read back as layout, so it is refused rather than changed.
 */
function ownLines(text) {
  if (typeof text !== 'string' || !text.trim()) refuse('Write the answer in your own words.');
  const lines = linesOf(text);
  if (/[\r\n]$/.test(text)) lines.push({ text: '', eol: '' });
  if (!lines[0].text.trim() || !lines.at(-1).text.trim()) refuse('An answer in your own words cannot start or end with an empty line.');
  return lines;
}

/**
 * Answers an Open decision. Touches only the `Status:` line and the `## Answer` body (section 3).
 * `answer`: { choice: 'A'..'Z' | 'Other', own?, note?, date: 'YYYY-MM-DD' }. `customAnswers`: the backlog declares
 * Choice Other with Own answer. A decided file is refused: changing an answer is a separate action.
 */
export function answerDecision(text, answer, { customAnswers = false } = {}) {
  const parsed = parseDecision(text);
  if (hasConflictMarkers(text)) refuse('This decision has Git conflict markers. Resolve them first.', { reason: 'conflict-markers' });
  if (parsed.outcome !== 'open') {
    refuse(parsed.status === 'Decided' ? 'This decision was answered already.' : `This decision cannot be answered: ${parsed.problems.join('; ')}.`, { reason: parsed.status === 'Decided' ? 'decided' : 'invalid' });
  }
  const { choice, own, note, date } = answer ?? {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) refuse('An answer needs the day it was given.');
  const fields = [];
  if (choice === 'Other') {
    if (!customAnswers) refuse('This backlog does not take answers in your own words. Pick one of the options.', { reason: 'no-custom-answers' });
    if (note) refuse('An answer in your own words takes no note: put what matters into the answer itself.');
    const lines = ownLines(own);
    // One field holding every line, each with the break the person wrote: the words are stored exactly.
    fields.push('Choice: Other', 'Own answer:', lines.map((l) => (l.text === '' ? '' : `    ${l.text}`) + l.eol).join(''));
  } else {
    if (!parsed.options.some((o) => o.letter === choice)) refuse(`"${choice}" is not one of this decision's options.`);
    if (own) refuse('Own words go with Choice Other.');
    fields.push(`Choice: ${choice}`);
  }
  fields.push(`Decided: ${date}`);
  if (note !== undefined && note !== null && note !== '') {
    if (typeof note !== 'string' || /[\r\n]/.test(note)) refuse('A note is one line.');
    // Section 14, decision 3: until the checker skips answer text (the Custom answers line), an em dash would fail it.
    if (!customAnswers && note.includes('\u2014')) refuse('This backlog\'s checker does not accept an em dash (\u2014). Use a comma, colon or period in the note instead.', { reason: 'em-dash' });
    fields.push(`Note: ${note}`);
  }

  const lines = linesOf(text);
  const sections = sectionsOf(lines);
  const section = sections.find((s) => s.heading === 'Answer');
  const statusIndex = lines.findIndex((l, i) => /^Status: /.test(l.text) && i < sections[0].line);
  const eol = lines[section.line].eol || lines[statusIndex].eol || '\n';
  const statusLine = lines[statusIndex];
  const following = section.to < lines.length;
  // Lines already in the Answer that the format does not name are kept, above the answer.
  const kept = lines.slice(section.from, section.to).map((l) => l.text);
  while (kept.length && !kept[0].trim()) kept.shift();
  while (kept.length && !kept.at(-1).trim()) kept.pop();
  let body = eol + [...(kept.length ? [...kept, ''] : []), ...fields].join(eol) + eol + (following ? eol : '');
  const headingEnd = lines[section.line].end + lines[section.line].eol.length;
  const bodyEnd = following ? lines[section.to].start : text.length;
  if (!lines[section.line].eol) body = eol + body; // "## Answer" was the last line, with no ending
  return text.slice(0, statusLine.start) + 'Status: Decided' + text.slice(statusLine.end, headingEnd) + body + text.slice(bodyEnd);
}

/**
 * The decision Open again: `Status: Open` and an `## Answer` body holding only the lines the format does not name.
 * Touches nothing else (section 3). For a view Playout writes when the feature's answer changes or is taken back.
 */
export function reopenDecision(text) {
  const parsed = parseDecision(text);
  if (parsed.outcome === 'invalid') refuse(`This decision cannot be changed: ${parsed.problems.join('; ')}.`, { reason: 'invalid' });
  const lines = linesOf(text);
  const sections = sectionsOf(lines);
  const section = sections.find((s) => s.heading === 'Answer');
  const statusLine = lines.find((l, i) => /^Status: /.test(l.text) && i < sections[0].line);
  const eol = lines[section.line].eol || statusLine.eol || '\n';
  const following = section.to < lines.length;
  const kept = parsed.answer.unknown;
  let body = (kept.length ? eol + kept.join(eol) + eol : '') + (following ? eol : '');
  const headingEnd = lines[section.line].end + lines[section.line].eol.length;
  const bodyEnd = following ? lines[section.to].start : text.length;
  if (body && !lines[section.line].eol) body = eol + body;
  return text.slice(0, statusLine.start) + 'Status: Open' + text.slice(statusLine.end, headingEnd) + body + text.slice(bodyEnd);
}

/** The two places a linked decision can be answered (section 7): its D-NN file, or the feature's record. */
export const AUTHORITIES = ['backlog', 'record'];

/**
 * Who answers one D-NN file (section 8), given the feature decisions that link it:
 * `links`: [{ feature, decision, title, authority, chosen, options, optionIds }]. Returns { authority, writable, conflict, option }.
 * A file is a generated, read-only view of a Playout answer when it says `Authority: record` above its first section.
 * A conflict is any state where both copies can be written, or the links disagree: shown, never resolved.
 * `option`: the feature option a Decided file answers through its one "backlog" link, by the link's map of letters
 * to option ids (`options`, e.g. { A: 'cards' }; `optionIds` are the feature decision's own). A Decided file the
 * link cannot map (a letter it does not name, own words, an answer that is no letter) is a conflict, so the
 * feature's decision stays open and says why; it is never passed as answered.
 */
export function decisionAuthority(decision, links = []) {
  const marked = /^Authority: record[ \t]*\r?$/m.test(String(decision.text ?? '').split(/^## /m)[0]);
  const [first] = links;
  const where = (l) => `"${l.title}" in the feature ${l.feature}`;
  let conflict = null;
  let option = null;
  const bad = links.find((l) => !AUTHORITIES.includes(l.authority));
  if (bad) conflict = `${where(bad)} links it with authority "${bad.authority ?? ''}", which must be "backlog" or "record"`;
  else if (links.length > 1) conflict = `it is linked from ${links.map(where).join(' and ')}, so more than one copy can be written`;
  else if (first?.authority === 'record' && !marked) conflict = `${where(first)} answers it in Playout, but the file is not marked "Authority: record", so both copies can be written`;
  else if (first?.authority === 'backlog' && marked) conflict = `the file says Playout answers it, but ${where(first)} says this file does`;
  else if (first?.authority === 'backlog' && first.chosen) conflict = `${where(first)} has its own choice too, so both copies were written`;
  else if (first?.authority === 'backlog' && decision.status === 'Decided') {
    const choice = decision.answer?.choice;
    const mapped = first.options?.[choice];
    const open = `${where(first)} stays open`;
    if (decision.outcome === 'option' && typeof mapped === 'string' && first.optionIds?.includes(mapped)) option = mapped;
    else if (decision.outcome === 'option') conflict = `${open}: its link maps no option to the answer ${choice}. Add ${choice} to the link's options`;
    else if (decision.outcome === 'own') conflict = `${open}: this file is answered in own words, and only a letter its link maps chooses an option there`;
    else if (decision.outcome === 'unrecognized') conflict = `${open}: the answer "${choice}" is not one of this file's letters`;
    else conflict = `${open}: this file cannot be read${decision.problems?.length ? ` (${decision.problems.join('; ')})` : ''}`;
  }
  const authority = AUTHORITIES.includes(first?.authority) ? first.authority : marked ? 'record' : 'backlog';
  return { authority, writable: !conflict && authority === 'backlog' && decision.outcome === 'open', conflict, option };
}

/**
 * A decision file marked as Playout's read-only view (`on`), or no longer marked (PL-172): the `Authority: record`
 * line goes in on its own line right above the Status line, or every such line above the first section goes. Nothing
 * else changes; a file that already says what is asked comes back as it is.
 */
export function markView(text, on) {
  const lines = linesOf(text);
  const first = lines.findIndex((l) => /^## /.test(l.text));
  const head = first < 0 ? lines : lines.slice(0, first);
  const marks = head.filter((l) => /^Authority: record[ \t]*$/.test(l.text));
  if (on) {
    const status = head.find((l) => /^status:/i.test(l.text));
    if (marks.length || !status) return text;
    return `${text.slice(0, status.start)}Authority: record${status.eol || '\n'}${text.slice(status.start)}`;
  }
  return marks.reduceRight((out, l) => out.slice(0, l.start) + out.slice(l.end + l.eol.length), text);
}

// Words compared without case, punctuation or spacing: "Weekly first?" is "weekly first".
const plain = (text) => String(text ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * The one D-NN file a drafted feature decision asks again (PL-109), or null. `files` are the linked item's parsed
 * decisions that can take a link. First an explicit reference in the decision's words ("D-02", or "SS-040 D-02" for
 * this `item`): one named file, or none when it names two or a file not in `files`. Without one, the same question:
 * the decision's title equal to one file's title or question once case and punctuation go. Two candidates are none:
 * a link is never guessed.
 */
export function askedAgain(decision, item, files) {
  const words = [decision.title, decision.given, decision.when, decision.why, decision.reason].filter((w) => typeof w === 'string').join('\n');
  const named = new Set();
  for (const m of words.matchAll(/(?:\b(?!D-\d)([A-Z][A-Z0-9]*-\d+)\s+)?\b(D-\d{2,})\b/g)) if (!m[1] || m[1] === item) named.add(m[2]);
  if (named.size) return named.size === 1 ? files.find((f) => f.id === [...named][0]) ?? null : null;
  const title = plain(decision.title);
  const same = title ? files.filter((f) => plain(f.title) === title || plain(f.question) === title) : [];
  return same.length === 1 ? same[0] : null;
}

/**
 * The one file whose title or question is close to a decision's title, to suggest it in the link chooser (PL-172),
 * or null. Never linked on its own: a close title can be another question, so the person confirms. Close means at
 * least two words in common, and at least two thirds of the shorter side's words, once case, punctuation, words of
 * under three letters and a plural "s" go; the file closest by that share wins, and a tie is no suggestion.
 */
export function similarQuestion(decision, files) {
  const words = (text) => new Set(plain(text).split(' ').filter((w) => w.length > 2).map((w) => (w.length > 3 ? w.replace(/s$/, '') : w)));
  const mine = words(decision?.title);
  if (mine.size < 2) return null;
  const share = (text) => {
    const theirs = words(text);
    const common = [...mine].filter((w) => theirs.has(w)).length;
    return common >= 2 ? common / Math.min(mine.size, theirs.size) : 0;
  };
  const scored = files.map((f) => ({ f, s: Math.max(share(f.title), share(f.question)) })).filter((x) => x.s >= 2 / 3).sort((a, b) => b.s - a.s);
  return scored.length && (scored.length === 1 || scored[0].s > scored[1].s) ? scored[0].f : null;
}

/**
 * A link's map of a D-NN file's letters to a feature decision's option ids (section 7): a letter maps to the one
 * option whose name is the file option's whole text or its label before the first period, and no option is mapped
 * twice. A letter that matches no option, or more than one, is left out: an answer with it shows the "maps no
 * option" conflict instead of a guessed option.
 */
export function letterMap(fileOptions, options) {
  const label = (text) => plain(String(text).split(/\.(?:\s|$)/)[0]);
  const hits = fileOptions.map((f) => [f.letter, options.filter((o) => plain(o.name) && [plain(f.text), label(f.text)].includes(plain(o.name)))]);
  const single = hits.filter(([, os]) => os.length === 1);
  return Object.fromEntries(single.filter(([, [o]]) => single.filter(([, [x]]) => x.id === o.id).length === 1).map(([letter, [o]]) => [letter, o.id]));
}

/**
 * An item's older inline questions (section 3): each `Decision needed: <question>` line of its item.md. Shown as
 * open questions with no options, read only: a client never invents options for them or answers them.
 */
export const inlineQuestions = (itemText) => linesOf(itemText ?? '')
  .map((l) => /^Decision needed: (.+?)\s*$/.exec(l.text)?.[1]).filter(Boolean);

/** Whether an item still has an Open decision, given its parsed decisions. */
// A decision that says open (in any spelling) is still a question for the item, also when its file is malformed and
// cannot be answered; so is anything named like a decision that cannot be read (a folder named D-NN.md).
export const openDecisions = (decisions) => decisions.filter((d) => d.open);

/**
 * The machine-readable lines right after an item.md's type line (section 2): { Category, Parent, Blocks, Serves, Changes },
 * each a string when present. Blocks stays as written; split it on commas. Reading stops at the first other line.
 */
export function headerLinesOf(item) {
  const lines = String(item).replace(/\r\n/g, '\n').split('\n');
  const out = {};
  // # ID: title, a blank line, the type, then the header lines.
  for (const line of lines.slice(3)) {
    const m = /^([A-Z][a-z]+): (.+)$/.exec(line);
    if (!m || !HEADER_KEYS.includes(m[1]) || m[1] in out) break;
    out[m[1]] = m[2].trim();
  }
  return out;
}
