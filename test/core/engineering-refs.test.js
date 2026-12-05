import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as E from '../../src/core/engineering-refs.js';
import * as R from '../../src/core/record.js';
import { renderBacklog, renderBrief, renderOrder, renderSpec } from '../../src/core/render.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));
const at = '2026-12-04T10:00:00Z';
const product = { by: 'Lane', seat: 'product', at };
const eng = { by: 'Morgan', seat: 'engineering', at };

test('flagEngineeringQuestion, assignEngineeringRef, and resolveEngineeringRef enforce seats, durable links, and no design-doc bodies', () => {
  const draft = load('habit-record');

  // Product can flag an engineering question with a pending range.
  const flagged = E.flagEngineeringQuestion(draft, {
    title: 'Background refresh',
    question: 'Can the current app refresh the widget without opening it?',
    decisions: ['history'],
    options: ['history/month'],
    priceRange: { lo: 2, hi: 4 },
  }, product);
  assert.equal(flagged.record.engineeringRefs.length, 1);
  const ref = flagged.record.engineeringRefs[0];
  assert.equal(ref.id, 'eng-1');
  assert.equal(ref.status, 'open');
  assert.deepEqual(ref.priceRange, { lo: 2, hi: 4 });
  assert.equal(flagged.log.op, 'flag-engineering-question');

  // Rejects design-document bodies in feature record.
  assert.throws(() => E.flagEngineeringQuestion(draft, {
    question: 'Storage?',
    decisions: ['history'],
    body: '# Full ADR document body...',
  }, product), /design-document body/);

  // Product cannot assign or resolve an engineering ref.
  assert.throws(() => E.assignEngineeringRef(flagged.record, 'eng-1', { owner: 'Morgan' }, product), /Only engineering/);
  assert.throws(() => E.resolveEngineeringRef(flagged.record, 'eng-1', {
    owner: 'Morgan',
    link: 'docs/adr/0012-background-refresh.md',
    effects: [{ kind: 'none' }],
  }, product), /Only engineering/);

  // Engineering assigns owner and validates link safety.
  assert.throws(() => E.assignEngineeringRef(flagged.record, 'eng-1', { link: 'javascript:alert(1)' }, eng), /durable HTTPS/);
  assert.throws(() => E.assignEngineeringRef(flagged.record, 'eng-1', { link: '../secret.md' }, eng), /durable HTTPS/);
  assert.throws(() => E.assignEngineeringRef(flagged.record, 'eng-1', { link: 'http://insecure.example/adr' }, eng), /durable HTTPS/);

  const assigned = E.assignEngineeringRef(flagged.record, 'eng-1', {
    owner: 'Morgan',
    link: 'docs/adr/0012-background-refresh.md',
  }, eng);
  assert.equal(assigned.record.engineeringRefs[0].owner, 'Morgan');
  assert.equal(assigned.record.engineeringRefs[0].link, 'docs/adr/0012-background-refresh.md');
  assert.equal(assigned.record.engineeringRefs[0].history.length, 2);

  // Resolving requires explicit consequences (including "No product change").
  assert.throws(() => E.resolveEngineeringRef(assigned.record, 'eng-1', {
    owner: 'Morgan',
    link: 'docs/adr/0012-background-refresh.md',
    effects: [],
  }, eng), /explicit product consequences/);

  // Resolving with price correction + fact proposal updates prices without silently deciding for product.
  const resolved = E.resolveEngineeringRef(assigned.record, 'eng-1', {
    owner: 'Morgan',
    link: 'https://adr.example.com/0012-background-refresh',
    effects: [
      { kind: 'price', decision: 'history', option: 'month', n: 2, why: 'Use existing background task.' },
      { kind: 'fact', question: 'Should stale widget data show last updated time?', answer: 'Yes' },
    ],
  }, eng);
  assert.equal(resolved.record.engineeringRefs[0].status, 'decided');
  assert.equal(resolved.record.prices['history/month'].n, 2);
  assert.equal(E.engineeringFactProposals(resolved.record).length, 1);
  assert.equal(resolved.record.engineeringRefs[0].history.length, 3);
});

