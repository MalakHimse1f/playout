// PL-015: while Layout waits for a part to be clicked, its prompt sits on the drawings, under the bar and the
// device heads, so Guides and Component library (or the View menu that holds them on a phone) and each device's
// pose picker stay in sight and reachable.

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

const css = () => Promise.all(['tokens', 'app', 'layout', 'pins'].map((name) => readFile(new URL(`../../src/web/css/${name}.css`, import.meta.url), 'utf8')));

async function measure(width) {
  const dir = await mkdtemp(path.join(tmpdir(), 'playout-cp-hint-'));
  try {
    const page = path.join(dir, 'page.html');
    await writeFile(page, `<!doctype html><meta charset="utf-8"><style>${(await css()).join('\n')}
      .app { width: ${width}px; height: 800px; } .cp-hint { animation: none; }</style>
      <div class="app"><div class="view ws"><div class="shell">
        <main class="center" style="grid-column:1/-1">
          <div class="ly"><div class="ly-banners"></div><div class="ly-body">
            <div class="ly-board">
              <div class="ly-bar">
                <button class="btn sm ly-devpick">Devices</button><button class="btn sm ly-devpick ly-pagepick">Pages</button>
                <button class="btn sm ly-devpick ly-viewpick">View</button>
                <button class="btn sm ly-guides">Guides</button><button class="btn sm ly-tool">Component library</button>
              </div>
              <div class="lc-hold" hidden></div>
              <div class="ly-scroll dots"><div class="ly-sheet" style="height:1200px">
                <div class="ly-cols" style="--ly-cols:auto"><div class="ly-col"><b>Phone</b><button class="btn sm ly-posepk">Portrait</button></div></div>
              </div></div>
            </div>
          </div></div>
          <div class="cp-hint" data-cp="">Click any part to comment on it<kbd>Esc</kbd></div>
        </main>
      </div></div></div>
      <output></output>
      <script>
        const hint = document.querySelector('.cp-hint').getBoundingClientRect();
        const reach = (sel) => {
          const b = document.querySelector(sel);
          if (getComputedStyle(b).display === 'none') return 'hidden';
          const r = b.getBoundingClientRect();
          const clear = r.bottom <= hint.top || r.top >= hint.bottom || r.right <= hint.left || r.left >= hint.right;
          return clear && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b ? 'ok' : 'covered';
        };
        document.querySelector('output').textContent = [reach('.ly-guides'), reach('.ly-tool'), reach('.ly-viewpick'), reach('.ly-posepk')].join(',');
      </script>`);
    const { stdout } = await promisify(execFile)(browser, [
      '--headless', '--dump-dom', '--disable-gpu', '--disable-background-networking', '--no-first-run',
      `--user-data-dir=${path.join(dir, 'profile')}`, pathToFileURL(page).href,
    ], { timeout: 30000 });
    return stdout.match(/<output>([^<]*)<\/output>/)?.[1] ?? '';
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

test('on a wide canvas the comment prompt leaves Guides, Component library and the pose picker in sight and clickable', { skip }, async () => {
  assert.equal(await measure(700), 'ok,ok,hidden,ok');
});

test('on a phone the comment prompt leaves the View menu that holds Guides and Component library, and the pose picker, clickable', { skip }, async () => {
  assert.equal(await measure(390), 'hidden,hidden,ok,ok');
});
