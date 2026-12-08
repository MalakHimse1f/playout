// A small project, canned stage outputs that pass the real checks, and a fake agent that returns them.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createFeature } from '../../src/server/pipeline.js';
import { openContext } from '../../src/server/stage.js';
import { historicalFile } from '../../src/server/store.js';
import { configuredCommands, trustCommands } from '../../src/server/trust.js';

export function tempDir(t, name = 'playout-test-') {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), name)));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return dir;
}

const homed = new WeakSet();

/** Points `$PLAYOUT_HOME` at a temp folder for one test. */
export function useHome(t) {
  homed.add(t);
  const before = process.env.PLAYOUT_HOME;
  const home = tempDir(t);
  process.env.PLAYOUT_HOME = home;
  t.after(() => {
    if (before === undefined) delete process.env.PLAYOUT_HOME;
    else process.env.PLAYOUT_HOME = before;
  });
  return home;
}

/** A home of the test's own, unless it has already made one. */
export function ownHome(t) {
  if (!homed.has(t)) useHome(t);
}

export function write(root, files) {
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof text === 'string' ? text : JSON.stringify(text, null, 2));
  }
}

export const settings = (over = {}) => ({
  v: 1,
  name: 'Habits',
  repo: '.',
  targets: [
    { id: 'iphone', states: ['portrait'], min_os: 'iOS 27' },
    { id: 'duo', states: ['closed'], min_os: 'iOS 27' },
  ],
  kit: 'swiftui',
  unit: 'days',
  allowance: { n: 10, by: 'Sam', on: '2026-12-03', route: 'words', basis: 'one piece of work' },
  playbook: {
    steps: ['brief', 'research', 'decide', 'scope', 'layout', 'spec', 'backlog'],
    facts: ['audience'],
    required_states: ['empty', 'error'],
    signoff: ['data-model'],
    template: 'gwt',
    words: {},
    acceptance: true,
    inflight: 2,
    backers: ['product', 'engineering'],
  },
  research: 'recall',
  routing: { default: { provider: 'claude', model: 'sonnet', effort: 'medium' } },
  checks: {},
  ...over,
});

export const projectFiles = (over) => ({
  '.playout/PROJECT.md': '# Habits\n\nA habit tracker for one person on their phone.\n',
  '.playout/AGENTS.md': 'Scenarios are written as Given, When, Then.\n',
  '.playout/playout.json': settings(over),
});

// ---------- canned stage outputs ----------

const kit = (node) => ({ node, name: node, built_with: `SwiftUI ${node}`, kind: 'sdk', footing: 'assumed' });
const FOOTING = 'No repository was read. Components are assumed from SwiftUI defaults.';
// `ground` has to keep every entry of the project's kit.
const swiftui = JSON.parse(fs.readFileSync(new URL('../../kits/components/swiftui.json', import.meta.url), 'utf8'));

const states = [
  { s: 'empty', how: 'na', text: 'The screen is never empty here.' },
  { s: 'error', how: 'na', text: 'Nothing can be entered wrongly.' },
];

const option = (id, n, then, over = {}) => ({
  id,
  name: `The ${id} way`,
  then,
  cost: { n, lo: n, hi: n, basis: 'one screen' },
  thin: false,
  tradeoff: 'Gives up some detail.',
  evidence: 'Common in habit trackers.',
  footing: 'assumed',
  needs_eng: false,
  flags: [],
  states,
  effects: [],
  ...over,
});

const nameField = { t: 'field', id: 'habit-name', label: 'Name', value: 'Read 20 pages' };
export const wires = {
  daily: { nav: { title: 'New habit' }, body: [nameField] },
  weekly: { nav: { title: 'New habit' }, body: [nameField, { t: 'picker', id: 'frequency', label: 'Repeats', value: '3 a week' }] },
  list: { nav: { title: 'History' }, body: [{ t: 'list', id: 'history-list', c: [{ t: 'row', id: 'history-row', title: 'Read 20 pages' }] }] },
  month: { nav: { title: 'History' }, body: [{ t: 'month', id: 'history-month', marks: ['1', '2'] }] },
};

const decision = (id, title, options, over = {}) => ({
  id,
  kind: 'screen',
  title,
  given: 'the user has a habit',
  when: 'the user opens the screen',
  why: 'Products differ here.',
  must: true,
  options,
  proposed: options[0].id,
  reason: 'It covers the brief.',
  ...over,
});

