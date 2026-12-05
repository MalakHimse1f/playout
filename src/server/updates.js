// Write-back from outside agents, on the server: the files in `.playout/updates/`, taking them into the record on
// their own, the `playout update` command that writes one while Playout is not running, and undoing one.
// The rules for what an update may change are in core/updates.js.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { UPDATE_FIELDS, UPDATE_FOLDER, parseUpdate, takeUpdate, undoUpdate, updateIsFor } from '../core/updates.js';
import { registerCliCommand, unregisterCliCommand } from './cli.js';
import { projectId, registerHttpPackage, unregisterHttpPackage } from './http.js';
import { featureDir, listFeatures, listProjects, readRecord, readText, recordRevision, saveRecord, writeCanonical } from './store.js';
import { sanitizer } from './migrate.js';
import { moveSettled } from './reports.js';

const MAX_FILES = 500;
const MAX_BYTES = 64 * 1024;
const NAME = /^[\w.-]{1,120}\.(md|txt)$/i;

export const updatesDir = (projectDir) => path.join(projectDir, ...UPDATE_FOLDER.split('/'));

/** Every update file in the project, parsed, oldest first. A file that is too large or not text is passed over. */
export function readUpdates(projectDir) {
  const dir = updatesDir(projectDir);
  let names;
  try { names = fs.readdirSync(dir); } catch { return []; }
  const out = [];
  for (const name of names.filter((n) => NAME.test(n) && n.toLowerCase() !== 'readme.md').slice(0, MAX_FILES)) {
    const file = path.join(dir, name);
    let stat;
    try { stat = fs.statSync(file); } catch { continue; }
    if (!stat.isFile() || stat.size > MAX_BYTES) continue;
    out.push({ ...parseUpdate(fs.readFileSync(file, 'utf8'), name), written: stat.mtime.toISOString() });
  }
  return out.sort((a, b) => a.written.localeCompare(b.written) || a.id.localeCompare(b.id));
}

/** Writes one update file: what `playout update` and an agent without the command both produce. */
export function writeUpdate(projectDir, fields) {
  const text = UPDATE_FIELDS.filter((k) => fields[k]).map((k) => `${k}: ${String(fields[k]).replace(/\s+/g, ' ').trim()}`).join('\n');
  const update = parseUpdate(text, 'new');
  if (update.error) throw new Error(update.error);
  const dir = updatesDir(projectDir);
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '');
  const name = `${stamp}-${String(update.order).replace(/[^\w-]+/g, '-').slice(0, 40)}-${crypto.randomBytes(2).toString('hex')}.md`;
  // `checks:` names the commands the agent ran: a machine path or a token in them is cleaned. The rest is its words.
  const clean = sanitizer(projectDir);
  const written = text.split('\n').map((l) => (l.startsWith('checks: ') ? `checks: ${clean.text(l.slice(8))}` : l)).join('\n');
  writeCanonical(projectDir, path.join(dir, name), `${written}\n`);
  return { file: path.join(dir, name), id: name.replace(/\.md$/, '') };
}

// ---------- taking updates in ----------

const HOOKS = new Map();

/**
 * Called after Playout takes in an outside agent's update that changed a work order, with
 * { projectDir, featureId, record, update }. The automatic check after a build can start from here on an outside
 * "done" (update.status === 'done').
 */
export function registerUpdateHook(name, fn) { HOOKS.set(name, fn); }
export function unregisterUpdateHook(name) { HOOKS.delete(name); }

function logLines(projectDir, featureId) {
  const lines = [];
  for (const line of (readText(path.join(featureDir(projectDir, featureId), 'log.jsonl')) ?? '').split('\n')) {
    try { if (line.trim()) lines.push(JSON.parse(line)); } catch { /* a line cut off by a crash */ }
  }
  return lines;
}

// When the order's state last changed: by a person, a build, a correction, or an update (at the time it was written).
const CHANGES = new Set(['order-state', 'outside-undo', 'correct']);
function changedAt(lines, orderId) {
  for (let i = lines.length - 1; i >= 0; i--) {
    const { op, args, at } = lines[i];
    if (args?.order !== orderId) continue;
    if (op === 'outside-update' && args.applied) return args.written ?? at;
    if (CHANGES.has(op)) return at;
  }
  return null;
}

/**
 * Takes every new update for one feature into its record. Returns null when there was none, else
 * { record, taken: [entry], by }, where `by` names who sent them all, or is 'An outside agent' when they differ. Do not call it while a build of the feature runs: the build writes the record too.
 */
