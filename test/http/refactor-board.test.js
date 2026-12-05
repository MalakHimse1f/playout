// PL-197: the refactor board reads what the refactor research wrote under refactor/, and serves its images as files.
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

/** Refactor research for "onboarding" that found five apps. */
function writeOnboardingBoard(dir, f) {
  const root = path.join(featureDir(dir, f), 'refactor');
  fs.mkdirSync(path.join(root, 'images'), { recursive: true });
  const groups = [{ id: 'yours', kind: 'yours', title: 'Yours' }];
  const cards = [];
  for (const n of [1, 2, 3]) {
    fs.writeFileSync(path.join(root, 'images', `yours-${n}.png`), png(39, 84));
    cards.push({ id: `yours-${n}`, kind: 'image', group: 'yours', image: `images/yours-${n}.png`, title: ['Create account', 'Verify email', 'Home'][n - 1], app: 'Yours' });
  }
  cards.push({ id: 'finding-account', kind: 'sticky', group: 'yours', label: 'Breaks convention', text: 'Asks for an account before showing any value' });
  for (const [id, title] of APPS) {
    groups.push({ id, kind: 'app', title, source: { name: 'Mobbin', url: `https://mobbin.com/apps/${id}` } });
    for (const n of [1, 2]) {
      fs.writeFileSync(path.join(root, 'images', `${id}-${n}.png`), png(39, 84));
      cards.push({ id: `${id}-${n}`, kind: 'image', group: id, image: `images/${id}-${n}.png`, title: `Step ${n}`, app: title, source: { name: 'Mobbin', url: `https://mobbin.com/screens/${id}-${n}` } });
    }
    cards.push({ id: `${id}-note`, kind: 'sticky', group: id, text: `${title} shows value first and asks for a name after` });
  }
  cards.push({ id: 'pattern-value-first', kind: 'sticky', label: 'Pattern', text: 'Value first: sign-up comes after the first session' });
  const arrows = [
    { id: 'a1', from: 'finding-account', to: { card: 'yours-1', side: 'top' } },
    { id: 'a2', from: { card: 'pattern-value-first' }, to: 'headspace-1' },
    { id: 'a3', from: 'pattern-value-first', to: 'calm' },
    { id: 'gone', from: 'pattern-value-first', to: 'nowhere' },
  ];
  fs.writeFileSync(path.join(root, 'board.json'), JSON.stringify({ title: 'Onboarding: yours vs 5 apps', about: 'onboarding', groups, cards, arrows }));
  return root;
}

test('the board shows your screens in one group and each app in its own, with its name and source', async (t) => {
  const { server, dir, f, base } = await world(t, { deps });
  assert.deepEqual((await call(server, 'GET', `${base}/refactor`)).json, { board: null }, 'no research yet');
  writeOnboardingBoard(dir, f);
  const { status, json: { board } } = await call(server, 'GET', `${base}/refactor`);
  assert.equal(status, 200);
  assert.deepEqual(board.groups.map((g) => [g.kind, g.title]), [['yours', 'Yours'], ...APPS.map(([, title]) => ['app', title])]);
  for (const g of board.groups.slice(1)) assert.deepEqual(g.source, { name: 'Mobbin', url: `https://mobbin.com/apps/${g.id}` });
  const shots = (group) => board.cards.filter((c) => c.group === group && c.kind === 'image');
  assert.deepEqual(shots('yours').map((c) => c.title), ['Create account', 'Verify email', 'Home']);
  for (const [id, title] of APPS) {
    assert.equal(shots(id).length, 2);
    assert.ok(shots(id).every((c) => c.app === title && c.source.name === 'Mobbin' && c.w === 39 && c.h === 84), 'each image has its app, source and size');
  }
  const finding = board.cards.find((c) => c.id === 'finding-account');
  assert.deepEqual([finding.kind, finding.group, finding.text], ['sticky', 'yours', 'Asks for an account before showing any value']);
  assert.deepEqual(board.arrows.map((a) => [a.from.id, a.to.id, a.to.side]), [['finding-account', 'yours-1', 'top'], ['pattern-value-first', 'headspace-1', 'auto'], ['pattern-value-first', 'calm', 'auto']], 'an arrow to nothing is left out');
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

  // A card may name an image Playout does not serve: it stays on the board, without a picture.
  const board = JSON.parse(fs.readFileSync(path.join(root, 'board.json'), 'utf8'));
  board.cards.push({ id: 'svg-card', kind: 'image', group: 'yours', image: 'images/trap.svg', title: 'Trap' });
  board.cards.push({ id: 'out-card', kind: 'image', group: 'yours', image: '../secret.png', title: 'Out' });
  board.groups.push({ id: 'evil', kind: 'app', title: 'Evil', source: { name: 'Evil', url: 'javascript:alert(1)' } });
  fs.writeFileSync(path.join(root, 'board.json'), JSON.stringify(board));
  const read = (await call(server, 'GET', `${base}/refactor`)).json.board;
  assert.deepEqual(read.cards.filter((c) => c.id.endsWith('-card')).map((c) => c.image), [null, null]);
  assert.deepEqual(read.groups.find((g) => g.id === 'evil').source, { name: 'Evil', url: '' }, 'only http and https links');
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
  board.cards.push({ id: 'page-card', kind: 'image', group: 'yours', image: 'images/page.png', title: 'Page' });
  fs.writeFileSync(path.join(root, 'board.json'), JSON.stringify(board));
  assert.equal((await call(server, 'GET', `${base}/refactor`)).json.board.cards.find((c) => c.id === 'page-card').image, null);

});

test('a link in refactor/images to a picture outside it is not followed', async (t) => {
  const { server, dir, f, base } = await world(t, { deps });
  const root = writeOnboardingBoard(dir, f);
  const board = JSON.parse(fs.readFileSync(path.join(root, 'board.json'), 'utf8'));
  const outside = path.join(dir, 'outside.png');
  fs.writeFileSync(outside, png(4, 4));
  try { fs.symlinkSync(outside, path.join(root, 'images', 'link.png')); } catch (error) { t.skip(`no symlinks here: ${error.code}`); return; }
  assert.equal((await call(server, 'GET', `${base}/refactor/images/link.png`)).status, 404);
  board.cards.push({ id: 'link-card', kind: 'image', group: 'yours', image: 'images/link.png', title: 'Link' });
  fs.writeFileSync(path.join(root, 'board.json'), JSON.stringify(board));
  assert.equal((await call(server, 'GET', `${base}/refactor`)).json.board.cards.find((c) => c.id === 'link-card').image, null);
});
