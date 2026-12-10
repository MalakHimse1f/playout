// Wave 2 · Playbook server package: pure trial preview, portable export/import,
// bounded proposals & part approvals, custom backing role assignments & invites,
// feature operations (departures, slot answers, role backing, playbook pin),
// settings validators (schema, guarantees, ownership), and mapped output export hook.

import { holds } from '../core/seats.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import * as R from '../core/record.js';
import {
  BUNDLE_SCHEMA_VERSION,
  PLAYBOOK_PRESETS,
  approveDeparture,
  backRole,
  changedPlaybookParts,
  checkPartOwnership,
  createPortableBundle,
  diffPlaybooks,
  mapWorkOrders,
  pinPlaybook,
  playbookPolicyAdapter,
  playbookReadyChecks,
  playbookRenderExtension,
  renderMappedOutputsMarkdown,
  requestDeparture,
  setSlotAnswer,
  simulatePlaybookTrial,
  stableDigest,
  validatePlaybook,
  validatePortableBundle,
} from '../core/playbook-policy.js';
import { TEMPLATE_PATH } from '../core/validate.js';
import { assertBase, listFeatures, readJson, readProject, readRecord, readRevisedJson, readText, recordRevision, saveRecord, slugify, withProjectLock, writeCanonical, writeJson } from './store.js';
import { sanitizer } from './migrate.js';

const PROPOSALS_FILE = 'playbook-proposals.json';
const ROLES_FILE = 'playbook-roles.json';
const INVITES_FILE = 'playbook-invites.json';
const MAX_PROPOSALS = 50;
const MAX_BUNDLE_BYTES = 256 * 1024;
const ROLE_ID_RE = /^[a-z0-9][a-z0-9-]{0,30}$/;

const dotFile = (dir, name) => path.join(path.resolve(dir), '.playout', name);
const sha256 = (text) => crypto.createHash('sha256').update(String(text)).digest('hex');

