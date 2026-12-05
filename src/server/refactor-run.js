// Where a refactor's research lives (PL-196) and its run as the page shows it. Kept apart from refactor-research.js so
// the feature reply (http.js) can carry the run without importing the research's HTTP package.
import fs from 'node:fs';
import path from 'node:path';

import { libraryById } from '../core/refactor.js';
import { storeName } from './secrets.js';
import { featureDir, readJson } from './store.js';

export const refactorFolder = (projectDir, featureId) => path.join(featureDir(projectDir, featureId), 'refactor');
export const runFile = (projectDir, featureId) => path.join(refactorFolder(projectDir, featureId), 'run.json');

/**
 * Null when refactor/ and refactor/images/ are the feature's own folders (or not made yet); otherwise what is wrong,
 * in the person's words. A link there would send every write, and the clean-up of images/, to another place.
 */
export function refactorFolderProblem(projectDir, featureId) {
  try {
    const feature = fs.realpathSync(featureDir(projectDir, featureId));
    const folder = refactorFolder(projectDir, featureId);
    for (const [dir, real] of [[folder, path.join(feature, 'refactor')], [path.join(folder, 'images'), path.join(feature, 'refactor', 'images')]]) {
      const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
      if (!stat) break;
      if (stat.isSymbolicLink() || !stat.isDirectory() || fs.realpathSync(dir) !== real) {
        return `${path.relative(feature, real).split(path.sep).join('/')} is a link or not a folder. Playout writes the refactor research only into the feature's own folder; remove the link and start again.`;
      }
    }
    return null;
  } catch (error) {
    return `The refactor folder could not be checked: ${error.message}`;
  }
}

/** Writes a file of the refactor's own folder: whatever stands at that name (a link to elsewhere too) is replaced, never written through. */
export function writeOwnFile(file, bytes) {
  fs.rmSync(file, { force: true });
  fs.writeFileSync(file, bytes, { flag: 'wx' });
}

/** run.json with the library's name and where its connection is kept; null when the feature has no refactor. */
export function readRefactorRun(projectDir, featureId) {
  const run = readJson(runFile(projectDir, featureId), null);
  if (!run) return null;
  return { ...run, libraryName: libraryById(run.library)?.name ?? run.library, store: storeName() };
}
