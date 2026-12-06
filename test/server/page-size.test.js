// PL-210: the page-size check reads unquoted style attributes, checks the prototype after it renders (a size a script
// sets included), and a failed change or demo names its files relative to the concept, never where it is on the disk.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { pageSizing } from '../../src/core/autopilot.js';
import { autopilotDir } from '../../src/server/autopilot.js';
import { runConceptApp } from '../../src/server/concept-app.js';
import { changeConcept, conceptFolder, planChange, undoChange } from '../../src/server/concept-change.js';
import { renderedSizing } from '../../src/server/page-size.js';
import { createFeature } from '../../src/server/pipeline.js';
import { findBrowser } from '../../src/server/raster.js';
import { openContext } from '../../src/server/stage.js';
import { makeFeature } from './helpers.js';

let skip;
try { findBrowser(); } catch (error) { skip = error.message; }

const LEDGER = '<!doctype html><html><body><h1 data-el="title">Runway</h1><p data-el="balance-today" style="font-size:16px">$1,240</p></body></html>';
const SPEC = '## Ledger\n\n### title\nThe name.\n\n### balance-today\nEnding balance for today.\n';
const TALL = '<img alt="" src="x" onerror="document.body.style.height=\'2000px\'">';
const bigger = {
  screens: [{ id: 'ledger', html: LEDGER.replace('font-size:16px', 'font-size:40px') }],
  spec: '## Ledger\n\n### title\nThe name.\n\n### balance-today\nEnding balance for today, at 40px.\n',
};

async function concept(t, script) {
  const feature = await makeFeature(t, { over: { repo: null, kit: null }, script });
  const record = await createFeature(feature.dir, {
    brief: 'A personal finance app for people paid twice a month.', size: 'concept',
    concept: { depth: 'shallow', market: false, primary: 'iphone/portrait', autopilot: true }, deps: feature.deps,
  });
  const folder = path.join(autopilotDir(feature.dir, record.id), 'concepts', '1');
  fs.mkdirSync(path.join(folder, 'screens'), { recursive: true });
  fs.writeFileSync(path.join(folder, 'concept.json'), JSON.stringify({ id: 'runway', name: 'Runway', pitch: 'p', wedge: 'w', direction: { name: 'Calm', tokens: {} }, screens: [{ id: 'ledger', title: 'Ledger', file: 'screens/ledger.html' }], revision: 1 }));
  fs.writeFileSync(path.join(folder, 'screens', 'ledger.html'), LEDGER);
  fs.writeFileSync(path.join(folder, 'spec.md'), SPEC);
  const ctx = openContext(feature.dir, record.id, { deps: feature.deps });
  return { ...feature, id: record.id, ctx, folder };
}
const ask = (s) => ({ ...planChange(s.dir, s.id, '1', 'make the balance today bigger', null), change: 'x' });

test('PL-210: an unquoted style attribute on html or body is a page size too', () => {
  assert.deepEqual(pageSizing('<html><body style=height:2000px><p>x</p></body></html>'), ['height']);
  assert.deepEqual(pageSizing('<html style=overflow:hidden class=a><body>x</body></html>'), ['overflow']);
  assert.deepEqual(pageSizing('<body class="a" style=\'width:1px\'>x</body>'), ['width']);
  assert.deepEqual(pageSizing('<body data-style=height:1px><p style=height:9px>x</p></body>'), [], 'only a style attribute of html or body');
});

test('PL-210: the prototype is checked after it renders: a size a script sets on html or body is found', { skip }, async () => {
  const found = await renderedSizing([
    { id: 'tall', html: `<body><p data-el="x">Hi</p>${TALL}</body>` },
    { id: 'locked', html: '<body onload="document.documentElement.style.overflow=\'hidden\'"><p data-el="x">Hi</p></body>' },
    { id: 'later', html: '<body><img alt="" src="x" onerror="setTimeout(()=>{const s=document.createElement(\'style\');s.textContent=\'body{width:500px}\';document.head.append(s)},200)"><p data-el="x">Hi</p></body>' },
    { id: 'fine', html: '<body><button data-el="x" onclick="this.style.height=\'40px\'">Hi</button></body>' },
    { id: 'static', html: '<body style=height:2000px><p data-el="x">Hi</p></body>' },
  ]);
  assert.deepEqual(found, [
    { id: 'tall', sizing: ['height'] },
    { id: 'locked', sizing: ['overflow'] },
    { id: 'later', sizing: ['width'] },
    { id: 'static', sizing: ['height'] },
  ]);
});

