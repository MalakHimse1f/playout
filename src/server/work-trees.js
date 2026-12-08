// Every build works in its own Git work tree and branch (PL-047), made the way builds from the phone make theirs
// (backlog-builds.js, PL-054). A feature keeps its work tree from its first build until it is merged, so its later
// builds, the review and the fix rounds all see the same work. The person's folder, branch, files and uncommitted
// changes are never touched by a build. Once the review finds the slice matches the spec, the person can copy
// instructions for another harness, or merge it back: into the branch the folder was on when the build started, or
// the project's "merge_target".
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { CHECK_TIMEOUT_MS, runCommand } from './command.js';
import { repoTop, unfinished } from './repo-guard.js';
import { featureDir, foldersFound, localDir, localFeatureDir, projectId, readJson, readProject, readText, treesHome, withProjectLock, writeJson } from './store.js';

export { treesHome };

const AUTHOR = { GIT_AUTHOR_NAME: 'Playout', GIT_AUTHOR_EMAIL: 'playout@localhost', GIT_COMMITTER_NAME: 'Playout', GIT_COMMITTER_EMAIL: 'playout@localhost' };

// ponytail: git runs synchronously, as in backlog-builds.js; move to execFile if a large repository makes a work tree slow.
const git = (cwd, args, env = {}) => execFileSync('git', ['-c', 'core.quotepath=false', ...args], {
  cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env },
}).trim();
const tryGit = (cwd, ...args) => { try { return git(cwd, args); } catch { return null; } };
const real = (dir) => { try { return fs.realpathSync.native(dir); } catch { return path.resolve(dir); } };
const within = (child, parent) => {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};
// Git's first line in words for the page: without its "fatal:" label, and with each local path cut to its last part
// (PL-152).
const lastPart = (p) => p.split(/[\\/]/).filter(Boolean).pop() ?? '';
const why = (error) => (String(error.stderr || error.message).trim().split('\n').find(Boolean) ?? 'git refused')
  .replace(/^(?:fatal|error): /i, '')
  .replace(/'((?:[A-Za-z]:)?[\\/][^']*)'/g, (_, p) => `'${lastPart(p)}'`) // quoted, spaces and all
  .replace(/(?:[A-Za-z]:[\\/]|(?<![\w.~'-])\/)[^\s'"]*/g, lastPart);

export const stampOf = (date = new Date()) => date.toISOString().replace(/\D/g, '').slice(0, 14);

/** A new branch at `base`, checked out in its own work tree at `tree`. Every build makes its work tree with this. */
export function addWorkTree(repoDir, { branch, tree, base }) {
  fs.mkdirSync(path.dirname(tree), { recursive: true });
  git(repoDir, ['worktree', 'add', '-q', '-b', branch, tree, base]);
}

/** The top of the folder's own repository as repo-guard.js decides it (a monorepo's too, PL-305), or null. */
function ownTop(dir, projectDir) {
  try { return repoTop(dir, projectDir); } catch { return null; } // a repository git refuses: the build's guard says so
}

/**
 * Where a work tree's record is kept: a feature's beside its outputs, a phone build's (PL-096) under its run id, so the
 * phone build merges back through the same readSpace, markReviewed and mergeSpace. A feature id never has a colon.
 */
const spaceFile = (projectDir, key) => {
  const run = /^build:(\d{14}-\d+)$/.exec(key)?.[1];
  return run ? path.join(localDir(projectDir), 'builds', run, 'work-tree.json') : path.join(localFeatureDir(projectDir, key), 'work-tree.json');
};

/** The key a phone build's work tree is kept by, in place of a feature id. */
export const runSpace = (runId) => `build:${runId}`;

/** Records a work tree Playout made outside a feature build (a phone build, PL-096), as openSpace records its own. */
export const recordSpace = (projectDir, key, space) => writeJson(spaceFile(projectDir, key), space);

/** The feature's work tree as Playout recorded it, parts removed by hand or not, or null. */
function recorded(projectDir, featureId) {
  try {
    const space = readJson(spaceFile(projectDir, featureId), null);
    return space?.parts?.length ? space : null;
  } catch { return null; }
}

const gone = (p) => !fs.existsSync(p.tree);
// A part merged before a later one failed (PL-095) whose work tree was removed since: its target has its commit, so
// nothing of it is lost and nothing is left to do there (PL-152). The merge, the review's look and the page skip it.
const finished = (p) => Boolean(p.merged) && gone(p);
// A part removed outside Playout before it merged.
const lost = (p) => gone(p) && !p.merged;

/**
 * The feature's work tree while it is there, or null. One with a part removed outside Playout before it merged ends
 * it: the next build removes the rest and its branch (PL-093), then makes a new one.
 */
export function readSpace(projectDir, featureId) {
  const space = recorded(projectDir, featureId);
  return space && !space.parts.some(lost) ? space : null;
}

/** The feature's work tree as recorded when a part of it was removed outside Playout, so Review can offer the discard. */
export function removedSpace(projectDir, featureId) {
  const space = recorded(projectDir, featureId);
  return space?.parts.some(lost) ? space : null;
}

// ---------- what is running in a work tree (PL-151) ----------

// One registry for every process that builds or reviews in a feature's work tree, the web app's jobs and
// `playout build` or `playout review` from the command line alike: a file per run beside the work tree's record,
// named by its process id. A discard or a merge from any of them reads it first. A file whose process is gone (one
// that was killed) is stale and ignored. So is one its run has not touched for STALE_MS: Windows soon hands a dead
// process's id to a new process, so a killed run's file could otherwise block the discard for as long as that
// unrelated process lives.
const BEAT_MS = 30_000; // how often a run touches its file
const STALE_MS = 10 * 60_000; // well beyond any pause of a live run's event loop
const holdsDir = (projectDir, key) => path.join(path.dirname(spaceFile(projectDir, key)), 'running');

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM'; // there, but someone else's
  }
};

/**
 * Marks the feature's work tree in use by this process until `release()`: `what` names the run in a refusal. The
 * file is touched every `beat` ms while the run goes on.
 * @returns {{ token: string, release: () => void }}
 */
export function holdSpace(projectDir, key, what, { beat = BEAT_MS } = {}) {
  const dir = holdsDir(projectDir, key);
  fs.mkdirSync(dir, { recursive: true });
  const token = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const file = path.join(dir, `${token}.json`);
  const body = JSON.stringify({ what, since: new Date().toISOString() });
  fs.writeFileSync(file, body);
  // A sign of life while the run goes on; written again if a discard took it for stale after a long pause.
  const timer = setInterval(() => {
    const now = new Date();
    try { fs.utimesSync(file, now, now); } catch {
      try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, body); } catch { /* tried again at the next beat */ }
    }
  }, beat);
  timer.unref();
  return { token, release: () => { clearInterval(timer); fs.rmSync(file, { force: true }); } };
}

