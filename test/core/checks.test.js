// Every semantic check: the fixture passes it, one change breaks it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { checkStage } from '../../src/core/validate.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));

function context() {
  return { record: load('habit-record'), project: load('habit-project') };
}

const said = (problems) => problems.map((p) => `${p.path}: ${p.msg}`).join('\n');

test('the fixture passes every stage check', () => {
  const ctx = context();
  for (const [name, output] of Object.entries(ctx.record.stage)) {
    assert.deepEqual(checkStage(name, output, ctx), [], name);
  }
});

function breaks(stage, name, change, pattern) {
  test(`${stage}: ${name}`, () => {
    const ctx = context();
    const output = structuredClone(ctx.record.stage[stage]);
    assert.deepEqual(checkStage(stage, output, ctx), []);
    change(output, ctx);
    const problems = checkStage(stage, output, ctx);
    assert.match(said(problems), pattern);
  });
}

const decision = (out, id) => out.decisions.find((d) => d.id === id);
const option = (out, id, o) => decision(out, id).options.find((x) => x.id === o);
const wire = (out) => option(out, 'frequency', 'count').wire;
const form = (out) => wire(out).sheet.body;
const alertMoment = (actions) => ({ over: 'today', alert: { title: 'Delete Run?', style: 'dialog', from: 'habit-row', actions } });
const answers = [{ label: 'Delete', role: 'destructive', id: 'confirm-delete' }, { label: 'Cancel', role: 'cancel', id: 'keep-habit' }];
// A layout screen that is only a dialog over Today, with the parts it adds.
function withDialog(out, from) {
  out.screens.push({
    id: 'delete-confirm', name: 'Delete dialog', route: '/today?confirm=delete', scenarios: [],
    states: [
      { target: 'iphone', state: 'portrait', screen: { over: 'today', alert: { id: 'delete-dialog', title: 'Delete Run?', style: 'dialog', from, actions: answers } } },
      { target: 'duo', state: 'closed', same_as: 'iphone/portrait' },
      { target: 'duo', state: 'open-landscape', same_as: 'iphone/portrait' },
    ],
  });
  for (const [id, node] of [['delete-dialog', 'alert'], ['confirm-delete', 'action'], ['keep-habit', 'action']]) {
    out.parts.push({ id, name: id, node, built_with: '.confirmationDialog', footing: 'assumed' });
  }
}

breaks('ground', 'a wrong shape reports the shape errors alone', (o) => { delete o.footing_line; }, /^footing_line: missing required key$/);
breaks('ground', 'read and stated need a ref', (o) => { delete o.stack[0].ref; }, /stack\[0\]\.ref: .*needs a ref/);
breaks('ground', 'nothing is read without a repository', (o, c) => { c.project.repo = null; o.stack[0].footing = 'read'; }, /no repository/);
breaks('ground', 'catalog nodes exist', (o) => { o.catalog[0].node = 'carousel'; }, /not a wireframe node/);
breaks('ground', 'every kit entry is kept', (o) => { o.catalog = o.catalog.filter((e) => e.node !== 'ring'); }, /missing: ring/);
breaks('ground', 'one catalog line per node', (o) => { o.catalog[1].node = o.catalog[0].node; }, /used twice/);
breaks('ground', 'convention ids are unique', (o) => { o.conventions[1].id = o.conventions[0].id; }, /used twice/);
breaks('ground', 'no em dashes', (o) => { o.footing_line = 'Nothing read — assumed.'; }, /em dash/);
breaks('ground', 'no en dashes', (o) => { o.footing_line = 'Read 2–4 files.'; }, /footing_line: uses an en dash/);

test('quoted refs and evidence keep their dashes: only the agent’s own words are checked', () => {
  const ctx = context();
  const ground = structuredClone(ctx.record.stage.ground);
  ground.stack[0].ref = 'Package.swift — lines 2–4';
  assert.deepEqual(checkStage('ground', ground, ctx), []);
});

breaks('research', 'recall mode only assumes', (o) => { o.findings[0].footing = 'read'; o.findings[0].sources = [{ title: 'a' }]; }, /recall mode/);
breaks('research', 'recall mode only assumes what is settled, too', (o) => { o.settled[0].footing = 'stated'; }, /settled\[0\]\.footing: nothing was read in recall mode/);
breaks('research', 'read findings name sources', (o, c) => { c.project.research = 'web'; o.findings[0].footing = 'read'; }, /names its sources/);
breaks('research', 'finding ids are unique', (o) => { o.findings[1].id = o.findings[0].id; }, /used twice/);
breaks('research', 'at most 10 settled lines', (o) => { o.settled = Array.from({ length: 11 }, (_, i) => ({ ...o.settled[0], id: `s${i}` })); }, /at most 10/);

