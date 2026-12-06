// PL-172: the chooser of a backlog question to link a decision to, in a real browser: one radio group whose arrow keys
// move the pick and the keyboard focus together, round the ends, with only the pick in the Tab order; a file whose
// title is close to the decision's is suggested first and picked, never linked until the person says Link.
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

test('the link chooser moves its pick and the focus with the arrow keys, and suggests a close title first', { skip }, async (t) => {
  const dir = tempDir(t);
  const chooser = new URL('../../src/web/js/decide/link-chooser.js', import.meta.url).href;
  const imports = { '/core/': new URL('../../src/core/', import.meta.url).href, '/kits/': new URL('../../kits/', import.meta.url).href };
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><output>Waiting</output>
      <script type="importmap">${JSON.stringify({ imports })}</script>
      <script>
        const report = (error) => { document.querySelector('output').textContent = JSON.stringify({ error }); };
        addEventListener('error', (event) => report(event.message));
        addEventListener('unhandledrejection', (event) => report(event.reason.message));
      </script>
      <script type="module">
        import { linkChooser } from ${JSON.stringify(chooser)};
        const item = { repo: 'app', id: 'SS-040' };
        const file = (id, title) => ({ item, d: { id, title, question: title + '?' } });
        const choices = [file('D-03', 'What does sharing send'), file('D-04', 'Guidance placement'), file('D-05', 'Read workouts')];
        const c = linkChooser({ title: 'Workout read' }, choices);
        document.body.append(c.el);
        const buttons = [...c.el.querySelectorAll('[role=radio]')];
        const state = () => ({
          picked: c.picked(),
          focused: document.activeElement?.querySelector('b')?.textContent ?? null,
          checked: buttons.filter((b) => b.getAttribute('aria-checked') === 'true').map((b) => b.querySelector('b').textContent),
          tabbable: buttons.filter((b) => b.tabIndex === 0).map((b) => b.querySelector('b').textContent),
        });
        const press = (key) => {
          const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
          (document.activeElement ?? c.el).dispatchEvent(e);
          return e.defaultPrevented;
        };
        const start = { ...state(), order: buttons.map((b) => b.textContent), suggested: c.suggested, group: c.el.getAttribute('role'), label: c.el.getAttribute('aria-label') };
        buttons[0].focus();
        const focusedFirst = state();
        const down = press('ArrowDown') && state();
        const right = press('ArrowRight') && state();
        const wrapDown = press('ArrowDown') && state();
        const up = press('ArrowUp') && state();
        const left = press('ArrowLeft') && state();
        const wrapUp = press('ArrowLeft') && state();
        const other = press('a');
        const after = state();
        buttons[1].click();
        const clicked = state();
        const plain = linkChooser({ title: 'Something else' }, choices);
        document.querySelector('output').textContent = JSON.stringify({ start, focusedFirst, down, right, wrapDown, up, left, wrapUp, other, after, clicked, plain: { suggested: plain.suggested, picked: plain.picked(), tags: plain.el.querySelectorAll('.tag').length } });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=1500',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const raw = stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&');
  const r = JSON.parse(raw);
  assert.equal(r.error, undefined);
  assert.deepEqual([r.start.group, r.start.label], ['radiogroup', 'Open backlog questions']);
  assert.equal(r.start.suggested, 'D-05');
  assert.deepEqual(r.start.order, ['SS-040 D-05Read workoutsSimilar title', 'SS-040 D-03What does sharing send', 'SS-040 D-04Guidance placement'], 'the suggestion first, tagged');
  assert.deepEqual([r.start.picked, r.start.checked, r.start.tabbable], ['D-05', ['SS-040 D-05'], ['SS-040 D-05']], 'picked, but not linked until Link');
  assert.equal(r.focusedFirst.focused, 'SS-040 D-05');
  // Each arrow moves the pick and the focus to the next or previous file, round the ends; only the pick is tabbable.
  const at = (s) => [s.picked, s.focused, s.checked.join(), s.tabbable.join()];
  assert.deepEqual(at(r.down), ['D-03', 'SS-040 D-03', 'SS-040 D-03', 'SS-040 D-03']);
  assert.deepEqual(at(r.right), ['D-04', 'SS-040 D-04', 'SS-040 D-04', 'SS-040 D-04']);
  assert.deepEqual(at(r.wrapDown), ['D-05', 'SS-040 D-05', 'SS-040 D-05', 'SS-040 D-05'], 'round from the last to the first');
  assert.deepEqual(at(r.up), ['D-04', 'SS-040 D-04', 'SS-040 D-04', 'SS-040 D-04'], 'round from the first to the last');
  assert.deepEqual(at(r.left), ['D-03', 'SS-040 D-03', 'SS-040 D-03', 'SS-040 D-03']);
  assert.deepEqual(at(r.wrapUp), ['D-05', 'SS-040 D-05', 'SS-040 D-05', 'SS-040 D-05']);
  assert.equal(r.other, false, 'any other key is left to the page');
  assert.deepEqual(at(r.after), at(r.wrapUp));
  assert.deepEqual(at(r.clicked), ['D-03', 'SS-040 D-03', 'SS-040 D-03', 'SS-040 D-03'], 'a click picks in place and keeps the focus there');
  assert.deepEqual(r.plain, { suggested: null, picked: 'D-03', tags: 0 }, 'nothing close: the files in their order, the first picked');
});

test('Decide links through the chooser only when the person says Link, and says what a link does to a decision chosen here', () => {
  const read = (rel) => fs.readFileSync(new URL(`../../src/web/js/${rel}`, import.meta.url), 'utf8');
  const decide = read('steps/decide.js');
  const linkTo = /async function linkTo\(d\) \{([\s\S]*?)\n    \}/.exec(decide)?.[1] ?? '';
  assert.match(linkTo, /const pick = linkChooser\(d, linkable\(\)\);/);
  assert.match(linkTo, /\{ label: 'Link', primary: true, on: async \(\) => \{ await actions\.linkDecision\(d\.id, pick\.picked\(\)\); linked\.refresh\(\); return true; \} \}/, 'linked on Link only, a refusal stays in the chooser');
  assert.match(linkTo, /becomes a read-only view of this answer/, 'a decision chosen here keeps its answer, and the file shows it');
  assert.match(linkTo, /pick\.suggested \?/, 'a suggestion says to check it is the same question');
  const note = /function recordNote\(d, alert\) \{([\s\S]*?)\n    \}/.exec(decide)?.[1] ?? '';
  assert.match(note, /onclick: \(\) => unlink\(d\) \}, 'Unlink'/, 'a decision Playout answers into a view can be unlinked');
});
