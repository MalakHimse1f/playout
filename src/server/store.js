// Projects, features and their files. Everything Playout keeps is plain files, written atomically.
// All writes are synchronous, so one process never interleaves two changes to the same record.
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { canReadCode } from '../core/discovery.js';
import { writeFailureWords } from '../core/legible.js';
import { labelOf, storedFolders } from '../core/folders.js';
import { TEMPLATE_PATH } from '../core/validate.js';
import {
  answerDecision, askedAgain, declarationsOf, decisionAuthority, decisionNumber, hasConflictMarkers, inlineQuestions, letterMap, markView, parseBacklog, parseDecision, patchStatus, reopenDecision, statusRole,
} from '../core/backlog.js';
import { OWN, backlogLinkProblem, featureDecisions, recordShapeProblem, upgradeOwn } from '../core/record.js';
import { commitSettings, historicalAllowance, prepareSettingsWrite, recoverSettings, settingsRevision } from './settings-log.js';
import { shippedKit } from './component-kits.js';
import { SETTINGS_VERSION, detachedFolders, joinFolders, readLocalTools, migrateProject, moveLegacyInvites, sanitizer, splitFolders, writeLocalFolders } from './migrate.js';

const PROJECT_FILES = ['PROJECT.md', 'AGENTS.md', 'playout.json'];
const ID = /^[a-z0-9][a-z0-9-]*$/;
const REQUEST_ID = /^[\w-]{1,120}$/;
const BUSY = ['EPERM', 'EACCES', 'EBUSY'];
const EXECUTABLE_EXT = /\.(?:js|mjs|cjs|ts|mts|cts|sh|bash|zsh|bat|cmd|ps1|exe|dll|so|dylib|py|rb|php|pl|vbs|wsf)$/i;
const WIN_DRIVE = /^[A-Za-z]:/;
const TXN_FILE = '.transaction.json';
const AUDIT_LOG = 'audit-log.jsonl';
const MAX_REQUESTS = 200;

export const STALE_MESSAGE = 'This changed. Review the latest version.';
/** A write that names no revision: refused, so a newer file is never written over (section 6). */
export const NO_BASE_MESSAGE = 'Send the revision you read as "base", so a newer file is never written over.';

/**
 * The precondition of an edit (section 6): `base` is the revision the client read. None is a 400 (reason `no-base`),
 * another one a 409 (reason `stale`) with what is there now in `current`.
 */
export function assertBase(base, revision, current) {
  if (typeof base !== 'string') throw Object.assign(new StoreError(400, NO_BASE_MESSAGE), { fields: { reason: 'no-base' } });
  if (base !== revision) throw Object.assign(new StoreError(409, STALE_MESSAGE), { fields: { reason: 'stale', ...(current !== undefined ? { current } : {}) } });
}

export class StoreError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'StoreError';
    this.status = status;
  }
}

export const isValidRequestId = (id) => typeof id === 'string' && REQUEST_ID.test(id);

function canonicalJson(value) {
  if (Array.isArray(value)) return value.map(canonicalJson);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((k) => [k, canonicalJson(value[k])]));
  }
  return value;
}

/** Deterministic SHA-256 hex digest of a request payload, used to guard request-ID reuse. */
export const hashRequestPayload = (value) =>
  createHash('sha256').update(JSON.stringify(canonicalJson(value ?? null))).digest('hex');

export const playoutHome = (env = process.env, home = os.homedir()) => path.resolve(env.PLAYOUT_HOME || path.join(home, '.playout'));
/** Where every build's own Git work tree lives (work-trees.js): on this Mac, outside the person's folders. */
export const treesHome = () => path.join(playoutHome(), 'builds', 'trees');

export const slugify = (text, fallback = 'feature') =>
  String(text ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || fallback;

/** Short, stable, and readable: the folder's name and a hash of where it is. */
export function projectId(dir) {
  const full = path.resolve(dir);
  const key = process.platform === 'win32' ? full.toLowerCase() : full;
  return `${slugify(path.basename(full), 'project')}-${createHash('sha1').update(key).digest('hex').slice(0, 8)}`;
}

/** Whether the project lives in Playout's home ($PLAYOUT_HOME/projects/<slug>/): one made without a folder. */
export const isHomeProject = (dir) => {
  const rel = path.relative(path.join(playoutHome(), 'projects'), path.resolve(dir));
  return Boolean(rel) && !rel.includes(path.sep) && rel !== '..' && !path.isAbsolute(rel);
};

/**
 * What Playout keeps about a project on this Mac only, outside the repository (docs/REPOSITORY-FORMAT.md section 10):
 * recovery state of a write in progress and historical outputs (replies, pictures, earlier copies).
 */
export const localDir = (dir) => path.join(playoutHome(), 'state', projectId(dir));

/**
 * Where a pending transaction file lives: an old one left in `.playout/` (read once, then removed) and the current
 * one under $PLAYOUT_HOME. Recovery replays them in that order.
 */
export const recoveryFiles = (dir, name) => [path.join(path.resolve(dir), '.playout', name), path.join(localDir(dir), name)];

const TITLE = 80;

/** The title read off a brief: the first sentence of its first line when that is short enough, else the line cut between words. */
export function briefTitle(brief) {
  const line = brief.trim().split('\n')[0].replace(/^#+\s*/, '').trim();
  // A sentence ends where the text does not go on in small letters, which keeps "e.g. water" whole.
  const sentence = (/^.*?[.!?](?=\s+[^\s\p{Ll}]|$)/u.exec(line)?.[0] ?? line).replace(/\.$/, '');
  if (sentence.length <= TITLE) return sentence;
  const space = line.lastIndexOf(' ', TITLE);
  return line.slice(0, space > 0 ? space : TITLE).replace(/[\s.,;:!?'"([{&/\-\u2013\u2014]+$/, '');
}

// ---------- files ----------

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

let writes = 0;
// The revision this process last wrote to each record.json and log.jsonl: the watcher tells a revision that is not one
// of these as an outside edit (an agent's, by hand) at once, even while a job runs or when only the log changed.
const OWN_FILES = new Set(['record.json', 'log.jsonl']);
const ownRecords = new Map();
// Logs Playout appended to after bytes it did not write (an outside line just before, or a log it had not written
// since it started): not its own until the watcher has seen them (seenOutside), whatever Playout appends next.
const mixed = new Set();
export const ownRevision = (file) => (mixed.has(path.resolve(file)) ? undefined : ownRecords.get(path.resolve(file)));
/** Whether a log held outside bytes the watcher had not seen yet; from now on it has. */
export const seenOutside = (file) => mixed.delete(path.resolve(file));

function rename(from, to) {
  for (let attempt = 1; ; attempt++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (error) {
      // Windows refuses the rename while another program (an editor, a scanner) has the target open.
      if (attempt >= 20 || !BUSY.includes(error.code)) throw error;
      sleep(25);
    }
  }
}

/** fs.renameSync that waits out a Windows program holding the file or folder for a moment. */
export const renamePath = rename;

/**
 * Writes `text` to a new temp file beside `file` and returns its name (PL-209). The temp file is created exclusively
 * ('wx': O_CREAT | O_EXCL on macOS and Linux, CREATE_NEW on Windows), so a link already at its name is never followed:
 * the open fails instead, and the next name is tried. Windows has no O_NOFOLLOW; an exclusive create works on both.
 */
function createTemp(file, text) {
  for (let attempt = 1; ; attempt++) {
    const temp = `${file}.${process.pid}.${++writes}.tmp`;
    try {
      fs.writeFileSync(temp, text, { flag: 'wx' });
      return temp;
    } catch (error) {
      if (error.code !== 'EEXIST' || attempt >= 20) throw error;
    }
  }
}

/**
 * Writes beside the target, then renames over it, so a reader never sees half a file. The rename replaces a link at
 * `file` itself and never writes through it (PL-209). Bytes identical to the file's
 * write nothing and leave its time as it was (docs/REPOSITORY-FORMAT.md section 6). Read again after the rename:
 * bytes another writer put there in between are reported (assertWritten), whatever file this is.
 */
export function writeFileAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    const now = fs.readFileSync(file);
    if (now.equals(Buffer.isBuffer(text) ? text : Buffer.from(String(text)))) return;
  } catch { /* not there yet */ }
  const temp = createTemp(file, text);
  try {
    fence(); // right before the rename: a holder that lost its lock writes nothing
    rename(temp, file);
    if (OWN_FILES.has(path.basename(file))) ownRecords.set(path.resolve(file), createHash('sha256').update(text).digest('hex'));
  } catch (error) {
    fs.rmSync(temp, { force: true });
    throw error;
  }
  assertWritten(file, text);
}

/** Appends to a log, then reads back what it appended: other bytes there mean another writer, reported. */
export function appendChecked(file, text) {
  const before = fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0;
  fence();
  fs.appendFileSync(file, text);
  const bytes = readBytes(file) ?? Buffer.alloc(0);
  const appended = bytes.length === before + Buffer.byteLength(text) && bytes.subarray(before).equals(Buffer.from(text));
  if (OWN_FILES.has(path.basename(file))) {
    const key = path.resolve(file);
    // Only bytes this process wrote are its own: what was there before must be the revision it last wrote.
    if (!appended || (before && ownRecords.get(key) !== digest(bytes.subarray(0, before)))) mixed.add(key);
    ownRecords.set(key, digest(bytes));
  }
  if (!appended) {
    throw Object.assign(new StoreError(409, 'This file changed while Playout was saving it. Review the latest version.'), {
      fields: { reason: 'changed-while-saving', current: { text: bytes.toString('utf8'), revision: digest(bytes) } },
    });
  }
}

/** Puts the folder `next` where `target` is, and removes what was there: no moment of an empty or half-filled folder. */
export function replaceFolder(next, target) {
  fence();
  const old = `${next}.old`;
  if (fs.existsSync(target)) rename(target, old);
  rename(next, target);
  fs.rmSync(old, { recursive: true, force: true });
}

// ---------- the per-project write lock ----------

const LOCK_FILE = '.write.lock';
const LOCK_STALE_MS = 10_000; // a holder that has not refreshed its lock for this long is taken to be stuck
const LOCK_REFRESH_MS = 2_000; // a holder refreshes at most this often, from every nested save
// The longest a save waits on another process, all of it blocking: a save takes milliseconds, so a lock held longer
// is long work, and the save is refused with a reason instead of stopping the server.
const LOCK_WAIT_MS = 250;
const held = new Map(); // project folder → { depth, owner, refreshed }, so a save inside a save does not wait on itself

/** Whether a process with this id runs on this machine (one we may not signal still runs). */
export const processAlive = (pid) => {
  try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; }
};
const alive = processAlive;

const readLock = (file) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } // gone, or half written
};

