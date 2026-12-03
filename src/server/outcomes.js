// Reads every feature of a project and computes its Outcomes summary (SPEC.md 7.7).
import path from 'node:path';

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

/** Project outcomes computed strictly from what Playout stores on disk. */
export function projectOutcomes(dir, projectId) {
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
  });
}
