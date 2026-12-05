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

test('computeOutcomes fills review wait, merged spend and bug causes from matching source records only (PL-028)', () => {
  const shipped = structuredClone(baseRecord);
  shipped.id = 'plate-calc';
  shipped.title = 'Plate calculator';
  shipped.runs = [{ stage: 'build', cost_usd: 12.4 }, { stage: 'fix', cost_usd: 3 }];
  const handed = R.handOff(shipped, pm, project);
  const local = structuredClone(baseRecord);
  local.id = 'rest-timer';
  local.title = 'Rest timer';
  const bare = R.handOff(Object.assign(structuredClone(baseRecord), { id: 'goal-view', title: 'Goal view' }), pm, project);

  const evidence = {
    github: {
      state: 'ok',
      note: 'Read from GitHub through gh',
      pulls: [
        { number: 7, title: 'Plate calculator', headRefName: 'feature/plate-calc', body: '', createdAt: '2026-12-01T09:00:00Z', mergedAt: '2026-12-03T21:00:00Z', url: 'https://github.com/o/r/pull/7' },
        { number: 9, title: 'Unrelated plate-calculator-v2 work', headRefName: 'other', body: '', createdAt: '2026-12-01T09:00:00Z', mergedAt: '2026-12-04T09:00:00Z', url: 'https://github.com/o/r/pull/9' },
      ],
      issues: [
        { number: 11, title: 'Empty state crash', body: 'Found in plate-calc', labels: [{ name: 'bug' }, { name: 'cause: spec-gap' }] },
        { number: 12, title: 'Wrong rounding', body: 'Slice plate-calc', labels: [{ name: 'build-missed' }] },
        { number: 13, title: 'Typo', body: 'plate-calc', labels: [{ name: 'bug' }] },
        { number: 14, title: 'Question about plate-calc', body: '', labels: [{ name: 'question' }] },
      ],
    },
    merges: [{ sha: 'abcdef1234567', at: '2026-12-02T10:00:00Z', message: 'Merge branch rest-timer' }],
  };

  const out = computeOutcomes({
    projectId: 'p1', projectName: 'Habit tracker', settings: project, evidence,
    features: [
      { id: 'plate-calc', record: handed.record, log: [handed.log] },
      { id: 'rest-timer', record: local, log: [] },
      { id: 'goal-view', record: bare.record, log: [bare.log] },
    ],
  });
  const by = Object.fromEntries(out.slices.map((r) => [r.id, r]));

  const plate = by['plate-calc'].delivery;
  assert.equal(by['plate-calc'].shipped, true);
  assert.equal(plate.reviewWait.value, '2.5 d'); // PR #7: 60 hours open; PR #9 does not name the id as a whole word
  assert.match(plate.reviewWait.note, /PR #7 opened 2026-12-01, merged 2026-12-03/);
  assert.equal(plate.reviewWait.url, 'https://github.com/o/r/pull/7');
  assert.equal(plate.mergedSpend.value, '$15'); // 12.4 + 3 from Playout run records
  assert.match(plate.mergedSpend.note, /PR #7/);
  assert.equal(plate.bugCauses.value, '3 bugs');
  assert.deepEqual(plate.bugCauses.issues.map((i) => i.number), [11, 12, 13]);
  assert.equal(plate.bugCauses.note, 'Build missed 1 · Spec gap 1 · Cause not set 1');

  // A local merge commit is the fallback for merged, but says nothing about review wait or spend it lacks.
  const rest = by['rest-timer'];
  assert.equal(rest.shipped, true);
  assert.equal(rest.delivery.reviewWait.value, null);
  assert.equal(rest.delivery.mergedSpend.value, null);
  assert.match(rest.delivery.mergedSpend.note, /No run costs recorded, merged in commit abcdef1/);

  // Handed off with no matching records: every measure unavailable, with the reason.
  const goal = by['goal-view'].delivery;
  assert.equal(by['goal-view'].shipped, true);
  assert.deepEqual([goal.reviewWait.value, goal.mergedSpend.value, goal.bugCauses.value], [null, null, null]);
  assert.match(goal.bugCauses.note, /No closed bug issue names goal-view/);

  assert.equal(out.integrations.tracker, true);
  assert.deepEqual(out.bugs.map((b) => b.before + b.after), [1, 1, 0]);
});

test('computeOutcomes keeps every measure unavailable when gh cannot read GitHub', () => {
  const handed = R.handOff(structuredClone(baseRecord), pm, project);
  const out = computeOutcomes({
    projectId: 'p1', projectName: 'Habit tracker', settings: project,
    evidence: { github: { state: 'signed-out', note: 'The gh command is not signed in to GitHub' }, merges: [] },
    features: [{ id: baseRecord.id, record: handed.record, log: [handed.log] }],
  });
  const d = out.slices[0].delivery;
  assert.deepEqual([d.reviewWait.value, d.mergedSpend.value, d.bugCauses.value], [null, null, null]);
  assert.equal(d.reviewWait.note, 'The gh command is not signed in to GitHub');
  assert.equal(d.bugCauses.note, 'The gh command is not signed in to GitHub');
  assert.equal(d.mergedSpend.note, `The gh command is not signed in to GitHub, and no merge commit names ${baseRecord.id}`);
  assert.equal(out.integrations.tracker, false);
  assert.equal(out.bugs.every((b) => b.before === null), true);
});

test('computeOutcomes scopes delivery to the current round and matches Playout build commits first (PL-028)', () => {
  // Round 2 of plate-calc started 2026-12-10: round 1's runs, pull request and bug belong to slice 1.
  const record = Object.assign(structuredClone(baseRecord), { id: 'plate-calc', title: 'Plate calculator' });
  record.pastSlices = [{ n: 1, built: [], started: { by: 'Maya', seat: 'product', at: '2026-12-10T00:00:00Z' } }];
  record.runs = [{ stage: 'build', at: '2026-12-05T00:00:00Z', cost_usd: 40 }, { stage: 'build', at: '2026-12-11T00:00:00Z', cost_usd: 6 }];
  record.buildCommits = [{ sha: 'aaaaaaa', at: '2026-12-05T00:00:00Z' }, { sha: 'bbbbbbb', branch: 'work', at: '2026-12-11T00:00:00Z' }];
  const other = Object.assign(structuredClone(baseRecord), { id: 'rest-timer', title: 'Rest timer' });
  const pr = (number, extra) => ({ number, title: '', body: '', headRefName: 'x', url: `https://github.com/o/r/pull/${number}`, commits: [], ...extra });
  const evidence = {
    github: {
      state: 'ok', note: 'Read from GitHub through gh', limit: 200, capped: ['issues'],
      pulls: [
        pr(1, { title: 'plate-calc slice 1', createdAt: '2026-12-04T00:00:00Z', mergedAt: '2026-12-06T00:00:00Z', commits: [{ oid: 'aaaaaaa111' }] }),
        pr(2, { title: 'Tidy up', createdAt: '2026-12-11T00:00:00Z', mergedAt: '2026-12-11T12:00:00Z', commits: [{ oid: 'bbbbbbb222' }] }),
        pr(3, { title: 'plate-calc docs', createdAt: '2026-12-11T00:00:00Z', mergedAt: '2026-12-12T00:00:00Z' }),
      ],
      issues: [
        { number: 20, title: 'Old plate-calc bug', body: '', labels: [{ name: 'spec-gap' }], createdAt: '2026-12-07T00:00:00Z', closedAt: '2026-12-08T00:00:00Z' },
        { number: 21, title: 'New plate-calc bug, also rest-timer', body: '', labels: [{ name: 'wrong-decision' }], createdAt: '2026-12-11T00:00:00Z', closedAt: '2026-12-12T00:00:00Z' },
      ],
    },
    merges: [],
  };
  const out = computeOutcomes({
    projectId: 'p1', projectName: 'Habit tracker', settings: project, evidence,
    features: [{ id: 'plate-calc', record, log: [] }, { id: 'rest-timer', record: other, log: [] }],
  });
  const plate = out.slices.find((r) => r.id === 'plate-calc');
  assert.equal(plate.sliceLabel, '2 of 2');
  const d = plate.delivery;
  // PR #2 holds this round's build commit, so it wins over PR #3, which only names the id.
  assert.equal(d.reviewWait.value, '12 h');
  assert.match(d.reviewWait.note, /^PR #2 /);
  assert.equal(d.mergedSpend.value, '$6.00'); // only the round 2 run
  assert.equal(d.mergedSpend.note, 'Playout run records this round, merged in PR #2');
  assert.deepEqual(d.bugCauses.issues, [{ number: 21, cause: 'wrong-decision' }]);

  // The other slice has no pull request: the note says only the latest issues were read.
  const rest = out.slices.find((r) => r.id === 'rest-timer').delivery;
  assert.equal(rest.reviewWait.value, null);
  assert.equal(rest.bugCauses.value, '1 bug');

  // Issue 21 names both slices but counts once in the project table.
  assert.deepEqual(out.bugs.map((b) => b.before + b.after), [0, 0, 1]);
});

test('computeOutcomes: a merge from an earlier round does not ship the current slice', () => {
  const record = Object.assign(structuredClone(baseRecord), { id: 'plate-calc' });
  record.pastSlices = [{ n: 1, built: [], started: { at: '2026-12-10T00:00:00Z' } }];
  const out = computeOutcomes({
    projectId: 'p1', projectName: 'Habit tracker', settings: project,
    evidence: {
      github: { state: 'ok', note: 'Read', limit: 200, capped: ['pull requests'], issues: [],
        pulls: [{ number: 1, title: 'plate-calc', createdAt: '2026-12-01T00:00:00Z', mergedAt: '2026-12-02T00:00:00Z' }] },
      merges: [{ sha: 'cccccccdddd', at: '2026-12-03T00:00:00Z', message: 'Merge plate-calc' }],
    },
    features: [{ id: 'plate-calc', record, log: [] }],
  });
  const d = out.slices[0].delivery;
  assert.equal(d.merged, false);
  assert.equal(out.slices[0].shipped, false);
  assert.equal(d.mergedSpend.note, 'No pull request merged this round names plate-calc (only the latest 200 pull requests were read), nor does a merge commit');
});
