// PL-071, PL-119: on a phone, toasts and live notes share one column under the top bar, across the screen, the toast
// first, above the panel and an open Ask sheet.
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

async function run(t, width, height = 780, { decide = true } = {}) {
  const dir = tempDir(t);
  const css = (name) => new URL(`../../src/web/css/${name}.css`, import.meta.url).href;
  const js = (name) => new URL(`../../src/web/js/${name}.js`, import.meta.url).href;
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
      ${['tokens', 'app', 'decide', 'assist'].map((name) => `<link rel="stylesheet" href="${css(name)}">`).join('')}
      <style>.toast, .live-note, .ak { animation: none !important; }</style>
      ${decide ? '<div class="dc-cv"></div>' : ''}
      ${width <= 760 ? '<aside class="right" style="position: fixed; left: 0; right: 0; bottom: 0; height: 40%;"></aside>' : ''}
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
        const box = (el) => el.getBoundingClientRect();
        // Fully visible: on screen, inside the stack's scroll box, and above the panel and any open sheet.
        const check = () => {
          const n = box(document.querySelector('.live-note'));
          const b = box(document.querySelector('.toast:not(.out)'));
          const limit = Math.min(innerHeight, ...[...document.querySelectorAll('.right, .ak.sheet')].map((el) => box(el).top));
          const stack = document.querySelector('.toast-stack');
          const clip = !stack || getComputedStyle(stack).display === 'contents' ? { top: 0, bottom: innerHeight } : box(stack);
          const seen = (r) => r.top >= Math.max(0, clip.top) && r.bottom <= Math.min(limit, clip.bottom) + 0.5;
          return { apart: b.top >= n.bottom || n.top >= b.bottom, seen: seen(n) && seen(b), widths: [Math.round(n.width), Math.round(b.width)] };
        };
        // A long note that wraps, then a toast.
        problemNote('The decisions file could not be read: it has conflict markers');
        await settle();
        toast('Copied the work order. Paste it into any coding agent.', { ms: 60000 });
        await settle();
        const noteFirst = check();
        problemNote(null);
        await settle();
        // A toast with an action, then a note.
        toast('Left iPhone out of this feature.', { quiet: true, ms: 60000, action: { label: 'Undo', on() {} } });
        await settle();
        updatedNote('Vera, engineering');
        await settle();
        const toastFirst = check();
        // The note grows while the toast shows.
        problemNote('The decisions file could not be read: it has conflict markers');
        await settle();
        const grown = check();
        // The Ask sheet opens from the bottom while both show.
        const sheet = document.body.appendChild(Object.assign(document.createElement('aside'), { className: 'ak sheet', innerHTML: '<header class="ak-h"><b>Ask about this feature</b></header><div class="ak-body"><textarea class="ta"></textarea></div>' }));
        sheet.style.height = '150px';
        await settle();
        const withSheet = check();
        // The sheet at full height: the toast stays first and on screen with its action in reach; the note gives way.
        sheet.style.height = '';
        sheet.querySelector('.ak-body').insertAdjacentHTML('beforeend', '<p>An answer that runs long.</p>'.repeat(40));
        await settle();
        const stackBox = box(document.querySelector('.toast-stack'));
        const undo = document.querySelector('.toast:not(.out) button');
        const u = box(undo);
        const full = {
          toastFirst: box(document.querySelector('.toast:not(.out)')).top < box(document.querySelector('.live-note')).top,
          undo: undo === document.elementFromPoint(u.left + u.width / 2, u.top + u.height / 2),
          capped: stackBox.bottom <= Math.max(box(sheet).top, stackBox.top + 48) + 0.5,
        };
        document.querySelector('output').textContent = JSON.stringify({ noteFirst, toastFirst, grown, withSheet, full, width: innerWidth });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu', '--disable-background-networking',
    '--no-first-run', `--window-size=${width},${height}`, '--virtual-time-budget=4000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  return JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
}

// Each spans the screen inside 16px side margins; with the sheet at full height the toast and its action stay in reach.
const phone = (result) => {
  const full = [result.width - 32, result.width - 32];
  for (const name of ['noteFirst', 'toastFirst', 'grown', 'withSheet']) assert.deepEqual(result[name], { apart: true, seen: true, widths: full }, name);
  assert.deepEqual(result.full, { toastFirst: true, undo: true, capped: true });
};

test('in Decide on a landscape phone a long note and a toast with an action are readable, on screen and above the panel', { skip }, async (t) => {
  const result = await run(t, 667, 375);
  assert.equal(result.error, undefined);
  phone(result);
});

test('on another step of a landscape phone the toast never lands on the note, and stays clear of the panel and the Ask sheet', { skip }, async (t) => {
  const result = await run(t, 667, 375, { decide: false });
  assert.equal(result.error, undefined);
  phone(result);
});

test('in Decide on a portrait phone a toast and a live note share one column across the screen', { skip }, async (t) => {
  const result = await run(t, 390);
  assert.equal(result.error, undefined);
  assert.ok(result.width <= 760, `narrow window, got ${result.width}px`);
  phone(result);
});

test('on a wide screen the toast keeps its place at the bottom, clear of the live note', { skip }, async (t) => {
  const result = await run(t, 1200);
  assert.equal(result.error, undefined);
  assert.deepEqual({ ...result.noteFirst, widths: undefined }, { apart: true, seen: true, widths: undefined });
  assert.ok(result.noteFirst.widths[1] < 600, `a toast fits its words, got ${result.noteFirst.widths[1]}px`);
});
