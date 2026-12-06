// The repository's own files, on the server (docs/REPOSITORY-FORMAT.md): its backlog, item folders and decision
// files, read and written by revision; the link from a feature to an item; and the `.playout/.gitignore` offered
// with consent. Desktop and phone call these routes; agents and editors write the files directly and are seen by
// the watcher (live.js).
//
// A revision is the SHA-256 of a file's bytes. Every write names the revision (or, for a status cell, the value) it
// was based on, and is refused when the file changed since: the newer file is kept and sent back with the draft.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  BacklogRefused, answerDecision, decisionAuthority, decisionNumber, declarationsOf, hasConflictMarkers, inlineQuestions, isLightItem, itemSections, itemSummary, letterMap, markView, missingForm, openDecisions, parseBacklog, parseDecision, patchStatus, statusRole,
} from '../core/backlog.js';
import { PROJECT_GITATTRIBUTES, PROJECT_GITIGNORE, classifyProjectFile, projectGitignoreState } from '../core/project-files.js';
import { registerCliCommand, unregisterCliCommand } from './cli.js';
import { registerHttpPackage, unregisterHttpPackage, STALE_MESSAGE } from './http.js';
import { StoreError, assertRecordRevision, backlogFolder, linkableOptions, listFeatures, ownRevision, projectDecisionLinks, readProject, readRecord, readText, recordRevision, releaseView, saveRecord, viewProblem, withProjectLock, writeFileAtomic } from './store.js';

export { backlogFolder };
import { Refused, backlogLinkProblem, featureDecisions, linkedItems, recordFingerprint, requireLinkable } from '../core/record.js';
import { labelOf, storedFolders, withFolders } from '../core/folders.js';
import { commitSettings, prepareSettingsWrite } from './settings-log.js';

const ITEM_ID = /^[A-Z][A-Z0-9]*-\d+$/;
const DECISION_ID = /^D-\d{2,}$/;
const MAX_TEXT = 4000;

export const revisionOf = (bytes) => createHash('sha256').update(bytes).digest('hex');

const fail = (status, message, fields) => { throw Object.assign(new StoreError(status, message), fields ? { fields } : {}); };

/** A file's text and revision, or null when it is not there. Text that is not UTF-8 cannot be patched byte for byte. */
function readRevised(file) {
  let bytes;
  try { bytes = fs.readFileSync(file); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  const text = bytes.toString('utf8');
  return { text, revision: revisionOf(bytes), utf8: Buffer.from(text, 'utf8').equals(bytes) };
}

/**
 * Writes `next` over `file` if the file still has revision `base`, inside the project's write lock. Bytes identical
 * to the file write nothing. Read again after the rename: a writer that does not take the lock and wrote in between
 * is reported, not hidden. Returns { revision, written }.
 */
export function writeRevised(projectDir, file, base, next, { draft } = {}) {
  return withProjectLock(projectDir, () => {
    const now = readRevised(file);
    if ((now?.revision ?? null) !== base) {
      fail(409, STALE_MESSAGE, { reason: 'stale', current: now && { text: now.text, revision: now.revision }, ...(draft !== undefined ? { draft } : {}) });
    }
    if (now && !now.utf8) fail(409, `${path.basename(file)} is not UTF-8 text, so Playout cannot change it without changing other bytes.`);
    if (now && now.text === next) return { revision: now.revision, written: false };
    writeFileAtomic(file, next);
    const after = readRevised(file);
    if (after?.text !== next) {
      fail(409, 'This file changed while Playout was saving it. Review the latest version.', { reason: 'changed-while-saving', current: after && { text: after.text, revision: after.revision } });
    }
    return { revision: after.revision, written: true };
  });
}

// ---------- where a backlog is ----------

const backlogFile = (folder) => path.join(folder.dir, 'BACKLOG.md');
const itemDir = (folder, id) => path.join(folder.dir, 'work', id);
const decisionFile = (folder, id, d) => path.join(itemDir(folder, id), 'decisions', `${d}.md`);

/** The item's older inline "Decision needed:" questions: [{ question, readOnly: true }]. */
function readQuestions(folder, id) {
  const item = readRevised(path.join(itemDir(folder, id), 'item.md'));
  return inlineQuestions(item?.text).map((question) => ({ question, options: [], readOnly: true }));
}

/** Whether the folder's BACKLOG.md declares custom answers (Choice Other with Own answer). */
const customAnswersOf = (folder) => declarationsOf(readRevised(backlogFile(folder))?.text ?? '').customAnswers;

function readDecisions(folder, id, customAnswers = customAnswersOf(folder)) {
  const dir = path.join(itemDir(folder, id), 'decisions');
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.name.endsWith('.md')).sort((a, b) => a.name.localeCompare(b.name)); } catch { /* none */ }
  const list = entries.map((entry) => {
    const { name } = entry;
    // A folder (or anything else) named like a decision is shown as the problem it is, never read.
    if (!entry.isFile()) {
      // Named like a decision but not readable as one: it still counts as an open question for the item's status.
      return { name, revision: null, text: '', id: decisionNumber(name) ? `D-${decisionNumber(name)}` : null, title: '', status: null, open: Boolean(decisionNumber(name)), question: '', options: [], recommendation: null, answer: null, outcome: 'invalid', problems: [`${name} is not a file`] };
    }
    const file = readRevised(path.join(dir, name));
    const parsed = parseDecision(file.text, name, { customAnswers });
    if (!decisionNumber(name)) parsed.problems.push(`${name} is not named D-NN.md`);
    // `own`: this revision is the view Playout wrote for a feature that answers it (store.js, writeDecisionViews).
    return { name, revision: file.revision, text: file.text, ...parsed, own: ownRevision(path.join(dir, name)) === file.revision };
  });
  // Two files that say the same D-NN: neither is taken for the real one.
  for (const d of list) {
    if (d.id && list.filter((x) => x.id === d.id).length > 1) {
      d.problems.push(`${d.id} is used by two files`);
      d.outcome = 'invalid';
    }
  }
  return list;
}

