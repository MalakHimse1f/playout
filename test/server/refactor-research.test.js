// PL-196: Refactor UI/UX. The Mobbin access check runs against a fake Mobbin MCP server with the token from a fake
// credential store; the research run uses a fake agent and a fake capture, and writes research, images and board.json.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { boardOf, compareProblems, refactorBrief } from '../../src/core/refactor.js';
import { checkMobbin, searchMobbin } from '../../src/server/mobbin.js';
import { imageKind, refactorFolder, runRefactorResearch } from '../../src/server/refactor-research.js';
import { appAddress } from '../../src/server/capture.js';
import { readBoard } from '../../src/server/refactor.js';
import { makeFeature } from './helpers.js';
import { PNG, TOKEN, capturePlan, compared, conventions, examples, fakeCapture, fakeMobbin } from './refactor-fakes.js';

const secret = async (name) => (name === 'Playout Mobbin' ? TOKEN : null);
const noSecret = async () => null;

test('the access check reports no connection without reading anything from Mobbin', async (t) => {
  const mobbin = await fakeMobbin(t);
  const result = await checkMobbin({ url: mobbin.url, readSecret: noSecret });
  assert.deepEqual([result.ok, result.outcome], [false, 'unconfigured']);
  assert.equal(mobbin.seen.length, 0);
});

test('the access check initializes, lists tools and makes one small search under the owner\'s token', async (t) => {
  const mobbin = await fakeMobbin(t);
  const result = await checkMobbin({ url: mobbin.url, readSecret: secret });
  assert.deepEqual([result.ok, result.outcome], [true, 'connected'], result.message);
  assert.deepEqual(mobbin.seen.map((s) => s.method), ['initialize', 'notifications/initialized', 'tools/list', 'tools/call']);
  assert.equal(mobbin.seen.at(-1).session, 'session-1', 'the session from the event-stream reply is kept');
  assert.equal(mobbin.seen.at(-1).params.arguments.limit, 1);
  assert.ok(!JSON.stringify(result).includes(TOKEN), 'the token is never in what the check says');
});

test('the access check tells apart a refused token, a plan without search, no search tools, an empty search and no server', async (t) => {
  const plan = await fakeMobbin(t, { mode: 'plan' });
  const empty = await fakeMobbin(t, { mode: 'empty' });
  const none = await fakeMobbin(t, { mode: 'no-search' });
  const refused = await checkMobbin({ url: plan.url, readSecret: async () => 'wrong' });
  assert.deepEqual([refused.ok, refused.outcome], [false, 'expired']);
  const paid = await checkMobbin({ url: plan.url, readSecret: secret });
  assert.deepEqual([paid.ok, paid.outcome], [false, 'plan']);
  assert.match(paid.message, /requires a paid plan/, 'Mobbin\'s own words are shown');
  assert.equal((await checkMobbin({ url: none.url, readSecret: secret })).outcome, 'plan');
  const nothing = await checkMobbin({ url: empty.url, readSecret: secret });
  assert.deepEqual([nothing.ok, nothing.outcome], [true, 'no-matches'], 'a search that works and finds nothing is still access');
  const gone = await checkMobbin({ url: 'http://127.0.0.1:9/mcp', readSecret: secret });
  assert.deepEqual([gone.ok, gone.outcome], [false, 'transport']);
});

test('a Mobbin search gives each flow its app, link and ordered screens on iOS and the web', async (t) => {
  const mobbin = await fakeMobbin(t);
  const flows = await searchMobbin({ url: mobbin.url, readSecret: secret }, 'onboarding');
  assert.deepEqual(flows.map((f) => [f.app, f.platform, f.url, f.screens.length]), [['Headspace', 'ios', 'https://mobbin.com/flows/ios-1', 2], ['Notion', 'web', 'https://mobbin.com/flows/web-1', 2]]);
});

test('findings become a board: yours, a group per app with its source, pattern and break stickies with arrows', () => {
  const board = boardOf({
    about: 'onboarding', updated: '2026-12-05T10:00:00Z',
    yours: [{ id: 'welcome', title: 'Welcome', image: 'images/yours-welcome.png' }, { id: 'signup', title: 'Sign up', image: 'images/yours-signup.png' }],
    apps: [{ name: 'Duolingo', source: { name: 'UI Lane', url: 'https://uilane.com/x' }, different: 'Lesson first.', screens: [{ id: 's1', title: 'Pick', image: 'images/duolingo-1.png', source: { name: 'UI Lane', url: 'https://uilane.com/x' } }] }],
    patterns: [{ id: 'value-first', name: 'Value first', text: 'Try before sign up.', apps: ['duolingo'] }],
    breaks: [{ id: 'account-first', text: 'Account before value.', screens: ['signup'], pattern: 'value-first' }],
  });
  assert.deepEqual(board.groups.map((g) => [g.id, g.kind, g.title]), [['yours', 'yours', 'Yours'], ['app-duolingo', 'app', 'Duolingo']]);
  assert.deepEqual(board.groups[1].source, { name: 'UI Lane', url: 'https://uilane.com/x' });
  const ids = [...board.groups, ...board.cards].map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length, 'ids are unique across groups and cards');
  assert.ok(ids.every((id) => /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(id)));
  const sticky = board.cards.find((c) => c.label === 'Breaks convention');
  assert.deepEqual(board.arrows.filter((a) => a.from === sticky.id).map((a) => a.to), [{ card: 'yours-signup', side: 'auto' }], 'the break points at the screen it is about');
  assert.ok(board.arrows.some((a) => a.from === 'pattern-value-first' && a.to === 'app-duolingo'));
  assert.ok(board.cards.some((c) => c.group === 'app-duolingo' && c.kind === 'sticky' && c.text === 'Lesson first.'));
});

