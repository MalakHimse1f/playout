// PL-196: Refactor UI/UX. The Mobbin access check runs against a fake Mobbin MCP server with the token from a fake
// credential store; the research run uses a fake agent and a fake capture, and writes research, images and board.json.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { BOARD_LIMITS, boardOf, budgetProblems, compareProblems, exampleProblems, refactorBrief, shortText } from '../../src/core/refactor.js';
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

const YOURS = [{ id: 'welcome', title: 'Welcome', image: 'images/yours-welcome.png' }, { id: 'signup', title: 'Sign up', image: 'images/yours-signup.png' }];
const DUO = { name: 'Duolingo', source: { name: 'UI Lane', url: 'https://uilane.com/x' }, different: 'Lesson first.', screens: [{ id: 's1', title: 'Pick', image: 'images/duolingo-1.png', source: { name: 'UI Lane', url: 'https://uilane.com/x' } }, { id: 's2', title: 'Lesson', image: null, source: { name: 'UI Lane', url: 'https://uilane.com/x' } }] };
const app = (name) => ({ name, source: { name: 'Mobbin', url: `https://mobbin.com/${name}` }, screens: [{ id: 's1', title: 'Start', image: null, source: { name: 'Mobbin', url: '' } }] });

test('findings become a step matrix: yours first, a row per app, a screen per cell, each finding in its cell, no arrows', () => {
  const board = boardOf({
    about: 'onboarding', updated: '2026-12-05T10:00:00Z', question: 'Try first?', takeaway: 'Let people try first.',
    yours: YOURS, apps: [DUO], steps: [{ id: 'start', title: 'Get started', yours: 'welcome' }, { id: 'account', title: 'Account', yours: 'signup' }],
    cells: [{ app: 'duolingo', step: 'start', screen: 's1' }],
    findings: [{ id: 'account-first', text: 'Account before value.', app: 'Yours', step: 'account' }, { id: 'lesson', text: 'A lesson first.', app: 'Duolingo', step: 'start' }],
  });
  assert.deepEqual([board.question, board.takeaway], ['Try first?', 'Let people try first.']);
  assert.deepEqual(board.rows.map((r) => [r.id, r.kind, r.title, r.screens.length]), [['yours', 'yours', 'Yours', 2], ['app-duolingo', 'app', 'Duolingo', 2]]);
  assert.deepEqual(board.rows[1].source, { name: 'UI Lane', url: 'https://uilane.com/x' });
  assert.equal(board.rows[1].note, 'Lesson first.', 'what an app does differently is its row\'s note, not a sticky');
  assert.deepEqual(board.steps, [{ id: 'step-start', title: 'Get started' }, { id: 'step-account', title: 'Account' }]);
  assert.deepEqual(board.cells, [{ row: 'yours', step: 'step-start', screen: 'welcome' }, { row: 'yours', step: 'step-account', screen: 'signup' }, { row: 'app-duolingo', step: 'step-start', screen: 's1' }]);
  assert.deepEqual(board.findings.map((f) => [f.row, f.step, f.text]), [['yours', 'step-account', 'Account before value.'], ['app-duolingo', 'step-start', 'A lesson first.']]);
  assert.deepEqual(board.arrows, [], 'no arrows unless a finding asks for one');
  const ids = [...board.steps, ...board.rows, ...board.findings].map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length, 'ids are unique across steps, rows and findings');
  assert.ok(ids.every((id) => /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(id)));
});

test('an over-full board is trimmed to the limits, most important first', () => {
  assert.deepEqual(BOARD_LIMITS, { steps: 6, apps: 3, findings: 3, words: 12 });
  const apps = [DUO, app('Headspace'), app('Calm'), app('Noom'), app('Fabulous')];
  const steps = Array.from({ length: 8 }, (_, i) => ({ id: `s${i + 1}`, title: `Step ${i + 1}` }));
  const board = boardOf({
    about: 'onboarding', updated: 'now', yours: YOURS, apps, steps, order: ['Calm', 'Duolingo'],
    cells: apps.map((a) => ({ app: a.name, step: 's1', screen: 's1' })),
    findings: [
      { id: 'a', text: 'One two three four five six seven eight nine ten eleven twelve thirteen fourteen.', app: 'Yours', step: 's1', arrow: { app: 'Calm', step: 's1' } },
      { id: 'b', text: 'On the seventh step.', app: 'Yours', step: 's7' },
      { id: 'c', text: 'On an app past the overview.', app: 'Fabulous', step: 's1' },
      { id: 'd', text: 'A second one in the same cell.', app: 'Yours', step: 's1' },
      { id: 'e', text: 'Second.', app: 'Calm', step: 's1', arrow: { app: 'Calm', step: 's1' } },
      { id: 'f', text: 'Third.', app: 'Duolingo', step: 's2' },
      { id: 'g', text: 'Fourth.', app: 'Headspace', step: 's1' },
    ],
  });
  assert.equal(board.steps.length, 6);
  assert.deepEqual(board.rows.map((r) => [r.title, r.more]), [['Yours', false], ['Calm', false], ['Duolingo', false], ['Headspace', false], ['Noom', true], ['Fabulous', true]], 'the comparison\'s order, three apps in the overview');
  assert.deepEqual(board.findings.map((f) => f.id), ['finding-a', 'finding-e', 'finding-f']);
  assert.equal(board.findings[0].text, 'One two three four five six seven eight nine ten eleven twelve…');
  assert.deepEqual(board.arrows.map((a) => [a.from, a.to]), [['finding-a', { row: 'app-calm', step: 'step-s1' }]], 'one arrow per finding, never to its own cell');
  assert.equal(shortText('Short enough.'), 'Short enough.');
});

