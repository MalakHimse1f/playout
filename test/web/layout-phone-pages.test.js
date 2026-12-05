// PL-069: on a phone, Layout's page list opens where the details pane sits, under the canvas, not across it.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { findBrowser } from '../../src/server/raster.js';

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

test('on a phone the Layout page list leaves the canvas whole and live', { skip }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'playout-layout-phone-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const css = await Promise.all(['tokens', 'app', 'layout'].map((name) => readFile(new URL(`../../src/web/css/${name}.css`, import.meta.url), 'utf8')));
  const page = path.join(dir, 'layout.html');
  await writeFile(page, `<!doctype html><meta charset="utf-8"><style>${css.join('\n')}
    .app { width: 390px; height: 844px; right: auto; bottom: auto; } .left, .scrim { transition: none !important; }</style>
    <div class="app"><div class="view ws"><header class="top" style="height: 48px"></header>
      <div class="shell left-open">
        <aside class="left"><div class="pane-h"><h2>Layout</h2></div><div class="pane-b"><button>New report</button></div></aside>
        <main class="center"><div class="ly"><div class="ly-body"><div class="ly-board"><div class="ly-scroll"><div class="ly-sheet" style="height: 2000px"></div></div></div></div></div></main>
        <aside class="right"><div class="pane-h"><h2>Page</h2></div><div class="pane-b" style="height: 900px"></div></aside>
        <div class="scrim for-left"></div>
      </div>
    </div></div>
    <output>Start</output>
    <script>
      addEventListener('load', () => setTimeout(() => {
        const box = (s) => document.querySelector(s).getBoundingClientRect();
        const center = box('.center'), left = box('.left'), right = box('.right');
        const canvas = document.querySelector('.ly-scroll');
        const live = [[.1, .1], [.9, .5], [.5, .95]].every(([x, y]) => canvas.contains(document.elementFromPoint(center.x + center.width * x, center.y + center.height * y)));
        const list = document.querySelector('.left button');
        const lb = list.getBoundingClientRect();
        document.querySelector('output').textContent = [
          center.width === 390, live, left.width === right.width, left.top === right.top, left.height === right.height,
          document.elementFromPoint(lb.x + lb.width / 2, lb.y + lb.height / 2) === list,
        ].join(',');
      }, 100));
    </script>`);
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--disable-gpu', '--disable-background-networking', '--no-first-run', '--window-size=1100,900', '--virtual-time-budget=1000',
    `--user-data-dir=${path.join(dir, 'profile')}`, pathToFileURL(page).href,
  ], { timeout: 30000 });
  assert.equal(stdout.match(/<output>([^<]*)<\/output>/)?.[1], Array(6).fill('true').join(','));
});
