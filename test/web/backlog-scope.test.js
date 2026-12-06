// PL-222: on the Backlog item list, a card's Assumptions line says how many and how they stand, opens to each with its
// owner and disposition, and the owner of the step sets one to Needs a decision or back to Accept as default. A card
// held by one says Needs decision and the footer says how many items will be held. Each card names the spec revision
// it was proposed from, linked to the spec as it was then.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { findBrowser } from '../../src/server/raster.js';
import { tempDir, write } from '../server/helpers.js';

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

const scenario = (name) => ({ name, given: ['three check-ins this week'], when: ['I open Streak'], then: ['three days are marked'] });
const items = [
  { title: 'Open Streak and see this week', behavior: 'b', ui: 'u', screens: ['streak'], elements: [], scenarios: [scenario('See the week')], size: '2 points', waits: [],
    assumptions: [{ id: 'A1', text: 'Show today and six prior local calendar days', owner: 'Lane', disposition: 'default', note: "autopilot's answer" }], notIn: ['Accounts', 'Sync', 'Notifications', 'Editing past days'] },
  { title: 'Undo a check-in', behavior: 'b', ui: 'u', screens: [], elements: [], scenarios: [scenario('Undo')], size: '1 point', waits: [0],
    assumptions: [{ id: 'A2', text: 'Undo is allowed only on the same day', owner: 'Lane', disposition: 'default' }], notIn: ['Accounts', 'Sync', 'Notifications'] },
];

test('a card\'s assumptions open with owner and disposition; Needs a decision holds the card and the footer counts it', { skip }, async (t) => {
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
        window.calls = [];
        const items = ${JSON.stringify(items)};
        // The server keeps a disposition as editItem does, and counts the held items.
        window.fetch = async (url, init = {}) => {
          const body = init.body ? JSON.parse(init.body) : null;
          window.calls.push([init.method ?? 'GET', String(url).replace(/^.*backlog-items/, ''), body]);
          const d = body?.item?.disposition;
          if (d) items[body.i].assumptions[d.at] = { ...items[body.i].assumptions[d.at], disposition: d.to };
          const held = items.filter((x) => x.assumptions.some((a) => a.disposition === 'decision')).length;
          return new Response(JSON.stringify({
            route: 'concept', ready: true, why: null, revision: '7f3a2c1', category: 'New features', concepts: [{ n: 1, name: 'Daily streak', spec: true }],
            proposal: { job: 'j1', n: 1, route: 'concept', revision: '7f3a2c1', spec: '.playout/features/f1/autopilot/concepts/1/spec.md', held,
              result: { name: 'Daily streak', items, screens: [{ id: 'streak', title: 'Streak' }] }, dropped: [], stale: false },
            problems: [[], []], written: [], folder: { path: '/work/streaks', linked: true, exists: true, empty: false },
          }), { status: 200, headers: { 'content-type': 'application/json' } });
        };
      </script>
      <script type="module">
        import { itemList } from ${JSON.stringify(js('backlog/items.js'))};
        const center = document.getElementById('center');
        let list = null;
        list = itemList({ projectId: 'streaks', featureId: 'f1', frame: { go() {} }, onChange: () => { if (list?.data) center.replaceChildren(...list.center().flat(3).filter(Boolean)); } });
        const tick = () => new Promise((r) => setTimeout(r, 50));
        const card = (i) => center.querySelectorAll('.bl-it')[i];
        const read = () => ({
          cards: [...center.querySelectorAll('.bl-it')].map((c) => ({
            tags: [...c.querySelectorAll('.bl-it-h .tag')].map((x) => x.textContent),
            assumptions: c.querySelector('dt + dd')?.textContent,
            rows: [...c.querySelectorAll('.bl-as-a')].map((a) => [a.querySelector('.bl-as-t').textContent, a.querySelector('button')?.textContent]),
            names: [...c.querySelectorAll('.bl-as-a button')].map((b) => b.getAttribute('aria-label')),
            rev: c.querySelector('.bl-it-rev')?.textContent, href: c.querySelector('.bl-it-rev a')?.getAttribute('href'),
          })),
          foot: center.querySelector('.bl-it-foot')?.textContent ?? null,
        });
        await list.load();
        const before = read();
        card(1).querySelector('[data-k="assumptions-1"]').click();
        await tick();
        const opened = read();
        card(1).querySelector('[data-k="disposition-1-0"]').click();
        await tick();
        const held = read();
        document.querySelector('output').textContent = JSON.stringify({ before, opened, held, calls: window.calls });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=3000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&#39;', "'"));
  assert.equal(result.error, undefined);
  const { before, opened, held, calls } = result;

  assert.deepEqual(before.cards.map((c) => c.tags), [['Proposed'], ['Proposed']]);
  assert.equal(before.cards[0].assumptions, '1, accepted as default (owner: Lane)');
  assert.deepEqual(before.cards[1].rows, [], 'closed until opened');
  assert.equal(before.cards[0].rev, 'From spec revision 7f3a2c1 · .playout/features/f1/autopilot/concepts/1/spec.md');
  assert.match(before.cards[0].href, /\/api\/projects\/streaks\/features\/f1\/backlog-items\/spec\?job=j1$/);
  assert.match(before.foot, /^2 items to BACKLOG\.md in .*streaks.*\.CancelWrite 2 items$/);

  assert.deepEqual(opened.cards[1].rows, [['Undo is allowed only on the same dayOwner: Lane · Accepted as the default', 'Needs a decision']]);
  assert.deepEqual(calls.at(-1), ['POST', '/edit', { job: 'j1', i: 1, item: { disposition: { at: 0, to: 'decision' } } }]);
  assert.deepEqual(held.cards[1].tags, ['Needs decision']);
  assert.equal(held.cards[1].assumptions.startsWith('1 needs a decision (owner: Lane)'), true);
  assert.deepEqual(held.cards[1].rows, [['Undo is allowed only on the same dayOwner: Lane · Needs a decision', 'Accept as default']]);
  assert.match(held.foot, /1 will be held as Needs decision\.CancelWrite 2 items$/);
  // A screen reader hears which assumption a button sets, not a bare "Needs a decision" among several.
  assert.deepEqual(opened.cards[1].names, ['Needs a decision: Undo is allowed only on the same day']);
  assert.deepEqual(held.cards[1].names, ['Accept as default: Undo is allowed only on the same day']);
});