breaks('facts', 'ids are unique', (o) => { o.facts[1].id = o.facts[0].id; }, /facts\[1\]\.id: .*used twice/);
breaks('facts', 'proposed exists', (o) => { o.facts[0].proposed = 'nobody'; }, /facts\[0\]\.proposed: "nobody" is not one of/);
breaks('facts', 'at most three answers', (o) => { o.facts[0].answers.push(...['c', 'd'].map((id) => ({ ...o.facts[0].answers[1], id }))); }, /one answer when it is already stated/);
breaks('facts', 'at most five facts', (o) => { o.facts.push(...['c', 'd'].map((id) => ({ ...o.facts[2], id }))); }, /at most 5/);
breaks('facts', 'a fact cannot add a decision', (o) => { o.facts[2].answers[0].effects = [{ t: 'adds', d: 'permission', why: 'It asks first.' }]; }, /a fact can only set given, measure, targets/);
test('facts: one stated answer is enough', () => {
  const ctx = context();
  const out = structuredClone(ctx.record.stage.facts);
  out.facts[1].answers.pop();
  assert.deepEqual(checkStage('facts', out, ctx), []);
});
breaks('facts', 'the platforms fact is present', (o) => { o.facts.pop(); }, /platforms fact/);
breaks('facts', 'only the kinds the project asks', (o) => { o.facts[0].kind = 'constraint'; }, /does not ask "constraint"/);
breaks('facts', 'targets effects name project targets', (o) => { o.facts[3].answers[0].effects[0].keep = ['watch']; }, /"watch" is not a target/);
breaks('facts', 'a stated fact names its file', (o) => { delete o.facts[0].ref; }, /needs a ref/);
breaks('facts', 'a given effect names its phrase', (o) => { o.facts[0].answers[0].effects[0].from = ' '; }, /phrase to rewrite/);

