// PL-132: the Required details drawer starts slice 2 with every slot unanswered and says why, in one quiet line above
// the slots, once an earlier slice answered any. Slice 1 shows no such line.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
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
const project = JSON.parse(readFileSync(new URL('../core/fixtures/habit-project.json', import.meta.url)));
project.playbook = { ...project.playbook, slots: [{ id: 'flag', label: 'Feature flag', level: 'slice', readers: ['engineering'] }] };

test('the Required details drawer: slice 2 starts unanswered with one line on why, slice 1 shows none', { skip }, async (t) => {
  const dir = tempDir(t);
  const one = signedOff();
  one.handoff = null;
  one.slotAnswers = {
    'flag::slice-1': { slot: 'flag', scopeId: 'slice-1', value: 'habit_v1', refKind: 'decision', refId: 'frequency', by: 'Lane', at: '2026-12-04T07:00:00Z', slice: 1 },
  };
  const two = R.startNextRound({ ...signedOff(), slotAnswers: one.slotAnswers }, lane).record;
  // A third slice: one more round started after slice 2 (only the count of rounds matters to the drawer).
  const three = structuredClone(two);
  three.pastSlices.push({ ...structuredClone(two.pastSlices[0]), n: 2, started: { ...lane, at: '2026-12-05T09:00:00Z' } });
  const fresh = structuredClone(two);
  fresh.slotAnswers = {};

  const panel = new URL('../../src/web/js/settings/playbook.js', import.meta.url).href;
  const imports = { '/core/': new URL('../../src/core/', import.meta.url).href, '/kits/': new URL('../../kits/', import.meta.url).href };
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><output>Waiting</output>
      <script type="importmap">${JSON.stringify({ imports })}</script>
      <script>
        const report = (error) => { document.querySelector('output').textContent = JSON.stringify({ error }); };
        addEventListener('error', (event) => report(event.message));
        addEventListener('unhandledrejection', (event) => report(event.reason?.message ?? String(event.reason)));
      </script>
      <script type="module">
        import { slotAnswerPanel } from ${JSON.stringify(panel)};
        const settings = ${JSON.stringify(project)};
        const records = ${JSON.stringify({ one, two, three, fresh })};
        const ctx = { project: () => ({ settings }), actions: { applyOp: async () => null } };
        const out = {};
        for (const [k, record] of Object.entries(records)) {
          const el = slotAnswerPanel(ctx, record);
          const note = el.querySelector('[data-k="slot-earlier"]');
          out[k] = {
            note: note?.textContent ?? null,
            first: el.firstElementChild === note,
            notes: el.querySelectorAll('[data-k="slot-earlier"]').length,
            value: el.querySelector('input.in')?.value ?? null,
          };
        }
        document.querySelector('output').textContent = JSON.stringify(out);
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=2000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  assert.equal(result.error, undefined, result.error);

  assert.deepEqual(result.one, { note: null, first: false, notes: 0, value: 'habit_v1' }, 'slice 1 shows its own answer and no line');
  assert.deepEqual(result.two, { note: 'Slice 1’s answers stay with slice 1. Slice 2 answers its own details.', first: true, notes: 1, value: '' },
    'slice 2 starts unanswered, the one line above the slots');
  assert.deepEqual(result.three, { note: 'Earlier slices’ answers stay with them. Slice 3 answers its own details.', first: true, notes: 1, value: '' });
  assert.deepEqual(result.fresh, { note: null, first: false, notes: 0, value: '' }, 'no line when no earlier slice answered any');
});