/** Which feature links each item of this folder's backlog: Map of item ID → feature id. */
function linksOf(projectDir, label) {
  const links = new Map();
  for (const { id } of listFeatures(projectDir)) {
    try {
      const link = readRecord(projectDir, id).link;
      if (link?.repo === label && link.item) links.set(link.item, id);
    } catch { /* an unreadable record is shown where it is */ }
  }
  return links;
}

/**
 * Feature decisions that link one of this item's D-NN files (section 7): Map of D-NN → decisionLinks entries. Read
 * from the project-wide view the Spec gate weighs too (projectDecisionLinks), so the card and the gate never differ.
 */
function decisionLinksOf(projectDir, label, id) {
  const links = new Map();
  for (const l of projectDecisionLinks(projectDir)) {
    if (l.repo === label && l.item === id) links.set(l.file, [...(links.get(l.file) ?? []), l]);
  }
  return links;
}

/**
 * The item's decisions, each with who answers it (section 8): { ...decision, authority, writable, conflict, links,
 * view }. `view`: for a read-only view Playout keeps (authority "record", no conflict), why it does not hold the
 * feature's answer, { open, why }, else null (PL-168).
 */
function readLinkedDecisions(projectDir, folder, id) {
  const links = decisionLinksOf(projectDir, folder.label, id);
  return readDecisions(folder, id).map((d) => {
    const linked = links.get(d.id) ?? [];
    const who = decisionAuthority(d, linked);
    const view = who.authority === 'record' && !who.conflict && linked.length === 1 && d.outcome !== 'invalid' ? viewProblem(projectDir, linked[0], d.text) : null;
    return { ...d, ...who, links: linked.map(({ feature, decision, title, authority }) => ({ feature, decision, title, authority })), view };
  });
}

/** The backlog of a folder: { repo, revision, declarations, columns, rows, problems }, or { repo, missing: true }. */
export function readBacklog(projectDir, repo) {
  const project = readProject(projectDir);
  const folder = backlogFolder(project, repo);
  const file = readRevised(backlogFile(folder));
  if (!file) return { repo: folder.label, missing: true };
  const parsed = parseBacklog(file.text);
  const links = linksOf(project.dir, folder.label);
  const rows = parsed.rows.map((row) => {
    const decisions = row.id ? readDecisions(folder, row.id, parsed.declarations.customAnswers) : [];
    const item = row.id ? readRevised(path.join(itemDir(folder, row.id), 'item.md')) : null;
    const hasFolder = Boolean(row.id && fs.existsSync(itemDir(folder, row.id)));
    return {
      id: row.id, title: row.title, type: row.type, status: row.status, role: row.role, area: row.area, extra: row.extra,
      summary: itemSummary(item?.text), problems: [...row.problems, ...missingFiles(row.id, hasFolder, item)],
      readOnly: parsed.readOnly || Boolean(row.id && itemConflict(row.id, hasFolder, item)), folder: hasFolder, feature: row.id ? links.get(row.id) ?? null : null,
      decisions: decisions.map(({ id, name, title, status, open, outcome, problems }) => ({ id, name, title, status, open, outcome, problems })),
      questions: row.id ? readQuestions(folder, row.id) : [],
    };
  });
  return {
    repo: folder.label, revision: file.revision, conflict: parsed.conflict, declarations: parsed.declarations,
    statuses: parsed.vocabulary.known, waiting: parsed.vocabulary.waiting, finished: parsed.vocabulary.finished,
    columns: parsed.columns, rows, problems: parsed.problems, readOnly: parsed.readOnly,
  };
}

/**
 * Only the rows `records` link, with whether each D-NN is open, in readBacklog's shape by folder label:
 * { [label]: { rows: [{ id, decisions: [{ id, open }] }] } }. What the project page's waitsOnPerson reads (PL-162),
 * without reading every item of a large backlog. A folder this Mac lacks, or has no BACKLOG.md, is left out.
 */
export function linkedBacklogs(projectDir, records) {
  const wanted = new Map();
  for (const t of records.flatMap(linkedItems)) wanted.set(t.repo, new Set([...(wanted.get(t.repo) ?? []), t.item]));
  if (!wanted.size) return {};
  const project = readProject(projectDir);
  const backlogs = {};
  for (const [repo, items] of wanted) {
    try {
      const folder = backlogFolder(project, repo);
      const text = readRevised(backlogFile(folder))?.text;
      if (text === undefined) continue;
      const parsed = parseBacklog(text);
      const rows = parsed.rows.filter((row) => row.id && items.has(row.id)).map((row) => ({
        id: row.id, decisions: readDecisions(folder, row.id, parsed.declarations.customAnswers).map(({ id, open }) => ({ id, open })),
      }));
      backlogs[repo] = { rows };
    } catch { /* a folder this project no longer has: nothing waits there */ }
  }
  return backlogs;
}

