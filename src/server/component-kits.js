import { holds } from '../core/seats.js';
import { components, kits as libraryKits } from '../core/library.js';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHECKS, CHECKS_BY_KIND, KIT_ID, KIT_KIND_LIST, kitCheckProblems, kitCheckProblemsByKind, kitDraftStatus, kitFactCounts, kitLimits, resolvePresetSettings } from '../core/kit-checks.js';
import { changedPlaybookParts, checkPartOwnership } from '../core/playbook-policy.js';
import { kitRegions, measureDeviceKit, measureKit, measureSurfaceKit, simulatePresetKit } from './kit-measure.js';
import { HttpError } from './session.js';
import { appendKitDecision, commitKitTrial, commitSettings, kitDecisions, prepareSettingsWrite, safeEvidence } from './settings-log.js';
import { assertBase, listFeatures, readJson, readRecord, readRevisedJson, recordJson, recordRevision, saveRecord, withoutBacklogAnswers, writeCanonical } from './store.js';
import { sanitizer } from './migrate.js';

const shipped = fileURLToPath(new URL('../../kits/components/', import.meta.url));
const SHIPPED_DIRS = {
  components: shipped,
  devices: fileURLToPath(new URL('../../kits/devices/', import.meta.url)),
  surfaces: fileURLToPath(new URL('../../kits/surfaces/', import.meta.url)),
  presets: fileURLToPath(new URL('../../kits/presets/', import.meta.url)),
};
export const TYPED_KINDS = ['devices', 'surfaces', 'presets'];
const kitRoot = '.playout/kits';
const LEGACY_ID = /^\w[\w-]{0,79}$/;
const winDevice = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const reports = new Map();
const CHECK_VERSION = 1;
const maxBytes = 256 * 1024;
const paths = (dir, id) => [path.join(dir, kitRoot, 'components', `${id}.json`), path.join(dir, kitRoot, `${id}.json`)];
const available = (folder) => fs.existsSync(folder) ? fs.readdirSync(folder, { withFileTypes: true }).filter((f) => f.isFile() && f.name.endsWith('.json'))
  .map((f) => f.name.slice(0, -5)).filter((id) => id !== 'schema' && LEGACY_ID.test(id) && !winDevice.test(id)) : [];
const inside = (dir, file) => {
  const rel = path.relative(fs.realpathSync(dir), fs.realpathSync(file));
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
};
const stable = (value) => Array.isArray(value) ? value.map(stable) : value !== null && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])])) : value;
const hash = (value) => createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
const fail = (status, message) => { throw new HttpError(status, message); };
export const kitOwner = (person) => person?.role === 'owner' && holds(person.seat, ['engineering', 'lead']);
export const shippedKit = (id) => Object.hasOwn(libraryKits, id) || available(shipped).includes(id);

export const libraryKitOptions = Object.entries(libraryKits).map(([id, kit]) => ({ id, name: kit.name }));
function builtInLibraryKit(id) {
  if (!Object.hasOwn(libraryKits, id) || id === 'swiftui') return [];
  const { name, source } = libraryKits[id];
  const platform = id === 'compose-material3' ? 'android' : 'web';
  // Library references offer API names and common shapes, not a measured component kit.
  const catalog = components.filter((item) => item.node && item.names[id]).map((item) => ({
    node: item.node, name: item.title, built_with: item.names[id], kind: 'sdk',
  }));
  const kit = { id, name, platform, catalog };
  return [{ id, kit, digest: hash(kit), source, builtIn: true }];
}

function candidates(dir, id) {
  if (!LEGACY_ID.test(id ?? '') || winDevice.test(id) || id === 'schema') return [];
  const builtIn = path.join(shipped, `${id}.json`);
  const files = [...paths(dir, id), builtIn].filter((file) => fs.existsSync(file) && (file === builtIn || inside(dir, file))).flatMap((file) => {
    try {
      if (!fs.statSync(file).isFile() || fs.statSync(file).size > maxBytes) return [];
      const kit = readJson(file);
      if (!Array.isArray(kit?.catalog)) return [];
      const source = file === builtIn ? `kits/components/${id}.json` : path.relative(dir, file).split(path.sep).join('/');
      return [{ id, kit, digest: hash(kit), source, builtIn: file === builtIn, legacy: file !== builtIn && !Object.hasOwn(kit, 'facts') && !Object.hasOwn(kit, 'minimum') && !Object.hasOwn(kit, 'sources') }];
    } catch (error) {
      if (error instanceof SyntaxError) return [];
      throw error;
    }
  });
  return [...files, ...builtInLibraryKit(id)];
}

function revision(project, id, digest) {
  const found = candidates(project.dir, id);
  return digest ? found.find((item) => item.digest === digest) : found.find((item) => item.legacy) ?? found.find((item) => item.builtIn) ?? found[0];
}

const statusOf = (value, decisions) => {
  const review = decisions.findLast((event) => event.kit === value.id && event.digest === value.digest);
  if (value.builtIn) return { status: 'built-in' };
  if (value.legacy) return { status: 'legacy' };
  return { status: review?.op === 'kit-approve' ? 'approved' : 'unreviewed', ...(review ? { review } : {}) };
};

function publicKit(value) {
  return safeEvidence(value.kit);
}

function measureCounts(kit) {
  const counts = kitFactCounts(kit);
  return { counts, draft: counts.estimate > counts.published + counts.derived };
}

export function resolveKit(project, record, { forNew = false } = {}) {
  const pin = record?.kitTrial ?? record?.kitPin;
  const id = pin ? pin.id : project.settings.kit;
  if (id == null) return null;
  const value = revision(project, id, pin?.digest);
  if (!value) fail(409, `Kit “${id}” is missing or its contents changed. Restore the original file or import a new revision for review.`);
  const { status } = statusOf(value, value.builtIn || value.legacy ? [] : kitDecisions(project.dir));
  if (!record?.kitTrial && status === 'unreviewed' && (forNew || !pin)) {
    fail(409, `Kit “${id}” needs a local review before it can be used for new features.`);
  }
  const { draft } = measureCounts(value.kit);
  return { id, digest: value.digest, status, draft: status !== 'legacy' && draft, source: value.source, kit: publicKit(value) };
}

export const kitReference = (resolved) => resolved ? { id: resolved.id, digest: resolved.digest } : { id: null };

export function kitMetadata(resolved) {
  if (!resolved) return null;
  const { kit, ...meta } = resolved;
  return meta.status === 'approved' ? {
    ...meta, platform: kit.platform,
    bindings: Object.fromEntries(kit.catalog.map((entry) => [entry.node, entry.built_with])),
  } : meta;
}

export function resolvedCatalog(resolved) {
  if (!resolved) return [];
  return resolved.kit.catalog.map((entry) => ({
    ...entry, limits: kitLimits(resolved.kit, entry),
    ...(resolved.status === 'built-in' || resolved.status === 'legacy' ? {} : { platform: resolved.kit.platform }),
  }));
}

/** The catalog choices a studio can offer, using locally approved team revisions. */
export function studioCatalog(project, record) {
  const active = resolveKit(project, record);
  const found = active ? [active] : [];
  for (const item of listKits(project, null).kits) {
    if (!['approved', 'built-in'].includes(item.status) || found.some((kit) => kit.digest === item.digest)) continue;
    const value = revision(project, item.id, item.digest);
    if (value) found.push({ ...item, kit: publicKit(value) });
  }
  return found.flatMap(({ kit, id, status }) => {
    if (!kit?.platform) return [];
    return kit.catalog.map((entry) => ({ id: `${id}/${entry.node}`, platform: kit.platform,
      node: entry.node, kind: entry.kind, name: entry.name, builtWith: entry.built_with,
      ...(status === 'approved' ? { approved: true } : {}),
      ...(entry.drawing && status !== 'built-in' && status !== 'legacy' ? { paint: { entry, facts: kit.facts, minimum: kit.minimum } } : {}) }));
  });
}

