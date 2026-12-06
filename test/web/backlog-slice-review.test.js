// PL-258: in slice 2, slice 1's review.json is still on disk. The Backlog reads it through one cache (backlog/files.js),
// which hands on the current slice's review only: the Review page title and headline, the review line under Measured
// so far and the sidebar Review count (steps/backlog.js, from files.get().review) show none; slice 1's stays reachable.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { findBrowser } from '../../src/server/raster.js';
import { freshSlice2 } from '../core/next-round-fixture.js';
import { tempDir, write } from '../server/helpers.js';

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

test('slice 2 shows no review while only slice 1 was reviewed, and links slice 1’s as history', { skip }, async (t) => {
  const dir = tempDir(t);
  const fresh = freshSlice2();
  // Slice 1 was reviewed before its sign-off at 10:00; slice 2's round started at 12:00 (next-round-fixture.js).
  const earlier = { at: '2026-12-04T10:00:00Z', trigger: 'build', checks: [{ name: 'test', cmd: 'node --test', ok: true, ms: 900, output: '' }], parts: null, shots: null, scenarios: [] };
  const current = { ...earlier, at: '2026-12-04T12:50:00Z', checks: [{ name: 'test', cmd: 'node --test', ok: false, ms: 900, output: '' }] };
  const js = (file) => new URL(`../../src/web/js/${file}`, import.meta.url).href;
  const imports = { '/core/': new URL('../../src/core/', import.meta.url).href, '/kits/': new URL('../../kits/', import.meta.url).href };
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><output>Waiting</output>
      <script type="importmap">${JSON.stringify({ imports })}</script>
      <script>
        const report = (error) => { document.querySelector('output').textContent = JSON.stringify({ error }); };
        addEventListener('error', (event) => report(event.message));
        addEventListener('unhandledrejection', (event) => report(event.reason.message));
        // The server's file route: review.json holds whatever the test puts there.
        window.stored = null;
        window.fetch = async (url) => new Response(JSON.stringify(window.stored), { status: 200, headers: { 'content-type': 'application/json' } });
      </script>
      <script type="module">
        import { derive } from ${JSON.stringify(js('state.js'))};
        import { backlogModel } from ${JSON.stringify(js('backlog/model.js'))};
        import { gates } from ${JSON.stringify(js('backlog/commands.js'))};
        import { featureFiles } from ${JSON.stringify(js('backlog/files.js'))};
        import { summaryPane } from ${JSON.stringify(js('backlog/pane.js'))};
        import { reviewPage, reviewPane } from ${JSON.stringify(js('backlog/review.js'))};
        const settings = { checks: { test: 'node --test' } };
        const noop = () => {};
        const record = ${JSON.stringify(fresh)};
        const shown = (stored) => new Promise((done) => {
          window.stored = stored;
          const files = featureFiles('habits', 'f1', () => {
            const view = derive(record, settings);
            const s = {
              project: { id: 'habits', settings, hasRepo: true, folders: [{ found: true, dir: '/habits', label: 'habits' }] },
              view, me: { seat: 'product', owner: true, packages: [] }, providers: null,
            };
            const ctx = {
              s, live: null, gate: gates(s, null), verdicts: {}, picking: 0, repaint: noop, walk: null,
              files: { ...files.get(), url: files.url, has: files.has },
              review: noop, build: noop, view: noop, open: noop, go: noop, downloadBacklog: noop, export: noop, planAgain: noop, fold: () => null,
            };
            const model = backlogModel(view, settings);
            const el = (nodes) => { const d = document.createElement('div'); d.append(...[nodes].flat(3).filter(Boolean)); return d; };
            const pane = el(reviewPane(model, ctx));
            const summary = el(summaryPane(model, ctx));
            const page = el(reviewPage(model, ctx));
            const measured = [...summary.querySelectorAll('h4')].find((x) => x.textContent === 'Measured so far').parentElement;
            const link = page.querySelector('.bl-earlier a');
            done({
              review: files.get().review?.at ?? null,
              earlier: files.get().earlier?.at ?? null,
              title: pane.querySelector('h3').textContent,
              headline: pane.querySelector('.sec p').textContent,
              tag: pane.querySelector('.sec-k .tag')?.textContent ?? null,
              measured: measured.querySelector('li:last-child').textContent,
              pageHead: page.querySelector('header p').textContent,
              history: page.querySelector('.bl-earlier')?.textContent ?? null,
              link: link ? { href: link.getAttribute('href'), target: link.target, text: link.textContent, hidden: link.querySelector('.sr')?.textContent ?? null } : null,
            });
          });
          files.sync({ feature: { record, files: ['review.json'] } });
        });
        const slice1 = await shown(${JSON.stringify(earlier)});
        const slice2 = await shown(${JSON.stringify(current)});
        document.querySelector('output').textContent = JSON.stringify({ slice1, slice2 });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=3000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  assert.equal(result.error, undefined);

  const { slice1: only, slice2: reviewed } = result;
  // The sidebar's Review count reads files.get().review: none, so no count.
  assert.equal(only.review, null, 'slice 1’s review is not handed on as the current review');
  assert.equal(only.earlier, '2026-12-04T10:00:00Z', 'it stays reachable as history');
  assert.equal(only.title, 'Not reviewed yet');
  assert.doesNotMatch(only.headline, /^Reviewed:/);
  assert.equal(only.tag, null, 'no review date beside the Review heading');
  assert.match(only.measured, /^Not reviewed yet\./);
  assert.equal(only.pageHead, 'The built app, held against the project’s checks and the wireframes.');
  assert.match(only.history, /^Slice 1 was reviewed .+\. Open slice 1’s review \(opens in a new tab\)$/);
  // It opens in a new tab, and says so to a screen reader; the line reads as decided.
  assert.deepEqual(only.link, { href: '/files/habits/f1/review.json', target: '_blank', text: 'Open slice 1’s review (opens in a new tab)', hidden: ' (opens in a new tab)' });

  // Once slice 2 is reviewed, its review is the one shown everywhere.
  assert.equal(reviewed.review, '2026-12-04T12:50:00Z');
  assert.equal(reviewed.earlier, null);
  assert.match(reviewed.headline, /^Reviewed: .*0 of 1 checks passed/);
  assert.match(reviewed.measured, /^Reviewed: .*0 of 1 checks passed/);
  assert.equal(reviewed.history, null);
});
