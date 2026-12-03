import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import test from 'node:test';

const core = new URL('../../src/core/', import.meta.url).href;
const kits = new URL('../../kits/', import.meta.url).href;
const hook = `export const resolve = (spec, context, next) => next(
  spec.startsWith('/core/') ? ${JSON.stringify(core)} + spec.slice(6)
    : spec.startsWith('/kits/') ? ${JSON.stringify(kits)} + spec.slice(6)
    : spec,
  context,
);`;
register(`data:text/javascript,${encodeURIComponent(hook)}`);

if (!globalThis.document) globalThis.document = { addEventListener() {}, removeEventListener() {}, querySelector: () => null };
if (!globalThis.location) globalThis.location = { search: '', pathname: '/' };
if (!globalThis.HTMLElement) globalThis.HTMLElement = class {};
if (!globalThis.customElements) globalThis.customElements = { define() {} };
if (!globalThis.addEventListener) globalThis.addEventListener = () => {};
if (!globalThis.removeEventListener) globalThis.removeEventListener = () => {};

import * as R from '../../src/core/record.js';
import { renderBrief, renderFeature, renderSpec } from '../../src/core/render.js';
const { derive } = await import('../../src/web/js/state.js');
const { currentFact, factAction, factDeferState, isConfirmed, isReadyToContinue } = await import('../../src/web/js/decide/facts.js');

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));
const at = '2026-12-04T11:00:00Z';
const product = { by: 'Lane', seat: 'product', at };
const eng = { by: 'Morgan', seat: 'engineering', at };

function makeEnv(record, { seat = 'product', factId = null, picks = {} } = {}) {
  const project = load('habit-project');
  const view = derive(record, project);
  return {
    ui: { factId, picks },
    view: () => view,
    record: () => record,
    settings: () => project,
    seat: () => seat,
  };
}

test('eligibleFactAnswer picks proposed when safe, else first non-engineering answer, else null', () => {
  const fSafeProposed = { id: 'a', proposed: 'p1', answers: [{ id: 'p1', label: 'Safe', needs_eng: false }, { id: 'p2', label: 'Other', needs_eng: false }] };
  assert.equal(R.eligibleFactAnswer(fSafeProposed)?.id, 'p1');

  const fEngProposed = { id: 'b', proposed: 'p1', answers: [{ id: 'p1', label: 'Eng', needs_eng: true }, { id: 'p2', label: 'Fallback', needs_eng: false }] };
  assert.equal(R.eligibleFactAnswer(fEngProposed)?.id, 'p2');

  const fAllEng = { id: 'c', proposed: 'p1', answers: [{ id: 'p1', label: 'Eng 1', needs_eng: true }, { id: 'p2', label: 'Eng 2', needs_eng: true }] };
  assert.equal(R.eligibleFactAnswer(fAllEng), null);
});

test('deferring a safe fact passes factsReadyToContinue, advances deck, discloses in spec/brief/feature, and clears cleanly on confirm', () => {
  const project = load('habit-project');
  const draft = load('habit-record');
  delete draft.facts.audience;

  // Before defer: not ready to continue.
  assert.equal(R.factsReadyToContinue(draft).ok, false);
  assert.equal(R.factsConfirmedForRelease(draft).ok, false);
  const envBefore = makeEnv(draft);
  const aud = R.allFacts(draft).find((f) => f.id === 'audience');
  const deferInfo = factDeferState(envBefore, aud);
  assert.equal(deferInfo.canDefer, true);
  assert.equal(deferInfo.fallback.id, aud.proposed);

  // Defer as product.
  const deferred = R.deferFact(draft, 'audience', product);
  assert.equal(deferred.record.facts.audience.state, 'assumed');
  assert.equal(deferred.record.facts.audience.origin, 'deferred');
  assert.equal(deferred.record.facts.audience.by, 'Lane');
  assert.equal(isReadyToContinue(deferred.record, aud), true);
  assert.equal(isConfirmed(deferred.record, aud), false);

  // Enough to continue, not confirmed for release.
  const viewDeferred = derive(deferred.record, project);
  assert.equal(viewDeferred.factsReady.ok, true);
  assert.equal(viewDeferred.factsConfirmed.ok, false);
  assert.equal(R.readyCheck(deferred.record, project).find((l) => l.id === 'facts').pass, false);

  // Spec opening, .feature, and brief all disclose the assumption count and deferred attribution.
  const spec = renderSpec(deferred.record, project);
  const feature = renderFeature(deferred.record, project);
  const brief = renderBrief(deferred.record, project);
  assert.match(spec.split('\n')[0], /1 fact is assumed and not yet confirmed/);
  assert.match(spec, /assumed \(deferred by Lane\), not yet confirmed/);
  assert.match(feature.split('\n')[0], /1 fact is assumed and not yet confirmed/);
  assert.match(brief.split('\n')[0], /1 fact is assumed and not yet confirmed/);

  // Revisiting card shows Confirm for the working answer and alreadyAssumed on defer state.
  const envRevisit = makeEnv(deferred.record, { factId: 'audience' });
  assert.equal(currentFact(envRevisit).id, 'audience');
  assert.equal(factAction(envRevisit, aud).kind, 'confirm');
  assert.equal(factAction(envRevisit, aud).label, 'Confirm');
  assert.equal(factDeferState(envRevisit, aud).alreadyAssumed, true);

  // Confirming the exact same working answer clears the hold without changing the answer or choices.
  const confirmed = R.confirmFact(deferred.record, 'audience', deferred.record.facts.audience.answer, product).record;
  assert.equal(R.factsConfirmedForRelease(confirmed).ok, true);
  assert.equal(R.readyCheck(confirmed, project).find((l) => l.id === 'facts').pass, true);
  assert.doesNotMatch(R.footingLine(confirmed), /assumed and not yet confirmed/);
  assert.deepEqual(confirmed.choices, deferred.record.choices);
});

