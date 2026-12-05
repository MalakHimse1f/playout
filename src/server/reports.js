// Reports from the repository, on the server: the files in `.playout/reports/`, the routes that list them and act on
// them, the `playout report` command that writes one while Playout is not running, and the project's memory of
// corrections that hold for the whole project.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import * as R from '../core/record.js';
import { correctLine, openReport, parseReport, rejectReport, reportIsFor, reportView, versions } from '../core/reports.js';
import { REPORT_FOLDER } from '../core/render.js';
import { registerCliCommand, unregisterCliCommand } from './cli.js';
import { registerHttpPackage, unregisterHttpPackage } from './http.js';
import { assertBase, listFeatures, readRecord, recordRevision, withProjectLock, writeCanonical } from './store.js';
import { sanitizer } from './migrate.js';

const MAX_FILES = 500;
const MAX_BYTES = 64 * 1024;
/** The files Playout reads in the report and update folders. */
export const NAME = /^[\w.-]{1,120}\.(md|txt)$/i;

export const reportsDir = (projectDir) => path.join(projectDir, ...REPORT_FOLDER.split('/'));

/**
 * Every report file in the project, parsed, newest first. A file Playout does not read (too large, not a file, a
 * link, a name it does not read) is still listed, as { id, error, skipped: true }, so it is shown with the reason
 * instead of lost. A report no feature can claim is marked `nowhere`, with why.
 */
export function readReports(projectDir) {
  const dir = reportsDir(projectDir);
  let names;
  try { names = fs.readdirSync(dir); } catch { return []; }
  const out = [];
  for (const name of names.filter((n) => /\.(md|txt)$/i.test(n) && n.toLowerCase() !== 'readme.md').slice(0, MAX_FILES)) {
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
  markNowhere(projectDir, out);
  return out.sort((a, b) => b.written.localeCompare(a.written));
}

/**
 * A report that names no feature of the project and no work order of any feature's plan (a plan redone since, a
 * feature that is gone) is about no one feature: it is marked `nowhere` and says why.
 */
// ponytail: reads every feature's record on each listing; keep them by revision if a project grows many features.
function markNowhere(projectDir, reports) {
  const named = reports.filter((r) => !r.skipped);
  if (!named.length) return;
  const records = listFeatures(projectDir).flatMap((f) => { try { return [readRecord(projectDir, f.id)]; } catch { return []; } });
  for (const r of named) {
    if (records.some((record) => reportIsFor(record, r))) continue;
    r.nowhere = true;
    r.error ??= r.feature ? `It names ${r.feature}, which is not a feature of this project.` : `It names ${r.order}, which is not a work order of any feature.`;
  }
}

// A file that could not be read, or is about no feature, could be about any feature: every feature lists it.
const anyFeature = (r) => r.skipped || r.nowhere;

/** The reports about one feature, each with where its line is and what people did with it. */
export function featureReports(projectDir, record) {
  return readReports(projectDir).filter((r) => anyFeature(r) || reportIsFor(record, r)).map((r) => reportView(record, r));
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
  return { reports: featureReports(dir, record), versions: versions(record) };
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
  let remembered = false;
  const made = result.log.op === 'correct' ? result.record.corrections.at(-1) : null;
  if (made && body?.remember) remembered = rememberCorrection(dir, memoryLine(made));
  helpers.announce(dir, params.p, featureId, person.name);
  return { record: result.record, remembered };
}

function actOnReport(req, helpers) {
  const { body, params } = req;
  if (!body || typeof body !== 'object') throw helpers.bad('Send { action, why?, keep?, after?, before?, field?, remember? }.');
  const { dir } = context(req, helpers);
  const report = readReports(dir).find((r) => r.id === params.id);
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

