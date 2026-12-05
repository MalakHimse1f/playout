// PL-115: a review that could not write the exported orders again says so on the review page.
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

test('the review page warns when the orders were not written again, and not otherwise', { skip }, async (t) => {
  const dir = tempDir(t);
  const review = new URL('../../src/web/js/backlog/review.js', import.meta.url).href;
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
        import { ordersWarning } from ${JSON.stringify(review)};
        const failed = ordersWarning({ orders: { ok: false, error: 'EACCES: permission denied' } });
        document.querySelector('output').textContent = JSON.stringify({
          failed: { cls: failed.className, text: failed.textContent },
          none: ordersWarning({}),
        });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=1500',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const raw = stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&');
  const result = JSON.parse(raw);
  assert.equal(result.error, undefined);
  assert.equal(result.failed.cls, 'bl-warn');
  assert.equal(result.failed.text, 'The orders were not written again. EACCES: permission denied. Export again to update them.');
  assert.equal(result.none, null);
});

test('the review page puts the orders warning with the results (PL-115)', async () => {
  const fs = await import('node:fs');
  const source = fs.readFileSync(new URL('../../src/web/js/backlog/review.js', import.meta.url), 'utf8');
  assert.match(source, /stale\(rv, record\)[^\n]*\n\s*ordersWarning\(rv\),/, 'shown beside the other warning on a finished review');
});
