// Long-running work, kept in memory. One job per scope (a feature, or a project's set-up) runs at a time.
// What a job spent is not kept here: its RunEntry is in the record.
import crypto from 'node:crypto';

const KEPT_EVENTS = 500;
const KEPT_ENDED_JOBS = 100;
const TEXT_LIMIT = 4000;
const CLOSE_WAIT_MS = 5000;

export class Busy extends Error {
  constructor(job) {
    super(`Job ${job.id} (${job.kind}) is already running here: stop it or wait for it to end.`);
    this.job = job;
  }
}

/** What a client sees of a job. */
const view = ({ id, kind, stage, state, stopping, started, ended, request, runsOn, events, result, error }) => ({
  id,
  kind,
  stage,
  state,
  ...(stopping && state === 'running' ? { stopping: true } : {}),
  ...(runsOn ? { runsOn } : {}),
  started,
  ...(ended ? { ended } : {}),
  ...(request ? { request } : {}),
  events: [...events],
  ...(result === undefined ? {} : { result }),
  ...(error ? { error } : {}),
});

/**
 * A running job as a client that has just arrived needs it, in a feature reply and replayed on the event
 * stream: the fields of a `job` event, when it started, what was asked, and its events so far.
 */
const snapshot = ({ id, kind, stage, state, stopping, started, request, runsOn, events }) =>
  ({ id, kind, stage, state, ...(stopping ? { stopping: true } : {}), ...(runsOn ? { runsOn } : {}), type: 'status', started, ...(request ? { request } : {}), events: [...events] });

/**
 * @param {{ publish: (job: object, event: object) => void, changed?: (job: object) => void }} options
 * `changed` hears of a job when it starts and on each of its events, after `publish` (the activity panel, PL-216).
 */
export function createJobs({ publish, changed = () => {} }) {
  const jobs = new Map();
  const live = () => [...jobs.values()].filter((j) => j.state === 'running');

  // What a stage cost, the plan of a build and how each check went: a client that arrives later counts and draws from these.
  // How a build saved and committed its work, that someone asked it to stop, and what a run waits for are kept too.
  const lasting = (event) => event.entry || event.build || event.check || event.save || event.stopping || event.waiting;

  /** `about` is what only some events say, such as the orders of a build call or the check a review runs. */
  function record(job, type, { stage, text, entry, ...about } = {}) {
    if (stage) job.stage = stage;
    const event = {
      id: job.id,
      kind: job.kind,
      stage: job.stage,
      state: job.state,
      ...(job.stopping && job.state === 'running' ? { stopping: true } : {}),
      type,
      ...(text ? { text: String(text).slice(0, TEXT_LIMIT) } : {}),
      ...(entry ? { entry } : {}),
      ...about,
    };
    job.events.push(event);
    if (job.events.length > KEPT_EVENTS) {
      const spare = job.events.findIndex((e) => !lasting(e));
      if (spare >= 0) job.events.splice(spare, 1);
    }
    // A client that first hears of a job from a live event also learns what was asked.
    publish(job, job.request ? { ...event, request: job.request } : event);
    changed(job);
  }

  function finish(job, outcome) {
    job.state = job.controller.signal.aborted ? 'stopped' : outcome.ok ? 'done' : 'failed';
    job.result = outcome.result;
    job.error = job.state === 'done' ? undefined : (outcome.error ?? (job.state === 'stopped' ? 'stopped' : 'failed'));
    job.ended = new Date().toISOString();
    record(job, 'done', { text: job.error });
    const ended = [...jobs.values()].filter((j) => j.state !== 'running');
    for (const old of ended.slice(0, Math.max(0, ended.length - KEPT_ENDED_JOBS))) jobs.delete(old.id);
  }

  return {
    view,
    get: (id) => jobs.get(id),

    /** Every job kept: running, and the last ones that ended. */
    all: () => [...jobs.values()],

    /** The running jobs of a project or of one feature; without either, all of them. */
    running: ({ project, feature } = {}) =>
      live().filter((j) => (!project || j.project === project) && (!feature || j.feature === feature)).map(snapshot),

    /**
     * @param {{ scope: string, kind: string, stage: string, project?: string, feature?: string, by?: string,
     *   request?: object, run: (job: { id: string, signal: AbortSignal, event: Function, startsAgent: Function }) => Promise<{ ok: boolean, result?: any, error?: string }> }} spec
     */
    start({ run, ...spec }) {
      const busy = live().find((j) => j.scope === spec.scope);
      if (busy) throw new Busy(busy);
      const controller = new AbortController();
      const job = { ...spec, id: crypto.randomBytes(6).toString('hex'), state: 'running', started: new Date().toISOString(), events: [], controller };
      jobs.set(job.id, job);
      changed(job);
      const handle = {
        id: job.id,
        signal: controller.signal,
        event: (type, fields) => job.state === 'running' && record(job, type, fields),
        // The agent the job has just started (PL-239): kept on the job, so what it says of its agent is the one that
        // runs, never one guessed from the routing. Told as an `agent-start` event, so a page that follows it knows too.
        startsAgent: ({ provider, model, effort } = {}) => {
          if (job.state !== 'running' || !provider) return;
          job.runsOn = { provider, ...(model ? { model } : {}), ...(effort ? { effort } : {}) };
          record(job, 'agent-start', { runsOn: job.runsOn });
        },
      };
      job.settled = Promise.resolve()
        .then(() => run(handle))
        .then(
          (outcome) => finish(job, outcome),
          (error) => finish(job, { ok: false, error: error.message }),
        );
      return job;
    },

    /**
     * Asks a job to stop. It stays 'running', with `stopping`, until its agents have ended and it has cleaned up:
     * a build saves the unfinished work and puts files back (docs/BUILD-RULES.md) before it reads 'stopped'.
     */
    stop(job) {
      if (job.state !== 'running' || job.stopping) return;
      job.stopping = true;
      job.controller.abort();
      record(job, 'status', { text: job.kind === 'build' ? 'Stopping: the agents are ending, then the work is saved and files put back' : 'Stopping' });
    },

    stopWhere(test) {
      for (const job of live()) if (test(job)) this.stop(job);
    },

    async close() {
      const open = live();
      for (const job of open) this.stop(job);
      let timer;
      const patience = new Promise((resolve) => (timer = setTimeout(resolve, CLOSE_WAIT_MS)));
      await Promise.race([Promise.all(open.map((j) => j.settled)), patience]);
      clearTimeout(timer);
    },
  };
}