/** One item: its row, its item.md, and every decision with its text and revision. */
export function readItem(projectDir, repo, id) {
  if (!ITEM_ID.test(id ?? '')) fail(400, `"${id}" is not an item ID.`);
  const project = readProject(projectDir);
  const folder = backlogFolder(project, repo);
  const backlog = readRevised(backlogFile(folder));
  const parsed = backlog && parseBacklog(backlog.text);
  const row = parsed?.rows.find((r) => r.id === id);
  if (!row) fail(404, `${id} is not in ${folder.label}'s BACKLOG.md.`);
  const item = readRevised(path.join(itemDir(folder, id), 'item.md'));
  const sections = itemSections(item?.text);
  const section = (...headings) => headings.map((h) => sections.find((s) => s.heading === h)?.text).find((t) => t !== undefined) ?? null;
  const hasFolder = fs.existsSync(itemDir(folder, id));
  return {
    repo: folder.label, id, title: row.title, type: row.type, status: row.status, role: row.role, area: row.area,
    summary: itemSummary(item?.text),
    item: item && { text: item.text, revision: item.revision },
    // The parts a reader looks for by name; every section is in `sections` as written, extra ones included.
    description: section('Desired behavior', 'Intent', 'Source'), current: section('Current behavior'),
    experience: section('Desired user experience and UI'), done: section('Definition of done'), sections,
    files: itemFiles(itemDir(folder, id)),
    // Whether the backlog takes answers in a person's own words (Choice Other with Own answer, section 3.1).
    customAnswers: customAnswersOf(folder),
    decisions: readLinkedDecisions(project.dir, folder, id),
    questions: readQuestions(folder, id),
    problems: [...row.problems, ...missingFiles(id, hasFolder, item)],
    readOnly: parsed.readOnly || Boolean(itemConflict(id, hasFolder, item)),
  };
}

/** What a row lacks or breaks on disk, said as a problem: its folder, its item.md, or the markers in it. */
const missingFiles = (id, hasFolder, item) => [id && itemConflict(id, hasFolder, item)].filter(Boolean);

/**
 * Why one row is a visible conflict, read only (section 6), or null: its folder is missing (section 2), its item.md
 * is missing, or its item.md has Git conflict markers. Only that row is read only; the other rows stay writable,
 * since a status write patches its own cell and nothing else.
 */
const itemConflict = (id, hasFolder, item) => (!hasFolder ? `work/${id}/ is missing` : !item ? `work/${id}/item.md is missing`
  : hasConflictMarkers(item.text) ? `work/${id}/item.md has Git conflict markers` : null);

/** Refuses any write to an item with no item.md or one with Git conflict markers: Playout never resolves it (section 6). */
function refuseBrokenItem(folder, id, fields = {}) {
  const text = readText(path.join(itemDir(folder, id), 'item.md'));
  if (text === null) fail(409, `work/${id}/item.md is missing. Add it first.`, { reason: 'missing-item', ...fields });
  if (hasConflictMarkers(text)) fail(409, `work/${id}/item.md has Git conflict markers. Resolve them first.`, { reason: 'conflict-markers', ...fields });
}

// What an item's folder may serve (section 2: wireframe.html, current.html and the images and styles they show).
// Scripts are never served, and pages are sent with a policy that stops any script in them (backlogs.js).
export const ITEM_FILE = /\.(?:html|css|png|jpe?g|gif|webp|avif|svg|woff2?)$/i;
const IMAGE = /\.(?:png|jpe?g|gif|webp|avif|svg)$/i;

/**
 * The item folder's wireframe, current screen and images, by their path in the folder: { wireframe, current, images }.
 * Hidden files, links and the decisions folder are left out; folders are looked in three levels deep.
 */
function itemFiles(dir) {
  const images = [];
  const walk = (at, depth) => {
    let entries = [];
    try { entries = fs.readdirSync(path.join(dir, at), { withFileTypes: true }); } catch { return; }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name.startsWith('.')) continue;
      const name = at ? `${at}/${entry.name}` : entry.name;
      if (entry.isDirectory() && depth < 3 && !(depth === 0 && entry.name === 'decisions')) walk(name, depth + 1);
      else if (entry.isFile() && IMAGE.test(entry.name)) images.push(name);
    }
  };
  walk('', 0);
  const page = (name) => (fs.statSync(path.join(dir, name), { throwIfNoEntry: false })?.isFile() ? name : null);
  return { wireframe: page('wireframe.html'), current: page('current.html'), images };
}

/**
 * Whether a path that current.html shows, such as shots/home.png, is a file the item folder `dir` serves, as
 * sendItemFile (backlogs.js) reads it: no hidden or empty segment, and no link that leads out of the folder.
 */
export const inFolder = (dir) => (name) => {
  const segments = String(name).split(/[\\/]/);
  if (segments.some((s) => !s || s.startsWith('.'))) return false;
  try {
    const root = fs.realpathSync(dir);
    const file = fs.realpathSync(path.join(dir, ...segments));
    return file.startsWith(root + path.sep) && fs.statSync(file).isFile();
  } catch {
    return false; // missing, a NUL byte, a name too long: not there
  }
};

function refused(error, draft) {
  if (!(error instanceof BacklogRefused)) throw error;
  const conflict = ['stale', 'decided', 'conflict-markers', 'duplicate', 'invalid', 'open-question', 'no-question'].includes(error.fields.reason);
  fail(conflict ? 409 : 400, error.fields.reason === 'stale' || error.fields.reason === 'decided' ? `${STALE_MESSAGE} ${error.message}` : error.message, { ...error.fields, ...(draft !== undefined ? { draft } : {}) });
}

