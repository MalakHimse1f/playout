// PL-023: the reviewer steps through the built scenarios beside their wireframes and accepts the slice.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import * as R from '../../src/core/record.js';
import { findBrowser } from '../../src/server/raster.js';
import { tempDir, write } from '../server/helpers.js';

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

const playout = { by: 'playout', seat: 'agent', at: '2026-12-04T10:00:00Z' };
const lane = { by: 'Lane', seat: 'product', at: '2026-12-04T11:00:00Z' };

/** The habit fixture built, every scenario met, the first one shown on a screen. */
function reviewed() {
  const record = JSON.parse(readFileSync(new URL('../core/fixtures/habit-record.json', import.meta.url)));
  for (const order of record.stage.plan.orders) record.orders[order.id] = { state: 'done' };
  const list = R.scenarios(record, 1).map((s, i) => ({
    id: s.id, v: 'met', why: 'It does what the scenario says.',
    evidence: i ? [{ kind: 'test', where: 'test/week.test.js' }]
      : [{ kind: 'screen', where: 'Habit form, phone', screen: 'form', target: 'phone', state: 'default', shot: true, file: 'form-phone.png' }],
  }));
  return R.setVerdicts(record, { at: playout.at, trigger: 'build', list }, playout).record;
}

test('the reviewer walks through the built scenarios beside their wireframes, then accepts the slice and sees the sign-off', { skip }, async (t) => {
  const dir = tempDir(t);
  const before = reviewed();
  const after = R.signOffSlice(before, lane).record;
  const signoff = new URL('../../src/web/js/backlog/signoff.js', import.meta.url).href;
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
        import { signoffLine, signoffPage } from ${JSON.stringify(signoff)};
        import { verdictState } from '/core/verdicts.js';
        const records = { before: ${JSON.stringify(before)}, after: ${JSON.stringify(after)} };
        const files = new Set(['shots/form-phone.png', 'out/wires/form__phone__default.png']);
        const ops = [];
        const root = document.body.appendChild(document.createElement('main'));
        const ctx = {
          s: { view: { record: records.before } },
          walk: null,
          actions: { applyOp: async (op) => { ops.push(op); ctx.s.view.record = records.after; return records.after; } },
          walkTo: (walk) => { ctx.walk = walk; paint(); },
        };
        ctx.verdicts = { record: ctx.s.view.record, kits: null, files: { has: (p) => files.has(p), url: (p) => 'data:,' + p }, canAct: true, judge: async () => null };
        const paint = () => root.replaceChildren(...[].concat(ctx.walk ? signoffPage(ctx) : signoffLine(verdictState(ctx.s.view.record), ctx)).filter(Boolean));
        const button = (k) => root.querySelector('[data-k="' + k + '"]');
        paint();
        const start = root.textContent;
        button('so-start').click();
        const first = { src: [...root.querySelectorAll('img')].map((x) => x.getAttribute('src')), evidence: root.querySelectorAll('.vd-ev').length, text: root.textContent, labels: [...root.querySelectorAll('figcaption')].map((x) => x.textContent), images: root.querySelectorAll('img').length, accept: button('so-accept').disabled, prev: button('so-prev').disabled };
        while (!button('so-next').disabled) button('so-next').click();
        const last = { text: root.textContent, accept: button('so-accept').disabled };
        button('so-accept').click();
        await new Promise((resolve) => setTimeout(resolve, 20));
        const done = root.textContent;
        ctx.walk = null; paint();
        document.querySelector('output').textContent = JSON.stringify({ start, first, last, ops, done, line: root.textContent });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=1200',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  assert.equal(result.error, undefined);
  const n = R.scenarios(before, 1).length;
  const [title] = R.scenarios(before, 1).map((s) => s.title);
  assert.equal(result.start, 'Walk through for sign-off');

  // The first scenario: named, its built screen beside its wireframe, the actions to move through the slice.
  assert.match(result.first.text, new RegExp(`Scenario 1 of ${n}`));
  assert.ok(result.first.text.includes(`Scenario: ${title}`));
  assert.deepEqual(result.first.labels, ['Built screen', 'Wireframe']);
  assert.equal(result.first.images, 2);
  assert.deepEqual(result.first.src, ['data:,shots/form-phone.png', 'data:,out/wires/form__phone__default.png'], 'the shot the review took, by its own file');
  assert.equal(result.first.evidence, 0, 'the screen is named once, over its pictures');
  assert.equal(result.first.prev, true);
  assert.equal(result.first.accept, true, 'the slice is accepted only once every scenario was looked at');
  assert.match(result.first.text, new RegExp(`${n - 1} scenarios? not seen yet`));

  // The last one: every scenario seen, the slice can be accepted.
  assert.match(result.last.text, new RegExp(`Scenario ${n} of ${n}`));
  assert.equal(result.last.accept, false);

  // Accepted: the sign-off is recorded and shown, on the walk-through and on the review.
  assert.deepEqual(result.ops, ['signOffSlice']);
  assert.match(result.done, /Slice accepted/);
  assert.match(result.done, new RegExp(`Lane signed it off .+, after walking through ${n} scenarios`));
  assert.match(result.line, /^Slice accepted\. Lane signed it off .+\. See the sign-off$/);
});
