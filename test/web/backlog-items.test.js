// PL-528: the Backlog step's item list is the one surface where a route's items are checked before anything is
// written. Each proposed item is a card with its scope; Drop folds it to one line with Undo and the footer counts what
// Write would write; nothing is posted to write until Write is pressed. The concepts canvas's Make a backlog opens this
// step instead of a sheet of its own.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { findBrowser } from '../../src/server/raster.js';
import { tempDir, write } from '../server/helpers.js';

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

const scenario = (id, name) => ({ id, name, given: ['three check-ins this week'], when: ['I open Today'], then: ['I see three marked days'] });
const items = [
  { title: 'See this week on Today', behavior: 'b', ui: 'u', screens: ['today'], elements: [], scenarios: [scenario('week', 'Open the week'), scenario('empty', 'Empty week')], size: '2 days', waits: [], assumptions: ['Weeks start on Monday.'], notIn: ['Month grid'] },
  { title: 'Look back over a month', behavior: 'b', ui: 'u', screens: [], elements: [], scenarios: [scenario('month', 'Month grid')], size: '1 day', waits: [0], assumptions: [], notIn: [] },
];
const view = (dropped = []) => ({
  route: 'feature', ready: true, why: null, revision: '801d892', category: 'New features',
  proposal: { job: 'j1', n: null, route: 'feature', revision: '801d892', result: { items, screens: [{ id: 'today', title: 'Today' }], note: 'The agent did not split the slice, so these are one item per slice from Scope.' }, dropped, stale: false },
  problems: [[], []], written: [], folder: { path: '/work/habits', linked: true, exists: true, empty: false },
});

test('a proposal lists each item with its scope; Drop folds one and the count follows; nothing is written before Write', { skip }, async (t) => {
  const dir = tempDir(t);
  const js = (file) => new URL(`../../src/web/js/${file}`, import.meta.url).href;
  const imports = { '/core/': new URL('../../src/core/', import.meta.url).href, '/kits/': new URL('../../kits/', import.meta.url).href };
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><output>Waiting</output><div id="center"></div>
      <script type="importmap">${JSON.stringify({ imports })}</script>
      <script>
        const report = (error) => { document.querySelector('output').textContent = JSON.stringify({ error }); };
        addEventListener('error', (event) => report(event.message));
        addEventListener('unhandledrejection', (event) => report(event.reason?.message));
        // The server: GET reads the proposal; edit keeps a drop; every call is noted.
        window.calls = [];
        const items = ${JSON.stringify(items)};
        let dropped = [];
        window.fetch = async (url, init = {}) => {
          const body = init.body ? JSON.parse(init.body) : null;
          window.calls.push([init.method ?? 'GET', String(url).replace(/^.*backlog-items/, ''), body]);
          if (body && 'drop' in body) dropped = body.drop ? [...dropped, body.i] : dropped.filter((i) => i !== body.i);
          return new Response(JSON.stringify((${view.toString()})(dropped)), { status: 200, headers: { 'content-type': 'application/json' } });
        };
      </script>
      <script type="module">
        import { itemList } from ${JSON.stringify(js('backlog/items.js'))};
        const center = document.getElementById('center');
        let list = null;
        list = itemList({ projectId: 'habits', featureId: 'f1', frame: { go() {} }, onChange: () => { if (list?.data) center.replaceChildren(...list.center().flat(3).filter(Boolean)); } });
        const tick = () => new Promise((r) => setTimeout(r, 50));
        const read = () => ({
          cards: [...center.querySelectorAll('.bl-it:not(.gone)')].map((c) => ({ title: c.querySelector('.bl-it-t').textContent, scope: [...c.querySelectorAll('dt')].map((d) => [d.textContent, d.nextElementSibling.textContent]) })),
          gone: [...center.querySelectorAll('.bl-it.gone')].map((c) => c.textContent),
          foot: center.querySelector('.bl-it-foot')?.textContent ?? null,
          note: center.querySelector('.bl-warn[role=status]')?.textContent ?? null,
          focus: document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName,
        });
        await list.load();
        const before = read();
        [...center.querySelectorAll('.bl-it')][1].querySelectorAll('button')[1].focus();
        [...center.querySelectorAll('.bl-it')][1].querySelectorAll('button')[1].click();
        await tick();
        const after = read();
        center.querySelector('.bl-it.gone button').click();
        await tick();
        const undone = read();
        document.querySelector('output').textContent = JSON.stringify({ before, after, undone, calls: window.calls });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=3000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>'));
  assert.equal(result.error, undefined);
  const { before, after, undone, calls } = result;

  assert.deepEqual(before.cards.map((c) => c.title), ['See this week on Today', 'Look back over a month']);
  assert.deepEqual(before.cards[1].scope, [
    ['Assumptions', 'None'], ['Not in this item', 'Nothing named'], ['Size', '1 day'], ['Waits on', 'See this week on Today'],
  ], 'every scope line filled, in plain words, in the order PL-222\'s wireframe reads them');
  assert.deepEqual(before.cards[0].scope[3], ['Waits on', 'Nothing. Works on its own.']);
  assert.match(before.foot, /^2 items to BACKLOG\.md in .*habits.*Write 2 items$/);

  assert.deepEqual(after.cards.map((c) => c.title), ['See this week on Today']);
  assert.deepEqual(after.gone, ['Dropped: Look back over a monthUndo'], 'a dropped item folds to one line with Undo');
  assert.equal(after.focus, 'Undo dropping Look back over a month', 'the keyboard focus goes to Undo, not to the page');
  assert.equal(undone.focus, 'Drop Look back over a month', 'and back to Drop after Undo');
  assert.match(before.note, /one item per slice/, 'a proposal no agent split says so');
  assert.match(after.foot, /Write 1 item$/);
  assert.equal(undone.cards.length, 2, 'Undo brings it back');

  assert.deepEqual(calls.map(([m, u]) => `${m} ${u}`), ['GET ', 'POST /edit', 'POST /edit'], 'nothing is written while the proposal is checked');
  assert.deepEqual(calls[1][2], { job: 'j1', i: 1, drop: true });
});

test('the concepts canvas\'s Make a backlog opens the Backlog step with its concept, with no sheet of its own', () => {
  const code = readFileSync(new URL('../../src/web/js/concepts/backlog.js', import.meta.url), 'utf8').replace(/^\/\/.*$/gm, '');
  assert.match(code, /navigate\(`\/p\/\$\{enc\(projectId\)\}\/f\/\$\{enc\(featureId\)\}\/backlog`\)/);
  assert.match(code, /'backlog', \{ concept: c\.n \}/);
  assert.doesNotMatch(code, /sheet|Write \$\{|\/backlog\/write/i, 'no second confirm surface');
  const step = readFileSync(new URL('../../src/web/js/steps/backlog.js', import.meta.url), 'utf8');
  assert.match(step, /takeJump\('backlog'\)/);
  assert.match(step, /items\.propose\(jumped\.concept\)/, 'the step starts the jumped concept\'s proposal');
});
