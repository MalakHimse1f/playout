// PL-180: confirming a fact glides the facts list to the next open fact, and is instant with reduced motion.

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { findBrowser } from '../../src/server/raster.js';

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

const ui = new URL('../../src/web/js/ui.js', import.meta.url).href;

// Three facts: the first is the open card, then it is confirmed and the list is rebuilt with the second as the card.
const page = `<!doctype html><meta charset="utf-8">
<style>li { height: 60px; margin: 0 0 10px; } li.card { height: 300px; }</style>
<ol id="list"></ol><output></output>
<script type="module">
  import { flip } from ${JSON.stringify(ui)};
  const list = document.getElementById('list');
  const build = (open) => list.replaceChildren(...['a', 'b', 'c'].map((id) => {
    const li = document.createElement('li');
    li.dataset.fact = id;
    if (id === open) li.className = 'card';
    return li;
  }));
  build('a');
  const parts = () => list.querySelectorAll('li');
  flip(parts(), () => build('b'), { key: (el) => el.dataset.fact, now: parts });
  const anims = document.getAnimations();
  const b = list.children[1].getAnimations()[0];
  const from = b ? b.effect.getKeyframes()[0].transform : 'none';
  document.querySelector('output').textContent = [anims.length, from, b?.effect.getTiming().duration ?? 0].join('|');
</script>`;

async function run(t, flags = []) {
  const dir = await mkdtemp(path.join(tmpdir(), 'playout-fact-glide-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const file = path.join(dir, 'page.html');
  await writeFile(file, page);
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=1500', ...flags,
    `--user-data-dir=${path.join(dir, 'profile')}`, pathToFileURL(file).href,
  ], { timeout: 30000 });
  return stdout.match(/<output>([^<]*)<\/output>/)?.[1] ?? '';
}

test('a rebuilt facts list glides each fact, matched by key, from where it was', { skip }, async (t) => {
  // b was a row under the 300px card at 310; it is now the card under a 60px row at 70: it starts 240px lower.
  // a and c keep their places.
  assert.equal(await run(t), '1|translate(0px, 240px)|800');
});

test('with reduced motion the rebuilt facts list is shown at once', { skip }, async (t) => {
  assert.equal(await run(t, ['--force-prefers-reduced-motion']), '0|none|0');
});

test('confirming, keeping or deferring a fact goes through the one glide to the next open fact', async () => {
  const src = await readFile(new URL('../../src/web/js/steps/decide.js', import.meta.url), 'utf8');
  const next = src.slice(src.indexOf('function nextFact('), src.indexOf('async function askFact('));
  assert.match(next, /flip\(parts\(\), \(\) => \{ factFrom = from;/);
  assert.match(src, /if \(moved && factFrom != null && card\) canvas\.scrollTop \+= card\.getBoundingClientRect\(\)\.top - factFrom;/);
  for (const fn of ['async function factPrimary(', 'async function confirmAssumedFact(', 'async function deferFact(']) {
    const body = src.slice(src.indexOf(fn), src.indexOf('\n    }\n', src.indexOf(fn)));
    assert.match(body, /nextFact\(fid\)/, fn);
    // The confirm's own repaint keeps the confirmed card in place, so the glide starts from it.
    assert.match(body, /ui\.factId = fid;[\s\S]*applyOp/, fn);
  }
});