/** What is running in the feature's work tree from a live process, apart from the hold `mine`: `[{ what, since }]`. */
function spaceHolders(projectDir, key, mine = null) {
  let names;
  try { names = fs.readdirSync(holdsDir(projectDir, key)); } catch { return []; }
  const held = [];
  for (const name of names) {
    const token = name.replace(/\.json$/, '');
    const pid = Number(token.split('-')[0]);
    if (token === mine || !Number.isInteger(pid)) continue;
    let touched;
    try { touched = fs.statSync(path.join(holdsDir(projectDir, key), name)).mtimeMs; } catch { continue; } // released meanwhile
    if (!alive(pid) || Date.now() - touched > STALE_MS) {
      fs.rmSync(path.join(holdsDir(projectDir, key), name), { force: true });
      continue;
    }
    let about = {};
    try { about = readJson(path.join(holdsDir(projectDir, key), name), {}) ?? {}; } catch { /* half written: still running */ }
    held.push({ what: typeof about.what === 'string' ? about.what : 'A build', since: about.since ?? null });
  }
  return held;
}

/** Refuses (409) while another run is in the work tree, so nothing is removed or merged under it. */
function assertIdle(projectDir, key, mine, nothing) {
  const [run] = spaceHolders(projectDir, key, mine);
  if (run) throw refused(`${run.what} is running in this feature's work tree. ${nothing} Wait for it to end, then try again.`);
}

/**
 * The project as the feature's builds see it. A folder is mapped by its repository, not its label, so a renamed or
 * repointed folder still lands in the work tree. A folder under git whose repository has no work tree yet is left
 * out (openSpace adds one before a build): it never falls back to the person's own folder.
 */
export function onSpace(project, space) {
  if (!space) return project;
  const folders = (project.folders ?? []).map((f) => {
    const top = ownTop(f.dir, project.dir);
    if (!top) return f; // not under git: built where it is, as before
    const part = space.parts.find((p) => p.top === top);
    if (!part) return { ...f, dir: null, agentsMd: null, notInTree: true };
    const dir = path.join(part.tree, path.relative(top, real(f.dir)));
    return { ...f, dir, agentsMd: readText(path.join(dir, 'AGENTS.md')) };
  });
  return { ...project, folders, repoDir: folders[0]?.dir ?? null, repoAgentsMd: folders[0]?.agentsMd ?? null };
}

/**
 * Before a build: the feature's work tree, made from each repository's last commit when there is none yet. A
 * repository attached since the last build gets its own work tree on the same branch. `ctx.project` then names the
 * work tree's folders. A folder not under git is built in where it is, as before.
 * @returns {object|null} the space, or null when no folder is under git
 */
export async function openSpace(ctx, now = new Date()) {
  const home = { ...ctx.project, folders: readProject(ctx.projectDir).folders };
  sweepGone(ctx.projectDir);
  // A build needs every part: with one removed outside Playout, merged or not, the build starts a new work tree.
  const kept = recorded(ctx.projectDir, ctx.featureId);
  const had = kept?.parts.some(gone) ? null : kept;
  if (!had && kept) {
    // A part was removed outside Playout: the new work tree replaces the whole old one, so its other parts and its
    // branch go first rather than stay forever.
    try {
      discardSpace(ctx.projectDir, ctx.featureId, { mine: ctx.spaceHold });
    } catch (error) {
      throw new Error(`Part of this feature's work tree was removed outside Playout, and the rest could not be cleared: ${error.message}`);
    }
  }
  const space = spaceFor(ctx, home, had, now);
  if (!space) return null;
  ctx.project = { ...onSpace(home, space), settings: ctx.project.settings };
  const from = space.parts.map((p) => `${p.from ?? 'a detached HEAD'} at ${p.base.slice(0, 7)}`).join(' and ');
  const labels = space.parts.flatMap((p) => p.labels);
  const bare = labels.some((label) => setupCommand(home, label)) ? '' : `. ${NO_SETUP}`;
  ctx.onEvent?.({ type: 'note', stage: 'build', text: `Playout builds in its own work tree on ${space.branch}, from ${from}. Your branch and files are not touched${bare}` });
  // Each folder's setup command runs once per work tree, and again when the command changes or last failed.
  for (const part of space.parts) {
    for (const label of part.labels) {
      const command = setupCommand(home, label);
      if (!command || part.setUp?.[label] === command) continue;
      const owner = home.folders.find((f) => f.label === label).dir;
      const dir = ctx.project.folders.find((f) => f.label === label).dir;
      const text = await runSetup(home, { command, label, owner, dir, signal: ctx.signal });
      part.setUp = { ...part.setUp, [label]: command };
      writeJson(spaceFile(ctx.projectDir, ctx.featureId), space);
      ctx.onEvent?.({ type: 'note', stage: 'build', text });
    }
  }
  return space;
}

/** What a build's note says when its folder has no setup command (PL-092), in feature and phone builds alike. */
export const NO_SETUP = 'Files git ignores, such as node_modules or .env, are not in the work tree: name a setup command in Checks if the checks need them';

/**
 * A folder's own check command `name` (setup, build or test): "checks.<name>" for the first folder,
 * "checks.folders.<label>.<name>" for another, or null.
 */
export function folderCommand(project, label, name) {
  const checks = project.settings?.checks ?? {};
  const command = label === foldersFound(project)[0]?.label ? checks[name] : checks.folders?.[label]?.[name];
  return typeof command === 'string' && command.trim() ? command.trim() : null;
}

/**
 * A folder's setup command (PL-092), or null. A new work tree has none of the files git ignores (node_modules, .env);
 * the owner's command prepares them.
 */
export const setupCommand = (project, label) => folderCommand(project, label, 'setup');

/**
 * Runs a setup command in the folder's work tree, with PLAYOUT_OWNER_DIR set to the owner's folder so that a script
 * can link or copy what it needs from there. Nothing is linked or copied by Playout itself.
 * @returns {Promise<string>} the note that says what was done; throws when the command fails
 */
export async function runSetup(project, { command, label, owner, dir, signal }) {
  const result = await runCommand(command, { projectDir: project.dir, cwd: dir, timeoutMs: project.settings?.checks?.timeout_ms ?? CHECK_TIMEOUT_MS, signal, env: { PLAYOUT_OWNER_DIR: owner } });
  if (!result.ok) {
    const last = result.output.trim().split('\n').at(-1);
    const how = result.timed_out ? 'timed out' : `failed${result.code === null ? '' : ` (exit ${result.code})`}`;
    throw new Error(`The work tree's setup for ${label} ${how}: ${command}${last ? `. ${last}` : ''}`);
  }
  return `Playout set up the work tree for ${label}: ran ${command} in ${(result.ms / 1000).toFixed(1)} s`;
}

