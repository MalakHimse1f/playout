// Version 2 of a project's files (docs/REPOSITORY-FORMAT.md sections 5, 9 and 10): playout.json holds only portable
// folder paths, a path that exists only on this Mac lives in the local-only `.playout/local.json`, and canonical
// files name a known folder's files as "<label>/<relative path>". Opening a version 1 project moves it over once:
// the move is idempotent, validates every file before it replaces it, and on any error leaves every file as it was.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { HOME_VAR, HOST_ROOTS, SHARE, labelOf, lastName, replaceMachinePaths, storedFolders } from '../core/folders.js';
import { AUTOPILOT_TOOLS, MASKED_SOURCE, customId, customToolProblem } from '../core/autopilot.js';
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

/** This Mac's check commands: the ones in `.playout/local.json` that name a path only this Mac has, or null. */
export function localChecks(root) {
  try {
    const value = JSON.parse(readText(path.join(dot(root), LOCAL)) ?? '{}');
    return value?.checks && typeof value.checks === 'object' && !Array.isArray(value.checks) ? value.checks : null;
  } catch {
    return null;
  }
}

/**
 * This Mac's own autopilot tools (PL-183) as local.json holds them: { tools, skipped }. A tool that fails the checks
 * a save makes is skipped, with why, so one bad line neither blocks every save nor reaches a run.
 */
export function readLocalTools(root) {
  let custom;
  try { custom = JSON.parse(readText(path.join(dot(root), LOCAL)) ?? '{}')?.autopilot?.custom; } catch { return { tools: [], skipped: [] }; }
  if (!Array.isArray(custom)) return { tools: [], skipped: [] };
  const tools = [];
  const skipped = [];
  for (const tool of custom) {
    const why = customToolProblem(tool) ?? (tools.some((t) => t.id === tool.id) ? 'Another tool here has the same id.' : null);
    if (why) skipped.push({ name: typeof tool?.name === 'string' ? tool.name : String(tool?.id ?? 'a tool'), why });
    else tools.push(tool);
  }
  return { tools, skipped };
}

/** This Mac's own autopilot tools that pass the checks, or null. */
export function localTools(root) {
  const { tools } = readLocalTools(root);
  return tools.length ? tools : null;
}

