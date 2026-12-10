// The web app and its API on one port (docs/ARCHITECTURE.md, section 10). Node built-ins only.
// Who may do what is the PERMISSIONS table in session.js; every route below names its line in it.
import { holds } from '../core/seats.js';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as H from '../core/history.js';
import * as R from '../core/record.js';
import { registerBuiltInPackages } from './packages.js';
import { sanitizer } from './migrate.js';
import { surfaceKitsFor } from './capabilities.js';
import { printsObjects, renderSpec } from '../core/render.js';
import { STAGES } from '../core/shapes.js';
import { BUILT_IN_TEMPLATES, TEMPLATE_PATH, stageShape, validate } from '../core/validate.js';
import { crewProblem, folderProblem, orderProblem, runBuild } from './build.js';
import { foldersStatus, repoStatus } from './repo-guard.js';
import { discardSpace, discardView, holdSpace, markSpace, mergeSpace, onSpace, openSpace, readSpace, removedSpace, spaceView } from './work-trees.js';
import { overlapProblem, settingsFolderProblem, workspace } from './folders.js';
import { folderProblems } from '../core/folders.js';
import { olderLeavesMovedOut, projectGitignoreState } from '../core/project-files.js';
import { deviceKitsFor, projectKitPins, kitOwner, libraryKitOptions, listKits, readKitRevision, resolveKit, kitMetadata, reviewKit, storeRevision, trialKit } from './component-kits.js';
import { activityFeed, activityList, activityRow, buildRow, byAudience, busyText, describeJob } from './activity.js';
import { Busy, createJobs } from './jobs.js';
import { COMMENT_CHARS, THREAD_TURNS, agentFailed, checkAgent, closeThread, helpAgentIn, loosens, openThread, readHelpAgent, replyInThread, runKitFeedback, threadsFor, withAgent, writeHelpAgent } from './assist.js';
import { kitRequest, runKitProposal } from './kit-proposal.js';
import { checkLayout, layoutCheckKey } from './layout-studio.js';
import { openExample } from './example.js';
import { projectOutcomes } from './outcomes.js';
import { projectSizing } from './sizing.js';
import { machineFolders, visitorJson } from './mask.js';
import { conceptOf } from '../core/concept.js';
import { PREVIOUS_PROTOTYPE_FILE, PROTOTYPE_CSP, PROTOTYPE_FILE, prototypeRevision } from './prototype.js';
import { autopilotDir, readAutopilot, runAutopilot, settleRun } from './autopilot.js';
import { readRefactorRun } from './refactor-run.js';
import { backlogFolderView, needsFolder, openBacklogFolder } from './backlog-folder.js';
import { linkedBacklogs } from './repository.js';
import { keepProposal, keptProposal, markProposalWritten, proposeBacklog, writeBacklog } from './concept-backlog.js';
import { backlogItemsView, discardProposal, editProposal, itemSpec, proposeFeatureItems, specRoute, writeProposal } from './backlog-items.js';
import { itemCategory } from '../core/backlog-items.js';
import { changeConcept, planChange, recoverConcepts, undoChange } from './concept-change.js';
import { stepName } from './concept-swap.js';
import { autopilotProblem, visualRoute } from '../core/autopilot.js';
import { createFeature, exportOutputs, ordersOutOfDate, priceOwnFirst, rebuildOutputs, runPipeline, stagesBetween } from './pipeline.js';
import { RESEARCH_MODE, buildPrompt, catalogFor, featureKit } from './prompt.js';
import { estimateDeeper, estimateOwnAnswers } from './estimate.js';
import { runChecks } from './review.js';
import { MAX_ROUNDS, outsideDoneSince, reviewSettings, reviewWhy, verdictState } from '../core/verdicts.js';
import { registerUpdateHook, unregisterUpdateHook } from './updates.js';
import { allowanceChanged, allowanceProblem as allowanceBasisProblem, commitSettings, inverseSettings, prepareSettingsWrite, readSettingsHistory, safeEvidence, settingsRevision } from './settings-log.js';
import { HttpError, assertSafeReadQuery, createSessions, isLocalHost, isLoopback, may, requireOwner, requireSeat, sameKey } from './session.js';
import { commandProblems, commandsHold, configuredCommands, projectAgentConfigs, trustCommands, trustNewCommands, untrustedCommands } from './trust.js';
import { proposeVisual } from './visual.js';
import { RECORD_STAGES, actor, askForShape, emit, lookupFor, openContext, recordRun, routeFor, runStage, summary, update, useCore, withoutEdits } from './stage.js';
import { NO_BASE_MESSAGE, STALE_MESSAGE, StoreError, addProject, assertBase, commitTransaction, featureDir, fileRevision, findRequestReceipt, hashRequestPayload, isValidRequestId, listFeatures, listProjects, listTemplates, localFeatureDir, projectId, readProject, readRecord, recordRevision, readText, savedRevision, resolveSafePath, saveRecord, saveRequestReceipt, slugify, templateFile } from './store.js';

export { STALE_MESSAGE };

// Registration seam so Wave 2/3 packages attach routes, ops, settings validators, kit kinds, and accept hooks without editing http.js.
const HTTP_PACKAGES = new Map(); // name -> PackageDescriptor

export function registerHttpPackage(pkg) {
  if (!pkg || typeof pkg.name !== 'string' || !pkg.name.trim()) throw new Error('HTTP package must have a nonempty name.');
  HTTP_PACKAGES.set(pkg.name, pkg);
}

export function unregisterHttpPackage(name) {
  HTTP_PACKAGES.delete(name);
}

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

const BODY_LIMIT = 2 * 1024 * 1024;
const DRAIN_LIMIT = 16 * 1024 * 1024; // a body over the limit is read this far, so the refusal can arrive
const LOG_LINES = 200;
const LISTED_FILES = 2000;
const STREAM_BUFFER = 4 * 1024 * 1024;
const HEARTBEAT_MS = 25_000;
const PROBE_MS = 1500;

const ID = /^[a-z0-9][a-z0-9-]*$/;
const KIT = /^\w[\w-]*$/;
const PROJECT_FILES = ['PROJECT.md', 'AGENTS.md', 'playout.json'];
const SIZES = ['feature', 'improvement', 'fix', 'concept'];
const FEATURE_FOLDERS = ['out', 'shots', 'compare'];
const FEATURE_RESULTS = ['review.json', 'metrics.json'];

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.md': 'text/markdown', '.woff2': 'font/woff2',
  '.txt': 'text/plain', '.jsonl': 'text/plain', '.feature': 'text/plain',
};
const TEXTUAL = /^(text\/|application\/json|image\/svg)/;

const COMMON_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer', // the shared link carries the key
  'x-frame-options': 'SAMEORIGIN',
  'x-playout': VERSION,
};

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isText = (v) => typeof v === 'string' && v.trim() !== '';
const sha = (text) => crypto.createHash('sha1').update(text).digest('hex');

const builds = new Map(); // the folders the browser loads → their build
/**
 * What the browser loads, as one short id: the content of every file in the app's folders. A page opened on
 * another build takes up this one by itself (docs/ARCHITECTURE.md, "Live by default").
 */
export function appBuild(folders) {
  const key = folders.join('|');
  if (builds.has(key)) return builds.get(key);
  const hash = crypto.createHash('sha1').update(VERSION);
  const walk = (dir, relative = '') => {
    let entries;
    try { entries = fs.readdirSync(path.join(dir, relative), { withFileTypes: true }); } catch { return; }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const name = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(dir, name);
      else if (entry.isFile()) hash.update(`${name}\n`).update(fs.readFileSync(path.join(dir, name)));
    }
  };
  for (const dir of folders) walk(dir);
  const build = hash.digest('hex').slice(0, 12);
  builds.set(key, build);
  return build;
}
const bad =(message) => new HttpError(400, message);
const conflict = (message) => new HttpError(409, message);
const missing = (message) => new HttpError(404, message);
/**
 * A build or review refused before anything runs because the project's commands are malformed or not trusted on this
 * computer (PL-148). The app shows untrusted ones and asks the owner to trust them; `action` names what then starts.
 */
const commandsRefused = (hold, p, action) => new HttpError(409, hold.message, { reason: hold.reason, project: p, action, ...(hold.commands ? { commands: hold.commands } : { problems: hold.problems }) });

// ---------- projects and features ----------

/** How long Playout waits after an outside agent's "done" for more before it reviews them all at once. */
const OUTSIDE_QUIET_MS = 20_000;
/** Who starts what Playout starts on its own. */
const PLAYOUT_PERSON = { id: 'owner', name: 'Playout', seat: 'engineering', role: 'owner' };

export { projectId };

function projectDirOf(id) {
  const found = listProjects().find((p) => projectId(p.dir) === id);
  if (!found) throw missing(`There is no project "${id}".`);
  return found.dir;
}

function projectOf(dir) {
  try {
    return readProject(dir);
  } catch (error) {
    const hint = error.noProject ? ' To set it up again, choose New project on the home page and add this folder.' : '';
    throw conflict(`That project cannot be read: ${error.message}${hint}`);
  }
}

function featureOf(dir, id) {
  if (!ID.test(id) || !fs.existsSync(path.join(featureDir(dir, id), 'record.json'))) throw missing(`There is no feature "${id}".`);
  return id;
}

function projectSummary({ dir, name }) {
  const base = { id: projectId(dir), dir };
  try {
    const project = readProject(dir);
    const features = listFeatures(dir);
    const changed = features.map((f) => f.updated).filter(Boolean).sort().at(-1);
    const updated = changed ?? fs.statSync(path.join(dir, '.playout', 'playout.json')).mtime.toISOString();
    const { targets = [], kit = null, unit = null } = project.settings;
    return { ...base, name: project.name, targets, kit, unit, features: features.length, updated };
  } catch (error) {
    return { ...base, name, targets: [], kit: null, unit: null, features: 0, updated: null, error: error.message };
  }
}

/**
 * A settings save the owner makes in Playout on this computer, then the project's detail. A command it adds or
 * changes counts as trusted (PL-148): the owner typed it here. Commands it leaves as they were keep their trust.
 */
function ownerSettings(dir, commit) {
  const before = projectOf(dir).settings;
  const receipt = commit();
  trustNewCommands(dir, before, projectOf(dir).settings);
  return projectDetail(dir, receipt);
}

function projectDetail(dir, receipt) {
  const project = projectOf(dir);
  const listed = listFeatures(dir).map((f) => ({ ...f, record: readRecord(dir, f.id) }));
  // A feature waits on the person, whatever step it reached, by the rule Decide's step mark reads (PL-162).
  const backlogs = linkedBacklogs(dir, listed.map((f) => f.record));
  const features = listed.map(({ id, title, updated, record }) => ({
    id, title, size: record.brief?.size, mode: R.briefMode(record), origin: R.briefOrigin(record), step: R.currentStep(record, project.settings), steps: R.effectiveSteps(record, project.settings), waits: Boolean(R.waitsOnPerson(record, backlogs)), updated,
  }));
  const { name, settings, projectMd, teamMd, repoAgentsMd, revision, revisions, absent, moveProblem } = project;
  // Each code folder: its label, where it is, whether it is there, and its own AGENTS.md.
  const folders = project.folders.map(({ label, path: where, dir: full, agentsMd }) => ({ label, path: where, dir: full, found: isFolder(full), agentsMd }));
  const hasRepo = folders.some((f) => f.found);
  const canExplore = Boolean(workspace(project, { sources: true }));
  const sizing = projectSizing(dir);
  // A .playout/.gitignore an earlier Playout wrote, unedited: the page offers the updated rules, and says whether they
  // leave answered reports and taken updates out of Git (PL-143).
  let olderGitignore = null;
  try {
    const text = readText(path.join(dir, '.playout', '.gitignore'));
    if (projectGitignoreState(text) === 'older') olderGitignore = { movedOut: olderLeavesMovedOut(text) };
  } catch { /* not a file Playout reads */ }
  return { id: projectId(dir), dir, name, settings, projectMd, teamMd, repoAgentsMd, folders, hasRepo, canExplore, templates: listTemplates(dir), features, sizing, revision, revisions, deviceKits: deviceKitsFor(project), absent, ...(moveProblem ? { moveProblem } : {}), ...(olderGitignore ? { olderGitignore } : {}), ...(receipt ? { receipt } : {}) };
}

/** A built-in template, a file the project has, or one of those about to be written (`proposed`). */
const knownTemplate = (dir, name, proposed) => BUILT_IN_TEMPLATES.includes(name) || proposed.includes(name) || Boolean(templateFile(dir, name));

const templateChoices = (dir) => `${BUILT_IN_TEMPLATES.join(', ')}, or a file under .playout/ (the project's templates: ${listTemplates(dir).join(', ') || 'none'})`;

/** Why a text cannot serve as the project's spec template, or null: the newest decided feature, else an empty one, is written with it. */
function templateProblem(dir, settings, name, text) {
  const decided = listFeatures(dir).reverse().map((f) => readRecord(dir, f.id)).find((r) => r.stage.decisions);
  const record = decided ?? R.newRecord({ id: 'sample', title: 'Sample', brief: 'A sample feature.', by: 'playout', seat: 'product', at: new Date().toISOString() }).record;
  try {
    renderSpec(record, { ...settings, playbook: { ...settings.playbook, template: name }, templateText: text });
  } catch (error) {
    return error.message;
  }
  return printsObjects(text);
}

/** Why a template file the project already has cannot be named in the settings, or null: it prints raw records. */
function namedProblem(dir, name) {
  const file = BUILT_IN_TEMPLATES.includes(name) ? null : templateFile(dir, name);
  return file ? printsObjects(readText(file)) : null;
}

/** Why these settings cannot replace the stored ones: a new allowance rests on neither the old number's basis nor the default's. */
function allowanceProblem(dir, settings) {
  let stored;
  try {
    stored = JSON.parse(readText(path.join(dir, '.playout', 'playout.json')));
  } catch {
    return null; // there is nothing to compare with
  }
  return allowanceBasisProblem(stored, settings);
}

