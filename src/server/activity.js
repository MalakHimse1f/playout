// Agent activity (PL-216): every agent job in this Playout, across projects and features, as one list for the top
// bar's activity panel. It reads the jobs jobs.js keeps; nothing here keeps jobs of its own.
//
//   describeJob(spec)          the label in plain words and the page its result shows up on, when a job starts.
//                              Every kind of job is named in KINDS; a kind that is not cannot start.
//   activityRow(job, owner)    one job as the panel shows it
//   buildRow(view, owner)      a build of a backlog item from the phone (backlog-builds.js), which runs outside jobs.js
//   activityList(jobs, owner)  running jobs first, then the jobs that ended in the last hour, at most RECENT of them
//   activityFeed(send)         tells every page when a job starts, moves on to a new step, or ends
//   agentWords(route)          "claude opus high": the agent a job runs on, as its row names it (PL-229); a job's
//                              own `runsOn`, the agent it last started (PL-239)
//   byAudience(make)           a row made once for the owner and once for visitors, however many pages listen (PL-229)

import { runName } from '../web/js/backlog/progress.js';

const RECENT = 10;
const RECENT_MS = 60 * 60 * 1000;
const STEP_LIMIT = 160;
const FEED_WAIT_MS = 1000;

const enc = encodeURIComponent;
const featurePage = ({ project, feature }, step = '') => `/p/${enc(project)}/f/${enc(feature)}${step ? `/${step}` : ''}`;
const settingsPage = ({ project }, section = '') => `/p/${enc(project)}/settings${section ? `/${section}` : ''}`;
const concepts = (job) => featurePage(job, 'concepts');
const concept = (job) => (job.request?.concept ?? job.request?.n);

/** The workspace step each stage of a run lands on, and what the run is doing then. */
const RUN_STAGES = {
  ground: ['brief', 'Reading the brief'],
  research: ['research', 'Researching'],
  facts: ['decide', 'Finding the facts'],
  decisions: ['decide', 'Drafting the decisions'],
  layout: ['layout', 'Drawing the layout'],
  plan: ['backlog', 'Planning the backlog'],
  estimate: ['scope', 'Estimating the answers'],
  speckit: ['decide', 'Running Spec Kit'],
  export: ['', 'Writing the outputs'],
};

/** kind → (job) → { label, open }. `open` is a page inside Playout where the job's result shows up. */
export const KINDS = {
  autopilot: (job) => ({ label: 'Drawing concepts', open: concepts(job) }),
  'concept-app': (job) => ({ label: `Building concept ${concept(job)}${job.request?.name ? `: ${job.request.name}` : ''}`, open: concepts(job) }),
  change: (job) => ({ label: `Changing concept ${concept(job)}`, open: concepts(job) }),
  // PL-528: every route's proposal is shown on the Backlog step; a feature's comes from its spec, a concept's from one concept.
  backlog: (job) => ({ label: concept(job) ? `Making a backlog from concept ${concept(job)}` : 'Proposing backlog items from the spec', open: featurePage(job, 'backlog') }),
  refactor: (job) => ({ label: 'Researching the refactor', open: featurePage(job, 'refactor') }),
  run: (job) => {
    const [step, words] = RUN_STAGES[job.stage] ?? ['', 'Working on the feature'];
    // Every run ends in the export stage: one that has ended says what it ran, as the feature page names its stages,
    // with the same words the page says of its own run (PL-236).
    if (!job.state || job.state === 'running') return { label: words, open: featurePage(job, step) };
    const entries = (job.events ?? []).map((e) => e.entry).filter(Boolean);
    return { label: runName({ entries, waiting: job.result?.waiting, stage: job.stage }), open: featurePage(job, step) };
  },
  ask: (job) => ({ label: 'Answering a question', open: featurePage(job) }),
  draft: (job) => ({ label: 'Drafting an answer', open: featurePage(job, 'decide') }),
  estimate: (job) => ({ label: 'Estimating the answers', open: featurePage(job, 'scope') }),
  deeper: (job) => ({ label: 'Estimating from the code', open: featurePage(job, 'scope') }),
  visual: (job) => ({ label: 'Finding visual directions', open: featurePage(job, 'visual') }),
  redraw: (job) => ({ label: 'Redrawing the layout', open: featurePage(job, 'layout') }),
  arrange: (job) => ({ label: 'Arranging the screens', open: featurePage(job, 'layout') }),
  build: (job) => ({ label: 'Building the backlog', open: featurePage(job, 'backlog') }),
  review: (job) => ({ label: 'Checking the build', open: featurePage(job, 'backlog') }),
  setup: (job) => ({ label: 'Setting up the project', open: settingsPage(job) }),
  'profile-scan': (job) => ({ label: 'Reading the project profile', open: settingsPage(job, 'profile') }),
  'kit-feedback': (job) => ({ label: 'Answering about a kit', open: settingsPage(job, 'kits') }),
  'component-kit': (job) => ({ label: 'Proposing a component kit', open: settingsPage(job, 'kits') }),
  'device-kit': (job) => ({ label: 'Proposing a device kit', open: settingsPage(job, 'kits') }),
  'surface-kit': (job) => ({ label: 'Proposing a surface kit', open: settingsPage(job, 'kits') }),
  'preset-kit': (job) => ({ label: 'Proposing a rule preset', open: settingsPage(job, 'kits') }),
};