/** Whether a lock may be taken over: its process is gone, or it was not refreshed for LOCK_STALE_MS. */
function abandoned(file) {
  const lock = readLock(file);
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  if (!stat) return null;
  const since = Math.max(Date.parse(lock?.at ?? '') || 0, stat.mtimeMs);
  const dead = Number.isInteger(lock?.pid) && lock.host === os.hostname() && !alive(lock.pid);
  return dead || Date.now() - since > LOCK_STALE_MS ? { owner: lock?.owner ?? null, mtimeMs: stat.mtimeMs } : null;
}

/**
 * Takes over an abandoned lock. Only the process that makes `<lock>.takeover` exclusively may remove the lock, and
 * only if it is still the abandoned one it saw: two waiters never both take it, and a refreshed lock is never removed.
 */
function takeOver(file, seen) {
  const marker = `${file}.takeover`;
  try {
    fs.writeFileSync(marker, String(process.pid), { flag: 'wx' });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    // A taker that died half way leaves its marker: it is cleared once it is as old as a stuck lock.
    const stat = fs.statSync(marker, { throwIfNoEntry: false });
    if (stat && Date.now() - stat.mtimeMs > LOCK_STALE_MS) fs.rmSync(marker, { force: true });
    return;
  }
  try {
    const still = abandoned(file);
    if (still && still.owner === seen.owner && still.mtimeMs === seen.mtimeMs) fs.rmSync(file, { force: true });
  } finally {
    fs.rmSync(marker, { force: true });
  }
}

const lostLock = () => Object.assign(new StoreError(409, 'Another Playout process took over saving this project. Nothing more was saved. Try again.'), { fields: { reason: 'busy' } });

/**
 * Inside a held lock, before every write and rename: stops when this process no longer holds each lock it took
 * (another process took it over after it was stuck), so a late holder never writes over the new one's work.
 */
export function fence() {
  for (const [root, mine] of held) {
    if (readLock(path.join(root, '.playout', LOCK_FILE))?.owner !== mine.owner) throw lostLock();
  }
}

/** Writes the lock's time again, if it is still ours. Throws when another process took it over meanwhile. */
function refresh(root, file) {
  const mine = held.get(root);
  if (readLock(file)?.owner !== mine.owner) throw lostLock();
  if (Date.now() - mine.refreshed < LOCK_REFRESH_MS) return;
  const temp = `${file}.${mine.owner}.tmp`;
  fs.writeFileSync(temp, JSON.stringify({ owner: mine.owner, pid: process.pid, host: os.hostname(), at: new Date().toISOString() }));
  fs.renameSync(temp, file);
  mine.refreshed = Date.now();
}

/** Keeps this process's hold on a project's lock fresh during long work. A no-op when it holds none. */
export function refreshProjectLock(dir) {
  const root = path.resolve(dir);
  if (held.has(root)) refresh(root, path.join(root, '.playout', LOCK_FILE));
}

/**
 * Runs `fn` holding `.playout/.write.lock`: made exclusively, holding an owner id, pid, host and time, never
 * committed. Every save of a canonical file takes it, and so does the command line. A lock is taken over only when
 * its process is gone or it was not refreshed for 10 seconds; a holder refreshes it from each save inside it (and
 * refreshProjectLock), and removes it only while it still carries its own owner id.
 */
export function withProjectLock(dir, fn) {
  const root = path.resolve(dir);
  const file = path.join(root, '.playout', LOCK_FILE);
  const mine = held.get(root);
  if (mine) {
    refresh(root, file);
    mine.depth += 1;
    try { return fn(); } finally { mine.depth -= 1; }
  }
  const owner = randomUUID();
  const until = Date.now() + LOCK_WAIT_MS;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (;;) {
    try {
      fs.writeFileSync(file, JSON.stringify({ owner, pid: process.pid, host: os.hostname(), at: new Date().toISOString() }), { flag: 'wx' });
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const seen = abandoned(file);
      if (seen) { takeOver(file, seen); continue; }
      if (Date.now() > until) throw Object.assign(new StoreError(409, 'Another Playout process is saving this project. Try again in a moment.'), { fields: { reason: 'busy' } });
      sleep(10);
    }
  }
  held.set(root, { depth: 1, owner, refreshed: Date.now() });
  try {
    return fn();
  } finally {
    held.delete(root);
    if (readLock(file)?.owner === owner) fs.rmSync(file, { force: true });
  }
}

export const writeJson = (file, value) => writeFileAtomic(file, `${JSON.stringify(value, null, 2)}\n`);

export function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export function readJson(file, fallback) {
  const text = readText(file);
  if (text === null) {
    if (fallback !== undefined) return fallback;
    throw new Error(`${file} does not exist`);
  }
  return parseJson(file, text);
}

function parseJson(file, text) {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${file} is not valid JSON (${error.message}). Fix the file and run again.`);
  }
}

// ---------- projects ----------

const registryFile = () => path.join(playoutHome(), 'projects.json');
const dotDir = (dir) => path.join(path.resolve(dir), '.playout');
const samePath = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);

export function listProjects() {
  return readJson(registryFile(), { projects: [] }).projects;
}

export function defaultSettings({ name, kit = null, targets = ['iphone'], folders = [], providers = [] } = {}) {
  const available = providers.filter(({ id, available }) => available && (!folders.length || canReadCode(id)));
  const selected = ['claude', 'codex', 'antigravity'].find((id) => available.some((entry) => entry.id === id)) ?? available[0]?.id;
  const routing = selected && selected !== 'claude'
    ? { default: { provider: selected } }
    : { default: { provider: 'claude', model: 'sonnet', effort: 'medium' }, build: { model: 'haiku' } };
  return {
    v: SETTINGS_VERSION,
    name,
    folders,
    targets: targets.map((t) => (typeof t === 'string' ? { id: t, states: t === 'duo' ? ['closed', 'open-landscape'] : ['portrait'] } : t)),
    kit,
    unit: 'agent-time',
    allowance: { n: 60, by: 'product', on: new Date().toISOString().slice(0, 10), route: 'words', basis: 'The default (about 1 hour of one agent’s time). Change it to the biggest piece you take in one go.', default: true },
    playbook: {
      steps: ['brief', 'research', 'decide', 'scope', 'layout', 'spec', 'backlog'],
      facts: ['audience', 'outcome', 'data', 'platforms'],
      required_states: ['empty', 'error'],
      signoff: ['new-infrastructure', 'data-model', 'privacy'],
      template: 'gwt',
      words: {},
      acceptance: true,
      inflight: 2,
      backers: ['product', 'engineering'],
    },
    research: 'recall',
    routing,
    checks: {},
  };
}

export const defaultText = (file, name) =>
  file === 'PROJECT.md'
    ? `# ${name}\n\nWhat the product is: who uses it, on which platforms, with what stack and components.\n`
    : `# How this team wants specs made\n\nScenarios are written as Given, When, Then. Words on screen are part of the spec.\n`;

/**
 * Makes `dir` a project and remembers it. Files that already exist in `.playout/` are kept.
 * Without a `dir`, the project lives in `$PLAYOUT_HOME/projects/<slug>/` and has no folders.
 * `folders` ([{ label, path }], full paths) are the code folders it starts with; the one that is `dir` is kept as ".".
 * With a `dir` and no `folders`, `dir` is its one folder, labeled with its name.
 * @param {string|null} dir
 * @param {{ name?: string, kit?: string|null, targets?: Array<string|object>, folders?: Array<{ label: string, path: string }>, providers?: Array<{ id: string, available: boolean }> }} [settings] `kit: null` is no component kit
 * @returns the project, with `outcome`: 'created', or 'opened an existing project' when there was a playout.json
 *   already (the folder's, or that of a folderless project of the same name), whose name, kit and targets stand
 */
export function addProject(dir, settings = {}) {
  const own = !dir;
  const name = settings.name || (dir && path.basename(path.resolve(dir)));
  if (!name) throw new Error('a project needs a folder or a name');
  const root = own ? path.join(playoutHome(), 'projects', slugify(name, 'project')) : path.resolve(dir);
  const dot = dotDir(root);
  recoverSettings(root);
  recoverTransactions(root);
  const given = settings.folders ?? (own ? [] : [{ label: path.basename(root), path: root }]);
  const folders = given.map(({ label, path: where }) => ({ label, path: samePath(path.resolve(where), root) ? '.' : path.resolve(where) }));
  const wanted = defaultSettings({ ...settings, name, folders });
  const outcome = fs.existsSync(path.join(dot, 'playout.json')) ? 'opened an existing project' : 'created';
  if (outcome === 'created' && wanted.kit != null && !shippedKit(wanted.kit)) {
    throw Object.assign(new Error('Start with a shipped kit or no kit, then review a team revision in project settings.'), { name: 'SettingsHistoryError', status: 409 });
  }
  // Setting up writes canonical files (playout.json, PROJECT.md, AGENTS.md): inside the lock, like every other save,
  // looking again inside it so a file another process wrote meanwhile is kept.
  withProjectLock(root, () => {
    for (const file of PROJECT_FILES) {
      const target = path.join(dot, file);
      if (fs.existsSync(target)) continue;
      if (file === 'playout.json') {
        // A path only this Mac knows is kept in local.json, never in the repository (docs/REPOSITORY-FORMAT.md section 9).
        const { settings: portable, local, localChecks } = splitFolders(root, wanted);
        if (Object.keys(local).length || localChecks) writeLocalFolders(root, local, localChecks);
        writeJson(target, portable);
      }
      else writeFileAtomic(target, defaultText(file, name));
    }
    if (outcome === 'created') settingsRevision(root, true);
  });
  const project = readProject(root);
  const others = listProjects().filter((p) => !samePath(p.dir, root));
  writeJson(registryFile(), { projects: [...others, { dir: root, name: project.name }] });
  return { ...project, outcome };
}

/**
 * A team's own spec template is a file under `.playout/` that `playbook.template` names. Its text joins the
 * settings as `templateText`, where the renderer looks for it, in the server and in the browser. A built-in
 * name has no file; the renderer says so when a file is missing. `writeProjectFile` never saves the text.
 */
function withTemplate(root, settings) {
  delete settings.templateText;
  const file = templateFile(root, settings.playbook?.template);
  if (file) settings.templateText = readText(file);
  return settings;
}

/** The file under the project's `.playout/` that `playbook.template` can name, or null when there is none. */
export function templateFile(dir, name) {
  if (typeof name !== 'string') return null;
  const dot = dotDir(dir);
  const file = path.resolve(dot, name);
  return file.startsWith(dot + path.sep) && fs.statSync(file, { throwIfNoEntry: false })?.isFile() ? file : null;
}

/** The project's own template files, as `playbook.template` names them. */
export function listTemplates(dir) {
  const folder = path.join(dotDir(dir), 'templates');
  if (!fs.existsSync(folder)) return [];
  return fs.readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => `templates/${entry.name}`)
    .filter((name) => TEMPLATE_PATH.test(name))
    .sort();
}

