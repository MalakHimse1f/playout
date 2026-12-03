// Server pricing evidence package: index rebuild, option suggestions, actuals op, and external history import.
// Registered via Wave 1's registerHttpPackage / deps.packages seam without editing http.js.

import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { allDecisions } from '../core/record.js';
import {
  MAX_IMPORT_BYTES,
  PRICING_VERSION,
  applyRefreshedEstimateOp,
  buildPricingIndex,
  isOrdinalUnitName,
  queryPricingExamples,
  recordActualOp,
  suggestOptionPrice,
  validateImportedOutcomes,
  validateScale,
} from '../core/pricing.js';
import { registerHttpPackage } from './http.js';
import { previewOutcomesWithImport, readImportedOutcomes, readSettingsHistory } from './settings-log.js';
import { featureDir, listFeatures, readJson, readProject, readRecord, readText } from './store.js';

const IMPORT_FILE = 'pricing-import.json';
const SAFE_SIG_ID = /^[a-z0-9][a-z0-9_-]{0,120}$/;
const SAFE_ID = /^[a-z0-9][a-z0-9-]*$/;

function readFeatureLogs(dir, id) {
  const root = featureDir(dir, id);
  if (!fs.existsSync(root)) return [];
  const files = fs.readdirSync(root)
    .filter((name) => /^log(?:[.-].+)?\.jsonl$/.test(name))
    .sort((a, b) => (a === 'log.jsonl' ? 1 : b === 'log.jsonl' ? -1 : a.localeCompare(b)));
  const seen = new Map();
  for (const file of files) {
    const raw = readText(path.join(root, file)) ?? '';
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      try {
        seen.set(line, JSON.parse(line));
      } catch {
        // ignore truncated line
      }
    }
  }
  return [...seen.values()].sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

/** Rebuilds the project's pricing index strictly from feature records and logs on disk. */
export function projectPricingIndex(dir, projectId = '') {
  const project = readProject(dir);
  const features = listFeatures(dir);
  const records = [];
  const logsByFeature = {};
  for (const f of features) {
    try {
      records.push(readRecord(dir, f.id));
      logsByFeature[f.id] = readFeatureLogs(dir, f.id);
    } catch {
      // skip unreadable feature
    }
  }
  return {
    project,
    index: buildPricingIndex({ projectId, records, logsByFeature, settings: project.settings }),
  };
}

function importFilePath(dir) {
  return path.join(path.resolve(dir), '.playout', IMPORT_FILE);
}

export function readPricingImportStore(dir) {
  return readJson(importFilePath(dir), { v: PRICING_VERSION, imports: [] });
}

export function pricingImportRevision(dir) {
  const raw = readText(importFilePath(dir)) ?? '';
  return createHash('sha256').update(raw).digest('hex').slice(0, 16);
}

function localReleaseSet(dir) {
  const ids = new Set();
  const releaseKeys = new Set();
  for (const f of listFeatures(dir)) {
    try {
      const rec = readRecord(dir, f.id);
      if (rec?.handoff) {
        ids.add(f.id);
        if (rec.handoff.version) releaseKeys.add(`${f.id}@${rec.handoff.version}`);
      }
      for (const entry of readFeatureLogs(dir, f.id)) {
        if (entry?.op === 'hand-off' && entry.args?.version) {
          ids.add(f.id);
          releaseKeys.add(`${f.id}@${entry.args.version}`);
        }
      }
    } catch {
      // ignore unreadable feature
    }
  }
  return { ids, releaseKeys };
}

function classifyImport(dir, validatedItems) {
  const existing = new Set(readImportedOutcomes(dir).map((item) => item.externalId));
  const local = localReleaseSet(dir);
  const added = [];
  const duplicates = [];
  const linkedLocal = [];
  let unknownWait = 0;
  let unknownRework = 0;
  let unknownSpill = 0;
  let unknownAcceptance = 0;

  for (const item of validatedItems) {
    const matchesLocal = (item.localFeatureId && local.ids.has(item.localFeatureId))
      || (item.localFeatureId && item.localReleaseId && local.releaseKeys.has(`${item.localFeatureId}@${item.localReleaseId}`))
      || local.ids.has(item.externalId);
    if (matchesLocal) {
      linkedLocal.push(item.externalId);
      continue;
    }
    if (existing.has(item.externalId)) {
      duplicates.push(item.externalId);
      continue;
    }
    added.push(item);
    if (item.waitDays === null) unknownWait += 1;
    if (item.reworked === null) unknownRework += 1;
    if (item.spill === null) unknownSpill += 1;
    if (item.accepted === null) unknownAcceptance += 1;
  }

  return {
    added,
    duplicates,
    linkedLocal,
    unknownSignals: { waitDays: unknownWait, reworked: unknownRework, spill: unknownSpill, accepted: unknownAcceptance },
  };
}