// A web address that carries a key: a query value named like one, or a long opaque value. It stays on this Mac.
const SECRET_PARAM = /^(?:key|api[_-]?key|apikey|token|access[_-]?token|auth|secret|client[_-]?secret|sig|signature|password|passwd)$/i;
export function secretQuery(source) {
  if (typeof source !== 'string' || !/^https?:\/\//i.test(source)) return false;
  let url;
  try { url = new URL(source); } catch { return false; }
  return [...url.searchParams].some(([name, value]) => SECRET_PARAM.test(name)
    || (/^[\w-]{24,}$/.test(value) && /\d/.test(value) && /[a-z]/i.test(value)));
}

/** Whether a tool's path, command or URL is this Mac's own or holds a secret: a visitor is not shown it. */
export const privateSource = (source) => typeof source === 'string' && (ABSOLUTE.test(source.replace(QUOTED_REGEX, '$1'))
  || HOME.test(source) || source.includes(os.homedir()) || secretIn(source) || secretQuery(source));

/**
 * local.json's text with this Mac's folders, and (when given, null to clear) its own check commands and its own
 * autopilot tools.
 */
export function localText(root, folders, checks, tools) {
  let value = {};
  try { value = JSON.parse(readText(path.join(dot(root), LOCAL)) ?? '{}') ?? {}; } catch { /* rewritten below */ }
  if (checks !== undefined) {
    delete value.checks;
    if (checks) value.checks = checks;
  }
  if (tools !== undefined) {
    delete value.autopilot;
    if (tools) value.autopilot = { custom: tools };
  }
  return `${JSON.stringify({ ...value, v: 1, folders }, null, 2)}\n`;
}

/** Writes local.json: this Mac's folders, and (when given, null to clear) its own check commands and autopilot tools. */
export function writeLocalFolders(root, folders, checks, tools) {
  writeFileAtomic(path.join(dot(root), LOCAL), localText(root, folders, checks, tools));
}

// A command that holds this Mac's own things: an absolute path (a tool under /opt, a home folder, a mounted volume, a
// drive letter, the project's or any known folder's full path; /dev/ alone is the same everywhere), or a secret (a
// token, a key, a password). It runs on this Mac only, so it is kept, as written, in the local-only local.json and
// never in the shared playout.json (section 5: absolute paths are removed before a canonical file is written).
const secretIn = (text) => TOKENS.some(([pattern, to]) => text.replace(pattern, to) !== text);
// A path may follow a separator, a quote or a backtick; a quoted one may start with a folder whose name begins with a
// space ("/ My Tools/lint"). After a comma, @ (curl's file argument), [, {, + or an option (-I/usr, -isystem/usr) it
// counts only when its first folder is a host root, so "sed s,/a,/b," stays shared. file:///, \\server\share and a drive
// letter are always this Mac's.
const ROOT_NAME = `(?:${[...HOST_ROOTS].join('|')})(?=$|[^\\p{L}\\p{N}_.@+-])`;
const ABSOLUTE = new RegExp([
  `(?:^|[\\s"'=:(<>|;&\`])(?:\\/(?!\\/|dev\\/)[^\\s/"'\`]|[A-Za-z]:[\\\\/]|${SHARE})`,
  `(?:[,@\\[{+]|(?:^|\\s)-[A-Za-z][\\w-]*)(?:\\/${ROOT_NAME}|[A-Za-z]:[\\\\/])`,
  '["\'`]\\/ +[^\\s/"\'`]', 'file:\\/\\/\\/',
].join('|'), 'u');
// A quoted /regex/ (awk '/ error/', grep "/warn/") is not a path unless its first folder is a host root.
const QUOTED_REGEX = new RegExp(`(["'\`])\\/(?!${ROOT_NAME})[^/"'\`\\n]*\\/(?=\\1|[\\s{])`, 'gu');
// A home folder however a shell spells it: ~ or ~name (any language: ~jörg) as a path start, $HOME, ${HOME},
// $env:USERPROFILE, %USERPROFILE%, %LOCALAPPDATA% and the like.
const HOME = new RegExp(`(?:^|[\\s"'=:(<>|;&,@\`])~[\\p{L}\\p{N}_.-]*(?=$|[\\s/\\\\"'\`;&|)])|${HOME_VAR}`, 'iu');
const machinePath = (root, folders = []) => (command) => typeof command === 'string'
  && (ABSOLUTE.test(command.replace(QUOTED_REGEX, '$1')) || HOME.test(command) || command.includes(root) || command.includes(os.homedir())
    || folders.some((full) => full !== path.parse(full).root && command.includes(full)) || secretIn(command));

/**
 * Check commands split by where they may live: { portable, local } where `local` holds each command (and each
 * allowed command) that names a path only this Mac has, or is null when there is none. The text is never changed.
 */
function splitChecks(root, checks, folders) {
  if (!checks || typeof checks !== 'object' || Array.isArray(checks)) return { portable: checks, local: null };
  const mine = machinePath(root, folders);
  const portable = {};
  const local = {};
  for (const [key, value] of Object.entries(checks)) {
    if (key === 'allow' && Array.isArray(value)) {
      const here = value.filter(mine);
      portable.allow = value.filter((command) => !mine(command));
      if (here.length) local.allow = here;
    } else if (key === 'folders' && value && typeof value === 'object' && !Array.isArray(value)) {
      // Another folder's commands (PL-029, PL-092): each one goes where its own text says, under its label.
      for (const [label, commands] of Object.entries(value)) {
        if (!commands || typeof commands !== 'object' || Array.isArray(commands)) { (portable.folders ??= {})[label] = commands; continue; }
        for (const [name, command] of Object.entries(commands)) {
          const to = mine(command) ? local : portable;
          to.folders ??= {};
          (to.folders[label] ??= {})[name] = command;
        }
      }
    } else if (mine(value)) local[key] = value;
    else portable[key] = value;
  }
  if (Array.isArray(checks.allow) && !portable.allow.length && local.allow) delete portable.allow;
  return { portable, local: Object.keys(local).length ? local : null };
}

/**
 * Where a folder's path goes: "." for the project folder, a relative path for a folder inside it or beside it, or
 * null when only this Mac knows it (it moves to local.json). A relative path is read from the project folder first,
 * so "../../other/api" is a path only this Mac knows too.
 */
export function portablePath(root, where) {
  const full = path.resolve(root, where);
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
  const full = [...storedFolders(settings ?? {}).map((f) => f.path && path.resolve(root, f.path)), typeof settings?.repo === 'string' && settings.repo ? path.resolve(root, settings.repo) : null, ...Object.values(known)]
    .filter((where) => where && isFull(where));
  const { portable, local: localChecks } = splitChecks(root, settings?.checks, full);
  const split = splitFolderPaths(root, settings?.checks === undefined ? settings : { ...settings, checks: portable }, known);
  // An autopilot tool the person added (PL-183) whose path or command only this Mac has stays in local.json too.
  let custom = split.settings?.autopilot?.custom;
  if (!Array.isArray(custom)) return { ...split, localChecks, localTools: null };
  // A source a visitor was shown masked comes back as it is on this Mac; one this Mac does not know is dropped.
  if (custom.some((tool) => tool?.source === MASKED_SOURCE)) {
    const held = localTools(root) ?? [];
    custom = custom.flatMap((tool) => (tool?.source !== MASKED_SOURCE ? [tool] : held.filter((t) => t.id === tool.id).map((t) => ({ ...tool, source: t.source }))));
  }
  const mine = machinePath(root, full);
  const here = custom.filter((tool) => mine(tool?.source) || secretQuery(tool?.source));
  if (!here.length) return { ...split, localChecks, localTools: null };
  const autopilot = { ...split.settings.autopilot, custom: custom.filter((tool) => !here.includes(tool)) };
  if (!autopilot.custom.length) delete autopilot.custom;
  return { ...split, settings: { ...split.settings, autopilot }, localChecks, localTools: here };
}

function splitFolderPaths(root, settings, known) {
  const local = { ...known };
  if (!Array.isArray(settings.folders)) {
    const repo = typeof settings.repo === 'string' ? settings.repo.trim() : '';
    const short = repo ? portablePath(root, repo) : repo;
    if (short !== null) return { settings: repo === short ? settings : { ...settings, repo: short }, local };
    // An older "repo" that only this Mac knows becomes one labeled folder, its path kept here.
    const { repo: _, ...rest } = settings;
    const label = labelOf({ label: '', path: repo }, root);
    local[label] = path.resolve(root, repo);
    return { settings: { ...rest, folders: [{ label }] }, local };
  }
  const folders = storedFolders(settings).map((f) => {
    const label = labelOf(f, root);
    if (!f.path) return { label };
    const short = portablePath(root, f.path);
    if (short === null) {
      local[label] = path.resolve(root, f.path);
      return { label };
    }
    delete local[label];
    return { label, path: short };
  });
  return { settings: { ...settings, folders }, local };
}

/** Settings as Playout works with them: a folder whose path only this Mac knows gets it back from local.json. */
export function joinFolders(root, settings) {
  const tools = localTools(root);
  if (!tools || !settings || typeof settings !== 'object') return joinFolderPaths(root, settings);
  // A tool shared in playout.json may have the id of one of this Mac's: this Mac's takes a free id, so saves still pass.
  const shared = Array.isArray(settings.autopilot?.custom) ? settings.autopilot.custom : [];
  const taken = [...AUTOPILOT_TOOLS, ...shared].map((t) => t?.id);
  const mine = tools.map((tool) => {
    if (!taken.includes(tool.id)) { taken.push(tool.id); return tool; }
    const id = customId(tool.name, taken);
    taken.push(id);
    return { ...tool, id };
  });
  return joinFolderPaths(root, { ...settings, autopilot: { ...settings.autopilot, custom: [...shared, ...mine] } });
}

function joinFolderPaths(root, settings) {
  const checks = localChecks(root);
  const joined = checks && settings && typeof settings === 'object' ? {
    ...settings,
    checks: {
      ...(settings.checks ?? {}), ...checks,
      ...(checks.allow ? { allow: [...(settings.checks?.allow ?? []), ...checks.allow] } : {}),
      ...(checks.folders ? { folders: joinByLabel(settings.checks?.folders, checks.folders) } : {}),
    },
  } : settings;
  if (!Array.isArray(joined?.folders) || joined.folders.every((f) => f?.path)) return joined;
  const local = localFolders(root);
  return { ...joined, folders: joined.folders.map((f) => (f?.path || !local[f?.label] ? f : { ...f, path: local[f.label] })) };
}

/** Another folder's commands from playout.json, with this Mac's own from local.json put in under the same label. */
function joinByLabel(shared = {}, mine = {}) {
  const joined = { ...shared };
  for (const [label, commands] of Object.entries(mine)) joined[label] = { ...(joined[label] ?? {}), ...commands };
  return joined;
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

// A full path outside every known folder (a helper's cache under /opt, a temp file): in a generated field it is this
// Mac's, so only its last name is kept. A path counts when it starts at a folder this machine has at its root, or one
// machines have there (section 5); "GET /api/items" in a server's output is not one.
const hostRoot = (name) => HOST_ROOTS.has(name) || fs.existsSync(path.join(path.parse(process.cwd()).root, name));
const hostPaths = (text) => replaceMachinePaths(text, (full, before) => `${before}[path]/${lastName(full)}`, hostRoot);

/**
 * Fields Playout itself fills in (docs/REPOSITORY-FORMAT.md section 10): where files are, what was run and what it
 * printed. Only these are cleaned. What a person or an agent wrote (a brief, a choice, own words, a note, a comment,
 * layout text, a report) is never rewritten, a full path or a word like "password" in it included.
 */
const GENERATED = new Set([
  'path', 'paths', 'dir', 'cwd', 'repo', 'ref', 'refs', 'file', 'files', 'folder', 'where',
  'cmd', 'command', 'commands', 'env', 'output', 'stdout', 'stderr', 'error', 'errors', 'raw', 'url',
  'not_run', 'stack', 'trace', 'log', 'logs', 'tail', 'out', 'src', 'href', 'shot', 'screenshot',
]);

/**
 * Where people's and agents' own words are kept in a record (section 3): nothing under these is ever cleaned, even
 * where a decision or a field inside is named like a generated one (a decision with the id "output").
 */
const AUTHORED = new Set(['own', 'choices', 'comments', 'brief', 'notes']);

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
  return cleanerFor([...pairs].sort((a, b) => b[0].length - a[0].length));
}

/** The cleaner of generated fields for these [[full path, label]] pairs, longest first (see sanitizer). */
function cleanerFor(sorted) {
  const text = (value) => hostPaths(TOKENS.reduce((out, [pattern, to]) => out.replace(pattern, to), portableText(value, sorted)));
  const deep = (value, key) => {
    if (typeof value === 'string') return key !== undefined && isCredentialKey(key) ? '[private]' : text(value);
    if (Array.isArray(value)) return value.map((item) => deep(item));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, item]) => [k, deep(item, k)]));
    return value;
  };
  const clean = (value) => {
    if (Array.isArray(value)) return value.map(clean);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, AUTHORED.has(key) ? item : GENERATED.has(key) ? deep(item) : clean(item)]));
  };
  return Object.assign(clean, { text, deep });
}

