// The Backlog step's item list (PL-528): every route ends here. Once a feature has its spec and wireframes, its items
// are proposed, shown, edited or dropped, and written once on confirm, with the machinery Make a backlog had
// (src/server/concept-backlog.js: the proposal kept beside its job, the written mark, the format check before any
// write, the next free IDs). What each route brings:
//   feature, single   one agent run, the concept's slicing, over its spec, scenarios, Layout wireframes and work
//                     orders (proposeFeatureItems); each item names the spec scenarios it builds, so its work orders
//                     are theirs. With no agent, or a run that fails, one item per slice (specItems), and it says so.
//   concept           one agent run over a concept's spec and screens (proposeBacklog), started from the step
//   refactor          as a feature, once the refactor is accepted (PL-199 adds Accept refactor; `refactorAccepted`)
// Nothing is written to BACKLOG.md or work/ before the person confirms. Playout runs no project command here.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { editItem, featureSizes, heldBy, itemCategory, itemProblems, orderWaits, sized, specExclusions, specItems, specRevision, specScenarios, waitCircle } from '../core/backlog-items.js';
import { isAgentTime } from '../core/sizing.js';
import { conceptOf } from '../core/concept.js';
import { forbiddenHeadingWords, parseBacklog } from '../core/backlog.js';
import * as R from '../core/record.js';
import { renderSpec } from '../core/render.js';
import { renderFrame, frameSize } from '../core/wire.js';
import { DV } from '../../kits/devices/devices.js';
import { conceptFolder } from './concept-change.js';
import { MAX_SCENARIOS, changeProposal, conceptRevision, conceptSource, fromAgent, keptProposal, latestProposal, markProposalWritten, scopeProblems, targetRules, writeBacklog } from './concept-backlog.js';
import { backlogFolderView } from './backlog-folder.js';
import { block, featureKit, guide, steering } from './prompt.js';
import { kitMetadata } from './component-kits.js';
import { readRefactorRun } from './refactor-run.js';
import { drawing } from './review.js';
import { backlogFolder } from './repository.js';
import { wireInput } from './sheets.js';
import { askForShape, emit, recordRun, routeFor, summary, useCore } from './stage.js';
import { StoreError, featureDir, readText, resolveSafePath } from './store.js';

const fail = (status, message) => { throw new StoreError(status, message); };
const esc = (text) => String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/**
 * Whether a refactor is accepted, so its spec and refactored wireframes become items. PL-199 adds Accept refactor on
 * the board and writes `accepted` ({ by, at }) into the refactor run; until then no refactor is.
 */
export const refactorAccepted = (run) => Boolean(run?.accepted);

/** Why a feature's spec cannot propose items yet, or null: decisions chosen, scenarios in the slice, the screens drawn. */
function specWhy(record, project) {
  if (!record.stage?.decisions) return 'Decide first: there is no spec yet.';
  if (R.slicePath(record, 1).some((d) => !record.choices[d.id])) return 'Every decision on the slice needs a choice before the spec is whole.';
  if (!R.scenarios(record, 1).length) return 'The spec has no scenario yet.';
  const drawn = R.effectiveSteps(record, project).includes('layout');
  if (drawn && !(R.laidOutThisSlice(record) && R.layoutMatchesChoices(record))) return 'Draw the screens on Layout first: the items carry its wireframes.';
  return null;
}

/**
 * The route a feature took and whether it can propose items now: { route, ready, why, concepts? }.
 * `concepts` (a concept's route): [{ n, name, spec }], those with a spec can propose.
 */
export function backlogRoute(projectDir, featureId, record, project) {
  if (conceptOf(record)) {
    const concepts = [1, 2, 3].map((n) => conceptFolder(projectDir, featureId, n)).filter(Boolean)
      .map((found, i) => ({ n: Number(path.basename(found.folder)) || i + 1, name: found.concept.name, spec: Boolean(readText(path.join(found.folder, 'spec.md'))?.trim()) }));
    const ready = concepts.some((c) => c.spec);
    return { route: 'concept', ready, why: ready ? null : 'Run autopilot first: no concept has a spec yet.', concepts };
  }
  const refactor = readRefactorRun(projectDir, featureId);
  if (refactor) {
    const why = refactorAccepted(refactor) ? specWhy(record, project.settings) : 'Accept the refactor on its board first.';
    return { route: 'refactor', ready: !why, why };
  }
  const why = specWhy(record, project.settings);
  return { route: R.briefMode(record) === 'single' ? 'single' : 'feature', ready: !why, why };
}

