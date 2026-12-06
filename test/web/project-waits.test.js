// PL-162: the project page marks a feature that waits on the person: an item it links has an Open D-NN question, by
// the rule Decide's step mark reads. The features are the server's own answer for a throwaway project
// (GET /api/projects/:id), painted by the real project.js.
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
import { call, serve } from '../http/helpers.test.js';
import { projectFiles, tempDir, useHome, write } from '../server/helpers.js';

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

const fixture = JSON.parse(fs.readFileSync(new URL('../core/fixtures/habit-record.json', import.meta.url)));

const OPEN = (n, title) => `# D-${n}: ${title}\n\nStatus: Open\n\n## Question\n${title}?\n\n## Options\n- A: Yes. Do it.\n- B: No\n\nRecommendation: A. Simpler.\n\n## Answer\n`;
const DECIDED = (n, title) => OPEN(n, title).replace('Status: Open', 'Status: Decided').replace(/## Answer\n$/, '## Answer\n\nChoice: A\nDecided: 2026-12-05\n');
const BACKLOG = [
  '# Backlog', '', '## How this works', '',
  '- Status is one of Queued, In progress, Needs decision, Done, Installed, Deployed.',
  '- Done, Installed and Deployed are finished.',
  '', '| ID | Title | Type | Area | Status |', '| --- | --- | --- | --- | --- |',
  '| [SS-040](work/SS-040/) | Coach charts | Enhancement | Coach | Needs decision |',
  '| [SS-041](work/SS-041/) | Weekly digest | Enhancement | Coach | Queued |', '',
].join('\n');

/** The habit record as feature `id`, every decision of its path chosen (it is at Scope), linking `link`. */
function feature(id, title, updated, link) {
  const record = structuredClone(fixture);
  Object.assign(record, { id, title, updated, handoff: null, ...(link ? { link } : {}) });
  delete record.stage.layout;
  delete record.stage.plan;
  return [`.playout/features/${id}/record.json`, record];
}

test('the project page marks a feature whose linked backlog item has an Open question, whatever step it reached', { skip }, async (t) => {
  useHome(t);
  const repo = tempDir(t);
  write(repo, {
    ...projectFiles(),
    'BACKLOG.md': BACKLOG,
    'work/SS-040/item.md': '# SS-040: Coach charts\n\nEnhancement\n',
    'work/SS-040/decisions/D-01.md': OPEN('01', 'Weekly first'),
    'work/SS-041/item.md': '# SS-041: Weekly digest\n\nEnhancement\n',
    'work/SS-041/decisions/D-01.md': DECIDED('01', 'Send on Monday'),
  });
  addProject(repo);
  const label = readBacklog(repo).repo;
  write(repo, Object.fromEntries([
    feature('asks', 'Coach charts', '2026-12-05T10:03:00Z', { repo: label, item: 'SS-040' }),
    feature('answered', 'Weekly digest', '2026-12-05T10:02:00Z', { repo: label, item: 'SS-041' }),
    feature('unlinked', 'Streak badge', '2026-12-05T10:01:00Z'),
  ]));
  const server = await serve(t);
  const p = (await call(server, 'GET', '/api/projects')).json[0].id;
  const detail = await call(server, 'GET', `/api/projects/${p}`);
  assert.equal(detail.status, 200, detail.text);
  const said = Object.fromEntries(detail.json.features.map((f) => [f.id, [f.step, f.waits]]));
  // Decide is behind every one of them: only the step reached would say nothing waits.
  assert.deepEqual(said, { asks: ['scope', true], answered: ['scope', false], unlinked: ['scope', false] });

  const dir = tempDir(t);
  const web = (rel) => JSON.stringify(new URL(`../../src/web/js/${rel}`, import.meta.url).href);
  const css = ['tokens', 'app', 'project'].map((name) => new URL(`../../src/web/css/${name}.css`, import.meta.url).href);
  const imports = { '/core/': new URL('../../src/core/', import.meta.url).href, '/kits/': new URL('../../kits/', import.meta.url).href };
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8">${css.map((href) => `<link rel="stylesheet" href="${href}">`).join('')}<output>Waiting</output><main class="app"></main>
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
        const box = (el) => el.getBoundingClientRect();
        for (const row of document.querySelectorAll('.pj-lst .lst-r')) {
          const reach = row.querySelector('.pj-reach');
          const mark = reach.querySelector('.pj-wait');
          rows[row.dataset.k.slice(2)] = { text: reach.textContent, mark: mark?.textContent ?? null, title: reach.title };
          // On a phone (360 px) the mark takes no room from the feature's name, and stays clear of the last change.
          rows[row.dataset.k.slice(2)].fit = { name: Math.round(box(row.querySelector('.lst-t')).width), clear: !mark || box(mark).right <= box(row.querySelector('.lst-n')).left };
        }
        document.querySelector('output').textContent = JSON.stringify({ rows });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--window-size=360,800', '--virtual-time-budget=3000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  assert.equal(result.error, undefined);
  const fit = Object.fromEntries(Object.entries(result.rows).map(([id, row]) => [id, row.fit]));
  for (const row of Object.values(result.rows)) delete row.fit;
  // A feature's name keeps a readable width beside the mark on a phone, the same for every row.
  assert.ok(fit.asks.name >= 100, `the feature name is ${fit.asks.name} px wide on a phone`);
  assert.deepEqual(Object.values(fit).map((f) => f.clear), [true, true, true]);
  // Scenario: Waiting feature on the project page. It keeps its step, and is marked as waiting on the person.
  assert.deepEqual(result.rows.asks, { text: 'ScopeNeeds you', mark: 'Needs you', title: 'Reached Scope. Needs you: a linked backlog question is open' });
  assert.deepEqual(result.rows.answered, { text: 'Scope', mark: null, title: 'Reached Scope' });
  assert.deepEqual(result.rows.unlinked, { text: 'Scope', mark: null, title: 'Reached Scope' });

  // Answered in the file: the mark goes with the next read.
  write(repo, { 'work/SS-040/decisions/D-01.md': DECIDED('01', 'Weekly first') });
  const after = await call(server, 'GET', `/api/projects/${p}`);
  assert.equal(after.json.features.find((f) => f.id === 'asks').waits, false);
});
