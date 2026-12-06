// HTTP package, transactional acceptance hook, prompt hooks, and CLI commands for Wave 2 Profile.
import fs from 'node:fs';
import path from 'node:path';

import * as R from '../core/record.js';
import { registerRenderExtension } from '../core/render.js';
import {
  INTERVIEW_QUESTIONS,
  applyProfileCorrection,
  buildInterviewProfile,
  buildUndoProfile,
  collectUsedProfileEntries,
  diffProfiles,
  formatEvidence,
  normalizeProfile,
  profileFootingLine,
  profileFromEnvelope,
  profileReadyCheck,
  profileRefFor,
  profileRenderExtension,
  profileSectionForAssumption,
  projectProfileToGround,
  renderAgentsInterfaceSection,
  routeLabel,
  slugId,
  validatePortableEnvelope,
} from '../core/profile.js';
import { registerCliCommand } from './cli.js';
import { kitPlatforms, resolveKit, resolvedCatalog } from './component-kits.js';
import { registerHttpPackage } from './http.js';
import { runProfileMcpStdio } from './profile-mcp.js';
import {
  collectRepositoryProfile,
  computeRepoFingerprint,
  createFreshnessMonitor,
  createPortableEnvelope,
} from './profile-scan.js';
import {
  STALE_PROFILE_MESSAGE,
  commitProfileRevision,
  dismissProposal,
  exportProfileToRepo,
  repoProfileRevision,
  freshnessSummary,
  isValidDigest,
  isValidProposalId,
  listProfileRevisions,
  listProposals,
  newProposalId,
  profileCommitFiles,
  readCurrentProfile,
  readFreshnessConfig,
  readInterviewDraft,
  readProfileRevision,
  readProjectImpact,
  readProposal,
  saveInterviewDraft,
  saveProposal,
  writeFreshnessConfig,
} from './profile-store.js';
import { registerPromptHook, shipsTo } from './prompt.js';
import { platformOf, servesTargets } from '../core/layout-studio.js';
import { projectTargets } from '../core/targets.js';
import { HttpError } from './session.js';
import { assertBase, featureDir, foldersFound, readProject, recordRevision, savedRevision, withProjectLock, writeFileAtomic } from './store.js';
import { sanitizer } from './migrate.js';

/** The revision record.json will have once `record` is written (cleaned, as every save cleans it). */
const revisionOnceSaved = (dir, record) => savedRevision(sanitizer(dir)(record));

const PROFILE_PROMPT_STAGES = ['ground', 'research', 'decisions', 'layout', 'plan', 'build'];
// Stack lines that belong to a platform even when they name none.
const PLATFORM_LINES = ['platform', 'framework', 'ui-library'];
// The code folders that are there; the profile reads and watches all of them.
const codeDirs = (project) => foldersFound(project).map((f) => f.dir);
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isText = (v) => typeof v === 'string' && v.trim() !== '';

function resolvedKitForProject(project) {
  try {
    const resolved = resolveKit(project, null);
    return {
      catalog: resolvedCatalog(resolved),
      name: resolved?.kit?.name || project.settings?.kit || 'platform defaults',
      platform: resolved?.kit?.platform ?? null,
    };
  } catch {
    return { catalog: [], name: project.settings?.kit || 'platform defaults' };
  }
}

function safeProjection(dir, project, { rev = null, now = new Date(), forOwner = true } = {}) {
  const current = readCurrentProfile(dir);
  const selected = rev ? readProfileRevision(dir, rev) : current;
  const revisions = listProfileRevisions(dir);
  const proposals = listProposals(dir).slice(0, 25);
  const interviewDraft = readInterviewDraft(dir);
  const freshness = freshnessSummary(dir, current?.profile ?? null, now);
  const hasRepo = codeDirs(project).length > 0;
  const folderName = path.basename(project.dir);
  const mcpCommand = forOwner ? `playout mcp "${project.dir}"` : `playout mcp ./${folderName}`;
  const scanCommand = forOwner
    ? `playout profile scan "${project.dir}" --out profile.json`
    : `playout profile scan ./${folderName} --out profile.json`;

  // Compute impact of the latest open proposal (or between current and parent) for review.
  const openProposals = proposals.filter((p) => p.status === 'open');
  let latestImpact = [];
  if (current?.profile?.parentDigest) {
    const parent = readProfileRevision(dir, current.profile.parentDigest);
    if (parent) {
      const diff = diffProfiles(parent.profile, current.profile);
      latestImpact = readProjectImpact(dir, diff, current.profile);
    }
  }

  return {
    appName: project.name,
    hasRepo,
    ...(forOwner && hasRepo && project.repoDir ? { repoRevision: repoProfileRevision(project.repoDir) } : {}),
    // The code folders an export can go to (PL-030): the primary one is ticked by default.
    ...(forOwner && hasRepo ? { exportFolders: foldersFound(project).map((f) => ({ label: f.label, path: f.path, primary: f.dir === project.repoDir, revision: repoProfileRevision(f.dir) })) } : {}),
    current: current ? {
      profile: current.profile,
      footingLine: profileFootingLine(current.profile),
      routeLabel: routeLabel(current.profile.route),
    } : null,
    selected: selected ? {
      profile: selected.profile,
      footingLine: profileFootingLine(selected.profile),
      routeLabel: routeLabel(selected.profile.route),
      markdown: selected.markdown,
    } : null,
    revisions,
    proposals,
    openProposalsCount: openProposals.length,
    interviewDraft,
    interviewQuestions: INTERVIEW_QUESTIONS,
    freshness,
    impact: latestImpact,
    preferences: project.settings?.layoutComponents ?? {},
    mcpUri: current ? `playout://profile/${current.profile.digest}` : 'playout://profile/current',
    mcpCommand,
    scanCommand,
  };
}

/**
 * Builds the Wave 2 Profile HTTP package descriptor for `registerHttpPackage` or `startServer({ deps: { packages } })`.
 */
