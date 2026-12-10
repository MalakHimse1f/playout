// Per-feature target selection (SPEC.md 7.12, 7.14, 7.15).
// A feature starts with every target the project ships to and can leave any out, down to one.
// Adding a target the app does not ship to is new work for engineering to price.

import { holds } from './seats.js';
import { DV } from '../../kits/devices/devices.js';
import { BUILD_GROUPS, DUO_SIX_CONFIGS, buildOfTarget, buildsAndConfigurations } from './sizing.js';

export { BUILD_GROUPS, DUO_SIX_CONFIGS, buildOfTarget, buildsAndConfigurations };

/** Platform families and the device kit ids under each, in display order. */
export const PLATFORM_GROUPS = [
  { id: 'ios', name: 'iOS', devices: ['iphone', 'duo'] },
  { id: 'ipados', name: 'iPadOS', devices: ['ipad'] },
  { id: 'android', name: 'Android', devices: ['android-fold'] },
  { id: 'web', name: 'Web', devices: ['web'] },
  { id: 'macos', name: 'macOS', devices: ['mac'] },
  { id: 'windows', name: 'Windows', devices: ['windows'] },
];

const ID = /^[a-z0-9][a-z0-9-]*$/;

export const deviceById = (id) => DV.targets.find((t) => t.id === id) ?? null;

/** Human name of a target id, from the device kit when known. */
export const deviceName = (id) => deviceById(id)?.name ?? id;

/** Platform family for a target id, or Other for a custom target. */
export function platformGroupOf(id) {
  return PLATFORM_GROUPS.find((g) => g.devices.includes(id)) ?? { id: 'other', name: 'Other', devices: [id] };
}

/** Normalized list of project targets: [{ id, states, min_os? }]. */
export function projectTargets(project) {
  return (project?.targets ?? []).map((t) => (typeof t === 'string' ? { id: t, states: [] } : { ...t, states: t.states ?? [] }));
}

/**
 * The target ids this feature ships to, in the project's order.
 * Explicit `record.targets` wins over any `targets` effect; when neither is set, every project target is on.
 */
export function featureTargetIds(record, project, effectsFn) {
  const shipped = projectTargets(project);
  const ids = shipped.map((t) => t.id);
  if (!ids.length) return [];
  if (Array.isArray(record?.targets) && record.targets.length) {
    const kept = ids.filter((id) => record.targets.includes(id));
    if (kept.length) return kept;
  }
  const kept = effectsFn ? effectsFn(record).filter((e) => e.t === 'targets').at(-1)?.keep : null;
  if (Array.isArray(kept) && kept.length) {
    const narrowed = ids.filter((id) => kept.includes(id));
    if (narrowed.length) return narrowed;
  }
  return ids;
}

/**
 * PL-117: a plain note when the feature's own list keeps fact `factId`'s answer about targets from changing them,
 * else null. PL-171: it names only that fact's own answer, so each fact card quotes its own and never another's.
 * ponytail: the feature's own list keeps winning. Applying the answer on top would lock the device switches, so a
 * device left out by the answer could never be switched back on.
 */
export function targetsAnswerNote(record, project, effectsFn, factId) {
  if (!Array.isArray(record?.targets) || !record.targets.length) return null;
  const effect = effectsFn?.(record).filter((e) => e.t === 'targets' && e.source?.kind === 'fact' && e.source.id === factId).at(-1);
  if (!effect) return null;
  const answered = projectTargets(project).map((t) => t.id).filter((id) => effect.keep.includes(id));
  if (!answered.length || answered.join() === featureTargetIds(record, project, effectsFn).join()) return null;
  const fact = (record.stage?.facts?.facts ?? []).find((f) => f.id === effect.source?.id);
  const label = fact?.answers.find((a) => a.id === effect.source.answer)?.label ?? effect.source?.answer;
  return `The answer “${label}” did not change this feature's devices. The devices picked for this feature win.`;
}

/** The project target objects enabled for this feature. */
export function featureTargets(record, project, effectsFn) {
  const active = new Set(featureTargetIds(record, project, effectsFn));
  return projectTargets(project).filter((t) => active.has(t.id));
}

/** Every `{ target, state }` pair enabled for this feature. */
export function featureTargetStates(record, project, effectsFn) {
  return featureTargets(record, project, effectsFn)
    .flatMap((t) => t.states.map((state) => ({ target: t.id, state })));
}

