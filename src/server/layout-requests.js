// Changing a drawing by comment. A person comments on a screen or a part of it and sends it to an agent; the agent
// redraws what can be drawn and answers each comment. What a drawing cannot show goes into the spec as a note, in
// the person's words. A person can also add a note directly ("Add to the spec"). Registered as an HTTP package.

import fs from 'node:fs';
import { DV } from '../../kits/devices/devices.js';
import * as N from '../core/layout-notes.js';
import { STAGES } from '../core/shapes.js';
import { registerRenderExtension, unregisterRenderExtension } from '../core/render.js';
import { registerHttpPackage, unregisterHttpPackage } from './http.js';
import { checkLayout } from './layout-studio.js';
import { deviceKitsFor } from './component-kits.js';
import { catalogFor, libraryBlock, steering } from './prompt.js';
import { actor, askForShape, emit, recordRun, routeFor, summary, update, useCore } from './stage.js';
import { recordRevision } from './store.js';

const guide = (name) => fs.readFileSync(new URL(`../../guidance/${name}`, import.meta.url), 'utf8');
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const MAX_ROUNDS = 4; // comments sent while the agent works are picked up after it, in the same job

/** What the agent answers: the screens it changed, the parts it added, and one answer per comment. */
export const REDRAW_SHAPE = {
  'screens?': STAGES.layout.screens,
  'parts?': STAGES.layout.parts,
  answers: [{ request: 'id', outcome: ['enum', 'drawn', 'spec'], reply: 'string' }],
};

const block = (title, value) => `## ${title}\n${typeof value === 'string' ? value.trim() : JSON.stringify(value)}`;

function stateName(target, state) {
  const device = DV.targets.find((t) => t.id === target);
  const known = device?.states.find((s) => s.id === state);
  return known ? `${device.name}, ${known.label.toLowerCase()}` : `${target}/${state}`;
}

/** Each state the slice ships to, with its size and the device's rules. */
function statesOf(core, project, record) {
  const kits = deviceKitsFor(project, record);
  return core.targetStates(record, project.settings).map(({ target, state: id }) => {
    const kit = kits[target]?.kit;
    const device = kit ?? DV.targets.find((t) => t.id === target);
    if (!device?.states.some((s) => s.id === id)) return { target, state: id };
    const state = kit ? DV.stateForKit(kit, id) : DV.state(target, id);
    const main = state.regions[0];
    return { target, state: id, device: `${state.targetName}, ${state.label}`, size_class: `${main.cls.h} width`, rules: state.rules.map((r) => r.t) };
  });
}

/** The prompt for one round: the comments, the screens they are on (and what those are drawn over), the parts. */
export function redrawPrompt(core, project, record, requests) {
  const layout = record.stage.layout;
  const ids = new Set(requests.map((r) => r.on.ref));
  for (const id of [...ids]) {
    for (const state of layout.screens.find((s) => s.id === id)?.states ?? []) if (state.screen?.over) ids.add(state.screen.over);
  }
  const partName = (id) => layout.parts.find((p) => p.id === id)?.name;
  const comments = requests.map((r) => ({
    id: r.id,
    screen: r.on.ref,
    ...(r.pin?.part ? { part: `${partName(r.pin.part) ?? r.pin.part} (${r.pin.part})` } : {}),
    ...(r.pin?.target ? { seen_on: stateName(r.pin.target, r.pin.state) } : {}),
    says: r.text,
  }));
  const system = [steering(), guide('stages/redraw.md'), guide('wire.md')].join('\n\n');
  const prompt = [
    block('comments', comments),
    block('screens', layout.screens.filter((s) => ids.has(s.id))),
    block('parts', layout.parts),
    block('catalog', catalogFor(project, record)),
    libraryBlock(project, record),
    block('states', statesOf(core, project, record)),
    block('fixture', layout.fixture ?? {}),
    block('output shape', core.describe(REDRAW_SHAPE)),
  ].join('\n\n');
  return { system, prompt };
}

