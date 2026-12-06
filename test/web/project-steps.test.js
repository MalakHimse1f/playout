// PL-145: the project page's dots and label for each feature are the step it is on, Scope and Visual included. The
// features are the server's own answer for a throwaway project (GET /api/projects/:id), painted by the real project.js.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import * as R from '../../src/core/record.js';
import { findBrowser } from '../../src/server/raster.js';
import { addProject } from '../../src/server/store.js';
import { call, serve } from '../http/helpers.test.js';
import { projectFiles, tempDir, useHome, write } from '../server/helpers.js';

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

const fixture = JSON.parse(fs.readFileSync(new URL('../core/fixtures/habit-record.json', import.meta.url)));
const directions = JSON.parse(fs.readFileSync(new URL('../core/fixtures/visual-directions.json', import.meta.url)));

/** The habit record as feature `id`, decided up to the decisions, then changed by `change`. */
function feature(id, title, updated, change = (r) => r) {
  const record = structuredClone(fixture);
  Object.assign(record, { id, title, updated, handoff: null });
  delete record.stage.layout;
  delete record.stage.plan;
  return [`.playout/features/${id}/record.json`, change(record)];
}

test('the project page shows a feature at Scope or Visual on that dot and label, and a skipped step on the one before', { skip }, async (t) => {
  useHome(t);
  const repo = tempDir(t);
  write(repo, {
    ...projectFiles(),
    ...Object.fromEntries([
      feature('at-decide', 'Still deciding', '2026-12-05T10:04:00Z', (r) => { delete r.choices[R.slicePath(r, 1)[0].id]; return r; }),
      feature('at-scope', 'Being scoped', '2026-12-05T10:03:00Z'),
      feature('at-visual', 'Picking a look', '2026-12-05T10:02:00Z', (r) => Object.assign(r, { visual: { ...directions, by: 'agent', at: '2026-12-05T10:00:00Z', verdicts: {} } })),
      feature('one-scenario', 'One scenario', '2026-12-05T10:01:00Z', (r) => Object.assign(r, { brief: { ...r.brief, mode: 'single' } })),
    ]),
  });
  addProject(repo);
  const server = await serve(t);
  const p = (await call(server, 'GET', '/api/projects')).json[0].id;
  const detail = await call(server, 'GET', `/api/projects/${p}`);
  assert.equal(detail.status, 200, detail.text);
  const said = Object.fromEntries(detail.json.features.map((f) => [f.id, f.step]));
  assert.deepEqual(said, { 'at-decide': 'decide', 'at-scope': 'scope', 'at-visual': 'visual', 'one-scenario': 'decide' });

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
        window.EventSource = class { constructor() { this.readyState = 0; } addEventListener() {} close() {} };
      </script>
      <script type="module">
        import { api } from ${web('api.js')};
        import { mount } from ${web('views/project.js')};
        api.project = async () => structuredClone(${JSON.stringify(detail.json)});
        api.backlog = async () => ({ missing: true, rows: [] });
        mount(document.querySelector('main'), { project: ${JSON.stringify(p)} }, { navigate: () => {} });
        for (let i = 0; i < 100 && !document.querySelector('.pj-lst'); i++) await new Promise((r) => setTimeout(r, 10));
        const rows = {};
        for (const row of document.querySelectorAll('.pj-lst .lst-r')) {
          const dots = [...row.querySelectorAll('.pj-dots i')];
          rows[row.dataset.k.slice(2)] = { label: row.querySelector('.pj-reach > span:last-child').textContent, at: dots.findIndex((d) => d.classList.contains('at')), done: dots.filter((d) => d.classList.contains('done')).length, dots: dots.length };
        }
        document.querySelector('output').textContent = JSON.stringify({ rows });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=3000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  assert.equal(result.error, undefined);
  const steps = Object.fromEntries(detail.json.features.map((f) => [f.id, f.steps]));
  assert.deepEqual(steps['at-visual'], ['brief', 'research', 'decide', 'scope', 'visual', 'layout', 'spec', 'backlog']);
  // Scenario: Feature at Visual. Its current dot and label are Visual, the steps before it done.
  assert.deepEqual(result.rows['at-visual'], { label: 'Visual', at: 4, done: 4, dots: 8 });
  assert.deepEqual(result.rows['at-scope'], { label: 'Scope', at: 3, done: 3, dots: 7 });
  assert.deepEqual(result.rows['at-decide'], { label: 'Decide', at: 2, done: 2, dots: 7 });
  // One scenario has no Scope: every decision chosen, it stays on Decide, the step before the skipped one.
  assert.deepEqual(steps['one-scenario'], ['brief', 'research', 'decide', 'layout', 'spec', 'backlog']);
  assert.deepEqual(result.rows['one-scenario'], { label: 'Decide', at: 2, done: 2, dots: 6 });
});