export const outputs = {
  ground: {
    footing_line: FOOTING,
    stack: [{ k: 'platform', v: 'iPhone, iOS 27', footing: 'stated', ref: 'PROJECT.md' }],
    navigation: { pattern: 'One list with a sheet', places: ['Today'], footing: 'assumed' },
    catalog: swiftui.catalog.map((entry) => kit(entry.node)),
    conventions: [],
    risk_areas: [],
    notes: [],
  },
  research: {
    summary: 'A tracker. The choices are in frequency and history. Check-ins follow convention.',
    findings: [{ id: 'missed', claim: 'Apps differ on a missed day.', detail: 'Some reset, some keep the streak.', footing: 'assumed', sources: [] }],
    settled: [{ id: 'check-in', text: 'One tap checks a habit in.', source: 'common to habit trackers', footing: 'assumed' }],
    notes: [],
  },
  facts: {
    facts: [
      {
        id: 'who', kind: 'audience', q: 'Who is this for?', found: 'One person.', footing: 'stated', ref: 'PROJECT.md',
        answers: [
          { id: 'self', label: 'A person building habits', detail: 'Alone.', needs_eng: false, effects: [{ t: 'given', from: 'the user', to: 'a habit builder' }] },
          { id: 'team', label: 'A team', detail: 'Shared.', needs_eng: true, effects: [] },
        ],
        proposed: 'self', why: 'The brief says so.',
      },
      {
        id: 'platforms', kind: 'platforms', q: 'Where does it ship?', found: 'iPhone and Duo.', footing: 'stated', ref: 'playout.json',
        answers: [
          { id: 'phone', label: 'iPhone only', detail: 'Narrow.', needs_eng: false, effects: [{ t: 'targets', keep: ['iphone'] }] },
          { id: 'both', label: 'iPhone and Duo', detail: 'All.', needs_eng: false, effects: [] },
        ],
        proposed: 'phone', why: 'Smaller.',
      },
    ],
    notes: [],
  },
  // The proposed options cost 12 days against an allowance of 10, so a cut is needed.
  decisions: {
    decisions: [
      decision('frequency', 'How often a habit repeats', [
        option('weekly', 8, 'A picker offers daily or times per week.', { builds_on: 'daily', wire: wires.weekly }),
        option('daily', 3, 'Every habit repeats daily and only a name is asked.', { thin: true, wire: wires.daily }),
      ], { screen: 'habit-form' }),
      decision('missed', 'What a missed day does', [
        option('reset', 1, 'The streak shows zero the next day.', { thin: true }),
        option('keep', 2, 'The streak keeps its number and marks the gap.'),
      ], { kind: 'system' }),
      decision('history', 'How history looks', [
        option('list', 3, 'A list shows each habit with its last week.', { thin: true, wire: wires.list }),
        option('month', 5, 'A month grid marks the days done.', { wire: wires.month }),
      ], { screen: 'history', must: false }),
    ],
    settled: [],
    notes: [],
  },
  layout: {
    footing_line: FOOTING,
    fixture: { today: '2026-12-03', weekday: 'Thursday', habits: ['Read 20 pages'] },
    parts: [
      { id: 'habit-name', name: 'Name field', node: 'field', built_with: 'TextField', footing: 'assumed' },
      { id: 'history-list', name: 'History list', node: 'list', built_with: 'List', footing: 'assumed' },
      { id: 'history-row', name: 'History row', node: 'row', built_with: 'LabeledContent', footing: 'assumed' },
    ],
    screens: [
      { id: 'habit-form', name: 'New habit', route: '/habits/new', scenarios: ['frequency'], states: [{ target: 'iphone', state: 'portrait', screen: wires.daily }] },
      { id: 'history', name: 'History', route: '/history', scenarios: ['history', 'missed'], states: [{ target: 'iphone', state: 'portrait', screen: wires.list }] },
    ],
    flows: [],
    notes: [],
  },
  plan: {
    orders: [
      order('form', 'frequency', 3, { screens: ['habit-form'], parts: ['habit-name'], touches: ['Sources/Form.swift'] }),
      order('streak', 'missed', 1, { owner: 'person', waits: ['form'], touches: ['Sources/Streak.swift'] }),
      order('history', 'history', 3, { screens: ['history'], parts: ['history-list', 'history-row'], touches: ['Sources/History.swift'] }),
    ],
    notes: [],
  },
  // The price of an answer in own words, as the stand-in agent gives it.
  estimate: {
    cost: { n: 2, lo: 1.5, hi: 3, basis: 'one screen state and one rule' },
    tradeoff: 'Gives up the proposed option’s simpler screen.',
    states,
    states_change: '',
    flags: [],
    needs_eng: false,
    notes: [],
  },
  build: { done: true, summary: 'Built it.', files: ['Sources/Form.swift'], checks: [{ cmd: 'node tools/test.mjs', ok: true }], choices: [], questions: [] },
  review: { verdict: 'fix', findings: [{ sev: 'major', area: 'layout', where: 'habit-form', what: 'The name field is missing its label.', fix: 'Add the label.' }], notes: [] },
};

function order(id, scenario, est, over = {}) {
  return {
    id, title: `Build the ${id}`, kind: 'scenario', scenario, goal: 'A person can see it work.', est, owner: 'agent',
    waits: [], touches: [], screens: [], parts: [], dont: [], stop: ['The spec contradicts the code.'], done: ['The Then is true.'], ...over,
  };
}

// ---------- fakes ----------