/** Throws unless the text can serve as the project's playout.json. `proposed`: templates written along with it. */
function checkSettings(dir, text, proposed = [], person) {
  const refuse = (why) => bad(`playout.json was not saved: ${why}.`);
  let settings;
  try {
    settings = JSON.parse(text);
  } catch {
    throw refuse('it is not valid JSON');
  }
  if (!isObject(settings)) throw refuse('it must be an object');
  if (typeof settings.v !== 'number') throw refuse('"v" must be a number');
  if (!isText(settings.name)) throw refuse('"name" must be a name');
  const target = (t) => isObject(t) && ID.test(t.id ?? '') && Array.isArray(t.states) && t.states.every((s) => typeof s === 'string');
  if (!Array.isArray(settings.targets) || !settings.targets.every(target)) throw refuse('"targets" must be a list of { "id", "states" }');
  if (settings.kit != null && !(typeof settings.kit === 'string' && KIT.test(settings.kit))) throw refuse('"kit" must be the name of a kit');
  if (settings.repo != null && typeof settings.repo !== 'string') throw refuse('"repo" must be a folder or null');
  // Where finished work merges back (PL-047): a branch name, never something git could read as an option.
  if (settings.merge_target != null && !(typeof settings.merge_target === 'string' && /^[^\s~^:?*[\\-][^\s~^:?*[\\]*$/.test(settings.merge_target))) throw refuse('"merge_target" must be a branch name');
  // A folder agents may change: only one that is there, never the same one twice, never one inside another.
  const folderWhy = settingsFolderProblem(dir, settings, { known: projectOf(dir).folders });
  if (folderWhy) throw refuse(folderWhy.replace(/[.]$/, ''));
  for (const key of ['allowance', 'playbook', 'routing', 'checks', 'review']) {
    if (settings[key] !== undefined && !isObject(settings[key])) throw refuse(`"${key}" must be an object`);
  }
  // Every command Playout or its agents may run is text (PL-148): a setting of another shape is refused, never run.
  const commandWhy = commandProblems(settings)[0];
  if (commandWhy) throw refuse(commandWhy);
  const autopilotWhy = autopilotProblem(settings.autopilot);
  if (autopilotWhy) throw refuse(autopilotWhy.replace(/[.]$/, ''));
  const review = settings.review ?? {};
  for (const key of ['after_build', 'agent']) if (review[key] !== undefined && typeof review[key] !== 'boolean') throw refuse(`"review.${key}" must be true or false`);
  if (review.rounds !== undefined && !(Number.isInteger(review.rounds) && review.rounds >= 0 && review.rounds <= MAX_ROUNDS)) throw refuse(`"review.rounds" must be a whole number from 0 to ${MAX_ROUNDS}`);
  if (person && !holds(person.seat, ['engineering', 'lead']) && allowanceChanged(projectOf(dir).settings, settings)) {
    throw new HttpError(403, 'Only the local engineering or lead seat can change allowance terms.');
  }
  const unfounded = allowanceProblem(dir, settings);
  if (unfounded) throw refuse(unfounded);
  const template = settings.playbook?.template;
  if (template != null && !knownTemplate(dir, template, proposed)) throw refuse(`there is no spec template ${JSON.stringify(template)}; "playbook.template" is ${templateChoices(dir)}`);
  // One written along with these settings is checked as it will be written.
  const flaw = proposed.includes(template) ? null : namedProblem(dir, template);
  if (flaw) throw bad(`playout.json was not saved: ${template} cannot be used as it is. ${flaw}`);
}

/** "iphone", "duo/closed" or { id, states } → what addProject takes. */
function targetsFrom(list) {
  if (list === undefined) return undefined;
  const refuse = () => bad('"targets" is a list such as ["iphone", "duo/closed"].');
  if (!Array.isArray(list) || !list.length) throw refuse();
  const targets = new Map();
  for (const item of list) {
    const given = typeof item === 'string' ? { id: item.split('/')[0], states: item.split('/').slice(1) } : item;
    if (!isObject(given) || typeof given.id !== 'string' || !ID.test(given.id)) throw refuse();
    const states = given.states ?? [];
    if (!Array.isArray(states) || !states.every((s) => typeof s === 'string' && ID.test(s))) throw refuse();
    const had = targets.get(given.id) ?? { id: given.id, states: [] };
    had.states.push(...states);
    if (typeof given.min_os === 'string') had.min_os = given.min_os;
    targets.set(given.id, had);
  }
  return [...targets.values()].map((t) => (t.states.length ? t : t.id));
}

const isFolder = (dir) => Boolean(fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory());

/** Whether `dir` is a folder still to be made: the request asks for that with `create`, and its parent is there. */
function folderToMake(dir, create) {
  if (typeof dir !== 'string' || !path.isAbsolute(dir)) throw bad('"dir" must be a full path to a folder.');
  if (isFolder(dir)) return false;
  const absent = !fs.existsSync(dir);
  if (!absent || create !== true) throw new HttpError(400, `There is no folder ${dir}.`, absent ? { missing: true, folder: dir } : undefined);
  const parent = path.dirname(path.resolve(dir));
  if (!isFolder(parent)) throw bad(`There is no folder ${parent} to make it in. Make that one first.`);
  return true;
}

function makeFolder(dir) {
  try {
    fs.mkdirSync(dir); // one level: a mistyped path makes no tree
  } catch (error) {
    throw bad(`The folder ${dir} could not be made (${error.code}).`);
  }
}

/**
 * The code folders a new project starts with: `folders` ([{ label, path }], full paths), else the one `dir`
 * labeled with its name, else none. The project's own files go in the first one.
 */
function newFolders(body) {
  if (body.folders === undefined || body.folders === null) {
    const { dir } = body;
    return dir === undefined || dir === null || dir === '' ? [] : [{ label: typeof dir === 'string' ? path.basename(path.resolve(dir)) : '', path: dir }];
  }
  if (!Array.isArray(body.folders) || body.folders.some((f) => !isObject(f) || typeof f.label !== 'string' || typeof f.path !== 'string')) {
    throw bad('"folders" is a list of { "label", "path" }, each path a full path to a folder.');
  }
  const folders = body.folders.map((f) => ({ label: f.label.trim(), path: f.path.trim() }));
  const first = folderProblems(folders, { full: true })[0];
  if (first) throw new HttpError(400, first.text, { folder: folders[first.index]?.path, field: first.field, index: first.index });
  const overlap = overlapProblem(folders.map((f) => ({ ...f, dir: path.resolve(f.path) })), folders[0] && path.resolve(folders[0].path));
  if (overlap) throw bad(overlap);
  return folders;
}

async function newProject(body, detect) {
  const { name, kit } = body;
  if (!isText(name) || name.length > 80) throw bad('Give the project a name of up to 80 characters.');
  const folders = newFolders(body);
  // `create`: true makes the one folder `dir`; a list makes the folders it names. Only those the person was told of.
  const told = (where) => (Array.isArray(body.create) ? body.create.includes(where) : body.create === true && where === body.dir);
  const make = folders.filter((f) => folderToMake(f.path, told(f.path)));
  if (kit !== undefined && kit !== null && !(typeof kit === 'string' && KIT.test(kit))) throw bad('"kit" must be the name of a kit, or null for none.');
  const targets = targetsFrom(body.targets);
  const providers = await detect();
  for (const f of make) makeFolder(f.path); // last, so that a refused request leaves nothing behind
  const dir = folders[0]?.path ?? null;
  return addProject(dir, { name: name.trim(), providers, ...(kit !== undefined ? { kit } : {}), ...(targets ? { targets } : {}), ...(body.folders ? { folders } : {}) });
}

const isEdit = (c) => isObject(c) && PROJECT_FILES.includes(c.file) && typeof c.replace === 'string' && (c.find === undefined || (typeof c.find === 'string' && c.find !== ''));
const isTemplate = (c) => isObject(c) && TEMPLATE_PATH.test(c.file) && isText(c.after) && (c.before === null || typeof c.before === 'string');

const lf = (text) => text.replaceAll('\r\n', '\n');

/** A project file's text with one edit made, in LF; null when the text it replaces is not there. */
function edited(text, { find, replace }) {
  if (find === undefined) {
    const head = text.replace(/\n+$/, '');
    return `${head ? `${head}\n\n` : ''}${lf(replace).replace(/\n+$/, '')}\n`;
  }
  const at = text.indexOf(lf(find));
  return at === -1 ? null : text.slice(0, at) + lf(replace) + text.slice(at + lf(find).length);
}

/** Prepares the files a person approved without writing them. */
function setupFiles(dir, changes) {
  if (!Array.isArray(changes) || !changes.length || !changes.every((c) => isEdit(c) || isTemplate(c))) {
    throw bad(`"changes" is a list of { file, find?, replace } where file is one of ${PROJECT_FILES.join(', ')}, or { file: "templates/<name>.md", before, after }.`);
  }
  const files = new Map();
  for (const change of changes) {
    const { file } = change;
    if (!files.has(file)) {
      const original = readText(path.join(dir, '.playout', file));
      files.set(file, { crlf: Boolean(original?.includes('\r\n')), text: original === null ? null : lf(original) });
    }
    const state = files.get(file);
    if (isTemplate(change)) {
      if (state.text !== (change.before === null ? null : lf(change.before))) throw conflict(`${file} has changed since this was proposed, so nothing was changed.`);
      state.text = lf(change.after);
    } else {
      state.text = edited(state.text ?? '', change);
      if (state.text === null) throw conflict(`The text to replace is not in ${file}, so nothing was changed.`);
    }
  }
  return new Map([...files].map(([name, { crlf, text }]) => [name, crlf ? text.replaceAll('\n', '\r\n') : text]));
}

function checkProjectFiles(dir, files, person, validators = []) {
  const templates = [...files.keys()].filter((name) => TEMPLATE_PATH.test(name) && files.get(name) !== null);
  if (files.has('playout.json')) checkSettings(dir, files.get('playout.json'), templates, person);
  if (templates.length) {
    const settings = files.has('playout.json') ? JSON.parse(files.get('playout.json')) : projectOf(dir).settings;
    for (const name of templates) requireTemplate(dir, settings, name, files.get(name));
  }
  if ([...files.values()].includes(null)) {
    const settings = files.has('playout.json') ? JSON.parse(files.get('playout.json')) : projectOf(dir).settings;
    if (files.get(settings.playbook?.template) === null) throw conflict('The template in use must remain available.');
  }
  for (const validator of validators) {
    validator.validate(dir, files, person, { projectOf, bad, conflict, HttpError });
  }
}

function requireTemplate(dir, settings, name, text) {
  const why = templateProblem(dir, settings, name, text);
  if (why) throw bad(`${name} was not saved: ${why}`);
}

/** What only the server can hold a set-up proposal to: the template it names or writes has to work. */
function proposalProblems(dir, { changes, template }) {
  let text = lf(readText(path.join(dir, '.playout', 'playout.json')) ?? '');
  let before = {};
  try {
    before = JSON.parse(text || '{}');
  } catch {
    // a file that does not parse has nothing to widen
  }
  let touched = false;
  for (const change of changes.filter((c) => c.file === 'playout.json')) {
    const next = edited(text, change);
    if (next === null) continue; // applying it is refused by itself
    text = next;
    touched = true;
  }
  let settings;
  try {
    settings = JSON.parse(text);
  } catch {
    return []; // so is a change that leaves no valid file
  }
  const proposed = template && TEMPLATE_PATH.test(template.path) ? [template.path] : [];
  const named = settings.playbook?.template;
  const problems = [];
  if (touched) for (const wider of loosens(before, settings)) problems.push({ path: 'changes', msg: wider.msg });
  const unfounded = touched && allowanceProblem(dir, settings);
  if (unfounded) problems.push({ path: 'changes', msg: `${unfounded}, with a change to playout.json` });
  if (touched && named != null && !knownTemplate(dir, named, proposed)) {
    problems.push({ path: 'changes', msg: `there would be no spec template ${JSON.stringify(named)}: "playbook.template" is ${templateChoices(dir)}, or the file you propose in "template"` });
  } else if (touched && !proposed.includes(named)) {
    const flaw = namedProblem(dir, named);
    if (flaw) problems.push({ path: 'changes', msg: `${named} cannot be used as it is, so propose it corrected in "template". ${flaw}` });
  }
  if (proposed.length) {
    if (named !== template.path) problems.push({ path: 'template.path', msg: `nothing would use it: set "playbook.template" to "${template.path}" with a change to playout.json` });
    const why = templateProblem(dir, settings, template.path, template.text);
    if (why) problems.push({ path: 'template.text', msg: why });
  }
  return problems;
}

/** What the app is given to approve: a proposed template is one more changed file, with its text before and after. */
function proposalOf(dir, { template, allowanceEvidence, ...proposal }) {
  if (allowanceEvidence) proposal.allowanceEvidence = safeEvidence(allowanceEvidence);
  if (!template) return proposal;
  const before = readText(path.join(dir, '.playout', template.path));
  return { ...proposal, changes: [{ file: template.path, why: template.why, before, after: template.text }, ...proposal.changes] };
}

/** A feature's files: the repository's and the ones kept on this Mac under $PLAYOUT_HOME, each path once. */
function featureFiles(dir, id) {
  const roots = [localFeatureDir(dir, id), featureDir(dir, id)];
  const found = new Set();
  const walk = (relative) => roots.forEach((root) => {
    const folder = path.join(root, relative);
    if (!fs.existsSync(folder)) return;
    for (const entry of fs.readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (found.size >= LISTED_FILES || entry.name.startsWith('.')) continue;
      if (entry.isDirectory()) walk(`${relative}/${entry.name}`);
      else if (entry.isFile()) found.add(`${relative}/${entry.name}`);
    }
  });
  // The two results kept at the top of the feature first, so the cap never cuts them.
  for (const name of FEATURE_RESULTS) if (roots.some((root) => fs.existsSync(path.join(root, name)))) found.add(name);
  FEATURE_FOLDERS.forEach(walk);
  return [...found];
}

function logLines(dir, id) {
  const entries = [];
  for (const line of (readText(path.join(featureDir(dir, id), 'log.jsonl')) ?? '').split('\n')) {
    try {
      if (line.trim()) entries.push(JSON.parse(line));
    } catch {
      // a line cut off by a crash is not an entry
    }
  }
  return entries;
}

// The last lines, each with `n`, its place in the whole log: what restoring a point names.
const featureLog = (dir, id) => logLines(dir, id).map((line, n) => ({ ...line, n })).slice(-LOG_LINES);

async function kits(extraCatalogs = []) {
  const { DV } = await import('../../kits/devices/devices.js');
  const list = (folder, ending) => {
    const full = path.join(ROOT, 'kits', folder);
    return fs.existsSync(full) ? fs.readdirSync(full).filter((f) => f.endsWith(ending)).sort() : [];
  };
  const result = {
    devices: DV.targets.map((t) => ({ id: t.id, name: t.name, states: t.states.map(({ id, label }) => ({ id, label })) })),
    components: libraryKitOptions,
    templates: list('templates', '.js').filter((f) => f !== 'shared.js').map((f) => f.slice(0, -3)),
  };
  for (const entry of extraCatalogs) {
    if (entry?.kind && typeof entry.list === 'function') result[entry.kind] = await entry.list();
  }
  return result;
}

// ---------- record operations ----------

const draftVersion = STAGES.draft.versions[0];
const VERSION_SHAPE = {
  'id?': 'id', name: 'string', kind: draftVersion.kind, 'decision?': 'id', 'option?': draftVersion['option?'],
  'pick?': 'id', 'slice?': 'number', why: 'string',
};

// What each argument of an operation must be. Each returns the value to pass on, or undefined to refuse.
const ARG = {
  string: (v) => (typeof v === 'string' ? v : undefined),
  'string|null': (v) => (typeof v === 'string' || v === null ? v : undefined),
  'string[]': (v) => (Array.isArray(v) && v.every((x) => typeof x === 'string') ? v : undefined),
  number: (v) => (Number.isFinite(v) ? v : undefined),
  boolean: (v) => (typeof v === 'boolean' ? v : undefined),
  object: (v) => (isObject(v) ? v : undefined),
  any: (v) => (v !== undefined ? v : undefined),
  comment: (v) =>
    isObject(v) && isObject(v.on) && [v.on.kind, v.on.ref, v.kind, v.text].every((x) => typeof x === 'string') && (v.pin === undefined || isObject(v.pin))
      ? { on: { kind: v.on.kind, ref: v.on.ref }, kind: v.kind, text: v.text, pin: v.pin } // record.js keeps only what a pin has
      : undefined,
  version: (v) => (isObject(v) && validate(VERSION_SHAPE, v).ok ? v : undefined),
};

/** The operations after which an answer in own words may need its estimate. */
const PRICED_BY = ['writeOwn', 'choose', 'restore'];

const needsEngineering = (record, [fact, answer]) => R.allFacts(record).find((f) => f.id === fact)?.answers.find((a) => a.id === answer)?.needs_eng;

/**
 * The record operations a request can name, and nothing else. `args` are what comes after the record
 * and before `who` (a trailing ? is optional). `lead` is the seat the lead acts in for this one:
 * record.js lets leadership read, so the lead has to act as product or engineering.
 */
const OPERATIONS = {
  confirmFact: { args: ['string', 'string'], lead: (record, args) => (needsEngineering(record, args) ? 'engineering' : 'product'), run: (r, [fact, answer], who) => R.confirmFact(r, fact, answer, who) },
  askFact: { args: ['string', 'string'], lead: 'product', run: (r, [fact, answer], who) => R.askFact(r, fact, answer, who) },
  deferFact: { args: ['string'], lead: 'product', run: (r, [fact], who) => R.deferFact(r, fact, who) },
  setTargets: { args: ['string[]'], lead: 'product', run: (r, [targets], who, settings) => R.setTargets(r, targets, who, settings) },
  changeDiscovery: { args: ['object'], lead: 'product', run: (r, [crew], who, _, __, { dir, person }) => {
    if (person.role !== 'owner') throw new R.Refused('The owner chooses the agents that run on this machine.');
    return R.changeDiscovery(r, crew, who, Boolean(workspace(projectOf(dir), { sources: true })));
  } },
  changeConcept: { args: ['string', 'boolean', 'string', 'boolean', 'boolean?'], lead: 'product', run: (r, args, who, settings) => R.changeConcept(r, args, who, settings) },
  requestTarget: { args: ['string'], lead: 'product', run: (r, [target], who, settings) => R.requestTarget(r, target, who, settings) },
  // [decision, option, note]: the note travels with the choice.
  choose: { args: ['string', 'string', 'string?', 'string?', 'string?'], lead: 'product', run: (r, [decision, option, note, seen, noteWas], who) => R.choose(r, decision, option, who, note, seen, noteWas) },
  // [decision, text, was]: an answer in own words; `was` is the answer the writer started from ('' for none), so a
  // change made meanwhile by someone else is refused instead of overwritten.
  writeOwn: { args: ['string', 'string', 'string?', 'string?'], lead: 'product', run: (r, [decision, text, was, seen], who) => R.writeOwn(r, decision, text, was, who, seen) },
  clearOwn: { args: ['string', 'string?'], lead: 'product', run: (r, [decision, was], who) => R.clearOwn(r, decision, who, was) },
  noteChoice: { args: ['string', 'string', 'string?', 'string?'], lead: 'product', run: (r, [decision, note, option, was], who) => R.noteChoice(r, decision, note, who, option, was) },
  setSlice: { args: ['string', 'number'], lead: 'product', run: (r, [decision, slice], who) => R.setSlice(r, decision, slice, who) },
  setThin: { args: ['string', 'boolean'], lead: 'product', run: (r, [decision, thin], who) => R.setThin(r, decision, thin, who) },
  // [decision, option, n, why], or [settled line, null, n, why] for a scenario by convention.
  reprice: { args: ['string', 'string|null', 'number', 'string'], lead: 'engineering', run: (r, [id, option, n, why], who) => R.reprice(r, id, option, n, why, who) },
  signOff: { args: ['string', 'string', 'string'], lead: 'engineering', run: (r, [decision, option, flag], who) => R.signOff(r, decision, option, flag, who) },
  grantException: { args: ['string'], lead: 'engineering', run: (r, [why], who, settings) => R.grantException(r, why, who, settings) },
  // [assumption key, 'accept' | 'answer' | 'reopen', answer]: an owner decides an assumption that changes the build.
  decideAssumption: { args: ['string', 'string', 'string?'], lead: 'product', run: (r, [key, action, answer], who) => R.decideAssumption(r, key, action, answer, who) },
  comment: { args: ['comment'], run: (r, [comment], who) => R.comment(r, comment, who) },
  reply: { args: ['string', 'string'], run: (r, [comment, text], who) => R.reply(r, comment, text, who) },
  withdraw: { args: ['string'], run: (r, [comment], who) => R.withdraw(r, comment, who) },
  addVersion: { args: ['string', 'version'], run: (r, [comment, version], who) => R.addVersion(r, comment, version, who) },
  // The lead gets no automatic seat here: which seat a backing counts for is the whole point of it.
  back: { args: ['string', 'string'], lead: null, run: (r, [comment, outcome], who, settings) => R.back(r, comment, outcome, who, settings) },
  settle: { args: ['string'], lead: 'product', run: (r, [comment], who, settings) => R.settle(r, comment, who, settings) },
  restore: { args: ['number'], lead: 'product', run: (r, [n], who, _, lines) => H.restore(r, lines(), n, who) },
  requestException: { args: [], lead: 'product', run: (r, _, who, settings) => H.requestException(r, who, settings) },
  requestSignoff: { args: ['string', 'string', 'string'], lead: 'product', run: (r, [decision, option, flag], who, settings) => H.requestSignoff(r, decision, option, flag, who, settings) },
  handOff: { args: [], lead: 'product', run: (r, _, who, settings) => {
    if (r.kitTrial) throw conflict('End the component kit trial before handing off this feature.');
    if (R.activeKitTrials(r).length) throw conflict('End the active kit trial before handing off this feature.');
    return R.handOff(r, who, settings);
  } },
  accept: { args: [], lead: 'engineering', run: (r, _, who) => R.accept(r, who) },
  returnForRevision: { args: ['string', 'string'], lead: 'engineering', run: (r, [version, why], who) => R.returnForRevision(r, version, why, who) },
  setOrderState: { args: ['string', 'string', 'string?'], needs: 'op.order-state', run: (r, [order, state, question], who) => R.setOrderState(r, order, state, who, question) },
  // A person's call on a scenario's verdict after a build: accept a miss, or say met or missed after looking.
  judgeScenario: { args: ['string', 'string', 'string?'], run: (r, [scenario, call, why], who) => R.judgeScenario(r, scenario, call, why, who) },
  // A person's sign-off on the built slice after walking through its scenarios.
  signOffSlice: { args: [], run: (r, _, who) => R.signOffSlice(r, who) },
  // After the sign-off: what waited in slice 2 becomes the slice, and the date to ask whether the slice worked.
  startNextRound: { args: [], run: (r, _, who) => R.startNextRound(r, who) },
  setFollowUp: { args: ['string'], run: (r, [date], who) => R.setFollowUp(r, date, who) },
  // [direction, 'accepted' | 'rejected' | 'clear']: a person's verdict on a proposed visual direction.
  reviewVisual: { args: ['string', 'string'], lead: 'product', run: (r, [option, verdict], who) => R.reviewVisual(r, option, verdict, who) },
};

function operationArgs(ops, name, given = []) {
  const kinds = ops[name].args;
  const required = kinds.filter((k) => !k.endsWith('?')).length;
  const refuse = () => bad(`"${name}" takes ${kinds.length ? `(${kinds.join(', ')})` : 'no arguments'} in "args".`);
  if (!Array.isArray(given) || given.length < required || given.length > kinds.length) throw refuse();
  return given.map((value, i) => {
    const checked = ARG[kinds[i].replace('?', '')](value);
    if (checked === undefined) throw refuse();
    return checked;
  });
}

/** Validates requestId replay-once and observed base revision/fingerprint. */
function checkBaseAndRequest({ dir, scope, requestId, payload, base, current, requireBase = false }) {
  if (requestId !== undefined) {
    if (!isValidRequestId(requestId)) throw bad('Give the request a valid request ID.');
    const payloadHash = hashRequestPayload(payload);
    const existing = findRequestReceipt(dir, scope, requestId);
    if (existing) {
      if (existing.payloadHash !== payloadHash) throw conflict('That request ID was already used for a different change.');
      return { duplicate: true, response: { ...existing.response, replayed: true }, payloadHash };
    }
    if (base !== undefined && (typeof base !== 'string' || base !== current)) throw conflict(STALE_MESSAGE);
    if (requireBase && base === undefined) throw new HttpError(400, NO_BASE_MESSAGE, { reason: 'no-base' });
    return { duplicate: false, payloadHash };
  }
  if (base !== undefined && (typeof base !== 'string' || base !== current)) throw conflict(STALE_MESSAGE);
  if (requireBase && base === undefined) throw new HttpError(400, NO_BASE_MESSAGE, { reason: 'no-base' });
  return { duplicate: false, payloadHash: null };
}

/**
 * A feature edit refused because record.json changed since the client read it: the newer record and its revision
 * come back with the unsaved change, and a choice says what is chosen now beside the one that was not saved.
 */
function staleOp(record, name, args) {
  const unsaved = name === 'choose' && typeof args[0] === 'string' ? { decision: args[0], option: args[1] } : null;
  const now = unsaved ? record.choices?.[unsaved.decision]?.option ?? null : undefined;
  return Object.assign(conflict(STALE_MESSAGE), {
    fields: {
      reason: 'stale',
      current: { record, revision: recordRevision(record), ...(unsaved ? { choice: now } : {}) },
      draft: { op: name, args, ...(unsaved ? { choice: unsaved.option } : {}) },
    },
  });
}

const APPEND_ONLY = new Set(['comment', 'reply']);

/** Applies one operation as this person, saves it with its log line, and returns `{ record, fingerprint, replayed? }`. */
function operate(dir, featureId, person, body, ops = OPERATIONS) {
  const name = body.op;
  if (typeof name !== 'string' || !Object.hasOwn(ops, name)) throw bad(`"op" is one of: ${Object.keys(ops).join(', ')}.`);
  const operation = ops[name];
  if (operation.ownerOnly && person.role !== 'owner') throw new HttpError(403, 'Only the person running Playout can do that.');
  if (operation.needs && !may(person.role, operation.needs)) throw new HttpError(403, 'Only the person running Playout can do that.');
  const args = operationArgs(ops, name, body.args);
  const record = readRecord(dir, featureId);
  // `base` is the SHA-256 of record.json's bytes as the client read them (`revision` in every feature reply): a
  // change of any byte since, a blank line added by hand included, makes the edit stale. Checked again under the lock.
  const current = recordRevision(record);
  let check;
  try {
    check = checkBaseAndRequest({
      dir,
      scope: `feature:${featureId}`,
      requestId: body.requestId,
      payload: { op: name, args },
      base: body.base,
      current,
      // Every edit names the revision it was based on; only an addition that overwrites nothing (a comment, a reply)
      // may come without one (section 6).
      requireBase: !APPEND_ONLY.has(name) || Boolean(operation.requireBase),
    });
  } catch (error) {
    throw error.status === 409 && error.message === STALE_MESSAGE ? staleOp(record, name, args) : error;
  }
  if (check.duplicate) return check.response;
  let { seat } = person;
  const asLead = seat === 'lead' && operation.lead !== undefined;
  if (asLead) {
    if (operation.lead === null) throw conflict('A backing counts for one seat: switch your seat to product or engineering, then back it.');
    seat = typeof operation.lead === 'function' ? operation.lead(record, args) : operation.lead;
  }
  const project = projectOf(dir);
  const opSettings = name === 'handOff' ? {
    ...project.settings,
    calibrationSamples: projectSizing(dir).samples,
    kitPins: projectKitPins(project, record),
    surfaceKits: surfaceKitsFor(project, record),
  } : project.settings;
  const who = { ...actor(person.name, seat), ...(person.identity ? { identity: person.identity } : {}) };
  let result;
  try {
    result = operation.run(record, args, who, opSettings, () => logLines(dir, featureId), { dir, featureId, person });
  } catch (error) {
    if (error instanceof R.Refused) throw conflict(error.message);
    throw error;
  }
  const finalLog = asLead ? { ...result.log, via: 'lead' } : result.log;
  // The record as it will be written, so the app's copy and its fingerprint match the file.
  const saved = sanitizer(dir)(result.record);
  const nextFingerprint = R.recordFingerprint(saved);
  // Written only if record.json is still the revision the client read (or, with no base, the one read above):
  // checked under the project's lock, right before writing.
  const base = typeof body.base === 'string' ? body.base : recordRevision(record);
  const revision = savedRevision(saved);
  if (body.requestId) {
    commitTransaction(dir, {
      featureRecord: { id: featureId, record: saved, logEntry: finalLog, base },
      request: {
        scope: `feature:${featureId}`,
        requestId: body.requestId,
        payloadHash: check.payloadHash,
        op: name,
        by: person.name,
        seat: person.seat,
        at: finalLog.at,
        version: nextFingerprint,
        response: { record: saved, fingerprint: nextFingerprint, revision },
      },
    });
  } else {
    saveRecord(dir, saved, finalLog, { base });
  }
  return { record: saved, fingerprint: nextFingerprint, revision };
}

// ---------- the work behind the job routes ----------

/** A layout and a plan are made for what people have decided, so an attended run of one waits for them. */
function requireChoices(record, stage) {
  if (stage === 'layout' && !R.conceptDecisionsCurrent(record)) throw conflict('Redraw decisions in Brief for the current concept settings.');
  if (stage !== 'layout' && stage !== 'plan') return;
  const open = R.allFacts(record).filter((f) => !R.isFactReadyToContinue(record.facts[f.id])).map((f) => `the fact "${f.q}" is not confirmed`);
  open.push(...R.slicePath(record, 1).filter((d) => !record.choices[d.id]).map((d) => `"${d.title}" is not decided`));
  if (open.length) throw conflict(`The ${stage} cannot run yet: ${open.join('; ')}.`);
}

/** "decisions/frequency" and "build form, history" are calls of the stages "decisions" and "build". */
const plainStage = (label) => label?.split(/[ /]/)[0];

/** A stage someone asks for from the app: one shaped reply, whose cost is recorded like any stage's. */
async function askStage(ctx, name, { extra, check }) {
  const core = await useCore(ctx);
  const route = routeFor(ctx, name);
  emit(ctx, 'stage-start', name, `${route.provider} ${route.model ?? ''} ${route.effort ?? ''}`.trim());
  const lookup = name === 'ask' ? lookupFor(ctx, name, route) : null;
  const built = await buildPrompt(name, { project: ctx.project, record: ctx.record, core, extra: { ...extra, mode: lookup?.mode } });
  const ask = await askForShape(ctx, { label: name, route, ...built, shape: stageShape(name), check: (value) => check(core, value, lookup?.mode), ...lookup?.access });
  return { ...ask, looked: lookup?.looked };
}

function closeStage(ctx, name, started, ask, { problems = [], result = ask.value } = {}) {
  const entry = recordRun(ctx, { stage: name, started, asks: [ask], ok: ask.ok && !problems.length, errors: [...ask.errors, ...problems], looked: ask.looked });
  emit(ctx, 'stage-end', name, summary(entry));
  return entry.ok ? { ok: true, result } : { ok: false, result: entry, error: entry.errors.slice(-5).join('; ') };
}

/** The settings a reply is checked against: `research` is how this call looked things up, as its prompt said. */
const checkedAs = (ctx, mode = RESEARCH_MODE) => ({ ...ctx.project.settings, research: mode });

const ON_SCREEN = ['feature', 'step', 'fact', 'decision', 'option', 'given', 'line'];
/** What a question is about: the thing on screen when it was asked, checked, or null for the whole feature. */
function onScreen(value) {
  if (value === undefined || value === null) return null;
  const short = (t, n) => typeof t === 'string' && t.length <= n;
  if (typeof value !== 'object' || !ON_SCREEN.includes(value.kind) || !short(value.ref ?? '', 200) || !short(value.label, 300) || !value.label.trim()
    || (value.detail !== undefined && !short(value.detail, 2000))) {
    throw new HttpError(400, `Say what the question is "about": a kind (${ON_SCREEN.join(', ')}), a ref and a label.`);
  }
  return { kind: value.kind, ref: value.ref ?? '', label: value.label.trim(), ...(value.detail ? { detail: value.detail } : {}) };
}

async function runAsk(ctx, question, about = null, agent = null) {
  const started = Date.now();
  if (agent) ctx.routing = withAgent(ctx.routing, 'ask', agent);
  const ask = await askStage(ctx, 'ask', {
    extra: { question, about },
    check: (core, value, mode) => core.checkStage('ask', value, { record: ctx.record, project: checkedAs(ctx, mode) }),
  });
  return closeStage(ctx, 'ask', started, ask);
}

/** Drafts versions for a comment and puts them on it, as the agent's. People back them or not. */
async function runDraft(ctx, commentId, decision, answer) {
  const started = Date.now();
  const core = await useCore(ctx);
  const ask = await askStage(ctx, 'draft', {
    extra: { commentId, answer, decisionId: decision },
    check: (checks, value) => checks.checkStage('draft', value, { record: ctx.record, project: checkedAs(ctx), catalog: catalogFor(ctx.project, ctx.record), decision }),
  });
  if (!ask.ok) return closeStage(ctx, 'draft', started, ask);

  const versions = [];
  const problems = [];
  for (const version of ask.value.versions) {
    try {
      const taken = new Set(['keep', ...readRecord(ctx.projectDir, ctx.featureId).comments.find((c) => c.id === commentId).versions.map((v) => v.id)]);
      let id = version.id;
      for (let n = 2; taken.has(id); n++) id = `${version.id}-${n}`;
      update(ctx, (record) => core.addVersion(record, commentId, { ...version, id, decision }, actor('agent', 'agent')));
      versions.push({ ...version, id });
    } catch (error) {
      problems.push(`version "${version.name}" was not added: ${error.message}`);
    }
  }
  return closeStage(ctx, 'draft', started, ask, { problems, result: { ...ask.value, versions } });
}

async function runSetup(ctx, extra) {
  const started = Date.now();
  const check = (core, value) => {
    const problems = core.checkStage('setup', value);
    return problems.length ? problems : proposalProblems(ctx.projectDir, value);
  };
  const ask = await askStage(ctx, 'setup', { extra, check });
  const { ok, errors, tries, usage, cost_usd, provider, model, effort } = ask;
  const entry = { stage: 'setup', at: new Date(started).toISOString(), ok, provider, model, effort, ms: Date.now() - started, usage, cost_usd, tries, errors };
  ctx.report(entry, summary(entry));
  return ok ? { ok: true, result: { ...proposalOf(ctx.projectDir, ask.value), proposedBy: provider, base: ctx.revision, ...(extra.review ? { review: extra.review } : {}) } }
    : { ok: false, result: entry, error: errors.slice(-5).join('; ') };
}

// ---------- serving files ----------

/** The real file at `segments` under `root`, or null when there is none or it lies outside. */
function fileUnder(root, segments) {
  if (segments.some((s) => s.includes(':'))) throw bad('That path is not allowed.');
  const inside = (base, file) => file.startsWith(base.endsWith(path.sep) ? base : base + path.sep);
  const file = path.resolve(root, ...segments);
  if (!inside(path.resolve(root), file)) return null;
  try {
    const real = fs.realpathSync.native(file); // a link may lead anywhere
    return inside(fs.realpathSync.native(root), real) && fs.statSync(real).isFile() ? real : null;
  } catch {
    return null;
  }
}

/** `mask` rewrites a text file on its way out. */
function sendFile(res, file, headers = {}, mask) {
  const type = TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
  let data = fs.readFileSync(file);
  if (mask && TEXTUAL.test(type)) data = Buffer.from(mask(data.toString('utf8')));
  res.writeHead(200, {
    'content-type': TEXTUAL.test(type) ? `${type}; charset=utf-8` : type,
    'content-length': data.length,
    'cache-control': 'no-cache',
    ...headers,
  });
  res.end(data);
}

/** Sends a downloadable attachment (text or JSON), masking machine folders for visitors. */
function sendDownload(res, filename, content, contentType = 'application/json') {
  const safeName = String(filename ?? 'download.txt').replace(/[^\w.-]/g, '_');
  const isJson = contentType.includes('json');
  const raw = isJson
    ? (res.forOwner ? `${JSON.stringify(content, null, 2)}\n` : `${visitorJson(content)}\n`)
    : (res.forOwner ? String(content) : machineFolders()(String(content)));
  const data = Buffer.from(raw, 'utf8');
  res.writeHead(200, {
    'content-type': `${contentType}; charset=utf-8`,
    'content-disposition': `attachment; filename="${safeName}"`,
    'content-length': data.length,
    'cache-control': 'no-store',
  });
  res.end(data);
}

/** Only the owner (`res.forOwner`) is told where folders are. */
function sendJson(res, status, value) {
  const data = Buffer.from(res.forOwner ? JSON.stringify(value) : visitorJson(value));
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': data.length, 'cache-control': 'no-store' });
  res.end(data);
}

/** The path as segments, or null when it holds `..`, a backslash, NUL, or an encoding that hides one. */
function segmentsOf(rawPath) {
  if (!rawPath.startsWith('/')) return null;
  const segments = [];
  for (const raw of rawPath.slice(1).split('/')) {
    let segment;
    try {
      segment = decodeURIComponent(raw);
    } catch {
      return null;
    }
    if (segment.includes('..') || /[\\/\0]/.test(segment)) return null;
    segments.push(segment);
  }
  if (segments.at(-1) === '') segments.pop();
  return segments;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const tooBig = () => new HttpError(413, 'The request is larger than 2 MB.');
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= BODY_LIMIT) chunks.push(chunk);
      else {
        chunks.length = 0;
        if (size > DRAIN_LIMIT) req.destroy();
      }
    });
    req.on('close', () => reject(tooBig())); // ignored when the body already arrived
    req.on('error', reject);
    req.on('end', () => {
      if (size > BODY_LIMIT) return reject(tooBig());
      if (!size) return resolve({});
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!isObject(body)) throw new Error('not an object');
        resolve(body);
      } catch {
        // The parser's own message quotes the body, so it is not passed on.
        reject(bad('The body must be a JSON object.'));
      }
    });
  });
}

