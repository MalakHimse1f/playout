import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import { landed, rewritten, specTree } from '../../src/web/js/decide/spectree-model.js';

const load = () => JSON.parse(readFileSync(new URL('../core/fixtures/habit-record.json', import.meta.url)));
const viewOf = (record) => ({
  record,
  has: { facts: Boolean(record.stage.facts), decisions: Boolean(record.stage.decisions) },
  facts: R.allFacts(record),
  decisions: R.allDecisions(record),
  path: R.path(record),
});
// a record with nothing chosen yet
const fresh = () => ({ ...load(), choices: {}, slice: {}, thin: {} });
const scenario = (tree, id) => tree.items.find((x) => x.type === 'scenario' && x.id === id);
const on = (decisionId, sel = null) => ({ mode: 'decision', decisionId, sel });

test('the confirmed facts are the Background, each with its kind and answer', () => {
  const record = load();
  const tree = specTree({ view: viewOf(record), mode: 'facts', factId: 'audience' });
  const first = tree.background.lines[0];
  const fact = R.allFacts(record)[0];
  assert.equal(tree.title, record.title);
  assert.equal(tree.background.total, 4);
  assert.equal(tree.background.confirmed, 4);
  assert.deepEqual([first.id, first.label, first.state, first.cur], ['audience', 'Audience', 'done', true]);
  assert.equal(first.text, fact.answers.find((a) => a.id === record.facts.audience.answer).label);
});

test('a fact nobody confirmed shows what research proposes, and a pressed answer before it is confirmed', () => {
  const record = { ...load(), facts: {} };
  const fact = R.allFacts(record)[0];
  const other = fact.answers.find((a) => a.id !== fact.proposed);
  const plain = specTree({ view: viewOf(record), mode: 'facts' }).background.lines[0];
  assert.deepEqual([plain.state, plain.text], ['open', fact.answers.find((a) => a.id === fact.proposed).label]);
  const pressed = specTree({ view: viewOf(record), mode: 'facts', picks: { audience: other.id } }).background.lines[0];
  assert.deepEqual([pressed.state, pressed.text], ['open', other.label]);
  const asked = specTree({ view: viewOf({ ...record, facts: { audience: { state: 'asked', answer: other.id } } }), mode: 'facts' }).background.lines[0];
  assert.deepEqual([asked.state, asked.text], ['asked', other.label]);
});

test('each decision is a scenario with its When, grouped under a Given, and no Then until it is chosen', () => {
  const record = fresh();
  const tree = specTree({ view: viewOf(record), mode: 'decision', decisionId: 'frequency' });
  const path = R.path(record);
  assert.deepEqual(tree.items.filter((x) => x.type === 'scenario').map((x) => x.id), path.map((d) => d.id));
  assert.equal(tree.items[0].type, 'given');
  assert.equal(tree.items[0].text, R.given(record, path[0]));
  const first = scenario(tree, 'frequency');
  assert.deepEqual([first.when, first.then, first.done, first.cur], [path[0].when, null, false, true]);
  assert.deepEqual([tree.decided, tree.total], [0, path.length]);
});

test('selecting an option shows its Then as tentative, and choosing it makes the scenario done', () => {
  const record = fresh();
  const option = R.allDecisions(record).find((d) => d.id === 'frequency').options[1];
  const picked = scenario(specTree({ view: viewOf(record), ...on('frequency', option.id) }), 'frequency');
  assert.deepEqual([picked.then, picked.tentative, picked.done], [option.then, true, false]);
  const chosen = { ...record, choices: { frequency: { option: option.id } } };
  const tree = specTree({ view: viewOf(chosen), ...on('avoid-logging') });
  const line = scenario(tree, 'frequency');
  assert.deepEqual([line.then, line.tentative, line.done, line.cur], [option.then, false, true, false]);
  assert.equal(tree.decided, 1);
  const other = R.allDecisions(record).find((d) => d.id === 'frequency').options[2];
  assert.equal(specTree({ view: viewOf(chosen), ...on('frequency', other.id) }).decided, 1, 'trying another option takes nothing back');
});

