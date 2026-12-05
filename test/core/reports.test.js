import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import { renderBacklog, renderOrder, renderSpec } from '../../src/core/render.js';
import { asOf, correctLine, locate, openReport, parseReport, rejectReport, reportIsFor, reportView, versions } from '../../src/core/reports.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));
const project = () => load('habit-project');
const eng = { by: 'Dev', seat: 'engineering', at: '2026-12-05T09:00:00Z' };
const product = { by: 'Lane', seat: 'product', at: '2026-12-05T09:30:00Z' };
const agent = { by: 'Builder', seat: 'agent', at: '2026-12-05T08:00:00Z' };

/** The fixture, handed off and released, with two orders already built. */
function released() {
  const record = load('habit-record');
  record.handoff = { by: 'Lane', at: '2026-12-04T08:00:00Z', version: R.specVersion(record), accepted: { by: 'Dev', at: '2026-12-04T09:00:00Z' } };
  for (const order of record.stage.plan.orders) record.orders[order.id] = { state: 'ready' };
  record.orders['app-shell'] = { state: 'done' };
  record.orders['check-in'] = { state: 'done' };
  return record;
}

const checkIn = (record) => R.planOrders(record).find((o) => o.id === 'check-in');
const report = (record, more = {}) => parseReport([
  'order: check-in',
  `spec: ${R.specVersion(record)}`,
  `line: ${checkIn(record).done[0]}`,
  'happened: The platform has no way to do this.',
  'fix: Say what a person sees instead.',
  'by: Codex in the repository',
  ...Object.entries(more).map(([k, v]) => `${k}: ${v}`),
].join('\n'), '20261205-check-in-ab12.md');

test('a report file is read line by line, and says what is missing', () => {
  const text = '```\norder: check-in\nspec: 1234abcd\nline: The row shows a check\nhappened: There is no row\n  on this screen.\nfix: Use the list\n```\n';
  assert.deepEqual(parseReport(text, 'one.md'), { id: 'one', order: 'check-in', spec: '1234abcd', line: 'The row shows a check', happened: 'There is no row on this screen.', fix: 'Use the list' });
  assert.equal(parseReport('order: x\nhappened: y', 'a.md').error, 'It does not say which line.');
  assert.equal(parseReport('order: x\nline: y', 'a.md').error, 'It does not say what happened.');
  assert.equal(parseReport('line: y\nhappened: z', 'a.md').error, 'It does not name a work order.');
  const record = released();
  assert.equal(reportIsFor(record, { order: 'check-in' }), true);
  assert.equal(reportIsFor(record, { order: 'nothing' }), false);
  assert.equal(reportIsFor(record, { feature: 'other', order: 'check-in' }), false);
});

test('a report finds its line, though the agent quoted it as the order printed it', () => {
  const record = released();
  const order = checkIn(record);
  const done = locate(record, { order: 'check-in', line: `- ${order.done[1]}` });
  assert.equal(done.field, 'done');
  assert.equal(done.how, 'correct');
  assert.equal(locate(record, { order: 'check-in', line: `Then ${R.scenarios(record, 1).find((s) => s.id === 'check-in').then}` }).how, 'decision');
  assert.equal(locate(record, { order: 'check-in', line: '`check-toggle` Check' }).how, 'drawing');
  assert.equal(locate(record, { order: 'check-in', line: 'Habits stay on this device.' }).field, 'rule');
  assert.equal(locate(record, { order: 'check-in', line: 'Something nobody wrote about payments' }), null);
});

