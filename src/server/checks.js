// Runs only the commands configured by the project owner.
import fs from 'node:fs';
import path from 'node:path';

import { CHECK_TIMEOUT_MS, runCommand } from './command.js';
import { folders, writeScreensManifest } from './shots.js';
import { now } from './stage.js';
import { addMetric, foldersFound, localFeatureDir, readJson, repoFiles, writeJson } from './store.js';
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

/**
 * What each file of every folder looks like now (size and time), to tell later which folders a build changed.
 * A folder inside another one counts for itself only. Null with one folder: then nothing needs telling apart.
 * ponytail: size and modified time, not contents; hash the files if an edit that keeps both ever goes unseen.
 */
export function folderPrints(project) {
  const found = foldersFound(project);
  if (found.length < 2) return null;
  const within = (dir, parent) => { const rel = path.relative(parent, dir); return rel && !rel.startsWith('..') && !path.isAbsolute(rel); };
  return Object.fromEntries(found.map((f) => {
    const nested = found.filter((o) => within(o.dir, f.dir)).map((o) => path.relative(f.dir, o.dir).split(path.sep).join('/') + '/');
    const prints = {};
    for (const file of repoFiles(f.dir)) {
      if (nested.some((n) => file.startsWith(n))) continue;
      const stat = fs.statSync(path.join(f.dir, file), { throwIfNoEntry: false });
      if (stat) prints[file] = `${stat.size}:${stat.mtimeMs}`;
    }
    return [f.label, prints];
  }));
}

/** The labels of the folders whose files differ from `before` (folderPrints), and notes them for the feature. */
export function noteChanged(ctx, before) {
  if (!before) return [];
  const after = folderPrints(ctx.project) ?? {};
  const differ = (a = {}, b = {}) => Object.keys(a).length !== Object.keys(b).length || Object.entries(a).some(([k, v]) => b[k] !== v);
  const labels = Object.keys(after).filter((label) => differ(before[label], after[label]));
  if (labels.length) {
    const was = changedFolders(ctx) ?? [];
    writeJson(changedFile(ctx), [...was, ...labels.filter((l) => !was.includes(l))]);
  }
  return labels;
}

const changedFile = (ctx) => path.join(localFeatureDir(ctx.projectDir, ctx.featureId), 'out', 'changed-folders.json');

/** The labels of the folders Playout's builds of this feature changed, or null when none was noted. */
export const changedFolders = (ctx) => readJson(changedFile(ctx), null);

/**
 * The folders whose checks run: the first folder's always, and another folder's when it changed. `changed` is
 * null when nobody noted what changed (a build outside Playout): then every folder's checks run.
 */
export const checkedFolders = (project, changed) => folderChecks(project).filter((f, i) => i === 0 || !changed || changed.includes(f.label));

/** Changed folders that have no check: nothing proves the work there. */
export const uncoveredFolders = (project, changed) => folderChecks(project).filter((f) => f.label && changed?.includes(f.label) && !covered(f)).map((f) => f.label);

/** Changed folders other than the first that have a check. */
export const otherChecked = (project, changed) => folderChecks(project).slice(1).filter((f) => changed?.includes(f.label) && covered(f)).map((f) => f.label);

/**
 * The same build, test, and screenshot checks serve review and a build handed back by an agent, in the first
 * folder and in each changed folder that has them (`changed`: labels; by default what this feature's builds changed).
 * A result names its `folder` when the project has more than one.
 */
export async function runProjectChecks(ctx, { stage = 'review', shots, changed = changedFolders(ctx) } = {}) {
  const { timeout_ms: timeoutMs = CHECK_TIMEOUT_MS } = ctx.project.settings.checks ?? {};
  const results = [];
  for (const { label, dir, commands } of checkedFolders(ctx.project, changed)) {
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
      const result = { name, ...where, ...(await runCommand(command, { cwd: dir, timeoutMs, signal: ctx.signal })) };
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
