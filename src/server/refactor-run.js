// Where a refactor's research lives (PL-196) and its run as the page shows it. Kept apart from refactor-research.js so
// the feature reply (http.js) can carry the run without importing the research's HTTP package.
import path from 'node:path';

import { libraryById } from '../core/refactor.js';
import { storeName } from './secrets.js';
import { featureDir, readJson } from './store.js';

export const refactorFolder = (projectDir, featureId) => path.join(featureDir(projectDir, featureId), 'refactor');
export const runFile = (projectDir, featureId) => path.join(refactorFolder(projectDir, featureId), 'run.json');

/** run.json with the library's name and where its connection is kept; null when the feature has no refactor. */
export function readRefactorRun(projectDir, featureId) {
  const run = readJson(runFile(projectDir, featureId), null);
  if (!run) return null;
  return { ...run, libraryName: libraryById(run.library)?.name ?? run.library, store: storeName() };
}