/**
 * Sets one item's status. `from` is the value the writer saw: the cell must still hold it, and only that cell
 * changes, so a row added or changed at the same time is kept (section 6).
 */
export function setStatus(projectDir, repo, id, from, to) {
  const project = readProject(projectDir);
  const folder = backlogFolder(project, repo);
  return withProjectLock(project.dir, () => {
    const file = readRevised(backlogFile(folder));
    if (!file) fail(404, `${folder.label} has no BACKLOG.md.`);
    // Every row has its folder (section 2): a row without one is fixed first, never given a status.
    if (ITEM_ID.test(id ?? '') && !fs.statSync(itemDir(folder, id), { throwIfNoEntry: false })?.isDirectory()) {
      fail(409, `${id} has no folder work/${id}/ in ${folder.label}. Add it before changing the status.`, { reason: 'missing-folder' });
    }
    if (ITEM_ID.test(id ?? '')) refuseBrokenItem(folder, id);
    // A light imported item is valid only while it waits (Lane's decision 6): it starts once item.md has its full form.
    const parsed = parseBacklog(file.text);
    const { vocabulary } = parsed;
    if (statusRole(vocabulary, to) !== 'waiting' && isLightItem(readText(path.join(itemDir(folder, id), 'item.md')))) {
      fail(409, `${id} is still in the light shape of an imported item (Source and Desired behavior). Write its full form in work/${id}/item.md before moving it to ${to}.`, { reason: 'light' });
    }
    let next;
    // Needs decision holds exactly while the item has an open question: looked at here, inside the lock.
    const open = openDecisions(readDecisions(folder, id)).length > 0 || readQuestions(folder, id).length > 0;
    try { next = patchStatus(file.text, id, from, to, { open }); } catch (error) { refused(error, { from, to }); }
    // Starting an item needs its full form for its type (section 2): a partly filled one says what it lacks.
    const row = parsed.rows.find((r) => r.id === id);
    if (row && statusRole(vocabulary, from) === 'waiting' && statusRole(vocabulary, to) !== 'waiting') {
      const dir = itemDir(folder, id);
      const files = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name);
      const missing = missingForm(row.type, readText(path.join(dir, 'item.md')), files, readText(path.join(dir, 'current.html')), inFolder(dir));
      if (missing.length) fail(409, `${id} cannot move to ${to} until work/${id}/ has its full form. Missing: ${missing.join(', ')}.`, { reason: 'light', missing });
    }
    return writeRevised(project.dir, backlogFile(folder), file.revision, next);
  });
}

const today = () => new Date().toLocaleDateString('sv');

/**
 * Answers a decision, then its item's status: two writes, the decision file first (section 4). The decision write
 * names the revision it was based on, so a second answer to one decision is refused and the first one stands. The
 * status follows only when no Open decision is left and the cell still says Needs decision; otherwise it is left
 * and `status.changed` is false (any client, or the checker, can finish it later).
 */
export function answerItemDecision(projectDir, repo, id, d, { base, choice, own, note, working = false, date = today() }) {
  if (!ITEM_ID.test(id ?? '') || !DECISION_ID.test(d ?? '')) fail(400, 'Name the item and the decision, such as PL-050 and D-01.');
  if (typeof base !== 'string') fail(400, 'Send the decision\'s revision you answered from as "base".');
  for (const text of [own, note]) if (text !== undefined && text !== null && (typeof text !== 'string' || text.length > MAX_TEXT)) fail(400, `An answer is text of at most ${MAX_TEXT} characters.`);
  if (typeof choice !== 'string' || !choice.trim()) fail(400, 'Pick one of the options by its letter, such as "A", or send "Other" with your own words in "own".');
  if (typeof note === 'string' && note !== '' && !note.trim()) fail(400, 'A note needs words. Leave it out for no note.');
  const project = readProject(projectDir);
  const folder = backlogFolder(project, repo);
  const draft = { choice, own, note };
  return withProjectLock(project.dir, () => {
    const backlog = readRevised(backlogFile(folder));
    const parsed = backlog && parseBacklog(backlog.text);
    const row = parsed?.rows.find((r) => r.id === id);
    if (!row) fail(404, `${id} is not in ${folder.label}'s BACKLOG.md.`);
    if (parsed.conflict) fail(409, `${folder.label}'s BACKLOG.md has Git conflict markers. Resolve them first.`, { reason: 'conflict-markers', draft });
    if (parsed.readOnly) fail(409, `${folder.label}'s BACKLOG.md cannot be changed until it is fixed: ${parsed.problems.join('; ')}.`, { reason: 'conflict' });
    if (parsed.rows.filter((r) => r.id === id).length > 1) fail(409, `${id} is listed twice in ${folder.label}'s BACKLOG.md. Fix the file first.`, { reason: 'conflict' });
    refuseBrokenItem(folder, id, { draft });
    const file = decisionFile(folder, id, d);
    const listed = readDecisions(folder, id).find((x) => x.name === `${d}.md`);
    if (!listed) fail(404, `${id} has no decision ${d}.`);
    if (listed.outcome === 'invalid') fail(409, `${d} cannot be answered until it is fixed: ${listed.problems.join('; ')}.`, { reason: 'conflict', current: { text: listed.text, revision: listed.revision } });
    // One authority per decision (section 8): a file Playout answers, or one two copies can write, is not answered here.
    const who = decisionAuthority(listed, decisionLinksOf(project.dir, folder.label, id).get(d) ?? []);
    if (who.conflict) fail(409, `${d} cannot be answered until the conflict is fixed: ${who.conflict}.`, { reason: 'conflict', draft });
    if (who.authority === 'record') fail(409, `${d} is answered in Playout, not in its file. Answer it in the feature's Decide step.`, { reason: 'authority', draft });
    const now = readRevised(file);
    if (now.revision !== base) fail(409, STALE_MESSAGE, { reason: 'stale', current: { text: now.text, revision: now.revision, ...parseDecision(now.text, `${d}.md`, parsed.declarations) }, draft });
    let next;
    try {
      next = answerDecision(now.text, { choice, own: own ?? undefined, note: note ?? undefined, date }, { customAnswers: parsed.declarations.customAnswers });
    } catch (error) {
      // Answered already from this very revision: the saved answer is shown with the draft, as for a stale one.
      if (error instanceof BacklogRefused && error.fields.reason === 'decided') Object.assign(error.fields, { current: { text: now.text, revision: now.revision, ...parseDecision(now.text, `${d}.md`, parsed.declarations) } });
      refused(error, draft);
    }
    const decision = writeRevised(project.dir, file, base, next, { draft });

    const status = { changed: false, from: row.status, to: row.status };
    const left = openDecisions(readDecisions(folder, id));
    // An older inline question still open keeps the item waiting on a decision.
    if (!left.length && !readQuestions(folder, id).length && statusRole(parsed.vocabulary, row.status) === 'needs-decision') {
      const to = working ? 'In progress' : parsed.vocabulary.waiting;
      try {
        const fresh = readRevised(backlogFile(folder));
        writeRevised(project.dir, backlogFile(folder), fresh.revision, patchStatus(fresh.text, id, row.status, to));
        Object.assign(status, { changed: true, to });
      } catch (error) {
        if (!(error instanceof BacklogRefused) && !(error instanceof StoreError)) throw error;
        status.why = error.message;
      }
    }
    return { decision: { ...decision, ...parseDecision(next, `${d}.md`, parsed.declarations) }, status };
  });
}

