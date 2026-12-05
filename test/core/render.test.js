import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import { itemState, renderHandoff } from '../../src/core/handoff.js';
import { contextOf, fill, LIST_FIELDS, printsObjects, renderBacklog, renderBrief, renderFeature, renderOrder, renderSpec } from '../../src/core/render.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));
const record = () => load('habit-record');
const project = (playbook = {}, extra = {}) => {
  const p = load('habit-project');
  return { ...p, ...extra, playbook: { ...p.playbook, ...playbook } };
};

const product = { by: 'Lane', seat: 'product', at: '2026-12-04T08:00:00Z' };
const eng = { ...product, by: 'Dev', seat: 'engineering' };
const FOOTING = 'No repository was read. Components are assumed from SwiftUI defaults.';
const BUILT_IN = ['gwt', 'ears', 'story', 'checklist'];

const bare = (text) => text.toLowerCase().replace(/\.$/, '');
const says = (output, text) => output.toLowerCase().includes(bare(text));

function holdsEveryScenario(output, r) {
  for (const s of R.scenarios(r)) {
    assert.ok(output.includes(s.title), s.title);
    for (const slot of [s.given, s.when, s.then]) assert.ok(says(output, slot), `${s.id}: ${slot}`);
  }
}

test('source evidence names the exact mock and pose and travels into its work order', () => {
  const r = record();
  const [first, second] = r.stage.layout.screens;
  const pose = first.states[0];
  const key = `${pose.target}/${pose.state}`;
  pose.based_on = 'example';
  r.stage.ground.existing_screens = [{
    id: 'example', name: 'Current habit form', layout: 'The toolbar sits above the form.',
    footing: 'read', ref: 'HabitForm.swift:20', poses: [key],
  }];
  const spec = renderSpec(r, project());
  assert.ok(spec.includes(`**${first.name} · ${key}**. Existing: Current habit form (read). The toolbar sits above the form. Source: HabitForm.swift:20.`));
  assert.ok(spec.includes(`**${second.name} · ${key}**. No existing screen linked.`));
  const linked = r.stage.plan.orders.find((order) => order.screens.includes(first.id));
  assert.match(renderOrder(r, project(), linked.id), /Existing screen evidence[\s\S]*HabitForm\.swift:20/);
});

