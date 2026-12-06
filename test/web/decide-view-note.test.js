// PL-168: a read-only D-NN view that cannot hold the feature's answer, or could not be written, says so in Decide,
// and Decide reads the item again when the feature's answer changes, since the file itself may not change.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { findBrowser } from '../../src/server/raster.js';
import { tempDir, write } from '../server/helpers.js';

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

test('Decide says a linked question file stays Open and why, and reads it again when the answer changes', { skip }, async (t) => {
  const dir = tempDir(t);
  const linked = new URL('../../src/web/js/decide/linked.js', import.meta.url).href;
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
        import { createLinked, viewNote } from ${JSON.stringify(linked)};
        const why = 'the answer is in your own words, and BACKLOG.md has no “Custom answers” line, so the file cannot hold it';
        const d = (view) => ({
          id: 'D-01', name: 'D-01.md', title: 'Share a report', status: 'Open', open: true, question: 'How is a report shared?',
          options: [{ letter: 'A', text: 'Copy report text' }, { letter: 'B', text: 'Share report link' }], recommendation: 'A',
          answer: { choice: null }, outcome: 'open', problems: [], revision: 'r1', authority: 'record', writable: false, conflict: null, own: true,
          links: [{ feature: 'trail-notes', decision: 'share-report', title: 'Share a report', authority: 'record' }], view,
        });
        let view = null;
        let reads = 0;
        const deps = { item: async () => { reads += 1; return { repo: 'app', id: 'SS-050', title: 'Share a report', customAnswers: false, decisions: [d(view)] }; } };
        const record = { choices: {}, own: {}, stage: { decisions: { decisions: [{ id: 'share-report', link: { repo: 'app', item: 'SS-050', decision: 'D-01', authority: 'record' } }] } } };
        const host = document.createElement('main');
        document.body.append(host);
        const key = 'app|SS-050|D-01';
        const L = createLinked({ projectId: () => 'trail', record: () => record, paint: () => host.replaceChildren(L.card(key)), openDecision: () => {}, deps });
        await L.refresh();
        const row = () => L.outline(null, () => {}).querySelector('.dc-linked-r em').textContent;
        const before = { text: host.querySelector('.dc-lcard').textContent, alerts: host.querySelectorAll('.dc-lview').length, reads, row: row() };
        L.follow();
        await new Promise((r) => setTimeout(r, 20));
        const unchanged = reads;
        // The person answers in their own words: the file stays as it was, but the read says why.
        record.choices['share-report'] = { option: '_own', by: 'Lane', at: '2026-12-06T10:00:00' };
        record.own['share-report'] = { text: 'Both, on paper first.' };
        view = { open: true, why };
        L.follow();
        await new Promise((r) => setTimeout(r, 20));
        const after = { text: host.querySelector('.dc-lview')?.textContent, role: host.querySelector('.dc-lview')?.getAttribute('role'), reads, row: row() };
        const failed = viewNote('SS-050', d({ open: false, why: 'Playout may not write it: the file or its folder is read-only' }));
        document.querySelector('output').textContent = JSON.stringify({ before, unchanged, after, failed, none: viewNote('SS-050', d(null)) });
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
  assert.equal(result.before.alerts, 0, 'a view that holds the answer says nothing more');
  assert.match(result.before.text, /This file is a read-only view/);
  assert.equal(result.unchanged, 1, 'no new read while nothing changed');
  assert.equal(result.after.reads, 2, 'a new answer reads the item again');
  assert.equal(result.after.role, 'alert');
  assert.equal(result.before.row, 'Answered in Playout');
  assert.equal(result.after.row, 'Stays Open', 'the Backlog questions list says so too');
  assert.equal(result.after.text, 'SS-050 D-01 stays Open. The answer is in your own words, and BACKLOG.md has no “Custom answers” line, so the file cannot hold it.');
  assert.deepEqual(result.failed, { head: 'SS-050 D-01 could not be updated.', why: 'Playout may not write it: the file or its folder is read-only.' });
  assert.equal(result.none, null);
});

// A choice moves Decide on to the next open decision, or to "Every decision is made": the alert is shown there too.
test('after the answer, the view that finishes Decide says which question file stays Open, with the decision\'s own alert', () => {
  const decide = fs.readFileSync(new URL('../../src/web/js/steps/decide.js', import.meta.url), 'utf8');
  const note = /function linkNote\(d\) \{([\s\S]*?)\n    \}\n/.exec(decide)?.[1] ?? '';
  // One alert, on the decision, beside the line that says it is linked and offers Unlink (PL-172).
  assert.match(note, /if \(d\?\.link\?\.authority === 'record'\) return recordNote\(d, viewAlert\(d\)\);/, 'one alert, on the decision');
  const done = /function doneBlock\(\) \{([\s\S]*?)\n    \}\n/.exec(decide)?.[1] ?? '';
  assert.match(done, /v\.path\.map\(viewAlert\)/, 'and where Decide lands once every decision is made');
  assert.ok(done.indexOf('v.path.map(viewAlert)') < done.indexOf("h('div.dc-done-a'"), 'above the way on');
});
