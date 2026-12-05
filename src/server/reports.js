// Reports from the repository, on the server: the files in `.playout/reports/`, the routes that list them and act on
// them, the `playout report` command that writes one while Playout is not running, and the project's memory of
// corrections that hold for the whole project.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import * as R from '../core/record.js';
import { correctLine, openReport, parseReport, rejectReport, reportIsFor, reportView, versions } from '../core/reports.js';
import { REPORT_FOLDER } from '../core/render.js';
import { UPDATE_FOLDER, parseUpdate } from '../core/updates.js';
import { registerCliCommand, unregisterCliCommand } from './cli.js';
import { registerHttpPackage, unregisterHttpPackage } from './http.js';
import { assertBase, listFeatures, readRecord, recordRevision, withProjectLock, writeCanonical } from './store.js';
import { sanitizer } from './migrate.js';

const MAX_FILES = 500;
const MAX_BYTES = 64 * 1024;
/** The files Playout reads in the report and update folders. */
export const NAME = /^[\w.-]{1,120}\.(md|txt)$/i;

export const reportsDir = (projectDir) => path.join(projectDir, ...REPORT_FOLDER.split('/'));

// The waiting files of each folder: what the readers read, at most MAX_FILES of them, and what the cap counts.
const isReport = (n) => /\.(md|txt)$/i.test(n) && n.toLowerCase() !== 'readme.md';
const isUpdate = (n) => NAME.test(n) && n.toLowerCase() !== 'readme.md';
// Where an answered report and a taken update go (PL-085): kept beside the waiting files, read from the record.
export const HISTORY = { reports: 'settled', updates: 'taken' };

/**
 * Moves a file into `toDir` without ever replacing one: a hard link, then the old name removed. On a name clash it
 * takes the next free `<name>-N`, unless the file there has the same bytes. A file already gone is left alone.
 * Where the file system has no hard links, the file is copied (never over another) and flushed before the old name
 * is removed: a crash mid-copy leaves the original waiting and a partial copy that the next move steps past.
 */
export function moveAside(file, toDir) {
  fs.mkdirSync(toDir, { recursive: true });
  const { name, ext } = path.parse(file);
  for (let i = 0; ; i++) {
    const to = path.join(toDir, i ? `${name}-${i}${ext}` : `${name}${ext}`);
    try {
      place(file, to);
      break;
    } catch (error) {
      if (error.code === 'ENOENT') return;
      if (error.code !== 'EEXIST') throw error;
      if (sameBytes(file, to)) break;
    }
  }
  fs.rmSync(file, { force: true });
}

function place(file, to) {
  try {
    fs.linkSync(file, to);
  } catch (error) {
    if (!['EPERM', 'ENOTSUP', 'EXDEV'].includes(error.code)) throw error;
    fs.copyFileSync(file, to, fs.constants.COPYFILE_EXCL);
    const fd = fs.openSync(to, 'r');
    try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  }
}

function sameBytes(a, b) {
  try { return fs.readFileSync(a).equals(fs.readFileSync(b)); } catch { return false; }
}

const allRecords = (projectDir) => listFeatures(projectDir).flatMap((f) => { try { return [readRecord(projectDir, f.id)]; } catch { return []; } });

// A waiting file is the one a record answered or took in only when it says what the record kept and names no other
// feature: agents reuse names such as report.md, so a name alone could move another feature's new file. Answers from
// before PL-085 kept these same fields, so they match the same way. The order is not looked up in the plan, so a
// file answered before its plan was redone still moves.
const SAME = {
  reports: { parse: parseReport, kept: (done) => done.report, fields: ['order', 'spec', 'line', 'happened', 'fix', 'by'] },
  updates: { parse: parseUpdate, kept: (entry) => entry, fields: ['order', 'spec', 'status', 'did', 'checks', 'why'] },
};
const namesOther = (record, file) => Boolean(file.feature) && file.feature !== record.id && file.feature !== record.title;

/**
 * Moves the files of a project's reports some feature answered (`kind` 'reports') or updates a feature took in
 * ('updates') out of the waiting folder, so they no longer count against the files Playout reads and accepts.
 * A file whose name was answered but whose words differ stays waiting, so it shows as open.
 */
