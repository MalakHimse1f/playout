// A SaaS app that ships to iPhone and the web, and a billing feature that ships to the web only.
// Canned agent replies that pass the real checks, and a fake agent that keeps every prompt it was given,
// so a test (or a person looking at the running app) can see what each stage was told.
import { outputs, reply, stageOf } from './helpers.js';

export const saasSettings = (over = {}) => ({
  v: 1,
  name: 'Ledger',
  repo: null,
  targets: [
    { id: 'iphone', states: ['portrait'], min_os: 'iOS 27' },
    { id: 'web', states: ['laptop'], min_os: 'Evergreen browsers' },
  ],
  kit: 'swiftui',
  unit: 'days',
  allowance: { n: 10, by: 'Sam', on: '2026-12-03', route: 'words', basis: 'one piece of work' },
  playbook: {
    steps: ['brief', 'research', 'decide', 'scope', 'layout', 'spec', 'backlog'],
    facts: ['audience', 'platforms'],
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

export const saasFiles = (over) => ({
  '.playout/PROJECT.md': '# Ledger\n\nInvoicing for small teams. Ships to iPhone and the web. Owners pay for their plan on the web.\n',
  '.playout/AGENTS.md': 'Scenarios are written as Given, When, Then.\n',
  '.playout/playout.json': saasSettings(over),
});

export const billingBrief = '# Billing\n\nLet an owner see their invoices and change their plan.';

const states = [
  { s: 'empty', how: 'na', text: 'There is always a plan to show.' },
  { s: 'error', how: 'na', text: 'Nothing is typed here.' },
];

const option = (id, name, n, then, over = {}) => ({
  id, name, then, cost: { n, lo: n, hi: n, basis: 'one screen' }, thin: false, tradeoff: 'Gives up some detail.',
  evidence: 'Common in invoicing apps.', footing: 'assumed', needs_eng: false, flags: [], states, effects: [], ...over,
});

export const billingWires = {
  list: { nav: { title: 'Billing' }, body: [{ t: 'list', id: 'invoice-list', c: [{ t: 'row', id: 'invoice-row', title: 'November invoice' }] }] },
  month: { nav: { title: 'Billing' }, body: [{ t: 'month', id: 'invoice-month', marks: ['1', '15'] }] },
  plan: { nav: { title: 'Plan' }, body: [{ t: 'picker', id: 'plan-picker', label: 'Plan', value: 'Team' }] },
  planField: { nav: { title: 'Plan' }, body: [{ t: 'field', id: 'plan-name', label: 'Plan', value: 'Team' }] },
};

export const billingOutputs = {
  ground: { ...outputs.ground, stack: [{ k: 'platform', v: 'Web app and iPhone app', footing: 'stated', ref: 'PROJECT.md' }] },
  research: {
    summary: 'Billing pages list invoices and let the owner change plan. Downloads follow convention.',
    findings: [{ id: 'history', claim: 'Apps differ on how far back invoices go.', detail: 'Some show a year, some everything.', footing: 'assumed', sources: [] }],
    settled: [{ id: 'download', text: 'Each invoice downloads as a PDF.', source: 'common to invoicing apps', footing: 'assumed' }],
    notes: [],
  },
  facts: {
    facts: [
      {
        id: 'who', kind: 'audience', q: 'Who pays?', found: 'The team owner.', footing: 'stated', ref: 'PROJECT.md',
        answers: [{ id: 'owner', label: 'The team owner', detail: 'One person pays.', needs_eng: false, effects: [{ t: 'given', from: 'the user', to: 'an owner' }] }],
        proposed: 'owner', why: 'PROJECT.md says so.',
      },
      {
        id: 'platforms', kind: 'platforms', q: 'Where does billing ship?', found: 'The web only.', footing: 'stated', ref: 'the brief',
        answers: [{ id: 'web', label: 'The web', detail: 'Owners pay on the web.', needs_eng: false, effects: [{ t: 'targets', keep: ['web'] }] }],
        proposed: 'web', why: 'A person chose the web for this feature.',
      },
    ],
    notes: [],
  },
  decisions: {
    decisions: [
      {
        id: 'invoices', kind: 'screen', title: 'How invoices are listed', given: 'the owner has paid before', when: 'the owner opens billing',
        why: 'Products differ here.', must: true, screen: 'billing',
        options: [
          option('list', 'A list', 2, 'A list shows each invoice, newest first.', { thin: true, wire: billingWires.list }),
          option('month', 'A calendar', 4, 'A month grid marks the days an invoice was paid.', { wire: billingWires.month }),
        ],
        proposed: 'list', reason: 'It covers the brief.',
      },
      {
        id: 'plan', kind: 'screen', title: 'How the plan is changed', given: 'the owner is on a plan', when: 'the owner changes plan',
        why: 'Products differ here.', must: false, screen: 'plan',
        options: [
          option('picker', 'A picker', 2, 'A picker offers each plan with its price.', { thin: true, wire: billingWires.plan }),
          option('typed', 'A typed name', 3, 'The owner types the plan name.', { wire: billingWires.planField }),
        ],
        proposed: 'picker', reason: 'Fewer mistakes.',
      },
    ],
    settled: [],
    notes: [],
  },
  layout: {
    footing_line: outputs.ground.footing_line,
    fixture: { today: '2026-12-03', weekday: 'Thursday', invoices: ['November invoice'] },
    parts: [
      { id: 'invoice-list', name: 'Invoice list', node: 'list', built_with: 'List', footing: 'assumed' },
      { id: 'invoice-row', name: 'Invoice row', node: 'row', built_with: 'LabeledContent', footing: 'assumed' },
      { id: 'plan-picker', name: 'Plan picker', node: 'picker', built_with: 'Picker', footing: 'assumed' },
    ],
    screens: [
      { id: 'billing', name: 'Billing', route: '/billing', scenarios: ['invoices'], states: [{ target: 'web', state: 'laptop', screen: billingWires.list }] },
      { id: 'plan', name: 'Plan', route: '/billing/plan', scenarios: ['plan'], states: [{ target: 'web', state: 'laptop', screen: billingWires.plan }] },
    ],
    flows: [{ from: 'billing', action: 'Change plan', to: 'plan' }],
    notes: [],
  },
  plan: {
    orders: [
      {
        id: 'invoices', title: 'Build the invoice list', kind: 'scenario', scenario: 'invoices', goal: 'An owner sees their invoices.', est: 2, owner: 'agent',
        waits: [], touches: ['web/billing.js'], screens: ['billing'], parts: ['invoice-list', 'invoice-row'], dont: [], stop: ['The spec contradicts the code.'], done: ['The Then is true.'],
      },
      {
        id: 'plan', title: 'Build the plan picker', kind: 'scenario', scenario: 'plan', goal: 'An owner changes plan.', est: 2, owner: 'agent',
        waits: ['invoices'], touches: ['web/plan.js'], screens: ['plan'], parts: ['plan-picker'], dont: [], stop: ['The spec contradicts the code.'], done: ['The Then is true.'],
      },
    ],
    notes: [],
  },
  ask: {
    answer: 'Yes. A receipt can be emailed after each payment.',
    per_target: [{ target: 'web', name: 'Email receipt', exists: true, shows: 'A receipt email', taps: 'Opens the invoice', updates: 'On payment', needs: [] }],
    adds: [], sources: [], footing: 'assumed', notes: [],
  },
};

/** A fake agent for the billing feature. `calls` keeps each stage and the prompt it was given. */
export function billingAgent(over = {}) {
  const calls = [];
  const runAgent = async (opts) => {
    const stage = stageOf(opts);
    calls.push({ stage, prompt: opts.prompt });
    let next = over[stage] ?? billingOutputs[stage];
    if (typeof next === 'function') next = await next(opts);
    return reply(next);
  };
  return { runAgent, calls };
}