/** `had`, with a work tree for every repository of the project's folders, saved; or a new one; or null. */
function spaceFor(ctx, project, had, now) {
  const stamp = had ? had.branch.slice(had.branch.lastIndexOf('-') + 1) : stampOf(now);
  const branch = had?.branch ?? `playout/${ctx.featureId}-${stamp}`;
  const parts = (had?.parts ?? []).map((p) => ({ ...p, labels: [] }));
  const made = [];
  try {
    for (const f of foldersFound(project)) {
      const top = ownTop(f.dir, ctx.projectDir);
      if (!top) continue;
      let part = parts.find((p) => p.top === top);
      if (!part) {
        const base = tryGit(top, 'rev-parse', '--verify', '-q', 'HEAD^{commit}');
        if (!base) continue; // no commit yet: the build's own check says so
        const treeAt = (k) => path.join(treesHome(), projectId(ctx.projectDir), `${ctx.featureId}-${stamp}${k > 1 ? `-${k}` : ''}`);
        let n = parts.length + 1;
        while (fs.existsSync(treeAt(n)) || parts.some((p) => p.tree === treeAt(n))) n++;
        const tree = treeAt(n);
        addWorkTree(top, { branch, tree, base });
        part = { labels: [], top, tree, base, from: tryGit(top, 'symbolic-ref', '-q', '--short', 'HEAD') };
        parts.push(part);
        made.push(part);
      }
      part.labels.push(f.label);
    }
  } catch (error) {
    for (const p of made) removeTree(p, branch);
    throw new Error(`The build's work tree could not be made: ${why(error)}`);
  }
  if (!parts.length) return null;
  const space = { branch, at: had?.at ?? now.toISOString(), parts };
  writeJson(spaceFile(ctx.projectDir, ctx.featureId), space);
  return space;
}

function removeTree(part, branch) {
  tryGit(part.top, 'worktree', 'remove', '--force', part.tree);
  tryGit(part.top, 'worktree', 'prune');
  tryGit(part.top, 'branch', '-D', branch);
}

/** Where a part merges back: the project's "merge_target", else the branch its folder was on when the build started. */
export const targetOf = (project, part) => (typeof project.settings?.merge_target === 'string' && project.settings.merge_target.trim()) || part.from || null;

const named = (part) => part.labels.join(' and ') || path.basename(part.top);

/** What to hand another harness: each work tree, its branch, where it goes and what to check first. */
export function instructionsFor(project, space, title, passed = 'The review found it matches the spec.') {
  // The checks of the folders in these work trees, not only the first folder's.
  const checks = [...new Set(space.parts.flatMap((p) => p.labels.flatMap((label) => ['build', 'test'].map((name) => folderCommand(project, label, name)))).filter(Boolean))];
  const lines = [
    `Playout built "${title}" in its own Git work tree. ${passed} ${mergedSoFar(space.parts)}`,
    '',
  ];
  const some = space.parts.some((p) => p.merged);
  for (const part of space.parts) {
    const target = targetOf(project, part);
    lines.push(
      ...(space.parts.length > 1 ? [`## ${named(part)}`] : []),
      ...(part.merged ? [`Merged into ${part.merged.target} at ${part.merged.sha.slice(0, 7)}. It stays merged: do not merge it again.`] : []),
      `Work tree: ${part.tree}${gone(part) ? ' (removed)' : ''}`,
      `Branch: ${space.branch}`,
      `Repository: ${part.top}`,
      `Merge into: ${target ?? '(no branch: name one in the project settings, "Merge into")'}`,
      `Built from: ${part.base.slice(0, 7)}${part.from ? ` on ${part.from}` : ''}`,
      '',
    );
  }
  lines.push(
    'Before merging:',
    '1. Look for other work first. Playout cannot see all of it: other agents, threads, harnesses or windows working in the repository, and commits on the target branch since the build started. If anything else is happening on that branch, wait.',
    '2. Leave the owner\'s folder alone: do not commit, stash, reset or overwrite their uncommitted changes there.',
    `3. In the work tree, bring in the target branch and run the checks${checks.length ? `: ${checks.join(', ')}` : ''}. Settle any conflict there, not in the owner's folder.`,
    `4. Merge the branch into the target branch${some ? ' of each repository not merged yet' : ''}. Do not push unless the owner asks.`,
    '5. Then remove the work tree (git worktree remove <work tree>) and delete the branch.',
  );
  return lines.join('\n');
}

/**
 * What is merged so far, said by every message after a partial merge (PL-152): "Nothing is merged yet.", or the
 * parts merged, which stay merged, and the parts not merged yet.
 */
export function mergedSoFar(parts) {
  const done = parts.filter((p) => p.merged);
  if (!done.length) return 'Nothing is merged yet.';
  const rest = parts.filter((p) => !p.merged).map(named);
  return [
    ...done.map((p) => `${named(p)} is merged into ${p.merged.target} at ${p.merged.sha.slice(0, 7)} and stays merged.`),
    ...(rest.length ? [`${rest.join(' and ')} ${rest.length > 1 ? 'are' : 'is'} not merged yet.`] : []),
  ].join(' ');
}

const mergedOf = (p) => (p.merged ? { target: p.merged.target, sha: p.merged.sha.slice(0, 7) } : null);

/** What the owner sees of the work tree: where it is, its branch, where it merges, and what changed since the review. */
export function spaceView(project, space, title, { ready = false, passed } = {}) {
  const removed = space.parts.some(lost);
  const changes = ready && !removed ? sinceReview(space) : []; // only a reviewed feature merges: no need to look before
  return {
    branch: space.branch,
    at: space.at,
    // A part removed outside Playout before it merged (PL-151): the rest can only be discarded, or replaced by the
    // next build. A merged part removed since leaves the rest to merge (PL-152).
    removed,
    parts: space.parts.map((p) => ({ label: named(p), tree: p.tree, repo: p.top, base: p.base.slice(0, 7), from: p.from, target: targetOf(project, p), merged: mergedOf(p), removed: gone(p) })),
    instructions: instructionsFor(project, space, title, passed),
    unreviewed: changes.map(({ label, files }) => ({ label, files })),
    seen: changes.length ? seenOf(changes) : null,
  };
}

// ---------- what the review saw (PL-094) ----------

/**
 * The work tree as one Git tree: commits, uncommitted and untracked files (ignored ones left out). It writes only
 * objects to the repository, through an index of its own; the work tree, its index and its branch are left alone.
 * ponytail: the tree is unreachable, so `git gc` may drop it after two weeks; the merge then asks for a new review.
 */
