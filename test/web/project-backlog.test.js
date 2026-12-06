// PL-102: the desktop project page shows each code folder's backlog rows with their status, and a read only row with
// its problem. The backlog is the server's own reading of a throwaway folder (readBacklog), so the page meets the
// shape the API really sends.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { findBrowser } from '../../src/server/raster.js';
import { readBacklog } from '../../src/server/repository.js';
import { addProject } from '../../src/server/store.js';
import { projectFiles, tempDir, useHome, write } from '../server/helpers.js';

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

const BACKLOG = [
  '# Backlog', '', '## How this works', '',
  '- Status is one of Queued, In progress, Done.', '- Done is finished.', '',
  '| ID | Title | Type | Status |', '| --- | --- | --- | --- |',
  '| [SS-040](work/SS-040/) | Coach charts | Enhancement | In progress |',
  '| [SS-042](work/SS-042/) | Streak badge | Bug | Queued |', '',
].join('\n');

test('opening a project on the desktop shows its backlog rows, and a read only row with its problem', { skip }, async (t) => {
  useHome(t);
  const repo = tempDir(t);
  write(repo, { ...projectFiles(), 'BACKLOG.md': BACKLOG, 'work/SS-042/item.md': '# SS-042: Streak badge\n\nBug\n' });
  addProject(repo);
  const backlog = readBacklog(repo); // SS-040 has no work folder: read only, with its problem
  assert.deepEqual(backlog.rows.map((r) => [r.id, r.readOnly, r.problems]), [['SS-040', true, ['work/SS-040/ is missing']], ['SS-042', false, []]]);

  const dir = tempDir(t);
  const web = (rel) => JSON.stringify(new URL(`../../src/web/js/${rel}`, import.meta.url).href);
  const imports = { '/core/': new URL('../../src/core/', import.meta.url).href, '/kits/': new URL('../../kits/', import.meta.url).href };
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><output>Waiting</output><main></main>
      <script type="importmap">${JSON.stringify({ imports })}</script>
      <script>
        const report = (error) => { document.querySelector('output').textContent = JSON.stringify({ error }); };
        addEventListener('error', (event) => report(event.message));
        addEventListener('unhandledrejection', (event) => report(String(event.reason?.message ?? event.reason)));
        // No server behind file://: the project's event stream stays quiet instead of retrying.
        window.EventSource = class { constructor() { this.readyState = 0; } addEventListener() {} close() {} };
      </script>
      <script type="module">
        import { api } from ${web('api.js')};
        import { actions, getState } from ${web('state.js')};
        import { backlogSection } from ${web('views/project-backlog.js')};
        const backlog = ${JSON.stringify(backlog)};
        const asked = [];
        api.project = async () => ({ name: 'Habits', dir: '/tmp/habits', hasRepo: true, folders: [{ label: backlog.repo, dir: '/tmp/habits' }], features: [], settings: {} });
        api.backlog = async (p, repo) => { asked.push(repo ?? null); return structuredClone(backlog); };
        await actions.openProject('habits');
        await actions.loadBacklogs();
        const loaded = Object.values(getState().backlogs);
        document.querySelector('main').append(...loaded.map((b) => backlogSection(b)));
        const section = document.querySelector('.pj-bl');
        const row = (id) => section?.querySelector('[data-k="bl-' + id + '"]');
        document.querySelector('output').textContent = JSON.stringify({
          asked,
          sections: document.querySelectorAll('.pj-bl').length,
          heading: section?.querySelector('.pj-lh')?.textContent,
          blocked: row('SS-040')?.textContent, blockedRo: row('SS-040')?.classList.contains('ro'),
          fine: row('SS-042')?.textContent, fineRo: row('SS-042')?.classList.contains('ro'),
        });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=1500',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  assert.equal(result.error, undefined);
  assert.equal(result.sections, 1, 'the primary read and the folder read are one backlog');
  assert.ok(result.asked.includes(null), 'the project\'s own folder is read');
  assert.match(result.heading, /Backlog.*2 items.*1 read only/);
  assert.match(result.blocked, /SS-040/);
  assert.match(result.blocked, /Coach charts/);
  assert.match(result.blocked, /In progress/, 'its status');
  assert.match(result.blocked, /Read only/);
  assert.match(result.blocked, /Conflict\. work\/SS-040\/ is missing\. Playout does not change it until the file is fixed\./, 'its problem');
  assert.equal(result.blockedRo, true);
  assert.match(result.fine, /SS-042.*Streak badge.*Queued/);
  assert.doesNotMatch(result.fine, /Read only|Conflict/);
  assert.equal(result.fineRo, false);
});

test('the project page reads its backlogs once it opens, and paints them under the features', () => {
  const source = fs.readFileSync(new URL('../../src/web/js/views/project.js', import.meta.url), 'utf8');
  assert.match(source, /actions\.openProject\(projectId\)\.then\(\(p\) => p && actions\.loadBacklogs\(\)\);/);
  assert.match(source, /select\(\(s\) => \[s\.project\?\.id, s\.backlogs\], paintBacklogs\)/);
  assert.match(source, /features, backlogs\)\)\)\)/, 'under the features');
  assert.match(source, /backlogSection\(b, \{ named: shown\.length > 1, builds: own\.filter\(\(x\) => x\.repo === b\.repo\), onBuildsChange: loadPhone \}\)/, 'with its builds from the phone (PL-154)');
});
