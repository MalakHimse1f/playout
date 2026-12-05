// Every build works in its own Git work tree and branch (PL-047), made the way builds from the phone make theirs
// (backlog-builds.js, PL-054). A feature keeps its work tree from its first build until it is merged, so its later
// builds, the review and the fix rounds all see the same work. The person's folder, branch, files and uncommitted
// changes are never touched by a build. Once the review finds the slice matches the spec, the person can copy
// instructions for another harness, or merge it back: into the branch the folder was on when the build started, or
// the project's "merge_target".
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { CHECK_TIMEOUT_MS, runCommand } from './command.js';
import { unfinished } from './repo-guard.js';
import { foldersFound, localFeatureDir, projectId, readJson, readProject, readText, treesHome, writeJson } from './store.js';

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
const why = (error) => String(error.stderr || error.message).trim().split('\n').find(Boolean) ?? 'git refused';

export const stampOf = (date = new Date()) => date.toISOString().replace(/\D/g, '').slice(0, 14);

/** A new branch at `base`, checked out in its own work tree at `tree`. Every build makes its work tree with this. */
export function addWorkTree(repoDir, { branch, tree, base }) {
  fs.mkdirSync(path.dirname(tree), { recursive: true });
  git(repoDir, ['worktree', 'add', '-q', '-b', branch, tree, base]);
}

/** The top of the folder's own repository (itself, or one inside the project folder), or null. As repo-guard.js reads it. */
function ownTop(dir, projectDir) {
  const top = tryGit(dir, 'rev-parse', '--show-toplevel');
  if (!top) return null;
  const t = real(top);
  return t === real(dir) || within(t, real(projectDir)) ? t : null;
}

const spaceFile = (projectDir, featureId) => path.join(localFeatureDir(projectDir, featureId), 'work-tree.json');

/** The feature's work tree while it is there, or null. One removed outside Playout ends it: the next build makes a new one. */
export function readSpace(projectDir, featureId) {
  let space = null;
  try { space = readJson(spaceFile(projectDir, featureId), null); } catch { return null; }
  return space?.parts?.length && space.parts.every((p) => fs.existsSync(p.tree)) ? space : null;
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
  const space = spaceFor(ctx, home, readSpace(ctx.projectDir, ctx.featureId), now);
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
 * A folder's setup command (PL-092): "checks.setup" for the first folder, "checks.folders.<label>.setup" for another,
 * or null. A new work tree has none of the files git ignores (node_modules, .env); the owner's command prepares them.
 */
export function setupCommand(project, label) {
  const checks = project.settings?.checks ?? {};
  const command = label === foldersFound(project)[0]?.label ? checks.setup : checks.folders?.[label]?.setup;
  return typeof command === 'string' && command.trim() ? command.trim() : null;
}

/**
 * Runs a setup command in the folder's work tree, with PLAYOUT_OWNER_DIR set to the owner's folder so that a script
 * can link or copy what it needs from there. Nothing is linked or copied by Playout itself.
 * @returns {Promise<string>} the note that says what was done; throws when the command fails
 */
export async function runSetup(project, { command, label, owner, dir, signal }) {
  const result = await runCommand(command, { cwd: dir, timeoutMs: project.settings?.checks?.timeout_ms ?? CHECK_TIMEOUT_MS, signal, env: { PLAYOUT_OWNER_DIR: owner } });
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
export function instructionsFor(project, space, title) {
  const { build, test } = project.settings?.checks ?? {};
  const checks = [build, test].filter(Boolean);
  const lines = [
    `Playout built "${title}" in its own Git work tree. The review found it matches the spec. Nothing is merged yet.`,
    '',
  ];
  for (const part of space.parts) {
    const target = targetOf(project, part);
    lines.push(
      ...(space.parts.length > 1 ? [`## ${named(part)}`] : []),
      `Work tree: ${part.tree}`,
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
    '4. Merge the branch into the target branch. Do not push unless the owner asks.',
    '5. Then remove the work tree (git worktree remove <work tree>) and delete the branch.',
  );
  return lines.join('\n');
}

/** What the owner sees of the work tree: where it is, its branch, and where it merges. */
export function spaceView(project, space, title) {
  return {
    branch: space.branch,
    at: space.at,
    parts: space.parts.map((p) => ({ label: named(p), tree: p.tree, repo: p.top, base: p.base.slice(0, 7), from: p.from, target: targetOf(project, p) })),
    instructions: instructionsFor(project, space, title),
  };
}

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

const isAncestor = (top, a, b) => tryGit(top, 'merge-base', '--is-ancestor', a, b) !== null;

/**
 * Merges the feature's branch back, then removes its work trees and branch. The target is brought into the work
 * tree first, so a conflict stays there and the target only ever moves forward. Where the target is checked out,
 * git moves it only when that leaves the person's uncommitted changes as they are; otherwise nothing is merged.
 * @returns {{ merged: Array<{ label: string, target: string, sha: string }> }}
 */
export async function mergeSpace(project, projectDir, featureId) {
  const space = readSpace(projectDir, featureId);
  if (!space) throw refused('There is no work tree to merge for this feature. Build it first.');
  const plans = [];
  for (const p of space.parts) {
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
  const merged = [];
  for (const p of plans) {
    // What the review's fix rounds left uncommitted in the work tree is part of what was reviewed.
    if (git(p.tree, ['status', '--porcelain'])) {
      git(p.tree, ['add', '-A']);
      git(p.tree, ['commit', '-q', '--no-verify', '--no-gpg-sign', '-m', 'Playout: changes from the review'], AUTHOR);
    }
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
    // The target only moves forward: every commit it had is in what it moves to.
    if (!isAncestor(p.tree, onto, tip)) throw refused(`${p.target} would lose commits in ${named(p)}. Nothing was merged there.`);
    const holder = holderOf(p.top, p.target);
    try {
      // No autostash: git must refuse rather than set the person's changes aside and put them back with conflicts.
      if (holder) git(holder, ['-c', 'merge.autoStash=false', 'merge', '-q', '--ff-only', '--no-autostash', tip]);
      else git(p.top, ['update-ref', `refs/heads/${p.target}`, tip, onto]);
    } catch (error) {
      throw refused(`${p.target} could not be moved in ${named(p)}: ${why(error)} Nothing of yours was changed. Commit or set aside your changes there, or merge with another harness.`);
    }
    merged.push({ label: named(p), target: p.target, sha: tip.slice(0, 7) });
  }
  for (const p of plans) removeTree(p, space.branch);
  fs.rmSync(spaceFile(projectDir, featureId), { force: true });
  return { merged };
}
