// An open dialog holds a change made elsewhere back two seconds at most (section 6), counted from when the change
// was heard, even though the feature is read again before it is applied.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

test('a change heard while a dialog is open lands within two seconds of the event, the read in between included', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: 10_000 });
  globalThis.document = { addEventListener() {}, querySelector: (sel) => (sel.includes('dlg-scrim') ? {} : null), activeElement: null, getElementById: () => null };
  globalThis.getSelection = () => null;
  globalThis.addEventListener ??= () => {};
  const { whenCalm } = await import('../../src/web/js/live.js');
  const heard = Date.now();
  t.mock.timers.tick(120 + 400); // the short gather, then the feature is read again (a slow read)
  let landed = null;
  whenCalm('feature-reply:p/f', () => { landed = Date.now(); }, heard);
  for (let ms = 0; ms < 3000 && landed === null; ms += 50) t.mock.timers.tick(50);
  assert.ok(landed !== null, 'it lands while the dialog stays open');
  assert.ok(landed - heard <= 2000, `it landed ${landed - heard} ms after the event`);
});

test('a live feature change is read at once and waits only once, from the time it was heard', () => {
  const source = fs.readFileSync(new URL('../../src/web/js/state.js', import.meta.url), 'utf8');
  const refresh = /function liveRefresh\(what, by\) \{([\s\S]*?)\n\}/.exec(source)?.[1] ?? '';
  assert.match(refresh, /what === 'feature'\) actions\.refreshFeature\(\{ live: true, by, since \}\)/, 'the read itself does not wait for calm');
  const feature = /async refreshFeature\(\{ live = false, by, since \} = \{\}\) \{([\s\S]*?)\n  \},/.exec(source)?.[1] ?? '';
  assert.match(feature, /whenCalm\(`feature-reply:\$\{p\}\/\$\{f\}`, \(\) => keepPlace\(apply\), since\)/);
});
