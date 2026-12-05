// Persistent storage for project profiles, immutable revisions, proposals, interview drafts, freshness settings, and exports.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  DEFAULT_FRESHNESS_INTERVAL_MS,
  DEFAULT_HANDOVER_MAX_AGE_DAYS,
  PROFILE_SCHEMA_VERSION,
  computeProfileDigest,
  computeProfileImpact,
  diffProfiles,
  isHandoverOverdue,
  normalizeProfile,
  parseProfileMarkdown,
  profileFootingLine,
  renderAgentsInterfaceSection,
  serializeCatalogJson,
  serializeProfileMarkdown,
  validateProfile,
} from '../core/profile.js';
import { HttpError } from './session.js';
import { sanitizer } from './migrate.js';
import {
  StoreError,
  assertBase,
  commitTransaction,
  fileRevision,
  findRequestReceipt,
  hashRequestPayload,
  isValidRequestId,
  listFeatures,
  readJson,
  readRecord,
  readText,
  recoverTransactions,
  resolveSafePath,
  withProjectLock,
  writeFileAtomic,
  writeJson,
} from './store.js';

export const STALE_PROFILE_MESSAGE = 'This changed. Review the latest version.';

const DIGEST_RE = /^[a-f0-9]{12,64}$/;
const PROPOSAL_ID_RE = /^[a-z0-9][a-z0-9-]{0,79}$/;
const MAX_PROPOSALS = 60;

const profileRoot = (dir) => path.join(path.resolve(dir), '.playout', 'profile');
const currentFile = (dir) => path.join(profileRoot(dir), 'current.json');
const revisionsDir = (dir) => path.join(profileRoot(dir), 'revisions');
const revisionDir = (dir, digest) => path.join(revisionsDir(dir), digest);
const proposalsDir = (dir) => path.join(profileRoot(dir), 'proposals');
const interviewDraftFile = (dir) => path.join(profileRoot(dir), 'interview-draft.json');
const freshnessFile = (dir) => path.join(profileRoot(dir), 'freshness.json');

export function isValidDigest(digest) {
  return typeof digest === 'string' && DIGEST_RE.test(digest);
}

export function isValidProposalId(id) {
  return typeof id === 'string' && PROPOSAL_ID_RE.test(id);
}

// ---------- current pointer & immutable revisions ----------

export function readCurrentPointer(dir) {
  recoverTransactions(dir);
  const pointer = readJson(currentFile(dir), null);
  if (!pointer || !isValidDigest(pointer.digest)) return null;
  return pointer;
}

export function readProfileRevision(dir, digest) {
  recoverTransactions(dir);
  if (!isValidDigest(digest)) return null;
  const folder = revisionDir(dir, digest);
  const mdPath = path.join(folder, 'PROFILE.md');
  const catPath = path.join(folder, 'catalog.json');
  const mdText = readText(mdPath);
  const catText = readText(catPath);
  if (mdText === null || catText === null) return null;
  const { meta, body } = parseProfileMarkdown(mdText);
  const catalogDoc = JSON.parse(catText);
  const catalog = Array.isArray(catalogDoc?.entries) ? catalogDoc.entries : (Array.isArray(catalogDoc) ? catalogDoc : []);
  const { catalogCount: _count, ...restMeta } = meta;
  const profile = normalizeProfile({ ...restMeta, catalog }, { computeDigest: false });
  profile.digest = meta.digest || digest;
  return {
    profile,
    markdown: mdText,
    catalogJson: catText,
    body,
  };
}

export function readCurrentProfile(dir) {
  const pointer = readCurrentPointer(dir);
  if (!pointer) return null;
  return readProfileRevision(dir, pointer.digest);
}

