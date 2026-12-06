// Runs only the commands configured by the project owner.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { updateFolders } from '../core/updates.js';
import { CHECK_TIMEOUT_MS, runCommand } from './command.js';
import { folders, writeScreensManifest } from './shots.js';
import { now } from './stage.js';
import { addMetric, foldersFound, localFeatureDir, readJson, writeJson } from './store.js';
import { workDir } from './folders.js';

const LABELS = { build: 'Build', test: 'Tests', screens: 'Screenshots' };
const quote = (file) => process.platform === 'win32' ? `"${file}"` : `'${file.replaceAll("'", "'\\''")}'`;

export function stopIfAsked(ctx, stage) {
  if (ctx.signal?.aborted) throw new Error(`the ${stage} was stopped`);
}

export function checkFailure(result) {
  if (result.timed_out) return `${result.cmd} timed out`;
  if (result.code === 0) return `${result.cmd} did not take all screenshots`;
  return `${result.cmd} failed${result.code === null ? '' : ` (exit ${result.code})`}`;
}

// ---------- each folder's checks (PL-029) ----------

/**
 * Each folder's checks, the first folder first: it has the build, test and screenshot commands of "checks", as a
 * project with one folder always had. Another folder has the build and test commands under "checks.folders", by
 * its label. `label` is null when the project has one folder or none.
 * @returns {Array<{ label: string|null, dir: string|null, commands: { build?: string, test?: string, screens?: string } }>}
 */
export function folderChecks(project) {
  const checks = project.settings.checks ?? {};
  const [first, ...others] = foldersFound(project);
  const many = others.length > 0;
  return [
    { label: many ? first.label : null, dir: workDir(project), commands: { build: checks.build, test: checks.test, screens: checks.screens } },
    ...others.map((f) => {
      const { build, test } = checks.folders?.[f.label] ?? {};
      return { label: f.label, dir: f.dir, commands: { build, test } };
    }),
  ];
}

const covered = (f) => Object.values(f.commands).some(Boolean);

const GIT_TIMEOUT_MS = 30_000;
/** Past this many files a folder outside git is not walked to the end: it counts as changed. */
export const WALK_CAP = 20_000;
const SKIPPED = new Set(['node_modules', 'build', 'DerivedData', 'dist', 'target', 'Pods', 'vendor', 'xcuserdata']);

const git = (cwd, args) => new Promise((resolve, reject) => {
  execFile('git', ['--no-optional-locks', '-c', 'core.quotepath=false', ...args], {
    cwd, timeout: GIT_TIMEOUT_MS, maxBuffer: 256 * 1024 * 1024, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_INDEX_FILE: undefined },
  }, (error, stdout) => (error ? reject(error) : resolve(String(stdout))));
});

const stamp = async (file) => {
  const stat = await fs.promises.stat(file).catch(() => null);
  return stat ? `${stat.size}:${stat.mtimeMs}` : 'gone';
};

/**
 * A git folder: the tree HEAD has for it, and git's list of its changed files with their size and time. Only the
 * files git already sees as changed are looked at, so a big repository costs what its changes cost. Null when the
 * folder is not under git, or git did not answer in time.
 */
async function gitPrint(dir, nested) {
  try {
    const [top, tree, status] = await Promise.all([
      git(dir, ['rev-parse', '--show-toplevel']).then((s) => s.trim()),
      git(dir, ['rev-parse', 'HEAD:./']).then((s) => s.trim(), () => 'no commit'),
      git(dir, ['status', '--porcelain', '-z', '--untracked-files=all', '--', '.']),
    ]);
    const entries = [];
    const parts = status.split('\0');
    for (let i = 0; i < parts.length; i++) {
      const entry = parts[i];
      if (!entry) continue;
      const file = entry.slice(3);
      if (/^[RC]/.test(entry)) i++; // a rename or copy names where it came from next
      if (nested.some((n) => path.join(top, file).startsWith(n))) continue;
      entries.push(`${entry.slice(0, 2)} ${file} ${await stamp(path.join(top, file))}`);
    }
    return `git ${tree}\n${entries.sort().join('\n')}`;
  } catch {
    return null;
  }
}

