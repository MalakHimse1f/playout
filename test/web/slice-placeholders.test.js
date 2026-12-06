// PL-136: in round 2 no slice tag or label says slice 1 at first paint. Placeholders name no number until the record says
// which slice it is, and every number comes from core/record.js (sliceNumber, sliceWords).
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

test('the slice in words: a number from the record, or none before it', () => {
  assert.equal(R.sliceWords(2), 'slice 2');
  assert.equal(R.sliceWords(2, 1), 'slice 3');
  assert.equal(R.sliceWords(undefined), 'the slice');
  assert.equal(R.sliceWords(null, 1), 'the next slice');
  assert.equal(R.sliceWords(0), 'the slice');
});

test('one source for the slice number: only sliceNumber counts the rounds in pastSlices', async () => {
  const { readdir, readFile } = await import('node:fs/promises');
  const src = new URL('../../src/', import.meta.url);
  const files = (await readdir(src, { recursive: true })).filter((f) => f.endsWith('.js'));
  const counts = [];
  for (const file of files) {
    const text = await readFile(new URL(file.replaceAll('\\', '/'), src), 'utf8');
    text.split('\n').forEach((line, i) => { if (/pastSlices\??\.length\s*\?\?\s*0\)\s*\+\s*1/.test(line)) counts.push(`${file}:${i + 1}`); });
  }
  assert.deepEqual(counts.map((c) => c.replaceAll('\\', '/').replace(/:\d+$/, '')), ['core/record.js'], counts.join(', '));
});

test('round 2: the mock, the running total and the views say no slice 1 before their first update', { skip }, async (t) => {
  const dir = tempDir(t);
  const next = R.startNextRound(signedOff(), lane).record;
  const web = (file) => new URL(`../../src/web/js/${file}`, import.meta.url).href;
  const imports = { '/core/': new URL('../../src/core/', import.meta.url).href, '/kits/': new URL('../../kits/', import.meta.url).href };
  // A deeper estimate logged without its slice, after round 2 started: the log names the slice it was made in.
  const estimate = { op: 'deeper-estimate', at: '2026-12-05T09:00:00Z', seat: 'agent', args: { agents: 1, minutes: 30 } };
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><output>Waiting</output>
      <script type="importmap">${JSON.stringify({ imports })}</script>
      <script>
        const report = (error) => { document.querySelector('output').textContent = JSON.stringify({ error }); };
        addEventListener('error', (event) => report(event.message));
        addEventListener('unhandledrejection', (event) => report(event.reason.message));
      </script>
      <script type="module">
        import * as R from '/core/record.js';
        import { createMock } from ${JSON.stringify(web('spec/mock.js'))};
        import { mountTools } from ${JSON.stringify(web('bar/tools.js'))};
        import { VIEWS, viewLabel } from ${JSON.stringify(web('backlog/model.js'))};
        import { sliceNumber } from ${JSON.stringify(web('backlog/signoff.js'))};
        import { versionLine } from ${JSON.stringify(web('decide/words.js'))};
        import { overWhy } from ${JSON.stringify(web('scope/words.js'))};
        import { logWords } from ${JSON.stringify(web('bar/words.js'))};
        const record = ${JSON.stringify(next)};
        const said = (el) => [el.textContent, ...[...el.querySelectorAll('[aria-label]'), el].map((x) => x.getAttribute('aria-label') ?? '')].join(' | ');

        // The mock as it first paints, then once the pane hands it the slice.
        const mock = createMock();
        document.body.append(mock.el);
        const mockFirst = said(mock.el);
        const tagFirst = mock.el.querySelector('.pmk-h .tag');
        const tagHidden = tagFirst.hidden;
        mock.set([], R.sliceNumber(record));
        const mockSet = said(mock.el);

        // The bar's tools before the store says anything.
        const frame = { projectId: 'p', drawer: { isOpen: false }, current: () => 'decide', go() {}, openDecision() {}, preview: () => null };
        const tools = mountTools({ state: { get: () => ({ view: null }), select: () => () => {} }, actions: {}, frame, flow: null });
        const bar = document.createElement('div');
        bar.append(...tools.elements);
        const toolsFirst = said(bar);
        tools.destroy();

        const later = VIEWS.find((v) => v.id === 'slice2');
        const look = { decision: () => ({ title: 'History', options: [{ id: 'grid', name: 'Month grid' }] }) };
        document.querySelector('output').textContent = JSON.stringify({
          mockFirst, tagHidden, mockSet, toolsFirst,
          viewNone: viewLabel(later, undefined), viewTwo: viewLabel(later, R.sliceNumber(record)),
          moveNone: versionLine({ kind: 'cut', decision: 'history', slice: 2 }, look),
          overNone: overWhy(true, 'product'),
          estimate: logWords(${JSON.stringify(estimate)}, record),
          oneSource: sliceNumber === R.sliceNumber,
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
  assert.equal(R.sliceNumber(next), 2);

  // First paint: no tag, label or empty text says slice 1; the mock's tag waits hidden.
  for (const key of ['mockFirst', 'toolsFirst']) assert.doesNotMatch(result[key], /slice 1\b/i, key);
  assert.equal(result.tagHidden, true);
  assert.match(result.mockFirst, /scenarios of the slice once/);
  assert.match(result.mockFirst, /Compiled mock of the slice/);

  // Once the record is in, the mock names slice 2.
  assert.match(result.mockSet, /Compiled mock slice 2/);
  assert.match(result.mockSet, /Compiled mock of slice 2/);
  assert.doesNotMatch(result.mockSet, /slice 1\b/i);

  // The later view: no number with no record, slice 3 in round 2.
  assert.equal(result.viewNone, 'Next slice');
  assert.equal(result.viewTwo, 'Slice 3');

  // Words that used to fall back to slice 1 name no number instead.
  assert.equal(result.moveNone, 'Move “History” to the next slice.');
  assert.match(result.overNone, /^The slice is over the allowance/);
  assert.match(result.estimate, /^Estimated slice 2 from the code/);
  assert.equal(result.oneSource, true);
});
