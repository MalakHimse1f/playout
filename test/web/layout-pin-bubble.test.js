// PL-070: a comment pin on Layout sits on its own frame, so its bubble, opened by keyboard focus or hover, shows in
// full and is not hidden under the next page's frames. The stuck page heading and the device heads still cover a pin
// scrolled under them.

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

const row = (n) => `<section class="ly-row">
  <div class="ly-rh"><div class="ly-rt"><span class="ly-pnum">${n}</span><b class="ly-rn">A page name wide enough to reach over the frames</b></div></div>
  <div class="ly-cells"><div class="ly-cell"><div class="ly-fw cp-frame"><div style="width:300px; height:600px; background:#ddd"></div>
    <button class="cp-pin" id="pin${n}" style="left:30%; top:90%"><i>L</i><span class="cp-bubble"><strong>Lane · Bottom</strong>A comment on the lowest part of this page, long enough to take a few lines.</span></button>
  </div></div></div>
</section>`;

async function measure() {
  const dir = await mkdtemp(path.join(tmpdir(), 'playout-ly-pin-'));
  try {
    const page = path.join(dir, 'page.html');
    // a headless page has no keyboard focus to show, so .kb stands in for :focus-visible in the app's own rules
    await writeFile(page, `<!doctype html><meta charset="utf-8"><style>${(await css()).replaceAll(':focus-visible', '.kb')}
      .app { width: 900px; height: 580px; }
      .cp-bubble { transition: none; pointer-events: auto; } /* hit-testable, so what covers it shows */</style>
      <div class="app"><div class="ly"><div class="ly-body"><div class="ly-board">
        <div class="ly-scroll"><div class="ly-sheet" style="--ly-pad:40px; --ly-gap:56px; --ly-cols:300px">
          <div class="ly-cols"><div class="ly-col"><b>Phone</b></div></div>
          <div class="ly-rows">${row(1)}${row(2)}</div>
        </div></div>
      </div></div></div></div>
      <output></output>
      <script>
        const s = document.querySelector('.ly-scroll');
        const heads = document.querySelector('.ly-cols');
        s.style.setProperty('--ly-heads', heads.offsetHeight + 'px');
        const pin = document.getElementById('pin1');
        const at = (el) => { const r = el.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); };
        const out = [];

        // the pin is on its own frame
        const f = pin.parentElement.getBoundingClientRect(), p = pin.getBoundingClientRect();
        out.push(p.top >= f.top && p.top <= f.bottom && p.left >= f.left && p.left <= f.right ? 'on its frame' : 'off its frame');

        // scrolled under the stuck page heading, then under the device heads, the pin is covered
        const rh = document.querySelector('.ly-rh');
        const icon = pin.querySelector('i');
        const middle = (el) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; };
        s.scrollTop += middle(icon) - (heads.offsetHeight + rh.offsetHeight / 2);
        out.push(at(icon)?.closest('.ly-rh') ? 'under heading' : 'over heading');
        s.scrollTop += middle(icon) - middle(heads);
        out.push(at(icon)?.closest('.ly-cols') ? 'under heads' : 'over heads');

        // keyboard focus opens the bubble; every part of it is on top
        s.scrollTop += middle(icon) - 450;
        pin.classList.add('kb');
        const bubble = pin.querySelector('.cp-bubble');
        const b = bubble.getBoundingClientRect();
        let shown = getComputedStyle(bubble).visibility === 'visible' && b.height > 0;
        for (let x = b.left + 10; x < b.right - 9; x += 12) for (let y = b.top + 10; y < b.bottom - 9; y += 8) { // inside its rounded corners
          if (!document.elementFromPoint(x, y)?.closest('#pin1 .cp-bubble')) shown = false;
        }
        out.push(shown ? 'bubble shown' : 'bubble covered');
        document.querySelector('output').textContent = out.join(',');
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

test('a pin on the lowest frame of a page shows its whole bubble; stuck headings still cover pins', { skip }, async () => {
  assert.equal(await measure(), 'on its frame,under heading,under heads,bubble shown');
});
