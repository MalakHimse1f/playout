import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as R from '../../src/core/record.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));

// Inputs are frozen all the way down, so any mutation throws.
function freeze(value) {
  if (value && typeof value === 'object') Object.values(value).forEach(freeze);
  return Object.freeze(value);
}

function fixture(change) {
  const record = load('habit-record');
  change?.(record);
  return freeze(record);
}
const project = (change) => {
  const p = load('habit-project');
  change?.(p);
  return freeze(p);
};
const undecided = (change) => fixture((r) => {
  r.choices = {};
  r.signoffs = [];
  change?.(r);
});

const at = '2026-12-04T08:00:00Z';
const product = { by: 'Lane', seat: 'product', at };
const eng = { by: 'Dev', seat: 'engineering', at };
const lead = { by: 'Sam', seat: 'lead', at };
const agent = { by: 'playout', seat: 'agent', at };

const run = (record, ...steps) => steps.reduce((r, step) => step(r).record, record);
const decisionOf = (record, id) => R.allDecisions(record).find((d) => d.id === id);
const view = (record, d, o) => R.optionView(record, decisionOf(record, d), decisionOf(record, d).options.find((x) => x.id === o));
const ids = (list) => list.map((x) => x.id);

// A decision that only exists for the month grid.
const addExport = (r) => {
  r.stage.decisions.decisions.push({
    ...structuredClone(r.stage.decisions.decisions[2]), id: 'month-notes', title: 'Notes on a day', needs: [{ ref: 'history', is: 'month' }], must: false,
  });
  r.choices['month-notes'] = { option: 'calendar', by: 'Lane', at };
};

test('a new record is empty, and the operation is logged', () => {
  const { record, log } = R.newRecord({ id: 'f1', title: 'Feature', brief: 'Do a thing.', at, by: 'Lane' });
  assert.deepEqual(record.brief, { text: 'Do a thing.', size: 'feature' });
  assert.equal(record.created, at);
  assert.deepEqual([record.stage, record.choices, record.handoff], [{}, {}, null]);
  assert.deepEqual([log.op, log.seat, log.at], ['new', 'product', at]);
});

test('an operation returns a new record and a log line, and leaves its input alone', () => {
  const before = fixture();
  const { record, log } = R.choose(before, 'history', 'week', product);
  assert.equal(before.choices.history.option, 'month');
  assert.equal(record.choices.history.option, 'week');
  assert.equal(record.updated, at);
  assert.deepEqual(log, { at, by: 'Lane', seat: 'product', op: 'choose', args: { decision: 'history', option: 'week', undone: [] }, before: before.choices.history });
});

test('facts are confirmed before any decision is chosen', () => {
  const start = undecided((r) => { r.facts = {}; });
  assert.throws(() => R.choose(start, 'history', 'week', product), /Confirm the facts/);
  const three = run(start,
    (r) => R.confirmFact(r, 'audience', 'one-person', product),
    (r) => R.confirmFact(r, 'outcome', 'check-ins', product),
    (r) => R.confirmFact(r, 'platforms', 'both', product));
  assert.throws(() => R.confirmFact(three, 'data', 'health', product), /Ask engineering/);
  const asked = R.askFact(three, 'data', 'health', product).record;
  assert.equal(asked.facts.data.state, 'asked');
  assert.throws(() => R.choose(asked, 'history', 'week', product), /Waiting: "What data can it use\?"/);
  const answered = R.confirmFact(asked, 'data', 'health', eng).record;
  assert.equal(R.choose(answered, 'history', 'week', product).record.choices.history.option, 'week');
  assert.throws(() => R.askFact(three, 'data', 'typed', product), /Confirm it instead/);
  assert.throws(() => R.confirmFact(three, 'data', 'typed', lead), /reads along/);
});

test('an agent only assumes a fact, and it stays listed', () => {
  const record = R.confirmFact(undecided((r) => { delete r.facts.data; }), 'data', 'typed', agent).record;
  assert.equal(record.facts.data.state, 'assumed');
  assert.match(R.footingLine(record), /1 fact is assumed/);
  assert.ok(R.assumptions(record).some((a) => a.kind === 'fact' && a.id === 'data'));
  assert.equal(R.readyCheck(record, project()).find((l) => l.id === 'facts').pass, false);
  assert.throws(() => R.confirmFact(fixture(), 'data', 'typed', agent), /cannot replace/);
});

test('given effects rewrite every Given', () => {
  const record = fixture();
  assert.equal(R.given(record, decisionOf(record, 'frequency')), 'A person building habits is adding a habit to do.');
  assert.ok(R.scenarios(record).every((s) => s.given.startsWith('A person building habits')));
  assert.equal(R.measure(record), 'A person checks in on 5 of 7 days in their second week.');
  assert.equal(R.actor(record), 'a person building habits');
});

test('targets effects narrow what ships', () => {
  assert.equal(R.targetStates(fixture(), project()).length, 3);
  const phone = R.confirmFact(fixture(), 'platforms', 'iphone', product).record;
  assert.deepEqual(R.targetStates(phone, project()), [{ target: 'iphone', state: 'portrait' }]);
});

test('adds puts a decision on the path only while its choice stands', () => {
  const withAdd = (r) => {
    addExport(r);
    const extra = r.stage.decisions.decisions.at(-1);
    delete extra.needs;
    r.stage.decisions.decisions[4].options[1].effects = [{ t: 'adds', d: 'month-notes', why: 'A grid invites notes.' }];
  };
  const record = fixture(withAdd);
  assert.ok(ids(R.path(record)).includes('month-notes'));
  assert.ok(R.effects(record).some((e) => e.t === 'adds' && e.source.id === 'history'));
  const week = R.choose(record, 'history', 'week', product).record;
  assert.ok(!ids(R.path(week)).includes('month-notes'));
  assert.throws(() => R.choose(week, 'month-notes', 'rolling', product), /not on the path/);
});