/** A page of this Playout: one path from its root, never another site ("//host", "\\host", "https:") or a file. */
export const insidePlayout = (route) => typeof route === 'string' && /^\/(?![/\\])[^\\\s:]*$/.test(route) && !route.split('/').includes('..');

/**
 * The label and the page of a job, from KINDS. A job that moves through stages (a run) says the stage it is on now,
 * and once it has ended the stages it ran.
 * Throws for a kind KINDS does not name: a job is described as it starts, so no kind can run without saying what it
 * is and where it lands.
 */
export function describeJob(job) {
  const about = Object.hasOwn(KINDS, job.kind) ? KINDS[job.kind](job) : null;
  if (!about) throw new Error(`A "${job.kind}" job has no label or page in src/server/activity.js: add it to KINDS.`);
  return { label: String(about.label).slice(0, 120), open: insidePlayout(about.open) ? about.open : '/' };
}

/**
 * Why a step cannot start while `job` runs where it would (PL-397): one job runs per feature, so a change, its Undo
 * and Make a demo never overlap on a concept. Says what is running in plain words, never its id or kind, and what to
 * do: "Playout is still changing concept 1. Wait for it to finish, or stop it, then try again."
 */
export function busyText(job, then = 'try again') {
  const { label } = describeJob(job);
  return `Playout is still ${label[0].toLowerCase()}${label.slice(1)}. Wait for it to finish, or stop it, then ${then}.`;
}

// A stage saying which agent it runs on ("claude opus high") is not a step.
const ROUTE_LINE = /^[a-z][\w-]*(?: \S+)?(?: (?:low|medium|high|max|xhigh|minimal))?$/;

/** "claude opus high" from a route { provider, model, effort }, or null when it names no provider. */
export const agentWords = (route) => (route?.provider ? [route.provider, route.model, route.effort].filter(Boolean).join(' ').slice(0, 80) : null);

/**
 * What the job is doing now: its last status line in plain words. Before an agent's first line, the agent it is
 * waiting on ("Working with claude opus high"), so the first step never reads Starting all through. A job that
 * prints no stage line names the agent it last started, as the job itself keeps it (`runsOn`, PL-239), never one
 * guessed from the routing. Null when nothing is known yet.
 */
function stepOf(job) {
  for (let i = job.events.length - 1; i >= 0; i--) {
    const e = job.events[i];
    if (e.type === 'stage-start' && e.text) return `Working with ${String(e.text).trim()}`.slice(0, STEP_LIMIT);
    // the lines before an agent started were another agent's, or the job's before any agent ran
    if (e.type === 'agent-start' && agentWords(e.runsOn)) return `Working with ${agentWords(e.runsOn)}`.slice(0, STEP_LIMIT);
    if (e.type !== 'status' || !e.text) continue;
    const line = String(e.text).split('\n').map((l) => l.trim()).filter(Boolean).at(-1) ?? '';
    if (line && !ROUTE_LINE.test(line)) return line.slice(0, STEP_LIMIT);
  }
  const agent = agentWords(job.runsOn);
  return agent ? `Working with ${agent}`.slice(0, STEP_LIMIT) : null;
}

/** How far a build is, when it has said its steps: work orders finished of all of them. */
function progressOf(job) {
  if (job.kind !== 'build') return null;
  let total = 0;
  const done = new Set();
  for (const e of job.events) {
    if (e.build?.steps) total = e.build.steps.flat().length;
    if (e.type === 'usage' && e.stage === 'build') for (const id of e.orders ?? []) done.add(id);
  }
  return total ? { done: Math.min(done.size, total), total } : null;
}