export function createProfilePackage(options = {}) {
  const monitors = new Map(); // dir -> freshnessMonitor
  const activeScans = new Map(); // projectId -> jobId (coalesces concurrent scan requests)
  const clock = options.now ?? (() => new Date());

  function ensureMonitor(dir, project, projectId, helpers) {
    const cfg = readFreshnessConfig(dir);
    const existing = monitors.get(dir);
    if (!cfg.watchEnabled || !codeDirs(project).length) {
      if (existing) { existing.stop(); monitors.delete(dir); }
      return null;
    }
    if (existing && existing.active) return existing;
    const monitor = createFreshnessMonitor({
      repoDir: codeDirs(project),
      debounceMs: options.debounceMs ?? 400,
      intervalMs: cfg.intervalMs,
      initialFingerprint: cfg.lastFingerprint,
      onFingerprintChanged: async ({ fingerprint }) => {
        writeFreshnessConfig(dir, { lastCheckedAt: clock().toISOString(), lastFingerprint: fingerprint, staleDetected: true });
        if (options.autoScanOnFreshness !== false) {
          queueScanProposal({ dir, project, projectId, person: { id: 'owner', name: 'Playout', seat: 'engineering', role: 'owner' }, helpers, trigger: 'freshness' });
        }
      },
    });
    monitors.set(dir, monitor);
    monitor.start();
    return monitor;
  }

  function queueScanProposal({ dir, project, projectId, person, helpers, trigger = 'manual' }) {
    // Coalesce duplicate scans while one is already running for this project.
    const runningId = activeScans.get(projectId);
    if (runningId) {
      const existing = helpers.jobs.get(runningId);
      if (existing && existing.state === 'running') {
        return { job: helpers.jobs.view(existing), coalesced: true };
      }
      activeScans.delete(projectId);
    }

    const started = helpers.startJob({
      scope: `profile:${projectId}`,
      kind: 'profile-scan',
      stage: 'profile-scan',
      project: projectId,
      by: person.id,
      request: { stage: 'profile-scan', trigger },
      run: async (job) => {
        try {
          const current = readCurrentProfile(dir);
          const candidate = collectRepositoryProfile(project, {
            now: clock(),
            by: person.name || 'Owner',
            parentDigest: current?.profile?.digest ?? null,
            onEvent: ({ stage, text }) => job.event('status', { stage, text }),
          });
          const diff = diffProfiles(current?.profile ?? null, candidate);
          const impact = readProjectImpact(dir, diff, candidate);
          const fp = computeRepoFingerprint(codeDirs(project));
          writeFreshnessConfig(dir, {
            lastCheckedAt: clock().toISOString(),
            lastFingerprint: fp,
            staleDetected: false,
          });
          const proposal = saveProposal(dir, {
            id: newProposalId('scan'),
            kind: 'scan',
            trigger,
            status: 'open',
            baseDigest: current?.profile?.digest ?? null,
            createdAt: clock().toISOString(),
            by: person.name || 'Owner',
            seat: person.seat || 'engineering',
            candidate,
            diff,
            impact,
          });
          return { ok: true, result: { proposal } };
        } finally {
          activeScans.delete(projectId);
        }
      },
    });
    activeScans.set(projectId, started.job.id);
    return started;
  }

  function confirmGroundGuess(profile, record, item, who) {
    const ground = record.stage.ground;
    const patchOf = (entry, fields) => Object.fromEntries(fields.filter((key) => entry[key] !== undefined).map((key) => [key, entry[key]]));
    const reason = 'Checked during slice acceptance';
    let existing, patch, id;
    if (item.kind === 'navigation' && ground?.navigation?.footing === 'assumed') {
      existing = profile.navigation;
      id = 'main';
      patch = patchOf(ground.navigation, ['pattern', 'places']);
    } else if (item.kind === 'stack') {
      const line = ground?.stack?.find((line) => line.k === item.id && line.footing === 'assumed');
      if (!line) return profile;
      existing = profile.stack.find((line) => line.key === item.id || line.id === slugId(item.id));
      id = existing?.id ?? slugId(item.id);
      patch = { key: line.k, value: line.v };
    } else if (item.kind === 'convention') {
      const line = ground?.conventions?.find((line) => line.id === item.id && line.footing === 'assumed');
      if (!line) return profile;
      existing = profile.conventions.find((line) => line.id === item.id);
      id = item.id;
      patch = { text: line.text };
    } else if (item.kind === 'component') {
      const entries = record.stage.layout
        ? record.stage.layout.parts.filter((part) => part.built_with === item.id && part.footing === 'assumed')
        : (ground?.catalog ?? []).filter((entry) => entry.built_with === item.id && entry.footing === 'assumed');
      for (const entry of entries) {
        const candidate = profile.catalog.find((candidate) => candidate.node === entry.node);
        if (candidate && (candidate.evidence?.kind !== 'assumed' || candidate.built_with !== item.id)) continue;
        const catalog = ground?.catalog?.find((part) => part.node === entry.node);
        profile = applyProfileCorrection(profile, {
          section: 'catalog', id: candidate?.id ?? entry.node,
          patch: { node: entry.node, name: catalog?.name ?? entry.name, built_with: item.id, kind: catalog?.kind ?? 'sdk' },
          by: who.by, date: who.at, reason,
        });
      }
      return profile;
    }
    if (!patch || (existing && existing.evidence?.kind !== 'assumed')) return profile;
    // A checked guess applies to the value seen in the slice. Keep a newer, different profile value.
    if (existing && Object.entries(patch).some(([key, value]) => ['pattern', 'value', 'text', 'built_with'].includes(key)
      && existing[key] !== 'unknown' && existing[key] !== value)) return profile;
    return applyProfileCorrection(profile, { section: item.section, id, patch, by: who.by, date: who.at, reason });
  }

  function buildCorrectionFromItem(profile, item, who, at) {
    const section = item.section || profileSectionForAssumption(item.kind);
    if (!section) return null;
    const reason = isText(item.reason) ? item.reason.trim() : `Corrected during slice acceptance by ${who.by}`;
    if (section === 'stack') {
      return applyProfileCorrection(profile, { section: 'stack', id: item.id, patch: item.patch ?? { value: item.value }, by: who.by, date: at, reason });
    }
    if (section === 'designSystem') {
      return applyProfileCorrection(profile, { section: 'designSystem', id: 'main', patch: item.patch ?? { name: item.value }, by: who.by, date: at, reason });
    }
    if (section === 'navigation') {
      return applyProfileCorrection(profile, { section: 'navigation', id: 'main', patch: item.patch ?? { pattern: item.value }, by: who.by, date: at, reason });
    }
    if (section === 'conventions') {
      return applyProfileCorrection(profile, { section: 'conventions', id: item.id, patch: item.patch ?? { text: item.value }, by: who.by, date: at, reason });
    }
    if (section === 'riskAreas') {
      return applyProfileCorrection(profile, { section: 'riskAreas', id: item.id, patch: item.patch ?? { area: item.value }, by: who.by, date: at, reason });
    }
    if (section === 'catalog') {
      const existing = profile.catalog.find((c) => c.id === item.id || c.node === item.id || c.built_with === item.id || c.name === item.id);
      const targetId = existing?.id ?? slugId(item.id, 'component');
      return applyProfileCorrection(profile, { section: 'catalog', id: targetId, patch: item.patch ?? { built_with: item.value }, by: who.by, date: at, reason });
    }
    return null;
  }

  return {
    name: 'profile',
    routes: [
      {
        method: 'GET',
        path: '/api/projects/:p/profile',
        action: 'read',
        handler: ({ params, query, person }, helpers) => {
          const dir = helpers.projectDirOf(params.p);
          const project = helpers.projectOf(dir);
          const rev = query.get('rev');
          if (rev !== null && rev !== '') {
            if (!isValidDigest(rev)) throw helpers.bad('Give a valid profile revision digest in "rev".');
            if (!readProfileRevision(dir, rev)) throw helpers.missing(`There is no profile revision "${rev}".`);
          }
          if (person.role === 'owner') ensureMonitor(dir, project, params.p, helpers);
          return safeProjection(dir, project, { rev: rev || null, now: clock(), forOwner: person.role === 'owner' });
        },
      },
      {
        method: 'GET',
        path: '/api/projects/:p/profile/download',
        action: 'read',
        handler: ({ params, query, person, res }, helpers) => {
          const dir = helpers.projectDirOf(params.p);
          const project = helpers.projectOf(dir);
          const rev = query.get('rev');
          if (rev && !isValidDigest(rev)) throw helpers.bad('Give a valid profile revision digest in "rev".');
          const loaded = rev ? readProfileRevision(dir, rev) : readCurrentProfile(dir);
          if (!loaded) throw helpers.missing('There is no profile revision to download.');
          const format = query.get('format') || 'envelope';
          const slug = slugId(project.name, 'project');
          if (format === 'md') {
            return helpers.sendDownload(res, `${slug}-PROFILE.md`, loaded.markdown, 'text/markdown');
          }
          if (format === 'catalog') {
            return helpers.sendDownload(res, `${slug}-catalog.json`, JSON.parse(loaded.catalogJson), 'application/json');
          }
          if (format === 'agents') {
            return helpers.sendDownload(res, `${slug}-AGENTS-interface.md`, renderAgentsInterfaceSection(loaded.profile), 'text/markdown');
          }
          if (format === 'envelope') {
            const envelope = createPortableEnvelope(loaded.profile, { by: person.name || loaded.profile.author, now: clock() });
            return helpers.sendDownload(res, `${slug}-profile.json`, envelope, 'application/json');
          }
          throw helpers.bad('Download format must be one of: envelope, md, catalog, agents.');
        },
      },
      {
        method: 'POST',
        path: '/api/projects/:p/profile/proposals',
        action: 'op',
        handler: ({ params, person, body }, helpers) => {
          const dir = helpers.projectDirOf(params.p);
          const project = helpers.projectOf(dir);
          const kind = body?.kind;
          if (!['scan', 'import', 'interview', 'correction', 'undo'].includes(kind)) {
            throw helpers.bad('"kind" must be one of: scan, import, interview, correction, undo.');
          }
          const current = readCurrentProfile(dir);
          const currentDigest = current?.profile?.digest ?? null;

          if (kind === 'scan') {
            helpers.requireOwner(person, 'Only the machine owner can scan the connected repository.');
            if (!codeDirs(project).length) {
              throw helpers.conflict('This project has no connected repository folder. Import a scan or answer the five questions instead.');
            }
            return queueScanProposal({ dir, project, projectId: params.p, person, helpers, trigger: 'manual' });
          }

          if (kind === 'import') {
            helpers.requireOwner(person, 'Only the machine owner can import a profile scan.');
            if (!isObject(body.envelope)) throw helpers.bad('Send the portable scan JSON in "envelope".');
            const check = validatePortableEnvelope(body.envelope);
            if (!check.ok) {
              throw helpers.bad(`Invalid profile scan: ${check.errors.slice(0, 3).map((e) => e.msg).join(' ')}`);
            }
            const candidate = profileFromEnvelope(body.envelope, {
              appId: slugId(project.name, 'app'),
              appName: project.name,
              parentDigest: currentDigest,
              importedAt: clock().toISOString(),
              importedBy: person.name || 'Owner',
            });
            const diff = diffProfiles(current?.profile ?? null, candidate);
            const impact = readProjectImpact(dir, diff, candidate);
            const proposal = saveProposal(dir, {
              id: newProposalId('import'),
              kind: 'import',
              status: 'open',
              baseDigest: currentDigest,
              createdAt: clock().toISOString(),
              by: person.name || 'Owner',
              seat: person.seat || 'engineering',
              candidate,
              diff,
              impact,
            });
            return { proposal };
          }

          if (kind === 'interview') {
            // Allowed for owner and joined visitors (scoped to suggestions/drafts).
            if (!isObject(body.answers)) throw helpers.bad('Send interview replies in "answers".');
            const draft = saveInterviewDraft(dir, {
              answers: body.answers,
              by: person.name || 'Participant',
              seat: person.seat || 'product',
              updatedAt: clock().toISOString(),
            });
            if (body.draftOnly === true) return { draft };

            const { catalog: kitCatalog, name: kitName, platform: kitPlatform } = resolvedKitForProject(project);
            const candidate = buildInterviewProfile({
              appId: slugId(project.name, 'app'),
              appName: project.name,
              answers: draft.answers,
              kitCatalog,
              kitName,
              kitPlatform,
              by: person.name || 'Participant',
              date: clock().toISOString(),
              parentDigest: currentDigest,
            });
            const diff = diffProfiles(current?.profile ?? null, candidate);
            const impact = readProjectImpact(dir, diff, candidate);
            const proposal = saveProposal(dir, {
              id: newProposalId('interview'),
              kind: 'interview',
              status: 'open',
              baseDigest: currentDigest,
              createdAt: clock().toISOString(),
              by: person.name || 'Participant',
              seat: person.seat || 'product',
              answers: draft.answers,
              candidate,
              diff,
              impact,
            });
            return { proposal, draft };
          }

          if (kind === 'correction') {
            // Allowed for owner and joined visitors; owner engineering still owns publication.
            if (!current) throw helpers.conflict('There is no profile yet. Create one before proposing a correction.');
            if (body.baseDigest !== undefined && body.baseDigest !== currentDigest) {
              throw helpers.conflict(STALE_PROFILE_MESSAGE);
            }
            const { section, id, patch, reason } = body;
            if (!isText(section) || !isText(id) || !isObject(patch)) {
              throw helpers.bad('A correction needs "section", "id", and a "patch" object.');
            }
            if (!isText(reason)) throw helpers.bad('Give a reason for the correction.');
            let candidate;
            try {
              candidate = applyProfileCorrection(current.profile, {
                section,
                id,
                patch,
                by: person.name || 'Participant',
                date: clock().toISOString(),
                reason: reason.trim(),
              });
            } catch (error) {
              throw helpers.bad(error.message);
            }
            const diff = diffProfiles(current.profile, candidate);
            const impact = readProjectImpact(dir, diff, candidate);
            const proposal = saveProposal(dir, {
              id: newProposalId('corr'),
              kind: 'correction',
              status: 'open',
              baseDigest: currentDigest,
              createdAt: clock().toISOString(),
              by: person.name || 'Participant',
              seat: person.seat || 'product',
              correction: { section, id, patch, reason: reason.trim() },
              candidate,
              diff,
              impact,
            });
            return { proposal };
          }

          // kind === 'undo'
          helpers.requireOwner(person, 'Only the machine owner can restore a prior profile revision.');
          const targetDigest = body.targetDigest;
          if (!isValidDigest(targetDigest)) throw helpers.bad('Give a valid "targetDigest" to restore.');
          const targetRev = readProfileRevision(dir, targetDigest);
          if (!targetRev) throw helpers.missing(`There is no profile revision "${targetDigest}".`);
          const reason = isText(body.reason) ? body.reason.trim() : `Restored revision ${targetDigest.slice(0, 8)}`;
          const candidate = buildUndoProfile(current?.profile ?? null, targetRev.profile, {
            by: person.name || 'Owner',
            date: clock().toISOString(),
            reason,
          });
          const diff = diffProfiles(current?.profile ?? null, candidate);
          const impact = readProjectImpact(dir, diff, candidate);
          const proposal = saveProposal(dir, {
            id: newProposalId('undo'),
            kind: 'undo',
            status: 'open',
            baseDigest: currentDigest,
            targetDigest,
            createdAt: clock().toISOString(),
            by: person.name || 'Owner',
            seat: person.seat || 'engineering',
            candidate,
            diff,
            impact,
          });
          return { proposal };
        },
      },
      {
        method: 'POST',
        path: '/api/projects/:p/profile/proposals/:id/dismiss',
        action: 'profile.apply',
        handler: ({ params, person }, helpers) => {
          helpers.requireOwner(person);
          helpers.requireSeat(person, ['engineering', 'lead'], 'Only owner engineering can dismiss a profile proposal.');
          const dir = helpers.projectDirOf(params.p);
          const proposal = dismissProposal(dir, params.id, { by: person.name, seat: person.seat, at: clock().toISOString() });
          if (proposal.featureId) helpers.announce(dir, params.p, proposal.featureId, person.name);
          return { proposal };
        },
      },
      {
        method: 'POST',
        path: '/api/projects/:p/profile/proposals/:id/apply',
        action: 'profile.apply',
        handler: ({ params, person, body }, helpers) => {
          helpers.requireOwner(person, 'Only the machine owner can publish a profile revision.');
          helpers.requireSeat(person, ['engineering', 'lead'], 'Only the machine owner acting as engineering can publish a profile revision.');
          const dir = helpers.projectDirOf(params.p);
          if (!isValidProposalId(params.id)) throw helpers.bad('Give a valid proposal id.');
          const proposal = readProposal(dir, params.id);
          if (!proposal) throw helpers.missing(`There is no profile proposal "${params.id}".`);

          const reason = isText(body?.reason) ? body.reason.trim() : (proposal.correction?.reason || proposal.candidate?.reason || '');
          if (!isText(reason)) throw helpers.bad('Give a reason for publishing this profile revision.');
          if (body?.baseDigest === undefined) throw helpers.bad('Send the observed current digest (or null if none yet) in "baseDigest".');

          // If proposal was already applied and this is a replay with the same requestId, commitProfileRevision handles it.
          if (proposal.status !== 'open' && !body?.requestId) {
            throw helpers.conflict(`Proposal "${params.id}" is already ${proposal.status}.`);
          }

          const result = commitProfileRevision(dir, {
            ...proposal.candidate,
            date: clock().toISOString(),
            author: person.name,
            reason,
          }, {
            baseDigest: body.baseDigest,
            requestId: body.requestId,
            who: helpers.actor(person.name, person.seat),
            reason,
            proposalId: proposal.id,
            prepareFeatureRecord(profile) {
              const { featureId } = proposal;
              if (!featureId || !fs.existsSync(path.join(featureDir(dir, featureId), 'record.json'))) return null;
              const record = helpers.readRecord(dir, featureId);
              const pending = record.profilePendingCorrection;
              if (pending?.status !== 'pending' || pending.proposalId !== proposal.id) return null;
              const changes = R.pendingBehaviorCorrections(record);
              const returnedForRevision = changes.length > 0;
              const at = profile.date;
              const seat = person.seat === 'lead' ? 'engineering' : person.seat;
              let next = structuredClone(record);
              let logEntry = {
                at, by: person.name, seat: person.seat, op: 'profile-correction-applied',
                args: { proposalId: proposal.id, digest: profile.digest },
              };
              if (returnedForRevision) {
                const version = pending.handoff?.version ?? record.handoff?.version;
                if (record.handoff && pending.handoff && pending.handoff.at !== record.handoff.at) {
                  throw helpers.conflict('The hand-off changed after the correction was submitted.');
                }
                const guesses = R.assumptions(record);
                const text = changes.map((item) => {
                  const guess = guesses.find(({ kind, id }) => kind === item.kind && id === item.id);
                  const value = isText(item.value) ? item.value : JSON.stringify(item.patch);
                  return `${guess?.text ?? item.id}: ${value}${item.reason ? ` (${item.reason})` : ''}`;
                }).join('\n');
                try {
                  const returned = R.reviewApprovedCorrection(record, {
                    version, proposalId: proposal.id, text,
                    author: { by: pending.by, seat: pending.seat, at: pending.at },
                  }, { by: person.name, seat, at });
                  next = returned.record;
                  logEntry = returned.log;
                  logEntry.args.digest = profile.digest;
                  next.assumptionResolutions.returnedForRevision = true;
                } catch (error) {
                  if (error instanceof R.Refused) throw helpers.conflict(error.message);
                  throw error;
                }
              }
              next.profilePendingCorrection = {
                ...pending, status: 'applied', appliedAt: at, appliedBy: person.name, appliedDigest: profile.digest,
              };
              next.profileRef = profileRefFor(profile, collectUsedProfileEntries(next, profile).used);
              next.updated = at;
              return { id: featureId, record: next, logEntry, returnedForRevision };
            },
            affected: proposal.featureId ? [`feature:${proposal.featureId}`] : [],
          });
          if (proposal.featureId) helpers.announce(dir, params.p, proposal.featureId, person.name);
          return result;
        },
      },
      {
        method: 'POST',
        path: '/api/projects/:p/profile/freshness',
        action: 'profile.apply',
        handler: ({ params, person, body }, helpers) => {
          helpers.requireOwner(person);
          const dir = helpers.projectDirOf(params.p);
          const project = helpers.projectOf(dir);
          const updated = writeFreshnessConfig(dir, body ?? {});
          ensureMonitor(dir, project, params.p, helpers);
          let scan = null;
          if (body?.checkNow === true && codeDirs(project).length) {
            const nextFp = computeRepoFingerprint(codeDirs(project));
            const changed = Boolean(nextFp && nextFp !== updated.lastFingerprint);
            writeFreshnessConfig(dir, { lastCheckedAt: clock().toISOString(), lastFingerprint: nextFp, staleDetected: changed });
            if (changed || body?.forceScan === true) {
              scan = queueScanProposal({ dir, project, projectId: params.p, person, helpers, trigger: 'freshness' });
            }
          }
          const current = readCurrentProfile(dir);
          return {
            freshness: freshnessSummary(dir, current?.profile ?? null, clock()),
            ...(scan ? { scan } : {}),
          };
        },
      },
      {
        method: 'POST',
        path: '/api/projects/:p/profile/adopt',
        action: 'op',
        handler: ({ params, person, body }, helpers) => {
          const dir = helpers.projectDirOf(params.p);
          const project = helpers.projectOf(dir);
          const featureId = body?.featureId;
          if (!isText(featureId)) throw helpers.bad('Give the "featureId" of the draft to update.');
          helpers.featureOf(dir, featureId);
          const record = helpers.readRecord(dir, featureId);
          if (record.handoff) {
            throw helpers.conflict('A handed-off or released spec keeps its pinned profile evidence. Only drafts can adopt a newer profile.');
          }
          const currentFp = recordRevision(record); // the bytes of record.json the client read, as in every feature edit
          const check = helpers.checkBaseAndRequest({
            dir,
            scope: `feature:${featureId}`,
            requestId: body?.requestId,
            payload: { op: 'profile-adopt', featureId },
            base: body?.base,
            current: currentFp,
            requireBase: true,
          });
          if (check.duplicate) return check.response;

          const current = readCurrentProfile(dir);
          if (!current) throw helpers.conflict('There is no published project profile to adopt.');
          const nowIso = clock().toISOString();
          const next = structuredClone(record);
          const projected = projectProfileToGround(current.profile, { preferences: project.settings?.layoutComponents });
          if (next.stage.ground?.existing_screens) projected.existing_screens = next.stage.ground.existing_screens;
          next.stage.ground = projected;
          const { used } = collectUsedProfileEntries(next, current.profile);
          next.profileRef = profileRefFor(current.profile, used);
          next.updated = nowIso;

          const nextFp = R.recordFingerprint(next);
          const logEntry = {
            at: nowIso,
            by: person.name,
            seat: person.seat,
            op: 'profile-adopt',
            args: { digest: current.profile.digest },
          };
          const response = { record: next, fingerprint: nextFp, revision: revisionOnceSaved(dir, next), profileRef: next.profileRef };
          helpers.commitTransaction(dir, {
            featureRecord: { id: featureId, record: next, logEntry, base: recordRevision(record) },
            audit: {
              at: nowIso,
              by: person.name,
              seat: person.seat,
              op: 'profile-adopt',
              reason: `Draft adopted profile revision ${current.profile.digest.slice(0, 8)}`,
              affected: [`feature:${featureId}`, current.profile.digest],
              version: nextFp,
            },
            ...(body?.requestId ? {
              request: {
                scope: `feature:${featureId}`,
                requestId: body.requestId,
                payloadHash: check.payloadHash,
                op: 'profile-adopt',
                by: person.name,
                seat: person.seat,
                at: nowIso,
                version: nextFp,
                response,
              },
            } : {}),
          });
          helpers.announce(dir, params.p, featureId, person.name);
          return response;
        },
      },
      {
        method: 'POST',
        path: '/api/projects/:p/profile/export',
        action: 'profile.export',
        handler: ({ params, person, body }, helpers) => {
          helpers.requireOwner(person, 'Only the machine owner can export the project profile.');
          const dir = helpers.projectDirOf(params.p);
          const project = helpers.projectOf(dir);
          const mode = body?.mode || 'envelope';
          const rev = body?.rev || null;
          if (rev && !isValidDigest(rev)) throw helpers.bad('Give a valid revision digest in "rev".');
          const loaded = rev ? readProfileRevision(dir, rev) : readCurrentProfile(dir);
          if (!loaded) throw helpers.missing('There is no profile revision to export.');

          if (mode === 'agents') {
            return { digest: loaded.profile.digest, markdown: renderAgentsInterfaceSection(loaded.profile) };
          }
          if (mode === 'envelope') {
            return { digest: loaded.profile.digest, envelope: createPortableEnvelope(loaded.profile, { by: person.name, now: clock() }) };
          }
          if (mode === 'repo') {
            // PL-030: the primary code folder by default; `folders: [{ label, base }]` names the ones the owner ticked.
            const found = foldersFound(project);
            const chosen = Array.isArray(body?.folders)
              ? body.folders.map((pick) => ({ folder: found.find((f) => f.label === pick?.label), pick }))
              : [{ folder: { label: found.find((f) => f.dir === project.repoDir)?.label ?? null, dir: project.repoDir }, pick: { base: body?.base } }];
            const unknown = chosen.find((c) => !c.folder);
            if (unknown) throw helpers.bad(`There is no code folder labeled "${String(unknown.pick?.label ?? '')}" here.`);
            if (!chosen.length) throw helpers.bad('Choose at least one code folder to export into.');
            if (new Set(chosen.map((c) => c.folder.dir)).size !== chosen.length) throw helpers.bad('Name each code folder once.');
            // Every chosen folder's lock, taken in one fixed order; inside them every pointer is checked before any is written.
            const opts = { rev, includeAgentsSection: Boolean(body?.includeAgentsSection) };
            const locked = [...chosen].filter((c) => c.folder.dir && fs.existsSync(c.folder.dir)).sort((a, b) => (a.folder.dir < b.folder.dir ? -1 : 1));
            const destinations = [];
            const writeAll = () => {
              for (const { folder, pick } of locked) assertBase(pick?.base, repoProfileRevision(folder.dir));
              try {
                for (const { folder, pick } of chosen) {
                  destinations.push({ label: folder.label, primary: folder.dir === project.repoDir, ...exportProfileToRepo(dir, folder.dir, { ...opts, base: pick?.base }) });
                }
              } catch (error) {
                // A later folder failed: the reply still names the folders already written, so the report stays true.
                if (!destinations.length) throw error;
                const done = destinations.map(({ label, primary, written }) => ({ label, primary, written }));
                // ponytail: owner-only route, so the raw message is shown as the owner would see it anyway.
                throw new HttpError(error.status ?? 500, error.message, { ...error.fields, destinations: done });
              }
            };
            locked.reduceRight((inner, { folder }) => () => withProjectLock(folder.dir, inner), writeAll)();
            const { digest, agentsFragment } = destinations[0];
            return {
              digest,
              agentsFragment,
              written: destinations.flatMap((d) => d.written),
              destinations: destinations.map(({ label, primary, written }) => ({ label, primary, written })),
            };
          }
          throw helpers.bad('Export "mode" must be one of: envelope, agents, repo.');
        },
      },
    ],

    /**
     * Transactional acceptance handler for `POST F/op { op: 'accept', args: [resolutions?], base?, requestId? }`.
     * - Preserves ordinary engineering acceptance (`args: []`) for both owner and visitor engineering seats.
     * - When assumption resolutions are passed, confirms or corrects each with named confirmer:
     *   - Feature-only resolutions stay on the feature.
     *   - A correction that changes agreed product behavior returns the slice for revision before release.
     *   - Profile-backed corrections by owner engineering commit profile revision + feature record + receipt in ONE atomic transaction.
     *   - Profile-backed corrections by a visitor engineering seat queue a profile correction proposal and mark the slice "Waiting for profile correction".
     */
    onAccept(reqCtx, helpers) {
      const { params, person, body } = reqCtx;
      const args = Array.isArray(body?.args) ? body.args : [];
      const dir = helpers.projectDirOf(params.p);
      const featureId = helpers.featureOf(dir, params.f);
      const record = helpers.readRecord(dir, featureId);

      // Block plain accept while a visitor's profile correction is still waiting to be applied.
      if (args.length === 0) {
        if (record.profilePendingCorrection?.status === 'pending') {
          throw helpers.conflict('Waiting for profile correction. Owner engineering must apply the proposed profile correction before accepting.');
        }
        return null; // Fall through to built-in R.accept (preserves ordinary owner & visitor engineering acceptance).
      }

      if (args.length !== 1 || !isObject(args[0])) {
        throw helpers.bad('Pass an assumption resolution object as the single argument to accept, or omit args for plain acceptance.');
      }

      helpers.requireSeat(person, ['engineering', 'lead'], 'A named engineer accepts a slice.');
      const input = args[0];
      const items = Array.isArray(input.items) ? input.items : [];
      const currentFp = recordRevision(record); // the bytes of record.json the client read, as in every feature edit

      const check = helpers.checkBaseAndRequest({
        dir,
        scope: `feature:${featureId}`,
        requestId: body?.requestId,
        payload: { op: 'accept-profile', items, profileBaseDigest: input.profileBaseDigest ?? null, reason: input.reason ?? null },
        base: body?.base,
        current: currentFp,
        requireBase: true,
      });
      if (check.duplicate) return check.response;

      if (record.profilePendingCorrection?.status === 'pending') {
        throw helpers.conflict('Waiting for profile correction. Engineering on the owner’s machine must review the proposal.');
      }
      if (!record.handoff) throw helpers.conflict('Nothing is handed off yet.');
      if (record.handoff.accepted) throw helpers.conflict('This slice is already accepted.');

      const nowIso = clock().toISOString();
      const seat = person.seat === 'lead' ? 'engineering' : person.seat;
      const who = { by: person.name, seat, at: nowIso, ...(person.identity ? { identity: person.identity } : {}) };

      // Validate each resolution item.
      const normalizedItems = items.map((item, i) => {
        if (!isObject(item) || !isText(item.kind) || !isText(item.id) || !['confirm', 'correct'].includes(item.action)) {
          throw helpers.bad(`Resolution item ${i + 1} needs kind, id, and action ("confirm" or "correct").`);
        }
        if (item.action === 'correct' && !isText(item.value) && !isObject(item.patch)) {
          throw helpers.bad(`Correction for "${item.id}" needs a corrected value or patch.`);
        }
        return {
          kind: item.kind,
          id: item.id,
          section: item.section || profileSectionForAssumption(item.kind),
          action: item.action,
          ...(item.value !== undefined ? { value: item.value } : {}),
          ...(item.patch !== undefined ? { patch: item.patch } : {}),
          ...(isText(item.reason) ? { reason: item.reason.trim() } : {}),
          changesProductBehavior: Boolean(item.changesProductBehavior),
          by: person.name,
          seat,
          at: nowIso,
        };
      });

      const profileCorrections = normalizedItems.filter((it) => it.action === 'correct' && Boolean(it.section));
      const guesses = new Set(R.assumptions(record).map((guess) => `${guess.kind}:${guess.id}`));
      const profileConfirmations = normalizedItems.filter((it) => it.action === 'confirm'
        && it.section && profileSectionForAssumption(it.kind) === it.section && guesses.has(`${it.kind}:${it.id}`));
      const behaviorChanges = normalizedItems.filter((it) => it.action === 'correct' && it.changesProductBehavior);
      if (behaviorChanges.length && record.handoff.released) {
        throw helpers.conflict('This slice was already released at hand-off.');
      }
      const currentProfile = readCurrentProfile(dir);
      const currentDigest = currentProfile?.profile?.digest ?? null;

      // If profile corrections exist, enforce observed profileBaseDigest against current profile (409 on stale).
      if (profileCorrections.length > 0) {
        if (input.profileBaseDigest !== undefined && input.profileBaseDigest !== currentDigest) {
          throw helpers.conflict(STALE_PROFILE_MESSAGE);
        }
      }

      const baseline = currentProfile?.profile ?? normalizeProfile({
        appId: params.p, appName: helpers.projectOf(dir).name, date: nowIso, author: person.name,
      });
      let nextProfile = baseline;
      if (person.role === 'owner') {
        for (const item of profileConfirmations) nextProfile = confirmGroundGuess(nextProfile, record, item, who);
      }
      for (const item of profileCorrections) nextProfile = buildCorrectionFromItem(nextProfile, item, who, nowIso);
      const profileChanged = nextProfile !== baseline;
      if (profileChanged) {
        // Preserve parentDigest pointing straight at currentDigest (collapse multi-row corrections into one revision).
        nextProfile = normalizeProfile({
          ...nextProfile,
          parentDigest: currentDigest,
          date: nowIso,
          author: person.name,
          reason: isText(input.reason) ? input.reason.trim() : `Checked when accepting ${record.title}`,
        });
      }

      // Case 1: Visitor engineering seat submitting profile-backed corrections -> queue proposal, show "Waiting for profile correction".
      if (profileCorrections.length > 0 && person.role !== 'owner') {
        const diff = diffProfiles(currentProfile?.profile ?? null, nextProfile);
        const impact = readProjectImpact(dir, diff, nextProfile);
        const proposalId = newProposalId('accept-corr');
        const proposal = {
          id: proposalId,
          kind: 'correction',
          status: 'open',
          baseDigest: currentDigest,
          featureId,
          createdAt: nowIso,
          by: person.name,
          seat,
          correction: {
            items: profileCorrections,
            reason: isText(input.reason) ? input.reason.trim() : `Proposed during acceptance of ${record.title || featureId}`,
            ...(behaviorChanges.length ? { changesProductBehavior: true } : {}),
          },
          candidate: nextProfile,
          diff,
          impact,
        };
        const nextRec = structuredClone(record);
        nextRec.assumptionResolutions = { v: 1, by: person.name, seat, at: nowIso, items: normalizedItems };
        nextRec.profilePendingCorrection = {
          status: 'pending',
          proposalId,
          by: person.name,
          seat,
          at: nowIso,
          handoff: { version: record.handoff.version, at: record.handoff.at },
          items: profileCorrections.map(({ kind, id, value, reason }) => ({ kind, id, value: value ?? null, reason: reason ?? null })),
        };
        nextRec.updated = nowIso;
        const nextFp = R.recordFingerprint(nextRec);
        const logEntry = {
          at: nowIso,
          by: person.name,
          seat,
          op: 'accept-waiting-profile',
          args: { proposalId, count: profileCorrections.length },
        };
        const response = {
          record: nextRec,
          fingerprint: nextFp,
          revision: revisionOnceSaved(dir, nextRec),
          waitingForProfileCorrection: true,
          proposal,
        };
        helpers.commitTransaction(dir, {
          files: [[`profile/proposals/${proposalId}.json`, `${JSON.stringify(proposal, null, 2)}\n`]],
          featureRecord: { id: featureId, record: nextRec, logEntry, base: recordRevision(record) },
          audit: {
            at: nowIso,
            by: person.name,
            seat,
            op: 'accept-profile-proposal',
            reason: proposal.correction.reason,
            affected: [`feature:${featureId}`, `proposal:${proposalId}`],
            version: nextFp,
            ...(body?.requestId ? { requestId: body.requestId } : {}),
          },
          ...(body?.requestId ? {
            request: {
              scope: `feature:${featureId}`,
              requestId: body.requestId,
              payloadHash: check.payloadHash,
              op: 'accept-profile',
              by: person.name,
              seat,
              at: nowIso,
              version: nextFp,
              response,
            },
          } : {}),
        });
        return response;
      }

      // Case 2: Correction changes agreed product behavior -> return slice for revision before release.
      if (behaviorChanges.length > 0) {
        const returnReason = isText(input.reason)
          ? input.reason.trim()
          : `Correction changes agreed product behavior (${behaviorChanges.map((b) => b.id).join(', ')}).`;
        let returned;
        try {
          returned = R.returnForRevision(record, record.handoff.version, returnReason, who);
        } catch (error) {
          if (error instanceof R.Refused) throw helpers.conflict(error.message);
          throw error;
        }
        const nextRec = structuredClone(returned.record);
        nextRec.assumptionResolutions = { v: 1, by: person.name, seat, at: nowIso, items: normalizedItems, returnedForRevision: true };
        const files = [];
        let committedProfile = null;
        if (profileChanged && person.role === 'owner') {
          const prepared = profileCommitFiles(dir, nextProfile);
          files.push(...prepared.files);
          committedProfile = prepared.profile;
          nextRec.profileRef = profileRefFor(committedProfile, collectUsedProfileEntries(nextRec, committedProfile).used);
        }
        const nextFp = R.recordFingerprint(nextRec);
        const receipt = {
          v: 1,
          outcome: 'returned-for-revision',
          by: person.name,
          seat,
          at: nowIso,
          reason: returnReason,
          profileDigest: committedProfile?.digest ?? currentDigest,
          confirmed: normalizedItems.filter((i) => i.action === 'confirm').length,
          corrected: normalizedItems.filter((i) => i.action === 'correct').length,
        };
        const response = {
          record: nextRec,
          fingerprint: nextFp,
          revision: revisionOnceSaved(dir, nextRec),
          returnedForRevision: true,
          ...(committedProfile ? { profile: committedProfile } : {}),
          receipt,
        };
        helpers.commitTransaction(dir, {
          files,
          featureRecord: { id: featureId, record: nextRec, logEntry: returned.log, base: recordRevision(record) },
          audit: {
            at: nowIso,
            by: person.name,
            seat,
            op: 'accept-returned-for-revision',
            reason: returnReason,
            affected: [`feature:${featureId}`, ...(committedProfile ? ['profile', committedProfile.digest] : [])],
            version: committedProfile?.digest ?? nextFp,
            ...(body?.requestId ? { requestId: body.requestId } : {}),
          },
          ...(body?.requestId ? {
            request: {
              scope: `feature:${featureId}`,
              requestId: body.requestId,
              payloadHash: check.payloadHash,
              op: 'accept-profile',
              by: person.name,
              seat,
              at: nowIso,
              version: nextFp,
              response,
            },
          } : {}),
          afterFiles: options.afterAcceptFiles,
        });
        return response;
      }

      // Case 3: Accept the slice (with atomic profile revision commit when owner engineering corrected profile entries).
      let accepted;
      try {
        accepted = R.accept(record, who);
      } catch (error) {
        if (error instanceof R.Refused) throw helpers.conflict(error.message);
        throw error;
      }
      const nextRec = structuredClone(accepted.record);
      nextRec.assumptionResolutions = { v: 1, by: person.name, seat, at: nowIso, items: normalizedItems };
      delete nextRec.profilePendingCorrection;

      const files = [];
      let committedProfile = null;
      if (profileChanged && person.role === 'owner') {
        const prepared = profileCommitFiles(dir, nextProfile);
        files.push(...prepared.files);
        committedProfile = prepared.profile;
      }

      const receipt = {
        v: 1,
        outcome: 'accepted',
        specVersion: nextRec.handoff.version,
        by: person.name,
        seat,
        at: nowIso,
        profileDigest: committedProfile?.digest ?? nextRec.profileRef?.digest ?? currentDigest,
        confirmed: normalizedItems.filter((i) => i.action === 'confirm').length,
        corrected: normalizedItems.filter((i) => i.action === 'correct').length,
      };
      nextRec.handoff.accepted = { ...nextRec.handoff.accepted, receipt };
      const nextFp = R.recordFingerprint(nextRec);
      const finalLog = person.seat === 'lead' ? { ...accepted.log, via: 'lead' } : accepted.log;
      const response = {
        record: nextRec,
        fingerprint: nextFp,
        revision: revisionOnceSaved(dir, nextRec),
        ...(committedProfile ? { profile: committedProfile } : {}),
        receipt,
      };

      helpers.commitTransaction(dir, {
        files,
        featureRecord: { id: featureId, record: nextRec, logEntry: finalLog, base: recordRevision(record) },
        audit: {
          at: nowIso,
          by: person.name,
          seat,
          op: committedProfile ? 'accept-with-profile-revision' : 'accept-with-resolutions',
          reason: isText(input.reason) ? input.reason.trim() : `Accepted slice ${nextRec.handoff.version}`,
          affected: [`feature:${featureId}`, ...(committedProfile ? ['profile', committedProfile.digest] : [])],
          version: committedProfile?.digest ?? nextFp,
          ...(body?.requestId ? { requestId: body.requestId } : {}),
        },
        ...(body?.requestId ? {
          request: {
            scope: `feature:${featureId}`,
            requestId: body.requestId,
            payloadHash: check.payloadHash,
            op: 'accept-profile',
            by: person.name,
            seat,
            at: nowIso,
            version: nextFp,
            response,
          },
        } : {}),
        afterFiles: options.afterAcceptFiles,
      });
      return response;
    },

    startMonitors(projects, helpers) {
      for (const { dir, id } of projects) {
        if (!readFreshnessConfig(dir).watchEnabled) continue;
        let project;
        try { project = helpers.projectOf(dir); } catch { continue; }
        ensureMonitor(dir, project, id, helpers);
      }
    },

    /** Stops any active freshness monitors (useful for clean shutdown in tests). */
    stopMonitors() {
      for (const monitor of monitors.values()) monitor.stop();
      monitors.clear();
    },
  };
}