export function moveSettled(projectDir, kind, records = allRecords(projectDir)) {
  const dir = kind === 'reports' ? reportsDir(projectDir) : path.join(projectDir, ...UPDATE_FOLDER.split('/'));
  const { parse, kept, fields } = SAME[kind];
  let names;
  try { names = fs.readdirSync(dir); } catch { return; }
  for (const name of names.filter(kind === 'reports' ? isReport : isUpdate)) {
    const id = name.replace(/\.(md|txt)$/i, '');
    const answered = records.filter((r) => r[kind]?.[id]);
    if (!answered.length) continue;
    const file = path.join(dir, name);
    try {
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.size > MAX_BYTES) continue;
      const read = parse(fs.readFileSync(file, 'utf8'), name);
      const same = answered.some((r) => {
        const was = kept(r[kind][id]);
        return was && !namesOther(r, read) && fields.every((k) => (was[k] ?? '') === (read[k] ?? ''));
      });
      if (same) moveAside(file, path.join(dir, HISTORY[kind]));
    } catch {
      // left waiting; the next read tries again
    }
  }
}

/** How many files of a waiting folder are past the MAX_FILES Playout reads. */
export function unreadFiles(projectDir) {
  const over = (dir, keep) => { try { return Math.max(0, fs.readdirSync(dir).filter(keep).length - MAX_FILES); } catch { return 0; } };
  return { reports: over(reportsDir(projectDir), isReport), updates: over(path.join(projectDir, ...UPDATE_FOLDER.split('/')), isUpdate) };
}

/**
 * Every report file in the project, parsed, newest first. A file Playout does not read (too large, not a file, a
 * link, a name it does not read) is still listed, as { id, error, skipped: true }, so it is shown with the reason
 * instead of lost. A report no feature can claim is marked `nowhere`, with why.
 */
export function readReports(projectDir) {
  const dir = reportsDir(projectDir);
  const records = allRecords(projectDir);
  moveSettled(projectDir, 'reports', records);
  let names;
  try { names = fs.readdirSync(dir); } catch { return []; }
  const out = [];
  for (const name of names.filter(isReport).slice(0, MAX_FILES)) {
    const file = path.join(dir, name);
    const skip = (error, at) => out.push({ id: name.replace(/\.(md|txt)$/i, ''), error, skipped: true, written: (at ?? new Date(0)).toISOString() });
    let stat;
    try { stat = fs.lstatSync(file); } catch { skip('It cannot be opened.'); continue; }
    if (!NAME.test(name)) { skip('Its name is not read: use letters, digits and dashes.', stat.mtime); continue; }
    if (stat.isSymbolicLink()) { skip('It is a link; Playout does not follow links.', stat.mtime); continue; }
    if (!stat.isFile()) { skip('It is not a file.', stat.mtime); continue; }
    if (stat.size > MAX_BYTES) { skip(`It is larger than ${MAX_BYTES / 1024} KB, so Playout does not read it.`, stat.mtime); continue; }
    out.push({ ...parseReport(fs.readFileSync(file, 'utf8'), name), written: stat.mtime.toISOString() });
  }
  markNowhere(records, out);
  return out.sort((a, b) => b.written.localeCompare(a.written));
}

/**
 * A report that names no feature of the project and no work order of any feature's plan (a plan redone since, a
 * feature that is gone) is about no one feature: it is marked `nowhere` and says why.
 */
// ponytail: reads every feature's record on each listing; keep them by revision if a project grows many features.
function markNowhere(records, reports) {
  const named = reports.filter((r) => !r.skipped);
  if (!named.length) return;
  for (const r of named) {
    if (records.some((record) => reportIsFor(record, r))) continue;
    r.nowhere = true;
    r.error ??= r.feature ? `It names ${r.feature}, which is not a feature of this project.` : `It names ${r.order}, which is not a work order of any feature.`;
  }
}

// A file that could not be read, or is about no feature, could be about any feature: every feature lists it.
const anyFeature = (r) => r.skipped || r.nowhere;

/**
 * The reports about one feature, each with where its line is and what people did with it. An answered report's
 * file has moved out of the waiting folder: it is shown from the copy its answer keeps in the record.
 */