/** Validates and previews an external tracker/source-control outcomes export with zero disk mutation. */
export function previewPricingImport(dir, payload, { now } = {}) {
  const byteSize = Buffer.byteLength(JSON.stringify(payload ?? {}), 'utf8');
  if (byteSize > MAX_IMPORT_BYTES) {
    return { ok: false, errors: [`Import payload exceeds the ${Math.round(MAX_IMPORT_BYTES / 1024)} KB limit.`] };
  }
  const project = readProject(dir);
  const validated = validateImportedOutcomes(payload, { defaultScale: project.settings.playbook?.scale ?? null });
  if (!validated.ok) return { ok: false, errors: validated.errors };
  const classified = classifyImport(dir, validated.items);
  const simulated = previewOutcomesWithImport(dir, classified.added, { now: now ?? Date.now() });
  return {
    ok: true,
    preview: true,
    source: validated.source,
    revision: pricingImportRevision(dir),
    submitted: validated.items.length,
    added: classified.added.length,
    duplicates: classified.duplicates.length,
    linkedLocal: classified.linkedLocal.length,
    unknownSignals: classified.unknownSignals,
    items: classified.added,
    evidence: simulated.evidence ?? null,
    review: simulated.review ?? null,
    reviewStatus: simulated.reviewStatus ?? null,
  };
}

