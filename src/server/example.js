import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { exportOutputs } from './pipeline.js';
import { PROTOTYPE_FILE } from './prototype.js';
import { actor, openContext } from './stage.js';
import { addProject, featureDir, playoutHome, readJson, saveRecord } from './store.js';

const template = fileURLToPath(new URL('../../samples/trail-notes/record.json', import.meta.url));
const opening = new Map();

async function prepare(dir) {
  const source = readJson(template);
  const featureId = source.id;
  const project = addProject(dir, {
    name: 'Trail Notes example',
    folders: [],
    targets: [{ id: 'web', states: ['phone', 'wide'] }],
  });
  const folder = featureDir(project.dir, featureId);
  if (!fs.existsSync(path.join(folder, 'record.json'))) {
    const who = actor('Playout', 'product');
    saveRecord(project.dir, { ...source, created: who.at, updated: who.at }, {
      ...who, op: 'example', args: { id: featureId, title: source.title },
    });
  }
  if ([PROTOTYPE_FILE, 'out/spec.md', 'out/slice.feature'].some((file) => !fs.existsSync(path.join(folder, file)))) {
    await exportOutputs(openContext(project.dir, featureId), { pictures: false });
  }
  return { dir: project.dir, featureId };
}

export function openExample() {
  const dir = path.join(playoutHome(), 'examples', 'trail-notes');
  if (!opening.has(dir)) opening.set(dir, prepare(dir).finally(() => opening.delete(dir)));
  return opening.get(dir);
}
