// One measured run of the whole loop: a fresh app from a scaffold, a sample's project and brief,
// unattended pipeline, build and checks, and everything needed to judge it copied beside attempt.json.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

import { runBuild } from './build.js';
import { createFeature, runPipeline, stagesBetween } from './pipeline.js';
import { folders, runChecks } from './review.js';
import { emit, mergeRouting, openContext } from './stage.js';
import { historicalFile, readJson, readText, writeJson } from './store.js';
import { commandProblems, configuredCommands, trustCommands } from './trust.js';

const SKIPPED_DIRS = new Set(['.git', '.playout', 'node_modules', 'build', '.build', 'DerivedData', 'dist', '.tmp', 'xcuserdata']);
const CONFIG_KEYS = ['routing', 'research', 'playbook'];

function copyScaffold(scaffold, app) {
  fs.cpSync(scaffold, app, {
    recursive: true,
    filter: (source) => {
      const name = path.basename(source);
      if (source === scaffold) return true;
      if (name === '.DS_Store' || name.endsWith('.xcuserstate')) return false;
      return !(SKIPPED_DIRS.has(name) && fs.statSync(source).isDirectory());
    },
  });
}

function configure(app, config) {
  const unknown = Object.keys(config).filter((key) => !CONFIG_KEYS.includes(key));
  if (unknown.length) throw new Error(`--config accepts ${CONFIG_KEYS.join(', ')}; it also has ${unknown.join(', ')}`);
  const file = path.join(app, '.playout', 'playout.json');
  const settings = readJson(file);
  if (config.routing) settings.routing = mergeRouting(settings.routing, config.routing);
  if (config.research) settings.research = config.research;
  if (config.playbook) settings.playbook = { ...settings.playbook, ...config.playbook };
  writeJson(file, settings);
}

/** Commits the app as it is now, so the next step can be diffed. This repository exists only for the attempt. */
async function snapshot(app, message) {
  const git = (...args) =>
    promisify(execFile)('git', ['-c', 'user.name=Playout', '-c', 'user.email=playout@localhost', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], {
      cwd: app,
      windowsHide: true,
      maxBuffer: 32 * 1024 * 1024,
    });
  if (!fs.existsSync(path.join(app, '.git'))) await git('init', '--quiet');
  await git('add', '--all');
  await git('commit', '--quiet', '--allow-empty', '--message', message);
}

function totalTokens(runs) {
  const empty = () => ({ input: 0, output: 0, cache_read: 0, cache_write: 0, reasoning: 0, total: 0 });
  const add = (into, usage) => Object.keys(into).forEach((key) => typeof into[key] === 'number' && (into[key] += usage[key] ?? 0));
  const all = empty();
  const byStage = {};
  for (const run of runs) {
    add(all, run.usage);
    add((byStage[run.stage] ??= empty()), run.usage);
  }
  return { ...all, by_stage: byStage };
}

function collect(out, app, featureId) {
  const { feature, local } = folders({ projectDir: app, featureId });
  // The repository's files first, then what this Mac keeps under $PLAYOUT_HOME (newer, so it wins).
  for (const root of [feature, local]) {
    for (const name of ['out', 'shots', 'compare', 'metrics.json', 'review.json']) {
      const source = path.join(root, name);
      if (fs.existsSync(source)) fs.cpSync(source, path.join(out, name), { recursive: true });
    }
  }
  const record = readJson(path.join(feature, 'record.json'));
  const review = readJson(historicalFile(app, featureId, 'review.json'), null);
  const costs = record.runs.map((r) => r.cost_usd).filter((c) => typeof c === 'number');
  return {
    tokens: totalTokens(record.runs),
    cost_usd: costs.length ? costs.reduce((a, b) => a + b, 0) : null,
    stages: record.runs,
    checks: (review?.checks ?? []).map(({ name, ok, ms, not_run }) => ({ name, ok, ms, ...(not_run ? { not_run } : {}) })),
    parts: { found: review?.parts?.found ?? 0, total: review?.parts?.total ?? 0 },
    shots: { ok: review?.shots?.ok ?? 0, total: review?.shots?.total ?? 0 },
  };
}

/**
 * @param {{ scaffold: string, sample: string, out: string, config: string, id?: string, to?: string, trust?: boolean,
 *   onEvent?: Function, deps?: object, signal?: AbortSignal }} options `to` stops after that stage, before the build;
 *   `trust`: the owner looked at the sample's commands and trusts them for this attempt (PL-148)
 * @returns {Promise<object>} what was written to `<out>/attempt.json`; `ok` is false when a step failed
 */
