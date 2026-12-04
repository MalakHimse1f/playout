// Version 2 of a project's files (docs/REPOSITORY-FORMAT.md sections 5, 9 and 10): playout.json holds only portable
// folder paths, a path that exists only on this Mac lives in the local-only `.playout/local.json`, and canonical
// files name a known folder's files as "<label>/<relative path>". Opening a version 1 project moves it over once:
// the move is idempotent, validates every file before it replaces it, and on any error leaves every file as it was.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { labelOf, storedFolders } from '../core/folders.js';
import { playoutHome, readText, refreshProjectLock, withProjectLock, writeFileAtomic } from './store.js';
import { migrationLedger } from './settings-log.js';

export const SETTINGS_VERSION = 2;
const LOCAL = 'local.json';
const dot = (root) => path.join(root, '.playout');
const isFull = (p) => path.isAbsolute(p) || /^[A-Za-z]:[\\/]/.test(p);

/** This Mac's folder paths by label: `.playout/local.json`, local-only. An empty object when there is none. */
export function localFolders(root) {
  try {
    const value = JSON.parse(readText(path.join(dot(root), LOCAL)) ?? '{}');
    return value && typeof value.folders === 'object' && !Array.isArray(value.folders) ? { ...value.folders } : {};
  } catch {
    return {};
  }
}

export function writeLocalFolders(root, folders) {
  const file = path.join(dot(root), LOCAL);
  let value = {};
  try { value = JSON.parse(readText(file) ?? '{}') ?? {}; } catch { /* rewritten below */ }
  writeFileAtomic(file, `${JSON.stringify({ ...value, v: 1, folders }, null, 2)}\n`);
}

/**
 * Where a folder's path goes: the same path when it is short already, "." for the project folder, a relative path
 * for a folder inside it or beside it, or null when only this Mac knows it (it moves to local.json).
 */
export function portablePath(root, where) {
  if (!isFull(where)) return where;
  const full = path.resolve(where);
  if (full === root) return '.';
  const rel = path.relative(root, full);
  const inside = !rel.startsWith('..') && !path.isAbsolute(rel);
  const beside = path.dirname(full) === path.dirname(root);
  return inside || beside ? rel.split(path.sep).join('/') : null;
}

/**
 * Settings as playout.json keeps them: portable paths only. Returns { settings, local } where `local` is this Mac's
 * paths by label, to be kept in local.json. `known` is what local.json holds now: a label it knows stays there.
 */
export function splitFolders(root, settings, known = localFolders(root)) {
  const local = { ...known };
  if (!Array.isArray(settings.folders)) {
    const repo = typeof settings.repo === 'string' ? settings.repo.trim() : '';
    const short = repo ? portablePath(root, repo) : repo;
    if (short !== null) return { settings: repo === short ? settings : { ...settings, repo: short }, local };
    // An older "repo" that only this Mac knows becomes one labeled folder, its path kept here.
    const { repo: _, ...rest } = settings;
    const label = labelOf({ label: '', path: repo }, root);
    local[label] = path.resolve(repo);
    return { settings: { ...rest, folders: [{ label }] }, local };
  }
  const folders = storedFolders(settings).map((f) => {
    const label = labelOf(f, root);
    if (!f.path) return { label };
    const short = portablePath(root, f.path);
    if (short === null) {
      local[label] = path.resolve(f.path);
      return { label };
    }
    delete local[label];
    return { label, path: short };
  });
  return { settings: { ...settings, folders }, local };
}

/** Settings as Playout works with them: a folder whose path only this Mac knows gets it back from local.json. */
export function joinFolders(root, settings) {
  if (!Array.isArray(settings?.folders) || settings.folders.every((f) => f?.path)) return settings;
  const local = localFolders(root);
  return { ...settings, folders: settings.folders.map((f) => (f?.path || !local[f?.label] ? f : { ...f, path: local[f.label] })) };
}

