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

// PL-082: a one-click export to the only code folder reads the folder's new state, so a second export goes through.
test('the owner exports the profile twice from the same view without reloading', { skip }, async (t) => {
  const dir = tempDir(t);
  const state = new URL('../../src/web/js/state.js', import.meta.url).href;
  const profile = new URL('../../src/web/js/settings/profile.js', import.meta.url).href;
  const imports = {
    '/core/': new URL('../../src/core/', import.meta.url).href,
    [state]: pathToFileURL(path.join(dir, 'state.mjs')).href,
  };
  write(dir, {
    'state.mjs': `export const getState = () => ({ me: { name: 'Morgan', seat: 'engineering', owner: true }, project: { id: 'habits' } });
    export const STAGE_NAMES = {};
    export function routingFor() {}
    export function registerDeriveSelector() {}`,
    'export.html': `<!doctype html><meta charset="utf-8"><output>Waiting</output>
      <script type="importmap">${JSON.stringify({ imports })}</script>
      <script>
        const report = (error) => { document.querySelector('output').textContent = JSON.stringify({ error }); };
        addEventListener('error', (event) => report(event.message));
        addEventListener('unhandledrejection', (event) => report(event.reason.message));
      </script>
      <script type="module">
        import { profileSection } from ${JSON.stringify(profile)};
        requestAnimationFrame = (callback) => setTimeout(callback, 16);
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        // The folder's pointer changes with every export, and the server refuses an export from an older one, as it does.
        let folder = 1;
        const replies = [];
        const doc = { v: 1, appName: 'Habits', route: 'interview', date: '2026-12-05T00:00:00Z', author: 'Morgan', reason: 'First',
          parentDigest: null, stack: [],
          designSystem: { name: 'unknown', package: 'unknown', tokens: 'unknown', docs: 'unknown', evidence: { kind: 'assumed', basis: 'unspecified default' } },
          navigation: { pattern: 'unknown', places: [], evidence: { kind: 'assumed', basis: 'unspecified default' } },
          conventions: [], riskAreas: [], catalog: [], digest: 'fa15c32b30f109c384244197' };
        fetch = async (url, options = {}) => {
          if (options.method === 'POST') {
            const { base } = JSON.parse(options.body);
            if (base !== 'r' + folder) {
              replies.push(409);
              return new Response(JSON.stringify({ error: 'This changed. Review the latest version.' }), { status: 409 });
            }
            folder += 1;
            replies.push(200);
            return new Response(JSON.stringify({ written: ['a', 'b', 'c', 'd'] }));
          }
          return new Response(JSON.stringify({
            appName: 'Habits', hasRepo: true, repoRevision: 'r' + folder,
            exportFolders: [{ label: 'web', path: '../web', primary: true, revision: 'r' + folder }],
            current: { profile: doc, footingLine: '', routeLabel: 'Interview' },
            selected: { profile: doc, footingLine: '', routeLabel: 'Interview', markdown: '' },
            revisions: [], proposals: [], openProposalsCount: 0, mcpCommand: 'playout mcp', mcpUri: 'playout://profile', scanCommand: 'playout profile scan',
          }));
        };
        const me = { name: 'Morgan', seat: 'engineering', owner: true };
        const section = profileSection({ project: () => ({ id: 'habits' }), me: () => me, drafts: {}, point() {} });
        document.body.append(section.el);
        section.sync();
        await wait(100);
        document.querySelector('[data-k="pr-builder-access"]').click();
        await wait(50);
        document.querySelector('[data-k="pr-export-repo"]').click();
        await wait(150);
        document.querySelector('[data-k="pr-export-repo"]').click();
        await wait(150);
        document.querySelector('output').textContent = JSON.stringify({ replies });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=2000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'export.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1]);
  assert.equal(result.error, undefined);
  assert.deepEqual(result.replies, [200, 200], 'the second export is sent from the folder state the first one left');
});
