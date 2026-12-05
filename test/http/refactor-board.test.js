// PL-197: the refactor board reads what the refactor research wrote under refactor/, and serves its images as files.
// PL-212: board.json is a step matrix within the board's limits; a board in the first shape is still read.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import zlib from 'node:zlib';

import { imageSize, refactorHttpPackage } from '../../src/server/refactor.js';
import { featureDir } from '../../src/server/store.js';
import { call, world } from './helpers.test.js';

const deps = { packages: [refactorHttpPackage] };

/** A plain gray PNG of w × h. */
function png(w, h) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 'ascii');
    data.copy(out, 8);
    out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0;
  const raw = Buffer.alloc((w + 1) * h, 0xdd);
  for (let y = 0; y < h; y++) raw[y * (w + 1)] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const APPS = [['headspace', 'Headspace'], ['duolingo', 'Duolingo'], ['notion', 'Notion'], ['strava', 'Strava'], ['calm', 'Calm']];
const STEPS = [['account', 'Create account'], ['verify', 'Verify email'], ['home', 'Home']];

/** Refactor research for "onboarding" that found five apps, as a step matrix (PL-212). */
function writeOnboardingBoard(dir, f) {
  const root = path.join(featureDir(dir, f), 'refactor');
  fs.mkdirSync(path.join(root, 'images'), { recursive: true });
  const rows = [{ id: 'yours', kind: 'yours', title: 'Yours', screens: [] }];
  const cells = [];
  STEPS.forEach(([step, title], i) => {
    fs.writeFileSync(path.join(root, 'images', `yours-${i + 1}.png`), png(39, 84));
    rows[0].screens.push({ id: step, title, image: `images/yours-${i + 1}.png` });
    cells.push({ row: 'yours', step, screen: step });
  });
  for (const [id, title] of APPS) {
    const row = { id, kind: 'app', title, source: { name: 'Mobbin', url: `https://mobbin.com/apps/${id}` }, note: `${title} shows value first`, screens: [] };
    for (const n of [1, 2]) {
      fs.writeFileSync(path.join(root, 'images', `${id}-${n}.png`), png(39, 84));
      row.screens.push({ id: `s${n}`, title: `Step ${n}`, image: `images/${id}-${n}.png`, source: { name: 'Mobbin', url: `https://mobbin.com/screens/${id}-${n}` } });
    }
    rows.push(row);
    cells.push({ row: id, step: 'account', screen: 's1' }, { row: id, step: 'home', screen: 's2' });
  }
  const findings = [
    { id: 'account-first', text: 'Asks for an account before showing any value', row: 'yours', step: 'account' },
    { id: 'value-first', text: 'Shows a session before the account', row: 'headspace', step: 'account' },
  ];
  const arrows = [{ id: 'a1', from: 'value-first', to: { row: 'yours', step: 'home' }, label: 'skips ahead' }, { id: 'gone', from: 'account-first', to: { row: 'nowhere', step: 'home' } }];
  fs.writeFileSync(path.join(root, 'board.json'), JSON.stringify({
    title: 'Onboarding: yours vs 5 apps', about: 'onboarding', question: 'Account first or value first?', takeaway: 'Show a session before the account.',
    steps: STEPS.map(([id, title]) => ({ id, title })), rows, cells, findings, arrows,
  }));
  return root;
}