test('drops takes a decision off the path', () => {
  const record = fixture((r) => { r.stage.facts.facts[2].answers[0].effects = [{ t: 'drops', d: 'history', why: 'Nothing is kept.' }]; });
  assert.ok(!ids(R.path(record)).includes('history'));
  assert.ok(!ids(R.scenarios(record)).includes('history'));
});

test('needs follows the answer it names', () => {
  const record = fixture(addExport);
  assert.ok(ids(R.path(record)).includes('month-notes'));
  assert.ok(!ids(R.path(R.choose(record, 'history', 'week', product).record)).includes('month-notes'));
});

test('a ruled-out option cannot be chosen, and an earlier change undoes a later one', () => {
  const gap = R.choose(fixture(), 'frequency', 'gap', product).record;
  assert.match(view(gap, 'week-boundary', 'rolling').ruledOut, /already rolls/);
  assert.throws(() => R.choose(gap, 'week-boundary', 'rolling', product), /ruled out/);

  const rolling = R.choose(fixture(), 'week-boundary', 'rolling', product).record;
  assert.equal(view(rolling, 'frequency', 'gap').ruledOut, null);
  const { record, log } = R.choose(rolling, 'frequency', 'gap', product);
  assert.equal(record.choices['week-boundary'], undefined);
  assert.deepEqual(log.args.undone, ['week-boundary']);
});

test('an option that rules out an earlier choice is unavailable', () => {
  const record = fixture((r) => {
    r.stage.decisions.decisions[4].options[0].effects = [{ t: 'rules_out', d: 'frequency', o: 'weekdays', why: 'A strip cannot show due days.' }];
  });
  assert.equal(view(record, 'history', 'week').ruledOut, 'A strip cannot show due days.');
  assert.throws(() => R.choose(record, 'history', 'week', product), /ruled out/);
});

test('cost effects and corrected prices', () => {
  assert.equal(view(fixture(), 'history', 'month').cost.n, 2.5);
  assert.equal(view(R.choose(fixture(), 'frequency', 'count', product).record, 'history', 'month').cost.n, 2);
  const priced = R.reprice(fixture(), 'history', 'month', 3, 'The grid is new to us.', eng).record;
  const cost = view(priced, 'history', 'month').cost;
  assert.deepEqual([cost.n, cost.basis, cost.by], [3.5, 'The grid is new to us.', 'Dev']);
  assert.throws(() => R.reprice(fixture(), 'history', 'month', 3, 'x', product), /Only engineering/);
});

test('option views say what is chosen, proposed and unsigned', () => {
  const unsigned = fixture((r) => { r.signoffs = []; });
  assert.deepEqual(view(unsigned, 'missed-day', 'grace').needsSignoff, ['data-model']);
  const signed = R.signOff(unsigned, 'missed-day', 'grace', 'data-model', eng).record;
  assert.deepEqual(view(signed, 'missed-day', 'grace').needsSignoff, []);
  assert.deepEqual([view(signed, 'missed-day', 'grace').chosen, view(signed, 'missed-day', 'reset').proposed], [true, true]);
  assert.throws(() => R.signOff(unsigned, 'missed-day', 'grace', 'data-model', product), /Only engineering/);
  assert.throws(() => R.signOff(unsigned, 'missed-day', 'reset', 'data-model', eng), /does not touch/);
});

test('totals', () => {
  assert.deepEqual(R.totals(fixture(), project()), { slice1: 8, slice2: 0, allowance: 10, unit: 'days', over: 0, settled: 0.5 });
  const thin = R.setThin(fixture(), 'history', true, product).record;
  assert.deepEqual(R.totals(thin, project()), { slice1: 6.5, slice2: 2.5, allowance: 10, unit: 'days', over: 0, settled: 0.5 });
  assert.deepEqual(R.scenarios(thin, 1).find((s) => s.id === 'history').standIn, 'month');
  assert.deepEqual(R.scenarios(thin, 2).map((s) => [s.id, s.option]), [['history', 'month']]);
});

test('scenarios by convention follow the decided ones, in slice 1 only', () => {
  const record = fixture();
  assert.deepEqual(R.scenarios(record, 1).at(-1), {
    id: 'check-in', kind: 'settled', title: 'Check off a habit for today',
    given: 'A person building habits has a habit due today.', when: 'They tap the circle on its row.',
    then: 'The row shows a check, and tapping the circle again removes it.', source: 'common to habit trackers',
    cost: record.stage.decisions.settled[0].cost, screen: 'today', states: [], flags: [], standIn: null,
  });
  assert.ok(!ids(R.scenarios(record, 1)).includes('on-device'));
  assert.ok(!ids(R.scenarios(R.setSlice(record, 'history', 2, product).record, 2)).includes('check-in'));
  assert.ok(ids(R.scenarios(undecided(), 1)).includes('check-in'));
});

