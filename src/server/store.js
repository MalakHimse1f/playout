// Projects, features and their files. Everything Playout keeps is plain files, written atomically.
// All writes are synchronous, so one process never interleaves two changes to the same record.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { TEMPLATE_PATH } from '../core/validate.js';
import { commitSettings, historicalAllowance, prepareSettingsWrite, recoverSettings, settingsRevision } from './settings-log.js';
import { shippedKit } from './component-kits.js';

const PROJECT_FILES = ['PROJECT.md', 'AGENTS.md', 'playout.json'];
const ID = /^[a-z0-9][a-z0-9-]*$/;
const BUSY = ['EPERM', 'EACCES', 'EBUSY'];

export const playoutHome = (env = process.env, home = os.homedir()) => path.resolve(env.PLAYOUT_HOME || path.join(home, '.playout'));

export const slugify = (text, fallback = 'feature') =>
  String(text ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || fallback;

const TITLE = 80;

/** The title read off a brief: the first sentence of its first line when that is short enough, else the line cut between words. */
export function briefTitle(brief) {
  const line = brief.trim().split('\n')[0].replace(/^#+\s*/, '').trim();
  // A sentence ends where the text does not go on in small letters, which keeps "e.g. water" whole.
  const sentence = (/^.*?[.!?](?=\s+[^\s\p{Ll}]|$)/u.exec(line)?.[0] ?? line).replace(/\.$/, '');
  if (sentence.length <= TITLE) return sentence;
  const space = line.lastIndexOf(' ', TITLE);
  return line.slice(0, space > 0 ? space : TITLE).replace(/[\s.,;:!?'"([{&/\-\u2013\u2014]+$/, '');
}

// ---------- files ----------

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

let writes = 0;
function rename(from, to) {
  for (let attempt = 1; ; attempt++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (error) {
      // Windows refuses the rename while another program (an editor, a scanner) has the target open.
      if (attempt >= 20 || !BUSY.includes(error.code)) throw error;
      sleep(25);
    }
  }
}

/** Writes beside the target, then renames over it, so a reader never sees half a file. */
export function writeFileAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${++writes}.tmp`;
  fs.writeFileSync(temp, text);
  try {
    rename(temp, file);
  } catch (error) {
    fs.rmSync(temp, { force: true });
    throw error;
  }
}

/** Puts the folder `next` where `target` is, and removes what was there: no moment of an empty or half-filled folder. */
export function replaceFolder(next, target) {
  const old = `${next}.old`;
  if (fs.existsSync(target)) rename(target, old);
  rename(next, target);
  fs.rmSync(old, { recursive: true, force: true });
}

export const writeJson = (file, value) => writeFileAtomic(file, `${JSON.stringify(value, null, 2)}\n`);

export function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export function readJson(file, fallback) {
  const text = readText(file);
  if (text === null) {
    if (fallback !== undefined) return fallback;
    throw new Error(`${file} does not exist`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${file} is not valid JSON (${error.message}). Fix the file and run again.`);
  }
}

// ---------- projects ----------

const registryFile = () => path.join(playoutHome(), 'projects.json');
const dotDir = (dir) => path.join(path.resolve(dir), '.playout');
const samePath = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);

export function listProjects() {
  return readJson(registryFile(), { projects: [] }).projects;
}

export function defaultSettings({ name, kit = 'swiftui', targets = ['iphone'], repo = '.' } = {}) {
  return {
    v: 1,
    name,
    repo,
    targets: targets.map((t) => (typeof t === 'string' ? { id: t, states: t === 'duo' ? ['closed', 'open-landscape'] : ['portrait'] } : t)),
    kit,
    unit: 'days',
    allowance: { n: 10, by: 'product', on: new Date().toISOString().slice(0, 10), route: 'words', basis: 'The default. Change it to the biggest piece your team takes in one go.', default: true },
    playbook: {
      steps: ['brief', 'research', 'decide', 'scope', 'layout', 'spec', 'backlog'],
      facts: ['audience', 'outcome', 'data', 'platforms'],
      required_states: ['empty', 'error'],
      signoff: ['new-infrastructure', 'data-model', 'privacy'],
      template: 'gwt',
      words: {},
      acceptance: true,
      inflight: 2,
      backers: ['product', 'engineering'],
    },
    research: 'recall',
    // The best combination the measured attempts found: a mid-size model plans, a small one builds one work order per call.
    routing: { default: { provider: 'claude', model: 'sonnet', effort: 'medium' }, build: { model: 'haiku' } },
    checks: {},
  };
}

