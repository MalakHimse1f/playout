// PL-134: the Backlog's Measured so far counts only the current slice's runs and tokens; slice 2 starts at zero.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import * as R from '../../src/core/record.js';
import { findBrowser } from '../../src/server/raster.js';
import { signedOff } from '../core/next-round-fixture.js';
import { tempDir, write } from '../server/helpers.js';

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

const lane = { by: 'Lane', seat: 'product', at: '2026-12-04T12:00:00Z' };
const web = (file) => new URL(`../../src/web/js/${file}`, import.meta.url).href;

/** Runs `module` (a script that writes its result as JSON into <output>) in headless Chrome and returns that result. */
async function inBrowser(t, module) {
  const dir = tempDir(t);
  const imports = { '/core/': new URL('../../src/core/', import.meta.url).href, '/kits/': new URL('../../kits/', import.meta.url).href };
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><output>Waiting</output>
      <script type="importmap">${JSON.stringify({ imports })}</script>
      <script>
        const report = (error) => { document.querySelector('output').textContent = JSON.stringify({ error }); };
        addEventListener('error', (event) => report(event.message));
        addEventListener('unhandledrejection', (event) => report(event.reason.message));
      </script>
      <script type="module">${module}</script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=1200',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  assert.equal(result.error, undefined);
  return result;
}

test('Round 2 starts: Measured so far for slice 2 starts at zero, then counts only slice 2’s runs', { skip }, async (t) => {
  const before = signedOff();
  const started = R.startNextRound(before, lane).record;
  // Slice 2 then runs its plan: one run of its own.
  const planned = structuredClone(started);
  planned.runs.push({ stage: 'plan', at: '2026-12-04T12:30:00Z', ms: 3 * 60_000, ok: true, usage: { input: 40_000, output: 10_000 } });
  const result = await inBrowser(t, `
    import { sliceMeasured } from ${JSON.stringify(web('backlog/runs.js'))};
    const records = { before: ${JSON.stringify(before)}, started: ${JSON.stringify(started)}, planned: ${JSON.stringify(planned)} };
    const opened = [];
    const text = (record) => sliceMeasured(record, () => opened.push('runs')).textContent;
    const link = sliceMeasured(records.started, () => opened.push('runs')).querySelector('button');
    link.click();
    document.querySelector('output').textContent = JSON.stringify({
      before: text(records.before), started: text(records.started), planned: text(records.planned), link: link.textContent, opened,
    });`);

  // Slice 1 used runs and tokens: a plan and a build.
  assert.equal(result.before, '1M tokens, 54:00 of agent time over 2 runs. Runs and cost');
  // The user starts the next round: slice 2 starts at zero.
  assert.equal(result.started, '0 tokens, 0:00 of agent time over 0 runs. Runs and cost');
  // Its own plan run is all it counts.
  assert.equal(result.planned, '50k tokens, 3:00 of agent time over 1 run. Runs and cost');
  // Every run of the feature stays on Runs and cost.
  assert.equal(result.link, 'Runs and cost');
  assert.deepEqual(result.opened, ['runs']);
});

test('a slice 2 work order shows no build report an earlier slice kept for an order of the same id', { skip }, async (t) => {
  const before = signedOff();
  const started = R.startNextRound(before, lane).record;
  // Slice 1 built `form` before its sign-off; slice 2 has an order of the same id, built later.
  const builds = [
    { at: '2026-12-04T09:06:00Z', stage: 'build', orders: ['form'], reply: { summary: 'Slice 1 built the form.' } },
    { at: '2026-12-04T12:45:00Z', stage: 'build', orders: ['form'], reply: { summary: 'Slice 2 built the form.' } },
  ];
  const result = await inBrowser(t, `
    import { buildsFor } from ${JSON.stringify(web('backlog/files.js'))};
    const builds = ${JSON.stringify(builds)};
    const said = (list) => list.map((b) => b.reply.summary);
    document.querySelector('output').textContent = JSON.stringify({
      slice1: said(buildsFor(builds.slice(0, 1), 'form', ${JSON.stringify(before)})),
      unbuilt: said(buildsFor(builds.slice(0, 1), 'form', ${JSON.stringify(started)})),
      built: said(buildsFor(builds, 'form', ${JSON.stringify(started)})),
    });`);

  // In slice 1 its own build shows.
  assert.deepEqual(result.slice1, ['Slice 1 built the form.']);
  // Once the next round starts, slice 1's reply is not this order's build.
  assert.deepEqual(result.unbuilt, []);
  // Slice 2's own build is all the order shows.
  assert.deepEqual(result.built, ['Slice 2 built the form.']);
});