test('the parts of a screen include the ones that are not nodes', () => {
  const parts = R.wireParts({
    over: 'today',
    sheet: { id: 'form', lead: [{ label: 'Cancel', id: 'cancel' }], body: [{ t: 'row', id: 'item', title: 'A', lead: 'check', act: 'tick' }] },
    alert: { id: 'ask', title: 'Sure?', actions: [{ label: 'Delete', id: 'remove' }, { label: 'Cancel' }] },
  });
  assert.deepEqual(parts.map((p) => [p.id, p.node]), [['cancel', 'nav-item'], ['item', 'row'], ['tick', 'action'], ['form', 'sheet'], ['ask', 'alert'], ['remove', 'action']]);
  const tabbed = { tabs: { items: [{ label: 'Today', id: 'tab-today' }], active: 0 }, panes: [{ id: 'side', nav: { title: 'x', trail: [{ icon: 'plus', id: 'add' }] }, body: [] }] };
  assert.deepEqual(R.wirePartIds(tabbed), ['add', 'tab-today', 'side']);
});

test('thinning needs an option that can be built on', () => {
  assert.throws(() => R.setThin(fixture(), 'avoid-logging', true, product), /already at its thinnest/);
  const rolling = R.choose(fixture(), 'week-boundary', 'rolling', product).record;
  assert.throws(() => R.setThin(rolling, 'week-boundary', true, product), /cannot be built on/);
  const back = run(fixture(), (r) => R.setThin(r, 'history', true, product), (r) => R.setThin(r, 'history', false, product));
  assert.deepEqual(back.thin, {});
});

test('fitCut: already fits', () => {
  assert.deepEqual(R.fitCut(fixture(), project()), []);
});

test('fitCut: fits by thinning', () => {
  const tight = project((p) => { p.allowance.n = 6.5; });
  assert.deepEqual(R.fitCut(fixture(), tight), [{ decision: 'frequency', action: 'thin', saves: 1.5 }]);
});

test('fitCut: fits by moving what can wait', () => {
  const tight = project((p) => { p.allowance.n = 4; });
  const cuts = R.fitCut(fixture(), tight);
  assert.deepEqual(cuts.map((c) => [c.decision, c.action]), [['frequency', 'thin'], ['missed-day', 'thin'], ['history', 'later']]);
  assert.equal(cuts.reduce((sum, c) => sum + c.saves, 0), 4.5);
  const applied = cuts.reduce((r, c) => (c.action === 'thin' ? R.setThin(r, c.decision, true, product) : R.setSlice(r, c.decision, 2, product)).record, fixture());
  assert.equal(R.totals(applied, tight).over, 0);
});

test('fitCut never moves a required decision, even behind an optional one', () => {
  const required = fixture((r) => { addExport(r); r.stage.decisions.decisions.at(-1).must = true; });
  const cuts = R.fitCut(required, project((p) => { p.allowance.n = 4; }));
  assert.ok(cuts.stuck || cuts.every((c) => !(c.action === 'later' && ['history', 'month-notes'].includes(c.decision))));
});

test('fitCut never cuts a scenario by convention', () => {
  const heavy = fixture((r) => { r.stage.decisions.settled[0].cost = { n: 9, lo: 9, hi: 9, basis: 'x' }; });
  assert.deepEqual(R.fitCut(heavy, project()), { stuck: true });
});

test('fitCut: stuck', () => {
  assert.deepEqual(R.fitCut(fixture(), project((p) => { p.allowance.n = 1; })), { stuck: true });
});

test('fitCut leaves agreed decisions alone', () => {
  const record = R.comment(fixture(), { on: { kind: 'decision', ref: 'frequency' }, kind: 'scope', text: 'Keep it.' }, eng).record;
  const cuts = R.fitCut(record, project((p) => { p.allowance.n = 6.5; }));
  assert.deepEqual(cuts.map((c) => c.decision), ['history']);
});

test('dependents follow their parent to slice 2, and come back with it', () => {
  const record = fixture(addExport);
  const later = R.setSlice(record, 'history', 2, product);
  assert.deepEqual(later.log.args.with, ['month-notes']);
  assert.equal(R.sliceOf(later.record, 'month-notes'), 2);
  assert.ok(!ids(R.scenarios(later.record, 1)).includes('month-notes'));
  assert.deepEqual(ids(R.scenarios(later.record, 2)), ['history', 'month-notes']);
  assert.throws(() => R.setSlice(later.record, 'month-notes', 1, product), /Move that one first/);
  const now = R.setSlice(later.record, 'history', 1, product).record;
  assert.equal(R.sliceOf(now, 'month-notes'), 1);
});

test('a decision that must be decided in slice 1 cannot wait', () => {
  const refused = { message: '“How a habit repeats” must be decided in slice 1. It cannot leave it.' };
  const title = decisionOf(fixture(), 'frequency').title;
  assert.equal(title, 'How a habit repeats');
  assert.throws(() => R.setSlice(fixture(), 'frequency', 2, product), refused);
  assert.equal(R.setSlice(fixture(), 'frequency', 1, product).record.slice.frequency, undefined);

  // Nor by taking along something it needs.
  const needed = fixture((r) => { addExport(r); r.stage.decisions.decisions.at(-1).must = true; });
  assert.throws(() => R.setSlice(needed, 'history', 2, product), /“Notes on a day” must be decided in slice 1/);

  // Nor through a version: it is refused when proposed, and when settled if it was stored before.
  const asked = R.comment(fixture(), { on: { kind: 'decision', ref: 'frequency' }, kind: 'scope', text: 'Later?' }, eng).record;
  const wait = { id: 'wait', name: 'Later', kind: 'cut', decision: 'frequency', slice: 2, why: 'x' };
  assert.throws(() => R.addVersion(asked, 'c1', wait, agent), refused);
  const stored = structuredClone(asked);
  stored.comments[0].versions.push(wait);
  const both = run(stored, (r) => R.back(r, 'c1', 'wait', product), (r) => R.back(r, 'c1', 'wait', eng));
  assert.throws(() => R.settle(both, 'c1', product), refused);
});