/** Every string of `before` that `after` (the same shape) has changed: Map of old → new. */
function changedStrings(before, after, out = new Map()) {
  if (typeof before === 'string') {
    if (before !== after) out.set(before, after);
  } else if (before && typeof before === 'object' && after && typeof after === 'object') {
    for (const key of Object.keys(before)) changedStrings(before[key], after[key], out);
  }
  return out;
}

/**
 * JSON text with only what `clean` changes in its value changed, and every other byte kept: each changed string is
 * swapped where it is written. Should the same string also stand in a field that is not cleaned (a person's words),
 * the swap would change it too: then the text is written again from the cleaned value, which keeps every value that
 * is not generated exactly. Text that does not read as JSON is returned as it is. A leading byte order mark is read
 * past, as the record reader reads past it, and kept.
 */
export function cleanJsonText(text, clean, { compact = false } = {}) {
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : '';
  let value;
  try { value = JSON.parse(text.slice(bom.length)); } catch { return text; }
  const next = clean(value);
  if (JSON.stringify(next) === JSON.stringify(value)) return text;
  let out = text;
  for (const [from, to] of changedStrings(value, next)) out = out.split(JSON.stringify(from)).join(JSON.stringify(to));
  try { if (JSON.stringify(JSON.parse(out.slice(bom.length))) === JSON.stringify(next)) return out; } catch { /* written again below */ }
  return bom + (compact ? JSON.stringify(next) : `${JSON.stringify(next, null, 2)}${text.endsWith('\n') ? '\n' : ''}`);
}

