// PL-138: a report can name any line the order file has. The lines a report is matched against are read from the
// order file itself, so a section added to the order (such as the accepted visual direction, PL-086) can be reported
// the day it is added. A token line goes to the Visual step.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import { renderOrder } from '../../src/core/render.js';
import { correctLine, locate, openReport, orderLines, rejectReport, reportView } from '../../src/core/reports.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));
const at = '2026-12-05T09:00:00Z';
const agent = { by: 'Builder', seat: 'agent', at };
const product = { by: 'Lane', seat: 'product', at };

/** The habit fixture with an accepted visual direction, handed off and released. */
function withDirection() {
  let record = load('habit-record');
  record.stage.ground = { ...record.stage.ground, visual: 'early' };
  record = R.setVisual(record, load('visual-directions'), agent).record;
  record = R.reviewVisual(record, 'paper', 'accepted', product).record;
  record.handoff = { by: 'Lane', at, version: R.specVersion(record), accepted: { by: 'Dev', at } };
  for (const order of record.stage.plan.orders) record.orders[order.id] = { state: 'ready' };
  return record;
}

/** Every line of the order file an agent could copy: front matter, fences, headings and the report section left out. */
function printedLines(text) {
  const out = [];
  let front = false, fence = false, section = null;
  for (const [i, line] of text.split('\n').entries()) {
    if (line === '---' && (i === 0 || front)) { front = i === 0; continue; }
    if (front) continue;
    if (line.startsWith('```')) { fence = !fence; continue; }
    if (fence || !line.trim()) continue;
    if (line.startsWith('## ')) { section = line.slice(3); continue; }
    if (section === 'If a line here is wrong or cannot work') continue;
    out.push({ section, line });
  }
  return out;
}

const tokenLine = (record, prefix) => renderOrder(record, {}, 'check-in').split('\n').find((l) => l.startsWith(prefix));

test('a report about a token line of the visual direction matches that line and goes to the Visual step', () => {
  const record = withDirection();
  const line = tokenLine(record, '- Color:');
  assert.ok(line, 'the order lists the accepted direction\'s tokens');
  const found = locate(record, { order: 'check-in', line });
  assert.ok(found, 'the report is matched to a line');
  assert.equal(found.kind, 'visual');
  assert.equal(found.how, 'visual');
  assert.equal(found.label, 'Visual direction');
  assert.equal(found.text, line.slice(2));
  assert.equal(locate(record, { order: 'check-in', line: 'Radius: card 14' }).how, 'visual', 'copied without its bullet');
  assert.equal(locate(record, { order: 'check-in', line: tokenLine(record, 'Accepted direction:') }).how, 'visual');

  const report = { id: 'r1', order: 'check-in', spec: R.specVersion(record), line, happened: 'The accent fails contrast on the surface.' };
  assert.equal(reportView(record, report).at.how, 'visual');
  assert.throws(() => openReport(record, report, product), /Visual step/, 'there is no drawing or decision to comment on');
  const kept = rejectReport(record, report, 'The contrast is fine at this size.', product).record.reports.r1;
  assert.equal(kept.state, 'rejected');
  assert.equal(kept.unmatched, undefined, 'a matched report is not unmatched');
});

test('every line the order file prints can be named by a report', () => {
  const record = withDirection();
  for (const order of R.planOrders(record)) {
    const lines = printedLines(renderOrder(record, {}, order.id));
    assert.ok(lines.length > 5);
    for (const { section, line } of lines) {
      assert.ok(locate(record, { order: order.id, line }), `${order.id} · ${section ?? 'top'}: "${line}" matches no line`);
    }
  }
});

test('a report on a line corrected since matches no line, though the order quotes the old words under Changed since', () => {
  const record = withDirection();
  const old = R.planOrders(record).find((o) => o.id === 'check-in').done[0];
  const eng = { by: 'Dev', seat: 'engineering', at };
  const next = correctLine(record, { order: 'check-in', field: 'done', before: old, after: 'The row shows a check mark.', why: 'No such control.' }, eng).record;
  assert.match(renderOrder(next, {}, 'check-in'), /## Changed since you last saw it/);
  const late = { id: 'r2', order: 'check-in', spec: R.specVersion(record), line: old, happened: 'The platform has no such control.' };
  assert.equal(locate(next, late), null, 'the line is gone: it is not the Changed since line that quotes it');
  assert.equal(rejectReport(next, late, 'Already corrected.', product, { keep: true }).record.reports.r2.unmatched, true);
  const whole = renderOrder(next, {}, 'check-in').split('\n').find((l) => l.includes('now reads'));
  assert.equal(locate(next, { order: 'check-in', line: whole }).section, 'Changed since you last saw it', 'the whole Changed since line can still be named');
});

test('a line printed from a screen goes to that screen, and lines the order writes from elsewhere name their section', () => {
  const record = withDirection();
  const screen = tokenLine(record, '- Today: route');
  const found = locate(record, { order: 'check-in', line: screen });
  assert.equal(found.how, 'drawing');
  assert.equal(found.screen, 'today');
  const intro = locate(record, { order: 'check-in', line: 'Build this in Habit tracker, and nothing else.' });
  assert.equal(intro.how, 'none', 'Playout writes it from the rest of the spec');
  assert.equal(R.planOrders(record).length > 0 && orderLines(record, 'nothing').length, 0);
  const before = orderLines(record, 'check-in').filter((l) => l.kind !== 'visual' && l.kind !== 'text');
  for (const line of before) assert.ok(line.text, 'each line keeps the words a correction compares against');
  assert.equal(locate(record, { order: 'check-in', line: 'Something nobody wrote about payments' }), null);
});
