// Builds of backlog items asked for from the phone (PL-054). The phone names a ready item; the Mac starts an agent
// in that item's registered repository, on a new branch in its own Git work tree, and reports each agent's last
// activity until the run ends. Nothing is pushed. The work tree is made and recorded as every build makes its own
// (work-trees.js, PL-047), so once the agent committed and the folder's checks pass, the phone gets the feature
// build's Ready to merge: instructions for another harness, and a confirmed merge back through the same mergeSpace
// (PL-096).
//
// Every request carries the access key that sharing made (session.js). The route is open to anyone so that a
// refusal reaches this handler and is written down: the time, the reason and the asking device, never the key.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { missingForm, openDecisions, parseBacklog, patchCell, statusRole } from '../core/backlog.js';
import { stageRoute } from '../core/discovery.js';
import { commandsFor } from './build.js';
import { CHECK_TIMEOUT_MS, runCommand } from './command.js';
import { backlogFolder, inFolder, readItem, setStatus } from './repository.js';
import { listProjects, playoutHome, projectId, readJson, readProject, readText, writeFileAtomic } from './store.js';
import { commandsHold } from './trust.js';
import { NO_SETUP, addWorkTree, discardSpace, discardView, folderCommand, markReviewed, mergeSpace, readSpace, recordSpace, removedSpace, runSetup, runSpace, setupCommand, spaceView, treesHome } from './work-trees.js';

const ITEM_ID = /^[A-Z][A-Z0-9]*-\d+$/;
// ponytail: one fixed limit for the whole Mac; make it a setting when someone needs more than two at once.
export const MAX_RUNNING = 2;
const AGENT_TIMEOUT_MS = 60 * 60_000;
const BODY_LIMIT = 64 * 1024; // a build request is a few short fields
const ACTIVITY_CHARS = 300;

const buildsHome = () => path.join(playoutHome(), 'builds');
/** Where refusals are kept, one JSON line each. Local to this Mac, like every runtime log. */
export const refusalsFile = () => path.join(buildsHome(), 'refusals.jsonl');
/** Every build this Mac ran, by id, so a restart still shows how each ended and why. */
export const runsFile = () => path.join(buildsHome(), 'runs.json');
// What a run keeps on disk: everything but its controller and promise. Machine paths stay on this Mac.
const KEPT = ['id', 'scope', 'project', 'projectDir', 'repo', 'item', 'title', 'state', 'branch', 'base', 'tree', 'started', 'ended', 'status', 'note', 'device', 'agents', 'stopping', 'stoppedBy', 'stoppedAt', 'ready', 'checked', 'unchecked', 'merged', 'discarded'];

class Refused extends Error {
  constructor(status, reason, message) {
    super(message);
    this.status = status;
    this.reason = reason;
  }
}
const refuse = (status, reason, message) => { throw new Refused(status, reason, message); };

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const tryGit = (cwd, ...args) => { try { return git(cwd, ...args); } catch { return null; } };
const now = () => new Date().toISOString();
const real = (dir) => { try { return fs.realpathSync.native(dir); } catch { return path.resolve(dir); } };
const capital = (text) => `${text[0].toUpperCase()}${text.slice(1)}`;

/** What became of the branch: its commits are kept, or nothing was committed. */
function keptOf(run) {
  let commits = 0;
  try { commits = Number(git(run.tree, 'rev-list', '--count', `${run.base}..HEAD`)); } catch { /* the tree is gone: nothing to count */ }
  return { commits, kept: commits ? `${commits} commit${commits === 1 ? '' : 's'} on ${run.branch} ${commits === 1 ? 'is' : 'are'} kept` : `nothing was committed on ${run.branch}` };
}

/** The waiting status of the backlog that holds a run's item. */
function waitingOf(run) {
  const folder = backlogFolder(readProject(run.projectDir), run.repo);
  return parseBacklog(readText(path.join(folder.dir, 'BACKLOG.md')) ?? '').vocabulary.waiting;
}

