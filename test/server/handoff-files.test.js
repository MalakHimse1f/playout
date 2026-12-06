import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { exportOutputs, rebuildOutputs, runPipeline } from '../../src/server/pipeline.js';
import { loadCore } from '../../src/server/prompt.js';
import { drawPictures, folders, runChecks, wirePictures } from '../../src/server/review.js';
import { readRecord } from '../../src/server/store.js';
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

/** A feature drawn once, then its two screens edited as a Layout change does. */
async function edited(t) {
  const feature = await makeFeature(t);
  assert.equal((await runPipeline(feature.ctx, { auto: true })).ok, true);
  const record = readRecord(feature.dir, feature.id);
  for (const screen of record.stage.layout.screens) screen.states[0].screen.nav = { title: `${screen.name}, edited` };
  fs.writeFileSync(path.join(folders(feature.ctx).feature, 'record.json'), JSON.stringify(record));
  return feature;
}
const both = ['habit-form__iphone__portrait.png', 'history__iphone__portrait.png'];
const order = (feature, id) => fs.readFileSync(path.join(folders(feature.ctx).out, 'orders', `${id}.md`), 'utf8');

test('a review redraws every picture and they are current after it', async (t) => {
  const feature = await edited(t);
  assert.deepEqual([...wirePictures(feature.open()).drawn], [], 'the edit made them older than the layout');
  assert.equal((await drawPictures(feature.open(), { compare: true })).ok, true);
  assert.deepEqual([...wirePictures(feature.open()).drawn].sort(), both);
});

