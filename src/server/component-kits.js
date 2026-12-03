import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHECKS, KIT_ID, kitCheckProblems, kitFactCounts, kitLimits } from '../core/kit-checks.js';
import { kitRegions, measureKit } from './kit-measure.js';
import { HttpError } from './session.js';
import { appendKitDecision, commitKitTrial, kitDecisions, safeEvidence } from './settings-log.js';
import { listFeatures, readJson, readRecord, writeJson } from './store.js';

const shipped = fileURLToPath(new URL('../../kits/components/', import.meta.url));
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
export const kitOwner = (person) => person?.role === 'owner' && ['engineering', 'lead'].includes(person.seat);
export const shippedKit = (id) => available(shipped).includes(id);

function candidates(dir, id) {
  if (!LEGACY_ID.test(id ?? '') || winDevice.test(id) || id === 'schema') return [];
  const builtIn = path.join(shipped, `${id}.json`);
  return [...paths(dir, id), builtIn].filter((file) => fs.existsSync(file) && (file === builtIn || inside(dir, file))).flatMap((file) => {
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
  return meta;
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
    return record.kitPin ? [] : [[`features/${id}/record.json`, JSON.stringify({ ...record, kitPin: pin }, null, 2) + '\n']];
  });
}

export function listKits(project, person) {
  const dirs = [shipped, path.join(project.dir, kitRoot, 'components'), path.join(project.dir, kitRoot)];
  const decisions = kitDecisions(project.dir);
  const ids = [...new Set(dirs.flatMap(available))];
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
      return { id, title, trial: record.kitTrial, eligible: !record.handoff, invalidate: Object.keys(record.stage).length > 0 };
    }) : [],
  };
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
  const report = value.legacy ? null : await reportFor(value, project.settings, browserCheck, retry);
  return { id, digest: value.digest, source: value.source, kit, ...status, ...measureCounts(kit), report };
}

export const checkCandidate = (project, kit, { browserCheck = measureKit } = {}) =>
  reportFor({ id: kit.id, kit, digest: hash(kit) }, project.settings, browserCheck, false);

export function storeRevision(project, kit) {
  const id = kit?.id;
  if (typeof id !== 'string' || !KIT_ID.test(id) || winDevice.test(id) || id === 'schema' || kit.v !== 1 || !Array.isArray(kit.catalog)
    || !Object.hasOwn(kit, 'facts') || !kit.catalog.length || kit.catalog.length > 50) fail(400, 'Supply a versioned kit with a slug-safe revision ID, facts and a catalog.');
  const text = JSON.stringify(kit);
  if (Buffer.byteLength(text) > maxBytes || text !== JSON.stringify(safeEvidence(kit))) fail(400, 'The kit must be under 256 KB and contain no credentials.');
  if (available(shipped).some((name) => name.toLowerCase() === id.toLowerCase())) fail(409, 'That ID is reserved for a shipped kit.');
  const old = candidates(project.dir, id)[0];
  if (old?.digest === hash(kit)) return id;
  const [file, legacy] = paths(project.dir, id);
  if (fs.existsSync(file) || fs.existsSync(legacy)) fail(409, 'That revision already exists. Give the edited kit a new revision ID.');
  for (const folder of ['.playout', kitRoot, `${kitRoot}/components`]) {
    const full = path.join(project.dir, folder);
    if (fs.existsSync(full) && !inside(project.dir, full)) fail(400, 'The project kit folder must stay inside the project.');
  }
  writeJson(file, kit);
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

export function trialKit(project, featureId, id, digest, { end, confirm, who }) {
  const record = readRecord(project.dir, featureId);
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
  });
  return next;
}