// ---------- a feature as a source of items ----------

let styles = null;
const wireStyles = () => (styles ??= [path.join(root, 'kits/devices/devices.css'), path.join(root, 'src/web/css/wire.css')].map((f) => fs.readFileSync(f, 'utf8')).join('\n'));

/**
 * wireframe.html of a feature's item: each of its screens as Layout drew it, in its first device state, in the device
 * frame, grayscale, with the wire styles inline so the file alone shows them (no image, no script, no network).
 */
function layoutWireframe(id, item, { layout, options }, titleOf) {
  const frames = item.screens.map((sid) => layout.screens.find((s) => s.id === sid)).filter(Boolean).flatMap((entry) => {
    const pose = entry.states?.[0];
    const input = pose && wireInput(layout, entry, pose.target, pose.state, options.componentKit);
    if (!input) return [];
    const size = frameSize(pose.target, pose.state, input.screen, input.opts);
    const width = Math.ceil(size.w * DV.EM), height = Math.ceil(size.h * DV.EM);
    return [`<figure><figcaption>${esc(titleOf(entry.id))}</figcaption><div class="shot" style="width:${width}px;height:${height}px">${renderFrame(pose.target, pose.state, input.screen, input.opts)}</div></figure>`];
  });
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(`${id} ${item.title}`)}</title><style>html,body{margin:0;padding:0;background:#f4f4f4;color:#000}body{font:13px/1.4 -apple-system,system-ui,sans-serif;margin:24px}*{box-sizing:border-box}.row{display:flex;gap:24px;flex-wrap:wrap;align-items:flex-start}figure{margin:0}figcaption{font-weight:600;margin:0 0 8px}.shot{font-size:${DV.EM}px;overflow:hidden;background:#fff}\n${wireStyles()}</style></head><body><p><b>${esc(item.title)}</b></p><div class="row">${frames.join('')}</div></body></html>\n`;
}

/** A feature as a source (conceptSource's shape): its spec (out/spec.md), its drawn screens, its wireframes. */
function featureSource(projectDir, featureId, record, project, revision) {
  const drawn = drawing({ record, project });
  const screens = (drawn.layout?.screens ?? []).map((s) => ({ id: s.id, title: String(s.name ?? s.id) }));
  const titleOf = (sid) => screens.find((s) => s.id === sid)?.title ?? sid;
  const specPath = path.join(featureDir(projectDir, featureId), 'out', 'spec.md');
  return {
    name: record.title,
    screens,
    specPath,
    // PL-222: the copy is rendered from the record as it is now, which Write has checked is at the proposal's revision,
    // with the component kit as out/spec.md names it. out/spec.md itself is exported only when a stage runs, so it can
    // lag behind an edit of the record; it is the copy only when the spec cannot be rendered (a team template missing).
    docsFiles: () => {
      let text;
      try { text = renderSpec({ ...record, kitWork: kitMetadata(featureKit(project, record)) }, project.settings); } catch (error) {
        text = readText(specPath);
        if (!text?.trim()) throw error;
      }
      return [['spec.md', text]];
    },
    from: (specFile) => `From the feature ${String(record.title).replace(/\s+/g, ' ').trim()}, spec \`${specFile}\` at revision ${revision}.`,
    wireframe: (id, item) => layoutWireframe(id, item, drawn, titleOf),
  };
}

// ---------- the step's reads and writes ----------

/** Statuses of the written items, read from each one's backlog (a row gone or unreadable says so). */
function writtenWithStatus(project, record) {
  const files = new Map();
  return (record.backlogItems ?? []).map((w) => {
    if (!files.has(w.repo)) {
      try { files.set(w.repo, parseBacklog(readText(path.join(backlogFolder(project, w.repo).dir, 'BACKLOG.md')) ?? '')); } catch { files.set(w.repo, null); }
    }
    const row = files.get(w.repo)?.rows.find((r) => r.id === w.item);
    return { ...w, status: row?.status ?? null, title: row?.title ?? w.title };
  });
}

/**
 * What the Backlog step shows: { route, ready, why, concepts?, revision, proposal, problems, written, folder }.
 * `proposal` is the latest one not discarded, with `stale` when the spec has changed since; `problems[i]` what keeps
 * item i from being written as it is. `written`: the items the feature wrote, with their status now.
 */
