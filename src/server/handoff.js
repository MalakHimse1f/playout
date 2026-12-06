// The Backlog's Copy button, on the server: the text that hands one backlog item to any coding agent.
// For the person running Playout, the agent-facing files are written fresh first and the text points at them.
// A visitor gets the work order inside the text and no path of this machine.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { planOrders, shippedLayout } from '../core/record.js';
import { itemState, renderHandoff, renderScenarioHandoff } from '../core/handoff.js';
import { sliceReview } from '../core/verdicts.js';
import { exportOutputs, ordersOutOfDate } from './pipeline.js';
import { wirePictures } from './review.js';
import { featureReports } from './reports.js';
import { foldersFound, historicalFile, readJson } from './store.js';
import { registerHttpPackage, unregisterHttpPackage } from './http.js';
import { openContext } from './stage.js';
import { takeUpdates, updatesDir } from './updates.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const exporting = new Map(); // feature folder -> the export under way, so two copies do not write at once

/** The screens an order's text links drawings of: its own and those its scenario goes between. */
function orderScreens(ctx, orderId) {
  const order = planOrders(ctx.record).find((o) => o.id === orderId);
  const flows = (shippedLayout(ctx.record, ctx.project.settings)?.flows ?? []).filter((f) => order?.scenario && f.scenario === order.scenario);
  return [...new Set([...(order?.screens ?? []), ...flows.flatMap((f) => [f.from, f.to])])];
}

/**
 * Writes the feature's files as the record is now. Only the drawings the order links are drawn again, and only when
 * what they are drawn from changed: other screens do not hold up a copy. A scenario's text links none.
 */
async function freshFiles(dir, featureId, deps, orderId) {
  const key = path.join(dir, featureId);
  const write = () => {
    const ctx = openContext(dir, featureId, { deps });
    return exportOutputs(ctx, { pictures: 'stale', screens: orderId ? orderScreens(ctx, orderId) : [] });
  };
  const run = (exporting.get(key) ?? Promise.resolve()).catch(() => {}).then(write);
  exporting.set(key, run);
  try { return await run; } finally { if (exporting.get(key) === run) exporting.delete(key); }
}

async function handoff(req, helpers) {
  const { person, params, body } = req;
  if (!body || typeof body !== 'object' || (typeof body.order !== 'string' && typeof body.scenario !== 'string')) throw helpers.bad('Send { order } or { scenario, later? }.');
  const dir = helpers.projectDirOf(params.p);
  const featureId = helpers.featureOf(dir, params.f);
  const owner = person?.role === 'owner';
  const jobs = helpers.runningOf({ project: params.p, feature: featureId });
  // Updates that arrived since the last look count as where the item stands.
  if (!jobs.length) {
    try { const took = takeUpdates(dir, featureId); if (took) helpers.announce(dir, params.p, featureId, took.by); } catch { /* read below as it is */ }
  }

  let where = null;
  let problem = null;
  if (owner) {
    try {
      const out = await freshFiles(dir, featureId, helpers.deps, typeof body.order === 'string' ? body.order : null);
      // An order file Playout could not write again is out of date: the text carries the order and says so (PL-169).
      const stale = typeof body.order === 'string' && ordersOutOfDate(dir, featureId).some((o) => o.order === body.order);
      where = {
        order: body.order && !stale ? path.join(out, 'orders', `${body.order}.md`) : null,
        ...(stale ? { outOfDate: path.join(out, 'orders', `${body.order}.md`) } : {}),
        wires: `${path.join(out, 'wires')}${path.sep}`,
        spec: fs.existsSync(path.join(out, 'spec.md')) ? path.join(out, 'spec.md') : null,
        code: foldersFound(helpers.projectOf(dir)).map((f) => ({ label: f.label, dir: f.dir })),
        project: dir,
        updates: `\`${updatesDir(dir)}${path.sep}\``,
        command: `node "${path.join(ROOT, 'bin', 'playout.js')}"`,
      };
    } catch (error) {
      problem = `The files could not be written, so the work order is in the text instead: ${error.message}`;
    }
  }
  const ctx = openContext(dir, featureId, { deps: helpers.deps });
  const { record, project } = ctx;
  // The last review, when it is this slice's: an earlier slice's stays on disk as history (PL-258).
  const reviewFile = historicalFile(dir, featureId, 'review.json');
  const review = sliceReview(record, readJson(reviewFile, null));
  if (where) where.review = review ? reviewFile : null;

  if (typeof body.scenario === 'string') {
    return { text: renderScenarioHandoff(record, body.scenario, { later: Boolean(body.later), where }), ...(problem ? { problem } : {}) };
  }
  const order = planOrders(record).find((o) => o.id === body.order);
  if (!order) throw helpers.missing(`There is no work order "${body.order}".`);
  const asked = Array.isArray(body.building) ? body.building.filter((id) => typeof id === 'string') : null;
  const running = asked ?? jobs.filter((j) => j.kind === 'build').flatMap((j) => j.orders ?? []);
  const state = itemState(record, order.id, {
    builds: readJson(historicalFile(dir, featureId, 'out/builds.json'), []),
    review,
    running,
    reports: featureReports(dir, record).filter((r) => r.order === order.id && !r.outcome && !r.error),
  });
  return { text: renderHandoff(record, project.settings, order.id, { state, where, ...wirePictures(ctx) }), state: state.state, ...(problem ? { problem } : {}) };
}

export const handoffHttpPackage = {
  name: 'handoff',
  routes: [
    { method: 'POST', path: '/api/projects/:p/features/:f/handoff', action: 'read', priority: 'before', handler: handoff },
  ],
};

export function registerHandoffServer() { registerHttpPackage(handoffHttpPackage); }
export function unregisterHandoffServer() { unregisterHttpPackage(handoffHttpPackage.name); }