/** A folder outside git: every file's size and time, walked without blocking. Null past WALK_CAP files. */
async function walkPrint(dir, nested, cap) {
  const lines = [];
  const walk = async (folder) => {
    const entries = await fs.promises.readdir(folder, { withFileTypes: true }).catch(() => []);
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        if (!entry.name.startsWith('.') && !SKIPPED.has(entry.name) && !nested.some((n) => full + path.sep === n)) {
          if (!(await walk(full))) return false;
        }
      } else if (entry.isFile() && entry.name !== '.DS_Store') {
        if (lines.length >= cap) return false;
        lines.push(`${path.relative(dir, full)} ${await stamp(full)}`);
      }
    }
    return true;
  };
  return (await walk(dir)) ? `files\n${lines.join('\n')}` : null;
}

/**
 * A short print of each folder now, to tell later which folders a build changed: from git where the folder is
 * under git, else from its files' sizes and times. A folder inside another one counts for itself only. A null
 * print (too many files outside git) always counts as changed. Null with one folder: nothing needs telling apart.
 * ponytail: size and modified time, not contents; hash the files if an edit that keeps both ever goes unseen.
 */
export async function folderPrints(project, { cap = WALK_CAP } = {}) {
  const found = foldersFound(project);
  if (found.length < 2) return null;
  const within = (dir, parent) => { const rel = path.relative(parent, dir); return rel && !rel.startsWith('..') && !path.isAbsolute(rel); };
  // Real paths, as git gives them (a temporary folder on a Mac is under a link).
  const real = (dir) => { try { return fs.realpathSync.native(dir); } catch { return dir; } };
  const prints = await Promise.all(found.map(async (f) => {
    const dir = real(f.dir);
    const nested = found.filter((o) => within(o.dir, f.dir)).map((o) => real(o.dir) + path.sep);
    return [f.label, (await gitPrint(dir, nested)) ?? (await walkPrint(dir, nested, cap))];
  }));
  return Object.fromEntries(prints);
}

/** The labels of the folders whose print in `after` differs from `before`. A null print always does. */
export const changedLabels = (before, after) => Object.keys(after).filter((label) => after[label] === null || before[label] === null || after[label] !== before[label]);

/** The labels of the folders whose print differs from `before` (folderPrints), and notes them for the feature. */
export async function noteChanged(ctx, before, options) {
  if (!before) return [];
  const labels = changedLabels(before, (await folderPrints(ctx.project, options)) ?? {});
  if (labels.length) {
    const was = readJson(changedFile(ctx), []);
    writeJson(changedFile(ctx), [...was, ...labels.filter((l) => !was.includes(l))]);
  }
  return labels;
}

const changedFile = (ctx) => path.join(localFeatureDir(ctx.projectDir, ctx.featureId), 'out', 'changed-folders.json');

/**
 * The folders outside builds' updates name (PL-083), matched to the project's labels whatever their case:
 * `known` (null when no update names any) and `unknown`, the names no folder of the project has.
 */
export function toldFolders(ctx) {
  const named = updateFolders(ctx.record);
  if (!named) return { known: null, unknown: [] };
  const labels = foldersFound(ctx.project).map((f) => f.label);
  const find = (name) => labels.find((l) => l.toLowerCase() === name.toLowerCase());
  return { known: [...new Set(named.map(find).filter(Boolean))], unknown: named.filter((name) => !find(name)) };
}

/**
 * The labels of the folders this feature's builds changed: Playout's own, noted, and those outside builds' updates
 * name (PL-083). Null when neither says.
 */
export function changedFolders(ctx) {
  const noted = readJson(changedFile(ctx), null);
  const { known } = toldFolders(ctx);
  return noted || known ? [...new Set([...(noted ?? []), ...(known ?? [])])] : null;
}

/** What a review checks: what changed, or null (every folder) when an update names a folder the project lacks. */
const reviewedFolders = (ctx) => (toldFolders(ctx).unknown.length ? null : changedFolders(ctx));

/**
 * The folders whose checks run: the first folder's (unless `first` is false: its checks already passed), and
 * another folder's when it changed. `changed` is null when nobody said what changed (a build outside Playout that named no folders):
 * then every folder's checks run.
 */
export const checkedFolders = (project, changed, { first = true } = {}) => folderChecks(project).filter((f, i) => (i === 0 ? first : !changed || changed.includes(f.label)));

/** Changed folders that have no check: nothing proves the work there. */
export const uncoveredFolders = (project, changed) => folderChecks(project).filter((f) => f.label && changed?.includes(f.label) && !covered(f)).map((f) => f.label);

