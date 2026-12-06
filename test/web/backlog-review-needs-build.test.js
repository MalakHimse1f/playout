// PL-135: the Backlog offers Review the build only once the current slice has a build. On a freshly planned slice 2
// neither the slice pane nor the Review page offers it, though slice 1 was built; once slice 2 has a build it is back.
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

test('a freshly planned slice 2 is not offered Review the build; once it has a build it is', { skip }, async (t) => {
  const dir = tempDir(t);
  const fresh = freshSlice2();
  const built = structuredClone(fresh);
  built.runs.push({ stage: 'build', at: '2026-12-04T12:40:00Z', ms: 60_000, ok: true });
  const js = (file) => new URL(`../../src/web/js/${file}`, import.meta.url).href;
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
        import { derive } from ${JSON.stringify(js('state.js'))};
        import { backlogModel } from ${JSON.stringify(js('backlog/model.js'))};
        import { gates } from ${JSON.stringify(js('backlog/commands.js'))};
        import { summaryPane } from ${JSON.stringify(js('backlog/pane.js'))};
        import { reviewPane } from ${JSON.stringify(js('backlog/review.js'))};
        const settings = { checks: { test: 'node --test' } };
        const noop = () => {};
        const shown = (record, review = null) => {
          const view = derive(record, settings);
          const s = {
            project: { id: 'habits', settings, hasRepo: true, folders: [{ found: true, dir: '/habits', label: 'habits' }] },
            view, me: { seat: 'product', owner: true, packages: [] }, providers: null,
          };
          const gate = gates(s, null);
          const ctx = {
            s, live: null, gate, verdicts: {}, picking: 0, repaint: noop,
            files: { review, errors: {}, has: () => false, url: (p) => p },
            review: noop, build: noop, view: noop, open: noop, go: noop, downloadBacklog: noop, export: noop, planAgain: noop,
          };
          const model = backlogModel(view, settings);
          const pane = document.createElement('div');
          pane.append(...summaryPane(model, ctx).flat().filter(Boolean));
          const page = document.createElement('div');
          page.append(...reviewPane(model, ctx).flat(2).filter(Boolean));
          const labels = (el) => [...el.querySelectorAll('button')].map((b) => b.textContent.trim());
          return { gate: gate.review?.text ?? null, pane: labels(pane), page: labels(page), pageText: page.textContent };
        };
        // Slice 1 was reviewed before its sign-off: its review.json is still on disk when slice 2 starts.
        const earlier = { at: '2026-12-04T10:00:00Z', checks: [{ name: 'test', cmd: 'node --test', ok: true, output: '' }], parts: null, shots: null, review: null, fix: null, before: null };
        document.querySelector('output').textContent = JSON.stringify({
          fresh: shown(${JSON.stringify(fresh)}), built: shown(${JSON.stringify(built)}), reviewed: shown(${JSON.stringify(fresh)}, earlier),
        });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=1500',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  assert.equal(result.error, undefined);

  const { fresh: before, built: after, reviewed } = result;
  assert.ok(before.pane.some((b) => /^Build 1 open order/.test(b)), `the slice pane offers the build: ${before.pane}`);
  assert.ok(!before.pane.includes('Review the build'), 'nothing is built in slice 2: no Review the build');
  assert.ok(!before.page.some((b) => /^Run review/.test(b)), 'nor a review to run on the Review page');
  assert.match(before.pageText, /Build first, then review\./);
  assert.equal(before.gate, 'Nothing is built in slice 2 yet. Build first, then review.');

  // Slice 1's review is still shown on the Review page: with no Run review, the page says why there is none.
  assert.ok(!reviewed.page.some((b) => /^Run review/.test(b)), `no review to run: ${reviewed.page}`);
  assert.match(reviewed.pageText, /Nothing is built in slice 2 yet\. Build first, then review\./);

  assert.ok(after.pane.includes('Review the build'), 'slice 2 has a build: Review the build is offered');
  assert.ok(after.page.some((b) => /^Run review/.test(b)));
  assert.equal(after.gate, null);
});
