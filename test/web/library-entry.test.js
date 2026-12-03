import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { renderFrame } from '../../src/core/wire.js';
import { findBrowser, measureHtml } from '../../src/server/raster.js';

let skip;
try { findBrowser(); } catch (error) { skip = error.message; }

test('library previews can play directional entries while their still drawings stay settled', { skip }, async () => {
  const files = ['kits/devices/devices.css', 'src/web/css/wire.css', 'src/web/css/library.css'];
  const styles = await Promise.all(files.map((file) => readFile(new URL(`../../${file}`, import.meta.url), 'utf8')));
  const cases = [
    ['iphone', 'portrait', ['bottom-sheet', 'button']],
    ['ipad', 'portrait', ['side-panel']],
    ['duo', 'book', ['bottom-sheet']],
  ];
  const drawings = cases.map(([target, pose, ids]) => renderFrame(target, pose, { body: [] }, { library: { ids, target, kit: 'swiftui' } }));
  const dom = await measureHtml(`<!doctype html><style>${styles.join('\n')}</style>
    <div class="lib-device" style="--lib-fit:8px">${drawings.join('')}</div>
    <output></output>
    <script>
      const parts = [...document.querySelectorAll('[data-library-component]')];
      const still = parts.every(el => el.getAnimations().length === 0);
      const motion = parts.map(el => {
        const settled = el.getBoundingClientRect();
        if (el.dataset.entry) el.classList.add('lbc-entering');
        const animation = el.getAnimations().find(a => a.animationName === 'library-entry');
        if (!animation) return 'still';
        animation.pause();
        animation.currentTime = 220;
        const moving = el.getBoundingClientRect();
        return moving.top > settled.top + 2 ? 'down' : moving.left > settled.left + 2 ? 'right' : moving.left < settled.left - 2 ? 'left' : 'still';
      });
      document.querySelector('output').textContent = [still, ...motion].join(',');
    </script>`);
  assert.match(dom, /<output>true,still,down,right,left<\/output>/);
});