/** Changed folders other than the first that have a check. */
export const otherChecked = (project, changed) => folderChecks(project).slice(1).filter((f) => changed?.includes(f.label) && covered(f)).map((f) => f.label);

/**
 * The same build, test, and screenshot checks serve review and a build handed back by an agent, in the first
 * folder and in each changed folder that has them (`changed`: labels; by default what this feature's builds changed,
 * or every folder when an outside update names one the project does not have).
 * A result names its `folder` when the project has more than one.
 */
export async function runProjectChecks(ctx, { stage = 'review', shots, changed = reviewedFolders(ctx), first = true } = {}) {
  const { timeout_ms: timeoutMs = CHECK_TIMEOUT_MS } = ctx.project.settings.checks ?? {};
  const results = [];
  for (const { label, dir, commands } of checkedFolders(ctx.project, changed, { first })) {
    const where = label ? { folder: label } : {};
    const send = (name, state, text, details = {}) => ctx.onEvent?.({
      type: 'check', stage, ...ctx.about, text: `${stage === 'build' ? 'Playout: ' : ''}${LABELS[name]}${label ? ` in ${label}` : ''}${text}`,
      check: { name, ...where, state, command: commands[name], ...details },
    });
    let built = true;
    for (const name of ['build', 'test', 'screens']) {
      const configured = commands[name];
      const screens = name === 'screens';
      if (!configured || (screens && stage === 'review' && !ctx.record.stage.layout)) continue;
      stopIfAsked(ctx, stage);
      const out = screens ? (stage === 'review' ? folders(ctx).shots : shots?.out) : null;
      if (out) fs.rmSync(out, { recursive: true, force: true }); // never count earlier pictures
      const why = !built ? 'the build failed' : screens && !out ? 'no screens in these work orders' : null;
      if (why) {
        results.push({ name, ...where, cmd: configured, ok: null, not_run: why, code: null, ms: 0, timed_out: false, output: '' });
        send(name, 'not_run', ` not run: ${why}`, { why });
        continue;
      }
      const command = screens ? `${configured} ${quote(shots?.file ?? writeScreensManifest(ctx))}` : configured;
      const manifest = screens && stage === 'build' ? readJson(shots.file) : null;
      send(name, 'running', `: ${command}`);
      stopIfAsked(ctx, stage);
      const result = { name, ...where, ...(await runCommand(command, { projectDir: ctx.projectDir, configured, cwd: dir, timeoutMs, signal: ctx.signal })) };
      if (manifest && result.ok) {
        const { screens: expected, states } = manifest;
        const missing = expected.flatMap(({ id }) => states.map(({ target, state }) => `${id}__${target}__${state}.png`))
          .filter((file) => !fs.existsSync(path.join(out, file)));
        if (missing.length) {
          result.ok = false;
          result.output += `\nScreenshots not taken: ${missing.join(', ')}`;
        }
      }
      if (name === 'build' && !result.ok) built = false;
      addMetric(ctx.projectDir, ctx.featureId, { stage: `check:${name}`, at: now(), ok: result.ok, ms: result.ms, ...where });
      send(name, result.ok ? 'passed' : 'failed', ` ${result.ok ? 'passed' : result.timed_out ? 'timed out' : result.code === 0 ? 'failed (pictures missing)' : `failed (exit ${result.code})`} in ${Math.round(result.ms / 1000)} s`, { ms: result.ms });
      results.push(result);
      stopIfAsked(ctx, stage);
    }
  }
  return results;
}

/**
 * The surface frames of a feature as one check result beside build, tests and screenshots. Nothing runs:
 * it reports the measurements of `surfaceProjection()` (src/server/capabilities.js). Null when there are no surfaces.
 */
export function surfaceCheckResult(projection) {
  const frames = projection?.frames ?? [];
  if (!frames.length) return null;
  const failing = frames.filter((f) => !f.measured?.ok);
  const lines = frames.map((f) => `${f.target} ${f.form}: ${f.measured?.ok ? 'fits' : (f.measured?.issues ?? []).map((i) => i.text).join('; ')}`);
  return { name: 'surfaces', cmd: 'Surface frames measured at native size', ok: failing.length === 0, code: failing.length ? 1 : 0, ms: 0, timed_out: false, output: lines.join('\n') };
}
