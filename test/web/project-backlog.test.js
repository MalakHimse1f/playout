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
import { ITEM_FILE_POLICY } from '../../src/server/backlogs.js';
import { itemText, wireframeHtml } from '../../src/server/concept-backlog.js';
import { readBacklog, readItem } from '../../src/server/repository.js';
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
  assert.match(source, /backlogSection\(b, \{ named: shown\.length > 1, builds: own\.filter\(\(x\) => x\.repo === b\.repo\), onBuildsChange: loadPhone, projectId \}\)/, 'with its builds from the phone (PL-154)');
});

// PL-206: a backlog written from a concept (PL-187's writer) opens from the project's Backlog list: its first row shows
// the item's behavior, its scenarios as written and its wireframe, in a frame that runs no script.
test('PL-206: opening the first row of a backlog written from a concept shows its behavior, scenarios and wireframe', { skip }, async (t) => {
  useHome(t);
  const screen = { id: 'ledger', title: 'Ledger', html: '<html><head></head><body><h1 data-el="balance-today">$1,240.00</h1></body></html>' };
  const item = { title: 'See the daily ledger', screens: ['ledger'], elements: ['balance-today'], behavior: 'A person sees each day with its ending balance.', ui: 'The Ledger screen.',
    scenarios: [{ name: 'Ending balance today', given: ['a ledger with rent'], when: ['I open the ledger'], then: ['the balance reads $1,240.00'] }] };
  const repo = tempDir(t);
  write(repo, {
    ...projectFiles(),
    'BACKLOG.md': ['# Backlog', '', '## Items', '', '| ID | Title | Type | Status |', '| --- | --- | --- | --- |', '| [SS-003](work/SS-003/) | See the daily ledger | Enhancement | Queued |', ''].join('\n'),
    'work/SS-003/item.md': itemText('SS-003', item, { concept: { name: 'Runway' }, screens: [screen], specFile: 'docs/runway/spec.md' }),
    'work/SS-003/wireframe.html': wireframeHtml('SS-003', item, [screen]),
  });
  addProject(repo);
  const backlog = readBacklog(repo);
  const opened = readItem(repo, null, 'SS-003');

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
        import { backlogSection } from ${web('views/project-backlog.js')};
        const asked = [];
        const read = async (p, id, repo) => { asked.push([p, id, repo]); return ${JSON.stringify(opened)}; };
        const section = backlogSection(${JSON.stringify(backlog)}, { projectId: 'habits', read });
        document.querySelector('main').append(section);
        section.querySelector('.pj-bl-lst .lst-r .pj-bl-open').click();
        await new Promise((resolve) => setTimeout(resolve, 50));
        const reader = section.querySelector('.pj-it');
        const frame = reader?.querySelector('iframe');
        const result = {
          asked, row: section.querySelector('.lst-r.on')?.dataset.k,
          headings: [...(reader?.querySelectorAll('h4') ?? [])].map((x) => x.textContent),
          text: reader?.textContent, scenarios: [...(reader?.querySelectorAll('pre.gk') ?? [])].map((x) => x.textContent),
          src: frame?.getAttribute('src'), sandbox: frame?.getAttribute('sandbox'),
          focused: document.activeElement?.tagName, expanded: section.querySelector('.pj-bl-open').getAttribute('aria-expanded'),
          live: section.querySelector('.pj-it-slot').getAttribute('aria-live'),
        };
        reader.querySelector('.pj-it-x').focus();
        reader.querySelector('.pj-it-x').click();
        result.closed = !section.querySelector('.pj-it') && !section.querySelector('.lst-r.on');
        result.back = document.activeElement === section.querySelector('.pj-bl-open');
        result.collapsed = section.querySelector('.pj-bl-open').getAttribute('aria-expanded');
        document.querySelector('output').textContent = JSON.stringify(result);
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=1500',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  assert.equal(result.error, undefined);
  assert.deepEqual(result.asked, [['habits', 'SS-003', backlog.repo]], 'the item is read from its own backlog');
  assert.equal(result.row, 'bl-SS-003', 'the opened row is marked');
  assert.deepEqual(result.headings, ['Desired behavior', 'Desired user experience and UI', 'Definition of done', 'Wireframe']);
  assert.match(result.text, /A person sees each day with its ending balance\./, 'its behavior');
  assert.doesNotMatch(result.text, /```/, 'fences are not shown as text');
  assert.equal(result.scenarios.length, 2);
  assert.match(result.scenarios[1], /^Scenario: Ending balance today\n {2}Given a ledger with rent\n {2}When I open the ledger\n {2}Then the balance reads \$1,240\.00$/);
  assert.equal(result.src, `/api/projects/habits/item-files/${encodeURIComponent(backlog.repo)}/SS-003/wireframe.html`);
  assert.equal(result.sandbox, 'allow-same-origin', 'sandboxed, with no scripts allowed');
  assert.ok(result.closed, 'Close puts the list back as it was');
  // Keyboard and screen reader use: the opened item takes focus at its heading, the reader is not read out whole as a
  // live region, the row's button says whether its item is open, and Close puts focus back on that button.
  assert.equal(result.focused, 'H3', 'focus moves to the heading of the item');
  assert.equal(result.live, null, 'the whole item is not a live region');
  assert.equal(result.expanded, 'true');
  assert.ok(result.back, 'Close returns focus to the row that opened it');
  assert.equal(result.collapsed, 'false');
});

// A wireframe is drawn at the device's own width (393px for an iPhone): in a narrower reader it is scaled down to fit
// rather than cut off at the frame's right edge (one UI at 1440, 800 and 360 px).
test('PL-206: a wireframe wider than the reader is scaled to fit instead of cut off', { skip }, async (t) => {
  const dir = tempDir(t);
  const web = (rel) => JSON.stringify(new URL(`../../src/web/js/${rel}`, import.meta.url).href);
  const imports = { '/core/': new URL('../../src/core/', import.meta.url).href, '/kits/': new URL('../../kits/', import.meta.url).href };
  const page = '<!doctype html><body style="margin:24px"><div style="width:397px;height:856px;background:#ddd"></div></body>';
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><output>Waiting</output><main style="width:300px"></main>
      <script type="importmap">${JSON.stringify({ imports })}</script>
      <script>window.EventSource = class { addEventListener() {} close() {} };
        addEventListener('error', (event) => { document.querySelector('output').textContent = JSON.stringify({ error: event.message }); });</script>
      <script type="module">
        import { fitFrame } from ${web('views/project-backlog.js')};
        const wrap = document.createElement('div');
        const frame = document.createElement('iframe');
        frame.style.cssText = 'display:block;width:100%;border:0';
        wrap.append(frame);
        document.querySelector('main').append(wrap);
        frame.addEventListener('load', () => {
          fitFrame(frame, wrap);
          const box = frame.getBoundingClientRect();
          document.querySelector('output').textContent = JSON.stringify({ width: Math.round(box.width), height: Math.round(box.height),
            wrapW: wrap.scrollWidth, wrapH: Math.round(wrap.getBoundingClientRect().height), inner: frame.contentDocument.documentElement.scrollWidth, frameW: frame.clientWidth });
        });
        frame.srcdoc = ${JSON.stringify(page)};
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=1500',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  assert.equal(result.error, undefined);
  assert.ok(result.inner <= result.frameW, `nothing in the frame is past its right edge (${result.inner} > ${result.frameW})`);
  assert.equal(result.width, 300, 'the scaled frame is as wide as the reader');
  assert.ok(result.wrapW <= 300, 'nothing sticks out of the reader');
  assert.ok(Math.abs(result.wrapH - Math.round(908 * 300 / result.inner)) <= 3, `its height scales with it (${JSON.stringify(result)})`);
});

test('PL-206: the wireframe an item folder serves runs no script, so the reader\'s frame cannot run one in Playout\'s origin', () => {
  assert.match(ITEM_FILE_POLICY, /^sandbox allow-same-origin;/);
  assert.doesNotMatch(ITEM_FILE_POLICY, /allow-scripts/);
});
