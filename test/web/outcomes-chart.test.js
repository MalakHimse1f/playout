// PL-133: on Outcomes a slice that runs over its allowance shows its own exception, never an earlier slice's: a bar is
// striped, and its size says "exception", only when the exception was granted for that slice.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { computeOutcomes } from '../../src/core/outcomes.js';
import * as R from '../../src/core/record.js';
import { findBrowser } from '../../src/server/raster.js';
import { signedOff } from '../core/next-round-fixture.js';
import { tempDir, write } from '../server/helpers.js';

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

const eve = { by: 'Eve', seat: 'engineering', at: '2026-12-04T08:20:00Z' };
const lane = { by: 'Lane', seat: 'product', at: '2026-12-04T12:00:00Z' };
const settings = { unit: 'days', allowance: { n: 1 } };

/** Slice 2 of a feature whose slice 1 had an exception, handed off; with `own`, slice 2 has one of its own too. */
function sliceTwo(id, own) {
  const granted = R.grantException(signedOff(), 'Launch week.', eve, settings);
  let record = R.startNextRound(granted.record, lane).record;
  if (own) record = R.grantException(record, 'Needed for the demo.', { ...eve, at: '2026-12-04T13:00:00Z' }, settings).record;
  record.handoff = { by: 'Lane', at: '2026-12-04T14:00:00Z', version: 'v2', accepted: null };
  return { id, record: { ...record, title: id }, log: [] };
}

/** Runs `body`, a module script that imports `names` from the Outcomes view, in headless Chrome; returns what it reports. */
async function inPage(t, names, body) {
  const dir = tempDir(t);
  const view = new URL('../../src/web/js/views/outcomes.js', import.meta.url).href;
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
        import { ${names} } from ${JSON.stringify(view)};
        ${body}
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=1200',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  return JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
}

test('Exception only in slice 1: the slice 2 bar is over without an exception, not striped', { skip }, async (t) => {
  const out = computeOutcomes({ projectId: 'p', projectName: 'P', settings, features: [sliceTwo('Bare', false), sliceTwo('Own', true)] });
  const result = await inPage(t, 'sizeChart, sizeNote', `
        const chart = sizeChart(${JSON.stringify(out.chart)});
        const bars = [...chart.querySelectorAll('rect.out-grow')].map((r) => ({ fill: r.getAttribute('fill'), title: r.querySelector('title').textContent }));
        const rows = ${JSON.stringify(out.slices.map((r) => [r.over > 0, r.hasException]))}.map(([o, x]) => sizeNote(o, x));
        document.querySelector('output').textContent = JSON.stringify({ bars, rows });`);
  assert.equal(result.error, undefined);
  const by = Object.fromEntries(result.bars.map((b) => [b.title.split(':')[0], b]));
  assert.equal(by.Bare.fill, '#000', 'over without its own exception: a plain bar over the limit line');
  assert.match(by.Bare.title, /^Bare: 2\.5 d, over, no exception$/);
  assert.equal(by.Own.fill, 'url(#ohx)', 'over with its own exception: striped');
  assert.match(by.Own.title, /^Own: 2\.5 d, over, exception$/);
  assert.deepEqual(result.rows.sort(), [', over, exception', ', over, no exception']);
});

test('the list of exceptions names the slice each was granted for', { skip }, async (t) => {
  const out = computeOutcomes({ projectId: 'p', projectName: 'P', settings, features: [sliceTwo('Own', true)] });
  const result = await inPage(t, 'auditPanel', `
        const panel = auditPanel(${JSON.stringify({ exceptions: out.exceptions, sendBacks: out.sendBacks })}, 'p');
        const items = [...panel.querySelectorAll('.out-audit li')].map((li) => li.querySelector('div').textContent);
        document.querySelector('output').textContent = JSON.stringify({ items });`);
  assert.equal(result.error, undefined);
  assert.deepEqual(result.items, ['Own · slice 2Needed for the demo.', 'Own · slice 1Launch week.']);
});
