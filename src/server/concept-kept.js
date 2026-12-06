// PL-408: the checked screens of a change, kept for its retry. A change to a concept with a demo is two agent runs (the
// screens, then the demo's taps, PL-211); when the second fails, a retry should not pay for the first again. So the
// screens reply that passed its checks is kept on this machine, never in the repository, under $PLAYOUT_HOME as
// features/<id>/concept-changes/<n>.json: { change, els, base, value, at }. `base` is a hash of the concept as it was
// when the reply was checked (concept.json, its screens, spec.md and demo), so a retry takes the reply only for the same
// change on the same concept. A different change, an Undo or Make a demo removes it; so does the change landing.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { localFeatureDir, readJson, writeJson } from './store.js';

const N = /^[1-3]$/;
const keptFile = (projectDir, featureId, n) => path.join(localFeatureDir(projectDir, featureId), 'concept-changes', `${n}.json`);

/** A hash of the concept's files as `conceptFolder` reads them, plus its spec: any edit to them changes it. */
export const conceptBase = ({ concept, screens, app }, spec) =>
  crypto.createHash('sha256').update(JSON.stringify([concept, screens.map((s) => [s.id, s.html]), spec, app ?? null])).digest('hex');

const sameEls = (a, b) => Array.isArray(a) && a.length === b.length && a.every((el, i) => el === b[i]);

/** Keeps the checked screens reply `value` of `change` to concept n, made on the concept whose base is `base`. Whether it is kept. */
export function keepChange(projectDir, featureId, n, { change, els, base, value }) {
  if (!N.test(String(n))) return false;
  try { writeJson(keptFile(projectDir, featureId, n), { change, els, base, value, at: new Date().toISOString() }); return true; } catch { return false; }
}

/** The kept reply for this change on the concept as it is now (`base`), or null. Never throws. */
export function keptChange(projectDir, featureId, n, { change, els, base }) {
  if (!N.test(String(n))) return null;
  let kept;
  try { kept = readJson(keptFile(projectDir, featureId, n), null); } catch { return null; }
  const value = kept?.value;
  if (!value || !Array.isArray(value.screens) || typeof value.spec !== 'string') return null;
  return kept.change === change && sameEls(kept.els, els) && kept.base === base ? value : null;
}

/** Forgets the kept reply of concept n: a newer step (another change, an Undo, Make a demo) or the change landed. */
export function dropChange(projectDir, featureId, n) {
  if (!N.test(String(n))) return;
  try { fs.rmSync(keptFile(projectDir, featureId, n), { force: true }); } catch { /* best effort; base still guards */ }
}
