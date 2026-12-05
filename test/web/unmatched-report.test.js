// PL-031: a wrong-line report whose line is not in its order any more stays at the top of the order with its original
// words. It cannot be pointed at another line: a person dismisses it with a reason, and the dismissed report stays
// there with who dismissed it and why.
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

test('an unmatched report is dismissed with a reason, and the outcome shows against the original report', { skip }, async (t) => {
  const dir = tempDir(t);
  const reports = new URL('../../src/web/js/backlog/reports.js', import.meta.url).href;
  const apiJs = new URL('../../src/web/js/api.js', import.meta.url).href;
  const imports = { '/core/': new URL('../../src/core/', import.meta.url).href, '/kits/': new URL('../../kits/', import.meta.url).href };
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><output>Waiting</output><main></main>
      <script type="importmap">${JSON.stringify({ imports })}</script>
      <script>
        const report = (error) => { document.querySelector('output').textContent = JSON.stringify({ error }); };
        addEventListener('error', (event) => report(event.message));
        addEventListener('unhandledrejection', (event) => report(event.reason.message));
      </script>
      <script type="module">
        import { reportSection } from ${JSON.stringify(reports)};
        import { api } from ${JSON.stringify(apiJs)};
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        const original = { id: 'r1', order: 'o1', line: 'The streak resets at midnight.', happened: 'No order line says this now.', by: 'Codex', written: '2026-12-05T08:00:00Z', at: null, stale: false, outcome: null };
        let outcome = null;
        let sent = null;
        api.reports = {
          list: async () => ({ reports: [{ ...original, outcome }], versions: [] }),
          act: async (p, f, id, body) => { sent = { id, body }; outcome = { state: 'rejected', by: 'Lane', at: '2026-12-05T09:00:00Z', why: body.why, unmatched: true }; return {}; },
        };
        const main = document.querySelector('main');
        const item = { id: 'o1', key: 'O1', order: { title: 'Streaks' } };
        const ctx = { s: { project: { id: 'habits' }, view: { record: { id: 'streaks', updated: 'u1' } }, me: { name: 'Lane', seat: 'product' }, feature: { revision: 'rev1' } } };
        ctx.repaint = () => { main.replaceChildren(reportSection(item, ctx) ?? ''); };
        ctx.repaint();
        await wait(50);
        const before = main.textContent;
        const buttons = [...main.querySelectorAll('button')].map((b) => b.textContent);
        main.querySelector('button').click();
        await wait(50);
        const dlg = document.querySelector('.dlg');
        const dialogText = dlg.textContent;
        const confirm = [...dlg.querySelectorAll('button')].find((b) => b.textContent.startsWith('Dismiss the report'));
        confirm.click();
        await wait(50);
        const refused = dlg.textContent.includes('Say why the report is dismissed.') && sent === null;
        dlg.querySelector('textarea').value = 'The streak order was rewritten; this is covered by the new reset line.';
        confirm.click();
        await wait(400);
        document.querySelector('output').textContent = JSON.stringify({
          before, buttons, dialogText, refused, sent, after: main.textContent,
          afterButtons: main.querySelectorAll('button').length, done: Boolean(main.querySelector('.rp-card.rp-done')),
        });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=3000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  assert.equal(result.error, undefined);
  assert.match(result.before, /A line is reported/);
  assert.match(result.before, /Not found.*The streak resets at midnight\./);
  assert.match(result.before, /It cannot be moved to another line/);
  assert.deepEqual(result.buttons, ['Dismiss with a reason'], 'no "Keep the line" and no way to point it at another line');
  assert.match(result.dialogText, /Its line is not in this work order any more\./);
  assert.equal(result.refused, true, 'a reason is required');
  assert.deepEqual(result.sent, { id: 'r1', body: { action: 'reject', why: 'The streak order was rewritten; this is covered by the new reset line.', base: 'rev1' } });
  assert.match(result.after, /A report was dismissed/);
  assert.match(result.after, /The streak resets at midnight\./, 'the original words stay');
  assert.match(result.after, /No order line says this now\./);
  assert.match(result.after, /Dismissed by Lane/);
  assert.match(result.after, /covered by the new reset line/);
  assert.equal(result.afterButtons, 0, 'answered once');
  assert.equal(result.done, true);
});