/**
 * What tells a list item from its siblings wherever it stands: its id, its device and pose, or, with neither,
 * what it says (its own plain values, not the lists and objects inside it). A string item is itself.
 */
function itemName(item) {
  if (!isObject(item)) return JSON.stringify(item);
  if (typeof item.id === 'string') return JSON.stringify({ id: item.id });
  if (typeof item.target === 'string' && typeof item.state === 'string') return JSON.stringify({ pose: `${item.target}/${item.state}` });
  return JSON.stringify(Object.entries(item).filter(([, v]) => v === null || typeof v !== 'object').sort(([a], [b]) => (a < b ? -1 : 1)));
}

/**
 * One key for a layout check problem: its words and where it is. Each list position in its path is named by the
 * item there (see itemName), with how many siblings before it share that name, so a problem on another screen or
 * pose is not the same one, and inserting or reordering items does not make an old problem look new (PL-129).
 */
export function problemKey(layout, p) {
  return problemKeys(layout)(p);
}

/**
 * problemKey for many problems on one layout: each list is named once, item by item, however many problems are in
 * it, so an answer with thousands of bad items is keyed in time that grows with it, not with its square.
 */
export function problemKeys(layout) {
  const named = new WeakMap();
  const namesOf = (list) => {
    if (!named.has(list)) {
      const seen = new Map();
      named.set(list, list.map((item) => {
        const name = itemName(item);
        const before = seen.get(name) ?? 0;
        seen.set(name, before + 1);
        return [name, before];
      }));
    }
    return named.get(list);
  };
  return (p) => {
    const where = [];
    let at = layout;
    for (const [, key, index] of (p.path ?? '').matchAll(/([^.[\]]+)|\[(\d+)\]/g)) {
      if (key !== undefined) {
        where.push(key);
        at = isObject(at) ? at[key] : undefined;
        continue;
      }
      const n = Number(index);
      if (!Array.isArray(at) || n >= at.length) {
        where.push(n);
        at = undefined;
        continue;
      }
      where.push(namesOf(at)[n]);
      at = at[n];
    }
    return JSON.stringify([where, p.msg]);
  };
}

/** Problems with a reply: unknown screens, comments not answered once, and what the layout checks find new. */
export function redrawProblems(core, ctxCheck, record, requests, value) {
  const layout = record.stage.layout;
  const problems = [];
  const report = (path, msg) => problems.push({ path, msg });
  (value.screens ?? []).forEach((s, i) => {
    if (!layout.screens.some((x) => x.id === s.id)) report(`screens[${i}].id`, `"${s.id}" is not a screen of this layout. Change only the screens given, and keep their ids.`);
  });
  const asked = new Set(requests.map((r) => r.id));
  const seen = new Map();
  value.answers.forEach((a, i) => {
    if (!asked.has(a.request)) report(`answers[${i}].request`, `"${a.request}" is not one of the comments.`);
    else if (seen.has(a.request)) report(`answers[${i}].request`, `"${a.request}" is answered twice. Answer each comment once.`);
    else seen.set(a.request, i);
    if (!a.reply.trim()) report(`answers[${i}].reply`, 'Say what you did in a sentence.');
  });
  for (const id of asked) if (!seen.has(id)) report('answers', `Comment "${id}" has no answer.`);
  if (problems.length || (!value.screens?.length && !value.parts?.length)) return problems;
  // The layout checks, on the drawing with the changes in place. A problem the drawing had before is not the agent's.
  const before = new Set(ctxCheck(layout).map(problemKeys(layout)));
  const after = N.mergeLayout(layout, value);
  const keyOf = problemKeys(after);
  for (const p of ctxCheck(after)) if (!before.has(keyOf(p))) report(p.path, p.msg);
  return problems;
}

