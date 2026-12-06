// The command line. Progress goes to stderr, results to stdout.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { runAttempt } from './attempt.js';
import { OWN, choose, specVersion, writeOwn } from '../core/record.js';
import { conceptOf } from '../core/concept.js';
import { PREVIOUS_PROTOTYPE_FILE, PROTOTYPE_FILE } from './prototype.js';
import { runBuild } from './build.js';
import { createFeature, exportOutputs, runPipeline } from './pipeline.js';
import { runChecks } from './review.js';
import { reviewSettings } from '../core/verdicts.js';
import { actor, openContext, update, useDetect } from './stage.js';
import { addProject, historicalFile, listProjects, readJson, readProject, readText } from './store.js';
import { commandLines, commandsHold, trustCommands } from './trust.js';
import { holdSpace, markSpace, openSpace } from './work-trees.js';

const USAGE = `Usage: playout <command> [options]

  serve [--port N] [--share] [--open] [<dir> <feature>]   the web app (also: playout with no command)
  init <dir> [--name N] [--kit K] [--targets iphone/portrait,duo/closed]
  projects
  new <dir> --brief <file|text> [--title T] [--id ID] [--size fix|improvement|feature] [--mode single|standard]
  run <dir> <feature> [--from S] [--to S] [--auto] [--config routing.json]
  choose <dir> <feature> <decision> <option> [--note T]   pick a proposed option, with an optional note
  choose <dir> <feature> <decision> --own <text>          answer in your own words; run prices it before layout
                                                          (--own=<text> when the words start with a dash)
  choose <dir> <feature> <decision> --own-file <file>     the same, with the words read from a file
  build <dir> <feature> [--order <id>]... [--config routing.json] [--all]
                                                          --order builds only the named orders; --all also builds a person's
  review <dir> <feature> [--config routing.json]
  export <dir> <feature>
  attempt --scaffold <dir> --sample <dir> --out <dir> --config <file> [--id ID] [--to S] [--trust]
                                                          --trust runs the sample's commands (look at them first)
  trust <dir> [--yes]                                     shows the project's commands not yet trusted on this computer;
                                                          --yes trusts them, so builds and reviews may run them
  providers                                               what is installed and signed in

  --json   print the result as JSON`;

const text = { type: 'string' };
const flag = { type: 'boolean' };
const OPTIONS = {
  port: text, share: flag, open: flag, name: text, kit: text, targets: text, brief: text, title: text, id: text,
  size: text, mode: text, own: text, 'own-file': text, note: text,
  from: text, to: text, auto: flag, config: text, all: flag, yes: flag, trust: flag, order: { type: 'string', multiple: true }, scaffold: text, sample: text, out: text, json: flag, help: flag,
};

// Registration seam so Wave 2 packages (e.g. `profile`, `mcp`) register CLI commands without editing cli.js.
const EXTRA_COMMANDS = new Map(); // name -> { usage?, options?, run }

export function registerCliCommand(name, spec) {
  if (typeof name !== 'string' || !name.trim() || Object.hasOwn(COMMANDS, name)) {
    throw new Error(`Cannot register CLI command "${name}".`);
  }
  if (!spec || typeof spec.run !== 'function') throw new Error('CLI command requires a run function.');
  EXTRA_COMMANDS.set(name, spec);
}

export function unregisterCliCommand(name) {
  EXTRA_COMMANDS.delete(name);
}

class UsageError extends Error {}

const required = (value, what) => {
  if (!value) throw new UsageError(`missing ${what}`);
  return value;
};

/** "iphone,duo/closed,duo/open-landscape" → targets with their states; a bare target gets its usual states. */
export function parseTargets(list) {
  if (!list) return undefined;
  const targets = new Map();
  for (const item of list.split(',').map((s) => s.trim()).filter(Boolean)) {
    const [id, state] = item.split('/');
    const states = targets.get(id) ?? [];
    if (state) states.push(state);
    targets.set(id, states);
  }
  return [...targets].map(([id, states]) => (states.length ? { id, states } : id));
}

function routingFrom(file) {
  if (!file) return undefined;
  const config = readJson(path.resolve(file));
  return config.routing ?? config;
}

const progress = (event) => process.stderr.write(`[${event.stage}] ${event.text}\n`);

/** What to do from the command line about each reason a run waits for people (pipeline.js WAITING). */
const WAITING_HINTS = {
  facts: 'Confirm them in the Decide step, or run with --auto.',
  concept: 'Run with --from decisions to redraw them.',
  decisions: 'Choose them with playout choose, or run with --auto.',
};

