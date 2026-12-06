// PL-163: words a person typed are never lost to a refresh. A short answer ("Yes", "Mon") in a removed field is kept
// even when the page shows those letters elsewhere; the kept words stay until dismissed, beside later toasts; a field
// typed in and left gets its words back when it is drawn again; a field sent with Enter is not filled again; and a
// repaint waits for a word an input method is composing.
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

test('typed words are kept through every kind of refresh', { skip }, async (t) => {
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
        import { toast } from ${JSON.stringify(js('ui'))};
        const app = document.getElementById('app');
        const wait = (ms) => new Promise((done) => setTimeout(done, ms));
        const paint = (html) => { app.innerHTML = html; };
        const type = (field, words) => { field.focus(); field.value = words; field.dispatchEvent(new Event('input', { bubbles: true })); };
        const kept = () => document.querySelector('.toasts .toast.keep:not(.out)');
        const dismiss = async () => { [...(kept()?.querySelectorAll('button') ?? [])].find((b) => b.textContent === 'Dismiss')?.click(); await wait(500); };
        const out = {};

        // "Yes" typed in the question box; the page also says "Yes" and "Yesterday" elsewhere. A refresh removes the box.
        const ask = '<p>Remind on weekdays? Yes or no. Yesterday it was off.</p>';
        paint(ask + '<div class="dc-q"><textarea class="ta" aria-label="Your answer"></textarea></div>');
        type(app.querySelector('textarea'), 'Yes');
        keepPlace(() => paint(ask + '<p>Settled elsewhere.</p>'));
        out.yes = kept()?.querySelector('span').textContent ?? null;

        // "Mon" on a page that says "Monday": gathered in the same toast.
        paint('<p>Starts Monday.</p><input class="in" aria-label="Day">');
        type(app.querySelector('input'), 'Mon');
        keepPlace(() => paint('<p>Starts Monday.</p>'));
        out.mon = kept()?.querySelector('span').textContent ?? null;
        out.keptCount = document.querySelectorAll('.toasts .toast.keep').length;

        // A later toast shows beside it, and it is still there long after 14 seconds.
        toast('Saved.');
        out.besideLater = { kept: Boolean(kept()), later: [...document.querySelectorAll('.toasts .toast:not(.keep)')].map((el) => el.textContent) };
        await wait(20_000);
        out.after20s = { kept: Boolean(kept()), buttons: [...(kept()?.querySelectorAll('button') ?? [])].map((b) => b.textContent) };
        await dismiss();
        out.dismissed = kept();

        // A surface's sample text: Title typed in and left for Value; the refresh draws both again from the record.
        const inspector = (title, value) => '<div class="cp-text"><b>Sample text</b><input class="in" aria-label="Title text" placeholder="Title" value="' + title + '"><input class="in" aria-label="Value text" placeholder="Value" value="' + value + '"></div>';
        paint(inspector('Old title', 'Old value'));
        type(app.querySelector('[aria-label="Title text"]'), 'My title');
        type(app.querySelector('[aria-label="Value text"]'), 'My value');
        keepPlace(() => paint('<p>Measured again</p>' + inspector('Old title', 'Old value')));
        out.left = { title: app.querySelector('[aria-label="Title text"]').value, value: app.querySelector('[aria-label="Value text"]').value, focused: document.activeElement?.getAttribute('aria-label'), toast: kept() };

        // The refresh then removes the inspector: both fields' words are kept, the one left too.
        keepPlace(() => paint('<p>No frame picked</p>'));
        out.bothRemoved = kept()?.querySelector('span').textContent ?? null;
        await dismiss();

        // Words saved (drawn again exactly) belong to the record: a later outside change to it shows as it is.
        paint(inspector('', ''));
        type(app.querySelector('[aria-label="Title text"]'), 'Saved title');
        document.activeElement.blur();
        keepPlace(() => paint(inspector('Saved title', '')));
        keepPlace(() => paint(inspector('Their title', '')));
        out.savedThenChanged = app.querySelector('[aria-label="Title text"]').value;

        // A note sent with Enter: the save's repaint shows it in the thread and draws the field empty. It stays empty.
        const thread = (items) => '<ol class="thread">' + items.map((i) => '<li>' + i + '</li>').join('') + '</ol><input class="in" aria-label="Note">';
        paint(thread(['Yes']));
        const note = app.querySelector('[aria-label="Note"]');
        note.addEventListener('keydown', (e) => { if (e.key === 'Enter') keepPlace(() => paint(thread(['Yes', 'Yes']))); });
        type(note, 'Yes');
        note.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        out.sent = { value: app.querySelector('[aria-label="Note"]').value, toast: kept() };

        // A word being composed with an input method: the repaint waits for it, then lands.
        paint('<input class="in" aria-label="Reply">');
        const reply = app.querySelector('input');
        reply.focus();
        reply.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
        let landed = false;
        keepPlace(() => { landed = true; paint('<h2>Backlog</h2><input class="in" aria-label="Reply">'); });
        out.composing = landed;
        reply.value = '日本';
        reply.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '日本' }));
        await wait(50);
        out.afterWord = { landed, value: app.querySelector('input').value, heading: app.querySelector('h2')?.textContent ?? null };

        document.querySelector('output').textContent = JSON.stringify(out);
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu', '--disable-background-networking',
    '--no-first-run', '--window-size=1000,780', '--virtual-time-budget=60000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 60_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  assert.equal(result.error, undefined);
  assert.match(result.yes ?? '', /You wrote: “Yes”/, 'a short answer is kept though the page says "Yes" elsewhere');
  assert.match(result.mon ?? '', /You wrote: “Yes” “Mon”/, '"Mon" is kept though the page says "Monday", in the same toast');
  assert.equal(result.keptCount, 1);
  assert.deepEqual(result.besideLater, { kept: true, later: ['Saved.'] }, 'a later toast does not replace it');
  assert.deepEqual(result.after20s, { kept: true, buttons: ['Copy', 'Dismiss'] }, 'it stays past 14 seconds, until dismissed');
  assert.equal(result.dismissed, null, 'Dismiss closes it');
  assert.deepEqual(result.left, { title: 'My title', value: 'My value', focused: 'Value text', toast: null }, 'the field left keeps its words too');
  assert.match(result.bothRemoved ?? '', /The fields you were typing in closed.*“My value” “My title”/);
  assert.equal(result.savedThenChanged, 'Their title', 'words drawn again exactly were saved; a later change is not covered');
  assert.deepEqual(result.sent, { value: '', toast: null }, 'a field sent with Enter is not filled again');
  assert.equal(result.composing, false, 'the repaint waits for the word being composed');
  assert.deepEqual(result.afterWord, { landed: true, value: '日本', heading: 'Backlog' }, 'then lands, with the word kept');
});

test('the decision canvas and the backlog repaint go through live.js for focus, caret and words', () => {
  const read = (rel) => fs.readFileSync(new URL(`../../src/web/js/${rel}`, import.meta.url), 'utf8');
  const decide = read('steps/decide.js');
  const canvas = /function paintCanvas\(m, force\) \{([\s\S]*?)\n    \}\n/.exec(decide)?.[1] ?? '';
  assert.match(canvas, /keepWords\(build\)/, 'the same decision drawn again keeps words, focus and caret through keepWords');
  assert.doesNotMatch(canvas, /setSelectionRange|selectionStart/, 'no caret restore of its own');
  const refresh = /async refreshBacklog\(repo\) \{([\s\S]*?)\n  \},/.exec(read('state.js'))?.[1] ?? '';
  assert.match(refresh, /keepPlace\(/, 'the backlog repaint goes through keepPlace, which waits for a word being composed');
});