/** Used by the common settings transaction for PUT, setup apply, CLI writes and history restores. */
export function prepareKitChange(dir, before, after, events) {
  if ((before.kit ?? null) === (after.kit ?? null)) return [];
  const project = { dir, settings: before };
  if (after.kit != null) {
    const next = revision(project, after.kit);
    if (!next || !['approved', 'built-in'].includes(statusOf(next, events).status)) fail(409, 'Approve the exact team revision in Kits before selecting it as the project default.');
  }
  const old = before.kit == null ? null : revision(project, before.kit);
  const pin = old ? kitReference(old) : { id: before.kit ?? null };
  return listFeatures(dir).flatMap(({ id }) => {
    const record = readRecord(dir, id);
    return record.kitPin ? [] : [[`features/${id}/record.json`, recordJson({ ...record, kitPin: pin })]];
  });
}

export function listKits(project, person) {
  const dirs = [shipped, path.join(project.dir, kitRoot, 'components'), path.join(project.dir, kitRoot)];
  const decisions = kitDecisions(project.dir);
  const ids = [...new Set([...libraryKitOptions.map(({ id }) => id), ...dirs.flatMap(available)])];
  return {
    active: project.settings.kit ?? null, canApprove: Boolean(kitOwner(person)), canEdit: person?.role === 'owner',
    kits: ids.flatMap((id) => {
      const value = revision(project, id);
      if (!value) return [];
      const { status } = statusOf(value, decisions);
      return [{ id, name: publicKit(value).name ?? id, digest: value.digest, source: value.source, status }];
    }),
    features: person?.role === 'owner' ? listFeatures(project.dir).map(({ id, title }) => {
      const record = readRecord(project.dir, id);
      return { id, title, trial: record.kitTrial, eligible: !record.handoff, invalidate: Object.keys(record.stage).length > 0, revision: recordRevision(record) };
    }) : [],
  };
}

const platformsRead = new WeakMap();

/**
 * The platform of each kit the project can see, by kit id: the source an interview's components name. Older
 * interviews named the kit by its name, so a name finds a platform too, unless kits of different platforms share it.
 * Read once per project object: each stage run works from its own (runStage, runBuild).
 */
export function kitPlatforms(project) {
  if (platformsRead.has(project)) return platformsRead.get(project);
  const byId = new Map(), byName = new Map();
  for (const { id, name, digest } of listKits(project, null).kits) {
    const platform = revision(project, id, digest)?.kit.platform;
    if (!platform) continue;
    byId.set(id, platform);
    byName.set(name, byName.has(name) && byName.get(name) !== platform ? null : platform);
  }
  const found = { get: (source) => byId.get(source) ?? byName.get(source) ?? undefined };
  platformsRead.set(project, found);
  return found;
}

function reportFor(value, settings, browserCheck, retry) {
  const regions = kitRegions(value.kit, settings);
  const key = hash([CHECK_VERSION, value.digest, regions]);
  if (retry) reports.delete(key);
  if (reports.has(key)) return reports.get(key);
  const promise = (async () => {
    const problems = kitCheckProblems(value.kit, regions);
    let unavailable = false, fixtures = 0;
    if (value.id !== value.kit.id) problems[0].push('The revision ID must match its filename.');
    if (!regions.length) problems[0].push('There are no applicable states in the device kit.');
    if (JSON.stringify(value.kit) !== JSON.stringify(publicKit(value))) problems[1].push('Remove private values from the kit before review.');
    if (problems.slice(0, 4).some((group) => group.length)) problems[4].push('Fix the schema and drawing findings before measuring.');
    else {
      try {
        const result = await browserCheck(value.kit, regions);
        fixtures = result.fixtures;
        problems[2].push(...result.style);
        problems[3].push(...result.moves);
        problems[4].push(...result.sizing);
      } catch {
        unavailable = true;
        problems[4].push('Chrome could not measure this kit. Check the local browser and retry.');
      }
    }
    const states = value.kit.catalog.reduce((n, part) => n + (Array.isArray(part?.drawing?.states) ? part.drawing.states.length : 0), 0);
    const details = [
      `${value.kit.catalog.length} parts, ${states} drawn states and ${regions.length} device regions.`,
      'Quantities point to published evidence, checked arithmetic or an observation.',
      'Thumbnails use the shared drawing primitives and legibility floor.',
      value.kit.catalog.every((part) => part?.motion === 'static') ? 'Static' : 'The browser sampled transition endpoints and intermediate boxes.',
      `${fixtures} fixtures measured with the declared sizes and platform minima.`,
    ];
    return {
      ok: problems.every((group) => group.length === 0), unavailable, fixtures,
      checks: CHECKS.map((name, i) => ({ name, ok: !problems[i].length, detail: details[i], problems: problems[i].slice(0, 30) })),
    };
  })();
  if (reports.size >= 60) reports.delete(reports.keys().next().value);
  reports.set(key, promise);
  promise.catch(() => { if (reports.get(key) === promise) reports.delete(key); });
  return promise;
}

export async function readKitRevision(project, id, { retry = false, browserCheck = measureKit } = {}) {
  const value = revision(project, id);
  if (!value) fail(404, 'There is no kit revision at that ID.');
  const status = statusOf(value, value.legacy || value.builtIn ? [] : kitDecisions(project.dir));
  const kit = publicKit(value);
  const report = value.legacy || (value.builtIn && id !== 'swiftui') ? null : await reportFor(value, project.settings, browserCheck, retry);
  return { id, digest: value.digest, source: value.source, kit, ...status, ...measureCounts(kit), report };
}

export const checkCandidate = (project, kit, { browserCheck = measureKit } = {}) =>
  reportFor({ id: kit.id, kit, digest: hash(kit) }, project.settings, browserCheck, false);

/**
 * A kit revision is a canonical file, shared through the repository: one whose generated fields (paths, URLs,
 * commands) name this Mac's folders or carry a secret is refused, so its digest is always the digest of what is kept.
 */
function assertPortable(project, kit) {
  if (JSON.stringify(sanitizer(project.dir)(kit)) !== JSON.stringify(kit)) fail(400, 'The kit names a path on this Mac or a secret. Leave those out, or give a path inside the project.');
}

export function storeRevision(project, kit) {
  const id = kit?.id;
  if (typeof id !== 'string' || !KIT_ID.test(id) || winDevice.test(id) || id === 'schema' || kit.v !== 1 || !Array.isArray(kit.catalog)
    || !Object.hasOwn(kit, 'facts') || !kit.catalog.length || kit.catalog.length > 50) fail(400, 'Supply a versioned kit with a slug-safe revision ID, facts and a catalog.');
  const text = JSON.stringify(kit);
  if (Buffer.byteLength(text) > maxBytes || text !== JSON.stringify(safeEvidence(kit))) fail(400, 'The kit must be under 256 KB and contain no credentials.');
  assertPortable(project, kit);
  if (available(shipped).some((name) => name.toLowerCase() === id.toLowerCase())) fail(409, 'That ID is reserved for a shipped kit.');
  const old = candidates(project.dir, id)[0];
  if (old?.digest === hash(kit)) return id;
  const [file, legacy] = paths(project.dir, id);
  if (fs.existsSync(file) || fs.existsSync(legacy)) fail(409, 'That revision already exists. Give the edited kit a new revision ID.');
  for (const folder of ['.playout', kitRoot, `${kitRoot}/components`]) {
    const full = path.join(project.dir, folder);
    if (fs.existsSync(full) && !inside(project.dir, full)) fail(400, 'The project kit folder must stay inside the project.');
  }
  // A new canonical file, inside the project's lock: refused if one appeared meanwhile (base null: none was there).
  writeCanonical(project.dir, file, `${JSON.stringify(kit, null, 2)}\n`, { base: null });
  return id;
}

