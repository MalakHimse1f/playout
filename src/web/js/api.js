// Every route of docs/ARCHITECTURE.md section 10, and the event stream.
// Errors come back as ApiError with the server's one sentence in .message and the HTTP status in .status.

import { wroteSettings } from './settings/own-writes.js';

export class ApiError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
  /** A refused operation: wrong seat, ruled out, facts not confirmed, a job already running. */
  get refused() { return this.status === 409; }
  get offline() { return this.status === 0; }
}

const enc = encodeURIComponent;
/** A path inside a folder: each name encoded, the slashes kept. */
const encPath = (path) => String(path).split('/').map(enc).join('/');

export async function request(method, url, body) {
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: body === undefined ? { accept: 'application/json' } : { 'content-type': 'application/json', accept: 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError('Playout is not answering. Check that it is still running.', 0);
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    const sentence = data?.error ?? (res.status === 401 ? 'This link needs an access key.' : `The server answered ${res.status}.`);
    throw new ApiError(sentence, res.status, data);
  }
  if (data === null && text && res.headers.get('content-type')?.includes('html')) {
    throw new ApiError('The server sent a page instead of data. Is this the Playout server?', res.status);
  }
  return data;
}

const get = (url) => request('GET', url);
const post = (url, body = {}) => request('POST', url, body);
const put = (url, body) => request('PUT', url, body);

/** Generates an idempotency request ID for mutating calls. */
/**
 * The precondition of a write to one of a project's files (docs/REPOSITORY-FORMAT.md section 6): the revision of that
 * file as last read (the SHA-256 of its bytes), and a request id, so a newer file is never written over.
 */
export const fileBase = (project, name, prefix = 'save') => ({ base: project.revisions?.[name] ?? project.revision, requestId: newRequestId(prefix) });