// ---------- prompt hooks ----------

/** Resolves the right profile revision for a stage prompt without leaking live profiles onto old releases. */
export function resolveProfileForPrompt(project, record) {
  if (!project?.dir) return null;
  // A gap child works from its parent release's revision: a missing or unreadable one stops it, never swaps in today's
  // (PL-076, PL-123). Any unreadable revision names itself.
  const pinnedRevision = (digest) => {
    let profile;
    try {
      profile = readProfileRevision(project.dir, digest)?.profile ?? null;
    } catch (err) {
      // Said in plain words: a run's stop reaches visitors, and the file-system error names this machine's folders (PL-177).
      const why = typeof err?.code === 'string' ? 'its files could not be opened' : 'its files are damaged';
      throw new Error(`The profile revision "${digest}" can no longer be read: ${why}. Restore it in .playout/profile/revisions/ and run the stage again.`);
    }
    if (!profile && R.briefOrigin(record)) {
      throw new Error(`The profile revision "${digest}" this gap pinned from its parent release can no longer be read. Restore it in .playout/profile/revisions/ and run the stage again.`);
    }
    // A handed-off feature works from the revision it was handed off with: a missing one stops the stage instead of
    // leaving the profile out of the prompt unsaid (PL-177).
    if (!profile && record?.handoff) {
      throw new Error(`The profile revision "${digest}" this feature was handed off with can no longer be read, so the agent would work without the project profile. Restore it in .playout/profile/revisions/ and run the stage again.`);
    }
    return profile;
  };
  if (record?.handoff) {
    const snapDigest = R.handoffSnapshot(record)?.profile?.digest ?? record.profileRef?.digest ?? null;
    return snapDigest ? pinnedRevision(snapDigest) : null;
  }
  if (record?.profileRef?.digest) {
    const pinned = pinnedRevision(record.profileRef.digest);
    if (pinned) return pinned;
  }
  return readCurrentProfile(project.dir)?.profile ?? null;
}

