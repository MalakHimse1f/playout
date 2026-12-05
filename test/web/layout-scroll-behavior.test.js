// PL-195: scrolling the device plays how its parts move. In Layout a Scroll control under the frame (or the wheel over
// the selected frame) scrolls it; in the Spec prototype the wheel, a finger or Scroll does. Both use one player.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { renderFrame } from '../../src/core/wire.js';
import { findBrowser } from '../../src/server/raster.js';
import { renderPrototype } from '../../src/server/prototype.js';
import { tempDir, write } from '../server/helpers.js';
import { PROFILE } from '../core/behavior-fixture.js';

const read = (file) => fs.readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const load = (name) => JSON.parse(read(`test/core/fixtures/${name}.json`));

test('Layout puts a Scroll control under a frame whose parts move, and plays it with the shared player', () => {
  const canvas = read('src/web/js/layout/canvas.js');
  const scrub = canvas.slice(canvas.indexOf('function scrub('), canvas.indexOf('function stateSeg('));
  assert.match(canvas, /h\('p\.ly-cap'\), scrub\(screen, col, fig\)\)/, 'the control sits under the frame');
  assert.match(scrub, /behaviorsOf\(wireForPose\(/, 'only where the drawing has behaviors');
  assert.match(scrub, /scrollFrame\(fig,/);
  assert.match(scrub, /addEventListener\('wheel'/, 'the wheel over the selected frame scrolls it too');
  const inspect = read('src/web/js/layout/inspect.js');
  assert.match(inspect, /h\('h4', 'Scroll and motion'\)/);
  for (const word of ['Trigger ', 'From ', 'To ', 'Distance ']) assert.ok(inspect.includes(`h('b', '${word}')`), word);
});

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

async function run(t, html) {
  const dir = tempDir(t);
  write(dir, { 'page.html': html });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=4000', '--window-size=1200,1000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 60_000 });
  const out = stdout.match(/<output>([^<]*)<\/output>/)?.[1];
  assert.ok(out, stdout.slice(0, 400));
  return JSON.parse(out.replace(/&quot;/g, '"'));
}

test('Collapsing hero: scrolling the device in Layout shrinks the hero into a compact top bar, and back', { skip }, async (t) => {
  const style = read('kits/devices/devices.css') + read('src/web/css/wire.css');
  const frame = renderFrame('iphone', 'portrait', PROFILE, { library: { ids: ['fab'], kit: null, target: 'iphone' } });
  const player = new URL('../../src/web/js/layout/scroll.js', import.meta.url).href;
  const result = await run(t, `<!doctype html><meta charset="utf-8"><style>${style} *{transition:none!important}</style>
    <output>Waiting</output><div id="fig" style="font-size:20px">${frame}</div>
    <script>addEventListener('error', (e) => { document.querySelector('output').textContent = JSON.stringify({ error: e.message }); });</script>
    <script type="module">
      import { pointsPerPixel, scrollFrame, stillFrame } from ${JSON.stringify(player)};
      const fig = document.querySelector('#fig');
      const hero = fig.querySelector('[data-part="profile-header"]');
      const fab = fig.querySelector('[data-library-component="fab"]');
      const marker = hero.querySelector('.wf-behave');
      const ppp = pointsPerPixel(fig);
      const at = (y) => {
        scrollFrame(fig, y);
        const box = hero.getBoundingClientRect(), body = hero.closest('.wf-body').getBoundingClientRect();
        const next = fig.querySelector('[data-part="profile-tabs"]').getBoundingClientRect();
        return { h: Math.round(box.height * ppp), top: Math.round((box.top - body.top) * ppp), below: Math.round((next.top - box.bottom) * ppp), fab: getComputedStyle(fab).opacity, marker: getComputedStyle(marker).opacity };
      };
      const out = { y0: at(0), y100: at(100), y300: at(300), back: at(50) };
      stillFrame(fig);
      out.still = { h: Math.round(hero.getBoundingClientRect().height * ppp), playing: fig.hasAttribute('data-wf-y') };
      document.querySelector('output').textContent = JSON.stringify(out);
    </script>`);
  assert.equal(result.error, undefined, result.error);
  assert.deepEqual(result.y0, { h: 280, top: 8, below: 16, fab: '1', marker: '1' }, 'the still: 280 points tall, its marker shown');
  assert.equal(result.y100.h, 180, 'shrinks as the device scrolls');
  assert.equal(result.y100.top, 8, 'and stays at the top of the content');
  assert.equal(result.y100.below, 16, 'what follows moves up with its bottom edge');
  assert.equal(result.y300.h, 64, 'a compact 64-point top bar once scrolled past its distance');
  assert.equal(result.y300.top, 8);
  assert.ok(result.y300.below < 0, 'then the content scrolls under it');
  assert.equal(result.y300.marker, '0', 'the marker steps aside while it plays');
  assert.equal(result.y300.fab, '0', 'the floating button hides on scroll down');
  assert.equal(result.back.h, 230, 'scrolling back up grows it again');
  assert.equal(result.back.fab, '1', 'and the floating button shows again on scroll up');
  assert.deepEqual(result.still, { h: 280, playing: false });
});

test('Hide on scroll: in the Spec prototype the floating button hides on scroll down, then shows on scroll up', { skip }, async (t) => {
  const record = load('habit-record');
  record.brief = { text: 'A profile with a feed', size: 'concept', concept: { depth: 'shallow', market: false, primary: 'iphone/portrait' } };
  const today = record.stage.layout.screens[0];
  today.library = ['fab'];
  const drawn = today.states.find((s) => s.target === 'iphone').screen;
  drawn.body.unshift({ t: 'image', id: 'profile-header', label: 'Profile header' });
  drawn.behaviors = PROFILE.behaviors;
  const project = { dir: '/nonexistent', settings: { ...load('habit-project'), kit: null, targets: [{ id: 'iphone', states: ['portrait'] }] } };
  const html = renderPrototype(record, project);
  assert.match(html, /function scrollFrame\(root, to\)/, 'the prototype carries Layout\'s own player');
  // A visitor scrolls over the device: down, then up.
  const probe = `<script>
    const out = document.createElement('output');
    document.body.append(out);
    const fab = () => document.querySelector('#frame [data-library-component="fab"]');
    const hero = () => document.querySelector('#frame [data-part="profile-header"]');
    const state = () => ({ fab: getComputedStyle(fab()).opacity, hero: Math.round(hero().getBoundingClientRect().height * pointsPerPixel(frame)), scroll: !document.querySelector('#scrollBox').hidden });
    const wheel = (dy) => frame.dispatchEvent(new WheelEvent('wheel', { deltaY: dy, bubbles: true, cancelable: true }));
    const result = { before: state() };
    wheel(60 / pointsPerPixel(frame));
    wheel(60 / pointsPerPixel(frame));
    result.down = state();
    wheel(-40 / pointsPerPixel(frame));
    result.up = state();
    out.textContent = JSON.stringify(result);
  </script>`;
  const page = html.replace('</body>', `<style>*{transition:none!important;animation:none!important}</style>${probe}</body>`);
  const result = await run(t, page);
  assert.equal(result.error, undefined, result.error);
  assert.deepEqual(result.before, { fab: '1', hero: 280, scroll: true });
  assert.deepEqual(result.down, { fab: '0', hero: 160, scroll: true }, 'hidden while scrolling down; the header shrinks');
  assert.deepEqual(result.up, { fab: '1', hero: 200, scroll: true }, 'shown again on scroll up');
});

test('a header drawn taller than its stated height is never cut in the still, and collapses from the height it was drawn at', { skip }, async (t) => {
  const style = read('kits/devices/devices.css') + read('src/web/css/wire.css');
  const tall = {
    nav: { title: 'Maya Okafor', back: 'Feed' },
    body: [
      { t: 'v', id: 'profile-header', c: [
        { t: 'image', label: 'Cover photo', ratio: '3:1' },
        { t: 'row', title: 'Maya Okafor', sub: 'Trail runner, Marin County' },
        { t: 'h', c: [{ t: 'stat', label: 'Followers', value: '1,204' }, { t: 'stat', label: 'Following', value: '318' }] },
        { t: 'button', id: 'follow-button', label: 'Follow', kind: 'primary' },
      ] },
      { t: 'list', id: 'run-feed', c: [{ t: 'row', id: 'run-row', title: 'Mount Tam loop' }] },
    ],
    behaviors: [{ part: 'profile-header', kind: 'collapse-on-scroll', from: 280, to: 64 }],
  };
  const player = new URL('../../src/web/js/layout/scroll.js', import.meta.url).href;
  const result = await run(t, `<!doctype html><meta charset="utf-8"><style>${style} *{transition:none!important}</style>
    <output>Waiting</output><div id="fig" style="font-size:20px">${renderFrame('iphone', 'portrait', tall)}</div>
    <script type="module">
      import { pointsPerPixel, scrollFrame } from ${JSON.stringify(player)};
      const fig = document.querySelector('#fig');
      const header = fig.querySelector('[data-part="profile-header"]');
      const button = fig.querySelector('[data-part="follow-button"]');
      const ppp = pointsPerPixel(fig);
      const h = () => Math.round(header.getBoundingClientRect().height * ppp);
      const still = h();
      const buttonInside = button.getBoundingClientRect().bottom <= header.getBoundingClientRect().bottom + 0.5;
      scrollFrame(fig, 1);
      const started = h();
      scrollFrame(fig, 2000);
      document.querySelector('output').textContent = JSON.stringify({ still, buttonInside, started, end: h() });
    </script>`);
  assert.ok(result.still > 280, `the drawing stands ${result.still} points tall`);
  assert.equal(result.buttonInside, true, 'its Follow button is drawn, not cut off');
  assert.equal(result.started, result.still - 1, 'it shrinks from the height it was drawn at');
  assert.equal(result.end, 64);
});
