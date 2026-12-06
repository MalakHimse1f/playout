// PL-171: the Platforms fact card shows its confirmed answer and changes it with the answer control every fact card
// uses; its note names its own answer; a device switch's toast says what happened.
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

const imports = {
  '/core/': new URL('../../src/core/', import.meta.url).href,
  '/kits/': new URL('../../kits/', import.meta.url).href,
};
const facts = new URL('../../src/web/js/decide/facts.js', import.meta.url).href;
const picker = new URL('../../src/web/js/targets/picker.js', import.meta.url).href;
const state = new URL('../../src/web/js/state.js', import.meta.url).href;
const ui = new URL('../../src/web/js/ui.js', import.meta.url).href;
const project = fs.readFileSync(new URL('../core/fixtures/habit-project.json', import.meta.url), 'utf8');
const fixture = () => JSON.parse(fs.readFileSync(new URL('../core/fixtures/habit-record.json', import.meta.url), 'utf8'));

async function run(t, record, body) {
  const dir = tempDir(t);
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><output>Waiting</output><div id="root"></div>
      <script type="importmap">${JSON.stringify({ imports })}</script>
      <script>addEventListener('error', (e) => { document.querySelector('output').textContent = JSON.stringify({ error: e.message }); });</script>
      <script type="module">
        import { factInspector, factsCanvas } from ${JSON.stringify(facts)};
        import { toggleFeatureTarget } from ${JSON.stringify(picker)};
        import { derive } from ${JSON.stringify(state)};
        import { h } from ${JSON.stringify(ui)};
        const project = ${project};
        let record = ${JSON.stringify(record)};
        const calls = [];
        const ui = { factId: 'platforms', picks: {} };
        const env = {
          ui,
          view: () => derive(record, project),
          record: () => record,
          settings: () => project,
          seat: () => 'product',
          look: () => ({}),
          actions: { applyOp: async () => null },
          openFact() {}, openThread() {},
          pickAnswer: (fid, aid) => { calls.push(['pick', fid, aid]); ui.picks[fid] = aid; paint(); },
          factPrimary: (fid) => calls.push(['primary', fid]),
        };
        const root = document.getElementById('root');
        const paint = () => root.replaceChildren(factsCanvas(env));
        const card = () => root.querySelector('.dc-fc[data-fact="platforms"]');
        const text = (el) => el?.textContent.replace(/\\s+/g, ' ').trim() ?? null;
        const toastText = () => text([...document.querySelectorAll('.toast')].at(-1));
        try {
          paint();
          const out = await (async () => { ${body} })();
          document.querySelector('output').textContent = JSON.stringify(out);
        } catch (error) {
          document.querySelector('output').textContent = JSON.stringify({ error: String(error?.stack ?? error) });
        }
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=3000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const raw = stdout.match(/<output>([^<]*)<\/output>/)?.[1];
  const result = JSON.parse(raw.replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"'));
  assert.equal(result.error, undefined, result.error);
  return result;
}

test('the Platforms card shows its confirmed answer and changes it with the answer control', { skip }, async (t) => {
  const record = fixture();
  record.facts.platforms = { state: 'confirmed', answer: 'iphone', by: 'Lane', at: '2026-12-05T10:00:00Z' };
  record.targets = ['iphone', 'duo'];
  const out = await run(t, record, `
    const before = {
      answers: [...card().querySelectorAll('.dc-answers [role="radio"]')].map((b) => ({ text: text(b), on: b.getAttribute('aria-checked') })),
      devices: [...card().querySelectorAll('.fa-t')].map((b) => ({ text: text(b), on: b.getAttribute('aria-pressed') })),
      primary: text(card().querySelector('[data-k="fact-primary"]')),
      foot: text(card().querySelector('.card-f .card-m')),
      sets: [...card().querySelectorAll('.dc-sets li')].map(text),
    };
    card().querySelector('[data-answer="both"]').click();
    return {
      before,
      after: {
        checked: card().querySelector('[role="radio"][aria-checked="true"]')?.dataset.answer,
        primary: text(card().querySelector('[data-k="fact-primary"]')),
        disabled: card().querySelector('[data-k="fact-primary"]').disabled,
      },
      calls: (card().querySelector('[data-k="fact-primary"]').click(), calls),
      inspector: text(h('div', factInspector(env, env.view().facts.find((f) => f.id === 'platforms')))),
      row: (ui.factId = 'audience', paint(), text(root.querySelector('.dc-frow[data-fact="platforms"] .dc-frow-t > span'))),
    };`);
  // Closed, the fact reads as its answer, and so does the inspector, not as the devices.
  assert.match(out.row, /^iPhone first\. Lane, /);
  assert.match(out.inspector, /Confirmed: “iPhone first”\. Lane, /);
  // The confirmed answer is seen on the card, picked and tagged.
  assert.deepEqual(out.before.answers.map((a) => a.on), ['false', 'true']);
  assert.match(out.before.answers[1].text, /iPhone first.*confirmed/);
  assert.match(out.before.answers[0].text, /iPhone and iPhone Duo/);
  assert.equal(out.before.primary, 'Keep this answer⏎');
  assert.equal(out.before.foot, '1 to 2 picks an answer');
  // The feature's own devices still win, and the card says the answer did not change them.
  assert.deepEqual(out.before.devices.map((d) => d.on), ['true', 'true']);
  assert.ok(out.before.sets.includes('The answer “iPhone first” did not change this feature\'s devices. The devices picked for this feature win.'), out.before.sets.join(' | '));
  // Picking another answer offers to change to it, through the same primary action as every fact card.
  assert.equal(out.after.checked, 'both');
  assert.equal(out.after.primary, 'Change to this answer⏎');
  assert.equal(out.after.disabled, false);
  assert.deepEqual(out.calls, [['pick', 'platforms', 'both'], ['primary', 'platforms']]);
});

test('the Platforms card quotes its own answer, not another fact\'s about targets', { skip }, async (t) => {
  const record = fixture();
  record.facts.platforms = { state: 'confirmed', answer: 'iphone', by: 'Lane', at: '2026-12-05T10:00:00Z' };
  record.stage.facts.facts.push({
    id: 'fold', kind: 'constraint', q: 'Does it need the open Duo?', found: 'Asked in the brief.', footing: 'stated', ref: 'brief.md',
    answers: [{ id: 'duo-only', label: 'Only the open Duo', detail: 'One device.', needs_eng: false, effects: [{ t: 'targets', keep: ['duo'] }] }],
    proposed: 'duo-only', why: 'The brief says so.',
  });
  record.facts.fold = { state: 'confirmed', answer: 'duo-only', by: 'Lane', at: '2026-12-05T10:00:00Z' };
  record.targets = ['iphone', 'duo'];
  const out = await run(t, record, `
    const sets = () => [...root.querySelectorAll('.dc-fc .dc-sets li')].map(text).filter((l) => l.startsWith('The answer'));
    const platforms = sets();
    ui.factId = 'fold'; paint();
    return { platforms, fold: sets() };`);
  assert.deepEqual(out.platforms, ['The answer “iPhone first” did not change this feature\'s devices. The devices picked for this feature win.']);
  assert.deepEqual(out.fold, ['The answer “Only the open Duo” did not change this feature\'s devices. The devices picked for this feature win.']);
});

// PL-171 review: the answer list and the device switches sit on one card, so the switches say how they relate to it.
test('the device switches say whether they follow the answer above or win over it', { skip }, async (t) => {
  const record = fixture();
  record.facts.platforms = { state: 'confirmed', answer: 'iphone', by: 'Lane', at: '2026-12-05T10:00:00Z' };
  const out = await run(t, record, `
    const read = () => {
      const group = card().querySelector('.fa-tg');
      const id = group.getAttribute('aria-describedby');
      return { head: text(card().querySelector('.tp-fact .tp-k')), says: id ? text(document.getElementById(id)) : null };
    };
    const follow = read();
    record = { ...record, targets: ['iphone', 'duo'] }; paint();
    return { follow, own: read() };`);
  assert.deepEqual(out.follow, { head: 'Devices for this feature', says: 'They follow the answer above until you switch one.' });
  assert.deepEqual(out.own, { head: 'Devices for this feature', says: 'Picked for this feature, so they win over the answer above.' });
});

test('a device switch\'s toast says the device was added only when it ended up on, and why not otherwise', { skip }, async (t) => {
  const record = fixture();
  record.targets = ['iphone'];
  const out = await run(t, record, `
    const added = { ...record, targets: ['iphone', 'duo'] };
    await toggleFeatureTarget({ record, settings: project, id: 'duo', actions: { applyOp: async () => added } });
    const ok = toastText();
    await toggleFeatureTarget({ record, settings: project, id: 'duo', actions: { applyOp: async () => record } });
    const missed = toastText();
    await toggleFeatureTarget({ record: added, settings: project, id: 'duo', actions: { applyOp: async () => added } });
    const stayed = toastText();
    return { ok, missed, stayed };`);
  assert.equal(out.ok, 'Added iPhone Duo to this feature.');
  assert.equal(out.missed, 'iPhone Duo did not switch on. This feature ships to iPhone 17.');
  assert.equal(out.stayed, 'iPhone Duo is still in this feature. This feature ships to iPhone 17, iPhone Duo.');
});