test('a comparison names only screens and apps that exist', () => {
  const value = compared();
  assert.deepEqual(compareProblems(value, { screens: ['welcome', 'signup', 'goals'], apps: ['Duolingo', 'Headspace', 'Calm'] }), []);
  const wrong = compareProblems({ ...value, breaks: [{ ...value.breaks[0], screens: ['home'], pattern: 'nope' }] }, { screens: ['welcome'], apps: ['Duolingo'] });
  assert.deepEqual(wrong.map((p) => p.path), ['breaks[0].screens', 'breaks[0].pattern', 'patterns[0].apps']);
});

test('only http and https app addresses are captured, and only images are kept', () => {
  assert.equal(appAddress('http://localhost:5173/')?.href, 'http://localhost:5173/');
  assert.equal(appAddress('file:///C:/x.html'), null);
  assert.equal(appAddress('javascript:alert(1)'), null);
  assert.equal(imageKind(PNG), 'png');
  assert.equal(imageKind(Buffer.from('<svg></svg>')), null);
  assert.match(refactorBrief({ about: 'onboarding', bothers: 'Too long' }), /onboarding[\s\S]*Too long/);
});

/** A feature in a project with code, its refactor run as the start route leaves it, and the fakes. */
async function refactorFeature(t, { script, run, mode = 'connected' }) {
  const feature = await makeFeature(t, { script, files: { 'web/app.js': 'export const steps = ["welcome", "signup", "goals"];\n' } });
  const mobbin = await fakeMobbin(t, { mode });
  const capture = fakeCapture();
  const folder = refactorFolder(feature.dir, feature.id);
  fs.mkdirSync(path.join(folder, 'images'), { recursive: true });
  fs.writeFileSync(path.join(folder, 'images', 'yours-upload-1.png'), PNG);
  fs.writeFileSync(path.join(folder, 'run.json'), JSON.stringify({
    about: 'onboarding', bothers: 'People drop off', library: 'mobbin', app: 'http://localhost:5173/', choice: null,
    access: { ok: true, outcome: 'connected' }, uploads: [{ id: 'upload-1', title: 'Paywall', file: 'yours-upload-1.png' }], state: 'running', now: [], steps: [], ...run,
  }));
  const deps = { ...feature.deps, captureApp: capture.captureApp, mobbin: { url: mobbin.url, readSecret: secret } };
  const events = [];
  const ctx = feature.open({ deps, onEvent: (e) => events.push(e) });
  return { ...feature, ctx, events, mobbin, capture, folder };
}