/**
 * The profile with only the stack lines and components that serve the feature's targets: SwiftUI controls say
 * nothing about a web-only feature. A component of unknown platform is judged by the kit it came from, as an
 * interview's components name the project's kit as their source.
 */
export function profileForFeature(profile, project, record) {
  if (!profile) return profile;
  const targets = shipsTo(project, record);
  // An interview's Platforms, UI framework and OS lines name no platform, and describe the project's kit: a feature
  // its kit does not build for is not told them. Without a kit, a feature that leaves one of the project's
  // platforms out is not. A feature with no targets keeps them, as servesTargets keeps everything then (PL-118).
  let kitPlatform = null;
  try { kitPlatform = resolveKit(project, null)?.kit.platform ?? null; } catch { /* a kit that cannot be read names no platform */ }
  const shipped = new Set(targets.map(platformOf));
  const otherPlatform = targets.length > 0 && (kitPlatform
    ? !servesTargets(kitPlatform, targets)
    : projectTargets(project.settings).some(({ id }) => platformOf(id) && !shipped.has(platformOf(id))));
  const serves = (s) => (s.platform ? servesTargets(s.platform, targets) : !(otherPlatform && PLATFORM_LINES.includes(s.category)));
  return {
    ...profile,
    stack: (profile.stack ?? []).filter(serves),
    catalog: (profile.catalog ?? []).filter((c) => servesTargets(c.platform === 'unknown' ? kitPlatforms(project).get(c.source) : c.platform, targets)),
  };
}

