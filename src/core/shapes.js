// Stage output contracts. One source of truth:
//   - validate.js checks agent output against these shapes
//   - describe.js prints them into each stage prompt
//
// Shape language
//   'string' | 'number' | 'boolean' | 'any'      a primitive, or anything
//   'id'                                         a string matching /^[a-z0-9][a-z0-9-]*$/
//   ['enum', 'a', 'b']                           one of the listed strings
//   [shape]                                      an array of that shape
//   { key: shape, 'key?': shape }                an object; a key ending in ? is optional; no other keys allowed
//   ['union', 'tag', { a: {..}, b: {..} }]       an object whose `tag` field picks the variant
//   ['ref', 'Name']                              a named shape from DEFS (allows recursion)

import { EXISTING_SHELLS } from './grounding.js';

export const FOOTING = ['enum', 'read', 'stated', 'assumed'];
export const FLAGS = ['enum', 'new-infrastructure', 'billing', 'data-model', 'navigation', 'privacy', 'release'];
export const STATES = ['enum', 'empty', 'loading', 'error', 'offline'];

const Source = { title: 'string', 'ref?': 'string' };
const InfoLine = { v: 'string', footing: FOOTING, 'ref?': 'string', 'unsupported?': 'string' };

// What choosing an answer or an option does elsewhere.
const Effect = ['union', 't', {
  given: { from: 'string', to: 'string' },              // rewrite this phrase in every Given
  adds: { d: 'id', why: 'string' },                     // decision d is now needed
  drops: { d: 'id', why: 'string' },                    // decision d is no longer needed
  rules_out: { d: 'id', o: 'id', why: 'string' },       // option o of decision d can no longer be chosen
  cost: { d: 'id', o: 'id', add: 'number', why: 'string' }, // option o of decision d costs this much more (or less)
  measure: { text: 'string' },                          // the measure the feature is judged by
  targets: { keep: ['string'] },                        // target ids the feature ships to
}];

const WorkSignature = {
  work: 'string',
  'component?': 'string',
  'newInfra?': 'boolean',
  'targetFamilies?': 'number',
  'customLayouts?': 'number',
  'newFilesBand?': 'string',
};

const Cost = {
  n: 'number', lo: 'number', hi: 'number', basis: 'string',
  'size?': ['enum', 'small', 'normal', 'large'],
  'signature?': ['ref', 'WorkSignature'],
  'scaleId?': 'string',
  'scaleRev?': 'string',
  'confidence?': ['enum', 'high', 'medium', 'low'],
};

const AskProposalTarget = {
  target: 'string',
  'minOS?': 'string',
  support: ['enum', 'available', 'conditional', 'none', 'unknown'],
  name: 'string',
  'forms?': ['string'],
  'limits?': 'any',
  needs: ['string'],
  sources: [Source],
  footing: FOOTING,
};

const AskProposal = {
  id: 'id',
  'base?': 'string',
  subject: ['enum', 'capability', 'surface'],
  key: 'id',
  targets: [AskProposalTarget],
  additions: [{ key: 'id', title: 'string', cost: ['ref', 'Cost'] }],
  'kitRefs?': [{ kind: ['enum', 'components', 'devices', 'surfaces', 'presets'], id: 'string', 'digest?': 'string' }],
};

// How a required state is covered for one option.
const StateFill = { s: STATES, how: ['enum', 'then', 'convention', 'na'], text: 'string' };

// ---------- wireframe format (see guidance/wire.md) ----------
const Tab = { label: 'string', 'icon?': 'string', 'id?': 'id' };
const NavItem = { 'icon?': 'string', 'label?': 'string', 'id?': 'id', 'disabled?': 'boolean' };
const base = { 'id?': 'id', 'w?': ['enum', '1/4', '1/3', '1/2', '2/3', '3/4', 'full'] };
const kids = { c: [['ref', 'Node']] };

