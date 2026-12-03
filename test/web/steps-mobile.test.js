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

test('at phone width the step tabs scroll without covering the workspace controls', { skip }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'playout-mobile-steps-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const css = await Promise.all(['tokens', 'app'].map((name) => readFile(new URL(`../../src/web/css/${name}.css`, import.meta.url), 'utf8')));
  const tabs = ['Brief', 'Research', 'Decide', 'Scope', 'Layout', 'Spec', 'Backlog'];
  const page = path.join(dir, 'steps.html');
  await writeFile(page, `<!doctype html><meta charset="utf-8"><style>${css.join('\n')}
    .app { width: 402px; }</style>
    <div class="app"><header class="top">
      <div class="top-l"><button class="icon-btn left-btn">List</button><a class="brand" href="#">◆</a></div>
      <div class="top-c"><nav class="steps">${tabs.map((tab) => `<button class="step">${tab}</button>`).join('')}</nav></div>
      <div class="top-r"><button class="icon-btn">Branches</button><button class="icon-btn">Ask</button><button class="icon-btn">Seat</button></div>
    </header></div>
    <output></output>
    <script>
      const hit = (element) => {
        const rect = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
      };
      const track = document.querySelector('.top-c');
      const list = document.querySelector('.left-btn');
      const brand = document.querySelector('.brand');
      const seat = document.querySelector('.top-r button:last-child');
      const first = document.querySelector('.step');
      const last = document.querySelector('.step:last-child');
      const checks = [hit(list), hit(brand), hit(seat), hit(first), track.scrollWidth > track.clientWidth];
      track.scrollLeft = track.scrollWidth;
      checks.push(hit(list), hit(seat), hit(last));
      document.querySelector('output').textContent = checks.join(',');
    </script>`);
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--disable-gpu', '--disable-background-networking', '--no-first-run',
    `--user-data-dir=${path.join(dir, 'profile')}`, pathToFileURL(page).href,
  ], { timeout: 30000 });
  assert.equal(stdout.match(/<output>([^<]*)<\/output>/)?.[1], 'true,true,true,true,true,true,true,true');
});
