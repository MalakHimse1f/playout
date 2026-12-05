// PNG output. Needs a Chrome, Edge or chrome-headless-shell on the machine; skipped without one.
import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { EXAMPLES } from '../../kits/components/examples.js';
import { DV } from '../../kits/devices/devices.js';
import { findBrowser, htmlToPng, pngSize } from '../../src/server/raster.js';
import { compareAll, contactSheet, renderWires, wireName } from '../../src/server/sheets.js';
import { frameSize, resolveWire } from '../../src/core/wire.js';

let none = false;
try { findBrowser(); } catch (error) { none = error.message; }

test('a browser path that does not exist is a clear error', () => {
  assert.throws(() => findBrowser({ env: { PLAYOUT_CHROME: path.join(tmpdir(), 'no-such-chrome') } }), /PLAYOUT_CHROME.*does not exist/);
});

test('htmlToPng asks for a size and an output', async () => {
  await assert.rejects(htmlToPng('<p>x</p>', { out: 'x.png' }), /width and height/);
  await assert.rejects(htmlToPng('<p>x</p>', { width: 10, height: 10 }), /output path/);
});

test('a browser that will not stop when asked is killed at the timeout, not waited on (PL-074)', { skip: process.platform === 'win32', timeout: 30000 }, async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'playout-stuck-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const stuck = path.join(dir, 'stuck-browser');
  await writeFile(stuck, `#!${process.execPath}\nprocess.on('SIGTERM', () => {});\nsetTimeout(() => {}, 600000);\n`, { mode: 0o755 });
  const before = process.env.PLAYOUT_CHROME;
  process.env.PLAYOUT_CHROME = stuck;
  t.after(() => (before === undefined ? delete process.env.PLAYOUT_CHROME : (process.env.PLAYOUT_CHROME = before)));
  await assert.rejects(htmlToPng('<p>x</p>', { width: 10, height: 10, out: path.join(dir, 'x.png'), timeoutMs: 200 }), /timed out after \d+ ms/);
});

test('a browser that runs out of time is tried once more in a fresh profile; one that fails otherwise is not (PL-122)', { skip: process.platform === 'win32' }, async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'playout-retry-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const log = path.join(dir, 'profiles.txt');
  const browser = path.join(dir, 'stand-in-browser');
  // Writes down its profile; then fails, hangs on its first run, or draws a 10 × 10 PNG.
  await writeFile(browser, `#!${process.execPath}
const fs = require('node:fs');
const arg = (name) => process.argv.find((a) => a.startsWith(name + '='))?.slice(name.length + 1);
fs.appendFileSync(${JSON.stringify(log)}, arg('--user-data-dir') + '\\n');
if (process.env.STAND_IN_FAIL) { console.error('broken'); process.exit(1); }
if (fs.readFileSync(${JSON.stringify(log)}, 'utf8').trim().split('\\n').length === 1) setTimeout(() => {}, 600000);
else {
  const png = Buffer.alloc(24);
  Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(png);
  png.writeUInt32BE(10, 16);
  png.writeUInt32BE(10, 20);
  fs.writeFileSync(arg('--screenshot'), png);
}
`, { mode: 0o755 });
  const before = process.env.PLAYOUT_CHROME;
  process.env.PLAYOUT_CHROME = browser;
  t.after(() => (before === undefined ? delete process.env.PLAYOUT_CHROME : (process.env.PLAYOUT_CHROME = before)));
  const profiles = async () => (await readFile(log, 'utf8')).trim().split('\n');

  const shot = await htmlToPng('<p>x</p>', { width: 10, height: 10, out: path.join(dir, 'x.png'), timeoutMs: 200 });
  assert.deepEqual([shot.width, shot.height], [10, 10]);
  const [first, second] = await profiles();
  assert.equal(second, `${first}-again`, 'the second try has a profile of its own');

  await rm(log);
  process.env.STAND_IN_FAIL = '1';
  t.after(() => delete process.env.STAND_IN_FAIL);
  await assert.rejects(htmlToPng('<p>x</p>', { width: 10, height: 10, out: path.join(dir, 'y.png'), timeoutMs: 5000 }), /broken/);
  assert.equal((await profiles()).length, 1, 'a browser that fails is not tried again');
});

test('wireframes, contact sheet and comparisons come out as PNG files', { skip: none }, async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'playout-kit-test-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const wires = path.join(dir, 'wires');
  const shots = path.join(dir, 'shots');
  const compared = path.join(dir, 'compare');

  const layout = { screens: [...EXAMPLES.screens.slice(0, 2), { id: 'gap', states: [{ target: 'iphone', state: 'portrait' }] }] };
  const drawn = await renderWires(layout, { outDir: wires, states: [{ target: 'iphone', state: 'portrait' }, 'duo/closed'], scale: 1 });
  assert.deepEqual(drawn.map(f => `${f.screen} ${f.target}/${f.state} ${f.ok}`), [
    'today iphone/portrait true', 'today duo/closed true',
    'new-habit iphone/portrait true', 'new-habit duo/closed true',
    'gap iphone/portrait false',
  ]);
  assert.match(drawn[4].error, /no wireframe/);
  assert.equal(path.basename(drawn[1].file), 'today__duo__closed.png');
  assert.equal(wireName('today', 'duo', 'closed'), 'today__duo__closed.png');
  const size = frameSize('duo', 'closed', resolveWire(layout.screens[0], 'duo', 'closed', layout));
  assert.deepEqual(await pngSize(drawn[1].file), { width: Math.ceil(size.w * DV.EM), height: Math.ceil(size.h * DV.EM) });

  const good = drawn.filter(f => f.ok).map(f => f.file);
  const sheet = await contactSheet(good, { out: path.join(dir, 'sheet.png'), title: 'Test', columns: 2, scale: 1 });
  assert.deepEqual(await pngSize(sheet.file), { width: sheet.width, height: sheet.height });

  // Screenshots: two that match a wireframe, one with no wireframe.
  await htmlToPng('<p>app</p>', { width: 402, height: 874, out: path.join(shots, path.basename(good[0])) });
  await copyFile(good[1], path.join(shots, path.basename(good[1])));
  await copyFile(good[1], path.join(shots, 'extra__duo__closed.png'));
  const result = await compareAll({ wiresDir: wires, shotsDir: shots, outDir: compared });
  assert.equal(result.pairs.length, 2);
  assert.ok(result.pairs.every(p => p.ok), result.pairs.map(p => p.error).join('\n'));
  assert.equal(result.missingShots.length, 2);
  assert.deepEqual(result.missingWires, ['extra__duo__closed.png']);
  for (const pair of result.pairs) assert.ok((await pngSize(pair.file)).height > 960);
  const index = await readFile(result.index, 'utf8');
  for (const pair of result.pairs) assert.ok(index.includes(pair.name));
  assert.match(index, /Screenshots with no wireframe[\s\S]*extra__duo__closed\.png/);
  assert.doesNotMatch(index, /file:/, 'the page links to its pictures from where it lies');
});

test('compareAll with no screenshots at all still writes the index', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'playout-kit-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const result = await compareAll({ wiresDir: path.join(dir, 'a'), shotsDir: path.join(dir, 'b'), outDir: path.join(dir, 'c') });
  assert.deepEqual(result.pairs, []);
  assert.match(await readFile(result.index, 'utf8'), /No wireframe has a screenshot/);
});
