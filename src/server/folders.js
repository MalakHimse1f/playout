// The project's code folders as agents and the server use them: where an agent starts, which other folders it
// may reach, what it is told about each, and what the server holds a new list of folders to.
import fs from 'node:fs';
import path from 'node:path';

import { folderProblems, storedFolders } from '../core/folders.js';
import { foldersFound, foldersOf, hasSources, repoFiles } from './store.js';
import { detachedFolders } from './migrate.js';

const TREE_LIMIT = 400;

const isFolder = (dir) => Boolean(fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory());
const same = (a, b) => path.relative(a, b) === '';
const inside = (child, parent) => {
  const rel = path.relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};

/**
 * Where an agent works: it starts in the first folder there is (with source files, when `sources`), and may
 * reach the others. Null when there is no such folder.
 * @returns {null|{ cwd: string, others: string[], folders: object[] }}
 */
export function workspace(project, { sources = false } = {}) {
  const found = foldersFound(project).filter((f) => !sources || hasSources(f.dir));
  if (!found.length) return null;
  return { cwd: found[0].dir, others: found.slice(1).map((f) => f.dir), folders: found };
}

/** One line for each folder an agent can reach: its label, where it is, and which one it starts in. */
export function folderLines(project, { sources = false } = {}) {
  const space = workspace(project, { sources });
  if (!space) return null;
  return space.folders.map((f, i) => `"${f.label}": ${f.dir}${i === 0 ? ' (your working directory)' : ''}`).join('\n');
}

/** The files of every folder with source files, under its label when there is more than one. */
export function folderTree(project) {
  const folders = foldersFound(project).filter((f) => hasSources(f.dir));
  if (!folders.length) return null;
  const many = folders.length > 1;
  const files = folders.flatMap((f) => [...repoFiles(f.dir)].map((file) => (many ? `${f.label}/${file}` : file)));
  const shown = files.slice(0, TREE_LIMIT);
  if (files.length > shown.length) shown.push(`and ${files.length - shown.length} more`);
  return (many ? `Each path starts with the label of its folder.\n` : '') + shown.join('\n');
}

/** Each folder's own AGENTS.md: [title, text]. */
export function folderRules(project) {
  const found = foldersFound(project).filter((f) => f.agentsMd);
  const many = (project.folders ?? []).length > 1;
  return found.map((f) => [many ? `Repo rules ("${f.label}" folder's AGENTS.md)` : "Repo rules (the repository's AGENTS.md)", f.agentsMd]);
}

/**
 * Why these settings' folders cannot be saved for the project at `root`, or null. Beyond the labels and paths
 * (core/folders.js): a full path that is not a folder, two paths that are one folder, a folder inside another.
 * `known`: folders the project has now, which may stay as they are even when they are missing.
 * @param {{ full?: boolean, mustExist?: boolean }} [options] `mustExist`: every folder must be there now
 */
export function settingsFolderProblem(root, settings, { known = [], full = false, mustExist = false } = {}) {
  if (settings.folders !== undefined && !Array.isArray(settings.folders)) return '"folders" is a list of { "label", "path" }';
  // A folder attached on another Mac has no path here until it is attached again.
  let detached = [];
  try { detached = detachedFolders(root, JSON.parse(fs.readFileSync(path.join(root, '.playout', 'playout.json'), 'utf8'))); } catch { /* a new project */ }
  const pathless = (f) => f.path === undefined && detached.includes(f.label);
  if (Array.isArray(settings.folders) && settings.folders.some((f) => f === null || typeof f !== 'object' || typeof f.label !== 'string' || (typeof f.path !== 'string' && !pathless(f)))) {
    return '"folders" is a list of { "label", "path" }';
  }
  const stored = storedFolders(settings);
  const first = folderProblems(Array.isArray(settings.folders) ? stored : [], { full, detached })[0];
  if (first) return first.text;
  const list = foldersOf(root, settings);
  const had = new Set(known.map((f) => path.resolve(root, f.path)));
  for (const f of list) {
    if ((mustExist || !had.has(f.dir)) && !isFolder(f.dir)) return `There is no folder ${f.dir} (${f.label}).`;
  }
  return overlapProblem(list, root);
}

/**
 * Why folders ([{ label, dir }], full paths) overlap, or null: two that are one folder, or one inside another. A
 * folder inside the primary (`primary`, the project folder) is allowed: it is stored relative to it (section 9).
 */
export function overlapProblem(list, primary) {
  const within = (child, parent) => inside(child, parent) && !(primary && same(parent, primary));
  for (const [i, a] of list.entries()) {
    for (const b of list.slice(i + 1)) {
      if (same(a.dir, b.dir)) return `${a.label} and ${b.label} are the same folder. Attach each folder once.`;
      if (within(b.dir, a.dir)) return `${b.label} is inside ${a.label}. Attach one or the other.`;
      if (within(a.dir, b.dir)) return `${a.label} is inside ${b.label}. Attach one or the other.`;
    }
  }
  return null;
}

/** The folder agents start in, checks run in, and commands see paths from: the first one there. */
export const workDir = (project) => workspace(project)?.cwd ?? project.repoDir ?? null;
