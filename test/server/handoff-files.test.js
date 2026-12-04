import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { exportOutputs, runPipeline } from '../../src/server/pipeline.js';
import { folders } from '../../src/server/review.js';
import { makeFeature } from './helpers.js';

test('a copy redraws the screens only when what they are drawn from changed', async (t) => {
  const feature = await makeFeature(t);
  assert.equal((await runPipeline(feature.ctx, { auto: true })).ok, true);
  const drawn = () => feature.sheets.calls.filter((c) => c === 'renderWires').length;
  const before = drawn();
  await exportOutputs(feature.open(), { pictures: 'stale' });
  assert.equal(drawn(), before, 'the pictures there are current');
  assert.ok(fs.existsSync(path.join(folders(feature.ctx).out, 'orders')), 'the orders are written each time');

  fs.rmSync(path.join(folders(feature.ctx).feature, 'wires.key'));
  await exportOutputs(feature.open(), { pictures: 'stale' });
  assert.equal(drawn(), before + 1, 'drawn again when it cannot tell');
  await exportOutputs(feature.open(), { pictures: 'stale' });
  assert.equal(drawn(), before + 1);
  await exportOutputs(feature.open());
  assert.equal(drawn(), before + 2, 'an export draws every time');
});
