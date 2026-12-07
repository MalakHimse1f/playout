// PL-550: the Plan strip on the Backlog step. Every work-order bar, wave and day shows a hint at once on hover and on
// keyboard focus, read as its description, closed by Escape, never cut by the viewport. The strip zooms, scrolls when
// zoomed, shows each title once it fits, has chevrons at the edges with more to see, zooms with Ctrl and the wheel,
// and keeps its zoom per feature in this browser. The real strip.js runs in a headless browser with an 11-order plan.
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

// 11 work orders one after another (1 in flight), done on day 8.5, as in the item's wireframe
const TITLES = ['Store habits locally', 'Today checklist', 'Mark a habit done', 'Add a habit from the Today screen', 'Show the streak on the Today screen',
  'Edit a habit', 'Rename a habit', 'Reorder habits', 'Choose how often a habit repeats', 'Export habits', 'Delete a habit'];
const EST = [1, 1.5, 0.5, 1.5, 0.5, 0.5, 0.5, 0.5, 1, 0.5, 0.5];
const WAVES = [[0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10]];

// :hover and :focus-visible cannot be had in a headless page without a pointer, so .hv stands in for :hover
const css = ['tokens', 'app', 'backlog'].map((name) => fs.readFileSync(new URL(`../../src/web/css/${name}.css`, import.meta.url), 'utf8')).join('\n').replaceAll(':hover', '.hv');