export function listProfileRevisions(dir) {
  recoverTransactions(dir);
  const folder = revisionsDir(dir);
  if (!fs.existsSync(folder)) return [];
  const entries = fs.readdirSync(folder, { withFileTypes: true })
    .filter((d) => d.isDirectory() && isValidDigest(d.name));
  const out = [];
  for (const entry of entries) {
    try {
      const rev = readProfileRevision(dir, entry.name);
      if (!rev) continue;
      const p = rev.profile;
      out.push({
        digest: p.digest,
        parentDigest: p.parentDigest ?? null,
        route: p.route,
        date: p.date,
        author: p.author,
        reason: p.reason,
        footingLine: profileFootingLine(p),
        catalogCount: p.catalog.length,
        stackCount: p.stack.length,
      });
    } catch {
      // Skip unreadable or partial revision folders.
    }
  }
  return out.sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

/**
 * Prepares the `.playout/` relative file pairs for committing an immutable profile revision and updating `current.json`.
 * Can be combined with a feature record inside a single `commitTransaction(...)` call!
 */
export function profileCommitFiles(dir, rawProfile) {
  const profile = normalizeProfile(rawProfile, { computeDigest: true });
  const check = validateProfile(profile);
  if (!check.ok) {
    throw new HttpError(400, `Profile is invalid: ${check.errors.slice(0, 3).map((e) => e.msg).join(' ')}`);
  }
  const digest = computeProfileDigest(profile);
  profile.digest = digest;

  const mdRel = `profile/revisions/${digest}/PROFILE.md`;
  const catRel = `profile/revisions/${digest}/catalog.json`;
  const curRel = 'profile/current.json';

  const mdText = serializeProfileMarkdown(profile);
  const catText = serializeCatalogJson(profile);

  // Revisions are immutable once written; verify identical content if digest already exists on disk.
  const existingMd = readText(path.join(revisionDir(dir, digest), 'PROFILE.md'));
  const files = [];
  if (existingMd === null) {
    files.push([mdRel, mdText], [catRel, catText]);
  }
  const pointer = {
    v: PROFILE_SCHEMA_VERSION,
    digest,
    updatedAt: profile.date,
    route: profile.route,
    author: profile.author,
    reason: profile.reason,
    parentDigest: profile.parentDigest ?? null,
    footingLine: profileFootingLine(profile),
  };
  files.push([curRel, `${JSON.stringify(pointer, null, 2)}\n`]);
  return { profile, pointer, files, markdown: mdText, catalogJson: catText };
}

/**
 * Atomically commits a new profile revision (and optional proposal status update + feature record) using
 * the recoverable cross-file transaction journal. Enforces `baseDigest` (409) and `requestId` replay-once.
 */
export function commitProfileRevision(
  dir,
  rawProfile,
  {
    baseDigest,
    requestId,
    who,
    reason,
    proposalId = null,
    prepareFeatureRecord,
    extraFiles = [],
    affected = [],
    afterFiles,
  } = {},
) {
  recoverTransactions(dir);
  const current = readCurrentPointer(dir);
  const currentDigest = current?.digest ?? null;
  const proposal = proposalId ? readProposal(dir, proposalId) : null;

  const { date: _ignoreDate, digest: _ignoreDigest, parentDigest: _ignoreParent, ...logicalProfile } = normalizeProfile(rawProfile, { computeDigest: false });
  const payload = {
    op: 'profile-commit',
    proposalId: proposalId ?? null,
    reason: reason ?? rawProfile?.reason ?? null,
    logicalHash: hashRequestPayload(logicalProfile),
    featureId: proposal?.featureId ?? null,
  };
  let payloadHash = null;
  if (requestId !== undefined) {
    if (!isValidRequestId(requestId)) throw new StoreError(400, 'Give the request a valid request ID.');
    payloadHash = hashRequestPayload(payload);
    const existing = findRequestReceipt(dir, 'project', requestId);
    if (existing) {
      if (existing.payloadHash !== payloadHash) {
        throw new HttpError(409, 'That request ID was already used for a different change.');
      }
      return { ...existing.response, replayed: true };
    }
  }

  if (baseDigest !== undefined) {
    const expected = baseDigest === '' ? null : baseDigest;
    if (expected !== currentDigest) {
      throw new HttpError(409, STALE_PROFILE_MESSAGE);
    }
  }

  if (proposalId && proposal?.status !== 'open') {
    throw new HttpError(409, 'That proposal is already closed.');
  }
  if (proposal && proposal.baseDigest !== currentDigest) {
    throw new HttpError(409, 'The project profile changed after this proposal. Review the current profile and submit a new change.');
  }

  const prevRev = currentDigest ? readProfileRevision(dir, currentDigest) : null;
  const prepared = profileCommitFiles(dir, {
    ...rawProfile,
    parentDigest: currentDigest,
    ...(reason ? { reason } : {}),
    ...(who?.by ? { author: who.by } : {}),
  });

  const files = [...prepared.files, ...extraFiles];
  if (proposal) {
    const updated = {
      ...proposal,
      status: 'applied',
      appliedAt: prepared.profile.date,
      appliedBy: who?.by ?? prepared.profile.author,
      appliedSeat: who?.seat ?? 'engineering',
      appliedDigest: prepared.profile.digest,
      applyReason: reason ?? prepared.profile.reason,
    };
    files.push([`profile/proposals/${proposalId}.json`, `${JSON.stringify(updated, null, 2)}\n`]);
  }

  const diff = diffProfiles(prevRev?.profile ?? null, prepared.profile);
  const impact = readProjectImpact(dir, diff, prepared.profile);
  const featureRecord = prepareFeatureRecord?.(prepared.profile) ?? null;
  const response = {
    profile: prepared.profile,
    pointer: prepared.pointer,
    diff,
    impact,
    ...(featureRecord?.returnedForRevision ? { returnedForRevision: true } : {}),
  };

  commitTransaction(dir, {
    files,
    featureRecord,
    audit: {
      at: prepared.profile.date,
      by: who?.by ?? prepared.profile.author,
      seat: who?.seat ?? 'engineering',
      op: proposalId ? 'profile-apply' : 'profile-commit',
      reason: reason ?? prepared.profile.reason,
      affected: [...new Set(['profile', prepared.profile.digest, ...affected])],
      version: prepared.profile.digest,
      ...(requestId ? { requestId } : {}),
    },
    ...(requestId ? {
      request: {
        scope: 'project',
        requestId,
        payloadHash,
        op: 'profile-commit',
        by: who?.by ?? prepared.profile.author,
        seat: who?.seat ?? 'engineering',
        at: prepared.profile.date,
        version: prepared.profile.digest,
        response,
      },
    } : {}),
    afterFiles,
  });

  return response;
}

// ---------- proposals ----------

export function newProposalId(prefix = 'prop') {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
}

export function readProposal(dir, id) {
  recoverTransactions(dir);
  if (!isValidProposalId(id)) return null;
  return readJson(path.join(proposalsDir(dir), `${id}.json`), null);
}

export function listProposals(dir) {
  recoverTransactions(dir);
  const folder = proposalsDir(dir);
  if (!fs.existsSync(folder)) return [];
  const items = [];
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    const id = entry.name.slice(0, -5);
    if (!isValidProposalId(id)) continue;
    try {
      const data = readJson(path.join(folder, entry.name), null);
      if (data) items.push(data);
    } catch {
      // Ignore damaged proposal file.
    }
  }
  return items.sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
}

