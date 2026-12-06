// PL-138: a report about a token line of the accepted visual direction is shown on its order as a Visual direction
// line that a person takes to the Visual step, and the Visual step shows it beside the accepted direction. A line the
// order writes from elsewhere is shown under its section, to keep with a reason.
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

test('a token line report goes to the Visual step and is shown there', { skip }, async (t) => {
  const dir = tempDir(t);
  const reports = new URL('../../src/web/js/backlog/reports.js', import.meta.url).href;
  const apiJs = new URL('../../src/web/js/api.js', import.meta.url).href;
  const imports = { '/core/': new URL('../../src/core/', import.meta.url).href, '/kits/': new URL('../../kits/', import.meta.url).href };
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><output>Waiting</output><main></main><aside></aside>
      <script type="importmap">${JSON.stringify({ imports })}</script>
      <script>
        const report = (error) => { document.querySelector('output').textContent = JSON.stringify({ error }); };
        addEventListener('error', (event) => report(event.message));
        addEventListener('unhandledrejection', (event) => report(event.reason.message));
      </script>
      <script type="module">
        import { reportSection, visualReports } from ${JSON.stringify(reports)};
        import { api } from ${JSON.stringify(apiJs)};
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        const token = { id: 'r1', order: 'o1', line: 'Color: accent #2f6b4f', happened: 'The accent fails contrast.', by: 'Codex', written: '2026-12-05T08:00:00Z', stale: false, outcome: null,
          at: { kind: 'visual', field: 'visual', section: 'Visual direction', text: 'Color: background #faf7f2, accent #2f6b4f', how: 'visual', label: 'Visual direction' } };
        const intro = { id: 'r2', order: 'o1', line: 'Build this in Habits, and nothing else.', happened: 'Wrong app.', by: 'Codex', written: '2026-12-05T07:00:00Z', stale: false, outcome: null,
          at: { kind: 'text', field: 'text', section: 'Work order', text: 'Build this in Habits, and nothing else.', how: 'none', label: 'Work order' } };
        api.reports = { list: async () => ({ reports: [token, intro], versions: [] }), act: async () => ({}) };
        const main = document.querySelector('main');
        const aside = document.querySelector('aside');
        const went = [];
        const item = { id: 'o1', key: 'O1', order: { title: 'Streaks' } };
        const ctx = { s: { project: { id: 'habits' }, view: { record: { id: 'streaks', updated: 'u1' } }, me: { name: 'Lane', seat: 'product' }, feature: { revision: 'rev1' } }, go: (to) => went.push(to) };
        ctx.repaint = () => { main.replaceChildren(reportSection(item, ctx) ?? ''); aside.replaceChildren(visualReports(ctx) ?? ''); };
        ctx.repaint();
        await wait(50);
        ctx.repaint();
        const cards = [...main.querySelectorAll('.rp-card')];
        const buttons = (card) => [...card.querySelectorAll('button')].map((b) => b.textContent);
        const tokenCard = cards.find((c) => c.dataset.report === 'r1');
        const introCard = cards.find((c) => c.dataset.report === 'r2');
        const tokenButtons = buttons(tokenCard);
        [...tokenCard.querySelectorAll('button')].find((b) => b.textContent === 'Open the Visual step')?.click();
        const side = aside.querySelectorAll('.rp-card');
        const result = {
          order: main.textContent, tokenText: tokenCard.textContent, tokenButtons, introText: introCard.textContent, introButtons: buttons(introCard), went,
          side: aside.textContent, sideCards: side.length, sideButtons: side.length ? buttons(side[0]) : [],
        };
        // Handed off: the direction is frozen (PL-086), so neither card says to accept another one now.
        const frozen = { ...ctx, s: { ...ctx.s, view: { record: { ...ctx.s.view.record, handoff: { by: 'Lane', at: '2026-12-04T08:00:00Z' } } } } };
        frozen.repaint = () => {};
        main.replaceChildren(reportSection(item, frozen) ?? '');
        aside.replaceChildren(visualReports(frozen) ?? '');
        result.frozenOrder = main.querySelector('[data-report="r1"]').textContent;
        result.frozenSide = aside.textContent;
        document.querySelector('output').textContent = JSON.stringify(result);
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=3000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  assert.equal(result.error, undefined);
  assert.match(result.order, /2 lines are reported/);
  assert.match(result.tokenText, /Visual direction.*Color: background #faf7f2, accent #2f6b4f/, 'the card quotes the line it matched');
  assert.doesNotMatch(result.tokenText, /Not found/);
  assert.match(result.tokenText, /Product changes the visual direction in the Visual step\./);
  assert.deepEqual(result.tokenButtons, ['Keep the line', 'Open the Visual step']);
  assert.deepEqual(result.went, ['visual']);
  assert.match(result.introText, /Work order.*Build this in Habits/);
  assert.match(result.introText, /Change it where it comes from/);
  assert.deepEqual(result.introButtons, ['Keep the line'], 'nothing to take it to');
  assert.equal(result.sideCards, 1, 'the Visual step shows only the token line report');
  assert.match(result.side, /A token line is reported/);
  assert.match(result.side, /The accent fails contrast\./);
  assert.match(result.side, /Accept another direction here, or keep the line with a reason\./);
  assert.deepEqual(result.sideButtons, ['Keep the line'], 'no button back to the step it is already in');
  assert.doesNotMatch(result.frozenSide, /Accept another direction here/, 'a handed-off slice cannot accept another direction');
  assert.match(result.frozenSide, /This slice is handed off, so its visual direction is frozen\. Keep the line with a reason, or accept another direction in the next slice\./);
  assert.doesNotMatch(result.frozenOrder, /Product changes the visual direction in the Visual step/);
  assert.match(result.frozenOrder, /This slice is handed off, so its visual direction is frozen\./);
});