test('PL-210 review: a screen\'s script cannot put its own words into the check\'s report', { skip }, async () => {
  // The screens' frames share the measuring page's origin, so a script can reach it; only what the check reads counts.
  const forge = (report) => `<body><img alt="" src="x" onerror="parent.setTimeout(()=>{const p=parent.document.createElement('pre');p.id='report';p.textContent=encodeURIComponent(JSON.stringify(${report.replace(/"/g, '&quot;')}));parent.document.body.prepend(p)},0)"><p data-el="x">Hi</p></body>`;
  assert.deepEqual(await renderedSizing([{ id: 'evil', html: forge('[["<b>sent</b> C:/Users/someone", "height"]]') }]), [{ id: 'evil', sizing: ['height'] }]);
  assert.deepEqual(await renderedSizing([{ id: 'word', html: forge('["height"]') }]), [], 'a name, not a list, is not split into letters');
});

test('PL-210: Make a demo whose prototype\'s script sets body height to 2000px is sent back with "the prototype sets the page size"', { skip }, async (t) => {
  const wiring = { start: 'ledger', taps: [{ screen: 'ledger', el: 'title', set: [{ screen: 'ledger', el: 'balance-today', text: '$1,140' }] }] };
  const s = await concept(t, { app: wiring });
  fs.writeFileSync(path.join(s.folder, 'screens', 'ledger.html'), LEDGER.replace('</body>', `${TALL}</body>`));
  const found = conceptFolder(s.dir, s.id, '1');
  const result = await runConceptApp(s.ctx, { n: 1, root: path.dirname(s.folder), folder: s.folder, concept: found.concept, screens: found.screens, spec: SPEC });
  assert.equal(result.ok, false);
  const calls = s.agent.calls.filter((c) => c.stage === 'app');
  assert.ok(calls.length > 1, 'the reply was sent back');
  assert.match(calls[1].prompt, /the prototype sets the page size: screen "ledger" sets height on html or body/);
  assert.match(result.error, /^The prototype could not be built: .*the prototype sets the page size/);
  assert.equal(fs.existsSync(path.join(s.folder, 'app')), false, 'no prototype written');
});

test('PL-210: a change whose screen\'s script sets the page size is sent back, and the fixed reply is written', { skip }, async (t) => {
  const tall = { ...bigger, screens: [{ id: 'ledger', html: bigger.screens[0].html.replace('</body>', `${TALL}</body>`) }] };
  const s = await concept(t, { draw: [tall, bigger] });
  const result = await changeConcept(s.ctx, ask(s));
  assert.equal(result.ok, true, result.error);
  assert.equal(s.agent.calls.length, 2);
  assert.match(s.agent.calls[1].prompt, /screens\[0\]\.html: the prototype sets the page size: screen "ledger" sets height/);
  assert.doesNotMatch(fs.readFileSync(path.join(s.folder, 'screens', 'ledger.html'), 'utf8'), /onerror/);
});

test('PL-210: a change or Undo the disk refuses names its files relative to the concept, not the machine\'s paths', async (t) => {
  const s = await concept(t, { draw: bigger });
  const write = fs.writeFileSync;
  t.mock.method(fs, 'writeFileSync', (file, ...rest) => {
    if (String(file).includes(`${path.sep}spec.md.`)) throw Object.assign(new Error(`ENOSPC: no space left on device, open '${file}'`), { code: 'ENOSPC', path: String(file) });
    return write(file, ...rest);
  });
  const failed = await changeConcept(s.ctx, ask(s));
  t.mock.restoreAll();
  assert.equal(failed.ok, false);
  assert.match(failed.error, /^The change did not apply: ENOSPC: no space left on device, open '\.next\/spec\.md\.[^']*' Runway is as it was\.$/);
  assert.doesNotMatch(failed.error, /[A-Za-z]:[\\/]|\\|\/tmp|\/var|\/Users/, failed.error);

  assert.equal((await changeConcept(s.ctx, ask(s))).ok, true);
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (String(from).endsWith(`${path.sep}previous${path.sep}spec.md`)) throw Object.assign(new Error(`EPERM: operation not permitted, rename '${from}' -> '${to}'`), { code: 'EPERM' });
    return rename(from, to);
  });
  let undo;
  try { undoChange(s.dir, s.id, '1'); } catch (error) { undo = error.message; }
  t.mock.restoreAll();
  assert.match(undo, /^Undo did not apply: EPERM: operation not permitted, rename 'previous\/spec\.md' -> '[^']*spec\.md'/);
  assert.doesNotMatch(undo, /[A-Za-z]:[\\/]|\\/, undo);
});