/** The last line of `playout run`: how the run ended, and what to do when it waits for people. */
export function runEnd(result) {
  if (result.stopped) return `stopped at ${result.stopped.stage}: ${result.stopped.why}`;
  if (!result.waiting) return 'done';
  const hint = WAITING_HINTS[result.waiting.reason];
  return `waiting before ${result.waiting.stage}: ${result.waiting.why}.${hint ? ` ${hint}` : ''}`;
}

function context(args, values, signal) {
  const dir = required(args[0], '<dir>');
  return openContext(dir, required(args[1], '<feature>'), { routing: routingFrom(values.config), onEvent: progress, signal });
}

/**
 * Builds and reviews run the project's commands only once the owner trusted them on this computer (PL-148); otherwise
 * nothing starts and the error lists them with the command that trusts them.
 */
function holdCommands(project) {
  const hold = commandsHold(project);
  if (!hold) return;
  if (hold.reason === 'bad-commands') throw new Error(hold.message);
  const listed = commandLines(hold.commands).join('\n');
  throw new Error(`this project's commands are not trusted on this computer yet:\n${listed}\nThey run with a shell when Playout builds and checks. Look at them, then run: playout trust "${project.dir}" --yes`);
}

const seconds = (ms) => `${Math.round(ms / 1000)} s`;
const runLine = (r) => `${r.ok ? 'ok    ' : 'FAILED'} ${r.stage.padEnd(10)} ${seconds(r.ms).padStart(6)} ${String(r.usage.total).padStart(9)} tokens${r.note ? `  ${r.note}` : ''}`;

function checkLines(review) {
  return [
    ...review.checks.map((c) => (c.not_run ? `not run ${c.name.padEnd(8)} ${c.not_run}` : `${c.ok ? 'ok    ' : 'FAILED'} ${c.name.padEnd(8)} ${seconds(c.ms)}`)),
    review.checks.length ? null : 'no check commands: add "checks" to .playout/playout.json',
    review.parts ? `drawing IDs  ${review.parts.found} of ${review.parts.total} located in source` : null,
    review.shots ? `shots  ${review.shots.ok} of ${review.shots.total} taken` : null,
    review.review?.verdict ? `review ${review.review.verdict}, ${review.review.findings.length} finding(s)` : null,
    ...(review.scenarios ?? []).map((s) => `${VERDICT_MARK[s.v]} ${s.id}: ${s.why}`),
    ...(review.rounds ?? []).map((r) => `round ${r.n} ${r.ok ? 'ok    ' : 'FAILED'} ${r.scenarios.join(', ') || 'failed checks'}`),
    review.stopped ? `stopped: ${STOPPED[review.stopped]}` : null,
  ].filter(Boolean);
}

const VERDICT_MARK = { met: 'met    ', missed: 'MISSED ', unknown: 'unknown' };
const STOPPED = { rounds: 'the fix rounds are used up', allowance: 'the agent time reached the allowance', off: 'fix rounds are off', outside: 'built outside Playout, so misses wait for a person' };

/** The web server is a separate module; until it exists there is nothing to serve. */
async function serve(args, values) {
  const module = new URL('./http.js', import.meta.url);
  if (!fs.existsSync(module)) return { ok: false, data: { error: 'web app not built yet' }, lines: ['web app not built yet'] };
  const { startServer } = await import(module.href);
  await startServer({ port: values.port ? Number(values.port) : undefined, share: values.share, open: values.open, projectDir: args[0], featureId: args[1] });
  return { ok: true, lines: [] };
}

/** A command-line build in the feature's work tree, then its checks and review unless the project turned that off. */
async function buildIn(building, args, values, signal) {
  await openSpace(building); // every build in its own work tree and branch (PL-047)
  const result = await runBuild(building, { orders: values.order, standIn: values.all });
  markSpace(building.projectDir, building.featureId); // what a discard may take as the build's (PL-093)
  const lines = [
    ...result.entries.map(runLine),
    `built: ${result.built.join(', ') || 'nothing'}`,
    result.skipped.length > result.held.length ? `left for a person: ${result.skipped.filter((id) => !result.held.includes(id)).join(', ')}` : null,
    result.held.length ? `held: ${result.held.join(', ')}. --order <id> builds one.` : null,
    result.stopped ? `stopped: ${result.stopped.why}` : null,
    ...(result.git?.commits ?? []).map((c) => `committed ${c.sha}: ${c.title}`),
    result.cleanup?.branch ? `unfinished work saved on the branch ${result.cleanup.branch}; changed files put back as they were at the last commit` : null,
  ].filter(Boolean);
  // As in the app: the checks and the review follow a build on their own, unless the project turned that off.
  const ctx = context(args, values, signal);
  if (result.ok && result.built.length && reviewSettings(ctx.project.settings).afterBuild) {
    const review = await runChecks(ctx, { trigger: 'build' });
    markSpace(ctx.projectDir, ctx.featureId);
    return { ok: result.ok, data: { ...result, review }, lines: [...lines, ...checkLines(review)] };
  }
  return { ok: result.ok, data: result, lines };
}