export function readProject(dir) {
  const root = path.resolve(dir);
  recoverSettings(root);
  recoverTransactions(root);
  const settingsFile = path.join(dotDir(root), 'playout.json');
  // What to do next depends on where it was opened, so each caller adds its own hint (`noProject`).
  if (!fs.existsSync(settingsFile)) throw Object.assign(new Error(`${root} is not a Playout project: there is no ${settingsFile}.`), { noProject: root });
  let moveProblem = null;
  try {
    migrateProject(root);
    // Invite code hashes an older Playout kept in the tracked roles file leave it as soon as the project opens.
    moveLegacyInvites(root);
  } catch (error) {
    // Every file is as it was: the project opens as version 1 and the move is tried again next time.
    moveProblem = `The project's files could not be moved to version 2: ${error.message}`;
  }
  const stored = readJson(settingsFile);
  // Playout works with full folder paths: those only this Mac knows come back from local.json.
  const settings = withTemplate(root, joinFolders(root, stored));
  const absent = [
    ...detachedFolders(root, stored).map((label) => ({ label, file: 'local.json', why: `The folder "${label}" was attached on another Mac. Attach it again on this one.` })),
    // An autopilot tool in local.json that a save would refuse is left out of runs (PL-183), and said here.
    ...readLocalTools(root).skipped.map(({ name, why }) => ({ label: name, file: 'local.json', tool: true, why: `The autopilot tool "${name}" is left out: ${why}` })),
  ];
  let revision;
  try { revision = settingsRevision(root); } catch { /* A journal read error does not hide current settings. */ }
  const folders = foldersOf(root, settings);
  return {
    dir: root,
    name: settings.name || path.basename(root),
    settings,
    revision,
    // Each project file's revision, the SHA-256 of its bytes (section 6): what a write of that file names as its base.
    revisions: Object.fromEntries(['playout.json', 'PROJECT.md', 'AGENTS.md'].map((name) => [name, fileRevision(path.join(dotDir(root), name))])),
    projectMd: readText(path.join(dotDir(root), 'PROJECT.md')) ?? '',
    teamMd: readText(path.join(dotDir(root), 'AGENTS.md')) ?? '',
    folders,
    // The first folder: where agents start, checks run, and what works in one folder only (the profile export).
    repoDir: folders[0]?.dir ?? null,
    repoAgentsMd: folders[0]?.agentsMd ?? null,
    // Local-only files a fresh checkout does not have: reported as absent, not as errors.
    absent,
    ...(moveProblem ? { moveProblem } : {}),
  };
}

/**
 * The project's code folders: { label, path (as playout.json says it), dir (full), agentsMd (its own AGENTS.md,
 * or null) }. A folder with no label (an older project's "repo") goes by its own name.
 */
export function foldersOf(root, settings) {
  return storedFolders(settings).filter((f) => f.path).map((f) => {
    const dir = path.resolve(root, f.path);
    return { label: labelOf(f, root), path: f.path, dir, agentsMd: readText(path.join(dir, 'AGENTS.md')) };
  });
}

const isFolder = (dir) => Boolean(dir && fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory());

/** The folders that are there on disk now. */
export const foldersFound = (project) => (project.folders ?? []).filter((f) => isFolder(f.dir));

/** `name`: one of the three project files, or a template as "templates/<name>.md". */
export function writeProjectFile(dir, name, text) {
  if (!PROJECT_FILES.includes(name) && !TEMPLATE_PATH.test(name)) throw new Error(`only ${PROJECT_FILES.join(', ')} and templates/<name>.md can be written`);
  if (name === 'playout.json') {
    let settings;
    try {
      settings = JSON.parse(text);
    } catch (error) {
      throw new Error(`playout.json was not saved: not valid JSON (${error.message})`);
    }
    // The app hands back the settings it was given, the template's text with them: that stays in its own file.
    if (settings?.templateText !== undefined) {
      delete settings.templateText;
      text = `${JSON.stringify(settings, null, 2)}\n`;
    }
  }
  const state = prepareSettingsWrite(dir);
  return commitSettings(dir, state, new Map([[name, text]]), {
    who: { by: 'Playout', seat: 'lead', at: new Date().toISOString() }, via: 'file',
  });
}

// ---------- the repository ----------

const SKIPPED_DIRS = new Set(['node_modules', 'build', 'DerivedData', 'dist', 'target', 'Pods', 'vendor', 'xcuserdata']);
const SOURCE = /\.(swift|m|mm|h|c|cc|cpp|cs|kt|java|js|mjs|cjs|jsx|ts|tsx|py|rb|go|rs|dart|vue|svelte|html|css|scss|php|scala|ex|exs)$/i;

