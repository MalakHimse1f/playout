// What Playout does with git around a build. docs/BUILD-RULES.md says it in words; this file does it.
// It never stages, commits, reverts or deletes a person's own changes, never moves a branch other than by adding
// a commit on top, never rewrites history, and never pushes. Every snapshot is built in a throwaway index, so the
// person's index and working tree are only touched where the rules say so.
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { treesHome } from './store.js';

const GIT_TIMEOUT_MS = 120_000;
const AUTHOR = { GIT_AUTHOR_NAME: 'Playout', GIT_AUTHOR_EMAIL: 'playout@localhost', GIT_COMMITTER_NAME: 'Playout', GIT_COMMITTER_EMAIL: 'playout@localhost' };
const LOCK_TRIES = 6;

/** The repositories a build is running in right now: one build per repository. */
const busy = new Set();

function git(cwd, args, { env = {}, input, bytes = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile('git', ['-c', 'core.quotepath=false', '-c', 'advice.addIgnoredFile=false', ...args], {
      cwd,
      ...(bytes ? { encoding: 'buffer' } : {}),
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_INDEX_FILE: undefined, ...env },
      windowsHide: true,
      maxBuffer: 512 * 1024 * 1024,
      timeout: GIT_TIMEOUT_MS,
    }, (error, stdout, stderr) => {
      if (error) {
        const why = String(stderr || error.message).trim().split('\n').slice(-3).join(' ');
        reject(Object.assign(new Error(`git ${args[0]}: ${why}`), { stderr: String(stderr ?? '') }));
      } else resolve(bytes ? stdout : String(stdout));
    });
    if (input !== undefined) child.stdin.end(input);
    else child.stdin.end();
  });
}

/** git, again a few times while another git program holds the index lock (an editor refreshing its status). */
async function gitLocked(cwd, args, options) {
  for (let i = 1; ; i++) {
    try {
      return await git(cwd, args, options);
    } catch (error) {
      if (i >= LOCK_TRIES || !/index\.lock|Unable to create .*lock/i.test(error.message)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 150 * i));
    }
  }
}

const quiet = (promise) => promise.then((out) => out.trim(), () => null);
const nul = (text) => text.split('\0').filter(Boolean);
const stamp = (date) => date.toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
const slug = (text) => String(text ?? 'build').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'build';

const within = (child, parent) => {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};
const same = (a, b) => path.relative(path.resolve(a), path.resolve(b)) === '';

/** git, waited for: only for the two quick questions repoTop asks, so work-trees.js can ask them too. */
const gitNow = (cwd, args) => execFileSync('git', ['-c', 'core.quotepath=false', ...args], {
  cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, timeout: GIT_TIMEOUT_MS,
  env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_INDEX_FILE: undefined },
}).trim();

/**
 * The top of the folder's repository when it is the project's own, or null: the one place that decides whether a
 * folder is under git for a build, and where its repository starts. It is the project's own when its top is the folder
 * itself, lies inside the project folder, or is a build's own work tree (work-trees.js), also for a code folder inside
 * it. One further up is the project's own only when it has the folder's files committed, as a monorepo has a package's
 * (PL-305): a build's work tree is made from that commit. One that only happens to hold the folder further up (a home
 * folder kept in git, say) is not the project's, and a build never touches it; nor one whose top is the home folder or
 * holds it, whatever it has committed.
 * Throws when git refuses the project's own repository.
 */
export function repoTop(dir, projectDir) {
  if (!dir || !fs.existsSync(dir)) return null;
  const real = (p) => (fs.existsSync(p) ? fs.realpathSync.native(p) : path.resolve(p));
  const isOwn = (top) => same(top, real(dir)) || (projectDir && within(top, real(projectDir))) || within(top, real(treesHome()));
  let top;
  try {
    top = path.resolve(real(gitNow(dir, ['rev-parse', '--show-toplevel'])));
  } catch (error) {
    // Git refuses a repository another user owns. The project's own one must not pass for "not under git": the
    // person's changes there would go unsaved. One further up (a home folder kept in git) is not the project's anyway.
    const refused = refusedRepo(error.stderr);
    if (refused && isOwn(path.resolve(refused))) throw new Error(REFUSED);
    return null;
  }
  if (isOwn(top)) return top;
  // A home folder kept in git, or one that holds it, is never the project's, even with the folder's files committed
  // (a `git add .` there once): its work tree would hold the whole home folder, and its snapshot read every file in it.
  if (within(real(os.homedir()), top)) return null;
  try {
    gitNow(dir, ['rev-parse', '--verify', '-q', 'HEAD:./']);
    return top;
  } catch {
    return null;
  }
}