test('correcting a deferred fact propagates Given/target effects and prunes invalidated choices', () => {
  const project = load('habit-project');
  const draft = load('habit-record');
  delete draft.facts.audience;
  const aud = draft.stage.facts.facts.find((f) => f.id === 'audience');
  const alt = aud.answers.find((a) => a.id !== aud.proposed);
  assert.ok(alt, 'fixture has an alternative audience answer');

  const deferred = R.deferFact(draft, 'audience', product).record;
  const versionBefore = R.specVersion(deferred);
  const givenBefore = R.given(deferred, R.allDecisions(deferred)[0]);

  const confirmer = alt.needs_eng ? eng : product;
  const corrected = R.confirmFact(deferred, 'audience', alt.id, confirmer).record;
  assert.equal(corrected.facts.audience.state, 'confirmed');
  assert.equal(corrected.facts.audience.answer, alt.id);
  const givenAfter = R.given(corrected, R.allDecisions(corrected)[0]);
  if (alt.effects?.some((e) => e.t === 'given')) {
    assert.notEqual(givenAfter, givenBefore);
    assert.notEqual(R.specVersion(corrected), versionBefore);
  }
  assert.equal(R.readyCheck(corrected, project).find((l) => l.id === 'facts').pass, true);
});

test('no eligible answer, asked/waiting on engineering, handed-off, or agent cannot bypass the gate', () => {
  const project = load('habit-project');
  const draft = load('habit-record');
  const aud = R.allFacts(draft).find((f) => f.id === 'audience');

  // 1. All answers need engineering: defer is blocked and directs to Ask engineering.
  const allEng = structuredClone(draft);
  delete allEng.facts.audience;
  allEng.stage.facts.facts.find((f) => f.id === 'audience').answers.forEach((a) => { a.needs_eng = true; });
  const envAllEng = makeEnv(allEng);
  const stAllEng = factDeferState(envAllEng, allEng.stage.facts.facts.find((f) => f.id === 'audience'));
  assert.equal(stAllEng.canDefer, false);
  assert.equal(stAllEng.blockedByEngineering, true);
  assert.throws(() => R.deferFact(allEng, 'audience', product), /Ask engineering to price it/);

  // 2. Fact in 'asked' state does not count as ready to continue.
  const withEngOpt = structuredClone(draft);
  const engAns = withEngOpt.stage.facts.facts.find((f) => f.id === 'audience').answers[1];
  engAns.needs_eng = true;
  const asked = R.askFact(withEngOpt, 'audience', engAns.id, product).record;
  assert.equal(R.factsReadyToContinue(asked).ok, false);
  assert.equal(isReadyToContinue(asked, aud), false);

  // 3. Handed-off record blocks deferFact.
  const handed = R.handOff(draft, product, project).record;
  assert.equal(factDeferState(makeEnv(handed), aud).canDefer, false);
  assert.throws(() => R.deferFact(handed, 'audience', product), /locked once the slice is handed off/);

  // 4. Agent cannot defer or overwrite a human-confirmed fact.
  assert.equal(factDeferState(makeEnv(draft, { seat: 'agent' }), aud).canDefer, false);
  assert.throws(() => R.deferFact(draft, 'audience', { by: 'agent', seat: 'agent', at }), /Only product or engineering/);
  assert.throws(() => R.confirmFact(draft, 'audience', aud.proposed, { by: 'agent', seat: 'agent', at }), /cannot replace it/);

  // 5. Engineering seat CAN defer a safe fact before hand-off.
  const noAud = structuredClone(draft);
  delete noAud.facts.audience;
  const engDeferred = R.deferFact(noAud, 'audience', eng).record;
  assert.equal(engDeferred.facts.audience.state, 'assumed');
  assert.equal(engDeferred.facts.audience.origin, 'deferred');
  assert.equal(engDeferred.facts.audience.by, 'Morgan');
});