// ---------- a feature's link to an item ----------

/**
 * Links a feature to an item ({ repo: folder label, item: ID }) or unlinks it (null). The label and ID are the
 * identity, never a path, so a clone elsewhere keeps the link. One feature links to at most one item, and one item
 * to at most one feature. The item folder is not touched.
 */
export function linkFeature(projectDir, featureId, link, who, { base } = {}) {
  const project = readProject(projectDir);
  if (typeof base !== 'string') fail(400, 'Send the feature\'s revision you changed it from as "base".');
  return withProjectLock(project.dir, () => linkLocked(project, featureId, link, who, base));
}

function linkLocked(project, featureId, link, who, base) {
  const record = readRecord(project.dir, featureId);
  // The draft's revision is the SHA-256 of record.json's bytes as the client read them: anything else is a newer
  // file (a blank line added by hand included), sent back with the draft.
  if (base !== recordRevision(record)) fail(409, STALE_MESSAGE, { reason: 'stale', draft: { link }, current: { record, revision: recordRevision(record) } });
  if (link !== null) {
    if (!link || typeof link !== 'object' || typeof link.repo !== 'string' || !ITEM_ID.test(link.item ?? '')) fail(400, 'A link is { "repo": "<folder label>", "item": "<ID>" }.');
    const folder = backlogFolder(project, link.repo);
    const backlog = readRevised(backlogFile(folder));
    if (!backlog || !parseBacklog(backlog.text).rows.some((r) => r.id === link.item)) fail(404, `${link.item} is not in ${folder.label}'s BACKLOG.md.`);
    const other = linksOf(project.dir, folder.label).get(link.item);
    if (other && other !== featureId) fail(409, `${link.item} is linked to the feature "${other}" already. An item links to one feature.`);
  }
  const value = link && { repo: link.repo, item: link.item };
  if (JSON.stringify(record.link ?? null) === JSON.stringify(value)) return record;
  if (value) keepLabel(project, backlogFolder(project, value.repo).label, who);
  const at = new Date().toISOString();
  const { link: _, ...rest } = record;
  const next = { ...rest, ...(value ? { link: value } : {}), updated: at };
  return saveRecord(project.dir, next, { at, by: who.by, seat: who.seat, op: 'link', args: { link: value } }, { base: recordRevision(record) });
}

/**
 * Links one feature decision, drafted or added later (a capability from Ask, PL-172), to an Open D-NN file of the
 * feature's linked item (`file`, "D-NN"), or unlinks it (null), by hand (PL-109). Its letters are mapped by option
 * name (letterMap). A decision not chosen yet links with authority "backlog": the question was born in the item
 * (section 8), and a letter that maps no option is left out and shows as the "maps no option" conflict if the file
 * is answered with it. A decision chosen in Playout already (a capability arrives chosen) links with authority
 * "record": Playout keeps its answer, and the file becomes its read-only view, marked `Authority: record`, its own
 * letters that map no option kept as null so none is ever given to another option (viewLetters). Unlinking such a
 * decision, or linking it to another file, gives the file back to its item (releaseView). Files changed before the
 * record are put back when it is not saved. Refused: a file that is not Open, is linked already or is Playout's view.
 */
