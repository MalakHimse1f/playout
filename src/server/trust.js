// PL-148: Playout runs a project's commands (setup, build, test, screenshots, and those agents may run) only once the
// owner trusted them on this computer. A cloned repository's playout.json, or a pull that changes it, can name any
// command: the first time Playout would run one it did not see the owner set here, it shows it and asks. Trust is kept
// per project and per exact command text in $PLAYOUT_HOME, never in the repository, so no file a clone brings can
// grant it, and a changed command asks again.
import path from 'node:path';

import { visibleCommand } from '../core/command-text.js';
import { AGENT_CONFIG_KEY, agentConfigsIn, loadsProjectConfig } from './agent-config.js';
import { foldersFound, listFeatures, playoutHome, readJson, writeFileAtomic } from './store.js';
import { onSpace, readSpace } from './work-trees.js';

export { visibleCommand };

/**
 * "  checks.build: npm run build", one line per command, as the command line and the attempt list them; "  agent
 * settings: /path/.gemini/settings.json" for agent settings (PL-316).
 */
export const commandLines = (commands, indent = '  ') => commands.map((c) => (c.where === 'agent-config' ? `${indent}agent settings: ${visibleCommand(c.file)}` : `${indent}${c.where}: ${visibleCommand(c.command)}`));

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

const savedTrust = () => {
  try {
    const saved = readJson(trustFile(), {});
    return isObject(saved) ? saved : {};
  } catch { return {}; }
};

/**
 * The project agent settings the owner trusted on this computer (PL-316), by file name, exact content and repository
 * (PL-327, agent-config.js), whichever of its folders they are in: a build's work tree is the repository it came
 * from, and holds the same files. An identical file in another repository is not trusted by them.
 */
export function trustedAgentConfigs() {
  const list = savedTrust().agentConfigs;
  return new Set(Array.isArray(list) ? list.filter((k) => typeof k === 'string') : []);
}

/** The agent settings in these folders, or above them in their repository, that the owner has not trusted: [{ file, key }]. */
export function untrustedAgentConfigs(dirs) {
  const trusted = trustedAgentConfigs();
  return agentConfigsIn(dirs).filter((c) => !trusted.has(c.key));
}

/**
 * Trusts these command texts for the project in `dir`, beside those trusted already. Agent settings keys
 * ("agent-config <file> sha256:<hash>", as commandsHold lists them) are kept apart: each names its repository itself.
 */
export function trustCommands(dir, commands) {
  const given = commands.filter((c) => typeof c === 'string' && c.trim()).map(text);
  const configs = given.filter((c) => AGENT_CONFIG_KEY.test(c));
  // A settings file that could not be read whole has a key that is never trusted, nor kept as a command.
  const add = given.filter((c) => !/^agent-config \S+ sha256:/.test(c));
  if (!add.length && !configs.length) return;
  const saved = savedTrust();
  const projects = isObject(saved.projects) ? saved.projects : {};
  const next = { ...saved, v: 1, projects: add.length ? { ...projects, [keyOf(dir)]: [...new Set([...trustedCommands(dir), ...add])] } : projects };
  if (configs.length) next.agentConfigs = [...new Set([...trustedAgentConfigs(), ...configs])];
  writeFileAtomic(trustFile(), `${JSON.stringify(next, null, 2)}\n`);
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

/** Every provider id named anywhere in these settings or choices (routing, crew, autopilot, a crew sent with a build). */
function providersNamed(...values) {
  const found = new Set();
  const walk = (v, depth) => {
    if (depth > 8 || v === null || typeof v !== 'object') return;
    for (const [key, inner] of Object.entries(v)) {
      if (key === 'provider' && typeof inner === 'string') found.add(inner);
      else walk(inner, depth + 1);
    }
  };
  for (const v of values) walk(v, 0);
  return [...found];
}

/**
 * The folders of the project's features' work trees (PL-047), where their builds' and reviews' agents work. They can
 * hold agent settings the project's folders do not: an earlier build's agent may have left some there, and a work
 * tree has the last commit's files, not uncommitted or ignored ones.
 */
function treeFolders(project) {
  let features;
  try { features = listFeatures(project.dir); } catch { return []; }
  return features.flatMap(({ id }) => {
    const space = readSpace(project.dir, id);
    return space ? foldersFound(onSpace(project, space)).map((f) => f.dir) : [];
  });
}

/**
 * The agent settings in the project's folders and its features' work trees, or above them in their repository:
 * [{ file, key }].
 */
export const projectAgentConfigs = (project) => agentConfigsIn([...foldersFound(project).map((f) => f.dir), ...treeFolders(project)]);

/**
 * The agent settings in the project's folders and work trees that an agent it chose could load and the owner has not trusted
 * (PL-316), as commandsHold lists them: { where: 'agent-config', command: <key>, file }, `file` named from the
 * project's folder when it is inside it. None when every agent the project or `crew` names ignores a folder's own
 * settings, as Claude and Codex do.
 */
export function untrustedProjectAgentConfigs(project, crew) {
  if (!providersNamed(project.settings, crew).some(loadsProjectConfig)) return [];
  const trusted = trustedAgentConfigs();
  const named = (file) => {
    const rel = path.relative(project.dir, file);
    return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : file;
  };
  const listed = new Set(); // the same content in the folder and its work tree is one thing to trust
  return projectAgentConfigs(project)
    .filter((c) => !trusted.has(c.key) && !listed.has(c.key) && listed.add(c.key))
    .map((c) => ({ where: 'agent-config', command: c.key, file: named(c.file) }));
}

const listed = (commands) => commands.map((c) => (c.where === 'agent-config' ? `the agent settings in ${c.file}` : visibleCommand(c.command))).join(', ');

/**
 * Why the project's commands cannot run yet, or null: { reason: 'bad-commands', problems } when a command setting is
 * malformed, { reason: 'untrusted-commands', commands } when some are not trusted on this computer. The agent
 * settings its agents would load and the owner has not trusted are listed among them (PL-316); `crew` is the crew
 * sent with a build, if any.
 */
export function commandsHold(project, { crew } = {}) {
  const problems = commandProblems(project.settings);
  if (problems.length) return { reason: 'bad-commands', problems, message: `The project's command settings cannot be used: ${problems.join('; ')}. Correct them in the project's settings, under Checks.` };
  const commands = [...untrustedCommands(project), ...untrustedProjectAgentConfigs(project, crew)];
  if (!commands.length) return null;
  const one = commands.length === 1;
  const opening = commands.some((c) => c.where === 'agent-config') ? `Playout has not used ${one ? 'this' : 'these'} from the project on this computer before`
    : `Playout has not run ${one ? 'this command' : 'these commands'} of the project on this computer before`;
  return { reason: 'untrusted-commands', commands, message: `${opening}: ${listed(commands)}. Trust ${one ? 'it' : 'them'} first.` };
}

/** A command Playout was about to run without the owner's trust: it is not run. */
export class UntrustedCommandError extends Error {
  constructor(command) {
    super(`Playout did not run "${command}": it is not one of this project's commands trusted on this computer. Start the build or review again in Playout to see it and trust it.`);
    this.name = 'UntrustedCommandError';
    this.status = 409;
  }
}
