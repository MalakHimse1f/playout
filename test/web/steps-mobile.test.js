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

test('step tabs switch to a picker when the controls beside them leave too little room', { skip }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'playout-mobile-steps-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const css = await Promise.all(['tokens', 'app', 'assist'].map((name) => readFile(new URL(`../../src/web/css/${name}.css`, import.meta.url), 'utf8')));
  const [ui, controls, segmented] = await Promise.all(['ui', 'controls', 'segmented'].map((name) => readFile(new URL(`../../src/web/js/${name}.js`, import.meta.url), 'utf8')));
  const moduleUrl = (code) => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
  const uiUrl = moduleUrl(ui);
  const controlsUrl = moduleUrl(controls.replace('./ui.js', uiUrl));
  const segmentedUrl = moduleUrl(segmented.replace('./ui.js', uiUrl).replace('./controls.js', controlsUrl));
  const tabs = ['Brief', 'Research', 'Decide', 'Scope', 'Layout', 'Spec', 'Backlog'];
  const page = path.join(dir, 'steps.html');
  await writeFile(page, `<!doctype html><meta charset="utf-8"><style>${css.join('\n')}
    .app { width: 390px; }</style>
    <div class="app"><header class="top">
      <div class="top-l"><button class="icon-btn left-btn">List</button><a class="brand" href="#">◆</a></div>
      <div class="top-c"><nav class="steps" aria-label="Steps">${tabs.map((tab, i) => `<button class="step${i === 5 ? ' on' : ''}" type="button">${tab}<i class="mk" data-s="${i < 5 ? 'done' : i === 5 ? 'ready' : 'empty'}"></i></button>`).join('')}</nav></div>
      <div class="top-r"><button class="icon-btn">Branches</button><button class="icon-btn">Ask</button><button class="icon-btn">Seat</button></div>
    </header></div>
    <output>Start</output>
    <script>
      addEventListener('error', (event) => { document.querySelector('output').textContent = event.message; });
      // DOM dumping advances timers even when Chromium skips drawing a frame.
      requestAnimationFrame = (callback) => setTimeout(callback, 16);
      cancelAnimationFrame = clearTimeout;
    </script>
    <script type="module">
      import { installSegmentedControls } from "${segmentedUrl}";
      installSegmentedControls();
      const settle = () => new Promise((resolve) => { setTimeout(resolve, 200); });
      const hit = (element) => {
        const rect = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
      };
      const track = document.querySelector('.steps');
      const list = document.querySelector('.left-btn');
      const brand = document.querySelector('.brand');
      const seat = document.querySelector('.top-r button:last-child');
      const first = document.querySelector('.step');
      const last = [...document.querySelectorAll('.step')].at(-1);
      let picked = false;
      last.addEventListener('click', () => { picked = true; });
      await settle();
      const picker = track.querySelector('.seg-pick');
      const checks = [hit(list), hit(brand), hit(seat), hit(picker), !hit(first),
        picker.querySelector('.pk-v').textContent === 'Spec'];
      picker.click();
      const rows = [...document.querySelectorAll('.pk-list [role="option"]')];
      checks.push(rows.length === 7, rows[5].getAttribute('aria-selected') === 'true',
        rows[0].querySelector('.mk').dataset.s === 'done', rows[6].querySelector('.mk').dataset.s === 'unavailable');
      rows[6].click();
      checks.push(picked);
      document.querySelector('.app').style.width = '1000px';
      track.classList.add('resized');
      await settle();
      checks.push(!track.querySelector('.seg-pick'), hit(first), hit(last), track.scrollWidth <= track.clientWidth + 1);
      document.querySelector('output').textContent = checks.join(',');
    </script>`);
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--disable-gpu', '--disable-background-networking', '--no-first-run', '--window-size=1100,800', '--virtual-time-budget=1200',
    `--user-data-dir=${path.join(dir, 'profile')}`, pathToFileURL(page).href,
  ], { timeout: 30000 });
  assert.equal(stdout.match(/<output>([^<]*)<\/output>/)?.[1], Array(15).fill('true').join(','));
});