export function linkDecision(projectDir, featureId, decisionId, file, who, { base } = {}) {
  const project = readProject(projectDir);
  if (typeof base !== 'string') fail(400, 'Send the feature\'s revision you changed it from as "base".');
  if (file !== null && !/^D-\d{2,}$/.test(file ?? '')) fail(400, 'Send the D-NN to link as "decision", or null to unlink.');
  return withProjectLock(project.dir, () => {
    const record = readRecord(project.dir, featureId);
    if (base !== recordRevision(record)) fail(409, STALE_MESSAGE, { reason: 'stale', draft: { decision: file }, current: { record, revision: recordRevision(record) } });
    const d = featureDecisions(record).find((x) => x.id === decisionId) ?? fail(404, `This feature has no decision "${decisionId}".`);
    try { requireLinkable(record, decisionId, who); } catch (error) { if (error instanceof Refused) fail(409, error.message); throw error; }
    let link = null;
    let mark = null; // the question file that becomes Playout's view, as it is now: { file, text }
    if (file !== null) {
      const target = record.link ?? fail(409, 'Link the feature to a backlog item first: a decision links to a question of that item.');
      if (d.link?.repo === target.repo && d.link.item === target.item && d.link.decision === file) return record;
      const folder = backlogFolder(project, target.repo);
      const f = readLinkedDecisions(project.dir, folder, target.item).find((x) => x.id === file);
      if (!f) fail(404, `${target.item} has no decision ${file}.`);
      if (f.outcome !== 'open' || f.problems?.length) fail(409, `${target.item} ${file} is not an Open question Playout can read, so it is not linked.`);
      if (f.links.length || f.authority === 'record') fail(409, `${target.item} ${file} is linked already${f.links[0] ? `, from “${f.links[0].title}” in ${f.links[0].feature}` : ''}. A question links to one decision.`);
      const options = letterMap(f.options, linkableOptions(record, d));
      if (record.choices?.[d.id] && !record.choices[d.id].from) {
        link = { repo: target.repo, item: target.item, decision: file, authority: 'record', options: Object.fromEntries(f.options.map((o) => [o.letter, options[o.letter] ?? null])) };
        mark = { file: decisionFile(folder, target.item, file), text: f.text };
      } else link = { repo: target.repo, item: target.item, decision: file, authority: 'backlog', options };
    }
    if (!link && !d.link) return record;
    const at = new Date().toISOString();
    const next = structuredClone(record);
    const nd = featureDecisions(next).find((x) => x.id === decisionId);
    // An unlink is kept as the person's: a later draft never links that pair again (linkDrafted). Linking it again clears it.
    const pair = link ?? d.link;
    const same = (u) => u?.decision === decisionId && u.repo === pair.repo && u.item === pair.item && u.file === pair.decision;
    const unlinked = (next.unlinked ?? []).filter((u) => !same(u));
    if (link) nd.link = link;
    else {
      delete nd.link;
      unlinked.push({ decision: decisionId, repo: pair.repo, item: pair.item, file: pair.decision });
    }
    if (unlinked.length) next.unlinked = unlinked;
    else delete next.unlinked;
    next.updated = at;
    // Files changed before the record, as they were: put back only while record.json is too, since once it is
    // written they say what it says (a log line that could not be added after it changes nothing of that).
    const put = [];
    const unsaved = () => { try { assertRecordRevision(project.dir, featureId, recordRevision(record)); return true; } catch { return false; } };
    try {
      // A view given back to its item: its decision unlinked, or linked to another file instead.
      if (d.link?.authority === 'record' && !backlogLinkProblem(d.link)) {
        try {
          put.push(...releaseView(project.dir, d.link, featureId, decisionId));
        } catch (error) {
          // A folder this project has no label for: the link goes, and nothing is written. A file that cannot be written refuses it.
          if (!(error instanceof StoreError && error.status === 404)) throw error;
        }
      }
      if (mark) {
        writeFileAtomic(mark.file, markView(mark.text, true));
        put.push(mark);
      }
      return saveRecord(project.dir, next, { at, by: who.by, seat: who.seat, op: 'link-decision', args: { decision: decisionId, link } }, { base: recordRevision(record) });
    } catch (error) {
      if (unsaved()) for (const p of put.reverse()) { try { writeFileAtomic(p.file, p.text); } catch { /* shown where it is */ } }
      throw error;
    }
  });
}

/**
 * A link names its folder by label, so the label is kept in playout.json: one taken from the folder's own name (an
 * older project's "repo", a folder saved with no label) is written there first, before the link, so a copy of the
 * project in a folder named otherwise keeps the link (section 7).
 */
function keepLabel(project, label, who) {
  const stored = JSON.parse(readText(path.join(project.dir, '.playout', 'playout.json')));
  const folders = storedFolders(stored);
  // The primary with no folder of its own is labeled by its host folder's name: kept as the folder ".".
  const home = backlogFolder(project);
  const primary = !project.folders.some((f) => f.dir === project.dir) && home.dir === project.dir && label === home.label;
  if (!primary && !folders.some((f) => !f.label && labelOf(f, project.dir) === label)) return;
  const named = [...folders.map((f) => ({ label: labelOf(f, project.dir), path: f.path })), ...(primary ? [{ label, path: '.' }] : [])];
  commitSettings(project.dir, prepareSettingsWrite(project.dir), new Map([['playout.json', `${JSON.stringify(withFolders(stored, named), null, 2)}\n`]]), {
    who: { by: who.by, seat: who.seat, at: new Date().toISOString() },
    via: 'file',
    why: { 'playout.json': `Kept the folder label "${label}" so a link to its backlog works in a copy of the project.` },
  });
}

// ---------- what Git tracks ----------

