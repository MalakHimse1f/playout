// PL-182: the concepts canvas reads what autopilot wrote, and serves each screen sandboxed.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { conceptsHttpPackage } from '../../src/server/concepts.js';
import { featureDir } from '../../src/server/store.js';
import { call, join, world } from './helpers.test.js';

const deps = { packages: [conceptsHttpPackage] };

function writeConcepts(dir, f, names) {
  const root = path.join(featureDir(dir, f), 'autopilot');
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, 'run.json'), JSON.stringify({ state: 'done', assumptions: [{ question: 'Who is the target user?', answer: 'Freelancers', why: 'The brief says so.' }] }));
  fs.writeFileSync(path.join(root, 'research.md'), '# Research\n\nYNAB, Copilot.');
  names.forEach((name, i) => {
    const c = path.join(root, 'concepts', String(i + 1));
    fs.mkdirSync(path.join(c, 'screens'), { recursive: true });
    fs.writeFileSync(path.join(c, 'concept.json'), JSON.stringify({ id: name.toLowerCase(), name, pitch: 'p', wedge: 'w', direction: { name: 'Quiet ledger', tokens: { bg: '#fff' } }, screens: [{ id: 'ledger', title: 'Ledger', file: 'screens/ledger.html' }], revision: 1 }));
    fs.writeFileSync(path.join(c, 'screens', 'ledger.html'), '<!doctype html><html><body><p data-el="balance-today">$1,240</p><script>fetch("/api/me")</script></body></html>');
    fs.writeFileSync(path.join(c, 'spec.md'), '## Ledger\n\n### balance-today\nEnding balance for today.\n');
  });
}

test('the canvas lists each concept autopilot drew, with its spec, research and assumptions', async (t) => {
  const { server, dir, f, base } = await world(t, { deps });
  assert.deepEqual((await call(server, 'GET', `${base}/concepts`)).json.concepts, [], 'nothing drawn yet');
  writeConcepts(dir, f, ['Runway', 'Daybook', 'What-if']);
  const { json, status } = await call(server, 'GET', `${base}/concepts`);
  assert.equal(status, 200);
  assert.deepEqual(json.concepts.map((c) => [c.n, c.name, c.screens.map((s) => s.id)]), [[1, 'Runway', ['ledger']], [2, 'Daybook', ['ledger']], [3, 'What-if', ['ledger']]]);
  assert.match(json.concepts[0].spec, /### balance-today/);
  assert.equal(json.state, 'done');
  assert.equal(json.assumptions[0].question, 'Who is the target user?');
  assert.match(json.research, /YNAB/);
});

test('a screen runs in an opaque origin: its own scripts never run, only the picker, and it has no network', async (t) => {
  const { server, dir, f, base } = await world(t, { share: true, deps });
  writeConcepts(dir, f, ['Runway']);
  const screen = await call(server, 'GET', `${base}/concepts/1/screens/ledger`);
  assert.equal(screen.status, 200, screen.text);
  const policy = screen.headers['content-security-policy'];
  assert.match(policy, /^sandbox allow-scripts;/);
  assert.doesNotMatch(policy, /allow-same-origin|allow-top-navigation|allow-forms|allow-popups/);
  assert.match(policy, /default-src 'none'/, 'no fetch, no frames, no images from anywhere');
  const scripts = /script-src ([^;]*)/.exec(policy)[1].trim().split(/\s+/);
  assert.equal(scripts.length, 1, 'one script source, no nonce and no unsafe-inline');
  const hash = /^'sha256-([^']+)'$/.exec(scripts[0])?.[1];
  const picker = /<script>((?:(?!<\/script>)[\s\S])*)<\/script><\/body>/.exec(screen.text)?.[1];
  assert.ok(picker, 'the picker sits just before </body>');
  assert.equal(crypto.createHash('sha256').update(picker).digest('base64'), hash, 'only the picker\'s exact text may run');
  assert.notEqual(crypto.createHash('sha256').update('fetch("/api/me")').digest('base64'), hash);
  assert.match(screen.text, /<script>fetch\("\/api\/me"\)<\/script>/, 'the screen is served as written');

  for (const wrong of ['/concepts/1/screens/missing', '/concepts/1/screens/..%2Fconcept', '/concepts/9/screens/ledger', '/concepts/..%2F..%2Fx/screens/ledger']) {
    assert.ok([400, 404].includes((await call(server, 'GET', `${base}${wrong}`)).status), wrong);
  }
  const cookie = await join(server);
  assert.equal((await call(server, 'GET', `${base}/concepts`, { cookie, remote: '192.168.1.44' })).status, 200, 'a seated visitor reads them too');
});