export function newRequestId(prefix = 'req') {
  const rand = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${rand}`;
}

const P = (p) => `/api/projects/${enc(p)}`;
const F = (p, f) => `${P(p)}/features/${enc(f)}`;
/** A project's own template, named as "ours.md" or as playbook.template names it, "templates/ours.md". */
const T = (p, name) => `${P(p)}/files/templates/${enc(String(name).replace(/^templates\//, ''))}`;

const API_BUILTINS = new Set([
  'me', 'setMe', 'setHelpAgent', 'join', 'providers', 'kits', 'share', 'setShare',
  'projects', 'createProject', 'openExample', 'project', 'outcomes', 'sizing', 'projectKits', 'kitRevision',
  'kitDownload', 'proposeKit', 'kitThreads', 'openKitThread', 'kitThread', 'reviewKit',
  'trialKit', 'history', 'writeProjectFile', 'trustCommands', 'readTemplate', 'writeTemplate', 'setup',
  'applySetup', 'createFeature', 'feature', 'op', 'run', 'ask', 'draft', 'estimate', 'deeper', 'visual', 'autopilot', 'build', 'buildRepo', 'workTree', 'mergeBuild', 'discardInfo', 'discardBuild',
  'phoneBuilds', 'phoneMergeInfo', 'mergePhoneBuild', 'phoneDiscardInfo', 'discardPhoneBuild',
  'review', 'exportFeature', 'fileUrl', 'job', 'stopJob', 'request',
]);

export const api = {
  request,
  // who is asking
  me: () => get('/api/me'),
  setMe: ({ name, seat }) => post('/api/me', { name, seat }),
  setHelpAgent: (agent) => post('/api/me/agent', { agent }),
  join: ({ key, name, seat }) => post('/api/join', { key, name, seat }),

  // what is installed
  providers: () => get('/api/providers'),
  kits: () => get('/api/kits'),

  // sharing
  share: () => get('/api/share'),
  setShare: (body) => post('/api/share', body),

  // projects
  projects: () => get('/api/projects'),
  openExample: () => post('/api/examples/trail-notes'),
  /** `kit: null` is no component kit; leaving it out takes the server's default. The reply says `outcome`. */
  createProject: ({ name, dir, folders, create, kit, targets }) => post('/api/projects', {
    name, ...(folders ? { folders } : dir ? { dir } : {}),
    ...(Array.isArray(create) ? (create.length ? { create } : {}) : create ? { create: true } : {}),
    ...(kit !== undefined ? { kit } : {}), ...(targets ? { targets } : {}),
  }),
  project: (p) => get(P(p)),
  /** A code folder's BACKLOG.md as the server reads it: rows, decisions, problems, revision. `repo` is a folder label. */
  backlog: (p, repo) => get(`${P(p)}/backlog${repo ? `?repo=${enc(repo)}` : ''}`),
  /** One backlog item in full, its decisions each with text, revision and who answers it (docs/BACKLOG-API.md section 4). */
  backlogItem: (p, id, repo) => get(`${P(p)}/backlog/${enc(id)}${repo ? `?repo=${enc(repo)}` : ''}`),
  /** Answers a D-NN file from the revision it was read at: { base, choice, own?, note? }. A 409 carries `current` and `draft`. */
  answerItemDecision: (p, id, d, body, repo) => post(`${P(p)}/backlog/${enc(id)}/decisions/${enc(d)}${repo ? `?repo=${enc(repo)}` : ''}`, body),
  /** Links a feature decision to a D-NN of the feature's item, or unlinks it: { base, decision: 'D-NN' | null } (PL-109). */
  linkDecision: (p, f, d, body) => put(`${F(p, f)}/decisions/${enc(d)}/link`, body),
  outcomes: (p) => get(`${P(p)}/outcomes`),
  sizing: (p) => get(`${P(p)}/sizing`),
  projectKits: (p) => get(`${P(p)}/kits`),
  kitRevision: (p, id, retry) => get(`${P(p)}/kits/${enc(id)}${retry ? '?retry=1' : ''}`),
  kitDownload: (p, id) => `${P(p)}/kits/${enc(id)}?download=1`,
  proposeKit: (p, body) => post(`${P(p)}/kits`, body),
  kitThreads: (p, id) => get(`${P(p)}/kits/${enc(id)}/threads`),
  openKitThread: (p, id, body) => post(`${P(p)}/kits/${enc(id)}/threads`, body),
  kitThread: (p, id, thread, body) => post(`${P(p)}/kits/${enc(id)}/threads/${enc(thread)}`, body),
  reviewKit: (p, id, body) => post(`${P(p)}/kits/${enc(id)}/review`, body),
  trialKit: (p, id, body) => post(`${P(p)}/kits/${enc(id)}/trial`, body),
  history: (p, { before, filter, entry } = {}) => get(`${P(p)}/history?${new URLSearchParams({ ...(before ? { before } : {}), ...(filter ? { filter } : {}), ...(entry ? { entry } : {}) })}`),
  /** A settings file, written only over the revision `options.base` names; a playout.json save is noted as Playout's own (PL-157). */
  writeProjectFile: async (p, name, text, options) => {
    const reply = await put(`${P(p)}/files/${encPath(name)}`, { text, ...options });
    if (name === 'playout.json') wroteSettings(p, options?.base, reply?.revisions?.['playout.json']);
    return reply;
  },
  /** Trusts the project's commands as they were shown (PL-148). → { untrusted: [{ where, command }] } Owner only. */
  trustCommands: (p, commands) => post(`${P(p)}/trust`, { commands }),
  /** { name, text } of one of the project's own spec templates. Owner only, like writing one. */
  readTemplate: (p, name) => get(T(p, name)),
  writeTemplate: (p, name, text, options) => put(T(p, name), { text, ...options }),
  setup: (p, { said, examples, review, agent, focus }) => post(`${P(p)}/setup`, { said, ...(examples ? { examples } : {}), ...(review ? { review } : {}), ...(agent ? { agent } : {}), ...(focus ? { focus } : {}) }),
  applySetup: (p, changes, options) => post(`${P(p)}/setup/apply`, { changes, ...options }),

  // features
  createFeature: (p, { brief, title, size, mode, origin, targets, concept, discovery, requestId }) => post(`${P(p)}/features`, {
    brief,
    ...(targets?.length ? { targets } : {}),
    ...(concept === undefined ? {} : { concept }),
    ...(discovery === undefined ? {} : { discovery }),
    ...(title ? { title } : {}),
    ...(size ? { size } : {}),
    ...(mode ? { mode } : {}),
    ...(origin ? { origin } : {}),
    ...(requestId ? { requestId } : {}),
  }),
  feature: (p, f) => get(F(p, f)),
  op: (p, f, op, args = [], opts = {}) => post(`${F(p, f)}/op`, {
    op,
    args,
    ...(opts?.base !== undefined ? { base: opts.base } : {}),
    ...(opts?.requestId !== undefined ? { requestId: opts.requestId } : {}),
  }),
  /** body: { stage } | { from, to } | { auto: true } */
  run: (p, f, body) => post(`${F(p, f)}/run`, body),
  /** Concept autopilot (PL-181): one orchestrator run that researches and draws one to three concepts. */
  autopilot: (p, f) => post(`${F(p, f)}/autopilot`, {}),
  /** extra: { about, agent }: the thing on screen it is about, and the owner's pick of agent (null: the project's). */
  ask: (p, f, question, extra = {}) => post(`${F(p, f)}/ask`, { question, ...extra }),
  draft: (p, f, { comment, answer }) => post(`${F(p, f)}/draft`, { comment, ...(answer ? { answer } : {}) }),
  /** Prices the answers in own words that have no estimate yet. */
  estimate: (p, f) => post(`${F(p, f)}/estimate`, {}),
  /** A deeper estimate of slice 1 for `agents` agents, read from the code. */
  deeper: (p, f, agents) => post(`${F(p, f)}/deeper`, { agents }),
  /** Visual directions for a new or early app, proposed by an agent. */
  visual: (p, f) => post(`${F(p, f)}/visual`, {}),
  /** `crew`: { lead?, at_once?, builders? } (docs/BUILD-RULES.md); left out, the project's crew builds. */
  build: (p, f, orders, crew) => post(`${F(p, f)}/build`, { ...(orders ? { orders } : {}), ...(crew ? { crew } : {}) }),
  /** Where a build would put its work: { git, branch, head: { sha, subject }, dirty, problem }. */
  buildRepo: (p, f) => get(`${F(p, f)}/build/repo`),
  workTree: (p, f) => get(`${F(p, f)}/build/work-tree`),
  /** `seen`: the work tree as the owner saw it, when it changed since the review and they confirmed those changes. */
  mergeBuild: (p, f, seen) => post(`${F(p, f)}/build/merge`, { confirm: true, ...(seen ? { seen } : {}) }),
  discardInfo: (p, f) => get(`${F(p, f)}/build/discard`),
  discardBuild: (p, f) => post(`${F(p, f)}/build/discard`, { confirm: true }),
  // Builds of backlog items from the phone (PL-096), merged or discarded from the project's Backlog at the Mac (PL-154).
  phoneBuilds: () => get('/api/builds'),
  phoneMergeInfo: (run) => get(`/api/builds/${enc(run)}/merge`),
  mergePhoneBuild: (run, seen) => post(`/api/builds/${enc(run)}/merge`, { confirm: true, ...(seen ? { seen } : {}) }),
  phoneDiscardInfo: (run) => get(`/api/builds/${enc(run)}/discard`),
  discardPhoneBuild: (run) => post(`/api/builds/${enc(run)}/discard`, { confirm: true }),
  review: (p, f, body = {}) => post(`${F(p, f)}/review`, body),
  exportFeature: (p, f) => post(`${F(p, f)}/export`, {}),
  /** A file of the feature folder: out/…, shots/…, compare/… */
  fileUrl: (p, f, path) => `/files/${enc(p)}/${enc(f)}/${encPath(path)}`,

  // jobs
  job: (id) => get(`/api/jobs/${enc(id)}`),
  stopJob: (id) => post(`/api/jobs/${enc(id)}/stop`, {}),
};

/** Registration seam so Wave 2/3 web packages mount namespaced client methods (e.g. `api.profile`) without editing api.js. */
export function registerApi(namespace, factory) {
  if (typeof namespace !== 'string' || !namespace.trim() || API_BUILTINS.has(namespace)) {
    throw new Error(`Cannot register API namespace "${namespace}".`);
  }
  const methods = typeof factory === 'function' ? factory({ request, get, post, put, enc, encPath, P, F, newRequestId }) : factory;
  if (!methods || typeof methods !== 'object') throw new Error('API registration must return an object of methods.');
  api[namespace] = methods;
  return methods;
}

export function unregisterApi(namespace) {
  if (!API_BUILTINS.has(namespace)) delete api[namespace];
}

/** The id of a job from a `{ job }` reply, whether the server sends an id or the job itself. */
export const jobId = (reply) => (typeof reply?.job === 'string' ? reply.job : reply?.job?.id ?? reply?.id ?? null);

/**
 * Listens to the server-sent events of a project, or of one feature.
 * handlers: { hello(data), job(data), record(data), project(data), projects(data), presence(data), backlog(data), activity(data), open(), lost() }.
 * activity: { jobs } when the stream opens, then { job } as each agent job starts, moves on or ends (PL-216).
 * backlog: { project, repo, items } when a repository's BACKLOG.md or work/ files changed (by an agent, an editor, Git).
 * adoption: { id, rev } when a proposal to adopt folders changed, on any screen.
 * `lost` is called once the stream has been down for a moment. Reconnects with a growing pause (0.5 s up to 5 s)
 * whenever the stream drops, and `open` is called on every connection. Returns a function that stops it.
 */
export function events({ project, feature } = {}, handlers = {}) {
  const q = new URLSearchParams();
  if (project) q.set('project', project);
  if (feature) q.set('feature', feature);
  const url = `/api/events${q.size ? `?${q}` : ''}`;
  let source = null;
  let stopped = false;
  let pause = 500;
  let timer = null;
  let wasOpen = false;
  let lostTimer = null;

  const parse = (e) => { try { return JSON.parse(e.data); } catch { return null; } };
  const connect = () => {
    if (stopped) return;
    source = new EventSource(url, { withCredentials: true });
    source.addEventListener('open', () => { pause = 500; wasOpen = true; clearTimeout(lostTimer); lostTimer = null; handlers.open?.(); });
    for (const type of ['hello', 'job', 'record', 'project', 'projects', 'presence', 'backlog', 'adoption', 'activity']) {
      source.addEventListener(type, (e) => { const data = parse(e); if (data) handlers[type]?.(data); });
    }
    source.addEventListener('error', () => {
      // A short drop is not worth saying: only one that lasts a moment is lost.
      if (wasOpen && !lostTimer) lostTimer = setTimeout(() => { lostTimer = null; if (wasOpen && source?.readyState !== EventSource.OPEN) { wasOpen = false; handlers.lost?.(); } }, 2500);
      // EventSource retries by itself while the server is up; when it gives up (closed), we take over.
      if (source.readyState !== EventSource.CLOSED) return;
      source.close();
      if (stopped) return;
      timer = setTimeout(connect, pause);
      pause = Math.min(pause * 2, 5000);
    });
  };
  // A page left for another one may sit in the back/forward cache. It must not keep its stream open meanwhile:
  // a browser allows six connections to one host, and the seventh page would wait for them.
  const hide = () => { clearTimeout(timer); clearTimeout(lostTimer); lostTimer = null; source?.close(); source = null; };
  const show = (e) => { if (e.persisted && !stopped && !source) connect(); };
  addEventListener('pagehide', hide);
  addEventListener('pageshow', show);
  connect();
  return () => {
    stopped = true;
    clearTimeout(timer);
    clearTimeout(lostTimer);
    source?.close();
    removeEventListener('pagehide', hide);
    removeEventListener('pageshow', show);
  };
}
