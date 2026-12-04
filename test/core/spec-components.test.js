// People no longer pick components (the library is the agents' tool), so an old pick is not written anywhere.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { platformOf } from '../../src/core/layout-studio.js';
import { renderOrder, renderSpec } from '../../src/core/render.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));

test('an old component pick is not written into the spec or a work order', () => {
  const record = load('habit-record');
  const layout = record.stage.layout;
  const part = layout.parts[0];
  const platform = platformOf(layout.screens[0].states[0].target);
  assert.ok(platform, 'the fixture draws for a platform');
  const pick = { approved: true, name: 'Old picked control', builtWith: 'OldPickedView', by: 'Lane' };
  layout.studio = { ...layout.studio, components: { [`${platform}/${part.id}`]: pick } };
  const project = { ...load('habit-project'), layoutComponents: { [`${platform}/${part.id}`]: pick } };
  const order = record.stage.plan.orders.find((o) => o.parts.includes(part.id)) ?? record.stage.plan.orders[0];
  for (const out of [renderSpec(record, project), renderOrder(record, project, order.id), renderOrder(record, project, order.id, { forAgent: true })]) {
    assert.doesNotMatch(out, /Component preferences/);
    assert.doesNotMatch(out, /Old picked control|OldPickedView/);
  }
});