export function checkReviewedDigest(project, id, digest) {
  const value = revision(project, id);
  if (!value || typeof digest !== 'string' || value.digest !== digest) fail(409, 'This kit changed. Open the latest revision and compare it again.');
  if (value.builtIn || value.legacy) fail(409, 'Import a full team revision before starting review or trial.');
  return statusOf(value, kitDecisions(project.dir));
}

export function reviewKit(project, id, digest, op, who, note) {
  const status = checkReviewedDigest(project, id, digest);
  if (status.status === 'approved') {
    if (op === 'kit-approve') return status.review;
    fail(409, 'This revision is approved. Request changes by creating a new revision.');
  }
  return appendKitDecision(project.dir, { op, kit: id, digest, who, note });
}

export function trialKit(project, featureId, id, digest, { end, confirm, who, base }) {
  const record = readRecord(project.dir, featureId);
  // A trial clears the feature's stages: it is based on the record the person read, like every edit (section 6).
  assertBase(base, recordRevision(record), { record, revision: recordRevision(record) });
  if (end) {
    if (record.kitTrial?.id !== id || record.kitTrial.digest !== digest) fail(409, 'That feature has no trial of this revision.');
  } else {
    if (checkReviewedDigest(project, id, digest).status !== 'unreviewed') fail(409, 'Use an unreviewed revision for a trial.');
    if (record.kitTrial || listFeatures(project.dir).some(({ id: other }) => readRecord(project.dir, other).kitTrial?.id === id)) {
      fail(409, 'End the existing trial before starting another.');
    }
  }
  if (record.handoff) fail(409, 'A handed-off feature cannot change its component kit.');
  if (Object.keys(record.stage).length && !confirm) fail(409, 'Confirm regeneration before changing the kit on this feature.');
  const pin = record.kitPin ?? kitReference(resolveKit(project, record));
  const { stage, facts, choices, slice, thin, prices, signoffs, extra, orders, layoutFor, kitWork, kitGround, kitTrial, ...kept } = record;
  const next = {
    ...kept, kitPin: pin, ...(end ? {} : { kitTrial: { id, digest } }), updated: who.at,
    stage: {}, facts: {}, choices: {}, slice: {}, thin: {}, prices: {}, signoffs: [], extra: { decisions: [], options: {} }, orders: {},
  };
  commitKitTrial(project.dir, next, {
    ...who, op: end ? 'kit-trial-end' : 'kit-trial-start', args: { kit: { id, digest }, pin },
    before: { stage, facts, choices, slice, thin, prices, signoffs, extra, orders, layoutFor, kitWork, kitGround },
  }, { base });
  return next;
}

// ---------- multi-kind kits: devices, surfaces, presets (SPEC 8.4, DESIGN.md F) ----------

const kindKey = (kind, id) => (kind === 'components' ? id : `${kind}:${id}`);
const logicalKeyOf = (kind, kit) => (kind === 'presets' ? kit?.preset : kit?.target) ?? kit?.id;
const isTypedKind = (kind) => TYPED_KINDS.includes(kind);

function assertKind(kind) {
  if (!KIT_KIND_LIST.includes(kind)) fail(400, `Kit kind must be one of: ${KIT_KIND_LIST.join(', ')}.`);
}

function typedCandidates(dir, kind, id) {
  if (!isTypedKind(kind) || !KIT_ID.test(id ?? '') || winDevice.test(id) || id === 'schema') return [];
  const teamFile = path.join(dir, kitRoot, kind, `${id}.json`);
  const builtIn = path.join(SHIPPED_DIRS[kind], `${id}.json`);
  return [teamFile, builtIn].filter((file) => fs.existsSync(file) && (file === builtIn || inside(dir, file))).flatMap((file) => {
    try {
      const info = fs.statSync(file);
      if (!info.isFile() || info.size > maxBytes) return [];
      const kit = readJson(file);
      if (!kit || typeof kit !== 'object' || Array.isArray(kit)) return [];
      const source = file === builtIn ? `kits/${kind}/${id}.json` : path.relative(dir, file).split(path.sep).join('/');
      return [{ kind, id, kit, digest: hash(kit), source, builtIn: file === builtIn }];
    } catch (error) {
      if (error instanceof SyntaxError) return [];
      throw error;
    }
  });
}

function typedRevision(project, kind, id, digest) {
  const found = typedCandidates(project.dir, kind, id);
  return digest ? found.find((item) => item.digest === digest) : found.find((item) => item.builtIn) ?? found[0];
}

function typedStatusOf(value, decisions) {
  if (value.builtIn) return { status: 'built-in' };
  const key = kindKey(value.kind, value.id);
  const review = decisions.findLast((event) => event.kit === key && event.digest === value.digest);
  return { status: review?.op === 'kit-approve' ? 'approved' : 'unreviewed', ...(review ? { review } : {}) };
}

/** Lists built-in kits for a given kind (used by GET /api/kits and reference comparisons). */
export function listBuiltInKits(kind) {
  if (!isTypedKind(kind)) return [];
  const folder = SHIPPED_DIRS[kind];
  return available(folder).flatMap((id) => {
    try {
      const kit = readJson(path.join(folder, `${id}.json`));
      const digest = hash(kit);
      if (kind === 'devices') {
        return [{ id: kit.target ?? id, revisionId: id, name: kit.name, platform: kit.platform, group: kit.group, kind: kit.kind, unit: kit.unit, digest, states: (kit.states ?? []).map((s) => ({ id: s.id, label: s.label })) }];
      }
      if (kind === 'surfaces') {
        return [{ id: kit.target ?? id, revisionId: id, name: kit.name, platform: kit.platform, parentHost: kit.parentHost, unit: kit.unit, digest, forms: (kit.forms ?? []).map((f) => ({ id: f.id, name: f.name, family: f.family })) }];
      }
      return [{ id: kit.preset ?? id, revisionId: id, name: kit.name, unit: kit.unit, allowance: kit.facts?.[kit.allowance?.n]?.v ?? null, summary: kit.summary ?? '', digest }];
    } catch {
      return [];
    }
  });
}

function referenceForTyped(project, kind, kit) {
  const folder = SHIPPED_DIRS[kind];
  const logical = logicalKeyOf(kind, kit);
  const preferred = [
    logical,
    kind === 'devices' ? (kit?.kind === 'fold' ? 'duo' : kit?.kind === 'win' ? 'web' : 'iphone') : null,
    kind === 'surfaces' ? (kit?.forms?.some((f) => f.family === 'live-activity') ? 'ios-live-activities' : 'ios-widgets') : null,
    kind === 'presets' ? 'sprint' : null,
  ].filter(Boolean);
  for (const id of preferred) {
    const found = typedCandidates(project.dir, kind, id).find((item) => item.builtIn);
    if (found) return { id: found.id, digest: found.digest, kit: publicKit(found) };
  }
  const first = available(folder)[0];
  if (!first) return null;
  const found = typedCandidates(project.dir, kind, first).find((item) => item.builtIn);
  return found ? { id: found.id, digest: found.digest, kit: publicKit(found) } : null;
}

/** Finds draft (non-handed-off) features whose pinned digest differs from an active overlay. */
export function staleDraftsForKind(project, kind) {
  const overlays = project.settings?.kitOverlays?.[kind] ?? {};
  const stale = [];
  for (const { id, title } of listFeatures(project.dir)) {
    const record = readRecord(project.dir, id);
    if (record.handoff) continue;
    const pin = record.kitPins?.[kind];
    const pins = pin?.byTarget ?? (pin ? { [pin.target ?? pin.id]: pin } : {});
    for (const [target, pinned] of Object.entries(pins)) {
      const active = overlays[target];
      if (pinned.digest && active?.digest && active.digest !== pinned.digest) {
        stale.push({ featureId: id, title, target, pinnedId: pinned.id, pinnedDigest: pinned.digest, currentId: active.id, currentDigest: active.digest });
      }
    }
  }
  return stale;
}