export async function runAttempt({ scaffold, sample, out, config, id, to, trust = false, onEvent = () => {}, deps, signal }) {
  const target = path.resolve(out);
  const app = path.join(target, 'app');
  for (const taken of [app, path.join(target, 'attempt.json')]) {
    if (fs.existsSync(taken)) throw new Error(`${taken} exists already: give every attempt a fresh --out folder`);
  }
  fs.mkdirSync(target, { recursive: true });

  const started = Date.now();
  const attempt = { id: id || path.basename(target), config: null, started: new Date(started).toISOString(), ok: false, failure: null };
  const fail = (at, error) => {
    attempt.failure ??= { at, error };
    emit({ onEvent }, 'note', at, `failed: ${error}`);
  };
  let featureId = null;
  let step = 'config';
  const begin = (name) => {
    step = name;
    emit({ onEvent }, 'step', name, name);
  };

  try {
    attempt.config = readJson(path.resolve(config));
    if (to) stagesBetween({}, undefined, to);
    const source = path.resolve(scaffold);
    const brief = readText(path.join(path.resolve(sample), 'brief.md'));
    if (!brief) throw new Error(`${path.join(sample, 'brief.md')} is missing or empty`);
    fs.writeFileSync(path.join(target, 'brief.md'), brief);
    if (!fs.existsSync(source)) throw new Error(`the scaffold ${source} does not exist`);
    if (!path.relative(source, app).startsWith('..') && !path.isAbsolute(path.relative(source, app))) {
      throw new Error('--out must not be inside the scaffold');
    }

    begin('copy');
    copyScaffold(source, app);
    fs.cpSync(path.join(path.resolve(sample), '.playout'), path.join(app, '.playout'), { recursive: true });
    configure(app, attempt.config);
    // The sample's commands run in the build and the checks: only when the owner trusts them with --trust (PL-148).
    // An attempt that stops before the build (`to`) runs none.
    const settings = readJson(path.join(app, '.playout', 'playout.json'));
    const problems = commandProblems(settings);
    if (problems.length) throw new Error(`the sample's command settings cannot be used: ${problems.join('; ')}`);
    const commands = configuredCommands(settings);
    if (commands.length && !to) {
      const listed = commands.map((c) => `${c.where}: ${c.command}`).join(', ');
      if (!trust) throw new Error(`the sample names commands that run with a shell on this computer (${listed}). Look at them, then add --trust to run them`);
      emit({ onEvent }, 'note', 'copy', `trusted for this attempt: ${listed}`);
      trustCommands(app, commands.map((c) => c.command));
    }
    await snapshot(app, 'scaffold and project files');

    begin('feature');
    featureId = (await createFeature(app, { brief, deps })).id;
    const ctx = openContext(app, featureId, { onEvent, deps, signal });

    begin('pipeline');
    const planned = await runPipeline(ctx, { to, auto: true });
    await snapshot(app, 'spec, wireframes and work orders');
    if (!planned.ok) fail(planned.stopped.stage, planned.stopped.why);
    else if (!to) {
      begin('build');
      try {
        const built = await runBuild(ctx, { standIn: true });
        // `open`: orders whose builder asked something or left a line unmet, with passing checks. The run went on.
        const reached = new Set([...built.built, ...built.open.flatMap((o) => o.orders), ...built.skipped, ...(built.stopped?.orders ?? [])]);
        attempt.build = {
          built: built.built,
          open: built.open,
          skipped: built.skipped,
          stopped: built.stopped?.orders ?? [],
          // Orders the build never reached, because it stopped before them.
          never: ctx.record.stage.plan.orders.map((o) => o.id).filter((id) => !reached.has(id)),
        };
        if (!built.ok) fail('build', built.stopped.why);
      } catch (error) {
        fail('build', error.message);
      }
      await snapshot(app, 'build');

      // Whatever got built is measured, also after a build that stopped early.
      begin('checks');
      // An attempt measures the loop as it was compared before verdicts: the checks alone, no reviewing agent
      // and no fix round, unless the attempt's own settings ask for them.
      ctx.project.settings = { ...ctx.project.settings, review: { agent: false, rounds: 0, ...ctx.project.settings.review } };
      await runChecks(ctx);
      await snapshot(app, 'checks');
    }
  } catch (error) {
    fail(step, error.message);
  }

  let results = { tokens: totalTokens([]), cost_usd: null, stages: [], checks: [], parts: { found: 0, total: 0 }, shots: { ok: 0, total: 0 } };
  try {
    if (featureId) results = collect(target, app, featureId);
  } catch (error) {
    fail('collect', error.message);
  }
  Object.assign(attempt, { ok: !attempt.failure, ended: new Date().toISOString(), ms: Date.now() - started, ...results });
  writeJson(path.join(target, 'attempt.json'), attempt);
  return attempt;
}
