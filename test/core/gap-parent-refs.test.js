// PL-177: a gap child's pinned parent references show wherever an order's engineering references are listed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as E from '../../src/core/engineering-refs.js';
import * as R from '../../src/core/record.js';
import { renderBacklog, renderOrder } from '../../src/core/render.js';
import { buildEngineeringPromptHook } from '../../src/server/engineering-refs.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));
const at = '2026-12-06T10:00:00Z';
const product = { by: 'Lane', seat: 'product', at };
const eng = { by: 'Morgan', seat: 'engineering', at };

const parentRef = {
  id: 'eng-7', question: 'Page the history list?', owner: 'Riley', link: 'docs/adr/0007-history-paging.md',
  status: 'decided', consequences: ['Pages hold 50 rows.'],
};

/** A released gap child of `parent-feat`, pinned to its parent's eng-7 (PL-076). */
function gapChild(draft = load('habit-record')) {
  const child = R.accept(R.handOff(draft, product, load('habit-project')).record, eng).record;
  child.brief = { ...child.brief, origin: { feature: 'parent-feat', order: 'history' } };
  child.engineeringContext = { refs: [structuredClone(parentRef)], records: [] };
  return child;
}

test('every order of a gap child lists the pinned parent reference with its owner', () => {
  const child = gapChild();
  for (const order of R.planOrders(child)) {
    const refs = E.engineeringRefsForOrder(child, order);
    const pinned = refs.find((r) => r.id === 'parent-feat:eng-7');
    assert.ok(pinned, `order ${order.id} lists the parent reference`);
    assert.equal(pinned.owner, 'Riley');
  }
  // The child's own references come first and the parent one is listed once.
  const own = gapChild(E.flagEngineeringQuestion(load('habit-record'), { title: 'Cache', question: 'Cache rows?', decisions: ['history'], owner: 'Sam' }, product).record);
  const history = R.planOrders(own).find((o) => o.id === 'history');
  assert.deepEqual(E.engineeringRefsForOrder(own, history).map((r) => r.id), ['eng-1', 'parent-feat:eng-7']);
  // A feature that is not a gap lists only its own.
  const plain = load('habit-record');
  assert.deepEqual(E.engineeringRefsForOrder(plain, R.planOrders(plain)[0]), []);
});

test('the exported work order and backlog list the parent reference with its owner and consequences', () => {
  E.registerEngineeringRefsCore();
  try {
    const child = gapChild();
    const project = load('habit-project');
    const order = renderOrder(child, project, 'history');
    assert.match(order, /## Engineering records/);
    assert.match(order, /- Page the history list\? \(Riley\): docs\/adr\/0007-history-paging\.md/);
    const backlog = renderBacklog(child, project);
    const listed = backlog.work_orders.find((o) => o.id === 'history').engineering_refs;
    assert.deepEqual(listed, [{
      id: 'parent-feat:eng-7', question: 'Page the history list?', owner: 'Riley',
      link: 'docs/adr/0007-history-paging.md', status: 'decided', consequences: ['Pages hold 50 rows.'],
    }]);
  } finally {
    E.unregisterEngineeringRefsCore();
  }
});

test('the build prompt lists the parent reference once, with its consequences', () => {
  const child = gapChild();
  const block = (title, value) => ({ title, value });
  const out = buildEngineeringPromptHook({ project: {}, record: child, extra: {}, block });
  const cited = out.value.records.filter((r) => r.id === 'parent-feat:eng-7');
  assert.equal(cited.length, 1, 'listed once across every order');
  assert.deepEqual(cited[0].consequences, ['Pages hold 50 rows.']);
  assert.equal(cited[0].owner, 'Riley');
});

test('a gap opened from a gap keeps the grandparent reference under its first cited id', () => {
  const child = gapChild();
  const grandchild = structuredClone(child);
  grandchild.brief = { ...grandchild.brief, origin: { feature: 'child-feat', order: 'history' } };
  // The child pins what the parent's order lists: its own references and the ones it pinned itself.
  grandchild.engineeringContext = { refs: E.engineeringRefsForOrder(child, R.planOrders(child)[0]).map(({ pinnedId: _b, ...r }) => r), records: [] };
  const [ref] = E.pinnedParentRefs(grandchild);
  assert.equal(ref.id, 'parent-feat:eng-7');
  assert.equal(ref.owner, 'Riley');
});

test('a gap opened before PL-076 is told apart from one that pinned its parent', () => {
  const child = gapChild();
  assert.equal(E.openedBeforePinning(child), false);
  delete child.engineeringContext;
  assert.equal(E.openedBeforePinning(child), true);
  assert.equal(E.openedBeforePinning(load('habit-record')), false, 'a feature that is not a gap is not flagged');
});