test('the board is a step matrix: yours first, an app per row, a screen per cell with its source and size', async (t) => {
  const { server, dir, f, base } = await world(t, { deps });
  assert.deepEqual((await call(server, 'GET', `${base}/refactor`)).json, { board: null }, 'no research yet');
  writeOnboardingBoard(dir, f);
  const { status, json: { board } } = await call(server, 'GET', `${base}/refactor`);
  assert.equal(status, 200);
  assert.deepEqual([board.question, board.takeaway], ['Account first or value first?', 'Show a session before the account.']);
  assert.deepEqual(board.steps.map((s) => s.title), ['Create account', 'Verify email', 'Home']);
  assert.deepEqual(board.rows.map((r) => [r.kind, r.title, r.more]), [['yours', 'Yours', false], ...APPS.map(([, title], i) => ['app', title, i >= 3])], 'three apps in the overview, the rest a click away');
  for (const r of board.rows.slice(1)) {
    assert.deepEqual(r.source, { name: 'Mobbin', url: `https://mobbin.com/apps/${r.id}` });
    assert.ok(r.screens.every((s) => s.source.name === 'Mobbin' && s.w === 39 && s.h === 84 && s.image), 'each screen has its source, size and file');
  }
  assert.deepEqual(board.rows[0].screens.map((s) => s.title), ['Create account', 'Verify email', 'Home']);
  assert.equal(board.cells.length, 3 + APPS.length * 2);
  assert.deepEqual(board.findings.map((x) => [x.row, x.step]), [['yours', 'account'], ['headspace', 'account']]);
  assert.deepEqual(board.arrows.map((a) => [a.from, a.to]), [['value-first', { row: 'yours', step: 'home' }]], 'an arrow to nothing is left out');
});

test('an over-full board.json is drawn within the limits: the first findings, short, one arrow each', async (t) => {
  const { server, dir, f, base } = await world(t, { deps });
  const root = writeOnboardingBoard(dir, f);
  const board = JSON.parse(fs.readFileSync(path.join(root, 'board.json'), 'utf8'));
  board.findings = [
    { id: 'f1', text: 'one two three four five six seven eight nine ten eleven twelve thirteen', row: 'yours', step: 'account' },
    { id: 'f2', text: 'On an app past the overview', row: 'calm', step: 'account' },
    { id: 'f3', text: 'Second', row: 'duolingo', step: 'account' },
    { id: 'f4', text: 'Third', row: 'notion', step: 'home' },
    { id: 'f5', text: 'Fourth', row: 'yours', step: 'home' },
  ];
  board.arrows = [{ id: 'x1', from: 'f1', to: { row: 'duolingo', step: 'account' } }, { id: 'x2', from: 'f1', to: { row: 'notion', step: 'home' } }, { id: 'x3', from: 'f3', to: { row: 'duolingo', step: 'account' } }];
  board.steps.push(...['a', 'b', 'c', 'd'].map((id) => ({ id, title: id })));
  fs.writeFileSync(path.join(root, 'board.json'), JSON.stringify(board));
  const read = (await call(server, 'GET', `${base}/refactor`)).json.board;
  assert.equal(read.steps.length, 6);
  assert.deepEqual(read.findings.map((x) => [x.id, x.text]), [['f1', 'one two three four five six seven eight nine ten eleven twelve…'], ['f3', 'Second'], ['f4', 'Third']]);
  assert.deepEqual(read.arrows.map((a) => a.id), ['x1'], 'one arrow per finding, none to its own cell');
  assert.ok(!JSON.stringify(read).includes('legend'));
});

