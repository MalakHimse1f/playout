// PL-182: the concepts canvas reads what autopilot wrote, and serves each screen sandboxed.
import assert from 'node:assert/strict';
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
  const nonce = /script-src 'nonce-([^']+)'/.exec(policy)?.[1];
  assert.ok(nonce && !/unsafe-inline/.test(/script-src[^;]*/.exec(policy)[0]), 'only scripts with the nonce run');
  assert.match(screen.text, /<script>fetch\("\/api\/me"\)<\/script>/, 'the screen is served as written');
  assert.equal(screen.text.split(`nonce="${nonce}"`).length, 2, 'the picker, and nothing else, carries the nonce');
  assert.ok(screen.text.indexOf(`nonce="${nonce}"`) < screen.text.indexOf('</body>'));

  for (const wrong of ['/concepts/1/screens/missing', '/concepts/1/screens/..%2Fconcept', '/concepts/9/screens/ledger', '/concepts/..%2F..%2Fx/screens/ledger']) {
    assert.ok([400, 404].includes((await call(server, 'GET', `${base}${wrong}`)).status), wrong);
  }
  const cookie = await join(server);
  assert.equal((await call(server, 'GET', `${base}/concepts`, { cookie, remote: '192.168.1.44' })).status, 200, 'a seated visitor reads them too');
});