/** Every file under `root`, relative and with forward slashes, leaving out hidden and generated folders. */
export function* repoFiles(root, folder = '') {
  const entries = fs.readdirSync(path.join(root, folder), { withFileTypes: true });
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const relative = folder ? `${folder}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (!entry.name.startsWith('.') && !SKIPPED_DIRS.has(entry.name)) yield* repoFiles(root, relative);
    } else if (entry.isFile() && entry.name !== '.DS_Store') yield relative;
  }
}

export const isSource = (file) => SOURCE.test(file);

export function hasSources(repoDir) {
  if (!repoDir || !fs.existsSync(repoDir)) return false;
  for (const file of repoFiles(repoDir)) if (isSource(file)) return true;
  return false;
}

// ---------- features ----------

export function featureDir(dir, id) {
  if (!ID.test(id ?? '')) throw new Error(`"${id}" is not a feature id: use lower-case letters, digits and hyphens`);
  return path.join(dotDir(dir), 'features', id);
}

/**
 * Where a feature's new historical outputs go, on this Mac only: replies, screenshots, review.json, out/builds.json,
 * the out/record.json copy and out/prototype.previous.html. Laid out as the feature folder is.
 */
export function localFeatureDir(dir, id) {
  featureDir(dir, id); // the same id check
  return path.join(localDir(dir), 'features', id);
}

/**
 * A feature's historical output to read: the one under $PLAYOUT_HOME, else one an older Playout left in the
 * repository (kept where it is, never moved or deleted). The $PLAYOUT_HOME path when neither is there.
 */
export function historicalFile(dir, id, rel) {
  const local = path.join(localFeatureDir(dir, id), rel);
  const kept = path.join(featureDir(dir, id), rel);
  return !fs.existsSync(local) && fs.existsSync(kept) ? kept : local;
}

export function listFeatures(dir) {
  const root = path.join(dotDir(dir), 'features');
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root)
    .filter((id) => ID.test(id) && fs.existsSync(path.join(root, id, 'record.json')))
    .map((id) => {
      const { title, created, updated } = readJson(path.join(root, id, 'record.json'));
      return { id, title, created, updated };
    })
    .sort((a, b) => String(a.created).localeCompare(String(b.created)));
}

// A record's revision is the SHA-256 of its file as read. readRecord puts it on the record it returns, unseen by
// JSON (recordRevision); a save names the revision its draft was based on and is refused, under the project's write
// lock, when the file is not that revision any more: an edit made since (an agent's, by hand, another Playout) stays.
const REVISION = Symbol('revision');
const digest = (text) => createHash('sha256').update(text).digest('hex');

/** The revision a record was read at, or undefined for a record not read from its file. */
export const recordRevision = (record) => record?.[REVISION];

/**
 * The bytes record.json holds for `record`: every writer serializes through this, so a choice a linked backlog
 * file answers (withBacklogAnswers) is never written, each D-NN view's letters are kept (withViewLetters) and the
 * revision of what was written is known.
 */
export const recordJson = (record) => `${JSON.stringify(withViewLetters(withoutBacklogAnswers(record)), null, 2)}\n`;

/** The revision record.json has once `record` (cleaned) is saved: the SHA-256 of the bytes a save writes. */
export const savedRevision = (record) => digest(recordJson(record));

const withRevision = (record, text) => Object.defineProperty(record, REVISION, { value: digest(text), configurable: true });

/** The bytes of a file, or null when it is not there. */
const readBytes = (file) => { try { return fs.readFileSync(file); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } };

/** The revision (SHA-256 of the bytes as they are on disk) of any file, or null when it is not there. */
export const fileRevision = (file) => { const bytes = readBytes(file); return bytes === null ? null : digest(bytes); };

/**
 * Reads a file again right after it was written (section 6): other bytes mean a writer that does not take the lock
 * wrote in between, which is reported with the file as it is now, never hidden. `text` null: the file was removed.
 */
export function assertWritten(file, text) {
  const bytes = readBytes(file);
  const same = text === null ? bytes === null : bytes !== null && bytes.equals(Buffer.isBuffer(text) ? text : Buffer.from(String(text)));
  if (!same) throw changedWhileSaving(bytes);
}

/** The refusal of a write another writer got in the way of, with the file as it is now (`bytes`, null when gone). */
const changedWhileSaving = (bytes) => Object.assign(new StoreError(409, 'This file changed while Playout was saving it. Review the latest version.'), {
  fields: { reason: 'changed-while-saving', current: bytes && { text: bytes.toString('utf8'), revision: digest(bytes) } },
});

/** A JSON file's value carrying the revision it was read at (unseen by JSON), or `fallback`. */
export function readRevisedJson(file, fallback) {
  const bytes = readBytes(file);
  const value = bytes === null ? fallback : parseJson(file, bytes.toString('utf8').replace(/^\uFEFF/, ''));
  return value && typeof value === 'object' ? Object.defineProperty(value, REVISION, { value: bytes === null ? null : digest(bytes), configurable: true }) : value;
}

/**
 * Writes one canonical file under `.playout/` inside the project's write lock. `base`: the revision the change was
 * based on (default: the one readRevisedJson put on `value`); a file that is not that revision any more is refused.
 */
export function writeCanonical(dir, file, text, { base } = {}) {
  return withProjectLock(dir, () => {
    if (base !== undefined && fileRevision(file) !== base) throw Object.assign(new StoreError(409, STALE_MESSAGE), { fields: { reason: 'stale' } });
    writeFileAtomic(file, text);
    return digest(text);
  });
}

/** Refuses with 409 when the record's file is not the revision `base` (null: there is no file yet). */
export function assertRecordRevision(dir, id, base) {
  const { prior } = readForTransaction(path.join(featureDir(dir, id), 'record.json'));
  if (prior.revision !== base) throw Object.assign(new StoreError(409, STALE_MESSAGE), { fields: { reason: 'stale' } });
  return prior; // the bytes checked, for staging the record's save with (stageTransaction)
}

// ---------- decisions a linked backlog file answers ----------

/** The folder whose backlog is meant: the one labeled `repo`, else the project's own folder (the primary repository). */
export function backlogFolder(project, repo) {
  // A project that lives in Playout's home keeps its backlog in its first code folder once it has one (PL-215).
  const own = project.folders.find((f) => f.dir === project.dir) ?? (isHomeProject(project.dir) ? project.folders[0] : undefined);
  const primary = { label: own?.label ?? path.basename(project.dir), dir: own?.dir ?? project.dir };
  if (repo !== undefined && repo !== null && repo !== '') {
    const folder = project.folders.find((f) => f.label === repo);
    // The primary's label, as a backlog read gave it, names the primary even when no folder is the project folder.
    if (!folder && repo === primary.label) return primary;
    if (!folder) throw new StoreError(404, `This project has no folder labeled "${repo}".`);
    return { label: folder.label, dir: folder.dir };
  }
  return primary;
}

/**
 * The record's decision-level links (docs/REPOSITORY-FORMAT.md section 7), as decisionAuthority reads them:
 * [{ repo, item, file (the D-NN), feature, decision, title, authority, chosen, options, optionIds }].
 * `chosen` is the record's own choice, never one a backlog file answers (withBacklogAnswers). Every decision of the
 * feature, a capability added from Ask too (featureDecisions, PL-172).
 */
export function decisionLinks(feature, record) {
  return featureDecisions(record).filter((d) => d.link && typeof d.link.decision === 'string').map((d) => ({
    repo: d.link.repo, item: d.link.item, file: d.link.decision, feature, decision: d.id, title: d.title ?? d.id,
    authority: d.link.authority ?? null, chosen: Boolean(record.choices?.[d.id]) && !record.choices[d.id].from, options: d.link.options ?? null,
    optionIds: [...(d.options ?? []), ...(record.extra?.options?.[d.id] ?? [])].map((o) => o.id).filter((o) => o !== OWN),
  }));
}

/** The record without the choices withBacklogAnswers adds: what is saved. The file stays their only copy (section 8). */
export function withoutBacklogAnswers(record) {
  const entries = Object.entries(record?.choices ?? {});
  if (!entries.some(([, c]) => c?.from)) return record;
  return { ...record, choices: Object.fromEntries(entries.filter(([, c]) => !c?.from)) };
}

/**
 * The record with each decision a linked D-NN file answers (authority "backlog") chosen as the link maps the file's
 * letter: choices[id] = { option, by: '<ID> D-NN', at: <Decided>, note? (the answer's Note:), from: { repo, item,
 * decision } }. Derived on every read and dropped on every save, so the gate, the pipeline, Decide and the spec read
 * one answer. A file another decision in the project links too, or one the link cannot map, leaves the decision open;
 * decisionAuthority says why, and GET /backlog/:id shows it as a conflict. A link that names no item ID or D-NN is
 * never read: backlogLinkProblem says so in Decide.
 */
function withBacklogAnswers(dir, given) {
  const record = withoutBacklogAnswers(given);
  const links = decisionLinks(record.id, record);
  const wanted = links.filter((l) => l.authority === 'backlog' && !record.choices?.[l.decision] && !backlogLinkProblem({ item: l.item, decision: l.file }));
  if (!wanted.length) return record;
  let project, all;
  try { project = readProject(dir); all = projectDecisionLinks(dir, record); } catch { return record; }
  const choices = { ...record.choices };
  for (const l of wanted) {
    let folder, text, customAnswers;
    try {
      folder = backlogFolder(project, l.repo);
      text = readText(path.join(folder.dir, 'work', l.item, 'decisions', `${l.file}.md`));
      customAnswers = declarationsOf(readText(path.join(folder.dir, 'BACKLOG.md')) ?? '').customAnswers;
    } catch { continue; /* a folder this Mac lacks, or a file it cannot read: Decide shows it */ }
    if (text === null) continue;
    const file = { ...parseDecision(text, `${l.file}.md`, { customAnswers }), text };
    // Every link to the file in the project, not only this record's: a file two decisions link answers neither (PL-058).
    const { option } = decisionAuthority(file, all.filter((x) => x.repo === l.repo && x.item === l.item && x.file === l.file));
    if (option) {
      choices[l.decision] = {
        option, by: `${l.item} ${l.file}`, at: file.answer.decided, ...(file.answer.note ? { note: file.answer.note } : {}), from: { repo: l.repo, item: l.item, decision: l.file },
      };
    }
  }
  return { ...record, choices };
}

// ---------- the read-only D-NN view of a decision a feature answers ----------

// One line of text Playout generates: no line breaks, and a comma for an em dash, which the repositories' checkers
// refuse. Never applied to a person's words (an answer, a note).
const viewLine = (text) => String(text ?? '').replace(/\s*\u2014\s*/g, ', ').replace(/\s+/g, ' ').trim();

const LETTERS = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i));

/**
 * A view's letters (PL-168): the link's map kept as it is, plus a letter for each option it does not name yet, the
 * first free one, in the order the record lists them. A letter is never moved or given again, also once its option
 * is removed, so removing or reordering options never shifts one. Past Z an option has none. A letter mapped to null
 * is one a question file had before it became the view (PL-172), for an option of its own that maps none of the
 * decision's: it is kept, so it is never given to an option and the file's own letters keep their meaning.
 */
export function viewLetters(map, options) {
  const next = Object.fromEntries(Object.entries(map && typeof map === 'object' ? map : {}).filter(([l, id]) => LETTERS.includes(l) && (typeof id === 'string' || id === null)));
  const held = new Set(Object.values(next));
  const free = LETTERS.filter((l) => !(l in next));
  for (const o of options) {
    if (held.has(o.id) || !free.length) continue;
    next[free.shift()] = o.id;
    held.add(o.id);
  }
  return Object.fromEntries(LETTERS.filter((l) => l in next).map((l) => [l, next[l]]));
}

/**
 * The record with each decision Playout answers into a D-NN (link authority "record") carrying its view's letters
 * in `link.options` (viewLetters). Applied in recordJson, so every writer keeps them, and a view made again after
 * its file was lost gets the letters it had.
 */
function withViewLetters(record) {
  if (!featureDecisions(record).some((d) => d.link?.authority === 'record')) return record;
  let changed = false;
  const next = mapDecisions(record, (d) => {
    if (d?.link?.authority !== 'record' || typeof d.link.decision !== 'string') return d;
    const options = viewLetters(d.link.options, linkableOptions(record, d));
    if (JSON.stringify(options) === JSON.stringify(d.link.options)) return d;
    changed = true;
    return { ...d, link: { ...d.link, options } };
  });
  return changed ? next : record;
}

/**
 * The D-NN file Playout makes for a feature decision it answers (link authority "record", section 8) when there is
 * none yet: marked `Authority: record`, Open, its options lettered as the link keeps them (viewLetters), in letter
 * order. planView then writes the answer into it like into any other view.
 */
export function newDecisionView(record, decision, name, link = decision.link) {
  const options = linkableOptions(record, decision);
  const lettered = Object.entries(viewLetters(link?.options, options)).map(([letter, id]) => ({ letter, o: options.find((o) => o.id === id) })).filter((x) => x.o);
  const proposed = lettered.find((x) => x.o.id === decision.proposed)?.letter;
  const title = viewLine(decision.title) || decision.id;
  return [
    `# ${name}: ${title}`, '', 'Authority: record', 'Status: Open', '',
    '## Question', [viewLine(`${decision.given ?? ''} ${decision.when ?? ''}`) || title, viewLine(decision.why)].filter(Boolean).join('\n\n'), '',
    '## Options', ...lettered.map(({ letter, o }) => `- ${letter}: ${[viewLine(o.name), viewLine(o.then)].filter(Boolean).join('. ') || o.id}`), '',
    proposed ? `Recommendation: ${[proposed, viewLine(decision.reason)].filter(Boolean).join('. ')}` : 'Recommendation: none', '',
    '## Answer', '',
  ].join('\n');
}

const clause = (text) => String(text).charAt(0).toLowerCase() + String(text).slice(1).replace(/\.$/, '');

/**
 * What a view says for the record's answer: { text, problem }. Only its Status line and its Answer change
 * (section 3), every other line is kept as written. The letter is the one file option whose text is the chosen
 * option's name (alone or followed by a period), else the one the link's `options` map gives it. A note goes in only
 * where the backlog takes custom answers, exactly as written. An answer the file cannot hold (no letter for the
 * option, own words where the backlog takes none) leaves it Open, and `problem` says why: the item keeps waiting
 * rather than show a guessed answer, and Decide says so (PL-168).
 */
export function planView(text, record, decision, link, { customAnswers = false } = {}) {
  const open = reopenDecision(text);
  const choice = record.choices?.[decision.id];
  if (!choice || choice.from) return { text: open, problem: null };
  const date = new Date(Number.isNaN(Date.parse(choice.at)) ? Date.now() : choice.at).toLocaleDateString('sv');
  let answer;
  if (choice.option === OWN) {
    if (!customAnswers) return { text: open, problem: 'the answer is in your own words, and BACKLOG.md has no “Custom answers” line, so the file cannot hold it. Pick one of the options, or add that line to BACKLOG.md' };
    answer = { choice: 'Other', own: record.own?.[decision.id]?.text };
  } else {
    const letters = parseDecision(open).options;
    const option = linkableOptions(record, decision).find((o) => o.id === choice.option);
    const names = [option?.name, viewLine(option?.name)].filter(Boolean);
    const named = letters.filter((o) => names.some((n) => o.text.trim() === n || o.text.startsWith(`${n}.`)));
    const mapped = Object.entries(link?.options ?? {}).find(([l, id]) => id === choice.option && letters.some((o) => o.letter === l))?.[0];
    const letter = named.length === 1 ? named[0].letter : mapped;
    const name = viewLine(option?.name) || choice.option;
    if (!letter) return { text: open, problem: `the file has no letter for “${name}”. Pick an option it lists, or add one for “${name}” to its Options` };
    answer = { choice: letter, note: customAnswers ? choice.note || undefined : undefined };
  }
  try {
    return { text: answerDecision(open, { ...answer, date }, { customAnswers }), problem: null };
  } catch (error) {
    return { text: open, problem: clause(error.message) };
  }
}