export function backlogItemsView(projectDir, featureId, record, project) {
  const route = backlogRoute(projectDir, featureId, record, project);
  const proposal = latestProposal(projectDir, featureId);
  // PL-222: a concept's proposal is out of date too once its concept's spec changes.
  const revision = route.route !== 'concept' ? specRevision(record, project.settings) : proposal?.route === 'concept' ? conceptRevision(projectDir, featureId, proposal.n) : null;
  const rules = targetRules(projectDir);
  const circle = proposal ? waitCircle(proposal.result.items, proposal.dropped ?? []) : [];
  return {
    ...route,
    revision,
    category: itemCategory(record, route.route),
    proposal: proposal && {
      ...proposal,
      stale: Boolean(revision && !proposal.written && proposal.revision !== revision),
      // PL-222: how many kept items an assumption holds, and the spec they were proposed from (the card's link).
      held: proposal.result.items.filter((item, i) => !(proposal.dropped ?? []).includes(i) && heldBy(item).length).length,
      spec: specPathOf(projectDir, featureId, proposal),
    },
    problems: proposal ? proposal.result.items.map((item, i) => [...itemProblems(item, rules), ...(circle.includes(i) ? ['It waits on an item that waits on it. Change Waits on.'] : [])]) : [],
    written: writtenWithStatus(project, record),
    // The person's last proposal was cancelled: the step does not propose again on its own.
    cancelled: !proposal && Boolean(latestProposal(projectDir, featureId, { discarded: true })?.discarded),
    folder: backlogFolderView(projectDir),
  };
}

/**
 * The route of a feature that proposes from its spec (feature, single, refactor), refused when it cannot yet. A
 * concept's items come from its agent run over one concept instead (the caller starts it).
 */
export function specRoute(projectDir, featureId, record, project) {
  const route = backlogRoute(projectDir, featureId, record, project);
  if (route.route === 'concept') fail(400, 'Name the concept to propose items from as "n".');
  if (!route.ready) fail(409, route.why);
  if (!specItems(record, project.settings).length) fail(409, 'The spec has no scenario to make an item from.');
  return route.route;
}

// ---------- a feature's slice, split by the agent run a concept's spec gets (PL-528) ----------

/** What the agent replies: a concept's item shape, its scenarios named by the spec's own ids, not written anew. */
export const ITEMS_SHAPE = {
  items: [{
    title: 'string', scenarios: ['string'], 'screens?': ['string'], behavior: 'string', ui: 'string',
    'size?': 'string', 'waits_on?': ['string'], 'assumptions?': ['string'], 'not_in?': ['string'],
  }],
};

const oneLine = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();

/**
 * What a slicing gets wrong (stages/items.md): a title the backlog would refuse, a scenario id not of the slice, one
 * in two items or in none, more than six in an item, an unknown screen, a wait on an item that does not come before.
 */
export function slicingProblems(value, scenarioIds, screenIds, rules = { forbiddenHeadings: [] }, scope = {}) {
  const problems = [];
  const report = (p, msg) => problems.push({ path: p, msg });
  scopeProblems(value, scope, report);
  if (!value.items.length) report('items', 'propose at least one item');
  const owner = new Map();
  value.items.forEach((item, i) => {
    const at = `items[${i}]`;
    const title = oneLine(item.title);
    if (!title || /\|/.test(item.title) || title.length > 100) report(`${at}.title`, 'a title of up to 100 characters with no "|"');
    const banned = forbiddenHeadingWords(`# ${title}`, rules);
    if (banned.length) report(`${at}.title`, `this backlog allows no heading with ${banned.join(' or ')}; retitle "${title}" without ${banned.length > 1 ? 'them' : 'it'}`);
    if (!item.scenarios.length) report(`${at}.scenarios`, 'name at least one scenario id it builds');
    if (new Set(item.scenarios).size > MAX_SCENARIOS) report(`${at}.scenarios`, `at most ${MAX_SCENARIOS} scenarios per item; split "${title}" into smaller slices`);
    for (const id of new Set(item.scenarios)) {
      if (!scenarioIds.includes(id)) report(`${at}.scenarios`, `"${id}" is not a scenario id of this slice; use ${scenarioIds.join(', ')}`);
      else if (owner.has(id)) report(`${at}.scenarios`, `"${id}" is in two items (${owner.get(id) + 1} and ${i + 1}); keep it in one`);
      else owner.set(id, i);
    }
    for (const id of item.screens ?? []) if (!screenIds.includes(id)) report(`${at}.screens`, `"${id}" is not a drawn screen; use ${screenIds.join(', ') || 'none'}`);
    for (const wait of item.waits_on ?? []) {
      const before = value.items.findIndex((x) => oneLine(x.title) === oneLine(wait));
      if (before < 0 || before >= i) report(`${at}.waits_on`, `"${oneLine(wait)}" is not the title of an item before this one`);
    }
  });
  const missed = scenarioIds.filter((id) => !owner.has(id));
  if (missed.length && value.items.length) report('items', `every scenario is in an item; ${missed.map((id) => `"${id}"`).join(', ')} is in no item`);
  // PL-222: with a plan, Playout takes the waits from the work orders, so a split where an item holds a scenario whose
  // order waits on a later item's would wait forward, or two items on each other, and could not be written.
  if (!problems.length && scope.orders?.length) {
    const waits = orderWaits(value.items.map((item) => ({ scenarios: [...new Set(item.scenarios)].map((id) => ({ id })) })), scope.orders);
    (waits ?? []).forEach((list, i) => {
      for (const j of list.filter((x) => x > i)) {
        report(`items[${i}].scenarios`, `"${oneLine(value.items[i].title)}" waits on a later item, "${oneLine(value.items[j].title)}", through the work orders of its scenarios; move the scenario whose order waits on it into that item or later, so each item waits only on items before it`);
      }
    });
  }
  return problems;
}