const COMMANDS = {
  '': (args, values) => serve(args, { ...values, open: true }),
  serve,

  async init(args, values) {
    if (!args[0] && !values.name) throw new UsageError('missing <dir> (or --name for a project without a repository)');
    const existed = args[0] && fs.existsSync(path.join(args[0], '.playout', 'playout.json'));
    const providers = await (await useDetect({}))();
    const project = addProject(args[0], { name: values.name, kit: values.kit, targets: parseTargets(values.targets), providers });
    const note = existed ? 'kept the existing .playout/ files; edit playout.json to change them' : 'next: describe the product in .playout/PROJECT.md';
    return { ok: true, data: { dir: project.dir, name: project.name }, lines: [`${project.name}: ${project.dir}`, note] };
  },

  projects() {
    const projects = listProjects();
    return { ok: true, data: projects, lines: projects.length ? projects.map((p) => `${p.name}\t${p.dir}`) : ['no projects yet: playout init <dir>'] };
  },

  async new(args, values) {
    const dir = required(args[0], '<dir>');
    const given = required(values.brief, '--brief');
    const isFile = !given.includes('\n') && fs.statSync(given, { throwIfNoEntry: false })?.isFile();
    const record = await createFeature(path.resolve(dir), {
      brief: isFile ? readText(given) : given,
      title: values.title,
      id: values.id,
      ...(values.size ? { size: values.size } : {}),
      ...(values.mode ? { mode: values.mode } : {}),
    });
    return { ok: true, data: record, lines: [record.id] };
  },

  async run(args, values, signal) {
    const result = await runPipeline(context(args, values, signal), { from: values.from, to: values.to, auto: values.auto });
    return { ok: result.ok, data: result, lines: [...result.ran.map(runLine), runEnd(result)] };
  },

  choose(args, values) {
    const decision = required(args[2], '<decision>');
    const file = values['own-file'];
    if (values.own !== undefined && file !== undefined) throw new UsageError('give --own <text> or --own-file <file>, not both');
    const own = file !== undefined ? readText(file) : values.own;
    if (own === null) throw new Error(`there is no file "${file}" to read the answer from`);
    if (own !== undefined && args[3]) throw new UsageError('give an <option> or your own answer, not both');
    if (own !== undefined && values.note !== undefined) throw new UsageError('--note goes with a proposed option: put it in your own answer');
    const ctx = context(args, values);
    const who = actor('command line', 'product');
    // --own is always the words themselves, however they look; only --own-file reads a file.
    if (own !== undefined) update(ctx, (record) => writeOwn(record, decision, own, undefined, who));
    else update(ctx, (record) => choose(record, decision, required(args[3], '<option>, --own or --own-file'), who, values.note));
    const choice = ctx.record.choices[decision];
    return { ok: true, data: { decision, ...choice, ...(choice.option === OWN ? { own: ctx.record.own[decision] } : {}) }, lines: [`${decision}: ${choice.option === OWN ? 'own words' : choice.option}`] };
  },

  async build(args, values, signal) {
    const building = context(args, values, signal);
    holdCommands(building.project);
    // Marked as running in the feature's work tree, so a discard or merge from the web app waits for it (PL-151).
    const hold = holdSpace(building.projectDir, building.featureId, 'A build from the command line');
    try {
      building.spaceHold = hold.token;
      return await buildIn(building, args, values, signal);
    } finally {
      hold.release();
    }
  },

  async review(args, values, signal) {
    const ctx = context(args, values, signal);
    holdCommands(ctx.project);
    const hold = holdSpace(ctx.projectDir, ctx.featureId, 'A review from the command line');
    try {
      const result = await runChecks(ctx);
      markSpace(ctx.projectDir, ctx.featureId);
      return { ok: result.checks.every((c) => c.ok), data: result, lines: checkLines(result) };
    } finally {
      hold.release();
    }
  },

  async export(args, values) {
    const ctx = context(args, values);
    const out = await exportOutputs(ctx);
    const { record, project } = ctx;
    const artifact = (name, file = path.join(out, name)) => (fs.existsSync(file) ? file : null);
    // The record copy and the earlier prototype are history, kept on this Mac (or where an older Playout left them).
    const kept = (name) => artifact(name, historicalFile(ctx.projectDir, ctx.featureId, `out/${name}`));
    const written = Boolean(record.stage.decisions);
    const artifacts = { record: kept('record.json'), spec: written ? artifact('spec.md') : null, gherkin: written ? artifact('slice.feature') : null };
    if (conceptOf(record)) {
      artifacts.prototype = artifact(path.basename(PROTOTYPE_FILE));
      artifacts.previousPrototype = kept(path.basename(PREVIOUS_PROTOTYPE_FILE));
    }
    return { ok: true, data: { out, revision: written ? specVersion(record, project.settings) : null, artifacts }, lines: [out] };
  },

  async attempt(args, values, signal) {
    for (const name of ['scaffold', 'sample', 'out', 'config']) required(values[name], `--${name}`);
    const { scaffold, sample, out, config, id, to, trust } = values;
    const result = await runAttempt({ scaffold, sample, out, config, id, to, trust, onEvent: progress, signal });
    const lines = [
      ...result.stages.map(runLine),
      ...result.checks.map((c) => (c.not_run ? `not run check ${c.name}: ${c.not_run}` : `${c.ok ? 'ok    ' : 'FAILED'} check ${c.name} ${seconds(c.ms)}`)),
      `total  ${seconds(result.ms)}, ${result.tokens.total} tokens${result.cost_usd === null ? '' : `, $${result.cost_usd.toFixed(2)}`}`,
      result.failure ? `failed at ${result.failure.at}: ${result.failure.error}` : null,
      path.join(path.resolve(out), 'attempt.json'),
    ].filter(Boolean);
    return { ok: result.ok, data: result, lines };
  },

  /** Shows the project's commands not yet trusted on this computer, and with --yes trusts them (PL-148). */
  trust(args, values) {
    const project = readProject(required(args[0], '<dir>'));
    const hold = commandsHold(project);
    if (!hold) return { ok: true, data: { untrusted: [] }, lines: ['Every command of this project is trusted on this computer.'] };
    if (hold.reason === 'bad-commands') throw new Error(hold.message);
    const listed = commandLines(hold.commands);
    if (!values.yes) {
      return { ok: false, data: { untrusted: hold.commands }, lines: ['Playout runs these with a shell on this computer when it builds and checks this project:', ...listed, `Trust them only if you know what they do: playout trust "${project.dir}" --yes`] };
    }
    trustCommands(project.dir, hold.commands.map((c) => c.command));
    return { ok: true, data: { trusted: hold.commands }, lines: ['Trusted on this computer:', ...listed] };
  },

  async providers() {
    const found = await (await useDetect({}))();
    const lines = found.map((p) => {
      // Installed but at a version the harness layer rates unusable: not a plain yes.
      const bad = ['broken', 'unsupported'].includes(p.compatibility?.status);
      const state = !p.available ? 'no ' : bad ? 'old' : 'yes';
      return `${state}  ${p.id.padEnd(12)} ${(p.version ?? '').padEnd(14)} ${[bad ? p.compatibility.message : null, p.note].filter(Boolean).join(' Also: ')}`;
    });
    return { ok: true, data: found, lines };
  },
};