breaks('decisions', 'decision ids are unique', (o) => { o.decisions[1].id = 'frequency'; }, /used twice/);
breaks('decisions', 'option ids are unique', (o) => { decision(o, 'frequency').options[1].id = 'count'; }, /used twice/);
breaks('decisions', 'proposed exists', (o) => { decision(o, 'history').proposed = 'year'; }, /"year" is not one of the option ids/);
breaks('decisions', 'exactly one thin option', (o) => { option(o, 'frequency', 'gap').thin = true; delete option(o, 'frequency', 'gap').builds_on; }, /exactly one option is thin, found 2/);
breaks('decisions', 'what the brief does not require is proposed thin', (o) => { decision(o, 'history').proposed = 'month'; }, /decisions\[4\]\.proposed: must is false, so the brief does not ask for more than the thin option/);
test('decisions: a required decision may propose more than its thin option', () => {
  const ctx = context();
  const out = structuredClone(ctx.record.stage.decisions);
  decision(out, 'frequency').proposed = 'weekdays';
  assert.deepEqual(checkStage('decisions', out, ctx), []);
});
breaks('decisions', 'builds_on exists',(o) => { option(o, 'history', 'month').builds_on = 'year'; }, /not another option/);
breaks('decisions', 'the thin option builds on nothing', (o) => { option(o, 'history', 'week').builds_on = 'month'; }, /remove builds_on/);
breaks('decisions', 'needs point at something earlier', (o) => { o.decisions[0].needs = [{ ref: 'history', is: 'week' }]; }, /not a fact or an earlier decision/);
breaks('decisions', 'needs name a real answer', (o) => { o.decisions[4].needs = [{ ref: 'data', is: 'cloud' }]; }, /has no answer "cloud"/);
breaks('decisions', 'effects target a real decision', (o) => { option(o, 'frequency', 'weekdays').effects[0].d = 'charts'; }, /there is no decision "charts"/);
breaks('decisions', 'effects target a real option', (o) => { option(o, 'frequency', 'weekdays').effects[0].o = 'year'; }, /has no option "year"/);
breaks('decisions', 'effects point elsewhere', (o) => { option(o, 'frequency', 'weekdays').effects = [{ t: 'rules_out', d: 'frequency', o: 'gap', why: 'x' }]; }, /not its own/);
breaks('decisions', 'screen options have a wire', (o) => { delete option(o, 'history', 'month').wire; }, /needs a wireframe/);
breaks('decisions', 'system options have none', (o) => { option(o, 'week-boundary', 'calendar').wire = { body: [] }; }, /has no wireframe/);
breaks('decisions', 'screen decisions name their screen', (o) => { delete o.decisions[0].screen; }, /name the screen/);
breaks('decisions', 'every required state is filled', (o) => { option(o, 'history', 'week').states.pop(); }, /add the "error" state/);
breaks('decisions', 'a state fill says something', (o) => { option(o, 'history', 'week').states[0].text = ''; }, /say what the user sees/);
breaks('decisions', 'a Then is observable', (o) => { option(o, 'history', 'week').then = 'History works as expected.'; }, /can see or a test can check/);
breaks('decisions', 'a Then is short', (o) => { option(o, 'history', 'week').then = 'a '.repeat(31); }, /30 or fewer/);
breaks('decisions', 'costs hold together', (o) => { option(o, 'history', 'week').cost.lo = 4; }, /lo <= n <= hi/);
breaks('decisions', 'needs_eng widens the range', (o) => { const x = option(o, 'history', 'week'); x.needs_eng = true; }, /give a range/);
breaks('decisions', 'options differ', (o) => { option(o, 'history', 'month').then = option(o, 'history', 'week').then; }, /is the same as option "week"/);
breaks('decisions', 'two or three options', (o) => { decision(o, 'history').options.pop(); }, /two or three options/);
breaks('decisions', 'a third option differs in cost', (o) => { option(o, 'frequency', 'gap').cost.n = 2; }, /differs in cost/);
breaks('decisions', 'settled ids and decision ids share one list', (o) => { o.settled[1].id = 'history'; }, /settled\[1\]\.id: .*share one list/);
breaks('decisions', 'a scenario by convention is priced', (o) => { delete o.settled[0].cost; }, /settled\[0\]\.cost: .*needs cost/);
breaks('decisions', 'a scenario by convention names its screen', (o) => { delete o.settled[0].screen; }, /needs screen/);
breaks('decisions', 'a plain rule has no Given', (o) => { delete o.settled[0].then; }, /but no then/);
breaks('decisions', 'a scenario by convention is observable', (o) => { o.settled[0].then = 'It works as expected.'; }, /settled\[0\]\.then: name something/);
breaks('decisions', 'drawn_in is a shipping state', (o) => { decision(o, 'history').drawn_in = 'duo/folded'; }, /"duo\/folded" is not a state/);
breaks('decisions', 'only screens are drawn', (o) => { decision(o, 'missed-day').drawn_in = 'duo/closed'; }, /only a screen decision/);
const startScreen = { wire: { body: [{ t: 'button', id: 'history-button', label: 'History' }] }, action: 'history-button' };
test('decisions: a screen can give the starting drawing and the part that the When acts on', () => {
  const ctx = context();
  const out = ctx.record.stage.decisions;
  decision(out, 'history').start = startScreen;
  assert.deepEqual(checkStage('decisions', out, ctx), []);
});
breaks('decisions', 'a starting action names a part in its own wire', (o) => {
  decision(o, 'history').start = { ...startScreen, action: 'missing' };
}, /no part "missing" on the starting screen/);
breaks('decisions', 'system decisions have no starting screen', (o) => {
  decision(o, 'missed-day').start = startScreen;
}, /only a screen decision has a starting screen/);
breaks('decisions', 'the starting drawing is a full screen', (o) => {
  decision(o, 'history').start = { wire: { over: 'today', sheet: { id: 'history-sheet', body: [] } } };
}, /give the whole starting screen/);
test('decisions: a wide state can be drawn', () => {
  const ctx = context();
  const out = structuredClone(ctx.record.stage.decisions);
  decision(out, 'history').drawn_in = 'duo/open-landscape';
  assert.deepEqual(checkStage('decisions', out, ctx), []);
});
breaks('decisions', 'option names are short', (o) => { option(o, 'history', 'week').name = 'Only the current week please'; }, /two to four words/);
breaks('decisions', 'reasons are short', (o) => { decision(o, 'history').reason = 'word '.repeat(23); }, /reason: is 23 words; keep it to 15/);
breaks('decisions', 'an na state is very short', (o) => { option(o, 'week-boundary', 'calendar').states[0].text = 'word '.repeat(10); }, /keep it to 6/);
breaks('decisions', 'flags are sign-off areas', (o) => { option(o, 'history', 'week').flags = ['billing']; }, /not a sign-off area/);
breaks('decisions', 'an overfull thin set says so', (o, c) => { c.project.allowance.n = 4.2; }, /cost 4\.5, over the allowance of 4\.2; say so in notes/);
test('decisions: a note answers an overfull thin set, and nothing has to become optional', () => {
  const ctx = context();
  ctx.project.allowance.n = 3;
  const out = structuredClone(ctx.record.stage.decisions);
  out.decisions.forEach((d) => { d.must = true; });
  out.notes.push('The thin options cost more than the allowance.');
  assert.deepEqual(checkStage('decisions', out, ctx), []);
});
breaks('decisions', 'a fix has at most two', (o, c) => { c.record.brief.size = 'fix'; }, /at most 2 for this fix/);
breaks('decisions', 'a feature has at most six', (o) => { o.decisions.push(...['x', 'y'].map((id) => ({ ...structuredClone(decision(o, 'history')), id }))); }, /at most 6 for this feature/);
breaks('decisions', 'wires use catalog nodes', (o, c) => {
  c.record.stage.ground.catalog = c.record.stage.ground.catalog.filter((e) => e.node !== 'ring');
  form(o).push({ t: 'ring', id: 'goal-ring', v: 0.5 });
}, /"ring" is not in the catalog/);
breaks('decisions', 'controls carry a part id', (o) => { delete form(o)[2].id; }, /needs a part id/);
breaks('decisions', 'navigation items carry a part id', (o) => { delete wire(o).sheet.lead[0].id; }, /navigation item "Cancel" needs a part id/);
breaks('decisions', 'sheets carry a part id', (o) => { delete wire(o).sheet.id; }, /the sheet needs a part id/);
breaks('decisions', 'alert actions carry a part id', (o) => { option(o, 'frequency', 'count').wire = alertMoment([{ label: 'Delete', role: 'destructive' }]); }, /alert action "Delete" needs a part id/);
breaks('decisions', 'alert actions are short', (o) => { option(o, 'frequency', 'count').wire = alertMoment([{ label: 'Delete this habit now', id: 'delete' }]); }, /one to three words/);
test('decisions: a moment that is only a dialog is a screen', () => {
  const ctx = context();
  const out = structuredClone(ctx.record.stage.decisions);
  option(out, 'frequency', 'count').wire = alertMoment(answers);
  assert.deepEqual(checkStage('decisions', out, ctx), []);
});
breaks('decisions', 'a dialog says which control was tapped', (o) => { const moment = alertMoment(answers); delete moment.alert.from; option(o, 'frequency', 'count').wire = moment; }, /wire\.alert\.from: a dialog is drawn beside the control that was tapped; give "from" the id of that part/);
breaks('decisions', 'a dialog comes from a part on its screen', (o) => { option(o, 'avoid-logging', 'confirm').wire.alert = { title: 'Delete Run?', style: 'dialog', from: 'ghost', actions: answers }; }, /wire\.alert\.from: there is no part "ghost" on this screen; use one of: /);
breaks('decisions', 'a dialog does not come from itself', (o) => { option(o, 'avoid-logging', 'confirm').wire.alert = { title: 'Delete Run?', style: 'dialog', from: 'confirm-delete', actions: answers }; }, /there is no part "confirm-delete" on this screen/);
test('decisions: an alert in the middle needs no control, a dialog on its own screen names one of its parts', () => {
  const ctx = context();
  const out = structuredClone(ctx.record.stage.decisions);
  const screen = option(out, 'avoid-logging', 'confirm').wire;
  screen.alert = { title: 'Delete Run?', actions: answers };
  assert.deepEqual(checkStage('decisions', out, ctx), []);
  screen.alert = { title: 'Delete Run?', style: 'dialog', from: screen.body[0].c[0].c[0].id, actions: answers };
  assert.deepEqual(checkStage('decisions', out, ctx), []);
});
breaks('decisions', '"over" draws only the sheet', (o) => { wire(o).body = []; }, /wire\.body: a moment with "over" draws only/);
breaks('decisions', '"over" needs a sheet or an alert', (o) => { delete wire(o).sheet; }, /"over" goes with a "sheet" or an "alert"/);
breaks('decisions', 'a row control needs something to be', (o) => { const row = option(o, 'avoid-logging', 'confirm').wire.body[0].c[0].c[0]; row.act = 'confirm-day'; delete row.trail; }, /names the lead or trail control/);
breaks('decisions', 'row trails are known', (o) => { option(o, 'avoid-logging', 'confirm').wire.body[0].c[0].c[0].trail = 'toggle-on'; }, /chevron, check, badge/);
breaks('decisions', 'three sample rows in a list', (o) => { const rows = option(o, 'avoid-logging', 'confirm').wire.body[0].c[0].c; rows.push(...[1, 2, 3].map(() => ({ t: 'row', title: 'Late snacks' }))); }, /three sample rows/);
breaks('decisions', 'eight nodes at the top of a body', (o) => { form(o).push(...Array.from({ length: 6 }, () => ({ t: 'divider' }))); }, /at most eight nodes/);
breaks('decisions', 'some row carries a part id', (o) => { delete option(o, 'avoid-logging', 'confirm').wire.body[0].c[0].c[0].id; }, /first row of each kind/);
test('decisions: rows of one view may repeat their id', () => {
  const ctx = context();
  const out = structuredClone(ctx.record.stage.decisions);
  const rows = option(out, 'avoid-logging', 'confirm').wire.body[0].c[0].c;
  rows.push({ ...rows[0], title: 'Late snacks' });
  assert.deepEqual(checkStage('decisions', out, ctx), []);
});
test('decisions: the same button may be drawn more than once under one id', () => {
  const ctx = context();
  const out = structuredClone(ctx.record.stage.decisions);
  const body = form(out);
  const again = { t: 'button', id: 'keep-day', label: 'Kept' };
  body.push(again, { ...again });
  assert.deepEqual(checkStage('decisions', out, ctx), []);
  body.at(-1).label = 'Slipped';
  const problems = checkStage('decisions', out, ctx);
  assert.equal(problems.length, 1, 'one report for the id, however often it is repeated');
  assert.match(said(problems), /part id "keep-day" is on two things on this screen that are not the same part \(button "Kept", button "Slipped"\)/);
});
breaks('decisions', 'one part id, one kind', (o) => { form(o)[2].id = 'name-field'; }, /part id "name-field" is on two things/);
breaks('decisions', 'the same id is the same thing everywhere', (o) => { form(o)[2].id = 'avoid-list'; }, /is a (list|button) here/);
breaks('decisions', 'row leads are known', (o) => { option(o, 'avoid-logging', 'confirm').wire.body[0].c[0].c[0].lead = 'star'; }, /check, checked, ring/);
breaks('decisions', 'a week has seven marks', (o) => { option(o, 'history', 'week').wire.body[1].marks.pop(); }, /seven marks/);
breaks('decisions', 'month marks are days', (o) => { option(o, 'history', 'month').wire.body[1].marks = ['40']; }, /day number/);
breaks('decisions', 'segments are in range', (o) => { form(o)[1].c[0].active = 5; }, /index into items/);
breaks('decisions', 'button labels are short', (o) => { form(o)[2].label = 'Save this new habit now'; }, /one to three words/);
breaks('decisions', 'content is real', (o) => { form(o)[0].c[0].value = 'Lorem ipsum'; }, /placeholder/);
breaks('decisions', 'body or panes', (o) => { delete option(o, 'history', 'week').wire.body; }, /exactly one of them/);
breaks('decisions', 'nesting stops at four', (o) => {
  const deep = (n) => (n ? { t: 'v', c: [deep(n - 1)] } : { t: 'divider' });
  form(o).push(deep(4));
}, /deeper than four/);
breaks('decisions', 'notes point at a part on the screen', (o) => { wire(o).notes = [{ part: 'ghost', text: 'x' }]; }, /no part "ghost"/);

