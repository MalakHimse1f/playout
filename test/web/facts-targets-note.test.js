// PL-117: the Platforms fact card says when the feature's own devices keep its answer from changing them.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { findBrowser } from '../../src/server/raster.js';
import { tempDir, write } from '../server/helpers.js';

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

test('what the targets set notes a facts answer the feature\'s own devices override', { skip }, async (t) => {
  const dir = tempDir(t);
  const imports = {
    '/core/': new URL('../../src/core/', import.meta.url).href,
    '/kits/': new URL('../../kits/', import.meta.url).href,
  };
  const picker = new URL('../../src/web/js/targets/picker.js', import.meta.url).href;
  const project = fs.readFileSync(new URL('../core/fixtures/habit-project.json', import.meta.url), 'utf8');
  const record = JSON.parse(fs.readFileSync(new URL('../core/fixtures/habit-record.json', import.meta.url), 'utf8'));
  record.facts.platforms.answer = 'iphone';
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><output>Waiting</output>
      <script type="importmap">${JSON.stringify({ imports })}</script>
      <script>addEventListener('error', (e) => { document.querySelector('output').textContent = JSON.stringify({ error: e.message }); });</script>
      <script type="module">
        import { factTargetEffects } from ${JSON.stringify(picker)};
        const project = ${project};
        const record = ${JSON.stringify(record)};
        const out = {
          own: factTargetEffects({ ...record, targets: ['iphone', 'duo'] }, project, 'platforms'),
          answer: factTargetEffects(record, project, 'platforms'),
        };
        document.querySelector('output').textContent = JSON.stringify(out);
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=2000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&amp;', '&'));
  assert.equal(result.error, undefined);
  assert.ok(result.own.includes('The answer “iPhone first” did not change this feature\'s devices. The devices picked for this feature win.'), result.own.join(' | '));
  assert.ok(!result.answer.some((line) => line.startsWith('The answer')), 'an answer that applies needs no note');
  assert.ok(result.answer.includes('Left out of this feature: iPhone Duo.'));
});
