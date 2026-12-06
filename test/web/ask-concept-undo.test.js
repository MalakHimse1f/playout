// PL-202: Undo for a concept change does not go with its toast. Opened on a concept after the toast has gone, Ask's
// entry for the change offers Undo while the server says that change is still the latest (each concept's `undo` in
// GET …/concepts, handed to concepts/undo.js as the canvas does); an older change's entry does not; Undo names the
// change's job; a latest change this visit did not make has an entry with Undo; the log's heading fits changes too.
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

test('after the toast has gone, the change\'s entry in Ask offers Undo until another change lands', { skip }, async (t) => {
  const dir = tempDir(t);
  const record = JSON.parse(readFileSync(new URL('../core/fixtures/habit-record.json', import.meta.url)));
  const js = (name) => new URL(`../../src/web/js/${name}.js`, import.meta.url).href;
  const imports = { '/core/': new URL('../../src/core/', import.meta.url).href, '/kits/': new URL('../../kits/', import.meta.url).href };
  const runway = { kind: 'concept', ref: '1', label: 'Runway' };
  // This visit's Ask entries: two changes to Runway, the older first, both landed; the toasts are long gone.
  const thread = [
    { q: 'make today\'s balance bigger', about: runway, at: 1000, state: 'done', change: true, job: 'aaa111', result: { n: 1, revision: 2, els: [] } },
    { q: 'make the title bigger', about: runway, at: 2000, state: 'done', change: true, job: 'bbb222', result: { n: 1, revision: 3, els: [] } },
  ];
  // GET …/concepts as the server answers it: Runway's Undo puts back the later change; Daybook's was made in another tab.
  const concepts = [
    { n: 1, name: 'Runway', undo: { job: 'bbb222', change: 'make the title bigger', at: '2026-12-05T10:02:00Z' } },
    { n: 2, name: 'Daybook', undo: { job: 'ccc333', change: 'add a weekly view', at: '2026-12-05T10:05:00Z' } },
    { n: 3, name: 'What-if', undo: null },
  ];
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><output>Waiting</output>
      <script type="importmap">${JSON.stringify({ imports })}</script>
      <script>
        const report = (error) => { document.querySelector('output').textContent = JSON.stringify({ error }); };
        addEventListener('error', (event) => report(event.message));
        addEventListener('unhandledrejection', (event) => report(event.reason?.message ?? String(event.reason)));
        window.EventSource = class { addEventListener() {} close() {} };
        window.sent = [];
        const reply = (data, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(data), headers: new Headers({ 'content-type': 'application/json' }) });
        window.fetch = async (url, options = {}) => {
          const method = options.method ?? 'GET';
          if (method !== 'GET') sent.push({ method, url, body: options.body ? JSON.parse(options.body) : null });
          if (url === '/api/projects/p') return reply({ name: 'Money', settings: {} });
          if (url === '/api/projects/p/features/f') return reply({ record: ${JSON.stringify(record)}, jobs: [] });
          if (url.endsWith('/concepts/1/undo')) return reply({ n: 1, revision: 2 });
          return reply({});
        };
        sessionStorage.setItem('playout.ask.p/f', ${JSON.stringify(JSON.stringify(thread))});
      </script>
      <script type="module">
        import { actions } from ${JSON.stringify(js('state'))};
        import { askAbout } from ${JSON.stringify(js('ask'))};
        import * as undo from ${JSON.stringify(js('concepts/undo'))};
        const { noteConcepts } = undo;
        const shown = (n) => (undo.undoShown ? undo.undoShown('p', 'f', n) : 'no undoShown');
        const settle = () => new Promise((resolve) => { setTimeout(resolve, 100); });
        const panel = () => [...document.querySelectorAll('aside.ak')].find((el) => !el.classList.contains('out'));
        const look = () => {
          const log = panel().querySelector('.ak-log');
          return {
            heading: log.querySelector('.ak-lh')?.textContent ?? null,
            entries: [...log.querySelectorAll('.ak-e')].map((e) => ({ q: e.querySelector('h3').textContent, said: e.querySelector('.ak-changed')?.textContent.trim() ?? null, buttons: [...e.querySelectorAll('button')].map((b) => b.textContent) })),
            folded: [...log.querySelectorAll('.ak-fold')].map((b) => b.textContent),
          };
        };
        await actions.openFeature('p', 'f');
        noteConcepts('p', 'f', ${JSON.stringify(concepts)});
        const result = {};
        askAbout(${JSON.stringify(runway)});
        await settle();
        result.opened = look();
        result.shownOpened = shown(1);
        panel().querySelector('.ak-fold').click();
        await settle();
        result.unfolded = look();
        const undoButton = [...panel().querySelectorAll('.ak-e button')].find((b) => b.textContent === 'Undo');
        undoButton.focus();
        undoButton.click();
        result.pending = { disabled: undoButton.disabled, busy: undoButton.getAttribute('aria-disabled'), focused: document.activeElement === undoButton };
        undoButton.click(); // pressed again while the first is on its way
        await settle();
        result.undone = look();
        result.shownUndone = shown(1);
        result.focusAfterUndo = document.activeElement === document.body ? 'body' : panel().contains(document.activeElement) ? 'panel' : document.activeElement.tagName;
        result.sent = sent;
        askAbout({ kind: 'concept', ref: '2', label: 'Daybook' });
        await settle();
        result.elsewhere = look();
        result.shownElsewhere = [shown(1), shown(2)];
        askAbout({ kind: 'concept', ref: '3', label: 'What-if' });
        await settle();
        result.none = look();
        result.shownNone = [shown(2), shown(3)];
        askAbout({ kind: 'concept', ref: '2', label: 'Daybook' });
        await settle();
        panel().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await settle();
        result.shownClosed = shown(2);
        document.querySelector('output').textContent = JSON.stringify(result);
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=5000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 60_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&').replaceAll('&#39;', '\''));
  assert.equal(result.error, undefined);

  // Scenario: Undo after the toast.
  assert.equal(result.opened.heading, 'Changes and questions (2)', 'the heading fits changes as well as questions');
  assert.deepEqual(result.opened.entries, [{ q: 'make the title bigger', said: 'Runway is updated on the canvas.Undo', buttons: ['Undo'] }], 'the latest change\'s entry offers Undo');
  assert.equal(result.opened.folded.length, 1);
  assert.match(result.opened.folded[0], /make today's balance bigger.*Changed/);
  assert.deepEqual(result.unfolded.entries[1], { q: 'make today\'s balance bigger', said: 'Runway is updated on the canvas.', buttons: [] }, 'a change another one replaced has no Undo');

  assert.deepEqual(result.sent, [{ method: 'POST', url: '/api/projects/p/features/f/concepts/1/undo', body: { job: 'bbb222' } }], 'Undo names the change it undoes');
  assert.deepEqual(result.undone.entries.map((e) => e.buttons), [[], []], 'no Undo once it is undone');
  assert.equal(result.undone.entries[0].said, 'Undone. Runway is back as it was.');

  assert.deepEqual(result.elsewhere.entries, [{ q: 'add a weekly view', said: 'Daybook is updated on the canvas.Undo', buttons: ['Undo'] }], 'a latest change made in another tab has its entry and Undo');
  assert.equal(result.elsewhere.heading, 'Changes and questions');
  assert.deepEqual(result.none, { heading: null, entries: [], folded: [] }, 'nothing to undo, no entry');

  // Undo pressed from the keyboard: focus stays in Ask rather than falling to the page.
  // (A disabled button drops focus to the page once Chrome next draws it, so a pressed Undo is marked busy instead.)
  assert.deepEqual(result.pending, { disabled: false, busy: 'true', focused: true }, 'a pressed Undo keeps focus while it is on its way');
  assert.equal(result.focusAfterUndo, 'panel', 'focus stays in Ask after Undo');
  // One Undo on screen: the toast leaves Undo to Ask while Ask shows that concept's Undo.
  assert.equal(result.shownOpened, true, 'Ask says it shows the Undo of Runway');
  assert.equal(result.shownUndone, false, 'not once it is undone');
  assert.deepEqual(result.shownElsewhere, [false, true]);
  assert.deepEqual(result.shownNone, [false, false]);
  assert.equal(result.shownClosed, false, 'nor once Ask is closed');
});

test('the toast and Ask offer one Undo: from the same source, through the same call', () => {
  const read = (name) => readFileSync(new URL(`../../src/web/js/${name}.js`, import.meta.url), 'utf8');
  const canvas = read('concepts/canvas');
  assert.match(canvas, /canUndo\(projectId, featureId, n, change\.id\) && !undoShown\(projectId, featureId, n\) \? \{ action: \{ label: 'Undo', on: \(\) => undoChange\(projectId, featureId, n, change\.id, name\) \}/, 'the toast offers Undo only while the server says it can, and Ask does not already show it');
  assert.equal((canvas.match(/noteConcepts\(projectId, featureId, reply\.concepts\)/g) ?? []).length, 3, 'every read of the concepts tells the one source');
  for (const name of ['concepts/canvas', 'ask']) assert.doesNotMatch(read(name), /\/undo`/, `${name} posts no Undo of its own`);
});
