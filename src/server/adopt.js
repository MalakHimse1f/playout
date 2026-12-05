// Adopting existing folders into a project (PL-056), on the Mac that runs Playout. Desktop and phone call these
// routes and see one proposal: the Mac reads every folder without changing it, keeps the proposal and the owner's
// answers under $PLAYOUT_HOME (local-only, never in a folder), and writes only what the owner accepted.
//
// Consent, in order: each change of the structure plan on its own (Accept, Decline, Postpone); then, asked
// separately, whether to import items, and which; then Make these changes; then, separately, a recovery commit.
// Every write names the revision it was read at (docs/REPOSITORY-FORMAT.md section 6). Undo puts back every file this
// adoption made, moved or rewrote, unless it changed since: a newer file is never overwritten.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { lineDiff, planningKind, proposeAdoption } from '../core/adopt.js';
import { folderProblems } from '../core/folders.js';
import { PROJECT_GITATTRIBUTES, PROJECT_GITIGNORE, classifyProjectFile } from '../core/project-files.js';
import { overlapProblem } from './folders.js';
import { splitFolders } from './migrate.js';
import { revisionOf, writeRevised } from './repository.js';
import { StoreError, addProject, defaultSettings, isSource, playoutHome, projectId, readJson, repoFiles, withProjectLock, writeFileAtomic, writeJson } from './store.js';

const MAX_FILES = 4000; // planning and source files read in one folder
const MAX_LISTED = 60000; // files looked at in one folder
const DECISIONS = ['accept', 'decline', 'postpone'];

const fail = (status, message, fields) => { throw Object.assign(new StoreError(status, message), fields ? { fields } : {}); };
const home = () => path.join(playoutHome(), 'adoptions');
const docFile = (id) => path.join(home(), `${id}.json`);
const readFile = (id) => path.join(home(), `${id}.read.json`);
const ID = /^[a-f0-9]{16}$/;
const gitIn = (cwd, args, input) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'], input, timeout: 20_000, maxBuffer: 64 * 1024 * 1024 });

// ---------- reading, without changing anything ----------

const isGit = (dir) => { try { return gitIn(dir, ['rev-parse', '--is-inside-work-tree']).trim() === 'true'; } catch { return false; } };

/** A file's text and revision, or null text when its bytes are not UTF-8. Only read. */
function readBytes(file) {
  const bytes = fs.readFileSync(file);
  const text = bytes.toString('utf8');
  return { text: Buffer.from(text, 'utf8').equals(bytes) ? text : null, revision: revisionOf(bytes) };
}

/**
 * Everything a proposal needs from one folder, read only: its planning and source files, its BACKLOG.md, the IDs
 * its item folders and its backlog's Git history have used, and whether it is a Playout project or in Git.
 * Git is only asked (`rev-parse`, `log`), never told: these commands write nothing.
 */
