// PL-120: at phone width, a pin's bubble, opened by hover or keyboard focus, shows in full inside the canvas and
// is not covered by its page heading or the device heads: for a pin in the middle of a narrow frame and one near
// its top.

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

const css = async () => (await Promise.all(['tokens', 'app', 'layout', 'pins'].map((name) => readFile(new URL(`../../src/web/css/${name}.css`, import.meta.url), 'utf8')))).join('\n');
const bubble = new URL('../../src/web/js/comments/bubble.js', import.meta.url).href;

const text = 'A comment long enough to take several lines of the bubble, so that it is tall and wide and reaches far from its pin.';
const pin = (id, left, top) => `<button class="cp-pin" id="${id}" style="left:${left}; top:${top}"><i>L</i><span class="cp-bubble"><strong>Lane · Part</strong>${text}</span></button>`;

async function measure() {
  const dir = await mkdtemp(path.join(tmpdir(), 'playout-ly-pin-fit-'));
  try {
    const page = path.join(dir, 'page.html');
    // a headless page has no pointer or keyboard focus to show, so .hv and .kb stand in for :hover and :focus-visible
    await writeFile(page, `<!doctype html><meta charset="utf-8"><style>${(await css()).replaceAll(':focus-visible', '.kb').replaceAll(':hover', '.hv')}
      .app { width: 390px; height: 700px; }
      .cp-bubble { transition: none; pointer-events: auto; } /* hit-testable, so what covers it shows */</style>
      <div class="app"><div class="ly"><div class="ly-body"><div class="ly-board">
        <div class="ly-scroll"><div class="ly-sheet" style="--ly-pad:16px; --ly-gap:32px; --ly-cols:300px">
          <div class="ly-cols"><div class="ly-col"><b>Phone</b></div></div>
          <div class="ly-rows"><section class="ly-row">
            <div class="ly-rh"><div class="ly-rt"><span class="ly-pnum">1</span><b class="ly-rn">A page name wide enough to reach over the frame</b></div></div>
            <div class="ly-cells"><div class="ly-cell"><div class="ly-fw cp-frame"><div style="width:300px; height:600px; background:#ddd"></div>
              ${pin('middle', '50%', '50%')}${pin('top', '50%', '2%')}
            </div></div></div>
          </section></div>
        </div></div>
      </div></div></div></div>
      <output></output>
      <script type="module">
        import { fitBubble } from ${JSON.stringify(bubble)};
        const s = document.querySelector('.ly-scroll');
        s.style.setProperty('--ly-heads', document.querySelector('.ly-cols').offsetHeight + 'px');
        const canvas = s.getBoundingClientRect();
        const out = [];
        for (const id of ['middle', 'top']) for (const how of ['hv', 'kb']) {
          const el = document.getElementById(id);
          el.classList.add(how);
          fitBubble(el);
          const b = el.querySelector('.cp-bubble').getBoundingClientRect();
          let ok = b.left >= canvas.left && b.right <= canvas.left + s.clientWidth && b.top >= canvas.top && b.bottom <= canvas.bottom;
          for (let x = b.left + 10; x < b.right - 9; x += 12) for (let y = b.top + 10; y < b.bottom - 9; y += 8) { // inside its rounded corners
            if (!document.elementFromPoint(x, y)?.closest('#' + id + ' .cp-bubble')) ok = false;
          }
          out.push(id + ' ' + how + (ok ? ' shown' : ' cut'));
          el.classList.remove(how);
        }
        document.querySelector('output').textContent = out.join(',');
      </script>`);
    const { stdout } = await promisify(execFile)(browser, [
      '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu', '--disable-background-networking',
      '--no-first-run', '--virtual-time-budget=1200', `--user-data-dir=${path.join(dir, 'profile')}`, pathToFileURL(page).href,
    ], { timeout: 30000 });
    return stdout.match(/<output>([^<]*)<\/output>/)?.[1] ?? '';
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

test('at phone width a pin bubble opens fully inside the canvas and clear of headings, by hover or focus', { skip }, async () => {
  assert.equal(await measure(), 'middle hv shown,middle kb shown,top hv shown,top kb shown');
});