export function saveProposal(dir, proposal) {
  if (!proposal || !isValidProposalId(proposal.id)) {
    throw new StoreError(400, 'Proposal requires a valid id.');
  }
  const folder = proposalsDir(dir);
  fs.mkdirSync(folder, { recursive: true });
  writeJson(path.join(folder, `${proposal.id}.json`), proposal);

  // Prune oldest closed proposals past cap so the folder stays bounded.
  const all = listProposals(dir);
  if (all.length > MAX_PROPOSALS) {
    const stale = all.filter((p) => p.status !== 'open').slice(MAX_PROPOSALS);
    for (const item of stale) {
      fs.rmSync(path.join(folder, `${item.id}.json`), { force: true });
    }
  }
  return proposal;
}

export function dismissProposal(dir, id, { by, seat, at = new Date().toISOString() }) {
  const existing = readProposal(dir, id);
  if (!existing) throw new HttpError(404, `There is no profile proposal "${id}".`);
  if (existing.status !== 'open') throw new HttpError(409, 'That proposal is already closed.');
  const updated = { ...existing, status: 'dismissed', dismissedAt: at, dismissedBy: by, dismissedSeat: seat };
  const featureId = existing.featureId;
  const record = featureId && listFeatures(dir).some((feature) => feature.id === featureId) ? readRecord(dir, featureId) : null;
  if (record?.profilePendingCorrection?.status === 'pending' && record.profilePendingCorrection.proposalId === id) {
    delete record.profilePendingCorrection;
    delete record.assumptionResolutions;
    record.updated = at;
    commitTransaction(dir, {
      files: [[`profile/proposals/${id}.json`, `${JSON.stringify(updated, null, 2)}\n`]],
      featureRecord: { id: featureId, record, logEntry: { at, by, seat, op: 'profile-correction-dismissed', args: { proposalId: id } } },
    });
  } else {
    saveProposal(dir, updated);
  }
  return updated;
}