test('refactor research captures your screens, finds flows and examples in parallel, compares and writes the board', async (t) => {
  let active = 0;
  let most = 0;
  // Each worker holds on until the other has started (or 5 s pass), so a busy machine cannot make them look sequential.
  const parallel = (value) => async () => {
    active++; most = Math.max(most, active);
    for (const until = Date.now() + 5000; active < 2 && most < 2 && Date.now() < until;) await new Promise((r) => setTimeout(r, 10));
    active--; return value;
  };
  let base;
  const script = { capture: capturePlan, examples: (opts) => parallel(examples(base))(opts), conventions: parallel(conventions), compare: compared() };
  const f = await refactorFeature(t, { script });
  base = f.mobbin.base;
  const result = await runRefactorResearch(f.ctx);
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(f.agent.calls.map((c) => c.stage).sort(), ['capture', 'compare', 'conventions', 'examples']);
  assert.equal(most, 2, 'examples and conventions are researched at the same time');
  assert.equal(f.agent.calls.find((c) => c.stage === 'capture').tools, 'read', 'the capture plan reads the code');
  assert.equal(f.agent.calls.find((c) => c.stage === 'examples').tools, 'web');
  const compare = f.agent.calls.find((c) => c.stage === 'compare');
  assert.equal(compare.tools, 'read');
  assert.equal(compare.cwd, f.folder, 'the comparison opens the screenshots');
  assert.match(compare.prompt, /"file":"images\/yours-welcome\.png"/);
  assert.match(f.agent.calls.find((c) => c.stage === 'examples').prompt, /Already found on Mobbin[\s\S]*Headspace/);
  for (const call of f.agent.calls) assert.ok(!JSON.stringify(call).includes(TOKEN), 'the Mobbin token is never in a prompt');
  assert.deepEqual(f.capture.calls, [{ base: 'http://localhost:5173/', states: ['welcome', 'signup', 'goals'] }]);

  const run = JSON.parse(fs.readFileSync(path.join(f.folder, 'run.json'), 'utf8'));
  assert.equal(run.state, 'done');
  assert.deepEqual(run.now, []);
  assert.deepEqual(run.steps.map((s) => [s.id, s.state]), [['capture', 'done'], ['mobbin', 'done'], ['conventions', 'done'], ['examples', 'done'], ['images', 'done'], ['compare', 'done']]);
  assert.equal(run.steps[0].label, 'Captured 4 of your screens');
  assert.deepEqual(run.counts, { screens: 4, apps: 5, images: 5, patterns: 1, breaks: 1 });
  const labels = f.events.filter((e) => e.refactor).flatMap((e) => e.refactor.now.map((n) => n.label));
  for (const label of ['Capturing your onboarding screens', 'Finding onboarding flows on Mobbin', 'Comparing 5 apps with your onboarding']) assert.ok(labels.includes(label), `shows "${label}" while it runs`);

  const research = fs.readFileSync(path.join(f.folder, 'research.md'), 'utf8');
  for (const part of ['# Refactor research: onboarding', '## Patterns', '## Where yours breaks convention', '## Your screens', '## Examples and their sources', '### Headspace (ios)', '[Mobbin](https://mobbin.com/flows/ios-1)', '## Sources', '[NN/g onboarding](https://www.nngroup.com/articles/mobile-app-onboarding/)']) {
    assert.ok(research.includes(part), `research.md has ${part}`);
  }
  const images = fs.readdirSync(path.join(f.folder, 'images')).sort();
  assert.deepEqual(images, ['duolingo-1.png', 'headspace-1.png', 'headspace-2.png', 'notion-1.png', 'notion-2.png', 'yours-goals.png', 'yours-signup.png', 'yours-upload-1.png', 'yours-welcome.png']);
  const findings = JSON.parse(fs.readFileSync(path.join(f.folder, 'findings.json'), 'utf8'));
  const calm = findings.apps.find((a) => a.name === 'Calm');
  assert.deepEqual(calm.screens[0], { id: 's1', title: 'What brings you here', image: null, source: { name: 'ScreensDesign', url: 'https://screensdesign.com/apps/calm/' } }, 'a step without a usable image keeps its link');

  const board = JSON.parse(fs.readFileSync(path.join(f.folder, 'board.json'), 'utf8'));
  assert.equal(board.about, 'onboarding');
  assert.deepEqual(board.groups.map((g) => g.title), ['Yours', 'Headspace', 'Notion', 'Duolingo', 'Calm', 'Fabulous']);
  assert.equal(board.cards.filter((c) => c.group === 'yours').length, 4);
  for (const card of board.cards.filter((c) => c.kind === 'image' && c.image)) assert.ok(fs.existsSync(path.join(f.folder, card.image)), `${card.image} is on disk`);
  const sticky = board.cards.find((c) => c.label === 'Breaks convention');
  assert.ok(board.arrows.some((a) => a.from === sticky.id && a.to.card === 'yours-signup'));

  // The refactor board (PL-197) reads all of it: no group, card, image or arrow is dropped.
  const read = readBoard(f.dir, f.id);
  assert.deepEqual([read.groups.length, read.cards.length, read.arrows.length], [board.groups.length, board.cards.length, board.arrows.length]);
  assert.deepEqual(read.cards.filter((c) => c.kind === 'image').map((c) => c.image), board.cards.filter((c) => c.kind === 'image').map((c) => c.image?.replace('images/', '') ?? null));
});

test('without Mobbin access the run uses web sources only and never calls Mobbin', async (t) => {
  let base;
  const web = compared(['upload-1']);
  web.patterns[0].apps = ['Duolingo', 'Calm'];
  const script = { capture: capturePlan, examples: () => examples(base), conventions, compare: web };
  const f = await refactorFeature(t, { script, run: { choice: 'web', access: { ok: false, outcome: 'unconfigured' }, app: null } });
  base = f.mobbin.base;
  const result = await runRefactorResearch(f.ctx);
  assert.equal(result.ok, true, result.error);
  assert.equal(f.mobbin.seen.length, 0);
  assert.deepEqual(f.capture.calls, [], 'no app address: the uploads are the screens');
  const run = JSON.parse(fs.readFileSync(path.join(f.folder, 'run.json'), 'utf8'));
  assert.ok(!run.steps.some((s) => s.id === 'mobbin'));
  assert.equal(run.steps[0].label, 'Captured 1 of your screens');
});