/** Resolves the effective kit for a logical target/preset, respecting active trial, feature pin, approved overlay, or built-in. */
export function resolveKitByKind(project, kind, logicalKey, record = null) {
  if (kind === 'components') return resolveKit(project, record);
  assertKind(kind);
  const trial = record?.kitTrials?.[kind];
  if (trial && (!logicalKey || trial.target === logicalKey || trial.id === logicalKey)) {
    const found = typedRevision(project, kind, trial.id, trial.digest);
    if (!found) fail(409, `Trial ${kind.slice(0, -1)} kit "${trial.id}" is missing or changed.`);
    const { draft } = kitDraftStatus(found.kit);
    return { kind, id: found.id, target: logicalKeyOf(kind, found.kit), digest: found.digest, status: 'unreviewed', trial: true, draft, source: found.source, kit: publicKit(found) };
  }
  const pin = record?.handoff?.snapshot?.kits?.[kind] ?? record?.kitPins?.[kind];
  const frozenPin = pin?.byTarget?.[logicalKey] ?? pin;
  if (frozenPin && (!logicalKey || frozenPin.target === logicalKey || frozenPin.id === logicalKey)) {
    const found = typedRevision(project, kind, frozenPin.id, frozenPin.digest);
    if (found) {
      const { status } = typedStatusOf(found, found.builtIn ? [] : kitDecisions(project.dir));
      const { draft } = kitDraftStatus(found.kit);
      return { kind, id: found.id, target: logicalKeyOf(kind, found.kit), digest: found.digest, status, trial: false, draft: !found.builtIn && draft, source: found.source, kit: publicKit(found) };
    }
  }
  const overlay = logicalKey && !record?.handoff ? project.settings?.kitOverlays?.[kind]?.[logicalKey] : null;
  if (overlay) {
    const found = typedRevision(project, kind, overlay.id, overlay.digest);
    if (found) {
      const { status } = typedStatusOf(found, kitDecisions(project.dir));
      if (status === 'approved') {
        const { draft } = kitDraftStatus(found.kit);
        return { kind, id: found.id, target: logicalKeyOf(kind, found.kit), digest: found.digest, status, overlay: true, trial: false, draft, source: found.source, kit: publicKit(found) };
      }
    }
  }
  if (!logicalKey) return null;
  const builtIn = typedRevision(project, kind, logicalKey);
  if (!builtIn) return null;
  const { draft } = kitDraftStatus(builtIn.kit);
  return { kind, id: builtIn.id, target: logicalKeyOf(kind, builtIn.kit), digest: builtIn.digest, status: 'built-in', trial: false, draft: false, source: builtIn.source, kit: publicKit(builtIn) };
}

/** Snapshot reviewed kit choices by logical target, including the active rule preset. */
export function projectKitPins(project, record) {
  const pins = {};
  for (const kind of ['devices', 'surfaces', 'presets']) {
    const byTarget = {};
    for (const target of Object.keys(project.settings.kitOverlays?.[kind] ?? {})) {
      if (target === 'active') continue;
      const resolved = resolveKitByKind(project, kind, target, record);
      if (resolved && resolved.status !== 'built-in') byTarget[target] = { id: resolved.id, target, digest: resolved.digest };
    }
    const active = kind === 'presets' ? byTarget[project.settings.kitOverlays?.presets?.active?.preset] : null;
    const first = active ?? Object.values(byTarget)[0];
    if (first) pins[kind] = { ...first, byTarget };
  }
  return pins;
}

/** Non-built-in device geometry to use for settings, Layout, checks, and exports. */
export function deviceKitsFor(project, record) {
  const ids = new Set([
    ...(project.settings.targets ?? []).map((target) => target.id ?? target),
    ...Object.keys(project.settings.kitOverlays?.devices ?? {}),
    ...Object.keys(record?.kitPins?.devices?.byTarget ?? {}),
    ...Object.keys(record?.handoff?.snapshot?.kits?.devices?.byTarget ?? {}),
    record?.kitTrials?.devices?.target,
  ].filter(Boolean));
  const devices = {};
  for (const id of ids) {
    const resolved = resolveKitByKind(project, 'devices', id, record);
    if (resolved && resolved.status !== 'built-in') {
      devices[id] = { digest: resolved.digest, kit: resolved.kit, draft: resolved.draft, trial: resolved.trial };
    }
  }
  return devices;
}

export function listKitsByKind(project, kind, person) {
  if (kind === 'components') return { kind: 'components', ...listKits(project, person) };
  assertKind(kind);
  const teamDir = path.join(project.dir, kitRoot, kind);
  const builtInDir = SHIPPED_DIRS[kind];
  const decisions = kitDecisions(project.dir);
  const ids = [...new Set([...available(builtInDir), ...available(teamDir)])];
  const overlays = project.settings?.kitOverlays?.[kind] ?? {};
  const kits = ids.flatMap((id) => {
    const value = typedRevision(project, kind, id);
    if (!value) return [];
    const kit = publicKit(value);
    const { status } = typedStatusOf(value, decisions);
    const { counts, draft } = kitDraftStatus(kit);
    const logical = logicalKeyOf(kind, kit);
    const activeOverlay = overlays[logical]?.id === id && overlays[logical]?.digest === value.digest;
    return [{
      kind, id, target: logical, name: kit.name ?? id, digest: value.digest, source: value.source,
      status, draft: !value.builtIn && draft, counts, activeOverlay,
      ...(kind === 'devices' ? { platform: kit.platform, deviceKind: kit.kind, states: (kit.states ?? []).length } : {}),
      ...(kind === 'surfaces' ? { platform: kit.platform, parentHost: kit.parentHost, forms: (kit.forms ?? []).length } : {}),
      ...(kind === 'presets' ? { unit: kit.unit, allowance: kit.facts?.[kit.allowance?.n]?.v ?? null } : {}),
    }];
  });
  const features = person?.role === 'owner' ? listFeatures(project.dir).map(({ id, title }) => {
    const record = readRecord(project.dir, id);
    return {
      id, title, released: Boolean(record.handoff), eligible: !record.handoff,
      trial: record.kitTrials?.[kind] ?? null,
      pin: record.kitPins?.[kind] ?? null,
      hasDecisions: Boolean(record.stage?.decisions),
      invalidate: Object.keys(record.stage ?? {}).length > 0,
      revision: recordRevision(record),
    };
  }) : [];
  return {
    kind, overlays,
    activePreset: kind === 'presets' ? (project.settings?.kitOverlays?.presets?.active ?? null) : null,
    canApprove: Boolean(kitOwner(person)),
    canEdit: person?.role === 'owner',
    kits,
    features,
    staleDrafts: staleDraftsForKind(project, kind),
  };
}

