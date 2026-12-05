// Outside submissions (PL-033): an agent on another machine sends a wrong-line report or a work order's update
// straight to the Mac, through the key the share link carries, so nobody copies files by hand. Each one is written
// as the same file `playout report` and `playout update` write, and goes the same way from there: a report shows on
// its line, an update is taken into the order at once. Without the key nothing is read or written.
import fs from 'node:fs';

import { planOrders } from '../core/record.js';
import { REPORT_FIELDS, parseReport, reportView } from '../core/reports.js';
import { UPDATE_FIELDS } from '../core/updates.js';
import { keyOf } from './backlog-builds.js';
import { NAME, moveSettled, reportsDir, writeReport } from './reports.js';
import { StoreError } from './store.js';
import { takeUpdates, updatesDir, writeUpdate } from './updates.js';

const MAX_FIELD = 4000; // what a report or update file keeps of each field
const MAX_BODY = 64 * 1024; // what Playout reads of a report or update file
// ponytail: a cap on waiting files, not a rate per sender: Playout reads only the first 500 files of a folder, so a
// 501st would wait unread. Answered and taken files move aside first, so only waiting ones count (PL-085). Add a
// per-key rate when a key is shared with agents that misbehave.
const MAX_FILES = 500;

/** The key, the size, the fields and the order: a refusal names what is wrong and nothing is written. */
function checked(req, h, folder, fields, required) {
  const { person, body, params } = req;
  if (person.role !== 'owner' && person.role !== 'visitor' && !h.accessKey(keyOf(req))) {
    throw new h.HttpError(401, 'This needs the access key from the share link. Send it as x-playout-key.');
  }
  if (Buffer.byteLength(JSON.stringify(body ?? {})) > MAX_BODY) throw new h.HttpError(413, 'The request is larger than 64 KB.');
  const extra = Object.keys(body ?? {}).filter((k) => !fields.includes(k));
  if (extra.length) throw h.bad(`This takes only ${fields.map((f) => `"${f}"`).join(', ')}, not ${extra.map((f) => `"${f}"`).join(', ')}.`);
  for (const [k, v] of Object.entries(body ?? {})) {
    if (typeof v !== 'string') throw h.bad(`"${k}" is text.`);
    if (v.length > MAX_FIELD) throw h.bad(`"${k}" is longer than ${MAX_FIELD} characters.`);
  }
  for (const k of required) if (!body?.[k]?.trim()) throw h.bad(`Give "${k}".`);
  const dir = h.projectDirOf(params.p);
  h.projectOf(dir);
  const featureId = h.featureOf(dir, params.f);
  const record = h.readRecord(dir, featureId);
  if (!planOrders(record).some((o) => o.id === body.order)) throw h.missing(`There is no work order "${body.order}" in ${featureId}.`);
  moveSettled(dir, folder === reportsDir ? 'reports' : 'updates');
  let waiting = 0;
  try { waiting = fs.readdirSync(folder(dir)).filter((n) => NAME.test(n) && n.toLowerCase() !== 'readme.md').length; } catch { /* no folder yet */ }
  if (waiting >= MAX_FILES) throw new h.HttpError(429, `This project's folder for these already holds ${MAX_FILES} files, the most Playout reads, so it is full. The owner must answer or remove some on the Mac before more can arrive.`);
  return { dir, featureId, record, by: body.by || person.name || undefined };
}

function submitReport(req, h) {
  const fields = REPORT_FIELDS.filter((k) => k !== 'feature');
  const { dir, featureId, record, by } = checked(req, h, reportsDir, fields, ['order', 'line', 'happened']);
  const { file, id } = writeReport(dir, { ...req.body, feature: featureId, by });
  const report = parseReport(fs.readFileSync(file, 'utf8'), id);
  h.tell('project', { project: req.params.p, what: ['reports'] }, { project: req.params.p, wide: true });
  return { report: reportView(record, report) };
}

function submitUpdate(req, h) {
  const fields = UPDATE_FIELDS.filter((k) => k !== 'feature');
  const { dir, featureId, by } = checked(req, h, updatesDir, fields, ['order', 'status']);
  let id;
  try {
    ({ id } = writeUpdate(dir, { ...req.body, feature: featureId, by }));
  } catch (error) {
    throw h.bad(error.message); // what parseUpdate refuses: a status that is not done, question or blocked, no why
  }
  // A feature being built takes its updates in when the build ends, as every update file does.
  if (h.runningOf({ project: req.params.p, feature: featureId }).length) return { update: { id, waiting: true } };
  let took;
  try {
    took = takeUpdates(dir, featureId);
  } catch (error) {
    // The record changed under it (the update monitor, a build ending): the file is written, and the monitor takes it.
    if (error instanceof StoreError && error.status === 409) return { update: { id, waiting: true } };
    throw error;
  }
  if (took) h.announce(dir, req.params.p, featureId, took.by);
  const record = h.readRecord(dir, featureId);
  return { update: { id, ...record.updates?.[id] } };
}

export const submissionsHttpPackage = {
  name: 'submissions',
  routes: [
    { method: 'POST', path: '/api/projects/:p/features/:f/reports', action: 'outside.submit', priority: 'before', bodyLimit: MAX_BODY, handler: submitReport },
    { method: 'POST', path: '/api/projects/:p/features/:f/updates', action: 'outside.submit', priority: 'before', bodyLimit: MAX_BODY, handler: submitUpdate },
  ],
};
