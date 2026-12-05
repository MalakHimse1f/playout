// The code folders of a project. Each has a label that people and agents know it by, and a path: a full
// path, or one from the project folder. Older projects name one folder as "repo"; they read as one folder.
// Runs in the server and in the browser, so it knows nothing of the file system.

export const MAX_FOLDERS = 12;
export const MAX_LABEL = 40;
const BAD_LABEL = /[\\/\u0000-\u001f\u007f]/;

/** The last name in a path. */
export const lastName = (text) => String(text ?? '').split(/[\\/]+/).filter(Boolean).at(-1) ?? '';

// A full path of one machine: it starts at a folder a Mac has at its root, or one machines have there (section 5), or
// at a drive letter. "GET /api/items" is not one.
export const HOST_ROOTS = new Set(['Applications', 'Library', 'System', 'Users', 'Volumes', 'bin', 'cores', 'dev', 'etc', 'home', 'mnt', 'nix', 'opt', 'private', 'root', 'sbin', 'srv', 'tmp', 'usr', 'var']);
export const HOST_PATH = /(^|[\s"'`=:(,[{<])(\/([\p{L}\p{N}_.@+-]+)(?:\/[\p{L}\p{N}_.@+~-]*)+|[A-Za-z]:\\(?:[\p{L}\p{N}_.@+-]+\\?)+)/gu;
const isHostPath = (full, first, isRoot) => full.includes('\\') || isRoot(first);

// Spellings that are always one machine's own, shared by the check-command detector (server/migrate.js) and the
// warning on a person's words (RegExp sources). A home folder as a shell or Windows names it, in any case: $HOME,
// ${HOME}, $env:USERPROFILE, %LOCALAPPDATA%. A Windows share: \\server\.
const anyCase = (word) => word.replace(/\p{L}/gu, (c) => `[${c.toUpperCase()}${c.toLowerCase()}]`);
const HOME_VARS = ['USERPROFILE', 'HOMEPATH', 'HOMEDRIVE', 'LOCALAPPDATA', 'APPDATA'].map(anyCase).join('|');
export const HOME_VAR = `\\$\\{?(?:${anyCase('env')}:)?(?:${anyCase('HOME')}|${HOME_VARS})\\b\\}?|%(?:${HOME_VARS})%`;
export const SHARE = '\\\\\\\\[\\p{L}\\p{N}_.$-]+\\\\';

// A full path in a person's words: from a host root (/Users/lane/app), a home folder (~/Documents/app, ~lane/x,
// $HOME/x, %APPDATA%\x), a drive letter, a share or a file:/// link. A folder name may hold spaces: a further word
// joins it after one space when it starts with a capital or a digit and the word before ends no sentence, so
// "/Users/lane/My Projects/app" is one path and "/Users/lane/app. Then", "/Users/lane/app and" or "/Users/lane/app I made"
// end at "app".
// ponytail: a lowercase word after a space ("my projects") ends the path; quotes as limits if people write those.
const W = '[\\p{L}\\p{N}_.@+~-]';
const PART = `${W}+(?:(?<!\\.) (?=[\\p{Lu}\\p{N}])(?!I(?!${W}))${W}+)*`;
const under = (sep) => `(?:${sep}${PART})+${sep}?`;
const WORDS_PATH = new RegExp(`(?<=^|[\\s"'\`=:(,[{<])(?:${[
  `\\/(${W}+)(?=\\/)${under('\\/')}`,
  `~(?:\\p{L}[\\p{L}\\p{N}_.-]*)?${under('\\/')}`,
  `[A-Za-z]:${under('[\\\\/]')}`,
  `${SHARE}${PART}(?:${under('\\\\')})?`,
  `file:\\/\\/${under('\\/')}`,
  `(?:${HOME_VAR})(?:${under('[\\\\/]')})?`,
].join('|')})`, 'gu');

/** The full machine paths a person's words name, whole and as written, without a sentence's last period. */
export const machinePathsIn = (text) => [...String(text ?? '').matchAll(WORDS_PATH)]
  .filter(([, root]) => root === undefined || HOST_ROOTS.has(root)).map(([full]) => full.replace(/(?<=[^/\\.])\.+$/u, ''));

/** The text with each full machine path replaced by `to(full, before)`; the rest is kept. */
export const replaceMachinePaths = (text, to, isRoot = (name) => HOST_ROOTS.has(name)) => text.replace(HOST_PATH, (all, before, full, first) => (
  isHostPath(full, first, isRoot) ? to(full, before) : all));

/** The folders as playout.json holds them: `folders`, else the one `repo` older projects name, else none. Labels may be empty. */
export function storedFolders(settings) {
  if (Array.isArray(settings?.folders)) {
    return settings.folders.map((f) => ({ label: String(f?.label ?? '').trim(), path: String(f?.path ?? '').trim() }));
  }
  if (typeof settings?.repo === 'string' && settings.repo.trim()) return [{ label: '', path: settings.repo.trim() }];
  return [];
}

/** Whether the settings name their folders the older way, as one "repo". */
export const usesRepo = (settings) => !Array.isArray(settings?.folders) && typeof settings?.repo === 'string' && Boolean(settings.repo.trim());

/** The label a folder goes by when it has none (older projects): the folder's own name. */
export function labelOf(folder, projectDir) {
  if (folder.label) return folder.label;
  const where = folder.path === '.' || folder.path === '' ? projectDir : folder.path;
  return lastName(where) || 'project folder';
}

/** Settings with these folders, written the current way: "repo" goes, "folders" holds them. */
export function withFolders(settings, folders) {
  const { repo: _, ...rest } = settings;
  return { ...rest, folders: folders.map(({ label, path }) => ({ label, path })) };
}

const isFull = (p) => /^[A-Za-z]:[\\/]/.test(p) || /^[\\/]{2}[^\\/]/.test(p) || p.startsWith('/');
/** One spelling for a path, to tell when two are the same folder. Windows paths compare without case. */
function samePathKey(p) {
  const forward = p.replaceAll('\\', '/').replace(/\/+$/, '') || '/';
  return /^[A-Za-z]:/.test(forward) ? forward.toLowerCase() : forward;
}

/**
 * What has to change before these folders can be saved, each { index, field: 'label'|'path'|null, text }.
 * `full`: every path must be a full path (a new project has no folder yet to start a short one from).
 * `detached`: labels of folders attached on another Mac, which may stay without a path until attached here.
 */
export function folderProblems(folders, { full = false, detached = [] } = {}) {
  const out = [];
  const list = Array.isArray(folders) ? folders : [];
  if (list.length > MAX_FOLDERS) out.push({ index: null, field: null, text: `A project takes up to ${MAX_FOLDERS} folders.` });
  const labels = new Map();
  const paths = new Map();
  list.forEach((folder, index) => {
    const n = index + 1;
    const label = String(folder?.label ?? '').trim();
    const where = String(folder?.path ?? '').trim();
    if (!label) out.push({ index, field: 'label', text: `Give folder ${n} a label, such as “web app” or “API”.` });
    else if (label.length > MAX_LABEL) out.push({ index, field: 'label', text: `The label “${label.slice(0, 20)}…” is longer than ${MAX_LABEL} characters.` });
    else if (BAD_LABEL.test(label)) out.push({ index, field: 'label', text: `The label “${label}” has a slash or a character that cannot be typed. Use words.` });
    else {
      const key = label.toLowerCase();
      if (labels.has(key)) out.push({ index, field: 'label', text: `Two folders are labeled “${label}”. Give each its own label.` });
      else labels.set(key, index);
    }
    if (!where && detached.includes(label)) return;
    if (!where) out.push({ index, field: 'path', text: `Say where folder ${n}${label ? ` (${label})` : ''} is.` });
    else if (full && !isFull(where)) out.push({ index, field: 'path', text: `“${where}” is not a full path. Start it with the drive, such as C:\\.` });
    else {
      const key = samePathKey(where);
      if (paths.has(key)) out.push({ index, field: 'path', text: `${label || `Folder ${n}`} is the same folder as ${list[paths.get(key)]?.label || `folder ${paths.get(key) + 1}`}. Attach each folder once.` });
      else paths.set(key, index);
    }
  });
  return out;
}
