// PL-148: Playout runs a project's commands (setup, build, test, screenshots, and those agents may run) only once the
// owner trusted them on this computer. A cloned repository's playout.json, or a pull that changes it, can name any
// command: the first time Playout would run one it did not see the owner set here, it shows it and asks. Trust is kept
// per project and per exact command text in $PLAYOUT_HOME, never in the repository, so no file a clone brings can
// grant it, and a changed command asks again.
import path from 'node:path';

import { visibleCommand } from '../core/command-text.js';
import { playoutHome, readJson, writeFileAtomic } from './store.js';

export { visibleCommand };

/** "  checks.build: npm run build", one line per command, as the command line and the attempt list them. */
export const commandLines = (commands, indent = '  ') => commands.map((c) => `${indent}${c.where}: ${visibleCommand(c.command)}`);

const KEYS = ['setup', 'build', 'test', 'screens'];
const FOLDER_KEYS = ['setup', 'build', 'test'];
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const absent = (v) => v === undefined || v === null;

const trustFile = () => path.join(playoutHome(), 'trusted-commands.json');
// One key per folder, whatever case Windows was given it in.
const keyOf = (dir) => (process.platform === 'win32' ? path.resolve(dir).toLowerCase() : path.resolve(dir));
const text = (command) => String(command).trim();

/**
 * Every command the settings name for Playout or its agents to run: { where, command }, `where` being the setting
 * ("checks.build", "checks.allow", "checks.folders.API.test"). Settings that are not text are left out here and
 * reported by commandProblems.
 */
export function configuredCommands(settings) {
  const checks = isObject(settings?.checks) ? settings.checks : {};
  const found = [];
  const add = (where, value) => { if (typeof value === 'string' && value.trim()) found.push({ where, command: text(value) }); };
  for (const key of KEYS) add(`checks.${key}`, checks[key]);
  if (Array.isArray(checks.allow)) for (const command of checks.allow) add('checks.allow', command);
  if (isObject(checks.folders)) {
    for (const [label, commands] of Object.entries(checks.folders)) {
      if (isObject(commands)) for (const key of FOLDER_KEYS) add(`checks.folders.${label}.${key}`, commands[key]);
    }
  }
  return found;
}

/** Why the command settings cannot be used, one sentence part each: a command that is not text, say. Empty when fine. */
export function commandProblems(settings) {
  const checks = settings?.checks;
  if (absent(checks)) return [];
  if (!isObject(checks)) return ['"checks" must be an object'];
  const problems = [];
  for (const key of KEYS) if (!absent(checks[key]) && typeof checks[key] !== 'string') problems.push(`"checks.${key}" must be a command, written as text`);
  if (!absent(checks.allow) && !(Array.isArray(checks.allow) && checks.allow.every((c) => typeof c === 'string'))) problems.push('"checks.allow" must be a list of commands, each written as text');
  if (!absent(checks.folders)) {
    if (!isObject(checks.folders)) problems.push('"checks.folders" must name each folder by its label, with its commands');
    else {
      for (const [label, commands] of Object.entries(checks.folders)) {
        if (!isObject(commands)) { problems.push(`"checks.folders.${label}" must hold that folder's commands`); continue; }
        for (const key of FOLDER_KEYS) if (!absent(commands[key]) && typeof commands[key] !== 'string') problems.push(`"checks.folders.${label}.${key}" must be a command, written as text`);
      }
    }
  }
  return problems;
}

/** The command texts the owner trusted for the project in `dir`, on this computer. */
export function trustedCommands(dir) {
  let saved;
  try { saved = readJson(trustFile(), {}); } catch { saved = {}; }
  const list = saved?.projects?.[keyOf(dir)];
  return new Set(Array.isArray(list) ? list.filter((c) => typeof c === 'string') : []);
}

export const isTrusted = (dir, command) => typeof command === 'string' && trustedCommands(dir).has(text(command));

/** Trusts these command texts for the project in `dir`, beside those trusted already. */
export function trustCommands(dir, commands) {
  const add = commands.filter((c) => typeof c === 'string' && c.trim()).map(text);
  if (!add.length) return;
  let saved;
  try { saved = readJson(trustFile(), {}); } catch { saved = {}; }
  const projects = isObject(saved?.projects) ? saved.projects : {};
  const had = trustedCommands(dir);
  writeFileAtomic(trustFile(), `${JSON.stringify({ v: 1, projects: { ...projects, [keyOf(dir)]: [...new Set([...had, ...add])] } }, null, 2)}\n`);
}

/** The project's commands the owner has not trusted on this computer: { where, command }. */
export function untrustedCommands(project) {
  const trusted = trustedCommands(project.dir);
  return configuredCommands(project.settings).filter((c) => !trusted.has(c.command));
}

/**
 * Commands that were not in `before` and are in `after`: the owner set them through Playout's settings on this
 * computer, so they count as trusted. Commands that were there already keep whatever trust they had.
 */
export function trustNewCommands(dir, before, after) {
  const had = new Set(configuredCommands(before).map((c) => c.command));
  trustCommands(dir, configuredCommands(after).map((c) => c.command).filter((c) => !had.has(c)));
}

/**
 * Why the project's commands cannot run yet, or null: { reason: 'bad-commands', problems } when a command setting is
 * malformed, { reason: 'untrusted-commands', commands } when some are not trusted on this computer.
 */
export function commandsHold(project) {
  const problems = commandProblems(project.settings);
  if (problems.length) return { reason: 'bad-commands', problems, message: `The project's command settings cannot be used: ${problems.join('; ')}. Correct them in the project's settings, under Checks.` };
  const commands = untrustedCommands(project);
  if (commands.length) return { reason: 'untrusted-commands', commands, message: `Playout has not run ${commands.length === 1 ? 'this command' : 'these commands'} of the project on this computer before: ${commands.map((c) => visibleCommand(c.command)).join(', ')}. Trust ${commands.length === 1 ? 'it' : 'them'} first.` };
  return null;
}

/** A command Playout was about to run without the owner's trust: it is not run. */
export class UntrustedCommandError extends Error {
  constructor(command) {
    super(`Playout did not run "${command}": it is not one of this project's commands trusted on this computer. Start the build or review again in Playout to see it and trust it.`);
    this.name = 'UntrustedCommandError';
    this.status = 409;
  }
}
