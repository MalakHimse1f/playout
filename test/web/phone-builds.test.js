// PL-154: the desktop Backlog lists builds of its items from the phone, each with the feature Review's own Ready to
// merge, Copy instructions, Merge back and Discard (backlog/merge.js). A build with no checks says so before Merge,
// and one from before PL-096 with no work tree record is shown as needing a person. The replies are stubbed in the
// shape GET /api/builds and GET /api/builds/:run/merge send (test/http/backlog-builds.test.js covers the server).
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

const build = (id, item, extra) => ({ id, project: 'habits', repo: 'habits', item, title: `${item} title`, state: 'done', branch: `playout/${item.toLowerCase()}-20261206000000`, started: '2026-12-06T00:00:00.000Z', ended: '2026-12-06T00:10:00.000Z', status: 'Done', agents: [], ...extra });
const tree = (branch) => ({ branch, at: '2026-12-06T00:00:00.000Z', removed: false, parts: [{ label: 'habits', tree: '/trees/habits/X', repo: '/tmp/habits', base: 'abcdef0', from: 'main', target: 'main', merged: null, removed: false }], instructions: 'Playout built it.', unreviewed: [], seen: null });

test('the desktop Backlog lists a phone build as Ready to merge with Copy instructions, Merge back and Discard', { skip }, async (t) => {
  const builds = [
    build('20261206000000-1', 'SS-001', { ready: true }),
    build('20261206000000-2', 'SS-002', { ready: true, unchecked: true }),
    build('20261201000000-3', 'SS-003', {}),
    build('20261206000000-4', 'SS-004', { merged: [{ target: 'main', sha: 'abc1234' }] }),
  ];
  const infos = {
    '20261206000000-1': { ready: true, why: null, workTree: tree(builds[0].branch), checked: 'Its checks passed: node --test.', unchecked: false, needsPerson: null },
    '20261206000000-2': { ready: true, why: null, workTree: tree(builds[1].branch), checked: 'No checks ran: habits names no build or test command, so only the agent\'s commits were checked.', unchecked: true, needsPerson: null },
    '20261201000000-3': { ready: false, why: 'it was built before Playout offered merge back', workTree: null, checked: null, unchecked: false, needsPerson: `It has no work tree record, as it was built before Playout offered merge back, so Playout cannot merge or discard it. Its branch ${builds[2].branch} needs a person.` },
  };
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
        import { backlogSection } from ${web('views/project-backlog.js')};
        const infos = ${JSON.stringify(infos)};
        api.phoneMergeInfo = async (run) => structuredClone(infos[run]);
        document.querySelector('main').append(backlogSection({ repo: 'habits', rows: [] }, { builds: ${JSON.stringify(builds)} }));
        await new Promise((r) => setTimeout(r, 50));
        const card = (id) => document.querySelector('[data-k="pb-row-' + id + '"]');
        const keys = (id) => [...card(id).querySelectorAll('button')].map((b) => b.dataset.k + ':' + b.textContent);
        document.querySelector('output').textContent = JSON.stringify({
          heading: document.querySelector('[data-k="phone-builds"] .pj-lh')?.textContent,
          rows: [...document.querySelectorAll('[data-k^="pb-row-"]')].map((r) => r.dataset.k),
          ready: card('20261206000000-1').textContent, readyButtons: keys('20261206000000-1'),
          unchecked: card('20261206000000-2').querySelector('[data-k="mg-unchecked"]')?.textContent ?? null,
          checkedSaysUnchecked: Boolean(card('20261206000000-1').querySelector('[data-k="mg-unchecked"]')),
          person: card('20261201000000-3').querySelector('[data-k="pb-person"]')?.textContent ?? null, personButtons: keys('20261201000000-3'),
        });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=1500',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&').replaceAll('&#39;', "'"));
  assert.equal(result.error, undefined, result.error);
  assert.match(result.heading, /Builds from the phone.*3 builds/);
  assert.deepEqual(result.rows, ['pb-row-20261206000000-1', 'pb-row-20261206000000-2', 'pb-row-20261201000000-3'], 'a merged build is not listed');
  assert.match(result.ready, /SS-001.*Ready to merge/);
  assert.match(result.ready, /Built from the phone\. It has no review\. Its checks passed: node --test\./);
  assert.deepEqual(result.readyButtons, ['mg-merge:Merge back', 'mg-copy:Copy instructions', 'mg-discard:Discard']);
  assert.match(result.unchecked, /Not checked\. No checks ran\. This folder names no build or test command/);
  assert.equal(result.checkedSaysUnchecked, false);
  assert.match(result.person, /Needs a person\. It has no work tree record.*playout\/ss-003-20261206000000 needs a person\./);
  assert.deepEqual(result.personButtons, [], 'nothing to merge or discard with no record');
});