/** True when every value in a feature file that reads as JSON (as the record reader reads it) is clean already. */
function cleaned(file, text, clean) {
  const body = text.replace(/^\uFEFF/, '');
  return (file.endsWith('.jsonl') ? body.split('\n') : [body]).every((part) => {
    let value;
    try { value = JSON.parse(part); } catch { return true; } // not JSON: shown as the problem it is, never read
    return JSON.stringify(clean(value)) === JSON.stringify(value);
  });
}

/**
 * The settings log as the move cleans it: generated fields, every snapshot (Playout's copy of the settings, made to
 * compare against), and a change's `before` and `after` where its pointer is a folder, a path or a check command. A
 * reason a person gave (`why`) stays as written.
 */
function settingsLogCleaner(clean) {
  const walk = (value) => {
    if (Array.isArray(value)) return value.map(walk);
    if (!value || typeof value !== 'object') return value;
    const pathy = typeof value.path === 'string' && /^\/(?:folders|repo|checks)\b|\/(?:path|dir|repo|cwd)$/.test(value.path);
    return Object.fromEntries(Object.entries(value).map(([key, item]) => {
      if (key === 'snapshot') return [key, clean.deep(item)];
      return [key, pathy && (key === 'before' || key === 'after') ? clean.deep(item) : walk(item)];
    }));
  };
  return (value) => walk(clean(value));
}

