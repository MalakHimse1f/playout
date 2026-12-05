// Live by default, on the server: every change to a project's files reaches the open pages by itself, whoever made
// it (this server, the command line in another process, an agent, a person in an editor, a file sync).
//
// One recursive file watcher per project's `.playout` folder and one on the list of projects. The system tells the
// watcher about changes, so it costs nothing while nothing changes. Changes that arrive together are told once.
// The standard and the events are in docs/ARCHITECTURE.md, "Live by default".

import fs from 'node:fs';
import path from 'node:path';

import { projectId, registerHttpPackage, unregisterHttpPackage } from './http.js';
import { fileRevision, listProjects, ownRevision, playoutHome, readProject, seenOutside } from './store.js';
import { lookForUpdates } from './updates.js';

const SETTLE_MS = 250;     // changes this close together are told once
const LONGEST_MS = 1000;   // however many keep coming, they are told at least this often
const RETRY_MS = 60_000;   // a folder that could not be watched is tried again
const RECENT_MS = 120_000; // who wrote the log's last line is named only if it was this recent
const ID = /^[a-z0-9][a-z0-9-]*$/;

// Written with every record, so a change to them alone is the record's: told only when the record changed.
const RECORD_FILES = new Set(['', 'record.json', 'log.jsonl', 'requests.json']);
// Kept for Playout's own bookkeeping: nothing on screen shows them.
const UNSEEN = new Set(['requests.json', 'audit-log.jsonl']);

/**
 * What a changed path inside `.playout` is about: { kind: 'feature', feature, file } | { kind: 'updates' } |
 * { kind: 'reports' } | { kind: 'project', file } | null (half-written files and bookkeeping).
 */
export function classify(name) {
  if (!name) return { kind: 'project', file: '' };
  const parts = String(name).split(/[\\/]+/).filter(Boolean);
  if (!parts.length) return { kind: 'project', file: '' };
  if (parts.some((p) => p.startsWith('.') || /\.(tmp|old)$/i.test(p))) return null;
  const [top, second] = parts;
  if (top === 'features') {
    if (!second) return { kind: 'project', file: 'features' };
    return ID.test(second) ? { kind: 'feature', feature: second, file: parts.slice(2).join('/') } : null;
  }
  if (top === 'updates') return { kind: 'updates' };
  if (top === 'reports') return { kind: 'reports' };
  if (parts.length === 1 && UNSEEN.has(top)) return null;
  return { kind: 'project', file: parts.join('/') };
}

/**
 * What a changed path in a code folder is about: { item: ID | null } for BACKLOG.md or a file under work/, or null.
 * `name` is from the folder for the backlog (`BACKLOG.md`) or from `work/` for an item's files.
 */
export function classifyRepo(name, { inWork = false } = {}) {
  if (!name) return inWork ? { item: null } : null;
  const parts = String(name).split(/[\\/]+/).filter(Boolean);
  if (parts.some((p) => p.startsWith('.') || /\.(tmp|old)$/i.test(p))) return null;
  if (!inWork) return parts.length === 1 && parts[0] === 'BACKLOG.md' ? { item: null } : null;
  return { item: /^[A-Z][A-Z0-9]*-\d+$/.test(parts[0]) ? parts[0] : null };
}

