// Server package for Ask → slice → Layout (DESIGN.md section A). Registers through the frozen seams only:
// registerHttpPackage (one route to keep an Ask proposal, one read route for surface frames, four feature ops),
// registerPromptHook for the ask and layout stages, and the core ready check and render extension.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  OUTCOMES, absentSentence, activeAdditions, addAskProposal, answerTargetSupport, compareTargets, describeOutcome,
  firstUseEstablished, keepAskProposal, measureSurface, registerCapabilitiesCore, registerSurfaceKit,
  setSurfaceContent, surfaceContent, unregisterCapabilitiesCore,
} from '../core/capabilities.js';
import { Refused, askProposals, effects, recordFingerprint, sliceNumber, surfaceInstances } from '../core/record.js';
import { deviceName, featureTargets } from '../core/targets.js';
import { resolveKitByKind } from './component-kits.js';
import { registerHttpPackage, unregisterHttpPackage } from './http.js';
import { registerExportHook, unregisterExportHook } from './pipeline.js';
import { registerPromptHook, unregisterPromptHook } from './prompt.js';
import { listFeatures, readRecord, recordRevision } from './store.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SURFACE_DIR = path.join(ROOT, 'kits', 'surfaces');
const JOB_ID = /^[a-f0-9]{6,40}$/;

/** The built-in surface kits, registered for pure measuring. */
export function loadBuiltInSurfaceKits() {
  const kits = [];
  for (const file of fs.readdirSync(SURFACE_DIR).filter((f) => f.endsWith('.json') && f !== 'schema.json')) {
    try {
      const kit = JSON.parse(fs.readFileSync(path.join(SURFACE_DIR, file), 'utf8'));
      if (kit?.id && Array.isArray(kit.forms)) { registerSurfaceKit(kit); kits.push(kit); }
    } catch { /* a broken built-in is reported by the kit checks, not here */ }
  }
  return kits;
}

/** Capability keys a handed-off feature of this project already shipped: accepted evidence of first use. */
export function shippedCapabilityKeys(dir, exceptFeature) {
  const keys = [];
  for (const { id } of listFeatures(dir)) {
    if (id === exceptFeature) continue;
    try {
      const record = readRecord(dir, id);
      if (!record.handoff?.accepted && !record.handoff?.released) continue;
      for (const addition of activeAdditions(record)) keys.push(addition.proposal.key);
    } catch { /* an unreadable feature proves nothing */ }
  }
  return keys;
}

/** The surface kit for one instance: trial, frozen pin, approved overlay, then built-in. Null when none. */
function resolveSurface(project, instance, record) {
  if (!instance.kitId) return null;
  try {
    const found = resolveKitByKind(project, 'surfaces', instance.kitId, record);
    return found?.kit ? found : null;
  } catch {
    return null;
  }
}

/** Exact kit geometry for ready checks, keyed by the logical kit on each surface instance. */
export function surfaceKitsFor(project, record) {
  const ids = new Set(surfaceInstances(record).map((instance) => instance.kitId).filter(Boolean));
  return Object.fromEntries([...ids].map((id) => [id, resolveSurface(project, { kitId: id }, record)?.kit ?? null]));
}

/** What the Layout board draws for the surfaces of a feature: kits by id, and a measured report per frame. */
export function surfaceProjection(project, record) {
  const active = new Map(activeAdditions(record, project.settings).map((a) => [a.decision.id, a]));
  const kits = {};
  const frames = [];
  for (const s of surfaceInstances(record)) {
    const a = active.get(s.subjectId);
    if (!a) continue;
    const found = resolveSurface(project, s, record);
    if (found) {
      kits[found.id] = { id: found.id, digest: found.digest, status: found.status, draft: Boolean(found.draft), trial: Boolean(found.trial), kit: found.kit };
    }
    const row = a.rows.find((r) => r.target === s.target);
    const measured = found ? measureSurface(found.kit, s.form, { content: surfaceContent(record, s), actions: row?.limits?.actions ?? [] }) : { ok: false, missing: true, issues: [{ kind: 'frame', text: `${deviceName(s.target)} has no surface kit for "${s.form}"` }] };
    frames.push({ id: s.id, subjectId: s.subjectId, target: s.target, form: s.form, kitId: found?.id ?? s.kitId, measured });
  }
  return { kits, frames };
}

/** Targets an addition leaves empty on purpose, with the sentence the spec carries for each. */
export function absentTargets(project, record) {
  const absent = [];
  for (const a of activeAdditions(record, project.settings)) {
    for (const r of a.rows) if (r.support === 'none') absent.push({ subjectId: a.decision.id, target: r.target, device: r.device, sentence: absentSentence(a.proposal, r) });
  }
  return absent;
}

/** Export: out/surfaces.json with each frame's measured report and each absent target. Pictures stay with the integration pass. */
export async function surfacesExportHook({ record, project, out, writeJson }) {
  if (!activeAdditions(record, project.settings).length) return;
  const { kits, frames } = surfaceProjection(project, record);
  writeJson(path.join(out, 'surfaces.json'), {
    kits: Object.fromEntries(Object.entries(kits).map(([id, k]) => [id, { id, digest: k.digest ?? null, status: k.status ?? null, draft: k.draft }])),
    frames, absent: absentTargets(project, record),
  });
}