test('selecting an option previews the decisions it adds or drops, before it is confirmed', () => {
  const record = fresh();
  const list = record.stage.decisions.decisions;
  list[0].options[0].effects = [{ t: 'drops', d: 'history', why: 'Nothing to look back at.' }];
  list[0].options[1].effects = [{ t: 'adds', d: 'missed-day' }];
  const base = specTree({ view: viewOf(record), ...on('frequency') });
  assert.ok(scenario(base, 'history'));
  assert.equal(scenario(base, 'missed-day'), undefined);
  const dropped = specTree({ view: viewOf(record), ...on('frequency', list[0].options[0].id) });
  assert.equal(scenario(dropped, 'history'), undefined);
  const added = specTree({ view: viewOf(record), ...on('frequency', list[0].options[1].id) });
  assert.ok(scenario(added, 'missed-day').tags.includes('new'));
  assert.equal(scenario(added, 'missed-day').open, false, 'a decision that is only previewed cannot be opened');
});

test('a choice that changes an actor rewrites the Given in place, under the same key', () => {
  const record = fresh();
  // words the confirmed facts do not already rewrite
  record.stage.decisions.decisions[0].options[1].effects = [{ t: 'given', from: 'adding', to: 'planning' }];
  const a = specTree({ view: viewOf(record), ...on('frequency') });
  const b = specTree({ view: viewOf(record), ...on('frequency', record.stage.decisions.decisions[0].options[1].id) });
  assert.equal(a.items[0].key, b.items[0].key);
  assert.notEqual(a.items[0].text, b.items[0].text);
  assert.deepEqual(rewritten(a, b), [a.items[0].key]);
  assert.deepEqual(rewritten(a, a), []);
});

test('only a confirmed Then lands, not one being tried on', () => {
  const record = fresh();
  const option = record.stage.decisions.decisions[0].options[0];
  const before = specTree({ view: viewOf(record), ...on('frequency') });
  const trying = specTree({ view: viewOf(record), ...on('frequency', option.id) });
  const chosen = specTree({ view: viewOf({ ...record, choices: { frequency: { option: option.id } } }), ...on('avoid-logging') });
  assert.deepEqual(landed(before, trying), []);
  assert.deepEqual(landed(trying, chosen), ['d:frequency']);
  assert.deepEqual(landed(null, chosen), [], 'nothing lands when the tree is first drawn');
});

test('a stand-in reads as what ships now, and a deferred decision says slice 2', () => {
  const record = load();
  const d = R.allDecisions(record).find((x) => x.id === 'history');
  const thin = R.thinOption(d);
  record.choices.history = { option: d.options.find((o) => o.id !== thin.id).id };
  record.thin = { history: true };
  record.slice = { 'week-boundary': 2 };
  const tree = specTree({ view: viewOf(record), mode: 'done' });
  assert.equal(scenario(tree, 'history').then, thin.then);
  assert.ok(scenario(tree, 'history').tags.includes('for now'));
  assert.ok(scenario(tree, 'week-boundary').tags.includes('slice 2'));
});

test('before the decisions are drawn there is only the Background', () => {
  const record = load();
  record.stage.decisions = null;
  record.choices = {};
  const tree = specTree({ view: viewOf(record), mode: 'facts' });
  assert.deepEqual([tree.drawn, tree.items.length, tree.total], [false, 0, 0]);
  assert.equal(tree.background.lines.length, 4);
});

test('the Platforms line of the Background names the devices this feature ships to', () => {
  const record = load();
  const plain = specTree({ view: viewOf(record), mode: 'facts', factId: 'audience' }).background.lines.find((l) => l.id === 'platforms');
  const fact = R.allFacts(record).find((f) => f.id === 'platforms');
  assert.equal(plain.text, fact.answers.find((a) => a.id === record.facts.platforms.answer).label, 'without devices, the answer as written');
  const chosen = specTree({ view: { ...viewOf(record), devices: ['Web browser'] }, mode: 'facts', factId: 'audience' });
  assert.equal(chosen.background.lines.find((l) => l.id === 'platforms').text, 'Web browser');
});