test('a thinned parent leaves what only its fuller choice needs in slice 2', () => {
  const thin = R.setThin(fixture(addExport), 'history', true, product).record;
  assert.ok(!ids(R.scenarios(thin, 1)).includes('month-notes'));
  assert.deepEqual(ids(R.scenarios(thin, 2)), ['history', 'month-notes']);
});

const disputed = () => R.comment(fixture(), { on: { kind: 'decision', ref: 'history' }, kind: 'scope', text: 'A month is a lot to build.' }, eng).record;
const versioned = (version) => run(disputed(), (r) => R.addVersion(r, 'c1', version, agent));
const smaller = { id: 'smaller', name: 'This week only', kind: 'other-option', decision: 'history', pick: 'week', why: 'Smaller.' };

test('a discussed decision changes only through a version both seats back', () => {
  const record = versioned(smaller);
  assert.throws(() => R.choose(record, 'history', 'week', product), /open comment.*version/);
  assert.throws(() => R.setSlice(record, 'history', 2, product), /open comment/);
  assert.throws(() => R.setThin(record, 'history', true, product), /open comment/);
  assert.throws(() => R.choose(fixture(), 'history', 'week', eng), /Propose it as a version/);
  assert.throws(() => R.back(record, 'c1', 'smaller', agent), /act of a person/);
  assert.throws(() => R.back(record, 'c1', 'smaller', lead), /act of a person/);
  assert.throws(() => R.back(record, 'c1', 'bigger', product), /no version "bigger"/);
  const one = R.back(record, 'c1', 'smaller', product).record;
  assert.throws(() => R.settle(one, 'c1', product), /not backed the same/);
  const split = R.back(one, 'c1', 'keep', eng).record;
  assert.throws(() => R.settle(split, 'c1', eng), /not backed the same/);
});

test('settling applies the backed version and records both names', () => {
  const both = run(versioned(smaller), (r) => R.back(r, 'c1', 'smaller', product), (r) => R.back(r, 'c1', 'smaller', eng));
  const { record, log } = R.settle(both, 'c1', eng);
  assert.equal(record.choices.history.option, 'week');
  assert.equal(record.choices.history.by, 'Lane and Dev');
  assert.deepEqual([record.comments[0].state, record.comments[0].outcome], ['settled', 'smaller']);
  assert.deepEqual(log.args.by, { product: 'Lane', engineering: 'Dev' });
  assert.throws(() => R.choose(record, 'history', 'month', product), /settled it/);
  assert.throws(() => R.reply(record, 'c1', 'late', eng), /already settled/);
});

test('settling to keep changes nothing', () => {
  const both = run(disputed(), (r) => R.reply(r, 'c1', 'It is what sells it.', product), (r) => R.back(r, 'c1', 'keep', product), (r) => R.back(r, 'c1', 'keep', eng));
  const record = R.settle(both, 'c1', product).record;
  assert.deepEqual(record.choices, fixture().choices);
  assert.equal(record.comments[0].replies.length, 1);
});

test('versions: a new option, a thinner cut, and a later slice', () => {
  const settled = (version) => R.settle(run(versioned(version), (r) => R.back(r, 'c1', version.id, product), (r) => R.back(r, 'c1', version.id, eng)), 'c1', product).record;
  const option = { ...structuredClone(fixture().stage.decisions.decisions[4].options[0]), id: 'trend', name: 'A trend line', thin: false };
  const added = settled({ id: 'new', name: 'Trend', kind: 'new-option', decision: 'history', option, why: 'x' });
  assert.equal(added.choices.history.option, 'trend');
  assert.equal(decisionOf(added, 'history').options.length, 3);
  assert.equal(added.stage.decisions.decisions[4].options.length, 2);
  assert.equal(settled({ id: 'cut', name: 'Week first', kind: 'cut', decision: 'history', pick: 'week', why: 'x' }).thin.history, true);
  assert.equal(R.sliceOf(settled({ id: 'wait', name: 'Later', kind: 'cut', decision: 'history', slice: 2, why: 'x' }), 'history'), 2);
});

test('a change that would undo an agreed decision is refused', () => {
  const record = run(fixture(),
    (r) => R.choose(r, 'week-boundary', 'rolling', product),
    (r) => R.comment(r, { on: { kind: 'decision', ref: 'week-boundary' }, kind: 'question', text: 'Sure?' }, eng));
  assert.throws(() => R.choose(record, 'frequency', 'gap', product), /would undo "When a weekly target starts over"/);
});

test('a version needs a decision: a line settled by convention holds none', () => {
  const record = fixture();
  const line = R.conventionLines(record)[0];
  for (const on of [{ kind: 'decision', ref: line.id }, { kind: 'screen', ref: 'nowhere' }, { kind: 'decision', ref: record.stage.research.settled[0].id }]) {
    const asked = R.comment(record, { on, kind: 'question', text: 'Why?' }, eng).record;
    const target = R.versionTarget(asked, asked.comments[0]);
    assert.equal(target.decision, undefined);
    assert.throws(() => R.addVersion(asked, 'c1', { name: 'x', kind: 'cut', slice: 2, why: 'x' }, agent), { message: target.why });
  }
  const asked = R.comment(record, { on: { kind: 'decision', ref: line.id }, kind: 'question', text: 'Why?' }, eng).record;
  assert.match(R.versionTarget(asked, asked.comments[0]).why, /is settled by convention, so there is no version to draft/);
  assert.deepEqual(R.versionTarget(record, { on: { kind: 'option', ref: 'history/month' }, versions: [] }), { decision: 'history' });
});