export const usage = { input: 100, output: 50, cache_read: 20, cache_write: 10, reasoning: 5, total: 180 };

export const reply = (value, over = {}) => ({
  ok: true, text: typeof value === 'string' ? value : JSON.stringify(value), error: null, usage, cost_usd: 0.01, ms: 5,
  turns: 1, provider: 'claude', model: 'sonnet', effort: 'medium', stop: null, ...over,
});

export const stageOf = (opts) => /^# Stage: (\w+)/m.exec(opts.system)[1];

/** The scenario ids a review prompt lists. */
export const promptScenarios = (prompt) => JSON.parse(/^## scenarios\n(.*)$/m.exec(prompt)[1]).map((s) => s.id);

/** A canned review with a verdict for every scenario of the prompt: `verdicts` maps an id to met, missed or unknown (met when left out). */
export function withVerdicts(review, prompt, verdicts = {}) {
  const scenarios = promptScenarios(prompt).map((id) => {
    const verdict = verdicts[id] ?? 'met';
    return { id, verdict, why: verdict === 'met' ? 'The code does it.' : verdict === 'missed' ? 'No code does this.' : 'No screenshot.', evidence: verdict === 'met' ? [{ kind: 'code', where: 'Sources/Form.swift:1' }] : [] };
  });
  const missed = scenarios.some((s) => s.verdict === 'missed');
  return { ...review, scenarios, verdict: missed || review.findings.some((f) => f.sev !== 'minor') ? 'fix' : 'pass' };
}

/**
 * @param {Record<string, any>} script per stage: a value, a list of values taken one per call (the last repeats),
 *   or a function of the call's options. A value that already looks like a result is returned as it is.
 */
export function fakeAgent(script = {}) {
  const calls = [];
  const runAgent = async (opts) => {
    const stage = stageOf(opts);
    calls.push({ stage, ...opts });
    let next = script[stage] ?? outputs[stage];
    if (typeof next === 'function') next = await next(opts);
    else if (Array.isArray(next)) next = next[Math.min(calls.filter((c) => c.stage === stage).length - 1, next.length - 1)];
    if (stage === 'review' && next && typeof next === 'object' && !('ok' in next) && !next.scenarios) next = withVerdicts(next, opts.prompt);
    return next && typeof next === 'object' && 'ok' in next && 'usage' in next ? next : reply(next);
  };
  return { runAgent, calls };
}

export function fakeSheets() {
  const calls = [];
  return {
    calls,
    async renderWires(layout, { outDir, only }) {
      calls.push(only ? `renderWires of ${only.join(' ')}` : 'renderWires');
      return layout.screens.flatMap((screen) =>
        screen.states.filter(({ target, state }) => !only || only.includes(`${screen.id}__${target}__${state}.png`)).map(({ target, state }) => {
          const name = `${screen.id}__${target}__${state}.png`;
          write(outDir, { [name]: 'png' });
          return { screen: screen.id, target, state, ok: true, file: path.join(outDir, name) };
        }),
      );
    },
    async compareAll({ wiresDir, outDir }) {
      calls.push(`compareAll of ${fs.readdirSync(wiresDir).filter((name) => name.includes('__')).length} wires`);
      write(outDir, { 'index.html': 'compared' });
    },
    async contactSheet(files, { out }) {
      calls.push(`contactSheet of ${files.length}`);
      fs.writeFileSync(out, 'png');
    },
  };
}

/**
 * The commands a test project's playout.json names count as set by the owner on this computer (PL-148), as a save in
 * Playout's settings makes them. A test of what is not trusted writes its project without this.
 */
export function trustProject(dir) {
  const settings = JSON.parse(fs.readFileSync(path.join(dir, '.playout', 'playout.json'), 'utf8'));
  trustCommands(dir, configuredCommands(settings).map((c) => c.command));
}

/**
 * A project in a temp folder with one new feature, and a context whose agent and image tools are fakes. `sub` puts the
 * project in a folder that far down the temp folder, as a package of a monorepo is.
 */
export async function makeFeature(t, { script, over, files = {}, routing, sub } = {}) {
  useHome(t);
  const dir = sub ? path.join(tempDir(t), sub) : tempDir(t);
  write(dir, { ...projectFiles(over), ...files });
  trustProject(dir);
  const agent = fakeAgent(script);
  const sheets = fakeSheets();
  const deps = { runAgent: agent.runAgent, sheets };
  const events = [];
  const record = await createFeature(dir, { brief: '# Habit tracker\n\nSet habits and check in daily.', deps });
  const open = (changes = {}) => openContext(dir, record.id, { deps, routing, onEvent: (e) => events.push(e), ...changes });
  return { dir, id: record.id, agent, sheets, events, deps, open, ctx: open() };
}

/** A feature's file as Playout reads it: what it keeps on this Mac under $PLAYOUT_HOME, else the repository's. */
export const readOut = (ctx, name) => fs.readFileSync(historicalFile(ctx.projectDir, ctx.featureId, name), 'utf8');