export function profilePromptBlock({ stageName, project, record }) {
  const profile = profileForFeature(resolveProfileForPrompt(project, record), project, record);
  if (!profile) return null;
  const includeCatalog = ['ground', 'decisions', 'layout', 'plan', 'build'].includes(stageName);
  return {
    title: 'Project profile (pinned revision)',
    value: {
      digest: profile.digest,
      route: profile.route,
      footing_line: profileFootingLine(profile),
      mcp_uri: `playout://profile/${profile.digest}`,
      stack: profile.stack.map((s) => ({ id: s.id, key: s.key, value: s.value, footing: s.evidence.kind, evidence: formatEvidence(s.evidence) })),
      design_system: {
        name: profile.designSystem.name,
        package: profile.designSystem.package,
        tokens: profile.designSystem.tokens,
        docs: profile.designSystem.docs,
        footing: profile.designSystem.evidence.kind,
      },
      navigation: profile.navigation,
      conventions: profile.conventions.map((c) => ({ id: c.id, text: c.text, footing: c.evidence.kind })),
      risk_areas: profile.riskAreas.map((r) => ({ id: r.id, area: r.area, owner: r.owner })),
      ...(includeCatalog ? {
        catalog: profile.catalog.map((c) => ({
          id: c.id,
          node: c.node,
          name: c.name,
          kind: c.kind,
          built_with: c.built_with,
          os_floor: c.osFloor,
          usage_count: c.usageCount,
          limits: c.limits,
          footing: c.evidence.kind,
          evidence: formatEvidence(c.evidence),
        })),
      } : {}),
    },
  };
}

