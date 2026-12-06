// PL-528: a feature's spec proposes one backlog item per slice, each with its scope; the edit pane's Gherkin reads
// back; rows go in at their category's place above the finished rows.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { insertRows } from '../../src/core/adopt.js';
import { assumptionLine, assumptionSummary, editItem, heldBy, itemCategory, itemProblems, orderWaits, parseScenarios, scenariosText, scopeRows, sizeIn, sizeText, specItems, specRevision, waitCircle } from '../../src/core/backlog-items.js';
import { parseBacklog } from '../../src/core/backlog.js';
import * as R from '../../src/core/record.js';

const fixture = () => JSON.parse(readFileSync(new URL('./fixtures/habit-record.json', import.meta.url)));
const project = JSON.parse(readFileSync(new URL('./fixtures/habit-project.json', import.meta.url)));
const settings = project.settings ?? project;
const lane = { by: 'Lane', seat: 'product', at: '2026-12-04T08:00:00Z' };

test('a feature in two slices proposes two items, the second waiting on the first, each with its scope', () => {
  const record = R.setSlice(fixture(), 'history', 2, lane).record;
  const items = specItems(record, settings);
  assert.equal(items.length, 2);
  const [now, later] = items;
  assert.deepEqual(now.scenarios.map((s) => s.id), R.scenarios(record, 1).map((s) => s.id), 'the slice being built, scenario for scenario');
  assert.deepEqual(later.scenarios.map((s) => s.id), ['history']);
  assert.deepEqual(now.screens, record.stage.layout.screens.map((s) => s.id), 'with the screens Layout drew');
  assert.deepEqual(later.screens, [], 'the next slice is not drawn yet');
  assert.deepEqual(later.waits, [0]);
  assert.deepEqual(now.waits, []);
  assert.match(now.size, /^\d+(\.\d+)? days?$/);
  assert.ok(now.notIn.includes('Looking back at a habit'), 'what waits for the next slice is not in the first item');
  assert.ok(!later.notIn.includes('Month grid'), 'what the second item builds is not listed as left out of it');
  // PL-222: the item's assumptions, not the project's footing: the habit record lists a score of assumed lines
  // (drawn components, conventions, settled lines), which the spec only counts. Each has an owner and a disposition.
  assert.ok(R.assumptions(record).length >= 18);
  assert.deepEqual(now.assumptions.map((a) => [a.text, a.owner, a.disposition]), [['Navigation: Tab bar with two places', 'engineering', 'default']]);
  // PL-222: the size is the work orders the item holds, in the team's unit: the app shell and the slice's orders.
  assert.equal(now.size, '6.5 days');
  assert.equal(later.size, '2.5 days');
  // The scope lines a card shows, in the wireframe's order, every one said plainly.
  assert.deepEqual(scopeRows(later, (i) => items[i].title).map(([k]) => k), ['Assumptions', 'Not in this item', 'Size', 'Waits on']);
  assert.equal(scopeRows(later, (i) => items[i].title)[3][1], 'Habit tracker');
  assert.equal(scopeRows(now)[3][1], 'Nothing. Works on its own.');
  assert.equal(scopeRows(now)[0][1], '1, accepted as default (owner: engineering)');
  // An agent's "X is in <item>." lines read one a line; names read as one line.
  const agent = { size: '1 day', waits: [], assumptions: ['Weeks start on Monday.', 'Streaks are left out.'], notIn: ['Adding habits is in "Add a habit".', 'Reminders are in "Remind me".'] };
  assert.deepEqual(scopeRows(agent)[1][1], ['Adding habits is in "Add a habit".', 'Reminders are in "Remind me".']);
  assert.deepEqual(scopeRows(agent)[0][2].map((a) => a.text), ['Weeks start on Monday.', 'Streaks are left out.'], 'a plain line from before PL-222 still reads');
  assert.equal(scopeRows({ ...agent, notIn: ['Month grid', 'Streak resets'] })[1][1], 'Month grid, Streak resets');
  assert.match(specRevision(record, settings), /^[0-9a-f]{7}$/);
});