// ---------- partial interview draft ----------

export function readInterviewDraft(dir) {
  return readJson(interviewDraftFile(dir), null);
}

export function saveInterviewDraft(dir, { answers = {}, by, seat, updatedAt = new Date().toISOString() }) {
  const clean = {
    platforms: String(answers.platforms ?? '').slice(0, 600),
    framework: String(answers.framework ?? '').slice(0, 600),
    minOS: String(answers.minOS ?? '').slice(0, 400),
    designSystem: String(answers.designSystem ?? '').slice(0, 600),
    fixed: String(answers.fixed ?? '').slice(0, 2000),
  };
  const draft = { v: PROFILE_SCHEMA_VERSION, answers: clean, by, seat, updatedAt };
  writeJson(interviewDraftFile(dir), draft);
  return draft;
}

// ---------- freshness configuration & state ----------

export function readFreshnessConfig(dir) {
  const stored = readJson(freshnessFile(dir), null) ?? {};
  return {
    v: PROFILE_SCHEMA_VERSION,
    watchEnabled: Boolean(stored.watchEnabled),
    intervalMs: Number.isFinite(stored.intervalMs) && stored.intervalMs >= 5000 ? stored.intervalMs : DEFAULT_FRESHNESS_INTERVAL_MS,
    handoverMaxAgeDays: Number.isFinite(stored.handoverMaxAgeDays) && stored.handoverMaxAgeDays >= 1 ? stored.handoverMaxAgeDays : DEFAULT_HANDOVER_MAX_AGE_DAYS,
    lastCheckedAt: stored.lastCheckedAt ?? null,
    lastFingerprint: stored.lastFingerprint ?? null,
    staleDetected: Boolean(stored.staleDetected),
  };
}

export function writeFreshnessConfig(dir, patch = {}) {
  const prev = readFreshnessConfig(dir);
  const next = {
    ...prev,
    ...(patch.watchEnabled !== undefined ? { watchEnabled: Boolean(patch.watchEnabled) } : {}),
    ...(patch.intervalMs !== undefined && Number.isFinite(Number(patch.intervalMs)) && Number(patch.intervalMs) >= 5000
      ? { intervalMs: Math.round(Number(patch.intervalMs)) }
      : {}),
    ...(patch.handoverMaxAgeDays !== undefined && Number.isFinite(Number(patch.handoverMaxAgeDays)) && Number(patch.handoverMaxAgeDays) >= 1
      ? { handoverMaxAgeDays: Math.round(Number(patch.handoverMaxAgeDays)) }
      : {}),
    ...(patch.lastCheckedAt !== undefined ? { lastCheckedAt: patch.lastCheckedAt } : {}),
    ...(patch.lastFingerprint !== undefined ? { lastFingerprint: patch.lastFingerprint } : {}),
    ...(patch.staleDetected !== undefined ? { staleDetected: Boolean(patch.staleDetected) } : {}),
  };
  writeJson(freshnessFile(dir), next);
  return next;
}

export function freshnessSummary(dir, profile, now = new Date()) {
  const cfg = readFreshnessConfig(dir);
  const handover = isHandoverOverdue(profile, { now, maxAgeDays: cfg.handoverMaxAgeDays });
  return {
    ...cfg,
    handoverAgeDays: handover.ageDays,
    handoverOverdue: handover.overdue,
    newScanRequested: handover.overdue,
    notice: handover.overdue
      ? `New scan requested. This handover is ${handover.ageDays} days old (limit: ${handover.maxAgeDays} days).`
      : cfg.staleDetected
        ? 'Repository manifests or design system files changed since the last read.'
        : null,
  };
}