function typedReportFor(project, value, opts = {}) {
  const { kind } = value;
  const retry = opts.retry === true;
  const featureRecords = kind === 'presets' ? listFeatures(project.dir).map(({ id }) => readRecord(project.dir, id)) : [];
  const key = hash([CHECK_VERSION, kind, value.digest, kind === 'presets' ? [project.settings?.playbook, project.settings?.allowance, project.settings?.unit, featureRecords.map((r) => [r.id, r.updated])] : []]);
  if (retry) reports.delete(key);
  if (reports.has(key)) return reports.get(key);
  const promise = (async () => {
    const problems = kitCheckProblemsByKind(kind, value.kit);
    let unavailable = false, fixtures = 0, comparison = null;
    if (value.id !== value.kit.id) problems[0].push('The revision ID must match its filename.');
    if (JSON.stringify(value.kit) !== JSON.stringify(publicKit(value))) problems[1].push('Remove private values from the kit before review.');

    if (kind === 'presets') {
      if (problems.slice(0, 4).some((group) => group.length)) {
        problems[4].push('Fix the schema, source and guarantee findings before running the slice comparison.');
      } else {
        comparison = simulatePresetKit(value.kit, { records: featureRecords, baseSettings: project.settings, selectedId: opts.selectedId ?? null });
        fixtures = (comparison.trial.releasedResults.length + comparison.trial.draftResults.length) || 1;
        problems[4].push(...comparison.problems);
      }
    } else if (problems.slice(0, 4).some((group) => group.length)) {
      problems[4].push('Fix the schema, source, style and motion findings before measuring.');
    } else {
      const checkFn = kind === 'devices'
        ? (opts.deviceCheck ?? opts.browserCheck ?? measureDeviceKit)
        : (opts.surfaceCheck ?? opts.browserCheck ?? measureSurfaceKit);
      try {
        const result = await checkFn(value.kit);
        fixtures = result.fixtures ?? 0;
        problems[2].push(...(result.style ?? []));
        problems[3].push(...(result.moves ?? []));
        problems[4].push(...(result.sizing ?? []));
      } catch {
        unavailable = true;
        problems[4].push('Chrome could not measure this kit. Check the local browser and retry.');
      }
    }

    const checkNames = CHECKS_BY_KIND[kind];
    const details = kind === 'devices' ? [
      `${value.kit.states?.length ?? 0} poses with safe areas, reserved regions and size classes.`,
      'Dimensions point to published specs, derived arithmetic or estimates.',
      'Frames render in monochrome house geometry at equal scale.',
      value.kit.motion === 'static' ? `Static: ${value.kit.staticReason}` : 'Pose transitions share part IDs with finite reduced-motion endpoints.',
      `${fixtures} pose fixtures measured against frame bounds and platform minima.`,
    ] : kind === 'surfaces' ? [
      `${value.kit.forms?.length ?? 0} surface forms with safe areas, interactive zones and update rules.`,
      'Dimensions and update cadences cite supporting evidence.',
      'Thumbnails use monochrome house styling and stay legible at thumbnail scale.',
      value.kit.motion === 'static' ? `Static: ${value.kit.staticReason}` : 'Transition endpoints reference declared surface forms.',
      `${fixtures} surface fixtures measured for bounds, tap zones and legibility.`,
    ] : [
      `Unit ${value.kit.unit ?? 'unset'}, allowance and schema-valid playbook patch.`,
      'Every numeric allowance, WIP limit and scale bound cites a sourced fact.',
      'Preserves Research, Decide, two-seat backing and whitelisted output mappings.',
      value.kit.staticReason || 'Static rules · no frame',
      comparison
        ? (comparison.sampleFallback
          ? 'Compared a sample slice under saved vs candidate preset rules.'
          : `Compared ${comparison.trial.comparedCount || comparison.trial.draftResults.length} project slices under saved vs candidate preset rules.`)
        : 'Slice comparison pending.',
    ];

    return {
      ok: problems.every((group) => group.length === 0),
      unavailable,
      fixtures,
      checks: checkNames.map((name, i) => ({ name, ok: !problems[i].length, detail: details[i], problems: problems[i].slice(0, 30) })),
      ...(comparison ? { comparison } : {}),
    };
  })();
  if (reports.size >= 80) reports.delete(reports.keys().next().value);
  reports.set(key, promise);
  promise.catch(() => { if (reports.get(key) === promise) reports.delete(key); });
  return promise;
}

export async function readKitRevisionByKind(project, kind, id, opts = {}) {
  if (kind === 'components') return { kind: 'components', ...await readKitRevision(project, id, opts) };
  assertKind(kind);
  const value = typedRevision(project, kind, id);
  if (!value) fail(404, `There is no ${kind.slice(0, -1)} kit revision at "${id}".`);
  const status = typedStatusOf(value, value.builtIn ? [] : kitDecisions(project.dir));
  const kit = publicKit(value);
  const report = await typedReportFor(project, value, opts);
  const { counts, draft } = kitDraftStatus(kit);
  const reference = referenceForTyped(project, kind, kit);
  const partOwnership = kind === 'presets' ? changedPlaybookParts(project.settings, resolvePresetSettings(kit, project.settings)) : null;
  const overlays = project.settings?.kitOverlays?.[kind] ?? {};
  const logical = logicalKeyOf(kind, kit);
  const activeOverlay = overlays[logical]?.id === id && overlays[logical]?.digest === value.digest;
  return {
    kind, id, target: logical, digest: value.digest, source: value.source, kit,
    ...status, counts, draft: !value.builtIn && draft, activeOverlay,
    report, reference,
    ...(report.comparison ? { comparison: report.comparison } : {}),
    ...(partOwnership ? { partOwnership } : {}),
    staleDrafts: staleDraftsForKind(project, kind),
  };
}

export const checkTypedCandidate = (project, kind, kit, opts = {}) => {
  assertKind(kind);
  if (kind === 'components') return checkCandidate(project, kit, opts);
  return typedReportFor(project, { kind, id: kit?.id ?? 'candidate', kit, digest: hash(kit), builtIn: false }, opts);
};

export function storeRevisionByKind(project, kind, kit) {
  if (kind === 'components') {
    const id = storeRevision(project, kit);
    const saved = revision(project, id);
    return { kind: 'components', id, digest: saved?.digest ?? hash(kit) };
  }
  assertKind(kind);
  const id = kit?.id;
  if (!kit || typeof kit !== 'object' || Array.isArray(kit) || typeof id !== 'string' || !KIT_ID.test(id)
    || winDevice.test(id) || id === 'schema' || kit.v !== 1 || !Object.hasOwn(kit, 'facts')) {
    fail(400, `Supply a versioned ${kind.slice(0, -1)} kit with a slug-safe revision ID and sourced facts.`);
  }
  const text = JSON.stringify(kit);
  if (Buffer.byteLength(text) > maxBytes || text !== JSON.stringify(safeEvidence(kit))) {
    fail(400, 'The kit must be under 256 KB and contain no credentials.');
  }
  assertPortable(project, kit);
  if (available(SHIPPED_DIRS[kind]).some((name) => name.toLowerCase() === id.toLowerCase())) {
    fail(409, 'That revision ID is reserved for a built-in kit. Use a new revision ID to create a team overlay.');
  }
  const existing = typedCandidates(project.dir, kind, id).find((item) => !item.builtIn);
  const digest = hash(kit);
  if (existing?.digest === digest) return { kind, id, digest };
  const file = path.join(project.dir, kitRoot, kind, `${id}.json`);
  if (fs.existsSync(file)) fail(409, 'That revision already exists. Give the edited kit a new revision ID.');
  for (const folder of ['.playout', kitRoot, `${kitRoot}/${kind}`]) {
    const full = path.join(project.dir, folder);
    if (fs.existsSync(full) && !inside(project.dir, full)) fail(400, 'The project kit folder must stay inside the project.');
  }
  writeCanonical(project.dir, file, `${JSON.stringify(kit, null, 2)}\n`, { base: null });
  return { kind, id, digest };
}

export function checkReviewedDigestByKind(project, kind, id, digest) {
  if (kind === 'components') return checkReviewedDigest(project, id, digest);
  assertKind(kind);
  const value = typedRevision(project, kind, id);
  if (!value || typeof digest !== 'string' || value.digest !== digest) {
    fail(409, 'This kit changed. Open the latest revision and compare it again.');
  }
  if (value.builtIn) fail(409, 'Built-in kits do not require team review. Create a team revision to customize it.');
  return typedStatusOf(value, kitDecisions(project.dir));
}

export function reviewKitByKind(project, kind, id, digest, op, who, note) {
  if (kind === 'components') return reviewKit(project, id, digest, op, who, note);
  const status = checkReviewedDigestByKind(project, kind, id, digest);
  if (status.status === 'approved') {
    if (op === 'kit-approve') return status.review;
    fail(409, 'This revision is approved. Request changes by creating a new revision.');
  }
  return appendKitDecision(project.dir, { op, kit: kindKey(kind, id), digest, who, note });
}