test('a screen left open before the picker cannot borrow what lets the picker run', async (t) => {
  const { server, dir, f, base } = await world(t, { deps });
  writeConcepts(dir, f, ['Runway']);
  const file = path.join(featureDir(dir, f), 'autopilot/concepts/1/screens/ledger.html');
  fs.writeFileSync(file, '<body><p data-el="x">x</p><script src="data:,parent.postMessage(1,\'*\')" x=</body>');
  const one = await call(server, 'GET', `${base}/concepts/1/screens/ledger`);
  const two = await call(server, 'GET', `${base}/concepts/1/screens/ledger`);
  const policy = one.headers['content-security-policy'];
  assert.equal(policy, two.headers['content-security-policy'], 'the same policy every time: nothing per request to capture');
  assert.doesNotMatch(policy, /nonce|script-src[^;]*unsafe/);
  assert.doesNotMatch(one.text, /nonce=/, 'the page carries no token a dangling attribute could take');
});

test('a screen, spec or concept that links outside its concept folder is not read', async (t) => {
  const { server, dir, f, base } = await world(t, { deps });
  writeConcepts(dir, f, ['Runway', 'Daybook']);
  const outside = path.join(dir, 'secret');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'page.html'), '<p>secret page</p>');
  fs.writeFileSync(path.join(outside, 'spec.md'), 'secret spec');
  const concepts = path.join(featureDir(dir, f), 'autopilot/concepts');
  // A concept folder that is a link (a junction on Windows, which needs no privileges): checked on every system.
  fs.cpSync(path.join(concepts, '2'), path.join(outside, 'c2'), { recursive: true });
  fs.rmSync(path.join(concepts, '2'), { recursive: true });
  fs.symlinkSync(path.join(outside, 'c2'), path.join(concepts, '2'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal((await call(server, 'GET', `${base}/concepts/2/screens/ledger`)).status, 404);
  assert.deepEqual((await call(server, 'GET', `${base}/concepts`)).json.concepts.map((c) => c.n), [1], 'the linked concept is left out');

  const screen = path.join(concepts, '1/screens/ledger.html');
  const drawn = fs.readFileSync(screen);
  fs.rmSync(screen);
  try { fs.symlinkSync(path.join(outside, 'page.html'), screen); } catch (error) {
    if (error.code !== 'EPERM') throw error;
    fs.writeFileSync(screen, drawn);
    return t.skip('file links need privileges here (Windows without Developer Mode); the linked concept folder was checked');
  }
  fs.rmSync(path.join(concepts, '1/spec.md'));
  fs.symlinkSync(path.join(outside, 'spec.md'), path.join(concepts, '1/spec.md'));

  assert.equal((await call(server, 'GET', `${base}/concepts/1/screens/ledger`)).status, 404);
  const { json } = await call(server, 'GET', `${base}/concepts`);
  assert.deepEqual(json.concepts.map((c) => [c.n, c.spec]), [[1, '']], 'the linked spec reads as none, the linked concept is left out');

  fs.rmSync(screen);
  fs.symlinkSync(path.join(concepts, '1/screens/other.html'), screen);
  fs.writeFileSync(path.join(concepts, '1/screens/other.html'), '<p>inside</p>');
  assert.equal((await call(server, 'GET', `${base}/concepts/1/screens/ledger`)).status, 200, 'a link inside the folder is fine');
});
