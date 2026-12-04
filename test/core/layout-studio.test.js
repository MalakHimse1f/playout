import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { componentFor, customLayout } from '../../src/core/layout-studio.js';
import { editLayout, layoutConfiguration, readyCheck, specVersion } from '../../src/core/record.js';
import { renderBrief, renderOrder, renderSpec } from '../../src/core/render.js';
import { resolveWire } from '../../src/core/wire.js';
import { wireForPose } from '../../src/web/js/layout/poses.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/habit-${name}.json`, import.meta.url)));
const project = load('project');
const who = { by: 'Mira', seat: 'product', at: '2026-12-03T00:00:00Z' };
const request = { kind: 'width', screen: 'today', part: 'week-strip', scope: 'all', target: 'iphone', state: 'portrait', value: '1/2' };
const edit = (record, change) => editLayout(record, change, who, project).record;
const screen = (layout) => layout.screens.find((item) => item.id === 'today');
const width = (layout, target, state) => {
  const wire = wireForPose(layout, screen(layout), target, state).raw;
  const nodes = [wire.body, ...(wire.panes ?? []).map((pane) => pane.body)].flat();
  return nodes.find((node) => node?.id === 'week-strip')?.studioWidth;
};

test('shared layouts can be changed, pinned, overridden in a pose, reset, and undone', () => {
  const base = load('record');
  const change = editLayout(base, request, who, project);
  assert.equal(base.stage.layout.studio, undefined);
  assert.equal(change.log.op, 'editLayout');
  assert.equal(change.record.stage.layout.studio.edits[0].by, who.by);
  assert.equal(width(change.record.stage.layout, 'iphone', 'portrait'), '1/2');
  assert.equal(width(change.record.stage.layout, 'duo', 'closed'), '1/2');
  const custom = edit(change.record, { kind: 'pin', screen: 'today', scope: 'device', target: 'duo', state: 'closed' });
  assert.equal(customLayout(custom.stage.layout, 'today', 'duo', 'closed'), true);
  assert.equal(width(custom.stage.layout, 'duo', 'closed'), undefined);
  const pose = edit(custom, { ...request, scope: 'pose', state: 'landscape', value: '2/3' });
  assert.equal(width(pose.stage.layout, 'iphone', 'portrait'), '1/2');
  assert.equal(width(pose.stage.layout, 'iphone', 'landscape'), '2/3');
  const reset = edit(pose, { kind: 'reset' });
  assert.equal(width(reset.stage.layout, 'iphone', 'portrait'), undefined);
  assert.equal(width(edit(reset, { kind: 'undo' }).stage.layout, 'iphone', 'landscape'), '2/3');
  assert.notEqual(specVersion(base), specVersion(pose));
});

test('arrangements preserve same_as drawings and are part of the spec and work orders', () => {
  const base = load('record');
  const layout = base.stage.layout;
  const entry = screen(layout);
  const portrait = entry.states.find(({ target }) => target === 'iphone').screen;
  const donor = { t: 'stat', id: 'morning-total', label: 'Morning total', value: '2' };
  portrait.body.push(donor);
  const state = entry.states.find((item) => item.target === 'duo' && item.state === 'closed');
  delete state.screen;
  state.same_as = 'iphone/portrait';
  const next = edit(base, { kind: 'move', screen: 'today', part: 'week-strip', value: donor.id, side: 'after', scope: 'device', target: 'duo', state: 'closed' });
  const updated = next.stage.layout;
  const drawn = resolveWire(screen(updated), 'duo', 'closed', updated);
  assert.equal(drawn.body[drawn.body.findIndex((node) => node.id === 'week-strip') - 1].id, donor.id);
  assert.equal(resolveWire(screen(updated), 'iphone', 'portrait', updated).body[0].id, 'week-strip');
  assert.match(renderSpec(next, project), /## Layout adjustments[\s\S]*Mira/);
  assert.match(renderBrief(next, project), /## Layout adjustments[\s\S]*Mira/);
  const order = next.stage.plan.orders.find((item) => item.screens.includes('today'));
  // The agent gets the adjustment, not who made it.
  const forAgent = renderOrder(next, project, order.id, { forAgent: true });
  assert.match(forAgent, /## Layout adjustments\n\n- Today: /);
  assert.doesNotMatch(forAgent, /Mira/);
});

test('an open measured issue blocks readiness and a feature component takes precedence', () => {
  const base = load('record');
  const part = 'week-strip';
  const team = { id: 'team/week', name: 'TeamWeek', builtWith: 'Atlas.Week', approved: true };
  const app = { id: 'app/week', name: 'AppWeek', builtWith: 'AppWeek' };
  const next = edit(base, { kind: 'component', platform: 'ios', part, value: team });
  next.stage.layout.studio.check = { states: 11, issues: [{ screen: 'today', part, target: 'iphone', state: 'portrait', detail: '5 pt cut off' }] };
  const line = readyCheck(next, project).find(({ id }) => id === 'layout');
  assert.equal(line.pass, false);
  assert.match(line.detail, /1 layout issue found by measuring the drawings/);
  const saved = { ...next.stage.layout, appComponents: { [`ios/${part}`]: app } };
  assert.equal(componentFor(saved, { id: part }, 'ios').name, team.name);
  assert.doesNotMatch(renderBrief(next, { ...project, layoutComponents: saved.appComponents }), /TeamWeek|Atlas.Week/, 'a person no longer picks components, so an old pick is not written');
  const removed = edit(next, { kind: 'component', platform: 'ios', part, value: null });
  assert.equal(componentFor({ ...removed.stage.layout, appComponents: saved.appComponents }, { id: part }, 'ios').name, app.name);
  removed.stage.layout.studio.check = { states: 11, issues: [], configuration: layoutConfiguration(removed, project) };
  assert.match(readyCheck(removed, { ...project, layoutComponents: saved.appComponents }).find(({ id }) => id === 'layout').detail, /current project settings/);
});
