// PL-143: once a report is answered, a project whose .playout/.gitignore an older Playout wrote is offered the updated
// rules in the slice summary: the update is shown against the file first, and written only on Update.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { EARLIER_PROJECT_GITIGNORES } from '../../src/core/project-gitignore-history.js';
import { PROJECT_GITATTRIBUTES, PROJECT_GITIGNORE } from '../../src/core/project-files.js';
import { findBrowser } from '../../src/server/raster.js';
import { tempDir, write } from '../server/helpers.js';

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

test('the slice summary offers the updated .gitignore after a report is answered, and writes it only on Update', { skip }, async (t) => {
  const dir = tempDir(t);
  const reports = new URL('../../src/web/js/backlog/reports.js', import.meta.url).href;
  const apiJs = new URL('../../src/web/js/api.js', import.meta.url).href;
  const trackingJs = new URL('../../src/web/js/tracking.js', import.meta.url).href;
  const imports = { '/core/': new URL('../../src/core/', import.meta.url).href, '/kits/': new URL('../../kits/', import.meta.url).href };
  const attributes = { file: '.playout/.gitattributes', text: PROJECT_GITATTRIBUTES, present: true, same: true, older: false, current: PROJECT_GITATTRIBUTES };
  const offer = { files: [{ file: '.playout/.gitignore', text: PROJECT_GITIGNORE, present: true, same: false, older: true, current: EARLIER_PROJECT_GITIGNORES.at(-2) }, attributes], tracked: [] };
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><output>Waiting</output><main></main>
      <script type="importmap">${JSON.stringify({ imports })}</script>
      <script>
        const report = (error) => { document.querySelector('output').textContent = JSON.stringify({ error }); };
        addEventListener('error', (event) => report(event.message));
        addEventListener('unhandledrejection', (event) => report(event.reason.message));
        // The Mac's answers: the offer, and the files as written after consent.
        window.sent = [];
        window.offer = ${JSON.stringify(offer)};
        const offer = window.offer;
        window.fetch = async (url, init = {}) => {
          const body = init.body ? JSON.parse(init.body) : undefined;
          window.sent.push({ url: String(url), method: init.method, body });
          const json = String(url).endsWith('/tracking')
            ? (init.method === 'POST' ? { files: [{ ...offer.files[0], same: true, older: false, current: offer.files[0].text }], tracked: [] } : window.offer)
            : {};
          return new Response(JSON.stringify(json), { status: 200, headers: { 'content-type': 'application/json' } });
        };
      </script>
      <script type="module">
        import { reportSummary } from ${JSON.stringify(reports)};
        import { api } from ${JSON.stringify(apiJs)};
        import { reviewGitignore } from ${JSON.stringify(trackingJs)};
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        api.reports = { list: async () => ({ reports: [], versions: [], unread: null }) };
        const main = document.querySelector('main');
        const model = { byId: new Map() };
        const answered = { 'from-codex': { state: 'rejected', by: 'Lane', at: '2026-12-05T08:00:00Z', why: 'Out of scope.' } };
        const summary = (project, me, record) => {
          const ctx = { s: { project, view: { record: { id: 'streaks', updated: 'u1', ...record } }, me }, open() {} };
          ctx.repaint = () => {};
          return reportSummary(model, ctx)?.textContent ?? '';
        };
        const owner = { name: 'Lane', seat: 'product', owner: true };
        summary({ id: 'habits', olderGitignore: { movedOut: true } }, owner, { reports: answered });
        await wait(50);
        const cases = {
          visitor: summary({ id: 'habits', olderGitignore: { movedOut: true } }, { name: 'Vera', seat: 'engineering', owner: false }, { reports: answered }),
          current: summary({ id: 'habits' }, owner, { reports: answered }),
          unanswered: summary({ id: 'habits', olderGitignore: { movedOut: true } }, owner, {}),
          sharedAlready: summary({ id: 'habits', olderGitignore: { movedOut: false } }, owner, { reports: answered }),
        };
        const ctx = { s: { project: { id: 'habits', olderGitignore: { movedOut: true } }, view: { record: { id: 'streaks', updated: 'u1', reports: answered } }, me: owner }, open() {} };
        ctx.repaint = () => { main.replaceChildren(reportSummary(model, ctx) ?? ''); };
        ctx.repaint();
        const line = main.querySelector('.rp-gitignore')?.textContent ?? '';
        main.querySelector('.rp-gitignore button').click();
        await wait(100);
        const dlg = document.querySelector('.dlg');
        const added = [...(dlg?.querySelectorAll('.df-l.add') ?? [])].map((l) => l.textContent.slice(1));
        const before = window.sent.map((s) => s.method + ' ' + s.url);
        dlg.querySelector('.dlg-f .btn.pri').click();
        await wait(100);
        const posted = window.sent.find((s) => s.method === 'POST');
        const closed = !document.querySelector('.dlg-scrim:not(.out)');
        const firstWords = dlg.querySelector('.tk-dlg p').textContent;
        const firstBody = dlg.querySelector('.tk-dlg').textContent;
        // The text PL-085 wrote shares answered reports already: its update does not say they leave Git.
        // and a project without .playout/.gitattributes is shown that file too, since Update writes it.
        window.offer = { ...window.offer, files: [{ ...window.offer.files[0], current: ${JSON.stringify(EARLIER_PROJECT_GITIGNORES.at(-1))} }, { ...window.offer.files[1], present: false, same: false, current: null }] };
        reviewGitignore('habits');
        await wait(100);
        const later = [...document.querySelectorAll('.dlg')].at(-1);
        const laterWords = later.querySelector('.tk-dlg p').textContent;
        const laterBody = later.querySelector('.tk-dlg').textContent;
        [...later.querySelectorAll('.dlg-f .btn')].find((b) => b.textContent.includes('Not now')).click();
        document.querySelector('output').textContent = JSON.stringify({ line, cases, title: dlg.querySelector('h2').textContent, added, before, posted, closed, firstWords, laterWords, firstBody, laterBody });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=3000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  assert.equal(result.error, undefined);
  assert.match(result.line, /Answered reports and taken updates are left out of Git: an older Playout wrote this project’s \.playout\/\.gitignore\. Review the update/);
  assert.deepEqual(result.cases, { visitor: '', current: '', unanswered: '', sharedAlready: '' }, 'only for the owner, an older file that leaves moved files out, and once something moved');
  assert.equal(result.title, 'Update .playout/.gitignore?');
  assert.deepEqual(result.added, ['!/reports/settled/', '/reports/settled/*', '!/reports/settled/*.md', '!/updates/taken/', '/updates/taken/*', '!/updates/taken/*.md', '!/features/*/autopilot/']);
  assert.deepEqual(result.before, ['GET /api/projects/habits/tracking'], 'shown first: nothing is written before Update');
  assert.deepEqual(result.posted, { url: '/api/projects/habits/tracking', method: 'POST', body: { consent: true } });
  assert.equal(result.closed, true);
  assert.match(result.firstWords, /answered reports and taken updates/);
  assert.doesNotMatch(result.laterWords, /answered reports|taken updates/);
  assert.match(result.firstBody, /Playout changes only this file/);
  assert.doesNotMatch(result.firstBody, /gitattributes/, 'a project that has the attributes file is not told about it');
  assert.doesNotMatch(result.laterBody, /changes only this file/, 'Update writes the missing attributes file too');
  assert.match(result.laterBody, /\.playout\/\.gitattributes/);
  assert.ok(result.laterBody.includes('*.jsonl merge=union'), 'and shows what it holds');
});
