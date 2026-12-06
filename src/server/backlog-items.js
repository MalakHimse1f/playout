// The Backlog step's item list (PL-528): every route ends here. Once a feature has its spec and wireframes, its items
// are proposed, shown, edited or dropped, and written once on confirm, with the machinery Make a backlog had
// (src/server/concept-backlog.js: the proposal kept beside its job, the written mark, the format check before any
// write, the next free IDs). What each route brings:
//   feature, single   its spec, slices and Layout wireframes (src/core/backlog-items.js specItems), no agent run
//   concept           one agent run over a concept's spec and screens (proposeBacklog), started from the step
//   refactor          as a feature, once the refactor is accepted (PL-199 adds Accept refactor; `refactorAccepted`)
// Nothing is written to BACKLOG.md or work/ before the person confirms. Playout runs no project command here.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { itemCategory, itemProblems, specItems, specRevision, waitCircle, editItem } from '../core/backlog-items.js';
import { conceptOf } from '../core/concept.js';
import { parseBacklog } from '../core/backlog.js';
import * as R from '../core/record.js';
import { renderFrame, frameSize } from '../core/wire.js';
import { DV } from '../../kits/devices/devices.js';
import { conceptFolder } from './concept-change.js';
import { changeProposal, conceptSource, keepProposal, keptProposal, latestProposal, markProposalWritten, targetRules, writeBacklog } from './concept-backlog.js';
import { backlogFolderView } from './backlog-folder.js';
import { readRefactorRun } from './refactor-run.js';
import { drawing } from './review.js';
import { backlogFolder } from './repository.js';
import { wireInput } from './sheets.js';
import { StoreError, featureDir, readText } from './store.js';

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
    docsFiles: () => [['spec.md', readText(specPath) ?? '']],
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
  const revision = route.route === 'concept' ? null : specRevision(record, project.settings);
  const proposal = latestProposal(projectDir, featureId);
  const rules = targetRules(projectDir);
  const circle = proposal ? waitCircle(proposal.result.items, proposal.dropped ?? []) : [];
  return {
    ...route,
    revision,
    category: itemCategory(record, route.route),
    proposal: proposal && { ...proposal, stale: Boolean(revision && proposal.route !== 'concept' && !proposal.written && proposal.revision !== revision) },
    problems: proposal ? proposal.result.items.map((item, i) => [...itemProblems(item, rules), ...(circle.includes(i) ? ['It waits on an item that waits on it. Change Waits on.'] : [])]) : [],
    written: writtenWithStatus(project, record),
    // The person's last proposal was cancelled: the step does not propose again on its own.
    cancelled: !proposal && Boolean(latestProposal(projectDir, featureId, { discarded: true })?.discarded),
    folder: backlogFolderView(projectDir),
  };
}

const newJob = () => crypto.randomBytes(8).toString('hex');

/**
 * Proposes a feature's items from its spec (feature, single, refactor routes): kept as a proposal at once, no agent.
 * A concept's go through its agent run instead (the caller starts it). Returns the kept proposal.
 */
export function proposeFromSpec(projectDir, featureId, record, project, by) {
  const route = backlogRoute(projectDir, featureId, record, project);
  if (route.route === 'concept') fail(400, 'Name the concept to propose items from as "n".');
  if (!route.ready) fail(409, route.why);
  const items = specItems(record, project.settings);
  if (!items.length) fail(409, 'The spec has no scenario to make an item from.');
  const job = newJob();
  const screens = (R.shippedLayout(record, project.settings)?.screens ?? []).map((s) => ({ id: s.id, title: String(s.name ?? s.id) }));
  keepProposal(projectDir, featureId, job, { by, result: { name: record.title, items, screens }, route: route.route, revision: specRevision(record, project.settings) });
  return job;
}

/** Edits, drops or brings back one item of an unwritten proposal: `{ job, i, item?, drop? }`. */
export function editProposal(projectDir, featureId, body) {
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
      const out = editItem(kept.result.items[i], body.item, kept.result.items.length);
      if (out.problem) fail(400, out.problem);
      if (out.item.waits.includes(i)) fail(400, 'An item cannot wait on itself.');
      kept.result.items[i] = out.item;
    }
    return kept;
  });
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
  if (kept.route !== 'concept') {
    const now = specRevision(record, project.settings);
    if (now !== kept.revision) fail(409, `The spec changed since these items were proposed (revision ${kept.revision}, now ${now}). Propose them again.`);
  }
  const source = kept.route === 'concept' ? conceptSource(projectDir, featureId, kept.n) : featureSource(projectDir, featureId, record, project, kept.revision);
  if (!source) fail(404, 'There is no such concept.');
  // ponytail: writeBacklog is synchronous, so no second write can start between the written check above and this mark.
  const written = writeBacklog(projectDir, featureId, { ...kept.result, revision: kept.revision }, picked, { ...opts, source, category: itemCategory(record, kept.route) });
  markProposalWritten(projectDir, featureId, job, written.items.map((x) => x.id));
  return written;
}