test('a run whose comparison cannot be made fails and says so, and run.json never stays running', async (t) => {
  let base;
  const script = { capture: capturePlan, examples: () => examples(base), conventions, compare: { ok: false, text: '', error: 'the agent stopped', usage: {}, cost_usd: null } };
  const f = await refactorFeature(t, { script });
  base = f.mobbin.base;
  const result = await runRefactorResearch(f.ctx);
  assert.equal(result.ok, false);
  const run = JSON.parse(fs.readFileSync(path.join(f.folder, 'run.json'), 'utf8'));
  assert.equal(run.state, 'failed');
  assert.match(run.error, /Comparing failed/);
  assert.ok(!fs.existsSync(path.join(f.folder, 'board.json')));
});

test('the capture opens the app headless, follows the plan by selector and by text, and reports a blank page', async (t) => {
  const { findBrowser } = await import('../../src/server/raster.js');
  let browser;
  try { browser = findBrowser(); } catch { return t.skip('no Chrome-family browser here'); }
  const http = await import('node:http');
  const pages = {
    '/': '<!doctype html><main id="app"></main><script>const app=document.getElementById("app");const show=(s)=>{app.innerHTML=s==="welcome"?"<h1>Welcome</h1><button id=start>Get started</button>":"<h1>Your email</h1><input id=email placeholder=Email><button>Continue</button>";document.getElementById("start")?.addEventListener("click",()=>show("email"));};show("welcome");</script>',
    '/blank': '<!doctype html><body></body>',
  };
  const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(pages[req.url] ?? pages['/']); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const out = fs.mkdtempSync(path.join((await import('node:os')).tmpdir(), 'playout-capture-test-'));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  const shots = await (await import('../../src/server/capture.js')).captureApp({
    base: `http://127.0.0.1:${server.address().port}/`, browser, outDir: out,
    plan: { viewport: { w: 390, h: 844 }, states: [
      { id: 'welcome', title: 'Welcome' },
      { id: 'email', title: 'Email', actions: [{ do: 'click', target: '#start' }, { do: 'fill', target: 'Email', text: 'sam@example.com' }] },
      { id: 'blank', title: 'Blank', path: '/blank' },
      { id: 'away', title: 'Elsewhere', path: 'https://example.com/' },
    ] },
  });
  assert.deepEqual(shots.map((s) => [s.id, Boolean(s.file), s.error ?? null]), [['welcome', true, null], ['email', true, null], ['blank', false, 'the page showed nothing'], ['away', false, 'stays on the app\'s own address']]);
  assert.equal(imageKind(fs.readFileSync(shots[1].file)), 'png');
});

test('a refactor folder whose images/ is a link out of the feature is refused, and nothing outside is touched', async (t) => {
  let base;
  const script = { capture: capturePlan, examples: () => examples(base), conventions, compare: compared() };
  const f = await refactorFeature(t, { script });
  base = f.mobbin.base;
  const outside = fs.mkdtempSync(path.join((await import('node:os')).tmpdir(), 'playout-outside-'));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  fs.writeFileSync(path.join(outside, 'keep.png'), PNG);
  const images = path.join(f.folder, 'images');
  fs.rmSync(images, { recursive: true, force: true });
  fs.symlinkSync(outside, images, 'junction');
  const result = await runRefactorResearch(f.ctx);
  assert.equal(result.ok, false);
  assert.match(result.error, /link/);
  assert.deepEqual(fs.readdirSync(outside), ['keep.png'], 'the outside folder is unchanged');
  assert.equal(f.capture.calls.length, 0, 'nothing is captured into it');
});

test('an image file that is a link (symbolic or hard) is replaced, never written through', async (t) => {
  const { writeOwnFile } = await import('../../src/server/refactor-run.js');
  const outside = fs.mkdtempSync(path.join((await import('node:os')).tmpdir(), 'playout-outside-'));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  const target = path.join(outside, 'secret.txt');
  fs.writeFileSync(target, 'keep');
  const folder = path.join(outside, 'images');
  fs.mkdirSync(folder);
  const link = path.join(folder, 'yours-welcome.png');
  // A symbolic link needs a privilege Windows often withholds; a hard link to the same file shows the same thing.
  try { fs.symlinkSync(target, link, 'file'); } catch { fs.linkSync(target, link); }
  writeOwnFile(link, PNG);
  assert.equal(fs.readFileSync(target, 'utf8'), 'keep');
  assert.ok(!fs.lstatSync(link).isSymbolicLink());
  assert.deepEqual(fs.readFileSync(link), PNG);
});
