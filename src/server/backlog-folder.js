// Where Make a backlog writes (PL-215). A project with a code folder writes its backlog there, shown read only. A
// project with none (it lives under $PLAYOUT_HOME/projects/<slug>/) is offered a folder on this machine,
// ~/Projects/<slug> by default, which the owner may change. Nothing is made until Write backlog: then the folder is
// made (or an existing one used, a non-empty one only after the owner says yes), Git is set up in it, it becomes the
// project's code folder (its label is the project's backlog label, so links keep working), and the BACKLOG.md and
// work/ Playout kept for the project under $PLAYOUT_HOME move into it. No file there is ever overwritten.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { parseBacklog } from '../core/backlog.js';
import { withFolders } from '../core/folders.js';
import { commitSettings, prepareSettingsWrite } from './settings-log.js';
import { StoreError, backlogFolder, isHomeProject, playoutHome, readProject, readText, withProjectLock, writeTarget } from './store.js';

const AS_ONE = process.platform === 'win32';
const fail = (status, message, fields) => { throw Object.assign(new StoreError(status, message), fields ? { fields } : {}); };
const key = (p) => (AS_ONE ? p.toLowerCase() : p);
/** Whether `child` is `parent` or inside it. */
const within = (child, parent) => {
  const rel = path.relative(key(parent), key(child));
  return rel === '' || (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel));
};
// Files a file manager leaves in any folder: a folder with only these counts as empty.
const LITTER = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);

/** Whether the project still needs a folder on this machine for its backlog: it lives in Playout's home with none. */
export const needsFolder = (project) => isHomeProject(project.dir) && !project.folders.length;

/** The entries of `dir` that count, or null when there is no such folder. */
function entries(dir) {
  try { return fs.readdirSync(dir).filter((n) => !LITTER.has(n.toLowerCase())); } catch { return null; }
}

/** The folder proposed for a project with none: ~/Projects/<slug>, or <slug>-2 and on when that one has files. */
export function defaultFolder(project, home = os.homedir()) {
  const slug = path.basename(project.dir);
  const base = path.join(home, 'Projects');
  for (let n = 1; n < 10; n++) {
    const dir = path.join(base, n === 1 ? slug : `${slug}-${n}`);
    const there = entries(dir);
    if (!fs.existsSync(dir) || (there && !there.length)) return dir;
  }
  return path.join(base, slug);
}

/** Folders that belong to the system, never a project's. */
function systemFolders() {
  if (process.platform === 'win32') {
    const env = process.env;
    return [env.SystemRoot || 'C:\\Windows', env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramData, env.ProgramW6432].filter(Boolean);
  }
  return ['/System', '/Library', '/Applications', '/bin', '/sbin', '/usr', '/etc', '/var', '/private', '/dev', '/proc', '/sys', '/boot', '/lib', '/lib64', '/opt', '/root', '/srv', '/run', '/snap', '/nix', '/cores'];
}

/**
 * The full real path to use for a typed folder, or a StoreError (400) saying why not: it must be a full path (or start
 * at ~), not a disk's top, the home folder or one above it, a system folder, or Playout's own home or inside it; and
 * neither it nor the folder it is in may be a link (writeTarget), so nothing is written through a link elsewhere.
 */
export function resolveFolder(typed, home = os.homedir()) {
  let text = typeof typed === 'string' ? typed.trim() : '';
  if (!text || text.length > 1024 || text.includes('\0')) fail(400, 'Type the full path of the folder for this backlog.');
  if (/^~(?=$|[\\/])/.test(text)) text = path.join(home, text.slice(1));
  const fullPath = AS_ONE ? /^[A-Za-z]:[\\/]/.test(text) : path.isAbsolute(text);
  if (!fullPath) fail(400, `"${typed}" is not a full path. Start it with ${AS_ONE ? 'the drive, such as C:\\' : '/ or ~/'}.`);
  const full = path.resolve(text);
  const why = (dir) => {
    if (dir === path.parse(dir).root) return 'is the top of a disk';
    if (within(home, dir)) return 'is your home folder or a folder above it';
    if (within(dir, playoutHome()) || within(playoutHome(), dir)) return 'holds Playout\'s own files';
    // Anything under the home or temporary folder is the person's own; elsewhere, the system's folders are refused.
    if (within(dir, home) || within(dir, os.tmpdir()) || within(dir, fs.realpathSync.native(os.tmpdir()))) return null;
    return systemFolders().some((s) => within(dir, path.resolve(s))) ? 'is a system folder' : null;
  };
  const problem = why(full);
  if (problem) fail(400, `Playout does not write a backlog in ${full}: it ${problem}. Choose a folder of your own, such as ${path.join(home, 'Projects')}.`);
  if (fs.lstatSync(full, { throwIfNoEntry: false })?.isSymbolicLink()) fail(400, `${full} is a link. Choose the folder it leads to, or another one.`);
  const real = writeTarget(path.dirname(full), path.basename(full));
  const realProblem = why(real);
  if (realProblem) fail(400, `Playout does not write a backlog in ${full}: it ${realProblem}.`);
  const stat = fs.statSync(real, { throwIfNoEntry: false });
  if (stat && !stat.isDirectory()) fail(400, `${full} is a file, not a folder.`);
  return real;
}