const topOf = async (dir, projectDir) => repoTop(dir, projectDir);

const REFUSED = 'Git will not work in this repository because another user account on this computer owns it. Mark the folder as safe in git, then build.';

/** The repository git refused as owned by another user, from git's own message, or null. */
export function refusedRepo(stderr) {
  return /dubious ownership in repository at '([^']+)'/.exec(String(stderr ?? ''))?.[1] ?? null;
}

const headOf = (top) => quiet(git(top, ['rev-parse', '--verify', '-q', 'HEAD^{commit}']));
const branchOf = (top) => quiet(git(top, ['symbolic-ref', '-q', '--short', 'HEAD']));
const treeOf = (top, commit) => git(top, ['rev-parse', `${commit}^{tree}`]).then((s) => s.trim());

/** Why git is in no state for a build now, or null: a merge, rebase, cherry-pick or revert half done, or conflicts. */
export async function unfinished(top) {
  const gitPath = async (name) => path.resolve(top, (await git(top, ['rev-parse', '--git-path', name])).trim());
  for (const [name, what] of [['MERGE_HEAD', 'a merge'], ['rebase-merge', 'a rebase'], ['rebase-apply', 'a rebase'], ['CHERRY_PICK_HEAD', 'a cherry-pick'], ['REVERT_HEAD', 'a revert']]) {
    if (fs.existsSync(await gitPath(name))) return `The repository is in the middle of ${what}. Finish it or end it, then build.`;
  }
  const conflicts = nul(await git(top, ['diff', '--name-only', '--diff-filter=U', '-z']));
  if (conflicts.length) return 'The repository has files with merge conflicts. Settle them, then build.';
  return null;
}

/** Playout's own folder, when it lives inside the repository: never committed, saved or put back by a build. */
function excludesFor(top, projectDir) {
  if (!projectDir) return [];
  const own = path.relative(top, path.join(path.resolve(projectDir), '.playout')).split(path.sep).join('/');
  return own && !own.startsWith('..') && !path.isAbsolute(own) ? [own] : [];
}

/** `pathspecs` are what a snapshot leaves out by name: git refuses to be told to leave out a path it ignores anyway. */
async function makeRepo(top, excludes) {
  const left = (p) => excludes.some((e) => p === e || p.startsWith(`${e}/`));
  const named = [];
  for (const e of excludes) if ((await quiet(git(top, ['check-ignore', '-q', '--no-index', '--', e]))) === null) named.push(e);
  return { top, excludes, left, pathspecs: named.map((e) => `:(top,exclude)${e}`) };
}

/**
 * The working tree as git would commit it, built in a throwaway index: tracked and untracked files that git
 * does not ignore. Neither the person's index nor any file changes.
 */
