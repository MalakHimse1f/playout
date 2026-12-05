// PL-208: what the autopilot QA run asked for. Each concept is the whole app, drawn by a few workers at once with the
// entry screen as their style reference; research runs as one worker per source with its own live lines and brings
// first-hand complaints or says it found none; a new run keeps the last run's concepts until its own exist; Stop ends
// the run at once. A fake agent stands in for every call.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { conceptsProblems, drawProblems, joinSpecs, researchLine, screenBatches, unmarkedText, visualRoute } from '../../src/core/autopilot.js';
import { autopilotDir, readAutopilot, runAutopilot } from '../../src/server/autopilot.js';
import { createFeature } from '../../src/server/pipeline.js';
import { openContext } from '../../src/server/stage.js';
import { makeFeature, reply } from './helpers.js';

const tokens = JSON.parse(readFileSync(new URL('../core/fixtures/visual-directions.json', import.meta.url))).options[0].tokens;
const TITLES = ['Ledger', 'Day detail', 'Add a transaction', 'Edit a transaction', 'Plan a purchase', 'Week view', 'Month view', 'Settings', 'Welcome', 'No transactions yet'];
const screens = TITLES.map((title) => ({ id: title.toLowerCase().replace(/[^a-z]+/g, '-'), title }));
const concept = (name, wedge, list = screens) => ({ name, pitch: `${name}.`, wedge, direction: { name: `${name} look`, tokens }, screens: list });
const decided = (concepts) => ({ assumptions: [], concepts });
const scout = { markdown: '## Competitors\n\nYNAB, Monarch, Copilot.', competitors: ['YNAB', 'Monarch', 'Copilot'], sources: [{ title: 'YNAB', ref: 'https://www.ynab.com' }], questions: ['Who is it for?'] };

