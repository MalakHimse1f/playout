// The flow map: every path through a feature, worked out from the record.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { canVisit, flowMap, flowWhyNot, stepCondition, FLOW_WAITS } from '../../src/core/flow.js';

const load = () => JSON.parse(readFileSync(new URL('./fixtures/habit-record.json', import.meta.url)));

// The habit record with a step that only the month grid needs, one a choice adds, and one a choice drops.
function branching() {
  const record = load();
  const list = record.stage.decisions.decisions;
  const like = list[4];
  const step = (id, title, more) => ({ ...structuredClone(like), id, title, must: false, needs: [], ...more });
  list.push(step('day-notes', 'Notes on a day', { needs: [{ ref: 'history', is: 'month' }] }));
  list.push(step('week-notes', 'Notes on a week', { needs: [{ ref: 'history', is: 'week' }] }));
  list.push(step('share', 'Sharing a streak'));
  list[0].options[0].effects.push({ t: 'drops', d: 'share', why: 'A count has nothing to show.' });
  for (const d of list.slice(5)) d.options.forEach((o) => { o.effects = []; });
  return record;
}
const step = (map, id) => map.steps.find((s) => s.id === id);

test('there is no map before the first screen decision', () => {
  assert.equal(flowWhyNot({ stage: {} }), FLOW_WAITS);
  const record = load();
  record.facts.audience.state = 'asked';
  assert.equal(flowWhyNot(record), FLOW_WAITS);
  assert.equal(flowWhyNot(load()), null);
});

test('steps off the path say their condition, and their wires are off', () => {
  const record = branching();
  const map = flowMap(record);
  assert.equal(step(map, 'day-notes').on, true);
  assert.equal(step(map, 'week-notes').on, false);
  assert.equal(step(map, 'week-notes').condition, 'Only when “' + record.stage.decisions.decisions[4].options.find((o) => o.id === 'week').name + '” is chosen in “' + record.stage.decisions.decisions[4].title + '”');
  assert.ok(map.wires.filter((w) => w.from === 'week-notes').every((w) => w.kind === 'off'));
  const history = map.wires.filter((w) => w.from === 'history');
  assert.deepEqual(history.map((w) => [w.option, w.to, w.kind]).sort(), [['month', 'day-notes', 'taken'], ['week', 'week-notes', 'possible']]);
  // the two alternatives share a column
  assert.deepEqual(map.columns.find((c) => c.includes('day-notes')), ['day-notes', 'week-notes']);
});

test('effects across steps are labeled arrows, live once chosen', () => {
  const record = branching();
  const map = flowMap(record);
  const cost = map.links.find((l) => l.from === 'frequency' && l.to === 'history');
  assert.equal(cost.live, true);
  assert.match(cost.text, /(trims|adds to) “/);
  const drop = map.links.find((l) => l.from === 'frequency' && l.to === 'share');
  assert.equal(drop.live, false);
  record.choices.frequency.option = 'count';
  assert.equal(step(flowMap(record), 'share').on, false);
  assert.match(stepCondition(record, 'share'), /^Left out because /);
});

test('a step opens once it is decided or everything before it is', () => {
  const record = branching();
  assert.equal(canVisit(record, 'history'), true);
  assert.equal(canVisit(record, 'week-notes'), false);
  assert.equal(canVisit(record, 'day-notes'), true);
  assert.equal(canVisit(record, 'share'), false);
  const map = flowMap(record);
  assert.deepEqual([map.done, map.decided, map.onPath], [false, 5, 7]);
});