test('a step shows a screen that has an image: an app\'s cell with none is left out unless a finding is on it', () => {
  const pic = (id, image) => ({ id, title: id, image, source: { name: 'UI Lane', url: 'https://uilane.com/x' } });
  const calm = { name: 'Calm', source: { name: 'UI Lane', url: 'https://uilane.com/c' }, screens: [pic('s1', null), pic('s2', 'images/calm-2.png'), pic('s3', null)] };
  const headspace = { name: 'Headspace', source: { name: 'UI Lane', url: 'https://uilane.com/h' }, screens: [pic('s1', null)] };
  const board = boardOf({
    about: 'onboarding', updated: 'now', yours: [{ id: 'welcome', title: 'Welcome', image: null }], apps: [calm, headspace],
    steps: [{ id: 'start', title: 'Start', yours: 'welcome' }, { id: 'goal', title: 'Goal' }],
    cells: [{ app: 'Calm', step: 'start', screen: 's1' }, { app: 'Calm', step: 'start', screen: 's2' }, { app: 'Calm', step: 'goal', screen: 's3' }, { app: 'Headspace', step: 'goal', screen: 's1' }],
    findings: [{ id: 'ask', text: 'Asks a goal first', app: 'Headspace', step: 'goal' }],
  });
  assert.deepEqual(board.cells.map((c) => [c.row, c.step, c.screen]), [
    ['yours', 'step-start', 'welcome'],
    ['app-calm', 'step-start', 's2'],
    ['app-headspace', 'step-goal', 's1'],
  ], 'yours always shows; Calm\'s step shows the screen with an image, its imageless goal is blank; Headspace keeps the screen its finding is about');
  assert.equal(board.rows[1].screens.length, 3, 'every screen stays in the row\'s whole flow');
});

test('an app\'s finding sits in the column of the "Yours" problem it answers', () => {
  const value = compared();
  const off = { ...value, findings: [value.findings[0], { ...value.findings[1], step: 'goals' }] };
  assert.deepEqual(budgetProblems(off).map((p) => [p.path, p.msg]), [['findings[1].step', 'put it in the step of the "Yours" finding it answers (account), so the two sit in one column']]);
  assert.deepEqual(budgetProblems({ ...value, findings: [{ ...value.findings[1], step: 'goals' }] }), [], 'with no "Yours" finding, an app\'s finding can sit at any step');
});

test('a comparison names only steps, screens, apps and cells that exist, and its budget problems are its own', () => {
  const known = { screens: ['welcome', 'signup', 'goals'], apps: new Map([['Duolingo', ['s1', 's2']], ['Calm', ['s1']], ['Headspace', ['s1', 's2']]]) };
  const value = compared();
  assert.deepEqual(compareProblems(value, known), []);
  assert.deepEqual(budgetProblems(value), []);
  const wrong = {
    ...value,
    steps: [...value.steps, { id: 'home', title: 'Home', yours: 'nope' }],
    apps: [{ ...value.apps[0], cells: [{ step: 'nowhere', screen: 's9' }] }, { name: 'Spotify', different: '', cells: [] }],
    findings: [{ id: 'x', text: 'x', app: 'Strava', step: 'nowhere', arrow: { app: 'Yours', step: 'later' } }],
  };
  assert.deepEqual(compareProblems(wrong, known).map((p) => p.path), ['steps[3].yours', 'apps[0].cells[0].step', 'apps[0].cells[0].screen', 'apps[1].name', 'findings[0].app', 'findings[0].step', 'findings[0].arrow']);
  const long = { ...value, findings: [...value.findings, { id: 'c', text: 'c', app: 'Yours', step: 'goals' }, { id: 'd', text: 'one two three four five six seven eight nine ten eleven twelve thirteen', app: 'Yours', step: 'goals', arrow: { app: 'Yours', step: 'goals' } }] };
  assert.deepEqual(budgetProblems(long).map((p) => p.path), ['findings', 'findings[3].text', 'findings[3].arrow']);
});