/** Creates the Wave 2 Pricing HTTP package for `registerHttpPackage` or `startServer({ deps: { packages } })`. */
export function createPricingPackage({ now } = {}) {
  const clock = () => (typeof now === 'function' ? now() : Date.now());

  return {
    name: 'pricing',

    routes: [
      {
        method: 'GET',
        path: '/api/projects/:p/pricing/examples',
        action: 'read',
        readProjection: true,
        handler: ({ params, query }, helpers) => {
          const dir = helpers.projectDirOf(params.p);
          const signatureId = query.get('signatureId');
          const featureId = query.get('feature');
          const decisionId = query.get('decision');
          const optionId = query.get('option');

          if (signatureId !== null && signatureId !== '' && !SAFE_SIG_ID.test(signatureId)) {
            throw helpers.bad('Invalid signatureId.');
          }
          if (featureId && !SAFE_ID.test(featureId)) throw helpers.bad('Invalid feature id.');

          const { project, index } = projectPricingIndex(dir, params.p);
          const unit = project.settings.unit ?? 'days';
          const scale = project.settings.playbook?.scale ?? null;

          if (featureId && decisionId && optionId) {
            helpers.featureOf(dir, featureId);
            const record = helpers.readRecord(dir, featureId);
            const decision = allDecisions(record).find((d) => d.id === decisionId);
            const option = decision?.options?.find((o) => o.id === optionId);
            if (!decision || !option) throw helpers.missing('There is no matching decision option on that feature.');
            const suggestion = suggestOptionPrice({ record, decision, option, project: project.settings, index });
            return {
              project: params.p,
              feature: featureId,
              decision: decisionId,
              option: optionId,
              unit: suggestion.unit,
              scale,
              signatureId: suggestion.signatureId,
              suggestion,
              reprice: suggestion.reprice,
              examples: suggestion.examples,
              mixedBundles: suggestion.mixedBundles,
              missingActuals: suggestion.missingActuals,
            };
          }

          const queried = queryPricingExamples(index, {
            signatureId: signatureId || null,
            unit,
            scale,
            excludeFeatureId: featureId || null,
          });
          return {
            project: params.p,
            ...queried,
            signatures: index.signatures,
            allActuals: index.actuals,
            allMissingActuals: index.missingActuals,
          };
        },
      },
      {
        method: 'POST',
        path: '/api/projects/:p/pricing/import',
        action: 'pricing.import',
        handler: ({ params, person, body }, helpers) => {
          helpers.requireOwner(person, 'Only the machine owner can import pricing history.');
          helpers.requireSeat(person, ['engineering', 'lead'], 'Only engineering or lead can import pricing history.');
          const dir = helpers.projectDirOf(params.p);
          const currentNow = clock();

          const byteSize = Buffer.byteLength(JSON.stringify(body ?? {}), 'utf8');
          if (byteSize > MAX_IMPORT_BYTES) {
            throw helpers.bad(`Import payload exceeds the ${Math.round(MAX_IMPORT_BYTES / 1024)} KB limit.`);
          }

          if (body.preview === true) {
            const preview = previewPricingImport(dir, body, { now: currentNow });
            if (!preview.ok) throw helpers.bad(preview.errors[0]);
            return preview;
          }

          const project = helpers.projectOf(dir);
          const validated = validateImportedOutcomes(body, { defaultScale: project.settings.playbook?.scale ?? null });
          if (!validated.ok) throw helpers.bad(validated.errors[0]);

          const currentRev = pricingImportRevision(dir);
          const check = helpers.checkBaseAndRequest({
            dir,
            scope: 'project',
            requestId: body.requestId,
            payload: { op: 'pricing-import', source: validated.source, items: validated.items },
            base: body.base,
            current: currentRev,
            requireBase: false,
          });
          if (check.duplicate) return check.response;

          const classified = classifyImport(dir, validated.items);
          const store = readPricingImportStore(dir);
          const at = new Date(currentNow).toISOString();
          const batchId = `imp-${randomUUID().slice(0, 8)}`;
          const nextStore = {
            v: PRICING_VERSION,
            updatedAt: at,
            by: person.name,
            imports: [
              ...(Array.isArray(store.imports) ? store.imports : []),
              ...(classified.added.length ? [{
                id: batchId,
                at,
                by: person.name,
                seat: person.seat,
                source: validated.source,
                items: classified.added,
              }] : []),
            ],
          };
          const serialized = `${JSON.stringify(nextStore, null, 2)}\n`;
          const nextRev = createHash('sha256').update(serialized).digest('hex').slice(0, 16);

          const responsePayload = {
            ok: true,
            batchId: classified.added.length ? batchId : null,
            source: validated.source,
            added: classified.added.length,
            duplicates: classified.duplicates.length,
            linkedLocal: classified.linkedLocal.length,
            unknownSignals: classified.unknownSignals,
            revision: nextRev,
          };

          if (classified.added.length || body.requestId) {
            helpers.commitTransaction(dir, {
              files: classified.added.length ? [[IMPORT_FILE, serialized]] : [],
              audit: {
                at,
                by: person.name,
                seat: person.seat,
                op: 'pricing-import',
                reason: `Imported ${classified.added.length} outcomes from ${validated.source}`,
                affected: classified.added.map((i) => i.externalId),
                version: nextRev,
                ...(body.requestId ? { requestId: body.requestId } : {}),
              },
              ...(body.requestId ? {
                request: {
                  scope: 'project',
                  requestId: body.requestId,
                  payloadHash: check.payloadHash,
                  op: 'pricing-import',
                  by: person.name,
                  seat: person.seat,
                  at,
                  version: nextRev,
                  response: responsePayload,
                },
              } : {}),
            });
          }

          const history = readSettingsHistory(dir, { now: currentNow });
          return {
            ...responsePayload,
            evidence: history.evidence ?? null,
            review: history.review ?? null,
            reviewStatus: history.reviewStatus ?? null,
          };
        },
      },
    ],

    operations: [
      {
        name: 'recordActual',
        args: ['string', 'string|null', 'number', 'string', 'string', 'string'],
        lead: 'engineering',
        needs: 'pricing.actual',
        requireBase: true,
        run: (record, [releaseId, orderId, amount, unit, shipDate, evidence], who, settings) =>
          recordActualOp(record, releaseId, orderId, amount, unit, shipDate, evidence, who, settings),
      },
      {
        name: 'refreshEstimate',
        args: ['string', 'string'],
        lead: 'engineering',
        requireBase: true,
        run: (record, [decisionId, optionId], who, settings, _logLines, ctx) => {
          const decision = allDecisions(record).find((d) => d.id === decisionId);
          const option = decision?.options?.find((o) => o.id === optionId);
          const { index } = projectPricingIndex(ctx.dir);
          const suggestion = decision && option
            ? suggestOptionPrice({ record, decision, option, project: settings, index })
            : null;
          return applyRefreshedEstimateOp(record, decisionId, optionId, suggestion, who);
        },
      },
    ],

    settingsValidators: [
      {
        id: 'pricing-scale',
        validate: (dir, files, person, { projectOf, bad, HttpError }) => {
          if (!files.has('playout.json')) return;
          const next = JSON.parse(files.get('playout.json'));
          const unit = next.unit ?? 'days';
          if (isOrdinalUnitName(unit)) {
            throw bad('playout.json was not saved: free-text clothing sizes cannot be used as a unit. Pick a numeric unit such as points and define the ordered scale in "playbook.scale".');
          }
          if (next.playbook?.scale !== undefined && next.playbook?.scale !== null) {
            const check = validateScale(next.playbook.scale, unit);
            if (!check.ok) throw bad(`playout.json was not saved: ${check.errors[0]}`);
          }
          const current = projectOf(dir).settings;
          const scaleChanged = JSON.stringify(current.playbook?.scale ?? null) !== JSON.stringify(next.playbook?.scale ?? null);
          if (scaleChanged && person && !['engineering', 'lead'].includes(person.seat)) {
            throw new HttpError(403, 'Only the local engineering or lead seat can change the price scale.');
          }
        },
      },
    ],
  };
}

export const pricingPackage = createPricingPackage();

export function registerPricingPackage(options) {
  const pkg = options ? createPricingPackage(options) : pricingPackage;
  registerHttpPackage(pkg);
  return pkg;
}
