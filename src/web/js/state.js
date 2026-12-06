// The store. One plain object, replaced field by field, never mutated in place.
// The browser derives every computed value from the record with src/core/record.js (served at /core/).
//
//   getState()                  the current state
//   subscribe(fn)               fn(state, prev) after every change; returns unsubscribe
//   select(selector, fn)        fn(value, prev) when selector(state) changes (by identity); returns unsubscribe
//   actions.*                   everything that talks to the server
//   derive(record, settings)    the derived view, also usable on its own (tests, fixtures)

import { DV } from '../../../kits/devices/devices.js';
import * as R from '/core/record.js';
import { deviceName, featureTargets } from '/core/targets.js';
import { merge, stopRoute } from './activity-model.js';
import { api, ApiError, events, jobId } from './api.js';
import { connection, keepPlace, problemNote, reloadWhenCalm, updatedNote, whenCalm } from './live.js';
import { toast } from './ui.js';

/** The record stages in pipeline order, and the playbook step that turns each on (as in src/server/pipeline.js). */
export const STAGES = ['ground', 'research', 'facts', 'decisions', 'layout', 'plan'];
const STEP_OF = { research: 'research', facts: 'decide', decisions: 'decide', layout: 'layout', plan: 'backlog' };
export const STAGE_NAMES = { ground: 'Ground', research: 'Research', facts: 'Facts', decisions: 'Decisions', layout: 'Layout', plan: 'Plan', build: 'Build', review: 'Review', ask: 'Ask', draft: 'Draft', estimate: 'Estimate', deeper: 'Deeper estimate', visual: 'Visual direction', setup: 'Set-up', redraw: 'Redraw', arrange: 'Arrangements', app: 'Make a demo' };

const initial = {
  me: null,            // { name, seat, owner, share: { on, url? }, version }
  providers: null,     // [{ id, kind, available, version, path, models, efforts, note }]
  kits: null,          // { devices: [{ id, name, states }], components: [{ id, name }], templates: [id] }
  projects: null,      // [{ id, dir, name, targets, kit, unit, features, updated }]
  project: null,       // GET /api/projects/:p, plus .id
  feature: null,       // { id, record, log, files }
  view: null,          // derive(feature.record, project.settings)
  job: null,           // see trackJob below
  backlogs: {},        // the open project's code folders' backlogs by folder label: GET /api/projects/:p/backlog
  people: [],          // others present: [{ name, seat, feature? }]
  conn: 'idle',        // the event stream: 'idle' | 'live' | 'lost'
  refused: false,      // true when the server asked for the access key at start
  loading: {},         // { projects, project, feature }: true while loading
  errors: {},          // { projects, project, feature, boot }: the server's sentence
};

let state = { ...initial };
const listeners = new Set();

export const getState = () => state;

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Same value, or two arrays holding the same values: a selector may return [a, b] to watch several fields. */
const same = (a, b) => a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]));

export function select(selector, fn, { now = true } = {}) {
  let last = selector(state);
  if (now) fn(last, undefined);
  return subscribe((s) => {
    const next = selector(s);
    if (same(next, last)) return;
    const prev = last;
    last = next;
    fn(next, prev);
  });
}

function set(patch) {
  const prev = state;
  state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) };
  for (const fn of [...listeners]) {
    try { fn(state, prev); } catch (error) { console.error(error); }
  }
}
const setIn = (key, sub, value) => set((s) => ({ [key]: { ...s[key], [sub]: value } }));

// ---------- the derived view ----------

const safe = (fn, fallback) => {
  try { return fn(); } catch (error) { console.warn('record.js:', error.message); return fallback; }
};

// Registration seam so Wave 2/3 packages attach derived selectors to `view` without editing state.js.
const DERIVE_SELECTORS = new Map(); // key -> (record, settings, baseView) => value

export function registerDeriveSelector(key, fn) {
  if (typeof key !== 'string' || !key.trim()) throw new Error('Selector key must be a nonempty string.');
  if (typeof fn !== 'function') throw new Error('Selector must be a function.');
  DERIVE_SELECTORS.set(key, fn);
}

export function unregisterDeriveSelector(key) {
  DERIVE_SELECTORS.delete(key);
}

/**
 * Everything the screens show that is computed, never stored: path, totals, scenarios, ready check, option views.
 * `settings` is the project's playout.json.
 */