/**
 * Proposes a feature's items as one job (feature, single, refactor routes): { ok, result: { name, items, screens,
 * revision, note?, why? } }. An agent splits the slice being built as it splits a concept, each item naming the spec
 * scenarios it builds; what waits for the next slice stays one item, waiting on them all. One scenario is one item.
 * With no agent set up, or a run that does not give a slicing that passes its checks, the items are one per slice
 * (specItems) and `note` says so; `why` (for the owner) is what went wrong. Writes nothing but the run's record entry.
 */
export async function proposeFeatureItems(ctx, { by } = {}) {
  const { record } = ctx;
  const settings = ctx.project.settings;
  const base = specItems(record, settings, { by });
  if (!base.length) return { ok: false, error: 'The spec has no scenario to make an item from.' };
  const layout = R.shippedLayout(record, settings);
  const screens = (layout?.screens ?? []).map((s) => ({ id: s.id, title: String(s.name ?? s.id) }));
  // PL-222: sizes in the team's unit, from the work orders each item holds or its share of Scope's size, said once.
  const done = (items, note, why) => {
    const { basis, unit } = featureSizes(record, settings, items);
    const sizeNote = basis === 'plan' ? 'Sizes add up the work orders each item holds' : `Sizes are each item's share of Scope's size for its slice, in ${isAgentTime(unit) ? 'agent time' : unit}`;
    return { ok: true, result: { name: record.title, items, screens, revision: specRevision(record, settings), unit, sizeNote, ...(note ? { note } : {}), ...(why ? { why: why.slice(0, 300) } : {}) } };
  };
  const fallback = (said, why) => done(base, `${said}, so these are one item per slice from Scope. Propose again to have the slice split.`, why);
  const { now, later } = specScenarios(record, settings);
  if (now.length <= 1) return done(base);
  let route;
  try { route = routeFor(ctx, 'plan'); } catch (error) { return fallback('No agent is set up for this project', error.message); }

  const started = Date.now();
  const core = await useCore(ctx);
  const rules = targetRules(ctx.projectDir);
  const assumed = base[0].assumptions;
  let spec = '';
  try { spec = renderSpec(record, settings); } catch { /* a team template that is missing: the scenarios still say it */ }
  const orders = (record.stage?.plan?.orders ?? []).map((o) => ({ id: o.id, title: o.title, ...(o.scenario ? { scenario: o.scenario } : {}), waits: o.waits ?? [] }));
  emit(ctx, 'stage-start', 'backlog', `${route.provider} ${route.model ?? ''} ${route.effort ?? ''}`.trim());
  ctx.onEvent?.({ type: 'status', stage: 'backlog', text: `Slicing ${record.title} into backlog items` });
  const ask = await askForShape(ctx, {
    label: 'backlog items', route, system: `${steering()}\n\n${guide('stages/items.md')}`, shape: ITEMS_SHAPE,
    check: (value) => slicingProblems(value, now.map((s) => s.id), screens.map((s) => s.id), rules, { assumed, orders: R.planOrders(record) }),
    prompt: [
      block('Brief', record.brief?.text ?? record.title),
      block('Feature', { title: record.title }),
      block('scenarios', now),
      ...(layout?.screens ?? []).map((s) => block(`screen ${s.id}`, { title: s.name ?? s.id, scenarios: s.scenarios ?? [], screen: s.states?.find((p) => p.screen)?.screen ?? null })),
      block('spec', spec || '(not rendered)'),
      ...(orders.length ? [block('work orders', orders)] : []),
      ...(assumed.length ? [block('assumed', assumed.map(({ id, text, disposition }) => ({ id, text, ...(disposition === 'decision' ? { needs_decision: true } : {}) })))] : []),
      ...(later.length ? [block('next slice', later.map((s) => s.name))] : []),
      ...(rules.forbiddenHeadings.length ? [block('backlog rules', `Each title becomes a heading. This backlog allows no heading with these words: ${rules.forbiddenHeadings.join(', ')}.`)] : []),
      block('output shape', core.describe(ITEMS_SHAPE)),
    ].filter(Boolean).join('\n\n'),
  });
  const stopped = Boolean(ctx.signal?.aborted);
  const error = stopped || ask.ok ? null : ask.errors.at(-1) ?? 'no reply';
  const entry = recordRun(ctx, { stage: 'backlog', started, asks: [ask], ok: ask.ok && !stopped, errors: error ? [`The slice was not split: ${error}.`] : [] });
  emit(ctx, 'stage-end', 'backlog', summary(entry));
  if (stopped) return { ok: false, error: 'Stopped. Nothing was proposed or written.' };
  if (!ask.ok) return fallback('The agent did not split the slice', error);
  const byId = new Map(now.map((s) => [s.id, s]));
  const split = fromAgent(ask.value.items.map((x) => ({ ...x, screens: x.screens ?? [], elements: [], scenarios: [...new Set(x.scenarios)].map((id) => byId.get(id)) })), { assumed, exclusions: specExclusions(record, settings) });
  // PL-222: with a plan, an item waits on another only where one of its work orders waits on one of the other's.
  const waits = orderWaits(split, R.planOrders(record));
  const items = waits ? split.map((item, i) => ({ ...item, waits: waits[i] })) : split;
  // What waits for the next slice waits until this one ships: on every item of it.
  return done(sized(record, settings, later.length ? [...items, { ...base.at(-1), waits: items.map((_, i) => i) }] : items));
}