const trackingFiles = (dir) => [
  [path.join(dir, '.playout', '.gitignore'), PROJECT_GITIGNORE],
  [path.join(dir, '.playout', '.gitattributes'), PROJECT_GITATTRIBUTES],
];

/**
 * The ignore and attribute files Playout offers, and whether the project has them as offered. `older`: the file is a
 * .gitignore an earlier Playout wrote and nobody edited, which accepting replaces (PL-143). Nothing is written.
 */
export function trackingOffer(projectDir) {
  const project = readProject(projectDir);
  return {
    files: trackingFiles(project.dir).map(([file, text]) => {
      const now = readRevised(file);
      return { file: path.relative(project.dir, file).split(path.sep).join('/'), text, present: Boolean(now), same: now?.text === text, older: replaceable(file, now?.text), current: now?.text ?? null };
    }),
    tracked: trackedButLocal(project.dir),
  };
}

// Only the .gitignore has earlier versions; a file a person wrote or edited is never replaced.
const replaceable = (file, text) => path.basename(file) === '.gitignore' && projectGitignoreState(text ?? null) === 'older';

/**
 * Files under `.playout/` that Git tracks already but that belong to this Mac (local-only or historical: invites,
 * local.json, replies, screenshots): a .gitignore does not untrack them, so each is listed with the command that
 * does, keeping the file on disk. Nothing is run. Empty when the folder is not in a Git repository.
 */
