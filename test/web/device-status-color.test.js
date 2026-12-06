// PL-147: the device kit draws the status bar in --dv-status, the color that reads on the app's background. Where the
// status bar sits on the desk instead (an iPad app in a window), it keeps the kit's black, readable on the desk.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { findBrowser } from '../../src/server/raster.js';
import { sampleHTML } from '../../src/web/js/visual/sample.js';
import { tempDir, write } from '../server/helpers.js';

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

const night = JSON.parse(readFileSync(new URL('../core/fixtures/visual-directions.json', import.meta.url), 'utf8')).options.find((o) => o.id === 'night');

async function statusColors(t, poses) {
  const dir = tempDir(t);
  const kit = new URL('../../kits/devices/devices.css', import.meta.url).href;
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="${kit}">
      ${poses.map(([target, state]) => `<div class="box" data-pose="${target}/${state}" style="font-size:8px">${sampleHTML(night, target, state)}</div>`).join('')}
      <output>Waiting</output>
      <script type="module">
        const out = {};
        for (const box of document.querySelectorAll('.box')) {
          const look = (sel) => { const el = box.querySelector(sel); return el && getComputedStyle(el); };
          const desk = look('.dv-deskfill');
          out[box.dataset.pose] = { time: look('.dv-at>b').color, battery: look('.dv-batt')?.borderTopColor, desk: desk?.backgroundColor ?? null };
        }
        document.querySelector('output').textContent = JSON.stringify(out);
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu', '--disable-background-networking',
    '--no-first-run', '--window-size=1200,900', '--virtual-time-budget=2000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  return JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
}

test('a dark direction draws a light status bar on the app, and the kit\'s black one where it sits on the desk', { skip }, async (t) => {
  const r = await statusColors(t, [['iphone', 'portrait'], ['ipad', 'portrait'], ['ipad', 'window-wide'], ['ipad', 'window-narrow']]);
  const white = 'rgb(255, 255, 255)';
  const black = 'rgb(0, 0, 0)';
  for (const pose of ['iphone/portrait', 'ipad/portrait']) {
    assert.equal(r[pose].time, white, `${pose}: the time reads on the dark app`);
    assert.equal(r[pose].battery, white, `${pose}: the battery reads on the dark app`);
  }
  for (const pose of ['ipad/window-wide', 'ipad/window-narrow']) {
    assert.ok(r[pose].desk, `${pose} draws a desk behind its window`);
    assert.equal(r[pose].time, black, `${pose}: the time sits on the desk, not on the dark app`);
    assert.equal(r[pose].battery, black, `${pose}: the battery sits on the desk`);
  }
});