function snapshot(tree) {
  const index = path.join(os.tmpdir(), `playout-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.index`);
  const env = { GIT_INDEX_FILE: index };
  try {
    const own = path.resolve(tree, git(tree, ['rev-parse', '--git-path', 'index']));
    if (fs.existsSync(own)) {
      fs.copyFileSync(own, index); // its stat cache: only changed files are read again
      const { atime, mtime } = fs.statSync(own);
      fs.utimesSync(index, atime, mtime); // git trusts the cache by the index's own time
    } else git(tree, ['read-tree', 'HEAD'], env);
    git(tree, ['add', '-A'], env);
    return git(tree, ['write-tree'], env);
  } finally {
    fs.rmSync(index, { force: true });
  }
}

/** After each review pass: records what the review looked at in each work tree, so merge back can tell what came later. */
export function markReviewed(projectDir, featureId) {
  const space = readSpace(projectDir, featureId);
  if (!space) return;
  for (const p of space.parts) {
    try {
      p.reviewed = snapshot(p.tree);
    } catch {
      delete p.reviewed; // the work tree went away mid-pass: no record, so the merge asks
    }
  }
  writeJson(spaceFile(projectDir, featureId), space);
}

/**
 * One work tree as it is now against what the review saw: `head` its commit, `now` its whole tree, `changed` with the
 * files by name (`files` null when Playout has no record of what the review saw there, or cannot read the work tree).
 */
function lookAt(p) {
  try {
    const head = git(p.tree, ['rev-parse', 'HEAD']);
    // Nothing uncommitted: the work tree is its commit's tree, no snapshot needed.
    const now = git(p.tree, ['status', '--porcelain']) ? snapshot(p.tree) : git(p.tree, ['rev-parse', `${head}^{tree}`]);
    if (now === p.reviewed) return { part: p, label: named(p), head, now, changed: false };
    const diff = p.reviewed ? tryGit(p.tree, 'diff', '--name-only', '--no-renames', p.reviewed, now) : null;
    return { part: p, label: named(p), head, now, changed: true, files: diff === null ? null : diff.split('\n').filter(Boolean) };
  } catch {
    return { part: p, label: named(p), head: null, now: null, changed: true, files: null };
  }
}

/** The work trees that changed since the review looked at them, with the files by name. A finished part is skipped. */
export const sinceReview = (space) => space.parts.filter((p) => !finished(p)).map(lookAt).filter((l) => l.changed);

/** What the owner confirmed: the work trees as they were when shown. Any edit after that needs a new confirmation. */
const seenOf = (changes) => changes.map((c) => c.now).join(' ');

const listOf = (changes) => changes.map((c) => `${changes.length > 1 ? `${c.label}: ` : ''}${c.files?.length ? c.files.join(', ') : c.changed ? 'Playout has no record of what the review saw' : 'a new commit'}`).join('; ');

const refused = (message) => Object.assign(new Error(message), { status: 409 });

/** The work tree that has `branch` checked out, or null. */
function holderOf(top, branch) {
  let at = null;
  for (const line of git(top, ['worktree', 'list', '--porcelain']).split('\n')) {
    if (line.startsWith('worktree ')) at = line.slice(9);
    else if (line === `branch refs/heads/${branch}`) return at;
  }
  return null;
}

/**
 * A copy of every file the move from `onto` to `tip` changes in the work tree at `dir`, as it is now, so the ones git
 * wrote before it stopped partway can be put back (PL-343). Git checks every file before it writes one, but a filter
 * that fails (Git LFS that cannot fetch) or a file another program holds open stops it after it removed and wrote the
 * files before. `putBack` returns the names it could not put back as they were; `drop` removes the copies.
 */
function keepFiles(dir, onto, tip) {
  const names = git(dir, ['diff-tree', '-r', '-z', '--no-renames', '--name-only', onto, tip]).split('\0').filter(Boolean);
  const store = fs.mkdtempSync(path.join(os.tmpdir(), 'playout-merge-'));
  const stat = (at) => { try { return fs.lstatSync(at); } catch { return null; } };
  const was = new Map();
  const made = new Set(); // folders git may make for a new file, which were not there
  try {
    names.forEach((name, i) => {
      const at = path.join(dir, name);
      const st = stat(at);
      if (!st) {
        was.set(name, { kind: 'none' });
        for (let d = path.dirname(at); d !== dir && within(d, dir) && !stat(d); d = path.dirname(d)) made.add(d);
      } else if (st.isSymbolicLink()) was.set(name, { kind: 'link', target: fs.readlinkSync(at) });
      else if (st.isFile()) {
        const copy = path.join(store, String(i));
        fs.copyFileSync(at, copy);
        was.set(name, { kind: 'file', copy });
      } // a folder git leaves be unless only ignored files are in it, and is not put back
    });
  } catch (error) {
    fs.rmSync(store, { recursive: true, force: true });
    throw error;
  }
  const clear = (at) => { const st = stat(at); if (st?.isDirectory()) fs.rmdirSync(at); else if (st) fs.unlinkSync(at); };
  const putBack = () => {
    const left = [];
    // What was not there goes first, so a file the build turned into a folder can come back.
    for (const [name, w] of was) if (w.kind === 'none') try { clear(path.join(dir, name)); } catch { left.push(name); }
    for (const d of [...made].sort((a, b) => b.length - a.length)) try { fs.rmdirSync(d); } catch { /* gone, or not empty */ }
    for (const [name, w] of was) {
      if (w.kind === 'none') continue;
      const at = path.join(dir, name);
      const st = stat(at);
      try {
        if (w.kind === 'file') {
          if (st?.isFile() && fs.readFileSync(at).equals(fs.readFileSync(w.copy))) continue; // untouched
          if (st) clear(at);
          fs.mkdirSync(path.dirname(at), { recursive: true });
          fs.copyFileSync(w.copy, at);
        } else {
          if (st?.isSymbolicLink() && fs.readlinkSync(at) === w.target) continue;
          if (st) clear(at);
          fs.mkdirSync(path.dirname(at), { recursive: true });
          fs.symlinkSync(w.target, at);
        }
      } catch {
        left.push(name);
      }
    }
    return left;
  };
  return { putBack, drop: () => fs.rmSync(store, { recursive: true, force: true }) };
}

const isAncestor =(top, a, b) => tryGit(top, 'merge-base', '--is-ancestor', a, b) !== null;

/**
 * Playout's own uncommitted edit to `own.file` where the target is checked out (a phone build's status moves in
 * BACKLOG.md), set aside so the move from `onto` to `tip` can bring in a branch that edits the file too (PL-418).
 * `own.undo(text, committed)` is the file without Playout's edits: only when that is the committed file exactly, and
 * the index holds the committed file, is it set aside, so the person's own changes to it still refuse the merge.
 * Returns null when nothing is set aside, or `again()`, which puts Playout's edits back on the file the merge wrote,
 * with `own.redo`.
 */