/**
 * Text of playout.json with only what the move needs changed: "v" (set where it is, or put first in the object with
 * the indent of the line after it), and folder paths. A byte order mark is kept. Verified by parsing.
 */
/** Where the value of a top-level `key` of JSON text is: { start, end }, or null. Nested keys of that name are skipped. */
function topLevelValue(text, key) {
  let depth = 0;
  const token = /"(?:[^"\\]|\\.)*"|[{}[\]]/g;
  let m;
  while ((m = token.exec(text))) {
    const t = m[0];
    if (t === '{' || t === '[') depth++;
    else if (t === '}' || t === ']') depth--;
    else if (depth === 1 && JSON.parse(t) === key) {
      const value = /^\s*:\s*(-?[\d.eE+-]+|true|false|null|"(?:[^"\\]|\\.)*")/.exec(text.slice(token.lastIndex));
      if (value) {
        const start = token.lastIndex + value[0].length - value[1].length;
        return { start, end: start + value[1].length };
      }
    }
  }
  return null;
}

function movedSettingsText(raw, before, after) {
  const bom = raw.startsWith('\uFEFF') ? '\uFEFF' : '';
  const text = raw.slice(bom.length);
  const at = topLevelValue(text, 'v');
  let out = at
    ? text.slice(0, at.start) + String(SETTINGS_VERSION) + text.slice(at.end)
    : text.replace(/^(\s*\{)(\s*)(?=")/, (_, open, space) => `${open}${space}"v": ${SETTINGS_VERSION},${space}`);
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
    if (isDeepStrictEqual(JSON.parse(out), wanted)) return bom + out;
  } catch { /* written in full below */ }
  return `${bom}${JSON.stringify(wanted, null, 2)}\n`;
}

/** A file's text as it is, a byte order mark included, or null when there is none. */
const bytesOf = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);
const parses = (text) => { try { JSON.parse(text.replace(/^\uFEFF/, '')); return true; } catch { return false; } };

/**
 * A log's text with paths made portable line by line. A line that does not read as JSON (cut off by a crash, or
 * edited by hand) is left exactly as it is; every other line is rewritten only if it still reads as JSON after.
 */
export function portableLines(text, clean) {
  return text.split('\n').map((line) => (line.trim() ? cleanJsonText(line, clean, { compact: true }) : line)).join('\n');
}

/**
 * Replaces files together, all or none. Every new text is checked before any file is written; the old bytes (or
 * that the file was not there) are kept until every file is written and read back, and on any error every file is
 * put back as it was. Each change names `before`: the bytes its new text was made from (null: no file). A file that
 * is not those bytes any more (an edit made while the move read or wrote others) is not written, and the move stops.
 */
function replaceAll(changes) {
  for (const { file, text, json, before } of changes) {
    if (before === undefined) throw new Error(`${file}: the move must name the bytes it read`);
    if (json && !parses(text)) throw new Error(`${file} would not read back as JSON`);
  }
  // Every file is compared before any is written; each again right before its own write.
  const changed = changes.filter(({ file, before }) => bytesOf(file) !== before).map(({ file }) => file);
  if (changed.length) {
    throw Object.assign(new Error(`${changed.map((file) => path.basename(file)).join(', ')} changed while the project was being moved, so it was not moved.`), { conflicts: changed });
  }
  const done = [];
  try {
    for (const { file, text, before } of changes) {
      if (bytesOf(file) !== before) {
        throw Object.assign(new Error(`${path.basename(file)} changed while the project was being moved, so it was not moved.`), { conflicts: [file] });
      }
      done.push({ file, text, old: fs.existsSync(file) ? fs.readFileSync(file) : null });
      writeFileAtomic(file, text);
      if (fs.readFileSync(file, 'utf8') !== text) throw new Error(`${file} did not read back as written`);
    }
  } catch (error) {
    // Only what still holds the move's bytes goes back: a file someone saved after the move wrote it is theirs,
    // left as it is and named in the error.
    const conflicts = [];
    for (const { file, old, text } of done.reverse()) {
      const now = fs.existsSync(file) ? fs.readFileSync(file) : null;
      if (now === null ? old !== null : !now.equals(Buffer.from(text)) && !(old && now.equals(old))) { conflicts.push(file); continue; }
      if (old === null) fs.rmSync(file, { force: true });
      else if (!now.equals(old)) writeFileAtomic(file, old);
    }
    if (conflicts.length) {
      error.conflicts = [...(error.conflicts ?? []), ...conflicts];
      error.message += ` Left as edited since the move wrote them: ${conflicts.map((file) => path.basename(file)).join(', ')}.`;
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
 * Invites an older Playout kept in the tracked `playbook-roles.json` (code hashes, who claimed them): the changes
 * that move them to the local-only `playbook-invites.json`, joined with any there, and take them out of the roles
 * file. None when the roles file holds no invites.
 */
function inviteMove(root) {
  const rolesFile = path.join(dot(root), 'playbook-roles.json');
  const rolesWas = bytesOf(rolesFile);
  let roles;
  try { roles = JSON.parse((rolesWas ?? 'null').replace(/^\uFEFF/, '')); } catch { return []; }
  if (!roles || typeof roles !== 'object' || !Object.hasOwn(roles, 'invites')) return [];
  const invitesFile = path.join(dot(root), 'playbook-invites.json');
  const invitesWas = bytesOf(invitesFile);
  let local = null;
  try { local = JSON.parse((invitesWas ?? 'null').replace(/^\uFEFF/, '')); } catch { /* rewritten */ }
  const seen = new Set();
  const invites = [...(Array.isArray(local?.invites) ? local.invites : []), ...(Array.isArray(roles.invites) ? roles.invites : [])]
    .filter((invite) => { const key = JSON.stringify(invite); return !seen.has(key) && seen.add(key); });
  const { invites: _, ...rest } = roles;
  return [
    { file: invitesFile, before: invitesWas, text: `${JSON.stringify({ ...(local ?? {}), v: 1, invites: invites.slice(-100) }, null, 2)}\n`, json: true },
    { file: rolesFile, before: rolesWas, text: `${JSON.stringify(rest, null, 2)}\n`, json: true },
  ];
}

/** Moves invites out of the tracked roles file now (any version), all or none, under the lock. */
export function moveLegacyInvites(dir) {
  const root = path.resolve(dir);
  if (!inviteMove(root).length) return false;
  return withProjectLock(root, () => {
    const changes = inviteMove(root);
    if (changes.length) replaceAll(changes);
    return changes.length > 0;
  });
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
    const text = fs.readFileSync(settingsFile, 'utf8'); // as it is, a byte order mark included
    const before = versionOne(text.replace(/^\uFEFF/, ''));
    if (!before) return { moved: false, local: [] };
    const at = new Date().toISOString();
    const { settings: after, local, localChecks } = splitFolders(root, before);
    const pairs = knownPaths(root, before, local);
    // The cleaner of generated fields, with the folders as they are before the move: what a person or an agent
    // wrote (a brief, own answers, comments) is never rewritten, only paths and secrets Playout recorded.
    const sorted = new Map(pairs);
    for (const [full, label] of [[root, '.'], [playoutHome(), '$PLAYOUT_HOME'], [os.homedir(), '~']]) {
      if (full !== path.parse(full).root && !sorted.has(full)) sorted.set(full, label);
    }
    const clean = cleanerFor([...sorted].sort((a, b) => b[0].length - a[0].length));
    // Every new text is made first; then all of them are written in one replace, playout.json last, or none is.
    const changes = [];
    for (const { id, files } of featureFiles(root)) {
      refreshProjectLock(root);
      const made = files.map((file) => ({ file, before: fs.readFileSync(file, 'utf8') }))
        .map((c) => ({ ...c, text: c.file.endsWith('.jsonl') ? portableLines(c.before, clean) : cleanJsonText(c.before, clean) }))
        .map((c) => ({ ...c, json: !c.file.endsWith('.jsonl') && parses(c.before) }));
      // Checked before the move is marked done: a file the cleaner could not clean stops the move, nothing written.
      const left = made.find((c) => !cleaned(c.file, c.text, clean));
      if (left) throw new Error(`${path.relative(root, left.file)} could not be cleaned, so the project was not moved.`);
      const edits = made.filter((c) => c.text !== c.before);
      if (!edits.length) continue;
      const log = path.join(dot(root), 'features', id, 'log.jsonl');
      const was = bytesOf(log);
      const logged = edits.find((c) => c.file === log) ?? { file: log, before: was, text: (was ?? '').replace(/^\uFEFF/, '') };
      const line = `${JSON.stringify({ at, by: 'playout', seat: 'agent', op: 'migrate', args: { v: SETTINGS_VERSION, files: edits.length } })}\n`;
      // A log whose last line was cut off gets the move's line on a line of its own; the cut line stays as it is.
      logged.text = `${logged.text}${logged.text && !logged.text.endsWith('\n') ? '\n' : ''}${line}`;
      changes.push(...edits.filter((c) => c !== logged), logged);
    }
    if (Object.keys(local).length || localChecks) {
      const was = bytesOf(path.join(dot(root), LOCAL));
      let value = {};
      try { value = JSON.parse((was ?? '{}').replace(/^\uFEFF/, '')) ?? {}; } catch { /* rewritten */ }
      changes.push({ file: path.join(dot(root), LOCAL), before: was, text: `${JSON.stringify({ ...value, v: 1, folders: local, ...(localChecks ? { checks: localChecks } : {}) }, null, 2)}\n`, json: true });
    }
    changes.push(...inviteMove(root));
    const next = movedSettingsText(text, before, after);
    changes.push(migrationLedger(root, {
      settings: next,
      rewrite: (log) => portableLines(log, settingsLogCleaner(clean)),
      changes: storedFolders(before).map((f, i) => ({ f, to: storedFolders(after)[i] }))
        .filter(({ f, to }) => f.path !== (to?.path ?? ''))
        .map(({ f, to }) => ({ file: 'playout.json', path: `/folders/${labelOf(f, root)}`, before: portableText(f.path, pairs), after: to?.path ?? 'kept on this Mac' })),
      at,
    }));
    changes.push({ file: settingsFile, before: text, text: next, json: true });
    replaceAll(changes);
    return { moved: true, local: Object.keys(local) };
  });
}