// ---------- project impact ----------

export function readProjectImpact(dir, diff, currentProfile = null) {
  if (!diff || !diff.hasChanges) return [];
  const features = [];
  for (const item of listFeatures(dir)) {
    try {
      features.push({ id: item.id, title: item.title, record: readRecord(dir, item.id) });
    } catch {
      // Skip unreadable feature records.
    }
  }
  return computeProfileImpact(diff, features, currentProfile);
}

// ---------- local export (repository copy + AGENTS.md interface fragment) ----------

/**
 * Exports a pinned profile revision either as an AGENTS.md interface fragment or as a reviewed
 * `.playout/profile/` copy inside a separate approved repository root. Never writes outside `repoDir`.
 */
/** The revision of a repository's exported profile as a person reads it: its pointer and its AGENTS.md section. */
export const repoProfileRevision = (repoDir) => ['.playout/profile/current.json', '.playout/profile/AGENTS-interface.md']
  .map((rel) => fileRevision(path.join(repoDir, rel)) ?? 'none').join(':');

export function exportProfileToRepo(dir, repoDir, { rev = null, includeAgentsSection = false, base } = {}) {
  const loaded = rev ? readProfileRevision(dir, rev) : readCurrentProfile(dir);
  if (!loaded) throw new HttpError(404, 'There is no profile revision to export.');
  if (!repoDir || !fs.existsSync(repoDir)) {
    throw new HttpError(409, 'This project has no connected repository folder to export into.');
  }
  // The project's own profile store lives at the same .playout/profile/ path: an export there would overwrite it.
  if (fs.realpathSync(repoDir) === fs.realpathSync(dir)) {
    throw new HttpError(409, 'This code folder is the project folder; export into a separate folder.');
  }
  const { profile, markdown, catalogJson } = loaded;
  const pointer = {
    v: PROFILE_SCHEMA_VERSION,
    digest: profile.digest,
    updatedAt: profile.date,
    route: profile.route,
    author: profile.author,
    reason: profile.reason,
    parentDigest: profile.parentDigest ?? null,
    footingLine: profileFootingLine(profile),
  };

  const mdDest = resolveSafePath(repoDir, `.playout/profile/revisions/${profile.digest}/PROFILE.md`, { mustExist: false, forbidExecutable: true, maxBytes: Infinity });
  const catDest = resolveSafePath(repoDir, `.playout/profile/revisions/${profile.digest}/catalog.json`, { mustExist: false, forbidExecutable: true, maxBytes: Infinity });
  const curDest = resolveSafePath(repoDir, '.playout/profile/current.json', { mustExist: false, forbidExecutable: true, maxBytes: Infinity });

  // Canonical files of that repository: written inside its write lock, the pointer's generated fields cleaned.
  const agentsFragment = renderAgentsInterfaceSection(profile);
  withProjectLock(repoDir, () => {
    // It replaces the repository's profile pointer: only over the one the person saw (section 6).
    assertBase(base, repoProfileRevision(repoDir));
    writeFileAtomic(mdDest, markdown);
    writeFileAtomic(catDest, catalogJson);
    writeFileAtomic(curDest, `${JSON.stringify(sanitizer(repoDir)(pointer), null, 2)}\n`);
    if (includeAgentsSection) writeFileAtomic(resolveSafePath(repoDir, '.playout/profile/AGENTS-interface.md', { mustExist: false, forbidExecutable: true, maxBytes: Infinity }), agentsFragment);
  });

  const written = [
    `.playout/profile/revisions/${profile.digest}/PROFILE.md`,
    `.playout/profile/revisions/${profile.digest}/catalog.json`,
    '.playout/profile/current.json',
  ];
  if (includeAgentsSection) written.push('.playout/profile/AGENTS-interface.md');
  return { digest: profile.digest, written, agentsFragment };
}
