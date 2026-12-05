// PL-015: while Layout waits for a part to be clicked, its prompt never covers the bar (Guides and Component
// library, or the View menu that holds them on a phone), a device's pose picker or, on a phone, the stuck page heading.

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

const css = async () => (await Promise.all(['tokens', 'app', 'decide', 'layout', 'pins'].map((name) => readFile(new URL(`../../src/web/css/${name}.css`, import.meta.url), 'utf8')))).join('\n');
const ANCHORED = /@supports \(top: anchor\(bottom\)\) \{[^{}]*\{[^{}]*\}\s*\}/;

/** What the prompt leaves clear, at `width`. `inBar`: the Comment button sits in the bar, as Layout puts it under 640px. */
async function measure(width, { inBar = false, styles } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'playout-cp-hint-'));
  try {
    const page = path.join(dir, 'page.html');
    const dock = '<div class="dc-dock cp-dock"><button class="btn quiet sm">Comment</button></div>';
    await writeFile(page, `<!doctype html><meta charset="utf-8"><style>${styles ?? await css()}
      .app { width: ${width}px; height: 800px; } .cp-hint { animation: none; }</style>
      <div class="app"><div class="view ws"><div class="shell">
        <main class="center" style="grid-column:1/-1">
          <div class="ly"><div class="ly-banners"></div><div class="ly-body">
            <div class="ly-board">
              <div class="ly-bar">
                <button class="btn sm ly-devpick">Devices</button><button class="btn sm ly-devpick ly-pagepick">Pages</button>
                <button class="btn sm ly-devpick ly-viewpick">View</button>
                <button class="btn sm ly-guides">Guides</button><button class="btn sm ly-tool">Component library</button>
                ${inBar ? dock.replace('cp-dock', 'cp-dock in-bar') : ''}
              </div>
              <div class="lc-hold" hidden></div>
              <div class="ly-scroll dots"><div class="ly-sheet" style="height:1200px">
                <div class="ly-cols" style="--ly-cols:auto"><div class="ly-col"><b>Phone</b><button class="btn sm ly-posepk">Portrait</button></div></div>
                <div class="ly-rows"><section class="ly-row">
                  <div class="ly-rh"><div class="ly-rt"><b>New report</b></div><button class="btn sm ly-state">Default</button></div>
                </section></div>
              </div></div>
            </div>
          </div></div>
          ${inBar ? '' : dock}
          <div class="cp-hint" data-cp="">Click any part to comment on it<kbd>Esc</kbd></div>
        </main>
      </div></div></div>
      <output></output>
      <script>
        const hint = document.querySelector('.cp-hint').getBoundingClientRect();
        const clear = (sel) => {
          const b = document.querySelector(sel);
          if (getComputedStyle(b).display === 'none') return 'hidden';
          const r = b.getBoundingClientRect();
          return r.bottom <= hint.top || r.top >= hint.bottom || r.right <= hint.left || r.left >= hint.right ? 'clear' : 'covered';
        };
        document.querySelector('output').textContent = ['.ly-guides', '.ly-tool', '.ly-viewpick', '.ly-posepk', '.ly-rh', '.cp-dock'].map(clear).join(',');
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

test('on a wide canvas the comment prompt clears Guides, Component library, the pose picker and the Comment button', { skip }, async () => {
  assert.equal(await measure(700), 'clear,clear,hidden,clear,clear,clear');
});

test('on a phone the comment prompt clears the View menu, the pose picker and the stuck page heading', { skip }, async () => {
  assert.equal(await measure(390, { inBar: true }), 'hidden,hidden,clear,clear,clear,clear');
});

test('where the browser cannot anchor, the comment prompt still clears the bar and the Comment button', { skip }, async () => {
  const styles = await css();
  assert.match(styles, ANCHORED, 'the anchored place is behind @supports');
  assert.match(await measure(700, { styles: styles.replace(ANCHORED, '') }), /^clear,clear,hidden,clear,clear,clear$/);
});
