import assert from 'node:assert/strict';
import test from 'node:test';
import { branchBoard } from '../../src/core/branches.js';
import { addVersion, back, comment, newRecord, settle, totals } from '../../src/core/record.js';

const product = { by: 'Sam', seat: 'product', at: '2026-12-03' };
const engineering = { ...product, by: 'Ali', seat: 'engineering' };
const option = (id, n, props = {}) => ({ id, name: id, cost: { n, lo: n, hi: n }, flags: [], effects: [], ...props });
const decision = (id, options, props = {}) => ({ id, title: id, given: `A reader is looking at ${id}`, options, ...props });
const settings = { allowance: { n: 8 }, playbook: { inflight: 2 } };

function fixture() {
  const { record } = newRecord({ id: 'analysis', title: 'Analysis', brief: 'Show a trend.' });
  record.stage.decisions = { settled: [], decisions: [
    decision('entry', [option('simple', 2, { thin: true }), option('full', 4, { builds_on: 'simple' })]),
    decision('trend', [option('tiles', 3), option('line', 1, { thin: true })]),
    decision('detail', [option('list', 2)]),
    decision('export', [option('export', 3)], { needs: [{ ref: 'entry', is: 'full' }] }),
    decision('help', [option('inline', 1)]),
  ] };
  record.choices = {
    entry: { option: 'simple' }, trend: { option: 'tiles' }, detail: { option: 'list' }, help: { option: 'inline' },
  };
  record.stage.plan = { orders: [
    { id: 'first', scenario: 'entry', est: 2, waits: [], touches: ['app/view.js'], owner: 'agent' },
    { id: 'details', scenario: 'detail', est: 2, waits: [], touches: ['app/view.js'], owner: 'agent' },
    { id: 'trend', scenario: 'trend', est: 3, waits: ['first'], touches: ['app/chart.js'], owner: 'agent' },
  ], notes: ['Help is covered by the platform.'] };
  return record;
}

function propose(record, version, who = product) {
  record = comment(record, { on: { kind: 'decision', ref: version.decision }, kind: 'scope', text: version.name }, who).record;
  const id = record.comments.at(-1).id;
  return addVersion(record, id, { ...version, why: 'Cheaper to maintain.' }, who).record;
}

const full = { name: 'Full entry', kind: 'other-option', decision: 'entry', pick: 'full' };
const later = { name: 'Trend in slice 2', kind: 'cut', decision: 'trend', slice: 2 };

test('main and each open version have separate forecasts using the project allowance and schedule', () => {
  const record = propose(propose(fixture(), full), later, engineering);
  const saved = structuredClone(record);
  const { main, rows, versions } = branchBoard(record, settings);
  assert.deepEqual(rows.map((d) => d.id), ['entry', 'trend', 'detail', 'export', 'help']);
  assert.deepEqual(main.stats, { slice1: 8, slice2: 0, allowance: 8, unit: 'days', over: 0, settled: 0, orders: 3, duration: 5 });
  assert.deepEqual(versions.map((c) => c.version.name), ['Trend in slice 2', 'Full entry']);
  assert.equal(versions[0].version.id, versions[1].version.id);
  assert.notEqual(versions[0].key, versions[1].key);
  assert.deepEqual(versions.map((c) => [c.stats.slice1, c.stats.slice2, c.stats.over, c.stats.orders, c.stats.duration]),
    [[5, 3, 0, 2, 4], [10, 0, 2, 3, 7]]);
  assert.equal(versions[0].changes.get('trend'), 'slice');
  assert.equal(versions[1].changes.get('entry'), 'choice');
  assert.equal(versions[1].changes.get('export'), 'added');
  assert.equal(versions[1].steps.get('export').option, null);
  assert.equal(versions[1].changes.get('help'), null);
  assert.deepEqual(record, saved);
});

test('new options show downstream effects and match the settled record', () => {
  let record = fixture();
  const newOption = option('filters', 5, { effects: [
    { t: 'rules_out', d: 'trend', o: 'tiles', why: 'Tiles cannot show the filters.' },
    { t: 'drops', d: 'help', why: 'The filter explains itself.' },
    { t: 'given', from: 'a reader', to: 'a subscriber' },
  ] });
  record = propose(record, { name: 'Filter first', kind: 'new-option', decision: 'entry', option: newOption });
  const { versions: [preview] } = branchBoard(record, settings);
  assert.equal(preview.steps.get('entry').option.id, 'filters');
  assert.equal(preview.changes.get('trend'), 'reopened');
  assert.equal(preview.changes.get('help'), 'dropped');
  assert.equal(preview.changes.get('detail'), 'given');
  assert.match(preview.steps.get('detail').given, /^A subscriber/);

  const { id } = record.comments[0];
  record = back(back(record, id, preview.version.id, product).record, id, preview.version.id, engineering).record;
  const merged = settle(record, id, engineering).record;
  const board = branchBoard(merged, settings);
  assert.equal(board.versions.length, 0);
  assert.deepEqual(board.main.stats, preview.stats);
  assert.deepEqual(board.main.steps, preview.steps);
  assert.deepEqual(totals(merged, settings), totals(preview.record, settings));
});

test('a thin version distinguishes both slices and reports when a version can no longer apply', () => {
  let record = fixture();
  record.choices.entry.option = 'full';
  record.choices.export = { option: 'export' };
  record = propose(record, { name: 'Simple first', kind: 'cut', decision: 'entry', pick: 'simple' });
  const { versions: [preview] } = branchBoard(record);
  assert.equal(preview.steps.get('entry').slice1.option, 'simple');
  assert.equal(preview.steps.get('entry').slice2.option, 'full');
  assert.equal(preview.steps.get('export').slice2.option, 'export');
  assert.equal(preview.stats.allowance, null);
  assert.equal(preview.stats.slice2, 7);

  record.choices.entry.option = 'simple';
  const unavailable = branchBoard(record).versions[0];
  assert.match(unavailable.error, /already at its thinnest/);
  assert.equal(unavailable.stats, undefined);
});

test('before a plan exists, an added scenario waits for the decision that introduces it', () => {
  const record = fixture();
  const { decisions } = record.stage.decisions;
  record.stage.decisions.decisions = [decisions[0], decisions.at(-1)];
  record.stage.decisions.decisions[0].options[0].effects.push({ t: 'adds', d: 'help' });
  delete record.stage.plan;
  const { main, versions: [preview] } = branchBoard(propose(record, full), settings);
  assert.deepEqual([main.stats.orders, main.stats.duration], [2, 3]);
  assert.deepEqual([preview.stats.orders, preview.stats.duration], [1, 4]);
});