async function run(t, { width, height = 900, reduce = false, touch = false, long = false, failed = false }) {
  const dir = tempDir(t);
  const js = (file) => new URL(`../../src/web/js/${file}`, import.meta.url).href;
  const imports = { '/core/': new URL('../../src/core/', import.meta.url).href };
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
      <style>${css}</style>
      <div class="bl" style="padding: 160px 16px 0"><div id="host"></div><div id="more"></div></div>
      <output>Waiting</output>
      <script type="importmap">${JSON.stringify({ imports })}</script>
      <script>
        const report = (error) => { document.querySelector('output').textContent = JSON.stringify({ error }); };
        addEventListener('error', (event) => report(event.message));
        addEventListener('unhandledrejection', (event) => report(event.reason?.message));
      </script>
      <script type="module">
        import { planStrip } from ${JSON.stringify(js('backlog/strip.js'))};
        const TITLES = ${JSON.stringify(TITLES)}, EST = ${JSON.stringify(EST.map((e) => (long ? e * 3 : e)))}, WAVES = ${JSON.stringify(WAVES)};
        let at = 0;
        const items = TITLES.map((title, i) => {
          const start = at; at += EST[i];
          return { id: 'o' + (i + 1), n: i + 1, key: 'HAB-' + (i + 1), order: { title, est: EST[i] }, start, end: at, lane: 0,
            wave: WAVES.findIndex((w) => w.includes(i)) + 1, blockedBy: i ? [{ id: 'o' + i }] : [], state: ${failed} && i === 4 ? 'failed' : i ? 'waiting' : 'ready', person: false };
        });
        const model = { key: 'HAB', items, byId: new Map(items.map((x) => [x.id, x])), inflight: 1, sum: at, days: at, saved: 0,
          plan: { rows: items.map(({ id, start, end, lane }) => ({ id, start, end, lane })), waves: WAVES.map((w) => w.map((i) => 'o' + (i + 1))) } };
        const options = { settings: { unit: 'days' }, live: null, selected: null, canLimit: true };
        localStorage.clear();
        const make = (key, where) => {
          const strip = planStrip({ onSelect() {}, onPreview() {}, onLimit() {}, zoomKey: key });
          document.getElementById(where).append(strip.el);
          strip.update(model, options);
          return strip;
        };
        const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
        const strip = make('playout.bl.zoom.p/f1', 'host');
        const el = strip.el;
        const $ = (s) => el.querySelector(s), $$ = (s) => [...el.querySelectorAll(s)];
        const bars = $$('.bl-bar'), tip = () => document.querySelector('.bl-tip');
        const scroller = $('.bl-scroll'), track = $('.bl-track'), view = $('.bl-port');
        const [zoomOut, zoomFit, zoomIn] = $$('.bl-zoom button');
        const [chevL, chevR] = $$('.bl-chev');
        const box = (x) => x.getBoundingClientRect();
        const inside = (x) => { const b = box(x); return b.left >= 0 && b.top >= 0 && b.right <= document.documentElement.clientWidth && b.bottom <= innerHeight && b.width > 0; };
        const fire = (x, type) => x.dispatchEvent(new MouseEvent(type, { bubbles: true }));
        const shown = () => tip() && !tip().hidden && getComputedStyle(tip()).display !== 'none';
        const r = { width: innerWidth };
        await tick();

        r.titles = $$('.bl-bar, .bl-wave, .bl-day').filter((x) => x.hasAttribute('title')).length;
        fire(bars[0], 'mouseover');
        r.first = { shown: shown(), inside: inside(tip()), text: tip().textContent, animation: getComputedStyle(tip()).animationName };
        fire(bars[0], 'mouseout');
        r.afterLeave = shown();
        fire(bars[10], 'mouseover');
        r.last = { shown: shown(), inside: inside(tip()), text: tip().textContent };
        fire(bars[10], 'mouseout');

        bars[4].focus();
        r.focus = { shown: shown(), text: tip().textContent, described: bars[4].getAttribute('aria-describedby') === tip().id, name: bars[4].getAttribute('aria-label') };
        const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        bars[4].dispatchEvent(esc);
        r.esc = { shown: shown(), kept: document.activeElement === bars[4], prevented: esc.defaultPrevented };
        bars[4].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
        r.arrow = { focused: document.activeElement === bars[5], shown: shown(), text: tip().textContent };
        bars[5].blur();

        fire($$('.bl-wave')[1], 'mouseover');
        r.wave = tip().textContent;
        fire($$('.bl-wave')[1], 'mouseout');
        const days = $$('.bl-day:not([hidden])');
        r.dayTabStops = $$('.bl-day').filter((d) => d.tabIndex === 0).length;
        days[4].focus();
        r.day = { shown: shown(), text: tip().textContent };
        days[4].blur();

        r.fit = { sw: scroller.scrollWidth, cw: scroller.clientWidth, label: zoomFit.textContent, outOff: zoomOut.getAttribute('aria-disabled') };
        zoomIn.click();
        zoomIn.click();
        const mid = scroller.scrollLeft / scroller.clientWidth; // zoomed about the middle of the view
        scroller.scrollLeft = 0; // back to the start
        scroller.dispatchEvent(new Event('scroll')); // a headless page in virtual time draws no frames to send it
        await tick();
        // offsets, not boxes: the bars' entrance moves them by a transform for a moment
        const tw = box(track).width, perDay = tw / 9;
        r.zoomed = {
          label: zoomFit.textContent, mid, sw: scroller.scrollWidth, cw: scroller.clientWidth, ratio: tw / scroller.clientWidth,
          barsOff: Math.max(...items.map((x, i) => Math.abs(bars[i].offsetLeft - x.start * perDay))),
          waveOff: Math.abs($$('.bl-wave')[1].offsetLeft - bars[4].offsetLeft),
          dayOff: Math.max(...$$('.bl-day:not([hidden])').map((d) => Math.abs(d.offsetLeft + d.offsetWidth / 2 - (Number(d.dataset.day) + 0.5) * perDay))),
          chevL: chevL.hidden, chevR: chevR.hidden,
          restOpacity: getComputedStyle(chevR).opacity, restPointer: getComputedStyle(chevR).pointerEvents,
        };
        view.classList.add('hv');
        await tick(400);
        r.zoomed.hoverOpacity = getComputedStyle(chevR).opacity;
        r.zoomed.hoverPointer = getComputedStyle(chevR).pointerEvents;
        view.classList.remove('hv');
        await tick(400);
        chevR.click();
        r.right = { now: scroller.scrollLeft };
        await tick(900);
        r.right.later = scroller.scrollLeft;
        r.right.chevL = chevL.hidden;
        r.right.chevTransition = getComputedStyle(chevR).transitionDuration;

        // the last bar's hint, scrolled away from the start, stays inside the viewport too
        bars[10].scrollIntoView({ inline: 'end' });
        await tick();
        fire(bars[10], 'mouseover');
        r.zoomedLast = { shown: shown(), inside: inside(tip()) };
        fire(bars[10], 'mouseout');

        let n = 0;
        while (zoomIn.getAttribute('aria-disabled') !== 'true' && n++ < 30) zoomIn.click();
        await tick();
        r.most = { label: zoomFit.textContent, cut: bars.map((b, i) => { const s = b.querySelector('.bl-bar-t span'); return getComputedStyle(s).display === 'none' || s.scrollWidth > s.clientWidth + 0.5 ? i + 1 : 0; }).filter(Boolean) };

        zoomFit.click();
        await tick();
        r.reset = { sw: scroller.scrollWidth, cw: scroller.clientWidth, label: zoomFit.textContent, chevL: chevL.hidden, chevR: chevR.hidden };

        const ctrl = new WheelEvent('wheel', { deltaY: -120, ctrlKey: true, bubbles: true, cancelable: true, clientX: box(bars[3]).left + 4, clientY: box(bars[3]).top + 4 });
        bars[3].dispatchEvent(ctrl);
        r.ctrlWheel = { prevented: ctrl.defaultPrevented, label: zoomFit.textContent };
        const plain = new WheelEvent('wheel', { deltaX: 80, bubbles: true, cancelable: true });
        bars[3].dispatchEvent(plain);
        r.plainWheel = { prevented: plain.defaultPrevented, label: zoomFit.textContent };

        // a re-render, as a running build makes, keeps the focused wave and its hint
        const wave = $$('.bl-wave')[1];
        wave.focus();
        strip.update(model, { ...options, live: { kind: 'build' }, canLimit: false });
        r.rerender = { kept: document.activeElement === wave && wave.isConnected, shown: shown(), described: wave.getAttribute('aria-describedby') === tip().id, waves: $$('.bl-wave').length };
        wave.blur();

        // every day is a mark at every zoom, its number shown when there is room; zooming out keeps a focused day
        zoomFit.click();
        r.daysAtFit = { marks: $$('.bl-day').filter((d) => !d.hidden && d.offsetWidth > 0).length, of: $$('.bl-day').length,
          numbers: $$('.bl-day span').filter((x) => getComputedStyle(x).visibility !== 'hidden' && getComputedStyle(x).display !== 'none').length };
        while (zoomIn.getAttribute('aria-disabled') !== 'true') zoomIn.click();
        const day2 = $$('.bl-day')[2]; // day 3, which carries no number at Fit on a long plan at phone width
        day2.focus();
        day2.dispatchEvent(new WheelEvent('wheel', { deltaY: 4000, ctrlKey: true, bubbles: true, cancelable: true, clientX: box(day2).left + 2, clientY: box(day2).top + 2 }));
        r.dayZoomOut = { label: zoomFit.textContent, kept: document.activeElement === day2, shown: shown() };
        day2.blur();

        // kept per feature: the same feature opens at its zoom, another at the fitted view
        zoomFit.click();
        zoomIn.click();
        zoomIn.click();
        const kept = zoomFit.textContent;
        strip.dispose();
        el.remove();
        const again = make('playout.bl.zoom.p/f1', 'more');
        const again2 = again.el.querySelectorAll('.bl-zoom button')[1].textContent;
        again.dispose(); again.el.remove();
        const other = make('playout.bl.zoom.p/f2', 'more');
        r.kept = { kept, again: again2, other: other.el.querySelectorAll('.bl-zoom button')[1].textContent, tipsLeft: document.querySelectorAll('.bl-tip').length };
        r.views = document.querySelectorAll('.bl-plan').length;
        document.querySelector('output').textContent = JSON.stringify(r);
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu', '--disable-background-networking', '--no-first-run',
    ...(reduce ? ['--force-prefers-reduced-motion'] : []),
    ...(touch ? ['--blink-settings=primaryPointerType=2,availablePointerTypes=2,primaryHoverType=1,availableHoverTypes=1'] : []),
    `--window-size=${width},${height}`, '--virtual-time-budget=6000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 60_000 });
  const out = stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>');
  const r = JSON.parse(out);
  assert.equal(r.error, undefined, r.error);
  return r;
}