/** A view's text with the record's answer, or Open where the file cannot hold it (planView). */
export const decisionView = (text, record, decision, link, options) => planView(text, record, decision, link, options).text;

/**
 * Every decision-level link to a D-NN in the project, from each feature's record as saved, with `record`'s own in
 * place of its saved one when given: the one project-wide view of who links each file (PL-166). The Spec gate and
 * Decide (withBacklogAnswers), the D-NN card and a link by hand (repository.js), drafted links and views all weigh it.
 */
export function projectDecisionLinks(dir, record = null) {
  const links = record ? decisionLinks(record.id, record) : [];
  for (const { id } of listFeatures(dir)) {
    if (record && id === record.id) continue;
    try { links.push(...decisionLinks(id, readJson(path.join(featureDir(dir, id), 'record.json'), null))); } catch { /* an unreadable record is shown where it is */ }
  }
  return links;
}

/** A decision's options a link can map: its own and drafted ones, never the answer in own words. */
export const linkableOptions = (record, decision) => [...(decision.options ?? []), ...(record.extra?.options?.[decision.id] ?? [])].filter((o) => o.id !== OWN);

const withDecisions = (record, decisions) => ({ ...record, stage: { ...record.stage, decisions: { ...record.stage.decisions, decisions } } });

/** The record with `change` applied to each of its decisions, drafted and added later alike (featureDecisions). */
export function mapDecisions(record, change) {
  const drafted = record?.stage?.decisions?.decisions;
  const added = record?.extra?.decisions;
  let next = Array.isArray(drafted) ? withDecisions(record, drafted.map(change)) : record;
  if (Array.isArray(added)) next = { ...next, extra: { ...next.extra, decisions: added.map(change) } };
  return next;
}

/**
 * The record with each drafted decision's link to a D-NN (PL-109), on every save of a drafted `decisions` stage, under
 * the project's write lock. First, a decision drafted again under the same id keeps the link it had (by hand or
 * drafted), its letter map cut to the options it still has (a view's, authority "record", kept whole: PL-168); a
 * link whose decision is gone is dropped. Then each
 * other decision that asks again an Open D-NN of the feature's linked item (askedAgain) is linked to it instead of
 * standing as a second copy: authority "backlog", since the question was born in the item (section 8), letters
 * mapped by option name (letterMap). Left as they are: a file another decision links already, one Playout answers
 * (`Authority: record`), one two drafted decisions match, a decision chosen in Playout already, and a pair a person
 * unlinked (`record.unlinked`). Returns { record, linked: [{ decision, file }], dropped: [{ decision, file }] }.
 */
function linkDrafted(dir, given) {
  const drafted = given.stage?.decisions?.decisions;
  if (!drafted?.length) return { record: given, linked: [], dropped: [] };
  let before = null;
  try { before = readJson(path.join(featureDir(dir, given.id), 'record.json'), null); } catch { /* new or unreadable: nothing to carry */ }
  const earlier = (before?.stage?.decisions?.decisions ?? []).filter((d) => d?.link && typeof d.id === 'string');
  const dropped = earlier.filter((d) => !drafted.some((x) => x.id === d.id)).map((d) => ({ decision: d.id, file: d.link.decision }));
  const record = withDecisions(given, drafted.map((d) => {
    const was = d.link ? null : earlier.find((x) => x.id === d.id)?.link;
    // A view's letters are kept whole, a removed option's too, so no letter is ever given again (viewLetters).
    if (!was || was.authority === 'record') return was ? { ...d, link: was } : d;
    const ids = new Set(linkableOptions(given, d).map((o) => o.id));
    return { ...d, link: { ...was, ...(was.options ? { options: Object.fromEntries(Object.entries(was.options).filter(([, id]) => ids.has(id))) } : {}) } };
  }));
  // Every decision of the feature can be linked, a capability added from Ask too (PL-172); one chosen already is not.
  const decisions = featureDecisions(record);
  const target = record.link;
  const none = { record, linked: [], dropped };
  if (typeof target?.repo !== 'string' || !/^[A-Z][A-Z0-9]*-\d+$/.test(target.item ?? '')) return none;
  let files;
  try {
    const folder = backlogFolder(readProject(dir), target.repo);
    const { customAnswers } = declarationsOf(readText(path.join(folder.dir, 'BACKLOG.md')) ?? '');
    const taken = new Set(projectDecisionLinks(dir, record).filter((l) => l.repo === target.repo && l.item === target.item).map((l) => l.file));
    const where = path.join(folder.dir, 'work', target.item, 'decisions');
    files = fs.readdirSync(where).filter((name) => /^D-\d{2,}\.md$/.test(name)).map((name) => {
      const text = readText(path.join(where, name));
      return text === null ? null : { ...parseDecision(text, name, { customAnswers }), text };
    }).filter((f) => f && f.outcome === 'open' && !f.problems.length && !taken.has(f.id) && decisionAuthority(f).authority === 'backlog');
  } catch { return none; /* no folder or item here: nothing to link */ }
  const own = (d) => record.choices?.[d.id] && !record.choices[d.id].from;
  // A pair a person unlinked stays unlinked: the match is made on every file, then refused, so it never moves on to another.
  const unlinked = (d, f) => (record.unlinked ?? []).some((u) => u?.decision === d.id && u.repo === target.repo && u.item === target.item && u.file === f.id);
  const picks = decisions.map((d) => {
    const file = d.link || own(d) ? null : askedAgain(d, target.item, files);
    return file && !unlinked(d, file) ? file : null;
  });
  const linked = [];
  const next = mapDecisions(record, (d) => {
    const file = picks[decisions.indexOf(d)];
    if (!file || picks.filter((p) => p === file).length > 1) return d;
    linked.push({ decision: d.id, file: file.id });
    return { ...d, link: { repo: target.repo, item: target.item, decision: file.id, authority: 'backlog', options: letterMap(file.options, linkableOptions(record, d)) } };
  });
  return linked.length ? { record: next, linked, dropped } : none;
}

// Why the last write of a view failed, by file, until one succeeds: an error code, never the message (it names a path).
const viewFailures = new Map();

/** A file's text exactly as written, BOM included, and whether its bytes are UTF-8 text: { text, utf8 }, or null. */
function asWritten(file) {
  const bytes = readBytes(file);
  if (bytes === null) return null;
  const text = bytes.toString('utf8');
  return { text, utf8: Buffer.from(text, 'utf8').equals(bytes) };
}

/**
 * Where one of `record`'s view links stands, or null when it cannot be written at all: { file, now, plan } with the
 * file's text now (null when there is none yet) and what it should say (planView). A file the backlog answers, one
 * two decisions link, one with conflict markers, or one outside an item folder that exists, is never Playout's.
 */
function viewOf(project, links, record, l) {
  const folder = backlogFolder(project, l.repo);
  const item = path.join(folder.dir, 'work', l.item);
  if (!fs.statSync(item, { throwIfNoEntry: false })?.isDirectory()) return null;
  const file = path.join(item, 'decisions', `${l.file}.md`);
  // As written, BOM included, so a view keeps the bytes its item's file had (PL-172); a file that is not UTF-8 is never rewritten.
  const written = asWritten(file);
  if (written && !written.utf8) return null;
  const now = written?.text ?? null;
  if (now !== null && hasConflictMarkers(now)) return null;
  // The file is Playout's only while it is marked as its view (or not there yet) and this is its one link.
  const same = links.filter((x) => x.repo === l.repo && x.item === l.item && x.file === l.file);
  if (decisionAuthority({ text: now ?? 'Authority: record\n' }, same).conflict) return null;
  const decision = featureDecisions(record).find((d) => d.id === l.decision);
  const { customAnswers } = declarationsOf(readText(path.join(folder.dir, 'BACKLOG.md')) ?? '');
  return { folder, file, now, plan: planView(now ?? newDecisionView(record, decision, l.file, l), record, decision, l, { customAnswers }) };
}

const viewLinks = (record) => decisionLinks(record.id, record).filter((l) => l.authority === 'record' && /^[A-Z][A-Z0-9]*-\d+$/.test(l.item ?? '') && /^D-\d{2,}$/.test(l.file));

/**
 * Brings each D-NN view this record answers up to date: the one writer of views. Runs under the project's write lock
 * right after record.json is written, from every save (saveRecord, and every transaction as it is applied, a crashed
 * one replayed on the next read included). Writes only a file viewOf allows. A view that cannot be written does not
 * fail the save: why is kept for Decide (viewProblem), and the next save writes it. Then each item it touched moves
 * on from Needs decision once nothing in it is open (followItemStatus), as an answer from the phone moves it.
 */
function writeDecisionViews(dir, record) {
  const ours = viewLinks(record);
  if (!ours.length) return;
  let project, links;
  try { project = readProject(dir); links = projectDecisionLinks(dir, record); } catch { return; }
  const items = new Map();
  for (const l of ours) {
    let view = null;
    try { view = viewOf(project, links, record, l); } catch { /* a folder this Mac lacks, or an unreadable file: shown where it is */ }
    if (!view) continue;
    const key = path.resolve(view.file);
    try {
      writeFileAtomic(view.file, view.plan.text);
      viewFailures.delete(key);
      // Playout's own write: Decide does not tell it as a change made outside (repository.js, `own`).
      ownRecords.set(key, digest(view.plan.text));
      items.set(`${view.folder.dir}|${l.item}`, { folder: view.folder, id: l.item });
    } catch (error) {
      viewFailures.set(key, error.code ?? null);
    }
  }
  for (const { folder, id } of items.values()) {
    try { followItemStatus(folder, id); } catch { /* BACKLOG.md as it is: the backlog screen shows why */ }
  }
}

/**
 * Why a D-NN view does not hold its feature's answer, for Decide (PL-168), or null when it does. `link` is the one
 * decisionLinks entry with authority "record" that links the file; `text` the file as read. Returns
 * { open, why }: `open` when the file stays Open because it cannot hold the answer (planView), else the file could
 * not be written and `why` says what the last write met.
 */
