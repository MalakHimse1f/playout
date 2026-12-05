// PL-067: a page heading on the Layout canvas stays inside the canvas at every pan position. With the canvas
// panned fully right, a heading as wide as it may grow still starts at the canvas's left edge, even where the
// canvas shows a scrollbar that takes width from its view.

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

const css = async () => (await Promise.all(['tokens', 'app', 'layout'].map((name) => readFile(new URL(`../../src/web/css/${name}.css`, import.meta.url), 'utf8')))).join('\n');

/** Each heading's left and right edge against the canvas's view, panned fully right, at `width`. */
async function measure(width) {
  const dir = await mkdtemp(path.join(tmpdir(), 'playout-ly-heading-'));
  try {
    const page = path.join(dir, 'page.html');
    const long = 'A page name long enough to want more room than any canvas gives it, '.repeat(3);
    await writeFile(page, `<!doctype html><meta charset="utf-8"><style>${await css()}
      .app { width: ${width}px; height: 700px; }
      /* a scrollbar that takes width, as on Windows, Linux or a Mac set to always show scrollbars */
      .ly-scroll::-webkit-scrollbar { width: 15px; height: 15px; }</style>
      <div class="app"><div class="ly"><div class="ly-body"><div class="ly-board">
        <div class="ly-scroll"><div class="ly-sheet" style="--ly-pad:40px; --ly-gap:56px; --ly-width:${width * 2}px; --ly-cols:${width}px">
          <div class="ly-cols"><div class="ly-col"><b>Phone</b></div></div>
          <div class="ly-rows"><section class="ly-row">
            <div class="ly-rh"><div class="ly-rt"><span class="ly-pnum">1</span><b class="ly-rn">${long}</b></div></div>
            <div class="ly-sub"><b>${long}</b></div>
            <div class="ly-cells"><div class="ly-cell" style="height:1400px"></div></div>
          </section></div>
          <div class="ly-end">${long}</div>
        </div></div>
      </div></div></div></div>
      <output></output>
      <script>
        const s = document.querySelector('.ly-scroll');
        s.scrollLeft = s.scrollWidth;
        const view = s.getBoundingClientRect();
        const right = view.left + s.clientWidth;
        document.querySelector('output').textContent = ['.ly-rh', '.ly-sub', '.ly-end'].map((sel) => {
          const r = document.querySelector(sel).getBoundingClientRect();
          return r.left >= view.left - 0.5 && r.right <= right + 0.5 ? 'inside' : \`out \${(r.left - view.left).toFixed(1)}\`;
        }).join(',') + (s.clientWidth < s.offsetWidth ? '' : ',no scrollbar');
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

test('on a wide canvas panned fully right, the page heading stays inside the canvas', { skip }, async () => {
  assert.equal(await measure(1000), 'inside,inside,inside');
});

test('on a phone canvas panned fully right, the page heading stays inside the canvas', { skip }, async () => {
  assert.equal(await measure(390), 'inside,inside,inside');
});