test('comments find their decisions', () => {
  const on = (kind, ref) => R.commentDecisions(fixture(), { on: { kind, ref }, versions: [] });
  assert.deepEqual(on('option', 'history/month'), ['history']);
  assert.deepEqual(on('order', 'week-boundary'), ['week-boundary']);
  assert.deepEqual(on('screen', 'habit-form'), ['frequency']);
  assert.deepEqual(on('part', 'history-month'), ['missed-day', 'history']);
  assert.deepEqual(on('fact', 'data'), []);
  assert.throws(() => R.comment(fixture(), { on: { kind: 'page', ref: 'x' }, kind: 'scope', text: 'x' }, eng), /A comment is on/);
});

const line = (record, id, p = project()) => R.readyCheck(record, p).find((l) => l.id === id);

test('ready check: the fixture passes every line, in order', () => {
  const check = R.readyCheck(fixture(), project());
  assert.deepEqual(ids(check), ['facts', 'open', 'allowance', 'signoff', 'states', 'then', 'layout', 'footing', 'assumptions', 'comments']);
  assert.deepEqual(check.filter((l) => !l.pass), []);
  assert.equal(check[1].detail, '5 decided, 1 by convention');
});

test('ready check: facts confirmed', () => {
  assert.match(line(fixture((r) => { delete r.facts.audience; }), 'facts').detail, /Who is this for\? \(not answered\)/);
});

test('ready check: nothing left open', () => {
  assert.match(line(fixture((r) => { delete r.choices.history; }), 'open').detail, /"Looking back at a habit" is not decided/);
  const deferred = fixture((r) => { delete r.choices.history; r.slice.history = 2; });
  assert.equal(line(deferred, 'open').pass, true);
});

test('ready check: fits the allowance, or has an exception', () => {
  const tight = project((p) => { p.allowance.n = 6; });
  assert.deepEqual([line(fixture(), 'allowance', tight).pass, line(fixture(), 'allowance', tight).detail], [false, '8 of 6 days: 2 over']);
  assert.throws(() => R.grantException(fixture(), 'Launch.', product, tight), /Only engineering/);
  const excepted = R.grantException(fixture(), 'Launch date.', eng, tight).record;
  assert.equal(excepted.exceptions[0].over, 2);
  assert.match(line(excepted, 'allowance', tight).detail, /Exception by Dev: Launch date\./);
  assert.equal(line(excepted, 'allowance', project((p) => { p.allowance.n = 5; })).pass, false);
});

test('ready check: sign-offs given', () => {
  const unsigned = fixture((r) => { r.signoffs = []; });
  assert.match(line(unsigned, 'signoff').detail, /needs a data-model sign-off/);
  assert.equal(line(unsigned, 'signoff', project((p) => { p.playbook.signoff = ['privacy']; })).pass, true);
  assert.equal(line(R.setThin(unsigned, 'missed-day', true, product).record, 'signoff').pass, true);
});

test('ready check: required states filled', () => {
  const blank = fixture((r) => { r.stage.decisions.decisions[0].options[1].states.pop(); });
  assert.match(line(blank, 'states').detail, /nothing about the error state/);
});

test('ready check: every Then present', () => {
  assert.equal(line(fixture((r) => { r.stage.decisions.decisions[4].options[1].then = ' '; }), 'then').pass, false);
});

test('ready check: layouts cover every scenario and state', () => {
  assert.match(line(fixture((r) => { r.stage.layout.screens[1].scenarios = []; }), 'layout').detail, /"How a habit repeats" is on no screen/);
  assert.match(line(fixture((r) => { r.stage.layout.screens[0].states.pop(); }), 'layout').detail, /Today is not drawn for iPhone Duo \(Open, landscape\)/);
  const none = fixture((r) => { delete r.stage.layout; });
  assert.equal(line(none, 'layout').pass, false);
  assert.equal(line(none, 'layout', project((p) => { p.playbook.steps = ['brief', 'decide']; })).pass, true);
});

test('ready check: a layout drawn for earlier choices has to be laid out again', () => {
  const stale = /The layout was drawn for earlier choices and has to be laid out again/;
  const old = fixture();
  assert.equal(old.layoutFor, undefined);
  assert.equal(line(old, 'layout').pass, true, 'a layout stored without it counts as current');
  assert.equal(line(run(old, (r) => R.choose(r, 'history', 'week', product)), 'layout').pass, true);

  const drawn = R.applyStage(old, 'layout', old.stage.layout).record;
  assert.match(drawn.layoutFor, /^[0-9a-f]{8}$/);
  assert.equal(line(drawn, 'layout').pass, true);
  const changed = run(drawn, (r) => R.choose(r, 'history', 'week', product));
  assert.deepEqual([line(changed, 'layout').pass, stale.test(line(changed, 'layout').detail)], [false, true]);
  const back = run(changed, (r) => R.choose(r, 'history', 'month', product));
  assert.equal(line(back, 'layout').pass, true, 'the choices it was drawn for are the slice again');
  const later = run(drawn, (r) => R.setSlice(r, 'history', 2, product));
  assert.match(line(later, 'layout').detail, stale, 'a scenario left the slice');
  assert.equal(line(R.applyStage(changed, 'layout', changed.stage.layout).record, 'layout').pass, true);

  // Drawn while somebody changed a choice: current for what the agent was given, not for what is stored.
  const meanwhile = R.applyStage(changed, 'layout', old.stage.layout, undefined, drawn).record;
  assert.match(line(meanwhile, 'layout').detail, stale);
});