/** @returns {Promise<number>} the exit code */
export async function main(argv) {
  const interrupt = new AbortController();
  // The first Ctrl+C stops the agent and lets the run record what happened; the second one quits.
  const onInterrupt = () => (interrupt.signal.aborted ? process.exit(130) : interrupt.abort());
  const options = { ...OPTIONS };
  for (const spec of EXTRA_COMMANDS.values()) Object.assign(options, spec.options ?? {});
  const usageLines = [...EXTRA_COMMANDS.values()].map((s) => s.usage).filter(Boolean);
  const fullUsage = usageLines.length ? `${USAGE}\n\n${usageLines.map((line) => `  ${line}`).join('\n')}` : USAGE;
  try {
    const { values, positionals } = parseArgs({ args: argv, options, allowPositionals: true });
    const [name = '', ...args] = positionals;
    if (values.help || name === 'help') {
      process.stdout.write(`${fullUsage}\n`);
      return 0;
    }
    const extra = EXTRA_COMMANDS.get(name);
    if (!Object.hasOwn(COMMANDS, name) && !extra) throw new UsageError(`unknown command "${name}"`);
    if (!['', 'serve'].includes(name)) process.on('SIGINT', onInterrupt);
    const result = extra ? await extra.run(args, values, interrupt.signal) : await COMMANDS[name](args, values, interrupt.signal);
    if (values.json && result.data !== undefined) process.stdout.write(`${JSON.stringify(result.data, null, 2)}\n`);
    else if (result.lines?.length) process.stdout.write(`${result.lines.join('\n')}\n`);
    return result.ok ? 0 : 1;
  } catch (error) {
    const usage = error instanceof UsageError || error.code?.startsWith('ERR_PARSE_ARGS');
    const hint = error.noProject ? ` Run: playout init "${error.noProject}"` : '';
    process.stderr.write(`playout: ${error.message}${hint}\n${usage ? `\n${fullUsage}\n` : ''}`);
    return usage ? 2 : 1;
  } finally {
    process.removeListener('SIGINT', onInterrupt);
  }
}