/** Labels of folders playout.json names with no path that local.json does not know: on this Mac, reattach them. */
export function detachedFolders(root, settings) {
  if (!Array.isArray(settings?.folders)) return [];
  const local = localFolders(root);
  return settings.folders.filter((f) => f && !f.path && !local[f.label]).map((f) => f.label);
}

/** Every spelling of known folders' full paths, longest first: [[full, label]]. */
function knownPaths(root, settings, local) {
  const pairs = new Map();
  for (const f of storedFolders(settings)) {
    const label = labelOf(f, root);
    const where = f.path ? path.resolve(root, f.path) : local[label];
    if (where && isFull(where)) pairs.set(path.resolve(where), label);
  }
  for (const [label, where] of Object.entries(local)) pairs.set(path.resolve(where), label);
  return [...pairs].sort((a, b) => b[0].length - a[0].length);
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Text with each known folder's full path written "<label>/<relative path>" (or "<label>" for the folder itself).
 * Works on JSON text as it is, so the rest of each line keeps its bytes.
 */
export function portableText(text, pairs) {
  let out = text;
  for (const [full, label] of pairs) {
    for (const spelled of new Set([full, JSON.stringify(full).slice(1, -1)])) {
      const sep = spelled === full ? '/' : JSON.stringify('/').slice(1, -1);
      out = out.replace(new RegExp(`${escape(spelled)}(?=${escape(sep)}|[^\\w./-]|$)`, 'g'), label);
    }
  }
  return out;
}

// Secrets as they show up in what Playout records of a run: real token shapes anywhere in such a field, and the
// value after a credential name in a command line or its output.
const TOKENS = [
  [/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/g, '[private key]'],
  [/(\w+:\/\/)[^/\s@"']+:[^/\s@"']+@/g, '$1[private]@'],
  [/\b(?:sk-[\w-]{16,}|gh[pousr]_\w{16,}|github_pat_\w{16,}|xox[abprs]-[\w-]{10,}|AKIA[0-9A-Z]{16})/g, '[private]'],
  [/((?:access[_-]?key|api[_-]?key|password|passwd|token|secret|private[_-]?key)\s*=\s*["']?)[^\s"',;&]+/gi, '$1[private]'],
  [/(Authorization:\s*Bearer\s+|--token[= ]\s*)[^\s"']+/gi, '$1[private]'],
];
const CREDENTIAL_KEY = /^(?:.*[_-])?(?:access[_-]?key|api[_-]?key|password|passwd|token|secret|credentials?|private[_-]?key|authorization|cookie)(?:[_-].*)?$|(?:AccessKey|ApiKey|PrivateKey|Token|Password|Secret|Credentials?)$/i;
export const isCredentialKey = (key) => CREDENTIAL_KEY.test(key);

/**
 * Fields Playout itself fills in (docs/REPOSITORY-FORMAT.md section 10): where files are, what was run and what it
 * printed. Only these are cleaned. What a person or an agent wrote (a brief, a choice, own words, a note, a comment,
 * layout text, a report) is never rewritten, a full path or a word like "password" in it included.
 */
const GENERATED = new Set([
  'path', 'paths', 'dir', 'cwd', 'repo', 'ref', 'refs', 'file', 'files', 'folder', 'where',
  'cmd', 'command', 'commands', 'env', 'output', 'stdout', 'stderr', 'error', 'errors', 'raw', 'url',
]);

/**
 * The cleaner of what Playout writes into a project's canonical files (records, logs, metrics, the audit log and
 * the other canonical files under .playout/). In a generated field: a known folder's full path becomes
 * "<label>/<relative path>", the project folder ".", Playout's home "$PLAYOUT_HOME", the home folder "~"; real
 * token shapes and credentials become "[private]". Returns value => cleaned copy; `.text(string)` cleans one string
 * that is generated as a whole.
 */
export function sanitizer(dir) {
  const root = path.resolve(dir);
  let settings = {};
  try { settings = JSON.parse(readText(path.join(dot(root), 'playout.json')) ?? '{}') ?? {}; } catch { /* no folders then */ }
  const pairs = new Map(knownPaths(root, settings, localFolders(root)).map(([full, label]) => [full, label]));
  for (const [full, label] of [[root, '.'], [playoutHome(), '$PLAYOUT_HOME'], [os.homedir(), '~']]) {
    if (full !== path.parse(full).root && !pairs.has(full)) pairs.set(full, label);
  }
  const sorted = [...pairs].sort((a, b) => b[0].length - a[0].length);
  const text = (value) => TOKENS.reduce((out, [pattern, to]) => out.replace(pattern, to), portableText(value, sorted));
  const deep = (value, key) => {
    if (typeof value === 'string') return key !== undefined && isCredentialKey(key) ? '[private]' : text(value);
    if (Array.isArray(value)) return value.map((item) => deep(item));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, item]) => [k, deep(item, k)]));
    return value;
  };
  const clean = (value) => {
    if (Array.isArray(value)) return value.map(clean);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, GENERATED.has(key) ? deep(item) : clean(item)]));
  };
  return Object.assign(clean, { text });
}

/** Text of playout.json with only what the move needs changed: "v", and folder paths. Verified by parsing. */
function movedSettingsText(text, before, after) {
  let out = text.replace(/("v"\s*:\s*)1(?=\s*[,}])/, `$1${SETTINGS_VERSION}`);
  const was = storedFolders(before);
  const now = Array.isArray(after.folders) ? after.folders : null;
  if (now && Array.isArray(before.folders)) {
    was.forEach((f, i) => {
      if (!f.path || now[i]?.path === f.path) return;
      const quoted = JSON.stringify(f.path);
      out = now[i]?.path !== undefined
        ? out.replace(new RegExp(`("path"\\s*:\\s*)${escape(quoted)}`), `$1${JSON.stringify(now[i].path)}`)
        : out.replace(new RegExp(`,\\s*"path"\\s*:\\s*${escape(quoted)}|"path"\\s*:\\s*${escape(quoted)}\\s*,\\s*`), '');
    });
  } else if (typeof before.repo === 'string' && after.repo !== undefined && after.repo !== before.repo) {
    out = out.replace(new RegExp(`("repo"\\s*:\\s*)${escape(JSON.stringify(before.repo))}`), `$1${JSON.stringify(after.repo)}`);
  }
  const wanted = { ...after, v: SETTINGS_VERSION };
  try {
    if (JSON.stringify(JSON.parse(out)) === JSON.stringify(wanted)) return out;
  } catch { /* written in full below */ }
  return `${JSON.stringify(wanted, null, 2)}\n`;
}