function trackedButLocal(dir) {
  let listed;
  try {
    listed = execFileSync('git', ['ls-files', '-z', '--', '.playout'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 });
  } catch {
    return [];
  }
  return listed.split('\0').filter(Boolean).map((file) => ({ file, kind: classifyProjectFile(file.replace(/^\.playout\//, '')) }))
    .filter(({ kind }) => kind === 'local' || kind === 'historical')
    .map(({ file, kind }) => ({ file, kind, untrack: `git rm --cached -- ${JSON.stringify(file)}` }));
}

/**
 * Writes the offered files, only with consent: where the project has none, and over a .gitignore an earlier Playout
 * wrote that nobody edited, so files a newer format shares are tracked (PL-143). A file someone wrote or edited is kept.
 */
export function acceptTracking(projectDir, consent) {
  if (consent !== true) fail(400, 'Playout writes .playout/.gitignore only when you agree: send { "consent": true }.');
  const project = readProject(projectDir);
  withProjectLock(project.dir, () => {
    for (const [file, text] of trackingFiles(project.dir)) {
      if (!fs.existsSync(file) || replaceable(file, readRevised(file)?.text)) writeFileAtomic(file, text);
    }
  });
  return trackingOffer(project.dir);
}

// ---------- routes ----------

const repoOf = (req) => req.query?.get('repo') ?? req.body?.repo ?? undefined;

/** Tells every open page of the project that one item changed, as the watcher tells an outside change (live.js). */
function tellItem(req, h, dir) {
  const repo = backlogFolder(readProject(dir), repoOf(req)).label;
  h.tell('backlog', { project: req.params.p, repo, item: req.params.id, items: [req.params.id] }, { project: req.params.p, wide: true });
}

export const repositoryHttpPackage = {
  name: 'repository',
  routes: [
    { method: 'GET', path: '/api/projects/:p/backlog', action: 'read', priority: 'before', handler: (req, h) => readBacklog(h.projectDirOf(req.params.p), repoOf(req)) },
    { method: 'GET', path: '/api/projects/:p/backlog/:id', action: 'read', priority: 'before', handler: (req, h) => readItem(h.projectDirOf(req.params.p), repoOf(req), req.params.id) },
    {
      method: 'POST', path: '/api/projects/:p/backlog/:id/status', action: 'op', priority: 'before',
      handler(req, h) {
        const { from, to } = req.body ?? {};
        if (typeof from !== 'string' || typeof to !== 'string') throw h.bad('Send the status you saw as "from" and the new one as "to".');
        const dir = h.projectDirOf(req.params.p);
        const result = setStatus(dir, repoOf(req), req.params.id, from, to);
        tellItem(req, h, dir);
        return { ...result, backlog: readBacklog(dir, repoOf(req)) };
      },
    },
    {
      method: 'POST', path: '/api/projects/:p/backlog/:id/decisions/:d', action: 'op', priority: 'before',
      handler(req, h) {
        const { base, choice, own, note, working } = req.body ?? {};
        const dir = h.projectDirOf(req.params.p);
        const result = answerItemDecision(dir, repoOf(req), req.params.id, req.params.d, { base, choice, own, note, working: working === true });
        tellItem(req, h, dir);
        return result;
      },
    },
    {
      method: 'PUT', path: '/api/projects/:p/features/:f/link', action: 'project.write', priority: 'before',
      handler(req, h) {
        const dir = h.projectDirOf(req.params.p);
        const feature = h.featureOf(dir, req.params.f);
        const link = req.body?.item ? { repo: req.body.repo, item: req.body.item } : null;
        const record = linkFeature(dir, feature, link, h.actor(req.person.name, req.person.seat), { base: req.body?.base });
        h.announce(dir, req.params.p, feature, req.person.name);
        return { record, fingerprint: recordFingerprint(record), revision: recordRevision(record) };
      },
    },
    {
      method: 'PUT', path: '/api/projects/:p/features/:f/decisions/:d/link', action: 'op', priority: 'before',
      handler(req, h) {
        const dir = h.projectDirOf(req.params.p);
        const feature = h.featureOf(dir, req.params.f);
        const file = req.body?.decision ?? null;
        // The seat that chooses a decision (record.js requireLinkable); the lead acts as product, as for a choice.
        const seat = req.person.seat === 'lead' ? 'product' : req.person.seat;
        const record = linkDecision(dir, feature, req.params.d, file, h.actor(req.person.name, seat), { base: req.body?.base });
        h.announce(dir, req.params.p, feature, req.person.name);
        return { record, fingerprint: recordFingerprint(record), revision: recordRevision(record) };
      },
    },
    { method: 'GET', path: '/api/projects/:p/tracking', action: 'project.write', priority: 'before', handler: (req, h) => trackingOffer(h.projectDirOf(req.params.p)) },
    { method: 'POST', path: '/api/projects/:p/tracking', action: 'project.write', priority: 'before', handler: (req, h) => acceptTracking(h.projectDirOf(req.params.p), req.body?.consent) },
  ],
};

// ---------- the command line ----------

/**
 * `playout answer`: a person's answer to a shared decision, written the way Playout writes it (the decision file,
 * then the item's status when no question is left), on the revision the person read. Playout need not be running.
 */
export const ANSWER_CLI = {
  usage: 'answer <dir> <ID> <D-NN> [--repo label]          shows the decision and its revision\n'
    + '  answer <dir> <ID> <D-NN> <letter> --revision R [--note T] [--repo label] [--working]\n'
    + '  answer <dir> <ID> <D-NN> --own <text> --revision R [--repo label] [--working]\n'
    + '  answer <dir> <ID> <D-NN> --own-file <file> --revision R [--repo label] [--working]\n'
    + '                                                          a person\'s answer to work/<ID>/decisions/<D-NN>.md; the status follows.\n'
    + '                                                          --revision is the one shown; refused if the decision changed since',
  options: { repo: { type: 'string' }, working: { type: 'boolean' }, revision: { type: 'string' } },
  run(args, values) {
    const [dir = '.', id, d, letter] = args;
    if (!id || !d) throw new Error('Name the item and the decision, such as: playout answer . PL-050 D-01, then answer with the revision it shows.');
    const file = values['own-file'];
    if (values.own !== undefined && file !== undefined) throw new Error('Give --own <text> or --own-file <file>, not both.');
    // --own is always the words themselves; only --own-file reads a file, whose last line ending is the file's, not theirs.
    let own = values.own;
    if (file !== undefined) {
      const text = readText(file);
      if (text === null) throw new Error(`There is no file "${file}" to read the answer from.`);
      own = text.replace(/\r?\n$/, '');
    }
    if (letter !== undefined && own !== undefined) throw new Error('Give one option letter, or your own answer with --own <text> or --own-file <file>.');
    if (own !== undefined && values.note !== undefined) throw new Error('--note goes with a proposed option: put it in your own answer.');
    const current = readItem(dir, values.repo, id).decisions.find((x) => x.name === `${d}.md`);
    if (!current) fail(404, `${id} has no decision ${d}.`);
    // Reading: the decision as it is now, with the revision an answer can name so a change in between is refused.
    const shown = [`${id} ${d}: ${current.status ?? 'unreadable'}. ${current.question}`.trim(), ...current.options.map((o) => `  ${o.letter}: ${o.text}`), `revision ${current.revision}`];
    if (letter === undefined && own === undefined) {
      if (values.revision !== undefined || values.note !== undefined || values.working) throw new Error('Give one option letter, or your own answer with --own <text> or --own-file <file>.');
      if (current.open) shown.push(`Answer with: playout answer ${dir} ${id} ${d} <letter> --revision ${current.revision}`);
      return { ok: true, data: { decision: { id: d, status: current.status, question: current.question, options: current.options, revision: current.revision } }, lines: shown };
    }
    const choice = own !== undefined ? 'Other' : letter;
    // An open decision is answered only on the revision the person read (section 6): without --revision the command
    // cannot tell whether the options changed since, so it refuses and shows the decision as it is now. A decided
    // one goes on to be refused as answered already.
    if (values.revision === undefined && current.open) {
      const how = file !== undefined ? `--own-file ${file}` : own !== undefined ? '--own <text>' : `${choice}${values.note !== undefined ? ' --note <text>' : ''}`;
      const again = `playout answer ${dir} ${id} ${d} ${how} --revision ${current.revision}`;
      fail(409, [`Nothing was answered: give --revision, the revision of ${d} you read, so an answer to options that changed since is refused. As it is now:`, ...shown, `If this is what you read, answer with: ${again}`].join('\n'), { reason: 'no-revision', current: { id: d, status: current.status, question: current.question, options: current.options, revision: current.revision } });
    }
    const base = values.revision ?? current.revision;
    const { decision, status } = answerItemDecision(dir, values.repo, id, d, { base, choice, own, note: values.note, working: Boolean(values.working) });
    const lines = [`${id} ${d}: ${decision.status}, ${choice === 'Other' ? 'in their own words' : `option ${choice}`}.`];
    lines.push(status.changed ? `${id} status: ${status.from} to ${status.to}.` : `${id} status stays ${status.to}${status.why ? `: ${status.why}` : '.'}`);
    return { ok: true, data: { decision: { id: d, status: decision.status, revision: decision.revision }, status }, lines };
  },
};

export function registerRepositoryServer() {
  registerHttpPackage(repositoryHttpPackage);
  registerCliCommand('answer', ANSWER_CLI);
}

export function unregisterRepositoryServer() {
  unregisterHttpPackage(repositoryHttpPackage.name);
  unregisterCliCommand('answer');
}
