// PL-116: ground the targets put out of date shows on the Brief run card as out of date, not with the done tick.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { findBrowser } from '../../src/server/raster.js';
import { tempDir, write } from '../server/helpers.js';

test('the card has a look for out-of-date ground that shows no done tick', () => {
  const css = fs.readFileSync(new URL('../../src/web/css/brief.css', import.meta.url), 'utf8');
  assert.match(css, /\.rn\[data-s="stale"\] \{[^}]*border-style: dashed/);
  assert.doesNotMatch(css, /\[data-s="stale"\] \.rn-ok/, 'the tick stays hidden');
});

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

test('a Brief run card shows out-of-date ground as stale, and current ground as done', { skip }, async (t) => {
  const dir = tempDir(t);
  const imports = {
    '/core/': new URL('../../src/core/', import.meta.url).href,
    '/kits/': new URL('../../kits/', import.meta.url).href,
  };
  const brief = new URL('../../src/web/js/steps/brief.js', import.meta.url).href;
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><output>Waiting</output>
      <script type="importmap">${JSON.stringify({ imports })}</script>
      <script>addEventListener('error', (e) => { document.querySelector('output').textContent = JSON.stringify({ error: e.message }); });</script>
      <script type="module">
        import { stageState } from ${JSON.stringify(brief)};
        const view = (groundCurrent) => ({ has: { ground: true, research: true }, groundCurrent, record: { runs: [] } });
        const out = {
          stale: stageState('ground', { view: view(false) }),
          current: stageState('ground', { view: view(true) }),
          research: stageState('research', { view: view(false) }),
          running: stageState('ground', { view: view(false), job: { state: 'running', plan: ['ground'], stages: { ground: 'running' } } }),
        };
        document.querySelector('output').textContent = JSON.stringify(out);
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=2000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1]);
  assert.deepEqual(result, { stale: 'stale', current: 'done', research: 'done', running: 'running' });
});
