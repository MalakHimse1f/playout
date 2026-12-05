// On phones the Settings section row folds into a picker. A section that blocks saving keeps its yellow mark:
// on the closed picker when it is not the one shown, and on its row in the open list.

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

test('the folded Settings picker shows a blocked section before and after it is opened', { skip }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'playout-settings-marks-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const css = await Promise.all(['tokens', 'app', 'assist', 'backlog', 'settings'].map((name) => readFile(new URL(`../../src/web/css/${name}.css`, import.meta.url), 'utf8')));
  const [ui, controls, segmented] = await Promise.all(['ui', 'controls', 'segmented'].map((name) => readFile(new URL(`../../src/web/js/${name}.js`, import.meta.url), 'utf8')));
  const moduleUrl = (code) => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
  const uiUrl = moduleUrl(ui);
  const controlsUrl = moduleUrl(controls.replace('./ui.js', uiUrl));
  const segmentedUrl = moduleUrl(segmented.replace('./ui.js', uiUrl).replace('./controls.js', controlsUrl));
  const sections = ['About', 'Project profile', 'What it is', 'Where it ships', 'Our rules', 'Allowance', 'Playbook', 'Agents and models', 'Checks'];
  const blocked = new Set(['Playbook', 'Checks']);
  const link = (name, i) => `<a class="oti${i === 0 ? ' on' : ''}" href="#${i}"${i === 0 ? ' aria-current="true"' : ''}><strong>${name}${blocked.has(name) ? '<i class="mk" data-s="needs you"></i>' : ''}</strong></a>`;
  const page = path.join(dir, 'settings.html');
  await writeFile(page, `<!doctype html><meta charset="utf-8"><style>${css.join('\n')}
    .box { width: 360px; }</style>
    <div class="box"><div class="seg st-tabs" data-flag="needs you" data-flag-say="Another section needs a change before you can save" aria-label="Settings section" role="group">${sections.map(link).join('')}</div></div>
    <output>Start</output>
    <script>
      addEventListener('error', (event) => { document.querySelector('output').textContent = event.message; });
      requestAnimationFrame = (callback) => setTimeout(callback, 16);
      cancelAnimationFrame = clearTimeout;
    </script>
    <script type="module">
      import { installSegmentedControls } from "${segmentedUrl}";
      installSegmentedControls();
      const settle = () => new Promise((resolve) => { setTimeout(resolve, 200); });
      await settle();
      const track = document.querySelector('.st-tabs');
      const picker = track.querySelector('.seg-pick');
      const flag = picker?.querySelector('.seg-flag');
      const yellow = (el) => getComputedStyle(el).backgroundColor === 'rgb(247, 198, 0)'; // --bl-warn-mark, the desktop dot
      const checks = [Boolean(picker), Boolean(flag), flag && yellow(flag), picker?.getAttribute('aria-description') === 'Another section needs a change before you can save'];
      picker.click();
      const rows = [...document.querySelectorAll('.pk-list [role="option"]')];
      const marked = rows.filter((row) => row.querySelector('.mk[data-s="needs you"]')).map((row) => row.querySelector('.pk-n').textContent.trim());
      checks.push(marked.join('|') === 'Playbook|Checks', rows[6].getAttribute('aria-label') === 'Playbook, needs you', yellow(rows[6].querySelector('.mk')));
      // with nothing blocked, the closed picker carries no mark
      document.body.click();
      for (const mk of track.querySelectorAll('a .mk')) mk.remove();
      await settle();
      checks.push(!track.querySelector('.seg-pick .seg-flag'));
      document.querySelector('output').textContent = checks.join(',');
    </script>`);
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--disable-gpu', '--disable-background-networking', '--no-first-run', '--window-size=1100,800', '--virtual-time-budget=1200',
    `--user-data-dir=${path.join(dir, 'profile')}`, pathToFileURL(page).href,
  ], { timeout: 30000 });
  assert.equal(stdout.match(/<output>([^<]*)<\/output>/)?.[1], Array(8).fill('true').join(','));
});
