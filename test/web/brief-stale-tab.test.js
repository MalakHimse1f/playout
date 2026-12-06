// PL-170: out-of-date ground takes the done tick off the Brief tab, a stale card alone keeps the wires from replaying
// their animation on every repaint, and a run that waited before anything ran says it waits for people.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { stripWords } from '../../src/web/js/backlog/progress.js';
import { findBrowser } from '../../src/server/raster.js';
import { tempDir, write } from '../server/helpers.js';

test('a run that waited before its first stage says it waits for people, not that a stage is done', () => {
  const line = 'stopping before decisions: the facts need a confirmed answer. Decide them, or run with --auto.';
  const words = stripWords({ state: 'done', kind: 'run', stage: 'decisions', plan: ['decisions'], stages: {}, entries: [], lines: [line] });
  assert.deepEqual([words.title, words.line], ['Waiting for people', 'Waiting before Decisions.']);
});

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

test('the Brief tab drops its done tick while ground is out of date, and a stale card alone draws the wires once', { skip }, async (t) => {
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
        import step, { wiresLive } from ${JSON.stringify(brief)};
        const view = (groundCurrent) => ({ has: { ground: true }, groundCurrent, record: { runs: [] } });
        const out = {
          stale: step.status(view(false), {}),
          current: step.status(view(true), {}),
          none: step.status({ has: {} }, {}),
          staleOnly: wiresLive(null, ['stale', 'idle', 'idle']),
          failedOnly: wiresLive({ state: 'failed' }, ['failed', 'waiting', 'waiting']),
          idle: wiresLive(null, ['idle', 'idle', 'idle']),
          running: wiresLive({ state: 'running' }, ['idle', 'idle', 'idle']),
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
  assert.deepEqual(result, { stale: 'ready', current: 'done', none: 'needs you', staleOnly: true, failedOnly: true, idle: false, running: true });
});