test('examples come from at least two sources', () => {
  const one = examples('https://x.test');
  assert.deepEqual(exampleProblems(one), [], 'UI Lane and ScreensDesign');
  const single = { ...one, apps: one.apps.map((a) => ({ ...a, source: { name: 'SaaSFrame', url: 'https://www.saasframe.io/x' } })) };
  assert.deepEqual(exampleProblems(single).map((p) => p.msg), ['draw the apps from at least two sources (galleries, help centers or teardowns), not one']);
  assert.deepEqual(exampleProblems(single, { mobbinApps: 2 }), [], 'Mobbin is a second source');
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
  assert.deepEqual(run.counts, { screens: 4, apps: 5, images: 5, findings: 2 });
  const labels = f.events.filter((e) => e.refactor).flatMap((e) => e.refactor.now.map((n) => n.label));
  for (const label of ['Capturing your onboarding screens', 'Finding onboarding flows on Mobbin', 'Comparing 5 apps with your onboarding']) assert.ok(labels.includes(label), `shows "${label}" while it runs`);

  const research = fs.readFileSync(path.join(f.folder, 'research.md'), 'utf8');
  for (const part of ['# Refactor research: onboarding', '**Should people try the app before making an account?** Let people try', '## Patterns', '## Not on the board', '## Your screens', '## Examples and their sources', '### Headspace (ios)', '[Mobbin](https://mobbin.com/flows/ios-1)', '## Sources', '[NN/g onboarding](https://www.nngroup.com/articles/mobile-app-onboarding/)']) {
    assert.ok(research.includes(part), `research.md has ${part}`);
  }
  const images = fs.readdirSync(path.join(f.folder, 'images')).sort();
  assert.deepEqual(images, ['duolingo-1.png', 'headspace-1.png', 'headspace-2.png', 'notion-1.png', 'notion-2.png', 'yours-goals.png', 'yours-signup.png', 'yours-upload-1.png', 'yours-welcome.png']);
  const findings = JSON.parse(fs.readFileSync(path.join(f.folder, 'findings.json'), 'utf8'));
  const calm = findings.apps.find((a) => a.name === 'Calm');
  assert.deepEqual(calm.screens[0], { id: 's1', title: 'What brings you here', image: null, source: { name: 'ScreensDesign', url: 'https://screensdesign.com/apps/calm/' } }, 'a step without a usable image keeps its link');

  const board = JSON.parse(fs.readFileSync(path.join(f.folder, 'board.json'), 'utf8'));
  assert.equal(board.about, 'onboarding');
  assert.equal(board.question, 'Should people try the app before making an account?');
  assert.deepEqual(board.rows.map((r) => [r.title, r.more]), [['Yours', false], ['Duolingo', false], ['Calm', false], ['Headspace', false], ['Notion', true], ['Fabulous', true]], 'the apps the comparison ranked first');
  assert.equal(board.rows[0].screens.length, 4);
  assert.deepEqual(board.steps.map((s) => s.title), ['Get started', 'Create account', 'Pick goals']);
  assert.deepEqual(board.cells.filter((c) => c.row === 'yours').map((c) => c.screen), ['welcome', 'signup', 'goals']);
  for (const row of board.rows) for (const s of row.screens.filter((x) => x.image)) assert.ok(fs.existsSync(path.join(f.folder, s.image)), `${s.image} is on disk`);
  assert.deepEqual(board.findings.map((x) => [x.row, x.step, x.text]), [['yours', 'step-account', 'Asks for an account before showing any value'], ['app-duolingo', 'step-account', 'A first lesson comes before the account']]);
  assert.deepEqual(board.arrows, []);
  assert.equal(f.agent.calls.filter((c) => c.stage === 'compare').length, 1, 'a board within the limits is not sent back');
  assert.match(compare.prompt, /board limits[\s\S]*"findings":3/);
  assert.match(compare.prompt, /"app":"Duolingo"[\s\S]*"screens":\[\{"id":"s1"/, 'each example screen has an id to line it up by');
  assert.equal(findings.findings.length, 2);

  // The refactor board (PL-197) reads all of it: no row, cell, screen or finding is dropped.
  const read = readBoard(f.dir, f.id);
  assert.deepEqual([read.rows.length, read.cells.length, read.findings.length, read.steps.length], [board.rows.length, board.cells.length, board.findings.length, board.steps.length]);
  assert.deepEqual(read.rows[0].screens.map((s) => s.image), board.rows[0].screens.map((s) => s.image.replace('images/', '')));
});

test('an over-full comparison is sent back once to be cut down, and what is still over is trimmed', async (t) => {
  let base;
  const full = compared();
  full.findings = [
    { id: 'one', text: 'Asks for an account before showing any value at all, which loses people early on', app: 'Yours', step: 'account', arrow: { app: 'Yours', step: 'account' } },
    { id: 'two', text: 'A first lesson comes before the account', app: 'Duolingo', step: 'start' },
    { id: 'three', text: 'Goals are asked one at a time', app: 'Calm', step: 'goals' },
    { id: 'four', text: 'A fourth finding', app: 'Yours', step: 'goals' },
  ];
  const script = { capture: capturePlan, examples: () => examples(base), conventions, compare: [full, full] };
  const f = await refactorFeature(t, { script });
  base = f.mobbin.base;
  const result = await runRefactorResearch(f.ctx);
  assert.equal(result.ok, true, result.error);
  const asks = f.agent.calls.filter((c) => c.stage === 'compare');
  assert.equal(asks.length, 2, 'asked once to cut it down, and only once');
  assert.match(asks[1].prompt, /Over the board's limits[\s\S]*keep the 3 findings that matter most[\s\S]*at most 12 words/);
  const board = JSON.parse(fs.readFileSync(path.join(f.folder, 'board.json'), 'utf8'));
  assert.deepEqual(board.findings.map((x) => x.id), ['finding-one', 'finding-two', 'finding-three'], 'the first three: the most important');
  assert.ok(board.findings.every((x) => x.text.split(/\s+/).length <= 12));
  assert.deepEqual(board.arrows, [], 'an arrow to its own cell is left out');
});

test('the examples are told what the product is, from its code, to find its direct competitors', async (t) => {
  let base;
  const plan = { ...capturePlan, product: 'Pennywise: a consumer personal-finance app' };
  const script = { capture: plan, examples: () => examples(base), conventions, compare: compared() };
  const f = await refactorFeature(t, { script });
  base = f.mobbin.base;
  const result = await runRefactorResearch(f.ctx);
  assert.equal(result.ok, true, result.error);
  for (const stage of ['examples', 'conventions', 'compare']) assert.match(f.agent.calls.find((c) => c.stage === stage).prompt, /"product":"Pennywise: a consumer personal-finance app"/, stage);
  assert.match(f.agent.calls.find((c) => c.stage === 'examples').system, /direct competitors[\s\S]*at least two sources/);
});

test('examples drawn from one source are sent back once, with the web, and the run goes on with them if no other is found', async (t) => {
  let base;
  const single = () => { const e = examples(base); return { ...e, apps: e.apps.map((a) => ({ ...a, source: { name: 'UI Lane', url: `https://uilane.com/apps/${a.name.toLowerCase()}/` } })) }; };
  const script = { capture: capturePlan, examples: () => single(), conventions, compare: compared(['upload-1']) };
  const f = await refactorFeature(t, { script, run: { choice: 'web', access: { ok: false, outcome: 'unconfigured' }, app: null } });
  base = f.mobbin.base;
  const result = await runRefactorResearch(f.ctx);
  assert.equal(result.ok, true, result.error);
  const asks = f.agent.calls.filter((c) => c.stage === 'examples');
  assert.equal(asks.length, 2, 'asked once more, and only once');
  assert.equal(asks[1].tools, 'web', 'it can look for another source');
  assert.match(asks[1].prompt, /at least two sources/);
  const board = JSON.parse(fs.readFileSync(path.join(f.folder, 'board.json'), 'utf8'));
  assert.deepEqual(board.rows.map((r) => r.title), ['Yours', 'Duolingo', 'Calm', 'Fabulous'], 'the first reply is kept');
});

test('examples drawn from one source take the second reply when it adds another source', async (t) => {
  let base;
  const single = () => { const e = examples(base); return { ...e, apps: e.apps.map((a) => ({ ...a, source: { name: 'UI Lane', url: 'https://uilane.com/apps/x/' } })) }; };
  const wider = () => { const e = examples(base); return { ...e, apps: [...e.apps, { ...e.apps[1], name: 'Noom' }] }; };
  const calls = [];
  const script = { capture: capturePlan, examples: () => (calls.push(1) === 1 ? single() : wider()), conventions, compare: compared(['upload-1']) };
  const f = await refactorFeature(t, { script, run: { choice: 'web', access: { ok: false, outcome: 'unconfigured' }, app: null } });
  base = f.mobbin.base;
  const result = await runRefactorResearch(f.ctx);
  assert.equal(result.ok, true, result.error);
  assert.equal(f.agent.calls.filter((c) => c.stage === 'examples').length, 2);
  const board = JSON.parse(fs.readFileSync(path.join(f.folder, 'board.json'), 'utf8'));
  assert.ok(board.rows.some((r) => r.title === 'Noom'), 'the reply from two sources is used');
});

test('without Mobbin access the run uses web sources only and never calls Mobbin', async (t) => {
  let base;
  const web = compared(['upload-1']);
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