function sameHash(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

// ---------- roles & owner-bound invite identities ----------

// Roles are canonical (playbook-roles.json, tracked); invites hold code hashes and who claimed them, so they are
// this Mac's only (playbook-invites.json, local). An invite an older Playout kept in the roles file is read from
// there until the next write, which moves it.
export function readPlaybookRoles(dir) {
  const saved = readRevisedJson(dotFile(dir, ROLES_FILE), null);
  const local = readJson(dotFile(dir, INVITES_FILE), null);
  const data = {
    v: 1,
    roles: saved?.roles && typeof saved.roles === 'object' ? saved.roles : {},
    invites: Array.isArray(local?.invites) ? local.invites : Array.isArray(saved?.invites) ? saved.invites : [],
  };
  return Object.defineProperty(data, 'base', { value: saved ? recordRevision(saved) : null });
}

function writePlaybookRoles(dir, data) {
  withProjectLock(dir, () => {
    writeCanonical(dir, dotFile(dir, ROLES_FILE), `${JSON.stringify(sanitizer(dir)({ v: 1, roles: data.roles ?? {} }), null, 2)}\n`, { base: data.base });
    writeJson(dotFile(dir, INVITES_FILE), { v: 1, invites: (data.invites ?? []).slice(-100) });
  });
}

/** Returns custom backing role ids assigned to this session identity (excluding core product/engineering seats). */
export function assignedRolesFor(dir, identity) {
  if (!identity) return [];
  const { roles } = readPlaybookRoles(dir);
  return Object.entries(roles)
    .filter(([, entries]) => Array.isArray(entries) && entries.some((e) => e?.identity === identity))
    .map(([role]) => role);
}

function sanitizedRolesView(data) {
  const roles = Object.fromEntries(
    Object.entries(data.roles ?? {}).map(([role, entries]) => [
      role,
      (Array.isArray(entries) ? entries : []).map(({ identity, label, assignedBy, at }) => ({
        identity, label, assignedBy, at,
      })),
    ]),
  );
  const invites = (data.invites ?? []).map(({ id, role, label, createdBy, at, claimedBy, claimedAt }) => ({
    id, role, label, createdBy, at, claimed: Boolean(claimedBy), ...(claimedAt ? { claimedAt } : {}),
  }));
  return { roles, invites, revision: data.base ?? 'none' };
}

// ---------- bounded playbook proposals & part approvals ----------

export function readPlaybookProposals(dir) {
  const saved = readRevisedJson(dotFile(dir, PROPOSALS_FILE), null);
  const list = Array.isArray(saved?.proposals) ? saved.proposals : [];
  return Object.defineProperty(list, 'base', { value: saved ? recordRevision(saved) : null });
}

/** Writes the proposals read by readPlaybookProposals: refused if the file changed since that read. */
function writePlaybookProposals(dir, proposals) {
  writeCanonical(dir, dotFile(dir, PROPOSALS_FILE), `${JSON.stringify(sanitizer(dir)({ v: 1, proposals: proposals.slice(-MAX_PROPOSALS) }), null, 2)}\n`, { base: proposals.base });
}

function proposalCanonicalDigest(proposedPlaybook, templates = []) {
  const sortedTemplates = [...(templates ?? [])]
    .filter((t) => t && t.path && typeof t.text === 'string')
    .map((t) => ({ path: t.path, text: t.text.replace(/\r\n/g, '\n') }))
    .sort((a, b) => a.path.localeCompare(b.path));
  return stableDigest({ playbook: proposedPlaybook ?? {}, templates: sortedTemplates });
}

function buildSettingsChanges(beforeSettings, nextSettings, templates = [], dir) {
  const changes = [];
  for (const tpl of templates) {
    const existing = readText(path.join(path.resolve(dir), '.playout', tpl.path));
    changes.push({
      file: tpl.path,
      why: `Update spec template ${tpl.path}.`,
      before: existing,
      after: tpl.text,
    });
  }
  const cleanBefore = { ...beforeSettings };
  delete cleanBefore.templateText;
  const cleanNext = { ...nextSettings };
  delete cleanNext.templateText;
  const beforeText = `${JSON.stringify(cleanBefore, null, 2)}\n`;
  const nextText = `${JSON.stringify(cleanNext, null, 2)}\n`;
  if (beforeText !== nextText) {
    changes.push({
      file: 'playout.json',
      why: 'Apply approved playbook proposal.',
      find: readText(dotFile(dir, 'playout.json')) ?? beforeText,
      replace: nextText,
    });
  }
  return changes;
}

function knownKitsForProject(project) {
  const known = [];
  if (project?.settings?.kit) known.push({ kind: 'components', id: project.settings.kit });
  for (const [kind, pin] of Object.entries(project?.settings?.kitPins ?? {})) {
    if (pin?.id) known.push({ kind, id: pin.id });
  }
  return known;
}

function projectKitRefs(project) {
  const refs = [];
  if (project?.settings?.kit) refs.push({ kind: 'components', id: project.settings.kit });
  for (const [kind, pin] of Object.entries(project?.settings?.kitPins ?? {})) {
    if (pin?.id) refs.push({ kind, id: pin.id, ...(pin.digest ? { digest: pin.digest } : {}) });
  }
  return refs;
}

function allFeatureRecords(dir) {
  return listFeatures(dir).map((f) => {
    try { return readRecord(dir, f.id); } catch { return null; }
  }).filter(Boolean);
}

/**
 * Pins the previous effective playbook on any unpinned active (non-handed-off) slice
 * before changing the project's default playbook.
 */
export function pinLegacyActiveSlices(dir, beforeSettings, revision, who) {
  const pinned = [];
  for (const record of allFeatureRecords(dir)) {
    if (record.handoff || record.playbookPin) continue;
    const { record: next, log } = pinPlaybook(record, beforeSettings, revision, who);
    saveRecord(dir, next, log, { base: recordRevision(record) });
    pinned.push(record.id);
  }
  return pinned;
}

function findMatchingProposal(dir, afterPlaybook, templateMap, hasPlayoutJson = true) {
  const templates = [...templateMap.entries()]
    .filter(([, text]) => typeof text === 'string')
    .map(([file, text]) => ({ path: file, text }));
  const digest = proposalCanonicalDigest(afterPlaybook, templates);
  const proposals = readPlaybookProposals(dir);
  const active = [...proposals].reverse().filter((p) => p.status !== 'rejected' && p.status !== 'superseded');
  const exact = active.find((p) => p.digest === digest);
  if (exact) return exact;
  if (!hasPlayoutJson && templates.length) {
    const norm = (s) => String(s).replace(/\r\n/g, '\n');
    return active.find((p) => templates.every((t) => (p.templates ?? []).some((pt) => pt.path === t.path && norm(pt.text) === norm(t.text)))) ?? null;
  }
  if (!templates.length) {
    const pbDigest = proposalCanonicalDigest(afterPlaybook, []);
    return active.find((p) => p.digest === pbDigest) ?? null;
  }
  return null;
}

// ---------- settings validator ----------

/**
 * Enforces extended playbook schema, eight guarantees, and part ownership rules
 * on raw settings saves (`PUT /files/playout.json`), template writes (`PUT /files/templates/:name`),
 * `POST /setup/apply`, and undo/restore.
 */
export function validatePlaybookSettingsWrite(dir, files, person, { projectOf, bad, conflict, HttpError }) {
  const project = projectOf(dir);
  const beforeSettings = project.settings;
  const templateEntries = new Map(
    [...files.entries()].filter(([name]) => TEMPLATE_PATH.test(name)),
  );
  const templateNames = [...templateEntries.keys()];

  let afterSettings = beforeSettings;
  if (files.has('playout.json')) {
    try {
      afterSettings = JSON.parse(files.get('playout.json'));
    } catch {
      throw bad('playout.json was not saved: it is not valid JSON.');
    }
    const validation = validatePlaybook(afterSettings.playbook ?? {});
    if (!validation.ok) {
      const first = validation.errors[0];
      const extra = first.guarantee
        ? ` Guarantee ${first.guarantee}: ${first.guaranteeText}${first.alternative ? ` Instead: ${first.alternative}` : ''}`
        : '';
      throw bad(`Playbook change refused: ${first.msg}${extra}`);
    }
  }

  const changed = changedPlaybookParts(beforeSettings, afterSettings, templateNames);
  if (!changed.parts.length) return;

  const proposal = findMatchingProposal(dir, afterSettings.playbook ?? {}, templateEntries, files.has('playout.json'));
  const approvals = proposal?.approvals ?? [];
  const ownership = checkPartOwnership({ parts: changed.parts, person, approvals });
  if (!ownership.ok) {
    const needsSecond = ownership.missing.some((m) => m.needs.includes('second-person') || m.needs.length === 2);
    throw new HttpError(needsSecond ? 409 : 403, ownership.reason);
  }
}

// ---------- export hook for mapped work-order outputs ----------

/**
 * Pipeline export hook registered via `registerExportHook('playbook-outputs', exportPlaybookOutputs)`.
 * Writes mapped tracker JSON and Markdown beside open-format outputs when `playbook.outputs` is configured.
 */
export async function exportPlaybookOutputs({ record, project, out, writeFileAtomic, writeJson: writeJsonFn }) {
  const effectiveProject = R.settingsForSlice(record, project?.settings ?? project ?? {});
  const playbook = R.effectivePlaybook(record, effectiveProject);
  if (!playbook?.outputs || !Object.keys(playbook.outputs).length) return;
  if (!record?.stage?.decisions && !record?.stage?.plan) return;
  const mapped = mapWorkOrders(record, effectiveProject);
  if (!mapped) return;
  writeJsonFn(path.join(out, 'mapped-orders.json'), mapped);
  const md = renderMappedOutputsMarkdown(mapped);
  if (md) writeFileAtomic(path.join(out, 'mapped-orders.md'), md);
}

// ---------- HTTP package factory ----------

function resolveProposedFromBody(dir, project, body, { bad, missing }) {
  const baseSettings = project.settings;
  let proposedPlaybook = structuredClone(baseSettings.playbook ?? {});
  let proposedTemplates = [];
  let unit = baseSettings.unit;
  let allowance = baseSettings.allowance;

  if (body.proposalId) {
    const found = readPlaybookProposals(dir).find((p) => p.id === body.proposalId);
    if (!found) throw missing(`There is no playbook proposal "${body.proposalId}".`);
    proposedPlaybook = structuredClone(found.proposedPlaybook ?? {});
    proposedTemplates = structuredClone(found.templates ?? []);
    if (found.proposedUnit) unit = found.proposedUnit;
    if (found.proposedAllowance) allowance = found.proposedAllowance;
  } else if (body.presetId) {
    const preset = PLAYBOOK_PRESETS.find((p) => p.id === body.presetId);
    if (!preset) throw missing(`There is no playbook preset "${body.presetId}".`);
    proposedPlaybook = { ...proposedPlaybook, ...structuredClone(preset.playbook) };
    if (preset.unit) unit = preset.unit;
    if (preset.allowance) allowance = { ...allowance, ...preset.allowance };
  } else if (body.bundle) {
    const check = validatePortableBundle(body.bundle);
    if (!check.ok) throw bad(check.errors[0].msg);
    proposedPlaybook = structuredClone(body.bundle.playbook ?? {});
    proposedTemplates = structuredClone(body.bundle.templates ?? []);
    if (body.bundle.unit) unit = body.bundle.unit;
    if (body.bundle.scale) proposedPlaybook.scale = structuredClone(body.bundle.scale);
  } else if (Array.isArray(body.changes) && body.changes.length) {
    // Pure in-memory application of setup changes (never touches disk).
    const lf = (s) => String(s ?? '').replace(/\r\n/g, '\n');
    let rawJson = lf(readText(dotFile(dir, 'playout.json')) ?? JSON.stringify(baseSettings, null, 2));
    for (const c of body.changes) {
      if (!c || typeof c !== 'object') continue;
      if (typeof c.file === 'string' && TEMPLATE_PATH.test(c.file) && typeof c.after === 'string') {
        proposedTemplates.push({ path: c.file, text: c.after });
      } else if (c.file === 'playout.json' && typeof c.replace === 'string') {
        if (c.find === undefined) rawJson = lf(c.replace);
        else {
          const at = rawJson.indexOf(lf(c.find));
          if (at >= 0) rawJson = rawJson.slice(0, at) + lf(c.replace) + rawJson.slice(at + lf(c.find).length);
        }
      }
    }
    try {
      const parsed = JSON.parse(rawJson);
      if (parsed && typeof parsed === 'object') {
        proposedPlaybook = structuredClone(parsed.playbook ?? proposedPlaybook);
        if (typeof parsed.unit === 'string') unit = parsed.unit;
        if (parsed.allowance && typeof parsed.allowance === 'object') allowance = parsed.allowance;
      }
    } catch {
      throw bad('The proposed playout.json changes do not produce valid JSON.');
    }
  } else if (body.playbook && typeof body.playbook === 'object') {
    proposedPlaybook = { ...proposedPlaybook, ...structuredClone(body.playbook) };
    if (typeof body.unit === 'string' && body.unit.trim()) unit = body.unit.trim();
    if (body.allowance && typeof body.allowance === 'object') allowance = { ...allowance, ...body.allowance };
    if (Array.isArray(body.templates)) proposedTemplates = body.templates;
  } else {
    throw bad('Send "playbook", "proposalId", "presetId", or "bundle" to preview.');
  }

  let templateText = baseSettings.templateText;
  if (typeof body.templateText === 'string') {
    templateText = body.templateText;
  } else if (proposedPlaybook.template) {
    const matchedTpl = proposedTemplates.find((t) => t.path === proposedPlaybook.template);
    if (matchedTpl) templateText = matchedTpl.text;
    else if (R.BUILT_IN_TEMPLATES.includes(proposedPlaybook.template)) templateText = undefined;
  }

  const proposedSettings = {
    ...baseSettings,
    unit,
    allowance,
    playbook: proposedPlaybook,
    ...(templateText !== undefined ? { templateText } : {}),
  };
  return { proposedSettings, proposedPlaybook, proposedTemplates, unit, allowance };
}

/**
 * Creates the Wave 2 Playbook HTTP package descriptor for `registerHttpPackage` or `startServer({ deps: { packages } })`.
 */
export function createPlaybookPackage() {
  return {
    name: 'playbook',
    routes: [
      {
        method: 'POST',
        path: '/api/projects/:p/playbook/preview',
        action: 'read',
        priority: 'before',
        handler: ({ params, body }, helpers) => {
          const dir = helpers.projectDirOf(params.p);
          const project = helpers.projectOf(dir);
          if (body.base !== undefined && body.base !== project.revision) {
            throw helpers.conflict(helpers.STALE_MESSAGE);
          }
          const { proposedSettings, proposedPlaybook, proposedTemplates } = resolveProposedFromBody(dir, project, body, helpers);
          const records = allFeatureRecords(dir);
          if (body.snapshotId && !records.some((r) => r.id === body.snapshotId)) {
            throw helpers.missing(`There is no feature snapshot "${body.snapshotId}".`);
          }
          const { roles } = readPlaybookRoles(dir);
          const simulation = simulatePlaybookTrial(records, project.settings, proposedSettings, {
            selectedId: body.snapshotId ?? null,
            knownKits: knownKitsForProject(project),
            assignedRoles: roles,
          });
          const changed = changedPlaybookParts(project.settings, proposedSettings, proposedTemplates.map((t) => t.path));
          return {
            revision: project.revision,
            proposedDigest: proposalCanonicalDigest(proposedPlaybook, proposedTemplates),
            parts: changed.parts,
            requiredSeats: changed.requiredSeats,
            jointRequired: changed.jointRequired,
            ...simulation,
          };
        },
      },
      {
        method: 'GET',
        path: '/api/projects/:p/playbook/export',
        action: 'read',
        priority: 'before',
        handler: ({ params, query, res }, helpers) => {
          const dir = helpers.projectDirOf(params.p);
          const project = helpers.projectOf(dir);
          const bundle = createPortableBundle(project.settings, {
            templateText: project.settings.templateText ?? null,
            kitRefs: projectKitRefs(project),
          });
          if (query.get('download') === '1') {
            const filename = `${slugify(project.name, 'playbook')}-playbook.json`;
            helpers.sendDownload(res, filename, bundle, 'application/json');
            return;
          }
          return bundle;
        },
      },
      {
        method: 'POST',
        path: '/api/projects/:p/playbook/import',
        action: 'playbook.import',
        priority: 'before',
        handler: ({ params, person, body }, helpers) => {
          helpers.requireOwner(person);
          const dir = helpers.projectDirOf(params.p);
          const project = helpers.projectOf(dir);
          const rawSize = Buffer.byteLength(JSON.stringify(body ?? {}), 'utf8');
          if (rawSize > MAX_BUNDLE_BYTES) throw helpers.bad('Playbook bundle exceeds 256 KB limit.');

          let bundle = body.bundle;
          if (!bundle && body.presetId) {
            const preset = PLAYBOOK_PRESETS.find((p) => p.id === body.presetId);
            if (!preset) throw helpers.missing(`There is no preset "${body.presetId}".`);
            bundle = {
              v: BUNDLE_SCHEMA_VERSION,
              kind: 'playout-playbook-bundle',
              name: preset.label,
              unit: preset.unit,
              playbook: preset.playbook,
              templates: [],
              kitRefs: [],
            };
          }
          const { roles } = readPlaybookRoles(dir);
          const check = validatePortableBundle(bundle, {
            knownKits: knownKitsForProject(project),
            assignedRoles: roles,
          });
          if (!check.ok) {
            return {
              ok: false,
              errors: check.errors,
              missingBindings: check.missingBindings,
            };
          }

          const proposedPlaybook = structuredClone(bundle.playbook ?? {});
          if (bundle.scale) proposedPlaybook.scale = structuredClone(bundle.scale);
          const templates = structuredClone(bundle.templates ?? []);
          const proposedSettings = {
            ...project.settings,
            ...(bundle.unit ? { unit: bundle.unit } : {}),
            playbook: proposedPlaybook,
            ...(templates.find((t) => t.path === proposedPlaybook.template)
              ? { templateText: templates.find((t) => t.path === proposedPlaybook.template).text }
              : {}),
          };
          const diff = diffPlaybooks(project.settings.playbook ?? {}, proposedPlaybook, templates.map((t) => t.path));
          const changed = changedPlaybookParts(project.settings, proposedSettings, templates.map((t) => t.path));
          const trial = simulatePlaybookTrial(allFeatureRecords(dir), project.settings, proposedSettings, {
            selectedId: body.snapshotId ?? null,
            knownKits: knownKitsForProject(project),
            assignedRoles: roles,
          });
          const bundleDigest = proposalCanonicalDigest(proposedPlaybook, templates);
          const changes = buildSettingsChanges(project.settings, proposedSettings, templates, dir);

          let proposal = null;
          // A proposal is based on the settings the person read (section 6).
          if (body.createProposal === true) assertBase(body.base, project.revision);
          if (body.createProposal === true) {
            const proposals = readPlaybookProposals(dir);
            const now = new Date().toISOString();
            proposal = {
              id: `pbp-${crypto.randomUUID().slice(0, 8)}`,
              title: typeof body.title === 'string' && body.title.trim() ? body.title.trim() : `Import ${bundle.name || 'playbook'}`,
              reason: typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim() : `Imported from ${bundle.name || 'bundle'}.`,
              source: body.presetId ? 'preset' : 'import',
              baseRevision: project.revision,
              digest: bundleDigest,
              proposedPlaybook,
              proposedUnit: bundle.unit ?? project.settings.unit,
              templates,
              changes,
              parts: changed.parts,
              missingBindings: check.missingBindings,
              trial: {
                hasPastSlices: trial.hasPastSlices,
                noHistoricalTrial: trial.noHistoricalTrial,
                comparedCount: trial.comparedCount,
                wouldFailCount: trial.wouldFailCount,
                recordedAt: now,
              },
              created: { by: person.name, seat: person.seat, identity: person.identity, at: now },
              approvals: [],
              status: 'open',
            };
            proposals.push(proposal);
            writePlaybookProposals(dir, proposals);
          }

          return {
            ok: true,
            revision: project.revision,
            bundleDigest,
            errors: [],
            missingBindings: check.missingBindings,
            diff,
            parts: changed.parts,
            requiredSeats: changed.requiredSeats,
            jointRequired: changed.jointRequired,
            trial,
            changes,
            proposedPlaybook,
            templates,
            ...(proposal ? { proposal } : {}),
          };
        },
      },
      {
        method: 'GET',
        path: '/api/projects/:p/playbook/proposals',
        action: 'read',
        priority: 'before',
        handler: ({ params }, helpers) => {
          const dir = helpers.projectDirOf(params.p);
          const project = helpers.projectOf(dir);
          const proposals = readPlaybookProposals(dir).map((p) => {
            const ownership = checkPartOwnership({ parts: p.parts ?? [], person: null, approvals: p.approvals ?? [] });
            return { ...p, readyToApply: ownership.ok, missingApprovals: ownership.missing };
          });
          return {
            revision: project.revision,
            presets: PLAYBOOK_PRESETS,
            proposals,
            ...sanitizedRolesView(readPlaybookRoles(dir)),
          };
        },
      },
      {
        method: 'POST',
        path: '/api/projects/:p/playbook/proposals',
        action: 'op',
        priority: 'before',
        handler: ({ params, person, body }, helpers) => {
          const dir = helpers.projectDirOf(params.p);
          const project = helpers.projectOf(dir);
          const check = helpers.checkBaseAndRequest({
            dir,
            scope: 'project',
            requestId: body.requestId,
            payload: { op: 'createProposal', body },
            base: body.base,
            current: project.revision,
            requireBase: true,
          });
          if (check.duplicate) return check.response;

          const { proposedSettings, proposedPlaybook, proposedTemplates, unit, allowance } = resolveProposedFromBody(dir, project, body, helpers);
          const validation = validatePlaybook(proposedPlaybook);
          if (!validation.ok) {
            const first = validation.errors[0];
            throw helpers.bad(first.guarantee
              ? `${first.msg} Guarantee ${first.guarantee}: ${first.guaranteeText} Instead: ${first.alternative}`
              : first.msg);
          }

          const changed = changedPlaybookParts(project.settings, proposedSettings, proposedTemplates.map((t) => t.path));
          if (!changed.parts.length) throw helpers.bad('This proposal makes no change to the playbook.');

          const { roles } = readPlaybookRoles(dir);
          const trial = simulatePlaybookTrial(allFeatureRecords(dir), project.settings, proposedSettings, {
            selectedId: body.snapshotId ?? null,
            knownKits: knownKitsForProject(project),
            assignedRoles: roles,
          });

          const now = new Date().toISOString();
          const digest = proposalCanonicalDigest(proposedPlaybook, proposedTemplates);
          const proposal = {
            id: `pbp-${crypto.randomUUID().slice(0, 8)}`,
            title: typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 120) : 'Playbook update',
            reason: typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim().slice(0, 500) : 'Proposed playbook update.',
            source: body.source ?? (body.presetId ? 'preset' : body.bundle ? 'import' : 'manual'),
            baseRevision: project.revision,
            digest,
            proposedPlaybook,
            proposedUnit: unit,
            proposedAllowance: allowance,
            templates: proposedTemplates,
            changes: buildSettingsChanges(project.settings, proposedSettings, proposedTemplates, dir),
            parts: changed.parts,
            missingBindings: trial.missingBindings,
            trial: {
              hasPastSlices: trial.hasPastSlices,
              noHistoricalTrial: trial.noHistoricalTrial,
              comparedCount: trial.comparedCount,
              wouldFailCount: trial.wouldFailCount,
              recordedAt: now,
            },
            created: { by: person.name, seat: person.seat, identity: person.identity, at: now },
            approvals: [],
            status: 'open',
          };
          const proposals = readPlaybookProposals(dir);
          proposals.push(proposal);
          writePlaybookProposals(dir, proposals);
          const response = { proposal, trial, revision: project.revision };
          if (body.requestId) {
            helpers.saveRequestReceipt(dir, 'project', {
              requestId: body.requestId,
              payloadHash: check.payloadHash,
              op: 'createProposal',
              by: person.name,
              seat: person.seat,
              at: now,
              version: proposal.digest,
              response,
            });
          }
          return response;
        },
      },
      {
        method: 'POST',
        path: '/api/projects/:p/playbook/proposals/:id/approve',
        action: 'op',
        priority: 'before',
        handler: ({ params, person, body }, helpers) => {
          const dir = helpers.projectDirOf(params.p);
          const project = helpers.projectOf(dir);
          const proposals = readPlaybookProposals(dir);
          const proposal = proposals.find((p) => p.id === params.id);
          if (!proposal) throw helpers.missing(`There is no playbook proposal "${params.id}".`);
          if (proposal.status === 'applied') throw helpers.conflict('This proposal was already applied.');

          const check = helpers.checkBaseAndRequest({
            dir,
            scope: 'project',
            requestId: body.requestId,
            payload: { op: 'approveProposal', id: proposal.id, outcome: body.outcome ?? 'approve', part: body.part ?? 'all', reason: body.reason ?? '' },
            base: body.base ?? body.proposalDigest, // the proposal as the person read it
            current: proposal.digest,
            requireBase: true,
          });
          if (check.duplicate) return check.response;

          if (body.proposalDigest !== undefined && body.proposalDigest !== proposal.digest) {
            throw helpers.conflict(helpers.STALE_MESSAGE);
          }
          if (proposal.baseRevision && proposal.baseRevision !== project.revision) {
            throw helpers.conflict(helpers.STALE_MESSAGE);
          }

          const outcome = body.outcome === 'reject' ? 'reject' : 'approve';
          const seat = person.seat;
          if (!holds(seat, ['product', 'engineering', 'lead'])) {
            throw new helpers.HttpError(403, 'Pick product, engineering, or lead seat to review this proposal.');
          }
          const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 500) : '';
          const now = new Date().toISOString();

          // Prevent the same human identity from supplying both product and engineering approvals on a joint proposal.
          if (outcome === 'approve' && person.identity) {
            const other = (proposal.approvals ?? []).find(
              (a) => a.outcome === 'approve' && a.identity === person.identity && a.seat !== seat,
            );
            if (other) {
              throw helpers.conflict(`You already approved this proposal as ${other.seat}. Waiting for a second person to approve as ${seat}.`);
            }
          }

          const entry = {
            part: typeof body.part === 'string' && body.part.trim() ? body.part.trim() : 'all',
            by: person.name,
            seat,
            role: seat,
            identity: person.identity ?? `${seat}:${person.name}`,
            outcome,
            reason: reason || (proposal.trial?.noHistoricalTrial ? 'Approved with no historical trial.' : 'Approved.'),
            noHistoricalTrial: Boolean(proposal.trial?.noHistoricalTrial),
            proposalDigest: proposal.digest,
            at: now,
          };

          proposal.approvals = [
            ...(proposal.approvals ?? []).filter((a) => !(a.seat === seat && a.identity === entry.identity)),
            entry,
          ];

          const ownership = checkPartOwnership({ parts: proposal.parts ?? [], person: null, approvals: proposal.approvals });
          if (outcome === 'reject') proposal.status = 'rejected';
          else if (ownership.ok) proposal.status = 'approved';

          writePlaybookProposals(dir, proposals);
          const response = {
            proposal: { ...proposal, readyToApply: ownership.ok, missingApprovals: ownership.missing },
          };
          if (body.requestId) {
            helpers.saveRequestReceipt(dir, 'project', {
              requestId: body.requestId,
              payloadHash: check.payloadHash,
              op: 'approveProposal',
              by: person.name,
              seat: person.seat,
              at: now,
              version: proposal.digest,
              response,
            });
          }
          return response;
        },
      },
      {
        method: 'POST',
        path: '/api/projects/:p/playbook/proposals/:id/apply',
        action: 'playbook.apply',
        priority: 'before',
        handler: ({ params, person, body }, helpers) => {
          helpers.requireOwner(person);
          const dir = helpers.projectDirOf(params.p);
          const project = helpers.projectOf(dir);
          const proposals = readPlaybookProposals(dir);
          const proposal = proposals.find((p) => p.id === params.id);
          if (!proposal) throw helpers.missing(`There is no playbook proposal "${params.id}".`);

          const state = helpers.prepareSettingsWrite(dir, { base: body.base, requestId: body.requestId, required: true });
          if (state.duplicate) {
            const receipt = helpers.commitSettings(dir, state);
            return { project: helpers.projectOf(dir), receipt, replayed: true };
          }
          if (body.proposalDigest !== undefined && body.proposalDigest !== proposal.digest) {
            throw helpers.conflict(helpers.STALE_MESSAGE);
          }

          const validation = validatePlaybook(proposal.proposedPlaybook ?? {});
          if (!validation.ok) throw helpers.bad(validation.errors[0].msg);

          const ownership = checkPartOwnership({
            parts: proposal.parts ?? [],
            person,
            approvals: proposal.approvals ?? [],
          });
          if (!ownership.ok) {
            const needsSecond = ownership.missing.some((m) => m.needs.includes('second-person') || m.needs.length === 2);
            throw new helpers.HttpError(needsSecond ? 409 : 403, ownership.reason);
          }

          const who = helpers.actor(person.name, person.seat);
          // Pin legacy active slices to the old playbook before changing project defaults.
          const pinnedFeatures = pinLegacyActiveSlices(dir, project.settings, project.revision, who);

          const nextSettings = { ...project.settings };
          delete nextSettings.templateText;
          nextSettings.playbook = structuredClone(proposal.proposedPlaybook);
          if (proposal.proposedUnit) nextSettings.unit = proposal.proposedUnit;
          if (proposal.proposedAllowance && body.applyAllowance === true) nextSettings.allowance = proposal.proposedAllowance;

          const files = new Map();
          for (const tpl of proposal.templates ?? []) {
            files.set(tpl.path, tpl.text);
          }
          files.set('playout.json', `${JSON.stringify(nextSettings, null, 2)}\n`);

          const approverNames = [...new Set((proposal.approvals ?? []).filter((a) => a.outcome === 'approve').map((a) => `${a.by} (${a.seat})`))];
          const trialTag = proposal.trial?.noHistoricalTrial ? ' [no historical trial]' : '';
          const reasonLine = [
            typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim() : proposal.reason,
            approverNames.length ? `Backed by: ${approverNames.join(', ')}.` : null,
          ].filter(Boolean).join(' ') + trialTag;

          const why = Object.fromEntries([...files.keys()].map((f) => [f, reasonLine]));
          const receipt = helpers.commitSettings(dir, state, files, {
            who,
            via: 'playbook',
            proposedBy: proposal.created?.by,
            why,
          });

          proposal.status = 'applied';
          proposal.appliedAt = who.at;
          proposal.appliedBy = person.name;
          proposal.receiptId = receipt?.id ?? null;
          proposal.pinnedFeatures = pinnedFeatures;
          writePlaybookProposals(dir, proposals);

          const updated = readProject(dir);
          return {
            settings: updated.settings,
            revision: updated.revision,
            receipt,
            proposal,
            pinnedFeatures,
          };
        },
      },
      {
        method: 'GET',
        path: '/api/projects/:p/playbook/roles',
        action: 'read',
        priority: 'before',
        handler: ({ params }, helpers) => {
          const dir = helpers.projectDirOf(params.p);
          helpers.projectOf(dir);
          return sanitizedRolesView(readPlaybookRoles(dir));
        },
      },
      {
        method: 'POST',
        path: '/api/projects/:p/playbook/roles',
        action: 'playbook.apply',
        priority: 'before',
        handler: ({ params, person, body }, helpers) => {
          helpers.requireOwner(person);
          helpers.requireSeat(person, ['lead'], 'Only the lead seat can assign custom backing roles.');
          const dir = helpers.projectDirOf(params.p);
          helpers.projectOf(dir);
          const role = typeof body.role === 'string' ? body.role.trim().toLowerCase() : '';
          if (!ROLE_ID_RE.test(role) || ['product', 'engineering', 'lead', 'owner'].includes(role)) {
            throw helpers.bad('Name a custom backing role such as "design" or "qa".');
          }
          const identity = typeof body.identity === 'string' ? body.identity.trim() : '';
          if (!/^(?:owner|visitor):[\w-]+$/.test(identity)) {
            throw helpers.bad('Provide a stable joined identity (owner:... or visitor:...) rather than a free-form name.');
          }
          const data = readPlaybookRoles(dir);
          assertBase(body.base, data.base ?? 'none');
          const current = Array.isArray(data.roles[role]) ? data.roles[role] : [];
          if (body.remove === true) {
            data.roles[role] = current.filter((e) => e.identity !== identity);
          } else {
            const label = typeof body.label === 'string' && body.label.trim() ? body.label.trim().slice(0, 80) : identity;
            const entry = { identity, label, assignedBy: person.name, at: new Date().toISOString() };
            data.roles[role] = [...current.filter((e) => e.identity !== identity), entry];
          }
          writePlaybookRoles(dir, data);
          return sanitizedRolesView(data);
        },
      },
      {
        method: 'POST',
        path: '/api/projects/:p/playbook/invites',
        action: 'playbook.apply',
        priority: 'before',
        handler: ({ params, person, body }, helpers) => {
          helpers.requireOwner(person);
          helpers.requireSeat(person, ['lead'], 'Only the lead seat can issue backer invites.');
          const dir = helpers.projectDirOf(params.p);
          helpers.projectOf(dir);
          const role = typeof body.role === 'string' ? body.role.trim().toLowerCase() : '';
          if (!ROLE_ID_RE.test(role) || ['product', 'engineering', 'lead', 'owner'].includes(role)) {
            throw helpers.bad('Name a custom backing role such as "design" or "qa".');
          }
          const label = typeof body.label === 'string' && body.label.trim() ? body.label.trim().slice(0, 80) : role;
          const code = crypto.randomBytes(12).toString('base64url');
          const invite = {
            id: `inv-${crypto.randomUUID().slice(0, 8)}`,
            role,
            label,
            codeHash: sha256(code),
            createdBy: person.name,
            at: new Date().toISOString(),
            claimedBy: null,
            claimedAt: null,
          };
          const data = readPlaybookRoles(dir);
          data.invites.push(invite);
          writePlaybookRoles(dir, data);
          return {
            invite: { id: invite.id, role: invite.role, label: invite.label, at: invite.at, claimed: false },
            code,
          };
        },
      },
      {
        method: 'POST',
        path: '/api/projects/:p/playbook/invites/claim',
        action: 'op',
        priority: 'before',
        handler: ({ params, person, body }, helpers) => {
          const dir = helpers.projectDirOf(params.p);
          helpers.projectOf(dir);
          const code = typeof body.code === 'string' ? body.code.trim() : '';
          if (!code) throw helpers.bad('Provide an invite code.');
          const givenHash = sha256(code);
          const data = readPlaybookRoles(dir);
          const invite = data.invites.find((i) => !i.claimedBy && sameHash(i.codeHash, givenHash));
          if (!invite) throw helpers.conflict('That backer invite code is invalid or already claimed.');
          const now = new Date().toISOString();
          invite.claimedBy = person.identity;
          invite.claimedAt = now;
          const list = Array.isArray(data.roles[invite.role]) ? data.roles[invite.role] : [];
          data.roles[invite.role] = [
            ...list.filter((e) => e.identity !== person.identity),
            { identity: person.identity, label: person.name || invite.label, assignedBy: invite.createdBy, at: now },
          ];
          writePlaybookRoles(dir, data);
          return {
            claimed: { id: invite.id, role: invite.role, identity: person.identity },
            roles: sanitizedRolesView(data).roles,
          };
        },
      },
    ],
    operations: [
      {
        name: 'requestDeparture',
        args: ['object'],
        run: (record, [input], who, settings) => requestDeparture(record, input, who, settings),
      },
      {
        name: 'approveDeparture',
        args: ['string', 'string?'],
        run: (record, [departureId, decision], who, settings, _logLines, ctx) => {
          const roles = assignedRolesFor(ctx.dir, who.identity);
          return approveDeparture(record, departureId, decision ?? 'approved', who, settings, roles);
        },
      },
      {
        name: 'setSlotAnswer',
        args: ['object'],
        run: (record, [input], who, settings) => setSlotAnswer(record, input, who, settings),
      },
      {
        name: 'backRole',
        args: ['string', 'string', 'string'],
        run: (record, [commentId, role, outcome], who, settings, _logLines, ctx) => {
          const roles = assignedRolesFor(ctx.dir, who.identity);
          return backRole(record, commentId, role, outcome, who, settings, roles);
        },
      },
      {
        name: 'pinPlaybook',
        args: ['object?'],
        ownerOnly: true,
        run: (record, [opts], who, settings, _logLines, ctx) => {
          const project = readProject(ctx.dir);
          return pinPlaybook(record, settings, opts?.revision ?? project.revision, who);
        },
      },
    ],
    settingsValidators: [
      {
        id: 'playbook-settings',
        validate: validatePlaybookSettingsWrite,
      },
    ],
  };
}

export {
  playbookPolicyAdapter,
  playbookReadyChecks,
  playbookRenderExtension,
};
