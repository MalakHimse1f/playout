// PL-068: in a device column wider than the canvas's view, the device name, its pose and Play line up as one group
// at every pan position, even where the canvas shows a scrollbar that takes width from its view.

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

/** At each pan position across a 2000px column in a `width` canvas: how far the device name's middle is from the middle of its pose and Play, and from the middle of the note under them. */
async function measure(width) {
  const dir = await mkdtemp(path.join(tmpdir(), 'playout-ly-colhead-'));
  try {
    const page = path.join(dir, 'page.html');
    await writeFile(page, `<!doctype html><meta charset="utf-8"><style>${await css()}
      .app { width: ${width}px; height: 700px; }
      /* a scrollbar that takes width, as on Windows, Linux or a Mac set to always show scrollbars */
      .ly-scroll::-webkit-scrollbar { width: 15px; height: 15px; }</style>
      <div class="app"><div class="ly"><div class="ly-body"><div class="ly-board">
        <div class="ly-scroll"><div class="ly-sheet" style="--ly-pad:40px; --ly-gap:56px; --ly-width:2080px; --ly-cols:2000px">
          <div class="ly-cols"><div class="ly-col">
            <b>Web browser</b>
            <div class="ly-colc"><button class="pk ly-posepk"><span class="pk-v">1920 px</span></button><button class="icon-btn ly-play"></button></div>
            <em class="ly-colsub">Every pose it ships in</em>
          </div></div>
          <div class="ly-cells"><div class="ly-cell" style="height:1400px"></div></div>
        </div></div>
      </div></div></div></div>
      <output></output>
      <script>
        const s = document.querySelector('.ly-scroll');
        const mid = (...els) => {
          const rs = els.map((el) => el.getBoundingClientRect());
          return (Math.min(...rs.map((r) => r.left)) + Math.max(...rs.map((r) => r.right))) / 2;
        };
        const out = [0, 0.25, 0.5, 0.75, 1].map((f) => {
          s.scrollLeft = (s.scrollWidth - s.clientWidth) * f;
          const name = mid(document.querySelector('.ly-col > b'));
          const pose = mid(...document.querySelectorAll('.ly-colc > *'));
          const note = mid(document.querySelector('.ly-colsub'));
          return Math.abs(name - pose) <= 1 && Math.abs(name - note) <= 1 ? 'aligned' : \`off \${(pose - name).toFixed(0)}\`;
        });
        document.querySelector('output').textContent = out.join(',') + (s.clientWidth < s.offsetWidth ? '' : ',no scrollbar');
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

const all = Array(5).fill('aligned').join(',');

test('panning across a device column wider than a wide canvas keeps its name, pose and Play together', { skip }, async () => {
  assert.equal(await measure(1000), all);
});

test('panning across a device column wider than a phone canvas keeps its name, pose and Play together', { skip }, async () => {
  assert.equal(await measure(390), all);
});
