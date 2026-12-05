// PL-075: on a phone the Backlog detail sheet's sticky footer leaves room for the sheet's last section once the
// sheet is scrolled to its end. PL-121: on a touch screen its buttons are finger-sized and the small ones share a row.
// The markup is a work order's sheet as the Backlog step paints it.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { findBrowser } from '../../src/server/raster.js';
import { tempDir, write } from '../server/helpers.js';

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

const sec = (body) => `<div class="sec"><h4>Section</h4><p>${body}</p></div>`;

async function run(t, width, height, touch = false) {
  const dir = tempDir(t);
  const css = (name) => new URL(`../../src/web/css/${name}.css`, import.meta.url).href;
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
      ${['tokens', 'app', 'backlog'].map((name) => `<link rel="stylesheet" href="${css(name)}">`).join('')}
      <style>.sec { animation: none !important; } .top { height: 48px; }</style>
      <div class="app"><div class="view ws">
        <header class="top"></header>
        <div class="shell">
          <aside class="left"></aside>
          <main class="center"></main>
          <aside class="right">
            ${sec('Build the form. How often a habit repeats, the daily way.').repeat(6)}
            <div class="sec"><h4>Work order file</h4><p class="bl-path"><code>out/orders/form.md</code></p>
              <div class="bl-act"><button class="btn sm" type="button">Read</button><a class="btn sm" href="#">Open</a></div>
              <p class="bl-after">As last written to the feature folder. <button class="lk" type="button">Export the files</button></p></div>
            <div class="sec-act bl-detail">
              <button class="btn pri wide" type="button" disabled>Build this order</button>
              <small class="bl-why">This project has no check commands, so nothing could say whether a build works. <a class="lk" href="#">Project settings</a></small>
              <button class="btn wide" type="button">Copy<kbd>⏎</kbd></button>
              <div class="bl-acts"><button class="btn sm" type="button">Comment<kbd>C</kbd></button><button class="btn sm" type="button">Hold</button><button class="btn sm" type="button">Mark done</button><button class="btn sm quiet" type="button">Close<kbd>Esc</kbd></button></div>
            </div>
          </aside>
        </div>
      </div></div>
      <output>Waiting</output>
      <script type="module">
        const sheet = document.querySelector('.right');
        sheet.scrollTop = sheet.scrollHeight;
        await new Promise((resolve) => { setTimeout(resolve, 100); });
        const box = (el) => el.getBoundingClientRect();
        const last = box([...sheet.querySelectorAll(':scope > .sec')].at(-1));
        const foot = box(sheet.querySelector('.sec-act'));
        const [build, copy] = [...sheet.querySelectorAll('.sec-act > .btn.wide')].map(box);
        document.querySelector('output').textContent = JSON.stringify({
          width: innerWidth, atEnd: sheet.scrollTop + sheet.clientHeight >= sheet.scrollHeight - 1,
          sheetTop: box(sheet).top, lastTop: last.top, lastBottom: last.bottom, footTop: foot.top,
          pairRow: Math.abs(build.top - copy.top) < 1,
          heights: [...sheet.querySelectorAll('.sec-act .btn')].map((el) => box(el).height),
          smallTops: [...sheet.querySelectorAll('.bl-acts .btn')].map((el) => box(el).top),
        });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu', '--disable-background-networking',
    '--no-first-run', ...(touch ? ['--blink-settings=primaryPointerType=2,availablePointerTypes=2,primaryHoverType=1,availableHoverTypes=1'] : []),
    `--window-size=${width},${height}`, '--virtual-time-budget=2000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  return JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
}

for (const [width, height] of [[390, 844], [375, 667]]) {
  test(`on a ${width}x${height} phone, scrolled to the end, the detail sheet shows its last section in full above the sticky footer`, { skip }, async (t) => {
    const r = await run(t, width, height);
    assert.ok(r.width < 500, `phone width, got ${r.width}px`);
    assert.ok(r.atEnd, 'scrolled to the end');
    assert.ok(r.lastTop >= r.sheetTop - 1, `last section starts inside the sheet: ${r.lastTop} vs ${r.sheetTop}`);
    assert.ok(r.lastBottom <= r.footTop + 1, `last section ends above the footer: ${r.lastBottom} vs ${r.footTop}`);
  });
}

test('a work order and a scenario mark their footer as the detail sheet\'s, the summary does not', () => {
  const source = fs.readFileSync(new URL('../../src/web/js/backlog/pane.js', import.meta.url), 'utf8');
  const footers = (name) => source.split(/\nexport function /).find((part) => part.startsWith(name))?.match(/h\('div\.sec-act[^']*'/g);
  assert.deepEqual(footers('orderPane'), ["h('div.sec-act.bl-detail'"]);
  assert.deepEqual(footers('scenarioPane'), ["h('div.sec-act.bl-detail'"]);
  assert.deepEqual(footers('summaryPane'), ["h('div.sec-act'"]);
});

test('on a wide screen the footer keeps its buttons one under another', { skip }, async (t) => {
  const r = await run(t, 1280, 844);
  assert.equal(r.pairRow, false);
});

for (const [width, height] of [[375, 667], [390, 844]]) {
  test(`on a ${width}px touch screen every footer button is at least 44px tall and the small ones sit on one row`, { skip }, async (t) => {
    const r = await run(t, width, height, true);
    assert.equal(r.heights.length, 6);
    for (const h of r.heights) assert.ok(h >= 44, `button ${h}px tall, wanted 44px: ${r.heights}`);
    assert.equal(new Set(r.smallTops.map(Math.round)).size, 1, `small buttons on one row: ${r.smallTops}`);
    assert.ok(r.lastBottom <= r.footTop + 1, `last section still ends above the footer: ${r.lastBottom} vs ${r.footTop}`);
  });
}