/** One round: every waiting comment goes to the agent together. Returns false when nothing was waiting. */
async function round(ctx, who) {
  const asked = N.waiting(ctx.record);
  if (!asked.length) return false;
  const ids = asked.map((r) => r.id);
  update(ctx, (record) => N.startRequests(record, ids, who('agent')));
  const started = Date.now();
  const core = await useCore(ctx);
  const route = routeFor(ctx, ctx.routing?.redraw ? 'redraw' : 'layout');
  emit(ctx, 'stage-start', 'redraw', `${route.provider} ${route.model ?? ''} ${route.effort ?? ''}`.trim());
  const given = ctx.record;
  const requests = N.working(given).filter((r) => ids.includes(r.id));
  const catalog = catalogFor(ctx.project, given);
  const layoutCheck = (layout) => core.checkStage('layout', layout, { record: given, project: ctx.project.settings, catalog });
  const ask = await askForShape(ctx, {
    label: 'redraw', route, ...redrawPrompt(core, ctx.project, given, requests), shape: REDRAW_SHAPE,
    check: (value) => redrawProblems(core, layoutCheck, given, requests, value),
  });
  let problem = null;
  if (ask.ok) {
    try {
      update(ctx, (record) => N.answerRequests(record, ask.value, who('agent')));
    } catch (error) {
      problem = `could not apply the answer: ${error.message}`;
    }
  }
  const ok = ask.ok && !problem;
  if (!ok) {
    const why = ctx.signal?.aborted ? 'Stopped before it finished. Send it again when you are ready.' : 'The agent could not finish this change. Send it again, or say it another way.';
    update(ctx, (record) => N.failRequests(record, ids, why, who('agent')));
  } else if (ask.value.screens?.length) {
    // Measure the new drawing, so the ready check speaks about this one.
    try {
      const report = await checkLayout(ctx.record, ctx.project, ctx.deps?.layoutMeasure);
      update(ctx, (record) => {
        if (!record.stage.layout) return { record, log: null };
        const next = structuredClone(record);
        next.stage.layout.studio = { ...next.stage.layout.studio, check: report };
        return { record: next, log: { at: new Date().toISOString(), by: 'playout', seat: 'agent', op: 'measureLayout', args: { issues: report.issues.length } } };
      });
    } catch { /* the page measures it again when it opens */ }
  }
  const entry = recordRun(ctx, { stage: 'redraw', started, asks: [ask], ok, errors: problem ? [...ask.errors, problem] : ask.errors });
  emit(ctx, 'stage-end', 'redraw', summary(entry));
  return ok ? 'ok' : 'failed';
}

/** The job: rounds until no comment is waiting. */
export async function runRedraw(ctx) {
  const who = (by) => actor(by, 'agent');
  let rounds = 0, failed = 0;
  for (; rounds < MAX_ROUNDS && !ctx.signal?.aborted; rounds++) {
    const done = await round(ctx, who);
    if (!done) break;
    if (done === 'failed') failed++;
  }
  return failed ? { ok: false, result: { rounds }, error: 'The agent could not finish every change.' } : { ok: true, result: { rounds } };
}

// ---------- other arrangements of a screen ----------

/** What the agent answers: two or three versions of the one screen, each whole. */
export const ARRANGE_SHAPE = {
  versions: [{ name: 'string', why: 'string', screen: STAGES.layout.screens[0], 'parts?': STAGES.layout.parts }],
};

export function arrangePrompt(core, project, record, asked) {
  const layout = record.stage.layout;
  const screen = layout.screens.find((s) => s.id === asked.screen);
  const over = new Set(screen.states.map((s) => s.screen?.over).filter(Boolean));
  const system = [steering(), guide('stages/arrange.md'), guide('wire.md')].join('\n\n');
  const prompt = [
    block('screen', screen),
    asked.pin?.target ? block('seen on', stateName(asked.pin.target, asked.pin.state)) : null,
    over.size ? block('under it', layout.screens.filter((s) => over.has(s.id))) : null,
    block('parts', layout.parts),
    block('catalog', catalogFor(project, record)),
    libraryBlock(project, record),
    block('states', statesOf(core, project, record)),
    block('fixture', layout.fixture ?? {}),
    block('output shape', core.describe(ARRANGE_SHAPE)),
  ].filter(Boolean).join('\n\n');
  return { system, prompt };
}

