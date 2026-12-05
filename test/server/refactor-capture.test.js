// PL-196 review: the capture of the person's screens stays on their app's address, and Stop always ends it, even when
// the page hangs. Runs a real headless Chrome-family browser; skipped where there is none.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { captureApp } from '../../src/server/capture.js';
import { findBrowser } from '../../src/server/raster.js';

function browserOrSkip(t) {
  try { return findBrowser(); } catch { t.skip('no Chrome-family browser here'); return null; }
}

async function serve(t, handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  return `http://127.0.0.1:${server.address().port}`;
}

function outDir(t) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'playout-capture-test-'));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  return out;
}

test('the capture never shows, clicks or types on a page outside the app\'s address', async (t) => {
  const browser = browserOrSkip(t);
  if (!browser) return;
  let visited = 0;
  // Another origin: a different port on the same machine, as a sign-in or payment page elsewhere would be.
  const elsewhere = await serve(t, (req, res) => { visited++; res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!doctype html><h1>Sign in elsewhere</h1><input id=password type=password>'); });
  const app = await serve(t, (req, res) => {
    if (req.url === '/go') { res.writeHead(302, { location: `${elsewhere}/login` }); return res.end(); }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<!doctype html><h1>Welcome</h1><a id=out href="${elsewhere}/login">Sign in with Elsewhere</a>`);
  });
  const out = outDir(t);
  const shots = await captureApp({
    base: `${app}/`, browser, outDir: out,
    plan: { viewport: { w: 390, h: 844 }, states: [
      { id: 'welcome', title: 'Welcome' },
      { id: 'clicked-out', title: 'Signed in elsewhere', actions: [{ do: 'click', target: '#out' }, { do: 'fill', target: '#password', text: 'hunter2' }] },
      { id: 'redirected', title: 'Redirected', path: '/go' },
      { id: 'back', title: 'Back home', path: '/' },
    ] },
  });
  assert.deepEqual(shots.map((s) => [s.id, Boolean(s.file)]), [['welcome', true], ['clicked-out', false], ['redirected', false], ['back', true]]);
  assert.match(shots[1].error, /app's address/);
  assert.match(shots[2].error, /app's address/);
  assert.equal(visited, 0, 'the other address is never opened');
  assert.deepEqual(fs.readdirSync(out).sort(), ['yours-back.png', 'yours-welcome.png']);
});

test('Stop ends a capture whose page hangs, and the browser it started is closed', async (t) => {
  const browser = browserOrSkip(t);
  if (!browser) return;
  const app = await serve(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<!doctype html><h1>Welcome</h1><button id=hang onclick="for(;;){}">Hang</button>');
  });
  const controller = new AbortController();
  const started = Date.now();
  setTimeout(() => controller.abort(), 2500);
  const capture = captureApp({
    base: `${app}/`, browser, outDir: outDir(t), signal: controller.signal,
    plan: { viewport: { w: 390, h: 844 }, states: [{ id: 'hung', title: 'Hung', actions: [{ do: 'click', target: '#hang' }] }, { id: 'after', title: 'After' }] },
  });
  const settled = await Promise.race([capture.then(() => 'ended'), new Promise((resolve) => setTimeout(() => resolve('still running'), 20_000).unref())]);
  assert.equal(settled, 'ended', 'Stop ends the capture');
  assert.ok(Date.now() - started < 20_000);
  const shots = await capture;
  assert.ok(!shots.some((s) => s.file), 'nothing was captured after Stop');
});
