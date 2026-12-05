// PL-016: on a narrow screen a toast, with or without an action, leaves the step's bottom actions visible and usable.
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

test('a toast rises above the step actions at the foot of a narrow screen', { skip }, async (t) => {
  const dir = tempDir(t);
  const css = (name) => new URL(`../../src/web/css/${name}.css`, import.meta.url).href;
  const ui = new URL('../../src/web/js/ui.js', import.meta.url).href;
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
      <link rel="stylesheet" href="${css('tokens')}"><link rel="stylesheet" href="${css('app')}">
      <div class="right" style="position: fixed; left: 0; right: 0; bottom: 0; height: 220px; display: flex; flex-direction: column;">
        <p class="p">The drawing</p>
        <div class="sec-act" style="flex-direction: row; justify-content: center;"><button class="btn">Lay it out again</button><button class="btn pri">Read the spec</button></div>
      </div>
      <output>Waiting</output>
      <script>
        const report = (error) => { document.querySelector('output').textContent = JSON.stringify({ error }); };
        addEventListener('error', (event) => report(event.message));
        addEventListener('unhandledrejection', (event) => report(event.reason.message));
      </script>
      <script type="module">
        import { toast } from ${JSON.stringify(ui)};
        const settle = () => new Promise((resolve) => { setTimeout(resolve, 500); });
        const hit = (el) => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); };
        const check = () => {
          const box = document.querySelector('.toast').getBoundingClientRect();
          const acts = document.querySelector('.sec-act').getBoundingClientRect();
          return { clear: box.bottom <= acts.top, visible: box.top >= 0, buttons: [...document.querySelectorAll('.sec-act button')].map(hit) };
        };
        toast('Copied the work order. Paste it into any coding agent.', { ms: 60000 });
        await settle();
        const plain = check();
        toast('Left iPhone out of this feature.', { quiet: true, ms: 60000, action: { label: 'Undo', on() {} } });
        await settle();
        const withAction = { ...check(), undo: hit(document.querySelector('.toast button')) };
        // Backlog's selected-orders bar counts as bottom actions too.
        document.querySelector('.right').hidden = true;
        const picks = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'bl-picks', innerHTML: '<button class="btn pri">Build 2 orders</button>' }));
        picks.style.cssText = 'position: fixed; left: 16px; right: 16px; bottom: 14px;';
        toast('Released.', { ms: 60000 });
        await settle();
        const r = document.querySelector('.toast').getBoundingClientRect();
        const blPicks = { clear: r.bottom <= picks.getBoundingClientRect().top, button: hit(picks.querySelector('button')) };
        picks.remove();
        // A field being typed in just above the actions is not covered by a lifted toast.
        const right = document.querySelector('.right');
        right.hidden = false;
        const reply = right.insertBefore(document.createElement('textarea'), right.querySelector('.sec-act'));
        reply.style.cssText = 'margin-top: auto; height: 60px;';
        right.querySelector('.sec-act').style.marginTop = '0';
        reply.focus();
        toast('Copied.', { ms: 60000 });
        await settle();
        const typing = { lifted: document.querySelector('.toasts').style.bottom !== '', reply: hit(reply) };
        reply.remove();
        document.querySelector('output').textContent = JSON.stringify({ plain, withAction, blPicks, typing, width: innerWidth });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu', '--disable-background-networking',
    '--no-first-run', '--window-size=390,780', '--virtual-time-budget=2000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  assert.equal(result.error, undefined);
  assert.ok(result.width <= 760, `narrow window, got ${result.width}px`);
  assert.deepEqual(result.plain, { clear: true, visible: true, buttons: [true, true] });
  assert.deepEqual(result.withAction, { clear: true, visible: true, buttons: [true, true], undo: true });
  assert.deepEqual(result.blPicks, { clear: true, button: true });
  assert.deepEqual(result.typing, { lifted: false, reply: true });
});

test('on a wide screen a toast clear of the step actions stays in its place', { skip }, async (t) => {
  const dir = tempDir(t);
  const css = (name) => new URL(`../../src/web/css/${name}.css`, import.meta.url).href;
  const ui = new URL('../../src/web/js/ui.js', import.meta.url).href;
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8">
      <link rel="stylesheet" href="${css('tokens')}"><link rel="stylesheet" href="${css('app')}">
      <div class="right" style="position: fixed; top: 0; right: 0; bottom: 0; width: 288px; display: flex; flex-direction: column;">
        <div class="sec-act"><button class="btn pri wide">Read the spec</button></div>
      </div>
      <output>Waiting</output>
      <script>addEventListener('error', (event) => { document.querySelector('output').textContent = JSON.stringify({ error: event.message }); });</script>
      <script type="module">
        import { toast } from ${JSON.stringify(ui)};
        toast('Left iPhone out of this feature.', { quiet: true, ms: 60000, action: { label: 'Undo', on() {} } });
        await new Promise((resolve) => { setTimeout(resolve, 500); });
        document.querySelector('output').textContent = JSON.stringify({ bottom: document.querySelector('.toasts').style.bottom, width: innerWidth });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu', '--disable-background-networking',
    '--no-first-run', '--window-size=1440,900', '--virtual-time-budget=2000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  assert.equal(result.error, undefined);
  assert.equal(result.width, 1440);
  assert.equal(result.bottom, '');
});