function setAside(dir, onto, tip, own) {
  const at = path.join(dir, own.file);
  let text;
  let base;
  let committed;
  try {
    if (tryGit(dir, 'diff', '--quiet', onto, tip, '--', own.file) !== null) return null; // the merge leaves it as it is
    if (tryGit(dir, 'diff-index', '--quiet', '--cached', onto, '--', own.file) === null) return null; // staged: the person's
    const bytes = fs.readFileSync(at);
    text = bytes.toString('utf8');
    if (!Buffer.from(text, 'utf8').equals(bytes)) return null;
    committed = execFileSync('git', ['cat-file', 'blob', `${onto}:${own.file}`], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    base = own.undo(text, committed);
    if (base === text) return null;
    // As git would store it, line endings and filters included, so the person's own line endings count as unchanged.
    const stored = execFileSync('git', ['hash-object', '--path', own.file, '--stdin'], { cwd: dir, input: base, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }).trim();
    if (stored !== git(dir, ['rev-parse', `${onto}:${own.file}`])) return null;
  } catch {
    return null;
  }
  fs.writeFileSync(at, base);
  return {
    again: () => {
      const merged = fs.readFileSync(at, 'utf8');
      const next = own.redo(merged, committed);
      if (next !== merged) fs.writeFileSync(at, next);
    },
  };
}

/**
 * Merges the feature's branch back, then removes its work trees and branch. The target is brought into the work
 * tree first, so a conflict stays there and the target only ever moves forward. Where the target is checked out,
 * git moves it only when that leaves the person's uncommitted changes as they are; otherwise nothing is merged.
 * Every refusal is a 409 in words for the page: git failing in a way Playout does not expect says so plainly, without
 * git's own text or a local path (PL-152). `own` names an edit of Playout's own in a folder, set aside for the merge
 * and put back after it (setAside, PL-418).
 * @returns {{ merged: Array<{ label: string, target: string, sha: string }> }} every part merged, earlier tries too
 */
export async function mergeSpace(project, projectDir, featureId, { seen = null, own = null } = {}) {
  const doing = {}; // the part the merge is busy with before any target moves, to name it should git stop there
  try {
    return await mergeParts(project, projectDir, featureId, seen, doing, own);
  } catch (caught) {
    const error = caught.status === 409 ? caught : refused(`Git stopped unexpectedly${doing.part ? ` in ${named(doing.part)}` : ''} before the merge started, so nothing was merged this time. Try again, or copy the instructions and merge with another harness.`);
    // After a part merged, in this try or an earlier one: say which, so "Nothing was merged" is not read as nothing at
    // all (PL-095, PL-152). A retry leaves the merged parts as they are: their target already has their commit.
    const parts = recorded(projectDir, featureId)?.parts ?? [];
    if (parts.some((x) => x.merged)) {
      const rest = parts.filter((x) => !x.merged).map(named);
      error.message += ` ${parts.filter((x) => x.merged).map((x) => `${named(x)} was merged into ${x.merged.target}.`).join(' ')} ${rest.join(' and ')} ${rest.length > 1 ? 'were' : 'was'} not merged.`;
    }
    throw error;
  }
}

async function mergeParts(project, projectDir, featureId, seen, doing, own) {
  const space = readSpace(projectDir, featureId);
  if (!space) throw refused('There is no work tree to merge for this feature. Build it first.');
  assertIdle(projectDir, featureId, null, 'Nothing was merged.');
  // A merged part whose work tree is gone is skipped: its target has its commit already (PL-152).
  const live = space.parts.filter((p) => !finished(p));
  const plans = [];
  for (const p of live) {
    doing.part = p;
    const target = targetOf(project, p);
    if (!target) throw refused(`${named(p)} was on no branch when the build started. Name the branch to merge into in the project settings.`);
    if (!tryGit(p.top, 'rev-parse', '--verify', '-q', `refs/heads/${target}`)) throw refused(`There is no branch ${target} in ${named(p)}. Nothing was merged.`);
    // A rebase or merge half done in the person's folder (or where the target is checked out): leave it alone.
    const holder = holderOf(p.top, target);
    for (const dir of new Set([p.top, holder].filter(Boolean))) {
      const busy = await unfinished(dir);
      if (busy) throw refused(`${busy.replace(/ (Finish it or end it|Settle them), then build\.$/, '')} Nothing was merged. Finish it first, then merge.`);
    }
    plans.push({ ...p, target });
  }
  // Only what the review saw merges. Edits since (another harness, a person) are named, and merge only once the owner
  // confirmed them as shown; a new review takes them in too. Every work tree is looked at before any merges.
  const looks = live.map(lookAt);
  const changes = looks.filter((l) => l.changed);
  if (changes.length && seen !== seenOf(changes)) throw refused(`Changed since the review: ${listOf(changes)}. Nothing was merged. Review it again, or look at them and confirm.`);
  // Exactly the trees looked at are committed, never the work tree read again: what the review's fix rounds left
  // uncommitted is part of what was reviewed, and anything edited from here on stays out.
  const tips = new Map();
  for (const l of looks) {
    const p = l.part;
    doing.part = p;
    let tip = l.head;
    if (l.now !== git(p.tree, ['rev-parse', `${l.head}^{tree}`])) {
      tip = git(p.tree, ['commit-tree', l.now, '-p', l.head, '-m', l.changed ? 'Playout: changes from the review, and changes after it the owner confirmed' : 'Playout: changes from the review'], AUTHOR);
      if (tryGit(p.tree, 'update-ref', `refs/heads/${space.branch}`, tip, l.head) === null) tip = null; // it moved since
      else git(p.tree, ['reset', '-q']); // the index follows; the files on disk are left as they are
    }
    tips.set(p.tree, tip);
    if (tip) p.reviewed = l.now; // reviewed, or confirmed as shown
  }
  doing.part = null;
  writeJson(spaceFile(projectDir, featureId), space);
  const late = live.map(lookAt).filter((l) => l.changed || l.head !== tips.get(l.part.tree));
  if (late.length) throw refused(`Changed during the merge: ${listOf(late)}. Nothing was merged. Look at it, then merge again.`);
  const record = (p) => space.parts.find((x) => x.tree === p.tree);
  let at = null;
  let lost = false; // Playout's own edit, set aside for the merge, could not be put back (PL-418)
  try {
    for (const p of plans) {
      at = p;
      const mine = tips.get(p.tree);
      const moved = () => refused(`${named(p)} changed during the merge. Nothing was merged there. Look at it, then merge again.`);
      if (git(p.tree, ['rev-parse', 'HEAD']) !== mine) throw moved();
      const onto = git(p.top, ['rev-parse', `refs/heads/${p.target}`]);
      if (!isAncestor(p.tree, onto, 'HEAD')) {
        try {
          // The commit itself, not the name: a tag of the same name must not stand in for the branch.
          git(p.tree, ['-c', 'merge.autoStash=false', 'merge', '-q', '--no-autostash', '--no-verify', '--no-gpg-sign', '-m', `Merge branch '${p.target}' into ${space.branch}`, onto], AUTHOR);
        } catch {
          tryGit(p.tree, 'merge', '--abort');
          throw refused(`${p.target} has changes that conflict with this build in ${named(p)}. Nothing was merged there. Copy the instructions and settle it in the work tree with another harness.`);
        }
      }
      const tip = git(p.tree, ['rev-parse', 'HEAD']);
      // What merges is the commit looked at, or Playout's merge of the target onto it: never a commit added since.
      if (tip !== mine && tip !== onto && tryGit(p.tree, 'rev-parse', '-q', '--verify', `${tip}^1`) !== mine) throw moved();
      // Playout's own commit and merge are not edits after the review: should moving the target fail, a second try
      // does not name them.
      record(p).reviewed = git(p.tree, ['rev-parse', 'HEAD^{tree}']);
      writeJson(spaceFile(projectDir, featureId), space);
      // The target only moves forward: every commit it had is in what it moves to.
      if (!isAncestor(p.tree, onto, tip)) throw refused(`${p.target} would lose commits in ${named(p)}. Nothing was merged there.`);
      const holder = holderOf(p.top, p.target);
      const ref = `refs/heads/${p.target}`;
      const unmoved = (error) => refused(`${p.target} could not be moved in ${named(p)}: ${/\.lock': File exists/.test(String(error.stderr))
        ? `${p.target} is busy, another Git process is using it there. Nothing of yours was changed. Try again once it is done, or merge with another harness.`
        : `${why(error)} Nothing of yours was changed. Commit or set aside your changes there, or merge with another harness.`}`);
      // Playout's own edit where the target is checked out is set aside and put back under the project's write lock,
      // so no status write of Playout's lands between the two (PL-418).
      const ours = Boolean(holder && own && real(holder) === real(own.dir));
      const follow = () => {
        let kept = null;
        try {
          if (holder) kept = keepFiles(holder, onto, tip);
        } catch (error) {
          throw unmoved(error); // a file Playout cannot read now, git could not replace either
        }
        try {
          // The branch moves first, and only then the files where it is checked out. Git's own fast-forward writes the
          // files first, so a branch another git process holds left them changed while it stayed put (PL-343).
          try {
            git(p.top, ['update-ref', '-m', `Playout: merged ${space.branch}`, ref, tip, onto]);
          } catch (error) {
            throw unmoved(error);
          }
          if (holder) {
            let aside = null;
            try {
              aside = ours ? setAside(holder, onto, tip, own) : null;
              tryGit(holder, 'update-index', '-q', '--refresh'); // file times only, as git status does
              // The two-tree merge git's fast-forward makes: the person's uncommitted changes stay as they are, and one
              // in the way refuses before any file is written. Nothing of theirs is set aside, so nothing comes back
              // with conflicts; only Playout's own edit is, and Playout puts it back itself.
              git(holder, ['read-tree', '-m', '-u', onto, tip]);
            } catch (error) {
              // Git checks every file before it writes one, but can still stop partway: the files it wrote are put back
              // from Playout's copies, and the branch goes back, so both are as they were.
              const left = kept.putBack();
              const back = tryGit(p.top, 'update-ref', '-m', 'Playout: merge undone', ref, onto, tip) !== null;
              const files = left.length > 3 ? `${left.slice(0, 3).join(', ')} and ${left.length - 3} more` : left.join(', ');
              const changed = left.length ? ` Git changed ${files} there and Playout could not put ${left.length > 1 ? 'them' : 'it'} back as ${left.length > 1 ? 'they were' : 'it was'}; your other files are as they were.` : '';
              if (!back) {
                throw refused(`${p.target} moved in ${named(p)}, but the files there could not follow and it could not be moved back: ${why(error)}${changed || ' Your uncommitted changes are as they were.'} Bring the files up to ${p.target} with another harness.`);
              }
              if (left.length) throw refused(`${p.target} could not be moved in ${named(p)}: ${why(error)} It stayed where it was.${changed} Look at ${left.length > 1 ? 'them' : 'it'} before you commit, or merge with another harness.`);
              throw unmoved(error);
            }
            // The merge went through: should Playout's edit not go back on, the merge still stands, and says so.
            try { aside?.again(); } catch { lost = true; }
          }
        } finally {
          kept?.drop();
        }
      };
      if (ours) withProjectLock(project.dir, follow);
      else follow();
      // Outside the lock, so a hook that runs the playout command line does not wait on it.
      if (holder) tryGit(holder, 'hook', 'run', '--ignore-missing', 'post-merge', '--', '0'); // as git merge runs it
      // Recorded at once: should a later part fail, the record and a retry know this one is in (PL-095).
      record(p).merged = { target: p.target, sha: tip };
      writeJson(spaceFile(projectDir, featureId), space);
    }
  } catch (error) {
    // Git failing where Playout expects nothing to fail: said plainly, not with git's text or a path (PL-152).
    if (error.status === 409) throw error; // a git failure carries git's exit code as its status
    throw refused(`Git stopped unexpectedly while merging ${named(at)}. Nothing was merged there. Try again, or copy the instructions and merge with another harness.`);
  }
  const merged = space.parts.filter((x) => x.merged).map((x) => ({ label: named(x), target: x.merged.target, sha: x.merged.sha.slice(0, 7) }));
  // Without --force: anything that landed in a work tree during the merge is kept, never deleted.
  const left = plans.filter((p) => tryGit(p.top, 'worktree', 'remove', p.tree) === null);
  for (const p of plans.filter((x) => !left.includes(x))) {
    tryGit(p.top, 'worktree', 'prune');
    tryGit(p.top, 'branch', '-D', space.branch);
  }
  // A part skipped because its work tree is gone needs git's record of it pruned, and its branch deleted only while
  // its target has every commit of it: one committed after it merged, before its work tree was removed, is kept.
  for (const p of space.parts.filter((x) => !live.includes(x))) {
    tryGit(p.top, 'worktree', 'prune');
    if (isAncestor(p.top, `refs/heads/${space.branch}`, p.merged.sha)) tryGit(p.top, 'branch', '-D', space.branch);
  }
  if (left.length) writeJson(spaceFile(projectDir, featureId), { ...space, parts: space.parts.filter((x) => left.some((p) => p.tree === x.tree)) });
  else fs.rmSync(spaceFile(projectDir, featureId), { force: true });
  return { merged, ...(left.length ? { left: left.map((p) => ({ label: named(p), tree: p.tree })) } : {}), ...(lost ? { ownLost: true } : {}) };
}

// ---------- discarding a work tree (PL-093) ----------

/**
 * After a build or a review ends: notes each work tree as Playout left it (its whole tree, commits and uncommitted
 * files, and its commit), beside what the review saw, so a discard can tell Playout's own work from what came later.
 * Never fails the job it follows.
 */
export function markSpace(projectDir, featureId) {
  try {
    const space = recorded(projectDir, featureId);
    if (!space) return;
    for (const p of space.parts) {
      const l = fs.existsSync(p.tree) ? lookAt(p) : null;
      if (l?.now) Object.assign(p, { left: l.now, leftHead: l.head });
    }
    writeJson(spaceFile(projectDir, featureId), space);
  } catch { /* the next build or review notes them again */ }
}

/**
 * A work tree and branch Playout made for this feature: `playout/<feature>-<time>`, and a tree of that name in the
 * project's folder under the work trees home, never the owner's folder. An edited work-tree.json reaches nothing else.
 */
function ours(space, projectDir, featureId) {
  const home = path.join(path.resolve(treesHome()), projectId(projectDir));
  // A phone build's (PL-096, PL-154): `playout/<item>-<time>[-n]` and a tree `<ITEM>-<time>-<n>`, as backlog-builds.js names them.
  const run = featureId.startsWith('build:');
  const tree = run ? /^[A-Z][A-Z0-9]*-\d+-\d{14}-\d+$/ : new RegExp(`^${featureId}-\\d{14}(-\\d+)?$`);
  const branch = run ? /^playout\/[a-z][a-z0-9]*-\d+-\d{14}(-\d+)?$/ : new RegExp(`^playout/${featureId}-\\d{14}$`);
  return branch.test(space.branch ?? '') && space.parts.every((p) => typeof p.tree === 'string' && typeof p.top === 'string'
    && path.dirname(path.resolve(p.tree)) === home && tree.test(path.basename(p.tree))
    && (!fs.existsSync(p.tree) || path.dirname(real(p.tree)) === real(home)) && !within(real(p.top), real(p.tree)));
}

const lines = (text) => (text ? text.split('\n') : []);

/**
 * How many commits deleting the branch takes with it in the part's repository: those no other branch, tag or remote
 * branch has. 0 when the branch is gone already; null when git cannot count them.
 */
function ownCommits(top, branch) {
  if (!tryGit(top, 'rev-parse', '-q', '--verify', `refs/heads/${branch}`)) return 0;
  const count = tryGit(top, 'rev-list', '--count', `refs/heads/${branch}`, '--not', `--exclude=${branch}`, '--branches', '--tags', '--remotes');
  return count === null ? null : Number(count);
}

/**
 * What discarding would lose in each part: its uncommitted files, which must be Playout's own, and the commits only
 * its branch has. Throws (409) when the work tree is not one Playout recorded for the feature, cannot be reached,
 * changed (commits included) since Playout's last build, review or merge there, or a run other than `mine` is in it.
 * @returns {Array<{ label: string, tree: string, changes: string[], commits: number|null, removed: boolean }>}
 */
function losses(space, projectDir, featureId, mine = null) {
  if (!ours(space, projectDir, featureId)) throw refused('The recorded work tree is not one Playout made for this feature. Nothing was discarded.');
  assertIdle(projectDir, featureId, mine, 'Nothing was discarded.');
  const looks = space.parts.map((p) => {
    // ponytail: a work tree from before PL-093 has no record; what is in it is taken as Playout's and named.
    const seen = [p.left, p.reviewed].filter(Boolean);
    const since = (dir, now) => {
      if (!seen.length || seen.includes(now)) return;
      const files = lines(tryGit(dir, 'diff', '--name-only', '--no-renames', seen[0], now));
      throw refused(`${named(p)} changed outside Playout since its last build or review${files.length ? `: ${files.join(', ')}` : ''}. Nothing was discarded. Commit them somewhere else or move them first, or remove the work tree yourself.`);
    };
    if (!fs.existsSync(p.top)) throw refused(`Playout cannot reach ${p.top}. Nothing was discarded.`);
    if (!fs.existsSync(p.tree)) {
      // Only a work tree removed by hand is let go: one on a drive that is not there now is not.
      if (!fs.existsSync(path.dirname(p.tree))) throw refused(`Playout cannot reach ${p.tree}: is its drive connected? Nothing was discarded.`);
      const tip = tryGit(p.top, 'rev-parse', '-q', '--verify', `refs/heads/${space.branch}`);
      if (tip && tip !== p.leftHead) since(p.top, git(p.top, ['rev-parse', `${tip}^{tree}`])); // commits made since
      return { label: named(p), tree: p.tree, changes: [], commits: ownCommits(p.top, space.branch), removed: true };
    }
    const l = lookAt(p);
    if (!l.now) throw refused(`Playout cannot read the work tree for ${named(p)}. Nothing was discarded.`);
    since(p.tree, l.now);
    const changes = [...new Set([...lines(git(p.tree, ['diff', '--name-only', 'HEAD'])), ...lines(git(p.tree, ['ls-files', '--others', '--exclude-standard']))])];
    return { label: named(p), tree: p.tree, changes, commits: ownCommits(p.top, space.branch), removed: false };
  });
  return looks;
}

/**
 * What the discard dialog names: each part's uncommitted files and commits that would be lost, or why it is refused;
 * and the parts merged already, which stay merged (PL-152).
 */
export function discardView(projectDir, featureId) {
  const space = recorded(projectDir, featureId);
  if (!space) return null;
  const merged = space.parts.filter((p) => p.merged).map((p) => ({ label: named(p), ...mergedOf(p) }));
  const rest = space.parts.filter((p) => !p.merged).map(named);
  try {
    return { parts: losses(space, projectDir, featureId), merged, rest, why: null };
  } catch (error) {
    return { parts: [], merged, rest, why: error.message };
  }
}

/**
 * Removes the feature's work trees and branch without merging: only the paths and branch Playout recorded for it,
 * never the owner's folder. Throws (409) when it has changes that are not the build's, a run other than `mine` is in
 * it, or something stayed.
 * @returns {{ branch: string, parts: Array<{ label: string, tree: string, changes: string[], commits: number|null }> }}
 */
export function discardSpace(projectDir, featureId, { mine = null } = {}) {
  const space = recorded(projectDir, featureId);
  if (!space) throw refused('There is no work tree to discard for this feature.');
  const parts = losses(space, projectDir, featureId, mine);
  for (const p of space.parts) removeTree(p, space.branch);
  const stayed = space.parts.filter((p) => fs.existsSync(p.tree) || tryGit(p.top, 'rev-parse', '--verify', '-q', `refs/heads/${space.branch}`));
  if (stayed.length) throw refused(`Git kept ${stayed.map(named).join(' and ')}: is ${space.branch} checked out somewhere else? Switch away from it, then discard again.`);
  fs.rmSync(spaceFile(projectDir, featureId), { force: true });
  return { branch: space.branch, parts };
}

// ---------- deleted features (PL-093, PL-151) ----------

// A record names its feature on a line of its own: `"id": "<feature>"` (store.js, recordJson).
const namesFeature = (id) => new RegExp(`"id"\\s*:\\s*"${id}"`);
// The same, for git grep -E, in any folder of any commit: the project's folder moved, or the feature's renamed.
const RECORDS = ':(glob)**/.playout/features/*/record.json';
const CHUNK = 100; // commits per git grep, well inside the command line's length
// What featureGone's last search of a repository found for a feature: the commit that had its record, or the
// fingerprint of the commits it searched without finding one.
const lastLooks = new Map();

/** Whether any feature folder under `features` holds this feature's record: its own folder, or one renamed by hand. */
function recordIn(features, id) {
  let names;
  try { names = fs.readdirSync(features); } catch (error) { if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return false; throw error; }
  if (names.includes(id) && fs.existsSync(path.join(features, id, 'record.json'))) return true;
  return names.some((name) => {
    let text;
    try { text = fs.readFileSync(path.join(features, name, 'record.json'), 'utf8'); } catch (error) {
      if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes(error.code)) return false;
      throw error; // there but unreadable: it may be this feature's
    }
    return namesFeature(id).test(text);
  });
}

