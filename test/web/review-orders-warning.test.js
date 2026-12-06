// PL-115: a review that could not write the exported orders again says so on the review page.
// PL-169: in plain words, with the file's name and never the system's message or a path; and the feature shows which
// of its order files are out of date, on the Spec's files and on the work order's sheet.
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

async function inPage(t, body) {
  const dir = tempDir(t);
  const web = (rel) => JSON.stringify(new URL(`../../src/web/js/${rel}`, import.meta.url).href);
  const imports = { '/core/': new URL('../../src/core/', import.meta.url).href, '/kits/': new URL('../../kits/', import.meta.url).href };
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><output>Waiting</output>
      <script type="importmap">${JSON.stringify({ imports })}</script>
      <script>
        const report = (error) => { document.querySelector('output').textContent = JSON.stringify({ error }); };
        addEventListener('error', (event) => report(event.message));
        addEventListener('unhandledrejection', (event) => report(event.reason.message));
      </script>
      <script type="module">
        import { ordersWarning } from ${web('backlog/review.js')};
        import { orderFile } from ${web('backlog/pane.js')};
        import { ordersOutOfDateNote } from ${web('layout/handoff.js')};
        const text = (el) => el ? { cls: el.className, text: el.textContent } : null;
        ${body}
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=1500',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const raw = stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&');
  const result = JSON.parse(raw);
  assert.equal(result.error, undefined);
  return result;
}

test('the review page warns in plain words when the orders were not written again, and not otherwise', { skip }, async (t) => {
  const result = await inPage(t, `
    document.querySelector('output').textContent = JSON.stringify({
      one: text(ordersWarning({ orders: { ok: false, files: ['history.md'], why: 'a folder has the name the file needs' } })),
      two: text(ordersWarning({ orders: { ok: false, files: ['form.md', 'history.md'], why: 'another program has the file open' } })),
      older: text(ordersWarning({ orders: { ok: false, error: "EACCES: permission denied, rename '/Users/lane/app/.playout/features/habits/out/orders/history.md.1.tmp'" } })),
      none: ordersWarning({}),
    });`);
  assert.equal(result.one.cls, 'bl-warn');
  assert.equal(result.one.text, 'history.md was not written again. A folder has the name the file needs. Export again to update it.');
  assert.equal(result.two.text, 'form.md, history.md were not written again. Another program has the file open. Export again to update them.');
  assert.equal(result.older.text, 'The orders were not written again. Export again to update them.', 'an older result\'s system message is not shown');
  assert.equal(result.none, null);
});

test('the feature shows which order files are out of date, and why in plain words (PL-169)', { skip }, async (t) => {
  const result = await inPage(t, `
    const stale = [{ file: 'form.md', order: 'form', why: 'a folder has the name the file needs' }];
    const ctx = (files, ordersOutOfDate) => ({
      files: { has: (p) => files.includes(p), url: (p) => p },
      s: { me: { owner: true }, feature: { ordersOutOfDate } },
      export() {}, readOrder() {},
    });
    const warn = (el) => text(el.querySelector('.bl-warn'));
    document.querySelector('output').textContent = JSON.stringify({
      note: text(ordersOutOfDateNote(stale)),
      two: text(ordersOutOfDateNote([...stale, { file: 'history.md', order: 'history', why: 'the disk is full' }])),
      none: ordersOutOfDateNote([]),
      missing: ordersOutOfDateNote(undefined),
      sheet: warn(orderFile({ id: 'form' }, ctx([], stale))),
      sheetText: orderFile({ id: 'form' }, ctx([], stale)).textContent,
      kept: warn(orderFile({ id: 'form' }, ctx(['out/orders/form.md'], stale))),
      other: warn(orderFile({ id: 'history' }, ctx(['out/orders/history.md'], stale))),
      current: warn(orderFile({ id: 'form' }, ctx(['out/orders/form.md'], undefined))),
    });`);
  assert.equal(result.note.cls, 'sp-err');
  assert.equal(result.note.text, '1 work order out of date. form.md was not written again. A folder has the name the file needs. Export again once that is fixed. An order copied from the Backlog carries its current text.');
  assert.match(result.two.text, /^2 work orders out of date\. form\.md was not written again\. A folder has the name the file needs\. history\.md was not written again\. The disk is full\. /);
  assert.equal(result.none, null);
  assert.equal(result.missing, null);
  assert.equal(result.sheet.text, 'Out of date. Playout could not write it again. A folder has the name the file needs. Copy this order to hand over its current text, or export again once that is fixed.');
  assert.doesNotMatch(result.sheetText, /Not written yet/, 'out of date, not unwritten');
  assert.equal(result.kept.cls, 'bl-warn', 'a file still there from an earlier write is out of date too');
  assert.equal(result.other, null, 'only the order whose file is out of date');
  assert.equal(result.current, null);
});

test('the review page puts the orders warning with the results (PL-115)', async () => {
  const fs = await import('node:fs');
  const source = fs.readFileSync(new URL('../../src/web/js/backlog/review.js', import.meta.url), 'utf8');
  assert.match(source, /stale\(rv, record\)[^\n]*\n\s*ordersWarning\(rv\),/, 'shown beside the other warning on a finished review');
});

test('the Spec\'s files show the out of date orders, and paint again when they change (PL-169)', async () => {
  const fs = await import('node:fs');
  const source = fs.readFileSync(new URL('../../src/web/js/layout/handoff.js', import.meta.url), 'utf8');
  assert.match(source, /\n\s*ordersOutOfDateNote\(stale\),\n/, 'in the files section');
  assert.match(source, /const key = JSON\.stringify\(\[[^\n]*s\.feature\.ordersOutOfDate/, 'part of what is painted');
  const state = fs.readFileSync(new URL('../../src/web/js/state.js', import.meta.url), 'utf8');
  assert.equal(state.match(/ordersOutOfDate: reply\.ordersOutOfDate \?\? \[\]/g)?.length, 2, 'kept from the feature\'s reply when it loads and when it is read again');
});