/** The asking device as the request names it: its address and the name it gives in `x-playout-device`. */
function deviceOf(req) {
  const raw = req.req.headers['x-playout-device'];
  const name = typeof raw === 'string' && raw.trim() && raw.length <= 60 && !/\p{Cc}/u.test(raw) ? raw.trim() : null;
  return { address: req.address ?? null, name };
}

export const keyOf = (req) => {
  const header = req.req.headers['x-playout-key'];
  return typeof header === 'string' && header ? header : req.query?.get('key') ?? undefined;
};

function record(req, refusal, about = {}) {
  const line = { at: now(), reason: refusal.reason, message: refusal.message, device: deviceOf(req), method: req.req.method, route: req.req.url.split('?')[0], ...about };
  try {
    fs.mkdirSync(buildsHome(), { recursive: true });
    fs.appendFileSync(refusalsFile(), `${JSON.stringify(line)}\n`);
  } catch {
    // the refusal still stands when the record cannot be written
  }
}

export function readRefusals() {
  return (readText(refusalsFile()) ?? '').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
}

/** What the phone sees of a run. No machine path is in it. */
const view = (run) => ({
  id: run.id, project: run.project, repo: run.repo, item: run.item, title: run.title,
  state: run.state, ...(run.stopping && run.state === 'running' ? { stopping: true } : {}),
  branch: run.branch, started: run.started, ...(run.ended ? { ended: run.ended } : {}),
  status: run.status, ...(run.note ? { note: run.note } : {}),
  ...(run.state === 'done' ? { ready: Boolean(run.ready) } : {}), ...(run.unchecked ? { unchecked: true } : {}),
  ...(run.merged ? { merged: run.merged } : {}), ...(run.discarded ? { discarded: run.discarded } : {}),
  requestedBy: run.device,
  agents: run.agents.map(({ name, provider, model, state, last, at }) => ({ name, provider, ...(model ? { model } : {}), state, lastActivity: last, at })),
});

const SYSTEM = [
  'You build one backlog item in this Git repository, on the branch that is checked out.',
  "Follow the repository's own rules in CLAUDE.md or AGENTS.md first.",
  'Commit your work on this branch with git. Do not switch branches, merge, rebase or push.',
].join('\n');

/**
 * A phone build has no review, so the folder's build and test commands gate its merge (PL-096): they run in the work
 * tree once the agent committed, and the first that fails ends them.
 * @returns {Promise<{ ok: boolean, text: string, unchecked?: boolean }>}
 */
async function checkRun(run, project, label, signal) {
  const ran = [];
  for (const name of ['build', 'test']) {
    const command = folderCommand(project, label, name);
    if (!command) continue;
    const result = await runCommand(command, { projectDir: project.dir, cwd: run.tree, timeoutMs: project.settings?.checks?.timeout_ms ?? CHECK_TIMEOUT_MS, signal });
    if (!result.ok) return { ok: false, text: `Its ${name} check ${result.timed_out ? 'timed out' : 'failed'}: ${command}. It is not offered for merge.` };
    ran.push(command);
  }
  // No command to run: said before any merge, on the phone and at the Mac (PL-154).
  return ran.length ? { ok: true, text: `Its checks passed: ${ran.join(', ')}.` } : { ok: true, unchecked: true, text: `No checks ran: ${label} names no build or test command, so only the agent's commits were checked.` };
}

function promptFor(item, branch) {
  return [
    `Build ${item.id}: ${item.title}.`,
    `You are on branch ${branch}. Commit what you change. The item is done when its definition of done holds.`,
    '',
    `## work/${item.id}/item.md`,
    item.item?.text ?? '',
  ].join('\n');
}

/**
 * The package: start, follow and stop builds of backlog items. `limit` is how many may run at once on this Mac.
 * `deps.runAgent` (the server's) replaces the runner, as in every other stage.
 */