/** The top of the repository `dir` is in; null when it is in none. Throws when git cannot tell (not installed, refused). */
function topOf(dir) {
  try {
    return git(dir, ['rev-parse', '--show-toplevel']);
  } catch (error) {
    if (/not a git repository/i.test(String(error.stderr ?? ''))) return null;
    throw error;
  }
}

/**
 * Every commit of the repository Playout can see apart from its own work trees and branches: each branch, remote
 * branch and tag, each other checkout's HEAD (detached ones too), each stash with its staged and untracked files, and
 * the commits reflogs still hold that no branch has (a detached commit, say).
 */
function seenCommits(top) {
  const theirs = (ref) => !/^refs\/(?:heads|remotes\/[^/]+)\/playout\//.test(ref);
  const commits = new Set();
  for (const line of lines(git(top, ['for-each-ref', '--format=%(objectname) %(refname)']))) {
    const [sha, ref] = line.split(' ');
    if (theirs(ref)) commits.add(sha);
  }
  const home = real(treesHome());
  let head = null;
  for (const line of [...lines(git(top, ['worktree', 'list', '--porcelain'])), '']) {
    if (line.startsWith('worktree ')) head = { dir: line.slice(9) };
    else if (head && line.startsWith('HEAD ')) head.sha = line.slice(5);
    else if (head && line.startsWith('branch ')) head.ref = line.slice(7);
    else if (head && line === '') {
      if (head.sha && !within(real(head.dir), home) && theirs(head.ref ?? '')) commits.add(head.sha);
      head = null;
    }
  }
  if (tryGit(top, 'rev-parse', '-q', '--verify', 'refs/stash')) {
    for (const line of lines(git(top, ['log', '-g', '--format=%H %P', 'refs/stash']))) {
      const [stash, , index, untracked] = line.split(' ');
      for (const sha of [stash, index, untracked]) if (sha) commits.add(sha);
    }
  }
  for (const sha of lines(git(top, ['rev-list', '--reflog', '--not', '--all']))) commits.add(sha);
  return [...commits];
}

