// An option's details in Decide put what exists today beside what choosing it would change,
// with the file it was read from, or what is unknown when nothing was read.

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { findBrowser } from '../../src/server/raster.js';
import { tempDir, write } from '../server/helpers.js';

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

const core = new URL('../../src/core/', import.meta.url).href;
const hook = `export const resolve = (spec, context, next) => next(spec.startsWith('/core/') ? ${JSON.stringify(core)} + spec.slice(6) : spec, context);`;
register(`data:text/javascript,${encodeURIComponent(hook)}`);
if (!globalThis.document) globalThis.document = { addEventListener() {}, removeEventListener() {}, querySelector: () => null };

const { NO_CODE_SOURCE, todayAndChange } = await import('../../src/web/js/decide/words.js');

test('one option points to its code evidence and the other states what is unknown', () => {
  const read = todayAndChange({ today: 'A morning reminder.', today_ref: 'Sources/Reminders.swift', change: 'Adds an evening time.' });
  assert.deepEqual(read, { today: 'A morning reminder.', source: 'Sources/Reminders.swift', gap: null, change: 'Adds an evening time.' });
  const unread = todayAndChange({ today: 'Unknown whether reminders exist.', change: 'Adds a reminder at a chosen time.' });
  assert.equal(unread.source, null);
  assert.equal(unread.gap, NO_CODE_SOURCE);
  assert.equal(unread.today, 'Unknown whether reminders exist.');
});

test('own words and options written before today was asked show no such section', () => {
  assert.equal(todayAndChange({ own: true, today: 'x', change: 'y' }), null);
  assert.equal(todayAndChange({ then: 'A list.' }), null);
});

test('option details render Exists today with its code source, or the gap when no file was read', { skip }, async (t) => {
  const dir = tempDir(t);
  const decide = new URL('../../src/web/js/decide/words.js', import.meta.url).href;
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
        import { todaySection } from ${JSON.stringify(decide)};
        const text = (o) => todaySection(o)?.textContent ?? null;
        const read = todaySection({ today: 'A morning reminder.', today_ref: 'Sources/Reminders.swift', change: 'Adds an evening time.' });
        document.querySelector('output').textContent = JSON.stringify({
          read: read.textContent, code: read.querySelector('.src code')?.textContent,
          unread: text({ today: 'Unknown whether reminders exist.', change: 'Adds a reminder.' }),
          older: text({ then: 'A list.' }),
        });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=1200',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const out = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"') ?? '{}');
  assert.equal(out.error, undefined);
  assert.match(out.read, /^Exists todayA morning reminder\./);
  assert.match(out.read, /Would changeAdds an evening time\./);
  assert.equal(out.code, 'Sources/Reminders.swift');
  assert.ok(!out.read.includes(NO_CODE_SOURCE));
  assert.match(out.unread, /Exists todayUnknown whether reminders exist\./);
  assert.ok(out.unread.includes(NO_CODE_SOURCE));
  assert.equal(out.older, null);
});
