// Where a feature's pictures go, and the file that tells the project's screenshot command what to take.
import path from 'node:path';

import { shippedLayout } from '../core/record.js';
import { kitMetadata, resolveKit } from './component-kits.js';
import { now } from './stage.js';
import { featureDir, writeJson } from './store.js';
import { workDir } from './folders.js';

export function folders(ctx) {
  const feature = featureDir(ctx.projectDir, ctx.featureId);
  return {
    feature,
    out: path.join(feature, 'out'),
    wires: path.join(feature, 'out', 'wires'),
    shots: path.join(feature, 'shots'),
    buildShots: path.join(feature, 'build-shots'),
    compare: path.join(feature, 'compare'),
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

/** A path as the project's commands see it: from the repository, with forward slashes. */
export const fromRepo = (ctx, file) => path.relative(workDir(ctx.project) ?? ctx.projectDir, file).replaceAll('\\', '/');

/**
 * Writes the input of the project's screenshot command and returns its path.
 * Alone it lists every screen, for the review: out/screens.json, pictures in shots/.
 * With `screens` and a `name` it lists those screens for one build call: out/screens-<name>.json, pictures in
 * build-shots/<name>/, apart from the review's.
 */
export function writeScreensManifest(ctx, { screens, name } = {}) {
  const layout = shippedLayout(ctx.record, ctx.project.settings);
  const { out, shots, buildShots } = folders(ctx);
  const into = name ? path.join(buildShots, name) : shots;
  const file = path.join(out, name ? `screens-${name}.json` : 'screens.json');
  const kit = kitMetadata(resolveKit(ctx.project, ctx.record));
  writeJson(file, {
    out: fromRepo(ctx, into),
    ...(kit && kit.status !== 'built-in' ? { component_kit: kit } : {}),
    today: typeof layout.fixture?.today === 'string' ? layout.fixture.today : now().slice(0, 10),
    states: shotStates(layout),
    screens: layout.screens.filter((s) => !screens || screens.includes(s.id)).map((s) => ({ id: s.id, route: s.route })),
  });
  return file;
}