test('ready check: footing stated and assumptions listed', () => {
  assert.equal(line(fixture((r) => { delete r.stage.ground; }), 'footing').pass, false);
  assert.match(line(fixture(), 'assumptions').detail, /\d+ for engineering to confirm/);
});

test('ready check: no open comment on slice 1', () => {
  // By name, never by id: this line is read by people.
  assert.match(line(disputed(), 'comments').detail, /Dev on “Looking back at a habit”/);
  const deferred = fixture((r) => { r.slice.history = 2; });
  const elsewhere = R.comment(deferred, { on: { kind: 'decision', ref: 'history' }, kind: 'style', text: 'x' }, eng).record;
  assert.equal(line(elsewhere, 'comments').pass, true);
  const onConvention = R.comment(fixture(), { on: { kind: 'decision', ref: 'check-in' }, kind: 'scope', text: 'Why?' }, eng).record;
  assert.match(line(onConvention, 'comments').detail, /Dev on “Check off a habit for today”/);
});

test('assumptions cover what the slice relies on', () => {
  const list = R.assumptions(fixture());
  assert.ok(list.some((a) => a.kind === 'component' && a.text.includes('Week strip')));
  assert.ok(list.some((a) => a.kind === 'convention'));
  assert.ok(!list.some((a) => a.kind === 'stack'));
  const early = R.assumptions(fixture((r) => { delete r.stage.layout; }));
  assert.ok(early.some((a) => a.text.includes('Month grid')));
  assert.ok(early.some((a) => a.text.includes('Toolbar item')));
  assert.ok(!early.some((a) => a.text.includes('Progress ring')));
  assert.ok(list.some((a) => a.kind === 'settled' && a.id === 'check-in'));
  // Once the screens are drawn each part names its own component, so the kit's general entries are not repeated.
  assert.ok(!list.some((a) => a.kind === 'component' && a.text.endsWith('for: Toolbar item')));
});

test('what a stage assumed or left open is listed first, and only that', () => {
  const noted = fixture((r) => {
    r.stage.decisions.notes = ['Assumed weeks run Monday to Sunday.', 'The thin options fit the allowance.'];
    r.stage.layout.notes = ['Assumed the first row is selected when the wide state opens.'];
    r.stage.plan.notes = ['history needs no order.', 'Open question, assumed conservatively: an empty name cannot be saved.'];
  });
  assert.deepEqual(R.assumedNotes(noted, ['decisions', 'layout']), ['Assumed weeks run Monday to Sunday.', 'Assumed the first row is selected when the wide state opens.']);
  assert.deepEqual(R.assumptions(noted).slice(0, 3).map((a) => [a.kind, a.text]), [
    ['note', 'Assumed weeks run Monday to Sunday.'],
    ['note', 'Assumed the first row is selected when the wide state opens.'],
    ['note', 'Open question, assumed conservatively: an empty name cannot be saved.'],
  ]);
  assert.ok(!R.assumptions(noted).some((a) => /fit the allowance|needs no order/.test(a.text)));
});

test('spec version follows what slice 1 decided, not its price', () => {
  const version = R.specVersion(fixture());
  assert.match(version, /^[0-9a-f]{8}$/);
  assert.equal(R.specVersion(fixture()), version);
  assert.equal(R.specVersion(R.reprice(fixture(), 'history', 'month', 4, 'x', eng).record), version);
  assert.notEqual(R.specVersion(R.choose(fixture(), 'history', 'week', product).record), version);
  assert.notEqual(R.specVersion(fixture((r) => { r.stage.decisions.settled[0].then = 'The row fades.'; })), version);
});

test('hand-off needs a passing ready check', () => {
  assert.throws(() => R.handOff(fixture(), product, project((p) => { p.allowance.n = 5; })), /Fits the allowance/);
  assert.throws(() => R.handOff(fixture(), eng, project()), /Product hands off/);
  assert.throws(() => R.accept(fixture(), eng), /Nothing is handed off/);
});

const handedOff = () => R.handOff(fixture(), product, project()).record;

test('hand-off is refused while the spec template is missing', () => {
  const named = project((p) => { p.playbook.template = 'templates/ours.md'; });
  const why = 'The spec template "templates/ours.md" is missing: there is no file .playout/templates/ours.md in the project. Add it, or set "playbook.template" to gwt, ears, story, checklist.';
  assert.equal(R.templateMissing(named), why);
  assert.throws(() => R.handOff(fixture(), product, named), (error) => error instanceof R.Refused && error.message === why);
  assert.equal(R.templateMissing(project()), null);
  assert.equal(R.templateMissing({}), null);
  const there = project((p) => { Object.assign(p.playbook, { template: 'templates/ours.md' }); p.templateText = '# {{title}}\n'; });
  assert.ok(R.handOff(fixture(), product, there).record.handoff);
});
const accepted = () => R.accept(handedOff(), eng).record;
const states = (record) => Object.fromEntries(Object.entries(record.orders).map(([id, o]) => [id, o.state]));

test('hand-off, acceptance and the order queue', () => {
  const sent = handedOff();
  assert.equal(sent.handoff.version, R.specVersion(sent));
  assert.ok(Object.values(states(sent)).every((s) => s === 'waiting'));
  assert.throws(() => R.choose(sent, 'history', 'week', product), /handed off/);
  assert.throws(() => R.confirmFact(sent, 'data', 'typed', product), /locked/);
  assert.throws(() => R.accept(sent, product), /named engineer/);
  const released = accepted();
  assert.deepEqual([states(released)['app-shell'], states(released).frequency], ['ready', 'waiting']);
  const built = R.setOrderState(released, 'app-shell', 'done', agent).record;
  assert.deepEqual([states(built).frequency, states(built).history, states(built)['week-boundary']], ['ready', 'ready', 'waiting']);
});