/** One job as the activity panel shows it. `owner`: the person may stop it from the panel. */
export function activityRow(job, owner) {
  const { label, open } = describeJob(job);
  const running = job.state === 'running';
  const progress = running ? progressOf(job) : null;
  const agent = agentWords(job.runsOn);
  return {
    id: job.id,
    label,
    project: job.project ?? null,
    ...(job.projectName ? { projectName: job.projectName } : {}),
    feature: job.feature ?? null,
    kind: job.kind,
    state: job.state,
    ...(running && job.stopping ? { stopping: true } : {}),
    step: running ? (job.stopping ? 'Stopping' : stepOf(job)) : null,
    ...(agent ? { agent } : {}),
    started: job.started,
    ...(job.ended ? { ended: job.ended } : {}),
    ...(job.state === 'failed' && job.error ? { error: String(job.error).slice(0, STEP_LIMIT) } : {}),
    ...(job.state === 'done' && job.result?.waiting ? { waiting: job.result.waiting } : {}), // what it waits for (PL-370)
    ...(progress ? { progress } : {}),
    ...(owner && running && !job.stopping ? { stoppable: true } : {}),
    open,
  };
}

/**
 * A build of a backlog item asked for from the phone (PL-054) as the panel shows it. It runs outside jobs.js, so its
 * id is its own. The owner stops it from the panel (POST /api/builds/:run/stop, which the owner may call without the
 * key, PL-229); anyone else stops it from the phone with the key. `view` is what backlog-builds.js tells, with no
 * machine path in it.
 */
export function buildRow(view, owner, projectName) {
  const running = view.state === 'running';
  const last = view.agents?.[0]?.lastActivity;
  const agent = agentWords(view.agents?.[0]);
  return {
    id: `backlog-build-${view.id}`,
    label: `Building ${view.item}: ${view.title}`.slice(0, 120),
    project: view.project ?? null,
    ...(projectName ? { projectName } : {}),
    feature: null,
    kind: 'backlog-build',
    state: view.state,
    ...(running && view.stopping ? { stopping: true } : {}),
    step: running ? (view.stopping ? 'Stopping' : last ? String(last).slice(0, STEP_LIMIT) : null) : null,
    ...(agent ? { agent } : {}),
    started: view.started,
    ...(view.ended ? { ended: view.ended } : {}),
    ...(view.state === 'failed' && view.note ? { error: String(view.note).slice(0, STEP_LIMIT) } : {}),
    ...(owner && running && !view.stopping ? { stoppable: true } : {}),
    open: insidePlayout(`/p/${enc(view.project ?? '')}`) ? `/p/${enc(view.project)}` : '/',
  };
}

/**
 * Running jobs first, oldest first; then those that ended in the last hour, newest first, at most RECENT. `extra` are
 * rows of work that runs outside jobs.js (buildRow), ordered with the rest.
 */
export function activityList(jobs, owner, now = Date.now(), extra = []) {
  const all = [...jobs.map((job) => [job, () => activityRow(job, owner)]), ...extra.map((row) => [row, () => row])];
  const running = all.filter(([x]) => x.state === 'running').sort(([a], [b]) => a.started.localeCompare(b.started));
  const ended = all
    .filter(([x]) => x.state !== 'running' && x.ended && now - Date.parse(x.ended) <= RECENT_MS)
    .sort(([a], [b]) => b.ended.localeCompare(a.ended))
    .slice(0, RECENT);
  return [...running, ...ended].map(([, row]) => row());
}

/**
 * `make(owner)` called at most once for the owner and once for visitors: what one job's change tells every page is
 * built once per audience, however many pages are open.
 */
export function byAudience(make) {
  const made = new Map();
  return (owner) => {
    const key = Boolean(owner);
    if (!made.has(key)) made.set(key, make(key));
    return made.get(key);
  };
}

/**
 * Tells every page about a job: at once when it starts, is asked to stop, or ends, and at most once a second while it
 * runs, with its latest step. `send(job)` writes the row to each page's event stream.
 */
export function activityFeed(send, wait = FEED_WAIT_MS) {
  const told = new Map(); // job id → the state last told: running, or stopping
  const stateOf = (job) => (job.stopping && job.state === 'running' ? 'stopping' : job.state);
  const later = new Map(); // job id → timer
  const tell = (job) => {
    clearTimeout(later.get(job.id));
    later.delete(job.id);
    if (job.state === 'running') told.set(job.id, stateOf(job));
    else told.delete(job.id);
    send(job);
  };
  return {
    changed(job) {
      if (told.get(job.id) !== stateOf(job)) return tell(job);
      if (later.has(job.id)) return;
      const timer = setTimeout(() => tell(job), wait);
      timer.unref?.();
      later.set(job.id, timer);
    },
    close() {
      for (const timer of later.values()) clearTimeout(timer);
      later.clear();
    },
  };
}