/** Problems with the versions: how many, the screen kept, none the same as another or as the drawing, and new layout check problems. */
export function arrangeProblems(ctxCheck, record, id, value) {
  const layout = record.stage.layout;
  const problems = [];
  const report = (path, msg) => problems.push({ path, msg });
  const { min, max } = N.ARRANGEMENTS;
  if (value.versions.length < min || value.versions.length > max) report('versions', `Draw ${min} or ${max} versions.`);
  const current = layout.screens.find((s) => s.id === id);
  const seen = [JSON.stringify(current)];
  const before = new Set(ctxCheck(layout).map(problemKeys(layout)));
  value.versions.forEach((v, i) => {
    if (v.screen.id !== id) return report(`versions[${i}].screen.id`, `Keep the screen's id "${id}".`);
    const poses = (s) => s.states.map((x) => `${x.target}/${x.state}`).sort().join(', ');
    if (poses(v.screen) !== poses(current)) report(`versions[${i}].screen.states`, `Draw the same states as the screen: ${poses(current)}.`);
    if ([...v.screen.scenarios].sort().join() !== [...current.scenarios].sort().join()) report(`versions[${i}].screen.scenarios`, `Keep the screen's scenarios: ${current.scenarios.join(', ')}.`);
    const drawn = JSON.stringify(v.screen);
    if (seen.includes(drawn)) report(`versions[${i}].screen`, seen.indexOf(drawn) ? 'This version is the same as another. Arrange it another way.' : 'This version is the current drawing. Arrange it another way.');
    seen.push(drawn);
    if (!v.name.trim()) report(`versions[${i}].name`, 'Name the version in a few words.');
    const at = `screens[${layout.screens.findIndex((s) => s.id === id)}]`;
    const after = N.mergeLayout(layout, { screens: [v.screen], parts: v.parts });
    const keyOf = problemKeys(after);
    for (const p of ctxCheck(after)) {
      if (!before.has(keyOf(p))) report(`versions[${i}].${p.path.startsWith(at) ? `screen${p.path.slice(at.length)}` : p.path}`, p.msg);
    }
  });
  return problems;
}

/** The job: one agent call for one screen's alternatives. They are kept beside the drawing, which stays. */
export async function runArrange(ctx, id) {
  const started = Date.now();
  const fail = (why) => update(ctx, (record) => N.failArrangements(record, id, why, actor('agent', 'agent')));
  try {
    const core = await useCore(ctx);
    const route = routeFor(ctx, ctx.routing?.redraw ? 'redraw' : 'layout');
    emit(ctx, 'stage-start', 'arrange', `${route.provider} ${route.model ?? ''} ${route.effort ?? ''}`.trim());
    const given = ctx.record;
    const catalog = catalogFor(ctx.project, given);
    const layoutCheck = (layout) => core.checkStage('layout', layout, { record: given, project: ctx.project.settings, catalog });
    const ask = await askForShape(ctx, {
      label: 'arrange', route, ...arrangePrompt(core, ctx.project, given, N.arrangementFor(given, id)), shape: ARRANGE_SHAPE,
      check: (value) => arrangeProblems(layoutCheck, given, id, value),
    });
    if (ask.ok) update(ctx, (record) => N.answerArrangements(record, id, ask.value.versions, actor('agent', 'agent')));
    else fail(ctx.signal?.aborted ? 'Stopped before it finished. Ask again when you are ready.' : 'The agent could not draw alternatives. Ask again.');
    const entry = recordRun(ctx, { stage: 'arrange', started, asks: [ask], ok: ask.ok, errors: ask.errors });
    emit(ctx, 'stage-end', 'arrange', summary(entry));
    return ask.ok ? { ok: true, result: { versions: ask.value.versions.length } } : { ok: false, error: 'The agent could not draw alternatives.' };
  } catch (error) {
    try { fail('The agent could not draw alternatives. Ask again.'); } catch { /* the record could not be read */ }
    throw error;
  }
}

