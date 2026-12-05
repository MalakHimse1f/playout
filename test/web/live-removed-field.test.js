// PL-110: a repaint never takes typed words away. A focused field drawn again gets its words back, matched by id even
// when a row above moved it; a field with nothing to know it by is never taken for another; and the words of a field
// the repaint removed (the question-box answer, a surface's sample text) are shown, with Copy.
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

test('typed words survive a repaint that moves, replaces or removes their field', { skip }, async (t) => {
  const dir = tempDir(t);
  const js = (name) => new URL(`../../src/web/js/${name}.js`, import.meta.url).href;
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8">
      <div id="app"></div>
      <output>Waiting</output>
      <script>
        const report = (error) => { document.querySelector('output').textContent = JSON.stringify({ error }); };
        addEventListener('error', (event) => report(event.message));
        addEventListener('unhandledrejection', (event) => report(event.reason.message));
      </script>
      <script type="module">
        import { keepPlace } from ${JSON.stringify(js('live'))};
        const app = document.getElementById('app');
        const paint = (html) => { app.innerHTML = html; };
        const type = (field, words) => { field.focus(); field.value = words; field.dispatchEvent(new Event('input', { bubbles: true })); };
        const toastText = () => { const t = document.querySelector('.toasts .toast:not(.out)'); return t ? t.textContent : null; };
        const clear = () => { document.querySelector('.toasts')?.replaceChildren(); };
        const out = {};

        // The agent's question box: the answer is half typed when an outside edit removes the box.
        const box = '<div class="dc-q"><p>Which weekdays?</p><textarea class="ta" aria-label="Your answer" placeholder="Your answer"></textarea></div>';
        paint('<h2>Thread</h2>' + box);
        type(app.querySelector('textarea'), 'Only Mondays and');
        keepPlace(() => paint('<h2>Thread, settled</h2>'));
        out.removed = { toast: toastText(), copy: Boolean(document.querySelector('.toasts .toast button')) };
        clear();

        // The same box drawn again: the words go back into it, and no toast.
        paint('<h2>Thread</h2>' + box);
        type(app.querySelector('textarea'), 'Only Tuesdays');
        keepPlace(() => paint('<h2>Thread, again</h2>' + box));
        out.redrawn = { value: app.querySelector('textarea').value, focused: document.activeElement === app.querySelector('textarea'), toast: toastText() };

        // Matched by id: a field added above moves it down a place.
        paint('<div class="f"><textarea class="ta" id="own-d1"></textarea></div>');
        type(app.querySelector('#own-d1'), 'My own words');
        keepPlace(() => paint('<div class="f"><textarea class="ta" id="own-d0"></textarea><textarea class="ta" id="own-d1"></textarea></div>'));
        out.byId = { mine: app.querySelector('#own-d1').value, other: app.querySelector('#own-d0').value, focused: document.activeElement?.id ?? null };
        clear();

        // The settings save bar drawn again while the save note is typed in: it keeps focus, caret and words.
        const bar = (note) => '<div class="sx-card"><label class="hs-basis">Save note (optional)<input class="in" aria-label="Save note" value="' + note + '"></label><button>Save</button></div>';
        paint(bar(''));
        type(app.querySelector('input'), 'Tidy the limits');
        app.querySelector('input').setSelectionRange(5, 5);
        keepPlace(() => paint(bar('Tidy the limits')));
        const note = app.querySelector('input');
        out.bar = { focused: document.activeElement === note, caret: [note.selectionStart, note.selectionEnd], value: note.value };

        // A field with nothing to know it by is never given to the field drawn in its place; its words are shown.
        paint('<div class="cp-text"><input class="in"></div>');
        type(app.querySelector('input'), 'Sample title');
        keepPlace(() => paint('<div class="cp-text"><input class="in"></div>'));
        out.noIdentity = { value: app.querySelector('input').value, toast: toastText() };
        clear();

        // Words the page still shows (an answer just saved) need no toast.
        paint('<textarea class="ta" aria-label="Your answer"></textarea>');
        type(app.querySelector('textarea'), 'Saved words');
        keepPlace(() => paint('<p>“Saved words”</p>'));
        out.stillShown = toastText();

        document.querySelector('output').textContent = JSON.stringify(out);
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu', '--disable-background-networking',
    '--no-first-run', '--window-size=1000,780', '--virtual-time-budget=4000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  assert.equal(result.error, undefined);
  assert.match(result.removed.toast ?? '', /You wrote: “Only Mondays and”/, 'the removed box\'s words are shown');
  assert.equal(result.removed.copy, true, 'with Copy');
  assert.deepEqual(result.redrawn, { value: 'Only Tuesdays', focused: true, toast: null });
  assert.deepEqual(result.byId, { mine: 'My own words', other: '', focused: 'own-d1' });
  assert.deepEqual(result.bar, { focused: true, caret: [5, 5], value: 'Tidy the limits' });
  assert.equal(result.noIdentity.value, '', 'the new field is left as it is');
  assert.match(result.noIdentity.toast ?? '', /You wrote: “Sample title”/);
  assert.equal(result.stillShown, null);
});

test('fields the settings page draws again inside keepPlace have a name to be found by', () => {
  const read = (rel) => fs.readFileSync(new URL(`../../src/web/js/${rel}`, import.meta.url), 'utf8');
  assert.match(read('settings/page.js'), /h\('input\.in', \{ value: d\.note, attrs: \{ 'aria-label': 'Save note' \}/);
  assert.match(read('settings/history.js'), /h\(`textarea\.ta\$\{missing \? '\.sx-block' : ''\}`, \{ rows: 3, value: restore\.basis, attrs: \{ 'aria-label': 'Basis for the limit'/);
});
