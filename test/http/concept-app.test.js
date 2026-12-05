// PL-185: Make it work turns a drawn concept into a working prototype, concepts/<n>/app/index.html, written by one agent
// (a fake here), served to the canvas sandboxed: its scripts run, but never with Playout's origin, cookies or API.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { appProblems, demoHtml, demoProblems } from '../../src/core/autopilot.js';
import { APP_POLICY, conceptsHttpPackage } from '../../src/server/concepts.js';
import { featureDir } from '../../src/server/store.js';
import { reply } from '../server/helpers.js';
import { call, finished, world } from './helpers.test.js';

const deps = { packages: [conceptsHttpPackage] };
const SCREEN = '<!doctype html><html><body><p data-el="balance-today">$1,240</p><button data-el="plan-purchase">+ Plan a purchase</button></body></html>';
const APP = '<!doctype html><html><body><main data-screen="ledger"><p data-el="balance-today">$1,240</p><button data-el="plan-purchase">+ Plan a purchase</button></main>'
  + '<script>let b=1240;document.querySelector(\'[data-el="plan-purchase"]\').onclick=()=>{b-=100;document.querySelector(\'[data-el="balance-today"]\').textContent="$"+b;};</script></body></html>';

// PL-208: the agent wires the drawn screens into a demo; Playout builds the page from them.
const WIRING = { start: 'ledger', taps: [{ screen: 'ledger', el: 'plan-purchase', set: [{ screen: 'ledger', el: 'balance-today', text: '$1,140' }] }] };
const DEMO = demoHtml([{ id: 'ledger', html: SCREEN }], WIRING, 'Runway');

/** A fake agent that replies with `value`, after `before` runs. */
const answers = (value, before) => () => { before?.(); return reply(value); };

/** A concept feature with one drawn concept on disk, as autopilot leaves it. */
async function drawnConcept(t, script = {}) {
  const w = await world(t, { over: { repo: null, kit: null }, script, deps });
  const made = await call(w.server, 'POST', `/api/projects/${w.p}/features`, { body: { brief: 'A personal finance app', size: 'concept', concept: { depth: 'shallow', market: false, primary: 'iphone/portrait' } } });
  assert.equal(made.status, 200, made.text);
  const f = made.json.record.id;
  const autopilot = path.join(featureDir(w.dir, f), 'autopilot');
  const folder = path.join(autopilot, 'concepts', '1');
  fs.mkdirSync(path.join(folder, 'screens'), { recursive: true });
  fs.writeFileSync(path.join(autopilot, 'run.json'), JSON.stringify({ state: 'done', assumptions: [] }));
  fs.writeFileSync(path.join(folder, 'concept.json'), JSON.stringify({ id: 'runway', name: 'Runway', pitch: 'p', wedge: 'w', direction: { name: 'Calm', tokens: {} }, screens: [{ id: 'ledger', title: 'Ledger', file: 'screens/ledger.html' }], revision: 1 }));
  fs.writeFileSync(path.join(folder, 'screens', 'ledger.html'), SCREEN);
  fs.writeFileSync(path.join(folder, 'spec.md'), '## Ledger\n\n### balance-today\nToday.\n\n### plan-purchase\nAdds a purchase.\n');
  return { ...w, f, folder, autopilot, base: `/api/projects/${w.p}/features/${f}` };
}

/** Every file under a folder, relative, with its text. */
const filesOf = (root) => Object.fromEntries(fs.readdirSync(root, { recursive: true }).filter((f) => fs.statSync(path.join(root, f)).isFile()).map((f) => [f, fs.readFileSync(path.join(root, f), 'utf8')]));