/** What Make a backlog shows: { path, linked, exists, empty }. `linked`: the project's own folder, read only. */
export function backlogFolderView(projectDir, home = os.homedir()) {
  const project = readProject(projectDir);
  if (!needsFolder(project)) return { path: backlogFolder(project).dir, linked: true, exists: true, empty: false };
  const dir = defaultFolder(project, home);
  const there = entries(dir);
  return { path: dir, linked: false, exists: Boolean(there), empty: !there?.length };
}

/** Moves `from` to `to`, also across disks, never over anything at `to`. */
function moveNew(from, to) {
  if (fs.existsSync(to)) return false;
  try {
    fs.renameSync(from, to);
  } catch (error) {
    if (error.code !== 'EXDEV') throw error;
    fs.cpSync(from, to, { recursive: true, errorOnExist: true, force: false });
    fs.rmSync(from, { recursive: true, force: true });
  }
  return true;
}

/**
 * Sets up `typed` as the folder of a project that has none, at Write backlog: makes it (with its parents), sets up
 * Git when it has none, saves it as the project's code folder, and moves the BACKLOG.md and work/ Playout kept for the
 * project into it when the folder has none of its own. A folder with files is used only with `confirm`; without, a
 * 409 with reason "not-empty" says so and nothing is made. Returns { dir, created, moved: [names] }.
 */
export function setUpBacklogFolder(projectDir, typed, { confirm = false, who, home = os.homedir() } = {}) {
  const project = readProject(projectDir);
  if (!needsFolder(project)) fail(409, 'This project has a code folder already: its backlog is written there.');
  const dir = resolveFolder(typed, home);
  const there = entries(dir);
  if (there?.length && !confirm) {
    fail(409, `${dir} already has files. Use it for this backlog? Playout adds BACKLOG.md and work/ there and never overwrites a file.`, { reason: 'not-empty', folder: dir });
  }
  // Everything Write backlog will need of the folder is checked before Git or a link is set up, so a refusal leaves it
  // as it was and the next try still asks where.
  for (const file of ['BACKLOG.md', path.join('work', 'X', 'item.md'), path.join('docs', 'x', 'spec.md')]) writeTarget(dir, file);
  const theirs = ['BACKLOG.md', 'work'].filter((name) => fs.existsSync(path.join(dir, name)));
  const backlogText = theirs.includes('BACKLOG.md') ? readText(path.join(dir, 'BACKLOG.md')) : null;
  if (backlogText !== null) {
    const parsed = parseBacklog(backlogText);
    if (parsed.readOnly || parsed.header < 0) fail(409, `${dir} has a BACKLOG.md Playout cannot add to (${parsed.problems.join('; ') || 'no item table'}). Fix it or choose another folder.`);
  }
  // An earlier backlog Playout kept for the project moves only whole, into a folder with none of its own.
  const kept = ['BACKLOG.md', 'work'].filter((name) => fs.existsSync(path.join(project.dir, name)));
  if (kept.length && theirs.length) {
    fail(409, `${dir} has a backlog of its own (${theirs.join(', ')}), and Playout keeps an earlier backlog for this project (${kept.join(', ')}). Choose a folder with no backlog, so neither is split.`, { reason: 'backlog-there', folder: dir });
  }
  const created = !there;
  if (created) fs.mkdirSync(dir, { recursive: true });
  try {
    if (!fs.existsSync(path.join(dir, '.git'))) execFileSync('git', ['init', '-q'], { cwd: dir, stdio: 'ignore', timeout: 20_000 });
  } catch (error) {
    if (created) fs.rmSync(dir, { recursive: true, force: true });
    fail(500, `Git could not be set up in ${dir} (${error.code ?? error.message}), so nothing was written. Is Git installed?`);
  }
  // The folder's label is the one the project's backlog goes by now, so feature links to its items keep working.
  const { label } = backlogFolder(project);
  const stored = JSON.parse(readText(path.join(project.dir, '.playout', 'playout.json')));
  commitSettings(project.dir, prepareSettingsWrite(project.dir), new Map([['playout.json', `${JSON.stringify(withFolders(stored, [{ label, path: dir }]), null, 2)}\n`]]), {
    who: { by: who?.by ?? 'Playout', seat: who?.seat ?? 'system', at: new Date().toISOString() },
    via: 'file',
    why: { 'playout.json': `Make a backlog set up ${dir} as the project's code folder.` },
  });
  // What Make a backlog wrote before the project had a folder: moved, never over a file of the folder's own.
  const moved = withProjectLock(project.dir, () => ['BACKLOG.md', 'work'].filter((name) => {
    const from = path.join(project.dir, name);
    return fs.existsSync(from) && moveNew(from, writeTarget(dir, name));
  }));
  return { dir, created, moved };
}

/** Opens the project's backlog folder in the file manager of the machine Playout runs on. */
export function openBacklogFolder(projectDir, run = spawn) {
  const project = readProject(projectDir);
  if (needsFolder(project)) fail(409, 'This project has no folder yet. Write a backlog to make one.');
  const { dir } = backlogFolder(project);
  if (!fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) fail(404, `There is no folder ${dir}.`);
  const [command, args] = process.platform === 'win32' ? ['explorer.exe', [dir]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [dir]];
  const child = run(command, args, { detached: true, stdio: 'ignore' });
  child.on?.('error', () => {});
  child.unref?.();
  return { opened: dir };
}