test('assumptions say their owner and disposition; a disposition is set without marking the item edited', () => {
  assert.equal(assumptionSummary([]), 'None');
  const lanes = [{ text: 'Show today and six prior local calendar days', owner: 'Lane', disposition: 'default' }];
  assert.equal(assumptionSummary(lanes), '1, accepted as default (owner: Lane)');
  assert.equal(assumptionSummary([{ ...lanes[0], disposition: 'decision' }]), '1 needs a decision (owner: Lane)');
  assert.equal(assumptionSummary([...lanes, { text: 'Undo is allowed only on the same day', owner: 'Lane', disposition: 'decision' }]), '2: 1 accepted as default, 1 needs a decision');
  assert.equal(assumptionLine({ ...lanes[0], by: 'Lane', note: "autopilot's answer" }), "Show today and six prior local calendar days. Owner: Lane. Accepted as the default by Lane (autopilot's answer).");
  const item = { title: 'Undo a check-in', scenarios: [{ name: 'Undo', given: ['a'], when: ['b'], then: ['c'] }], size: '1 point', waits: [], assumptions: lanes, notIn: [] };
  const held = editItem(item, { disposition: { at: 0, to: 'decision' } }, 1, { by: 'Vera' }).item;
  assert.equal(held.assumptions[0].disposition, 'decision');
  assert.equal(held.edited, undefined);
  assert.equal(heldBy(held).length, 1);
  const back = editItem(held, { disposition: { at: 0, to: 'default' } }, 1, { by: 'Lane' }).item;
  assert.deepEqual([back.assumptions[0].disposition, back.assumptions[0].by], ['default', 'Lane']);
  // Words kept keep their owner; a new line is the editor's.
  const added = editItem(item, { assumptions: 'Show today and six prior local calendar days\nWeeks start on Monday' }, 1, { by: 'Vera' }).item;
  assert.deepEqual(added.assumptions.map((a) => a.owner), ['Lane', 'Vera']);
  assert.match(editItem(item, { disposition: { at: 3, to: 'decision' } }, 1).problem, /Name the assumption/);
});

test('a feature\'s open question needs a decision, and the project\'s stack and platform lines stay off its items', async () => {
  const { featureAssumptions } = await import('../../src/core/backlog-items.js');
  const record = fixture();
  record.stage.plan.notes = ['Open question: after westward travel, should Today count a check-in dated tomorrow?', 'Assumed the week starts on Sunday in these drawings.'];
  record.stage.ground.supports = { rtl: { v: 'SwiftUI mirrors layouts.', footing: 'assumed' } };
  const list = featureAssumptions(record, { by: 'Lane' });
  assert.deepEqual(list.find((a) => a.text.startsWith('After westward')), { id: list.find((a) => a.text.startsWith('After westward')).id, key: list.find((a) => a.text.startsWith('After westward')).key, text: 'After westward travel, should Today count a check-in dated tomorrow?', owner: 'Lane', disposition: 'decision', note: 'an open question' });
  assert.equal(list.find((a) => a.text.startsWith('The week starts')).disposition, 'default', '"Assumed" is not repeated in the line');
  assert.ok(!list.some((a) => /^rtl/.test(a.text)), 'what the platform supports is the project\'s footing');
});

test('a size reads in the team\'s unit', () => {
  assert.equal(sizeIn('2 points', 'points'), 2);
  assert.equal(sizeIn('1 pt', 'points'), 1);
  assert.equal(sizeIn('1.5 days', 'days'), 1.5);
  assert.equal(sizeIn('1 day', 'points'), null);
  assert.equal(sizeIn('a while', 'days'), null);
  assert.equal(sizeText(1, 'points'), '1 point');
  assert.equal(sizeText(37, 'agent-time'), 'about 37 min');
});

test('an item waits on another only where one of its work orders waits on the other\'s', () => {
  const orders = [
    { id: 'shell', waits: [] }, { id: 'a', scenario: 'a', waits: ['shell'] }, { id: 'b', scenario: 'b', waits: ['shell'] }, { id: 'c', scenario: 'c', waits: ['a'] },
  ];
  const items = [{ scenarios: [{ id: 'a' }] }, { scenarios: [{ id: 'b' }] }, { scenarios: [{ id: 'c' }] }];
  assert.deepEqual(orderWaits(items, orders), [[], [0], [0]], 'the shell is the first item\'s; c builds on a');
  assert.equal(orderWaits([{ scenarios: [{ id: 'z' }] }], orders), null, 'a plan without the scenario says nothing');
});

test('a feature in one slice proposes one item', () => {
  assert.equal(specItems(fixture(), settings).length, 1);
});

test('the category follows the route', () => {
  assert.equal(itemCategory({ brief: { size: 'feature' } }, 'feature'), 'New features');
  assert.equal(itemCategory({ brief: { size: 'concept' } }, 'concept'), 'New features');
  assert.equal(itemCategory({ brief: { size: 'improvement' } }, 'single'), 'Enhancements');
  assert.equal(itemCategory({ brief: { size: 'fix' } }, 'feature'), 'Moderate bugs');
  assert.equal(itemCategory({ brief: { size: 'feature' } }, 'refactor'), 'UI/UX');
});

test('scenarios read back from the edit pane, keeping each id by its name', () => {
  const before = [{ id: 'week', name: 'Open the week', given: ['three check-ins this week'], when: ['I open Streak'], then: ['I see three marked days', 'today is outlined'] }];
  const text = scenariosText(before);
  assert.equal(text, 'Scenario: Open the week\n  Given three check-ins this week\n  When I open Streak\n  Then I see three marked days\n  And today is outlined');
  assert.deepEqual(parseScenarios(text, before).scenarios, before);
  const two = parseScenarios(`${text}\n\nScenario: Empty week\n  Given no check-ins\n  When I open Streak\n  Then no day is marked`, before).scenarios;
  assert.deepEqual(two.map((s) => [s.id, s.name]), [['week', 'Open the week'], [undefined, 'Empty week']]);
  assert.match(parseScenarios('Given a thing').problem, /Start with "Scenario: <name>"/);
  assert.match(parseScenarios('Scenario: Half\n  Given a\n  When b').problem, /"Half" has no Then step/);
  assert.match(parseScenarios('').problem, /at least one scenario/);
});

