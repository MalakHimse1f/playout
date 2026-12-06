// PL-131: a request to skip a playbook step holds for the slice it was granted for. After "Start next round" the
// new slice runs that step again unless a new request is granted, and the old request stays on the record as history.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import { registerRenderExtension, renderSpec, unregisterRenderExtension } from '../../src/core/render.js';
import {
  approveDeparture, registerPlaybookCore, requestDeparture, unregisterPlaybookCore,
} from '../../src/core/playbook-policy.js';
import { signedOff } from './next-round-fixture.js';

const project = JSON.parse(readFileSync(new URL('./fixtures/habit-project.json', import.meta.url)));
const lane = { by: 'Lane', seat: 'product', identity: 'owner:browser-lane', at: '2026-12-04T12:00:00Z' };
const morgan = { by: 'Morgan', seat: 'engineering', identity: 'visitor:seat-morgan', at: '2026-12-04T12:05:00Z' };

/** A granted request to skip Layout, asked and approved in slice 1 before its hand-off. */
const skipLayout = (extra = {}) => ({
  id: 'dep-1', step: 'layout', scope: 'slice-1', reason: 'Reuses the existing sheet.',
  requiredRoles: ['product', 'engineering'],
  requested: { by: 'Lane', seat: 'product', at: '2026-12-04T07:00:00Z' },
  approvals: { product: { by: 'Lane', seat: 'product', role: 'product', at: '2026-12-04T07:10:00Z' }, engineering: { by: 'Morgan', seat: 'engineering', role: 'engineering', at: '2026-12-04T07:20:00Z' } },
  approved: { by: 'Lane (product) and Morgan (engineering)', at: '2026-12-04T07:20:00Z' },
  status: 'approved',
  ...extra,
});

/** Slice 1 signed off with a granted skip of Layout, then the next round started. */
function secondRound(departure = skipLayout({ slice: 1 })) {
  const record = signedOff();
  record.departures = [departure];
  assert.equal(R.effectiveSteps(record, project).includes('layout'), false, 'slice 1 skips Layout');
  return R.startNextRound(record, lane).record;
}

test('Skip request in slice 1: slice 2 runs that step, and the request stays on the record', () => {
  for (const departure of [skipLayout({ slice: 1 }), skipLayout()]) {
    const legacy = departure.slice === undefined;
    const next = secondRound(departure);
    assert.equal(R.sliceNumber(next), 2);
    assert.ok(R.effectiveSteps(next, project).includes('layout'), `slice 2 runs Layout (legacy: ${legacy})`);
    assert.deepEqual(R.approvedDepartures(next), [], 'no skip carries over');
    assert.deepEqual(R.sliceDepartures(next), []);
    assert.deepEqual(R.effectivePolicy(next, project).departures, []);
    assert.equal(next.departures.length, 1, 'slice 1\'s request is kept as history');
    assert.equal(R.departureSlice(next, next.departures[0]), 1);
    assert.deepEqual(R.pastDepartures(next).map((d) => [d.id, R.departureSlice(next, d)]), [['dep-1', 1]]);
    assert.notEqual(R.readyCheck(next, project).find((l) => l.id === 'layout')?.detail, 'This team skips layout',
      'the ready check does not pass Layout as skipped');
  }
});

test('a skip granted in slice 2 is for slice 2 and skips the step there', () => {
  const next = secondRound();
  let rec = requestDeparture(next, { step: 'layout', scope: 'slice-1', reason: 'Slice 2 adds no screen.' }, lane, project).record;
  const asked = rec.departures.at(-1);
  assert.equal(asked.id, 'dep-2');
  assert.equal(asked.slice, 2, 'the request names the slice it is for');
  assert.deepEqual(R.sliceDepartures(rec).map((d) => d.id), ['dep-2']);
  assert.ok(R.effectiveSteps(rec, project).includes('layout'), 'still pending');
  rec = approveDeparture(rec, 'dep-2', 'approved', lane, project).record;
  rec = approveDeparture(rec, 'dep-2', 'approved', morgan, project).record;
  assert.deepEqual(R.approvedDepartures(rec).map((d) => d.id), ['dep-2']);
  assert.equal(R.effectiveSteps(rec, project).includes('layout'), false);
  assert.equal(rec.departures.length, 2);
});

test('a request still waiting from slice 1 cannot be approved in slice 2', () => {
  const pending = skipLayout({ slice: 1, status: 'pending', approvals: {}, approved: undefined });
  const record = signedOff();
  record.departures = [pending];
  const next = R.startNextRound(record, lane).record;
  assert.throws(() => approveDeparture(next, 'dep-1', 'approved', lane, project), /for slice 1\. Ask again for slice 2/);
  assert.ok(R.effectiveSteps(next, project).includes('layout'));
});

test('the slice 1 spec lists its skip; the slice 2 spec does not, and names slice 2 for a skip granted there', (t) => {
  registerPlaybookCore({ registerReadyCheck: R.registerReadyCheck, registerPolicyAdapter: R.registerPolicyAdapter, registerRenderExtension });
  t.after(() => unregisterPlaybookCore({ unregisterReadyCheck: R.unregisterReadyCheck, unregisterPolicyAdapter: R.unregisterPolicyAdapter, unregisterRenderExtension }));
  const first = signedOff();
  first.departures = [skipLayout({ slice: 1 })];
  assert.match(renderSpec(first, project), /## Playbook departures[\s\S]*Reuses the existing sheet/);
  const next = R.startNextRound(first, lane).record;
  assert.doesNotMatch(renderSpec(next, project), /Playbook departures/);
  // A skip granted in slice 2 names slice 2 in its spec, not the dialog's scope id "slice-1".
  let rec = requestDeparture(next, { step: 'layout', scope: 'slice-1', reason: 'Slice 2 adds no screen.' }, lane, project).record;
  rec = approveDeparture(rec, 'dep-2', 'approved', lane, project).record;
  rec = approveDeparture(rec, 'dep-2', 'approved', morgan, project).record;
  const spec = renderSpec(rec, project);
  assert.match(spec, /\*\*Skip layout\*\* \(slice 2\): Slice 2 adds no screen\. Approved by Lane \(product\) and Morgan \(engineering\)\./);
  assert.doesNotMatch(spec, /slice-1/);
});

test('a skip from before a round kept its start time applies to no later slice', () => {
  const next = secondRound(skipLayout());
  delete next.pastSlices[0].started;
  assert.equal(R.departureSlice(next, next.departures[0]), null);
  assert.deepEqual(R.approvedDepartures(next), []);
  assert.ok(R.effectiveSteps(next, project).includes('layout'));
});

test('server and web code read requests to skip a step only through the record helpers', () => {
  const root = new URL('../../src/', import.meta.url);
  const files = ['server', 'web/js'].flatMap((dir) => readdirSync(new URL(`${dir}/`, root), { recursive: true })
    .filter((f) => String(f).endsWith('.js')).map((f) => `${dir}/${String(f).replaceAll('\\', '/')}`));
  assert.ok(files.length > 20);
  // A list read straight off the record (record.departures ?? [], .filter, .map, .some) skips the slice check.
  const direct = /\.departures\s*(?:\?\?|\??\.(?:filter|map|some|every|length|forEach)\b)/;
  assert.deepEqual(files.filter((f) => direct.test(readFileSync(new URL(f, root), 'utf8'))), []);
});
