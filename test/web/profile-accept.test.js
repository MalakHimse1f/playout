import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { findBrowser } from '../../src/server/raster.js';
import { tempDir, write } from '../server/helpers.js';

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

test('the web sends a visitor behavior change for approval and displays the review for product', { skip }, async (t) => {
  const dir = tempDir(t);
  const state = new URL('../../src/web/js/state.js', import.meta.url).href;
  const profile = new URL('../../src/web/js/settings/profile.js', import.meta.url).href;
  const threads = new URL('../../src/web/js/layout/threads.js', import.meta.url).href;
  const imports = {
    '/core/': new URL('../../src/core/', import.meta.url).href,
    [state]: pathToFileURL(path.join(dir, 'state.mjs')).href,
  };
  write(dir, {
    'state.mjs': `export const getState = () => ({
      me: { name: 'Vera', seat: 'engineering', owner: false },
      project: { id: 'habits' }, feature: { id: 'reminders', fingerprint: 'abc' },
    });
    export const STAGE_NAMES = {};
    export function routingFor() {}
    export function registerDeriveSelector() {}`,
    'accept.html': `<!doctype html><meta charset="utf-8"><output>Waiting</output>
      <script type="importmap">${JSON.stringify({ imports })}</script>
      <script>
        const report = (error) => { document.querySelector('output').textContent = JSON.stringify({ error }); };
        addEventListener('error', (event) => report(event.message));
        addEventListener('unhandledrejection', (event) => report(event.reason.message));
      </script>
      <script type="module">
        import { acceptSliceDialog } from ${JSON.stringify(profile)};
        import { threadCard } from ${JSON.stringify(threads)};
        requestAnimationFrame = (callback) => setTimeout(callback, 16);
        let submitted;
        fetch = async (url, options) => {
          submitted = { url, ...JSON.parse(options.body) };
          return new Response(JSON.stringify({ waitingForProfileCorrection: true }));
        };
        const control = (key) => document.querySelector('[data-k="' + key + '"]');
        const dialog = acceptSliceDialog({}, { profile: null, view: {
          assumptions: [{ kind: 'component', id: 'button', text: 'Button with a Label for: Add habit' }],
        } });
        await new Promise((resolve) => setTimeout(resolve, 40));
        control('ac-wrong-component:button').click();
        const input = control('ac-val-component:button');
        input.value = 'Show a setup prompt';
        input.dispatchEvent(new Event('input'));
        control('ac-beh-component:button').click();
        const onlyAfterApproval = document.body.textContent.includes('After approval, product reviews the correction.');
        const submit = control('ac-submit');
        const label = submit.textContent;
        submit.click();
        await dialog;

        let backed;
        const thread = threadCard({
          frame: { projectId: 'habits', featureId: 'reminders' },
          state: { get: () => ({ me: { name: 'Pat', seat: 'product' } }) },
          actions: { applyOp: (...args) => { backed = args; } },
        }, {
          id: 'c1', on: { kind: 'slice', ref: 'abc' }, kind: 'requirement',
          author: 'Vera', seat: 'engineering', text: 'Show a setup prompt', at: '2026-12-03T00:00:00Z',
          state: 'open', replies: [], versions: [], backing: {}, backedBy: {},
        });
        document.body.append(thread);
        control('back:c1:keep').click();
        const productReview = thread.textContent.includes('Product review needed')
          && thread.textContent.includes('The correction is resolved');
        document.querySelector('output').textContent = JSON.stringify({ label, onlyAfterApproval, submitted, productReview, backed });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=1200',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'accept.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1]);
  assert.equal(result.error, undefined);
  assert.equal(result.label, 'Send for approval');
  assert.equal(result.onlyAfterApproval, true);
  assert.equal(result.productReview, true);
  assert.deepEqual(result.backed, ['back', 'c1', 'keep']);
  assert.equal(result.submitted.url, '/api/projects/habits/features/reminders/op');
  assert.equal(result.submitted.op, 'accept');
  assert.deepEqual(result.submitted.args, [{
    items: [{ kind: 'component', id: 'button', action: 'correct', value: 'Show a setup prompt', changesProductBehavior: true }],
    profileBaseDigest: null,
  }]);
});