export function featureReports(projectDir, record) {
  const waiting = readReports(projectDir).filter((r) => anyFeature(r) || reportIsFor(record, r));
  const shown = new Set(waiting.map((r) => r.id));
  const answered = Object.entries(record.reports ?? {}).filter(([id, done]) => !shown.has(id) && done.report)
    .map(([id, done]) => ({ ...done.report, id, written: done.report.written ?? done.at }));
  return [...waiting, ...answered].sort((a, b) => String(b.written).localeCompare(String(a.written))).map((r) => reportView(record, r));
}

/** Writes one report file: what `playout report` and a person without the command both produce. */
export function writeReport(projectDir, fields) {
  const report = parseReport(Object.entries(fields).filter(([, v]) => v).map(([k, v]) => `${k}: ${String(v).replace(/\s+/g, ' ').trim()}`).join('\n'), 'new');
  if (report.error) throw new Error(report.error);
  const dir = reportsDir(projectDir);
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '');
  const slug = String(report.order ?? report.feature).replace(/[^\w-]+/g, '-').slice(0, 40);
  const name = `${stamp}-${slug}-${crypto.randomBytes(2).toString('hex')}.md`;
  // `line:` is copied from an order Playout wrote, so a machine path in it is cleaned; what the agent found and
  // would fix (happened, fix) are its own words, kept as written.
  const clean = sanitizer(projectDir);
  const field = (k) => (k === 'line' ? clean.text(report[k]) : report[k]);
  const text = `${['feature', 'order', 'spec', 'line', 'happened', 'fix', 'by'].filter((k) => report[k]).map((k) => `${k}: ${field(k)}`).join('\n')}\n`;
  writeCanonical(projectDir, path.join(dir, name), text);
  return { file: path.join(dir, name), id: name.replace(/\.md$/, '') };
}

const LEARNED = '## Learned from builds';

/**
 * A correction that is true of the whole project goes into the team's `.playout/AGENTS.md`, which every stage reads,
 * so the next spec does not repeat the mistake. One line, under its own heading, that a person can edit or delete.
 */
export function rememberCorrection(projectDir, line) {
  return withProjectLock(projectDir, () => rememberLocked(projectDir, line));
}

function rememberLocked(projectDir, line) {
  const file = path.join(projectDir, '.playout', 'AGENTS.md');
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const entry = `- ${line.replace(/\s+/g, ' ').trim()}`;
  if (text.includes(entry)) return false;
  const next = text.includes(LEARNED)
    ? text.replace(LEARNED, `${LEARNED}\n\n${entry}`).replace(`${entry}\n\n-`, `${entry}\n-`)
    : `${text.replace(/\s*$/, '')}${text.trim() ? '\n\n' : ''}${LEARNED}\n\nCorrections people made after a build, true of the whole project.\n\n${entry}\n`;
  writeCanonical(projectDir, file, next);
  return true;
}

// The words that go into the project's memory: the corrected line, or that a line was wrong when it was removed.
const memoryLine = (c) => (c.after ? `${c.after} (not: "${c.before}")` : `Do not ask for "${c.before}". ${c.why}`);

// ---------- routes ----------

function context({ params }, helpers) {
  const dir = helpers.projectDirOf(params.p);
  helpers.projectOf(dir);
  const featureId = helpers.featureOf(dir, params.f);
  return { dir, featureId, record: helpers.readRecord(dir, featureId) };
}

function listReports(req, helpers) {
  const { dir, record } = context(req, helpers);
  return { reports: featureReports(dir, record), versions: versions(record), unread: unreadFiles(dir) };
}

function apply(req, helpers, run) {
  const { person, params, body } = req;
  const { dir, featureId, record } = context(req, helpers);
  if (body?.remember && person?.role !== 'owner') throw new helpers.HttpError(403, 'Only the person running Playout can add to the project\'s rules.');
  // A report action or a correction changes the record: it names the revision it was based on (section 6).
  assertBase(body?.base, recordRevision(record), { record, revision: recordRevision(record) });
  const who = helpers.actor(person.name, person.seat);
  let result;
  try {
    result = run(record, who);
  } catch (error) {
    if (error instanceof R.Refused) throw helpers.conflict(error.message);
    throw error;
  }
  result.record = helpers.saveRecord(dir, result.record, result.log, { base: recordRevision(record) });
  if (result.log.args?.report) moveSettled(dir, 'reports', [result.record]);
  let remembered = false;
  const made = result.log.op === 'correct' ? result.record.corrections.at(-1) : null;
  if (made && body?.remember) remembered = rememberCorrection(dir, memoryLine(made));
  helpers.announce(dir, params.p, featureId, person.name);
  return { record: result.record, remembered };
}