const today = (out) => out.screens[0];
const open = (out) => today(out).states[2].screen;

breaks('layout', 'every scenario is on a screen', (o) => { today(o).scenarios = ['check-in', 'avoid-logging', 'missed-day']; }, /scenario "week-boundary" is on no screen/);
breaks('layout', 'scenario ids exist', (o) => { today(o).scenarios.push('charts'); }, /no scenario "charts"/);
breaks('layout', 'scenarios by convention are drawn too', (o) => { today(o).scenarios.shift(); }, /scenario "check-in" is on no screen/);
breaks('layout', 'pane screens have no nav of their own', (o) => { open(o).nav = { title: 'Today' }; }, /each pane has its own nav/);
breaks('layout', '"over" names a screen of the layout', (o) => { o.screens[1].states[0].screen.over = 'settings'; }, /"settings" is not another screen/);
breaks('layout', 'tabs carry a part id', (o) => { delete today(o).states[0].screen.tabs.items[0].id; }, /the tab "Today" needs a part id/);
breaks('layout', 'parts that are not nodes have their own kind', (o) => { o.parts.find((p) => p.id === 'add-habit').node = 'button'; }, /"add-habit" is drawn as a nav-item/);
breaks('layout', 'row controls are listed parts', (o) => { o.parts = o.parts.filter((p) => p.id !== 'check-toggle'); }, /"check-toggle" is not listed/);
breaks('layout', 'the fixture names the weekday', (o) => { delete o.fixture.weekday; }, /name the weekday/);
breaks('layout', 'pane widths add up to 1', (o) => { open(o).panes[0].w = '2/3'; }, /add up to 1\.17, not 1/);
breaks('layout', 'every state is there', (o) => { today(o).states.splice(1, 1); }, /add the state duo\/closed/);
breaks('layout', 'same_as points at a drawn state', (o) => { today(o).states[1].same_as = 'duo/closed'; }, /not a drawn state/);
breaks('layout', 'drawn or same_as, not both', (o) => { delete today(o).states[1].same_as; }, /exactly one of them/);
breaks('layout', 'only shipping states', (o, c) => { c.record.facts.platforms.answer = 'iphone'; }, /not a state this feature ships to/);
breaks('layout', 'used parts are listed', (o) => { o.parts = o.parts.filter((p) => p.id !== 'week-strip'); }, /"week-strip" is not listed/);
breaks('layout', 'listed parts are used', (o) => { o.parts.push({ id: 'unused', name: 'Unused', node: 'button', built_with: 'Button', footing: 'assumed' }); }, /"unused" is on no screen/);
breaks('layout', 'parts are listed once', (o) => { o.parts.push(structuredClone(o.parts[0])); }, /used twice/);
breaks('layout', 'a part has the node it is drawn with', (o) => { o.parts.find((p) => p.id === 'week-strip').node = 'month'; }, /drawn as a week/);
breaks('layout', 'routes start with a slash', (o) => { today(o).route = 'today'; }, /starts with/);
breaks('layout', 'routes are unique', (o) => { o.screens[1].route = '/today'; }, /used twice/);
breaks('layout', 'flows join real screens', (o) => { o.flows[0].to = 'settings'; }, /no screen "settings"/);
breaks('layout', 'the footing line is copied', (o) => { o.footing_line = 'All read.'; }, /copy it from ground/);
breaks('layout', 'the fixture has a date', (o) => { delete o.fixture.today; }, /YYYY-MM-DD/);
breaks('layout', 'tab labels are one word', (o) => { today(o).states[0].screen.tabs.items[0].label = 'My day'; }, /one word/);