/** Builds and layout configurations enabled for this feature, derived from its targets and device states. */
export function featureBuildSummary(record, project, effectsFn) {
  const active = featureTargets(record, project, effectsFn);
  return buildsAndConfigurations(active.length ? active : projectTargets(project));
}

/** Project targets left out of this feature. */
export function excludedTargets(record, project, effectsFn) {
  const active = new Set(featureTargetIds(record, project, effectsFn));
  return projectTargets(project).filter((t) => !active.has(t.id));
}

/** Device kit targets the project does not ship to yet, grouped with their platform name. */
export function unshippedDevices(project) {
  const shipped = new Set(projectTargets(project).map((t) => t.id));
  return DV.targets
    .filter((d) => !shipped.has(d.id))
    .map((d) => ({ id: d.id, name: d.name, platform: platformGroupOf(d.id).name, states: d.states.length }));
}

/**
 * Groups the project's shipped targets by platform family, preserving project order within each group.
 * Returns [{ id, name, targets: [{ id, name, states, min_os, on, index }] }].
 */
export function groupedFeatureTargets(record, project, effectsFn) {
  const shipped = projectTargets(project);
  const active = new Set(featureTargetIds(record, project, effectsFn));
  const groups = new Map();
  shipped.forEach((t, index) => {
    const g = platformGroupOf(t.id);
    if (!groups.has(g.id)) groups.set(g.id, { id: g.id, name: g.name, targets: [] });
    groups.get(g.id).targets.push({
      id: t.id,
      name: deviceName(t.id),
      states: t.states,
      min_os: t.min_os ?? '',
      on: active.has(t.id),
      index,
    });
  });
  return [...groups.values()];
}

/**
 * Returns `{ record, log }` after choosing which project targets this feature ships to. `starting`: chosen with the
 * brief as the feature is made, by whoever may start one.
 */
export function setTargetsOp(record, targetIds, who, project, { effectsFn, refuse, starting = false }) {
  if (!starting && !holds(who.seat, ['product', 'engineering', 'agent'])) refuse('Leadership reads along and does not change targets.');
  if (record.handoff) refuse('Targets are locked once the slice is handed off.');
  const shipped = projectTargets(project);
  const shippedIds = shipped.map((t) => t.id);
  if (!Array.isArray(targetIds) || !targetIds.length) refuse('A feature needs at least one target.');
  for (const id of targetIds) {
    if (typeof id !== 'string' || !ID.test(id)) refuse(`"${id}" is not a valid target id.`);
    if (!shippedIds.includes(id)) {
      refuse(`"${deviceName(id)}" is not a target this app ships to. Ask engineering to price adding it.`);
    }
  }
  const ordered = shippedIds.filter((id) => targetIds.includes(id));
  if (!ordered.length) refuse('A feature needs at least one target.');
  const before = featureTargetIds(record, project, effectsFn);
  const added = ordered.filter((id) => !before.includes(id));
  const removed = before.filter((id) => !ordered.includes(id));
  const next = structuredClone(record);
  next.targets = ordered;
  if (next.stage?.layout?.studio?.check) delete next.stage.layout.studio.check;
  next.updated = who.at;
  return {
    record: next,
    log: { at: who.at, by: who.by, seat: who.seat, op: 'set-targets', args: { targets: ordered, added, removed }, before },
  };
}

/** Records a request for engineering to price adding a target the app does not ship to. */
export function requestTargetOp(record, targetId, who, project, { refuse }) {
  if (!holds(who.seat, ['product', 'engineering'])) refuse('Leadership reads along and does not request targets.');
  if (record.handoff) refuse('Targets are locked once the slice is handed off.');
  if (typeof targetId !== 'string' || !ID.test(targetId)) refuse(`"${targetId}" is not a valid target id.`);
  const shippedIds = projectTargets(project).map((t) => t.id);
  if (shippedIds.includes(targetId)) refuse(`${deviceName(targetId)} is already a target of this project. Switch it on instead.`);
  const next = structuredClone(record);
  next.targetRequests ??= [];
  if (!next.targetRequests.some((r) => r.target === targetId)) {
    next.targetRequests.push({ target: targetId, by: who.by, at: who.at });
  }
  next.updated = who.at;
  return {
    record: next,
    log: { at: who.at, by: who.by, seat: who.seat, op: 'ask-target', args: { target: targetId } },
  };
}
