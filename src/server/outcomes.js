// Reads every feature of a project and computes its Outcomes summary (SPEC.md 7.7).
// Delivery evidence (PL-028): GitHub through the signed-in gh command, local git merges as the fallback.
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';

import { computeOutcomes } from '../core/outcomes.js';
import { featureDir, listFeatures, metricsFile, readJson, readProject, readRecord, readText } from './store.js';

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

/**
 * Pull requests and closed issues from GitHub, and merge commits from local git, for the project folder.
 * Each source that cannot be read says why; nothing here guesses.
 */
export async function readEvidence(dir, run = runCommand) {
  let merges;
  try {
    const out = await run('git', ['log', '--merges', '-n', '500', '-z', '--format=%H%x1f%cI%x1f%B'], dir);
    merges = out.split('\0').filter((s) => s.trim()).map((s) => {
      const [sha, at, message] = s.split('\x1f');
      return { sha: sha.trim(), at, message: message ?? '' };
    });
  } catch {
    return { github: { state: 'no-repo', note: 'This project folder is not a Git repository' }, merges: null };
  }
  try {
    await run('gh', ['auth', 'status'], dir);
  } catch (error) {
    const missing = error?.code === 'ENOENT';
    return {
      github: missing
        ? { state: 'missing', note: 'The gh command is not installed on this Mac' }
        : { state: 'signed-out', note: 'The gh command is not signed in to GitHub' },
      merges,
    };
  }
  try {
    const [pulls, issues] = await Promise.all([
      run('gh', ['pr', 'list', '--state', 'merged', '--limit', '200', '--json', 'number,title,body,headRefName,createdAt,mergedAt,url'], dir),
      run('gh', ['issue', 'list', '--state', 'closed', '--limit', '200', '--json', 'number,title,body,labels,closedAt,url'], dir),
    ]);
    return { github: { state: 'ok', note: 'Read from GitHub through gh', pulls: JSON.parse(pulls), issues: JSON.parse(issues) }, merges };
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
    evidence: await readEvidence(dir, run),
  });
}