/** The other checkouts of the repository (not Playout's work trees): where a record may sit uncommitted. */
function otherCheckouts(top) {
  const home = real(treesHome());
  return lines(git(top, ['worktree', 'list', '--porcelain'])).filter((l) => l.startsWith('worktree ')).map((l) => l.slice(9))
    .filter((dir) => !within(real(dir), home) && real(dir) !== real(top));
}

/**
 * Whether the feature is gone everywhere Playout can see (PL-151): no record in the project's folder (in any feature
 * folder, renamed ones too), nor in another checkout of its repository, nor in any commit seenCommits lists, at any
 * folder. Every cleanup asks this one question. When it cannot tell (git refuses, a record cannot be read), the answer
 * is no: the work tree is kept.
 */
export function featureGone(projectDir, featureId) {
  try {
    const features = path.dirname(featureDir(projectDir, featureId)); // checks the id, so it is safe in a pattern
    if (recordIn(features, featureId)) return false;
    const top = topOf(projectDir);
    if (!top) return true; // not under git: the folder is all there is
    const rel = path.join(path.relative(real(top), real(projectDir)), path.relative(path.resolve(projectDir), features));
    if (otherCheckouts(top).some((dir) => recordIn(path.join(dir, rel), featureId))) return false;
    const commits = seenCommits(top);
    // A commit never changes: while the one that had the record is still in sight, or the commits searched last time
    // without finding it are exactly the same, the answer stands without searching every commit again. Each build
    // asks while a deleted feature's work tree is kept, and in a large repository the search takes seconds.
    const key = `${real(top)}\0${featureId}`;
    const last = lastLooks.get(key);
    if (last?.found && commits.includes(last.found)) return false;
    const print = createHash('sha1').update([...commits].sort().join('\n')).digest('hex');
    if (last?.none === print) return true;
    const pattern = `"id"[[:space:]]*:[[:space:]]*"${featureId}"`;
    for (let i = 0; i < commits.length; i += CHUNK) {
      try {
        const hit = git(top, ['grep', '-l', '-E', '-e', pattern, ...commits.slice(i, i + CHUNK), '--', RECORDS]);
        lastLooks.set(key, { found: hit.split(':')[0] });
        return false; // found
      } catch (error) {
        if (error.status !== 1 || String(error.stderr ?? '').trim()) throw error; // 1 with nothing said: not in these
      }
    }
    lastLooks.set(key, { none: print });
    return true;
  } catch {
    return false;
  }
}

/** Drops the work trees of features that are gone everywhere Playout can see. One that refuses is left. */
function sweepGone(projectDir) {
  let ids = [];
  try { ids = fs.readdirSync(path.join(localDir(projectDir), 'features')); } catch { return; }
  for (const id of ids) {
    try {
      if (!fs.existsSync(spaceFile(projectDir, id)) || !featureGone(projectDir, id)) continue;
      discardSpace(projectDir, id);
    } catch { /* left for the owner to remove */ }
  }
}