const order = (out, id) => out.orders.find((x) => x.id === id);

breaks('plan', 'every scenario has an order', (o) => { o.orders = o.orders.filter((x) => x.id !== 'history'); order(o, 'missed-day').parts.push('history-month'); }, /scenario "history" has no order/);
breaks('plan', 'scenarios by convention are planned too', (o) => { o.orders = o.orders.filter((x) => x.id !== 'check-in'); order(o, 'frequency').parts.push('check-toggle'); }, /scenario "check-in" has no order/);
breaks('plan', 'no scenario has two orders', (o) => { order(o, 'history').scenario = 'frequency'; }, /has 2 orders/);
breaks('plan', 'waits exist', (o) => { order(o, 'history').waits = ['nothing']; }, /no order "nothing"/);
breaks('plan', 'waits have no cycle', (o) => { order(o, 'app-shell').waits = ['missed-day']; }, /waits for itself/);
breaks('plan', 'ids are unique', (o) => { order(o, 'history').id = 'frequency'; }, /used twice/);
breaks('plan', 'every layout screen is built', (o) => { o.orders.forEach((x) => { x.screens = x.screens.filter((s) => s !== 'habit-form'); }); }, /no order builds screen "habit-form"/);
breaks('plan', 'a done line names only routes of the order\'s own screens', (o) => { order(o, 'history').done.push('The screenshot of /habits/new shows the form.'); }, /names \/habits\/new, the route of screen "habit-form", which is not in this order's screens/);
test('plan: a route inside a longer route, or in the order\'s own screens, is not another screen\'s route', () => {
  const ctx = context();
  const output = structuredClone(ctx.record.stage.plan);
  order(output, 'frequency').done.push('The screenshot of /habits/new shows Save disabled.', 'Opening /habits/new/extra or /today?state=empty changes nothing.');
  assert.deepEqual(checkStage('plan', output, ctx), []);
});
// A done line that says how to build is refused, naming what gave it away; a line about what the user sees passes.
const HOW = [
  ["Demo mode's fixture.json carries the habits.", 'fixture.json'],
  ['The placeholder is removed with: rm App/Screens/PlaceholderScreen.swift', 'App/Screens/PlaceholderScreen.swift'],
  ['The dialog keeps a Cancel button in code.', 'in code'],
  ['Habits are saved with SwiftData.', 'SwiftData'],
  ['Each tap calls save().', 'save()'],
  ['Save stores the habit with @AppStorage.', '@AppStorage'],
  ['Habits persist with CoreData.', 'CoreData'],
  ['Save calls store.save(habit).', 'store.save(habit)'],
  ['Habits are kept in a Room database.', 'Room database'],
  ['The list uses a NavigationSplitView.', 'NavigationSplitView'],
  ['Check-ins are saved in local storage.', 'local storage'],
];
const SEEN = [
  'Export saves a file named habits.json to Files.',
  'A link to example.md opens the note.',
  'The six digits appear in the code field.',
  'Errors are underlined in the code editor.',
];
for (const [line, how] of HOW) {
  breaks('plan', `a done line that says how to build is refused: ${line}`, (o) => { order(o, 'history').done.push(line); }, new RegExp(`done\\[\\d+\\]: says how to build it \\("${how.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\)`));
}
test('plan: a done line about what the user sees passes, file names and the word code included', () => {
  const ctx = context();
  const output = structuredClone(ctx.record.stage.plan);
  order(output, 'history').done.push(...SEEN);
  assert.deepEqual(checkStage('plan', output, ctx), []);
});
breaks('plan', 'every layout part is built', (o) => { order(o, 'history').parts = ['streak-stat']; }, /no order builds part "history-month"/);
breaks('plan', 'screens and parts exist', (o) => { order(o, 'history').parts.push('ghost'); }, /no part "ghost"/);
breaks('plan', 'scenario orders name a scenario', (o) => { delete order(o, 'history').scenario; }, /names its scenario/);
breaks('plan', 'enabling orders have none', (o) => { order(o, 'app-shell').scenario = 'history'; }, /enabling order has no scenario/);
breaks('plan', 'sign-off areas go to a person', (o) => { order(o, 'missed-day').owner = 'agent'; }, /set owner to "person"/);
breaks('plan', 'no order outgrows its option', (o) => { order(o, 'history').est = 9; }, /larger than the option/);
breaks('plan', 'going over the slice is explained', (o) => { o.notes = []; }, /over the slice's 8;/);
breaks('plan', 'done is checkable', (o) => { order(o, 'history').done = []; }, /done: list at least one/);

test('plan: a note can stand in for an order', () => {
  const ctx = context();
  const out = structuredClone(ctx.record.stage.plan);
  out.orders = out.orders.filter((x) => x.id !== 'week-boundary');
  order(out, 'missed-day').waits = [];
  order(out, 'app-shell').parts.push('week-strip');
  out.notes.push('week-boundary needs no build work: the calendar already starts on Monday.');
  assert.deepEqual(checkStage('plan', out, ctx), []);
});

function pair(stage, name, good, bad, pattern, ctx = context()) {
  test(`${stage}: ${name}`, () => {
    assert.deepEqual(checkStage(stage, good, ctx), []);
    assert.match(said(checkStage(stage, bad, ctx)), pattern);
  });
}

test('plan: an order may have nothing to stop for', () => {
  const ctx = context();
  const out = structuredClone(ctx.record.stage.plan);
  order(out, 'history').stop = [];
  assert.deepEqual(checkStage('plan', out, ctx), []);
});

const built = { done: true, summary: 'Built.', files: ['a.swift'], checks: [{ cmd: 'test', ok: true }], choices: [], questions: [] };
pair('build', 'done means the checks passed', built, { ...built, checks: [{ cmd: 'test', ok: false }] }, /"test" failed on its last run, so done is false/);

test('build: a command run twice counts by its last run', () => {
  const fixed = { ...built, checks: [{ cmd: 'test', ok: false }, { cmd: 'test', ok: true }] };
  assert.deepEqual(checkStage('build', fixed), []);
  assert.match(said(checkStage('build', { ...built, checks: [{ cmd: 'test', ok: true }, { cmd: 'test', ok: false }] })), /done is false/);
});

test("build: only the project's check commands count when they are known", () => {
  const commands = ['tools/build.sh', 'tools/test.sh', 'node tools/screens.mjs'];
  const ran = [{ cmd: 'tools/build.sh', ok: true }, { cmd: 'tools/test.sh', ok: true }, { cmd: 'node tools/screens.mjs .build/s.json', ok: true }];
  const noise = [{ cmd: 'cat AGENTS.md screens.json', ok: false, note: 'It exited 1.' }, { cmd: 'One combined shell script', ok: false, note: 'Denied.' }];
  assert.deepEqual(checkStage('build', { ...built, checks: [...noise, ...ran] }, { commands }), []);
  const broken = [...ran.slice(0, 2), { cmd: 'node tools/screens.mjs .build/s.json', ok: false }];
  assert.match(said(checkStage('build', { ...built, checks: broken }, { commands })), /"node tools\/screens.mjs .build\/s.json" failed on its last run/);
  assert.match(said(checkStage('build', { ...built, checks: noise }, { commands })), /list the build and test commands you ran: tools\/build.sh, tools\/test.sh, node tools\/screens.mjs/);
});

const finding = { sev: 'major', area: 'layout', where: 'today', what: 'A part is missing.', fix: 'Add it.' };
pair('review', 'the verdict follows the findings', { verdict: 'fix', findings: [finding], notes: [] }, { verdict: 'pass', findings: [finding], notes: [] }, /verdict is "fix"/);
pair('review', 'no verdict without a reason', { verdict: 'pass', findings: [], notes: [] }, { verdict: 'fix', findings: [], notes: [] }, /verdict is "pass"/);

const per = (target) => ({ target, name: 'Widget', exists: true, shows: "Today's habits", taps: '', updates: '', needs: [] });
const answer = { answer: 'Yes.', per_target: [per('iphone'), per('duo')], adds: [], sources: [{ title: 'Docs', ref: 'https://example.com/docs' }], footing: 'read', notes: [] };
const browsing = () => {
  const ctx = context();
  ctx.project.research = 'web';
  return ctx;
};
pair('ask', 'a read answer names sources', answer, { ...answer, sources: [] }, /names its sources/, browsing());
pair('ask', 'one entry per target, in order', answer, { ...answer, per_target: [per('duo'), per('iphone')] }, /in this order: iphone, duo/, browsing());
pair('ask', 'every target says something', answer, { ...answer, per_target: [per('iphone'), { ...per('duo'), shows: '' }] }, /nearest thing/, browsing());
pair('ask', 'recall mode only assumes', { ...answer, footing: 'assumed', sources: [] }, answer, /recall mode/);
pair('ask', 'added scenarios are priced', answer, { ...answer, adds: [{ title: 'Denied', why: 'x', cost: { n: 1, lo: 2, hi: 3, basis: 'x' } }] }, /adds\[0\]\.cost: needs 0 <= lo/, browsing());

const draft = { question: '', versions: [{ id: 'thin-first', name: 'Week first', kind: 'cut', pick: 'week', why: 'Smaller.' }], notes: [] };
pair('draft', 'picks are real options', draft, { ...draft, versions: [{ ...draft.versions[0], pick: 'year' }] }, /use an option of "history"/, { ...context(), decision: 'history' });
pair('draft', 'a new option is a whole option', draft, { ...draft, versions: [{ id: 'new', name: 'Year', kind: 'new-option', option: { id: 'year' }, why: 'x' }] }, /versions\[0\]\.option\.then: missing required key/, { ...context(), decision: 'history' });
test('draft: a decision that must ship in slice 1 is not cut to later', () => {
  const wait = { ...draft, versions: [{ id: 'wait', name: 'Later', kind: 'cut', slice: 2, why: 'Smaller.' }] };
  assert.deepEqual(checkStage('draft', wait, { ...context(), decision: 'history' }), []);
  assert.match(said(checkStage('draft', wait, { ...context(), decision: 'frequency' })), /versions\[0\]\.slice: .*must be decided in slice 1/);
});
pair('draft', 'asks or drafts', draft, { question: '', versions: [], notes: [] }, /at least one version/);
pair('draft', 'never both', { question: 'Which week?', versions: [], notes: [] }, { ...draft, question: 'Which week?' }, /not both/);
pair('draft', 'at most three versions', draft, { ...draft, versions: ['a', 'b', 'c', 'd'].map((id) => ({ ...draft.versions[0], id })) }, /at most three/);
const trend = { ...load('habit-record').stage.decisions.decisions[4].options[1], id: 'trend', name: 'A trend line', then: 'A line shows done days by week.' };
const drafted = (option) => ({ ...draft, versions: [{ id: 'new', name: 'Trend', kind: 'new-option', option, why: 'x' }] });
const { wire: dropped, ...unwired } = trend;
pair('draft', 'a new option is checked like any other', drafted(trend), drafted(unwired), /needs a wireframe/, { ...context(), decision: 'history' });

const setup = { reply: 'Done.', changes: [], refused: [{ asked: 'x', guarantee: 5, instead: 'y' }], notes: [] };
pair('setup', 'refusals name a guarantee', setup, { ...setup, refused: [{ asked: 'x', guarantee: 9, instead: 'y' }] }, /1 to 8/);

test('layout: a dialog over another screen comes from a part drawn there, in every state', () => {
  const ctx = context();
  const out = structuredClone(ctx.record.stage.layout);
  withDialog(out, 'habit-row');
  assert.deepEqual(checkStage('layout', out, ctx), []);
});
breaks('layout', 'a dialog cannot come from a part the screen beneath does not draw', (o) => withDialog(o, 'streak-stat'), /screens\[3\]\.states\[0\]\.screen\.alert\.from: there is no part "streak-stat" on "today" in iphone\/portrait; use one of: /);
breaks('layout', 'a dialog shared by a wide state needs its control there too', (o) => withDialog(o, 'tab-today'), /^screens\[3\]\.states\[2\]\.same_as: there is no part "tab-today" on "today" in duo\/open-landscape; name a part drawn there, or draw this state with its own "from"$/);