test('an edit retitles, rescopes and marks the item edited; a bad one is refused', () => {
  const item = { title: 'Open Streak', scenarios: [{ name: 'Open', given: ['a'], when: ['b'], then: ['c'] }], size: '1 day', waits: [], assumptions: [], notIn: [] };
  const { item: next } = editItem(item, { title: "See this week's streak", waits: [1], notIn: 'Accounts\nSync\n' }, 3);
  assert.equal(next.title, "See this week's streak");
  assert.deepEqual(next.waits, [1]);
  assert.deepEqual(next.notIn, ['Accounts', 'Sync']);
  assert.equal(next.edited, true);
  assert.equal(editItem(item, { title: 'Open Streak' }, 3).item.edited, undefined, 'nothing changed, nothing marked');
  assert.match(editItem(item, { waits: [5] }, 3).problem, /Waits on/);
  assert.match(editItem(item, { scenarios: 'Scenario: x' }, 3).problem, /no Given/);
  assert.deepEqual(itemProblems({ ...item, title: 'Plan a week' }, { forbiddenHeadings: ['Plan', 'Steps'] }), ['This backlog allows no heading with Plan; retitle it without it.']);
  assert.deepEqual(waitCircle([{ waits: [1] }, { waits: [0] }, { waits: [] }]), [0, 1]);
  assert.deepEqual(waitCircle([{ waits: [1] }, { waits: [0] }], [1]), []);
});

const CATEGORIZED = [
  '# Backlog', '', '## How this works', '', '- Status is one of Queued, In progress, Done.', '- Done is finished.', '',
  '| ID | Title | Category | Type | Status |', '| --- | --- | --- | --- | --- |',
  '| [AB-001](work/AB-001/) | Crash on open | Serious bugs | Bug | Queued |',
  '| [AB-002](work/AB-002/) | Faster sync | Enhancements | Enhancement | Queued |',
  '| [AB-003](work/AB-003/) | Typo | Minor bugs | Bug | Queued |',
  '| [AB-000](work/AB-000/) | Old | New features | Enhancement | Done |', '',
].join('\r\n');

test('rows go in at their category\'s place, above the finished rows, every other byte kept', () => {
  const next = insertRows(CATEGORIZED, [
    { id: 'AB-004', title: 'Daily streak', type: 'Enhancement', status: 'Queued', category: 'New features' },
    { id: 'AB-005', title: 'Polish', type: 'Enhancement', status: 'Queued', category: 'UI/UX' },
  ]);
  const ids = parseBacklog(next).rows.map((r) => r.id);
  assert.deepEqual(ids, ['AB-001', 'AB-005', 'AB-002', 'AB-004', 'AB-003', 'AB-000']);
  assert.match(next, /\| \[AB-004\]\(work\/AB-004\/\) \| Daily streak \| New features \| Enhancement \| Queued \|\r\n/);
  assert.equal(next.replace(/\| \[AB-00[45]\][^\r\n]*\r\n/g, ''), CATEGORIZED, 'only the two rows are new');
  // Without a Category column: above the finished rows.
  const plain = '| ID | Title | Type | Status |\n| --- | --- | --- | --- |\n| [AB-001](work/AB-001/) | A | Bug | Queued |\n| [AB-000](work/AB-000/) | Old | Bug | Done |\n';
  assert.deepEqual(parseBacklog(insertRows(plain, [{ id: 'AB-002', title: 'B', type: 'Enhancement', status: 'Queued' }])).rows.map((r) => r.id), ['AB-001', 'AB-002', 'AB-000']);
  // With nothing after its place, at the end, as before.
  assert.ok(insertRows(plain.replace(/\| \[AB-000\][^\n]*\n/, ''), [{ id: 'AB-002', title: 'B', type: 'Enhancement', status: 'Queued' }]).endsWith('| [AB-002](work/AB-002/) | B | Enhancement | Queued |\n'));
});

test('backlog.json lists the written items, each with its work orders', async () => {
  const { renderBacklog } = await import('../../src/core/render.js');
  const record = fixture();
  const ids = R.scenarios(record, 1).map((s) => s.id);
  record.backlogItems = [{ repo: 'app', item: 'AB-004', title: 'Habit tracker', revision: '801d892', scenarios: ids, waits: [] }];
  const out = renderBacklog(record, settings);
  assert.deepEqual(out.items.map((x) => [x.id, x.spec_revision]), [['AB-004', '801d892']]);
  assert.deepEqual(out.items[0].work_orders, out.work_orders.filter((o) => ids.includes(o.scenario)).map((o) => o.id));
  assert.ok(out.items[0].work_orders.length > 0);
  delete record.backlogItems;
  assert.equal(renderBacklog(record, settings).items, undefined, 'a feature that wrote none lists none');
});
