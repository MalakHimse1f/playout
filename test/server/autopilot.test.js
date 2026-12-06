// PL-181: concept autopilot. One orchestrator researches, answers its own questions, keeps concepts distinct and has one
// worker per concept draw them at the same time. A fake agent stands in for every call.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { AUTOPILOT_TOOLS, distinctConcepts, drawProblems, runTools } from '../../src/core/autopilot.js';
import { classifyProjectFile, PROJECT_GITIGNORE } from '../../src/core/project-files.js';
import { autopilotDir, readAutopilot, runAutopilot } from '../../src/server/autopilot.js';
import { createFeature } from '../../src/server/pipeline.js';
import { openContext } from '../../src/server/stage.js';
import { makeFeature, reply } from './helpers.js';

const tokens = JSON.parse(readFileSync(new URL('../core/fixtures/visual-directions.json', import.meta.url))).options[0].tokens;

const scout = {
  markdown: '## Competitors\n\nYNAB, Copilot Money.\n\n## Top complaints\n\n- Syncing breaks (App Store review)\n\n## Wedges and gaps\n\nPaycheck runway.\n\n## Table stakes\n\nBank sync.',
  sources: [{ title: 'YNAB reviews', ref: 'https://apps.apple.com/us/app/ynab/id1010865877' }],
  questions: ['Who is the target user?'],
};

const concept = (name, wedge, direction = `${name} look`) => ({
  name, pitch: `${name} in one line.`, wedge, direction: { name: direction, tokens },
  screens: [{ id: 'home', title: 'Home' }, { id: 'detail', title: 'Detail' }],
});

const decided = (concepts) => ({
  assumptions: [{ question: 'Who is the target user?', answer: 'People paid twice a month who check their balance daily.', why: 'From the brief.' }],
  concepts,
});

const drawing = {
  screens: [
    { id: 'home', html: '<!doctype html><html><body><h1 data-el="title">Runway</h1><button data-el="add">Add</button></body></html>' },
    { id: 'detail', html: '<!doctype html><html><body><p data-el="balance">$120</p></body></html>' },
  ],
  spec: '## Home\n\n### title\nThe app name.\n\n### add\nOpens the add sheet.\n\n## Detail\n\n### balance\nWhat is left until payday.',
};

/** A concept feature in a project without code folders, with the fake agent's script. */
async function conceptFeature(t, script) {
  const feature = await makeFeature(t, { over: { repo: null, kit: null }, script });
  const record = await createFeature(feature.dir, {
    brief: 'A personal finance app for people paid twice a month.', size: 'concept',
    concept: { depth: 'shallow', market: false, primary: 'iphone/portrait', autopilot: true }, deps: feature.deps,
  });
  const events = [];
  const controller = new AbortController();
  const ctx = openContext(feature.dir, record.id, { deps: feature.deps, onEvent: (e) => events.push(e), signal: controller.signal });
  return { ...feature, id: record.id, ctx, events, controller };
}

test('the toolbox is read from one place, with the scout\'s defaults, and web tools only when research can browse', () => {
  assert.deepEqual(AUTOPILOT_TOOLS.filter((t) => t.default).map((t) => t.id), ['web-search', 'app-store-reviews', 'research-workflow', 'frontend-design', 'playwright']);
  assert.deepEqual(runTools({ web: true }).map((t) => t.id), ['web-search', 'app-store-reviews', 'research-workflow', 'frontend-design']);
  assert.deepEqual(runTools({ web: false }).map((t) => t.id), ['research-workflow', 'frontend-design']);
});

test('concepts with the same wedge or direction are one concept; at most three are kept', () => {
  const same = [concept('Runway', 'See how long your paycheck lasts until the next one'), concept('Payday', 'See how long the paycheck lasts until the next one arrives'), concept('Daybook', 'A daily money journal')];
  assert.deepEqual(distinctConcepts(same).map((c) => c.name), ['Runway', 'Daybook']);
  assert.deepEqual(distinctConcepts([concept('A', 'one thing'), concept('B', 'other stuff', 'A look')]).map((c) => c.name), ['A']);
  const many = ['alpha', 'bravo', 'charlie', 'delta'].map((w) => concept(w, `${w} wedge only`));
  assert.equal(distinctConcepts(many).length, 3);
});