export function viewProblem(dir, link, text) {
  try {
    const record = readRecord(dir, link.feature);
    const l = viewLinks(record).find((x) => x.repo === link.repo && x.item === link.item && x.file === link.file && x.decision === link.decision);
    const view = l && viewOf(readProject(dir), projectDecisionLinks(dir), record, l);
    if (!view) return null;
    if (view.plan.problem) return { open: true, why: view.plan.problem };
    if (view.plan.text === text) return null;
    const code = viewFailures.get(path.resolve(view.file));
    return { open: false, why: code !== undefined ? writeFailureWords(code) : 'it was changed since Playout wrote it, and the next save of the feature writes it again' };
  } catch {
    return null;
  }
}

/**
 * Moves an item on from Needs decision once it has no open question left (section 4): to the backlog's waiting
 * status, the move an answer through the phone makes (answerItemDecision). Only a BACKLOG.md that can be written,
 * with the item listed once, is changed, and only its Status cell. Anything else is left as it is.
 */
function followItemStatus(folder, id) {
  const file = path.join(folder.dir, 'BACKLOG.md');
  const bytes = readBytes(file);
  if (bytes === null) return;
  // As written, BOM included: only the Status cell changes, and a file that is not UTF-8 is never rewritten.
  const text = bytes.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(bytes)) return;
  const parsed = parseBacklog(text);
  const rows = parsed.rows.filter((r) => r.id === id);
  if (parsed.conflict || parsed.readOnly || rows.length !== 1 || statusRole(parsed.vocabulary, rows[0].status) !== 'needs-decision') return;
  const where = path.join(folder.dir, 'work', id, 'decisions');
  let entries = [];
  try { entries = fs.readdirSync(where, { withFileTypes: true }).filter((e) => e.name.endsWith('.md')); } catch { /* none */ }
  const customAnswers = parsed.declarations?.customAnswers;
  // Anything named like a decision that cannot be read counts as open, as the backlog screen counts it.
  const open = entries.some((e) => (e.isFile() ? parseDecision(readText(path.join(where, e.name)) ?? '', e.name, { customAnswers }).open : Boolean(decisionNumber(e.name))));
  if (open || inlineQuestions(readText(path.join(folder.dir, 'work', id, 'item.md'))).length) return;
  writeFileAtomic(file, patchStatus(text, id, rows[0].status, parsed.vocabulary.waiting));
}

/**
 * Gives a D-NN view back to its item when the decision Playout answered it from is unlinked (PL-172), or its link
 * goes any other way, such as a redraft that drops the decision (PL-385, releaseDropped), under the
 * project's write lock: the file stops saying `Authority: record` and is Open again, every other line as it was, so
 * it never claims to be a view nobody writes. Its item, moved on once the view was answered, waits on the decision
 * again (Needs decision). `link` is the decision's link ({ repo, item, decision }), `feature` and `decision` whose it
 * is. Left as it is: a file that is not marked, is not UTF-8, has conflict markers, or that another decision links too
 * (a conflict shown where it is). Returns each file it changed as it was before, BOM included ([{ file, text }]), to
 * put back if the record is not saved.
 */
export function releaseView(dir, link, feature, decision) {
  const folder = backlogFolder(readProject(dir), link.repo);
  const file = path.join(folder.dir, 'work', link.item, 'decisions', `${link.decision}.md`);
  const written = asWritten(file);
  if (!written?.utf8) return [];
  const { text } = written;
  if (hasConflictMarkers(text) || markView(text, false) === text) return [];
  const others = projectDecisionLinks(dir).filter((l) => l.repo === link.repo && l.item === link.item && l.file === link.decision && !(l.feature === feature && l.decision === decision));
  if (others.length) return [];
  let next = markView(text, false);
  try { next = reopenDecision(next); } catch { /* a file that cannot be read as a decision keeps its words, no longer marked */ }
  writeFileAtomic(file, next);
  viewFailures.delete(path.resolve(file));
  // Playout's own write, as a view it writes is: Decide does not tell it as a change made outside (PL-385).
  ownRecords.set(path.resolve(file), digest(next));
  const changed = [{ file, text }];
  try {
    const backlog = waitAgain(folder, link.item);
    if (backlog) changed.push(backlog);
  } catch { /* BACKLOG.md as it is: the backlog screen shows why */ }
  return changed;
}

/**
 * Gives back to its item each D-NN view `before` answered that `after`, the record as just written, no longer
 * answers (PL-385): a redraft that drops the decision, a capability one sweeps away, a link removed or moved. As an
 * unlink does (releaseView), so no file stays marked as a view nobody writes. Runs under the project's write lock
 * after record.json is written, so the links on disk are the new ones. A file releaseView leaves as it is, a folder
 * this project has no label for, or one that cannot be written does not fail the save.
 */
function releaseDropped(dir, before, after) {
  if (!before) return;
  const key = (l) => `${l.decision}|${l.repo}|${l.item}|${l.file}`;
  const kept = new Set(viewLinks(after).map(key));
  for (const l of viewLinks({ ...before, id: after.id })) {
    if (kept.has(key(l))) continue;
    try { releaseView(dir, { repo: l.repo, item: l.item, decision: l.file }, after.id, l.decision); } catch { /* left as it is: shown where it is */ }
  }
}

/**
 * followItemStatus the other way: an item waiting to be picked up that has an Open question again is Needs decision.
 * Returns BACKLOG.md as it was ({ file, text }) when it changed it, else null.
 */
function waitAgain(folder, id) {
  const file = path.join(folder.dir, 'BACKLOG.md');
  const written = asWritten(file);
  if (!written?.utf8) return null;
  const { text } = written;
  const parsed = parseBacklog(text);
  const rows = parsed.rows.filter((r) => r.id === id);
  if (parsed.conflict || parsed.readOnly || rows.length !== 1 || statusRole(parsed.vocabulary, rows[0].status) !== 'waiting') return null;
  writeFileAtomic(file, patchStatus(text, id, rows[0].status, 'Needs decision', { open: true }));
  return { file, text };
}

export function readRecord(dir, id) {
  recoverSettings(dir);
  recoverTransactions(dir);
  const file = path.join(featureDir(dir, id), 'record.json');
  if (!fs.existsSync(file)) {
    const known = listFeatures(dir).map((f) => f.id).join(', ') || 'none yet';
    throw new Error(`no feature "${id}" in ${path.resolve(dir)} (features: ${known})`);
  }
  const bytes = readBytes(file) ?? Buffer.alloc(0);
  const parsed = parseJson(file, bytes.toString('utf8').replace(/^\uFEFF/, ''));
  // A record of the wrong shape (an outside edit) is a conflict, read only, until it reads again (section 6).
  const problem = recordShapeProblem(parsed);
  if (problem) {
    throw Object.assign(new StoreError(409, `features/${id}/record.json cannot be used: ${problem}. Fix the file; until then nothing is written to it.`), { fields: { reason: 'invalid', problem } });
  }
  const record = withRevision(withBacklogAnswers(dir, upgradeOwn(parsed)), bytes);
  if (record.handoff && !record.handoff.limit) {
    const value = historicalAllowance(dir, record.handoff.at);
    if (value) record.handoff.limit = { n: value.n ?? null, unit: value.unit };
  }
  return record;
}

/**
 * Saves the record and appends what happened to the log. `logEntry` is one entry, a list, or nothing. `base` is the
 * revision the draft was read at (default: the one readRecord put on `given`; null for a new feature): checked under
 * the lock right before writing. Returns the record as written, with its new revision.
 */
export function saveRecord(dir, given, logEntry, { base = recordRevision(given) } = {}) {
  const folder = featureDir(dir, given.id);
  const clean = sanitizer(dir);
  let record = clean(given);
  let text;
  // Drafted decisions, from whichever path drafted them: one that asks an Open D-NN again is linked to it (PL-109).
  const drafted = [logEntry].flat().find((e) => e?.op === 'stage' && e.args?.stage === 'decisions');
  withProjectLock(dir, () => {
    if (base !== undefined) assertRecordRevision(dir, record.id, base);
    let before = null;
    try { before = readJson(path.join(folder, 'record.json'), null); } catch { /* new or unreadable: no view to give back */ }
    if (drafted) {
      const { linked, dropped, ...rest } = linkDrafted(dir, record);
      record = rest.record;
      drafted.args = { ...drafted.args, ...(linked.length ? { linked } : {}), ...(dropped.length ? { dropped } : {}) };
    }
    text = recordJson(record);
    writeFileAtomic(path.join(folder, 'record.json'), text);
    const saved = JSON.parse(text);
    // Before the log line: once record.json is written, a file it no longer links is the item's, whatever comes after.
    releaseDropped(dir, before, saved);
    const lines = [logEntry].flat().filter(Boolean).map((entry) => `${JSON.stringify(clean(entry))}\n`);
    if (lines.length) appendChecked(path.join(folder, 'log.jsonl'), lines.join(''));
    // From the bytes written: the views' letters are kept there (withViewLetters).
    writeDecisionViews(dir, saved);
  });
  return withRevision(withBacklogAnswers(dir, record), text);
}

/** A free feature id near the wanted one. */
export function freeFeatureId(dir, wanted) {
  const base = slugify(wanted);
  let id = base;
  for (let n = 2; fs.existsSync(featureDir(dir, id)); n++) id = `${base}-${n}`;
  return id;
}

export const metricsFile = (dir, id) => path.join(featureDir(dir, id), 'metrics.json');

export function addMetric(dir, id, entry) {
  withProjectLock(dir, () => writeJson(metricsFile(dir, id), [...readJson(metricsFile(dir, id), []), sanitizer(dir)(entry)]));
}

// ---------- safe paths, request ledger, and recoverable cross-file transactions ----------

const insideDir = (base, candidate) => {
  const rel = path.relative(base, candidate);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
};