/** The screens a drawing call was asked for. */
const asked = (opts) => JSON.parse(/^## draw these screens\n(.*)$/m.exec(opts.prompt)[1]);
/** A drawing of exactly the screens asked for: every text in a data-el, a spec section each. */
const drawFor = (opts) => {
  const list = asked(opts);
  return {
    screens: list.map((s) => ({ id: s.id, html: `<!doctype html><html><body><h1 data-el="${s.id}-title">${s.title}</h1><svg aria-label="plus"></svg></body></html>` })),
    spec: list.map((s) => `## ${s.title}\n\nScrolls: no.\n\n### ${s.id}-title\nThe title.`).join('\n\n'),
  };
};

async function conceptFeature(t, script, { depth = 'moderate', market = false } = {}) {
  const feature = await makeFeature(t, { over: { repo: null, kit: null }, script });
  const record = await createFeature(feature.dir, {
    brief: 'A personal finance app.', size: 'concept',
    concept: { depth, market, primary: 'iphone/portrait', autopilot: true }, deps: feature.deps,
  });
  const events = [];
  const controller = new AbortController();
  const ctx = openContext(feature.dir, record.id, { deps: feature.deps, onEvent: (e) => events.push(e), signal: controller.signal });
  return { ...feature, id: record.id, ctx, events, controller };
}

test('a concept covers the whole app: fewer than six screens goes back at Moderate depth, Shallow keeps its short journey', () => {
  const three = decided([concept('Runway', 'w', screens.slice(0, 3))]);
  assert.match(conceptsProblems(three, 'moderate')[0].msg, /whole app .* 6 to 14 screens .*this has 3/);
  assert.deepEqual(conceptsProblems(three, 'shallow'), []);
  assert.deepEqual(conceptsProblems(decided([concept('Runway', 'w')]), 'deep'), []);
});

test('the entry screen is drawn alone first, the rest a few screens per worker', () => {
  assert.deepEqual(screenBatches(screens).map((b) => b.length), [1, 3, 3, 3]);
  assert.deepEqual(screenBatches(screens.slice(0, 8)).map((b) => b.length), [1, 4, 3]);
  assert.deepEqual(screenBatches(screens.slice(0, 1)).map((b) => b.length), [1]);
  const spec = joinSpecs(['Intro.\n\n## Ledger\n\n### a\nA.', '## Settings\n\n### c\nC.\n\n## Day detail\n\n### b\nB.'], [screens[0], screens[1], screens[7]]);
  assert.equal(spec, 'Intro.\n\n## Ledger\n\n### a\nA.\n\n## Day detail\n\n### b\nB.\n\n## Settings\n\n### c\nC.\n', 'one spec, in screen order');
});

test('a drawing worker sends back visible text without a data-el and icons without a name', () => {
  assert.deepEqual(unmarkedText('<!doctype html><html><head><title>T</title><style>p{}</style></head><body><h1 data-el="t">Hi <b>there</b></h1><p>$1,240</p><img src="data:x"><span data-el="x"><i>ok</i></span>Left</body></html>'), ['$1,240', 'Left']);
  const value = { screens: [{ id: 'ledger', html: '<h1 data-el="t">Hi</h1><p>$1,240</p><button data-el="add"><svg viewBox="0 0 1 1"></svg></button>' }], spec: '## Ledger\n\n### t\nT.\n\n### add\nAdd.' };
  assert.deepEqual(drawProblems(value, [screens[0]]), [], 'Ask\'s changes keep the checks they had');
  assert.deepEqual(drawProblems(value, [screens[0]], { strict: true }).map((p) => p.msg.split(':')[0]), ['put every visible text inside an element with a data-el; these have none', 'name the icon']);
});

test('each concept is drawn entry screen first, then the rest at once with the entry screen as their style reference', async (t) => {
  let active = 0;
  let most = 0;
  const draw = async (opts) => {
    active++;
    most = Math.max(most, active);
    await new Promise((resolve) => setTimeout(resolve, 20));
    active--;
    return reply(drawFor(opts));
  };
  const { ctx, agent, dir, id, events } = await conceptFeature(t, { scout, concepts: decided([concept('Runway', 'Paycheck runway')]), draw });
  const result = await runAutopilot(ctx);
  assert.equal(result.ok, true, result.error);
  const draws = agent.calls.filter((c) => c.stage === 'draw');
  assert.deepEqual(draws.map((c) => asked(c).map((s) => s.title)), [['Ledger'], TITLES.slice(1, 4), TITLES.slice(4, 7), TITLES.slice(7)]);
  assert.doesNotMatch(draws[0].prompt, /## style reference/);
  for (const call of draws.slice(1)) {
    assert.match(call.prompt, /^## style reference: Ledger\n<!doctype html><html><body><h1 data-el="ledger-title">Ledger<\/h1>/m, 'the entry screen as drawn');
    assert.match(call.prompt, /"direction":\{"name":"Runway look","tokens":/, 'the same direction tokens');
  }
  assert.equal(most, 3, 'the three later parts are drawn at the same time');
  const concepts = readAutopilot(dir, id).concepts;
  assert.equal(concepts[0].screens.length, 10, 'every screen is on the canvas');
  const folder = path.join(autopilotDir(dir, id), 'concepts', '1');
  for (const s of screens) assert.ok(fs.existsSync(path.join(folder, 'screens', `${s.id}.html`)), s.id);
  const spec = fs.readFileSync(path.join(folder, 'spec.md'), 'utf8');
  assert.deepEqual([...spec.matchAll(/^## (.*)$/gm)].map((m) => m[1]), TITLES, 'one spec, a section per screen in order');
  const live = events.filter((e) => e.autopilot).map((e) => e.autopilot.now.map((n) => n.label));
  assert.ok(live.some((lines) => lines.length === 3 && lines.every((l) => l.startsWith('Drawing concept 1: Runway, '))), 'a live line per drawing worker');
  assert.match(agent.calls.find((c) => c.stage === 'concepts').prompt, /## screens per concept\nThe whole app: typically 8 to 12 screens/);
});

test('research runs one worker per source at once, with live lines, and research.md has sourced complaints per competitor or says none were found', async (t) => {
  let active = 0;
  let most = 0;
  const busy = async (opts, value, tools = []) => {
    active++;
    most = Math.max(most, active);
    for (const text of tools) opts.onEvent?.({ type: 'tool', text });
    await new Promise((resolve) => setTimeout(resolve, 20));
    active--;
    return reply(value);
  };
  let reviewTries = 0;
  const script = {
    scout: (opts) => busy(opts, scout, ['WebSearch personal finance ledger apps']),
    reviews: (opts) => (++reviewTries === 1
      ? busy(opts, { complaints: [], missing: ['YNAB', 'Monarch', 'Copilot'].map((competitor) => ({ competitor, why: 'The feed was empty.' })) })
      : busy(opts, {
        complaints: [{ competitor: 'YNAB', complaint: 'Hard to see the balance on a future day.', source: { title: 'App Store review, 2 stars', ref: 'https://itunes.apple.com/us/rss/customerreviews/id=1010865877/json' } }],
        missing: [{ competitor: 'Monarch', why: 'Only 5-star reviews in the feed.' }, { competitor: 'Copilot', why: 'The feed failed in us and gb.' }],
      }, ['WebFetch https://itunes.apple.com/search?entity=software&term=YNAB', 'WebFetch https://itunes.apple.com/us/rss/customerreviews/page=1/id=1010865877/sortby=mostrecent/json'])),
    community: (opts) => busy(opts, {
      complaints: [{ competitor: 'Monarch', complaint: 'Planned transactions clutter the list.', source: { title: 'r/MonarchMoney thread', ref: 'https://www.reddit.com/r/MonarchMoney/comments/x' } }],
      missing: [{ competitor: 'YNAB', why: 'Reddit did not load.' }, { competitor: 'Copilot', why: 'No posts found.' }],
    }, ['WebFetch https://www.reddit.com/r/MonarchMoney/comments/x']),
    concepts: decided([concept('Runway', 'Paycheck runway')]),
    draw: (opts) => reply(drawFor(opts)),
  };
  const { ctx, dir, id, events, agent } = await conceptFeature(t, script, { market: true });
  const result = await runAutopilot(ctx);
  assert.equal(result.ok, true, result.error);
  assert.equal(most, 3, 'competitors, App Store reviews and community posts at once');
  assert.equal(reviewTries, 2, 'empty App Store reviews are tried once more');
  assert.match(agent.calls.filter((c) => c.stage === 'reviews')[1].prompt, /^## retry\nThe first try found no first-hand complaints/m);
  assert.match(agent.calls.find((c) => c.stage === 'reviews').system, /sortby=mosthelpful/, 'with the fallbacks in its guidance');

  const lines = new Set(events.filter((e) => e.autopilot).flatMap((e) => e.autopilot.now.map((n) => n.label)));
  for (const line of ['Finding the competitors and what they offer', 'Reading App Store reviews', 'Reading forum and Reddit posts',
    'Searching for “personal finance ledger apps”', 'Finding YNAB on the App Store', 'Reading App Store reviews for YNAB', 'Reading Reddit posts in r/MonarchMoney']) {
    assert.ok(lines.has(line), `${line} in ${JSON.stringify([...lines])}`);
  }
  const md = fs.readFileSync(path.join(autopilotDir(dir, id), 'research.md'), 'utf8');
  assert.match(md, /## First-hand complaints\n\n### YNAB\n\n- Hard to see the balance on a future day\. \(\[App Store review, 2 stars\]\(https:\/\/itunes/);
  assert.match(md, /### Monarch\n\n- Planned transactions clutter the list\. \(\[r\/MonarchMoney thread\]\(https:\/\/www\.reddit\.com/);
  assert.match(md, /### Copilot\n\n- Could not find first-hand complaints about Copilot\. App Store reviews: The feed failed in us and gb\. Community posts: No posts found\./);
  assert.match(md, /## Sources\n\n- \[YNAB\]\(https:\/\/www\.ynab\.com\)\n- \[App Store review, 2 stars\]/);
  assert.deepEqual(readAutopilot(dir, id).steps.filter((s) => s.id.startsWith('research')).map((s) => s.label),
    ['Found 3 competitors in 1 source', 'Read App Store reviews: 1 complaint', 'Read forum and Reddit posts: 1 complaint']);
});

test('a complaints worker covers three competitors and gives each complaint its page', () => {
  assert.equal(researchLine('WebFetch https://apps.apple.com/us/app/ynab-budget/id1010865877'), 'Reading the App Store page for ynab budget');
  assert.equal(researchLine('Read C:/x'), null);
});

test('running autopilot again keeps the earlier concepts until the new ones are drawn: Stop mid-draw leaves them, a finished run replaces them', async (t) => {
  let run = 0;
  let drawingStarted;
  const script = {
    scout,
    concepts: () => reply(decided(++run === 1
      ? [concept('Runway', 'Paycheck runway'), concept('Daybook', 'A daily money journal'), concept('What-if', 'Try a purchase first')]
      : [concept('Calendar', 'Money by date')])),
    draw: (opts) => {
      if (run !== 2) return reply(drawFor(opts));
      drawingStarted();
      return new Promise((resolve) => opts.signal.addEventListener('abort', () => resolve(reply('', { ok: false, error: 'aborted' })), { once: true }));
    },
  };
  const { ctx, dir, id, deps } = await conceptFeature(t, script);
  assert.equal((await runAutopilot(ctx)).ok, true);
  assert.deepEqual(readAutopilot(dir, id).concepts.map((c) => c.name), ['Runway', 'Daybook', 'What-if']);

  const controller = new AbortController();
  const started = new Promise((resolve) => (drawingStarted = resolve));
  const again = runAutopilot(openContext(dir, id, { deps, signal: controller.signal }));
  await started;
  assert.deepEqual(readAutopilot(dir, id).concepts.map((c) => c.name), ['Runway', 'Daybook', 'What-if'], 'still there while the new run draws');
  controller.abort();
  assert.equal((await again).ok, false);
  const stopped = readAutopilot(dir, id);
  assert.equal(stopped.state, 'stopped');
  assert.deepEqual(stopped.concepts.map((c) => c.name), ['Runway', 'Daybook', 'What-if'], 'the 3 earlier concepts are still on the canvas');
  assert.equal(fs.existsSync(path.join(autopilotDir(dir, id), '.drawing')), false, 'the unfinished drawing is cleared away');

  run = 2; // the next run (the third) draws to the end
  script.draw = (opts) => reply(drawFor(opts));
  const third = await runAutopilot(openContext(dir, id, { deps }));
  assert.equal(third.ok, true, third.error);
  assert.deepEqual(readAutopilot(dir, id).concepts.map((c) => c.name), ['Calendar'], 'a finished run replaces them, never mixed');
});

test('PL-208 review: a swap Windows refuses (a file held open) keeps the earlier concepts and ends the run as failed', async (t) => {
  let run = 0;
  const script = {
    scout,
    concepts: () => reply(decided(++run === 1 ? [concept('Runway', 'Paycheck runway')] : [concept('Calendar', 'Money by date')])),
    draw: (opts) => reply(drawFor(opts)),
  };
  const { ctx, dir, id, deps } = await conceptFeature(t, script);
  assert.equal((await runAutopilot(ctx)).ok, true);
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (path.basename(String(from)) === '.drawing') throw Object.assign(new Error(`EPERM: operation not permitted, rename '${from}'`), { code: 'EPERM' });
    return rename(from, to);
  });
  const again = await runAutopilot(openContext(dir, id, { deps }));
  assert.equal(again.ok, false);
  const after = readAutopilot(dir, id);
  assert.deepEqual(after.concepts.map((c) => c.name), ['Runway'], 'the earlier concept is still on the canvas');
  assert.equal(after.state, 'failed', 'run.json does not stay running');
  assert.doesNotMatch(after.error, /[\\/]|\.drawing/, 'and says so without the machine\'s paths');
});

test('Stop ends the run at once, without waiting for its agents to wind down', async (t) => {
  let drawingStarted;
  const started = new Promise((resolve) => (drawingStarted = resolve));
  const draw = () => { drawingStarted(); return new Promise(() => {}); }; // an agent that never ends on its own
  const { ctx, controller, dir, id } = await conceptFeature(t, { scout, concepts: decided([concept('Runway', 'Paycheck runway')]), draw });
  const running = runAutopilot(ctx);
  await started;
  const asked = Date.now();
  controller.abort();
  const result = await Promise.race([running, new Promise((resolve) => setTimeout(() => resolve('still running'), 1000))]);
  assert.notEqual(result, 'still running', 'the run ends within a second of Stop');
  assert.equal(result.result.state, 'stopped');
  assert.ok(Date.now() - asked < 1000);
  assert.equal(readAutopilot(dir, id).state, 'stopped');
});

test('visual design runs on Claude Opus at high effort when the project chose none and Claude Code is here', () => {
  const claude = { id: 'claude', available: true, models: ['haiku', 'sonnet', 'opus'] };
  const routing = { default: { provider: 'claude', model: 'sonnet', effort: 'medium' } };
  assert.deepEqual(visualRoute(routing, [claude]), { provider: 'claude', model: 'opus', effort: 'high' });
  assert.deepEqual(visualRoute({ ...routing, visual: { model: 'sonnet' } }, [claude]), { provider: 'claude', model: 'sonnet', effort: 'medium' }, 'the project\'s own choice stands');
  assert.deepEqual(visualRoute(routing, [{ ...claude, available: false }]), routing.default, 'without Claude Code, every stage\'s default');
});