// ---------- the routes ----------

function refusing(fn, helpers) {
  try { return fn(); } catch (error) {
    if (error instanceof N.NoteRefused) throw helpers.conflict(error.message);
    throw error;
  }
}

/** The plain words a measured issue is sent to the agent with. */
export function issueWords(issue, record) {
  const layout = record.stage.layout;
  const part = layout.parts.find((p) => p.id === issue.part)?.name ?? issue.part;
  const screens = (issue.screens ?? [issue.screen]).map((id) => layout.screens.find((s) => s.id === id)?.name ?? id);
  const where = `on ${screens.join(', ')}`;
  if (issue.kind === 'tap') return `${part} is smaller than the ${issue.tap ?? 44} ${issue.unit ?? 'pt'} a finger needs (${issue.detail.split(',')[0]}) ${where}. Give it a tap area of at least ${issue.tap ?? 44} × ${issue.tap ?? 44} ${issue.unit ?? 'pt'}.`;
  if (issue.kind === 'reserved') return `${part} ${issue.detail} ${where} (${(issue.affected ?? [`${issue.target}/${issue.state}`]).join(', ')}). Move it clear of that spot.`;
  if (issue.kind === 'text') return `${part}: its text does not fit ${where} (${issue.detail}). Make it fit without shrinking the idea.`;
  return `${part} is cut off below the visible area ${where} (${issue.detail}). Make it reachable.`;
}

/**
 * POST …/redraw: { text, on, pin } sends one comment; { issues: [key] } sends measured issues; {} sends what waits.
 * The job picks up every waiting comment; one sent while it works is picked up after.
 */
function redraw({ person, params, body }, helpers) {
  if (!isObject(body)) throw helpers.bad('Send { text, on, pin }, { issues } or {}.');
  const dir = helpers.projectDirOf(params.p);
  helpers.projectOf(dir);
  const f = helpers.featureOf(dir, params.f);
  const who = helpers.actor(person.name, person.seat);
  const running = helpers.runningOf({ project: params.p, feature: f });
  if (running.some((job) => job.stage !== 'redraw')) throw helpers.conflict('Another run is going on this feature. Send it when that ends.');
  let record = helpers.readRecord(dir, f);
  if (!record.stage.layout) throw helpers.conflict('Lay out the slice before commenting on it.');
  const added = [];
  const save = (result) => { record = helpers.saveRecord(dir, result.record, result.log, { base: recordRevision(record) }); added.push(record.requests.at(-1).id); };
  if (body.text !== undefined) {
    refusing(() => save(N.askAgent(record, { on: body.on, pin: body.pin, text: body.text }, who)), helpers);
  } else if (body.issues !== undefined) {
    const issues = record.stage.layout.studio?.check?.issues ?? [];
    if (!Array.isArray(body.issues) || !body.issues.length) throw helpers.bad('"issues" lists the keys of measured issues.');
    for (const key of body.issues) {
      const issue = issues.find((x) => x.key === key);
      if (!issue) throw helpers.conflict('That issue is no longer measured. Measure the layout again.');
      if (N.requestsOf(record).some((r) => r.issue === key && ['waiting', 'working'].includes(r.state))) continue;
      const pin = { x: 0.5, y: 0.5, label: record.stage.layout.parts.find((p) => p.id === issue.part)?.name ?? 'Whole screen', target: issue.target, state: issue.state, ...(issue.part ? { part: issue.part } : {}) };
      refusing(() => save(N.askAgent(record, { on: { kind: 'screen', ref: issue.screen }, pin, text: issueWords(issue, record), issue: key }, who)), helpers);
    }
  }
  helpers.announce(dir, params.p, f, person.name);
  if (running.length) return { record, requests: added, queued: true };
  if (!N.waiting(record).length) throw helpers.conflict('Nothing is waiting for the agent.');
  const reply = helpers.featureJob({ person, params }, 'redraw', 'redraw', (ctx) => runRedraw(ctx), { stage: 'redraw' });
  return { ...reply, record, requests: added };
}