export function registerProfilePromptHooks() {
  for (const stage of PROFILE_PROMPT_STAGES) {
    registerPromptHook(stage, 'profile', profilePromptBlock);
  }
}

// ---------- CLI commands (`playout profile ...` and `playout mcp <project>`) ----------

export const PROFILE_CLI_COMMAND = {
  usage: 'profile scan <project> [--out profile.json] [--by Name] | profile status <project> | profile export-agents <project>',
  options: { by: { type: 'string' }, rev: { type: 'string' } },
  async run(args, values) {
    const [sub = '', target = '.'] = args;
    const dir = path.resolve(target);
    const project = readProject(dir);

    if (sub === 'scan') {
      const profile = collectRepositoryProfile(project, { by: values.by || 'Engineer' });
      const envelope = createPortableEnvelope(profile, { by: values.by || 'Engineer' });
      const outPath = values.out ? path.resolve(values.out) : null;
      if (outPath) {
        writeFileAtomic(outPath, `${JSON.stringify(envelope, null, 2)}\n`);
        return {
          ok: true,
          data: { out: outPath, appName: envelope.appName, entries: envelope.catalog.length, commit: envelope.evidenceMeta.commit, dirty: envelope.evidenceMeta.dirty },
          lines: [
            `Wrote portable profile scan to ${outPath}`,
            `App: ${envelope.appName} (${envelope.catalog.length} catalog entries, ${envelope.stack.length} stack lines)`,
            envelope.evidenceMeta.commit
              ? `Source commit: ${envelope.evidenceMeta.commit.slice(0, 7)}`
              : 'Working tree had uncommitted or unversioned files; no commit SHA was cited.',
          ],
        };
      }
      return {
        ok: true,
        data: envelope,
        lines: [`${JSON.stringify(envelope, null, 2)}`],
      };
    }

    if (sub === 'status') {
      const current = readCurrentProfile(dir);
      if (!current) {
        return { ok: true, data: { current: null }, lines: ['No project profile published yet.'] };
      }
      const freshness = freshnessSummary(dir, current.profile);
      return {
        ok: true,
        data: { digest: current.profile.digest, route: current.profile.route, footingLine: profileFootingLine(current.profile), freshness },
        lines: [
          `Revision: ${current.profile.digest}`,
          `Route: ${routeLabel(current.profile.route)}`,
          profileFootingLine(current.profile),
          ...(freshness.notice ? [freshness.notice] : []),
        ],
      };
    }

    if (sub === 'export-agents') {
      const loaded = values.rev ? readProfileRevision(dir, values.rev) : readCurrentProfile(dir);
      if (!loaded) throw new Error('No profile revision found to export.');
      const md = renderAgentsInterfaceSection(loaded.profile);
      return { ok: true, data: { digest: loaded.profile.digest, markdown: md }, lines: [md.trimEnd()] };
    }

    throw new Error('Usage: playout profile scan <project> [--out profile.json] | status <project> | export-agents <project>');
  },
};

export const MCP_CLI_COMMAND = {
  usage: 'mcp <project>                                           read-only stdio MCP server for the project profile',
  options: {},
  async run(args, _values, signal) {
    const target = args[0];
    if (!target) throw new Error('missing <project> directory for mcp');
    const dir = path.resolve(target);
    await runProfileMcpStdio(dir, { input: process.stdin, output: process.stdout, signal });
    return { ok: true, lines: [] };
  },
};

export function registerProfileCliCommands() {
  registerCliCommand('profile', PROFILE_CLI_COMMAND);
  registerCliCommand('mcp', MCP_CLI_COMMAND);
}

/** Convenience one-call registration for server bootstrap (used by Wave 4 integration). */
export function registerProfilePackage(opts = {}) {
  const pkg = createProfilePackage(opts);
  registerHttpPackage(pkg);
  R.registerReadyCheck('profile', profileReadyCheck);
  registerRenderExtension('profile', profileRenderExtension);
  registerProfilePromptHooks();
  registerProfileCliCommands();
  return pkg;
}
