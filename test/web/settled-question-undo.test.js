// PL-063: the order pane's "From an outside agent" section offers Undo on a question only while it is open.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import * as R from '../../src/core/record.js';
import { parseUpdate, takeUpdate, undoUpdate } from '../../src/core/updates.js';
import { findBrowser } from '../../src/server/raster.js';
import { tempDir, write } from '../server/helpers.js';

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

const outside = { by: 'Codex', seat: 'agent', at: '2026-12-05T10:00:00Z' };
const pat = { by: 'Pat', seat: 'product', at: '2026-12-05T11:00:00Z' };
const vera = { by: 'Vera', seat: 'engineering', at: '2026-12-05T11:01:00Z' };

/** The habit fixture, released, with Codex's question on "frequency" taken in: { open, settled, comment }. */
function asked() {
  const record = JSON.parse(readFileSync(new URL('../core/fixtures/habit-record.json', import.meta.url)));
  record.handoff = { by: 'Lane', at: '2026-12-04T08:00:00Z', version: R.specVersion(record), accepted: { by: 'Dev', at: '2026-12-04T09:00:00Z' } };
  for (const order of record.stage.plan.orders) record.orders[order.id] = { state: 'ready' };
  const update = parseUpdate(`order: frequency\nspec: ${R.specVersion(record)}\nstatus: question\nwhy: Should a week start on Monday?\nby: Codex`, 'q.md');
  const { record: open, entry } = takeUpdate(record, update, { who: outside });
  let settled = R.back(open, entry.comment, 'keep', pat).record;
  settled = R.back(settled, entry.comment, 'keep', vera).record;
  settled = R.settle(settled, entry.comment, vera).record;
  return { open, settled, comment: entry.comment };
}

test('a person cannot undo an outside question once it is settled, even when the order has a new open question', () => {
  const { open, settled } = asked();
  assert.equal(undoUpdate(open, 'q', pat).record.orders.frequency.state, 'ready', 'an open question can be undone');
  assert.throws(() => undoUpdate(settled, 'q', pat), /no longer open/);
  const askedAgain = R.setOrderState(settled, 'frequency', 'question', pat, 'Should it skip holidays?').record;
  assert.throws(() => undoUpdate(askedAgain, 'q', pat), /no longer open/);
});

test('the outside agent section offers Undo on a question while it is open and not after it is settled', { skip }, async (t) => {
  const dir = tempDir(t);
  const { open, settled } = asked();
  const handoff = new URL('../../src/web/js/backlog/handoff.js', import.meta.url).href;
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
        import { outsideSection } from ${JSON.stringify(handoff)};
        const shown = (record) => {
          const section = outsideSection({ id: 'frequency' }, { s: { me: {}, view: { record } }, actions: {} });
          return { text: section.textContent, buttons: [...section.querySelectorAll('button')].map((b) => b.textContent) };
        };
        document.querySelector('output').textContent = JSON.stringify({
          open: shown(${JSON.stringify(open)}),
          settled: shown(${JSON.stringify(settled)}),
        });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=1200',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  assert.equal(result.error, undefined);
  assert.match(result.open.text, /Should a week start on Monday\?/);
  assert.deepEqual(result.open.buttons, ['Undo'], 'Undo while the question is open');
  assert.match(result.settled.text, /Should a week start on Monday\?/, 'the settled question is still listed');
  assert.deepEqual(result.settled.buttons, [], 'no Undo once it is settled');
});