function nearestExistingDir(filePath) {
  let current = path.dirname(filePath);
  while (!fs.existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return current;
}

/** The real path `p` has or will have: the real path of its nearest existing part (a dangling link throws), plus the rest. */
function realOrFuture(p) {
  let existing = p;
  while (!fs.lstatSync(existing, { throwIfNoEntry: false })) {
    const parent = path.dirname(existing);
    if (parent === existing) break;
    existing = parent;
  }
  return path.join(fs.realpathSync.native(existing), path.relative(existing, p));
}

/**
 * Where to write `file` inside `root` (PL-205): its real path, or a StoreError when `file` is outside `root`, or when
 * `root` or any folder between it and `file` is a link, so a write never follows a link out of (or around inside) the
 * folder. Folders still to be made count as plain folders; the file itself may be a link, as the write renames over it.
 */
export function writeTarget(root, file) {
  const base = path.resolve(root);
  const full = path.resolve(base, file);
  // The folder is named with forward slashes on every system, as the rest of the message names it.
  const refuse = () => new StoreError(400, `Playout does not write in ${path.relative(base, path.dirname(full)).split(path.sep).join('/') || path.basename(base)}: it is a link, or leads out of ${path.basename(base)}/.`);
  if (full === base || !insideDir(base, full)) throw refuse();
  let real;
  try {
    const expected = path.join(realOrFuture(path.dirname(base)), path.relative(path.dirname(base), path.dirname(full)));
    real = realOrFuture(path.dirname(full));
    if (real !== expected) throw refuse();
  } catch (error) {
    throw error instanceof StoreError ? error : refuse();
  }
  return path.join(real, path.basename(full));
}

/**
 * Resolves `relativePath` inside `rootDir`, rejecting traversal, symlinks escaping `rootDir`,
 * executable imports, and oversized files.
 */
export function resolveSafePath(
  rootDir,
  relativePath,
  { mustExist = true, maxBytes = 256 * 1024, forbidExecutable = true, allowedExtensions = null } = {},
) {
  if (typeof relativePath !== 'string' || !relativePath.trim()) {
    throw new StoreError(400, 'A relative file path is required.');
  }
  const normalized = relativePath.trim();
  if (normalized.includes('\0') || normalized.includes('\\') || WIN_DRIVE.test(normalized) || normalized.startsWith('/')) {
    throw new StoreError(400, 'That path is not allowed.');
  }
  const parts = normalized.split('/');
  if (parts.some((p) => p === '' || p === '.' || p === '..')) {
    throw new StoreError(400, 'That path is not allowed.');
  }
  const root = path.resolve(rootDir);
  const full = path.resolve(root, ...parts);
  if (!insideDir(root, full)) throw new StoreError(400, 'That path lies outside the approved folder.');
  if (forbidExecutable && EXECUTABLE_EXT.test(full)) {
    throw new StoreError(400, 'Executable or script files cannot be loaded here.');
  }
  if (Array.isArray(allowedExtensions) && allowedExtensions.length) {
    const ext = path.extname(full).toLowerCase();
    if (!allowedExtensions.includes(ext)) {
      throw new StoreError(400, `Expected one of: ${allowedExtensions.join(', ')}.`);
    }
  }
  let realRoot;
  try {
    realRoot = fs.realpathSync.native(root);
  } catch {
    throw new StoreError(404, 'The approved root folder does not exist.');
  }
  if (fs.existsSync(full)) {
    const realTarget = fs.realpathSync.native(full);
    if (!insideDir(realRoot, realTarget)) throw new StoreError(400, 'Links escaping the approved folder are not allowed.');
    const stat = fs.statSync(realTarget);
    if (!stat.isFile()) throw new StoreError(400, 'That path is not a file.');
    if (Number.isFinite(maxBytes) && stat.size > maxBytes) {
      throw new StoreError(413, `File exceeds the ${Math.round(maxBytes / 1024)} KB limit.`);
    }
    return realTarget;
  }
  if (mustExist) throw new StoreError(404, 'That file does not exist.');
  const realParent = fs.realpathSync.native(nearestExistingDir(full));
  if (!insideDir(realRoot, realParent)) throw new StoreError(400, 'Links escaping the approved folder are not allowed.');
  return full;
}

function ledgerRelPath(scope) {
  if (scope === 'project') return 'requests.json';
  const match = /^feature:([a-z0-9][a-z0-9-]*)$/.exec(String(scope ?? ''));
  if (!match) throw new StoreError(400, 'Invalid request ledger scope.');
  return `features/${match[1]}/requests.json`;
}

function readLedger(dir, scope) {
  const file = path.join(dotDir(dir), ledgerRelPath(scope));
  const data = readJson(file, null);
  return Array.isArray(data?.items) ? data.items : [];
}

/** Finds a previously committed request receipt for `scope` ('project' or 'feature:<id>'), or null. */
export function findRequestReceipt(dir, scope, requestId) {
  if (!requestId) return null;
  if (!isValidRequestId(requestId)) throw new StoreError(400, 'Give the request a valid request ID.');
  recoverTransactions(dir);
  return readLedger(dir, scope).find((item) => item.requestId === requestId) ?? null;
}

/** Persists a request receipt outside a multi-file transaction (bounded to the last 200 entries). */
export function saveRequestReceipt(dir, scope, receipt) {
  if (!isValidRequestId(receipt?.requestId)) throw new StoreError(400, 'Give the request a valid request ID.');
  const items = readLedger(dir, scope).filter((item) => item.requestId !== receipt.requestId);
  items.push(receipt);
  writeJson(path.join(dotDir(dir), ledgerRelPath(scope)), { v: 1, items: items.slice(-MAX_REQUESTS) });
}

export function dotRelativeSafe(dir, rel) {
  const dot = dotDir(dir);
  fs.mkdirSync(dot, { recursive: true });
  return resolveSafePath(dot, rel, { mustExist: false, forbidExecutable: false, maxBytes: Infinity });
}

function readAuditEntries(dir) {
  const raw = readText(path.join(dotDir(dir), AUDIT_LOG)) ?? '';
  const entries = [];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try { entries.push(JSON.parse(line)); } catch { /* ignore truncated line */ }
  }
  return { raw, entries };
}

// ---------- the transaction log (PL-153) ----------
//
// Every save of several files goes through one staged transaction (commitTransaction here, settings saves in
// settings-log.js): a JSON file under $PLAYOUT_HOME naming each file's new bytes and, taken when it was staged, the
// revision and bytes the file had then. Applying it, right away or on the next read after a crash, writes only over a
// file that is still that revision or already holds the new bytes. A file changed since it was staged is never written
// over: the transaction is refused and what it already wrote is put back. Putting back is recorded in the same file
// before anything goes back, so a crash part way through is finished by the next read.

const RECOVERY_LOG = 'recovery.log';

/** A file's revision and `bytes` (null when absent): { revision, text }, or { revision, base64 } for bytes that are not UTF-8; revision null when absent. */
function priorFrom(bytes) {
  if (bytes === null) return { revision: null };
  const text = bytes.toString('utf8');
  return Buffer.from(text).equals(bytes) ? { revision: digest(bytes), text } : { revision: digest(bytes), base64: bytes.toString('base64') };
}

const priorOf = (file) => priorFrom(readBytes(file));

/**
 * Reads a file a transaction will rewrite from what it holds: its text (null when absent) and, from the same bytes, the
 * prior to stage it with, so a change made after this read, even before staging, refuses the save (PL-153 review).
 */
export function readForTransaction(file) {
  const bytes = readBytes(file);
  return { text: bytes === null ? null : bytes.toString('utf8').replace(/^﻿/, ''), prior: priorFrom(bytes) };
}

const priorBytes = (prior) => (prior.text !== undefined ? prior.text : Buffer.from(prior.base64, 'base64'));
const contentRevision = (content) => (content === null ? null : digest(content));
const validPrior = (prior) => Boolean(prior) && typeof prior === 'object' && (prior.revision === null
  || (typeof prior.revision === 'string' && (typeof prior.text === 'string' || typeof prior.base64 === 'string')));

/** Says in plain words, in the project's recovery log on this computer, what recovery did that a person should know. */
function noteRecovery(dir, line) {
  try {
    const file = path.join(localDir(dir), RECOVERY_LOG);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `${new Date().toISOString()} ${line}\n`);
  } catch { /* the log only tells: recovery goes on without it */ }
}