function actOnReport(req, helpers) {
  const { body, params } = req;
  if (!body || typeof body !== 'object') throw helpers.bad('Send { action, why?, keep?, after?, before?, field?, remember? }.');
  const { dir, record } = context(req, helpers);
  const report = readReports(dir).find((r) => r.id === params.id);
  // An answered report's file has moved to `settled/`: it is answered, not missing.
  if (!report && record.reports?.[params.id]) throw helpers.conflict('This report has already been answered.');
  if (!report) throw helpers.missing('There is no such report.');
  if (anyFeature(report)) throw helpers.bad(`This report is about no one feature: ${report.error ?? 'it names no feature or order.'} Fix or remove its file.`);
  // An unreadable report names no line, so it can still be kept or dismissed with a reason, and nothing else.
  if (report.error && body.action !== 'reject') throw helpers.bad(`This report cannot be read: ${report.error}`);
  return apply(req, helpers, (record, who) => {
    if (body.action === 'reject') return rejectReport(record, report, body.why, who, { keep: Boolean(body.keep) });
    if (body.action === 'open') return openReport(record, report, who);
    if (body.action === 'correct') {
      return correctLine(record, {
        order: body.field === 'rule' ? null : report.order, field: body.field, before: body.before, after: body.after, why: body.why, report, remember: Boolean(body.remember),
      }, who);
    }
    throw helpers.bad('"action" is correct, open or reject.');
  });
}

function correct(req, helpers) {
  const { body } = req;
  if (!body || typeof body !== 'object') throw helpers.bad('Send { order, field, before, after, why, remember? }.');
  return apply(req, helpers, (record, who) => correctLine(record, {
    order: body.order, field: body.field, before: body.before, after: body.after, why: body.why, remember: Boolean(body.remember),
  }, who));
}

export const reportsHttpPackage = {
  name: 'reports',
  routes: [
    { method: 'GET', path: '/api/projects/:p/features/:f/reports', action: 'read', priority: 'before', handler: listReports },
    { method: 'POST', path: '/api/projects/:p/features/:f/reports/:id', action: 'op', priority: 'before', handler: actOnReport },
    { method: 'POST', path: '/api/projects/:p/features/:f/corrections', action: 'op', priority: 'before', handler: correct },
  ],
};

// ---------- the command line ----------

export const REPORT_CLI = {
  usage: 'report <dir> --order <id> --line <text> --happened <text> [--fix <text>] [--feature <id>] [--spec <version>] [--by <name>]\n'
    + '                                                          a line of a work order that is wrong or cannot work; Playout need not be running',
  options: {
    line: { type: 'string' }, happened: { type: 'string' }, fix: { type: 'string' }, feature: { type: 'string' }, spec: { type: 'string' }, by: { type: 'string' },
  },
  run(args, values) {
    const dir = path.resolve(args[0] ?? '.');
    if (!fs.existsSync(path.join(dir, '.playout'))) throw new Error(`${dir} has no .playout folder. Give the project folder.`);
    const order = [values.order].flat().filter(Boolean)[0];
    const { file, id } = writeReport(dir, { feature: values.feature, order, spec: values.spec, line: values.line, happened: values.happened, fix: values.fix, by: values.by });
    return { ok: true, data: { id, file }, lines: [`report written: ${file}`, 'A person sees it on that line in Playout, and corrects the line or says why it stays.'] };
  },
};

export function registerReportsServer() {
  registerHttpPackage(reportsHttpPackage);
  registerCliCommand('report', REPORT_CLI);
}

export function unregisterReportsServer() {
  unregisterHttpPackage(reportsHttpPackage.name);
  unregisterCliCommand('report');
}