export function derive(record, settings = {}) {
  if (!record) return null;
  const decisions = safe(() => R.allDecisions(record), []);
  const path = safe(() => R.path(record), []);
  let cut;
  const base = {
    record,
    has: Object.fromEntries(STAGES.map((s) => [s, Boolean(record.stage?.[s])])),
    facts: safe(() => R.allFacts(record), []),
    // The names of the devices this feature ships to, or null when the project names none.
    devices: safe(() => (settings?.targets?.length ? featureTargets(record, settings, R.effects).map((t) => deviceName(t.id)) : null), null),
    factsReady: safe(() => R.factsReadyToContinue(record), { ok: true, pending: [] }),
    factsConfirmed: safe(() => R.factsConfirmedForRelease(record), { ok: true, unconfirmed: [] }),
    decisions,
    path,
    totals: safe(() => R.totals(record, settings), null),
    totalsWithScale: safe(() => R.totalsWithScale(record, settings), null),
    scenarios: { 1: safe(() => R.scenarios(record, 1), []), 2: safe(() => R.scenarios(record, 2), []) },
    ready: safe(() => R.readyCheck(record, settings), []),
    options: new Map(decisions.map((d) => [d.id, d.options.map((o) => ({ option: o, ...safe(() => R.optionView(record, d, o), {}) }))])),
    footing: safe(() => R.footingLine(record), ''),
    groundCurrent: safe(() => R.groundCurrent(record, settings), true),
    assumptions: safe(() => R.assumptions(record), []),
    specVersion: safe(() => R.specVersion(record, settings), ''),
    fingerprint: safe(() => R.recordFingerprint(record), ''),
    briefMode: safe(() => R.briefMode(record), 'standard'),
    effectiveSteps: safe(() => R.effectiveSteps(record, settings), null),
    effectivePolicy: safe(() => R.effectivePolicy(record, settings), null),
    handoffSnapshot: safe(() => R.handoffSnapshot(record), null),
    profileRef: safe(() => R.profileReference(record, settings), null),
    engineeringRefs: safe(() => R.engineeringRefs(record), []),
    kitDigests: safe(() => R.kitDigests(record, settings), {}),
    /** fitCut is the costly one: computed on first use. */
    get cut() { return (cut ??= safe(() => R.fitCut(record, settings), [])); },
  };
  for (const [key, fn] of DERIVE_SELECTORS) {
    base[key] = safe(() => fn(record, settings, base), null);
  }
  return base;
}

let deviceDigests = new Map();

function useDeviceKits(devices = {}) {
  const next = new Map(Object.entries(devices).map(([id, value]) => [id, value.digest]));
  for (const id of deviceDigests.keys()) if (!next.has(id)) DV.clearOverlay(id);
  for (const [id, value] of Object.entries(devices)) {
    if (deviceDigests.get(id) !== value.digest) DV.registerOverlay(id, value.kit);
  }
  deviceDigests = next;
}

const settingsOf = (s) => ({
  ...s.project?.settings,
  ...(s.project?.sizing?.samples ? { calibrationSamples: s.project.sizing.samples } : {}),
  ...(s.feature?.layoutComponents ? { layoutComponents: s.feature.layoutComponents } : {}),
  ...(s.feature?.surfaceKits ? { surfaceKits: s.feature.surfaceKits } : {}),
});
// `revision`: the SHA-256 of record.json's bytes as the server last sent it, the `base` of the next edit.
const withRecord = (record, fingerprint, revision) => (s) => ({
  feature: { ...s.feature, record, fingerprint: fingerprint ?? R.recordFingerprint(record), revision: revision ?? s.feature?.revision },
  view: derive(record, settingsOf(s)),
});

// ---------- jobs ----------

/** The stages a run would go through, as the pipeline picks them from the effective playbook. */
export function stagesBetween(settings, from = STAGES[0], to = STAGES.at(-1), record = null) {
  const a = STAGES.indexOf(from), b = STAGES.indexOf(to);
  if (a < 0 || b < 0) return [from];
  const steps = record ? R.effectiveSteps(record, settings) : settings?.playbook?.steps;
  return STAGES.slice(a, b + 1).filter((stage) => !steps || !STEP_OF[stage] || steps.includes(STEP_OF[stage]));
}

/** Which provider, model and effort a stage runs on: routing.<stage> over routing.default, field by field. */
export function routingFor(settings, stage) {
  const r = settings?.routing ?? {};
  return { provider: 'claude', ...(r.default ?? {}), ...(r[stage] ?? {}) };
}

/*
 * A job as the store keeps it:
 * { id, kind, state: 'running'|'done'|'failed'|'stopped', stage, plan: [stage], stages: { [stage]: 'waiting'|'running'|'done'|'failed' },
 *   line, lines: [last 40 lines], started, ended, entries: [RunEntry], tokens, error, request,
 *   provider, model, effort: the agent the job last said it started, else null (PL-239),
 *   waiting?: { stage, reason, why } }
 */
function newJob(id, request, settings, record) {
  const plan = request.stage ? [request.stage] : stagesBetween(settings, request.from, request.to, record);
  return {
    id, kind: 'run', state: 'running', stage: plan[0], plan,
    stages: Object.fromEntries(plan.map((s, i) => [s, i === 0 ? 'running' : 'waiting'])),
    line: 'Starting', lines: [], started: new Date().toISOString(), ended: null, entries: [], tokens: null, error: null,
    provider: null, model: null, effort: null, request, // the agent is the one the job says it started (PL-239), never a guess
  };
}