const defaultText = (file, name) =>
  file === 'PROJECT.md'
    ? `# ${name}\n\nWhat the product is: who uses it, on which platforms, with what stack and components.\n`
    : `# How this team wants specs made\n\nScenarios are written as Given, When, Then. Words on screen are part of the spec.\n`;

/**
 * Makes `dir` a project and remembers it. Files that already exist in `.playout/` are kept.
 * Without a `dir`, the project lives in `$PLAYOUT_HOME/projects/<slug>/` and has no repository.
 * @param {string|null} dir
 * @param {{ name?: string, kit?: string|null, targets?: Array<string|object> }} [settings] `kit: null` is no component kit
 * @returns the project, with `outcome`: 'created', or 'opened an existing project' when there was a playout.json
 *   already (the folder's, or that of a folderless project of the same name), whose name, kit and targets stand
 */
export function addProject(dir, settings = {}) {
  const own = !dir;
  const name = settings.name || (dir && path.basename(path.resolve(dir)));
  if (!name) throw new Error('a project needs a folder or a name');
  const root = own ? path.join(playoutHome(), 'projects', slugify(name, 'project')) : path.resolve(dir);
  const dot = dotDir(root);
  recoverSettings(root);
  const wanted = defaultSettings({ ...settings, name, ...(own ? { repo: null } : {}) });
  const outcome = fs.existsSync(path.join(dot, 'playout.json')) ? 'opened an existing project' : 'created';
  if (outcome === 'created' && wanted.kit != null && !shippedKit(wanted.kit)) {
    throw Object.assign(new Error('Start with a shipped kit or no kit, then review a team revision in project settings.'), { name: 'SettingsHistoryError', status: 409 });
  }
  for (const file of PROJECT_FILES) {
    const target = path.join(dot, file);
    if (fs.existsSync(target)) continue;
    if (file === 'playout.json') writeJson(target, wanted);
    else writeFileAtomic(target, defaultText(file, name));
  }
  if (outcome === 'created') settingsRevision(root, true);
  const project = readProject(root);
  const others = listProjects().filter((p) => !samePath(p.dir, root));
  writeJson(registryFile(), { projects: [...others, { dir: root, name: project.name }] });
  return { ...project, outcome };
}

/**
 * A team's own spec template is a file under `.playout/` that `playbook.template` names. Its text joins the
 * settings as `templateText`, where the renderer looks for it, in the server and in the browser. A built-in
 * name has no file; the renderer says so when a file is missing. `writeProjectFile` never saves the text.
 */
function withTemplate(root, settings) {
  delete settings.templateText;
  const file = templateFile(root, settings.playbook?.template);
  if (file) settings.templateText = readText(file);
  return settings;
}

/** The file under the project's `.playout/` that `playbook.template` can name, or null when there is none. */
export function templateFile(dir, name) {
  if (typeof name !== 'string') return null;
  const dot = dotDir(dir);
  const file = path.resolve(dot, name);
  return file.startsWith(dot + path.sep) && fs.statSync(file, { throwIfNoEntry: false })?.isFile() ? file : null;
}

/** The project's own template files, as `playbook.template` names them. */
export function listTemplates(dir) {
  const folder = path.join(dotDir(dir), 'templates');
  if (!fs.existsSync(folder)) return [];
  return fs.readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => `templates/${entry.name}`)
    .filter((name) => TEMPLATE_PATH.test(name))
    .sort();
}

export function readProject(dir) {
  const root = path.resolve(dir);
  recoverSettings(root);
  const settingsFile = path.join(dotDir(root), 'playout.json');
  if (!fs.existsSync(settingsFile)) throw new Error(`${root} is not a Playout project. Run: playout init "${root}"`);
  const settings = withTemplate(root, readJson(settingsFile));
  let revision;
  try { revision = settingsRevision(root); } catch { /* A journal read error does not hide current settings. */ }
  const repoDir = settings.repo ? path.resolve(root, settings.repo) : null;
  return {
    dir: root,
    name: settings.name || path.basename(root),
    settings,
    revision,
    projectMd: readText(path.join(dotDir(root), 'PROJECT.md')) ?? '',
    teamMd: readText(path.join(dotDir(root), 'AGENTS.md')) ?? '',
    repoDir,
    repoAgentsMd: repoDir ? readText(path.join(repoDir, 'AGENTS.md')) : null,
  };
}

