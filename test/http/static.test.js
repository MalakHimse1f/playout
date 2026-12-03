import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { tempDir, write } from '../server/helpers.js';
import { call, serve, world } from './helpers.test.js';

function webRoot(t) {
  const dir = tempDir(t);
  write(dir, {
    'index.html': '<!doctype html><title>Playout</title>',
    'app.js': 'export const a = 1;\n',
    'css/app.css': 'body{}',
    'data.json': '{}',
    'icon.svg': '<svg/>',
    'dot.png': 'png',
    'note.md': '# note',
    'font.woff2': 'woff',
  });
  return dir;
}

test('web files get their content type and are never cached', async (t) => {
  const server = await serve(t, { deps: { webDir: webRoot(t) } });
  const types = {
    'index.html': 'text/html', 'app.js': 'text/javascript', 'css/app.css': 'text/css', 'data.json': 'application/json',
    'icon.svg': 'image/svg+xml', 'dot.png': 'image/png', 'note.md': 'text/markdown', 'font.woff2': 'font/woff2',
  };
  for (const [file, type] of Object.entries(types)) {
    const response = await call(server, 'GET', `/web/${file}`);
    assert.equal(response.status, 200, file);
    assert.equal(response.headers['content-type'].split(';')[0], type, file);
    assert.equal(response.headers['cache-control'], 'no-cache', file);
    assert.equal(response.headers['x-content-type-options'], 'nosniff', file);
  }
});

test('core and kit modules are served as JavaScript', async (t) => {
  const server = await serve(t);
  for (const file of ['/core/record.js', '/core/validate.js', '/kits/devices/devices.js']) {
    const response = await call(server, 'GET', file);
    assert.equal(response.status, 200, file);
    assert.match(response.headers['content-type'], /^text\/javascript/, file);
    assert.match(response.text, /export/);
  }
  const css = await call(server, 'GET', '/kits/devices/devices.css');
  assert.match(css.headers['content-type'], /^text\/css/);
});

test('an unknown path returns the app; a missing file under a static root does not', async (t) => {
  const server = await serve(t, { deps: { webDir: webRoot(t) } });
  for (const url of ['/', '/p/abc/f/def', '/anything/else?x=1']) {
    const response = await call(server, 'GET', url);
    assert.equal(response.status, 200, url);
    assert.match(response.text, /<title>Playout/, url);
  }
  for (const url of ['/web/none.js', '/core/none.js', '/kits/none.js', '/kits/devices', '/api/none', '/files/none/none/out/a']) {
    const response = await call(server, 'GET', url);
    assert.equal(response.status, 404, url);
    assert.equal(typeof response.json.error, 'string', url);
  }
});

test('before the web app exists the root says so', async (t) => {
  const server = await serve(t, { deps: { webDir: tempDir(t) } });
  const response = await call(server, 'GET', '/');
  assert.equal(response.status, 404);
  assert.match(response.json.error, /web app/);
});

test('paths that climb, use backslashes or hold NUL are refused', async (t) => {
  const server = await serve(t, { deps: { webDir: webRoot(t) } });
  const bad = [
    '/web/../package.json', '/core/%2e%2e/%2e%2e/package.json', '/kits/..%2f..%2fpackage.json', '/web/%2E%2E%2Fserver/http.js',
    '/web/..%5c..%5cpackage.json', '/web/a%5cb.js', '/core/record.js%00', '/web/%zz', '/..', '/p/../../x',
  ];
  for (const url of bad) {
    const response = await call(server, 'GET', url);
    assert.equal(response.status, 400, url);
    assert.doesNotMatch(response.text, /"engines"/, url);
  }
  const stream = await call(server, 'GET', '/web/app.js::$DATA');
  assert.equal(stream.status, 400);
});

test('files of a feature folder are served and nothing outside it', async (t) => {
  const { server, p, f, dir } = await world(t);
  const feature = path.join(dir, '.playout', 'features', f);
  write(feature, { 'out/spec.md': '# spec', 'compare/index.html': '<script>alert(1)</script>', 'shots/a.png': 'png' });

  const spec = await call(server, 'GET', `/files/${p}/${f}/out/spec.md`);
  assert.equal(spec.status, 200);
  assert.equal(spec.text, '# spec');
  assert.match(spec.headers['content-type'], /^text\/markdown/);

  const page = await call(server, 'GET', `/files/${p}/${f}/compare/index.html`);
  assert.equal(page.status, 200);
  assert.equal(page.headers['content-security-policy'], 'sandbox allow-same-origin', 'pages written into a feature run no scripts');

  for (const url of [`/files/${p}/${f}/../../playout.json`, `/files/${p}/${f}/%2e%2e/%2e%2e/PROJECT.md`, `/files/${p}/..%2f${f}/out/spec.md`]) {
    assert.equal((await call(server, 'GET', url)).status, 400, url);
  }
  for (const url of [`/files/${p}/${f}/out/none.md`, `/files/${p}/${f}/out`, `/files/${p}/nope/out/spec.md`, `/files/nope/${f}/out/spec.md`, `/files/${p}/${f}`]) {
    assert.equal((await call(server, 'GET', url)).status, 404, url);
  }
});

test('a link that leads out of the feature folder is not followed', async (t) => {
  const { server, p, f, dir } = await world(t);
  const outside = tempDir(t);
  write(outside, { 'secret.txt': 'secret' });
  const link = path.join(dir, '.playout', 'features', f, 'out', 'away');
  fs.mkdirSync(path.dirname(link), { recursive: true });
  fs.symlinkSync(outside, link, 'junction');
  const response = await call(server, 'GET', `/files/${p}/${f}/out/away/secret.txt`);
  assert.equal(response.status, 404);
  assert.doesNotMatch(response.text, /secret"?$/);
});