export function scanFolder(label, dir) {
  const files = [];
  let listed = 0;
  for (const rel of repoFiles(dir)) {
    if (++listed > MAX_LISTED || files.length >= MAX_FILES) break;
    const kind = planningKind(rel, isSource);
    if (!kind) continue;
    const { text, revision } = readBytes(path.join(dir, rel));
    if (kind === 'source' && (text === null || !/\b(?:TODO|FIXME)\b/.test(text))) continue;
    files.push({ rel, kind, text, revision });
  }
  const backlogPath = path.join(dir, 'BACKLOG.md');
  const backlog = fs.existsSync(backlogPath) ? readBytes(backlogPath) : null;
  if (backlog && !files.some((f) => f.rel === 'BACKLOG.md')) files.unshift({ rel: 'BACKLOG.md', kind: 'planning', ...backlog });
  let workIds = [];
  try { workIds = fs.readdirSync(path.join(dir, 'work')).filter((n) => /^[A-Z][A-Z0-9]*-\d+$/.test(n)); } catch { /* no work folder */ }
  const git = isGit(dir);
  let historyIds = [];
  if (git && backlog) {
    try { historyIds = [...new Set([...gitIn(dir, ['log', '--all', '--format=', '-p', '--', 'BACKLOG.md']).matchAll(/\[([A-Z][A-Z0-9]*-\d+)\]\(work\//g)].map((m) => m[1]))]; } catch { /* no history */ }
  }
  return { label, dir, project: fs.existsSync(path.join(dir, '.playout', 'playout.json')), tracking: fs.existsSync(path.join(dir, '.playout', '.gitignore')), git, files, backlog: backlog && { text: backlog.text, revision: backlog.revision }, workIds, historyIds };
}

// ---------- the proposal, kept under $PLAYOUT_HOME ----------

function load(id) {
  if (!ID.test(id ?? '')) fail(404, 'There is no such adoption.');
  const doc = readJson(docFile(id), null);
  if (!doc) fail(404, 'There is no such adoption.');
  return doc;
}
const loadRead = (id) => readJson(readFile(id), { folders: [] });

/** Saves a changed proposal if it is still at `base`: a second device answering from an older view is refused. */
function save(doc, base, change) {
  const now = load(doc.id);
  if (base !== undefined && now.rev !== base) fail(409, 'This changed on another screen. Review the latest version.', { reason: 'stale', current: now.rev });
  const next = { ...now, ...change(now), rev: now.rev + 1, updated: new Date().toISOString() };
  writeJson(docFile(doc.id), next);
  return next;
}

/** What setting up the project would write in the primary folder: playout.json as it would be, and the other names. */
function projectPreview(doc, providers) {
  const main = doc.folders.find((f) => f.label === doc.primary);
  const folders = [main, ...doc.folders.filter((f) => f !== main)].map((f) => ({ label: f.label, path: path.resolve(f.path) === path.resolve(main.path) ? '.' : f.path }));
  const { settings, local } = splitFolders(path.resolve(main.path), defaultSettings({ name: doc.name, folders, providers }), {});
  return { 'playout.json': `${JSON.stringify(settings, null, 2)}\n`, 'PROJECT.md': null, 'AGENTS.md': null, 'settings-log.jsonl': null, ...(Object.keys(local).length ? { 'local.json': null } : {}) };
}

/** The plan as it stands for this proposal and its answers. */
function planOf(doc, read) {
  const folders = doc.folders.map((f) => read.folders.find((r) => r.label === f.label)).filter(Boolean);
  const plan = proposeAdoption({
    name: doc.name, primary: doc.primary, placement: doc.placement, prefix: doc.prefix, folders,
    projectFiles: doc.preview ?? {}, selected: doc.import.answer === 'yes' ? doc.import.selected : [], declined: doc.declined ?? [],
  });
  const main = folders.find((f) => f.label === doc.primary) ?? folders[0];
  // The files that tell Git what of .playout/ to track (section 5): offered with the project, written only on consent.
  const making = plan.changes.some((c) => c.id === 'project');
  if (main?.git && !main.tracking && (making || main.project)) {
    const at = plan.changes.findIndex((c) => c.id === 'project') + 1;
    plan.changes.splice(at, 0, { id: 'tracking', kind: 'create', label: main.label, rel: '.playout/.gitignore', files: ['.playout/.gitignore', '.playout/.gitattributes'], base: null, text: PROJECT_GITIGNORE, needs: making ? ['project'] : [], why: 'Tells Git to keep only the project files people share, and none of this Mac\'s own. Playout commits nothing by itself.' });
  }
  return plan;
}

const decisionOf = (doc, change) => (change.import && change.kind === 'create' ? 'accept' : doc.decisions[change.id] ?? null);

/** What every client shows: the proposal, each change with its answer, the import, and each round made. */
export function adoptionView(id) {
  const doc = load(id);
  const read = loadRead(id);
  const plan = planOf(doc, read);
  const changes = plan.changes.map((c) => ({
    ...c, decision: decisionOf(doc, c),
    ...(c.kind === 'rewrite' ? { diff: lineDiff(c.before, c.text) } : {}),
    before: undefined,
  }));
  const structure = changes.filter((c) => !c.import);
  return {
    id: doc.id, rev: doc.rev, name: doc.name, primary: doc.primary, placement: doc.placement, prefix: doc.prefix, created: doc.created, updated: doc.updated,
    folders: doc.folders.map((f) => ({ ...f, git: read.folders.find((r) => r.label === f.label)?.git ?? false, read: read.folders.find((r) => r.label === f.label)?.files.length ?? 0 })),
    readAt: read.at,
    backlogs: plan.backlogs,
    changes, files: plan.files, offered: plan.offered.map((o) => ({ ...o, selected: doc.import.selected.includes(o.key) })), excluded: plan.excluded,
    import: doc.import,
    // Open: the proposal is asked; closed after changes are made, until the owner asks again or undoes them.
    open: doc.open !== false,
    // The import question comes only once every change of the structure has an answer.
    structureAnswered: structure.every((c) => c.decision),
    rounds: doc.rounds.map(({ made, ...r }) => ({ ...r, made: made.map(({ before, ...m }) => m) })),
    project: doc.project ?? null,
  };
}

// ---------- starting, and answering ----------

/** Reads the folders (read only) and keeps a new proposal. `folders`: [{ label, path }], full paths. */
export function startAdoption({ name, folders, primary, placement = 'primary' }, providers = []) {
  if (typeof name !== 'string' || !name.trim() || name.length > 80) fail(400, 'Give the project a name of up to 80 characters.');
  if (!Array.isArray(folders) || !folders.length || folders.some((f) => !f || typeof f.label !== 'string' || typeof f.path !== 'string')) fail(400, 'Add at least one folder, each { "label", "path" } with a full path.');
  const list = folders.map((f) => ({ label: f.label.trim(), path: f.path.trim() }));
  const problem = folderProblems(list, { full: true })[0];
  if (problem) fail(400, problem.text, { index: problem.index, field: problem.field });
  for (const f of list) if (!fs.statSync(f.path, { throwIfNoEntry: false })?.isDirectory()) fail(400, `There is no folder ${f.path} (${f.label}).`, { folder: f.path, missing: true });
  const lead = list.find((f) => f.label === primary) ?? list[0];
  const overlap = overlapProblem(list.map((f) => ({ ...f, dir: path.resolve(f.path) })), path.resolve(lead.path));
  if (overlap) fail(400, overlap);
  if (!['primary', 'each'].includes(placement)) fail(400, 'Placement is "primary" (one backlog) or "each" (one in each repository).');
  const id = randomBytes(8).toString('hex');
  const read = { at: new Date().toISOString(), folders: list.map((f) => scanFolder(f.label, path.resolve(f.path))) };
  fs.mkdirSync(home(), { recursive: true });
  writeJson(readFile(id), read);
  const at = new Date().toISOString();
  const doc = { v: 1, id, rev: 1, created: at, updated: at, name: name.trim(), folders: list, primary: lead.label, placement, prefix: null, decisions: {}, import: { answer: null, selected: [] }, declined: [], rounds: [], project: null, open: true };
  doc.preview = projectPreview(doc, providers);
  writeJson(docFile(id), doc);
  return adoptionView(id);
}

/** The settings the proposal starts from: name, primary folder, placement, ID letters. Answers start over. */
export function changeSettings(id, base, { name, primary, placement, prefix } = {}, providers = []) {
  const doc = load(id);
  if (doc.rounds.some((r) => !r.undone)) fail(409, 'Changes were made already. Undo them to change these settings.');
  if (name !== undefined && (typeof name !== 'string' || !name.trim() || name.length > 80)) fail(400, 'Give the project a name of up to 80 characters.');
  if (primary !== undefined && !doc.folders.some((f) => f.label === primary)) fail(400, `There is no folder labeled "${primary}".`);
  if (placement !== undefined && !['primary', 'each'].includes(placement)) fail(400, 'Placement is "primary" or "each".');
  if (prefix !== undefined && prefix !== null && !/^[A-Z][A-Z0-9]{0,5}$/.test(prefix)) fail(400, 'ID letters are 1 to 6 capitals or digits, starting with a capital, such as HB.');
  save(doc, base, (now) => {
    const next = { ...now, ...(name !== undefined ? { name: name.trim() } : {}), ...(primary !== undefined ? { primary } : {}), ...(placement !== undefined ? { placement } : {}), ...(prefix !== undefined ? { prefix } : {}), decisions: {}, import: { ...now.import, selected: [] } };
    return { ...next, preview: projectPreview(next, providers) };
  });
  return adoptionView(id);
}

/** One answer per change: { [change id]: 'accept' | 'decline' | 'postpone' | null }. */
export function decide(id, base, choices) {
  const doc = load(id);
  if (!choices || typeof choices !== 'object' || Array.isArray(choices)) fail(400, 'Send { "choices": { "<change id>": "accept" | "decline" | "postpone" } }.');
  const plan = planOf(doc, loadRead(id));
  for (const [change, choice] of Object.entries(choices)) {
    const found = plan.changes.find((c) => c.id === change);
    if (!found) fail(400, `There is no change "${change}" in this proposal. Review the latest version.`);
    if (found.import && found.kind === 'create') fail(400, 'An imported item is chosen in the import preview.');
    if (choice !== null && !DECISIONS.includes(choice)) fail(400, 'An answer is accept, decline or postpone.');
  }
  save(doc, base, (now) => {
    const decisions = { ...now.decisions };
    for (const [change, choice] of Object.entries(choices)) if (choice === null) delete decisions[change]; else decisions[change] = choice;
    return { decisions };
  });
  return adoptionView(id);
}

/** The import question, asked on its own: { answer: 'yes' | 'no' | null, selected: [item keys] }. */
export function answerImport(id, base, { answer, selected } = {}) {
  const doc = load(id);
  if (answer !== undefined && ![null, 'yes', 'no'].includes(answer)) fail(400, 'The answer to importing is yes or no.');
  if (selected !== undefined && (!Array.isArray(selected) || selected.some((k) => typeof k !== 'string'))) fail(400, '"selected" is a list of item keys.');
  if (selected !== undefined) {
    const offered = new Set(planOf({ ...doc, import: { answer: 'yes', selected: [] } }, loadRead(id)).offered.map((o) => o.key));
    const unknown = selected.find((k) => !offered.has(k));
    if (unknown !== undefined) fail(400, `"${unknown}" is not an item offered for import. Review the latest version.`);
  }
  save(doc, base, (now) => ({ import: { answer: answer !== undefined ? answer : now.import.answer, selected: selected !== undefined ? [...new Set(selected)] : now.import.selected } }));
  return adoptionView(id);
}

// ---------- making the changes ----------

const rel = (dir, file) => path.relative(dir, file).split(path.sep).join('/');
const listFiles = (dir) => {
  const out = [];
  const walk = (at) => {
    for (const e of fs.readdirSync(at, { withFileTypes: true })) {
      const full = path.join(at, e.name);
      if (e.isDirectory()) walk(full); else if (e.isFile()) out.push(full);
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return out;
};

/** Makes each folder a file needs, and says which were made, deepest first, for Undo. */
function makeDirs(file) {
  const made = [];
  let at = path.dirname(file);
  while (!fs.existsSync(at)) { made.unshift(at); at = path.dirname(at); }
  for (const d of made) fs.mkdirSync(d);
  return made.reverse();
}

/** Which accepted changes can be made: each needs every change it names to be made too. */
function toMake(doc, plan) {
  const ok = new Set();
  const skipped = [];
  let grew = true;
  const wanted = plan.changes.filter((c) => decisionOf(doc, c) === 'accept');
  while (grew) {
    grew = false;
    for (const c of wanted) {
      if (ok.has(c.id) || !(c.needs ?? []).every((n) => ok.has(n))) continue;
      ok.add(c.id);
      grew = true;
    }
  }
  for (const c of wanted) {
    if (ok.has(c.id)) continue;
    const missing = (c.needs ?? []).filter((n) => !ok.has(n)).map((n) => plan.changes.find((x) => x.id === n)?.rel ?? n);
    skipped.push({ id: c.id, rel: c.rel, label: c.label, why: `Not made: it needs ${missing.join(', ')}, which you did not accept.` });
  }
  return { make: plan.changes.filter((c) => ok.has(c.id)), skipped };
}

/** A file that changed since it was read, or is in the way: why, or null. Nothing is written when there is one. */
function staleWhy(dirOf, change, make) {
  const file = path.join(dirOf(change.label), change.rel);
  // A file the same batch moves aside first is not in the way.
  if (change.kind === 'create' && make.some((m) => m.kind === 'move' && m.label === change.label && m.rel === change.rel)) return null;
  if (change.id === 'project') return fs.existsSync(path.join(file, 'playout.json')) ? `${change.label}: .playout/ is a Playout project now.` : null;
  if (change.kind === 'create') {
    for (const name of change.files ?? [change.rel]) if (fs.existsSync(path.join(dirOf(change.label), name))) return `${change.label}: ${name} is there now.`;
    if (change.import && fs.existsSync(path.dirname(file))) return `${change.label}: ${path.dirname(change.rel)}/ is there now.`;
    return null;
  }
  const now = fs.existsSync(file) ? revisionOf(fs.readFileSync(file)) : null;
  if (now !== change.base) return `${change.label}: ${change.rel} changed since Playout read it.`;
  if (change.kind === 'move' && fs.existsSync(path.join(dirOf(change.label), change.to))) return `${change.label}: ${change.to} is there now.`;
  return null;
}

/**
 * Makes the accepted changes: the project's own files first, then moves, then new files, then rewrites. Each step
 * is journaled with the revision it left; on any error the round is undone and nothing stays changed.
 */
export function applyAdoption(id, base, providers = []) {
  const doc = load(id);
  if (doc.rev !== base) fail(409, 'This changed on another screen. Review the latest version.', { reason: 'stale', current: doc.rev });
  const read = loadRead(id);
  const plan = planOf(doc, read);
  const dirOf = (label) => path.resolve(doc.folders.find((f) => f.label === label).path);
  const { make, skipped } = toMake(doc, plan);
  const stale = make.map((c) => staleWhy(dirOf, c, make)).filter(Boolean);
  if (stale.length) fail(409, `Files changed since Playout read them, so nothing was changed: ${stale.join(' ')} Read the folders again.`, { reason: 'stale-files', files: stale });

  const main = doc.folders.find((f) => f.label === doc.primary);
  const made = [];
  let project = doc.project;
  const round = { at: new Date().toISOString(), made, skipped, imported: [], commits: [] };
  try {
    const existing = read.folders.find((f) => f.label === main.label)?.project;
    if (!project && make.some((c) => c.id === 'project')) {
      const folders = [main, ...doc.folders.filter((f) => f !== main)].map((f) => ({ label: f.label, path: path.resolve(f.path) }));
      const dir = path.resolve(main.path);
      const dot = path.join(dir, '.playout');
      const before = new Set(listFiles(dot));
      const hadDot = fs.existsSync(dot);
      const added = addProject(dir, { name: doc.name, folders, providers });
      const files = listFiles(dot).filter((f) => !before.has(f)).map((f) => ({ rel: rel(added.dir, f), revision: revisionOf(fs.readFileSync(f)) }));
      project = { id: projectId(added.dir), dir: added.dir };
      made.push({ kind: 'project', label: main.label, dir: added.dir, files, createdDot: !hadDot });
    }
    // Without a project (its files declined or postponed) the adoption's own lock keeps two writers apart.
    const lockDir = project?.dir ?? (existing ? path.resolve(main.path) : path.join(home(), doc.id));
    if (make.length) {
      withProjectLock(lockDir, () => {
        const order = { move: 0, create: 1, rewrite: 2 };
        for (const c of [...make].filter((x) => x.id !== 'project').sort((a, b) => order[a.kind] - order[b.kind] || Number(Boolean(a.import)) - Number(Boolean(b.import)))) {
          const dir = dirOf(c.label);
          if (c.kind === 'move') {
            const from = path.join(dir, c.rel);
            const to = path.join(dir, c.to);
            const dirs = makeDirs(to);
            fs.renameSync(from, to);
            made.push({ kind: 'move', id: c.id, label: c.label, rel: c.rel, to: c.to, revision: c.base, dirs });
          } else if (c.kind === 'rewrite') {
            const before = fs.readFileSync(path.join(dir, c.rel));
            const { revision } = writeRevised(lockDir, path.join(dir, c.rel), c.base, c.text);
            made.push({ kind: 'rewrite', id: c.id, label: c.label, rel: c.rel, before: before.toString('base64'), base: c.base, revision });
          } else {
            const texts = c.id === 'tracking' ? [['.playout/.gitignore', PROJECT_GITIGNORE], ['.playout/.gitattributes', PROJECT_GITATTRIBUTES]] : [[c.rel, c.text]];
            for (const [name, text] of texts) {
              const file = path.join(dir, name);
              const dirs = makeDirs(file);
              const { revision } = writeRevised(lockDir, file, null, text);
              made.push({ kind: 'create', id: c.id, label: c.label, rel: name, revision, dirs });
            }
            if (c.import) round.imported.push({ key: c.key, label: c.label, id: c.rel.split('/')[1] });
          }
        }
      });
    }
  } catch (error) {
    undoMade(made.filter((m) => m.kind !== 'project').map((m) => ({ ...m, folderDir: dirOf(m.label) })));
    undoMade(made.filter((m) => m.kind === 'project'));
    throw error;
  }
  const postponed = plan.changes.filter((c) => !c.import && !decisionOf(doc, c)).map((c) => c.id);
  const offeredKeys = plan.offered.map((o) => o.key);
  save(doc, undefined, (now) => {
    const decisions = Object.fromEntries(Object.entries(now.decisions).filter(([k, v]) => v === 'decline' || (v === 'postpone' && !make.some((c) => c.id === k))));
    for (const k of postponed) decisions[k] = 'postpone';
    // Items offered and not selected after a yes were declined: offered again only if the owner asks.
    const declined = now.import.answer === 'yes' ? [...new Set([...now.declined, ...offeredKeys.filter((k) => !now.import.selected.includes(k))])] : now.declined;
    return { decisions, declined, import: { answer: now.import.answer === 'no' ? 'no' : null, selected: [] }, rounds: [...now.rounds, round], project, open: false };
  });
  // The folders as they are now: what was made shows as there, what was postponed is offered again.
  rereadFolders(id);
  return adoptionView(id);
}

/** Reads the folders again, read only, keeping the answers. */
function rereadFolders(id) {
  const doc = load(id);
  writeJson(readFile(id), { at: new Date().toISOString(), folders: doc.folders.map((f) => scanFolder(f.label, path.resolve(f.path))) });
}

/**
 * Puts back what one round made, newest first. A file that changed since is kept and listed: Undo never overwrites
 * a newer file. Returns [{ rel, label, why }] of what was kept.
 */
function undoMade(made) {
  const kept = [];
  for (const entry of [...made].reverse()) {
    try {
      if (entry.kind === 'project') {
        for (const f of entry.files) {
          const file = path.join(entry.dir, f.rel);
          const now = fs.existsSync(file) ? revisionOf(fs.readFileSync(file)) : null;
          if (now === f.revision) fs.rmSync(file);
          else if (now !== null && classifyProjectFile(f.rel.replace(/^\.playout\//, '')) !== 'local') kept.push({ label: entry.label, rel: f.rel, why: 'It changed since, so it was kept.' });
          else if (now !== null) fs.rmSync(file); // this Mac's own state, rebuilt when needed
        }
        const dot = path.join(entry.dir, '.playout');
        if (entry.createdDot) removeEmpty(dot, entry.dir);
        if (!fs.existsSync(path.join(dot, 'playout.json'))) unregister(entry.dir);
        continue;
      }
      const dir = entry.folderDir;
      if (entry.kind === 'create') {
        const file = path.join(dir, entry.rel);
        const now = fs.existsSync(file) ? revisionOf(fs.readFileSync(file)) : null;
        if (now === entry.revision) fs.rmSync(file);
        else if (now !== null) kept.push({ label: entry.label, rel: entry.rel, why: 'It changed since, so it was kept.' });
        for (const d of entry.dirs ?? []) removeEmpty(d, dir);
      } else if (entry.kind === 'rewrite') {
        const file = path.join(dir, entry.rel);
        const now = fs.existsSync(file) ? revisionOf(fs.readFileSync(file)) : null;
        if (now === entry.revision) writeFileAtomic(file, Buffer.from(entry.before, 'base64'));
        else kept.push({ label: entry.label, rel: entry.rel, why: 'It changed since, so the newer file was kept. The original is still saved by Playout.' });
      } else if (entry.kind === 'move') {
        const from = path.join(dir, entry.rel);
        const to = path.join(dir, entry.to);
        const now = fs.existsSync(to) ? revisionOf(fs.readFileSync(to)) : null;
        if (now === entry.revision && !fs.existsSync(from)) fs.renameSync(to, from);
        else kept.push({ label: entry.label, rel: entry.to, why: `It changed since, or ${entry.rel} is there again, so it was not moved back.` });
        for (const d of entry.dirs ?? []) removeEmpty(d, dir);
      }
    } catch (error) {
      kept.push({ label: entry.label, rel: entry.rel ?? '.playout/', why: `It could not be put back: ${error.message}` });
    }
  }
  return kept;
}

/** Removes `dir` and then each parent while they are empty, up to (not including) `stop`. */
function removeEmpty(dir, stop) {
  let at = dir;
  while (at.startsWith(stop + path.sep) && fs.existsSync(at) && !fs.readdirSync(at).length) {
    fs.rmdirSync(at);
    at = path.dirname(at);
  }
}

function unregister(dir) {
  const file = path.join(playoutHome(), 'projects.json');
  const registry = readJson(file, { projects: [] });
  const projects = registry.projects.filter((p) => path.resolve(p.dir) !== path.resolve(dir));
  if (projects.length !== registry.projects.length) writeJson(file, { ...registry, projects });
}

/** Undo all: every round not undone yet, newest first. */
export function undoAdoption(id, base) {
  const doc = load(id);
  if (doc.rev !== base) fail(409, 'This changed on another screen. Review the latest version.', { reason: 'stale', current: doc.rev });
  const open = doc.rounds.map((r, i) => ({ r, i })).filter(({ r }) => !r.undone).reverse();
  if (!open.length) fail(409, 'There is nothing to undo.');
  const kept = [];
  const dirOf = (label) => path.resolve(doc.folders.find((f) => f.label === label).path);
  const run = () => {
    for (const { r } of open) kept.push(...undoMade(r.made.filter((m) => m.kind !== 'project').map((m) => ({ ...m, folderDir: dirOf(m.label) }))));
  };
  const main = doc.folders.find((f) => f.label === doc.primary);
  const existing = fs.existsSync(path.join(main.path, '.playout', 'playout.json'));
  withProjectLock(doc.project?.dir ?? (existing ? path.resolve(main.path) : path.join(home(), doc.id)), run);
  // The project's own folder last, outside its lock: the lock file lives in it.
  for (const { r } of open) kept.push(...undoMade(r.made.filter((m) => m.kind === 'project')));
  const at = new Date().toISOString();
  save(doc, undefined, (now) => ({
    rounds: now.rounds.map((r, i) => (open.some((o) => o.i === i) ? { ...r, undone: at, kept } : r)),
    project: now.project && fs.existsSync(path.join(now.project.dir, '.playout', 'playout.json')) ? now.project : null,
    decisions: {}, import: { answer: null, selected: [] }, open: true,
  }));
  rereadFolders(id);
  return { ...adoptionView(id), kept };
}

/**
 * Reads the folders again (read only) and opens the proposal: 'read' keeps every answer, 'postponed' brings postponed
 * changes back unanswered, 'import' asks the import question again with every unstarted item offered.
 */
export function askAgain(id, base, what) {
  const doc = load(id);
  if (!['read', 'postponed', 'import'].includes(what)) fail(400, 'Ask again about "read", "postponed" or "import".');
  if (doc.rev !== base) fail(409, 'This changed on another screen. Review the latest version.', { reason: 'stale', current: doc.rev });
  rereadFolders(id);
  save(doc, base, (now) => ({
    open: true,
    ...(what === 'postponed' ? { decisions: Object.fromEntries(Object.entries(now.decisions).filter(([, v]) => v !== 'postpone')) } : {}),
    ...(what === 'import' ? { import: { answer: null, selected: [] }, declined: [] } : {}),
  }));
  return adoptionView(id);
}

// ---------- the recovery commit, only on its own consent ----------

/**
 * One commit in each Git folder of what the last round made, and nothing else: other changes in the folder stay as
 * they are, staged or not. Files Git ignores and this Mac's own files are left out and listed.
 */
export function commitAdoption(id, base, consent) {
  if (consent !== true) fail(400, 'Playout commits only when you ask: send { "consent": true }.');
  const doc = load(id);
  if (doc.rev !== base) fail(409, 'This changed on another screen. Review the latest version.', { reason: 'stale', current: doc.rev });
  const index = doc.rounds.findLastIndex((r) => !r.undone);
  if (index < 0) fail(409, 'There are no changes to commit.');
  const round = doc.rounds[index];
  if (round.commits.length) fail(409, 'These changes were committed already.');
  const byFolder = new Map();
  for (const m of round.made) {
    const label = m.label;
    const names = m.kind === 'project' ? m.files.map((f) => f.rel).filter((r) => ['canonical', 'tracked-output'].includes(classifyProjectFile(r.replace(/^\.playout\//, ''))))
      : m.kind === 'move' ? [m.rel, m.to] : [m.rel];
    byFolder.set(label, [...(byFolder.get(label) ?? []), ...names]);
  }
  const commits = [];
  for (const [label, names] of byFolder) {
    const dir = path.resolve(doc.folders.find((f) => f.label === label).path);
    if (!isGit(dir)) continue;
    const left = [];
    const paths = [];
    for (const name of names) {
      let ignored = false;
      try { gitIn(dir, ['check-ignore', '-q', '--', name]); ignored = true; } catch { /* not ignored */ }
      if (ignored) { left.push({ rel: name, why: 'Git ignores it here.' }); continue; }
      if (!fs.existsSync(path.join(dir, name))) {
        try { gitIn(dir, ['ls-files', '--error-unmatch', '--', name]); } catch { continue; }
      }
      paths.push(name);
    }
    if (!paths.length) { commits.push({ label, sha: null, files: [], left }); continue; }
    try {
      gitIn(dir, ['add', '-A', '--', ...paths]);
      gitIn(dir, ['commit', '-q', '-m', `Adopt ${doc.name} into Playout\n\nA recovery point the owner asked for. It holds only the files Playout made, moved or changed for the adoption.`, '--', ...paths]);
    } catch (error) {
      fail(409, `Git did not make the commit in "${label}": ${String(error.stderr || error.message).trim().split('\n')[0]}`);
    }
    commits.push({ label, sha: gitIn(dir, ['rev-parse', 'HEAD']).trim(), files: paths, left });
  }
  save(doc, undefined, (now) => ({ rounds: now.rounds.map((r, i) => (i === index ? { ...r, commits } : r)) }));
  return { ...adoptionView(id), commits };
}

// ---------- routes ----------

const providersOf = async (h) => (h.deps.detectProviders ?? (await import('./runner/index.js')).detectProviders)();

function told(h, view) {
  h.tell('adoption', { id: view.id, rev: view.rev });
  return view;
}

export const adoptHttpPackage = {
  name: 'adopt',
  routes: [
    { method: 'POST', path: '/api/adoptions', action: 'project.add', priority: 'before', handler: async (req, h) => told(h, startAdoption(req.body ?? {}, await providersOf(h))) },
    { method: 'GET', path: '/api/adoptions/:a', action: 'project.add', priority: 'before', handler: (req) => adoptionView(req.params.a) },
    { method: 'POST', path: '/api/adoptions/:a/settings', action: 'project.add', priority: 'before', handler: async (req, h) => told(h, changeSettings(req.params.a, req.body?.base, req.body ?? {}, await providersOf(h))) },
    { method: 'POST', path: '/api/adoptions/:a/decide', action: 'project.add', priority: 'before', handler: (req, h) => told(h, decide(req.params.a, req.body?.base, req.body?.choices)) },
    { method: 'POST', path: '/api/adoptions/:a/import', action: 'project.add', priority: 'before', handler: (req, h) => told(h, answerImport(req.params.a, req.body?.base, req.body ?? {})) },
    { method: 'POST', path: '/api/adoptions/:a/apply', action: 'project.add', priority: 'before', handler: async (req, h) => { const view = told(h, applyAdoption(req.params.a, req.body?.base, await providersOf(h))); h.tell('projects', {}); return view; } },
    { method: 'POST', path: '/api/adoptions/:a/commit', action: 'project.add', priority: 'before', handler: (req, h) => told(h, commitAdoption(req.params.a, req.body?.base, req.body?.consent)) },
    { method: 'POST', path: '/api/adoptions/:a/undo', action: 'project.add', priority: 'before', handler: (req, h) => { const view = told(h, undoAdoption(req.params.a, req.body?.base)); h.tell('projects', {}); return view; } },
    { method: 'POST', path: '/api/adoptions/:a/again', action: 'project.add', priority: 'before', handler: (req, h) => told(h, askAgain(req.params.a, req.body?.base, req.body?.what)) },
  ],
};