test('without acceptance, hand-off releases', () => {
  const record = R.handOff(fixture(), product, project((p) => { p.playbook.acceptance = false; })).record;
  assert.equal(states(record)['app-shell'], 'ready');
});

test('a question holds its order and those waiting, until it is settled', () => {
  const asked = R.setOrderState(accepted(), 'frequency', 'question', eng, 'Which day starts the week?').record;
  assert.deepEqual([states(asked).frequency, states(asked)['week-boundary'], states(asked)['missed-day'], states(asked).history], ['question', 'held', 'held', 'waiting']);
  assert.equal(asked.comments[0].kind, 'question');
  assert.equal(line(asked, 'open').pass, false);
  assert.throws(() => R.setOrderState(asked, 'frequency', 'ready', agent), /open question/);
  const kept = run(asked, (r) => R.back(r, 'c1', 'keep', product), (r) => R.back(r, 'c1', 'keep', eng), (r) => R.settle(r, 'c1', product));
  assert.ok(kept.handoff);
  assert.deepEqual([states(kept).frequency, states(kept)['week-boundary']], ['waiting', 'waiting']);
});

test('an answer that changes the spec sends the slice back to draft', () => {
  const changed = run(accepted(),
    (r) => R.setOrderState(r, 'history', 'question', eng, 'Is a month needed?'),
    (r) => R.addVersion(r, 'c1', smaller, agent),
    (r) => R.back(r, 'c1', 'smaller', product),
    (r) => R.back(r, 'c1', 'smaller', eng),
    (r) => R.settle(r, 'c1', product));
  assert.equal(changed.handoff, null);
  assert.ok(Object.values(states(changed)).every((s) => s === 'draft'));
});

test('an order someone put on hold stays held until it is released', () => {
  const held = R.setOrderState(accepted(), 'history', 'held', eng).record;
  assert.deepEqual(held.orders.history, { state: 'held', by: 'Dev' });
  const moved = R.setOrderState(held, 'app-shell', 'done', agent).record;
  assert.deepEqual([states(moved).history, states(moved).frequency], ['held', 'ready']);

  const settled = run(moved,
    (r) => R.setOrderState(r, 'app-shell', 'question', eng, 'Which day starts the week?'),
    (r) => R.back(r, 'c1', 'keep', product),
    (r) => R.back(r, 'c1', 'keep', eng),
    (r) => R.settle(r, 'c1', product));
  assert.equal(states(settled).history, 'held');

  assert.equal(states(R.setOrderState(settled, 'history', 'waiting', eng).record).history, 'waiting');
});

test('a hold is kept through hand-off, acceptance and a change of the spec, and a new plan drops it', () => {
  const early = R.setOrderState(fixture(), 'history', 'held', eng).record;
  const sent = R.handOff(early, product, project()).record;
  assert.equal(states(sent).history, 'held');
  assert.equal(states(R.accept(sent, eng).record).history, 'held');

  const changed = run(R.accept(sent, eng).record,
    (r) => R.setOrderState(r, 'frequency', 'question', eng, 'Is a month needed?'),
    (r) => R.addVersion(r, 'c1', smaller, agent),
    (r) => R.back(r, 'c1', 'smaller', product),
    (r) => R.back(r, 'c1', 'smaller', eng),
    (r) => R.settle(r, 'c1', product));
  assert.equal(changed.handoff, null);
  assert.deepEqual([states(changed).history, states(changed).frequency], ['held', 'draft']);

  const planned = R.applyStage(changed, 'plan', structuredClone(changed.stage.plan)).record;
  assert.ok(Object.values(states(planned)).every((s) => s === 'draft'));
});

test('applyStage stores output and clears choices that refer to nothing', () => {
  const before = fixture();
  const output = structuredClone(before.stage.decisions);
  output.decisions[3].options.pop();
  output.decisions.pop();
  const { record, log } = R.applyStage(before, 'decisions', output);
  assert.deepEqual(Object.keys(record.choices), ['frequency', 'avoid-logging', 'week-boundary']);
  assert.deepEqual(record.signoffs, []);
  assert.deepEqual([log.op, log.seat, log.args.stage], ['stage', 'agent', 'decisions']);
  assert.equal(before.stage.decisions.decisions.length, 5);
  assert.throws(() => R.applyStage(before, 'review', {}), /stores no "review"/);
});

test('applyStage clears answers that are gone', () => {
  const facts = structuredClone(fixture().stage.facts);
  facts.facts[2].answers.shift();
  assert.equal(R.applyStage(fixture(), 'facts', facts).record.facts.data, undefined);
});

const replanned = (record) => R.applyStage(record, 'plan', structuredClone(fixture().stage.plan));

test('a plan run keeps the hand-off and the acceptance, and queues the new orders as hand-off does', () => {
  const built = R.setOrderState(accepted(), 'app-shell', 'done', agent).record;
  const { record, log } = replanned(built);
  assert.deepEqual(record.handoff, built.handoff);
  assert.equal(record.handoff.accepted.by, 'Dev');
  assert.deepEqual([states(record)['app-shell'], states(record).frequency], ['ready', 'waiting']);
  assert.deepEqual(states(record), states(accepted()), 'other work orders: none of them is done');
  assert.equal(log.args.took_back, undefined);

  assert.ok(Object.values(states(replanned(handedOff()).record)).every((s) => s === 'waiting'), 'not accepted yet');
  const released = R.handOff(fixture(), product, project((p) => { p.playbook.acceptance = false; })).record;
  assert.equal(states(replanned(released).record)['app-shell'], 'ready');
});