/** For POST and PUT: a browser names the page that sent them, and it has to be one of ours. */
function sameOrigin(headers) {
  if (headers.origin === undefined) return true;
  try {
    const origin = new URL(headers.origin);
    return /^https?:$/.test(origin.protocol) && origin.host === String(headers.host).toLowerCase();
  } catch {
    return false;
  }
}

// ---------- server-sent events ----------

function createHub(sessions, build) {
  const streams = new Set();
  const write = (stream, event, data) => {
    if (stream.res.writableLength > STREAM_BUFFER) return stream.res.destroy(); // a reader that stopped reading
    stream.res.write(`event: ${event}\ndata: ${stream.res.forOwner ? JSON.stringify(data) : visitorJson(data)}\n\n`);
  };
  /**
   * `about` names the project, and the feature when it is one's. Without it everybody hears. With `wide`, every
   * stream of the project hears, inside a feature or not.
   */
  const send = (event, data, about) => {
    for (const stream of streams) {
      if (about && stream.project && stream.project !== about.project) continue;
      if (about && !about.wide && stream.feature && stream.feature !== about.feature) continue;
      write(stream, event, data);
    }
  };
  /** Tells every stream, each its own words: `dataFor(stream)`. */
  const sendEach = (event, dataFor) => {
    for (const stream of streams) write(stream, event, dataFor(stream));
  };
  const browserOf = ({ person, browser }) => `${person} ${browser ?? ''}`;
  /** Tells each stream who else is here: every other browser once, however many windows it has open. */
  const presence = () => {
    const here = new Map();
    for (const stream of streams) {
      const who = sessions.describe(stream.person, stream.browser);
      if (!who) continue;
      const key = browserOf(stream);
      const feature = stream.feature ?? here.get(key)?.feature;
      here.set(key, { ...who, ...(feature ? { feature } : {}) });
    }
    for (const stream of streams) {
      const people = [...here].filter(([key]) => key !== browserOf(stream)).map(([, who]) => who);
      write(stream, 'presence', { people });
    }
  };
  const heartbeat = setInterval(() => streams.forEach((s) => s.res.write(': still here\n\n')), HEARTBEAT_MS);
  heartbeat.unref();
  const end = (stream) => {
    streams.delete(stream);
    stream.res.end();
  };
  return {
    send,
    sendEach,
    presence,
    /**
     * `running` are the jobs already under way: they are told first, before anything live. `activity` is every
     * agent job in this Playout, for the activity panel (PL-216).
     */
    add(res, person, { project, feature }, running, activity) {
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', 'x-accel-buffering': 'no' });
      res.write('retry: 2000\n\n');
      const stream = { res, person: person.id, browser: person.browser, project, feature };
      // The build first: a page opened on another one takes this one up by itself.
      write(stream, 'hello', { build });
      for (const job of running) write(stream, 'job', job);
      if (activity) write(stream, 'activity', { jobs: activity });
      streams.add(stream);
      res.on('close', () => {
        if (streams.delete(stream)) presence();
      });
      presence();
    },
    drop(test) {
      for (const stream of streams) if (test(stream.person)) end(stream);
      presence();
    },
    close() {
      clearInterval(heartbeat);
      streams.forEach(end);
    },
  };
}