test('a board in the first shape (groups, cards, arrows) is read as a matrix, its screens lined up by order', async (t) => {
  const { server, dir, f, base } = await world(t, { deps });
  const root = path.join(featureDir(dir, f), 'refactor');
  fs.mkdirSync(path.join(root, 'images'), { recursive: true });
  fs.writeFileSync(path.join(root, 'images', 'y1.png'), png(39, 84));
  const cards = [
    { id: 'y1', kind: 'image', group: 'yours', image: 'images/y1.png', title: 'Welcome' },
    { id: 'y2', kind: 'image', group: 'yours', image: 'images/y2.png', title: 'Sign up' },
    { id: 'h1', kind: 'image', group: 'headspace', image: null, title: 'Start', source: { name: 'Mobbin', url: 'https://mobbin.com/x' } },
    { id: 'h-note', kind: 'sticky', group: 'headspace', label: 'Different', text: 'A session first.' },
    { id: 'pattern', kind: 'sticky', label: 'Pattern', text: 'Value first' },
    { id: 'break', kind: 'sticky', label: 'Breaks convention', text: 'Asks for an account first' },
  ];
  const arrows = [{ id: 'a1', from: 'break', to: { card: 'y2', side: 'auto' } }, { id: 'a2', from: 'pattern', to: 'headspace', label: 'shows it' }];
  fs.writeFileSync(path.join(root, 'board.json'), JSON.stringify({ title: 'Old', about: 'onboarding', groups: [{ id: 'yours', kind: 'yours', title: 'Yours' }, { id: 'headspace', kind: 'app', title: 'Headspace', source: { name: 'Mobbin', url: 'https://mobbin.com/h' } }], cards, arrows }));
  const board = (await call(server, 'GET', `${base}/refactor`)).json.board;
  assert.equal(board.legacy, true);
  assert.deepEqual(board.steps.map((s) => s.title), ['Welcome', 'Sign up']);
  assert.deepEqual(board.rows.map((r) => [r.title, r.screens.length, r.note]), [['Yours', 2, ''], ['Headspace', 1, 'A session first.']]);
  assert.deepEqual(board.cells.map((c) => [c.row, c.step, c.screen]), [['yours', 'step-1', 'y1'], ['yours', 'step-2', 'y2']], 'an app\'s screen with no image stays in its flow, not in a cell');
  assert.deepEqual(board.findings.map((x) => [x.text, x.row, x.step]), [['Asks for an account first', 'yours', 'step-2']], 'the break, on the screen its arrow pointed at; no pattern stickies');
  assert.deepEqual(board.arrows, []);
  assert.equal(board.rows[0].screens[0].image, 'y1.png');
});

test('a first-shape break pointing at several screens is kept on one the board shows', async (t) => {
  const { server, dir, f, base } = await world(t, { deps });
  const root = path.join(featureDir(dir, f), 'refactor');
  fs.mkdirSync(root, { recursive: true });
  const cards = Array.from({ length: 8 }, (_, i) => ({ id: `y${i + 1}`, kind: 'image', group: 'yours', image: `images/y${i + 1}.png`, title: `Screen ${i + 1}` }));
  cards.push({ id: 'break', kind: 'sticky', label: 'Breaks convention', text: 'Asks for the bank twice' });
  const arrows = [{ id: 'a1', from: 'break', to: { card: 'y8', side: 'auto' } }, { id: 'a2', from: 'break', to: { card: 'y2', side: 'auto' } }];
  fs.writeFileSync(path.join(root, 'board.json'), JSON.stringify({ title: 'Old', about: 'onboarding', groups: [{ id: 'yours', kind: 'yours', title: 'Yours' }], cards, arrows }));
  const board = (await call(server, 'GET', `${base}/refactor`)).json.board;
  assert.equal(board.steps.length, 6);
  assert.equal(board.rows[0].screens.length, 8, 'the whole flow is kept');
  assert.deepEqual(board.findings.map((x) => [x.text, x.step]), [['Asks for the bank twice', 'step-2']]);
});