const parses = (text) => { try { JSON.parse(text); return true; } catch { return false; } };

/**
 * A log's text with paths made portable line by line. A line that does not read as JSON (cut off by a crash, or
 * edited by hand) is left exactly as it is; every other line is rewritten only if it still reads as JSON after.
 */
export function portableLines(text, pairs) {
  return text.split('\n').map((line) => {
    if (!line.trim() || !parses(line)) return line;
    const next = portableText(line, pairs);
    return parses(next) ? next : line;
  }).join('\n');
}

/**
 * Replaces files together, all or none. Every new text is checked before any file is written; the old bytes (or
 * that the file was not there) are kept until every file is written and read back, and on any error every file is
 * put back as it was.
 */
function replaceAll(changes) {
  for (const { file, text, json } of changes) if (json && !parses(text)) throw new Error(`${file} would not read back as JSON`);
  const done = [];
  try {
    for (const { file, text } of changes) {
      done.push({ file, old: fs.existsSync(file) ? fs.readFileSync(file) : null });
      writeFileAtomic(file, text);
      if (fs.readFileSync(file, 'utf8') !== text) throw new Error(`${file} did not read back as written`);
    }
  } catch (error) {
    for (const { file, old } of done.reverse()) {
      if (old === null) fs.rmSync(file, { force: true });
      else writeFileAtomic(file, old);
    }
    throw error;
  }
}

