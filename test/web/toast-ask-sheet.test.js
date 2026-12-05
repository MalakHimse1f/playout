// PL-072: on a phone Ask opens as a sheet from the bottom; a toast, with or without an action, leaves its input and
// buttons visible and operable.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { findBrowser } from '../../src/server/raster.js';
import { tempDir, write } from '../server/helpers.js';

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

async function run(t, width, height = 780) {
  const dir = tempDir(t);
  const css = (name) => new URL(`../../src/web/css/${name}.css`, import.meta.url).href;
  const js = (name) => new URL(`../../src/web/js/${name}.js`, import.meta.url).href;
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
      ${['tokens', 'app', 'assist'].map((name) => `<link rel="stylesheet" href="${css(name)}">`).join('')}
      <style>.ak, .toast { animation: none !important; }</style>
      <aside class="ak${width < 700 ? ' sheet' : ''}" role="dialog">
        <header class="ak-h"><b>Brief for Habit tracker</b><button class="icon-btn" type="button">x</button></header>
        <div class="ak-body">
          <div class="ak-qs"><button type="button">What is the riskiest assumption in this feature?</button></div>
          <div class="ak-c compose"><textarea class="ta ak-q" rows="2" placeholder="Or ask your own about this"></textarea><button class="send" type="button" aria-label="Ask">↑</button></div>
          <div class="ak-agent"><button type="button">Project setting</button></div>
          <div class="ak-log">${height < 500 ? '<p>An earlier answer that runs long.</p>'.repeat(40) : ''}</div>
        </div>
      </aside>
      <output>Waiting</output>
      <script>
        const report = (error) => { document.querySelector('output').textContent = JSON.stringify({ error }); };
        addEventListener('error', (event) => report(event.message));
        addEventListener('unhandledrejection', (event) => report(event.reason.message));
      </script>
      <script type="module">
        import { toast } from ${JSON.stringify(js('ui'))};
        const settle = () => new Promise((resolve) => { setTimeout(resolve, 300); });
        const sheet = document.querySelector('.ak');
        sheet.querySelector('textarea').focus();
        // Each control in the sheet's body that a tap on its middle would miss (on a short screen a toast may sit on its header).
        const covered = () => [...sheet.querySelectorAll('.ak-body textarea, .ak-body button')].filter((el) => {
          const r = el.getBoundingClientRect();
          return !sheet.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        }).map((el) => el.textContent || el.tagName);
        const result = { width: innerWidth, full: sheet.offsetHeight >= innerHeight * 0.8 };
        toast('One question at a time. Wait for the answer, or stop it.', { quiet: true, ms: 60000 });
        await settle();
        result.plain = covered();
        toast('Your question about Brief for Habit tracker has an answer.', { action: { label: 'Show', on() {} }, ms: 60000 });
        await settle();
        result.action = covered();
        const box = document.querySelector('.toasts').getBoundingClientRect();
        result.onScreen = box.top >= 0 && box.bottom <= innerHeight;
        // A phone has no lift: the toast and live note stack sits under the top bar, its height stopped above the sheet.
        result.lifted = document.querySelector('.toasts').style.bottom !== '';
        result.stacked = getComputedStyle(document.querySelector('.toast-stack')).display === 'flex';
        document.querySelector('output').textContent = JSON.stringify(result);
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu', '--disable-background-networking',
    '--no-first-run', `--window-size=${width},${height}`, '--virtual-time-budget=4000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  return JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
}

test('on a phone a toast, with or without an action, leaves the Ask sheet visible and operable', { skip }, async (t) => {
  const result = await run(t, 390);
  assert.equal(result.error, undefined);
  assert.ok(result.width < 700, `narrow window, got ${result.width}px`);
  assert.deepEqual(result, { width: result.width, full: false, plain: [], action: [], onScreen: true, lifted: false, stacked: true });
});

test('on a short phone screen with the sheet at full height the toast stays on screen and off the sheet\'s controls', { skip }, async (t) => {
  const result = await run(t, 390, 420);
  assert.equal(result.error, undefined);
  assert.deepEqual(result, { width: result.width, full: true, plain: [], action: [], onScreen: true, lifted: false, stacked: true });
});

test('on a wide screen the toast keeps its place at the bottom beside the Ask card', { skip }, async (t) => {
  const result = await run(t, 1200);
  assert.equal(result.error, undefined);
  assert.deepEqual(result, { width: result.width, full: false, plain: [], action: [], onScreen: true, lifted: false, stacked: false });
});