test('a work order ties the scenario action to its before and after drawing for each pose', () => {
  const r = record();
  const flow = r.stage.layout.flows.find(({ to }) => to === 'habit-detail');
  flow.scenario = 'history';
  const before = r.stage.layout.screens.find(({ id }) => id === flow.from);
  const after = r.stage.layout.screens.find(({ id }) => id === flow.to);
  const phone = { target: 'iphone', state: 'portrait' };
  before.states = before.states.filter(({ target }) => target !== phone.target);
  const spec = renderOrder(r, project(), 'history');
  const drawings = spec.split('## Scenario drawings')[1].split('## ')[0];
  assert.match(drawings, /iphone\/portrait · Tap a habit row\. Before drawing missing for Today\. After .+habit-detail__iphone__portrait\.png/);
  assert.match(drawings, /duo\/open-landscape · Tap a habit row\. Before .+today__duo__open-landscape\.png.+After .+habit-detail__duo__open-landscape\.png/);
  assert.doesNotMatch(renderOrder(r, project(), 'frequency'), /## Scenario drawings/);
  const agent = renderOrder(r, project(), 'history', { forAgent: true });
  assert.match(agent, /duo\/open-landscape · Tap a habit row\. Before .+\x60today\x60.+After .+\x60habit-detail\x60/);
  assert.doesNotMatch(agent, /\.png/);
  after.states = after.states.filter(({ target }) => target !== phone.target);
  assert.match(renderOrder(r, project(), 'history'), /iphone\/portrait · Tap a habit row\. Before drawing missing for Today\. After drawing missing for One habit\./);
});

test('a drawing with no picture from the export is named missing, in the order and in the copied text', () => {
  const r = record();
  r.stage.layout.flows.find(({ to }) => to === 'habit-detail').scenario = 'history';
  const all = new Set(r.stage.layout.screens.flatMap((s) => s.states.map((x) => `${s.id}__${x.target}__${x.state}.png`)));
  const drawn = new Set([...all].filter((name) => !name.startsWith('today__')));
  const order = renderOrder(r, project(), 'history', { drawn });
  assert.match(order, /duo\/open-landscape · Tap a habit row\. Before drawing missing for Today, it did not render\. After One habit \(`\.\.\/wires\/habit-detail__duo__open-landscape\.png`\)/);
  assert.doesNotMatch(order, /today__/, 'no link to a picture that is not there');
  const inline = renderHandoff(r, project(), 'history', { state: itemState(r, 'history'), drawn });
  assert.match(inline, /Before drawing missing for Today, it did not render\. After One habit \(`\.playout\/features\/[^/]+\/out\/wires\/habit-detail__duo__open-landscape\.png`\)/);
  assert.equal(renderOrder(r, project(), 'history', { drawn: all }), renderOrder(r, project(), 'history'), 'with every picture there, the order is as before');
  assert.doesNotMatch(renderOrder(r, project(), 'history', { drawn: new Set(), forAgent: true }), /did not render/, 'a Playout builder is given the drawings themselves');
});

test('Spec keeps cited research claims alongside their source links', () => {
  const r = record();
  r.stage.research.findings = [
    { id: 'clear', claim: 'A labeled button makes a save action visible.', footing: 'read', sources: [{ title: 'Form guidance', ref: 'https://example.com/forms' }, { title: 'Pattern', ref: 'https://example.com/forms(cases)?mode=1#input' }] },
    { id: 'recall', claim: 'Users may prefer a shortcut.', footing: 'assumed', sources: [] },
  ];
  const spec = renderSpec(r, project());
  assert.match(spec, /## Research sources\n\n- A labeled button makes a save action visible\. \[Form guidance\]\(https:\/\/example\.com\/forms\)/);
  assert.ok(spec.includes('[Pattern](<https://example.com/forms(cases)?mode=1#input>)'));
  assert.ok(!spec.split('## Research sources')[1].includes('shortcut'));
});

test('the template syntax', () => {
  const template = 'A {{name}}\n{{#items}}\n- {{.}} of {{name}}\n{{/items}}\n{{^none}}\nEmpty\n{{/none}}\n{{#deep.er}}yes{{/deep.er}}{{missing}}';
  assert.equal(fill(template, { name: 'list', items: ['a', 'b'], none: [], deep: { er: true } }), 'A list\n- a of list\n- b of list\nEmpty\nyes');
  assert.equal(fill('{{#n}}<{{.}}>{{/n}}', { n: [1, 0, 'x'] }), '<1><0><x>');
  assert.equal(fill('{{#rows}}{{name}} {{/rows}}', { name: 'x', rows: [{ name: 'a' }, { name: 'b' }] }), 'a b ');
  assert.throws(() => fill('{{#a}}', {}), /never closed/);
  assert.throws(() => fill('{{#a}}{{/b}}', {}), /closes nothing/);
});

/** A record with something in every list a template can repeat. */
function everyList() {
  let r = R.setThin(record(), 'history', true, product).record;
  r = R.comment(r, { on: { kind: 'decision', ref: 'frequency' }, kind: 'scope', text: 'Weekdays can wait.' }, eng).record;
  r = R.back(r, 'c1', 'keep', product).record;
  r = R.back(r, 'c1', 'keep', eng).record;
  r = R.settle(r, 'c1', eng).record;
  r = R.comment(r, { on: { kind: 'decision', ref: 'frequency' }, kind: 'scope', text: 'Still open.' }, eng).record;
  delete r.choices['avoid-logging'];
  r.exceptions.push({ by: 'Lane', why: 'One more day.', at: product.at, over: 1 });
  return r;
}

test('the fields a template can name are the ones its lists pass', () => {
  const context = contextOf(everyList(), project());
  for (const [name, fields] of Object.entries(LIST_FIELDS)) {
    const items = name === 'states' ? context.scenarios.flatMap((s) => s.states) : context[name];
    assert.ok(items.length, name);
    const texts = items.flatMap((item) => Object.entries(item).filter(([, v]) => !Array.isArray(v) && typeof v !== 'boolean').map(([key]) => key));
    assert.deepEqual([...new Set(texts)].sort(), [...fields].sort(), name);
  }
});

test('a template that would print raw records is named, with the list and its fields', () => {
  const context = contextOf(everyList(), project());
  for (const [name, fields] of Object.entries(LIST_FIELDS)) {
    const around = (inner) => (name === 'states' ? `{{#scenarios}}{{#states}}${inner}{{/states}}{{/scenarios}}` : `{{#${name}}}${inner}{{/${name}}}`);
    assert.match(fill(around('{{.}}'), context), /\[object Object\]/, name);
    const why = printsObjects(around('- {{.}}\n- {{.}}'));
    assert.ok(why.includes(`{{.}} inside ${name} is a whole item. Name a field there instead: {{${fields[0]}}}`), why);
    assert.equal(why.split('{{.}}').length, 2, 'said once');
    const named = around(fields.map((f) => `{{${f}}}`).join(' '));
    assert.equal(printsObjects(named), null, name);
    assert.doesNotMatch(fill(named, context), /\[object/, name);
  }
  assert.match(printsObjects('{{#hasOpen}}\n{{#open}}{{.}}{{/open}}\n{{/hasOpen}}'), /inside open is a whole item.*\{\{title\}\}, \{\{slice\}\} or \{\{choices\}\}/);
  assert.match(printsObjects('{{#scenarios}}{{states}}{{/scenarios}}'), /\{\{states\}\} is a list.*\{\{state\}\} or \{\{text\}\}/);
  assert.match(printsObjects('{{outOfScope}}'), /\{\{outOfScope\}\} is a list.*\{\{name\}\} or \{\{why\}\}/);
  assert.match(printsObjects('{{words}}'), /\{\{words\}\} is a record.*\{\{words\.slice\}\}/);
  assert.match(printsObjects('{{.}}'), /outside every list.*\{\{title\}\}/);
  const two = printsObjects('{{#parts}}{{.}}{{/parts}}{{^open}}{{screens}}{{/open}}');
  assert.match(two, /^The spec would print “\[object Object\]”\. .*inside parts.*\{\{screens\}\} is a list/);
  // Text stays text: a screen's states, a value that wraps itself, a word, a name nothing has.
  for (const fine of [
    '{{#screens}}{{states}}{{#states}}{{.}}{{/states}}{{/screens}}', '{{#handoff}}{{.}}{{/handoff}}', '{{#words}}{{slice}}{{/words}} {{words.order}}',
    '{{#nothing}}{{.}}{{/nothing}}{{missing}}', '{{#hasSettled}}{{.}}{{/hasSettled}}', '{{#scenarios}}{{#system}}{{.}}{{/system}}{{/scenarios}}',
    '{{#unclosed}}', // fill says what is wrong with the tags
  ]) assert.equal(printsObjects(fine), null, fine);
});

test('the set-up guide lists every list and its fields', () => {
  const guide = readFileSync(new URL('../../guidance/stages/setup.md', import.meta.url), 'utf8');
  const rows = guide.split('\n').filter((l) => l.startsWith('| `')).map((l) => l.split('|').slice(1, 3));
  const rowOf = (name) => rows.find(([lists]) => lists.includes(`\`${name}\``))?.[1];
  for (const [name, fields] of Object.entries(LIST_FIELDS)) {
    let row = rowOf(name);
    assert.ok(row, name);
    if (row.includes('as `scenarios`')) row += rowOf('scenarios');
    for (const field of fields) assert.ok(row.includes(`\`${field}\``), `${name}: ${field}`);
  }
  assert.doesNotMatch(guide, /`\{\{\.\}\}` for/);
});

for (const template of BUILT_IN) {
  test(`${template}: footing first, every scenario, the guarantees`, () => {
    const out = renderSpec(record(), project({ template }));
    assert.equal(out.split('\n')[0], FOOTING);
    holdsEveryScenario(out, record());
    assert.match(out, /8 of 10 days\. Ready check: passed\./);
    assert.match(out, /## Out of scope for this slice/);
    assert.match(out, /Every few days: decided against/);
    assert.match(out, /## For engineering to confirm\n\n- Navigation: Tab bar/);
    // Parts and rules stand elsewhere in the spec with their footing: here they are counted, not repeated.
    const confirm = out.split('For engineering to confirm')[1];
    assert.match(confirm, /\d+ parts? marked assumed in the parts table/);
    assert.match(confirm, /\d+ rules? marked assumed where the conventions are listed/);
    assert.doesNotMatch(confirm, / for: |Check off a habit/);
    assert.match(out, /Chosen: Month grid.*by Lane on 2026-12-03/);
    assert.match(out, /Set aside: This week only/);
    assert.match(out, /## Scenarios by convention\n[\s\S]*Check off a habit for today[\s\S]*By convention: common to habit trackers, 0\.5 days \(0\.5 to 1\)[\s\S]*## Out of scope/);
    assert.match(out, /## Settled by convention\n[\s\S]*Habits stay on this device\. \(PROJECT\.md, stated\)/);
    assert.doesNotMatch(out.split('## Settled by convention')[1].split('\n## ')[0], /Check off/);
    assert.doesNotMatch(out, /\{\{|undefined|\[object|—|Scenarios as decided|Decision record/);
    assert.equal(out, renderSpec(record(), project({ template })));
  });

  test(`${template}: prints no raw record`, async () => {
    assert.equal(printsObjects((await import(`../../kits/templates/${template}.js`)).default), null);
  });
}

test('each form reads its own way', () => {
  const spec = (template) => renderSpec(record(), project({ template }));
  assert.match(spec('gwt'), /Given a person building habits opens one habit\nWhen they look back at how it went\nThen a month grid/);
  assert.match(spec('ears'), /While a person building habits opens one habit, when they look back at how it went, the system shall ensure that a month grid/);
  assert.match(spec('story'), /As a person building habits, I want this to hold: a month grid/);
  assert.match(spec('checklist'), /- \[ \] \*\*Looking back at a habit\*\*/);
});

test('a team template gets what it leaves out appended', () => {
  const custom = project({ template: 'templates/ours.md' }, { templateText: '# {{title}}\n\n{{#scenarios}}\n* {{title}}: {{thenClause}}\n{{/scenarios}}\n' });
  const out = renderSpec(record(), custom);
  assert.equal(out.split('\n')[0], FOOTING);
  holdsEveryScenario(out, record());
  for (const heading of ['Scenarios as decided', 'Scenarios by convention', 'Decision record', 'Out of scope', 'Settled by convention', 'For engineering to confirm']) {
    assert.match(out, new RegExp(`## ${heading}`));
  }
  assert.match(out, /8 of 10 days\. Ready check: passed\./);
  assert.throws(() => renderSpec(record(), project({ template: 'templates/ours.md' })), /there is no file \.playout\/templates\/ours\.md/);
});

test('cuts, comments and the team words show in the spec', () => {
  let r = R.setThin(record(), 'history', true, product).record;
  r = R.comment(r, { on: { kind: 'decision', ref: 'frequency' }, kind: 'scope', text: 'Weekdays can wait.' }, eng).record;
  r = R.back(r, 'c1', 'keep', product).record;
  r = R.back(r, 'c1', 'keep', eng).record;
  r = R.settle(r, 'c1', eng).record;
  const out = renderSpec(r, project({ words: { slice: 'increment' } }));
  assert.match(out, /\*\*Increment 1 of 2\.\*\*/);
  assert.match(out, /Looking back at a habit \(for now\)/);
  assert.match(out, /Full version in increment 2: Month grid/);
  assert.match(out, /## Increment 2, already decided\n\n- Looking back at a habit: Month grid, 2\.5 days \(the full version of a stand-in\)/);
  assert.match(out, /Month grid: waits in increment 2/);
  assert.match(out, /## Settled comments\n\n- Dev on “How a habit repeats”: "Weekdays can wait\." Settled: kept as it is\. Backed by Lane and Dev\./);
});

test('an undecided step is listed, and the check says not passed', () => {
  const r = record();
  delete r.choices.history;
  const out = renderSpec(r, project());
  assert.match(out, /Ready check: not passed/);
  assert.match(out, /## Not decided\n\n- Looking back at a habit \(slice 1\): This week only, Month grid/);
});

test('.feature', () => {
  const r = R.setThin(record(), 'history', true, product).record;
  const out = renderFeature(r, project());
  const lines = out.split('\n');
  assert.equal(lines[0], `# ${FOOTING}`);
  assert.equal(lines[1], '# Habit tracker, slice 1 of 2. 6.5 of 10 days. Ready check: passed.');
  assert.ok(lines.includes('Feature: Habit tracker'));
  assert.equal(lines.filter((l) => l.startsWith('  Scenario: ')).length, 6);
  assert.match(out, / {2}@convention\n {2}Scenario: Check off a habit for today\n {4}# By convention: common to habit trackers\n {4}Given /);
  assert.match(out, / {2}@system\n {2}Scenario: When a weekly target starts over/);
  assert.match(out, / {2}@stand-in\n {2}Scenario: Looking back at a habit\n {4}Given a person building habits opens one habit\n {4}When /);
  assert.match(out, /# Background: Who is this for\? One person/);
  assert.match(out, /# For engineering to confirm\n# - /);
  holdsEveryScenario(out, r);
});

test('a lean work order: what to build and what to leave, not how', () => {
  const out = renderOrder(record(), project(), 'missed-day');
  const [, front, body] = out.split(/^---$/m);
  assert.equal(front, `\nid: missed-day\nfeature: "Habit tracker"\nspec_version: ${R.specVersion(record())}\n`);
  assert.match(body, /^\n+# One missed day keeps the streak\n\nBuild this in Habit tracker, and nothing else\./);
  assert.match(body, /## Given, When, Then\n\nGiven a person building habits has a streak of nine days\nWhen /);
  assert.match(body, /## States\n\n- Empty: A new habit shows a streak of zero\.\n\n/, 'a state that does not apply is left out');
  // An option the chosen one builds on is part of what is built, so it is not under "Do not build"; why the others
  // were set aside stays with people.
  assert.match(body, /## Do not build\n\n- Buying extra free misses\n\nThis list wins over the lines above\./);
  assert.doesNotMatch(body, /Streak resets|decided against/);
  for (const people of [FOOTING, 'A person starts', 'estimate', 'can_take', 'blocked_by', '## Waits for', '## Files', 'scope drift',
    'For engineering to confirm', '## Conventions to follow', 'By convention:', '(assumed)', 'parallel_with']) {
    assert.ok(!out.includes(people), people);
  }
  assert.match(renderOrder(record(), project(), 'app-shell'), /Enabling work: the orders after it carry the scenarios\./);
  assert.throws(() => renderOrder(record(), project(), 'nothing'), /no work order/);
});

test('an order says where its screens are drawn and which ids its parts take', () => {
  const out = renderOrder(record(), project(), 'check-in');
  assert.match(out, /## Screens\n\nEach drawing is `\.\.\/wires\/<screen>__<target>__<state>\.png`, beside this folder\.\n\n- Today: route `\/today`, in iphone\/portrait, duo\/closed, duo\/open-landscape\n/);
  assert.match(out, /## Parts\n\nUse these part IDs to tie verification to the drawings\. Identify each control by a stable identifier or by its accessible role and label\.\n\n- `habit-row` [^\n(]+\n- `check-toggle` [^\n(]+\n/);
  // The agent is given the drawings themselves in a build, so the file names are left out there.
  assert.doesNotMatch(renderOrder(record(), project(), 'check-in', { forAgent: true }), /\.\.\/wires/);
});

test('a component is named only when a person picked it, the repository has it, or the team kit sets it', () => {
  const r = record();
  const part = r.stage.layout.parts.find((p) => p.id === 'check-toggle');
  assert.doesNotMatch(renderOrder(r, project(), 'check-in'), /`check-toggle` [^\n]*\(/, 'an assumed component is not printed');
  r.stage.ground.catalog.push({ node: part.node, name: 'Check', built_with: 'CheckButton', kind: 'custom', footing: 'read', ref: 'App/CheckButton.swift' });
  part.built_with = 'CheckButton';
  assert.match(renderOrder(r, project(), 'check-in'), /`check-toggle` [^\n]*\(CheckButton\)/, 'one the repository has is');
});

test('"Done when" says what a person can see, not the test that proves it', () => {
  const r = record();
  r.stage.plan.orders.find((o) => o.id === 'check-in').done = ['A test proves that a second tap clears the check.', 'The row shows a check.'];
  assert.match(renderOrder(r, project(), 'check-in'), /## Done when\n\n- A second tap clears the check\.\n- The row shows a check\.\n/);
});

test('files and the waiting order stay inside Playout, for scheduling', () => {
  const r = record();
  r.stage.plan.orders.find((o) => o.id === 'history').touches = ['App/Today/AvoidSection.swift'];
  const out = renderOrder(r, project(), 'history');
  assert.doesNotMatch(out, /AvoidSection|avoid-logging|week-boundary/);
  assert.deepEqual(renderBacklog(r, project()).work_orders.find((o) => o.id === 'history').touches, ['App/Today/AvoidSection.swift']);
});

test('project rules: only what the project stated, once for a build, and in an order read on its own', () => {
  const order = renderOrder(record(), project(), 'history');
  assert.match(order, /## Project rules\n\n- Habits stay on this device\.\n\n/);
  for (const general of ['The app opens on the habits due today', 'Deleting a habit asks for confirmation first']) assert.ok(!order.includes(general), general);
  assert.doesNotMatch(renderOrder(record(), project(), 'history', { forAgent: true }), /## Project rules/);
  assert.match(order, /## If a line here is wrong or cannot work\n\nWrite a short file in `\.playout\/reports\/`[\s\S]*order: history\nspec: [0-9a-f]+\nline: /);
  assert.doesNotMatch(renderOrder(record(), project(), 'history', { forAgent: true }), /If a line here is wrong/);
});

test('backlog.json', () => {
  const out = renderBacklog(record(), project());
  assert.equal(Object.keys(out)[0], 'footing');
  assert.deepEqual([out.slice.size, out.slice.allowance, out.slice.status], [8, 10, 'ready to hand off']);
  assert.deepEqual(out.plan.waves, [['app-shell'], ['frequency', 'check-in', 'history'], ['avoid-logging', 'week-boundary'], ['missed-day']]);
  assert.equal(out.plan.length_one_at_a_time, 9);
  assert.equal(out.work_orders.length, 7);
  const convention = out.work_orders.find((w) => w.id === 'check-in');
  assert.deepEqual([convention.choice, convention.by_convention], [null, 'common to habit trackers']);
  assert.deepEqual(out.scenarios_by_convention.map((s) => s.scenario), ['check-in']);
  assert.equal(out.work_orders.find((w) => w.id === 'missed-day').person_first_because, 'it touches data-model');
  assert.ok(out.for_engineering_to_confirm.length);
  assert.deepEqual(JSON.parse(JSON.stringify(out)), out);
  const sent = R.handOff(record(), product, project()).record;
  assert.equal(renderBacklog(sent, project()).slice.status, 'waiting for engineering');
  const released = R.accept(sent, eng).record;
  assert.equal(renderBacklog(released, project()).slice.status, 'released');
  const asked = R.setOrderState(released, 'history', 'question', eng, 'Why?').record;
  assert.equal(renderBacklog(asked, project()).slice.status, 'question open');
});

test('backlog.json before there is a plan', () => {
  const r = record();
  delete r.stage.plan;
  const out = renderBacklog(r, project());
  assert.deepEqual([out.work_orders, out.plan.waves, out.no_build_work.length], [[], [], 6]);
});

test('the agent brief', () => {
  const out = renderBrief(record(), project());
  assert.equal(out.split('\n')[0], FOOTING);
  assert.match(out, /# Task: Habit tracker, slice 1 of 1/);
  assert.match(out, /## Scenarios by convention\n\n6\. Check off a habit for today \(common to habit trackers\)\n {3}Given /);
  assert.match(out, /Size: 8 of 10 days\. The limit for one slice is 10 days\.\nReady check: passed\./);
  assert.match(out, /1\. How a habit repeats\n {3}Given a person building habits/);
  assert.match(out, /3\. When a weekly target starts over \(system, no screen change\)/);
  assert.match(out, /## Out of scope\. Do not build\./);
  assert.match(out, /## Signed off by engineering\n\n- One free miss \(data-model\): Dev/);
  assert.match(out, /## Stop and ask a person when\n\n- A scenario cannot be met as written/);
  assert.match(out, /## For engineering to confirm/);
  holdsEveryScenario(out, record());
  assert.doesNotMatch(out, /—|undefined/);
});

test('an early record still renders, with its footing', () => {
  const { record: empty } = R.newRecord({ id: 'x', title: 'New', brief: 'Something.' });
  for (const out of [renderSpec(empty, project()), renderBrief(empty, project())]) {
    assert.match(out.split('\n')[0], /^No repository was read/);
    assert.match(out, /Nothing is assumed\./);
    assert.match(out, /not passed/);
  }
});

test('a corrected price of a scenario by convention is the one written', () => {
  const priced = R.reprice(record(), 'check-in', null, 3, 'Undo is new work.', eng).record;
  const [line] = renderBacklog(priced, project()).scenarios_by_convention;
  assert.equal(line.cost, '3 days');
  assert.match(renderSpec(priced, project()), /10\.5 of 10 days/);
});

test('a slice over the allowance says who allowed it and why, in the brief and in the spec', () => {
  const small = (n) => project({}, { allowance: { n } });
  const allowed = R.grantException(record(), 'The streak work ships whole.', eng, small(5)).record;
  const line = '8 of 5 days, over the limit with an exception from Dev (engineering): The streak work ships whole';
  const brief = renderBrief(allowed, small(5));
  assert.ok(brief.includes(`\nSize: ${line}. The limit for one slice is 5 days.\n`), brief);
  assert.ok(brief.includes('- The work is on track to pass the 8 days this slice is sized at\n'), brief);
  assert.doesNotMatch(brief, /pass the slice budget/);
  for (const template of BUILT_IN) assert.ok(renderSpec(allowed, { ...small(5), playbook: { ...small(5).playbook, template } }).includes(`${line}. Ready check: passed.`), template);

  // No exception, or one for less than the slice is over by now: nothing was allowed.
  const short = R.grantException(record(), 'One day.', eng, small(7)).record;
  for (const r of [record(), short]) {
    const out = renderBrief(r, small(5));
    assert.match(out, /\nSize: 8 of 5 days\. The limit for one slice is 5 days\.\n/);
    assert.match(out, /- The work is on track to pass the slice budget\n/);
  }
  // Inside the allowance an old exception says nothing.
  assert.match(renderBrief(allowed, project()), /\nSize: 8 of 10 days\. The limit for one slice is 10 days\.\n/);
});

test('where only the sheet of a moment is the same, the screen list says so and names what is beneath', () => {
  const states = (kind) => ['closed', 'open-landscape']
    .map((state) => `duo/${state}: the same ${kind} as iphone/portrait, over Today as drawn for duo/${state}`);
  const listed = (kind) => ['iphone/portrait', ...states(kind)].join('; ');
  const brief = renderBrief(record(), project());
  assert.ok(brief.includes(`- Screen New habit (\`/habits/new\`): ${listed('sheet')}\n`), brief);
  assert.ok(renderSpec(record(), project()).includes(`- New habit (/habits/new): ${listed('sheet')}\n`));
  // A screen that is not drawn over another reads as before.
  assert.ok(brief.includes('- Screen One habit (`/habits/run`): iphone/portrait, duo/closed as iphone/portrait, duo/open-landscape\n'), brief);

  for (const [style, kind] of [['dialog', 'dialog'], ['alert', 'alert'], [undefined, 'alert']]) {
    const r = record();
    const { screen } = r.stage.layout.screens.find((s) => s.id === 'habit-form').states[0];
    delete screen.sheet;
    screen.alert = { title: 'Discard it?', ...(style ? { style } : {}), actions: [] };
    assert.ok(renderBrief(r, project()).includes(listed(kind)), `${style}: ${kind}`);
  }
});
