// What a person who is not the owner is told of this machine's folders: their names, never where they are.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { MASKED_SOURCE } from '../core/autopilot.js';
import { privateSource } from './migrate.js';
import { listProjects, playoutHome, readProject } from './store.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const AS_ONE = process.platform === 'win32'; // where two spellings that differ in case are one folder

const literal = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const key = (text) => (AS_ONE ? text.toLowerCase() : text);

/** The ways a folder gets written: as this system does, with forward slashes, in a file URL, by Git Bash, inside JSON. */
function spellings(folder) {
  const forward = folder.replaceAll('\\', '/');
  const bash = forward.replace(/^([A-Za-z]):/, (_, drive) => `/${drive.toLowerCase()}`);
  return [folder, forward, encodeURI(forward), bash, folder.replaceAll('\\', '\\\\')];
}

/** A function that puts a folder's name wherever a text says where one of `folders` ([folder, name?]) is. */
export function maskFolders(folders) {
  const names = new Map();
  for (const [folder, name] of folders) {
    const full = path.resolve(folder);
    if (full === path.parse(full).root) continue;
    for (const written of spellings(full)) if (!names.has(key(written))) names.set(key(written), name ?? path.basename(full));
  }
  if (!names.size) return (text) => text;
  const longest = [...names.keys()].sort((a, b) => b.length - a.length);
  const pattern = new RegExp(longest.map(literal).join('|'), AS_ONE ? 'gi' : 'g');
  return (text) => text.replace(pattern, (found) => names.get(key(found)));
}

/** The folders a reply could mention: every project and its code folders, Playout's own two, and the home folder. */
export function machineFolders() {
  const folders = [[ROOT], [playoutHome()], [os.homedir(), '~']];
  for (const { dir } of listProjects()) {
    folders.push([dir]);
    try {
      for (const folder of readProject(dir).folders) folders.push([folder.dir]);
    } catch {
      // a project that cannot be read still has its folder
    }
  }
  return maskFolders(folders);
}

/**
 * A message as a person is told it about one folder (PL-210): every path inside `folder` named relative to it with
 * forward slashes (a disk error's "open 'C:\…\concepts\1\.next\spec.md'" says ".next/spec.md"), and this machine's
 * other folders by their names (machineFolders).
 */
export function relativeTo(folder, text) {
  const own = [path.resolve(folder)];
  try { own.push(fs.realpathSync(folder), fs.realpathSync.native(folder)); } catch { /* not there: as given */ }
  const written = [...new Set(own.flatMap(spellings))].sort((a, b) => b.length - a.length);
  const pattern = new RegExp(`(?:${written.map(literal).join('|')})(?:(?:\\\\{1,2}|/)([^'"\\s]*))?(?=['"\\s]|$)`, AS_ONE ? 'gi' : 'g');
  return machineFolders()(String(text).replace(pattern, (_, rest) => (rest ? rest.replace(/\\{1,2}/g, '/') : '.')));
}

/** A value as JSON for a visitor. A `repo`, `dir` or `path` that is a full or "../" path is cut to its name however it is written. */
export function visitorJson(value, mask = machineFolders()) {
  return JSON.stringify(value, function visitor(name, v) {
    if (typeof v !== 'string') return v;
    // An autopilot tool's path, command or URL that is the owner's own or holds a key (PL-183): not shown at all.
    if (name === 'source' && typeof this?.kind === 'string' && typeof this.id === 'string' && this.id.startsWith('custom-') && privateSource(v)) return MASKED_SOURCE;
    // A folder beside the project ("../habits-api") is told by its name too.
    return (name === 'repo' || name === 'dir' || name === 'path') && (path.isAbsolute(v) || /^\.\.[\\/]/.test(v)) ? path.basename(v) : mask(v);
  });
}