// ---------- the application ----------

function lanAddress() {
  const found = Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
  const home = [/^192\.168\./, /^10\./, /^172\.(1[6-9]|2\d|3[01])\./, /^100\./];
  return home.map((p) => found.find((a) => p.test(a))).find(Boolean) ?? found[0] ?? 'localhost';
}

function createApp({ share, deps }) {
  const sessions = createSessions({ share });
  const roots = { web: deps.webDir ?? path.join(ROOT, 'src', 'web'), core: path.join(ROOT, 'src', 'core'), kits: path.join(ROOT, 'kits') };
  const build = appBuild(Object.values(roots));
  const hub = createHub(sessions, build);
  // Every page hears of every agent job in a few words, for the activity panel (PL-216).
  // Each row is made once for the owner and once for visitors, however many pages listen (PL-229).
  const feed = activityFeed((job) => {
    const rowFor = byAudience((owner) => ({ job: activityRow(job, owner) }));
    hub.sendEach('activity', (stream) => rowFor(stream.res.forOwner));
  });
  const jobs = createJobs({ publish: (job, event) => hub.send('job', event, { project: job.project, feature: job.feature }), changed: (job) => feed.changed(job) });
  // Builds of backlog items from the phone run outside jobs.js (backlog-builds.js). Each is kept here as last told, one
  // object per build that the feed reads when it tells, so the panel lists them with every other job.
  const phoneBuilds = new Map(); // run id → its view
  const nameOf = (p) => { try { return p ? projectOf(projectDirOf(p)).name : undefined; } catch { return undefined; } };
  const buildFeed = activityFeed((view) => {
    const name = nameOf(view.project);
    const rowFor = byAudience((owner) => ({ job: buildRow(view, owner, name) }));
    hub.sendEach('activity', (stream) => rowFor(stream.res.forOwner));
  });
  const heardBuild = (view) => {
    const held = phoneBuilds.get(view.id) ?? {};
    for (const key of Object.keys(held)) delete held[key];
    phoneBuilds.set(view.id, Object.assign(held, view));
    buildFeed.changed(held);
  };
  /** Every agent job in this Playout, the phone's builds among them, as the person sees the panel. */
  const activityOf = (owner, now = Date.now()) => {
    for (const [id, view] of phoneBuilds) if (view.ended && now - Date.parse(view.ended) > 60 * 60 * 1000) phoneBuilds.delete(id);
    return activityList(jobs.all(), owner, now, [...phoneBuilds.values()].map((view) => buildRow(view, owner, nameOf(view.project))));
  };
  const allowanceReviews = new Map();
  const versions = new Map(); // feature → fingerprint of the record last announced
  let port = 0;

  // Collect active Wave 2/3 packages (module-registered + per-server deps.packages).
  const packages = [...new Map([...HTTP_PACKAGES, ...(deps.packages ?? []).map((pkg) => [pkg.name, pkg])]).values()];
  const operations = { ...OPERATIONS };
  const settingsValidators = [];
  const kitProposers = new Map();
  const kitCatalogs = [];
  const acceptHooks = [];
  const beforeRoutes = [];
  const afterRoutes = [];
  for (const pkg of packages) {
    for (const op of pkg.operations ?? []) {
      if (Object.hasOwn(OPERATIONS, op.name)) throw new Error(`Package "${pkg.name}" cannot override built-in op "${op.name}".`);
      operations[op.name] = op;
    }
    for (const validator of pkg.settingsValidators ?? []) settingsValidators.push(validator);
    for (const proposer of pkg.kitProposers ?? []) kitProposers.set(proposer.kind, proposer.propose);
    for (const catalog of pkg.kitCatalog ?? []) kitCatalogs.push(catalog);
    if (typeof pkg.onAccept === 'function') acceptHooks.push(pkg.onAccept);
    for (const entry of pkg.routes ?? []) {
      const compiled = {
        method: entry.method,
        parts: entry.path.slice(1).split('/'),
        action: entry.action ?? 'owner',
        handler: entry.handler,
        readProjection: entry.method === 'GET' && entry.readProjection !== false,
        bodyLimit: entry.bodyLimit, // bytes, refused from content-length before the body is read
      };
      if (entry.priority === 'after') afterRoutes.push(compiled);
      else beforeRoutes.push(compiled);
    }
  }

  const shareUrl = () => (sessions.on ? `http://${lanAddress()}:${port}/?key=${sessions.key}` : undefined);

  const shareState = () => ({ on: sessions.on, ...(sessions.on ? { url: shareUrl() } : {}), seats: sessions.seats() });

  const me = (person) => ({
    name: person.name ?? null,
    seat: person.seat ?? null,
    owner: person.role === 'owner',
    share: { on: sessions.on, ...(sessions.on && person.role === 'owner' ? { url: shareUrl() } : {}) },
    // The agent the owner asks for help, saved on this machine: visitors never choose one.
    ...(person.role === 'owner' ? { agent: readHelpAgent() } : {}),
    version: VERSION,
    build,
    // The optional packages this server loaded, so the page asks no route a missing one would answer (PL-097).
    packages: packages.map((pkg) => pkg.name),
  });

  const detect = async () => (deps.detectProviders ?? (await import('./runner/index.js')).detectProviders)();
  /** The agent for one ask: the one picked in the dialog, else the owner's agent for help, else null (project routing). */
  async function chosenAgent(body) {
    if (body.agent === undefined && !readHelpAgent()) return null;
    const found = await detect();
    return body.agent !== undefined ? checkAgent(body.agent, found) : helpAgentIn(found);
  }

  const fingerprint = (dir, feature) => {
    try { return R.recordFingerprint(readRecord(dir, feature)); }
    catch { return sha(readText(path.join(featureDir(dir, feature), 'record.json')) ?? '').slice(0, 12); }
  };

  /**
   * Tells subscribers to fetch the record again, if it is not the one they were last told about. With `force` they
   * are told also when only the feature's other files changed: a review, an export, the log.
   */
  function announce(dir, project, feature, by, { force = false } = {}) {
    const key = `${project}/${feature}`;
    const version = fingerprint(dir, feature);
    if (versions.get(key) === version && !force) return;
    versions.set(key, version);
    hub.send('record', { feature, version, by }, { project, feature });
  }

  /**
   * The dependencies of one job: the agent runner reports what it is doing to the job as well. Every agent a job starts
   * starts here, so here the job learns which one it runs on (PL-239).
   */
  async function jobDeps(job, seen, quiet = false) {
    const runAgent = deps.runAgent ?? (await import('./runner/index.js')).runAgent;
    return {
      ...deps,
      runAgent: (options) => {
        const shown = withoutEdits();
        job.startsAgent?.(options);
        return runAgent({
          ...options,
          onEvent: (event) => {
            if (quiet) return;
            if (event.type === 'text') {
              const text = shown(event.text);
              return text && job.event('text', { text, ...options.about });
            }
            seen.agent = event.type; // stage.js passes the text on without saying which kind it was
            return options.onEvent?.(event);
          },
        });
      },
    };
  }

  /** A stage context whose progress becomes job events, and whose saved changes are announced. */
  async function featureContext(job, { dir, p, f, by, looked }) {
    const seen = {};
    const ctx = openContext(dir, f, {
      deps: await jobDeps(job, seen),
      signal: job.signal,
      onEvent: ({ type, stage: label, text, ...rest }) => {
        // Notes and the stand-in's moves are about the stage that is running, not stages of their own.
        const stage = type === 'note' || type === 'auto' ? undefined : plainStage(label);
        if (type === 'agent') return job.event(seen.agent ?? 'status', { stage, text, ...rest });
        // Every stage records its run just before it says it ended, so the last run is this one's.
        if (type === 'stage-end') job.event('usage', { stage, text, entry: ctx.record.runs.at(-1), ...rest });
        else job.event(type === 'check' ? 'check' : 'status', { stage, text, ...rest });
        return announce(dir, p, f, by);
      },
    });
    ctx.onLookup = (how) => Object.assign(looked, how);
    ctx.jobId = job.id; // a concept change names the job that ran it, so Undo can say which change it undoes (PL-202)
    // PL-208: a concept's visual design runs on the recommended agent (Claude Opus, high) when the project has not
    // chosen one and Claude Code is here; drawing, Make a demo and Ask's changes all read routing.visual.
    if (conceptOf(ctx.record)) {
      const detect = ctx.deps?.detectProviders ?? (await import('./runner/index.js')).detectProviders;
      ctx.routing = { ...ctx.routing, visual: visualRoute(ctx.routing, await detect().catch(() => [])) };
    }
    return ctx;
  }

  /** A job as it goes out: what jobs.js keeps, and how its research or ask call looked things up, once that is known. */
  const withLookup = (job) => ({ ...job, ...jobs.get(job.id)?.looked });
  const jobReply = (job) => withLookup(jobs.view(job));
  const runningOf = (about) => jobs.running(about).map(withLookup);

  /**
   * Starts a job. It says what it is in plain words and the page its result lands on (src/server/activity.js), and
   * keeps its project's name for the activity panel (PL-216). The agent it runs on is known once it starts one
   * (jobDeps), never guessed from the routing here (PL-239).
   */
  function startJob(spec) {
    describeJob(spec);
    let projectName;
    try {
      projectName = spec.project ? projectOf(projectDirOf(spec.project))?.name : undefined;
    } catch { projectName = undefined; }
    try {
      return { job: jobs.view(jobs.start({ ...spec, ...(projectName ? { projectName } : {}) })) };
    } catch (error) {
      // PL-397: what runs, in the owner's words; the running job's id and kind go beside them, for a page to follow it.
      if (error instanceof Busy) throw new HttpError(409, busyText(error.job), { job: { id: error.job.id, kind: error.job.kind } });
      throw error;
    }
  }

  /** The agent's turn in a kit comment thread. A failed or stopped turn says so in the thread, so it never hangs. */
  function kitFeedbackJob(dir, project, p, person, threadId, agent) {
    const routing = { ...project.settings.routing, 'kit-feedback': project.settings.routing?.['component-kit'] };
    try {
      return startJob({
        scope: p, kind: 'kit-feedback', stage: 'kit-feedback', project: p, by: person.id,
        request: { stage: 'kit-feedback', thread: threadId },
        run: async (job) => {
          try {
            return await runKitFeedback({
              project, projectDir: dir, routing: withAgent(routing, 'kit-feedback', agent), signal: job.signal,
              deps: await jobDeps(job, {}, true),
              onEvent: ({ stage, text }) => job.event('status', { stage, text }),
              report: (entry, text) => job.event('usage', { stage: 'kit-feedback', text, entry }),
            }, threadId);
          } catch (error) {
            agentFailed(dir, threadId, job.signal.aborted ? 'Stopped before answering.' : 'The agent could not answer. Reply again, or pick another agent.');
            throw error;
          }
        },
      });
    } catch (error) {
      agentFailed(dir, threadId, error.message);
      throw error;
    }
  }

  function featureJob({ person, params }, kind, stage, work, request) {
    const { p, f } = params;
    const dir = projectDirOf(p);
    featureOf(dir, f);
    const by = person.name;
    versions.set(`${p}/${f}`, fingerprint(dir, f));
    const looked = {}; // filled in by the call that looks things up
    const reply = startJob({
      scope: `${p}/${f}`,
      kind,
      stage,
      project: p,
      feature: f,
      by: person.id,
      request,
      run: async (job) => {
        // A build or review works in the feature's work tree: marked so, for a discard or merge from anywhere (PL-151).
        const hold = kind === 'build' || kind === 'review' ? holdSpace(dir, f, kind === 'build' ? 'A build' : 'A review') : null;
        try {
          const ctx = await featureContext(job, { dir, p, f, by, looked });
          if (hold) ctx.spaceHold = hold.token;
          return await work(ctx);
        } finally {
          hold?.release();
          if (hold) markSpace(dir, f); // what a discard may take as the build's (PL-093)
          announce(dir, p, f, by);
        }
      },
    });
    jobs.get(reply.job.id).looked = looked;
    return reply;
  }

  const estimateJob = (request) => featureJob(request, 'estimate', 'estimate', (ctx) => estimateOwnAnswers(ctx), { stage: 'estimate' });

  /**
   * An answer in own words is priced as soon as it is written, so Scope can weigh it. While another job runs on the
   * feature the answer waits, and Scope offers to estimate it.
   */
  function estimateSoon(request, record) {
    if (!R.unestimated(record).length) return;
    try {
      estimateJob(request);
    } catch (error) {
      if (!(error instanceof HttpError) || error.status !== 409) throw error;
    }
  }

  /** The checks, the review and the verdicts as one job: `trigger` is build, outside or person. */
  function reviewJob(request, { trigger, send }) {
    // Every review, a person's or the one after a build, holds the current slice's build: before it has one, none starts (PL-135).
    const { project, record } = about(request);
    const unbuilt = reviewWhy(record);
    if (unbuilt) throw conflict(unbuilt);
    // The checks run the project's commands: only those the owner trusted on this computer (PL-148).
    const hold = commandsHold(project);
    if (hold) throw commandsRefused(hold, request.params.p, 'review');
    const by = request.person.name;
    return featureJob(request, 'review', 'review', async (ctx) => ({ ok: true, result: await runChecks(ctx, { trigger, send, by }) }),
      { stage: 'review', ...(trigger !== 'person' ? { trigger } : {}), ...(send ? { send } : {}) });
  }

  /**
   * What starts after a build is done: the checks and the review, with the same verdicts and fix rounds, unless the
   * project turned the automatic review off. `trigger` is `build` for Playout's own build and `outside` when an agent
   * outside Playout reports the work done. Returns the job, or null when nothing started (and why).
   */
  function afterBuild(request, trigger = 'build') {
    try {
      const { project } = about(request);
      if (!reviewSettings(project.settings).afterBuild) return { job: null, why: 'The project turned the automatic review off.' };
      if (folderProblem(project)) return { job: null, why: folderProblem(project) };
      return reviewJob(request, { trigger });
    } catch (error) {
      // Another job may have started in the moment between the two: the review then waits for a person.
      return { job: null, why: error.message };
    }
  }

  // ---------- an agent outside Playout reports work done ----------
  // Its "done" gets the same checks, review and verdicts as a Playout build (updates.js calls the hook). Several
  // that arrive close together start one review, after a quiet spell, since the owner pays for every review run.
  const outsideQuiet = deps.outsideQuietMs ?? OUTSIDE_QUIET_MS;
  const outsideWaits = new Map(); // `${p}/${f}` → the timer that starts the review
  function afterOutside(p, f) {
    const key = `${p}/${f}`;
    clearTimeout(outsideWaits.get(key));
    const timer = setTimeout(() => {
      outsideWaits.delete(key);
      const request = { person: PLAYOUT_PERSON, params: { p, f } };
      let record;
      try { record = about(request).record; } catch { return; }
      // Undone in the meantime, or checked since by another review: nothing new to check.
      if (!outsideDoneSince(record, record.verdicts?.at)) return;
      // A build or a review of the feature runs: look again once it is quiet.
      if (runningOf({ project: p, feature: f }).length) return afterOutside(p, f);
      afterBuild(request, 'outside');
    }, outsideQuiet);
    timer.unref?.();
    outsideWaits.set(key, timer);
  }
  registerUpdateHook('after-build', ({ projectDir, featureId, update }) => {
    if (update.applied && update.status === 'done') afterOutside(projectId(projectDir), featureId);
  });

  /** The project, feature and record a feature route is about. */
  function about({ params }) {
    const dir = projectDirOf(params.p);
    const f = featureOf(dir, params.f);
    const project = projectOf(dir);
    const record = readRecord(dir, f);
    return { dir, p: params.p, f, project: { ...project, settings: R.settingsForSlice(record, project.settings) }, record };
  }

  const handlers = {
    me: ({ person }) => me(person),

    setMe({ person, body }) {
      const changed = sessions.rename(person, body);
      hub.presence();
      return me(changed);
    },

    join({ body, req, res }) {
      const { person, setCookie } = sessions.join(body, req.headers);
      res.setHeader('set-cookie', setCookie);
      return me(person);
    },

    share: () => shareState(),

    setShare({ body }) {
      if (body.on === false) {
        sessions.stop();
        hub.drop((id) => id !== 'owner');
        jobs.stopWhere((j) => j.by !== 'owner');
      } else if (typeof body.remove === 'string') {
        if (!sessions.remove(body.remove)) throw missing('There is no such seat.');
        hub.drop((id) => id === body.remove);
        jobs.stopWhere((j) => j.by === body.remove);
      } else throw bad('Send { "on": false } to end sharing, or { "remove": "<seat id>" }.');
      return shareState();
    },

    async setHelpAgent({ body }) {
      return { agent: writeHelpAgent(body.agent === null ? null : checkAgent(body.agent, await detect())) };
    },

    kitThreads({ params }) {
      const threads = threadsFor(projectDirOf(params.p), params.k);
      const running = runningOf({ project: params.p }).filter((j) => j.kind === 'kit-feedback');
      return { threads, turns: THREAD_TURNS, chars: COMMENT_CHARS, jobs: running };
    },

    async openKitThread({ params, person, body }) {
      const dir = projectDirOf(params.p);
      const project = projectOf(dir);
      const { kit } = await readKitRevision(project, params.k, deps.kitOptions);
      const agent = await chosenAgent(body);
      const thread = openThread(dir, kit, body.part, body.text, { by: person.name ?? null, seat: person.seat ?? null });
      return { thread, ...kitFeedbackJob(dir, project, params.p, person, thread.id, agent) };
    },

    async kitThread({ params, person, body }) {
      const dir = projectDirOf(params.p);
      const who = { by: person.name ?? null, seat: person.seat ?? null };
      if (body.action === 'accept' || body.action === 'withdraw') return { thread: closeThread(dir, params.t, body.action, who) };
      if (body.action !== 'reply') throw bad('Reply, accept or withdraw.');
      const agent = await chosenAgent(body);
      const thread = replyInThread(dir, params.t, body.text, who);
      return { thread, ...kitFeedbackJob(dir, projectOf(dir), params.p, person, thread.id, agent) };
    },

    async providers({ res }) {
      const found = await (deps.detectProviders ?? (await import('./runner/index.js')).detectProviders)();
      // Where a tool is installed is the owner's folder too: a visitor gets its name.
      return res.forOwner ? found : found.map((p) => (p.path ? { ...p, path: path.basename(p.path) } : p));
    },

    kits: () => kits(kitCatalogs),

    projects: () => listProjects().map(projectSummary),

    async addProject({ body }) {
      const { dir, outcome } = await newProject(body, detect);
      // PL-396: a project opened after start may hold an autopilot run its Playout left running: it is marked stopped
      // now, as a start would (settleRun leaves a run that is going on alone).
      if (dir && outcome !== 'created') for (const { id } of listFeatures(dir)) { try { settleRun(autopilotDir(dir, id)); } catch { /* left as it is */ } }
      // A project that is there already, such as a fresh clone: outputs missing from it are rebuilt from its records.
      const rebuilt = outcome === 'created' ? [] : await rebuildOutputs(dir, deps);
      return { ...projectDetail(dir), outcome, rebuilt };
    },

    async example() {
      const { dir, featureId } = await openExample();
      return { projectId: projectId(dir), featureId };
    },

    project: ({ params }) => projectDetail(projectDirOf(params.p)),

    outcomes: ({ params }) => projectOutcomes(projectDirOf(params.p), params.p, { run: deps.sourceCommand }),

    projectKits({ params, person }) {
      return listKits(projectOf(projectDirOf(params.p)), person);
    },

    async kitRevision({ params, query, person, res }) {
      const detail = await readKitRevision(projectOf(projectDirOf(params.p)), params.k, {
        ...deps.kitOptions, retry: person.role === 'owner' && query.get('retry') === '1',
      });
      if (query.get('download') === '1') {
        res.setHeader('Content-Disposition', `attachment; filename="${detail.id}.json"`);
        return detail.kit;
      }
      return detail;
    },

    async proposeKit(reqCtx) {
      const { params, person, body } = reqCtx;
      if (body.kind !== undefined && body.kind !== 'components') {
        const propose = kitProposers.get(body.kind);
        if (!propose) throw bad(`Unknown kit kind "${body.kind}".`);
        return propose(reqCtx, packageHelpers);
      }
      const dir = projectDirOf(params.p);
      const project = projectOf(dir);
      if (body.kit !== undefined) return { id: storeRevision(project, body.kit) };
      const request = kitRequest(body);
      if (!request) throw bad('Give a kit request and a source or a text attachment up to 96 KB.');
      const agent = await chosenAgent(body);
      return startJob({
        scope: params.p, kind: 'component-kit', stage: 'component-kit', project: params.p, by: person.id,
        request: { stage: 'component-kit' },
        run: async (job) => runKitProposal({
          project, projectDir: dir, routing: withAgent(project.settings.routing, 'component-kit', agent), signal: job.signal,
          deps: await jobDeps(job, {}, true),
          onEvent: ({ stage, text }) => job.event('status', { stage, text }),
          report: (entry, text) => job.event('usage', { stage: 'component-kit', text, entry }),
        }, request),
      });
    },

    async reviewKitRevision({ params, person, body }) {
      if (!kitOwner(person)) throw new HttpError(403, 'Only the local engineering or lead seat can approve a revision or request changes.');
      const dir = projectDirOf(params.p);
      const project = projectOf(dir);
      if (!['approve', 'changes'].includes(body.action)) throw bad('Choose approve or request changes.');
      if (body.action === 'changes' && !isText(body.note)) throw bad('Say what should change in the next revision.');
      if (body.action === 'approve') {
        const detail = await readKitRevision(project, params.k, deps.kitOptions);
        if (!detail.report?.ok) throw conflict('The five program checks must pass before approval.');
      }
      const fresh = projectOf(dir);
      if (fresh.revision !== project.revision) throw conflict('Settings changed during review. Read the latest result and try again.');
      return reviewKit(fresh, params.k, body.digest, body.action === 'approve' ? 'kit-approve' : 'kit-changes', actor(person.name, person.seat),
        typeof body.note === 'string' ? body.note.trim().slice(0, 2000) : undefined);
    },

    async trialKitRevision({ params, person, body }) {
      const dir = projectDirOf(params.p);
      const project = projectOf(dir);
      const { feature, digest, end, confirm } = body;
      if (typeof feature !== 'string' || !ID.test(feature)) throw bad('Select a feature for the trial.');
      featureOf(dir, feature);
      if (end !== true) {
        const detail = await readKitRevision(project, params.k, deps.kitOptions);
        if (!detail.report?.ok) throw conflict('The five program checks must pass before a trial.');
      }
      const fresh = projectOf(dir);
      if (fresh.revision !== project.revision) throw conflict('Settings changed during the trial request. Try again.');
      if (runningOf({ project: params.p, feature }).length) throw conflict('Stop the feature job before changing its kit.');
      const record = trialKit(fresh, feature, params.k, digest, { end: end === true, confirm: confirm === true, who: actor(person.name, person.seat), base: body.base });
      announce(dir, params.p, feature, person.name);
      return { record };
    },

    settingsHistory({ params, query }) {
      return readSettingsHistory(projectDirOf(params.p), { before: query.get('before'), allowanceOnly: query.get('filter') === 'allowance', entry: query.get('entry') });
    },

    sizing({ params, query }) {
      assertSafeReadQuery(query);
      return projectSizing(projectDirOf(params.p));
    },

    writeFile({ person, params, body }) {
      const dir = projectDirOf(params.p);
      if (!PROJECT_FILES.includes(params.name)) throw missing(`Only ${PROJECT_FILES.join(', ')} can be written.`);
      const state = prepareSettingsWrite(dir, { ...body, file: params.name, required: true });
      if (state.duplicate) return projectDetail(dir, commitSettings(dir, state));
      if (typeof body.text !== 'string') throw bad('Send the new content as "text".');
      const files = body.restore ? inverseSettings(state, body.restore, body.basis).files : new Map([[params.name, body.text]]);
      if (body.restore && (files.size !== 1 || !files.has(params.name))) throw bad('Apply this previous value from its full review.');
      const reviewJob = body.reviewJob && jobs.get(body.reviewJob);
      const review = reviewJob?.project === params.p && reviewJob.kind === 'setup' && reviewJob.result?.review;
      if (body.reviewJob && (!review || state.events.some((event) => event.reviewOf === review.window))) throw conflict('This allowance review is no longer available.');
      checkProjectFiles(dir, files, person, settingsValidators);
      if (review && (params.name !== 'playout.json' || !allowanceChanged(JSON.parse(state.files.get('playout.json')), JSON.parse(files.get('playout.json'))))) {
        throw bad('To record this review, save the allowance with a fresh basis.');
      }
      return ownerSettings(dir, () => commitSettings(dir, state, files, {
        who: actor(person.name, person.seat), via: body.restore ? 'restore' : review ? 'review' : 'file',
        why: { [params.name]: typeof body.note === 'string' ? body.note.trim() : undefined },
        evidence: review?.evidence ?? body.evidence, reviewOf: review?.window, proposedBy: review ? reviewJob.result.proposedBy : undefined,
      }));
    },

    /**
     * The owner trusts the project's commands they were shown (PL-148), and its agent settings (PL-316). Only commands
     * the settings name now, and agent settings as the project's folders hold them now, are trusted; replies with the
     * commands still untrusted (a pull may have changed them meanwhile).
     */
    trustCommands({ params, body }) {
      const dir = projectDirOf(params.p);
      const project = projectOf(dir);
      if (!Array.isArray(body.commands) || !body.commands.length || !body.commands.every((c) => typeof c === 'string')) throw bad('"commands" lists the commands to trust, as they were shown.');
      const problems = commandProblems(project.settings);
      if (problems.length) throw conflict(commandsHold(project).message);
      const named = new Set([
        ...configuredCommands(project.settings).map((c) => c.command),
        ...projectAgentConfigs(project).map((c) => c.key),
      ]);
      trustCommands(dir, body.commands.map((c) => c.trim()).filter((c) => named.has(c)));
      return { untrusted: untrustedCommands(project) };
    },

    readTemplate({ params }) {
      const dir = projectDirOf(params.p);
      projectOf(dir);
      const folder = path.join(dir, '.playout', 'templates');
      const name = `templates/${params.name}`;
      const file = TEMPLATE_PATH.test(name) ? fileUnder(folder, [params.name]) : null;
      if (!file) throw missing(`There is no template "${name}".`);
      return { name, text: readText(file), revision: fileRevision(file) };
    },

    writeTemplate({ person, params, body }) {
      const dir = projectDirOf(params.p);
      const state = prepareSettingsWrite(dir, { ...body, file: `templates/${params.name}`, required: true });
      if (state.duplicate) return projectDetail(dir, commitSettings(dir, state));
      const name = `templates/${params.name}`;
      if (!TEMPLATE_PATH.test(name)) throw bad('A template is a file such as "ours.md": letters, digits, dots, hyphens and underscores, ending in .md.');
      if (!isText(body.text)) throw bad('Send the new content as "text".');
      requireTemplate(dir, projectOf(dir).settings, name, body.text);
      const files = new Map([[name, body.text]]);
      for (const validator of settingsValidators) validator.validate(dir, files, person, { projectOf, bad, conflict, HttpError });
      return projectDetail(dir, commitSettings(dir, state, files, {
        who: actor(person.name, person.seat), via: 'file', why: { [name]: typeof body.note === 'string' ? body.note.trim() : undefined },
      }));
    },

    async setup({ person, params, body }) {
      const dir = projectDirOf(params.p);
      const project = projectOf(dir);
      let { said, examples } = body;
      const agent = await chosenAgent(body);
      // Asked from one section of the settings: the agent is told which, so it changes that and nothing else.
      const focus = typeof body.focus === 'string' && /^[\w ,.'&()/-]{1,80}$/.test(body.focus) ? body.focus : null;
      if (focus && isText(said)) said = `About the "${focus}" settings only: ${said}`;
      const revision = settingsRevision(dir);
      let review;
      if (body.review === true) {
        if (!holds(person.seat, ['engineering', 'lead'])) throw new HttpError(403, 'Only the local engineering or lead seat can review the allowance.');
        review = readSettingsHistory(dir).review;
        if (!review) throw conflict('An allowance review is not due.');
        const prior = jobs.get(allowanceReviews.get(params.p)?.id);
        if (allowanceReviews.get(params.p)?.window === review.window && ['running', 'done'].includes(prior?.state)) return { job: jobs.view(prior) };
        said = `Review the current allowance of ${project.settings.allowance.n} ${project.settings.unit ?? 'days'}. Explain whether to keep it or use the provisional limit of ${review.evidence.proposed}. Return your assessment in reply, with an empty changes list. A named engineer will decide separately.`;
        examples = JSON.stringify(review.evidence);
      }
      if (!isText(said)) throw bad('Say how the team works in "said".');
      const files = (v) => typeof v === 'string' || (Array.isArray(v) && v.every((x) => typeof x === 'string'));
      if (examples !== undefined && !files(examples)) throw bad('"examples" is text, or a list of texts.');
      const started = startJob({
        scope: params.p,
        kind: 'setup',
        stage: 'setup',
        project: params.p,
        by: person.id,
        request: { stage: 'setup' },
        run: async (job) => {
          const seen = {};
          const ctx = {
            projectDir: dir,
            project,
            revision,
            routing: withAgent(project.settings.routing ?? {}, 'setup', agent),
            signal: job.signal,
            deps: await jobDeps(job, seen),
            onEvent: ({ type, text }) => job.event(type === 'agent' ? (seen.agent ?? 'status') : 'status', { text }),
            report: (entry, text) => job.event('usage', { stage: 'setup', text, entry }),
          };
          return runSetup(ctx, { said, examples, review });
        },
      });
      if (review) allowanceReviews.set(params.p, { window: review.window, id: started.job.id });
      return started;
    },

    applySetup({ person, params, body }) {
      const dir = projectDirOf(params.p);
      const state = prepareSettingsWrite(dir, { ...body, required: body.preview !== true });
      if (state.duplicate) return projectDetail(dir, commitSettings(dir, state));
      if (body.preview === true && body.restore) {
        const { changes } = inverseSettings(state, body.restore, undefined, true);
        return { changes, revision: state.revision };
      }
      const files = body.restore ? inverseSettings(state, body.restore, body.basis).files : setupFiles(dir, body.changes);
      checkProjectFiles(dir, files, person, settingsValidators);
      const job = body.proposalJob && jobs.get(body.proposalJob);
      const proposedBy = job?.project === params.p && job.kind === 'setup' ? job.result?.proposedBy : undefined;
      const why = Object.fromEntries([...files.keys()].map((file) => [file, [
        typeof body.note === 'string' ? body.note.trim() : null,
        ...(Array.isArray(body.changes) ? body.changes : []).filter((change) => change.file === file && typeof change.why === 'string').map((change) => change.why),
      ].filter(Boolean).join(' ')]));
      return ownerSettings(dir, () => commitSettings(dir, state, files, {
        who: actor(person.name, person.seat), via: body.restore ? 'restore' : 'setup', proposedBy, why,
        evidence: proposedBy ? job.result.allowanceEvidence : body.evidence,
      }));
    },

    async addFeature({ person, params, body }) {
      const dir = projectDirOf(params.p);
      projectOf(dir);
      const { brief, title, size = 'feature', mode, origin, targets, concept, discovery, requestId } = body;
      if (!isText(brief)) throw bad('A feature needs a "brief".');
      if (targets !== undefined && (!Array.isArray(targets) || !targets.length || targets.length > 32 || !targets.every((t) => typeof t === 'string'))) {
        throw bad('"targets" lists the ids of the project targets this feature ships to.');
      }
      if (title !== undefined && (typeof title !== 'string' || title.length > 200)) throw bad('"title" is text of up to 200 characters.');
      if (!SIZES.includes(size)) throw bad(`"size" is one of ${SIZES.join(', ')}.`);
      if (mode !== undefined && !['standard', 'single'].includes(mode)) throw bad('"mode" is "standard" or "single".');
      if (origin !== undefined && (!isObject(origin) || !isText(origin.feature) || !isText(origin.version) || !isText(origin.order))) {
        throw bad('"origin" needs { feature, version, order }.');
      }
      const check = checkBaseAndRequest({
        dir,
        scope: 'project',
        requestId,
        payload: { op: 'addFeature', brief, title: title?.trim() ?? null, size, mode: mode ?? null, origin: origin ?? null, ...(targets ? { targets } : {}), ...(concept !== undefined ? { concept } : {}), ...(discovery !== undefined ? { discovery } : {}) },
      });
      if (check.duplicate) return check.response;
      let record;
      try {
        record = await createFeature(dir, { brief, title: title?.trim(), size, mode, origin, targets, concept, discovery, who: { by: person.name, seat: person.seat }, deps });
      } catch (error) {
        if (error instanceof R.Refused) throw bad(error.message);
        throw error;
      }
      const response = { record, fingerprint: R.recordFingerprint(record), revision: fileRevision(path.join(featureDir(dir, record.id), 'record.json')) };
      if (requestId) {
        saveRequestReceipt(dir, 'project', {
          requestId,
          payloadHash: check.payloadHash,
          op: 'addFeature',
          by: person.name,
          seat: person.seat,
          at: record.created,
          version: response.fingerprint,
          response,
        });
      }
      announce(dir, params.p, record.id, person.name);
      return response;
    },

    feature(request) {
      const { dir, p, f, project, record } = about(request);
      const problem = !conceptOf(record) && R.templateMissing(R.settingsForSlice(record, project.settings)); // the spec cannot be written, so nothing can be handed off
      let componentKit, kitProblem;
      try {
        const resolved = featureKit(project, record);
        if (resolved) componentKit = { ...kitMetadata(resolved), ...(resolved.status !== 'built-in' ? { kit: resolved.kit } : {}) };
      } catch (error) { kitProblem = error.message; }
      // Order files the last write could not write again: the feature says its orders are out of date (PL-169).
      const stale = ordersOutOfDate(dir, f);
      return { record, fingerprint: R.recordFingerprint(record), revision: recordRevision(record), componentKit, deviceKits: deviceKitsFor(project, record), surfaceKits: surfaceKitsFor(project, record), layoutComponents: project.settings.layoutComponents ?? {}, kitProblem, log: featureLog(dir, f), files: featureFiles(dir, f), ...(stale.length ? { ordersOutOfDate: stale } : {}), ...(conceptOf(record) ? { prototypeRevision: prototypeRevision(featureDir(dir, f)), autopilot: readAutopilot(dir, f) } : {}), refactor: readRefactorRun(dir, f), jobs: runningOf({ project: p, feature: f }), ...(problem ? { problem } : {}) };
    },

    async op(request) {
      const { dir, p, f, project, record: before } = about(request);
      const { op, args } = request.body;
      if (op === 'layoutStudio' || op === 'layoutTrials') {
        if (!Array.isArray(args) || args.length !== 1 || !isObject(args[0])) throw bad('Send one layout studio action.');
        if (!before.stage.layout) throw conflict('Lay out the slice before adjusting it.');
        // A drawing changes only by comment, through an agent, and the agent picks its components. A person can ask
        // for the drawings to be measured again, nothing more.
        if (op !== 'layoutStudio' || args[0].kind !== 'check') throw conflict('Drawings change by comment. Comment on the part and send it to an agent.');
        assertBase(request.body.base, recordRevision(before), { record: before, revision: recordRevision(before) });
        const original = layoutCheckKey(before, project);
        const prior = before.stage.layout.studio?.check;
        if (prior?.key === original && !prior.error) return { record: before };
        try {
          const report = await checkLayout(before, project, deps.layoutMeasure);
          const fresh = readRecord(dir, f);
          if (!fresh.stage.layout || layoutCheckKey(fresh, projectOf(dir)) !== original) throw conflict('The layout changed while it was measured. Read the new drawing and try again.');
          fresh.stage.layout.studio = { ...fresh.stage.layout.studio, check: report };
          saveRecord(dir, fresh);
          announce(dir, p, f, request.person.name);
          let exportProblem;
          try { await exportOutputs(openContext(dir, f, { deps }), { pictures: false }); }
          catch (error) { exportProblem = error.message; }
          return { record: fresh, exportProblem };
        } catch (error) {
          if (error instanceof R.Refused) throw conflict(error.message);
          throw error;
        }
      }
      if (op === 'accept' && acceptHooks.length) {
        for (const hook of acceptHooks) {
          const handled = await hook(request, packageHelpers);
          if (handled) {
            announce(dir, p, f, request.person.name);
            return handled;
          }
        }
      }
      const outcome = operate(dir, f, request.person, request.body, operations);
      announce(dir, p, f, request.person.name);
      if (PRICED_BY.includes(request.body.op)) estimateSoon(request, outcome.record);
      return outcome;
    },

    /** Estimates the answers in own words that have no estimate yet. */
    estimate(request) {
      const { record } = about(request);
      if (!R.unestimated(record).length) throw conflict('Every answer in own words on the path has its estimate.');
      return estimateJob(request);
    },

    /** A deeper estimate of the slice for the agent count a person chose, from what an agent reads in the code. */
    deeper(request) {
      const { project, record } = about(request);
      let agents;
      try {
        agents = R.agentCount(request.body?.agents);
      } catch (error) {
        if (error instanceof R.Refused) throw bad(error.message);
        throw error;
      }
      if (!workspace(project, { sources: true })) throw conflict('This project has no code to read. Add a code folder in Settings first.');
      if (record.handoff) throw conflict('This slice is handed off, so its estimate is frozen. A deeper estimate is for a slice before hand-off.');
      if (!R.scenarios(record, 1).length) throw conflict('This slice has no first estimate yet. Decide what it ships first.');
      return featureJob(request, 'deeper', 'deeper', (ctx) => estimateDeeper(ctx, agents), { stage: 'deeper', agents });
    },

    /** Concept autopilot (PL-181): one orchestrator run researches and draws one to three concepts. Stop is the job's stop. */
    autopilot(request) {
      const { record } = about(request);
      if (!conceptOf(record)) throw conflict('Autopilot designs concepts: start a concept to use it.');
      if (record.handoff) throw conflict('This slice is handed off, so its concepts are frozen.');
      return featureJob(request, 'autopilot', 'autopilot', (ctx) => runAutopilot(ctx), { stage: 'autopilot' });
    },

    /** Ask to change a concept (PL-184): one agent run reworks concept n's screens and spec; the job names the elements it marks. */
    changeConcept(request) {
      const { dir, f, record } = about(request);
      if (!conceptOf(record)) throw conflict('Only a concept has concepts to change.');
      if (record.handoff) throw conflict('This slice is handed off, so its concepts are frozen.');
      const { change, el } = request.body ?? {};
      if (!isText(change) || change.length > 4000) throw bad('Say the "change" in up to 4000 characters.');
      const plan = planChange(dir, f, request.params.n, change, typeof el === 'string' ? el : null);
      if (!plan) throw missing('There is no such concept.');
      return featureJob(request, 'change', 'change', (ctx) => changeConcept(ctx, { ...plan, change }), { stage: 'change', n: plan.n, els: plan.els, change, ...(plan.demoOnly ? { demoOnly: true } : {}) });
    },

    /** Undo the last change to concept n: its files go back to the revision before. `job` names that change (PL-202). */
    undoConceptChange(request) {
      const { params } = request;
      const { dir, f, record } = about(request);
      if (record.handoff) throw conflict('This slice is handed off, so its concepts are frozen.');
      const running = runningOf({ project: params.p, feature: f })[0];
      if (running) throw conflict(busyText(running, 'undo')); // PL-397: a change or Make a demo on the concept first
      const job = request.body?.job ?? null;
      if (job !== null && typeof job !== 'string') throw bad('Name the change to undo as "job".');
      const undone = undoChange(dir, f, params.n, job);
      if (!undone) throw conflict('There is no change to undo on this concept.');
      return undone;
    },

    /** Make a backlog (PL-187): one agent run proposes backlog items from concept n's spec. Nothing is written yet. */
    conceptBacklog(request) {
      const { dir, f, record } = about(request);
      if (!conceptOf(record)) throw conflict('Only a concept has a spec to make a backlog from.');
      const plan = planChange(dir, f, request.params.n, '', null);
      if (!plan) throw missing('There is no such concept.');
      return featureJob(request, 'backlog', 'backlog', async (ctx) => {
        const out = await proposeBacklog(ctx, { n: plan.n, by: request.person?.name });
        // PL-206: kept beside the job on this machine, so Write backlog still finds it after a restart.
        if (out.ok) keepProposal(dir, f, ctx.jobId, { by: request.person?.name, result: out.result, route: 'concept', revision: out.result.revision });
        return out;
      }, { stage: 'backlog', n: plan.n });
    },

    /** The Backlog step's item list (PL-528): the route, whether it can propose, the proposal, the written items. */
    backlogItems(request) {
      const { dir, f, project, record } = about(request);
      const view = backlogItemsView(dir, f, record, project);
      // Only the owner is told where on this machine the backlog goes, and what an agent run that failed said.
      if (request.person?.role !== 'owner') {
        if (view.folder) view.folder = { ...view.folder, path: path.basename(view.folder.path) };
        if (view.proposal?.result?.why) view.proposal = { ...view.proposal, result: { ...view.proposal.result, why: undefined } };
      }
      return view;
    },

    /**
     * Proposes the feature's items (PL-528) by one agent run, as Make a backlog does for a concept (`n`): a feature's
     * slice is split from its spec, scenarios and wireframes, or one item per slice when no agent can. Nothing is
     * written to the backlog; the proposal is kept beside the job.
     */
    proposeBacklogItems(request) {
      const { dir, f, project, record } = about(request);
      if (conceptOf(record)) {
        request.params.n = String(request.body?.n ?? '');
        return handlers.conceptBacklog(request);
      }
      const route = specRoute(dir, f, record, project);
      return featureJob(request, 'backlog', 'backlog', async (ctx) => {
        const out = await proposeFeatureItems(ctx, { by: request.person?.name });
        if (out.ok) keepProposal(dir, f, ctx.jobId, { by: request.person?.name, result: out.result, route, revision: out.result.revision });
        return out;
      }, { stage: 'backlog' });
    },

    /** Edits, drops or brings back one proposed item (PL-528). Nothing is written to the backlog. */
    editBacklogItem(request) {
      const { dir, f } = about(request);
      editProposal(dir, f, request.body, { by: request.person?.name });
      return handlers.backlogItems(request);
    },

    /**
     * The spec an item was made from, as it was at its revision (PL-222), as text a browser shows: a written item's
     * copy in its backlog folder (`item`), or a proposal's spec while it is still at the proposal's revision (`job`).
     */
    backlogItemSpec(request) {
      const { query, res } = request;
      const { dir, f, project, record } = about(request);
      const spec = itemSpec(dir, f, record, project, { item: query.get('item'), job: query.get('job') });
      const text = `<!-- ${spec.file} at spec revision ${spec.revision} -->\n\n${spec.text ?? ''}`;
      const data = Buffer.from(res.forOwner ? text : machineFolders()(text), 'utf8');
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'content-length': data.length, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      res.end(data);
    },

    /** Discards a proposal that is not written (PL-528, Cancel). */
    discardBacklogItems(request) {
      const { dir, f } = about(request);
      discardProposal(dir, f, request.body?.job);
      return handlers.backlogItems(request);
    },

    /** Writes the kept items of a proposal once (PL-528): the rows, the folders, the IDs on the record. */
    writeBacklogItems(request) {
      const { body, person } = request;
      const { dir, f, project, record } = about(request);
      if (needsFolder(project)) requireOwner(person, 'Only the person running Playout chooses where this backlog is saved.');
      if (body?.repo !== undefined && typeof body.repo !== 'string') throw bad('Name the folder to write to as "repo", a folder label.');
      const written = writeProposal(dir, f, body?.job, record, project, { folder: body?.folder, confirm: body?.confirm === true, who: { by: person.name, seat: person.seat }, repo: body?.repo });
      if (person?.role !== 'owner') delete written.dir;
      return written;
    },

    /** Writes the items picked from a finished proposal (`job`, `picked`: their indexes) into the project's backlog. */
    writeConceptBacklog(request) {
      const { params, body, person } = request;
      const { dir, f, project } = about(request);
      // Only the owner says where on this machine a project's folder goes (PL-215).
      if (needsFolder(project)) requireOwner(person, 'Only the person running Playout chooses where this backlog is saved.');
      const live = jobs.get(body?.job);
      // A job of this server, or the proposal kept beside it when the server has restarted since (PL-206).
      const kept = live ? null : keptProposal(dir, f, typeof body?.job === 'string' ? body.job : null);
      const job = live ? (live.kind === 'backlog' && live.state === 'done' && live.project === params.p && live.feature === f && live.request?.n === Number(params.n) ? live : null)
        : kept?.n === Number(params.n) ? { result: kept.result, written: kept.written } : null;
      const proposal = job?.result ?? null;
      if (!proposal) throw missing('That proposal is gone. Press Make a backlog again.');
      // Written from the Backlog step (PL-528) marks only the kept proposal, so it is read too.
      job.written ??= keptProposal(dir, f, typeof body?.job === 'string' ? body.job : null)?.written ?? null;
      if (job.written) throw conflict(`This proposal is in the backlog already as ${job.written.join(', ')}. Press Make a backlog again for new items.`);
      if (!Array.isArray(body.picked) || !body.picked.every((i) => Number.isInteger(i))) throw bad('Send "picked": the indexes of the proposed items to write.');
      // ponytail: writeBacklog is synchronous, so no second write can start between the check above and this mark.
      if (body.repo !== undefined && typeof body.repo !== 'string') throw bad('Name the folder to write to as "repo", a folder label.');
      const written = writeBacklog(dir, f, { ...proposal, revision: kept?.revision ?? proposal.revision ?? null }, [...new Set(body.picked)], { folder: body.folder, confirm: body.confirm === true, who: { by: person.name, seat: person.seat }, repo: body.repo, category: itemCategory(about(request).record, 'concept') });
      job.written = written.items.map((x) => x.id);
      markProposalWritten(dir, f, body.job, job.written);
      // Only the owner is told where on this machine it went.
      if (person?.role !== 'owner') delete written.dir;
      return written;
    },

    /** Where Make a backlog writes (PL-215): the project's folder, or the one proposed for a project with none. */
    backlogFolder({ params }) {
      return backlogFolderView(projectDirOf(params.p));
    },

    /** Opens the project's backlog folder in this machine's file manager. The owner's only. */
    openBacklogFolder({ params, person }) {
      requireOwner(person);
      return openBacklogFolder(projectDirOf(params.p), deps.openFolder);
    },

    /** Visual directions for a new or early app, from one to three named design approaches. */
    visual(request) {
      const { record } = about(request);
      if (!R.visualEligible(record)) throw conflict('This app already has a visual direction to follow.');
      if (record.handoff) throw conflict('This slice is handed off, so its visual direction is frozen.');
      return featureJob(request, 'visual', 'visual', (ctx) => proposeVisual(ctx), { stage: 'visual' });
    },

    run(request) {
      const { project, record } = about(request);
      const { stage, from, to, auto } = request.body;
      if (stage !== undefined) {
        if (!RECORD_STAGES.includes(stage)) throw bad(`"stage" is one of ${RECORD_STAGES.join(', ')}.`);
        if (!stagesBetween(project.settings, stage, stage, record).length) throw conflict('This step is skipped by the slice playbook.');
        requireChoices(record, stage);
        return featureJob(request, 'run', stage, async (ctx) => {
          // As in a run of several stages: it waits for people before anything is paid for, and answers in own words
          // are priced before anything weighs them.
          const priced = await priceOwnFirst(ctx, stage);
          if (!priced.ok) return { ok: false, result: priced, error: priced.error };
          if (priced.waiting) return { ok: true, result: { ran: priced.ran, stopped: null, waiting: priced.waiting } };
          const entry = await runStage(ctx, stage);
          // New facts change the exported record and spec, as a run of several stages writes them.
          if (entry.ok && (stage === 'facts' || (stage === 'layout' && conceptOf(ctx.record)))) await exportOutputs(ctx, { pictures: false });
          return { ok: entry.ok, result: entry, error: entry.errors.slice(-5).join('; ') };
        }, { stage });
      }
      if (auto !== undefined && typeof auto !== 'boolean') throw bad('"auto" is true or false.');
      if (!auto && from === undefined && to === undefined) throw bad('Send { "stage" }, { "from", "to" } or { "auto": true }.');
      let stages;
      try {
        stages = stagesBetween(project.settings, from, to, record);
      } catch (error) {
        throw bad(error.message);
      }
      // A range that starts earlier stops by itself where it has to wait for people.
      if (!auto) requireChoices(record, stages[0]);
      return featureJob(request, 'run', stages[0] ?? 'ground', async (ctx) => {
        const { ok, ran, stopped, waiting } = await runPipeline(ctx, { from, to, auto });
        return { ok, result: { ran, stopped, waiting }, error: stopped?.why };
      }, { from, to, auto });
    },

    async ask(request) {
      const { record } = about(request);
      const { question } = request.body;
      if (!isText(question) || question.length > 4000) throw bad('Ask a "question" of up to 4000 characters.');
      if (!record.stage.ground) throw conflict('Run research from the brief before asking about this feature.');
      const subject = onScreen(request.body.about);
      // The owner picks the agent for one question; a visitor asks on the owner's choice.
      if (request.body.agent !== undefined && request.person.role !== 'owner') throw new HttpError(403, 'Only the person running Playout picks the agent.');
      const agent = await chosenAgent(request.body);
      return featureJob(request, 'ask', 'ask', (ctx) => runAsk(ctx, question, subject, agent), { stage: 'ask', ...(subject ? { about: subject } : {}) });
    },

    draft(request) {
      const { record } = about(request);
      const { comment, answer } = request.body;
      if (!isText(comment)) throw bad('Name the "comment" to draft versions for.');
      if (answer !== undefined && typeof answer !== 'string') throw bad('"answer" is text.');
      const thread = record.comments.find((c) => c.id === comment);
      if (!thread) throw missing(`There is no comment "${comment}".`);
      if (R.closedWhy(thread)) throw conflict(R.closedWhy(thread));
      const target = R.versionTarget(record, thread);
      if (target.why) throw conflict(target.why); // before an agent is paid for a version nothing can hold
      return featureJob(request, 'draft', 'draft', (ctx) => runDraft(ctx, comment, target.decision, answer || undefined), { stage: 'draft' });
    },

    build(request) {
      const { project, record } = about(request);
      const correctionHold = R.behaviorCorrectionHold(record);
      if (correctionHold) throw conflict(correctionHold);
      const { orders = null } = request.body;
      if (orders !== null && (!Array.isArray(orders) || !orders.length || !orders.every((o) => typeof o === 'string'))) {
        throw bad('"orders" is a list of work order ids; leave it out to build every open one.');
      }
      if (!record.stage.plan) throw conflict('There are no work orders yet: run the pipeline up to "plan" first.');
      const noFolder = folderProblem(project);
      if (noFolder) throw conflict(noFolder);
      // A build runs the project's setup and check commands, and lets its agents run them: only once the owner
      // trusted them on this computer (PL-148). A cloned project's, or ones a pull changed, are shown first.
      const { crew } = request.body;
      const crewWhy = crewProblem(crew);
      if (crewWhy) throw bad(crewWhy);
      // Agent settings in its folders that a chosen agent would load, too (PL-316).
      const hold = commandsHold(project, { crew });
      if (hold) throw commandsRefused(hold, request.params.p, 'build');
      const problem = orders && orderProblem(record, orders);
      if (problem) throw problem.unknown ? bad(problem.why) : conflict(problem.why);
      const reply = featureJob(request, 'build', 'build', async (ctx) => {
        await openSpace(ctx); // every build in its own work tree and branch (PL-047)
        const result = await runBuild(ctx, { orders: orders ?? undefined, crew: crew ?? undefined });
        return { ok: result.ok, result, error: result.stopped?.why };
      }, { stage: 'build', ...(orders ? { orders } : {}) });
      // When the build has ended, the checks and the review start on their own, unless the project turned that off.
      const job = jobs.get(reply.job.id);
      job.settled.then(() => {
        if (job.state === 'done' && job.result?.built?.length) afterBuild(request, 'build');
      });
      return reply;
    },

    /** Where a build would put its work: the repository's branch, last commit and uncommitted files. Reads only. */
    async buildRepo(request) {
      const { dir, f, project: own } = about(request);
      // A feature already built goes on in its own work tree; else the build starts one from the folder as it is now.
      const space = readSpace(dir, f);
      const project = onSpace(own, space);
      const tree = space ? { tree: { branch: space.branch } } : {};
      const found = project.folders.filter((folder) => isFolder(folder.dir));
      if (!found.length) return { git: false, folder: false };
      if (project.folders.length === 1) return { label: found[0].label, ...(await repoStatus(found[0].dir, project.dir)), ...tree };
      const folders = await foldersStatus(found, project.dir);
      return { git: folders.some((x) => x.git), problem: folders.find((x) => x.problem)?.problem ?? null, folders, ...tree };
    },

    /** The feature's work tree, for the owner: where it is, where it merges, and instructions for another harness. */
    workTree(request) {
      if (request.person.role !== 'owner') throw new HttpError(403, 'Only the person running Playout sees where the work tree is.');
      const { dir, f, project, record } = about(request);
      const space = readSpace(dir, f);
      const state = verdictState(record);
      // A work tree with a part removed outside Playout is shown too, so it can be discarded before the next build.
      const left = space ? null : removedSpace(dir, f);
      if (left) return { workTree: spaceView(project, left, record.title), ready: false, why: 'Part of its work tree was removed outside Playout.' };
      return { workTree: space ? spaceView(project, space, record.title, { ready: state.finished }) : null, ready: state.finished, why: state.finished ? null : state.label };
    },

    /** What discarding the feature's work tree would lose, or why it is refused (PL-093): read when the dialog opens. */
    discardInfo(request) {
      if (request.person.role !== 'owner') throw new HttpError(403, 'Only the person running Playout sees where the work tree is.');
      const { dir, f } = about(request);
      return { discard: discardView(dir, f) };
    },

    /** Removes the feature's work tree and branch without merging, once the owner confirmed (PL-093). */
    discard(request) {
      if (request.person.role !== 'owner') throw new HttpError(403, 'Only the person running Playout can discard a work tree.');
      if (request.body?.confirm !== true) throw bad('Confirm the discard: send "confirm": true.');
      const { dir, p, f } = about(request);
      if (runningOf({ project: p, feature: f }).length) throw conflict('Something is running on this feature. Wait for it to end, then discard.');
      try {
        return discardSpace(dir, f);
      } catch (error) {
        throw error.status === 409 ? conflict(error.message) : error;
      }
    },

    /** Merges the feature's work tree back, once the review found it matches the spec and the owner confirmed. */
    async merge(request) {
      if (request.person.role !== 'owner') throw new HttpError(403, 'Only the person running Playout can merge.');
      if (request.body?.confirm !== true) throw bad('Confirm the merge: send "confirm": true.');
      const { dir, p, f, project, record } = about(request);
      if (runningOf({ project: p, feature: f }).length) throw conflict('Something is running on this feature. Wait for it to end, then merge.');
      const state = verdictState(record);
      if (!state.finished) throw conflict(`It is not ready to merge: ${state.label}.`);
      try {
        return await mergeSpace(project, dir, f, { seen: typeof request.body.seen === 'string' ? request.body.seen : null });
      } catch (error) {
        throw error.status === 409 ? conflict(error.message) : error;
      }
    },

    /** A review a person starts. `send` names missed scenarios to send back to a builder first. */
    review(request) {
      const { project, record } = about(request);
      const noFolder = folderProblem(project);
      if (noFolder) throw conflict(noFolder);
      const { send = null } = request.body ?? {};
      if (send !== null) {
        if (!Array.isArray(send) || !send.length || !send.every((id) => typeof id === 'string')) throw bad('"send" is a list of scenario ids.');
        if (!record.stage.plan) throw conflict('There are no work orders yet, so nothing can be sent to a builder.');
      }
      return reviewJob(request, send ? { trigger: 'person', send } : { trigger: 'person' });
    },

    async export(request) {
      const { dir, f, project, record } = about(request);
      const problem = !conceptOf(record) && record.stage.decisions && R.templateMissing(project.settings);
      if (problem) throw conflict(problem);
      await exportOutputs(openContext(dir, f, { deps }));
      const stale = ordersOutOfDate(dir, f); // order files it could not write: the export says so (PL-169)
      return { files: featureFiles(dir, f).filter((file) => file.startsWith('out/')), ...(stale.length ? { ordersOutOfDate: stale } : {}) };
    },

    job({ params }) {
      const job = jobs.get(params.id);
      if (!job) throw missing('There is no such job. Jobs are forgotten when the server restarts.');
      return jobReply(job);
    },

    stopJob({ person, params }) {
      const job = jobs.get(params.id);
      if (!job) throw missing('There is no such job.');
      if (person.role !== 'owner' && job.by !== person.id) throw new HttpError(403, 'You can stop only the jobs you started.');
      jobs.stop(job);
      return jobReply(job);
    },

    /** Every agent job in this Playout: running first, then the last ones that ended (PL-216). */
    activity({ person }) {
      return { jobs: activityOf(person.role === 'owner') };
    },

    events({ person, query, res }) {
      const about = { project: query.get('project') || undefined, feature: query.get('feature') || undefined };
      hub.add(res, person, about, runningOf(about), activityOf(person.role === 'owner'));
    },

    appFile({ rest, root, res }) {
      const file = fileUnder(roots[root], rest);
      if (!file) throw missing('There is no such file.');
      sendFile(res, file);
    },

    appPage({ res }) {
      const file = fileUnder(roots.web, ['index.html']);
      if (!file) throw missing('The web app is not built yet: src/web/index.html is missing.');
      sendFile(res, file);
    },

    featureFile({ params, rest, res }) {
      const dir = projectDirOf(params.p);
      const id = featureOf(dir, params.f);
      // A new historical output is under $PLAYOUT_HOME; one an older Playout left in the repository is read there.
      const file = rest.some((s) => s.startsWith('.')) ? null : fileUnder(localFeatureDir(dir, id), rest) ?? fileUnder(featureDir(dir, id), rest);
      if (!file) throw missing('There is no such file.');
      // Agent-produced pages stay scriptless. The concept player runs in an opaque origin, offline.
      const prototype = [PROTOTYPE_FILE, PREVIOUS_PROTOTYPE_FILE].includes(rest.join('/')) && conceptOf(readRecord(dir, id));
      const active = /\.(html|svg)$/i.test(file);
      const policy = prototype ? PROTOTYPE_CSP : 'sandbox allow-same-origin';
      sendFile(res, file, active ? { 'content-security-policy': policy } : {}, res.forOwner ? undefined : machineFolders());
    },
  };

  const packageHelpers = {
    /** Whether `given` is the access key sharing made. With sharing off there is none, so nothing matches. */
    accessKey: (given) => sessions.on && sameKey(sessions.key, given),
    projectDirOf,
    projectOf,
    featureOf,
    about,
    startJob,
    featureJob,
    runningOf,
    jobs,
    announce,
    fingerprint,
    /** One event on the stream. `about` as the hub takes it: { project, feature?, wide? }, or nothing for everyone. */
    tell: (event, data, about) => {
      hub.send(event, data, about);
      if (event === 'backlog-build') heardBuild(data); // the activity panel lists these too (PL-216)
    },
    sendJson,
    sendDownload,
    chosenAgent,
    jobDeps,
    deps,
    actor,
    HttpError,
    bad,
    conflict,
    missing,
    requireOwner,
    requireSeat,
    assertSafeReadQuery,
    checkBaseAndRequest,
    saveRequestReceipt,
    findRequestReceipt,
    hashRequestPayload,
    prepareSettingsWrite,
    commitSettings,
    commitTransaction,
    resolveSafePath,
    readRecord,
    saveRecord,
    STALE_MESSAGE,
  };

  // Method, path, the line of PERMISSIONS it needs, handler. `:x` is a parameter; a final `*` takes the rest.
  const feature = '/api/projects/:p/features/:f';
  const builtInRoutes = [
    ['GET', '/api/me', 'me.read', 'me'],
    ['POST', '/api/me', 'me.write', 'setMe'],
    ['POST', '/api/me/agent', 'me.agent', 'setHelpAgent'],
    ['POST', '/api/join', 'join', 'join'],
    ['GET', '/api/share', 'share', 'share'],
    ['POST', '/api/share', 'share', 'setShare'],
    ['GET', '/api/providers', 'read', 'providers'],
    ['GET', '/api/kits', 'read', 'kits'],
    ['GET', '/api/projects', 'read', 'projects'],
    ['POST', '/api/projects', 'project.add', 'addProject'],
    ['POST', '/api/examples/trail-notes', 'project.add', 'example'],
    ['GET', '/api/projects/:p', 'read', 'project'],
    ['GET', '/api/projects/:p/outcomes', 'read', 'outcomes'],
    ['GET', '/api/projects/:p/sizing', 'read', 'sizing'],
    ['GET', '/api/projects/:p/backlog-folder', 'read', 'backlogFolder'],
    ['POST', '/api/projects/:p/backlog-folder/open', 'run', 'openBacklogFolder'],
    ['GET', '/api/projects/:p/kits', 'read', 'projectKits'],
    ['POST', '/api/projects/:p/kits', 'setup', 'proposeKit'],
    ['GET', '/api/projects/:p/kits/:k', 'read', 'kitRevision'],
    ['GET', '/api/projects/:p/kits/:k/threads', 'read', 'kitThreads'],
    ['POST', '/api/projects/:p/kits/:k/threads', 'setup', 'openKitThread'],
    ['POST', '/api/projects/:p/kits/:k/threads/:t', 'setup', 'kitThread'],
    ['POST', '/api/projects/:p/kits/:k/review', 'project.write', 'reviewKitRevision'],
    ['POST', '/api/projects/:p/kits/:k/trial', 'project.write', 'trialKitRevision'],
    ['GET', '/api/projects/:p/history', 'read', 'settingsHistory'],
    ['PUT', '/api/projects/:p/files/:name', 'project.write', 'writeFile'],
    ['POST', '/api/projects/:p/trust', 'project.write', 'trustCommands'],
    ['GET', '/api/projects/:p/files/templates/:name', 'project.write', 'readTemplate'],
    ['PUT', '/api/projects/:p/files/templates/:name', 'project.write', 'writeTemplate'],
    ['POST', '/api/projects/:p/setup', 'setup', 'setup'],
    ['POST', '/api/projects/:p/setup/apply', 'setup.apply', 'applySetup'],
    ['POST', '/api/projects/:p/features', 'feature.add', 'addFeature'],
    ['GET', feature, 'read', 'feature'],
    ['POST', `${feature}/op`, 'op', 'op'],
    ['POST', `${feature}/run`, 'run', 'run'],
    ['POST', `${feature}/ask`, 'ask', 'ask'],
    ['POST', `${feature}/draft`, 'draft', 'draft'],
    ['POST', `${feature}/estimate`, 'estimate', 'estimate'],
    ['POST', `${feature}/deeper`, 'run', 'deeper'],
    ['POST', `${feature}/visual`, 'run', 'visual'],
    ['POST', `${feature}/autopilot`, 'run', 'autopilot'],
    ['POST', `${feature}/concepts/:n/change`, 'run', 'changeConcept'],
    ['POST', `${feature}/concepts/:n/undo`, 'run', 'undoConceptChange'],
    ['POST', `${feature}/concepts/:n/backlog`, 'run', 'conceptBacklog'],
    ['POST', `${feature}/concepts/:n/backlog/write`, 'run', 'writeConceptBacklog'],
    ['GET', `${feature}/backlog-items`, 'read', 'backlogItems'],
    ['POST', `${feature}/backlog-items`, 'run', 'proposeBacklogItems'],
    ['POST', `${feature}/backlog-items/edit`, 'run', 'editBacklogItem'],
    ['POST', `${feature}/backlog-items/discard`, 'run', 'discardBacklogItems'],
    ['POST', `${feature}/backlog-items/write`, 'run', 'writeBacklogItems'],
    ['GET', `${feature}/backlog-items/spec`, 'read', 'backlogItemSpec'],
    ['POST', `${feature}/build`, 'build', 'build'],
    ['GET', `${feature}/build/repo`, 'read', 'buildRepo'],
    ['GET', `${feature}/build/work-tree`, 'read', 'workTree'],
    ['POST', `${feature}/build/merge`, 'build', 'merge'],
    ['GET', `${feature}/build/discard`, 'read', 'discardInfo'],
    ['POST', `${feature}/build/discard`, 'build', 'discard'],
    ['POST', `${feature}/review`, 'review', 'review'],
    ['POST', `${feature}/export`, 'export', 'export'],
    ['GET', '/api/activity', 'read', 'activity'],
    ['GET', '/api/jobs/:id', 'read', 'job'],
    ['POST', '/api/jobs/:id/stop', 'job.stop', 'stopJob'],
    ['GET', '/api/events', 'read', 'events'],
    ['GET', '/files/:p/:f/*', 'read', 'featureFile'],
  ].map(([method, pattern, action, handler]) => ({ method, parts: pattern.slice(1).split('/'), action, handler, readProjection: false }));
  const routes = [...beforeRoutes, ...builtInRoutes, ...afterRoutes];

  function route(method, segments) {
    for (const { method: wanted, parts, action, handler, readProjection, bodyLimit } of routes) {
      if (wanted !== method) continue;
      const open = parts.at(-1) === '*';
      const fixed = open ? parts.slice(0, -1) : parts;
      if (open ? segments.length <= fixed.length : segments.length !== fixed.length) continue;
      if (!fixed.every((part, i) => part.startsWith(':') || part === segments[i])) continue;
      const params = Object.fromEntries(fixed.flatMap((part, i) => (part.startsWith(':') ? [[part.slice(1), segments[i]]] : [])));
      return { action, handler, readProjection, bodyLimit, params, rest: segments.slice(fixed.length) };
    }
    if (method !== 'GET') return null;
    const [first, ...rest] = segments;
    if (Object.hasOwn(roots, first ?? '')) return { action: 'app.load', handler: 'appFile', readProjection: false, root: first, rest };
    if (first === 'api' || first === 'files') return null;
    return { action: 'app.load', handler: 'appPage', readProjection: false };
  }

  async function answer(req, res) {
    for (const [name, value] of Object.entries(COMMON_HEADERS)) res.setHeader(name, value);
    const address = deps.remoteAddress ? deps.remoteAddress(req) : req.socket.remoteAddress;
    const [rawPath, ...search] = req.url.split('?');
    const query = new URLSearchParams(search.join('?'));
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    const writes = method === 'POST' || method === 'PUT';

    if (isLoopback(address) && !isLocalHost(req.headers.host, port)) {
      throw new HttpError(403, `From this machine, open Playout as http://localhost:${port}.`);
    }
    if (writes && !sameOrigin(req.headers)) throw new HttpError(403, 'That request came from another site.');

    const person = sessions.identify({ address, headers: req.headers, key: query.get('key') });
    res.forOwner = person.role === 'owner';
    if (person.setCookie) res.setHeader('set-cookie', person.setCookie);
    const segments = segmentsOf(rawPath);
    const found = segments && route(method, segments);
    const needsKey = () => new HttpError(401, 'Open the link with the access key that was shared with you.');
    // Without the key: the app itself and the way in. Everything else, and every unknown address, answers alike.
    if (person.role === 'anyone' && !(found && may(person.role, found.action))) throw needsKey();
    if (!segments) throw bad('That path is not allowed.');
    if (!found) throw missing('There is nothing at that address.');
    if (!may(person.role, found.action)) {
      if (person.role === 'key') throw new HttpError(401, 'Give your name and pick a seat first.');
      throw new HttpError(403, 'Only the person running Playout can do that.');
    }

    if (found.readProjection) assertSafeReadQuery(query);
    if (writes && found.bodyLimit && Number(req.headers['content-length']) > found.bodyLimit) {
      req.resume(); // drained unread, so the refusal can arrive
      throw new HttpError(413, `The request is larger than ${Math.round(found.bodyLimit / 1024)} KB.`);
    }
    const body = writes ? await readBody(req) : undefined;
    const reqCtx = { req, res, person, address, query, body, params: found.params, rest: found.rest, root: found.root };
    const result = typeof found.handler === 'function'
      ? await found.handler(reqCtx, packageHelpers)
      : await handlers[found.handler](reqCtx);
    if (!res.headersSent) sendJson(res, 200, result);
  }

  /** Errors become `{ error }`. Nothing about a request is logged: bodies, cookies and the key stay unwritten. */
  function handle(req, res) {
    answer(req, res).catch((error) => {
      if (res.headersSent) return res.destroy();
      const expected = error instanceof HttpError || error.name === 'SettingsHistoryError' || error.name === 'StoreError';
      const message = expected || res.forOwner ? error.message : 'Something went wrong on the server.';
      return sendJson(res, expected ? error.status : 500, { error: message, ...(expected ? error.fields : {}) });
    });
  }

  return {
    handle,
    shareUrl,
    listening(actual) {
      port = actual;
      const projects = listProjects().map(({ dir }) => ({ dir, id: projectId(dir) }));
      for (const pkg of packages) pkg.startMonitors?.(projects, packageHelpers);
    },
    async close() {
      for (const timer of outsideWaits.values()) clearTimeout(timer);
      unregisterUpdateHook('after-build');
      await Promise.all(packages.map((pkg) => pkg.stopMonitors?.(packageHelpers))); // a build puts its item back first
      await jobs.close();
      feed.close();
      buildFeed.close();
      hub.close();
    },
  };
}

// ---------- starting ----------

/** What starting did with a swap a killed Playout left halfway (recoverConcepts). */
const SETTLED = { finished: 'finished it.', 'rolled back': 'put it back as it was.', cleared: 'removed its unfinished files.', stopped: 'marked it stopped.' };

/** Whether the port already answers as Playout. */
function isPlayout(port) {
  return new Promise((resolve) => {
    const request = http.get({ host: '127.0.0.1', port, path: '/api/me', agent: false, timeout: PROBE_MS }, (response) => {
      response.resume();
      resolve(response.statusCode === 200 && response.headers['x-playout'] !== undefined);
    });
    request.on('timeout', () => request.destroy());
    request.on('error', () => resolve(false));
    request.on('close', () => resolve(false));
  });
}

function openBrowser(url) {
  const [command, args] =
    process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  const child = spawn(command, args, { detached: true, stdio: 'ignore' });
  child.on('error', () => {}); // the address is printed either way
  child.unref();
}

/** Remembers the project named on the command line, and returns the page to open. */
function pageFor(projectDir, featureId) {
  if (!projectDir) return '/';
  const project = readProject(projectDir);
  if (featureId) readRecord(project.dir, featureId);
  const id = projectId(project.dir);
  if (!listProjects().some((p) => projectId(p.dir) === id)) addProject(project.dir);
  return featureId ? `/p/${id}/f/${featureId}` : '/';
}

const listen = (server, port, host) =>
  new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.removeListener('error', reject);
      resolve(server.address().port);
    });
  });

