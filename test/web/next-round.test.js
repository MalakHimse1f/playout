// PL-024: the signed-off slice shows its estimate against actual time and tokens, saves a follow-up date, and starts
// the next round; slice 2 then opens with the code summary and what slice 1 built.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import * as R from '../../src/core/record.js';
import { findBrowser } from '../../src/server/raster.js';
import { signedOff } from '../core/next-round-fixture.js';
import { tempDir, write } from '../server/helpers.js';

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

const lane = { by: 'Lane', seat: 'product', at: '2026-12-04T12:00:00Z' };

test('the completed slice shows its estimate, actual time and tokens and a saved follow-up date, then starts slice 2', { skip }, async (t) => {
  const dir = tempDir(t);
  const before = signedOff();
  const dated = R.setFollowUp(before, '2027-01-15', lane).record;
  const opened = R.startNextRound(dated, lane).record;
  const signoff = new URL('../../src/web/js/backlog/signoff.js', import.meta.url).href;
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
        import { nextRound, nextSlice, pastSlice } from ${JSON.stringify(signoff)};
        import { verdictState } from '/core/verdicts.js';
        const records = { before: ${JSON.stringify(before)}, setFollowUp: ${JSON.stringify(dated)}, startNextRound: ${JSON.stringify(opened)} };
        const ops = [];
        const views = [];
        const root = document.body.appendChild(document.createElement('main'));
        const ctx = {
          s: { view: { record: records.before } },
          actions: { applyOp: async (op, ...args) => { ops.push([op, ...args]); ctx.s.view.record = records[op]; paint(); return records[op]; } },
          view: (id) => { views.push(id); paint(); },
        };
        const paint = () => {
          const record = ctx.s.view.record;
          root.replaceChildren(...[].concat(record.pastSlices ? [nextSlice(record), pastSlice(record, ctx)] : nextRound(verdictState(record), ctx)).filter(Boolean));
        };
        const el = (k) => root.querySelector('[data-k="' + k + '"]');
        paint();
        const start = { text: root.textContent, date: el('so-date').type };
        el('so-date').value = '2027-01-15';
        el('so-date-save').click();
        await new Promise((resolve) => setTimeout(resolve, 20));
        const saved = { text: root.textContent, date: el('so-date').value };
        el('so-next-round').click();
        await new Promise((resolve) => setTimeout(resolve, 20));
        const next = { opened: el('so-opened')?.textContent, past: el('so-done')?.textContent };
        document.querySelector('output').textContent = JSON.stringify({ start, saved, next, ops, views });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=1200',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  assert.equal(result.error, undefined);

  // The signed-off slice: its estimate beside the actual time and tokens, and a date field; what waits comes next.
  assert.match(result.start.text, /Slice 1Signed off/);
  assert.match(result.start.text, /Estimate40 min to 1h 10m, 700k to 1\.2M tokens/);
  assert.match(result.start.text, /Actual36 min, 520k tokens/);
  assert.equal(result.start.date, 'date');
  assert.match(result.start.text, /Up nextSlice 21 scenario waits, already decided\.Looking back at a habit: Month gridStart next round/);

  // The date is saved and shown.
  assert.deepEqual(result.ops[0], ['setFollowUp', '2027-01-15']);
  assert.equal(result.saved.date, '2027-01-15');
  assert.match(result.saved.text, /Saved\. On Jan 15, 2027, ask whether it worked\./);

  // The next round: slice 2 opens with the code summary and what slice 1 built; slice 1 keeps its outcome.
  assert.deepEqual(result.ops[1], ['startNextRound']);
  assert.deepEqual(result.views, ['all']);
  assert.match(result.next.opened, /Slice 2Current code summary/);
  for (const b of opened.pastSlices[0].built) assert.ok(result.next.opened.includes(b.title), b.title);
  assert.match(result.next.opened, /Built in slice 1How a habit repeats: Chosen weekdays/);
  assert.match(result.next.opened, /Changes from slice 1Looking back at a habit: Month grid/);
  assert.match(result.next.past, /Slice 1Signed off/);
  assert.match(result.next.past, /Estimate40 min to 1h 10m, 700k to 1\.2M tokens.*Actual36 min, 520k tokens/);
  assert.match(result.next.past, /Saved\. On Jan 15, 2027, ask whether it worked\./);
});