/** POST …/arrange: { screen, target, state } asks an agent for a few other arrangements of one screen. */
function arrange({ person, params, body }, helpers) {
  if (!isObject(body) || typeof body.screen !== 'string') throw helpers.bad('Send { screen, target, state }.');
  const dir = helpers.projectDirOf(params.p);
  helpers.projectOf(dir);
  const f = helpers.featureOf(dir, params.f);
  if (helpers.runningOf({ project: params.p, feature: f }).length) throw helpers.conflict('Another run is going on this feature. Ask when that ends.');
  let record = helpers.readRecord(dir, f);
  if (!record.stage.layout) throw helpers.conflict('Lay out the slice before asking for alternatives.');
  refusing(() => {
    const result = N.askArrangements(record, body, helpers.actor(person.name, person.seat));
    record = helpers.saveRecord(dir, result.record, result.log, { base: recordRevision(record) });
  }, helpers);
  helpers.announce(dir, params.p, f, person.name);
  const reply = helpers.featureJob({ person, params }, 'arrange', 'arrange', (ctx) => runArrange(ctx, body.screen), { stage: 'arrange' });
  return { ...reply, record };
}

const ops = [
  { name: 'addNote', args: ['object'], run: (r, [note], who) => N.addNote(r, note, who) },
  { name: 'editNote', args: ['string', 'string'], run: (r, [id, text], who) => N.editNote(r, id, text, who) },
  { name: 'removeNote', args: ['string'], run: (r, [id], who) => N.removeNote(r, id, who) },
  { name: 'dropRequest', args: ['string'], run: (r, [id], who) => N.dropRequest(r, id, who) },
  { name: 'askAgain', args: ['string'], run: (r, [id], who) => N.askAgain(r, id, who) },
  { name: 'dropArrangements', args: ['string'], run: (r, [screen], who) => N.dropArrangements(r, screen, who) },
];

export const layoutRequestsPackage = {
  name: 'layout-requests',
  routes: [
    { method: 'POST', path: '/api/projects/:p/features/:f/redraw', action: 'draft', priority: 'before', handler: redraw },
    { method: 'POST', path: '/api/projects/:p/features/:f/arrange', action: 'draft', priority: 'before', handler: arrange },
  ],
  operations: ops,
};

// ---------- where notes are read ----------

const section = (title, lines) => (lines.length ? ['', `## ${title}`, '', ...lines.map((l) => `- ${l}`)] : []);

export const notesRender = {
  specBlocks: (record) => {
    const notes = N.notesOf(record);
    return notes.length ? ['## Notes', '', 'What the drawings cannot show, in the words of the person who said it.', '', ...notes.map((n) => `- ${N.noteLine(record, n)}`)].join('\n') : null;
  },
  orderSections: (record, project, item) => section('Notes for what you build', N.orderNotes(record, item?.order ?? item).map((n) => N.noteLine(record, n))),
  briefSections: (record) => section('Notes', N.notesOf(record).map((n) => N.noteLine(record, n))),
};

export function registerLayoutRequests() {
  registerHttpPackage(layoutRequestsPackage);
  registerRenderExtension('layout-notes', notesRender);
}

export function unregisterLayoutRequests() {
  unregisterHttpPackage(layoutRequestsPackage.name);
  unregisterRenderExtension('layout-notes');
}