export function trialKitByKind(project, kind, featureId, id, digest, { end = false, confirm = false, who, selectedId, base } = {}) {
  if (kind === 'components') return trialKit(project, featureId, id, digest, { end, confirm, who, base });
  assertKind(kind);
  const value = typedRevision(project, kind, id);
  if (!value) fail(404, `There is no ${kind.slice(0, -1)} kit revision at "${id}".`);
  if (typeof digest === 'string' && value.digest !== digest) {
    fail(409, 'This kit changed. Open the latest revision and compare it again.');
  }
  if (kind === 'presets') {
    const records = listFeatures(project.dir).map((f) => readRecord(project.dir, f.id));
    const simulation = simulatePresetKit(value.kit, { records, baseSettings: project.settings, selectedId: selectedId ?? featureId ?? null });
    return { kind: 'presets', id, digest: value.digest, noMutation: true, simulation };
  }

  const record = readRecord(project.dir, featureId);
  assertBase(base, recordRevision(record), { record, revision: recordRevision(record) });
  if (record.handoff) fail(409, `A handed-off feature cannot change its ${kind.slice(0, -1)} kit.`);
  const activeTrial = record.kitTrials?.[kind];
  if (end) {
    if (activeTrial?.id !== id || activeTrial.digest !== digest) {
      fail(409, 'That feature has no active trial of this revision.');
    }
  } else {
    const st = checkReviewedDigestByKind(project, kind, id, digest);
    if (st.status !== 'unreviewed') fail(409, 'Use an unreviewed revision for a trial.');
    const alreadyRunning = Boolean(activeTrial) || listFeatures(project.dir).some(({ id: other }) => {
      const rec = readRecord(project.dir, other);
      return rec.kitTrials?.[kind]?.id === id;
    });
    if (alreadyRunning) fail(409, 'End the existing trial before starting another.');
    if (Object.keys(record.stage ?? {}).length && !confirm) {
      fail(409, 'Confirm regeneration before starting a kit trial on this feature.');
    }
  }

  const logical = logicalKeyOf(kind, value.kit);
  const priorResolved = resolveKitByKind(project, kind, logical, record);
  const pin = record.kitPins?.[kind] ?? (priorResolved ? { id: priorResolved.id, target: logical, digest: priorResolved.digest } : { id: logical });
  const { draft } = kitDraftStatus(value.kit);

  let next;
  if (end) {
    const backup = record.kitTrialBackup?.[kind];
    const nextTrials = { ...(record.kitTrials ?? {}) };
    delete nextTrials[kind];
    const nextBackup = { ...(record.kitTrialBackup ?? {}) };
    delete nextBackup[kind];
    next = {
      ...record,
      ...(backup ?? {}),
      updated: who.at,
      ...(Object.keys(nextTrials).length ? { kitTrials: nextTrials } : {}),
      ...(Object.keys(nextBackup).length ? { kitTrialBackup: nextBackup } : {}),
    };
    if (!Object.keys(nextTrials).length) delete next.kitTrials;
    if (!Object.keys(nextBackup).length) delete next.kitTrialBackup;
  } else {
    const backupSnapshot = {
      stage: record.stage, facts: record.facts, choices: withoutBacklogAnswers(record).choices, slice: record.slice,
      thin: record.thin, prices: record.prices, signoffs: record.signoffs, extra: record.extra,
      orders: record.orders, layoutFor: record.layoutFor,
    };
    next = {
      ...record,
      kitPins: { ...(record.kitPins ?? {}), [kind]: pin },
      kitTrials: { ...(record.kitTrials ?? {}), [kind]: { id, target: logical, digest, draft, by: who.by, at: who.at } },
      kitTrialBackup: { ...(record.kitTrialBackup ?? {}), [kind]: backupSnapshot },
      updated: who.at,
    };
  }

  commitKitTrial(project.dir, next, {
    ...who,
    op: end ? 'kit-trial-end' : 'kit-trial-start',
    args: { kind, kit: { id, target: logical, digest }, pin },
  }, { base: recordRevision(record) });
  return { record: next };
}

/** Applies an approved team overlay (device/surface) or preset ("Use for new slices") to project settings. */
export function applyKitOverlay(project, kind, id, digest, person, { restore = false, base, requestId, note, approvals = [] } = {}) {
  assertKind(kind);
  if (person?.role !== 'owner') fail(403, 'Only the machine owner can apply kit overlays.');
  const value = typedRevision(project, kind, id);
  if (!value) fail(404, `There is no ${kind.slice(0, -1)} kit revision at "${id}".`);
  if (!restore && (typeof digest !== 'string' || value.digest !== digest)) {
    fail(409, 'This kit changed. Open the latest revision and compare it again.');
  }
  const st = typedStatusOf(value, value.builtIn ? [] : kitDecisions(project.dir));
  if (!restore && !value.builtIn && st.status !== 'approved') {
    fail(409, 'Approve the exact team revision before using it for new slices.');
  }

  const state = prepareSettingsWrite(project.dir, { base, requestId, required: true });
  if (state.duplicate) return { project: project.settings, receipt: commitSettings(project.dir, state), replayed: true };

  const before = JSON.parse(state.files.get('playout.json'));
  const logical = logicalKeyOf(kind, value.kit);
  const after = structuredClone(before);
  after.kitOverlays ??= {};
  after.kitOverlays[kind] ??= {};

  const who = { by: person.name, seat: person.seat, at: new Date().toISOString() };
  const pinWrites = [];

  if (kind === 'presets') {
    const resolved = resolvePresetSettings(value.kit, before);
    const { parts } = changedPlaybookParts(before, resolved);
    const ownership = checkPartOwnership({ parts, person, approvals });
    if (!ownership.ok) fail(403, ownership.reason || 'Additional part owner approval is required to apply this preset.');
    if (!holds(person.seat, ['engineering', 'lead'])) {
      fail(403, 'Only the local engineering or lead seat can change allowance terms through a preset.');
    }
    after.unit = resolved.unit;
    after.allowance = { ...resolved.allowance, by: person.name, on: who.at.slice(0, 10) };
    delete after.allowance.default;
    after.playbook = resolved.playbook;
    after.kitOverlays.presets[logical] = { id, digest: value.digest };
    after.kitOverlays.presets.active = { id, preset: logical, digest: value.digest };
    // Pin existing active draft features to the prior playbook so they keep their starting rules.
    for (const { id: fid } of listFeatures(project.dir)) {
      const rec = readRecord(project.dir, fid);
      if (rec.handoff || rec.playbookPin) continue;
      const pinned = { ...rec, playbookPin: { v: 1, revision: state.revision, playbook: before.playbook ?? {}, scale: before.playbook?.scale ?? null } };
      pinWrites.push([pinned, recordRevision(rec)]);
    }
  } else {
    if (!kitOwner(person)) fail(403, 'Only the local engineering or lead seat can apply a device or surface overlay.');
    const prior = before.kitOverlays?.[kind]?.[logical] ?? { id: logical, target: logical, digest: typedRevision(project, kind, logical)?.digest };
    if (restore || value.builtIn) {
      delete after.kitOverlays[kind][logical];
    } else {
      after.kitOverlays[kind][logical] = { id, target: logical, digest: value.digest, name: value.kit.name };
    }
    // Pin existing unpinned draft features to the prior kit digest so they can be flagged for remeasurement.
    for (const { id: fid } of listFeatures(project.dir)) {
      const rec = readRecord(project.dir, fid);
      if (rec.handoff) continue;
      const pin = rec.kitPins?.[kind];
      const byTarget = { ...(pin?.byTarget ?? (pin ? { [pin.target ?? pin.id]: pin } : {})) };
      if (byTarget[logical] || !prior.digest) continue;
      byTarget[logical] = { id: prior.id, target: logical, digest: prior.digest };
      const pinned = { ...rec, kitPins: { ...(rec.kitPins ?? {}), [kind]: { ...byTarget[logical], byTarget } } };
      pinWrites.push([pinned, recordRevision(rec)]);
    }
  }

  const receipt = commitSettings(project.dir, state, new Map([['playout.json', JSON.stringify(after, null, 2) + '\n']]), {
    who, via: 'file', why: { 'playout.json': note?.trim() || `Applied ${kind.slice(0, -1)} kit ${id}` },
  });
  // Each pin is a record save: inside the lock, cleaned, and refused if the record changed since it was read.
  for (const [pinned, base] of pinWrites) saveRecord(project.dir, pinned, null, { base });
  return {
    settings: after,
    receipt,
    staleDrafts: staleDraftsForKind({ ...project, settings: after }, kind),
  };
}