async function snapshot(repo) {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'playout-index-'));
  const index = path.join(dir, 'index');
  try {
    const real = path.resolve(repo.top, (await git(repo.top, ['rev-parse', '--git-path', 'index'])).trim());
    if (fs.existsSync(real)) fs.copyFileSync(real, index); // its file times make the pass quick
    const env = { GIT_INDEX_FILE: index };
    await git(repo.top, ['add', '--all', '--', '.', ...repo.pathspecs], { env });
    return (await git(repo.top, ['write-tree'], { env })).trim();
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** The paths that differ between two trees, Playout's folder left out. */
async function changed(repo, a, b) {
  if (a === b) return [];
  return nul(await git(repo.top, ['diff-tree', '-r', '-z', '--name-only', '--no-renames', a, b])).filter((p) => !repo.left(p));
}

/** Every file of a tree: path → the line `git ls-tree` gives for it. */
async function filesOf(repo, tree) {
  const map = new Map();
  for (const line of nul(await git(repo.top, ['ls-tree', '-r', '-z', '--full-tree', tree]))) map.set(line.slice(line.indexOf('\t') + 1), line);
  return map;
}

/** The index entries that make `paths` read as they do in `tree`: removed where the tree has no such file. */
async function entries(repo, tree, paths, zero) {
  const files = await filesOf(repo, tree);
  return paths.map((p) => files.get(p) ?? `0 ${zero}\t${p}`).join('\0') + '\0';
}

/** A commit of `paths` as they are in `from`, on top of `parent`, the rest of `parent` left as it is. */
async function commitPaths(repo, { parent, from, paths, message, zero }) {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'playout-index-'));
  const env = { GIT_INDEX_FILE: path.join(dir, 'index') };
  try {
    await git(repo.top, ['read-tree', parent], { env });
    await git(repo.top, ['update-index', '-z', '--index-info'], { env, input: await entries(repo, from, paths, zero) });
    const tree = (await git(repo.top, ['write-tree'], { env })).trim();
    return (await git(repo.top, ['commit-tree', tree, '-p', parent, '--no-gpg-sign', '-F', '-'], { env: AUTHOR, input: message })).trim();
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** A commit of a whole tree on top of `parent`, kept by a ref: nothing in the working tree moves. */
async function saveTree(repo, { tree, parent, message, ref, zero }) {
  const sha = (await git(repo.top, ['commit-tree', tree, ...(parent ? ['-p', parent] : []), '--no-gpg-sign', '-F', '-'], { env: AUTHOR, input: message })).trim();
  let name = ref;
  for (let n = 2; await quiet(git(repo.top, ['rev-parse', '--verify', '-q', name])); n++) name = `${ref}-${n}`;
  await git(repo.top, ['update-ref', '-m', 'Playout: saved work', name, sha, zero]);
  return { ref: name, sha };
}

/**
 * The exact bytes of a person's changed files as they are now, kept as git objects: path → blob. Line-ending
 * rules (core.autocrlf, .gitattributes) are not applied, so a stop can put each file back as it was, not as git
 * would write it.
 */
async function keepBytes(top, paths) {
  const NL = String.fromCharCode(10);
  const files = [...paths].filter((p) => !p.includes(NL) && fs.lstatSync(path.join(top, ...p.split('/')), { throwIfNoEntry: false })?.isFile());
  if (!files.length) return new Map();
  const shas = (await git(top, ['hash-object', '-w', '--no-filters', '--stdin-paths'], { input: files.join(NL) + NL })).trim().split(NL);
  return new Map(files.map((p, i) => [p, shas[i]]));
}

/**
 * What a person should know before a build: whether the folder is under git, the branch and its last commit,
 * and how many files have uncommitted changes. Reads only.
 * @returns {Promise<{ git: boolean, branch?: string|null, head?: { sha: string, subject: string }|null, dirty?: number, problem?: string|null }>}
 */
export async function repoStatus(repoDir, projectDir) {
  const top = await topOf(repoDir, projectDir);
  if (!top) return { git: false };
  const repo = await makeRepo(top, excludesFor(top, projectDir));
  const head = await headOf(top);
  const problem = busy.has(top) ? 'A build is already running in this repository.' : !head ? 'The repository has no commits yet. Make a first commit, then build.' : await unfinished(top);
  let dirty = 0;
  if (head) {
    const now = await snapshot(repo);
    const staged = nul(await git(top, ['diff-index', '--cached', '-z', '--name-only', '--no-renames', 'HEAD'])).filter((p) => !repo.left(p));
    dirty = new Set([...(await changed(repo, await treeOf(top, head), now)), ...staged]).size;
  }
  return {
    git: true,
    branch: await branchOf(top),
    head: head ? { sha: head.slice(0, 7), subject: (await git(top, ['log', '-1', '--format=%s', head])).trim() } : null,
    dirty,
    problem,
  };
}

/**
 * What a person should know before a build, for each of the project's folders: its label and what repoStatus
 * says. Two folders in one repository share it, and the second says so with `same`. Reads only.
 * @param {Array<{ label: string, dir: string }>} folders
 */
export async function foldersStatus(folders, projectDir) {
  const seen = new Map();
  const out = [];
  for (const { label, dir } of folders) {
    const top = await topOf(dir, projectDir).catch(() => null);
    if (top && seen.has(top)) { out.push({ label, git: true, same: seen.get(top) }); continue; }
    if (top) seen.set(top, label);
    out.push({ label, ...(await repoStatus(dir, projectDir)) });
  }
  return out;
}

/**
 * Takes every folder's repository for one build (docs/BUILD-RULES.md holds in each), or throws, taking none,
 * when git is in no state for a build in one of them. Folders in one repository share its guard.
 * `parts` are the repositories under git, each with the `labels` of its folders; `plain` the labels of folders
 * that are not under git. Call `release()` when the build ends.
 * @param {{ folders: Array<{ label: string, dir: string }>, projectDir?: string, name?: string, now?: Date }} options
 */
export async function guardFolders({ folders, projectDir, name, now = new Date() }) {
  const parts = [];
  const plain = [];
  const release = () => parts.forEach((p) => p.guard.release());
  try {
    for (const { label, dir } of folders) {
      const top = await topOf(dir, projectDir);
      const shared = top && parts.find((p) => p.guard.top === top);
      if (shared) { shared.labels.push(label); continue; }
      const guard = await guardRepo({ repoDir: dir, projectDir, name, now });
      if (guard) parts.push({ labels: [label], guard });
      else plain.push(label);
    }
  } catch (error) {
    release();
    throw error;
  }
  const named = (part) => part.labels.join(' and ');
  return {
    parts: parts.map((p) => ({ label: named(p), top: p.guard.top, branch: p.guard.branch, head: p.guard.head, theirs: p.guard.theirs, before: p.guard.before })),
    plain,
    /** One commit in each repository where something changed: [{ label, sha?, files, kept, moved? }]. */
    async commit(message) {
      const made = [];
      for (const part of parts) made.push({ label: named(part), ...(await part.guard.commit(message)) });
      return made;
    },
    commits: () => parts.flatMap((p) => p.guard.commits().map((c) => ({ label: named(p), ...c }))),
    /**
     * Saves and puts back in every repository, one after the other: [{ label, ...what stop() says }], or
     * { label, failed } for one whose clean-up did not finish. The others are still cleaned up.
     */
    async stop(say = () => {}) {
      const done = [];
      for (const part of parts) {
        try {
          done.push({ label: named(part), ...(await part.guard.stop((phase, about = {}) => say(phase, { ...about, label: named(part) }))) });
        } catch (error) {
          done.push({ label: named(part), failed: error.message });
        }
      }
      return done;
    },
    release,
  };
}

/**
 * Takes the repository for one build, or returns null when the folder is not under git (then nothing is
 * committed, saved or put back). Throws when git is in no state for a build. Call `release()` when the build ends.
 * @param {{ repoDir: string, projectDir?: string, name?: string, now?: Date }} options
 */
export async function guardRepo({ repoDir, projectDir, name, now = new Date() }) {
  const top = await topOf(repoDir, projectDir);
  if (!top) return null;
  if (busy.has(top)) throw new Error('A build is already running in this repository. Wait for it or stop it.');
  const head = await headOf(top);
  if (!head) throw new Error('The repository has no commits yet. Make a first commit, then build.');
  const problem = await unfinished(top);
  if (problem) throw new Error(problem);
  busy.add(top);
  try {
    const repo = await makeRepo(top, excludesFor(top, projectDir));
    const zero = '0'.repeat(head.length);
    const start = await snapshot(repo);
    const staged = nul(await git(top, ['diff-index', '--cached', '-z', '--name-only', '--no-renames', 'HEAD'])).filter((p) => !repo.left(p));
    // A person's own work: changed or staged before the build began. Playout never commits it, never puts it back.
    const theirs = new Set([...(await changed(repo, await treeOf(top, head), start)), ...staged]);
    const when = stamp(now);
    let before = null;
    if (theirs.size) {
      const saved = await saveTree(repo, { tree: start, parent: head, ref: `refs/playout/before/${slug(name)}-${when}`, zero,
        message: `Playout: your uncommitted changes, saved before a build\n\n${theirs.size} file(s). Nothing was changed in your working tree.\n` });
      before = { ...saved, files: theirs.size };
    }
    const exact = await keepBytes(top, theirs);
    const state = { head, checkpoint: start, commits: [] };
    let released = false;

    return {
      top,
      branch: await branchOf(top),
      head: head.slice(0, 7),
      theirs: [...theirs],
      before,

      /**
       * After a step whose orders are all done: one commit of what changed since the last one, on the current
       * branch. Files the person had changed are left out, and so is any agent change to them.
       * @returns {Promise<{ sha?: string, files: string[], kept: string[], moved?: boolean }>}
       */
      async commit({ title, lines = [] }) {
        const current = await snapshot(repo);
        const touched = await changed(repo, state.checkpoint, current);
        const files = touched.filter((p) => !theirs.has(p));
        const kept = touched.filter((p) => theirs.has(p));
        const nowHead = await headOf(top);
        if (nowHead !== state.head) return { files: [], kept, moved: true };
        state.checkpoint = current;
        if (!files.length) return { files, kept };
        const message = [`Playout: ${title}`, '', ...lines, '', 'Built by coding agents in Playout. Not pushed.', ''].join('\n');
        const sha = await commitPaths(repo, { parent: state.head, from: current, paths: files, message, zero });
        await git(top, ['update-ref', '-m', `Playout: ${title}`, 'HEAD', sha, state.head]);
        // The index follows the new commit for these files only, so they read as committed and nothing else moves.
        await gitLocked(top, ['update-index', '-z', '--index-info'], { input: await entries(repo, sha, files, zero) });
        await quiet(gitLocked(top, ['update-index', '-q', '--refresh']));
        state.head = sha;
        state.commits.push({ sha: sha.slice(0, 7), title, files: files.length });
        return { sha: sha.slice(0, 7), files, kept };
      },

      /** The commits this build made so far. */
      commits: () => [...state.commits],

      /**
       * After a stop: saves the working tree on a new branch, then puts the files the agents changed since the
       * last commit back as they were, and deletes the files they added. The person's own changes are in the
       * last checkpoint, so they come back as they were. If someone moved the branch meanwhile, nothing is put back.
       * @param {(phase: string, about?: object) => void} [say] hears each phase as it starts
       * @returns {Promise<{ branch: string|null, files: number, restored: string[], removed: string[], left: string[], moved?: boolean }>}
       */
      async stop(say = () => {}) {
        say('saving');
        const current = await snapshot(repo);
        const touched = await changed(repo, state.checkpoint, current);
        if (!touched.length) return { branch: null, files: 0, restored: [], removed: [], left: [] };
        const nowHead = await headOf(top);
        const saved = await saveTree(repo, { tree: current, parent: nowHead, zero, ref: `refs/heads/playout/stopped-${slug(name)}-${when}`,
          message: `Playout: unfinished work, saved when a build was stopped\n\nThe whole working tree at that moment, ${touched.length} file(s) changed by the build since its last commit.\n` });
        const branch = saved.ref.replace(/^refs\/heads\//, '');
        say('saved', { branch, files: touched.length });
        if (nowHead !== state.head) return { branch, files: touched.length, restored: [], removed: [], left: touched, moved: true };

        say('reverting');
        const before = await filesOf(repo, state.checkpoint);
        const restored = touched.filter((p) => before.has(p));
        const removed = touched.filter((p) => !before.has(p));
        // A file whose index entry already holds the checkpoint's version comes back from the index, which keeps
        // git's record of it fresh; any other (a person's changed file) comes from the checkpoint itself.
        const indexed = new Map(nul(await git(top, ['ls-files', '-s', '-z'])).map((line) => {
          const [meta, p] = [line.slice(0, line.indexOf('\t')), line.slice(line.indexOf('\t') + 1)];
          return [p, meta.split(' ')[1]];
        }));
        const blob = (p) => before.get(p).split('\t')[0].split(' ')[2];
        const fromIndex = restored.filter((p) => indexed.get(p) === blob(p));
        const fromCheckpoint = restored.filter((p) => indexed.get(p) !== blob(p));
        const restore = (list, source) => list.length && git(top, ['restore', ...source, '--worktree', '--pathspec-from-file=-', '--pathspec-file-nul'],
          { env: { GIT_LITERAL_PATHSPECS: '1' }, input: list.join('\0') + '\0' });
        await restore(fromIndex, []);
        await restore(fromCheckpoint, [`--source=${state.checkpoint}`]);
        // git writes a file back through its line-ending rules; a person's own file goes back byte for byte.
        for (const p of restored) {
          if (exact.has(p)) fs.writeFileSync(path.join(top, ...p.split('/')), await git(top, ['cat-file', 'blob', exact.get(p)], { bytes: true }));
        }
        for (const p of removed) {
          const file = path.join(top, ...p.split('/'));
          if (fs.lstatSync(file, { throwIfNoEntry: false })?.isDirectory() === false) fs.rmSync(file, { force: true });
        }
        // Proof, not hope: the tree must read as the last checkpoint again.
        const left = await changed(repo, state.checkpoint, await snapshot(repo));
        return { branch, files: touched.length, restored, removed, left };
      },

      release() {
        if (released) return;
        released = true;
        busy.delete(top);
      },
    };
  } catch (error) {
    busy.delete(top);
    throw error;
  }
}