test('a copy keeps as current the pictures a failed export did render', async (t) => {
  const feature = await edited(t);
  const draw = feature.sheets.renderWires;
  feature.sheets.renderWires = async (shape, opts) => (await draw(shape, opts)).map((d) => {
    if (d.screen !== 'history') return d;
    fs.rmSync(d.file);
    return { ...d, ok: false, error: 'the browser closed' };
  });
  await exportOutputs(feature.open());
  assert.deepEqual([...wirePictures(feature.open()).drawn], ['habit-form__iphone__portrait.png']);
  feature.sheets.renderWires = draw;
  await exportOutputs(feature.open(), { pictures: 'stale', screens: ['history'] });
  assert.deepEqual([...wirePictures(feature.open()).drawn].sort(), both);
  assert.match(order(feature, 'form'), /New habit: route `[^`]+`, in iphone\/portrait\n/, 'the form order links its drawing');
});

test('a contact sheet a copy removed is drawn again by the next rebuild', async (t) => {
  const feature = await makeFeature(t);
  assert.equal((await runPipeline(feature.ctx, { auto: true })).ok, true);
  const { wires } = folders(feature.ctx);
  const sheet = path.join(wires, 'sheet-iphone-portrait.png');
  assert.ok(fs.existsSync(sheet));
  fs.writeFileSync(path.join(wires, 'history__iphone__portrait.png'), 'edited by hand');
  await exportOutputs(feature.open(), { pictures: 'stale', screens: ['history'] });
  assert.equal(fs.existsSync(sheet), false, 'the sheet showed the picture as it was');
  assert.notEqual(fs.readFileSync(path.join(wires, 'history__iphone__portrait.png'), 'utf8'), 'edited by hand');
  await rebuildOutputs(feature.dir, feature.deps);
  assert.ok(fs.existsSync(sheet), 'drawn again');
});

/** The review's renderer with the history picture failing while `failing()` says so. */
function historyFails(feature, failing) {
  const draw = feature.sheets.renderWires;
  feature.sheets.renderWires = async (shape, opts) => (await draw(shape, opts)).map((d) => {
    if (d.screen !== 'history' || !failing()) return d;
    fs.rmSync(d.file);
    return { ...d, ok: false, error: 'the browser closed' };
  });
}
const historyLinked = /History: route `[^`]+`, in iphone\/portrait\n/;

test('a review redraw writes the exported orders again: a failed picture is missing, a recovered one linked (PL-064)', async (t) => {
  const feature = await makeFeature(t, { over: { review: { agent: false, rounds: 0 } } });
  assert.equal((await runPipeline(feature.ctx, { auto: true })).ok, true);
  assert.match(order(feature, 'history'), historyLinked);
  let failing = true;
  historyFails(feature, () => failing);

  await runChecks(feature.open());
  assert.doesNotMatch(order(feature, 'history'), historyLinked, 'the failed picture is not linked');
  assert.match(order(feature, 'history'), /drawing missing.*it did not render/);

  failing = false;
  await runChecks(feature.open());
  assert.match(order(feature, 'history'), historyLinked, 'the recovered picture is linked');
  assert.doesNotMatch(order(feature, 'history'), /drawing missing/);
});

test('a review redraw writes no order the person never exported (PL-064)', async (t) => {
  const feature = await makeFeature(t, { over: { review: { agent: false, rounds: 0 } } });
  assert.equal((await runPipeline(feature.ctx, { auto: true })).ok, true);
  const orders = path.join(folders(feature.ctx).out, 'orders');
  fs.rmSync(path.join(orders, 'streak.md'));
  historyFails(feature, () => true);
  await runChecks(feature.open());
  assert.deepEqual(fs.readdirSync(orders).sort(), ['form.md', 'history.md']);
  assert.match(order(feature, 'history'), /drawing missing/);
});

test('a review whose orders cannot be written again saves its results and says so (PL-115)', async (t) => {
  const feature = await makeFeature(t, { over: { review: { agent: false, rounds: 0 } } });
  assert.equal((await runPipeline(feature.ctx, { auto: true })).ok, true);
  const orders = path.join(folders(feature.ctx).out, 'orders');
  historyFails(feature, () => true); // the history order changes, so it is written again
  const review = path.join(folders(feature.ctx).local, 'review.json');
  fs.rmSync(review, { force: true });
  // A folder where the order file should be: no system can write it (PL-169: chmod does nothing on Windows).
  fs.rmSync(path.join(orders, 'history.md'));
  fs.mkdirSync(path.join(orders, 'history.md'));
  const form = order(feature, 'form');
  await runChecks(feature.open());
  assert.ok(fs.existsSync(review), 'the results are saved');
  const saved = JSON.parse(fs.readFileSync(review, 'utf8'));
  assert.equal(saved.orders.ok, false);
  assert.deepEqual(saved.orders.files, ['history.md'], 'the results say which file');
  assert.equal(saved.orders.why, 'a folder has the name the file needs', 'and why, in plain words (PL-169)');
  assert.doesNotMatch(JSON.stringify(saved.orders), /EISDIR|EPERM|rename|[\\/]orders[\\/]|\.tmp/, 'no system message or path');
  assert.equal(order(feature, 'form'), form, 'the other orders are still written');
  const note = feature.events.find((e) => e.type === 'note' && /history\.md was not written again: /.test(e.text));
  assert.ok(note, 'the note says it');
  assert.doesNotMatch(note.text, /EISDIR|EPERM|[\\/]orders[\\/]/, 'the note too, in plain words');

  fs.rmSync(path.join(orders, 'history.md'), { recursive: true });
  fs.writeFileSync(path.join(orders, 'history.md'), 'as an earlier export wrote it\n');
  await runChecks(feature.open());
  assert.equal(JSON.parse(fs.readFileSync(review, 'utf8')).orders, undefined, 'written again: no warning kept');
});

test('a bug rendering an order still fails the review (PL-115)', async (t) => {
  const feature = await makeFeature(t, { over: { review: { agent: false, rounds: 0 } } });
  assert.equal((await runPipeline(feature.ctx, { auto: true })).ok, true);
  const core = { ...(await loadCore()), renderOrder: () => { throw new TypeError('order is undefined'); } };
  await assert.rejects(runChecks(feature.open({ deps: { ...feature.deps, core } })), /order is undefined/);
});
