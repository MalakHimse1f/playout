// Every registered project's backlog for the phone app and agents (PL-051, docs/BACKLOG-API.md): the list of
// projects with each backlog's counts, and an item's wireframe, current screen and images served so that no
// script in them runs. Reading one backlog, one item and answering a decision are repository.js's routes; live
// changes are the `backlog` events of /api/events (live.js).
import fs from 'node:fs';
import path from 'node:path';

import { ITEM_FILE, backlogFolder, readBacklog } from './repository.js';
import { projectId, registerHttpPackage, unregisterHttpPackage } from './http.js';
import { listProjects, readProject } from './store.js';

const ITEM_ID = /^[A-Z][A-Z0-9]*-\d+$/;

// No script runs and nothing is fetched from another site. Same origin is kept (no scripts can use it) so a page's
// images and styles load with the visitor's session.
export const ITEM_FILE_POLICY = "sandbox allow-same-origin; default-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; base-uri 'none'; form-action 'none'";

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.woff': 'font/woff', '.woff2': 'font/woff2',
};

/** One backlog's counts: { items, statuses: { [status]: n }, openDecisions, warnings: n }. */
function countsOf(backlog) {
  const statuses = {};
  let openDecisions = 0;
  let warnings = backlog.problems.length;
  for (const row of backlog.rows) {
    statuses[row.status] = (statuses[row.status] ?? 0) + 1;
    openDecisions += row.decisions.filter((d) => d.outcome === 'open').length;
    warnings += row.problems.length + row.decisions.reduce((n, d) => n + d.problems.length, 0);
  }
  return { items: backlog.rows.length, statuses, openDecisions, warnings };
}

/**
 * Every registered project, each with the backlogs of its folders that have a BACKLOG.md:
 * { projects: [{ id, name, backlogs: [{ repo, revision, readOnly, counts, problems }], problems }] }.
 * A project or backlog that cannot be read is listed with its problem; the list never fails because of one.
 */
export function listBacklogs() {
  const projects = [];
  for (const { dir } of listProjects()) {
    if (!dir) continue;
    const entry = { id: projectId(dir), name: path.basename(dir), backlogs: [], problems: [] };
    projects.push(entry);
    let project;
    try { project = readProject(dir); } catch (error) { entry.problems.push(`The project cannot be read: ${error.message}`); continue; }
    entry.name = project.name || entry.name;
    const primary = backlogFolder(project).label;
    const labels = [primary, ...project.folders.map((f) => f.label).filter((label) => label && label !== primary)];
    for (const repo of labels) {
      try {
        const backlog = readBacklog(dir, repo);
        if (backlog.missing) continue;
        entry.backlogs.push({ repo: backlog.repo, revision: backlog.revision, readOnly: backlog.readOnly, counts: countsOf(backlog), problems: backlog.problems });
      } catch (error) {
        entry.problems.push(`The backlog of "${repo}" cannot be read: ${error.message}`);
      }
    }
  }
  return { projects };
}

/** Sends one file of an item's folder, or answers 404. Only pages, styles, images and fonts, never a script. */
function sendItemFile(dir, repo, id, rest, res, h) {
  const folder = backlogFolder(readProject(dir), repo);
  const nothing = () => h.missing('There is no such file in this item.');
  if (!ITEM_ID.test(id) || !rest.length || rest.some((s) => !s || s.startsWith('.')) || !ITEM_FILE.test(rest.at(-1))) throw nothing();
  const base = path.join(folder.dir, 'work', id);
  let file;
  try {
    // A link that leads out of the item's folder is never followed.
    const root = fs.realpathSync(base);
    file = fs.realpathSync(path.join(base, ...rest));
    if (!file.startsWith(root + path.sep) || !fs.statSync(file).isFile()) throw nothing();
  } catch (error) {
    if (error instanceof h.HttpError) throw error;
    throw nothing();
  }
  const data = fs.readFileSync(file);
  res.writeHead(200, {
    'content-type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
    'content-length': data.length,
    'cache-control': 'no-cache',
    'content-security-policy': ITEM_FILE_POLICY,
  });
  res.end(data);
}

export const backlogsHttpPackage = {
  name: 'backlogs',
  routes: [
    { method: 'GET', path: '/api/backlogs', action: 'read', priority: 'before', handler: () => listBacklogs() },
    {
      // The folder's label is in the path, so a page's relative links (kit/devices.css, shots/home.png) keep it.
      method: 'GET', path: '/api/projects/:p/item-files/:repo/:id/*', action: 'read', priority: 'before',
      handler: (req, h) => sendItemFile(h.projectDirOf(req.params.p), req.params.repo, req.params.id, req.rest, req.res, h),
    },
  ],
};

export function registerBacklogsServer() {
  registerHttpPackage(backlogsHttpPackage);
}

export function unregisterBacklogsServer() {
  unregisterHttpPackage(backlogsHttpPackage.name);
}
