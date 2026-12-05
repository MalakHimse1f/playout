// Where a feature's pictures go, and the file that tells the project's screenshot command what to take.
import path from 'node:path';

import { shippedLayout } from '../core/record.js';
import { kitMetadata } from './component-kits.js';
import { featureKit } from './prompt.js';
import { now } from './stage.js';
import { featureDir, localFeatureDir, writeJson } from './store.js';
import { workDir } from './folders.js';

export function folders(ctx) {
  const feature = featureDir(ctx.projectDir, ctx.featureId);
  // Screenshots and comparisons are local material: under $PLAYOUT_HOME, not in the repository.
  const local = localFeatureDir(ctx.projectDir, ctx.featureId);
  return {
    feature,
    local,
    out: path.join(feature, 'out'),
    wires: path.join(feature, 'out', 'wires'),
    shots: path.join(local, 'shots'),
    buildShots: path.join(local, 'build-shots'),
    compare: path.join(local, 'compare'),
  };
}

/** Each (target, state) the layout draws. */
export function shotStates(layout) {
  const seen = new Map();
  for (const screen of layout.screens) {
    for (const { target, state } of screen.states) seen.set(`${target}/${state}`, { target, state });
  }
  return [...seen.values()];
}

/** A path as the project's commands see it: from the repository, with forward slashes; in full when it is outside. */
export function fromRepo(ctx, file) {
  const rel = path.relative(workDir(ctx.project) ?? ctx.projectDir, file);
  return rel.startsWith('..') || path.isAbsolute(rel) ? file : rel.replaceAll('\\', '/');
}

/**
 * Writes the input of the project's screenshot command and returns its path.
 * Alone it lists every screen, for the review: screens.json, pictures in shots/.
 * With `screens` and a `name` it lists those screens for one build call: screens-<name>.json, pictures in
 * build-shots/<name>/, apart from the review's.
 * The file the command reads names where the pictures go on this Mac, so it stays under $PLAYOUT_HOME; the copy in
 * out/ (a tracked output) is the same list without that path.
 */
export function writeScreensManifest(ctx, { screens, name } = {}) {
  const layout = shippedLayout(ctx.record, ctx.project.settings);
  const { out, local, shots, buildShots } = folders(ctx);
  const into = name ? path.join(buildShots, name) : shots;
  const base = name ? `screens-${name}.json` : 'screens.json';
  const kit = kitMetadata(featureKit(ctx.project, ctx.record));
  const list = {
    ...(kit && kit.status !== 'built-in' ? { component_kit: kit } : {}),
    today: typeof layout.fixture?.today === 'string' ? layout.fixture.today : now().slice(0, 10),
    states: shotStates(layout),
    screens: layout.screens.filter((s) => !screens || screens.includes(s.id)).map((s) => ({ id: s.id, route: s.route })),
  };
  if (!name) writeJson(path.join(out, base), list);
  const file = path.join(local, 'out', base);
  writeJson(file, { out: fromRepo(ctx, into), ...list });
  return file;
}