export function createBacklogBuildsPackage({ limit = MAX_RUNNING } = {}) {
  const runs = new Map(); // run id → run
  const running = () => [...runs.values()].filter((r) => r.state === 'running');
  let counter = 0;

  /** Checks the key, then runs `act`; a refusal is recorded and answered with its reason. */
  async function guarded(req, h, act, about = () => ({}), { owner = false } = {}) {
    try {
      // `owner`: the person running Playout, at the Mac, needs no key here (as on the feature's own merge).
      if (!(owner && req.person?.role === 'owner') && !h.accessKey(keyOf(req))) refuse(401, 'no-key', 'This needs the access key that sharing shows on the Mac. Send it as x-playout-key.');
      return await act();
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      record(req, error, about());
      throw new h.HttpError(error.status, error.message, { reason: error.reason });
    }
  }

  /** An explicit confirmation, and nothing the route does not take: no path, work tree or option can steer a build. */
  function confirmed(req, takes) {
    if (req.body?.confirm !== true) refuse(400, 'no-confirmation', 'Confirm it: send "confirm": true.');
    const extra = Object.keys(req.body).filter((field) => !takes.includes(field));
    if (extra.length) {
      refuse(400, 'unexpected-field', `This request takes only ${takes.map((f) => `"${f}"`).join(' and ')}, not ${extra.map((f) => `"${f}"`).join(', ')}. A build runs only in the registered repository, named by its folder label in "repo".`);
    }
  }

  /** The registered project and the folder whose backlog holds the item, or a refusal. */
  function placeOf(p, repo) {
    const found = listProjects().find((x) => projectId(x.dir) === p);
    if (!found) refuse(404, 'unregistered', `There is no registered project "${p}".`);
    const project = readProject(found.dir);
    let folder;
    try { folder = backlogFolder(project, repo); } catch { refuse(404, 'unregistered', `Project "${p}" has no registered folder labeled "${repo}".`); }
    return { project, folder };
  }

  /** The item as it must be to build: waiting, answered, with a definition of done. */
  function readyItem(project, folder, id) {
    if (!ITEM_ID.test(id)) refuse(400, 'not-ready', `"${id}" is not an item ID.`);
    let item;
    try { item = readItem(project.dir, folder.label, id); } catch (error) { refuse(404, 'not-ready', error.message); }
    const { vocabulary } = parseBacklog(readText(path.join(folder.dir, 'BACKLOG.md')) ?? '');
    const role = statusRole(vocabulary, item.status);
    if (role === 'needs-decision' || openDecisions(item.decisions).length || item.questions.length) {
      refuse(409, 'not-ready', `${id} has an open decision. Answer it before building.`);
    }
    const broken = item.decisions.find((d) => d.outcome === 'invalid');
    if (broken) refuse(409, 'not-ready', `${id} has a decision file that cannot be read: ${broken.name}. Fix it before building.`);
    if (role !== 'waiting') refuse(409, 'not-ready', `${id} is ${item.status}. Only an item that is ${vocabulary.waiting} can be built.`);
    const dir = path.join(folder.dir, 'work', id);
    const files = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name);
    const lacks = missingForm(item.type, item.item?.text, files, readText(path.join(dir, 'current.html')), inFolder(dir));
    if (!/^## Definition of done\n+\S/m.test((item.item?.text ?? '').replace(/\r\n/g, '\n')) && !lacks.includes('## Definition of done')) lacks.push('## Definition of done');
    if (lacks.length) refuse(409, 'not-ready', `${id} is not ready to build. Missing: ${lacks.join(', ')}.`);
    return { item, vocabulary };
  }

  /** Sets the item's status from what this run last wrote. A refused write is kept as part of the note. */
  function moveTo(run, to) {
    try {
      setStatus(run.projectDir, run.repo, run.item, run.status, to);
      run.status = to;
      return null;
    } catch (error) {
      return `The status stays ${run.status}: ${error.message}`;
    }
  }

  // ponytail: the whole file is written on each change of state (not on each activity line); fine for a few hundred builds.
  function save() {
    const kept = Object.fromEntries([...runs.values()].map((run) => [run.id, Object.fromEntries(KEPT.filter((k) => run[k] !== undefined).map((k) => [k, run[k]]))]));
    try { writeFileAtomic(runsFile(), `${JSON.stringify(kept, null, 2)}\n`); } catch { /* the build goes on; only its record after a restart is lost */ }
  }

  /**
   * Reads the builds kept on disk. One still marked running was cut off when Playout stopped without closing: its
   * agent ended with it. It is marked stopped with a note, and its item goes back to waiting if it is still In progress.
   */
  function load() {
    let kept = {};
    try { kept = readJson(runsFile(), {}); } catch { /* an unreadable file: start again */ }
    for (const run of Object.values(kept ?? {})) {
      if (!run?.id || runs.has(run.id)) continue;
      runs.set(run.id, run);
      const n = Number(/-(\d+)$/.exec(run.id)?.[1]);
      if (n > counter) counter = n;
      if (run.state !== 'running') continue;
      run.state = 'stopped';
      run.stopping = false;
      run.ended = now();
      for (const agent of run.agents ?? []) Object.assign(agent, { state: 'stopped', last: 'Stopped when Playout stopped', at: run.ended });
      let back = null;
      try { back = run.status === 'In progress' ? moveTo(run, waitingOf(run)) : null; } catch (error) { back = `The status stays ${run.status}: ${error.message}`; }
      run.note = [`Playout stopped while this build ran; it was found at ${run.ended}. ${capital(keptOf(run).kept)}, and changes not committed stay in the work tree on the Mac.`, back].filter(Boolean).join(' ');
    }
    save();
  }

  function start(req, h) {
    confirmed(req, ['confirm', 'repo']);
    const { repo: named } = req.body;
    if (named !== undefined && (typeof named !== 'string' || !named)) refuse(404, 'unregistered', '"repo" is the label of a registered folder.');
    const { project, folder } = placeOf(req.params.p, named);
    const id = req.params.id;
    const scope = `${req.params.p}/${folder.label}/${id}`;
    if (running().some((r) => r.scope === scope)) refuse(409, 'busy', `${id} is already building.`);
    const { item, vocabulary } = readyItem(project, folder, id);
    if (running().length >= limit) refuse(429, 'limit', `This Mac is already running ${limit} builds, its limit. Wait for one to end or stop one.`);
    const route = stageRoute(project.settings.routing, 'build');
    if (!route.provider) refuse(409, 'no-agent', 'This project has no agent for builds. Set routing.default.provider in .playout/playout.json on the Mac.');
    // The build runs the project's setup and check commands: only those the owner trusted on the Mac (PL-148). The
    // phone cannot show and trust them; the Mac asks when a build starts there.
    const hold = commandsHold(project);
    if (hold) refuse(409, hold.reason, hold.reason === 'untrusted-commands' ? `${id} was not started: this project's commands are not trusted on the Mac yet. Start a build in Playout on the Mac to see them and trust them.` : hold.message);

    let top;
    try { top = git(folder.dir, 'rev-parse', '--show-toplevel'); } catch { top = null; }
    if (!top || real(top) !== real(folder.dir)) refuse(409, 'not-a-repository', `${folder.label} is not the top of a Git repository, so a build cannot get its own branch.`);
    let base;
    try { base = git(folder.dir, 'rev-parse', 'HEAD'); } catch { refuse(409, 'not-a-repository', `${folder.label} has no commit yet to branch from.`); }

    // Everything from here to the agent's start is synchronous, so two requests cannot both pass the checks above.
    const stamp = now().replace(/\D/g, '').slice(0, 14);
    while (runs.has(`${stamp}-${++counter}`));
    const runId = `${stamp}-${counter}`;
    const branch = `playout/${id.toLowerCase()}-${stamp}${counter > 1 ? `-${counter}` : ''}`;
    const tree = path.join(treesHome(), req.params.p, `${id}-${stamp}-${counter}`);
    const run = {
      id: runId, scope, project: req.params.p, projectDir: project.dir, repo: folder.label, item: id, title: item.title,
      state: 'running', branch, base, tree, started: now(), status: item.status, device: deviceOf(req), controller: new AbortController(),
      agents: [{ name: 'builder', provider: route.provider, model: route.model ?? null, state: 'starting', last: 'Starting', at: now() }],
    };

    const moved = moveTo(run, 'In progress');
    if (moved) refuse(409, 'not-ready', moved);
    try {
      addWorkTree(folder.dir, { branch, tree, base });
      // Recorded as a feature's work tree is, so it merges back the same way (PL-096).
      recordSpace(project.dir, runSpace(runId), { branch, at: run.started, parts: [{ labels: [folder.label], top: real(top), tree, base, from: tryGit(folder.dir, 'symbolic-ref', '-q', '--short', 'HEAD') }] });
    } catch (error) {
      moveTo(run, vocabulary.waiting);
      throw new h.HttpError(500, `The branch could not be made: ${String(error.stderr ?? error.message).trim().split('\n')[0]}`);
    }
    runs.set(run.id, run);
    save();
    tell(h, run);
    // The agent may run the project's own checks (its "checks" commands and checks.allow), as a feature build may.
    const commands = ['git', ...commandsFor({ project }, 'backlog build')];
    run.settled = drive(run, h, { item, route, vocabulary, commands, setup: { command: setupCommand(project, folder.label), label: folder.label, owner: folder.dir, project } });
    return view(run);
  }

  const tell = (h, run) => h.tell('backlog-build', view(run), { project: run.project, wide: true });

  async function drive(run, h, { item, route, vocabulary, commands, setup }) {
    const agent = run.agents[0];
    const runAgent = h.deps.runAgent ?? (await import('./runner/index.js')).runAgent;
    // The folder's setup command (PL-092) prepares the new work tree before the agent starts; a failure ends the run.
    let setUp = null;
    let setupFailed = null;
    if (setup.command) {
      agent.last = `Setting up the work tree: ${setup.command}`;
      tell(h, run);
      try { setUp = await runSetup(setup.project, { ...setup, dir: run.tree, signal: run.controller.signal }); } catch (error) { setupFailed = error.message; }
    }
    if (!setupFailed) agent.state = 'running';
    const result = setupFailed ? { ok: false } : await runAgent({
      provider: route.provider, model: route.model, effort: route.effort,
      system: SYSTEM, prompt: promptFor(item, run.branch), cwd: run.tree, tools: 'write', commands,
      timeoutMs: AGENT_TIMEOUT_MS, signal: run.controller.signal,
      onEvent: ({ text }) => {
        if (!text?.trim()) return;
        agent.last = text.trim().replace(/\s+/g, ' ').slice(0, ACTIVITY_CHARS);
        agent.at = now();
        tell(h, run);
      },
    }).catch((error) => ({ ok: false, error: error.message }));

    const { commits, kept } = keptOf(run);
    let checked = null;
    if (!run.stopping && result.ok && commits) {
      const last = agent.last;
      agent.last = 'Playout is running the checks';
      tell(h, run);
      checked = await checkRun(run, setup.project, setup.label, run.controller.signal);
      agent.last = last; // the agent's own last line, as before the checks
    }
    agent.at = now();
    if (run.stopping) {
      agent.state = 'stopped';
      agent.last = 'Stopped';
      run.state = 'stopped';
      const who = run.stoppedBy?.name ?? run.stoppedBy?.address ?? 'a device';
      run.note = [`Stopped from ${who} at ${run.stoppedAt}. ${capital(kept)}, and changes not committed stay in the work tree on the Mac.`, moveTo(run, vocabulary.waiting)].filter(Boolean).join(' ');
    } else if (result.ok && commits) {
      agent.state = 'done';
      run.state = 'done';
      run.ready = checked.ok;
      run.checked = checked.text;
      if (checked.unchecked) run.unchecked = true;
      // Failing checks keep the item out of Done (PL-154): it waits to be built again, and its work tree stays to look at.
      const done = vocabulary.finished[0];
      const why = !checked.ok ? moveTo(run, vocabulary.waiting) ?? `It goes back to ${vocabulary.waiting}.`
        : done ? moveTo(run, done) : 'This backlog names no finished status, so the status stays as it is.';
      // What the merge takes: the work tree as the build and its checks left it. Later edits are named (PL-094).
      markReviewed(run.projectDir, runSpace(run.id));
      run.note = [`The agent finished: ${kept}.`, checked.text, run.ready ? 'It is ready to merge.' : null, why].filter(Boolean).join(' ');
    } else if (setupFailed) {
      agent.state = 'not started';
      agent.last = 'Not started: the setup failed';
      run.state = 'failed';
      run.note = [`${setupFailed}. No agent started.`, moveTo(run, vocabulary.waiting)].filter(Boolean).join(' ');
    } else {
      agent.state = 'failed';
      run.state = 'failed';
      const error = result.ok ? 'it ended without committing anything' : result.error;
      run.note = [`The agent did not finish: ${error}. ${capital(kept)}.`, moveTo(run, vocabulary.waiting)].filter(Boolean).join(' ');
    }
    if (setUp) run.note = `${setUp}. ${run.note}`;
    else if (!setup.command && run.state !== 'stopped') run.note = `${run.note} ${NO_SETUP}.`; // a Stop says only what was kept
    run.ended = now();
    save();
    tell(h, run);
  }

  function findRun(req) {
    const run = runs.get(req.params.run);
    if (!run) refuse(404, 'unknown-run', `There is no build "${req.params.run}" on this Mac.`);
    return run;
  }

  async function stop(req, h) {
    confirmed(req, ['confirm']);
    const run = findRun(req);
    if (run.state !== 'running') refuse(409, 'not-running', `That build already ended: ${run.state}.`);
    if (!run.stopping) {
      run.stopping = true;
      run.stoppedBy = deviceOf(req);
      run.stoppedAt = now();
      run.agents[0].last = 'Stopping';
      run.controller.abort();
      save();
      tell(h, run);
    }
    await run.settled;
    return view(run);
  }

  /** Why a build cannot merge now, or null. */
  function notReady(run) {
    if (run.merged) return 'it was merged already';
    if (run.discarded) return 'it was discarded';
    if (run.state !== 'done') return run.state === 'running' ? 'it is still building' : `it ended ${run.state}`;
    return run.ready ? null : run.checked ?? 'it was built before Playout offered merge back';
  }

  /**
   * Ready to merge (PL-096), as a feature's Review shows it: where it goes, and instructions for another harness. Only
   * the owner gets the work tree's paths and the instructions; anyone else with the key gets the target and the files
   * changed since the build, and is told to merge from the Mac.
   */
  function mergeInfo(req) {
    const run = findRun(req);
    // One with a part removed outside Playout is shown too, so it can be discarded (PL-151, PL-154).
    const space = readSpace(run.projectDir, runSpace(run.id)) ?? removedSpace(run.projectDir, runSpace(run.id));
    let why = notReady(run);
    const full = space ? spaceView(readProject(run.projectDir), space, `${run.item}: ${run.title}`, { ready: !why, passed: `It was built from the phone and has no review. ${run.checked ?? ''}`.trim() }) : null;
    if (!why && full?.removed) why = 'part of its work tree was removed outside Playout';
    const workTree = full && req.person?.role !== 'owner'
      ? { branch: full.branch, parts: full.parts.map(({ label, target }) => ({ label, target })), unreviewed: full.unreviewed, merge: 'Merge it from Playout on the Mac.' }
      : full;
    // A build from before PL-096 has no work tree record: its branch is left for a person, and the page says so (PL-154).
    const gone = run.state === 'done' && !run.merged && !run.discarded && !space;
    const needsPerson = gone ? `It has no work tree record${run.ready === undefined ? ', as it was built before Playout offered merge back' : ''}, so Playout cannot merge or discard it. Its branch ${run.branch} needs a person.` : null;
    return { ready: !why && Boolean(workTree), why: why ?? (workTree ? null : 'its work tree is gone'), workTree, checked: run.checked ?? null, unchecked: Boolean(run.unchecked), needsPerson };
  }

  /** What discarding the build's work tree would lose, for the owner only, as a feature's discard says it (PL-093). */
  function discardInfo(req) {
    if (req.person?.role !== 'owner') refuse(403, 'not-owner', 'Only the person running Playout can discard.');
    const run = findRun(req);
    return { discard: discardView(run.projectDir, runSpace(run.id)) };
  }

  /** Removes the build's work tree and branch without merging: the feature build's own discard, with its guards. */
  function discard(req, h) {
    if (req.person?.role !== 'owner') refuse(403, 'not-owner', 'Only the person running Playout can discard.');
    confirmed(req, ['confirm']);
    const run = findRun(req);
    if (run.state === 'running') refuse(409, 'busy', `${run.item} is still building. Stop it first.`);
    if (run.merging) refuse(409, 'busy', `${run.item} is merging.`);
    let done;
    try {
      done = discardSpace(run.projectDir, runSpace(run.id));
    } catch (error) {
      if (error.status === 409) refuse(409, 'not-discarded', error.message);
      throw error;
    }
    run.ready = false;
    run.discarded = now();
    run.note = `${run.note} Discarded at the Mac: ${run.branch} and its work tree are removed.`;
    save();
    tell(h, run);
    return { ...done, build: view(run) };
  }

  /**
   * The status moves Playout's builds made in the folder's BACKLOG.md and nobody committed, as mergeSpace sets them aside
   * for the merge and puts them back after it (PL-418): the latest build of each item there holds the status Playout
   * last wrote. A cell is Playout's only while it still says what Playout wrote and the committed file says otherwise.
   * One the merged branch changed itself, or a row it removed, is left as the branch has it.
   */
  function ownStatuses(run) {
    const latest = new Map();
    for (const r of [...runs.values()].sort((a, b) => String(a.started).localeCompare(String(b.started)))) {
      if (r.projectDir === run.projectDir && r.repo === run.repo && r.status) latest.set(r.item, r.status);
    }
    const cell = (text, id) => parseBacklog(text).rows.find((r) => r.id === id)?.cells.Status;
    const shift = (text, id, from, to) => { try { return patchCell(text, id, 'Status', from, to); } catch { return text; } };
    let dir;
    try { dir = backlogFolder(readProject(run.projectDir), run.repo).dir; } catch { return null; } // the folder is gone
    let undone = [];
    return {
      dir,
      file: 'BACKLOG.md',
      undo(text, committed) {
        undone = [];
        let next = text;
        for (const [id, status] of latest) {
          const was = cell(committed, id);
          if (!was || was === status) continue;
          const back = shift(next, id, status, was);
          if (back !== next) undone.push({ id, was, status });
          next = back;
        }
        return next;
      },
      redo: (text) => undone.reduce((next, { id, was, status }) => shift(next, id, was, status), text),
    };
  }

  /** Merges a build back once it is ready and confirmed: the feature build's own merge, with its guards (PL-094). */
  async function merge(req, h) {
    if (req.person?.role !== 'owner') refuse(403, 'not-owner', 'Only the person running Playout can merge.');
    confirmed(req, ['confirm', 'seen']);
    const run = findRun(req);
    const why = notReady(run);
    if (why) refuse(409, 'not-ready', `${run.item} is not ready to merge: ${why}.`);
    if (run.merging) refuse(409, 'busy', `${run.item} is merging already.`);
    run.merging = true;
    let done;
    try {
      done = await mergeSpace(readProject(run.projectDir), run.projectDir, runSpace(run.id), { seen: typeof req.body.seen === 'string' ? req.body.seen : null, own: ownStatuses(run) });
    } catch (error) {
      if (error.status === 409) refuse(409, 'not-merged', error.message);
      throw error;
    } finally {
      run.merging = false;
    }
    run.ready = false;
    run.merged = done.merged;
    const who = deviceOf(req);
    run.note = `${run.note} Merged into ${done.merged.map((m) => `${m.target} at ${m.sha}`).join(' and ')} from ${who.name ?? who.address ?? 'a device'}.${done.ownLost ? ' The statuses Playout set in BACKLOG.md could not be put back after the merge: set them again.' : ''}`;
    save();
    tell(h, run);
    return { ...done, build: view(run) };
  }

  const about = (req) => () => ({ project: req.params.p ?? null, item: req.params.id ?? null, run: req.params.run ?? null });
  const ACTION = 'backlog.build';
  return {
    name: 'backlog-builds',
    routes: [
      { method: 'POST', path: '/api/projects/:p/backlog/:id/build', action: ACTION, priority: 'before', bodyLimit: BODY_LIMIT, handler: (req, h) => guarded(req, h, () => start(req, h), about(req)) },
      { method: 'GET', path: '/api/builds/refused', action: ACTION, priority: 'before', handler: (req, h) => guarded(req, h, () => ({ refused: readRefusals() }), about(req)) },
      // The owner, at the Mac, lists them on the project's Backlog to merge or discard them (PL-154).
      { method: 'GET', path: '/api/builds', action: ACTION, priority: 'before', handler: (req, h) => guarded(req, h, () => ({ limit, builds: [...runs.values()].map(view) }), about(req), { owner: true }) },
      { method: 'GET', path: '/api/builds/:run', action: ACTION, priority: 'before', handler: (req, h) => guarded(req, h, () => view(findRun(req)), about(req)) },
      // The owner, at the Mac, stops a phone's build from Agent activity without the key (PL-229).
      { method: 'POST', path: '/api/builds/:run/stop', action: ACTION, priority: 'before', bodyLimit: BODY_LIMIT, handler: (req, h) => guarded(req, h, () => stop(req, h), about(req), { owner: true }) },
      { method: 'GET', path: '/api/builds/:run/merge', action: ACTION, priority: 'before', handler: (req, h) => guarded(req, h, () => mergeInfo(req), about(req), { owner: true }) },
      { method: 'POST', path: '/api/builds/:run/merge', action: ACTION, priority: 'before', bodyLimit: BODY_LIMIT, handler: (req, h) => guarded(req, h, () => merge(req, h), about(req), { owner: true }) },
      { method: 'GET', path: '/api/builds/:run/discard', action: ACTION, priority: 'before', handler: (req, h) => guarded(req, h, () => discardInfo(req), about(req), { owner: true }) },
      { method: 'POST', path: '/api/builds/:run/discard', action: ACTION, priority: 'before', bodyLimit: BODY_LIMIT, handler: (req, h) => guarded(req, h, () => discard(req, h), about(req), { owner: true }) },
    ],
    /** The server has started: the builds kept on disk are read, and any cut off by a crash are closed. */
    startMonitors() {
      load();
    },
    /** The server is closing: no agent is left running behind it, and each item is back to waiting with a note. */
    stopMonitors() {
      const open = running();
      for (const run of open) {
        run.stopping = true;
        run.stoppedBy = { address: null, name: 'Playout closing' };
        run.stoppedAt = now();
        run.controller.abort();
      }
      return Promise.all(open.map((r) => r.settled));
    },
    /** For tests: waits until every run has ended. */
    settled: () => Promise.all([...runs.values()].map((r) => r.settled)),
  };
}