test('resolving with exclude reopens an incompatible product choice without silently picking another option', () => {
  const draft = load('habit-record');
  assert.equal(draft.choices.history.option, 'month');

  const flagged = E.flagEngineeringQuestion(draft, {
    title: 'History storage',
    question: 'Can we keep a full month offline without a schema migration?',
    decisions: ['history'],
    options: ['history/month'],
    owner: 'Morgan',
  }, product).record;

  const resolved = E.resolveEngineeringRef(flagged, 'eng-1', {
    owner: 'Morgan',
    link: 'docs/adr/0015-history-storage.md',
    effects: [{ kind: 'exclude', decision: 'history', option: 'month', why: 'Exceeds local storage budget on iOS.' }],
  }, eng);

  assert.equal(resolved.record.choices.history, undefined, 'incompatible choice is explicitly reopened');
  assert.deepEqual(resolved.log.args.reopened, ['history']);
  assert.ok(E.optionExcludedByEngineering(resolved.record, 'history', 'month'));
  assert.equal(E.optionExcludedByEngineering(resolved.record, 'history', 'week'), null);
});

test('ready check holds hand-off for open slice-1 engineering refs, unblocks when moved to slice 2 or policy disabled, and enforces risk sign-off', () => {
  const draft = load('habit-record');
  const project = load('habit-project');
  E.registerEngineeringRefsCore();
  try {
    // Old record with no engineeringRefs gets zero extra ready-check lines.
    assert.ok(!R.readyCheck(draft, project).some((l) => l.id === 'engineering-refs'));

    const withOpen = E.flagEngineeringQuestion(draft, {
      title: 'Background refresh',
      question: 'Can the widget refresh in the background?',
      decisions: ['history'],
      options: ['history/month'],
      owner: 'Morgan',
      link: 'docs/adr/0012-background-refresh.md',
      priceRange: { lo: 2, hi: 4 },
    }, product).record;

    // Default holdOpenEngineering blocks hand-off on chosen slice-1 option.
    const checkBlocked = R.readyCheck(withOpen, project).find((l) => l.id === 'engineering-refs');
    assert.equal(checkBlocked.pass, false);
    assert.match(checkBlocked.detail, /Waiting for Morgan · Background refresh/);
    assert.throws(() => R.handOff(withOpen, product, project), /Engineering decisions resolved/);

    // Moving the blocked decision to slice 2 unblocks the hold.
    const inSlice2 = R.setSlice(withOpen, 'history', 2, product).record;
    assert.equal(R.openEngineeringHolds(inSlice2, project).length, 0);
    const checkSlice2 = R.readyCheck(inSlice2, project).find((l) => l.id === 'engineering-refs');
    assert.equal(checkSlice2, undefined);

    // Explicit policy toggle holdOpenEngineering: false disables this hold.
    const policyOff = { ...project, playbook: { ...project.playbook, holdOpenEngineering: false } };
    const checkOff = R.readyCheck(withOpen, policyOff).find((l) => l.id === 'engineering-refs');
    assert.equal(checkOff.pass, true);

    // Resolving with a risk flag still requires its own engineering sign-off.
    const withRisk = E.resolveEngineeringRef(withOpen, 'eng-1', {
      owner: 'Morgan',
      link: 'docs/adr/0012-background-refresh.md',
      effects: [{ kind: 'risk', decision: 'history', option: 'month', flag: 'new-infrastructure', note: 'First background task.' }],
    }, eng).record;
    const checkRisk = R.readyCheck(withRisk, project).find((l) => l.id === 'engineering-refs');
    assert.equal(checkRisk.pass, false);
    assert.match(checkRisk.detail, /new-infrastructure sign-off/);

    // After signing off that risk flag, engineering ready check passes.
    const signed = { ...withRisk, signoffs: [...withRisk.signoffs, { decision: 'history', option: 'month', flag: 'new-infrastructure', by: 'Morgan', at }] };
    const checkSigned = R.readyCheck(signed, project).find((l) => l.id === 'engineering-refs');
    assert.equal(checkSigned.pass, true);
  } finally {
    E.unregisterEngineeringRefsCore();
  }
});