const SETTINGS_FILES = new Set(['playout.json', 'PROJECT.md', 'AGENTS.md']);
const FEATURE_FILE = /^features\/([a-z0-9][a-z0-9-]*)\/(record\.json|log\.jsonl|requests\.json)$/;
const PROFILE_FILE = /^profile\/(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

/**
 * The first of a transaction's file names its kind never writes, or null (PL-157). A feature save (commitTransaction)
 * writes one feature's record, log and request receipts, the project's request receipts and the profile; a settings
 * save (settings-log.js) the three settings files, templates, and the records and logs of features (a kit's pins and
 * trials). local.json, this computer's own folders and commands, only by one staged on this computer: a transaction
 * found in the repository's `.playout/` (one that came with a clone) never writes it.
 */
function refusedName(kind, names, local) {
  const features = new Set();
  return names.find((rel) => {
    const feature = FEATURE_FILE.exec(rel);
    if (feature) {
      features.add(feature[1]);
      return kind === 'feature' ? features.size > 1 : feature[2] === 'requests.json';
    }
    if (kind === 'feature') return rel !== 'requests.json' && !PROFILE_FILE.test(rel);
    if (kind === 'settings') return !SETTINGS_FILES.has(rel) && !TEMPLATE_PATH.test(rel) && !(rel === 'local.json' && local);
    return true;
  }) ?? null;
}

/**
 * Stages a transaction at `staged`: each of `files` ([path, text | null, prior?]) with the revision and bytes its new
 * text was built from (`prior`, from readForTransaction), else those `where(path)` has now.
 */
export function stageTransaction(staged, where, { files, ...rest }) {
  writeJson(staged, { v: 2, ...rest, files: files.map(([rel, content, prior]) => [rel, content, prior ?? priorOf(where(rel))]) });
}

/**
 * Applies the transaction staged at `staged`: live, right after it was staged (a refusal is thrown to the caller), or
 * left by a crash (a refusal is said in the recovery log, and the read goes on). Returns the transaction once it is
 * applied, else null. `kind`: 'feature' or 'settings', which files it may name (refusedName); `where(path)`: the file a
 * path names, throwing when Playout may not write it; `done(txn)`: whether it was applied in full already;
 * `finish(txn)`: what it writes after its files (an audit entry, a history event).
 * Any failure but another writer's (a crash, a full disk) leaves it staged, to be applied whole by the next read.
 */
export function applyTransaction(dir, staged, { kind, where, done = () => false, finish = () => {}, afterFiles, live = false }) {
  const raw = readText(staged);
  if (raw === null) return null; // another process finished it first
  let txn;
  try {
    txn = JSON.parse(raw);
    if (!txn || typeof txn !== 'object') throw new Error('not a transaction');
  } catch (error) {
    // Not one Playout wrote whole (its writes are atomic): one hand-made, or come with a cloned repository. Dropped.
    fs.rmSync(staged, { force: true });
    if (live) throw error;
    noteRecovery(dir, `A save cut short by a crash could not be read (not valid JSON) and was dropped: ${path.basename(staged)}. Nothing more of it was written.`);
    return null;
  }
  const name = txn.id ?? txn.event?.id;
  const save = `A save cut short by a crash${name ? ` (${name})` : ''}`;
  let entries;
  let refused = null;
  try {
    const putting = Array.isArray(txn.putBack);
    const list = putting ? txn.putBack : txn.files;
    list.forEach(([rel, content, prior]) => {
      if (typeof rel !== 'string' || (content !== null && typeof content !== 'string') || ((putting || prior !== undefined) && !validPrior(prior))) throw new StoreError(400, 'Not a file of a transaction.');
    });
    // Every name is checked before any file is written (PL-157): one it may not write drops the whole transaction.
    refused = refusedName(kind, list.map(([rel]) => rel), path.resolve(path.dirname(staged)) === path.resolve(localDir(dir)));
    if (refused) throw new StoreError(400, `A ${kind} save does not write .playout/${refused}.`);
    entries = list.map(([rel, content, prior]) => {
      const file = where(rel);
      // One an older Playout staged holds no revisions: the files as they are now stand in for them (PL-153).
      return { rel, content, file, prior: prior ?? priorOf(file) };
    });
  } catch (error) {
    // One that came with a cloned repository can name a file outside `.playout/`, or one its kind never writes: it is
    // dropped, never applied.
    fs.rmSync(staged, { force: true });
    if (live) throw error;
    noteRecovery(dir, `${save} was dropped: it names ${refused ? `.playout/${refused}, which a ${kind} save does not write` : 'a file Playout does not write'}. Nothing of it was written.`);
    return null;
  }
  if (Array.isArray(txn.putBack)) {
    putBack(dir, staged, txn, entries);
    noteRecovery(dir, `Putting back a refused save${name ? ` (${name})` : ''} was cut short by a crash; it was finished now.`);
    return null;
  }
  if (done(txn)) {
    fs.rmSync(staged, { force: true });
    return txn;
  }
  try {
    // A file neither as it was when the save was staged nor already as the save writes it was changed since.
    const check = ({ rel, file, content, prior }) => {
      const bytes = readBytes(file);
      const now = bytes === null ? null : digest(bytes);
      if (now !== prior.revision && now !== contentRevision(content)) throw Object.assign(changedWhileSaving(bytes), { file: rel });
    };
    entries.forEach(check);
    for (const entry of entries) {
      check(entry); // again right before it is written: a change made while the files before it were written is seen
      if (entry.content === null) fs.rmSync(entry.file, { force: true });
      else writeFileAtomic(entry.file, entry.content);
    }
    afterFiles?.();
    finish(txn);
  } catch (error) {
    if (error.fields?.reason !== 'changed-while-saving') throw error;
    // Another writer changed a file (docs/REPOSITORY-FORMAT.md section 6): the save is refused and the newer file stays.
    putBack(dir, staged, txn, entries);
    if (live) throw error;
    noteRecovery(dir, `${save} was not finished: ${error.file ? `.playout/${error.file}` : 'a file it writes'} changed after the save began, and the newer file stays. What the save had already written was put back.`);
    return null;
  }
  fs.rmSync(staged, { force: true });
  return txn;
}

/**
 * Puts back what a refused transaction wrote. Recorded first, in the staged file, so a crash part way through is
 * finished by the next read and the refused save is never applied by it. A file another writer saved meanwhile stays,
 * and the rest still goes back.
 */
function putBack(dir, staged, txn, entries) {
  // Its files go under putBack, and it names no file to write, audit entry or event: an older Playout drops it unapplied.
  if (!Array.isArray(txn.putBack)) writeJson(staged, { v: 2, id: txn.id ?? txn.event?.id ?? null, files: [], putBack: entries.map(({ rel, content, prior }) => [rel, content, prior]) });
  for (const { rel, file, content, prior } of [...entries].reverse()) {
    // Only a file still holding what this save wrote goes back: one it never wrote, or that was put back already, or
    // that another writer changed since, stays as it is.
    if (prior.revision === contentRevision(content) || fileRevision(file) !== contentRevision(content)) continue;
    try {
      if (prior.revision === null) fs.rmSync(file, { force: true });
      else writeFileAtomic(file, priorBytes(prior));
    } catch (error) {
      if (error.fields?.reason !== 'changed-while-saving') throw error;
      noteRecovery(dir, `.playout/${rel} was saved by another writer while Playout put back a refused save; the newer file stays.`);
    }
  }
  fs.rmSync(staged, { force: true });
}

/**
 * Replays any unfinished cross-file transaction: one left in `.playout/` by an older Playout, then the current one.
 * Every transaction is applied here, a live one (commitTransaction) as a crashed one, so the D-NN views of each
 * feature record it wrote are brought up to date here too, once it is done (PL-168).
 */
export function recoverTransactions(dir) {
  const found = recoveryFiles(dir, TXN_FILE).filter((file) => fs.existsSync(file));
  if (found.length) withProjectLock(dir, () => found.forEach((staged) => replayTransaction(dir, staged)));
}

/** Applies one staged transaction (`live`: { afterFiles } when it was staged just now), then the views of the records it wrote. */
function replayTransaction(dir, staged, live) {
  for (const text of recoverTransaction(dir, staged, live)) {
    let record = null;
    try { record = JSON.parse(text); } catch { /* not a record Playout wrote: nothing to show */ }
    if (record) writeDecisionViews(dir, record);
  }
}

/** Applies one staged transaction. Returns the feature records it wrote, as text. */
function recoverTransaction(dir, staged, live) {
  let auditState = null;
  const txn = applyTransaction(dir, staged, {
    kind: 'feature',
    where: (rel) => dotRelativeSafe(dir, rel),
    done: ({ audit }) => {
      auditState = audit ? readAuditEntries(dir) : null;
      return Boolean(audit && auditState.entries.some((e) => e.id === audit.id));
    },
    finish: ({ audit }) => {
      if (!audit) return;
      const prefix = auditState.raw && !auditState.raw.endsWith('\n') ? `${auditState.raw}\n` : auditState.raw;
      writeFileAtomic(path.join(dotDir(dir), AUDIT_LOG), `${prefix}${JSON.stringify(audit)}\n`);
    },
    ...live,
    live: Boolean(live),
  });
  return (txn?.files ?? []).filter(([rel, content]) => /^features\/[a-z0-9][a-z0-9-]*\/record\.json$/.test(rel) && typeof content === 'string').map(([, content]) => content);
}

/**
 * Atomically and recoverably writes files under `.playout/` together with an optional feature record/log update,
 * audit-log entry, and request-ID receipt.
 */
export function commitTransaction(dir, options = {}) {
  return withProjectLock(dir, () => commitTransactionLocked(dir, options));
}

function commitTransactionLocked(dir, { files = [], featureRecord = null, audit = null, request = null, afterFiles } = {}) {
  recoverSettings(dir);
  recoverTransactions(dir);
  const stagedFiles = [];
  for (const [rel, content] of files) {
    if (typeof rel !== 'string' || (content !== null && typeof content !== 'string')) {
      throw new StoreError(400, 'Transaction files must be [relativePath, string | null] pairs.');
    }
    dotRelativeSafe(dir, rel);
    stagedFiles.push([rel, content]);
  }
  const clean = sanitizer(dir);
  if (featureRecord) {
    const { id, record, logEntry, base = recordRevision(record) } = featureRecord;
    if (!ID.test(id ?? '')) throw new StoreError(400, 'A valid feature ID is required.');
    // Each file is staged with the bytes its new text was built from, so a change made since refuses the save.
    const checked = base !== undefined ? assertRecordRevision(dir, id, base) : undefined;
    stagedFiles.push([`features/${id}/record.json`, recordJson(clean(record)), checked]);
    const lines = [logEntry].flat().filter(Boolean).map((e) => `${JSON.stringify(clean(e))}\n`);
    if (lines.length) {
      const logRel = `features/${id}/log.jsonl`;
      const { text, prior } = readForTransaction(path.join(dotDir(dir), logRel));
      const prev = text ?? '';
      const prefix = prev && !prev.endsWith('\n') ? `${prev}\n` : prev;
      stagedFiles.push([logRel, `${prefix}${lines.join('')}`, prior]);
    }
  }
  if (request) {
    if (!isValidRequestId(request.requestId)) throw new StoreError(400, 'Give the request a valid request ID.');
    const rel = ledgerRelPath(request.scope);
    const ledgerFile = path.join(dotDir(dir), rel);
    const { text, prior } = readForTransaction(ledgerFile);
    const data = text === null ? null : parseJson(ledgerFile, text);
    const items = (Array.isArray(data?.items) ? data.items : []).filter((item) => item.requestId !== request.requestId);
    items.push({
      requestId: request.requestId,
      payloadHash: request.payloadHash,
      op: request.op ?? null,
      by: request.by ?? null,
      seat: request.seat ?? null,
      at: request.at ?? new Date().toISOString(),
      version: request.version ?? null,
      response: request.response,
    });
    stagedFiles.push([rel, `${JSON.stringify({ v: 1, items: items.slice(-MAX_REQUESTS) }, null, 2)}\n`, prior]);
  }
  const auditEntry = audit ? clean({
    id: audit.id ?? randomUUID(),
    at: audit.at ?? new Date().toISOString(),
    by: audit.by ?? 'Playout',
    seat: audit.seat ?? 'system',
    op: audit.op,
    reason: audit.reason ?? null,
    affected: Array.isArray(audit.affected) ? audit.affected : [],
    version: audit.version ?? null,
    ...(audit.requestId ? { requestId: audit.requestId } : {}),
  }) : null;
  const staged = recoveryFiles(dir, TXN_FILE)[1];
  stageTransaction(staged, (rel) => dotRelativeSafe(dir, rel), { id: auditEntry?.id ?? randomUUID(), files: stagedFiles, audit: auditEntry });
  replayTransaction(dir, staged, { afterFiles });
  for (const [rel, content] of stagedFiles) assertWritten(dotRelativeSafe(dir, rel), content);
  // Its D-NN views were written as it was applied (replayTransaction).
  const written = featureRecord && stagedFiles.find(([rel]) => rel === `features/${featureRecord.id}/record.json`)[1];
  return { id: auditEntry?.id ?? null, audit: auditEntry, ...(written ? { record: withRevision(withBacklogAnswers(dir, JSON.parse(written)), written) } : {}) };
}

/** Reads the project audit log (newest last, capped to `limit`). */
export function readAuditLog(dir, { limit = 100 } = {}) {
  recoverTransactions(dir);
  const { entries } = readAuditEntries(dir);
  return limit > 0 ? entries.slice(-limit) : entries;
}
