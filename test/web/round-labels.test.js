// PL-081: the Backlog summary says Signed off as the list does, and after "Start next round" the labels name slice 2.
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
const view = (record) => ({
  record, scenarios: { 1: R.scenarios(record, 1), 2: R.scenarios(record, 2) }, decisions: R.allDecisions(record),
  specVersion: R.specVersion(record), ready: [], assumptions: [],
});

test('the summary says Signed off after a sign-off, and slice 2 is named slice 2 everywhere', { skip }, async (t) => {
  const dir = tempDir(t);
  const before = signedOff();
  const next = R.startNextRound(before, lane).record;
  // Slice 2 planned again from the same orders, so the Backlog has rows; History still waits behind nothing.
  next.stage.plan = structuredClone(before.stage.plan);
  const web = (file) => new URL(`../../src/web/js/${file}`, import.meta.url).href;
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
        import { headline } from ${JSON.stringify(web('backlog/pane.js'))};
        import { VIEWS, backlogModel, viewLabel } from ${JSON.stringify(web('backlog/model.js'))};
        import { confirmHandOff } from ${JSON.stringify(web('layout/handoff.js'))};
        import { overWhy } from ${JSON.stringify(web('scope/words.js'))};
        import { versionLine } from ${JSON.stringify(web('decide/words.js'))};
        const views = { before: ${JSON.stringify(view(before))}, next: ${JSON.stringify(view(next))} };
        const signed = backlogModel(views.before);
        const second = backlogModel(views.next);
        confirmHandOff({ applyOp: async () => null }, views.next);
        await new Promise((resolve) => setTimeout(resolve, 50));
        const look = { decision: () => ({ title: 'History', options: [{ id: 'grid', name: 'Month grid' }] }) };
        document.querySelector('output').textContent = JSON.stringify({
          list: signed.slice.label, summary: headline(signed, {})[0],
          n: second.n, later: viewLabel(VIEWS.find((v) => v.id === 'slice2'), second.n),
          dialog: document.body.textContent,
          over: overWhy(true, 'product', second.n),
          move: versionLine({ kind: 'cut', decision: 'history', slice: 2 }, look, second.n),
          thin: versionLine({ kind: 'cut', decision: 'history', pick: 'grid' }, look, second.n),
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

  // Signed-off summary: the pane agrees with the list.
  assert.equal(result.list, 'Signed off');
  assert.equal(result.summary, 'Signed off');

  // Second round: every label names slice 2, and what would wait is slice 3.
  assert.equal(result.n, 2);
  assert.equal(result.later, 'Slice 3');
  assert.match(result.dialog, /Hand off slice 2/);
  assert.doesNotMatch(result.dialog, /slice 1/i);
  assert.match(result.over, /^Slice 2 is over the allowance/);
  assert.equal(result.move, 'Move “History” to slice 3.');
  assert.equal(result.thin, 'Ship “Month grid” first in slice 2. The chosen option waits in slice 3.');
});