/** The canonical JSON files of features that can name a folder: records, their logs and their metrics. */
function featureFiles(root) {
  const folder = path.join(dot(root), 'features');
  if (!fs.existsSync(folder)) return [];
  return fs.readdirSync(folder, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => ({
    id: e.name,
    files: ['record.json', 'log.jsonl', 'metrics.json'].map((name) => path.join(folder, e.name, name)).filter((f) => fs.existsSync(f)),
  }));
}

/**
 * Moves a version 1 project to version 2. Does nothing for a project that is version 2 already (or newer), so a
 * second run changes no byte. Returns { moved: boolean, local: string[] (labels now kept in local.json) }.
 */
export function migrateProject(dir) {
  const root = path.resolve(dir);
  const settingsFile = path.join(dot(root), 'playout.json');
  const versionOne = (text) => {
    if (text === null) return null;
    try {
      const value = JSON.parse(text);
      return value?.v === undefined || value.v === 1 ? value : null;
    } catch {
      return null; // shown as the error it is, elsewhere
    }
  };
  // Looked at once without the lock, so a version 2 project costs one read; again inside it, so two processes move once.
  if (!versionOne(readText(settingsFile))) return { moved: false, local: [] };
  return withProjectLock(root, () => {
    const text = readText(settingsFile);
    const before = versionOne(text);
    if (!before) return { moved: false, local: [] };
    const at = new Date().toISOString();
    const { settings: after, local } = splitFolders(root, before);
    const pairs = knownPaths(root, before, local);
    // Every new text is made first; then all of them are written in one replace, playout.json last, or none is.
    const changes = [];
    for (const { id, files } of featureFiles(root)) {
      refreshProjectLock(root);
      const edits = files.map((file) => ({ file, before: fs.readFileSync(file, 'utf8') }))
        .map((c) => ({ ...c, text: c.file.endsWith('.jsonl') ? portableLines(c.before, pairs) : parses(c.before) ? portableText(c.before, pairs) : c.before }))
        .map((c) => ({ ...c, json: !c.file.endsWith('.jsonl') && parses(c.before) }))
        .filter((c) => c.text !== c.before);
      if (!edits.length) continue;
      const log = path.join(dot(root), 'features', id, 'log.jsonl');
      const logged = edits.find((c) => c.file === log) ?? { file: log, before: readText(log) ?? '', text: readText(log) ?? '' };
      const line = `${JSON.stringify({ at, by: 'playout', seat: 'agent', op: 'migrate', args: { v: SETTINGS_VERSION, files: edits.length } })}\n`;
      // A log whose last line was cut off gets the move's line on a line of its own; the cut line stays as it is.
      logged.text = `${logged.text}${logged.text && !logged.text.endsWith('\n') ? '\n' : ''}${line}`;
      changes.push(...edits.filter((c) => c !== logged), logged);
    }
    if (Object.keys(local).length) {
      let value = {};
      try { value = JSON.parse(readText(path.join(dot(root), LOCAL)) ?? '{}') ?? {}; } catch { /* rewritten */ }
      changes.push({ file: path.join(dot(root), LOCAL), text: `${JSON.stringify({ ...value, v: 1, folders: local }, null, 2)}\n`, json: true });
    }
    const next = movedSettingsText(text, before, after);
    changes.push(migrationLedger(root, {
      settings: next,
      rewrite: (log) => portableLines(log, pairs),
      changes: storedFolders(before).map((f, i) => ({ f, to: storedFolders(after)[i] }))
        .filter(({ f, to }) => f.path !== (to?.path ?? ''))
        .map(({ f, to }) => ({ file: 'playout.json', path: `/folders/${labelOf(f, root)}`, before: portableText(f.path, pairs), after: to?.path ?? 'kept on this Mac' })),
      at,
    }));
    changes.push({ file: settingsFile, text: next, json: true });
    replaceAll(changes);
    return { moved: true, local: Object.keys(local) };
  });
}