test('images are served as files from refactor/images and nothing else', async (t) => {
  const { server, dir, f, base } = await world(t, { deps });
  const root = writeOnboardingBoard(dir, f);
  const image = await call(server, 'GET', `${base}/refactor/images/yours-1.png`);
  assert.equal(image.status, 200);
  assert.equal(image.headers['content-type'], 'image/png');
  assert.match(image.headers['content-security-policy'], /default-src 'none'.*sandbox/);

  fs.writeFileSync(path.join(root, 'images', 'trap.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  fs.writeFileSync(path.join(root, 'secret.png'), png(2, 2));
  for (const wrong of ['trap.svg', '..%2Fsecret.png', '..%2Fboard.json', 'missing.png', '.hidden.png']) {
    assert.ok([400, 404].includes((await call(server, 'GET', `${base}/refactor/images/${wrong}`)).status), wrong);
  }

  // A screen may name an image Playout does not serve: it stays on the board, without a picture.
  const board = JSON.parse(fs.readFileSync(path.join(root, 'board.json'), 'utf8'));
  board.rows[0].screens.push({ id: 'svg-card', image: 'images/trap.svg', title: 'Trap' }, { id: 'out-card', image: '../secret.png', title: 'Out' });
  board.rows.push({ id: 'evil', kind: 'app', title: 'Evil', source: { name: 'Evil', url: 'javascript:alert(1)' }, screens: [] });
  fs.writeFileSync(path.join(root, 'board.json'), JSON.stringify(board));
  const read = (await call(server, 'GET', `${base}/refactor`)).json.board;
  assert.deepEqual(read.rows[0].screens.filter((c) => c.id.endsWith('-card')).map((c) => c.image), [null, null]);
  assert.deepEqual(read.rows.find((g) => g.id === 'evil').source, { name: 'Evil', url: '' }, 'only http and https links');
});

test('image sizes are read from PNG, GIF, JPEG and WebP headers', (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const write = (name, bytes) => { const file = path.join(folder, name); fs.writeFileSync(file, bytes); return file; };
  assert.deepEqual(imageSize(write('a.png', png(390, 844))), { w: 390, h: 844, type: 'image/png' });
  const gif = Buffer.from('GIF89a\x00\x00\x00\x00', 'binary'); gif.writeUInt16LE(320, 6); gif.writeUInt16LE(640, 8);
  assert.deepEqual(imageSize(write('a.gif', gif)), { w: 320, h: 640, type: 'image/gif' });
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x03, 0x4c, 0x01, 0x86, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(imageSize(write('a.jpg', jpg)), { w: 390, h: 844, type: 'image/jpeg' });
  const webp = Buffer.alloc(30); webp.write('RIFF', 0); webp.write('WEBP', 8); webp.write('VP8X', 12); webp.writeUIntLE(389, 24, 3); webp.writeUIntLE(843, 27, 3);
  assert.deepEqual(imageSize(write('a.webp', webp)), { w: 390, h: 844, type: 'image/webp' });
  assert.equal(imageSize(write('a.txt', Buffer.from('not an image'))), null);
});

test('an image is served only when its bytes are the image its name says', async (t) => {
  const { server, dir, f, base } = await world(t, { deps });
  const root = writeOnboardingBoard(dir, f);
  // A page named like a picture, and a GIF named like a PNG.
  fs.writeFileSync(path.join(root, 'images', 'page.png'), '<html><script>fetch("/api/me")</script></html>');
  fs.writeFileSync(path.join(root, 'images', 'gif.png'), Buffer.from('GIF89a  ', 'binary'));
  for (const name of ['page.png', 'gif.png']) assert.equal((await call(server, 'GET', `${base}/refactor/images/${name}`)).status, 404, name);

  const board = JSON.parse(fs.readFileSync(path.join(root, 'board.json'), 'utf8'));
  board.rows[0].screens.push({ id: 'page-card', image: 'images/page.png', title: 'Page' });
  fs.writeFileSync(path.join(root, 'board.json'), JSON.stringify(board));
  assert.equal((await call(server, 'GET', `${base}/refactor`)).json.board.rows[0].screens.find((c) => c.id === 'page-card').image, null);

});

test('a link in refactor/images to a picture outside it is not followed', async (t) => {
  const { server, dir, f, base } = await world(t, { deps });
  const root = writeOnboardingBoard(dir, f);
  const board = JSON.parse(fs.readFileSync(path.join(root, 'board.json'), 'utf8'));
  const outside = path.join(dir, 'outside.png');
  fs.writeFileSync(outside, png(4, 4));
  try { fs.symlinkSync(outside, path.join(root, 'images', 'link.png')); } catch (error) { t.skip(`no symlinks here: ${error.code}`); return; }
  assert.equal((await call(server, 'GET', `${base}/refactor/images/link.png`)).status, 404);
  board.rows[0].screens.push({ id: 'link-card', image: 'images/link.png', title: 'Link' });
  fs.writeFileSync(path.join(root, 'board.json'), JSON.stringify(board));
  assert.equal((await call(server, 'GET', `${base}/refactor`)).json.board.rows[0].screens.find((c) => c.id === 'link-card').image, null);
});
