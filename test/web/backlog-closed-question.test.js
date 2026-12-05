// PL-002: a reply being written on a Backlog question stays readable and copyable when someone else settles it.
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

test('a Backlog question settled during drafting keeps the exact draft visible and copyable, closed to replies', { skip }, async (t) => {
  const dir = tempDir(t);
  const pane = new URL('../../src/web/js/backlog/pane.js', import.meta.url).href;
  const reply = new URL('../../src/web/js/reply.js', import.meta.url).href;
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
        import { closedQuestion } from ${JSON.stringify(pane)};
        import { replyComposer } from ${JSON.stringify(reply)};
        let copied = null;
        Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text) => { copied = text; } } });
        const draft = 'Keep weekly, but\\nlet people pick the day.';
        const frame = { projectId: 'habits', featureId: 'reminders' };
        const comment = {
          id: 'c1', on: { kind: 'order', ref: 'o1' }, kind: 'question', author: 'Agent', seat: 'agent',
          text: 'Weekly or daily?', at: '2026-12-03T00:00:00Z', state: 'open', replies: [], versions: [],
          backing: {}, backedBy: {},
        };
        const record = { comments: [comment] };
        const ctx = { frame, actions: {}, s: { view: { record } }, openThread: () => {} };
        const item = { id: 'o1', question: 'Weekly or daily?' };

        // Typing a reply on the open question
        const composer = replyComposer(ctx, 'c1', { wrapper: 'bl-reply-box', field: 'textarea.ta.bl-reply' });
        document.body.append(composer);
        const field = composer.querySelector('textarea');
        field.value = draft;
        field.dispatchEvent(new Event('input'));
        const whileOpen = closedQuestion(item, ctx);

        // A teammate settles it; the next paint has no question on the order
        Object.assign(comment, { state: 'settled', outcome: 'keep', backedBy: { product: 'Pat', engineering: 'Vera' } });
        composer.remove();
        const section = closedQuestion({ id: 'o1', question: null }, ctx);
        document.body.append(section);
        const shown = section.querySelector('textarea');
        section.querySelector('button.btn').click();
        await new Promise((resolve) => setTimeout(resolve, 20));
        const nothingTyped = closedQuestion({ id: 'o1', question: null }, { ...ctx, frame: { projectId: 'habits', featureId: 'other' } });
        document.querySelector('output').textContent = JSON.stringify({
          whileOpen, text: section.textContent, value: shown.value, readOnly: shown.readOnly,
          editable: section.querySelectorAll('textarea:not([readonly])').length,
          replyButton: [...section.querySelectorAll('button')].some((b) => b.textContent === 'Reply'),
          copied, nothingTyped,
        });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=1200',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  assert.equal(result.error, undefined);
  assert.equal(result.whileOpen, null, 'an open question shows its composer, not the closed draft');
  assert.match(result.text, /Weekly or daily\?/);
  assert.match(result.text, /Pat and Vera settled it, so it takes no more replies\./);
  assert.match(result.text, /Unsent reply/);
  assert.equal(result.value, 'Keep weekly, but\nlet people pick the day.');
  assert.equal(result.readOnly, true);
  assert.equal(result.editable, 0);
  assert.equal(result.replyButton, false);
  assert.equal(result.copied, 'Keep weekly, but\nlet people pick the day.');
  assert.equal(result.nothingTyped, null, 'with no draft, a settled question shows nothing');
});