test('local ADR template and mapped issue draft stay local and leave engineering conclusions blank', () => {
  const draft = load('habit-record');
  const project = {
    ...load('habit-project'),
    unit: 'points',
    playbook: {
      ...load('habit-project').playbook,
      outputs: {
        tracker: 'GitHub',
        fields: { title: 'title', body: 'scenarioMarkdown', estimate: 'estimate' },
      },
    },
  };
  const withRef = E.flagEngineeringQuestion(draft, {
    title: 'Background refresh',
    question: 'Can the current app refresh the widget without opening it?',
    decisions: ['history'],
    options: ['history/month'],
    owner: 'Morgan',
    priceRange: { lo: 2, hi: 4 },
  }, product).record;
  const ref = withRef.engineeringRefs[0];

  const adr = E.renderEngineeringAdrDraft(withRef, ref, { project });
  assert.match(adr, /# Background refresh/);
  assert.match(adr, /Can the current app refresh the widget without opening it\?/);
  assert.match(adr, /## Engineering decision\n\n<!-- For engineering to complete -->/);
  assert.match(adr, /2 to 4 points/);

  const customTemplate = '# ADR: {{title}}\nOwner: {{owner}}\nQuestion: {{question}}\n## Decision\n\n';
  const customAdr = E.renderEngineeringAdrDraft(withRef, ref, { templateText: customTemplate, project });
  assert.match(customAdr, /^# ADR: Background refresh/);
  assert.match(customAdr, /Owner: Morgan/);

  const issue = E.renderEngineeringIssueDraft(withRef, ref, { project });
  assert.equal(issue.tracker, 'GitHub');
  assert.equal(issue.fields.estimate, '2 to 4 points');
  assert.match(issue.fields.title, /Background refresh/);
  assert.match(issue.text, /Can the current app refresh the widget without opening it\?/);
});

test('work orders, spec, backlog JSON, and agent brief include linked engineering records while old records stay identical', () => {
  const legacy = load('legacy-v1-handoff');
  const project = load('habit-project');

  const beforeSpec = renderSpec(legacy, project);
  const beforeOrder = renderOrder(legacy, project, 'history');
  const beforeBacklog = renderBacklog(legacy, project);
  const beforeBrief = renderBrief(legacy, project);

  E.registerEngineeringRefsCore();
  try {
    // Old records without engineeringRefs render identically.
    assert.equal(renderSpec(legacy, project), beforeSpec);
    assert.equal(renderOrder(legacy, project, 'history'), beforeOrder);
    assert.deepEqual(renderBacklog(legacy, project), beforeBacklog);
    assert.equal(renderBrief(legacy, project), beforeBrief);

    // Record with decided engineering ref includes its link in spec, matching work order, backlog JSON, and brief.
    const draft = load('habit-record');
    const flagged = E.flagEngineeringQuestion(draft, {
      title: 'Background refresh',
      question: 'Can the widget refresh in the background?',
      decisions: ['history'],
      options: ['history/month'],
      owner: 'Morgan',
    }, product).record;
    const decided = E.resolveEngineeringRef(flagged, 'eng-1', {
      owner: 'Morgan',
      link: 'docs/adr/0012-background-refresh.md',
      effects: [{ kind: 'price', decision: 'history', option: 'month', n: 2, why: 'Reuse background task.' }],
    }, eng).record;

    const spec = renderSpec(decided, project);
    const historyOrder = renderOrder(decided, project, 'history');
    const unrelatedOrder = renderOrder(decided, project, 'frequency');
    const backlog = renderBacklog(decided, project);
    const brief = renderBrief(decided, project);

    assert.match(spec, /## Engineering decisions/);
    assert.match(spec, /docs\/adr\/0012-background-refresh\.md/);
    assert.match(historyOrder, /## Engineering records/);
    assert.match(historyOrder, /docs\/adr\/0012-background-refresh\.md/);
    assert.doesNotMatch(unrelatedOrder, /docs\/adr\/0012-background-refresh\.md/);
    assert.equal(backlog.engineering_refs.length, 1);
    assert.equal(backlog.work_orders.find((o) => o.id === 'history').engineering_refs[0].link, 'docs/adr/0012-background-refresh.md');
    assert.equal(backlog.work_orders.find((o) => o.id === 'frequency').engineering_refs, undefined);
    assert.match(brief, /## Engineering records/);
    assert.match(brief, /docs\/adr\/0012-background-refresh\.md/);
  } finally {
    E.unregisterEngineeringRefsCore();
  }
});

test('engineering build stop targets record owner, holds order and descendants, leaves unrelated orders available, and only engineering resolves', () => {
  const base = load('habit-record');
  const withRef = E.flagEngineeringQuestion(base, {
    title: 'Background refresh',
    question: 'Refresh cadence?',
    decisions: ['history'],
    owner: 'Morgan',
  }, product).record;
  const decided = E.resolveEngineeringRef(withRef, 'eng-1', {
    owner: 'Morgan',
    link: 'docs/adr/0012-background-refresh.md',
    effects: [{ kind: 'none' }],
  }, eng).record;

  // Hand off and accept so orders start ready/waiting.
  const handed = R.handOff(decided, product, load('habit-project')).record;
  const accepted = R.accept(handed, eng).record;
  // Ensure there is a dependent order waiting on 'history' and an unrelated ready order.
  const withDep = structuredClone(accepted);
  withDep.stage.plan.orders.push({
    id: 'history-polish',
    title: 'Polish history chart',
    kind: 'scenario',
    scenario: 'history',
    est: 1,
    owner: 'agent',
    goal: 'Polish chart',
    touches: ['HistoryView.swift'],
    screens: ['history'],
    parts: [],
    waits: ['history'],
    dont: [],
    stop: [],
    done: ['Chart polished'],
  });
  withDep.orders['history-polish'] = { state: 'waiting' };
  const unrelatedId = withDep.stage.plan.orders.find((o) => o.id !== 'history' && o.id !== 'history-polish' && !(o.waits ?? []).includes('history')).id;
  withDep.orders[unrelatedId] = { state: 'ready' };

  const stopped = E.raiseEngineeringStop(withDep, 'history', {
    question: 'Does the background task run on low power mode?',
  }, { by: 'agent', seat: 'agent', at });

  assert.equal(stopped.record.orders.history.state, 'question');
  assert.equal(stopped.record.orders.history.kind, 'engineering');
  assert.equal(stopped.record.orders.history.owner, 'Morgan');
  const unknownRef = E.raiseEngineeringStop(withDep, 'history', { question: 'Which queue?', refId: 'no-such-ref' }, { by: 'agent', seat: 'agent', at });
  assert.equal(unknownRef.record.orders.history.owner, 'Morgan', 'a ref not on record falls back to the order\'s own record');
  const changed = structuredClone(withDep);
  changed.orders.history = { state: 'ready', changes: [{ what: 'Done line reworded' }] };
  const kept = E.raiseEngineeringStop(changed, 'history', { question: 'Which queue?' }, { by: 'agent', seat: 'agent', at });
  assert.deepEqual(kept.record.orders.history.changes, [{ what: 'Done line reworded' }], 'what changed since the last build stays');
  const resolvedKept = E.resolveEngineeringStop(kept.record, 'history', { resolution: 'Use the main queue.' }, eng);
  assert.deepEqual(resolvedKept.record.orders.history.changes, [{ what: 'Done line reworded' }]);
  assert.equal(stopped.record.orders['history-polish'].state, 'held');
  assert.equal(stopped.record.orders[unrelatedId].state, 'ready', 'unrelated order stays available');

  // Product cannot resolve an engineering build stop.
  assert.throws(() => E.resolveEngineeringStop(stopped.record, 'history', { resolution: 'Skip it' }, product), /Only engineering/);

  // Engineering resolves it and releases both the order and its held descendant.
  const resolved = E.resolveEngineeringStop(stopped.record, 'history', { resolution: 'Defer refresh while low power mode is on.' }, eng);
  assert.notEqual(resolved.record.orders.history.state, 'question');
  assert.notEqual(resolved.record.orders['history-polish'].state, 'held');
});

// PL-123: a gap child carries its parent's references (PL-076); a stop citing one keeps it and goes to its owner.
test('a gap child stop citing a pinned parent reference names it and routes to its owner', () => {
  const handed = R.handOff(load('habit-record'), product, load('habit-project')).record;
  const child = R.accept(handed, eng).record;
  const orderId = R.planOrders(child)[0].id;
  child.engineeringContext = {
    refs: [{ id: 'eng-7', question: 'Page the history list?', owner: 'Riley', link: 'docs/adr/0007-history-paging.md', status: 'open', consequences: [] }],
    records: [],
  };
  assert.equal(R.engineeringRefs(child).length, 0, 'the child has no references of its own');
  const agent = { by: 'agent', seat: 'agent', at };
  const cited = E.raiseEngineeringStop(child, orderId, { question: 'How many rows per page?', refId: 'eng-7' }, agent);
  assert.equal(cited.record.orders[orderId].refId, 'eng-7');
  assert.equal(cited.record.orders[orderId].owner, 'Riley');
  assert.equal(cited.log.args.refId, 'eng-7');
  const uncited = E.raiseEngineeringStop(child, orderId, { question: 'How many rows per page?' }, agent);
  assert.equal(uncited.record.orders[orderId].owner, 'Riley', 'with no ref named, the stop goes to the pinned parent reference');
});

// PL-123: a pinned parent ref sharing an id with the child's own is cited as `<parent>:<id>` and keeps its owner.
test('a pinned parent reference with the same id as the child\'s own routes to the parent owner when cited', () => {
  const withRef = E.flagEngineeringQuestion(load('habit-record'), { title: 'Paging', question: 'Page it?', decisions: ['history'], owner: 'Sam' }, product).record;
  const child = R.accept(R.handOff(withRef, product, load('habit-project')).record, eng).record;
  child.brief = { ...child.brief, origin: { feature: 'parent-feat', order: 'history' } };
  child.engineeringContext = { refs: [{ id: 'eng-1', question: 'Page the history list?', owner: 'Riley', status: 'open', consequences: [] }], records: [] };
  assert.equal(R.engineeringRefs(child)[0].id, 'eng-1');
  const agent = { by: 'agent', seat: 'agent', at };
  const parentStop = E.raiseEngineeringStop(child, 'history', { question: 'How many rows?', refId: 'parent-feat:eng-1' }, agent).record.orders.history;
  assert.equal(parentStop.owner, 'Riley');
  assert.equal(parentStop.refId, 'parent-feat:eng-1');
  const ownStop = E.raiseEngineeringStop(child, 'history', { question: 'How many rows?', refId: 'eng-1' }, agent).record.orders.history;
  assert.equal(ownStop.owner, 'Sam');
  assert.equal(ownStop.refId, 'eng-1');
  assert.equal(child.engineeringContext.refs[0].id, 'eng-1', 'the stored pinned id is left alone');
});

test('filterAcceptedProfileRecords keeps only accepted non-superseded records and preserves citations', () => {
  const input = [
    { id: 'adr-1', title: 'Old storage', status: 'accepted', link: 'docs/adr/0001.md', constraint: 'SQLite only' },
    { id: 'adr-2', title: 'New storage', status: 'accepted', supersedes: 'adr-1', link: 'docs/adr/0002.md', commit: '61d0cee', date: '2026-12-01', constraint: 'Use SwiftData' },
    { id: 'adr-3', title: 'Draft sync', status: 'proposed', link: 'docs/adr/0003.md', constraint: 'CloudKit' },
    { id: 'adr-4', title: 'Legacy cache', status: 'superseded', supersededBy: 'adr-2', link: 'docs/adr/0004.md', constraint: 'Memory cache' },
  ];
  const filtered = E.filterAcceptedProfileRecords(input);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, 'adr-2');
  assert.equal(filtered[0].link, 'docs/adr/0002.md');
  assert.equal(filtered[0].commit, '61d0cee');
  assert.equal(filtered[0].date, '2026-12-01');
});

test('the engineering drafts carry what exists today, marked unconfirmed when no file was read', () => {
  const draft = load('habit-record');
  const history = draft.stage.decisions.decisions.find((d) => d.id === 'history');
  Object.assign(history.options[0], { today: 'History shows the current week.', today_ref: 'PROJECT.md' });
  Object.assign(history.options[1], { today: 'Unknown whether past months are kept.' });
  const withRef = E.flagEngineeringQuestion(draft, { title: 'Past months', question: 'Are past months kept?', decisions: ['history'], owner: 'Morgan' }, product).record;
  const ref = withRef.engineeringRefs[0];
  const project = load('habit-project');
  for (const text of [E.renderEngineeringAdrDraft(withRef, ref, { project }), E.renderEngineeringIssueDraft(withRef, ref, { project }).text]) {
    assert.match(text, /Today: History shows the current week \(PROJECT\.md\)\./);
    assert.match(text, /Today: Unknown whether past months are kept \(unconfirmed\)\./);
  }
});
