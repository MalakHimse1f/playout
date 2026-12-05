// PL-031: a wrong-line report whose line is not in its order any more stays at the top of the order with its original
// words. It cannot be pointed at another line: a person keeps it as a record or dismisses it, with a reason, and the
// answered report stays there with who answered it and why.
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

test('an unmatched report is kept as a record with a reason, and the outcome shows against the original report', { skip }, async (t) => {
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
        const unreadable = { id: 'r2', order: 'o1', happened: 'Something broke.', error: 'It does not say which line.', written: '2026-12-05T07:00:00Z', at: null, stale: false, outcome: null };
        let outcome = null;
        let sent = null;
        api.reports = {
          list: async () => ({ reports: [{ ...original, outcome }, unreadable], versions: [] }),
          act: async (p, f, id, body) => { sent = { id, body }; outcome = { state: 'rejected', by: 'Lane', at: '2026-12-05T09:00:00Z', why: body.why, unmatched: true, ...(body.keep ? { kept: true } : {}) }; return {}; },
        };
        const main = document.querySelector('main');
        const item = { id: 'o1', key: 'O1', order: { title: 'Streaks' } };
        const ctx = { s: { project: { id: 'habits' }, view: { record: { id: 'streaks', updated: 'u1' } }, me: { name: 'Lane', seat: 'product' }, feature: { revision: 'rev1' } } };
        ctx.repaint = () => { main.replaceChildren(reportSection(item, ctx) ?? ''); };
        ctx.repaint();
        await wait(50);
        const before = main.textContent;
        const first = main.querySelector('.rp-card');
        const buttons = [...first.querySelectorAll('button')].map((b) => b.textContent);
        const unreadableCard = main.querySelectorAll('.rp-card')[1];
        const unreadableText = unreadableCard.textContent;
        const unreadableButtons = [...unreadableCard.querySelectorAll('button')].map((b) => b.textContent);
        [...first.querySelectorAll('button')].find((b) => b.textContent === 'Keep as a record').click();
        await wait(50);
        const dlg = document.querySelector('.dlg');
        const dialogText = dlg.textContent;
        const confirm = [...dlg.querySelectorAll('button')].find((b) => b.textContent.startsWith('Keep as a record'));
        confirm.click();
        await wait(50);
        const refused = dlg.textContent.includes('Say why the report is kept.') && sent === null;
        dlg.querySelector('textarea').value = 'The streak order was rewritten; this is covered by the new reset line.';
        confirm.click();
        await wait(400);
        document.querySelector('output').textContent = JSON.stringify({
          before, buttons, dialogText, refused, sent, after: main.textContent,
          unreadableText, unreadableButtons,
          afterButtons: main.querySelector('.rp-card.rp-done').querySelectorAll('button').length, done: Boolean(main.querySelector('.rp-card.rp-done')),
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
  assert.match(result.before, /2 lines are reported/);
  assert.match(result.before, /Not found.*The streak resets at midnight\./);
  assert.match(result.before, /It cannot be moved to another line/);
  assert.deepEqual(result.buttons, ['Dismiss', 'Keep as a record'], 'no "Keep the line" and no way to point it at another line');
  assert.match(result.unreadableText, /Cannot be read.*It does not say which line\./, 'an unreadable report says why');
  assert.deepEqual(result.unreadableButtons, ['Dismiss', 'Keep as a record']);
  assert.match(result.dialogText, /Its line is not in this work order any more\./);
  assert.equal(result.refused, true, 'a reason is required');
  assert.deepEqual(result.sent, { id: 'r1', body: { action: 'reject', why: 'The streak order was rewritten; this is covered by the new reset line.', keep: true, base: 'rev1' } });
  assert.match(result.after, /A line is reported/, 'the unreadable report is still open');
  assert.match(result.after, /The streak resets at midnight\./, 'the original words stay');
  assert.match(result.after, /No order line says this now\./);
  assert.match(result.after, /Kept by Lane/);
  assert.match(result.after, /covered by the new reset line/);
  assert.equal(result.afterButtons, 0, 'answered once');
  assert.equal(result.done, true);
});