/**
 * Edits, drops or brings back one item of an unwritten proposal: `{ job, i, item?, drop? }`. `by`: who edits; an
 * assumption they add, accept as the default or hold for a decision says so (PL-222).
 */
export function editProposal(projectDir, featureId, body, { by } = {}) {
  const { job, i } = body ?? {};
  if (typeof job !== 'string') fail(400, 'Name the proposal as "job".');
  return changeProposal(projectDir, featureId, job, (kept) => {
    if (!Number.isInteger(i) || !kept.result.items[i]) fail(400, 'Name the item as "i", its place in the proposal.');
    if (typeof body.drop === 'boolean') {
      const dropped = new Set(kept.dropped ?? []);
      if (body.drop) dropped.add(i); else dropped.delete(i);
      kept.dropped = [...dropped].sort((a, b) => a - b);
    }
    if (body.item && typeof body.item === 'object') {
      const out = editItem(kept.result.items[i], body.item, kept.result.items.length, { by });
      if (out.problem) fail(400, out.problem);
      if (out.item.waits.includes(i)) fail(400, 'An item cannot wait on itself.');
      kept.result.items[i] = out.item;
      // An assumption is one fact: accepted or held on one card, it is so on every card that carries it.
      const set = body.item.disposition && out.item.assumptions[body.item.disposition.at];
      if (set?.id) {
        kept.result.items = kept.result.items.map((item, at) => {
          if (at === i || !(item.assumptions ?? []).some((a) => a?.id === set.id && a.disposition !== 'answered')) return item;
          return { ...item, assumptions: item.assumptions.map((a) => (a?.id === set.id && a.disposition !== 'answered' ? { ...a, disposition: set.disposition, by: set.by, note: set.note } : a)) };
        });
      }
    }
    return kept;
  });
}

/** Where a proposal's spec is, from the project's folder: a concept's spec.md, or a feature's out/spec.md. */
function specPathOf(projectDir, featureId, proposal) {
  const file = proposal.route === 'concept' ? conceptSource(projectDir, featureId, proposal.n)?.specPath : path.join(featureDir(projectDir, featureId), 'out', 'spec.md');
  return file ? path.relative(projectDir, file).split(path.sep).join('/') : null;
}

