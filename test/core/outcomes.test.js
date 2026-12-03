// Outcomes computation (SPEC.md 7.7, 7.9, 12.1).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { BUG_CAUSES, computeOutcomes, formatSpend, median, shortAmount } from '../../src/core/outcomes.js';
import * as R from '../../src/core/record.js';

const project = JSON.parse(readFileSync(new URL('./fixtures/habit-project.json', import.meta.url)));
const baseRecord = JSON.parse(readFileSync(new URL('./fixtures/habit-record.json', import.meta.url)));
const pm = { by: 'Maya', seat: 'product', at: '2026-12-03T12:00:00Z' };
const eng = { by: 'Dev', seat: 'engineering', at: '2026-12-03T12:30:00Z' };

test('median, shortAmount, and formatSpend format numbers cleanly', () => {
  assert.equal(median([]), null);
  assert.equal(median([3, 9, 6]), 6);
  assert.equal(median([3, 9, 6, 7]), 6.5);
  assert.equal(shortAmount(6.5, 'days'), '6.5 d');
  assert.equal(shortAmount(4, 'points'), '4 pts');
  assert.equal(formatSpend(0), null);
  assert.equal(formatSpend(3.5), '$3.50');
  assert.equal(formatSpend(61.4), '$61');
});

test('computeOutcomes summarizes an empty project honestly without fake figures', () => {
  const out = computeOutcomes({ projectId: 'p1', projectName: 'Habit tracker', settings: project, features: [] });
  assert.equal(out.tiles.length, 4);
  assert.equal(out.tiles[0].value, '0');
  assert.equal(out.tiles[1].value, '–');
  assert.equal(out.tiles[2].value, '–');
  assert.equal(out.chart.bars.length, 0);
  assert.equal(out.slices.length, 0);
  assert.equal(out.bugs.length, BUG_CAUSES.length);
  assert.equal(out.integrations.tracker, false);
});

test('computeOutcomes tracks handed-off, accepted, sent-back, exception, and pending slices', () => {
  // Feature 1: handed off and accepted first time with recorded run spend.
  const f1Base = structuredClone(baseRecord);
  f1Base.id = 'f1';
  f1Base.title = 'Plate calculator';
  f1Base.runs = [{ stage: 'decisions', cost_usd: 1.85 }, { stage: 'layout', cost_usd: 2.15 }];
  const h1 = R.handOff(f1Base, pm, project);
  const a1 = R.accept(h1.record, eng);

  // Feature 2: granted an exception, handed off, sent back once, handed off again, accepted.
  const f2Base = structuredClone(baseRecord);
  f2Base.id = 'f2';
  f2Base.title = 'Program builder';
  const ex2 = R.grantException(f2Base, 'Migration cannot be split safely', eng, project);
  const h2a = R.handOff(ex2.record, { ...pm, at: '2026-12-03T13:00:00Z' }, project);
  const ret2 = R.returnForRevision(h2a.record, h2a.record.handoff.version, 'Clarify empty state', { ...eng, at: '2026-12-03T13:15:00Z' });
  const h2b = R.handOff(ret2.record, { ...pm, at: '2026-12-03T14:00:00Z' }, project);
  const a2 = R.accept(h2b.record, { ...eng, at: '2026-12-03T14:30:00Z' });

  // Feature 3: decided, not yet handed off.
  const f3Base = structuredClone(baseRecord);
  f3Base.id = 'f3';
  f3Base.title = 'Analysis view';

  const out = computeOutcomes({
    projectId: 'p1',
    projectName: 'Habit tracker',
    settings: project,
    features: [
      { id: 'f1', record: a1.record, log: [h1.log, a1.log] },
      { id: 'f2', record: a2.record, log: [ex2.log, h2a.log, ret2.log, h2b.log, a2.log] },
      { id: 'f3', record: f3Base, log: [] },
    ],
  });

  assert.equal(out.tiles[0].value, '2'); // 2 slices handed off
  assert.equal(out.tiles[2].value, '1 of 2'); // 1 accepted first time, 1 sent back
  assert.equal(out.tiles[3].value, '$4.00'); // recorded run spend on f1
  assert.equal(out.chart.bars.length, 3);
  assert.equal(out.chart.bars.at(-1).id, 'f3');
  assert.equal(out.chart.bars.at(-1).handedOff, false);
  assert.equal(out.exceptions.length, 1);
  assert.equal(out.exceptions[0].by, 'Dev');
  assert.equal(out.sendBacks.length, 1);
  assert.equal(out.sendBacks[0].why, 'Clarify empty state');
  assert.equal(out.bugs.every((b) => b.before === null && b.after === null), true);
});
