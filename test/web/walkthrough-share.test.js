// PL-005: in an actual-size standalone walkthrough, the share controls and the copy result stay in view after Tab and Back.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { openExample } from '../../src/server/example.js';
import { PROTOTYPE_FILE } from '../../src/server/prototype.js';
import { featureDir } from '../../src/server/store.js';
import { findBrowser } from '../../src/server/raster.js';
import { tempDir, useHome } from '../server/helpers.js';

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

// A short window, so the canvas is shorter than the share sheet and the page itself scrolls.
test('share controls and the copy result stay visible after copying and after Back at actual size', { skip }, async (t) => {
  useHome(t);
  const dir = tempDir(t);
  const { dir: project, featureId } = await openExample();
  const html = fs.readFileSync(path.join(featureDir(project, featureId), PROTOTYPE_FILE), 'utf8');
  const script = `<output>Waiting</output><script>
    addEventListener('error', (event) => { document.querySelector('output').textContent = JSON.stringify({ error: event.message }); });
    (async () => {
      const wait = () => new Promise((resolve) => setTimeout(resolve, 60));
      const part = (id) => document.querySelector('#frame [data-part="' + id + '"]');
      const screen = () => document.querySelector('#screens').value;
      const seen = (id) => {
        const box = document.querySelector('main').getBoundingClientRect();
        const rect = part(id).getBoundingClientRect();
        return rect.top >= Math.max(box.top, 0) && rect.bottom <= Math.min(box.bottom, innerHeight);
      };
      document.querySelector('#zoom').click();
      const pick = document.querySelector('#screens');
      pick.value = 'report';
      pick.dispatchEvent(new Event('change'));
      await wait();
      part('open-share').focus();
      part('open-share').click();
      await wait();
      part('copy-report').focus();
      part('copy-report').click();
      await wait();
      const copied = { screen: screen(), focused: document.activeElement === part('copy-report'), control: seen('copy-report'), result: seen('copy-status') };
      [...document.querySelectorAll('#actions button')].find((button) => button.textContent === 'Select Close.').click();
      await wait();
      const away = screen();
      document.querySelector('#back').click();
      await wait();
      const back = { screen: screen(), control: seen('copy-report'), result: seen('copy-status') };
      part('close-share').focus();
      back.close = seen('close-share');
      part('copy-report').focus();
      back.copy = seen('copy-report');
      part('copy-report').click();
      await wait();
      back.after = screen();
      document.querySelector('output').textContent = JSON.stringify({ copied, away, back, canvas: document.querySelector('main').clientHeight });
    })();
  </script>`;
  fs.writeFileSync(path.join(dir, 'page.html'), html.replace('</body>', script + '</body>'));
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--disable-gpu', '--hide-scrollbars', '--window-size=844,390',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=3000', '--force-prefers-reduced-motion',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  assert.equal(result.error, undefined);
  assert.ok(result.canvas < 400, `the canvas scrolls (${result.canvas} px tall)`);
  assert.deepEqual(result.copied, { screen: 'report-copied', focused: true, control: true, result: true });
  assert.equal(result.away, 'report');
  assert.deepEqual(result.back, { screen: 'report-copied', control: true, result: true, close: true, copy: true, after: 'copy-failed' });
});
