// PL-087: with a direction accepted, Propose new directions asks first, and cancelling keeps the accepted direction.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import * as R from '../../src/core/record.js';
import { findBrowser } from '../../src/server/raster.js';
import { tempDir, write } from '../server/helpers.js';

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

const load = (name) => JSON.parse(readFileSync(new URL(`../core/fixtures/${name}.json`, import.meta.url)));
const at = '2026-12-05T09:00:00Z';

test('Propose new directions asks before clearing an accepted direction; Keep it keeps it', { skip }, async (t) => {
  const early = load('habit-record');
  early.stage.ground = { ...early.stage.ground, visual: 'early' };
  let record = R.setVisual(early, load('visual-directions'), { by: 'agent', seat: 'agent', at }).record;
  record = R.reviewVisual(record, 'paper', 'accepted', { by: 'Lane', seat: 'product', at }).record;
  const settings = { ...load('habit-project'), targets: [{ id: 'iphone', states: ['portrait'] }] };

  const dir = tempDir(t);
  const web = (file) => new URL(`../../src/web/js/${file}`, import.meta.url).href;
  const imports = {
    '/core/': new URL('../../src/core/', import.meta.url).href,
    [web('api.js')]: pathToFileURL(path.join(dir, 'api.mjs')).href,
    [web('chrome.js')]: pathToFileURL(path.join(dir, 'chrome.mjs')).href,
  };
  write(dir, {
    'api.mjs': `export const calls = [];
      export const api = { visual: async (...args) => { calls.push(args); return { job: { id: 'j1' } }; } };
      export const jobId = (reply) => reply?.job?.id;`,
    'chrome.mjs': 'export const stateBlock = () => document.createElement("div");',
    'visual.html': `<!doctype html><meta charset="utf-8"><output>Waiting</output>
      <script type="importmap">${JSON.stringify({ imports })}</script>
      <script>
        const report = (error) => { document.querySelector('output').textContent = JSON.stringify({ error }); };
        addEventListener('error', (event) => report(event.message));
        addEventListener('unhandledrejection', (event) => report(event.reason.message));
      </script>
      <script type="module">
        import step from ${JSON.stringify(web('steps/visual.js'))};
        import { calls } from ${JSON.stringify(web('api.js'))};
        requestAnimationFrame = (callback) => setTimeout(callback, 16);
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        const s = { view: { record: ${JSON.stringify(record)} }, project: { settings: ${JSON.stringify(settings)} }, job: null };
        const [left, center, right] = [0, 1, 2].map(() => document.body.appendChild(document.createElement('div')));
        step.mount({ left, center, right, state: { get: () => s, select: (_, paint) => paint() }, actions: {},
          frame: { projectId: 'p', featureId: 'f', go() {} } });
        const propose = () => [...right.querySelectorAll('button')].find((b) => b.textContent === 'Propose new directions');
        const dlg = () => document.querySelector('.dlg');

        propose().click();
        await wait(40);
        const asked = Boolean(dlg()) && dlg().textContent.includes('Calm paper');
        const callsWhileAsking = calls.length;
        [...dlg().querySelectorAll('button')].find((b) => b.textContent === 'Keep it').click();
        await wait(300);
        const afterKeep = { calls: calls.length, open: Boolean(dlg()), accepted: right.querySelector('[data-k="approved"] h3')?.textContent };

        propose().click();
        await wait(40);
        [...dlg().querySelectorAll('button')].find((b) => b.textContent.startsWith('Propose new directions')).click();
        await wait(300);
        document.querySelector('output').textContent = JSON.stringify({ asked, callsWhileAsking, afterKeep, afterConfirm: calls });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=2000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'visual.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1]);
  assert.equal(result.error, undefined);
  assert.equal(result.asked, true, 'a dialog names the accepted direction');
  assert.equal(result.callsWhileAsking, 0, 'nothing is proposed before the answer');
  assert.deepEqual(result.afterKeep, { calls: 0, open: false, accepted: 'Calm paper' }, 'Keep it keeps the accepted direction');
  assert.deepEqual(result.afterConfirm, [['p', 'f']], 'confirming proposes new directions');
});
