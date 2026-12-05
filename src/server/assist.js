// Asking an agent for help where the owner already is: the owner's own agent for help, checked against the harnesses
// that run on this machine, and short comment threads on one component of a team kit. Not a chat: every thread is
// about one part, has a few turns, and ends when the owner accepts or withdraws it.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { checkCandidate, listKits, readKitRevision, storeRevision } from './component-kits.js';
import { humanizer } from './prompt.js';
import { HttpError } from './session.js';
import { safeEvidence } from './settings-log.js';
import { askForShape, emit, routeFor, summary } from './stage.js';
import { playoutHome, withProjectLock, writeFileAtomic } from './store.js';

const guide = new URL('../../guidance/stages/kit-feedback.md', import.meta.url);
const schemaFile = new URL('../../kits/components/schema.json', import.meta.url);
const MODEL = /^[\w.:/@+-]{1,120}$/;
const KIT_ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
/** A thread is a short back and forth: this many owner turns, each this long. */
export const THREAD_TURNS = 6;
export const COMMENT_CHARS = 800;

const bad = (message) => new HttpError(400, message);
const conflict = (message) => new HttpError(409, message);

/**
 * What a settings proposal would widen: web search turned on, a command Playout runs added or changed, or the code
 * agents may read moved. Agent help never proposes these; the owner sets them by hand. Narrowing is fine.
 * @returns {{ path: string, msg: string }[]}
 */
export function loosens(before = {}, after = {}) {
  const problems = [];
  const refuse = (where, what, section) => problems.push({ path: where, msg: `a proposal cannot ${what}. Leave it out: the owner sets it by hand in ${section}.` });
  if (after.research === 'web' && before.research !== 'web') refuse('research', 'turn on web search', 'Agents and models');
  for (const key of ['build', 'test', 'screens', 'setup']) {
    const next = after.checks?.[key];
    if (next && next !== before.checks?.[key]) refuse(`checks.${key}`, `add or change the ${key} command`, 'Checks');
  }
  for (const [label, commands] of Object.entries(after.checks?.folders ?? {})) {
    if (commands?.setup && commands.setup !== before.checks?.folders?.[label]?.setup) refuse(`checks.folders.${label}.setup`, 'add or change a setup command', 'Checks');
  }
  const allowed = new Set(before.checks?.allow ?? []);
  if ((after.checks?.allow ?? []).some((command) => !allowed.has(command))) refuse('checks.allow', 'allow another command', 'Checks');
  if ((after.repo ?? null) !== (before.repo ?? null) && after.repo) refuse('repo', 'change which code the agents may read', 'About the project');
  return problems;
}
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const now = () => new Date().toISOString();

function writeAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`);
  fs.renameSync(temp, file);
}

// ---------- the owner's agent for help ----------

const helpFile = () => path.join(playoutHome(), 'help.json');

/** The agent the owner picked for help, as saved on this machine: { provider, model?, effort? } or null. */
export function readHelpAgent() {
  try {
    const saved = JSON.parse(fs.readFileSync(helpFile(), 'utf8'))?.agent;
    return isObject(saved) && typeof saved.provider === 'string' ? saved : null;
  } catch {
    return null;
  }
}

export function writeHelpAgent(agent) {
  if (agent) writeAtomic(helpFile(), { agent });
  else fs.rmSync(helpFile(), { force: true });
  return agent ?? null;
}

/**
 * A choice of agent, checked against what is installed and runs here. Undefined or null means "no choice".
 * Throws a plain sentence the dialog can show when the choice cannot run.
 */
export function checkAgent(agent, providers) {
  if (agent === undefined || agent === null) return null;
  if (!isObject(agent) || typeof agent.provider !== 'string') throw bad('Pick an agent by its harness, model and effort.');
  const harness = providers.find((p) => p.id === agent.provider);
  if (!harness) throw bad(`There is no agent called "${agent.provider}" on this computer.`);
  if (!harness.available) throw conflict(`${harness.name ?? harness.id} cannot run here: ${harness.note}`);
  const out = { provider: harness.id };
  if (agent.model !== undefined && agent.model !== null && agent.model !== '') {
    if (typeof agent.model !== 'string' || !MODEL.test(agent.model)) throw bad('That model name is not one a harness takes.');
    if (harness.models.length && !harness.models.includes(agent.model)) throw bad(`${harness.name ?? harness.id} does not offer ${agent.model}.`);
    out.model = agent.model;
  }
  if (agent.effort !== undefined && agent.effort !== null && agent.effort !== '') {
    const info = harness.modelInfo?.find((m) => m.slug === out.model);
    const offered = info?.efforts?.length ? info.efforts.map((e) => e.id) : harness.efforts;
    if (typeof agent.effort !== 'string' || (offered.length && !offered.includes(agent.effort))) throw bad(`That effort is not offered for ${out.model ?? harness.name ?? harness.id}.`);
    out.effort = agent.effort;
  }
  return out;
}

/** The saved agent for help, or null when it no longer runs here (then the project's routing decides). */
export function helpAgentIn(providers) {
  try {
    return checkAgent(readHelpAgent(), providers);
  } catch {
    return null;
  }
}

/** Routing in which the step `name` runs on `agent`: a model left out means the harness's own default. */
export const withAgent = (routing = {}, name, agent) => agent
  ? { ...routing, [name]: { ...routing[name], provider: agent.provider, model: agent.model, effort: agent.effort } }
  : routing;

// ---------- comment threads on a kit's components ----------

const threadsFile = (dir) => path.join(dir, '.playout', 'kits', 'threads.json');

export function readThreads(dir) {
  try {
    const list = JSON.parse(fs.readFileSync(threadsFile(dir), 'utf8'))?.threads;
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

// kits/threads.json is canonical: read and written inside the project's write lock, read back after the rename.
const saveThreads = (dir, threads) => writeFileAtomic(threadsFile(dir), `${JSON.stringify({ v: 1, threads }, null, 2)}\n`);

/** Threads that touch this revision: opened on it, or proposing it. */
export const threadsFor = (dir, kitId) => readThreads(dir).filter((t) => t.kits.includes(kitId));

function changeThread(dir, id, change) {
  return withProjectLock(dir, () => {
    const threads = readThreads(dir);
    const at = threads.findIndex((t) => t.id === id);
    if (at < 0) throw new HttpError(404, 'There is no such thread.');
    threads[at] = change(structuredClone(threads[at]));
    saveThreads(dir, threads);
    return threads[at];
  });
}

const cleanComment = (text) => {
  const said = typeof text === 'string' ? text.trim() : '';
  if (!said) throw bad('Write what should change, or ask a question.');
  if (said.length > COMMENT_CHARS) throw bad(`Keep a comment under ${COMMENT_CHARS} characters. Start a second thread for a second topic.`);
  if (said !== safeEvidence({ said }).said) throw bad('Leave credentials out of comments.');
  return said;
};

/** Opens a thread on one part of a revision, with the owner's first comment. */
export function openThread(dir, kit, part, text, who) {
  if (!kit.catalog?.some((p) => p?.node === part)) throw bad('Pick a component of this kit.');
  const said = cleanComment(text);
  const thread = {
    id: `t-${crypto.randomBytes(5).toString('hex')}`, kit: kit.id, part, kits: [kit.id], status: 'open', at: now(), ...who,
    comments: [{ id: 'c1', from: 'owner', text: said, at: now(), ...who }],
  };
  withProjectLock(dir, () => saveThreads(dir, [...readThreads(dir), thread]));
  return thread;
}

export function replyInThread(dir, id, text, who) {
  const said = cleanComment(text);
  return changeThread(dir, id, (thread) => {
    if (thread.status !== 'open') throw conflict('This thread is closed. Start a new one.');
    if (thread.comments.filter((c) => c.from === 'owner').length >= THREAD_TURNS) throw conflict('This thread has had its turns. Accept or withdraw it, then start a new one.');
    if (thread.comments.at(-1)?.from === 'owner' && !thread.comments.at(-1).failed) throw conflict('Wait for the agent to answer first.');
    thread.comments.push({ id: `c${thread.comments.length + 1}`, from: 'owner', text: said, at: now(), ...who });
    return thread;
  });
}

/** Says in the thread that the agent's turn did not happen, so the owner can reply again. */
export function agentFailed(dir, id, text) {
  try {
    changeThread(dir, id, (thread) => {
      if (thread.comments.at(-1)?.from === 'owner') thread.comments.push({ id: `c${thread.comments.length + 1}`, from: 'agent', text, failed: true, at: now() });
      return thread;
    });
  } catch {
    // the thread is gone: nothing waits on it
  }
}

/** Accept keeps the newest proposed revision for review; withdraw closes the thread and leaves every revision as it was. */
export function closeThread(dir, id, action, who) {
  return changeThread(dir, id, (thread) => {
    if (thread.status !== 'open') throw conflict('This thread is already closed.');
    const proposal = [...thread.comments].reverse().find((c) => c.proposal)?.proposal;
    if (action === 'accept' && !proposal) throw conflict('There is no revision to accept yet. Withdraw the thread instead.');
    thread.status = action === 'accept' ? 'accepted' : 'withdrawn';
    thread.closed = { at: now(), ...who, ...(action === 'accept' ? { kit: proposal.kit, digest: proposal.digest } : {}) };
    return thread;
  });
}

/** Takes the next free revision ID: the agent's own, or the opened one's with a number after it. */
function freeId(project, wanted, from) {
  const taken = new Set(listKits(project).kits.map((k) => k.id.toLowerCase()));
  if (KIT_ID.test(wanted ?? '') && !taken.has(wanted)) return wanted;
  const base = from.replace(/-r?\d+$/, '');
  for (let n = 2; ; n++) if (!taken.has(`${base}-r${n}`)) return `${base}-r${n}`;
}

/**
 * The agent's turn in a thread: an answer, and a revised kit when the comment asks for a change.
 * `ctx` is { project, projectDir, routing, signal, deps, onEvent, report }.
 */
/** The kit-feedback guide, then the humanizer rules its reply follows. */
export const kitFeedbackSystem = async () => `${(await readFile(guide, 'utf8')).trim()}\n\n${humanizer()}`;

export async function runKitFeedback(ctx, threadId) {
  const started = Date.now();
  const label = 'kit-feedback';
  const thread = readThreads(ctx.projectDir).find((t) => t.id === threadId);
  const latest = thread.kits.at(-1);
  const current = await readKitRevision(ctx.project, latest, ctx.deps?.kitOptions);
  const part = current.kit.catalog.find((p) => p?.node === thread.part);
  emit(ctx, 'status', label, `Reading the ${part?.name ?? thread.part} component`);
  const [system, schema] = await Promise.all([kitFeedbackSystem(), readFile(schemaFile, 'utf8')]);
  const prompt = [
    `Component in question: ${thread.part}${part ? ` (${part.name})` : ''}`,
    `Kit revision ${current.id}: ${JSON.stringify(current.kit)}`,
    `Checks on this revision: ${JSON.stringify(current.report?.checks ?? null)}`,
    `Target states: ${JSON.stringify(ctx.project.settings.targets)}`,
    `Schema: ${schema}`,
    `IDs already in use: ${listKits(ctx.project).kits.map(({ id }) => id).join(', ')}`,
    `Thread so far:\n${thread.comments.map((c) => `${c.from === 'owner' ? 'Owner' : 'Agent'}: ${c.text}`).join('\n')}`,
  ].join('\n\n');
  emit(ctx, 'status', label, 'Thinking about the comment');
  const route = { ...routeFor(ctx, label), repair: false };
  const ask = await askForShape(ctx, { label, route, system, prompt, shape: { reply: 'string', 'kit?': 'any' }, tools: 'none' });
  const { ok, usage, tries, provider, model, effort, cost_usd } = ask;
  const entry = { stage: label, at: new Date(started).toISOString(), ok, provider, model, effort, ms: Date.now() - started, usage, cost_usd, tries, errors: ask.errors ?? [] };
  ctx.report(entry, summary(entry));
  ctx.signal.throwIfAborted();
  const by = { from: 'agent', agent: { provider, model: model ?? null, effort: effort ?? null }, at: now() };
  const answer = (comment) => changeThread(ctx.projectDir, threadId, (t) => {
    t.comments.push({ id: `c${t.comments.length + 1}`, ...by, ...comment });
    if (comment.proposal) t.kits = [...new Set([...t.kits, comment.proposal.kit])];
    return t;
  });
  if (!ok || typeof ask.value?.reply !== 'string') {
    const t = answer({ text: 'The agent did not answer in a form Playout can read. Reply again, or pick another agent.', failed: true });
    return { ok: false, error: 'The agent did not answer.', result: { thread: t, entry } };
  }
  const reply = safeEvidence({ reply: ask.value.reply.trim().slice(0, 2000) }).reply;
  const revised = ask.value.kit;
  if (!isObject(revised) || !Array.isArray(revised.catalog)) {
    const t = answer({ text: reply });
    return { ok: true, result: { thread: t, entry } };
  }
  emit(ctx, 'status', label, 'Checking the revised component');
  const candidate = { ...revised, id: freeId(ctx.project, revised.id, current.id), sources: current.kit.sources ?? revised.sources };
  let proposal;
  try {
    await checkCandidate(ctx.project, candidate, ctx.deps?.kitOptions);
    const id = storeRevision(ctx.project, candidate);
    const checked = await readKitRevision(ctx.project, id, ctx.deps?.kitOptions);
    const failing = (checked.report?.checks ?? []).filter((c) => c.ok === false).map((c) => c.name ?? c.id);
    proposal = { kit: id, digest: checked.digest, from: current.id, failing };
  } catch (error) {
    const t = answer({ text: `${reply}\n\nThe revision it drafted was not kept: ${error.message}`, failed: true });
    return { ok: false, error: error.message, result: { thread: t, entry } };
  }
  const t = answer({ text: reply, proposal });
  return { ok: true, result: { thread: t, entry, proposal } };
}
