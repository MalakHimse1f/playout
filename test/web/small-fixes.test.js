// Browser layout checks for the five small fixes (1024px top bar, 390px flow map dock,
// 390px Layout canvas clear of the Comment dock, and coarse-pointer kbd hiding).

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

const loadCss = (...names) => Promise.all(names.map((name) => readFile(new URL(`../../src/web/css/${name}.css`, import.meta.url), 'utf8')));

async function dumpDom(dir, html) {
  const page = path.join(dir, 'page.html');
  await writeFile(page, html);
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--disable-gpu', '--disable-background-networking', '--no-first-run',
    `--user-data-dir=${path.join(dir, 'profile')}`, pathToFileURL(page).href,
  ], { timeout: 30000 });
  return stdout.match(/<output>([^<]*)<\/output>/)?.[1] ?? '';
}

test('at 1024px the top bar shows all steps without clipping beside the brand', { skip }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'playout-1024-top-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const css = await loadCss('tokens', 'app', 'bar', 'branches', 'settings');
  const tabs = ['Brief', 'Research', 'Decide', 'Scope', 'Layout', 'Spec', 'Backlog'];
  const out = await dumpDom(dir, `<!doctype html><meta charset="utf-8"><style>${css.join('\n')}
    .app { width: 1024px; height: 700px; }</style>
    <div class="app"><header class="top">
      <div class="top-l"><button class="icon-btn left-btn">L</button><a class="brand" href="#"><i></i><span>Playout</span></a><nav class="crumb"><i></i><a>App</a><i></i><b>Feature</b></nav></div>
      <div class="top-c"><nav class="steps">${tabs.map((tab, i) => `<button class="step${i === 4 ? ' on' : ''}">${tab}<i class="mk" data-s="done"></i></button>`).join('')}</nav></div>
      <div class="top-r">
        <button class="bud fb-total"><span class="bud-n">4 / 10 d</span><span class="bud-m"><i></i></span><em>slice 1</em></button>
        <button class="btn sm fb-btn fb-rules"><span class="fb-label">Team rules</span></button>
        <button class="btn sm fb-btn fm-toggle"><span class="fb-label">Flow map</span><kbd>F</kbd></button>
        <button class="btn sm fb-btn fb-log"><span class="fb-label">Log</span></button>
        <button class="btn sm br-toggle"><span class="br-label">Branches</span></button>
        <button class="btn sm quiet ak-btn"><span>Ask</span><kbd>/</kbd></button>
        <button class="btn sm quiet sh-btn"><span>Share</span></button>
        <button class="seat">MC<b>PM</b></button>
      </div>
    </header></div>
    <output></output>
    <script>
      const track = document.querySelector('.top-c');
      const brand = document.querySelector('.brand').getBoundingClientRect();
      const steps = [...document.querySelectorAll('.step')];
      const first = steps[0].getBoundingClientRect();
      const last = steps.at(-1).getBoundingClientRect();
      const tc = track.getBoundingClientRect();
      document.querySelector('output').textContent = [
        track.scrollWidth <= track.clientWidth + 1,
        first.left >= brand.right - 1,
        first.left >= tc.left - 1,
        last.right <= tc.right + 1,
      ].join(',');
    </script>`);
  assert.equal(out, 'true,true,true,true');
});

test('at 390px the flow map dock keeps Comment label and Fit visible, and the Layout canvas scrolls its last page clear of the Comment dock', { skip }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'playout-390-fixes-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const css = await loadCss('tokens', 'app', 'bar', 'decide', 'flow', 'layout', 'layout-studio', 'pins');
  const out = await dumpDom(dir, `<!doctype html><meta charset="utf-8"><style>${css.join('\n')}
    .app { width: 390px; height: 844px; }</style>
    <div class="app"><div class="view ws">
      <div class="shell">
        <main class="center cp-docked" id="ly-host">
          <div class="ly"><div class="ly-body">
            <div class="ly-board">
              <div class="ly-bar"><button class="btn sm">Devices</button></div>
              <div class="ly-scroll"><div class="ly-sheet">
                <div class="ly-rows"><section class="ly-row"><div class="ly-cells"><div class="ly-cell" style="height:1200px">Frame</div></div></section></div>
                <div class="ly-end"><span>That is every page.</span><button class="btn sm">Read the spec</button></div>
              </div></div>
            </div>
          </div></div>
          <div class="dc-dock cp-dock"><button class="btn quiet sm">Comment<kbd>C</kbd></button></div>
        </main>
        <main class="center fm-center" id="fm-host" style="position:absolute;inset:0;height:400px">
          <div class="dc-dock fm-dock">
            <button class="btn quiet sm"><span class="dc-dock-l">Comment</span><kbd>C</kbd></button>
            <i class="dc-dsep"></i>
            <div class="ly-zoom zm"><button class="ly-zb">-</button><button class="ly-pct zm-fit">Fit</button><button class="ly-zb">+</button></div>
          </div>
        </main>
      </div>
    </div></div>
    <output></output>
    <script>
      const cmLabel = document.querySelector('#fm-host .dc-dock-l');
      const fitBtn = document.querySelector('#fm-host .zm-fit');
      const scroll = document.querySelector('#ly-host .ly-scroll');
      scroll.scrollTop = scroll.scrollHeight;
      const last = document.querySelector('#ly-host .ly-end button').getBoundingClientRect();
      const dock = document.querySelector('#ly-host .cp-dock').getBoundingClientRect();
      document.querySelector('output').textContent = [
        getComputedStyle(cmLabel).display !== 'none',
        getComputedStyle(fitBtn).display !== 'none',
        last.bottom <= dock.top + 1,
      ].join(',');
    </script>`);
  assert.equal(out, 'true,true,true');
});

test('app.css hides kbd hint chips on coarse pointers', async () => {
  const css = await readFile(new URL('../../src/web/css/app.css', import.meta.url), 'utf8');
  assert.match(css, /@media\s*\(pointer:\s*coarse\)\s*\{[^}]*kbd\s*\{\s*display:\s*none;/s);
});

test('at 1280px a closed off-screen drawer does not make the app horizontally scrollable', { skip }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'playout-1280-clip-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const css = await loadCss('tokens', 'app');
  const out = await dumpDom(dir, `<!doctype html><meta charset="utf-8"><style>${css.join('\n')}
    .app { width: 1280px; height: 860px; }</style>
    <div class="app"><div class="view ws">
      <header class="top"><div class="top-l"><a class="brand" href="#">Playout</a></div></header>
      <div class="shell">
        <aside class="left"></aside>
        <main class="center"></main>
        <aside class="right"><div class="sec"><button id="fold" type="button">Parts underneath</button></div></aside>
        <div class="scrim"></div>
        <aside class="drawer"><div class="dr-b"><a href="#">Drawer item</a></div></aside>
      </div>
    </div></div>
    <output></output>
    <script>
      const app = document.querySelector('.app');
      const fold = document.querySelector('#fold');
      fold.scrollIntoView({ block: 'center', inline: 'center' });
      document.querySelector('output').textContent = [
        app.scrollWidth === app.clientWidth,
        app.scrollLeft === 0,
        Math.round(document.querySelector('.top').getBoundingClientRect().left) === 0,
      ].join(',');
    </script>`);
  assert.equal(out, 'true,true,true');
});