const Node = ['union', 't', {
  section: { ...base, 'title?': 'string', 'footer?': 'string', ...kids },
  list: { ...base, ...kids },
  card: { ...base, ...kids },
  h: { ...base, 'align?': ['enum', 'top', 'center', 'bottom'], ...kids },
  v: { ...base, ...kids },
  grid: { ...base, cols: 'number', ...kids },
  text: { ...base, v: 'string', 's?': ['enum', 'large-title', 'title', 'headline', 'body', 'caption'], 'dim?': 'boolean' },
  row: {
    ...base, title: 'string', 'sub?': 'string', 'lead?': 'string', 'trail?': 'string', 'value?': 'string',
    'act?': 'id',                          // the lead or trail control, when it is tapped apart from the row
    'selected?': 'boolean',                // the row whose detail the next pane shows
    'swipe?': ['string'],                  // labels of its swipe actions
  },
  button: { ...base, label: 'string', 'kind?': ['enum', 'primary', 'secondary', 'plain', 'destructive'], 'icon?': 'string', 'disabled?': 'boolean' },
  seg: { ...base, items: ['string'], active: 'number' },
  field: { ...base, label: 'string', 'value?': 'string', 'hint?': 'string', 'error?': 'string' },
  toggle: { ...base, label: 'string', on: 'boolean' },
  stepper: { ...base, label: 'string', value: 'string' },
  picker: { ...base, label: 'string', value: 'string' },
  chips: { ...base, items: ['string'], 'on?': ['number'] },
  week: { ...base, days: ['string'], marks: ['string'] },
  month: { ...base, 'title?': 'string', 'marks?': ['string'] },
  progress: { ...base, v: 'number', 'label?': 'string' },
  ring: { ...base, v: 'number', 'label?': 'string' },
  chart: { ...base, kind: ['enum', 'bar', 'line', 'heat'], 'label?': 'string' },
  stat: { ...base, label: 'string', value: 'string', 'sub?': 'string' },
  banner: { ...base, text: 'string', 'action?': 'string' },
  empty: { ...base, title: 'string', 'text?': 'string', 'action?': 'string' },
  image: { ...base, 'label?': 'string', 'ratio?': 'string' },
  divider: { ...base },
  spacer: { ...base },
  custom: { ...base, name: 'string', 'label?': 'string', 'lines?': 'number' },
}];

export const WIRE_REGIONS = ['nav', 'nav-item', 'tabs', 'tab', 'panes', 'sheet', 'alert', 'action'];
export const WIRE_CATALOG_NODES = [...Object.keys(Node[2]), ...WIRE_REGIONS];

const Nav = { title: 'string', 'large?': 'boolean', 'back?': 'string', 'lead?': [NavItem], 'trail?': [NavItem] };
const Sheet = { 'id?': 'id', 'title?': 'string', 'detent?': ['enum', 'medium', 'large'], 'edge?': ['enum', 'left', 'right'], 'lead?': [NavItem], 'trail?': [NavItem], body: [['ref', 'Node']] };
const Action = { label: 'string', 'role?': ['enum', 'destructive', 'cancel'], 'id?': 'id' };
const Alert = { 'id?': 'id', title: 'string', 'text?': 'string', 'style?': ['enum', 'alert', 'dialog'], 'from?': 'id', actions: [Action] };
const Pane = { 'id?': 'id', role: ['enum', 'sidebar', 'content', 'detail'], w: ['enum', '1/3', '2/5', '1/2', '3/5', '2/3'], 'nav?': Nav, body: [['ref', 'Node']] };

// One screen in one state. Use `body` for a single column, or `panes` for a wide state. Never both.
// A moment that is only a sheet or an alert names the screen beneath it in `over` and has neither.
const Screen = {
  'over?': 'id',
  'nav?': Nav,
  'tabs?': { items: [Tab], active: 'number' },
  'body?': [['ref', 'Node']],
  'panes?': [Pane],
  'sheet?': Sheet,
  'alert?': Alert,
  'notes?': [{ 'part?': 'id', text: 'string' }],
  // How parts move as the person scrolls (src/core/behaviors.js). `part`: a part id on the screen, `nav`, `tabs` or a
  // library pattern of the screen (`fab`). from/to: heights in points (collapse-on-scroll). at: points of scroll before
  // a part shows (show-on-scroll). rate: the share of the scroll speed a parallax layer moves at, 0 to 1.
  'behaviors?': [{ part: 'id', kind: ['enum', 'collapse-on-scroll', 'hide-on-scroll', 'show-on-scroll', 'sticky', 'parallax'], 'from?': 'number', 'to?': 'number', 'at?': 'number', 'rate?': 'number' }],
};

// One answer to a decision.
const Option = {
  id: 'id', name: 'string', then: 'string',
  cost: ['ref', 'Cost'],
  thin: 'boolean',                   // the thinnest option that still works
  'builds_on?': 'id',                // the thinner option this one can be built on later
  tradeoff: 'string', evidence: 'string', footing: FOOTING,
  'today?': 'string',                // what the product does today where this option lands, or what is unknown
  'today_ref?': 'string',            // the file `today` was read from; left out when nothing was read
  'change?': 'string',               // what choosing this option changes from today
  needs_eng: 'boolean', flags: [FLAGS],
  states: [['ref', 'StateFill']],
  effects: [['ref', 'Effect']],
  'wire?': ['ref', 'Screen'],        // required when the decision's kind is screen
};

// What is answered without asking. A line that is behavior to build is a scenario by convention:
// it carries given, when, then, cost and screen, and is drawn, priced and built like a decided one.
const Settled = {
  id: 'id', text: 'string', source: 'string', footing: FOOTING,
  'given?': 'string', 'when?': 'string', 'then?': 'string',
  'cost?': ['ref', 'Cost'], 'screen?': 'id',
  'changes_build?': 'boolean',   // an assumed line that changes what gets built holds the ready check (PL-219)
  'unsupported?': 'string',      // why the file its source cites does not say it (PL-439)
};