test('a plan run on a slice that is not handed off leaves its orders as drafts', () => {
  const { record } = replanned(R.setOrderState(fixture(), 'app-shell', 'done', agent).record);
  assert.equal(record.handoff, null);
  assert.ok(Object.values(states(record)).every((s) => s === 'draft'));
});

test('the log entry of an operation that takes the hand-off back says which version it took back', () => {
  const sent = accepted();
  const took = { version: sent.handoff.version };
  const decisions = structuredClone(sent.stage.decisions);
  decisions.settled[0].then = 'The row fades.';
  const reread = R.applyStage(sent, 'decisions', decisions);
  assert.equal(reread.record.handoff, null);
  assert.deepEqual(reread.log.args, { stage: 'decisions', took_back: took });
  assert.deepEqual(R.applyStage(sent, 'decisions', structuredClone(sent.stage.decisions)).log.args, { stage: 'decisions' });

  const backed = (outcome) => run(sent,
    (r) => R.setOrderState(r, 'history', 'question', eng, 'Is a month needed?'),
    (r) => R.addVersion(r, 'c1', smaller, agent),
    (r) => R.back(r, 'c1', outcome, product),
    (r) => R.back(r, 'c1', outcome, eng));
  const changed = R.settle(backed('smaller'), 'c1', product);
  assert.equal(changed.record.handoff, null);
  assert.deepEqual(changed.log.args.took_back, took);
  assert.equal(R.settle(backed('keep'), 'c1', product).log.args.took_back, undefined);
});

test('engineering corrects the price of a scenario by convention, and everything derived follows', () => {
  const priced = R.reprice(fixture(), 'check-in', null, 3, 'Undo is new work.', eng);
  const { record } = priced;
  assert.deepEqual(record.prices['check-in'], { n: 3, by: 'Dev', at, why: 'Undo is new work.' });
  assert.deepEqual(priced.log.args, { scenario: 'check-in', n: 3, why: 'Undo is new work.' });
  assert.deepEqual(R.scenarios(record, 1).at(-1).cost, { n: 3, lo: 3, hi: 3, basis: 'Undo is new work.', by: 'Dev' });
  assert.deepEqual(R.totals(record, project()), { slice1: 10.5, slice2: 0, allowance: 10, unit: 'days', over: 0.5, settled: 3 });
  assert.equal(R.readyCheck(record, project()).find((l) => l.id === 'allowance').pass, false);
  assert.equal(R.specVersion(record), R.specVersion(fixture()));

  assert.throws(() => R.reprice(fixture(), 'check-in', null, 3, 'x', product), /Only engineering/);
  assert.throws(() => R.reprice(fixture(), 'on-device', null, 3, 'x', eng), /no scenario by convention "on-device"/);
  assert.throws(() => R.reprice(fixture(), 'history', null, 3, 'x', eng), /no scenario by convention "history"/);
  assert.throws(() => R.reprice(fixture(), 'check-in', null, -1, 'x', eng), /zero or more/);
});

test('the price of a scenario by convention stays while its line does', () => {
  const record = R.reprice(R.reprice(fixture(), 'check-in', null, 3, 'x', eng).record, 'history', 'month', 4, 'x', eng).record;
  const again = (change) => {
    const output = structuredClone(record.stage.decisions);
    change(output);
    return Object.keys(R.applyStage(record, 'decisions', output).record.prices).sort();
  };
  assert.deepEqual(again(() => {}), ['check-in', 'history/month']);
  assert.deepEqual(again((o) => { o.settled = o.settled.filter((l) => l.id !== 'check-in'); }), ['history/month']);
  assert.deepEqual(again((o) => { delete o.settled.find((l) => l.id === 'check-in').then; }), ['history/month']);
});

test('a source that points at an id reads as the sentence it points at; a source in words stays as written', () => {
  const record = fixture();
  assert.equal(R.sourceWords(record, 'ground: delete-confirm'), 'Project convention: Deleting a habit asks for confirmation first.');
  assert.equal(R.sourceWords(record, 'ground: delete-confirm, add-top'),
    'Project convention: Deleting a habit asks for confirmation first. Add sits at the top trailing edge of a list.');
  assert.equal(R.sourceWords(record, 'ground: not-there'), 'Project convention: not there.');
  assert.equal(R.sourceWords(record, 'common to habit trackers'), 'common to habit trackers');
  assert.equal(R.sourceWords(record, 'iOS: swipe to delete'), 'iOS: swipe to delete');
  assert.equal(R.sourceWords(record, undefined), '');
});

test('what a comment is on is named, and something gone is said to be gone', () => {
  const record = fixture();
  assert.equal(R.subjectWords(record, 'decision', 'history'), '“Looking back at a habit”');
  assert.equal(R.subjectWords(record, 'option', 'history/month'), `“${record.stage.decisions.decisions.find((d) => d.id === 'history').options.find((o) => o.id === 'month').name}” in “Looking back at a habit”`);
  assert.equal(R.subjectWords(record, 'decision', 'check-in'), `“${record.stage.decisions.settled.find((l) => l.id === 'check-in').text.replace(/[.:]+$/, '')}”`);
  assert.equal(R.subjectWords(record, 'decision', 'gone'), 'a decision');
  assert.equal(R.subjectWords(record, 'order', 'gone'), 'a work order');
});