/**
 * @param {{ port?: number, share?: boolean, host?: string, open?: boolean, projectDir?: string, featureId?: string,
 *   deps?: object }} [options] `deps` may replace `runAgent`, `detectProviders`, `sheets`, `print`, `openUrl`,
 *   `webDir`, `remoteAddress` and `sourceCommand` (the git and gh runner behind Outcomes).
 * @returns {Promise<{ url: string, shareUrl?: string, host?: string, reused?: boolean, close: () => Promise<void> }>}
 */
export async function startServer({ port = 4747, share = false, host, open = false, projectDir, featureId, deps = {} } = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('the port is a number from 0 to 65535');
  const bind = host ?? (share ? '0.0.0.0' : '127.0.0.1');
  if (!share && !['127.0.0.1', '::1', 'localhost'].includes(bind)) {
    throw new Error(`listening on ${bind} would open Playout to the network: use --share`);
  }
  const print = deps.print ?? ((line) => process.stdout.write(`${line}\n`));
  const page = pageFor(projectDir, featureId);
  const addressOf = (actual) => `http://${bind === '::1' ? '[::1]' : 'localhost'}:${actual}`;
  const show = (url) => {
    if (open) (deps.openUrl ?? openBrowser)(`${url}${page}`);
  };

  if (port && (await isPlayout(port))) {
    const url = addressOf(port);
    if (!open) throw new Error(`Playout is already running: open ${url}`);
    print(`Playout is already running: ${url}${page}`);
    if (share) print('It was left as it is. To share it, stop it and start it again with --share.');
    show(url);
    return { url, reused: true, close: async () => {} };
  }

  // PL-209: a concept change, Undo, Make a demo or autopilot swap a killed Playout left halfway is finished or rolled
  // back first, named by the kind of step it was (PL-407).
  for (const { dir } of listProjects()) {
    let settled = [];
    try { settled = recoverConcepts(dir); } catch { /* a project folder that is gone or unreadable: nothing to put back */ }
    for (const { feature, n, step, outcome } of settled) {
      const what = n ? `${stepName(step)} ${step === 'change' ? 'to' : 'of'} concept ${n}` : 'autopilot run';
      print(`Playout found an interrupted ${what} in ${feature} and ${SETTLED[outcome] ?? `left it as it is: ${outcome}`}`);
    }
  }
  if (deps.packages === undefined) registerBuiltInPackages();
  const app = createApp({ share, deps });
  const server = http.createServer(app.handle);
  let actual;
  try {
    actual = await listen(server, port, bind);
  } catch (error) {
    await app.close();
    if (error.code === 'EADDRINUSE') throw new Error(`port ${port} is in use by another program: choose another with --port`);
    throw error;
  }
  app.listening(actual);

  const url = addressOf(actual);
  print(`Playout is running at ${url}${page === '/' ? '' : page}`);
  if (share) print(`Share this link. Whoever has it can join: ${app.shareUrl()}`);
  show(url);

  let closing;
  return {
    url,
    host: bind,
    ...(share ? { shareUrl: app.shareUrl() } : {}),
    close: () =>
      (closing ??= (async () => {
        await app.close();
        const closed = new Promise((resolve) => server.close(resolve));
        server.closeAllConnections();
        await closed;
      })()),
  };
}