test('a drawing names every screen, marks its elements and describes each in the spec', () => {
  const screens = concept('X', 'y').screens;
  assert.deepEqual(drawProblems(drawing, screens), []);
  const bad = { screens: [{ id: 'home', html: '<h1 data-el="title">x</h1><b>no id</b>' }], spec: 'nothing' };
  assert.deepEqual(drawProblems(bad, screens).map((p) => p.msg), ['draw the screen "detail"', 'add a "## Home" section for the screen "home"']);
  const loose = { ...drawing, spec: '## Home\n\n`title` and `add` in a line.\n\n## Detail\n\n### balance\nLeft.' };
  assert.deepEqual(drawProblems(loose, screens).map((p) => p.msg), ['add a "### <id>" entry under "## Home" for: title, add'], 'each element gets its own ### entry');
});

test('the autopilot folder is canonical and tracked', () => {
  assert.equal(classifyProjectFile('features/f/autopilot/run.json'), 'canonical');
  assert.equal(classifyProjectFile('features/f/autopilot/concepts/1/screens/home.html'), 'canonical');
  assert.match(PROJECT_GITIGNORE, /^!\/features\/\*\/autopilot\/$/m);
});

test('autopilot researches, answers its own questions, draws two concepts at the same time and writes the files', async (t) => {
  let active = 0;
  let most = 0;
  const draw = async () => {
    active++;
    most = Math.max(most, active);
    await new Promise((resolve) => setTimeout(resolve, 20));
    active--;
    return reply(drawing);
  };
  const { ctx, events, dir, id, agent } = await conceptFeature(t, {
    scout, concepts: decided([concept('Runway', 'Paycheck runway'), concept('Daybook', 'A daily money journal')]), draw,
  });
  const result = await runAutopilot(ctx);
  assert.equal(result.ok, true, result.error);
  assert.equal(most, 2, 'both concepts are drawn at the same time, each by its own workers');
  // PL-208: each concept's entry screen first, then the rest by another worker with it as the style reference.
  assert.deepEqual(agent.calls.map((c) => c.stage), ['scout', 'concepts', 'draw', 'draw', 'draw', 'draw']);
  assert.match(agent.calls[1].prompt, /## questions\n\["Who is the target user\?"\]/, 'the orchestrator is given the research questions');
  assert.match(agent.calls[1].prompt, /## Research\n## Competitors/);
  assert.match(agent.calls[2].system, /### <data-el id>/);
  assert.match(agent.calls[2].system, /padding-top about 60px/);

  const folder = autopilotDir(dir, id);
  const run = JSON.parse(fs.readFileSync(path.join(folder, 'run.json'), 'utf8'));
  assert.equal(run.state, 'done');
  assert.ok(run.started && run.finished);
  assert.deepEqual(run.now, []);
  assert.deepEqual(run.tools, ['research-workflow', 'frontend-design'], 'market research is off, so the web tools are not used');
  assert.deepEqual(run.assumptions, decided([]).assumptions);
  assert.deepEqual(run.steps.map((s) => [s.id, s.state]), [['brief', 'done'], ['research-competitors', 'done'], ['concepts', 'done'], ['draw-1-1', 'done'], ['draw-2-1', 'done'], ['draw-1-2', 'done'], ['draw-2-2', 'done']]);
  assert.match(fs.readFileSync(path.join(folder, 'research.md'), 'utf8'), /## Sources\n\n- \[YNAB reviews\]\(https:/);
  for (const [n, name] of [[1, 'Runway'], [2, 'Daybook']]) {
    const json = JSON.parse(fs.readFileSync(path.join(folder, 'concepts', String(n), 'concept.json'), 'utf8'));
    assert.equal(json.name, name);
    assert.equal(json.revision, 1);
    assert.deepEqual(json.screens.map((s) => s.file), ['screens/home.html', 'screens/detail.html']);
    assert.match(fs.readFileSync(path.join(folder, 'concepts', String(n), 'screens', 'home.html'), 'utf8'), /data-el="add"/);
    assert.match(fs.readFileSync(path.join(folder, 'concepts', String(n), 'spec.md'), 'utf8'), /^### balance$/m);
  }
  assert.deepEqual(readAutopilot(dir, id).concepts.map((c) => c.name), ['Runway', 'Daybook']);

  // While drawing, the live list held one line per active worker.
  const live = events.filter((e) => e.autopilot).map((e) => e.autopilot.now.map((n) => n.label));
  assert.ok(live.some((lines) => lines.join() === 'Drawing concept 1: Runway, Home first,Drawing concept 2: Daybook, Home first'), JSON.stringify(live));
  assert.ok(live.some((lines) => lines.join() === 'Drawing concept 1: Runway, Detail,Drawing concept 2: Daybook, Detail'), JSON.stringify(live));
  assert.ok(live.some((lines) => lines.join() === 'Finding the competitors and what they offer'));
});

test('near-duplicate concepts are checked before drawing: only the distinct one is drawn', async (t) => {
  const same = [concept('Runway', 'Paycheck runway until payday'), concept('Runway Plus', 'Paycheck runway until next payday'), concept('Runway Pro', 'The paycheck runway until payday')];
  const { ctx, dir, id, agent } = await conceptFeature(t, { scout, concepts: decided(same), draw: drawing });
  const result = await runAutopilot(ctx);
  assert.equal(result.ok, true, result.error);
  assert.equal(agent.calls.filter((c) => c.stage === 'draw').length, 2, 'one concept: its entry screen, then the rest');
  assert.deepEqual(readAutopilot(dir, id).concepts.map((c) => c.n), [1]);
  assert.match(readAutopilot(dir, id).steps.find((s) => s.id === 'concepts').label, /1 concept chosen \(2 too alike dropped\)/);
});

test('stop ends the run and its workers, and keeps the work so far', async (t) => {
  let aborted = 0;
  let drawingStarted;
  const started = new Promise((resolve) => (drawingStarted = resolve));
  const draw = (opts) => new Promise((resolve) => {
    drawingStarted();
    opts.signal.addEventListener('abort', () => { aborted++; resolve(reply('', { ok: false, error: 'aborted by the caller' })); }, { once: true });
  });
  const { ctx, controller, dir, id } = await conceptFeature(t, { scout, concepts: decided([concept('Runway', 'Paycheck runway'), concept('Daybook', 'A daily money journal')]), draw });
  const running = runAutopilot(ctx);
  await started;
  controller.abort();
  const result = await running;
  assert.equal(result.ok, false);
  assert.equal(aborted, 2, 'both drawing workers were stopped');
  const run = readAutopilot(dir, id);
  assert.equal(run.state, 'stopped');
  assert.deepEqual(run.now, []);
  assert.deepEqual(run.steps.filter((s) => s.id.startsWith('draw')).map((s) => s.state), ['stopped', 'stopped']);
  assert.ok(fs.existsSync(path.join(autopilotDir(dir, id), 'research.md')), 'research is kept');
  assert.equal(run.assumptions.length, 1, 'the answers are kept');
});

test('the drawing workers are told the first device\'s size from the device kit', async (t) => {
  const { ctx, agent } = await conceptFeature(t, { scout, concepts: decided([concept('Runway', 'Paycheck runway')]), draw: drawing });
  assert.equal((await runAutopilot(ctx)).ok, true);
  assert.match(agent.calls.find((c) => c.stage === 'draw').prompt, /^## device\niPhone 17, portrait: 402 x 874 pt \(draw each screen at this size/m);
});

test('an unexpected error ends the run as failed, with the error, never left running', async (t) => {
  const { ctx, dir, id } = await conceptFeature(t, { scout, concepts: () => { throw new Error('the runner broke'); } });
  const result = await runAutopilot(ctx);
  assert.equal(result.ok, false);
  const run = readAutopilot(dir, id);
  assert.equal(run.state, 'failed');
  assert.match(run.error, /the runner broke/);
  assert.deepEqual(run.now, []);
  assert.equal(run.steps.find((s) => s.id === 'concepts').state, 'failed');
});

test('a new run that stops or fails before drawing keeps the last run\'s concepts', async (t) => {
  let scoutCalls = 0;
  const { ctx, dir, id, deps } = await conceptFeature(t, {
    scout: () => (++scoutCalls === 1 ? reply(scout) : reply('', { ok: false, error: 'no network' })),
    concepts: decided([concept('Runway', 'Paycheck runway')]), draw: drawing,
  });
  assert.equal((await runAutopilot(ctx)).ok, true);
  const again = await runAutopilot(openContext(dir, id, { deps }));
  assert.equal(again.ok, false);
  const run = readAutopilot(dir, id);
  assert.equal(run.state, 'failed');
  assert.deepEqual(run.concepts.map((c) => c.name), ['Runway'], 'the last concepts are still there');
});

test('PL-203: a drawing that fixes the page size or overflow on html or body is sent back to fix', () => {
  const screens = concept('X', 'y').screens;
  const fixed = (css) => ({ ...drawing, screens: [{ ...drawing.screens[0], html: drawing.screens[0].html.replace('<html>', `<html><style>${css}</style>`) }, drawing.screens[1]] });
  const problems = (css) => drawProblems(fixed(css), screens).map((p) => p.msg);
  assert.match(problems('html { width: 402px; height: 874px }').join(), /^remove width, height from html and body/);
  assert.match(problems('body.dark { overflow-y: auto }').join(), /^remove overflow-y /);
  assert.match(drawProblems({ ...drawing, screens: [{ ...drawing.screens[0], html: drawing.screens[0].html.replace('<body>', '<body style="overflow:hidden">') }, drawing.screens[1]] }, screens)[0].msg, /^remove overflow /);
  for (const fine of ['body { margin: 0; min-height: 100vh; box-sizing: border-box; display: flex }', '.card { width: 120px; overflow: hidden }', '/* body { width: 1px } */', 'body::before { content: ""; position: fixed; width: 100%; height: 100% }', 'body:after { width: 4px }', 'html.dark .card, .x { height: 40px }', '.sheet { overflow-y: auto }']) {
    assert.deepEqual(problems(fine), [], fine);
  }
});

test('PL-234: a concept the disk refuses to save says what failed in its step, without the machine\'s paths', async (t) => {
  const { ctx, dir, id } = await conceptFeature(t, { scout, concepts: decided([concept('Runway', 'Paycheck runway')]), draw: drawing });
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (/[\\/]\.1\.next$/.test(String(from))) throw Object.assign(new Error(`EPERM: operation not permitted, rename '${from}' -> '${to}'`), { code: 'EPERM', path: String(from) });
    return rename(from, to);
  });
  const result = await runAutopilot(ctx);
  t.mock.restoreAll();
  assert.equal(result.ok, false);
  const label = readAutopilot(dir, id).steps.find((s) => s.id === 'save-1').label;
  assert.match(label, /^Concept 1: Runway could not be saved \(EPERM\)/, 'the error code says what failed');
  assert.doesNotMatch(label, /[\\/]|[A-Z]:|rename '|operation not permitted/, `no path or raw message: ${label}`);
});

test('PL-205: a screens folder that turns into a link to outside is never drawn into; the outside folder is unchanged', async (t) => {
  const outside = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'pl205-outside-'));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  let folder;
  let linked = false;
  const draw = () => { // the link appears while the first of the concept's workers draws
    fs.mkdirSync(path.join(folder, '.drawing', '1'), { recursive: true }); // PL-208: a run draws in .drawing/
    if (!linked) fs.symlinkSync(outside, path.join(folder, '.drawing', '1', 'screens'), process.platform === 'win32' ? 'junction' : 'dir');
    linked = true;
    return reply(drawing);
  };
  const { ctx, dir, id } = await conceptFeature(t, { scout, concepts: decided([concept('Runway', 'Paycheck runway')]), draw });
  folder = autopilotDir(dir, id);
  const result = await runAutopilot(ctx);
  assert.equal(result.ok, false);
  assert.deepEqual(fs.readdirSync(outside), [], 'nothing was written outside the concept folder');
  assert.match(readAutopilot(dir, id).steps.find((s) => s.id === 'save-1').label, /could not be saved: Playout does not write in \.drawing[\\/]1[\\/]screens/);
  assert.equal(fs.existsSync(path.join(folder, 'concepts', '1', 'concept.json')), false);
});