test('Make it work: one agent on the visual route builds the app, the job shows progress, and only app/index.html is written', async (t) => {
  const { server, base, folder, autopilot, agent } = await drawnConcept(t, { app: answers(WIRING) });
  const before = filesOf(autopilot);
  assert.equal((await call(server, 'GET', `${base}/concepts`)).json.concepts[0].app, null, 'no prototype yet');

  const started = await call(server, 'POST', `${base}/concepts/1/app`, { body: {} });
  assert.equal(started.status, 200, started.text);
  assert.deepEqual([started.json.job.kind, started.json.job.stage], ['concept-app', 'app']);
  const job = await finished(server, started.json.job.id);
  assert.equal(job.state, 'done', job.error);
  assert.ok(job.events.some((e) => e.app?.now?.[0]?.label === 'Building concept 1: Runway as a clickable demo'), 'the live list goes out with the job');
  assert.equal(job.events.findLast((e) => e.app).app.state, 'done');

  const calls = agent.calls.filter((c) => c.stage === 'app');
  assert.equal(calls.length, 1, 'one agent');
  assert.match(calls[0].prompt, /data-el="plan-purchase"/, 'it is given the drawn screens');
  assert.match(calls[0].prompt, /### plan-purchase/, 'and the spec');
  assert.match(calls[0].prompt, /^## device\niPhone 17, portrait/m);
  assert.match(calls[0].system, /Every drawn screen is reachable by taps from `start`/, 'and is told to reach every screen');
  // PL-208 (Lane): a quick clickable demo of the happy paths, not the app, written in one reply with no tools.
  assert.match(calls[0].system, /quick clickable demo/);
  assert.match(calls[0].system, /happy paths/);
  assert.match(calls[0].system, /no validation, no edge cases, no business logic/);
  assert.match(calls[0].system, /you write only how taps tie them together/);
  assert.match(calls[0].prompt, /taps/, 'it replies with taps, not the page');
  assert.equal(calls[0].tools, 'none');
  assert.equal(calls[0].timeoutMs, 20 * 60_000, "a stage's time, not a build's");

  const after = filesOf(autopilot);
  assert.deepEqual(Object.keys(after).filter((f) => before[f] !== after[f]), [path.join('concepts', '1', 'app', 'index.html')]);
  assert.equal(fs.readFileSync(path.join(folder, 'app', 'index.html'), 'utf8'), DEMO, 'the demo Playout built from the drawn screen and the taps');
  assert.match((await call(server, 'GET', `${base}/concepts`)).json.concepts[0].app, /^\d+$/, 'the canvas learns it has a prototype');

  const app = await call(server, 'GET', `${base}/concepts/1/app`);
  assert.equal(app.status, 200);
  assert.ok(app.text.startsWith(DEMO.replace('</body></html>', '')), 'served as written, its own script included');
  assert.match(app.text, /parent\.postMessage\(\{playout:'pick'/, 'the picker ties taps to the spec');
  assert.doesNotMatch(app.text.slice(DEMO.length - 14, -14), /preventDefault/, 'and lets the tap through to the demo');
  assert.match(app.text, /d\.playout==='work'/, 'and shows what an Ask change is working on (PL-184), as screens do');
});

test('Sandboxed: the prototype runs in an opaque origin with no network, no top navigation and no popups', async (t) => {
  const { server, base, folder } = await drawnConcept(t);
  fs.mkdirSync(path.join(folder, 'app'));
  fs.writeFileSync(path.join(folder, 'app', 'index.html'), '<body><script>fetch("/api/projects").then(r=>r.json()).then(parent.postMessage)</script></body>');
  const app = await call(server, 'GET', `${base}/concepts/1/app`);
  assert.equal(app.status, 200);
  const policy = app.headers['content-security-policy'];
  assert.equal(policy, APP_POLICY);
  const sandbox = /^sandbox ([^;]*);/.exec(policy)[1].split(/\s+/);
  assert.deepEqual(sandbox, ['allow-scripts', 'allow-forms'], 'no allow-same-origin: no Playout cookies, storage or page; no top navigation, no popups');
  const directives = Object.fromEntries(policy.split(';').slice(1).map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
  assert.deepEqual(directives['default-src'], ["'none'"], 'fetch, XHR, WebSocket, frames and workers fall back to none');
  for (const name of ['connect-src', 'frame-src', 'child-src', 'worker-src']) assert.equal(directives[name], undefined, `${name} is not opened`);
  assert.deepEqual(directives['form-action'], ["'none'"]);
  assert.ok(Object.values(directives).flat().every((v) => !/^(https?:|\*|'self')/.test(v)), 'no source reaches a server');

  // What a sandboxed page sends when it still tries: a null origin, which Playout's API refuses for writes.
  const write = await call(server, 'POST', `${base}/concepts/1/app`, { body: {}, headers: { origin: 'null' } });
  assert.equal(write.status, 403);
});

test('Make it work needs a drawn concept, and a reply that drops a data-el or loads from the network is sent back', async (t) => {
  const { server, base } = await drawnConcept(t);
  assert.equal((await call(server, 'POST', `${base}/concepts/2/app`, { body: {} })).status, 404);
  assert.equal((await call(server, 'GET', `${base}/concepts/1/app`)).status, 404, 'no prototype yet');
  const screens = [{ id: 'ledger', html: SCREEN }];
  assert.deepEqual(appProblems({ html: APP }, screens), []);
  // PL-208: every drawn screen is part of the app, its root marked with the screen's id.
  assert.match(appProblems({ html: APP.replace(' data-screen="ledger"', '') }, screens)[0].msg, /data-screen="<screen id>"; missing: ledger/);
  assert.match(appProblems({ html: APP }, [...screens, { id: 'settings', html: '<h1 data-el="balance-today">S</h1>' }])[0].msg, /missing: settings/);
  assert.match(appProblems({ html: '<p data-el="balance-today">x</p>' }, screens)[0].msg, /missing: plan-purchase/);
  assert.match(appProblems({ html: `${APP}<script src="https://cdn.example/x.js"></script>` }, screens)[0].msg, /network/);
  for (const out of ['<a href="/api/projects">x</a>', '<a href="other.html">x</a>', '<a href="#" target="_blank">x</a>', '<script>location.href="/api/me"</script>', '<script>window.location = "x"</script>', '<script>location.assign("x")</script>', '<script>window.open("x")</script>']) {
    assert.ok(appProblems({ html: APP + out }, screens).some((p) => /stay inside the app/.test(p.msg)), out);
  }
  for (const fine of ['<a href="#plan">x</a>', '<script>if (location.hash === "#a") go();</script>']) assert.deepEqual(appProblems({ html: APP + fine }, screens), [], fine);
});

test('Make it work is for concepts only', async (t) => {
  const { server, base } = await world(t, { deps });
  assert.equal((await call(server, 'POST', `${base}/concepts/1/app`, { body: {} })).status, 409);
});

test('a link standing in for app/ is never written through: refused up front, and checked again before the write', async (t) => {
  const outside = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'pl185-outside-'));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  let linkNow;
  const { server, base, folder } = await drawnConcept(t, { app: answers(WIRING, () => linkNow?.()) });
  fs.symlinkSync(outside, path.join(folder, 'app'));
  const refused = await call(server, 'POST', `${base}/concepts/1/app`, { body: {} });
  assert.equal(refused.status, 409);
  assert.match(refused.json.error, /link/);

  fs.rmSync(path.join(folder, 'app'));
  linkNow = () => fs.symlinkSync(outside, path.join(folder, 'app')); // app/ turns into a link while the agent works
  const started = await call(server, 'POST', `${base}/concepts/1/app`, { body: {} });
  assert.equal(started.status, 200, started.text);
  const job = await finished(server, started.json.job.id);
  assert.equal(job.state, 'failed');
  assert.match(job.error, /not written/);
  assert.deepEqual(fs.readdirSync(outside), [], 'nothing was written outside the concept folder');
});

test('a run whose reply never passes, or that is stopped, writes nothing', async (t) => {
  const { server, base, autopilot } = await drawnConcept(t, { app: answers({ start: 'nowhere', taps: [] }) });
  const before = filesOf(autopilot);
  const failed = await finished(server, (await call(server, 'POST', `${base}/concepts/1/app`, { body: {} })).json.job.id);
  assert.equal(failed.state, 'failed');
  assert.match(failed.error, /could not be built/);
  assert.equal(failed.events.findLast((e) => e.app).app.state, 'failed', 'the live list ends failed');
  assert.deepEqual(filesOf(autopilot), before);

  let started;
  const waiting = new Promise((resolve) => (started = resolve));
  const slow = await drawnConcept(t, { app: (opts) => new Promise((resolve) => { started(); opts.signal.addEventListener('abort', () => resolve(answers(WIRING)()), { once: true }); }) });
  const beforeSlow = filesOf(slow.autopilot);
  const job = (await call(slow.server, 'POST', `${slow.base}/concepts/1/app`, { body: {} })).json.job.id;
  await waiting;
  assert.equal((await call(slow.server, 'POST', `/api/jobs/${job}/stop`, { body: {} })).status, 200);
  const stopped = await finished(slow.server, job);
  assert.equal(stopped.state, 'stopped');
  assert.deepEqual(filesOf(slow.autopilot), beforeSlow, 'a reply that lands after Stop is not written');
});

test('review of PL-205: a concepts/ folder that is a link out is never built into, up front or right before the write', async (t) => {
  const outside = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'pl205-outside-'));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  const junction = (target, at) => fs.symlinkSync(target, at, process.platform === 'win32' ? 'junction' : 'dir');
  let linkNow;
  const { server, base, autopilot } = await drawnConcept(t, { app: () => { linkNow?.(); return reply(WIRING); } });
  const concepts = path.join(autopilot, 'concepts');
  fs.cpSync(concepts, outside, { recursive: true });
  const before = filesOf(outside);
  fs.rmSync(concepts, { recursive: true, force: true });
  junction(outside, concepts);
  const refused = await call(server, 'POST', `${base}/concepts/1/app`, { body: {} });
  assert.equal(refused.status, 409, refused.text);
  assert.match(refused.json.error, /link/);

  fs.rmSync(concepts, { recursive: true, force: true });
  fs.cpSync(outside, concepts, { recursive: true });
  linkNow = () => { fs.rmSync(concepts, { recursive: true, force: true }); junction(outside, concepts); }; // while the agent works
  const started = await call(server, 'POST', `${base}/concepts/1/app`, { body: {} });
  assert.equal(started.status, 200, started.text);
  const job = await finished(server, started.json.job.id);
  assert.equal(job.state, 'failed');
  assert.deepEqual(filesOf(outside), before, 'nothing was written outside the project');
});

test('PL-208: a demo is the drawn screens tied by taps; every screen must be reachable from the start', () => {
  const screens = [
    { id: 'ledger', html: '<!doctype html><html class="dark"><head><style>body{background:#111}</style></head><body class="x"><p data-el="balance">$1</p><button data-el="plan">Plan</button><a data-el="gear" href="#">S</a></body></html>' },
    { id: 'plan', html: '<body><input data-el="amount"><button data-el="save">Save</button></body>' },
    { id: 'settings', html: '<body><button data-el="close">Close</button></body>' },
  ];
  const wiring = { start: 'ledger', taps: [
    { screen: 'ledger', el: 'plan', go: 'plan' },
    { screen: 'plan', el: 'save', go: 'ledger', set: [{ screen: 'ledger', el: 'balance', text: '$0' }] },
    { screen: 'ledger', el: 'gear', go: 'settings' },
    { screen: 'settings', el: 'close', go: 'back' },
  ] };
  assert.deepEqual(demoProblems(wiring, screens), []);
  const unreached = { ...wiring, taps: wiring.taps.filter((t) => t.el !== 'gear') };
  assert.match(demoProblems(unreached, screens).at(-1).msg, /reachable by taps from "ledger"; no path reaches: settings/);
  assert.match(demoProblems({ ...wiring, start: 'home' }, screens)[0].msg, /start on a drawn screen/);
  assert.match(demoProblems({ ...wiring, taps: [...wiring.taps, { screen: 'plan', el: 'nope', go: 'ledger' }] }, screens)[0].msg, /no data-el "nope"/);
  assert.match(demoProblems({ ...wiring, taps: [...wiring.taps, { screen: 'plan', el: 'save', go: 'moon' }] }, screens)[0].msg, /go to a drawn screen or "back"/);

  const html = demoHtml(screens, wiring, 'Runway');
  assert.deepEqual(appProblems({ html }, screens), [], 'every data-el and screen is in it, nothing loads or leaves');
  assert.equal([...html.matchAll(/<template data-screen="/g)].length, 3, 'one template per drawn screen');
  assert.match(html, /<template data-screen="ledger" data-html="class=&quot;dark&quot;" data-body="class=&quot;x&quot;"><style>body\{background:#111\}<\/style><p data-el="balance">/, 'with its styles and the attributes of its html and body');
  assert.doesNotMatch(html, /<template[^>]*>[^]*<\/body>[^]*<\/template>/, 'no body tag inside a template');
});
