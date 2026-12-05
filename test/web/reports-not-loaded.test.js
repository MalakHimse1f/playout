// PL-097: a server without the reports package has no reports route. It names the packages it loaded in /api/me, and
// the page asks for a feature's reports only when "reports" is among them, so opening a feature fails no request.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { reportsHttpPackage } from '../../src/server/reports.js';
import { findBrowser } from '../../src/server/raster.js';
import { call, world } from '../http/helpers.test.js';
import { tempDir, write } from '../server/helpers.js';

test('/api/me names the packages the server loaded', async (t) => {
  const without = await world(t, { ready: true });
  assert.equal((await call(without.server, 'GET', `${without.base}/reports`)).status, 404, 'no package, no route');
  assert.ok(!(await call(without.server, 'GET', '/api/me')).json.packages.includes('reports'));
  const withIt = await world(t, { ready: true, deps: { packages: [reportsHttpPackage] } });
  assert.ok((await call(withIt.server, 'GET', '/api/me')).json.packages.includes('reports'));
});

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

test('the page asks for reports only when the server loaded the reports package', { skip }, async (t) => {
  const dir = tempDir(t);
  const reports = new URL('../../src/web/js/backlog/reports.js', import.meta.url).href;
  const apiJs = new URL('../../src/web/js/api.js', import.meta.url).href;
  const imports = { '/core/': new URL('../../src/core/', import.meta.url).href, '/kits/': new URL('../../kits/', import.meta.url).href };
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><output>Waiting</output>
      <script type="importmap">${JSON.stringify({ imports })}</script>
      <script>
        const report = (error) => { document.querySelector('output').textContent = JSON.stringify({ error }); };
        addEventListener('error', (event) => report(event.message));
        addEventListener('unhandledrejection', (event) => report(event.reason.message));
      </script>
      <script type="module">
        import { openReports } from ${JSON.stringify(reports)};
        import { api } from ${JSON.stringify(apiJs)};
        const asked = [];
        api.reports = { list: async (p, f) => { asked.push(f); return { reports: [], versions: [], unread: null }; } };
        const ctx = (f, packages) => ({ s: { project: { id: 'habits' }, view: { record: { id: f, updated: 'u1' } }, me: { name: 'Lane', seat: 'product', packages } }, repaint() {} });
        openReports(ctx('absent', []));
        openReports(ctx('loaded', ['reports']));
        openReports(ctx('older-server', undefined));
        document.querySelector('output').textContent = JSON.stringify({ asked });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=3000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  assert.equal(result.error, undefined);
  assert.deepEqual(result.asked, ['loaded', 'older-server']);
});
