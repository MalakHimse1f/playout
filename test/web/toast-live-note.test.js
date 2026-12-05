// PL-071: in Decide on a phone, toasts come down from the top where live notes show; the two never overlap.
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

async function run(t, width) {
  const dir = tempDir(t);
  const css = (name) => new URL(`../../src/web/css/${name}.css`, import.meta.url).href;
  const js = (name) => new URL(`../../src/web/js/${name}.js`, import.meta.url).href;
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
      ${['tokens', 'app', 'decide'].map((name) => `<link rel="stylesheet" href="${css(name)}">`).join('')}
      <div class="dc-cv"></div>
      <output>Waiting</output>
      <script>
        const report = (error) => { document.querySelector('output').textContent = JSON.stringify({ error }); };
        addEventListener('error', (event) => report(event.message));
        addEventListener('unhandledrejection', (event) => report(event.reason.message));
      </script>
      <script type="module">
        import { toast } from ${JSON.stringify(js('ui'))};
        import { problemNote, updatedNote } from ${JSON.stringify(js('live'))};
        const settle = () => new Promise((resolve) => { setTimeout(resolve, 500); });
        // Where each rests: headless virtual time holds entry animations at their first frame, so transforms are left out.
        const rest = (el) => ({ top: el.offsetTop, bottom: el.offsetTop + el.offsetHeight });
        const check = () => {
          const n = rest(document.querySelector('.live-note'));
          const b = rest(document.querySelector('.toasts'));
          return { apart: b.top >= n.bottom || n.top >= b.bottom, onScreen: Math.min(n.top, b.top) >= 0 && Math.max(n.bottom, b.bottom) <= innerHeight };
        };
        // A long note that wraps, then a toast.
        problemNote('The decisions file could not be read: it has conflict markers');
        await settle();
        toast('Copied the work order. Paste it into any coding agent.', { ms: 60000 });
        await settle();
        const noteFirst = { ...check(), toastTop: document.querySelector('.toasts').style.top !== '' };
        problemNote(null);
        await settle();
        // A toast with an action, then a note.
        toast('Left iPhone out of this feature.', { quiet: true, ms: 60000, action: { label: 'Undo', on() {} } });
        await settle();
        updatedNote('Vera, engineering');
        await settle();
        const toastFirst = check();
        document.querySelector('output').textContent = JSON.stringify({ noteFirst, toastFirst, width: innerWidth });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu', '--disable-background-networking',
    '--no-first-run', `--window-size=${width},780`, '--virtual-time-budget=4000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  return JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
}

test('in Decide on a phone a toast and a live note do not overlap, whichever shows first', { skip }, async (t) => {
  const result = await run(t, 390);
  assert.equal(result.error, undefined);
  assert.ok(result.width <= 760, `narrow window, got ${result.width}px`);
  assert.deepEqual(result.noteFirst, { apart: true, onScreen: true, toastTop: true });
  assert.deepEqual(result.toastFirst, { apart: true, onScreen: true });
});

test('on a wide screen the toast keeps its place at the bottom, clear of the live note', { skip }, async (t) => {
  const result = await run(t, 1200);
  assert.equal(result.error, undefined);
  assert.deepEqual(result.noteFirst, { apart: true, onScreen: true, toastTop: false });
});
