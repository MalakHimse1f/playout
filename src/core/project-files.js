// Which files under a project's `.playout/` are repository data (docs/REPOSITORY-FORMAT.md section 5).
// Pure: no file system. The server reports with it and offers the `.playout/.gitignore` written from the same table.

import { EARLIER_PROJECT_GITIGNORES } from './project-gitignore-history.js';

/**
 * The class of a path under `.playout/` (forward slashes, no leading "./"):
 * 'canonical' | 'tracked-output' (regenerable, committed by Lane's decision) | 'regenerable' | 'historical' | 'local'.
 * A path nobody has classified is local until someone does.
 */
export function classifyProjectFile(rel) {
  const p = String(rel).replace(/\\/g, '/').replace(/^\.\//, '');
  const parts = p.split('/');
  const name = parts.at(-1);
  if (parts.some((x) => x.startsWith('.') && x !== '.gitignore' && x !== '.gitattributes') || /\.(?:tmp|old)$/.test(name)) return 'local';
  if (parts.length === 1) {
    if (['PROJECT.md', 'AGENTS.md', 'playout.json', 'settings-log.jsonl', 'audit-log.jsonl', 'playbook-proposals.json', 'playbook-roles.json', '.gitignore', '.gitattributes'].includes(name)) return 'canonical';
    return 'local'; // local.json, playbook-invites.json, requests.json and anything unclassified
  }
  const [top, second] = parts;
  if (top === 'kits') return 'canonical';
  // An answered report and a taken update move into `reports/settled/` and `updates/taken/` (PL-085).
  if (top === 'reports' || top === 'updates') {
    const kept = parts.length === 2 || (parts.length === 3 && second === (top === 'reports' ? 'settled' : 'taken'));
    return kept && name.endsWith('.md') ? 'canonical' : 'local';
  }
  if (top === 'templates') return parts.length === 2 && name.endsWith('.md') ? 'canonical' : 'local';
  if (top === 'profile') {
    if (p === 'profile/current.json' || p === 'profile/AGENTS-interface.md' || second === 'revisions') return 'canonical';
    if (p === 'profile/freshness.json') return 'regenerable';
    return 'local';
  }
  if (top !== 'features' || parts.length < 3) return 'local';
  const inner = parts.slice(2).join('/');
  if (['record.json', 'log.jsonl', 'metrics.json'].includes(inner)) return 'canonical';
  if (parts[2] === 'evidence') return 'canonical';
  if (parts[2] === 'autopilot') return 'canonical'; // concept autopilot (PL-181); run.json's now list is live state
  if (inner === 'speckit/spec.md' || inner === 'speckit/clarify.json') return 'canonical';
  if (inner === 'wires.key' || inner === 'speckit/context.md' || parts[2] === 'speckit' && parts[3] === 'commands') return 'regenerable';
  if (parts[2] === 'out') {
    const out = parts.slice(3).join('/');
    if (['spec.md', 'slice.feature', 'backlog.json', 'brief.md'].includes(out)) return 'tracked-output';
    if (/^orders\/[^/]+\.md$/.test(out) || /^screens[^/]*\.json$/.test(out) || /^wires\/[^/]+\.png$/.test(out)) return 'tracked-output';
    if (out === 'prototype.html' || out === 'surfaces.json') return 'regenerable';
    return 'historical'; // builds.json, the record.json copy, prototype.previous.html, review.json, older snapshots
  }
  return 'local'; // replies/, build-shots/, requests.json, shots/, compare/, drafts
}

/** Whether a path under `.playout/` belongs in the repository. */
export const isTrackedProjectFile = (rel) => ['canonical', 'tracked-output'].includes(classifyProjectFile(rel));

/**
 * The `.playout/.gitignore` Playout offers: it allows only canonical files and the tracked outputs and ignores the
 * rest, so a file a later version adds stays local until someone classifies it. Written only with consent.
 */
export const PROJECT_GITIGNORE = `# Written by Playout with your consent (docs/REPOSITORY-FORMAT.md section 5).
# Only the project's canonical files and the outputs it commits are tracked. Everything else stays on this Mac.
/*
!/.gitignore
!/.gitattributes
!/PROJECT.md
!/AGENTS.md
!/playout.json
!/settings-log.jsonl
!/audit-log.jsonl
!/playbook-proposals.json
!/playbook-roles.json
!/kits/
!/reports/
/reports/*
!/reports/*.md
!/reports/settled/
/reports/settled/*
!/reports/settled/*.md
!/updates/
/updates/*
!/updates/*.md
!/updates/taken/
/updates/taken/*
!/updates/taken/*.md
!/templates/
/templates/*
!/templates/*.md
!/profile/
/profile/*
!/profile/current.json
!/profile/AGENTS-interface.md
!/profile/revisions/
!/features/
/features/*
!/features/*/
/features/*/*
!/features/*/record.json
!/features/*/log.jsonl
!/features/*/metrics.json
!/features/*/evidence/
!/features/*/autopilot/
!/features/*/speckit/
/features/*/speckit/*
!/features/*/speckit/spec.md
!/features/*/speckit/clarify.json
!/features/*/out/
/features/*/out/*
!/features/*/out/spec.md
!/features/*/out/slice.feature
!/features/*/out/backlog.json
!/features/*/out/brief.md
!/features/*/out/orders/
/features/*/out/orders/*
!/features/*/out/orders/*.md
!/features/*/out/screens*.json
!/features/*/out/wires/
/features/*/out/wires/*
!/features/*/out/wires/*.png
*.tmp
*.old
.*
!/.gitignore
!/.gitattributes
`;

/**
 * Who wrote a project's `.playout/.gitignore` (PL-143), from its text (null when there is none): 'none'; 'current', the
 * one offered now; 'older', one an earlier Playout wrote that nobody has edited since, so the current rules can be
 * offered in its place; or 'own', any other text, a person's, which Playout never changes. Line endings Git may have
 * changed and a byte order mark do not count as an edit.
 */
export function projectGitignoreState(text) {
  if (text == null) return 'none';
  const t = String(text).replace(/^﻿/, '').replace(/\r\n/g, '\n');
  if (t === PROJECT_GITIGNORE) return 'current';
  return EARLIER_PROJECT_GITIGNORES.includes(t) ? 'older' : 'own';
}

/**
 * Whether an older Playout's `.playout/.gitignore` (projectGitignoreState 'older') leaves answered reports and taken
 * updates out of Git (PL-143): it ignores inside `reports/` or `updates/` without PL-085's `settled/` and `taken/`
 * rules. The first texts shared all of both folders and PL-085's shares them, so their update only follows later rules.
 */
export function olderLeavesMovedOut(text) {
  const t = String(text ?? '').replace(/\r\n/g, '\n');
  return (/^\/reports\/\*$/m.test(t) && !/^!\/reports\/settled\/$/m.test(t)) || (/^\/updates\/\*$/m.test(t) && !/^!\/updates\/taken\/$/m.test(t));
}

/** Logs merge by keeping both sides' lines. */
export const PROJECT_GITATTRIBUTES = `# Written by Playout with your consent. Append-only logs keep both sides' lines when branches merge.
*.jsonl merge=union
`;