/** `name`: one of the three project files, or a template as "templates/<name>.md". */
export function writeProjectFile(dir, name, text) {
  if (!PROJECT_FILES.includes(name) && !TEMPLATE_PATH.test(name)) throw new Error(`only ${PROJECT_FILES.join(', ')} and templates/<name>.md can be written`);
  if (name === 'playout.json') {
    let settings;
    try {
      settings = JSON.parse(text);
    } catch (error) {
      throw new Error(`playout.json was not saved: not valid JSON (${error.message})`);
    }
    // The app hands back the settings it was given, the template's text with them: that stays in its own file.
    if (settings?.templateText !== undefined) {
      delete settings.templateText;
      text = `${JSON.stringify(settings, null, 2)}\n`;
    }
  }
  const state = prepareSettingsWrite(dir);
  return commitSettings(dir, state, new Map([[name, text]]), {
    who: { by: 'Playout', seat: 'lead', at: new Date().toISOString() }, via: 'file',
  });
}

// ---------- the repository ----------

const SKIPPED_DIRS = new Set(['node_modules', 'build', 'DerivedData', 'dist', 'target', 'Pods', 'vendor', 'xcuserdata']);
const SOURCE = /\.(swift|m|mm|h|c|cc|cpp|cs|kt|java|js|mjs|cjs|jsx|ts|tsx|py|rb|go|rs|dart|vue|svelte|html|css|scss|php|scala|ex|exs)$/i;

/** Every file under `root`, relative and with forward slashes, leaving out hidden and generated folders. */
export function* repoFiles(root, folder = '') {
  const entries = fs.readdirSync(path.join(root, folder), { withFileTypes: true });
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const relative = folder ? `${folder}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (!entry.name.startsWith('.') && !SKIPPED_DIRS.has(entry.name)) yield* repoFiles(root, relative);
    } else if (entry.isFile() && entry.name !== '.DS_Store') yield relative;
  }
}

export const isSource = (file) => SOURCE.test(file);

export function hasSources(repoDir) {
  if (!repoDir || !fs.existsSync(repoDir)) return false;
  for (const file of repoFiles(repoDir)) if (isSource(file)) return true;
  return false;
}

// ---------- features ----------

export function featureDir(dir, id) {
  if (!ID.test(id ?? '')) throw new Error(`"${id}" is not a feature id: use lower-case letters, digits and hyphens`);
  return path.join(dotDir(dir), 'features', id);
}

export function listFeatures(dir) {
  const root = path.join(dotDir(dir), 'features');
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root)
    .filter((id) => ID.test(id) && fs.existsSync(path.join(root, id, 'record.json')))
    .map((id) => {
      const { title, created, updated } = readJson(path.join(root, id, 'record.json'));
      return { id, title, created, updated };
    })
    .sort((a, b) => String(a.created).localeCompare(String(b.created)));
}

export function readRecord(dir, id) {
  recoverSettings(dir);
  const file = path.join(featureDir(dir, id), 'record.json');
  if (!fs.existsSync(file)) {
    const known = listFeatures(dir).map((f) => f.id).join(', ') || 'none yet';
    throw new Error(`no feature "${id}" in ${path.resolve(dir)} (features: ${known})`);
  }
  const record = readJson(file);
  if (record.handoff && !record.handoff.limit) {
    const value = historicalAllowance(dir, record.handoff.at);
    if (value) record.handoff.limit = { n: value.n ?? null, unit: value.unit };
  }
  return record;
}

/** Saves the record and appends what happened to the log. `logEntry` is one entry, a list, or nothing. */
export function saveRecord(dir, record, logEntry) {
  const folder = featureDir(dir, record.id);
  writeJson(path.join(folder, 'record.json'), record);
  const lines = [logEntry].flat().filter(Boolean).map((entry) => `${JSON.stringify(entry)}\n`);
  if (lines.length) fs.appendFileSync(path.join(folder, 'log.jsonl'), lines.join(''));
}

/** A free feature id near the wanted one. */
export function freeFeatureId(dir, wanted) {
  const base = slugify(wanted);
  let id = base;
  for (let n = 2; fs.existsSync(featureDir(dir, id)); n++) id = `${base}-${n}`;
  return id;
}

export const metricsFile = (dir, id) => path.join(featureDir(dir, id), 'metrics.json');

export function addMetric(dir, id, entry) {
  writeJson(metricsFile(dir, id), [...readJson(metricsFile(dir, id), []), entry]);
}
