// One scenario on the server: the build-gap routes, the "Use full feature path" operation, and the prompt
// blocks that tell the decisions and plan stages a record is single. Registered through the Wave 1 seams;
// see docs/design/remaining-gaps/wiring/small-changes.md for the startup lines.

import * as R from '../core/record.js';
import {
  GAP_CAUSES, gapCause, gapChildBody, gapChildView, gapRequest, holdingGapIds, isGapChildOf, isSingle, registerSingleSliceCore,
  singleShape, unregisterSingleSliceCore, useFullPath,
} from '../core/single-slice.js';
import { engineeringRefsForOrder } from '../core/engineering-refs.js';
import { featureTargetIds } from '../core/targets.js';
import { collectAcceptedProfileRecords, engineeringRefLines } from './engineering-refs.js';
import { createFeature } from './pipeline.js';
import { registerHttpPackage, unregisterHttpPackage } from './http.js';
import { registerPromptHook, unregisterPromptHook } from './prompt.js';
import { assertBase, listFeatures, recordRevision } from './store.js';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The one-scenario children of a parent feature, as the order inspector lists them. */
export function gapChildren(dir, featureId, readRecord) {
  const out = [];
  for (const { id } of listFeatures(dir)) {
    if (id === featureId) continue;
    let child;
    try { child = readRecord(dir, id); } catch { continue; }
    if (isGapChildOf(child, featureId)) out.push(gapChildView(child));
  }
  return out;
}

const NOT_A_SLICE = {
  differs: 'A build that differs from its scenario is a bug. Copy the bug report into your tracker. Nothing new is opened.',
  choice: 'To change an existing choice, reopen it in Decide and propose a version. Nothing new is opened.',
};

async function openGap({ person, params, body }, helpers) {
  helpers.requireOwner(person, 'Only the person running Playout opens a new decision. Leave a comment on the work order instead.');
  if (!isObject(body)) throw helpers.bad('Send { cause, order, state }.');
  const cause = gapCause(body.cause);
  if (!cause) throw helpers.bad(`"cause" is one of: ${GAP_CAUSES.map((c) => c.id).join(', ')}.`);
  if (!cause.creates) throw helpers.bad(NOT_A_SLICE[cause.id]);
  const dir = helpers.projectDirOf(params.p);
  const project = helpers.projectOf(dir);
  const featureId = helpers.featureOf(dir, params.f);
  const parent = helpers.readRecord(dir, featureId);
  // Holding the order changes the parent record: that names the revision it was based on (section 6).
  if (body?.blocks === true) assertBase(body.base, recordRevision(parent), { record: parent, revision: recordRevision(parent) });
  if (!parent.handoff?.released && !parent.handoff?.accepted) {
    throw helpers.conflict('You can open a gap after the work order is released.');
  }
  if (typeof body.order !== 'string' || typeof body.state !== 'string') throw helpers.bad('"order" and "state" are text.');
  let request;
  try {
    request = gapRequest(parent, body.order, { state: body.state, blocks: body.blocks === true });
  } catch (error) {
    if (error instanceof R.Refused) throw helpers.bad(error.message);
    throw error;
  }
  // The request id comes from the gap itself, so a second report of the same gap replays the first.
  const payload = { op: 'openGap', feature: parent.id, order: request.order, key: request.requestId };
  const check = helpers.checkBaseAndRequest({ dir, scope: 'project', requestId: request.requestId, payload });
  if (check.duplicate) return check.response;

  // The gap ships where its parent ships: a web-only feature's gap is web only too.
  const parentTargets = featureTargetIds(parent, project?.settings ?? {}, R.effects);
  // It works from the profile revision the parent release pinned, so later profile changes leave its evidence alone (PL-019).
  const profileRef = R.profileReference(parent);
  // Its engineering context is the parent's too: the released references for the order and the accepted records (PL-076).
  const order = R.planOrders(parent).find((o) => o.id === request.order);
  const engineeringContext = {
    refs: engineeringRefLines(engineeringRefsForOrder(parent, order), parent, project),
    records: collectAcceptedProfileRecords(project, parent),
  };
  const childBody = {
    ...gapChildBody(parent, request.order, request.state),
    ...(parentTargets.length ? { targets: parentTargets } : {}),
    ...(profileRef ? { profileRef } : {}),
    engineeringContext,
  };
  let child;
  let existed = false;
  try {
    child = await createFeature(dir, { ...childBody, who: { by: person.name, seat: person.seat } });
  } catch (error) {
    // The canonical id is taken: the same gap was opened already (say, before the receipt was written).
    if (!/exists already/.test(String(error?.message))) throw error;
    child = helpers.readRecord(dir, childBody.id);
    if (!isGapChildOf(child, parent.id, request.order)) throw helpers.conflict('Another feature already uses that name. Rename the state and try again.');
    existed = true;
  }

  // Hold the originating order only when this gap blocks it. Everything else keeps its state.
  let held = false;
  if (request.blocks) {
    const now = helpers.readRecord(dir, featureId);
    const was = now.orders?.[request.order];
    const gaps = holdingGapIds(was);
    held = gaps.includes(child.id);
    // A held order (by hand, or by another gap) takes this gap into its hold too (PL-073).
    if (!held && !['done', 'question'].includes(was?.state)) {
      const who = helpers.actor(person.name, person.seat);
      const { record, log } = R.setOrderState(now, request.order, 'held', who);
      // Name the gaps that hold it: the order offers its release once every one is released (PL-018).
      const entry = record.orders[request.order];
      if (was?.state === 'held' && was.by) entry.by = was.by;
      entry.heldByGaps = [...gaps, child.id];
      log.args.gap = child.id;
      helpers.saveRecord(dir, record, log, { base: body.base });
      helpers.announce(dir, params.p, featureId, person.name);
      held = true;
    }
  }

  const response = {
    record: child,
    fingerprint: R.recordFingerprint(child),
    child: gapChildView(child),
    parent: { feature: parent.id, order: request.order, held },
    ...(existed ? { existed: true } : {}),
  };
  helpers.saveRequestReceipt(dir, 'project', {
    requestId: request.requestId,
    payloadHash: check.payloadHash,
    op: 'openGap',
    by: person.name,
    seat: person.seat,
    at: child.created,
    version: response.fingerprint,
    response,
  });
  helpers.announce(dir, params.p, child.id, person.name);
  return response;
}