test('engineering corrects a line: a new version, only its order reopens, and the next agent is told', () => {
  const record = released();
  const before = R.specVersion(record);
  const r = report(record);
  const line = checkIn(record).done[0];
  assert.throws(() => correctLine(record, { order: 'check-in', field: 'done', before: line, after: 'x', why: 'y', report: r }, product), /Engineering corrects/);
  assert.throws(() => correctLine(record, { order: 'check-in', field: 'done', before: line, after: 'x', why: '', report: r }, eng), /Say why/);
  const { record: next, log } = correctLine(record, { order: 'check-in', field: 'done', before: line, after: 'The row shows a check mark.', why: 'The platform has no such control.', report: r }, eng);

  assert.notEqual(R.specVersion(next), before, 'a correction is a new spec version');
  assert.equal(next.handoff.version, R.specVersion(next), 'the hand-off stays, at the new version');
  assert.equal(next.handoff.accepted.by, 'Dev');
  assert.deepEqual(log.args.reopened, ['check-in']);
  assert.equal(next.orders['check-in'].state, 'ready', 'the built order reopens');
  assert.equal(next.orders['app-shell'].state, 'done', 'an order the line is not in stays built');
  assert.deepEqual(Object.entries(next.orders).filter(([id]) => id !== 'check-in').map(([, o]) => o), Object.entries(record.orders).filter(([id]) => id !== 'check-in').map(([, o]) => o));
  assert.equal(checkIn(next).done[0], 'The row shows a check mark.');
  assert.equal(next.stage.plan.orders.find((o) => o.id === 'check-in').done[0], line, 'what the agent wrote is kept as it was');
  assert.equal(next.reports[r.id].state, 'corrected');

  const order = renderOrder(next, project(), 'check-in', { forAgent: true });
  assert.match(order, /## Changed since you last saw it\n\n- "[^"]+" now reads "The row shows a check mark\." The platform has no such control\.\n/);
  assert.match(order, /## Done when\n\n- The row shows a check mark\./);
  assert.doesNotMatch(renderOrder(next, project(), 'frequency'), /Changed since/);
  assert.match(renderSpec(next, project()), /## Changes\n\n- Version [0-9a-f]+, from [0-9a-f]+, 2026-12-05\. Work order check-in: [^\n]+ Corrected by Dev\. Reported from a build by Codex in the repository\./);
  assert.equal(renderBacklog(next, project()).work_orders.find((o) => o.id === 'check-in').done[0], 'The row shows a check mark.');

  // Built again, the order no longer carries the change.
  const built = R.setOrderState(next, 'check-in', 'done', eng).record;
  assert.doesNotMatch(renderOrder(built, project(), 'check-in'), /Changed since/);
  assert.throws(() => correctLine(next, { order: 'check-in', field: 'done', before: 'The row shows a check mark.', after: 'y', why: 'z', report: r }, eng), /already been answered/);
});

test('the history keeps both versions, why, and the report, and an older version stays readable', () => {
  const record = released();
  const r = report(record);
  const line = checkIn(record).done[0];
  const next = correctLine(record, { order: 'check-in', field: 'done', before: line, after: 'The row shows a check mark.', why: 'No such control.', report: r }, eng).record;
  const [v] = versions(next);
  assert.deepEqual([v.from, v.to, v.before, v.after, v.why, v.by, v.report.by], [R.specVersion(record), R.specVersion(next), line, 'The row shows a check mark.', 'No such control.', 'Dev', 'Codex in the repository']);
  const older = asOf(next, v.id);
  assert.equal(R.specVersion(older), R.specVersion(record));
  assert.match(renderOrder(older, project(), 'check-in'), new RegExp(line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});

test('a line can be removed or a rule corrected; a rule tells every order not yet built and reopens none', () => {
  const record = released();
  const line = checkIn(record).done[1];
  const removed = correctLine(record, { order: 'check-in', field: 'done', before: line, after: '', why: 'No order can meet it.' }, eng).record;
  assert.equal(checkIn(removed).done.includes(line), false);
  assert.match(renderOrder(removed, project(), 'check-in'), /Removed: "[^"]+\." No order can meet it\./);

  const rule = correctLine(record, { field: 'rule', before: 'Habits stay on this device.', after: 'Habits stay on this device and in its backups.', why: 'Backups are on.' }, eng).record;
  assert.match(renderOrder(rule, project(), 'frequency'), /## Project rules\n\n- Habits stay on this device and in its backups\./);
  assert.equal(rule.orders['check-in'].state, 'done');
  assert.equal(rule.orders['check-in'].changes, undefined, 'a built order is not reopened by a rule');
  assert.match(renderOrder(rule, project(), 'frequency'), /Changed since you last saw it/);
  assert.throws(() => correctLine(record, { field: 'rule', before: 'Nobody said this.', after: 'x', why: 'y' }, eng), /not in this spec/);
});

test('a line about what the product does goes to its decision; a drawing to its screen; anyone may reject', () => {
  const record = released();
  const then = R.scenarios(record, 1).find((s) => s.id === 'check-in').then;
  const product1 = parseReport(`order: check-in\nline: ${then}\nhappened: A second tap does nothing on this platform.\nfix: Long press clears it.`, 'p.md');
  assert.throws(() => openReport(record, product1, agent), /The agent never edits the spec/);
  const opened = openReport(record, product1, eng);
  const comment = opened.record.comments.at(-1);
  assert.deepEqual(comment.on, { kind: 'decision', ref: 'check-in' });
  assert.match(comment.text, /A second tap does nothing on this platform\. Suggested: Long press clears it\./);
  assert.equal(opened.record.reports.p.state, 'opened');
  assert.equal(R.specVersion(opened.record), R.specVersion(record), 'opening a comment changes nothing yet');

  const drawing = parseReport('order: check-in\nline: `check-toggle` Check\nhappened: The drawing has no toggle.', 'd.md');
  assert.equal(openReport(record, drawing, product).record.comments.at(-1).on.kind, 'part');

  const done = parseReport(`order: check-in\nline: ${checkIn(record).done[0]}\nhappened: x`, 'n.md');
  assert.throws(() => openReport(record, done, product), /Engineering corrects this line directly/);
  assert.throws(() => rejectReport(record, done, '', product), /Say why/);
  const rejected = rejectReport(record, done, 'It works on the device we ship to.', product).record;
  assert.equal(rejected.reports.n.why, 'It works on the device we ship to.');
  assert.equal(R.specVersion(rejected), R.specVersion(record));
  assert.equal(reportView(rejected, done).outcome.state, 'rejected');
  assert.equal(reportView(record, { ...done, spec: 'old0' }).stale, true, 'written against an older version');
  assert.equal(reportView(record, { ...done, spec: R.specVersion(record) }).stale, false);
});

test('a report whose line is not found cannot be opened; it is dismissed with a reason and marked unmatched', () => {
  const record = released();
  const lost = parseReport('order: check-in\nline: The streak resets at midnight.\nhappened: Nothing says when.', 'lost.md');
  assert.equal(reportView(record, lost).at, null);
  assert.throws(() => openReport(record, lost, product), /names no line of its work order/);
  assert.throws(() => rejectReport(record, lost, ' ', product), /Say why the report is dismissed/);
  assert.throws(() => rejectReport(record, lost, 'x', agent), /The agent never edits the spec/);
  const made = rejectReport(record, lost, 'The order was rewritten.', product);
  assert.deepEqual(made.record.reports.lost, {
    state: 'rejected', by: 'Lane', at: product.at, why: 'The order was rewritten.', unmatched: true,
    report: { id: 'lost', order: 'check-in', line: 'The streak resets at midnight.', happened: 'Nothing says when.' },
  });
  assert.equal(made.log.args.unmatched, true);
  assert.equal(R.specVersion(made.record), R.specVersion(record), 'nothing in the spec changes');
  assert.equal(reportView(made.record, lost).outcome.unmatched, true);

  assert.throws(() => rejectReport(record, lost, '', product, { keep: true }), /Say why the report is kept/);
  const keptOne = rejectReport(record, lost, 'Ask Codex where the streak went.', product, { keep: true });
  assert.deepEqual([keptOne.record.reports.lost.unmatched, keptOne.record.reports.lost.kept, keptOne.log.args.kept], [true, true, true]);
  assert.equal(made.record.reports.lost.kept, undefined, 'dismissed, not kept');
  const unreadable = parseReport('order: check-in\nhappened: x', 'bad.md');
  assert.equal(rejectReport(record, unreadable, 'Cannot tell which line.', product).record.reports.bad.unmatched, true);

  const found = parseReport(`order: check-in\nline: ${checkIn(record).done[0]}\nhappened: x`, 'found.md');
  const foundKept = rejectReport(record, found, 'It works.', product, { keep: true }).record.reports.found;
  assert.deepEqual([foundKept.unmatched, foundKept.kept], [undefined, undefined], 'a found line is kept by "Keep the line", unmarked');
});