for (const width of [1440, 800, 360]) {
  test(`at ${width}px a bar, a wave and a day show their hint at once, by hover and by focus, inside the viewport`, { skip }, async (t) => {
    const r = await run(t, { width });
    assert.equal(r.width, width);
    assert.equal(r.titles, 0, 'no native title tooltip on a bar, a wave or a day');
    assert.ok(r.first.shown && r.first.inside, `the first bar's hint shows whole: ${JSON.stringify(r.first)}`);
    for (const part of ['HAB-1', 'Store habits locally', 'Estimate 1 day', 'day 0 to 1', 'Waits on nothing', 'State: Ready']) assert.ok(r.first.text.includes(part), `${part} in "${r.first.text}"`);
    assert.equal(r.first.animation, 'none', 'the hint opens without a delay or an animation');
    assert.equal(r.afterLeave, false, 'leaving the bar closes its hint');
    assert.ok(r.last.shown && r.last.inside, `the last bar's hint shows whole: ${JSON.stringify(r.last)}`);
    assert.ok(r.last.text.includes('HAB-11') && r.last.text.includes('Delete a habit') && r.last.text.includes('Waits on HAB-10 Export habits'), r.last.text);
    assert.ok(r.zoomedLast.shown && r.zoomedLast.inside, `zoomed and scrolled, the last bar's hint shows whole: ${JSON.stringify(r.zoomedLast)}`);
  });
}