function listGaps({ params }, helpers) {
  const dir = helpers.projectDirOf(params.p);
  helpers.projectOf(dir);
  const featureId = helpers.featureOf(dir, params.f);
  const record = helpers.readRecord(dir, featureId);
  return {
    feature: featureId,
    mode: R.briefMode(record),
    origin: R.briefOrigin(record),
    single: isSingle(record) ? singleShape(record) : null,
    children: gapChildren(dir, featureId, helpers.readRecord),
  };
}

/** HTTP package descriptor for registerHttpPackage() or startServer({ deps: { packages: [...] } }). */
export const smallChangesHttpPackage = {
  name: 'small-changes',
  routes: [
    { method: 'GET', path: '/api/projects/:p/features/:f/gaps', action: 'read', priority: 'before', handler: listGaps },
    // Not in the visitor PERMISSIONS list, so it is owner-only at the router as well as in the handler.
    { method: 'POST', path: '/api/projects/:p/features/:f/gaps', action: 'gap.open', priority: 'before', handler: openGap },
  ],
  operations: [
    {
      name: 'useFullPath',
      args: ['string?'],
      lead: 'product',
      run: (record, [why], who) => useFullPath(record, who, why ?? ''),
    },
  ],
};

// ---------- prompts ----------

/** Tells the decisions stage that this record is one scenario. */
export function singleDecisionsPromptHook({ record, block }) {
  if (!isSingle(record)) return null;
  const origin = R.briefOrigin(record);
  return block('One scenario', [
    'This record is one scenario (a fix or a small improvement). Write exactly one decision, or one settled scenario with a then when nothing is left to decide.',
    'Conventions and prerequisites are settled lines without a then: supporting notes, not scenarios.',
    'No option adds a decision, and nothing waits for a later slice.',
    'If the brief needs more than one scenario, write the one that matters most and say in notes that the rest needs the full feature path.',
    origin ? `It was opened from work order "${origin.order}" of feature "${origin.feature}" (spec version ${origin.version}). That release stays as it is.` : null,
  ].filter(Boolean).join('\n'));
}

/** Tells the plan stage to write one scenario order and no enabling order. */
export function singlePlanPromptHook({ record, block }) {
  if (!isSingle(record)) return null;
  return block('One scenario', [
    'Write exactly one work order, of kind "scenario", for the one scenario. Write no enabling order.',
    'Fold any incidental enabling work into that order: its touches, its done lines and its estimate.',
  ].join('\n'));
}

export function registerSmallChangesServer() {
  registerSingleSliceCore();
  registerHttpPackage(smallChangesHttpPackage);
  registerPromptHook('decisions', 'single-slice', singleDecisionsPromptHook);
  registerPromptHook('plan', 'single-slice', singlePlanPromptHook);
}

export function unregisterSmallChangesServer() {
  unregisterPromptHook('decisions', 'single-slice');
  unregisterPromptHook('plan', 'single-slice');
  unregisterHttpPackage(smallChangesHttpPackage.name);
  unregisterSingleSliceCore();
}