const DecisionStart = { wire: ['ref', 'Screen'], 'action?': 'id' };

export const DEFS = { Node, Screen, DecisionStart, Effect, Cost, WorkSignature, AskProposal, Source, StateFill };

// ---------- stage outputs ----------
export const STAGES = {
  // What the project is built with, and how that is known.
  ground: {
    footing_line: 'string',
    // `unsupported` (PL-219, PL-439): why the file a line cites does not say it. Playout sets it with footing `assumed`.
    stack: [{ k: 'string', v: 'string', footing: FOOTING, 'ref?': 'string', 'unsupported?': 'string' }],
    navigation: { pattern: 'string', places: ['string'], footing: FOOTING, 'ref?': 'string', 'unsupported?': 'string' },
    catalog: [{
      node: 'string', name: 'string', built_with: 'string',
      kind: ['enum', 'sdk', 'design-system', 'custom'],
      'limits?': 'string', footing: FOOTING, 'ref?': 'string', 'unsupported?': 'string',
    }],
    conventions: [{ id: 'id', text: 'string', footing: FOOTING, 'ref?': 'string', 'unsupported?': 'string' }],
    'existing_screens?': [{ 'id?': 'id', name: 'string', layout: 'string', footing: FOOTING, 'ref?': 'string', 'poses?': ['string'], 'shell?': ['enum', ...EXISTING_SHELLS], 'changes_build?': 'boolean', 'unsupported?': 'string' }],
    'supports?': { 'text_size?': InfoLine, 'rtl?': InfoLine, 'longest_language?': InfoLine },
    'fixed?': { 'brand?': InfoLine, 'design_system?': InfoLine, 'accessibility?': InfoLine },
    'visual?': ['enum', 'established', 'early'],   // whether the app has a visual language a spec can follow
    risk_areas: ['string'],
    notes: ['string'],
  },

  // A few visual directions for a new or early app, each from named design approaches, with tokens for every target.
  // Sizes are points: pt on Apple platforms, dp on Android, CSS px on the web.
  visual: {
    skills: [{ id: 'id', name: 'string', why: 'string' }],
    options: [{
      id: 'id', name: 'string', summary: 'string', skills: ['id'],
      sample: { title: 'string', items: ['string'], action: 'string' },
      tokens: {
        type: [{ role: 'id', size: 'number', weight: 'number', line: 'number', font: [{ target: 'string', family: 'string' }] }],
        spacing: [{ name: 'id', value: 'number' }],
        radius: [{ name: 'id', value: 'number' }],
        color: [{ name: 'id', value: 'string' }],
        shadow: [{ name: 'id', x: 'number', y: 'number', blur: 'number', color: 'string', opacity: 'number' }],
      },
    }],
    notes: ['string'],
  },

  research: {
    summary: 'string',
    findings: [{ id: 'id', claim: 'string', detail: 'string', footing: FOOTING, sources: [Source] }],
    settled: [{ id: 'id', text: 'string', source: 'string', footing: FOOTING, 'changes_build?': 'boolean', 'unsupported?': 'string' }],
    notes: ['string'],
  },

  facts: {
    facts: [{
      id: 'id',
      kind: ['enum', 'audience', 'outcome', 'data', 'platforms', 'constraint', 'dependency'],
      q: 'string', found: 'string', footing: FOOTING, 'ref?': 'string',
      'unsupported?': 'string',   // why the file its ref cites does not say what was found (PL-601)
      answers: [{ id: 'id', label: 'string', detail: 'string', needs_eng: 'boolean', effects: [['ref', 'Effect']] }],
      proposed: 'id', why: 'string',
    }],
    notes: ['string'],
  },

  decisions: {
    decisions: [{
      id: 'id', kind: ['enum', 'screen', 'system'],
      title: 'string', given: 'string', when: 'string',
      why: 'string',                       // why this is the team's to decide
      must: 'boolean',                     // the feature cannot work without an answer to this
      'screen?': 'id',                     // the screen this decision lives on
      'drawn_in?': 'string',               // "<target>/<state>" its wireframes are drawn in, when not the primary state
      'start?': ['ref', 'DecisionStart'],  // the screen before the When, with the id of the part it acts on when known
      'needs?': [{ ref: 'id', is: 'id' }], // only on the path when that fact or decision has that answer
      options: [Option],
      proposed: 'id', reason: 'string',
    }],
    settled: [Settled],
    notes: ['string'],
  },

  layout: {
    footing_line: 'string',
    fixture: 'any',                        // the sample data every wireframe and the app's demo mode show: { today, weekday, ... }
    parts: [{ id: 'id', name: 'string', node: 'string', built_with: 'string', footing: FOOTING, 'library?': 'id' }],
    screens: [{
      id: 'id', name: 'string', route: 'string', scenarios: ['id'],
      'library?': ['id'],                  // optional static patterns placed by the library
      'setup?': 'string',                  // what demo mode sets up for this route beyond the fixture: the case, the selection, what is presented
      states: [{ target: 'string', state: 'string', 'same_as?': 'string', 'screen?': ['ref', 'Screen'], 'based_on?': 'id', 'shell_change?': 'string' }],
    }],
    flows: [{ from: 'id', action: 'string', to: 'id', 'part?': 'id', 'scenario?': 'id' }],
    'appearance?': { accent: 'string', surface: 'string' },
    notes: ['string'],
  },

  plan: {
    orders: [{
      id: 'id', title: 'string',
      kind: ['enum', 'scenario', 'enabling'],
      'work_kind?': ['enum', 'behavior', 'layout'],
      'scenario?': 'id',
      goal: 'string', est: 'number',
      owner: ['enum', 'agent', 'person'],
      waits: ['id'], touches: ['string'], screens: ['id'], parts: ['id'],
      dont: ['string'], stop: ['string'], done: ['string'],
    }],
    notes: ['string'],
  },

  build: {
    done: 'boolean',
    'lines_met?': 'boolean',                           // every done line is implemented, pending blocked checks
    summary: 'string',
    files: ['string'],
    checks: [{ cmd: 'string', ok: 'boolean', 'blocked?': 'boolean', 'note?': 'string' }],
    choices: [{ what: 'string', why: 'string' }],   // engineering choices the builder made
    questions: ['string'],                           // product questions it could not answer from the spec
    'engineering?': [{ question: 'string', ref: 'string' }], // engineering questions for an engineering record's owner
  },

  review: {
    verdict: ['enum', 'pass', 'fix'],
    // One per scenario of slice 1. Optional so reviews written before verdicts still read.
    'scenarios?': [{
      id: 'id',
      verdict: ['enum', 'met', 'missed', 'unknown'],
      why: 'string',
      evidence: [{ kind: ['enum', 'test', 'code', 'screen'], where: 'string', 'note?': 'string' }],
    }],
    findings: [{
      sev: ['enum', 'blocker', 'major', 'minor'],
      area: ['enum', 'scenario', 'layout', 'code', 'simplicity', 'tests'],
      where: 'string', what: 'string', fix: 'string',
      'scenario?': 'id',
    }],
    notes: ['string'],
  },

  // Interactive stages (web app)
  ask: {
    answer: 'string',
    per_target: [{ target: 'string', name: 'string', exists: 'boolean', shows: 'string', taps: 'string', updates: 'string', needs: ['string'] }],
    adds: [{ title: 'string', why: 'string', cost: ['ref', 'Cost'] }],
    'proposal?': ['ref', 'AskProposal'],
    sources: [Source], footing: FOOTING,
    notes: ['string'],
  },

  draft: {
    question: 'string',                    // one clarifying question, or '' when none is needed
    versions: [{
      id: 'id', name: 'string', kind: ['enum', 'new-option', 'other-option', 'cut'],
      'option?': Option,                   // a full option when kind is new-option
      'pick?': 'id', 'slice?': 'number',
      why: 'string',
    }],
    notes: ['string'],
  },

  // The cost of an answer a person wrote in their own words, estimated as the decisions stage prices an option.
  estimate: {
    cost: ['ref', 'Cost'],
    tradeoff: 'string',
    states: [['ref', 'StateFill']],
    states_change: 'string',               // how its states differ from the proposed option's, or '' when they do not
    flags: [FLAGS],
    needs_eng: 'boolean',
    notes: ['string'],
  },

  // A deeper estimate of slice 1 for the number of agents a person chose, from what the code shows.
  deeper: {
    minutes: { n: 'number', lo: 'number', hi: 'number' },  // total agent time: every agent's minutes added together
    wall: { n: 'number', lo: 'number', hi: 'number' },     // wall-clock minutes with that many agents at once
    tokens: { n: 'number', lo: 'number', hi: 'number' },   // every agent's tokens together
    basis: 'string',
    evidence: [{ file: 'string', why: 'string' }],         // files read, and what each showed about the work
    notes: ['string'],
  },

  setup: {
    reply: 'string',
    changes: [{ file: ['enum', 'PROJECT.md', 'AGENTS.md', 'playout.json'], why: 'string', 'find?': 'string', replace: 'string' }],
    'allowanceEvidence?': { 'answers?': ['string'], 'preset?': 'string', 'proposed?': 'number' },
    refused: [{ asked: 'string', guarantee: 'number', instead: 'string' }],
    notes: ['string'],
  },
};
