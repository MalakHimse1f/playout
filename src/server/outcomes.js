// Reads every feature of a project and computes its Outcomes summary (SPEC.md 7.7).
// Delivery evidence (PL-028): GitHub through the signed-in gh command, local git merges as the fallback.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

import { computeOutcomes } from '../core/outcomes.js';
import { featureDir, foldersFound, listFeatures, metricsFile, readJson, readProject, readRecord, readText } from './store.js';

function readLog(dir, id) {
  const entries = [];
  for (const line of (readText(path.join(featureDir(dir, id), 'log.jsonl')) ?? '').split('\n')) {
    if (!line.trim()) continue;
    try { entries.push(JSON.parse(line)); } catch { /* ignore truncated line */ }
  }
  return entries;
}

const exec = promisify(execFile);
/** Runs git or gh in `cwd` and resolves with its output. Tests replace it; it never prompts. */
export async function runCommand(cmd, args, cwd) {
  const env = { ...process.env, GH_PROMPT_DISABLED: '1', GIT_TERMINAL_PROMPT: '0', NO_COLOR: '1' };
  return (await exec(cmd, args, { cwd, env, encoding: 'utf8', timeout: 20_000, maxBuffer: 32 * 1024 * 1024, windowsHide: true })).stdout;
}

const firstLine = (error) => String(error?.stderr || error?.message || '').trim().split('\n')[0].slice(0, 160);

const LIMIT = 200;
const real = (dir) => { try { return fs.realpathSync.native(dir); } catch { return path.resolve(dir); } };
const SIGNED_OUT = /gh auth login|not logged in|authentication|GH_TOKEN/i;

/**
 * Pull requests and closed issues from GitHub, and merge commits from local git, for the project's code folder.
 * Only a found folder that is the top of its own Git repository is read; each source that cannot be read says why.
 */
export async function readEvidence(project, run = runCommand) {
  const found = foldersFound(project);
  if (!found.length) return { github: { state: 'no-folder', note: 'This project has no code folder on this Mac' }, merges: null };
  // ponytail: the first folder that is a repository top; read every folder when a project spans several repositories.
  let repo = null;
  for (const f of found) {
    try {
      if (real((await run('git', ['rev-parse', '--show-toplevel'], f.dir)).trim()) === real(f.dir)) { repo = f.dir; break; }
    } catch { /* not a repository: try the next folder */ }
  }
  if (!repo) return { github: { state: 'no-repo', note: 'No code folder of this project is the top of a Git repository' }, merges: null };

  let merges = [];
  try {
    const out = await run('git', ['log', '--merges', '-n', '500', '-z', '--format=%H%x1f%cI%x1f%B'], repo);
    merges = out.split('\0').filter((s) => s.trim()).map((s) => {
      const [sha, at, message] = s.split('\x1f');
      return { sha: sha.trim(), at, message: message ?? '' };
    });
  } catch { /* a repository with no commits yet has no merges */ }

  let pulls;
  try {
    pulls = JSON.parse(await run('gh', ['pr', 'list', '--state', 'merged', '--limit', String(LIMIT), '--json', 'number,title,body,headRefName,createdAt,mergedAt,url,commits'], repo));
  } catch (error) {
    const github = error?.code === 'ENOENT' ? { state: 'missing', note: 'The gh command is not installed on this Mac' }
      : SIGNED_OUT.test(String(error?.stderr ?? error?.message ?? '')) ? { state: 'signed-out', note: 'The gh command is not signed in to GitHub' }
        : { state: 'failed', note: `GitHub could not be read: ${firstLine(error)}` };
    return { github, merges };
  }
  try {
    const issues = JSON.parse(await run('gh', ['issue', 'list', '--state', 'closed', '--limit', String(LIMIT), '--json', 'number,title,body,labels,createdAt,closedAt,url'], repo));
    const capped = [pulls.length >= LIMIT && 'pull requests', issues.length >= LIMIT && 'issues'].filter(Boolean);
    const note = `Read from GitHub through gh${capped.length ? `: only the latest ${LIMIT} ${capped.join(' and ')}` : ''}`;
    return { github: { state: 'ok', note, pulls, issues, capped, limit: LIMIT }, merges };
  } catch (error) {
    return { github: { state: 'failed', note: `GitHub could not be read: ${firstLine(error)}` }, merges };
  }
}

/** Project outcomes from what Playout stores on disk plus the delivery evidence `run` can read. */
export async function projectOutcomes(dir, projectId, { run } = {}) {
  const project = readProject(dir);
  const features = listFeatures(dir).map(({ id }) => ({
    id,
    record: readRecord(dir, id),
    log: readLog(dir, id),
    metrics: readJson(metricsFile(dir, id), []),
  }));
  return computeOutcomes({
    projectId,
    projectName: project.name,
    settings: project.settings,
    features,
    evidence: await readEvidence(project, run),
  });
}