// ---------- short threads & visitor suggestions on typed kit parts ----------

const kindThreadsFile = (dir) => path.join(dir, '.playout', 'kits', 'kind-threads.json');
const MAX_THREAD_TURNS = 6;
const MAX_COMMENT_CHARS = 800;

/** The threads, carrying `base`: the revision of the file they were read from (null: there was none). */
function readKindThreads(dir) {
  const data = readRevisedJson(kindThreadsFile(dir), null);
  const threads = Array.isArray(data?.threads) ? data.threads : [];
  return Object.defineProperty(threads, 'base', { value: data ? recordRevision(data) : null });
}

/** A canonical file: written inside the lock, refused when it is not the revision `base` the threads were read at. */
function saveKindThreads(dir, threads, base) {
  writeCanonical(dir, kindThreadsFile(dir), `${JSON.stringify(sanitizer(dir)({ v: 1, threads }), null, 2)}\n`, { base });
}

function cleanThreadText(text) {
  const said = typeof text === 'string' ? text.trim() : '';
  if (!said) fail(400, 'Write what should change, or ask a question.');
  if (said.length > MAX_COMMENT_CHARS) fail(400, `Keep a comment under ${MAX_COMMENT_CHARS} characters.`);
  if (said !== safeEvidence({ said }).said) fail(400, 'Leave credentials out of comments.');
  return said;
}

function validPartForKind(kind, kit, part) {
  if (part === 'general') return true;
  if (kind === 'devices') return (kit.states ?? []).some((s) => s.id === part);
  if (kind === 'surfaces') return (kit.forms ?? []).some((f) => f.id === part);
  if (kind === 'presets') return ['allowance', 'playbook', 'scale', 'steps', 'outputs'].includes(part);
  return false;
}

export function listTypedKitThreads(dir, kind, kitId) {
  assertKind(kind);
  return readKindThreads(dir).filter((t) => t.kind === kind && t.kits.includes(kitId));
}

export function openTypedKitThread(dir, kind, kit, part, text, person) {
  assertKind(kind);
  if (!validPartForKind(kind, kit, part)) fail(400, `Pick a valid part of this ${kind.slice(0, -1)} kit.`);
  const said = cleanThreadText(text);
  const isVisitor = person?.role !== 'owner';
  const at = new Date().toISOString();
  const thread = {
    id: `kt-${randomBytes(5).toString('hex')}`,
    kind,
    kit: kit.id,
    part,
    kits: [kit.id],
    status: 'open',
    at,
    by: person?.name ?? null,
    seat: person?.seat ?? null,
    comments: [{
      id: 'c1',
      from: isVisitor ? 'visitor' : 'owner',
      suggestion: isVisitor,
      text: said,
      at,
      by: person?.name ?? null,
      seat: person?.seat ?? null,
    }],
  };
  const all = readKindThreads(dir);
  saveKindThreads(dir, [...all, thread], all.base);
  return thread;
}

export function replyTypedKitThread(dir, threadId, text, person) {
  const said = cleanThreadText(text);
  const isVisitor = person?.role !== 'owner';
  const threads = readKindThreads(dir);
  const idx = threads.findIndex((t) => t.id === threadId);
  if (idx < 0) fail(404, 'There is no such thread.');
  const thread = structuredClone(threads[idx]);
  if (thread.status !== 'open') fail(409, 'This thread is closed. Start a new one.');
  const humanTurns = thread.comments.filter((c) => c.from === 'owner' || c.from === 'visitor').length;
  if (humanTurns >= MAX_THREAD_TURNS) fail(409, 'This thread has had its turns. Accept or withdraw it, then start a new one.');
  thread.comments.push({
    id: `c${thread.comments.length + 1}`,
    from: isVisitor ? 'visitor' : 'owner',
    suggestion: isVisitor,
    text: said,
    at: new Date().toISOString(),
    by: person?.name ?? null,
    seat: person?.seat ?? null,
  });
  threads[idx] = thread;
  saveKindThreads(dir, threads, threads.base);
  return thread;
}

export function closeTypedKitThread(dir, threadId, action, person) {
  if (person?.role !== 'owner') fail(403, 'Only the machine owner can accept or withdraw a kit thread.');
  const threads = readKindThreads(dir);
  const idx = threads.findIndex((t) => t.id === threadId);
  if (idx < 0) fail(404, 'There is no such thread.');
  const thread = structuredClone(threads[idx]);
  if (thread.status !== 'open') fail(409, 'This thread is already closed.');
  const proposal = [...thread.comments].reverse().find((c) => c.proposal)?.proposal;
  if (action === 'accept' && !proposal) fail(409, 'There is no proposed revision to accept yet. Withdraw the thread instead.');
  thread.status = action === 'accept' ? 'accepted' : 'withdrawn';
  thread.closed = {
    at: new Date().toISOString(),
    by: person.name ?? null,
    seat: person.seat ?? null,
    ...(action === 'accept' ? { kit: proposal.kit, digest: proposal.digest } : {}),
  };
  threads[idx] = thread;
  saveKindThreads(dir, threads, threads.base);
  return thread;
}

/**
 * Wave 2 · Kits HTTP package descriptor for `registerHttpPackage` or `startServer({ deps: { packages } })`.
 * Matches docs/design/remaining-gaps/CONTRACTS.md.
 */
