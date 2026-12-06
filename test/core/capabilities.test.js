import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import * as C from '../../src/core/capabilities.js';
import * as R from '../../src/core/record.js';
import { renderSpec } from '../../src/core/render.js';

const read = (name) => JSON.parse(fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const widgets = JSON.parse(fs.readFileSync(new URL('../../kits/surfaces/ios-widgets.json', import.meta.url), 'utf8'));
const live = JSON.parse(fs.readFileSync(new URL('../../kits/surfaces/ios-live-activities.json', import.meta.url), 'utf8'));

const product = { by: 'Pat', seat: 'product', at: '2026-12-03T12:00:00Z' };
const engineering = { by: 'Morgan', seat: 'engineering', at: '2026-12-03T12:05:00Z' };

/** iPhone supports iOS 16, older than the capability's iOS 17 floor; the Duo only iOS 27; the web has no widget. */
function project(unit = 'agent-time') {
  const p = read('habit-project.json');
  return {
    ...p,
    unit,
    allowance: unit === 'agent-time' ? { ...p.allowance, n: 900 } : p.allowance,
    targets: [
      { id: 'iphone', states: ['portrait'], min_os: 'iOS 16' },
      { id: 'duo', states: ['closed'], min_os: 'iOS 27' },
      { id: 'web', states: ['wide'] },
    ],
  };
}

const raw = {
  subject: 'capability',
  key: 'workout-read',
  targets: [
    { target: 'iphone', minOS: 'iOS 17', support: 'available', name: 'WidgetKit widget with HealthKit', forms: ['system-small'],
      limits: { permission: 'Health workouts', actions: ['open-app'], outcomes: { granted: 'show this week’s workouts', denied: 'show manual entry', partial: 'show only the shared types', 'no-data': 'say no workouts yet', unavailable: 'hide the widget' } },
      needs: ['HealthKit permission', 'Widget extension'], sources: [{ title: 'Apple WidgetKit', ref: 'https://developer.apple.com/documentation/widgetkit' }], footing: 'read' },
    { target: 'duo', minOS: 'iOS 17', support: 'available', name: 'WidgetKit widget with HealthKit', forms: ['system-small'],
      limits: { permission: 'Health workouts', actions: ['open-app'] }, needs: ['HealthKit permission'], sources: [], footing: 'read' },
    { target: 'web', support: 'none', name: 'Home screen widget', forms: [], limits: { nearest: 'Show the weekly summary inside the app.' }, needs: [], sources: [], footing: 'read' },
  ],
  additions: [{ key: 'widget-extension', title: 'Read workout history', cost: { n: 3, lo: 2, hi: 4, basis: 'First widget extension and health access', size: 'large' } }],
  kitRefs: [{ kind: 'surfaces', id: 'ios-widgets' }],
};

function kept(unit) {
  const settings = project(unit);
  const record = { ...read('habit-record.json'), targets: ['iphone', 'duo', 'web'] }; // the feature keeps every target
  const { record: next, proposal } = C.keepAskProposal(record, raw, { job: 'job1', question: 'Could we show this week’s workouts in a widget?', answer: 'Yes on iPhone.', footing: 'read', featureId: record.id }, product, settings);
  return { settings, record: next, proposal };
}

test('Ask only keeps a proposal: the spec, scenarios and totals stay the same', () => {
  const settings = project();
  const record = read('habit-record.json');
  const { record: next, created, proposal } = C.keepAskProposal(record, raw, { job: 'job1', question: 'Q', answer: 'A', featureId: record.id }, product, settings);
  assert.equal(created, true);
  assert.equal(R.specVersion(next), R.specVersion(record));
  assert.deepEqual(R.scenarios(next, 1).map((s) => s.id), R.scenarios(record, 1).map((s) => s.id));
  assert.equal(R.totals(next, settings).slice1, R.totals(record, settings).slice1);
  // The same run kept again is the same proposal, once.
  const again = C.keepAskProposal(next, raw, { job: 'job1', question: 'Q', answer: 'A', featureId: record.id }, product, settings);
  assert.equal(again.created, false);
  assert.equal(R.askProposals(again.record).length, 1);
  assert.equal(again.proposal.id, proposal.id);
});

test('a proposal never stores a credential, page text or an unsafe key', () => {
  const settings = project();
  const record = read('habit-record.json');
  assert.throws(() => C.keepAskProposal(record, { ...raw, key: '../x' }, { job: 'j' }, product, settings), /short key/);
  const leaky = structuredClone(raw);
  leaky.targets[0].needs = ['api_key: sk-123'];
  assert.throws(() => C.keepAskProposal(record, leaky, { job: 'j' }, product, settings), /credential/);
  const long = structuredClone(raw);
  long.targets[0].sources = [{ title: 'Page', ref: 'https://x.test', text: 'a'.repeat(5000) }];
  const { proposal } = C.keepAskProposal(record, long, { job: 'j', answer: 'b'.repeat(5000) }, product, settings);
  assert.equal(proposal.targets[0].sources[0].text, undefined);
  assert.ok(proposal.answer.length <= 1200);
});

test('a feature that narrowed its targets compares only the targets it kept', () => {
  const settings = project();
  const record = { ...read('habit-record.json'), targets: ['iphone'] }; // this feature left the Duo and the web out
  const { record: next, proposal } = C.keepAskProposal(record, raw, { job: 'jn', featureId: record.id }, product, settings);
  assert.deepEqual(C.compareTargets(proposal, next, settings).map((r) => r.target), ['iphone']);
});

test('every effective target is compared: version-gated, supported, absent, and unknown kept apart', () => {
  const { settings, record, proposal } = kept();
  const rows = C.compareTargets(proposal, record, settings);
  const by = Object.fromEntries(rows.map((r) => [r.target, r]));
  assert.equal(by.iphone.support, 'conditional');
  assert.equal(by.iphone.gated, true);
  assert.match(by.iphone.reason, /Only from iOS 17/);
  assert.equal(by.duo.support, 'available');
  assert.equal(by.duo.gated, false);
  assert.equal(by.web.support, 'none');
  // A target the answer never mentions needs evidence; it is not an absence.
  const quiet = { ...proposal, targets: proposal.targets.filter((t) => t.target !== 'web') };
  const unknown = C.compareTargets(quiet, record, settings).find((r) => r.target === 'web');
  assert.equal(unknown.support, 'unknown');
});

for (const unit of ['agent-time', 'days']) {
  test(`adding once or retrying makes one addition at the quoted cost, and cutting removes it (${unit})`, () => {
    const { settings, record, proposal } = kept(unit);
    const before = R.totals(record, settings).slice1;
    const quote = C.quoteFor(record, proposal, settings);
    assert.ok(quote.n > 0, 'the addition costs something');
    if (unit === 'days') assert.equal(quote.n, 3);
    else assert.match(quote.label, /min|h/);

    const added = C.addAskProposal(record, proposal.id, product, settings).record;
    const id = C.decisionIdFor('workout-read');
    assert.equal(R.allDecisions(added).filter((d) => d.id === id).length, 1);
    assert.equal(added.choices[id].option, 'add');
    assert.equal(R.totals(added, settings).slice1, Math.round((before + quote.n) * 100) / 100);
    const decision = R.allDecisions(added).find((d) => d.id === id);
    assert.deepEqual(decision.options.map((o) => o.name), ['Add read workout history', 'Keep the current behavior']);

    // Retrying adds nothing more.
    const again = C.addAskProposal(added, proposal.id, product, settings);
    assert.equal(again.log.args.already, true);
    assert.equal(R.totals(again.record, settings).slice1, R.totals(added, settings).slice1);
    // A second answer about the same capability maps onto the same decision.
    const second = C.keepAskProposal(added, raw, { job: 'job2', featureId: record.id }, product, settings);
    const twice = C.addAskProposal(second.record, second.proposal.id, product, settings);
    assert.equal(R.allDecisions(twice.record).filter((d) => d.id === id).length, 1);
    assert.equal(R.totals(twice.record, settings).slice1, R.totals(added, settings).slice1);

    // Complete coverage requirements: six outcomes, absent web target, first-use sign-off.
    const [a] = C.activeAdditions(added, settings);
    assert.deepEqual(a.coverage.map((c) => c.outcome), C.OUTCOMES.map((o) => o.id));
    assert.deepEqual(a.missing.map((c) => c.outcome), ['revoked']);
    assert.deepEqual(a.absent.map((r) => r.target), ['web']);

    // Cutting it through the ordinary decision path removes its requirements and price.
    const cut = R.setSlice(added, id, 2, product).record;
    assert.equal(R.totals(cut, settings).slice1, before);
    assert.deepEqual(C.activeAdditions(cut, settings), []);
    assert.deepEqual(C.checkCapabilitiesReady(cut, settings), []);
    // Keeping the current behavior builds nothing either.
    const kept2 = R.choose(added, id, 'keep', product).record;
    assert.equal(R.totals(kept2, settings).slice1, before);
    // Restoring through Ask brings it back once.
    const restored = C.addAskProposal(cut, proposal.id, product, settings).record;
    assert.equal(R.totals(restored, settings).slice1, R.totals(added, settings).slice1);
  });
}

test('PL-172: a capability added again through Ask keeps its link to a backlog question, so no view is left that nothing links', () => {
  const { settings, record, proposal } = kept();
  const id = C.decisionIdFor('workout-read');
  const added = C.addAskProposal(record, proposal.id, product, settings).record;
  const link = { repo: 'app', item: 'SS-040', decision: 'D-05', authority: 'record', options: { A: 'add', B: 'keep', C: null } };
  const linked = { ...added, extra: { ...added.extra, decisions: added.extra.decisions.map((d) => (d.id === id ? { ...d, link } : d)) } };
  // Kept as it is, then added again from another answer: the same decision, the same question file.
  const keep = R.choose(linked, id, 'keep', product).record;
  const second = C.keepAskProposal(keep, raw, { job: 'job2', featureId: record.id }, product, settings);
  const again = C.addAskProposal(second.record, second.proposal.id, product, settings).record;
  assert.equal(again.choices[id].option, 'add');
  assert.deepEqual(R.featureDecisions(again).find((d) => d.id === id).link, link);
});

test('only product adds, and only to an editable slice whose targets have not changed', () => {
  const { settings, record, proposal } = kept();
  assert.throws(() => C.addAskProposal(record, proposal.id, engineering, settings), /Only product/);
  assert.throws(() => C.addAskProposal({ ...record, handoff: { at: 'x' } }, proposal.id, product, settings), /handed off/);
  const narrowed = { ...settings, targets: settings.targets.slice(0, 2) };
  assert.throws(() => C.addAskProposal(record, proposal.id, product, narrowed), /targets changed/);
  const nothing = C.keepAskProposal(record, { ...raw, key: 'nothing-here', targets: raw.targets.map((t) => ({ ...t, support: 'none' })) }, { job: 'j9' }, product, settings);
  assert.throws(() => C.addAskProposal(nothing.record, nothing.proposal.id, product, settings), /nothing to add/);
});

test('missing revocation holds hand-off; describing it, or a reviewed reason, clears the hold', () => {
  C.registerCapabilitiesCore();
  try {
    const { settings, record, proposal } = kept();
    const added = C.addAskProposal(record, proposal.id, product, settings).record;
    const line = (r, id) => R.readyCheck(r, settings).find((l) => l.id === id);
    assert.equal(line(added, 'capability-outcomes').pass, false);
    assert.match(line(added, 'capability-outcomes').detail, /1 missing: Describe revoked access/);
    assert.deepEqual(C.firstMissingOutcome(added, settings), { proposal: proposal.id, outcome: 'revoked', decision: 'cap-workout-read' });
    assert.equal(line(added, 'capability-signoff').pass, false);

    assert.throws(() => C.describeOutcome(added, proposal.id, 'revoked', { na: { reason: 'iOS keeps access' } }, product), /evidence/);
    const described = C.describeOutcome(added, proposal.id, 'revoked', { then: 'stop reading workouts and offer manual entry' }, product).record;
    assert.equal(line(described, 'capability-outcomes').pass, true);
    const signed = R.signOff(described, 'cap-workout-read', 'add', 'new-infrastructure', engineering).record;
    assert.equal(line(signed, 'capability-signoff').pass, true);
    // The sign-off is plain record data: it survives a save and a reload.
    const reloaded = JSON.parse(JSON.stringify(signed));
    assert.equal(line(reloaded, 'capability-signoff').pass, true);

    const na = C.describeOutcome(added, proposal.id, 'revoked', { na: { reason: 'Revoking ends the widget timeline', source: 'Apple HealthKit docs' } }, engineering).record;
    assert.equal(line(na, 'capability-outcomes').pass, true);
  } finally {
    C.unregisterCapabilitiesCore();
  }
});

test('accepted project evidence makes the first use established: no sign-off asked', () => {
  const { settings, record, proposal } = kept();
  const withEvidence = { ...settings, capabilities: [{ key: 'workout-read', evidence: 'Shipped in release 4', accepted: true }] };
  assert.equal(C.firstUseEstablished(proposal, withEvidence), true);
  const added = C.addAskProposal(record, proposal.id, product, settings, { established: true }).record;
  const [a] = C.activeAdditions(added, settings);
  assert.equal(a.needsSignoff, false);
  assert.equal(a.signed, true);
});

test('the spec says each outcome and an explicit sentence for the absent target', () => {
  C.registerCapabilitiesCore();
  try {
    const { settings, record, proposal } = kept();
    const added = C.addAskProposal(record, proposal.id, product, settings).record;
    const spec = renderSpec(added, settings);
    assert.match(spec, /## Outside the app · Read workout history/);
    assert.match(spec, /Web browser has no Home screen widget, so this feature offers none there\. Show the weekly summary inside the app\./);
    assert.match(spec, /\*\*Revoked\*\* \(iPhone 17, iPhone Duo\): not described yet/);
    assert.match(spec, /\*\*Unavailable\*\* \(iPhone 17\): Given iPhone 17 before iOS 17/);
    assert.match(spec, /illustrative/);
    assert.doesNotMatch(spec, /->/);
  } finally {
    C.unregisterCapabilitiesCore();
  }
});

test('surfaces join only their addition, measure at native size, and catch overflow and missing frames', () => {
  C.registerSurfaceKit(widgets);
  C.registerSurfaceKit(live);
  const { settings, record, proposal } = kept();
  const added = C.addAskProposal(record, proposal.id, product, settings).record;
  const surfaces = R.surfaceInstances(added);
  assert.deepEqual(surfaces.map((s) => `${s.target}/${s.form}/${s.kitId}`), ['iphone/system-small/ios-widgets', 'duo/system-small/ios-widgets']);
  assert.ok(surfaces.every((s) => s.subjectId === 'cap-workout-read'));

  const fits = C.measureSurface(widgets, 'system-small', { content: { title: 'Workouts', value: '4', caption: 'This week' }, actions: ['open-app'] });
  assert.equal(fits.ok, true, JSON.stringify(fits.issues));
  assert.deepEqual([fits.frame.w, fits.frame.h], [158, 158]);
  const over = C.measureSurface(widgets, 'system-small', { content: { title: 'Workouts this week across every device you own and use', value: '4 sessions', caption: 'Strength, running, cycling, swimming, rowing, yoga, walking and stretching all counted here' } });
  assert.equal(over.ok, false);
  assert.match(over.issues[0].text, /Text overflows Small widget at 158 × 158 pt/);
  const scroll = C.measureSurface(widgets, 'system-small', { content: { title: 'W' }, actions: ['scrolling'] });
  assert.match(scroll.issues.map((i) => i.text).join(), /does not allow "scrolling"/);
  assert.equal(C.measureSurface(widgets, 'nope').missing, true);

  C.registerCapabilitiesCore();
  try {
    const long = C.setSurfaceContent(added, surfaces[0].id, { title: over ? 'Workouts this week across every device you own and use' : '', value: '4 sessions', caption: 'Strength, running, cycling, swimming, rowing, yoga, walking and stretching all counted here' }, product).record;
    const line = R.readyCheck(long, settings).find((l) => l.id === 'capability-surfaces');
    assert.equal(line.pass, false);
    assert.match(line.detail, /overflows/);
    // The app's own screens keep their ordinary layout line: surfaces never add to it.
    assert.equal(R.readyCheck(long, settings).find((l) => l.id === 'layout').detail.includes('overflows'), false);
  } finally {
    C.unregisterCapabilitiesCore();
  }
});

test('a supported target with no surface kit asks for one', () => {
  const { settings, record } = kept();
  const noKit = C.keepAskProposal(record, { ...raw, key: 'step-glance', kitRefs: [] }, { job: 'j3' }, product, settings);
  const added = C.addAskProposal(noKit.record, noKit.proposal.id, product, settings).record;
  const issues = C.surfaceIssues(added, settings);
  assert.ok(issues.length >= 1);
  assert.match(issues[0].text, /Request a surface kit/);
});

test('legacy records without proposals read normally', () => {
  const record = read('habit-record.json');
  const settings = project();
  assert.deepEqual(C.activeAdditions(record, settings), []);
  assert.deepEqual(C.checkCapabilitiesReady(record, settings), []);
  assert.deepEqual(C.capabilitySpecBlocks(record, settings), []);
});