test('only the owner\'s project page asks for phone builds, and the Merge dialog says when no checks ran', () => {
  const page = fs.readFileSync(new URL('../../src/web/js/views/project.js', import.meta.url), 'utf8');
  assert.match(page, /if \(getState\(\)\.me\?\.owner === false\) return;\n\s+api\.phoneBuilds\(\)/);
  const merge = fs.readFileSync(new URL('../../src/web/js/backlog/merge.js', import.meta.url), 'utf8');
  assert.match(merge, /unchecked \? uncheckedBox\('mg-unchecked-dlg'\) : null/);
});

// Review of PL-154: a build merged or discarded from its card is no longer listed, and its tag does not stay at
// Ready to merge. The page reads the builds again once a Merge back or a Discard went through.
test('a Merge back or a Discard from a phone build\'s card has the page read its builds again', { skip }, async (t) => {
  const builds = [build('20261206000000-1', 'SS-001', { ready: true }), build('20261206000000-2', 'SS-002', { ready: true })];
  const infos = Object.fromEntries(builds.map((b) => [b.id, { ready: true, why: null, workTree: tree(b.branch), checked: 'Its checks passed: node --test.', unchecked: false, needsPerson: null }]));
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
        import { backlogSection } from ${web('views/project-backlog.js')};
        const infos = ${JSON.stringify(infos)};
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        api.phoneMergeInfo = async (run) => structuredClone(infos[run]);
        api.mergePhoneBuild = async (run) => ({ merged: [{ label: 'habits', target: 'main', sha: 'abc1234' }], left: [] });
        api.phoneDiscardInfo = async () => ({ discard: { parts: [{ label: 'habits', tree: '/trees/habits/X', changes: [], commits: 1, removed: false }], merged: [], rest: ['habits'], why: null } });
        api.discardPhoneBuild = async () => ({ branch: 'playout/ss-002-20261206000000', parts: [] });
        const asked = [];
        document.querySelector('main').append(backlogSection({ repo: 'habits', rows: [] }, { builds: ${JSON.stringify(builds)}, onBuildsChange: () => asked.push('again') }));
        await wait(50);
        const press = async (sel) => { document.querySelector(sel).click(); await wait(80); };
        const confirm = async (label) => { [...document.querySelectorAll('.dlg-scrim:not(.out) .dlg-f button')].find((b) => b.textContent.startsWith(label)).click(); await wait(120); };
        await press('[data-k="pb-row-20261206000000-1"] [data-k="mg-merge"]');
        await confirm('Confirm merge');
        const afterMerge = asked.length;
        await press('[data-k="pb-row-20261206000000-2"] [data-k="mg-discard"]');
        await confirm('Discard');
        document.querySelector('output').textContent = JSON.stringify({ afterMerge, afterDiscard: asked.length });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=3000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&').replaceAll('&#39;', "'"));
  assert.equal(result.error, undefined, result.error);
  assert.equal(result.afterMerge, 1, 'a merged build is read again, so it is no longer listed');
  assert.equal(result.afterDiscard, 2, 'and so is a discarded one');
});

test('the project page reads its phone builds again after a Merge back or a Discard on the Backlog', () => {
  const page = fs.readFileSync(new URL('../../src/web/js/views/project.js', import.meta.url), 'utf8');
  assert.match(page, /onBuildsChange: loadPhone/);
});