export function createKitsHttpPackage(pkgOpts = {}) {
  const kitOptsOf = (reqCtx) => ({ ...pkgOpts.kitOptions, ...(reqCtx?.deps?.kitOptions ?? {}) });
  return {
    name: 'kits',
    routes: [
      {
        method: 'GET',
        path: '/api/projects/:p/kits/by-kind/:kind',
        action: 'read',
        readProjection: true,
        priority: 'before',
        handler: ({ params, person }, helpers) => {
          const dir = helpers.projectDirOf(params.p);
          return listKitsByKind(helpers.projectOf(dir), params.kind, person);
        },
      },
      {
        method: 'GET',
        path: '/api/projects/:p/kits/by-kind/:kind/:id',
        action: 'read',
        readProjection: true,
        priority: 'before',
        handler: async ({ params, query, person, res }, helpers) => {
          const dir = helpers.projectDirOf(params.p);
          const detail = await readKitRevisionByKind(helpers.projectOf(dir), params.kind, params.id, {
            ...pkgOpts.kitOptions,
            retry: person.role === 'owner' && query.get('retry') === '1',
            selectedId: query.get('feature') || null,
          });
          if (query.get('download') === '1') {
            helpers.sendDownload(res, `${detail.id}.json`, detail.kit, 'application/json');
            return;
          }
          return detail;
        },
      },
      {
        method: 'POST',
        path: '/api/projects/:p/kits/by-kind/:kind/:id/review',
        action: 'kit.write',
        priority: 'before',
        handler: async ({ params, person, body }, helpers) => {
          if (!kitOwner(person)) throw new helpers.HttpError(403, 'Only the local engineering or lead seat can approve a revision or request changes.');
          const dir = helpers.projectDirOf(params.p);
          const project = helpers.projectOf(dir);
          if (!['approve', 'changes'].includes(body.action)) throw helpers.bad('Choose approve or request changes.');
          if (body.action === 'changes' && (typeof body.note !== 'string' || !body.note.trim())) {
            throw helpers.bad('Say what should change in the next revision.');
          }
          if (body.action === 'approve') {
            const detail = await readKitRevisionByKind(project, params.kind, params.id, pkgOpts.kitOptions);
            if (!detail.report?.ok) throw helpers.conflict('The five program checks must pass before approval.');
          }
          const fresh = helpers.projectOf(dir);
          if (fresh.revision !== project.revision) throw helpers.conflict('Settings changed during review. Read the latest result and try again.');
          return reviewKitByKind(
            fresh, params.kind, params.id, body.digest,
            body.action === 'approve' ? 'kit-approve' : 'kit-changes',
            helpers.actor(person.name, person.seat),
            typeof body.note === 'string' ? body.note.trim().slice(0, 2000) : undefined,
          );
        },
      },
      {
        method: 'POST',
        path: '/api/projects/:p/kits/by-kind/:kind/:id/trial',
        action: 'kit.write',
        priority: 'before',
        handler: async ({ params, person, body }, helpers) => {
          const dir = helpers.projectDirOf(params.p);
          const project = helpers.projectOf(dir);
          const { feature, digest, end, confirm } = body;
          if (params.kind === 'presets') {
            return trialKitByKind(project, 'presets', feature ?? null, params.id, digest, {
              selectedId: feature ?? null,
              who: helpers.actor(person.name, person.seat),
            });
          }
          if (typeof feature !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(feature)) throw helpers.bad('Select a feature for the trial.');
          helpers.featureOf(dir, feature);
          if (end !== true) {
            const detail = await readKitRevisionByKind(project, params.kind, params.id, pkgOpts.kitOptions);
            if (!detail.report?.ok) throw helpers.conflict('The five program checks must pass before a trial.');
          }
          const fresh = helpers.projectOf(dir);
          if (fresh.revision !== project.revision) throw helpers.conflict('Settings changed during the trial request. Try again.');
          if (helpers.runningOf({ project: params.p, feature }).length) throw helpers.conflict('Stop the feature job before changing its kit.');
          const out = trialKitByKind(fresh, params.kind, feature, params.id, digest, {
            end: end === true,
            confirm: confirm === true,
            who: helpers.actor(person.name, person.seat),
            base: body.base,
          });
          helpers.announce(dir, params.p, feature, person.name);
          return out;
        },
      },
      {
        method: 'POST',
        path: '/api/projects/:p/kits/by-kind/:kind/:id/apply',
        action: 'kit.write',
        priority: 'before',
        handler: async ({ params, person, body }, helpers) => {
          const dir = helpers.projectDirOf(params.p);
          const project = helpers.projectOf(dir);
          return applyKitOverlay(project, params.kind, params.id, body.digest, person, {
            restore: body.restore === true,
            base: body.base,
            requestId: body.requestId,
            note: body.note,
            approvals: Array.isArray(body.approvals) ? body.approvals : [],
          });
        },
      },
      {
        method: 'GET',
        path: '/api/projects/:p/kits/by-kind/:kind/:id/threads',
        action: 'read',
        readProjection: true,
        priority: 'before',
        handler: ({ params }, helpers) => {
          const dir = helpers.projectDirOf(params.p);
          helpers.projectOf(dir);
          return {
            threads: listTypedKitThreads(dir, params.kind, params.id),
            turns: MAX_THREAD_TURNS,
            chars: MAX_COMMENT_CHARS,
          };
        },
      },
      {
        method: 'POST',
        path: '/api/projects/:p/kits/by-kind/:kind/:id/threads',
        action: 'op',
        priority: 'before',
        handler: async ({ params, person, body }, helpers) => {
          const dir = helpers.projectDirOf(params.p);
          const project = helpers.projectOf(dir);
          const { kit } = await readKitRevisionByKind(project, params.kind, params.id, pkgOpts.kitOptions);
          const thread = openTypedKitThread(dir, params.kind, kit, body.part ?? 'general', body.text, person);
          return { thread, suggested: person.role !== 'owner' };
        },
      },
      {
        method: 'POST',
        path: '/api/projects/:p/kits/by-kind/:kind/:id/threads/:t',
        action: 'op',
        priority: 'before',
        handler: ({ params, person, body }, helpers) => {
          const dir = helpers.projectDirOf(params.p);
          helpers.projectOf(dir);
          if (body.action === 'accept' || body.action === 'withdraw') {
            return { thread: closeTypedKitThread(dir, params.t, body.action, person) };
          }
          if (!['reply', 'suggest'].includes(body.action)) throw helpers.bad('Choose reply, suggest, accept or withdraw.');
          const thread = replyTypedKitThread(dir, params.t, body.text, person);
          return { thread, suggested: person.role !== 'owner' };
        },
      },
    ],
    kitProposers: TYPED_KINDS.map((kind) => ({
      kind,
      propose: async (reqCtx, helpers) => {
        const { params, person, body } = reqCtx;
        helpers.requireOwner(person, 'Only the machine owner can generate or import kits.');
        const dir = helpers.projectDirOf(params.p);
        const project = helpers.projectOf(dir);
        if (body.kit !== undefined) {
          return storeRevisionByKind(project, kind, body.kit);
        }
        const { kitRequest, runTypedKitProposal } = await import('./kit-proposal.js');
        const request = kitRequest(body);
        if (!request) throw helpers.bad('Give a kit request and a source or a text attachment up to 96 KB.');
        const agent = await helpers.chosenAgent(body);
        const { withAgent } = await import('./assist.js');
        return helpers.startJob({
          scope: params.p,
          kind: `${kind.slice(0, -1)}-kit`,
          stage: `${kind.slice(0, -1)}-kit`,
          project: params.p,
          by: person.id,
          request: { stage: `${kind.slice(0, -1)}-kit`, kind },
          run: async (job) => {
            const jobDepsObj = await helpers.jobDeps(job, {}, true);
            const mergedKitOpts = { ...pkgOpts.kitOptions, ...(jobDepsObj.kitOptions ?? {}) };
            return runTypedKitProposal({
              project,
              projectDir: dir,
              routing: withAgent(project.settings.routing, 'component-kit', agent),
              signal: job.signal,
              deps: { ...jobDepsObj, kitOptions: mergedKitOpts },
              onEvent: ({ stage, text }) => job.event('status', { stage, text }),
              report: (entry, text) => job.event('usage', { stage: `${kind.slice(0, -1)}-kit`, text, entry }),
            }, kind, request);
          },
        });
      },
    })),
    kitCatalog: [
      { kind: 'surfaces', list: () => listBuiltInKits('surfaces') },
      { kind: 'presets', list: () => listBuiltInKits('presets') },
    ],
    settingsValidators: [
      {
        id: 'kit-overlays',
        validate: (dir, files, _person, ctx) => {
          if (!files.has('playout.json')) return;
          const settings = JSON.parse(files.get('playout.json'));
          if (!settings.kitOverlays) return;
          const decisions = kitDecisions(dir);
          for (const kind of TYPED_KINDS) {
            const map = settings.kitOverlays[kind];
            if (!map || typeof map !== 'object') continue;
            for (const [key, entry] of Object.entries(map)) {
              if (key === 'active' || !entry?.id) continue;
              const found = typedRevision({ dir, settings }, kind, entry.id, entry.digest);
              if (!found) throw ctx.conflict(`Kit overlay "${entry.id}" (${kind}) is missing or its digest changed.`);
              if (!found.builtIn && typedStatusOf(found, decisions).status !== 'approved') {
                throw ctx.conflict(`Approve the exact ${kind.slice(0, -1)} revision "${entry.id}" before using it as a project overlay.`);
              }
            }
          }
        },
      },
    ],
  };
}