export function takeUpdates(projectDir, featureId, { at = new Date().toISOString() } = {}) {
  const files = readUpdates(projectDir);
  if (!files.length) return null;
  let record = readRecord(projectDir, featureId);
  const base = recordRevision(record);
  const fresh = files.filter((u) => !record.updates?.[u.id] && updateIsFor(record, u));
  if (!fresh.length) {
    moveSettled(projectDir, 'updates', [record]); // what it took in before
    return null;
  }
  const lines = logLines(projectDir, featureId);
  const added = [];
  const taken = [];
  for (const update of fresh) {
    const who = { by: update.by || 'An outside agent', seat: 'agent', at };
    const result = takeUpdate(record, update, { who, written: update.written, changedAt: changedAt([...lines, ...added], update.order) });
    record = result.record;
    added.push({ ...result.log, args: { ...result.log.args, written: update.written } });
    taken.push({ update, entry: result.entry });
  }
  saveRecord(projectDir, record, added, { base });
  moveSettled(projectDir, 'updates', [record]);
  for (const { update, entry } of taken) {
    if (!entry.applied) continue;
    for (const hook of HOOKS.values()) {
      Promise.resolve().then(() => hook({ projectDir, featureId, record, update: { id: update.id, ...entry } })).catch(() => {});
    }
  }
  const senders = new Set(taken.map((t) => t.update.by || 'An outside agent'));
  return { record, taken: taken.map((t) => t.entry), by: senders.size === 1 ? [...senders][0] : 'An outside agent' };
}

// ---------- while Playout runs ----------

// The file watcher in live.js looks at once when a project's files change; this is the slow safety net.
const WATCH_MS = 15_000;

/**
 * Looks at every project's update folder when its files change, and every 15 seconds besides. When a file name is
 * new there, the project's features take their updates in and everyone who has one open is told. A feature that is
 * being built waits for the build.
 */
export function watchUpdates(helpers, { every = WATCH_MS } = {}) {
  const seen = new Map(); // project folder -> the file names last taken in
  const look = () => {
    for (const { dir } of listProjects()) {
      let names;
      try { names = fs.readdirSync(updatesDir(dir)).filter((n) => NAME.test(n)).sort().join('|'); } catch { continue; }
      if (!names || seen.get(dir) === names) continue;
      const project = projectId(dir);
      let waiting = false;
      for (const { id } of listFeatures(dir)) {
        try {
          if (helpers.runningOf({ project, feature: id }).length) { waiting = true; continue; }
          const took = takeUpdates(dir, id);
          if (took) helpers.announce(dir, project, id, took.by);
        } catch {
          // a feature that cannot be read is left as it is
        }
      }
      if (!waiting) seen.set(dir, names);
    }
  };
  const timer = setInterval(look, every);
  timer.unref?.();
  look();
  return { look, stop: () => clearInterval(timer) };
}

let watcher = null;

/** Looks for new update files now, while Playout runs. */
export function lookForUpdates() {
  try { watcher?.look(); } catch { /* the next look tries again */ }
}

export const updatesHttpPackage = {
  name: 'updates',
  operations: [
    { name: 'undoUpdate', args: ['string'], needs: 'op.order-state', run: (record, [id], who) => undoUpdate(record, id, who) },
  ],
  startMonitors(_projects, helpers) {
    watcher?.stop();
    watcher = watchUpdates(helpers);
  },
  stopMonitors() {
    watcher?.stop();
    watcher = null;
  },
};

// ---------- the command line ----------

export const UPDATE_CLI = {
  usage: 'update <dir> --order <id> --status done|question|blocked [--did <text>] [--checks <text>] [--folders <labels>] [--why <text>] [--spec <version>] [--feature <id>] [--by <name>]\n'
    + '                                                          how a work order built outside Playout ended; Playout need not be running',
  options: {
    status: { type: 'string' }, did: { type: 'string' }, checks: { type: 'string' }, folders: { type: 'string' }, why: { type: 'string' },
    feature: { type: 'string' }, spec: { type: 'string' }, by: { type: 'string' },
  },
  run(args, values) {
    const dir = path.resolve(args[0] ?? '.');
    if (!fs.existsSync(path.join(dir, '.playout'))) throw new Error(`${dir} has no .playout folder. Give the project folder.`);
    const order = [values.order].flat().filter(Boolean)[0];
    const { file, id } = writeUpdate(dir, { feature: values.feature, order, spec: values.spec, status: values.status, did: values.did, checks: values.checks, folders: values.folders, why: values.why, by: values.by });
    return { ok: true, data: { id, file }, lines: [`update written: ${file}`, 'Playout takes it in at once while it runs, or when it next starts. A person sees it on the work order and can undo it.'] };
  },
};

export function registerUpdatesServer() {
  registerHttpPackage(updatesHttpPackage);
  registerCliCommand('update', UPDATE_CLI);
}

export function unregisterUpdatesServer() {
  unregisterHttpPackage(updatesHttpPackage.name);
  unregisterCliCommand('update');
}