/**
 * The spec an item was made from, as it was at its revision (PL-222): { file, revision, text }. A written item's
 * (`item`: its ID) is the copy written beside it in its backlog folder, which later edits of the spec do not change;
 * a proposal's (`job`) is the spec now, refused once the spec has moved on from the proposal's revision.
 */
export function itemSpec(projectDir, featureId, record, project, { item, job } = {}) {
  if (typeof item === 'string' && item) {
    const w = (record.backlogItems ?? []).find((x) => x.item === item);
    if (!w) fail(404, `${item} was not written by this feature.`);
    if (!w.spec) fail(404, `${item} was written before items named their spec copy; open its folder instead.`);
    const dir = backlogFolder(project, w.repo).dir;
    // The record and the folder are repository files: a path or a link that leads out of the folder is not read.
    let file;
    try { file = resolveSafePath(dir, w.spec, { mustExist: false, maxBytes: 4 * 1024 * 1024, allowedExtensions: ['.md'] }); } catch { fail(404, 'That spec is not in the backlog folder.'); }
    const text = readText(file);
    if (text === null || text === undefined) fail(404, `${w.spec} is not in the backlog folder any more.`);
    return { file: w.spec, revision: w.revision, text };
  }
  const kept = typeof job === 'string' ? keptProposal(projectDir, featureId, job) : null;
  if (!kept) fail(404, 'Name the item as "item" or the proposal as "job".');
  const now = kept.route === 'concept' ? conceptRevision(projectDir, featureId, kept.n) : specRevision(record, project.settings);
  if (now !== kept.revision) fail(409, 'The spec changed since these items were proposed. Propose them again.');
  const source = kept.route === 'concept' ? conceptSource(projectDir, featureId, kept.n) : featureSource(projectDir, featureId, record, project, kept.revision);
  return { file: specPathOf(projectDir, featureId, kept), revision: kept.revision, text: source.docsFiles()[0][1] };
}

/** Discards an unwritten proposal: the step proposes again (Cancel). */
export function discardProposal(projectDir, featureId, job) {
  if (typeof job !== 'string') fail(400, 'Name the proposal as "job".');
  changeProposal(projectDir, featureId, job, (kept) => ({ ...kept, discarded: new Date().toISOString() }));
}

/**
 * Writes the kept items of proposal `job` once: rows at their place in the backlog and one folder each, the proposal
 * marked written and the IDs kept on the record. `project` as the step reads it (settings for the slice); `opts`:
 * { folder, confirm, who, repo } as writeBacklog takes them.
 */
export function writeProposal(projectDir, featureId, job, record, project, opts = {}) {
  if (typeof job !== 'string') fail(400, 'Name the proposal to write as "job".');
  const kept = keptProposal(projectDir, featureId, job);
  if (!kept?.result?.items || kept.discarded) fail(404, 'That proposal is gone. Propose the items again.');
  if (kept.written) fail(409, `This proposal is in the backlog already as ${kept.written.join(', ')}.`);
  const picked = kept.result.items.map((_, i) => i).filter((i) => !(kept.dropped ?? []).includes(i));
  if (!picked.length) fail(400, 'Every item is dropped. Keep at least one to write.');
  const rules = targetRules(projectDir);
  const problem = picked.map((i) => [i, itemProblems(kept.result.items[i], rules)]).find(([, list]) => list.length);
  if (problem) fail(409, `"${kept.result.items[problem[0]].title}": ${problem[1][0]}`);
  if (waitCircle(kept.result.items, kept.dropped ?? []).length) fail(409, 'Two items wait on each other. Change Waits on so one can start first.');
  // PL-222: the written spec copy is the one the items were proposed from, for a concept as for a feature.
  const now = kept.route === 'concept' ? conceptRevision(projectDir, featureId, kept.n) : specRevision(record, project.settings);
  if (kept.revision && now !== kept.revision) fail(409, `The spec changed since these items were proposed (revision ${kept.revision}, now ${now ?? 'none'}). Propose them again.`);
  const source = kept.route === 'concept' ? conceptSource(projectDir, featureId, kept.n) : featureSource(projectDir, featureId, record, project, kept.revision);
  if (!source) fail(404, 'There is no such concept.');
  // ponytail: writeBacklog is synchronous, so no second write can start between the written check above and this mark.
  const written = writeBacklog(projectDir, featureId, { ...kept.result, revision: kept.revision }, picked, { ...opts, source, category: itemCategory(record, kept.route) });
  markProposalWritten(projectDir, featureId, job, written.items.map((x) => x.id));
  return written;
}
