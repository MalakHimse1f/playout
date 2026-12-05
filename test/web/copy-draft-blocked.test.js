// PL-004: Copy draft on a closed discussion says what happened when the clipboard is blocked, and when it works.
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

test('Copy draft selects the whole draft and says how to copy it when the clipboard is blocked, and confirms when it works', { skip }, async (t) => {
  const dir = tempDir(t);
  const reply = new URL('../../src/web/js/reply.js', import.meta.url).href;
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><output>Waiting</output>
      <script type="importmap">${JSON.stringify({ imports: { '/core/': new URL('../../src/core/', import.meta.url).href } })}</script>
      <script>
        const report = (error) => { document.querySelector('output').textContent = JSON.stringify({ error }); };
        addEventListener('error', (event) => report(event.message));
        addEventListener('unhandledrejection', (event) => report(event.reason.message));
      </script>
      <script type="module">
        import { closedReply } from ${JSON.stringify(reply)};
        const draft = 'Keep weekly, but\\nlet people pick the day.';
        const frame = { projectId: 'habits', featureId: 'reminders' };
        sessionStorage.setItem('reply/habits/reminders/c1', draft);
        let copied = null;
        let allow = false;
        Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text) => { if (!allow) throw new Error('blocked'); copied = text; } } });
        const toastText = () => document.querySelector('.toasts')?.textContent ?? '';
        const box = closedReply({ frame }, 'c1');
        document.body.append(box);
        const area = box.querySelector('textarea');
        const button = box.querySelector('button');

        button.click();
        await new Promise((resolve) => setTimeout(resolve, 20));
        const blocked = { toast: toastText(), focused: document.activeElement === area, start: area.selectionStart, end: area.selectionEnd, copied };

        allow = true;
        button.click();
        await new Promise((resolve) => setTimeout(resolve, 20));
        const allowed = { toast: toastText(), copied };
        document.querySelector('output').textContent = JSON.stringify({ blocked, allowed, length: draft.length });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=1200',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  assert.equal(result.error, undefined);
  assert.equal(result.blocked.copied, null);
  assert.equal(result.blocked.focused, true);
  assert.equal(result.blocked.start, 0);
  assert.equal(result.blocked.end, result.length, 'the full draft is selected');
  assert.match(result.blocked.toast, /blocked copying\. The draft is selected: press (⌘|Ctrl) C to copy it\./);
  assert.equal(result.allowed.copied, 'Keep weekly, but\nlet people pick the day.');
  assert.match(result.allowed.toast, /Reply draft copied/);
});
