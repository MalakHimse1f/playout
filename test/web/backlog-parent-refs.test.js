// PL-177: the work-order pane lists a gap child's pinned parent reference with its owner, and flags a gap opened
// before Playout pinned its parent's engineering context (PL-076).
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

test('the pane lists the parent reference with its owner, and flags a gap opened before pinning', { skip }, async (t) => {
  const dir = tempDir(t);
  const pane = new URL('../../src/web/js/backlog/pane.js', import.meta.url).href;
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
        import { engineeringRecords } from ${JSON.stringify(pane)};
        const item = { id: 'history', order: { id: 'history', scenario: 'history', title: 'Look back over a month' } };
        const origin = { feature: 'parent-feat', order: 'history' };
        const pinned = {
          brief: { text: 'Paging', origin }, orders: {},
          engineeringContext: { refs: [{ id: 'eng-7', question: 'Page the history list?', owner: 'Riley', status: 'open', consequences: [] }], records: [] },
        };
        const older = { brief: { text: 'Paging', origin }, orders: {} };
        const plain = { brief: { text: 'Paging' }, orders: {} };
        const shown = (record) => {
          const node = engineeringRecords(item, { s: { view: { record } } });
          return node ? { text: node.textContent, warn: node.querySelectorAll('.bl-warn').length, rows: node.querySelectorAll('li').length } : null;
        };
        document.querySelector('output').textContent = JSON.stringify({ pinned: shown(pinned), older: shown(older), plain: shown(plain) });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=1200',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  assert.equal(result.error, undefined);
  assert.match(result.pinned.text, /Engineering records/);
  assert.match(result.pinned.text, /Page the history list\? · owned by Riley · open · from the parent release parent-feat:eng-7/);
  assert.equal(result.pinned.rows, 1);
  assert.equal(result.pinned.warn, 0, 'a gap that pinned its parent is not flagged');
  assert.equal(result.older.warn, 1, 'a gap opened before pinning is flagged on screen');
  assert.match(result.older.text, /opened before Playout kept its parent release’s engineering records/);
  assert.equal(result.plain, null, 'an order with no engineering records shows no section');
});