/** Who wrote the last line of a feature's log, when that was a moment ago. */
function recentBy(dir, feature, now = Date.now()) {
  let fd;
  try {
    fd = fs.openSync(path.join(dir, '.playout', 'features', feature, 'log.jsonl'), 'r');
    const size = fs.fstatSync(fd).size;
    const length = Math.min(size, 4096);
    const buffer = Buffer.alloc(length);
    fs.readSync(fd, buffer, 0, length, size - length);
    const line = buffer.toString('utf8').trim().split('\n').at(-1);
    const { by, at } = JSON.parse(line);
    if (!by || !(now - Date.parse(at) < RECENT_MS)) return undefined;
    if (by === 'playout') return undefined;
    return by === 'agent' ? 'An agent' : by;
  } catch {
    return undefined;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/**
 * Starts watching. `helpers` are the web server's package helpers (announce, tell, runningOf).
 * Returns { stop, flush } (flush tells what is waiting now: for tests).
 */
export function watchLive(helpers, { home = playoutHome(), settle = SETTLE_MS, retry = RETRY_MS, watch = fs.watch } = {}) {
  const watchers = new Map(); // project folder → fs.FSWatcher
  const repoWatchers = new Map(); // project folder → Map of watched path → fs.FSWatcher (BACKLOG.md and work/** of each code folder)
  const pending = new Map();  // project folder → { features: Map<id, Set<file>>, kinds: Set, first, timer }
  let wanted = [];            // the project folders listed last
  let homeWatcher = null;
  let listTimer = null;
  let stopped = false;

  const listed = () => {
    try { return listProjects().map((p) => p.dir).filter(Boolean); } catch { return []; }
  };

  function flush(dir) {
    const waiting = pending.get(dir);
    if (!waiting) return;
    pending.delete(dir);
    clearTimeout(waiting.timer);
    const project = projectId(dir);
    for (const [feature, files] of waiting.features) {
      // A job of this server tells its own changes when it ends; its writes in between are not news. A record.json or
      // log.jsonl this process did not write (an agent's edit, one by hand, an earlier line of the history changed
      // with the record as it was, a line just before one of the job's own) is told at once all the same.
      const outside = ['record.json', 'log.jsonl'].filter((name) => {
        const file = path.join(dir, '.playout', 'features', feature, name);
        return files.has(name) && (seenOutside(file) || fileRevision(file) !== ownRevision(file));
      }).length > 0;
      if (helpers.runningOf({ project, feature }).length && !outside) continue;
      try {
        // The log's last line names who changed it, when it was written with this change.
        const by = files.has('log.jsonl') ? recentBy(dir, feature) : undefined;
        helpers.announce(dir, project, feature, by, { force: outside || [...files].some((f) => !RECORD_FILES.has(f)) });
      } catch { /* a feature that cannot be read now is told with its next change */ }
    }
    for (const [repo, items] of waiting.backlog) {
      helpers.tell('backlog', { project, repo, items: [...items].filter(Boolean) }, { project, wide: true });
    }
    const what = [...waiting.kinds].filter((k) => k !== 'feature' && k !== 'updates' && k !== 'backlog');
    if (what.length) helpers.tell('project', { project, what }, { project, wide: true });
    if (waiting.kinds.has('updates') || waiting.kinds.has('feature')) lookForUpdates();
    tellProjects();
  }

  function noticed(dir, name, repo) {
    if (stopped) return;
    const about = repo ? { kind: 'backlog', ...repo } : classify(name);
    if (!about) return;
    let waiting = pending.get(dir);
    if (!waiting) pending.set(dir, (waiting = { features: new Map(), backlog: new Map(), kinds: new Set(), first: Date.now(), timer: null }));
    waiting.kinds.add(about.kind);
    if (about.kind === 'feature') {
      const files = waiting.features.get(about.feature) ?? new Set();
      files.add(about.file);
      waiting.features.set(about.feature, files);
    }
    if (about.kind === 'backlog') {
      const items = waiting.backlog.get(about.repo) ?? new Set();
      items.add(about.item);
      waiting.backlog.set(about.repo, items);
    }
    clearTimeout(waiting.timer);
    const wait = Math.max(0, Math.min(settle, waiting.first + LONGEST_MS - Date.now()));
    waiting.timer = setTimeout(() => flush(dir), wait);
    waiting.timer.unref?.();
  }

  function watchProject(dir) {
    if (watchers.has(dir)) return;
    try {
      const watcher = watch(path.join(dir, '.playout'), { recursive: true, persistent: false }, (_type, name) => {
        // A folder attached or detached (playout.json, or this Mac's local.json): its backlog is watched from now on.
        if (/^(?:playout|local)\.json$/.test(String(name ?? ''))) watchRepo(dir);
        noticed(dir, name);
      });
      watcher.on('error', () => {
        watcher.close();
        if (watchers.get(dir) === watcher) watchers.delete(dir);
      });
      watchers.set(dir, watcher);
    } catch {
      // not there yet, or not watchable now: tried again with the list
    }
  }

  // The repository's own files: each code folder's BACKLOG.md (its folder, not recursively) and everything under work/.
  function watchRepo(dir) {
    let folders;
    try {
      folders = readProject(dir).folders;
    } catch {
      return;
    }
    if (!folders.some((f) => f.dir === dir)) folders = [{ label: path.basename(dir), dir }, ...folders];
    const open = repoWatchers.get(dir) ?? new Map();
    repoWatchers.set(dir, open);
    const keep = new Set();
    const add = (where, recursive, onName) => {
      keep.add(where);
      if (open.has(where)) return;
      try {
        const watcher = watch(where, { recursive, persistent: false }, (_type, name) => onName(name));
        watcher.on('error', () => { watcher.close(); if (open.get(where) === watcher) open.delete(where); });
        open.set(where, watcher);
      } catch {
        // not there yet: tried again when its folder changes, or with the list
      }
    };
    for (const { label, dir: folder } of folders) {
      const work = path.join(folder, 'work');
      const inWork = (name) => {
        const about = classifyRepo(name, { inWork: true });
        if (about) noticed(dir, null, { repo: label, item: about.item });
      };
      add(folder, false, (name) => {
        if (name === 'work') add(work, true, inWork);
        const about = classifyRepo(name);
        if (about) noticed(dir, null, { repo: label, item: null });
      });
      add(work, true, inWork);
    }
    // A folder that is no longer attached is no longer watched.
    for (const [where, watcher] of open) {
      if (keep.has(where)) continue;
      watcher.close();
      open.delete(where);
    }
  }

  function syncProjects() {
    wanted = listed();
    for (const dir of wanted) {
      watchProject(dir);
      watchRepo(dir);
    }
    for (const [dir, watcher] of watchers) {
      if (wanted.includes(dir)) continue;
      watcher.close();
      watchers.delete(dir);
    }
    for (const [dir, open] of repoWatchers) {
      if (wanted.includes(dir)) continue;
      for (const watcher of open.values()) watcher.close();
      repoWatchers.delete(dir);
    }
  }

  // The home page lists every project with its features, so any change there is told to it, once a second at most.
  function tellProjects() {
    if (listTimer || stopped) return;
    listTimer = setTimeout(() => { listTimer = null; if (!stopped) helpers.tell('projects', {}, {}); }, settle);
    listTimer.unref?.();
  }

  function watchHome() {
    if (homeWatcher) return;
    try {
      homeWatcher = watch(home, { persistent: false }, (_type, name) => {
        if (name && !/^projects\.json$/i.test(name)) return;
        syncProjects();
        tellProjects();
      });
      homeWatcher.on('error', () => { homeWatcher?.close(); homeWatcher = null; });
    } catch {
      homeWatcher = null;
    }
  }

  watchHome();
  syncProjects();
  // Only folders that could not be watched are tried again; while all are watched this does nothing.
  const again = setInterval(() => {
    if (!homeWatcher) watchHome();
    if (!homeWatcher || wanted.some((dir) => !watchers.has(dir))) syncProjects();
  }, retry);
  again.unref?.();

  return {
    flush: () => [...pending.keys()].forEach(flush),
    watching: () => [...watchers.keys()],
    stop() {
      stopped = true;
      clearInterval(again);
      clearTimeout(listTimer);
      for (const waiting of pending.values()) clearTimeout(waiting.timer);
      pending.clear();
      homeWatcher?.close();
      for (const watcher of watchers.values()) watcher.close();
      watchers.clear();
      for (const open of repoWatchers.values()) for (const watcher of open.values()) watcher.close();
      repoWatchers.clear();
    },
  };
}

const running = new Map(); // a server's helpers → its watcher

export const liveHttpPackage = {
  name: 'live',
  startMonitors(_projects, helpers) {
    running.get(helpers)?.stop();
    running.set(helpers, watchLive(helpers));
  },
  stopMonitors(helpers) {
    // Called without helpers by an older caller: stop them all.
    for (const [key, watcher] of running) {
      if (helpers && key !== helpers) continue;
      watcher.stop();
      running.delete(key);
    }
  },
};

export function registerLiveServer() {
  registerHttpPackage(liveHttpPackage);
}

export function unregisterLiveServer() {
  unregisterHttpPackage(liveHttpPackage.name);
}