// The agent's own text arrives as whole blocks or as small chunks, and is often the JSON it is writing.
// Only a line that reads as a sentence is worth showing as what it is doing.
const readable = (line) => line.length >= 12 && /\s/.test(line) && !/^[{[\]}"`,:]/.test(line) && /[a-z]{3}/i.test(line);
const lastLine = (text) => String(text ?? '').split('\n').map((l) => l.trim()).filter(Boolean).at(-1)?.slice(0, 240) ?? '';
const tokensOf = (entries) => entries.reduce((n, e) => n + (e?.usage?.total ?? 0), 0) || null;

/** A job first heard of halfway: its plan is what was asked for when the server says, else the stages as they are heard. */
function metJob(data, request, settings, record) {
  const job = newJob(data.id, request ?? {}, settings, record);
  const asked = Object.keys(job.request).length > 0;
  return { ...job, ...(asked ? {} : { stage: undefined, plan: [], stages: {} }), started: data.started ?? job.started };
}

/**
 * Folds one job event, or a whole job (a GET /api/jobs/:id reply, one of a feature reply's `jobs`, or its replay on
 * the event stream), into the job the store holds. Exported for tests.
 */
export function trackJob(job, data, settings, record = state.feature?.record) {
  const same = Boolean(job) && !(data.id && job.id && data.id !== job.id);
  if (Array.isArray(data.events)) {
    if (same && job.state !== 'running' && data.state === 'running') return job; // an answer that was overtaken
    // Told again from its first event, so that nothing is counted twice.
    job = data.events.reduce(
      (told, e) => trackJob(told, { ...e, id: told.id, state: undefined }, settings, record),
      metJob(data, data.request ?? (same ? job.request : null), settings, record),
    );
  } else if (!same) job = metJob(data, data.request, settings, record);
  const next = { ...job, stages: { ...job.stages } };
  if (data.kind) next.kind = data.kind;
  // What a run waits for people for (PL-370): told by its note, and kept in the result of a whole job. The stage it
  // waits before does not run in this job, so it is never running, nor done when the job moves on or ends (PL-373).
  if (data.waiting ?? data.result?.waiting) next.waiting = data.waiting ?? data.result.waiting;
  const waited = next.waiting?.stage;
  if (waited && next.stages[waited] === 'running') next.stages[waited] = 'waiting';
  if (data.stage && data.stage !== next.stage) {
    // Moving on is not an end: a stage that ran says so in its own end entry, and one left without it (the stage asked
    // for, while Ground runs again first) has not run yet (PL-373).
    if (next.stages[next.stage] === 'running') next.stages[next.stage] = 'waiting';
    next.stage = data.stage;
    if (!next.plan.includes(data.stage)) next.plan = [...next.plan, data.stage];
  }
  if (data.stage && data.stage !== waited && next.state === 'running' && next.stages[data.stage] !== 'done') next.stages[data.stage] = 'running';
  const text = lastLine(data.text);
  // A stage says which route it runs on when it starts: "claude sonnet medium".
  const route = (data.type === 'status' || data.type === 'stage-start') && /^([a-z][\w-]*)(?: (\S*))?(?: (low|medium|high|max|xhigh|minimal))?$/.exec(text);
  if (route && (state.providers ?? []).some((p) => p.id === route[1])) {
    Object.assign(next, { provider: route[1], model: route[2] ?? null, effort: route[3] ?? null, line: 'Starting' });
  } else if (text && data.type !== 'done' && (data.type !== 'text' || readable(text))) {
    next.line = text;
    next.lines = [...job.lines, text].slice(-40);
  }
  // The agent the job has just started, or runs on now, as the server keeps it (PL-239).
  if (data.runsOn?.provider) Object.assign(next, { provider: data.runsOn.provider, model: data.runsOn.model ?? null, effort: data.runsOn.effort ?? null });
  if (data.entry) {
    next.entries = [...job.entries, data.entry];
    next.tokens = tokensOf(next.entries);
    if (data.entry.stage) next.stages[data.entry.stage] = data.entry.ok === false ? 'failed' : 'done';
    // A stage that ended names its agent only when the job has not said one: with several agents at work, the one that
    // ended is not the one the job started last, which the server's list names (PL-239).
    if (data.entry.provider && !next.provider) Object.assign(next, { provider: data.entry.provider, model: data.entry.model ?? null, effort: data.entry.effort ?? null });
    if (data.entry.ok === false && data.entry.errors?.length) next.error = data.entry.errors.at(-1);
  }
  if (data.state && data.state !== next.state) {
    next.state = data.state;
    if (data.state !== 'running') {
      next.ended = data.ended ?? new Date().toISOString();
      // Only the stage it was in when it ended is done by the ending: each earlier stage it ran said so as it ended, and a
      // stage it never reached (waited before, skipped) stays as it was (PL-373).
      if (data.state === 'done' && next.stages[next.stage] === 'running') next.stages[next.stage] = 'done';
      if (data.state === 'failed' && next.stages[next.stage] === 'running') next.stages[next.stage] = 'failed';
      if (data.state === 'stopped' && next.stages[next.stage] === 'running') next.stages[next.stage] = 'waiting';
    }
  }
  if (data.started) next.started = data.started;
  if (data.error) next.error = data.error;
  if (data.autopilot) next.autopilot = data.autopilot; // the concept autopilot's live list (PL-181)
  if (data.refactor) next.refactor = data.refactor; // refactor research's live list (PL-196)
  if (data.app) next.app = data.app; // Make a demo's live list (PL-185)
  if (data.result?.entry && !next.entries.length) next.entries = [data.result.entry];
  if (data.state === 'failed' && !next.error) next.error = text || 'The agent stopped without saying why.';
  next.tokens = tokensOf(next.entries) ?? next.tokens;
  return next;
}

// ---------- the event stream ----------

// Live by default (docs/ARCHITECTURE.md): every page listens, home included. A change made elsewhere is fetched and
// applied by itself when the person is not in the middle of something (live.js); after a drop the page catches up,
// and a page opened on an older build of the app takes up the newer one.
let stream = null;     // { key, stop }
const timers = {};     // what → the timer gathering events that arrive together
const heardAt = {};    // what → when the first of those events was heard
const lastReply = {};  // what → the text of the reply last applied, so an unchanged one paints nothing
let featureRequest = 0;
let featureResponse = 0;
let featureVisit = 0;

function observedFeature() {
  const visit = featureVisit;
  const project = state.project?.id;
  const feature = state.feature?.id;
  const before = state.feature?.fingerprint;
  const current = () => visit === featureVisit && state.project?.id === project && state.feature?.id === feature;
  const changedSince = (fingerprint) => state.feature.fingerprint !== before && state.feature.fingerprint !== fingerprint;
  return { project, feature, current, changedSince };
}

/** A refusal because record.json changed since it was read: the screen reads it again. */
const staleReply = (error) => error instanceof ApiError && error.status === 409 && error.body?.reason === 'stale';

/** For a choice refused that way: what is chosen now, beside the choice that was not saved. */
function staleChoice(error) {
  if (!staleReply(error) || !error.body?.draft || !('choice' in error.body.draft)) return null;
  const [decision] = error.body.draft.args ?? [];
  const named = (record, option) => R.allDecisions(record).find((d) => d.id === decision)?.options?.find((o) => o.id === option)?.name ?? option;
  const record = error.body.current?.record;
  const now = error.body.current?.choice;
  const mine = named(record, error.body.draft.choice);
  return `${sentence(error)} Chosen now: ${now ? named(record, now) : 'nothing'}. Not saved: ${mine}.`;
}

async function showSavedRecord(scope, { record, fingerprint, revision, replayed }) {
  if (!scope.current()) return;
  const version = fingerprint ?? R.recordFingerprint(record);
  if (replayed || !revision || scope.changedSince(version)) await actions.refreshFeature();
  else keepPlace(() => set(withRecord(record, version, revision)));
}

/** Fetches `what` again ('feature', 'project' or 'projects') and applies it when calm. `by` is who changed it. */
function liveRefresh(what, by) {
  clearTimeout(timers[what]);
  heardAt[what] ??= Date.now();
  timers[what] = setTimeout(() => {
    const since = heardAt[what];
    delete heardAt[what];
    // A feature is read at once: only its reply waits for calm, counted from when the change was heard.
    if (what === 'feature') actions.refreshFeature({ live: true, by, since });
    else whenCalm(what, () => {
      if (what === 'project' && state.project) actions.openProject(state.project.id, { quiet: true, live: true, by });
      else if (what === 'projects') actions.loadProjects({ live: true });
    }, since);
  }, 120);
}

/** Whether a reply differs from the one last applied for `what`, and remembers it. */
function changed(what, reply) {
  const text = JSON.stringify(reply);
  if (lastReply[what] === text) return false;
  lastReply[what] = text;
  return true;
}

const fromElsewhere = (by) => !by || by !== state.me?.name;

function listen(project, feature) {
  const key = `${project ?? ''}/${feature ?? ''}`;
  if (stream?.key === key) return;
  stream?.stop();
  stream = null;
  if (!project) set({ people: [] });
  let opened = false;
  const stop = events({ project, feature }, {
    open: () => {
      set({ conn: 'live' });
      connection('back');
      // Every connection after the first may have missed something: the server restarted, or the line dropped.
      if (opened) actions.catchUp();
      opened = true;
      actions.checkJob();
    },
    lost: () => { set({ conn: 'lost' }); connection('lost'); },
    hello: (data) => {
      if (data.build && state.me?.build && data.build !== state.me.build) reloadWhenCalm();
    },
    record: (data) => {
      const f = state.feature;
      if (!state.project) return;
      if (!f) { liveRefresh('project', data.by); return; } // the project page lists every feature
      if (data.feature && data.feature !== f.id) return;
      liveRefresh('feature', data.by);
    },
    project: (data) => {
      if (!state.project) return;
      if (data.what?.includes('reports')) whenCalm('reports', () => keepPlace(() => dispatchEvent(new CustomEvent('playout:reports'))));
      liveRefresh('project');
      if (state.feature) liveRefresh('feature');
    },
    projects: () => {
      if (!state.project && state.projects) liveRefresh('projects');
    },
    // A repository's backlog or an item's files changed outside: the project and an open feature are read again
    // (its link to an item), the same way as any other outside change.
    backlog: (data) => {
      if (!state.project || (data.project && data.project !== state.project.id)) return;
      actions.refreshBacklog(data.repo ?? undefined);
      dispatchEvent(new CustomEvent('playout:backlog', { detail: data }));
      liveRefresh('project');
      if (state.feature) liveRefresh('feature');
    },
    job: (data) => {
      if (!project) return; // home hears every project's jobs, and shows none
      // Worked out as it is applied: keepPlace waits for a word being composed, and each update heard meanwhile builds
      // on the one before it.
      keepPlace(() => {
        const f = state.feature;
        if (data.feature && f && data.feature !== f.id) return;
        const was = state.job;
        const job = trackJob(was, data, settingsOf(state));
        set({ job });
        if (was?.state === 'running' && job.state !== 'running') liveRefresh('feature');
      });
    },
    activity: (data) => set({ activity: merge(state.activity, data) }), // every agent job, for the top bar (PL-216)
    presence: (data) => {
      const me = state.me;
      const people = (data.people ?? []).filter((p) => !(me && p.name === me.name && p.seat === me.seat));
      set({ people });
    },
  });
  stream = { key, stop };
}

// ---------- actions ----------

const sentence = (error) => (error instanceof ApiError || error instanceof Error ? error.message : String(error));

export const actions = {
  /** Who I am, then what is installed and which kits exist. Only `me` is needed to start. */
  async boot() {
    let me = null;
    let failed = null;
    let refused = false;
    try { me = await api.me(); } catch (error) { failed = sentence(error); refused = error.status === 401; }
    // A visitor may read the rest only after joining; asking earlier is refused.
    const inside = Boolean(me && (me.owner !== false || me.name));
    const [providers, kits] = inside ? await Promise.allSettled([api.providers(), api.kits()]) : [];
    set({
      me,
      providers: providers?.status === 'fulfilled' ? providers.value : [],
      kits: kits?.status === 'fulfilled' ? kits.value : { devices: [], components: [], templates: [] },
      errors: { ...state.errors, boot: failed },
      refused,
    });
    return Boolean(me);
  },

  async setMe({ name, seat }) {
    await api.setMe({ name, seat });
    set({ me: { ...state.me, name, seat } });
  },

  /** The agent the owner asks for help, saved on this machine. null clears it. */
  async setHelpAgent(agent) {
    const { agent: saved } = await api.setHelpAgent(agent);
    set({ me: { ...state.me, agent: saved } });
    return saved;
  },

  /** `live`: a change made elsewhere, applied keeping the person's place, and only when the list changed. */
  async loadProjects({ live = false } = {}) {
    if (!live) setIn('loading', 'projects', true);
    try {
      const projects = await api.projects();
      if (!changed('projects', projects) && live) return;
      const apply = () => set((s) => ({ projects, errors: { ...s.errors, projects: null } }));
      if (live) { keepPlace(apply); updatedNote(); } else apply();
    } catch (error) {
      setIn('errors', 'projects', sentence(error));
    } finally {
      if (!live) setIn('loading', 'projects', false);
    }
  },

  /** Creates a project and returns it. Throws the server's sentence. */
  async createProject(body) {
    const project = await api.createProject(body);
    actions.loadProjects();
    return project;
  },

  /** Loads one project. Keeps the feature open only when it belongs to this project. */
  /**
   * Reads a code folder's backlog into `state.backlogs[label]`, under the label the server gives (no `repo`: the
   * project's own folder), so the primary read either way is one entry. A folder with no BACKLOG.md is `missing`.
   */
  async refreshBacklog(repo) {
    const project = state.project?.id;
    if (!project) return;
    try {
      const backlog = await api.backlog(project, repo);
      if (state.project?.id !== project) return;
      keepPlace(() => set((s) => ({ backlogs: { ...s.backlogs, [backlog.repo ?? repo ?? '']: backlog } })));
    } catch { /* a folder with no backlog, or one being written: the next event reads it again */ }
  },

  /** Reads the backlog of the project's own folder and of each code folder (PL-102). */
  loadBacklogs() {
    const labels = new Set([undefined, ...(state.project?.folders ?? []).map((f) => f.label).filter(Boolean)]);
    return Promise.all([...labels].map((label) => actions.refreshBacklog(label)));
  },

  async openProject(id, { quiet = false, live = false, by } = {}) {
    if (!quiet) setIn('loading', 'project', true);
    try {
      const project = { ...(await api.project(id)), id };
      // A change made elsewhere that left the project as it was paints nothing.
      if (!changed(`project ${id}`, project) && live && state.project?.id === id) return state.project;
      if (live && state.project?.id !== id) return null;
      useDeviceKits(state.project?.id === id && state.feature?.record ? (state.feature.deviceKits ?? project.deviceKits) : project.deviceKits);
      (live ? keepPlace : (fn) => fn())(() => set((s) => ({
        project,
        errors: { ...s.errors, project: null },
        ...(s.feature && s.project?.id !== id ? { feature: null, view: null, job: null } : {}),
        ...(s.project?.id !== id ? { backlogs: {} } : {}),
        ...(s.feature?.record ? { view: derive(s.feature.record, { ...project.settings, ...(project.sizing?.samples ? { calibrationSamples: project.sizing.samples } : {}), ...(s.feature.layoutComponents ? { layoutComponents: s.feature.layoutComponents } : {}), surfaceKits: s.feature.surfaceKits }) } : {}),
      })));
      if (live && !state.feature && fromElsewhere(by)) updatedNote(by);
      if (!state.feature) listen(id, null);
      return project;
    } catch (error) {
      set((s) => ({ errors: { ...s.errors, project: sentence(error) }, project: s.project?.id === id ? s.project : null }));
      return null;
    } finally {
      if (!quiet) setIn('loading', 'project', false);
    }
  },

  /** Opens a feature of a project: loads both, and listens to its events. */
  async openFeature(projectId, featureId) {
    const visit = ++featureVisit;
    const switching = state.feature?.id !== featureId || state.project?.id !== projectId;
    if (switching) set({ feature: null, view: null, job: null });
    setIn('loading', 'feature', true);
    // Decide's step mark reads the linked items' backlogs (PL-105); the project page reads them otherwise.
    if (state.project?.id !== projectId) { if (await actions.openProject(projectId)) actions.loadBacklogs(); }
    else actions.openProject(projectId, { quiet: true });
    if (visit !== featureVisit) return null;
    if (!state.project) { setIn('loading', 'feature', false); return null; }
    try {
      const reply = await api.feature(projectId, featureId);
      if (visit !== featureVisit) return null;
      changed('feature', reply);
      useDeviceKits(reply.deviceKits);
      const running = reply.jobs?.[0]; // one job per feature runs at a time
      set((s) => ({
        feature: { id: featureId, record: reply.record, fingerprint: reply.fingerprint ?? R.recordFingerprint(reply.record), revision: reply.revision, log: reply.log ?? [], files: reply.files ?? [], ordersOutOfDate: reply.ordersOutOfDate ?? [], prototypeRevision: reply.prototypeRevision, autopilot: reply.autopilot ?? null, refactor: reply.refactor ?? null, componentKit: reply.componentKit, deviceKits: reply.deviceKits, surfaceKits: reply.surfaceKits, layoutComponents: reply.layoutComponents, kitProblem: reply.kitProblem },
        view: derive(reply.record, { ...settingsOf(s), layoutComponents: reply.layoutComponents, surfaceKits: reply.surfaceKits }),
        errors: { ...s.errors, feature: null },
        // A job heard of while this was loading came from the project's stream, so it is not this feature's.
        ...(running ? { job: trackJob(s.job, running, settingsOf(s), reply.record) } : switching ? { job: null } : {}),
      }));
      listen(projectId, featureId);
      return reply.record;
    } catch (error) {
      if (visit === featureVisit) setIn('errors', 'feature', sentence(error));
      return null;
    } finally {
      if (visit === featureVisit) setIn('loading', 'feature', false);
    }
  },

  /** Leaves the feature: stops its event stream (the project's stays). */
  closeFeature() {
    featureVisit++;
    const p = state.project?.id;
    useDeviceKits(state.project?.deviceKits);
    set({ feature: null, view: null, job: null });
    listen(p, null);
  },

  /** Stops listening to everything (home). */
  closeProject() {
    featureVisit++;
    listen(null, null);
    useDeviceKits();
    set({ project: null, feature: null, view: null, job: null, people: [] });
  },

  /**
   * Reads the open feature again. `live`: a change made elsewhere (by `by`): applied keeping the person's place, with
   * a short note, and only when something changed.
   */
  async refreshFeature({ live = false, by, since } = {}) {
    const scope = observedFeature();
    const { project: p, feature: f } = scope;
    if (!p || !f) return;
    const request = ++featureRequest;
    try {
      const reply = await api.feature(p, f);
      if (!scope.current() || request < featureResponse) return;
      featureResponse = request;
      const fingerprint = reply.fingerprint ?? R.recordFingerprint(reply.record);
      const apply = () => {
        if (!scope.current() || request !== featureResponse) return;
        if (scope.changedSince(fingerprint)) {
          liveRefresh('feature', by);
          return;
        }
        if (!changed('feature', reply) && live) return;
        useDeviceKits(reply.deviceKits);
        set((s) => ({ feature: { ...s.feature, record: reply.record, fingerprint, revision: reply.revision, log: reply.log ?? s.feature.log, files: reply.files ?? s.feature.files, ordersOutOfDate: reply.ordersOutOfDate ?? [], prototypeRevision: reply.prototypeRevision, autopilot: reply.autopilot ?? null, refactor: reply.refactor ?? null, componentKit: reply.componentKit, deviceKits: reply.deviceKits, surfaceKits: reply.surfaceKits, layoutComponents: reply.layoutComponents, kitProblem: reply.kitProblem }, view: derive(reply.record, { ...settingsOf(s), layoutComponents: reply.layoutComponents, surfaceKits: reply.surfaceKits }) }));
        if (live && fromElsewhere(by)) updatedNote(by);
      };
      if (live) whenCalm(`feature-reply:${p}/${f}`, () => keepPlace(apply), since);
      else apply();
      problemNote(null);
    } catch (error) {
      // The record cannot be read (conflict markers, invalid JSON from an outside edit): said on screen, read only,
      // with what was on screen and any draft kept (section 6).
      if (scope.current() && error instanceof ApiError && error.status !== 404) problemNote(sentence(error));
      else console.warn('refresh failed:', sentence(error));
    }
  },

  /**
   * After the stream came back (Playout restarted, or the line dropped): whatever the page shows is read again,
   * and a newer build of the app is taken up.
   */
  async catchUp() {
    try {
      const me = await api.me();
      if (me?.build && state.me?.build && me.build !== state.me.build) reloadWhenCalm();
      if (me) set({ me: { ...state.me, ...me, build: state.me?.build ?? me.build } });
    } catch { /* the stream answered, so the next look will */ }
    // The agents installed on this machine are looked for again when Playout starts.
    api.providers().then((providers) => { if (JSON.stringify(providers) !== JSON.stringify(state.providers)) set({ providers }); }).catch(() => {});
    if (state.feature) liveRefresh('feature');
    if (state.project) liveRefresh('project');
    else if (state.projects) liveRefresh('projects');
  },

  /** Asks about the job held as running: one that ended while no stream was connected says nothing more. */
  async checkJob() {
    const held = () => (state.job?.state === 'running' ? state.job.id : null);
    const id = held();
    if (!id) return;
    try {
      const data = await api.job(id);
      if (held() !== id) return;
      set({ job: trackJob(state.job, data, settingsOf(state)) });
      if (data.state !== 'running') actions.refreshFeature();
    } catch (error) {
      if (error.status === 404 && held() === id) set({ job: null }); // the server was restarted
    }
  },

  /**
   * Applies one record operation: `applyOp('choose', decisionId, optionId)`, based on the revision of record.json on
   * screen (section 6): one changed since is refused, read again, and the person's change is said beside it.
   * Replaces the record from the reply. A refused operation (409) shows the server's sentence as a quiet toast
   * and resolves to null; any other failure does the same with a plain toast. Never throws.
   */
  async applyOp(op, ...args) {
    const scope = observedFeature();
    const { project: p, feature: f } = scope;
    if (!p || !f) return null;
    try {
      const reply = await api.op(p, f, op, args, { base: state.feature?.revision });
      await showSavedRecord(scope, reply);
      return reply.record;
    } catch (error) {
      toast(staleChoice(error) ?? sentence(error), { quiet: error instanceof ApiError && error.refused });
      if (staleReply(error) && scope.current()) await actions.refreshFeature();
      return null;
    }
  },

  /**
   * As applyOp, for a caller that shows a refusal where it happened, such as a conflict shown above the words being
   * written: a refused operation (409) resolves to { refused: sentence } with no toast. Any other failure is toasted
   * and resolves to {}. Done, it resolves to { record }.
   */
  async applyOpHere(op, ...args) {
    const scope = observedFeature();
    const { project: p, feature: f } = scope;
    if (!p || !f) return {};
    try {
      const reply = await api.op(p, f, op, args, { base: state.feature?.revision });
      await showSavedRecord(scope, reply);
      return { record: reply.record };
    } catch (error) {
      if (error instanceof ApiError && error.refused) return { refused: staleChoice(error) ?? sentence(error), ...(staleReply(error) ? { stale: true } : {}) };
      toast(sentence(error));
      return {};
    }
  },

  /**
   * Links a drafted decision to an Open D-NN of the feature's linked item (`file`), or unlinks it (null), from the
   * revision on screen (PL-109). A refusal is thrown, for the caller to show where it happened.
   */
  async linkDecision(decisionId, file) {
    const scope = observedFeature();
    const { project: p, feature: f } = scope;
    if (!p || !f) return null;
    const reply = await api.linkDecision(p, f, decisionId, { base: state.feature?.revision, decision: file });
    await showSavedRecord(scope, reply);
    return reply.record;
  },

  /**
   * Applies one record operation with the observed revision (`base`: record.json's bytes as last read) and
   * idempotency (`requestId`).
   * Pass base: null for a change that can apply to the latest record. On 409, refreshes and returns null.
   */
  async applyOpChecked(op, args = [], { base = 'current', requestId } = {}) {
    const scope = observedFeature();
    const { project: p, feature: f } = scope;
    if (!p || !f) return null;
    const observed = base === 'current' ? state.feature?.revision : (base ?? undefined);
    try {
      const reply = await api.op(p, f, op, args, { base: observed, requestId });
      await showSavedRecord(scope, reply);
      return reply;
    } catch (error) {
      toast(sentence(error), { quiet: error instanceof ApiError && error.refused });
      if (error instanceof ApiError && error.status === 409 && scope.current()) actions.refreshFeature();
      return null;
    }
  },

  /** Measures the drawings again. They change only by comment, through an agent. */
  async measureLayout() {
    const p = state.project?.id, f = state.feature?.id;
    if (!p || !f) return null;
    try {
      const reply = await api.op(p, f, 'layoutStudio', [{ kind: 'check' }], { base: state.feature?.revision });
      if (state.project?.id === p && state.feature?.id === f) set((s) => {
        const feature = { ...s.feature, record: reply.record, revision: reply.revision ?? s.feature.revision };
        return { feature, view: derive(reply.record, settingsOf({ ...s, feature })) };
      });
      if (reply.exportProblem) toast(`Measured. ${reply.exportProblem}`);
      return reply;
    } catch (error) {
      toast(sentence(error), { quiet: error instanceof ApiError && error.refused });
      return null;
    }
  },

  /** Starts agent stages: { stage } | { from, to } | { auto: true }. Returns the job, or null when refused. */
  async run(body, start = api.run) {
    const p = state.project?.id, f = state.feature?.id;
    if (!p || !f) return null;
    try {
      const reply = await start(p, f, body);
      const id = jobId(reply);
      let job = newJob(id, body, settingsOf(state), state.feature?.record);
      if (typeof reply?.job === 'object') job = trackJob(job, reply.job, settingsOf(state));
      set({ job });
      if (id) api.job(id).then((data) => { if (state.job?.id === id) set({ job: trackJob(state.job, data, settingsOf(state)) }); }).catch(() => {});
      return job;
    } catch (error) {
      toast(sentence(error), { quiet: error instanceof ApiError && error.refused });
      return null;
    }
  },

  /** Starts the concept autopilot (PL-181) as a job of its own. */
  autopilot() {
    return actions.run({ stage: 'autopilot' }, (p, f) => api.autopilot(p, f));
  },

  /** Refactor UI/UX (PL-196): checks library access, then researches; without access the run waits for the person. */
  async refactor(choice) {
    const p = state.project?.id, f = state.feature?.id;
    if (!p || !f) return null;
    let reply;
    try {
      reply = await api.request('POST', `/api/projects/${encodeURIComponent(p)}/features/${encodeURIComponent(f)}/refactor/start`, choice ? { choice } : {});
    } catch (error) {
      toast(sentence(error), { quiet: error instanceof ApiError && error.refused });
      return null;
    }
    if (state.feature?.id === f) set((s) => ({ feature: { ...s.feature, refactor: reply.refactor } }));
    return reply.job ? actions.run({ stage: 'refactor' }, async () => reply) : null;
  },

  /** Every agent job, for a page whose event stream has not said them (PL-216). */
  async loadActivity() {
    try { set({ activity: merge(state.activity, await api.request('GET', '/api/activity')) }); } catch {}
  },

  /**
   * Stops a job from the activity panel. Its row says Stopping until the job has. A build from the phone stops at its
   * own route, which the owner may call without the key (PL-229).
   */
  async stopActivity(id) {
    const { url, body } = stopRoute((state.activity ?? []).find((r) => r.id === id) ?? { id });
    await api.request('POST', url, body);
    set({ activity: (state.activity ?? []).map((r) => (r.id === id && r.state === 'running' ? { ...r, stopping: true, stoppable: false, step: 'Stopping' } : r)) });
  },

  async stopJob() {
    const job = state.job;
    if (!job?.id || job.state !== 'running') return;
    set({ job: { ...job, line: 'Stopping' } });
    try {
      await api.stopJob(job.id);
    } catch (error) {
      toast(sentence(error), { quiet: true });
    }
  },

  /** Forgets a finished job: Dismiss in Agent activity, or a while after it is done. */
  clearJob() {
    if (state.job && state.job.state !== 'running') set({ job: null });
  },

  /** Creates a feature from a brief. Returns its record. Throws the server's sentence. */
  async createFeature(projectId, { brief, size, title, mode, origin, targets, concept, discovery, requestId }) {
    const { record } = await api.createFeature(projectId, { brief, size, title, mode, origin, targets, concept, discovery, requestId });
    actions.openProject(projectId, { quiet: true });
    return record;
  },

  /** For fixtures and tests: put a job event through the same path the stream uses. */
  _event(type, data) {
    if (type === 'job') {
      const was = state.job;
      set({ job: trackJob(was, data, settingsOf(state)) });
    } else if (type === 'presence') set({ people: data.people ?? [] });
  },
};

// The store is reachable from the console for debugging: playout.state(), playout.actions.
if (typeof window !== 'undefined') window.playout = { state: getState, actions, derive };
