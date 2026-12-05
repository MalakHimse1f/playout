// PL-084: every report file shows somewhere. One that is on no order of the slice (it names only the feature, names an
// order that is not in the plan, or could not be read) is listed in the slice summary with why it is not placed.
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

test('the slice summary lists a report it cannot place, with why', { skip }, async (t) => {
  const dir = tempDir(t);
  const reports = new URL('../../src/web/js/backlog/reports.js', import.meta.url).href;
  const apiJs = new URL('../../src/web/js/api.js', import.meta.url).href;
  const imports = { '/core/': new URL('../../src/core/', import.meta.url).href, '/kits/': new URL('../../kits/', import.meta.url).href };
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><output>Waiting</output><main></main>
      <script type="importmap">${JSON.stringify({ imports })}</script>
      <script>
        const report = (error) => { document.querySelector('output').textContent = JSON.stringify({ error }); };
        addEventListener('error', (event) => report(event.message));
        addEventListener('unhandledrejection', (event) => report(event.reason.message));
      </script>
      <script type="module">
        import { reportSummary } from ${JSON.stringify(reports)};
        import { api } from ${JSON.stringify(apiJs)};
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        const base = { written: '2026-12-05T08:00:00Z', at: null, stale: false, outcome: null };
        const list = [
          { ...base, id: 'placed', order: 'o1', line: 'x', happened: 'On its order.' },
          { ...base, id: 'feature-only', feature: 'streaks', line: 'x', happened: 'No order says when a day ends.' },
          { ...base, id: 'gone', feature: 'streaks', order: 'o9', line: 'x', happened: 'y' },
          { ...base, id: 'huge', error: 'It is larger than 64 KB, so Playout does not read it.', skipped: true },
          { ...base, id: 'redone', order: 'old', line: 'x', happened: 'z', error: 'It names old, which is not a work order of any feature.', nowhere: true },
          { ...base, id: 'answered', feature: 'streaks', line: 'x', happened: 'y', outcome: { state: 'rejected' } },
        ];
        api.reports = { list: async () => ({ reports: list, versions: [], unread: { reports: 12, updates: 1 } }) };
        const main = document.querySelector('main');
        const item = { id: 'o1', key: 'O1', order: { title: 'Streaks' } };
        const model = { byId: new Map([['o1', item]]) };
        const ctx = { s: { project: { id: 'habits' }, view: { record: { id: 'streaks', updated: 'u1' } }, me: { name: 'Lane', seat: 'product' } }, open() {} };
        ctx.repaint = () => { main.replaceChildren(reportSummary(model, ctx) ?? ''); };
        ctx.repaint();
        await wait(50);
        const rows = [...main.querySelectorAll('.rp-unplaced li')].map((li) => li.textContent);
        document.querySelector('output').textContent = JSON.stringify({ text: main.textContent, rows, orders: main.querySelectorAll('.rp-orders li').length, buttons: main.querySelectorAll('.rp-unplaced button').length });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=3000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  assert.equal(result.error, undefined);
  assert.match(result.text, /1 line reported from the repository/);
  assert.equal(result.orders, 1);
  assert.match(result.text, /4 reports could not be placed/);
  assert.deepEqual(result.rows, [
    'feature-onlyIt names no work order.No order says when a day ends.',
    'goneIt names o9, which is not a work order of this feature.y',
    'hugeIt is larger than 64 KB, so Playout does not read it.',
    'redoneIt names old, which is not a work order of any feature.z',
  ]);
  assert.equal(result.buttons, 0, 'fixed or removed in the folder, not answered here');
  // PL-085: a folder holding more than Playout reads says how many it left, in one line each.
  assert.match(result.text, /12 more files in \.playout\/reports\/ were not read\./);
  assert.match(result.text, /1 more file in \.playout\/updates\/ was not read\./);
});