test('keyboard focus shows the same hint as the bar\'s description, Escape closes it and keeps focus, the arrows move on', { skip }, async (t) => {
  const r = await run(t, { width: 1440 });
  assert.ok(r.focus.shown, 'focus shows the hint');
  assert.ok(r.focus.text.includes('HAB-5') && r.focus.text.includes('Show the streak on the Today screen') && r.focus.text.includes('Waits on HAB-4'), r.focus.text);
  assert.ok(r.focus.described, 'the bar is described by the hint');
  assert.equal(r.focus.name, 'HAB-5 Show the streak on the Today screen');
  assert.deepEqual(r.esc, { shown: false, kept: true, prevented: true });
  assert.ok(r.arrow.focused && r.arrow.shown && r.arrow.text.includes('HAB-6'), JSON.stringify(r.arrow));
});

test('a wave and a day say which work orders run in them', { skip }, async (t) => {
  const r = await run(t, { width: 1440 });
  assert.ok(r.wave.startsWith('Wave 2 runs 4 work orders'), r.wave);
  for (const key of ['HAB-5', 'HAB-6', 'HAB-7', 'HAB-8']) assert.ok(r.wave.includes(key), r.wave);
  assert.equal(r.dayTabStops, 1, 'the days are one stop in the tab order');
  assert.ok(r.day.shown && r.day.text.startsWith('Day 5 runs 2 work orders') && r.day.text.includes('HAB-4') && r.day.text.includes('HAB-5'), r.day.text);
});

test('zoom in scales the bars, waves and days together, scrolls, shows chevrons, and reset fits the plan again', { skip }, async (t) => {
  const r = await run(t, { width: 1440, reduce: true }); // a smooth scroll does not move in a headless page's virtual time
  assert.ok(r.fit.sw <= r.fit.cw + 1 && r.fit.label === 'Fit' && r.fit.outOff === 'true', JSON.stringify(r.fit));
  assert.equal(r.zoomed.label, '200%');
  assert.ok(Math.abs(r.zoomed.ratio - 2) < 0.01, `the track is twice the card: ${r.zoomed.ratio}`);
  assert.ok(Math.abs(r.zoomed.mid - 0.5) < 0.01, `it zooms about the middle of the view: ${r.zoomed.mid}`);
  assert.ok(r.zoomed.sw > r.zoomed.cw + 100, 'the strip scrolls sideways');
  assert.ok(r.zoomed.barsOff < 1.5 && r.zoomed.waveOff < 1.5 && r.zoomed.dayOff < 1.5, `aligned: ${JSON.stringify(r.zoomed)}`);
  assert.equal(r.zoomed.chevL, true, 'at the start no left chevron');
  assert.equal(r.zoomed.chevR, false, `a right chevron: ${JSON.stringify(r.zoomed)}`);
  assert.equal(r.zoomed.restOpacity, '0', 'the chevrons wait for a hover');
  assert.equal(r.zoomed.restPointer, 'none');
  assert.equal(r.zoomed.hoverPointer, 'auto', 'hovering the strip shows the chevron');
  assert.ok(r.right.later > 100 && r.right.chevL === false, `the right chevron scrolls right and a left one shows: ${JSON.stringify(r.right)}`);
  assert.deepEqual(r.most.cut, [], 'zoomed in all the way, every bar shows its whole title');
  assert.deepEqual(r.reset, { sw: r.reset.cw, cw: r.reset.cw, label: 'Fit', chevL: true, chevR: true });
});