function keepRoute({ person, params, body }, helpers) {
  const { dir, p, f, project, record } = helpers.about({ params });
  const jobId = body?.job;
  if (typeof jobId !== 'string' || !JOB_ID.test(jobId)) throw helpers.bad('Name the Ask run as "job".');
  const job = helpers.jobs.get(jobId);
  if (!job) throw helpers.missing('The server no longer has this run. Ask again.');
  if (job.kind !== 'ask' || job.project !== p || job.feature !== f) throw helpers.bad('That run is not an Ask about this feature.');
  if (person.role !== 'owner' && job.by !== person.id) throw new helpers.HttpError(403, 'You can keep only the answers you asked for.');
  if (job.state !== 'done' || !job.result?.proposal) throw helpers.conflict('That answer has no addition to keep.');
  const question = typeof body.question === 'string' ? body.question : '';
  const who = { ...helpers.actor(person.name, person.seat ?? 'product'), ...(person.identity ? { identity: person.identity } : {}) };
  let kept;
  try {
    kept = keepAskProposal(record, job.result.proposal, {
      job: job.id, question, answer: job.result.answer, footing: job.result.footing, sources: job.result.sources, featureId: f,
    }, who, project.settings);
  } catch (error) {
    if (error instanceof Refused) throw helpers.conflict(error.message);
    throw error;
  }
  if (kept.created) {
    kept.record = helpers.saveRecord(dir, kept.record, kept.log, { base: recordRevision(record) });
    helpers.announce(dir, p, f, person.name);
  }
  return { proposal: kept.proposal, created: kept.created, record: kept.record, fingerprint: recordFingerprint(kept.record) };
}

function surfacesRoute({ params }, helpers) {
  const { project, record } = helpers.about({ params });
  return surfaceProjection(project, record);
}

/** Feature ops, run by the existing `POST F/op` with its seat, base and request checks. */
export const capabilityOperations = [
  {
    name: 'addAskProposal',
    args: ['string', 'string|null?'],
    lead: 'product',
    run: (record, [id, base], who, settings, _log, ctx) => {
      const proposal = askProposals(record).find((x) => x.id === id);
      const shipped = ctx?.dir && proposal ? shippedCapabilityKeys(ctx.dir, ctx.featureId) : [];
      const established = proposal ? firstUseEstablished(proposal, settings, shipped) : false;
      return addAskProposal(record, id, who, settings, { established, base: base ?? undefined });
    },
  },
  { name: 'describeOutcome', args: ['string', 'string', 'object'], lead: 'product', run: (record, [id, outcome, input], who) => describeOutcome(record, id, outcome, input, who) },
  { name: 'answerTargetSupport', args: ['string', 'string', 'object'], lead: 'engineering', run: (record, [id, target, input], who, settings) => answerTargetSupport(record, id, target, input, who, settings) },
  { name: 'setSurfaceContent', args: ['string', 'object'], lead: 'product', run: (record, [id, content], who) => setSurfaceContent(record, id, content, who) },
];

export const capabilitiesHttpPackage = {
  name: 'capabilities',
  routes: [
    // Visitors may keep their own answer: it is the record of an Ask they were allowed to make, and starts no job.
    { method: 'POST', path: '/api/projects/:p/features/:f/ask-proposals', action: 'ask', handler: keepRoute },
    { method: 'GET', path: '/api/projects/:p/features/:f/surfaces', action: 'read', handler: surfacesRoute },
  ],
  operations: capabilityOperations,
};

// ---------- prompts ----------

/** Ask: the surface kits a proposal may reference, and the proposal it may return. */
export function askPromptHook({ project, record, block }) {
  const kits = loadBuiltInSurfaceKits().map((k) => ({ id: k.id, platform: k.platform, min_os: k.min_os, forms: k.forms.map((f) => f.id) }));
  // Only the devices this feature ships to: a proposal names no target the feature left out.
  const shipped = record ? featureTargets(record, project.settings ?? {}, effects) : project.settings?.targets ?? [];
  const targets = shipped.map((t) => ({ id: t.id, min_os: t.min_os ?? null }));
  return block('Surface kits and targets for a proposal', JSON.stringify({ targets, surfaceKits: kits, outcomes: OUTCOMES.map((o) => o.id) }));
}

/** Layout: each addition in slice 1, its outcomes, absent targets and surface frames, so screens can be linked. */
export function layoutPromptHook({ project, record, block }) {
  const active = activeAdditions(record, project.settings);
  if (!active.length) return null;
  const value = active.map((a) => ({
    decision: a.decision.id,
    title: a.decision.title,
    targets: compareTargets(a.proposal, record, project.settings).map((r) => ({ target: r.target, support: r.support, gated: r.gated })),
    outcomes: a.coverage.map((c) => ({ id: c.id, outcome: c.outcome, given: c.given, when: c.when, then: c.then || null, na: c.na?.reason ?? null, targets: c.targets })),
    surfaces: surfaceInstances(record).filter((s) => s.subjectId === a.decision.id).map((s) => ({ target: s.target, kit: s.kitId, form: s.form })),
  }));
  return block(`Additions from Ask in slice ${sliceNumber(record)}`, JSON.stringify(value));
}

let registered = false;

/** Registers everything once. The integration pass calls this at server start. */
export function registerCapabilitiesServer() {
  if (registered) return;
  registered = true;
  loadBuiltInSurfaceKits();
  registerCapabilitiesCore();
  registerHttpPackage(capabilitiesHttpPackage);
  registerPromptHook('ask', 'capabilities', askPromptHook);
  registerPromptHook('layout', 'capabilities', layoutPromptHook);
  registerExportHook('capabilities', surfacesExportHook);
}

export function unregisterCapabilitiesServer() {
  registered = false;
  unregisterCapabilitiesCore();
  unregisterHttpPackage('capabilities');
  unregisterPromptHook('ask', 'capabilities');
  unregisterPromptHook('layout', 'capabilities');
  unregisterExportHook('capabilities');
}