test('at phone width zoomed all the way, every title fits', { skip }, async (t) => {
  const r = await run(t, { width: 360 });
  assert.deepEqual(r.most.cut, []);
});

test('Ctrl and the wheel zoom the strip instead of the page; a plain wheel is left to scroll', { skip }, async (t) => {
  const r = await run(t, { width: 1440 });
  assert.equal(r.ctrlWheel.prevented, true);
  assert.notEqual(r.ctrlWheel.label, 'Fit');
  assert.equal(r.plainWheel.prevented, false);
  assert.equal(r.plainWheel.label, r.ctrlWheel.label);
});

test('the zoom is kept per feature in this browser, and one strip is the only schedule view', { skip }, async (t) => {
  const r = await run(t, { width: 1440 });
  assert.deepEqual(r.kept, { kept: '200%', again: '200%', other: 'Fit', tipsLeft: 0 });
  assert.equal(r.views, 1);
  const source = fs.readFileSync(new URL('../../src/web/js/steps/backlog.js', import.meta.url), 'utf8');
  assert.equal(source.match(/planStrip\(/g).length, 1, 'the Backlog step makes one plan strip');
  assert.match(source, /zoomKey: `playout\.bl\.zoom\.\$\{p\}\/\$\{f\}`/, 'its zoom is kept under the project and feature');
});

test('with reduced motion the chevron scrolls at once and nothing fades', { skip }, async (t) => {
  const r = await run(t, { width: 800, reduce: true });
  assert.ok(r.right.now > 100, `scrolled at once: ${r.right.now}`);
  assert.equal(r.first.animation, 'none');
  assert.ok(Number.parseFloat(r.right.chevTransition) < 0.001, r.right.chevTransition);
  assert.equal(r.zoomed.restOpacity, '0');
});

test('on a touch screen the chevrons that can scroll show without a hover', { skip }, async (t) => {
  const r = await run(t, { width: 800, touch: true });
  assert.equal(r.zoomed.chevR, false);
  assert.equal(r.zoomed.restOpacity, '1');
});

test('a re-render while a build runs keeps a focused wave, its hint and its description', { skip }, async (t) => {
  const r = await run(t, { width: 1440 });
  assert.deepEqual(r.rerender, { kept: true, shown: true, described: true, waves: 3 });
});

test('on a long plan at phone width every day is a mark, and zooming out with a day focused keeps the focus', { skip }, async (t) => {
  const r = await run(t, { width: 360, long: true });
  assert.equal(r.daysAtFit.of, 26);
  assert.equal(r.daysAtFit.marks, 26, `every day can be hovered and focused: ${JSON.stringify(r.daysAtFit)}`);
  assert.ok(r.daysAtFit.numbers < 26, `only some days carry their number at Fit: ${JSON.stringify(r.daysAtFit)}`);
  assert.deepEqual(r.dayZoomOut, { label: 'Fit', kept: true, shown: true });
});

test('zoomed all the way, a stopped work order shows its whole title after its mark', { skip }, async (t) => {
  for (const width of [1440, 360]) {
    const r = await run(t, { width, failed: true });
    assert.deepEqual(r.most.cut, [], `at ${width}px`);
  }
});
